// Run after npm run build.
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(dist + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
    res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream');
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const base = 'http://127.0.0.1:' + server.address().port;
try {
  await page.goto(base + '/#/interview');
  await page.getByRole('heading', { name: 'Interview Room', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Full mock interview', exact: true }).click();
  await page.getByLabel('System to design').selectOption('chat');
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await page.getByRole('timer').waitFor();
  await page.getByRole('button', { name: 'Pause timer', exact: true }).click();
  const answer = page.getByLabel('Your response', { exact: true });
  await answer.fill('Which users and features matter?');
  await page.reload();
  assert.equal(await answer.inputValue(), 'Which users and features matter?');
  await page.getByRole('button', { name: 'Send response', exact: true }).click();
  await answer.fill('I am unsure.');
  await page.getByRole('button', { name: 'Send response', exact: true }).click();
  assert.match(await page.locator('.interviewer-message').innerText(), /numerical estimate/);
  await answer.fill('Average QPS is 1000000 times 10 divided by 86400, about 116 QPS. Peak is 1160 QPS.');
  await page.getByRole('button', { name: 'Send response', exact: true }).click();
  for (const text of [
    'Client calls an API and stores messages in a database.',
    'I choose a queue because it absorbs bursts but adds delivery latency.',
    'Use timeout, retry with backoff, and idempotency to recover.',
    'Our bottleneck is database throughput. Monitor p99 latency.',
  ]) {
    await answer.fill(text);
    await page.getByRole('button', { name: 'Send response', exact: true }).click();
  }
  await page.getByRole('heading', { name: 'Your interview feedback', exact: true }).waitFor();
  assert.equal(await page.locator('.interview-feedback article').count(), 6);
  assert.match(await page.locator('.interview-feedback').innerText(), /116 QPS/);
  await page.getByRole('button', { name: 'Practice again', exact: true }).click();
  assert.equal(await page.getByLabel('Mock interview difficulty').inputValue(), '1');
  await page.reload();
  await page.getByRole('button', { name: 'Full mock interview', exact: true }).click();
  await page.getByLabel('System to design').selectOption('chat');
  await page.getByLabel('Mock interview difficulty').selectOption('2');
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await page.getByRole('timer').waitFor();
  const violations = (await new AxeBuilder({ page }).include('main').analyze()).violations
    .filter((violation) => ['serious', 'critical'].includes(violation.impact));
  assert.deepEqual(violations.map((violation) => violation.id), []);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Finish and get feedback', exact: true }).click();
  await page.getByRole('heading', { name: 'Your interview feedback', exact: true }).waitFor();
  assert.match(await page.locator('.interview-feedback').innerText(), /Not answered/);
  await page.goto(base + '/#/signin');
  await page.getByLabel('Profile name').fill('Interview Test');
  await page.locator('form button[type=submit]').click();
  await page.goto(base + '/#/interview');
  await page.getByRole('button', { name: 'Full mock interview', exact: true }).click();
  await page.getByLabel('System to design').selectOption('chat');
  assert.equal(await page.getByLabel('Mock interview difficulty').inputValue(), '1');
  assert.deepEqual(errors, []);
  console.log('PASS: saved drafts, adaptive follow-up, feedback, difficulty progression, empty completion, profile isolation, mobile layout, accessibility.');
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
