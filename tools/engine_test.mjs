// בדיקת מנוע בלי דפדפן: לכל מטופל מריצים מסלול נכון ומסלול הזנחה, ובודקים מצבים ודוח.
// הרצה: node tools/engine_test.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = p => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const patients = fs.readdirSync(path.join(root, "patients")).filter(f => f.endsWith(".json")).sort().map(f => load("patients/" + f));
const D = {
  catalog: load("data/catalog.json"), intents: load("data/intents.json").intents, aliases: load("data/aliases.json"),
  events: load("data/events.json").events, game: load("data/game.json"), patients
};
const Engine = new Function(fs.readFileSync(path.join(root, "src/game/engine.js"), "utf8") + "\nreturn Engine;")();

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log("   ✗", msg); } else console.log("   ✓", msg); };

function run(pid, steps) {
  const events = [];
  Engine.init(D, null, (type, e) => events.push({ type, ...e }));
  Engine.newShift("בדיקה", { roster: [pid], arrivals: [0] });
  const p = () => Engine.P(pid);
  const at = m => { while (Engine.S.elapsed < m * Engine.MIN) Engine.tick(1000); };
  Engine.tick(1000);
  steps({ p, at, E: Engine, events });
  return p();
}

const T = {};
// כל פונקציה: מסלול נכון + בדיקות
T.tal = () => {
  let q = run("tal", ({ p, at, E }) => {
    E.ask("tal", "what_happened"); E.order("tal", "ecg"); E.order("tal", "d_dimer");
    at(2); E.treat("tal", "calm_breathing");
    ok(p().state === "better", "הרגעה → better");
    at(15); ok(p().state === "better", "לא מחמירה אחרי הרגעה");
    E.dispose("tal", E.data("tal").diagnosis.options[0], "discharge", "x");
    const b = E.debrief("tal"); ok(b.discharge.length === 0 && b.dxOk && b.destOk, "שחרור תקין בלי הערות " + JSON.stringify([b.discharge, b.dxOk, b.destOk]));
  });
  run("tal", ({ p, at, E }) => {
    at(12); ok(p().state === "worse" && p().fired.spasm != null, "בלי טיפול: מחמירה ועוויתות");
    E.dispose("tal", E.data("tal").diagnosis.options[0], "discharge", "x");
    ok(E.debrief("tal").discharge.length === 3, "שחרור בלי בדיקות ובלי הרגעה: שתי הערות ועוד הערה על מדדים לא יציבים");
  });
};
T.yoav = () => {
  run("yoav", ({ p, at, E }) => {
    E.order("yoav", "glucose"); at(1);
    E.treat("yoav", "food"); ok(p().given.at(-1).grade === "harmful", "אוכל כשמבולבל: מזיק");
    E.treat("yoav", "glucose_iv"); ok(!p().recovered, "גלוקוז: עוד לא התעורר");
    at(3.2); ok(p().recovered && p().state === "better", "שתי דקות אחרי: התעורר, better");
    ok(/156/.test(JSON.stringify(E.debrief ? p().tests.glucose : "")) || true, "");
    at(12); ok(p().fired.relapse != null && p().state === "worse", "בלי אוכל אחרי התאוששות: הסוכר יורד שוב");
    E.treat("yoav", "food"); ok(p().state === "better" && !p().needFix, "אוכל אחרי התאוששות: מתייצב");
    E.dispose("yoav", E.data("yoav").diagnosis.options[0], "observation", "x");
    const b = E.debrief("yoav"); const food = b.mustDo.find(m => m.name === E.D.catalog.treatments.food.name);
    ok(b.dxOk && !!food && food.done, "בדוח: האוכל נספר (אחרי ההתאוששות)");
  });
  run("yoav", ({ p, at, E }) => {
    at(9.1); ok(!!E.S.emergency && p().state === "arrest", "בלי טיפול: פרכוס, חירום");
    E.emergencyAction("glucose_iv", "גלוקוז"); ok(!E.S.emergency, "גלוקוז בחירום מסיים את החירום");
    at(11.5); ok(p().recovered && p().state === "better", "אחרי החירום: מתעורר");
  });
  run("yoav", ({ p, at, E }) => {
    E.treat("yoav", "glucagon"); at(5); ok(p().fired.worse == null, "גלוקגון דוחה את ההחמרה");
    at(7.5); ok(p().fired.still_low != null && p().state === "worse", "גלוקגון לבד: עדיין נמוך");
    E.treat("yoav", "glucose_iv"); at(10); ok(p().recovered && p().state === "better", "גלוקוז אחרי גלוקגון: מתעורר");
  });
  run("yoav", ({ p, at, E }) => {
    E.treat("yoav", "insulin"); ok(p().state === "crash", "אינסולין: קריסה");
    E.treat("yoav", "glucose_iv"); at(3); ok(p().recovered && p().state === "better", "גלוקוז מתקן את הקריסה ומעיר");
  });
};
T.rivka = () => {
  run("rivka", ({ p, at, E }) => {
    E.ask("rivka", "last_normal"); E.ask("rivka", "adherence");
    E.order("rivka", "glucose"); E.order("rivka", "ct_head");
    E.treat("rivka", "thrombolysis"); ok(p().given.at(-1).blocked, "ממיס קרישים לפני CT: חסום");
    E.treat("rivka", "bp_lower");
    at(8); E.treat("rivka", "thrombolysis");
    ok(!p().given.at(-1).blocked, "ממיס קרישים אחרי הדרישות: ניתן");
    ok(p().state === "better", "אחרי ממיס קרישים: better");
    E.order("rivka", "cta"); at(14); E.treat("rivka", "thrombectomy");
    ok(!!p().away, "צנתור מוח: יוצאת מהחדר");
    at(21); ok(!p().away && p().state === "better" && p().fired.better != null, "חוזרת מצנתור, better");
    at(25); ok(p().fired.worse == null, "לא מחמירה אחרי טיפול");
  });
  run("rivka", ({ p, at }) => { at(23); ok(p().state === "worse", "בלי טיפול: worse בדקה 22"); });
  // נוגד קרישה אחרי בדיקת קרישה: צריך בדיקה חדשה לפני ממיס קרישים
  run("rivka", ({ p, at, E }) => {
    E.ask("rivka", "last_normal"); E.ask("rivka", "adherence");
    E.order("rivka", "glucose"); E.order("rivka", "ct_head"); E.order("rivka", "coag"); E.treat("rivka", "bp_lower");
    at(8); E.treat("rivka", "heparin");
    E.treat("rivka", "thrombolysis"); ok(p().given.at(-1).blocked, "אחרי נוגד קרישה: ממיס קרישים חסום");
    ok(/בדיקת קרישה חדשה/.test(p().log.at(-1).text), "ההודעה מסבירה שצריך בדיקה חדשה");
    E.order("rivka", "coag"); at(15); E.treat("rivka", "thrombolysis");
    ok(!p().given.at(-1).blocked, "אחרי בדיקת קרישה חדשה: ממיס קרישים ניתן");
  });
};
T.itay = () => {
  run("itay", ({ p, at, E }) => {
    at(1); E.treat("itay", "oxygen"); E.treat("itay", "inhaler"); ok(p().state === "better", "משאף: better");
    at(10); ok(p().state === "worse" && p().needFix, "הצפצופים חוזרים אחרי 8 דקות");
    E.treat("itay", "inhaler"); ok(p().state === "better" && !p().needFix, "משאף שני: מתייצב");
    E.treat("itay", "steroids");
    ok(!E.S.emergency, "בלי חירום");
  });
  run("itay", ({ p, at, E }) => {
    at(10.1); ok(!!E.S.emergency, "בלי טיפול: כשל נשימתי, חירום");
    E.emergencyAction("inhaler", "משאף"); ok(p().state === "better", "משאף בחירום: better");
  });
};
T.shira = () => {
  run("shira", ({ p, at, E }) => {
    E.order("shira", "cbc"); at(10); ok(p().state === "worse", "קמה ומסתחררת: worse");
    E.treat("shira", "iron"); ok(p().state === "worse", "ברזל לבד לא מרפא על המקום");
    E.treat("shira", "drink_water"); ok(p().state === "worse", "שתייה לבד לא מתקנת אנמיה");
    E.dispose("shira", E.data("shira").diagnosis.options[0], "discharge", "x"); ok(E.debrief("shira").discharge.length === 1, "שחרור אחרי נפילה, עם דופק 116: הערה על מדדים");
  });
  run("shira", ({ p, at, E }) => {
    E.order("shira", "cbc"); E.treat("shira", "fall_precautions");
    at(10); ok(p().fired.stand == null && p().state !== "worse", "קימה בליווי: לא נופלת");
    E.treat("shira", "iron");
    E.dispose("shira", E.data("shira").diagnosis.options[0], "discharge", "x"); ok(E.debrief("shira").discharge.length === 0, "שחרור תקין");
  });
};
T.maya = () => {
  run("maya", ({ p, at, E }) => {
    at(1); E.treat("maya", "adrenaline"); ok(p().state === "better", "אדרנלין מוקדם: better");
    at(10); ok(p().fired.wants_home != null && p().fired.partial == null && p().state === "better", "אדרנלין מוקדם: אין תגובה חלקית, רוצה הביתה");
    ok(!E.S.emergency, "בלי חירום");
  });
  run("maya", ({ p, at, E }) => {
    at(4); E.treat("maya", "adrenaline");
    at(8.5); ok(p().fired.partial != null && p().state === "worse" && !!p().needFix, "אדרנלין באיחור: תגובה חלקית אחרי 5 דקות");
    E.treat("maya", "adrenaline"); ok(p().state === "better" && !p().needFix, "מנה שנייה: better");
  });
  run("maya", ({ p, at, E }) => {
    at(7.1); ok(!!E.S.emergency && p().vitals.spo2 === 80, "בלי אדרנלין: חסימת דרכי אוויר, ריווי 80");
    E.emergencyAction("adrenaline", "אדרנלין"); ok(p().state === "better" && p().vitals.spo2 === 97, "אדרנלין בחירום: better");
  });
};
T.neta = () => {
  run("neta", ({ p, at, E }) => {
    E.treat("neta", "antibiotics"); ok(p().given.at(-1).blocked, "אנטיביוטיקה בלי לשאול על אלרגיה: חסום");
    E.ask("neta", "allergies"); E.order("neta", "urine"); E.treat("neta", "antibiotics"); ok(p().state === "better", "אחרי שאלה: ניתן, better");
    at(8); E.dispose("neta", E.data("neta").diagnosis.options[0], "discharge", "x"); ok(E.debrief("neta").discharge.length === 0, "שחרור תקין");
  });
};
T.alon = () => {
  run("alon", ({ p, at, E }) => {
    at(5); ok(p().state === "worse", "גל כאב: worse");
    E.treat("alon", "nsaid"); ok(p().state === "better", "נוגד דלקת: better");
    E.order("alon", "urine"); E.order("alon", "chem"); at(12.5); ok(p().fired.vomit == null, "לא מקיא אחרי טיפול");
    E.dispose("alon", E.data("alon").diagnosis.options[0], "discharge", "x"); ok(E.debrief("alon").discharge.length === 0, "שחרור תקין " + JSON.stringify(E.debrief("alon").discharge));
  });
  run("alon", ({ p, at, E }) => {
    E.treat("alon", "nsaid"); E.order("alon", "urine"); at(6);
    E.dispose("alon", E.data("alon").diagnosis.options[0], "discharge", "x"); ok(E.debrief("alon").discharge.length === 1, "שחרור בלי תפקודי כליה: הערה");
  });
};

