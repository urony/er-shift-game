// קישור לכיתה: המורה בוחר מטופלים, והבחירה נשמרת בקוד קצר בתוך הקישור (?class=...).
// משותף למשחק ולאתר המורה, כדי ששניהם יבינו את הקוד ואת התורנויות באותה דרך.
(function (root) {
  // order: game.linkOrder. המקום של כל מטופל ברשימה קבוע, ולכן קישורים ישנים ממשיכים לעבוד כשמוסיפים מטופלים בסוף.
  const checkChar = s => ([...s].reduce((a, c, i) => a + c.charCodeAt(0) * (i + 3), 0) % 36).toString(36);

  function encode(ids, surprise, order) {
    const mask = ids.reduce((a, id) => a + 2 ** order.indexOf(id), 0);
    const body = (surprise ? "b" : "a") + mask.toString(36);
    return body + checkChar(body);
  }
  // מחזיר {ids, surprise}, או null אם הקישור נחתך או השתבש
  function decode(code, order) {
    code = String(code || "").trim().toLowerCase();
    if (!/^[ab][0-9a-z]+$/.test(code) || code.length < 3) return null;
    const body = code.slice(0, -1);
    if (checkChar(body) !== code.slice(-1)) return null;
    let mask = parseInt(body.slice(1), 36);
    if (!(mask > 0) || mask >= 2 ** order.length) return null;
    const ids = order.filter((id, i) => Math.floor(mask / 2 ** i) % 2 === 1);
    return { ids, surprise: body[0] === "b" && ids.length < order.length };
  }

  const WORDS = { 2: "שני", 3: "שלושה", 4: "ארבעה", 5: "חמישה", 6: "שישה", 7: "שבעה", 8: "שמונה", 9: "תשעה", 10: "עשרה" };
  const many = n => `${WORDS[n] || n} מטופלים`;
  // אילו תורנויות מתאימות למספר המטופלים שנבחרו. קצב ההגעות וההפרעות נלקחים מהתורנויות הרגילות.
  function shiftsFor(count, surprise, shifts) {
    const total = count + (surprise ? 1 : 0), out = [];
    const base = n => shifts.find(s => s.count >= n) || shifts[shifts.length - 1];
    const add = (n, name, about) => {
      const b = base(n);
      out.push({ id: 100 + n, no: String(out.length + 1), name, about, ready: true, count: n, all: n === total,
        surprise: !!surprise && n > 1, arrivals: b.arrivals.slice(0, n), events: n > 3 ? b.events : 0, eventStretch: b.eventStretch });
    };
    const order = " לא יודעים מראש מי ומתי. צריך להחליט את מי רואים קודם.";
    const extra = n => n > 3 ? " יש גם הפרעות מבחוץ: משפחות, טלפונים, מאבטח." : "";
    add(1, "תורנות ראשונה: מטופל אחד", "מתחילים כאן. מטפלים במטופל אחד מההתחלה ועד הסוף.");
    for (const n of [3, 6, 10]) if (n < total) add(n, `תורנות של ${many(n)}`, `${many(n)} מגיעים בזה אחר זה.${order}${extra(n)}`);
    if (total > 1) add(total, `התורנות המלאה: ${many(total)}`, `כל המטופלים שנבחרו לכיתה, בזה אחר זה.${total > 3 ? "" : order}${extra(total)}`);
    return out;
  }
  // הגרלת הרכב: עד 40% דחופים מאוד, השאר פחות דחופים, ומטופל מפתיע אחד מחוץ לבחירה אם המורה ביקש
  function draw(shift, ids, everyone, isUrgent, last) {
    const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const pick = shift.surprise ? shuffle(everyone.filter(id => !ids.includes(id))).slice(0, 1) : [];
    let pool = shuffle(ids);
    if (shift.count === 1 && pool.length > 1) return [pool.find(id => id !== last)];
    const need = shift.count - pick.length;
    if (need >= pool.length) return shuffle([...pick, ...pool]);
    const hot = Math.max(0, Math.round(shift.count * 0.4) - pick.filter(isUrgent).length);
    const mine = pool.filter(isUrgent).slice(0, Math.min(hot, need));
    mine.push(...pool.filter(id => !isUrgent(id)).slice(0, need - mine.length));
    mine.push(...pool.filter(id => !mine.includes(id)).slice(0, need - mine.length));
    return shuffle([...pick, ...mine]);
  }

  const api = { encode, decode, shiftsFor, draw };
  if (typeof module !== "undefined") module.exports = api; else root.ClassLink = api;
})(this);
