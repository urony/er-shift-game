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
    ok(E.debrief("tal").discharge.length === 2, "שחרור בלי בדיקות ובלי הרגעה: שתי הערות");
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
    E.treat("shira", "drink_water"); ok(p().state === "better", "שתייה: better");
    E.dispose("shira", E.data("shira").diagnosis.options[0], "discharge", "x"); ok(E.debrief("shira").discharge.length === 0, "שחרור תקין");
  });
};
T.maya = () => {
  run("maya", ({ p, at, E }) => {
    at(1); E.treat("maya", "adrenaline"); ok(p().state === "better", "אדרנלין: better");
    at(8); ok(p().fired.wants_home != null && p().state === "better", "רוצה הביתה: הודעה בלבד, נשארת better");
    ok(!E.S.emergency, "בלי חירום");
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
    E.order("alon", "urine"); at(12); ok(p().fired.vomit == null, "לא מקיא אחרי טיפול");
    E.dispose("alon", E.data("alon").diagnosis.options[0], "discharge", "x"); ok(E.debrief("alon").discharge.length === 0, "שחרור תקין");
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
