// Facilitator analysis page with one experiment row (an export from walk.mjs) and one self-serve row.
// /api/persist is answered inside this browser, so no stored data is read or changed.
//   node tests/live/admin.mjs OUT_DIR BASE_URL EXPORT_JSON
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
const [OUT, BASE, EXPORT] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const data = JSON.parse(readFileSync(EXPORT, 'utf8'));
const rows = [
  { participant_id: data.participant.id, data },
  { participant_id: 'self_test', data: { kind: 'self-serve-run', runId: 'self_test', articleId: 'openai-jun26', edits: {} } },
];
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = []; const alerts = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('dialog', (d) => { alerts.push(d.message()); d.accept(); });
await page.route('**/api/persist**', (r) => r.fulfill({ json: rows }));
await page.goto(`${BASE}/admin`);
await page.locator('input:not([type="password"])').first().fill('admin');
await page.locator('input[type="password"]').fill('mock');
await page.locator('button[type="submit"], button:has-text("Sign in"), button:has-text("Log in")').first().click();
await page.getByRole('button', { name: /Sync/ }).first().click();
await page.waitForTimeout(1500);
let text = '';
for (const tab of ['Participants', 'Analysis']) {
  const t = page.getByRole('button', { name: tab, exact: true }).first();
  if (await t.count()) await t.click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/admin-${tab}.png`, fullPage: true });
  text += await page.locator('body').innerText();
}
const ok = errs.length === 0 && text.includes('Paired participants: 1')
  && text.includes(`${data.sessions[0].computedMetrics.wordsAdded}.00`);
console.log(JSON.stringify({ ok, errs, alerts, text: ok ? undefined : text.slice(0, 200) }));
await browser.close();
process.exit(ok ? 0 : 1);
