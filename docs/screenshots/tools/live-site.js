'use strict';
/**
 * Screenshots of the deployed site. Creates ONE real order and moves it to
 * Collected. Email addresses are covered in the images. Reads from the
 * environment: CAFE_URL, STUDENT_EMAIL, STUDENT_PASSWORD, STAFF_EMAIL,
 * STAFF_PASSWORD.
 *   node docs/screenshots/tools/live-site.js
 */
const net = require('node:net');
const path = require('node:path');
const { chromium } = require('playwright');

// The default connect attempt time is too short from Bhutan.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

const OUT = path.join(__dirname, '..');
const env = (name) => {
  if (!process.env[name]) throw new Error(`set ${name}`);
  return process.env[name];
};

(async () => {
  const url = env('CAFE_URL');
  const browser = await chromium.launch();
  const errors = [];

  const open = async (viewport, address, extra = {}) => {
    const page = await (await browser.newContext({ viewport, ...extra })).newPage();
    page.setDefaultTimeout(60_000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(address);
    return page;
  };
  const shot = async (page, file, { top = true } = {}) => {
    if (top) await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    // Covers the signed-in address and the address on each staff card.
    await page.screenshot({
      path: path.join(OUT, `${file}.png`),
      mask: [page.locator('#who'), page.getByText(/^\S+@\S+\.\S+$/)],
      maskColor: '#9aa0a6',
    });
    console.log(`saved ${file}.png`);
  };
  const signIn = async (page, role) => {
    await page.getByLabel('College email').fill(env(`${role}_EMAIL`));
    await page.getByLabel('Password').fill(env(`${role}_PASSWORD`));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('#app').waitFor({ timeout: 20_000 });
    console.log(`${role.toLowerCase()} signed in`);
  };
  const live = (page) => page.locator('#connection.live').waitFor({ timeout: 30_000 });
  const desktop = { width: 1440, height: 900 };

  try {
    console.log(`Screenshots of ${url} at ${new Date().toISOString()}`);
    const student = await open(desktop, url);
    await student.getByLabel('College email').waitFor();
    await shot(student, '01-site-sign-in');
    await signIn(student, 'STUDENT');
    await live(student);
    const add = (id) => student.locator(`#menu [data-item="${id}"]`).getByRole('button');
    await add('ema-datshi-rice').waitFor();
    await shot(student, '02-site-student-menu');

    const staff = await open(desktop, `${url}/staff.html`);
    await signIn(staff, 'STAFF');
    await live(staff);

    await add('ema-datshi-rice').click();
    await add('ema-datshi-rice').click();
    await add('suja').click();
    await student.locator('#place-order').waitFor();
    await shot(student, '03-site-student-cart');
    await student.locator('#place-order').click();
    const code = await student.locator('#new-order .code').innerText({ timeout: 20_000 });
    console.log(`order placed, pickup code ${code}`);
    await shot(student, '04-site-order-confirmation-pickup-code');

    const card = (status) => staff.locator(`.column[data-status="${status}"] article`, { hasText: code });
    await card('Placed').waitFor({ timeout: 25_000 });
    await shot(staff, '06-site-staff-board-new-order');
    await card('Placed').getByRole('button', { name: 'Start preparing' }).click();
    await card('Preparing').waitFor();
    await shot(staff, '07-site-staff-status-preparing');

    const mine = student.locator('#new-order, #orders article', { hasText: code });
    await mine.locator('.status.Preparing').waitFor({ timeout: 20_000 });
    await mine.scrollIntoViewIfNeeded();
    await shot(student, '05-site-student-status-before-ready', { top: false });

    const clicked = Date.now();
    await card('Preparing').getByRole('button', { name: 'Mark ready' }).click();
    await student.locator('#ready-banner').waitFor({ timeout: 25_000 });
    console.log(`Ready banner ${Date.now() - clicked} ms after the staff click`);
    await card('Ready').waitFor();
    await shot(staff, '08-site-staff-board-ready');
    await shot(student, '09-site-student-ready-banner');

    const phone = await open({ width: 390, height: 844 }, url, { deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await signIn(phone, 'STUDENT');
    await live(phone);
    await phone.locator('#ready-banner').waitFor({ timeout: 25_000 });
    await phone.locator('#menu [data-item]').first().waitFor();
    await shot(phone, '10-site-student-mobile');

    await card('Ready').getByRole('button', { name: 'Mark collected' }).click();
    await card('Ready').waitFor({ state: 'detached' });
    console.log(`${code} marked collected`);
    await shot(staff, '11-site-staff-board-empty');
    const open_ = await staff.locator('.board article').count();
    console.log(`orders left on the staff board: ${open_}`);
    console.log(`page errors: ${errors.length ? errors.join('; ') : 'none'}`);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(`ERROR: ${err.message.split('\n')[0]}`);
  process.exit(1);
});
