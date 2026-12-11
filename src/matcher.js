// זיהוי הקלדה חופשית בעברית, סובלני לשגיאות כתיב.
// שלוש שכבות: ניקוי הטקסט, "איך זה נשמע" (א/ע, ט/ת, כ/ק/ח...), ומרחק של אות או שתיים.
(function (root) {
  const FINALS = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
  const STOP = new Set(["את", "אתה", "יש", "לך", "לכ", "האמ", "של", "עמ", "לי", "זה", "אני", "הוא", "היא", "אפשר", "בבקשה", "לתת", "לעשות", "בדיקת", "בדיקה", "רוצה", "נא", "או", "לו", "לה"].map(clean));

  function clean(s) {
    return String(s).toLowerCase()
      .replace(/(?<=(^|\s|\.)[א-ת])\.(?=[א-ת](\.|\s|$))/g, "")
      .replace(/[֑-ׇ]/g, "")
      .replace(/["'׳״`]/g, "")
      .replace(/[ךםןףץ]/g, c => FINALS[c])
      .replace(/[^a-z0-9א-ת]+/g, " ")
      .trim();
  }

  // מפתח צלילי: אותיות שנשמעות דומה מתאחדות, ואמות קריאה כפולות מצטמצמות
  function sound(w) {
    return w.replace(/ע/g, "א").replace(/ט/g, "ת").replace(/ק/g, "כ").replace(/ח/g, "כ")
      .replace(/ס/g, "ש").replace(/וו/g, "ו").replace(/יי/g, "י")
      .replace(/(?!^)[אה]/g, "").replace(/(?!^)[וי](?=.)/g, "");
  }

  // מרחק עריכה, כולל החלפת סדר של שתי אותיות סמוכות
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    return d[a.length][b.length];
  }

  const variants = w => {
    const out = [w];
    if (w.length > 3 && "והבלשמכ".includes(w[0])) out.push(w.slice(1));
    if (w.length > 4 && "ו ש ל מ כ".includes(w[0]) && "הבל".includes(w[1])) out.push(w.slice(2));
    return out;
  };

  function wordScore(a, b) {
    let best = 0;
    for (const x of variants(a))
      for (const y of variants(b)) {
        if (x === y) return x === a && y === b ? 1 : 0.95;
        const len = Math.min(x.length, y.length);
        const sx = sound(x), sy = sound(y);
        if (len >= 3 && sx === sy && sx.length >= 2) best = Math.max(best, 0.88);
        const dist = distance(x, y);
        if (len >= 4 && dist === 1) best = Math.max(best, 0.82);
        if (len >= 7 && dist === 2) best = Math.max(best, 0.72);
        if (len >= 4 && sx.length >= 4 && distance(sx, sy) === 1) best = Math.max(best, 0.7);
        // הטיות: מעשן/מעשנת, כואב/כואבת
        if (len >= 4 && (x.startsWith(y) || y.startsWith(x)) && Math.abs(x.length - y.length) <= 2) best = Math.max(best, 0.85);
      }
    return best;
  }

  const tokens = s => clean(s).split(" ").filter(Boolean);
  const content = t => { const f = t.filter(w => !STOP.has(w)); return f.length ? f : t; };

  function phraseScore(input, alias) {
    const a = content(alias), q = content(input);
    let sum = 0, weight = 0;
    const used = new Set();
    for (const w of a) {
      let best = 0, at = -1;
      q.forEach((v, i) => { const s = used.has(i) ? 0 : wordScore(v, w); if (s > best) { best = s; at = i; } });
      if (at >= 0) used.add(at);
      sum += best * w.length; weight += w.length;
    }
    const recall = sum / weight;               // כמה מהביטוי המוכר נמצא בקלט
    const precision = used.size / q.length;    // כמה מהקלט הוסבר
    return recall * (0.8 + 0.2 * precision) + Math.min(used.size - 1, 3) * 0.02;
  }

  // items: [{id, phrases: [..]}]  ->  {status: "ok"|"unsure"|"none", id, options}
  function match(text, items) {
    const input = tokens(text);
    if (!input.length) return { status: "none", options: [] };
    const ranked = items.map(it => ({
      id: it.id,
      score: Math.max(...it.phrases.map(p => clean(p) === clean(text) ? 1.5 : phraseScore(input, tokens(p))))
    })).sort((x, y) => y.score - x.score);
    const [a, b] = ranked;
    if (a.score >= 0.7 && (!b || a.score - b.score >= 0.04 || a.score >= 1.2))
      return { status: "ok", id: a.id, options: [a.id], score: a.score };
    const options = ranked.filter(r => r.score >= 0.5 && a.score - r.score < 0.15).slice(0, 3).map(r => r.id);
    return options.length ? { status: "unsure", options, score: a.score } : { status: "none", options: [], score: a.score };
  }

  // כמה שאלות בהודעה אחת: "כמה חזק? האם מקרין?" או "כמה חזק האם הוא קבוע או משתנה"
  // חיתוך קשיח בסימני שאלה, קריאה, נקודה ושורה חדשה. בתוך כל קטע מנסים גם לחתוך לפני מילות שאלה ובפסיקים,
  // ומקבלים את החיתוך רק אם יצאו ממנו לפחות שתי שאלות מוכרות ושונות.
  const QWORDS = new Set(["האמ", "כמה", "איפה", "מאיפה", "לאן", "מתי", "ממתי", "מה", "איך", "למה", "איזה", "איזו", "יש"].map(clean));
  const isQ = w => QWORDS.has(w) || w === "ואתה" || w === "ואת" || (w.length > 2 && w[0] === "ו" && QWORDS.has(w.slice(1)));

  function softSplit(seg) {
    const parts = [];
    for (const chunk of seg.split(/[,،]+/)) {
      const words = chunk.split(/\s+/).filter(w => clean(w));
      let cur = [];
      words.forEach((w, i) => {
        // חותכים רק אם מה שנצבר עד כה הוא יותר ממילות שאלה ("כמה אתה שוקל" לא נחתך)
        if (i > 0 && isQ(clean(w)) && cur.some(x => !isQ(clean(x)) && !STOP.has(clean(x)))) { parts.push(cur.join(" ")); cur = []; }
        cur.push(w);
      });
      if (cur.length) parts.push(cur.join(" "));
    }
    return parts;
  }

  // מחזיר [{text, result}] לכל שאלה שנמצאה בהודעה
  function matchMany(text, items) {
    const segs = String(text).split(/[?!؟;\n]+|\.(?=\s|$)/).map(s => s.trim()).filter(s => tokens(s).length);
    if (!segs.length) return [];
    // ניסוח מוכר במדויק נשאר שאלה אחת
    const all = match(text, items);
    if (all.status === "ok" && all.score >= 1.2) return [{ text: String(text).trim(), result: all }];
    const out = [];
    for (const seg of segs) {
      const whole = match(seg, items);
      const subs = softSplit(seg);
      if (subs.length > 1) {
        const rs = subs.map(t => ({ text: t, result: match(t, items) }));
        const ids = new Set(rs.filter(r => r.result.status === "ok").map(r => r.result.id));
        if (ids.size >= 2) {
          // חלקים קצרים שלא זוהו הם בדרך כלל שארית של השאלה הקודמת, לא שאלה בפני עצמה
          out.push(...rs.filter(r => r.result.status !== "none" || content(tokens(r.text)).length >= 2));
          continue;
        }
      }
      out.push({ text: seg, result: whole });
    }
    // אותה שאלה פעמיים בהודעה אחת נענית פעם אחת
    const seen = new Set();
    return out.filter(r => r.result.status !== "ok" || (!seen.has(r.result.id) && seen.add(r.result.id)));
  }

  // הצעות תוך כדי הקלדה: עד n פריטים, גם לפי התחלת מילה
  function rank(text, items, n = 4) {
    const input = tokens(text);
    if (!input.length) return [];
    const last = input[input.length - 1];
    return items.map(it => {
      let score = Math.max(...it.phrases.map(p => {
        const t = tokens(p);
        let s = phraseScore(input, t);
        if (last.length >= 2 && t.some(w => w.startsWith(last))) s = Math.max(s, 0.6 + Math.min(last.length, 6) * 0.05);
        return s;
      }));
      return { id: it.id, score };
    }).filter(r => r.score >= 0.55).sort((a, b) => b.score - a.score).slice(0, n);
  }

  const api = { match, matchMany, rank, clean, sound };
  if (typeof module !== "undefined") module.exports = api; else root.Matcher = api;
})(this);
