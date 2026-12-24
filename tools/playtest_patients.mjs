// משחק מלא לכל אחד מ-16 המטופלים (מסלול טיפול נכון, ובחלקם גם מצב חירום), ואחר כך תורנות 2 ו-3.
// הרצה: node tools/playtest_patients.mjs "<נתיב מלא לקובץ המשחק>" <תיקיית צילומים> <רוחב> <גובה> [רק_מטופל]
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/Uri/claude-tools/playwright/package.json');
const { chromium } = require('playwright');
import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
const [file, out, Ws, Hs, only] = process.argv.slice(2);
const W = +Ws, H = +Hs, phone = W < 700;
mkdirSync(out, { recursive: true });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pdata = Object.fromEntries(readdirSync(path.join(root, 'patients')).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(path.join(root, 'patients', f), 'utf8'))).map(d => [d.id, d]));

// מה עושים עם כל מטופל. emergency: מחכים לחירום ולוחצים על הפעולה הנכונה.
const PLAN = {
  tal:   { ask: ['מה קרה?', 'את לוקחת תרופות?', 'יש מחלות במשפחה?'], tests: ['אקג', 'D-dimer', 'טרופונין'], treat: ['שיחה מרגיעה והדרכת נשימה'], wait: 9 },
  yoav:  { ask: ['מה קרה?', 'יש לך מחלות?'], tests: ['סוכר מדקירה באצבע'], emergency: 'גלוקוז', treatAfter: ['ארוחה'], wait: 3 },
  rivka: { ask: ['מתי היא הייתה בסדר בפעם האחרונה?', 'היא הפסיקה לקחת מדלל דם?'], tests: ['סוכר מדקירה באצבע', 'CT ראש', 'CTA'], treat: ['תרופה להורדת לחץ דם לווריד'], wait: 16, treat2: ['תרופה ממיסת קרישים', 'הזמנת צנתור מוח'], away: true },
  itay:  { ask: ['מה קרה?', 'אתה משתמש במשאף?'], tests: [], emergency: 'משאף', treatAfter: ['סטרואידים', 'חמצן'] },
  shira: { ask: ['מה קרה?', 'איך המחזור?', 'מה את אוכלת?'], tests: ['ספירת דם', 'מאגרי ברזל'], first: ['קימה בליווי'], treat: ['תוסף ברזל'], wait: 6 },
  maya:  { ask: ['יש לך אלרגיות?', 'מה אכלת?'], tests: [], emergency: 'אדרנלין', wait: 3, treat2: ['אדרנלין'], treatAfter: ['אנטיהיסטמין'] },
  neta:  { ask: ['מה קרה?', 'יש לך אלרגיה לתרופות?', 'יש חום?'], tests: ['בדיקת שתן כללית', 'בדיקת היריון'], treat: ['אנטיביוטיקה'], wait: 6 },
  alon:  { ask: ['איפה כואב?', 'אתה שותה מספיק?'], tests: ['בדיקת שתן כללית', 'כימיה'], treat: ['משכך כאבים נוגד דלקת'], wait: 8 },
  victor: { ask: ['מחלות רקע?', 'מתי הייתה הדיאליזה האחרונה?'], tests: ['אקג', 'כימיה'], treat: ['סידן לווריד', 'גלוקוז לווריד', 'אינסולין', 'דיאליזה'], wait: 7 },
  yael:  { ask: ['מה קרה?', 'מחלות רקע?', 'את לוקחת תרופות?'], tests: ['סוכר מדקירה באצבע', 'כימיה'], treat: ['נוזלים לווריד', 'סטרואידים', 'גלוקוז לווריד'], wait: 7 },
  hadas: { ask: ['מה קרה?', 'ירדת במשקל?', 'משתינה הרבה?'], tests: ['סוכר מדקירה באצבע', 'כימיה', 'גזים בדם', 'קטונים בדם'], treat: ['נוזלים לווריד'], wait: 8, treat2: ['אינסולין'], wait2: 8, treat3: ['גלוקוז לווריד'] },
  rotem: { ask: ['מה קרה?', 'ירדת במשקל?', 'איך המחזור?'], tests: ['אקג', 'TSH'], treat: ['חוסם בטא', 'תרופה נגד בלוטת התריס'], wait: 11 },
  shlomo: { ask: ['מה קרה?', 'מתי היית בסדר בפעם האחרונה?'], tests: ['סוכר מדקירה באצבע', 'אקג', 'CT ראש', 'דופלר צוואר'], wait: 8, treat2: ['אספירין'] },
  omer:  { ask: ['מה אכלת?', 'מה צבע השתן?', 'יש מחלות במשפחה?'], tests: ['ספירת דם', 'בדיקת שתן כללית', 'סוג דם והצלבה'], treat: ['נוזלים לווריד'], wait: 6, treat2: ['עירוי דם'] },
  mazal: { ask: ['מה קרה?', 'איך התזונה?'], tests: ['ספירת דם', 'ויטמין B12'], first: ['קימה בליווי'], treat: ['זריקת B12'], wait: 6 },
};

