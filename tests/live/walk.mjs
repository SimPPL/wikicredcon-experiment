// Walks the full experiment as a first-time visitor in a fresh, empty (incognito-equivalent) browser
// profile, makes edits of known size, and compares every insight on the dashboard with what was typed.
//   node tests/live/walk.mjs OUT_DIR [BASE_URL] [scenario]
// scenario: full (default) | timer (edit, reload, then let the real 10-minute clock publish)
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs';

const [OUT, BASE = 'https://editbetter.vercel.app', SCENARIO = 'full'] = process.argv.slice(2);
mkdirSync(`${OUT}/evidence`, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [], posts = [], results = [];
page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
page.on('response', async (r) => {
  if (r.url().includes('/api/persist') && r.request().method() === 'POST')
    posts.push({ status: r.status(), body: r.request().postDataJSON() });
});
let dialogText = null;
page.on('dialog', (d) => (dialogText ? d.accept(dialogText) : d.accept()));

const log = (s) => { console.log(s); appendFileSync(`${OUT}/steps.log`, s + '\n'); };
const pause = (ms) => page.waitForTimeout(ms);
let n = 0, seen = 0;
async function shot(label, fullPage = false) {
  await pause(700);
  await page.screenshot({ path: `${OUT}/evidence/${String(++n).padStart(2, '0')}-${label}.png`, fullPage });
  const fresh = errs.slice(seen); seen = errs.length;
  log(`[${n}] ${label} | errors: ${fresh.length ? JSON.stringify(fresh) : 0}`);
}
function check(name, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  results.push({ name, expected, actual, ok });
  log(`${ok ? 'PASS' : 'FAIL'} ${name} | expected ${JSON.stringify(expected)} | actual ${JSON.stringify(actual)}`);
}
// N words that occur nowhere in any article, so words added must equal N exactly.
const words = (tag, k) => Array.from({ length: k }, (_, i) => `${tag}${i + 1}`).join(' ');

async function instructions() {
  const btn = page.getByRole('button', { name: /^(Next|Start editing)$/ });
  await btn.waitFor({ timeout: 20000 });
  while (await btn.count()) { await btn.click(); await pause(500); }
}
async function openSection(i) {
  const link = page.locator('.wiki-edit-link').nth(i);
  await link.scrollIntoViewIfNeeded(); await link.click();
  await page.locator('.wiki-editor-textarea').waitFor();
}
async function type(text) {
  const ta = page.locator('.wiki-editor-textarea');
  await ta.click(); await ta.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End'); await page.keyboard.type(' ' + text, { delay: 15 });
}
async function addRef(text, url) {
  await page.getByRole('button', { name: '+ Add reference' }).click();
  await page.getByPlaceholder(/Reference description/).fill(text);
  await page.getByPlaceholder('URL (optional)').fill(url);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await pause(400);
}
const refCount = async () => Number((await page.getByText(/^References \(\d+\)$/).innerText()).match(/\d+/)[0]);
const closeEditor = () => page.getByRole('button', { name: 'Close editor' }).click();
async function publish(summary) {
  await page.getByRole('button', { name: 'Publish changes' }).first().click();
  await page.locator('#edit-summary').fill(summary);
  await shot('publish-dialog');
  await page.locator('.fixed').getByRole('button', { name: 'Publish changes' }).click();
}
const ls = (k) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), k);

log(`run ${new Date().toISOString()} ${BASE} scenario=${SCENARIO}`);
await page.goto(BASE + '/');
check('browser starts with no stored state', 0, await page.evaluate(() => localStorage.length));
await shot('landing');
await page.getByRole('button', { name: /Start Editing/i }).first().click();
const boxes = page.locator('input[type="checkbox"]');
for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).check();
await shot('consent');
await page.getByRole('button', { name: /consent|agree|continue/i }).last().click();
await page.locator('input[type="email"]').fill('zt-walk@example.com');
await page.locator('select').nth(0).selectOption('3-5 years');
await page.locator('select').nth(1).selectOption('500-5,000');
await page.locator('input[name="frequency"][value="sometimes"]').check();
await page.locator('input[name="confidence"][value="4"]').check();
await page.locator('input[name="usefulness"][value="3"]').check();
await shot('registration');
await page.getByRole('button', { name: 'Begin Experiment' }).click();
await page.waitForURL('**/edit');
await shot('instructions');
await instructions();

// Task 1, claims panel shown.
await page.locator('.arbiter-sidebar').waitFor();
await shot('task1');
await page.locator('.arbiter-sidebar button').filter({ hasText: /claims?/ }).first().click();
await pause(3000);
await shot('task1-claims-open');
await openSection(0);
const refs0 = await refCount();
await type(words('ztalpha', 12));
await addRef('ZT kept reference', 'https://www.reuters.com/zt-kept');
await addRef('ZT withdrawn reference', 'https://www.nature.com/zt-withdrawn');
await page.locator('li', { hasText: 'ZT withdrawn reference' }).getByTitle('Remove this reference').click();
await shot('task1-section-a');
check('reference panel lists the kept reference', refs0 + 1, await refCount());
await closeEditor();
check('kept reference is listed in the article after closing the editor', true, (await page.locator('.wiki-article').innerText()).includes('ZT kept reference'));
await openSection(1);
await type(words('ztbeta', 7));
await pause(6000); // one 5-second autosave
await page.reload();
await page.locator('.wiki-edit-link').first().waitFor({ timeout: 20000 });
await pause(1500);
check('task 1 text survives a refresh', true, (await page.locator('.wiki-article').innerText()).includes('ztalpha12'));
await openSection(0);
check('added reference survives a refresh', refs0 + 1, await refCount());
await shot('task1-after-refresh');

