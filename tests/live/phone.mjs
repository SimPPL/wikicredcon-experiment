// Task 1 of the experiment on a phone-sized screen, in a fresh profile: register, edit, publish.
//   node tests/live/phone.mjs OUT_DIR [BASE_URL]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [OUT, BASE = 'https://editbetter.vercel.app'] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
page.setDefaultTimeout(15000);
const errs = [], wide = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const shot = async (name) => {
  await page.waitForTimeout(700);
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (extra > 0) wide.push(`${name}: ${extra}px`);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};
await page.goto(BASE + '/'); await shot('1-landing');
await page.getByRole('button', { name: /Start Editing/i }).first().tap();
for (const b of await page.locator('input[type="checkbox"]').all()) await b.check();
await shot('2-consent');
await page.getByRole('button', { name: /consent|agree|continue/i }).last().tap();
await page.locator('input[type="email"]').fill('zt-phone@example.com');
await page.locator('select').nth(0).selectOption('3-5 years');
await page.locator('select').nth(1).selectOption('500-5,000');
await page.locator('input[name="frequency"][value="sometimes"]').check();
await page.locator('input[name="confidence"][value="4"]').check();
await page.locator('input[name="usefulness"][value="3"]').check();
await page.getByRole('button', { name: 'Begin Experiment' }).tap();
const step = page.getByRole('button', { name: /^(Next|Start editing)$/ });
await step.waitFor(); await shot('3-instructions');
while (await step.count()) { await step.tap(); await page.waitForTimeout(400); }
await page.locator('.wiki-edit-link').first().tap();
const ta = page.locator('.wiki-editor-textarea');
await ta.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
await page.keyboard.type(' ztphone1 ztphone2 ztphone3', { delay: 15 });
await shot('4-editing');
await page.getByRole('button', { name: 'Publish changes' }).first().tap();
await shot('5-publish');
await page.locator('.fixed').getByRole('button', { name: 'Publish changes' }).tap();
await page.getByText('Task 1 Complete').waitFor(); await shot('6-published');
await page.waitForTimeout(1500);
const { words, id } = await page.evaluate(() => ({
  words: JSON.parse(localStorage.getItem('wikicred_sessions_completed'))[0].computedMetrics.wordsAdded,
  id: JSON.parse(localStorage.getItem('wikicred_participant')).id }));
const ok = words === 3 && !errs.length && !wide.length;
console.log(JSON.stringify({ ok, words, errs, wide, id }));
await browser.close(); process.exit(ok ? 0 : 1);
