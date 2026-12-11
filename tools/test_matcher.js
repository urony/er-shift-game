// בדיקת זיהוי ההקלדה, כולל שגיאות כתיב.  הרצה: node tools/test_matcher.js
const fs = require("fs"), path = require("path");
const { match, matchMany } = require("../src/matcher.js");
const root = path.join(__dirname, "..");
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const aliases = read("data/aliases.json"), cat = read("data/catalog.json"), intents = read("data/intents.json").intents;

const items = {
  ask: Object.entries(intents).map(([id, v]) => ({ id, phrases: [v.label, ...v.phrasings, ...(aliases.ask[id] || [])] })),
  exam: Object.entries(cat.exams).map(([id, v]) => ({ id, phrases: [v.name, ...(aliases.exam[id] || [])] })),
  test: Object.entries(cat.tests).map(([id, v]) => ({ id, phrases: [v.name, ...(aliases.test[id] || [])] })),
  treat: Object.entries(cat.treatments).map(([id, v]) => ({ id, phrases: [v.name, ...(aliases.treat[id] || [])] })),
};

const cases = {
  ask: [["מתי זה התחיל?", "onset"], ["מתי זה התחיל לך", "onset"], ["כמה זמן זה ככה", "onset"], ["איפה כואב לך", "pain_location"],
    ["איפו כואב", "pain_location"], ["איזה סוג כאב זה", "pain_character"], ["הכאב מקרין ליד?", "pain_radiation"], ["מקרין", "pain_radiation"],
    ["כמה כואב מ1 עד 10", "pain_severity"], ["מה מחמיר את הכאב", "pain_modifiers"], ["יש לך מחלות רקע?", "diseases"], ["מחלות רקא", "diseases"],
    ["היסטוריה רפואית", "diseases"], ["היסטוריה משפחתית", "family"], ["הסטוריה משפחתית", "family"], ["יש מחלות במשפחה", "family"],
    ["אתה לוקח תרופות?", "medications"], ["תרופות", "medications"], ["תרופת", "medications"], ["יש לך אלרגיה", "allergies"], ["אלרגיות", "allergies"], ["אלרגיה לתרופות", "allergies"],
    ["אתה מעשן", "smoking"], ["את מעשנת?", "smoking"], ["שתית אלכוהול", "alcohol"], ["שתית אלקוהול", "alcohol"], ["מתי אכלת", "food"], ["מתי אחלת לאחרונה", "food"],
    ["יש בחילה", "nausea"], ["בחילות", "nausea"], ["קשה לך לנשום", "breath"], ["קוצר נשימה", "breath"], ["אתה מזיע", "sweating"], ["סחרחורת", "dizziness"],
    ["סחרכורת", "dizziness"], ["מה קרה", "what_happened"], ["זה קרה לך בעבר", "previous"], ["איך קוראים לך", "orientation"], ["יש לך סוכרת", "diseases"],
    ["כאב ראש", "headache"], ["יש חום", "fever"], ["צואה שחורה", "stool"], ["איך השתן", "urine"], ["יש פריחה", "skin_itch"], ["אתה בדיאליזה", "dialysis"], ["אכלת משהו חדש", "exposure"]],
  exam: [["האזנה ללב", "chest"], ["להאזין לריאות", "chest"], ["ריאות", "chest"], ["בדיקת בטן", "abdomen"], ["אישונים", "eyes"], ["אשונים", "eyes"], ["עיניים", "eyes"],
    ["כוח בידיים", "arms"], ["בדיקה נוירולוגית", "neuro"], ["עור", "skin"], ["רגליים", "legs"], ["צוואר", "neck"], ["צואר", "neck"], ["לחפש בתיק", "belongings"], ["פנים", "head"], ["ראש", "head"], ["גרון", "mouth"], ["גב", "back"]],
  test: [["אקג", "ecg"], ["אק\"ג", "ecg"], ["א.ק.ג", "ecg"], ["ecg", "ecg"], ["סוכר", "glucose"], ["בדיקת סוכר", "glucose"], ["טרופונין", "troponin"], ["טרופנין", "troponin"], ["תרופונין", "troponin"],
    ["ספירת דם", "cbc"], ["ספירה", "cbc"], ["כימיה", "chem"], ["אלקטרוליטים", "chem"], ["תפקודי קרישה", "coag"], ["גזים בדם", "blood_gas"], ["צילום חזה", "cxr"], ["רנטגן", "cxr"], ["רינטגן", "cxr"],
    ["CT ראש", "ct_head"], ["סיטי ראש", "ct_head"], ["CT ראש", "ct_head"], ["אקו לב", "echo"], ["די דימר", "d_dimer"], ["אנזימי לב", "troponin"]],
  treat: [["אספירין", "aspirin"], ["אספרין", "aspirin"], ["אספירן", "aspirin"], ["עספירין", "aspirin"], ["חמצן", "oxygen"], ["חמצנ", "oxygen"], ["גלוקוז", "glucose_iv"], ["גלוקוז לוריד", "glucose_iv"],
    ["גלוקגון", "glucagon"], ["אינסולין", "insulin"], ["אינסולן", "insulin"], ["ניטרוגליצרין", "nitro"], ["ניטרוגלצרין", "nitro"], ["מורפין", "morphine"], ["צנתור לב", "cath_lab"], ["צינטור לב", "cath_lab"], ["צנתור מוח", "thrombectomy"],
    ["ממיס קרישים", "thrombolysis"], ["ממס קרשים", "thrombolysis"], ["עירוי", "iv_line"], ["נוזלים", "fluids"], ["להרגיע אותה", "calm_breathing"], ["אקמול", "paracetamol"], ["הפרין", "heparin"], ["מוניטור", "monitor"], ["אדרנלין", "adrenaline"], ["אדרנלן", "adrenaline"], ["אפיפן", "adrenaline"], ["סידן", "calcium"], ["דיאליזה", "dialysis"], ["דיאלזה", "dialysis"], ["עירוי דם", "blood_transfusion"], ["גסטרוסקופיה", "gastroscopy"], ["גסטרוסקופיא", "gastroscopy"], ["משאף", "inhaler"], ["איבופרופן", "nsaid"], ["סטרואידים", "steroids"], ["שוק חשמלי", "defib"], ["סנדוויץ", "food"], ["מיץ", "sweet_drink"]],
};

