// מודד כמה ניסוחים מקובץ חיצוני מזוהים.  הרצה: node tools/score_phrasings.js <file.json>
const fs = require("fs"), path = require("path");
const { match } = require("../src/matcher.js");
const root = path.join(__dirname, "..");
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const aliases = read("data/aliases.json"), cat = read("data/catalog.json"), intents = read("data/intents.json").intents;
const items = {
  ask: Object.entries(intents).map(([id, v]) => ({ id, phrases: [v.label, ...v.phrasings, ...(aliases.ask[id] || [])] })),
  test: Object.entries(cat.tests).map(([id, v]) => ({ id, phrases: [v.name, ...(aliases.test[id] || [])] })),
  treat: Object.entries(cat.treatments).map(([id, v]) => ({ id, phrases: [v.name, ...(aliases.treat[id] || [])] })),
};
const set = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const n = { right: 0, offered: 0, wrong: 0, none: 0 }, out = [];
for (const [kind, list] of Object.entries(set))
  for (const [text, want] of list) {
    const r = match(text, items[kind]);
    const key = r.status === "ok" ? (r.id === want ? "right" : "wrong")
      : r.options.includes(want) ? "offered" : "none";
    n[key]++;
    if (key !== "right") out.push(`${key}\t${kind}\t${text}\t(${want})\t${r.id || r.options}`);
  }
console.log(JSON.stringify(n));
console.log(out.join("\n"));
