// Every visitor must get the same editable sections on an article, however slowly its files arrive.
//   node tests/live/sections.mjs [BASE_URL]
import { chromium } from '@playwright/test';
const BASE = process.argv[2] ?? 'https://editbetter.vercel.app';
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
async function unlocked(article, slow) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await c.addInitScript((a) => { localStorage.setItem('wikicred_phase', 'editing-1'); localStorage.setItem('wikicred_participant',
    JSON.stringify({ id: 'sections-check', assignedOrder: 'arbiter-first', articleAssignment: { arbiter: a, control: a } })); }, article);
  const p = await c.newPage();
  await p.route('**/api/persist**', (r) => r.fulfill({ json: {} }));
  if (slow) await p.route(slow, async (r) => { await new Promise((ok) => setTimeout(ok, 3000)); await r.continue(); });
  await p.goto(`${BASE}/edit`);
  const read = () => p.locator('[id^="section-"]:has(.wiki-edit-link)').evaluateAll((e) => e.map((x) => x.id.slice(8)));
  await p.locator('.wiki-article').waitFor(); await p.waitForTimeout(1000);
  const early = await read();
  await p.waitForTimeout(4000);
  const late = await read(); await c.close();
  return { early, late };
}
const results = await Promise.all(['pfas', 'glp1-receptor-agonist', 'agi', 'openai', 'ultra-processed-food'].map(async (a) => {
  const fast = (await unlocked(a)).late;
  let ok = fast.length === 4;
  for (const slow of ['**/*-current.json', '**/data/claims/*.json']) {
    const r = await unlocked(a, slow);
    const same = String(r.late) === String(fast), noExtra = r.early.every((s) => fast.includes(s));
    ok &&= same && noExtra;
    console.log(same && noExtra ? 'PASS' : 'FAIL', a, `slow ${slow} | normal: ${fast} | final: ${same ? 'same' : r.late} | editable while loading: ${r.early.length}`);
  }
  return ok;
}));
await b.close(); process.exit(results.every(Boolean) ? 0 : 1);