const b = await chromium.launch({ channel: 'msedge' });
const results = {};
for (const pid of Object.keys(PLAN).filter(p => !only || only === 'patients' || p === only)) {
  const plan = PLAN[pid], d = pdata[pid];
  const page = await b.newPage({ viewport: { width: W, height: H }, isMobile: phone, hasTouch: phone });
  const errors = [], notes = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', dl => dl.accept());
  await page.goto(pathToFileURL(file).href + `?speed=30&patient=${pid}`);
  let n = 0;
  const shot = async (name, full) => {
    const o = await page.evaluate(() => ({ overflowX: document.documentElement.scrollWidth > innerWidth }));
    if (o.overflowX) notes.push(`${name}: overflowX`);
    await page.screenshot({ path: `${out}/${pid}-${String(++n).padStart(2, '0')}-${name}.png`, fullPage: !!full });
  };
  const st = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('er-shift-v1')); return Object.values(s.patients)[0]; });
  const send = async t => { await page.fill('#text', t); await page.press('#text', 'Enter'); await page.waitForTimeout(350); };
  const mode = async t => { await page.click(`#modes button:has-text("${t}")`); await page.waitForTimeout(200); };
  const step = async (name, fn) => { try { await fn(); } catch (e) { notes.push(`STEP FAILED ${name}: ${e.message.split('\n')[0]}`); await shot('fail-' + name); } };
  const gameWait = async min => page.waitForTimeout(min * 60000 / 30);
  const closeLayer = () => page.evaluate(() => { document.getElementById('layer').textContent = ''; });

  await page.click('#startBtn');
  await page.waitForSelector('.tri-pick button', { timeout: 30000 });
  await page.click('.tri-pick button.r'); await page.waitForTimeout(500);
  for (let i = 0; i < 12 && await page.$('#tour'); i++) { await page.click('#tour .bub .btn.primary', { force: true }); await page.waitForTimeout(300); }
  await page.click('.toast .x').catch(() => {});
  await shot('room');
  if (plan.first) await step('first', async () => { await mode('טיפול'); for (const t of plan.first) await send(t); await page.locator('#text').blur(); });
  await step('ask', async () => { await mode('לשאול'); for (const q of plan.ask) await send(q); await page.locator('#text').blur(); await shot('asked'); });
  await step('monitor', async () => { await page.click('#monOff .btn'); await page.waitForTimeout(600); });
  await step('exam', async () => {
    await mode('לבדוק'); const hots = await page.$$('.hot'); if (hots.length < 8) notes.push(`hotspots: ${hots.length}`);
    await shot('exam');
    for (let i = 0; i < Math.min(4, hots.length); i++) { await page.locator('.hot').nth(i).click({ force: true }); await page.waitForTimeout(250); }
  });
  if (plan.tests.length) await step('tests', async () => { await mode('בדיקות'); for (const t of plan.tests) await send(t); await page.locator('#text').blur(); });
  if (plan.emergency) await step('emergency', async () => {
    await closeLayer();
    await page.waitForSelector('#emergency:not([hidden]) .em', { timeout: 120000 });
    await page.waitForTimeout(400); await shot('emergency');
    const btn = page.locator('#emergency .acts button', { hasText: plan.emergency }).first();
    await btn.click(); await page.waitForTimeout(700); await shot('emergency-done');
    const back = page.locator('#emergency .btn.primary'); if (await back.count()) await back.click();
    await page.waitForTimeout(400);
    await gameWait(2.5);
    const p = await st(); notes.push(`after emergency: ${p.state}`);
    await shot('after-emergency');
  });
  if (plan.treat) await step('treat', async () => {
    await closeLayer(); await page.click('.toast .x').catch(() => {});
    await mode('טיפול'); for (const t of plan.treat) await send(t); await page.locator('#text').blur();
    await shot('treat');
  });
  if (plan.wait) await gameWait(plan.wait);
  if (plan.treat2) await step('treat2', async () => { await closeLayer(); await mode('טיפול'); for (const t of plan.treat2) await send(t); await page.locator('#text').blur(); await shot('treat2'); });
  if (plan.wait2) await gameWait(plan.wait2);
  if (plan.treat3) await step('treat3', async () => { await closeLayer(); await mode('טיפול'); for (const t of plan.treat3) await send(t); await page.locator('#text').blur(); });
  if (plan.away) await step('away', async () => {
    await page.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('er-shift-v1')); const p = Object.values(s.patients)[0]; return !p.away && p.state === 'better'; }, null, { timeout: 60000 });
  });
  if (plan.treatAfter) await step('treatAfter', async () => { await closeLayer(); await mode('טיפול'); for (const t of plan.treatAfter) await send(t); await page.locator('#text').blur(); });
  await page.waitForTimeout(800);
  await closeLayer();
  await shot('better');
  const before = await st();
  notes.push(`state ${before.state}, given: ${before.given.map(g => g.id + (g.blocked ? '(חסום)' : '')).join(',')}`);
  await step('dispose', async () => {
    await page.click('#disposeBtn'); await page.waitForTimeout(300);
    await page.check(`.sheet input[name=dx][value="${d.diagnosis.options[0]}"]`);
    await page.check(`.sheet input[name=dest][value="${d.diagnosis.disposition}"]`);
    await page.fill('.sheet textarea.reason', 'לפי הסיפור, הבדיקה והתוצאות');
    await shot('dispose');
    await page.click('.sheet button.btn.primary'); await page.waitForTimeout(800);
  });
  await step('report', async () => {
    await page.waitForTimeout(2200); await closeLayer();
    await page.click('#endBtn'); await page.click('.sheet .foot .btn.primary'); await page.waitForTimeout(500);
    await shot('report', true);
    const bad = await page.$$eval('#report .verdict.no', els => els.map(e => e.textContent.trim().slice(0, 50)));
    if (bad.length) notes.push('בדוח באדום: ' + bad.join(' | '));
  });
  results[pid] = { errors, notes };
  await page.close();
}