if (SCENARIO === 'timer') {
  log('waiting for the real clock to run out');
  await page.getByText('Task 1 Complete').waitFor({ timeout: 11 * 60000 });
  await shot('auto-published');
  const [s] = await ls('wikicred_sessions_completed');
  const all = Object.values(s.finalContent).join(' ');
  check('auto-publish keeps both edits', [true, true], [all.includes('ztalpha12'), all.includes('ztbeta7')]);
  check('auto-publish words added', 19, s.computedMetrics?.wordsAdded);
  check('auto-publish sections edited', 2, s.computedMetrics?.sectionsEdited);
  check('auto-publish still knows the claims', true, s.computedMetrics?.claimGroupsRelevant > 0);
} else {
  await closeEditor();
  await publish('ZT task 1');
  await page.getByText('Task 1 Complete').waitFor();
  await shot('transition');
  await page.getByRole('button', { name: 'Continue to Task 2' }).click();
  await pause(1500);
  await instructions();
  check('task 2 hides the claims panel', 0, await page.locator('.arbiter-sidebar').count());
  await openSection(0);
  await type(words('ztgamma', 9));
  dialogText = 'https://www.nytimes.com/zt-toolbar';
  await page.getByTitle('Cite', { exact: true }).click();
  dialogText = null;
  await pause(500);
  const typedInTask2 = await page.locator('.wiki-editor-textarea').inputValue();
  await shot('task2-edited');
  await publish('ZT task 2');
  await page.waitForURL('**/survey');
  await page.locator('input[name="usefulnessPost"]').first().waitFor();
  const names = await page.locator('input[type="radio"]').evaluateAll((els) => [...new Set(els.map((e) => e.name))]);
  for (const name of names) await page.locator(`input[name="${name}"][value="4"]`).check();
  await shot('survey', true);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/dashboard/**', { timeout: 45000 });
  await page.getByText('Your Editing Metrics').waitFor();
  await pause(2500);
  await shot('insights-top');
  await shot('insights-full', true);

  const id = page.url().split('/').pop();
  const data = await ls(`wikicred_participant_data_${id}`);
  const [t1, t2] = data.sessions;
  const card = async (i) => {
    const c = page.locator('div.bg-white.rounded-lg.border', { hasText: `Session ${i}:` }).first();
    const val = async (label) => (await c.getByText(label, { exact: true }).locator('xpath=following-sibling::div[1]').innerText()).trim();
    return { words: await val('Words added'), cites: await val('Citations added'), sections: await val('Sections edited'),
      youAdded: await val('You added'), youRemoved: await val('You removed'), text: await c.innerText() };
  };
  const c1 = await card(1), c2 = await card(2);
  const body = await page.locator('body').innerText();
  check('insights task 1: words added', '19', c1.words);
  check('insights task 1: sections edited', '2', c1.sections);
  check('insights task 1: citations added (one kept, one withdrawn)', '1', c1.cites);
  check('insights task 1: references you added', '+1 new', c1.youAdded);
  check('insights task 1: references you removed', '0', c1.youRemoved);
  check('insights task 1: edited sections have claims to address', true, t1.computedMetrics.claimGroupsRelevant > 0);
  check('insights task 1: nonsense words address no claims', 0, t1.computedMetrics.claimGroupsAddressed);
  check('insights task 1: claims panel time is above zero', true, t1.computedMetrics.arbiterTimeSpentMs > 0);
  check('insights task 1: time recorded for both edited sections', 2, Object.values(t1.sectionTimes).filter((v) => v > 0).length);
  check('insights task 2: words added (9 typed + cite marker)', '10', c2.words);
  check('insights task 2: sections edited', '1', c2.sections);
  check('insights task 2: citations added', '1', c2.cites);
  check('published task 2 text equals the editor', true, Object.values(t2.finalContent).includes(typedInTask2));
  for (const m of ['ztalpha12', 'ztbeta7', 'ztgamma9']) check(`change view shows ${m}`, true, body.includes(m));
  check('citation list shows the kept reference', true, body.includes('ZT kept reference'));
  check('citation list omits the withdrawn reference', false, body.includes('ZT withdrawn reference'));
  const imp = data.sessions.map((s) => s.computedMetrics.improvementOverBaseline);
  const hero = ((imp[0] + imp[1]) / 2) * 100;
  check('editing score equals the mean of both tasks', true, body.includes(`${hero >= 0 ? '+' : ''}${hero.toFixed(1)}%`));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export My Data/ }).click()]);
  await dl.saveAs(`${OUT}/export.json`);
  check('export matches the insights', 19, JSON.parse(readFileSync(`${OUT}/export.json`, 'utf8')).sessions[0].computedMetrics.wordsAdded);
  const last = posts.at(-1);
  check('last server save: 200, two sessions, survey', [200, 2, true], [last?.status, last?.body.data.sessions.length, !!last?.body.data.survey]);
  const back = await ctx.request.get(`${BASE}/api/persist?id=${id}`);
  check('server reads the row back', 200, back.status());
  log(`participant row: ${id}  server: ${await back.text()}`);
  await page.reload(); await pause(2000);
  check('insights survive a refresh', true, (await page.locator('body').innerText()).includes('ztalpha12'));
}
await shot('end');
check('no console or page errors', [], errs);
writeFileSync(`${OUT}/results.json`, JSON.stringify({ base: BASE, at: new Date().toISOString(), results, errs }, null, 2));
log(`${results.filter((r) => r.ok).length} of ${results.length} checks pass`);
await browser.close();
