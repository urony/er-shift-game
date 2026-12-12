// משחק מלא עם שמעון: כל המסכים, צילום בכל שלב, שגיאות וגלישה רוחבית.
// הרצה: node tools/playtest.mjs "<נתיב מלא לקובץ המשחק>" <תיקיית צילומים> <רוחב> <גובה> [מהירות]
// טלפון: 390 844 · מחשב: 1366 768 · טאבלט: 820 1180. דורש את Playwright שב-C:/Users/Uri/claude-tools/playwright.
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/Uri/claude-tools/playwright/package.json');
const { chromium } = require('playwright');
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const [file, out, Ws, Hs, speedArg] = process.argv.slice(2);
const W = +Ws, H = +Hs, phone = W < 700;
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'msedge' });
const page = await b.newPage({ viewport: { width: W, height: H }, isMobile: phone, hasTouch: phone });
const errors = [], notes = [];
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', d => d.accept());
await page.goto(pathToFileURL(file).href + `?speed=${speedArg || 30}`);
let n = 0;
const shot = async (name, full) => {
  const o = await page.evaluate(() => {
    const vw = innerWidth, bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect(); if (!r.width || !el.getClientRects().length) continue;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden') continue;
      if ((r.right > vw + 1 || r.left < -1) && !el.closest('.stage, #tour .spot, .log, nav, .scene, #start .hero')) bad.push(`${el.tagName}.${el.className}`.slice(0, 50));
    }
    return { overflowX: document.documentElement.scrollWidth > vw, bad: [...new Set(bad)].slice(0, 6) };
  });
  if (o.overflowX || o.bad.length) notes.push(`${name}: ${JSON.stringify(o)}`);
  await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: !!full });
};
const send = async t => { await page.fill('#text', t); await page.press('#text', 'Enter'); await page.waitForTimeout(300); };
const mode = async t => { await page.click(`#modes button:has-text("${t}")`); await page.waitForTimeout(200); };
const clickT = async (sel) => { await page.click(sel); await page.waitForTimeout(250); };
const step = async (name, fn) => { try { await fn(); } catch (e) { notes.push(`STEP FAILED ${name}: ${e.message.split('\n')[0]}`); await shot('fail-' + name); } };

await shot('start');
await clickT('#startBtn');
await page.waitForSelector('.tri-pick button', { timeout: 30000 });
await clickT('.tri-pick button.r');
await page.waitForTimeout(500);
for (let i = 0; i < 12 && await page.$('#tour'); i++) { if (i === 1) await shot('tour-monitor'); await page.click('#tour .bub .btn.primary', { force: true }); await page.waitForTimeout(400); }
await page.click('.toast .x').catch(() => {});
await shot('room');
await step('ask', async () => {
  await send('מה קרה? ממתי זה כואב? לאן זה מקרין?');
  await send('תרופות');
  // מסך רחב: הרשימה בצד. מסך צר: כפתור שפותח חלון
  if (await page.$('#bankBtn')) { await page.click('#bankBtn'); await page.waitForTimeout(250); await page.click('.sheet .bank .chip:has-text("עישון?")'); }
  else await page.click('#qside .chip:has-text("עישון?")');
  await page.waitForTimeout(250);
  await page.locator('#text').blur();
  await shot('asked');
});
await step('monitor', async () => { await clickT('#monOff .btn'); await page.waitForTimeout(800); await shot('monitor-on'); });
await step('exam', async () => {
  await mode('לבדוק'); await shot('exam');
  const hots = await page.$$('.hot'); notes.push(`hotspots: ${hots.length}`);
  if (hots[0]) { await hots[0].click(); await page.waitForTimeout(300); }
});
await step('tests', async () => { await mode('בדיקות'); await send('אקג'); await send('ספירת דם'); await page.locator('#text').blur(); await shot('tests'); });
await step('consult', async () => { await clickT('#askBoss'); await shot('consult'); await clickT('.sheet .qs .btn'); });
await step('help', async () => { await clickT('#helpBtn'); await shot('help'); await clickT('.sheet .foot .btn.primary'); });
await step('file', async () => { await clickT('#fileBtn'); await shot('file'); await page.click('.sheet header .btn'); });
await step('vf', async () => {
  await page.waitForSelector('#emergency:not([hidden]) .em', { timeout: 90000 });
  await page.waitForTimeout(400);
  await shot('emergency');
  for (const t of ['דופק', 'צוות', 'עיסוי', 'שוק']) {
    const btn = page.locator('#emergency .acts button', { hasText: t }).first();
    if (await btn.count()) { await btn.click(); await page.waitForTimeout(250); } else notes.push('no emergency button ' + t);
  }
  await page.waitForTimeout(600);
  await shot('emergency-done');
  const back = page.locator('#emergency .btn.primary'); if (await back.count()) await back.click();
  await page.waitForTimeout(400);
  await shot('after-vf');
});
await step('treat', async () => {
  await page.click('.toast .x').catch(() => {});
  await mode('טיפול'); await send('אספירין'); await send('צנתור לב'); await page.locator('#text').blur(); await shot('treat');
});
await step('return', async () => {
  await page.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('er-shift-v1')); const p = Object.values(s.patients)[0]; return !p.away && p.state === 'better'; }, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await shot('back');
});
await step('dispose', async () => {
  await clickT('#disposeBtn');
  await shot('dispose');
  await page.check('.sheet input[name=dx][value="אוטם בשריר הלב"]');
  await page.check('.sheet input[name=dest][value="cardiac_icu"]');
  await page.fill('.sheet textarea.reason', 'כאב בחזה עם עליות ST באקג ופרפור חדרים');
  await shot('dispose-filled');
  await page.click('.sheet button.btn.primary');
  await page.waitForTimeout(800);
  await shot('closed');
});
await step('map', async () => {
  await page.waitForTimeout(2500);
  const later = page.locator('.sheet .foot .btn:not(.primary)'); if (await later.count()) { await shot('shift-done'); await later.click(); }
  await page.evaluate(() => document.querySelectorAll('#layer .veil').forEach(v => v.style.display = 'none'));
  await page.evaluate(() => { document.getElementById('layer').textContent = ''; });
  await page.click('.tab.map-tab'); await page.waitForTimeout(300);
  await shot('map', true);
});
await step('pause', async () => { await clickT('#pauseBtn'); await shot('pause'); await clickT('#resumeShift'); });
await step('report', async () => {
  await page.evaluate(() => { document.getElementById('layer').textContent = ''; });
  await clickT('#endBtn'); await clickT('.sheet .foot .btn.primary');
  await page.waitForTimeout(500);
  await shot('report', true);
  const rep = await page.textContent('#report');
  notes.push('report bank line: ' + (rep.match(/שאלות למטופלים:[^·]*·[^ק]*/) || ['none'])[0]);
});
console.log(JSON.stringify({ W, errors, notes }, null, 1));
await b.close();
