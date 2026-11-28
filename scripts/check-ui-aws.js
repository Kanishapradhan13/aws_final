#!/usr/bin/env node
'use strict';

/**
 * Layer 2 check in a real browser against the deployed site: a student signs in
 * through Cognito and places an order, and staff move it to Collected. Creates
 * one real order. Reads from the environment:
 *   CAFE_URL, STUDENT_EMAIL, STUDENT_PASSWORD, STAFF_EMAIL, STAFF_PASSWORD
 *   EVIDENCE_DIR and STAMP (optional) to save screenshots
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { createChecks } = require('./lib/ui-harness');

const env = (name) => {
  if (!process.env[name]) throw new Error(`set ${name}`);
  return process.env[name];
};
const checks = createChecks();
const { check } = checks;

async function run() {
  const url = env('CAFE_URL');
  const browser = await chromium.launch();
  const errors = [];
  const orderCalls = [];
  const shot = async (page, name) => {
    if (!process.env.EVIDENCE_DIR) return;
    const file = `${process.env.STAMP}-${name}.png`;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(process.env.EVIDENCE_DIR, file), fullPage: true });
    console.log(`      saved ${file}`);
  };
  const signIn = async (viewport, address, role) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes('/api/orders') && res.request().method() !== 'GET') {
        orderCalls.push(`${res.request().method()} ${new URL(res.url()).pathname} -> ${res.status()}`);
      }
    });
    await page.goto(address);
    await page.getByLabel('College email').fill(env(`${role}_EMAIL`));
    await page.getByLabel('Password').fill(env(`${role}_PASSWORD`));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('#app').waitFor({ timeout: 20_000 });
    return page;
  };

  try {
    console.log(`Testing ${url}`);
    const student = await signIn({ width: 390, height: 844 }, url, 'STUDENT');
    check('student signs in through Cognito in the browser', true);
    const add = student.locator('#menu [data-item="ema-datshi-rice"]').getByRole('button');
    await add.waitFor({ timeout: 20_000 });
    check('the menu loads through CloudFront', true);
    await add.click();
    await student.getByRole('button', { name: /Place order/ }).click();
    const code = await student.locator('#new-order .code').innerText({ timeout: 20_000 });
    check('an order placed in the browser returns a pickup code', /^A-\d{3,}$/.test(code), code);
    await shot(student, 'cloudfront-student-pickup-code');

    const staff = await signIn({ width: 1280, height: 900 }, `${url}/staff.html`, 'STAFF');
    const card = (status) => staff.locator(`.column[data-status="${status}"] article`, { hasText: code });
    await card('Placed').waitFor({ timeout: 25_000 });
    check('the order is on the staff board', true);
    await shot(staff, 'cloudfront-staff-board');
    await card('Placed').getByRole('button', { name: 'Start preparing' }).click();
    await card('Preparing').getByRole('button', { name: 'Mark ready' }).click();
    await card('Ready').waitFor();
    const started = Date.now();
    await student.locator('#ready-banner').waitFor({ timeout: 25_000 });
    check('the student sees the Ready banner by polling', true, `${Date.now() - started} ms; poll interval 15 s`);
    await shot(student, 'cloudfront-student-ready-by-polling');
    await card('Ready').getByRole('button', { name: 'Mark collected' }).click();
    await card('Ready').waitFor({ state: 'detached' });
    check('staff mark the order collected', true);
    for (const call of orderCalls) console.log(`      ${call}`);
    check('no uncaught page errors', errors.length === 0, errors.join('; '));
  } finally {
    await browser.close();
  }
}

run()
  .catch((err) => check('script completed', false, err.message.split('\n')[0]))
  .finally(() => { process.exitCode = checks.summary() ? 0 : 1; });