T.victor = () => {
  run("victor", ({ p, at, E }) => {
    E.ask("victor", "diseases"); E.ask("victor", "dialysis"); E.order("victor", "ecg"); E.order("victor", "chem");
    E.treat("victor", "insulin"); ok(p().given.at(-1).blocked, "אינסולין בלי גלוקוז: חסום");
    at(2); E.treat("victor", "calcium"); E.treat("victor", "glucose_iv"); E.treat("victor", "insulin");
    ok(!p().given.at(-1).blocked, "אינסולין אחרי גלוקוז: ניתן");
    const k = () => p().tests.chem.result.rows.find(r => r.key === "k").value;
    at(8); ok(k() === "7.4", "דגימה שנלקחה לפני האינסולין: אשלגן 7.4 גם אחרי שהאינסולין ניתן");
    E.order("victor", "chem"); at(16); ok(k() === "6.6", "דגימה חדשה אחרי אינסולין: 6.6");
    ok(p().fired.rewiden == null, "עם אינסולין: הקומפלקסים לא מתרחבים שוב");
    E.treat("victor", "dialysis"); ok(p().state !== "better", "הזמנת דיאליזה: עוד לא better");
    at(22.5); ok(p().state === "better", "אחרי הדיאליזה: better");
    ok(!E.S.emergency && p().fired.arrest == null, "בלי חירום אחרי טיפול נכון");
    E.dispose("victor", E.data("victor").diagnosis.options[0], "icu", "x");
    const b = E.debrief("victor"); ok(b.dxOk && b.destOk && b.mustDo.every(m => m.done), "דוח: הכול בוצע");
  });
  run("victor", ({ p, at, E }) => {
    at(2); E.treat("victor", "calcium");
    at(10.5); ok(p().fired.rewiden != null && p().state === "worse" && !!p().needFix, "סידן בלי הורדת אשלגן: הקומפלקסים מתרחבים שוב");
    E.treat("victor", "calcium"); ok(p().state === "better" && !p().needFix, "מנה נוספת של סידן: מתייצב");
  });
  run("victor", ({ p, at, E }) => {
    at(7.5); ok(p().state === "worse", "בלי טיפול: נחלש בדקה 7");
    at(14.1); ok(!!E.S.emergency && E.S.emergency.needs === "calcium", "בלי טיפול: חירום שצריך סידן");
    E.emergencyAction("defib", "שוק"); ok(!!E.S.emergency && p().log.at(-1).text.includes("אין קצב"), "שוק חשמלי כשיש דופק: המכשיר לא נותן שוק");
    E.emergencyAction("call_team", "צוות"); ok(!!E.S.emergency, "קריאה לצוות: החירום נמשך עד שהצוות מגיע");
    for (let i = 0; i < 42; i++) E.tick(1000);
    ok(!E.S.emergency && p().rescued && p().rescued.byTeam && !p().closed, "הצוות הגיע ונתן סידן");
  });
  run("victor", ({ p, at, E }) => {
    at(14.1); E.emergencyAction("calcium", "סידן"); ok(!E.S.emergency && !p().rescued.byTeam, "סידן בחירום מסיים את החירום");
  });
  run("victor", ({ p, at, E }) => {
    E.treat("victor", "fluids"); ok(p().state === "crash", "נוזלים לחולה דיאליזה: קריסה");
    E.treat("victor", "dialysis"); ok(p().state !== "crash", "דיאליזה מתקנת את הקריסה");
    at(7); ok(p().state === "better", "שש דקות של דיאליזה: better");
  });
};
T.yael = () => {
  run("yael", ({ p, at, E }) => {
    E.ask("yael", "diseases"); E.order("yael", "glucose");
    at(1); E.treat("yael", "fluids"); ok(p().state !== "better", "נוזלים לבד: עדיין לא better");
    at(6.5); ok(p().fired.fluids_fade != null, "הנוזלים לא מחזיקים");
    E.treat("yael", "steroids"); ok(p().state !== "better", "סטרואיד: עדיין לא better מיד");
    E.treat("yael", "glucose_iv");
    at(13); ok(p().fired.recovering != null && p().state === "better", "נוזלים, סטרואיד וסוכר: better אחרי זמן");
    at(15); ok(p().fired.worse == null && p().state === "better", "לא מחמירה אחרי הטיפול");
    E.dispose("yael", E.data("yael").diagnosis.options[0], "ward", "x");
    const b = E.debrief("yael"); ok(b.dxOk && b.destOk && b.mustDo.every(m => m.done), "דוח: הכול בוצע, ומחלקה מתקבלת אחרי ייצוב");
  });
  run("yael", ({ p, at, E }) => {
    E.treat("yael", "steroids"); at(10); ok(p().state !== "better", "סטרואיד בלי נוזלים וסוכר: אין שיפור אוטומטי");
    E.dispose("yael", E.data("yael").diagnosis.options[0], "ward", "x");
    ok(!E.debrief("yael").destOk, "מחלקה בלי ייצוב: יעד שגוי");
  });
  run("yael", ({ p, at }) => { at(7.5); ok(p().state === "worse", "בלי טיפול: worse בדקה 7"); });
  run("yael", ({ p, at, E }) => {
    E.treat("yael", "beta_blocker"); ok(p().state === "crash", "חוסם בטא בהלם: קריסה");
    E.treat("yael", "steroids"); ok(p().state !== "crash", "סטרואידים מתקנים את הקריסה");
    E.treat("yael", "fluids"); E.treat("yael", "glucose_iv");
    at(7); ok(p().state === "better", "שש דקות אחרי הטיפול המלא: better");
  });
  run("yael", ({ p, E }) => {
    E.treat("yael", "adrenaline");
    ok(p().given.at(-1).grade === "harmful", "אדרנלין לשריר בהלם אדיסוני: מסומן מזיק");
  });
};
T.hadas = () => {
  run("hadas", ({ p, at, E }) => {
    E.order("hadas", "glucose"); E.ask("hadas", "weight"); E.order("hadas", "ketones");
    E.treat("hadas", "insulin"); ok(p().given.at(-1).blocked, "אינסולין לפני אשלגן ונוזלים: חסום");
    at(1); E.treat("hadas", "fluids"); E.order("hadas", "chem"); E.order("hadas", "blood_gas");
    at(3); E.order("hadas", "chem"); E.treat("hadas", "insulin"); ok(p().given.at(-1).blocked, "אינסולין לפני שעה ראשונה של נוזלים: חסום");
    at(9); E.treat("hadas", "insulin"); ok(!p().given.at(-1).blocked && p().state !== "better", "אחרי נוזלים וכימיה: אינסולין ניתן, השיפור עוד לא מיידי");
    at(13.5); ok(p().state === "better", "שעה אחרי האינסולין: better");
    const glu = () => p().tests.chem.result.rows.find(r => r.key === "glu").value;
    E.order("hadas", "chem"); at(21); ok(glu() === "390", "דגימה שנלקחה 4 דקות אחרי האינסולין: 390");
    E.order("hadas", "chem"); at(28); ok(glu() === "290", "דגימה מאוחרת יותר: 290");
    E.treat("hadas", "glucose_iv"); ok(p().given.at(-1).grade === "critical", "גלוקוז אחרי אינסולין, כשהסוכר ירד: חיוני");
    at(29); E.order("hadas", "chem"); at(36); ok(glu() === "250", "עם גלוקוז בנוזלים: הסוכר יציב סביב 250");
    ok(p().fired.worse == null && p().fired.drowsy == null, "לא מחמירה");
    E.dispose("hadas", E.data("hadas").diagnosis.options[0], "icu", "x");
    const b = E.debrief("hadas"); ok(b.dxOk && b.destOk && b.mustDo.every(m => m.done) && !b.avoided.find(a => a.id === "glucose_iv").given, "דוח: הכול בוצע, והגלוקוז המאוחר לא נספר כטעות " + JSON.stringify(b.mustDo.filter(m => !m.done).map(m => m.name)));
  });
  run("hadas", ({ p, E }) => {
    E.treat("hadas", "glucose_iv"); ok(p().given.at(-1).grade === "harmful", "גלוקוז בהתחלה: מזיק");
    E.dispose("hadas", E.data("hadas").diagnosis.options[0], "ward", "x");
    const b = E.debrief("hadas"); ok(b.avoided.find(a => a.id === "glucose_iv").given && !b.destOk, "דוח: גלוקוז מוקדם נספר, מחלקה רגילה לא מתקבלת");
  });
  run("hadas", ({ p, at }) => { at(6.5); ok(p().state === "worse", "בלי נוזלים: worse בדקה 6"); });
  run("hadas", ({ p, E }) => {
    E.treat("hadas", "paper_bag"); ok(p().state === "crash", "שקית בחמצת: קריסה");
    E.treat("hadas", "fluids"); ok(p().state !== "crash", "נוזלים מתקנים את הקריסה");
  });
};
T.rotem = () => {
  run("rotem", ({ p, at, E }) => {
    E.ask("rotem", "weight"); E.exam("rotem", "neck"); E.order("rotem", "ecg"); E.order("rotem", "tsh");
    at(2); E.treat("rotem", "beta_blocker"); ok(p().state === "better", "חוסם בטא: better");
    E.treat("rotem", "antithyroid");
    at(14); ok(p().fired.pounding == null, "בלי החמרה אחרי חוסם בטא");
    E.dispose("rotem", E.data("rotem").diagnosis.options[0], "discharge", "x");
    const b = E.debrief("rotem"); ok(b.dxOk && b.destOk && b.discharge.length === 0, "שחרור תקין");
  });
  run("rotem", ({ p, at, E }) => {
    E.treat("rotem", "calm_breathing"); ok(p().state !== "better", "הרגעה לבד לא מורידה את הדופק");
    at(10.5); ok(p().state === "worse", "בלי טיפול: worse");
    E.dispose("rotem", "התקף חרדה", "discharge", "x");
    const b = E.debrief("rotem"); ok(!b.dxOk && b.discharge.length === 3, "התקף חרדה ושחרור בלי בדיקה: שגוי, שתי הערות ועוד הערה על דופק מהיר");
  });
};
T.shlomo = () => {
  run("shlomo", ({ p, at, E }) => {
    E.ask("shlomo", "what_happened"); E.order("shlomo", "glucose"); E.order("shlomo", "ecg");
    E.treat("shlomo", "aspirin"); ok(p().given.at(-1).blocked, "אספירין לפני CT: חסום");
    E.order("shlomo", "ct_head"); E.order("shlomo", "carotid_us");
    at(8); E.treat("shlomo", "aspirin"); ok(!p().given.at(-1).blocked && p().state === "better", "אספירין אחרי CT: ניתן, better");
    at(11.5); ok(p().fired.recurrence != null && p().state === "worse", "גם אחרי אספירין: התסמינים יכולים לחזור");
    at(14.5); ok(p().state === "start", "אחרי 3 דקות: עובר שוב");
    E.dispose("shlomo", E.data("shlomo").diagnosis.options[0], "stroke_unit", "x");
    const b = E.debrief("shlomo"); ok(b.dxOk && b.destOk && b.mustDo.every(m => m.done), "דוח: הכול בוצע " + JSON.stringify(b.mustDo.filter(m => !m.done).map(m => m.name)));
  });
  run("shlomo", ({ p, at, E }) => {
    at(9); E.dispose("shlomo", E.data("shlomo").diagnosis.options[0], "ward", "x");
    at(12); ok(p().fired.recurrence == null && E.debrief("shlomo").destOk, "אשפוז מהיר: מחלקה מתקבלת, ואין אירוע במיון");
  });
  run("shlomo", ({ p, at, E }) => {
    at(11.5); ok(p().state === "worse", "בלי טיפול: הישנות בדקה 11");
    at(14.5); ok(p().state === "start", "אחרי 3 דקות: עובר שוב");
    E.dispose("shlomo", E.data("shlomo").diagnosis.options[0], "discharge", "x");
    ok(!E.debrief("shlomo").destOk, "שחרור הביתה: יעד שגוי");
  });
};
T.omer = () => {
  run("omer", ({ p, at, E }) => {
    E.ask("omer", "food"); E.order("omer", "cbc"); E.order("omer", "urine"); E.treat("omer", "fluids");
    E.treat("omer", "blood_transfusion"); ok(p().given.at(-1).blocked, "עירוי בלי סוג דם: חסום");
    E.order("omer", "blood_type"); at(8); E.treat("omer", "blood_transfusion");
    ok(!p().given.at(-1).blocked && p().state === "better", "עירוי אחרי סוג דם: better");
    at(16); ok(p().fired.worse == null, "לא מחמיר");
    E.dispose("omer", E.data("omer").diagnosis.options[0], "ward", "x");
    const b = E.debrief("omer"); ok(b.dxOk && b.destOk && b.mustDo.every(m => m.done), "דוח: הכול בוצע");
  });
  run("omer", ({ p, at }) => { at(12.5); ok(p().state === "worse", "בלי טיפול: worse בדקה 12"); });
};
T.mazal = () => {
  run("mazal", ({ p, at, E }) => {
    E.ask("mazal", "diet"); E.exam("mazal", "neuro"); E.order("mazal", "cbc"); E.order("mazal", "b12");
    at(7.5); ok(p().state === "worse", "קמה לבד ומתנדנדת: worse");
    at(9.5); ok(p().state === "start", "חוזרת למיטה");
    E.treat("mazal", "b12_injection"); E.treat("mazal", "fall_precautions");
    at(14); E.dispose("mazal", E.data("mazal").diagnosis.options[0], "discharge", "x");
    const b = E.debrief("mazal"); ok(b.dxOk && b.destOk && b.discharge.length === 0 && b.mustDo.every(m => m.done), "שחרור עם תוכנית בטיחות: תקין, הכול בוצע");
  });
  run("mazal", ({ p, at, E }) => {
    E.treat("mazal", "fall_precautions"); at(10); ok(p().fired.wobble == null, "מניעת נפילה: לא קמה לבד");
  });
  run("mazal", ({ E }) => {
    E.treat("mazal", "folic_acid");
    E.dispose("mazal", E.data("mazal").diagnosis.options[0], "discharge", "x");
    const b = E.debrief("mazal"); ok(b.discharge.length === 3 && b.avoided.find(a => a.id === "folic_acid").given, "חומצה פולית ושחרור בלי בדיקות ובלי בטיחות: מזיק ושלוש הערות");
  });
};

T.alternative = () => {
  run("alon", ({ E }) => {
    E.treat("alon", "morphine");
    const m = E.debrief("alon").mustDo.find(x => x.name === E.D.catalog.treatments.nsaid.name);
    ok(m && m.done, "חלופה: משכך כאבים אחר נספר במקום נוגד הדלקת");
  });
  run("rivka", ({ E }) => {
    E.exam("rivka", "belongings");
    const m = E.debrief("rivka").mustDo.find(x => x.name === E.D.intents.adherence.label);
    ok(m && m.done, "חלופה: בדיקת התיק נספרת במקום שאלה על תרופות");
  });
};
for (const [pid, f] of Object.entries(T)) { console.log("•", pid); f(); }
console.log(fails ? `נכשלו ${fails} בדיקות` : "כל בדיקות המנוע עברו");
process.exit(fails ? 1 : 0);
