// בדיקת הקישור לכיתה. הרצה: node tools/test_classlink.js
const C = require("../src/classlink.js"), g = require("../data/game.json"), assert = require("assert"), fs = require("fs"), path = require("path");
const O = g.linkOrder, dir = path.join(__dirname, "../patients");
const urg = Object.fromEntries(fs.readdirSync(dir).filter(f => f.endsWith(".json")).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))).map(p => [p.id, p.trueUrgency === 1]));
let n = 0;
for (let m = 1; m < 2 ** O.length; m++) for (const s of [false, true]) {            // כל הצירופים האפשריים
  const ids = O.filter((_, i) => (m >> i) & 1), r = C.decode(C.encode(ids, s, O), O);
  assert.deepStrictEqual(r, { ids, surprise: s && ids.length < O.length }); n++;
}
const code = C.encode(["shira", "omer", "mazal"], true, O);
for (const bad of ["", null, "a", "zzz", "a0" + "0", code.slice(0, -1), code.slice(0, -2), code + "x", "<b>"]) assert.strictEqual(C.decode(bad, O), null, String(bad));
assert.ok(C.decode(code.toUpperCase(), O));
for (let k = 1; k < O.length; k++) for (const sur of [false, true]) for (let rep = 0; rep < 60; rep++) {
  const ids = [...O].sort(() => Math.random() - 0.5).slice(0, k), list = C.shiftsFor(k, sur, g.shifts);
  assert.strictEqual(new Set(list.map(s => s.count)).size, list.length);
  for (const sh of list) {
    const p = C.draw(sh, ids, O, id => urg[id], ids[0]), out = p.filter(id => !ids.includes(id)).length;
    assert.strictEqual(p.length, sh.count); assert.strictEqual(new Set(p).size, p.length); assert.ok(p.every(Boolean));
    assert.strictEqual(sh.arrivals.length, sh.count); assert.strictEqual(out, sh.surprise ? 1 : 0);
  }
}
console.log(`תקין: ${n} צירופים, קישורים שבורים נדחים, ההגרלות נכונות. דוגמה: ${code}`);