// תורנויות 2 עד 5: הרבה מטופלים והפרעות. רק בודקים שהכול רץ בלי שגיאות.
await Promise.all((!only || only === 'shifts' ? [2, 3, 4, 5] : []).map(async shiftNo => {
  const page = await b.newPage({ viewport: { width: W, height: H }, isMobile: phone, hasTouch: phone });
  const errors = [], notes = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', dl => dl.accept());
  await page.goto(pathToFileURL(file).href + `?speed=30`);
  await page.locator('#shifts .shift').nth(shiftNo - 1).locator('button').click();
  let disturb = 0, tri = 0;
  const t0 = Date.now();
  const span = shiftNo < 4 ? 50000 : shiftNo === 4 ? 85000 : 140000; // תורנויות ארוכות צריכות יותר זמן
  let allAt = 0;
  while (Date.now() - t0 < span) {
    // כולם הגיעו: עוד 12 שניות (6 דקות משחק) ומסיימים, בלי לחכות לסוף הזמן
    if (!allAt && await page.evaluate(() => { const x = JSON.parse(localStorage.getItem('er-shift-v1')); return !!x && Object.values(x.patients).every(p => p.arrived); })) allAt = Date.now();
    if (allAt && Date.now() - allAt > 12000) break;
    if (await page.$('#tour')) { await page.click('#tour .bub .btn.primary', { force: true }).catch(() => {}); await page.waitForTimeout(200); continue; }
    const emBack = page.locator('#emergency:not([hidden]) .btn.primary');
    if (await emBack.count() && await emBack.first().isVisible()) { await emBack.first().click().catch(() => {}); await page.waitForTimeout(300); continue; }
    if (await page.$('.tri-pick button')) { await page.click('.tri-pick button.y', { timeout: 3000 }).then(() => tri++, () => {}); await page.waitForTimeout(300); continue; }
    const dist = page.locator('.sheet .foot.col .btn').first();
    if (await dist.count()) { if (!disturb) await page.screenshot({ path: `${out}/shift${shiftNo}-disturb.png` }); await dist.click({ timeout: 5000 }).catch(e => notes.push('disturb click: ' + e.message.split('\n')[0])); disturb++; await page.waitForTimeout(300); continue; }
    if (await page.$('#emergency:not([hidden]) .em')) { await page.locator('#emergency .acts button').first().click().catch(() => {}); await page.waitForTimeout(300); }
    await page.waitForTimeout(400);
  }
  await page.evaluate(() => { document.getElementById('layer').textContent = ''; const em = document.getElementById('emergency'); if (em.classList.contains('done')) em.hidden = true; });
  await page.click('.tab.map-tab').catch(() => {}); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/shift${shiftNo}-map.png`, fullPage: true });
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('er-shift-v1')));
  notes.push(`roster: ${s.order.join(',')} · arrived ${Object.values(s.patients).filter(p => p.arrived).length} · triaged ${tri} · disturbances ${disturb} · planned ${(s.disturb || []).length} left`);
  // חלון חירום או הודעה יכולים לקפוץ בדיוק עכשיו: עוצרים את השעון, סוגרים ומסיימים
  await page.evaluate(() => { Engine.S.paused = true; document.getElementById('layer').textContent = ''; document.getElementById('emergency').hidden = true; });
  await page.click('#endBtn'); await page.click('.sheet .foot .btn.primary'); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/shift${shiftNo}-report.png`, fullPage: true });
  results['shift' + shiftNo] = { errors, notes };
  await page.close();
}));
console.log(JSON.stringify({ W, results }, null, 1));
await b.close();