let ok = 0, unsure = 0, total = 0;
const fails = [];
for (const [kind, list] of Object.entries(cases))
  for (const [text, want] of list) {
    total++;
    const r = match(text, items[kind]);
    if (r.status === "ok" && r.id === want) ok++;
    else if (r.status === "unsure" && r.options.includes(want)) { unsure++; fails.push(`[הצעה] ${text} -> ${r.options}`); }
    else fails.push(`[נכשל] ${text} -> ${r.status} ${r.id || r.options} (ציפינו ${want})`);
  }
console.log(`זוהו ישר: ${ok}/${total} | הוצעה אפשרות נכונה: ${unsure} | נכשלו: ${total - ok - unsure}`);
fails.forEach(f => console.log(f));
// קלט לא קשור לא אמור להתאים לשום דבר
for (const junk of ["בננה", "שלום", "אבגדה"]) console.log(junk, "->", match(junk, items.treat).status);

// כמה שאלות בהודעה אחת (הערה 20 של אורי): כל שאלה נענית בנפרד
const multi = [
  ["עמה חזק? האם מקרין?", ["pain_severity", "pain_radiation"]],
  ["כמה חזק האם הוא גבוע או משתנה?", ["pain_severity", "time_course"]],
  ["האם הכאב קבוע? מה מקל?", ["time_course", "pain_modifiers"]],
  ["איפה כואב ולאן זה מקרין", ["pain_location", "pain_radiation"]],
  ["מתי זה התחיל, יש לך מחלות רקע", ["onset", "diseases"]],
  ["יש לך מחלות רקע ואתה לוקח תרופות?", ["diseases", "medications"]],
  ["אתה מעשן? שותה אלכוהול? יש אלרגיות?", ["smoking", "alcohol", "allergies"]],
  ["מה מחמיר ומה מקל", ["pain_modifiers"]],
  ["כמה אתה שוקל", ["weight"]],
  ["כמה מים אתה שותה", ["diet"]],
];
let mOk = 0;
for (const [text, want] of multi) {
  const got = matchMany(text, items.ask).map(r => r.result.status === "ok" ? r.result.id : r.result.status);
  if (JSON.stringify(got) === JSON.stringify(want)) mOk++; else console.log(`[כמה שאלות נכשל] ${text} -> ${got} (ציפינו ${want})`);
}
// כל ניסוח מוכר נשאר שאלה אחת
let split = 0;
for (const it of items.ask) for (const p of it.phrases) if (matchMany(p, items.ask).length !== 1) { split++; console.log(`[פוצל בטעות] ${p}`); }
console.log(`כמה שאלות בהודעה: ${mOk}/${multi.length} | ניסוחים מוכרים שפוצלו בטעות: ${split}`);
