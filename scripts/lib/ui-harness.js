'use strict';

/** Shared helpers for the browser scripts: the dev server and pass/fail checks. */
const { spawn } = require('node:child_process');
const path = require('node:path');

async function startDevServer(port) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'dev-frontend.js')], {
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('exit', (code) => reject(new Error(`dev server exited with ${code} (port ${port} in use?)`)));
  });
  return { url: `http://127.0.0.1:${port}`, stop: () => child.kill() };
}

function createChecks(write = console.log) {
  let passed = 0;
  let failed = 0;
  return {
    check(description, ok, detail = '') {
      if (ok) passed += 1;
      else failed += 1;
      write(`${ok ? 'PASS' : 'FAIL'}  ${description}${detail ? ` (${detail})` : ''}`);
    },
    summary() {
      write(`\nResult: ${passed} passed, ${failed} failed`);
      return failed === 0;
    },
  };
}

module.exports = { startDevServer, createChecks };
