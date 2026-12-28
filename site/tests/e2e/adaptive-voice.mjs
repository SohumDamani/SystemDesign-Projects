// Run after npm run build. Speech events are simulated, so no microphone or audio is recorded.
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
  if (!file.startsWith(dist + path.sep)) { res.writeHead(403).end(); return; }
  try {
    const data = await readFile(file);
    res.setHeader('content-type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' })[path.extname(file)] ?? 'application/octet-stream');
    res.end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.addInitScript(() => {
  window.SpeechRecognition = class {
    constructor() { window.testSpeech = this; }
    start() {
      if (window.denySpeech) this.onerror?.({ error: 'not-allowed' });
      else this.onstart?.();
    }
    stop() { this.onend?.(); }
    abort() { this.aborted = true; this.onend?.(); }
  };
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
try {
  await page.goto(base + '/#/interview');
  await page.getByRole('button', { name: 'Start adaptive practice', exact: true }).click();
  const conclusion = page.getByLabel('Your conclusion (requests per second)', { exact: true });
  const reasoning = page.getByLabel('Explain your reasoning', { exact: true });
  await reasoning.fill('My assumption is uniform traffic.');
  await page.getByRole('button', { name: 'Speak your answer', exact: true }).click();
  await page.getByRole('button', { name: 'Stop microphone', exact: true }).waitFor();
  assert.equal(await reasoning.isDisabled(), true);
  await page.evaluate(() => {
    const results = [Object.assign([{ transcript: 'We divide requests by seconds in a day.' }], { isFinal: false })];
    window.testSpeech.onresult({ resultIndex: 0, results });
  });
  assert.equal(await reasoning.inputValue(), 'My assumption is uniform traffic.');
  await page.evaluate(() => {
    const event = { resultIndex: 0, results: [Object.assign([{ transcript: 'We divide requests by seconds in a day.' }], { isFinal: true })] };
    window.testSpeech.onresult(event);
    window.testSpeech.onresult(event);
  });
  await page.getByRole('button', { name: 'Stop microphone', exact: true }).click();
  await reasoning.fill((await reasoning.inputValue()) + ' I can edit the transcript.');
  assert.equal((await reasoning.inputValue()).match(/We divide/g).length, 1);
  await conclusion.fill('2');
  await page.getByRole('button', { name: 'Check my conclusion', exact: true }).click();
  assert.match(await page.locator('.practice-feedback').innerText(), /one more setting/);
  await page.getByRole('button', { name: 'Try a fresh scenario', exact: true }).click();
  await conclusion.fill('2');
  await page.getByRole('button', { name: 'Check my conclusion', exact: true }).click();
  assert.match(await page.locator('.practice-feedback').innerText(), /Next is level 2/);
  await page.reload();
  assert.match(await page.locator('.practice-feedback').innerText(), /Next is level 2/);
  await page.getByRole('button', { name: 'Try a fresh scenario', exact: true }).click();
  await conclusion.fill('0');
  await page.getByRole('button', { name: 'Check my conclusion', exact: true }).click();
  assert.match(await page.locator('.practice-feedback').innerText(), /level 1/);
  await page.getByRole('button', { name: 'Try a fresh scenario', exact: true }).click();
  await page.getByRole('button', { name: 'Give me a hint', exact: true }).click();
  await conclusion.fill('2');
  await page.getByRole('button', { name: 'Check my conclusion', exact: true }).click();
  assert.match(await page.locator('.practice-feedback').innerText(), /used support/);
  await page.getByRole('button', { name: 'Try a fresh scenario', exact: true }).click();
  await page.evaluate(() => { window.denySpeech = true; });
  await page.getByRole('button', { name: 'Speak your answer', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Microphone access was denied' }).waitFor();
  assert.equal(await reasoning.isEnabled(), true);
  await page.evaluate(() => { window.denySpeech = false; });
  await page.getByRole('button', { name: 'Speak your answer', exact: true }).click();
  await page.getByRole('button', { name: 'Stop microphone', exact: true }).waitFor();
  await page.goto(base + '/#/glossary');
  assert.equal(await page.evaluate(() => window.testSpeech.aborted), true);
  await page.goto(base + '/#/interview');
  const violations = (await new AxeBuilder({ page }).include('main').analyze()).violations.filter((item) => ['serious', 'critical'].includes(item.impact));
  assert.deepEqual(violations.map((item) => item.id), []);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  assert.deepEqual(errors, []);
  const unsupported = await browser.newContext();
  await unsupported.addInitScript(() => {
    Object.defineProperty(window, 'SpeechRecognition', { value: undefined });
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined });
  });
  const fallback = await unsupported.newPage();
  await fallback.goto(base + '/#/interview');
  await fallback.getByRole('button', { name: 'Start adaptive practice', exact: true }).click();
  assert.equal(await fallback.getByRole('button', { name: 'Speak your answer', exact: true }).isDisabled(), true);
  await fallback.getByText('Voice input is unavailable in this browser.', { exact: false }).waitFor();
  console.log('PASS: microphone transcripts, editing, duplicate result protection, permission errors, cleanup, fallback, adaptive promotion/regression, hints, persistence, accessibility, mobile.');
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
