# בדיקת שלמות: כל מזהה בתיקי המטופלים קיים בקטלוג ובבנק השאלות.
# הרצה: python tools/validate.py
import json, pathlib, sys

sys.stdout.reconfigure(encoding="utf-8")
root = pathlib.Path(__file__).resolve().parent.parent
load = lambda p: json.loads(p.read_text(encoding="utf-8"))
catalog = load(root / "data" / "catalog.json")
intents = load(root / "data" / "intents.json")["intents"]
events = load(root / "data" / "events.json")["events"]
patients = [load(p) for p in sorted((root / "patients").glob("*.json"))]
errors = []

def check(ids, allowed, where):
    for i in ids:
        if i not in allowed:
            errors.append(f"{where}: מזהה לא מוכר '{i}'")

# אבחנות הסחה: אסור שתהיה אבחנה אמיתית של מטופל כלשהו, אחרת היא מסגירה מי עוד יגיע
true_dx = {p["diagnosis"]["options"][0] for p in patients}
for p in patients:
    for x in p["diagnosis"].get("decoys", []):
        if x in true_dx or x in p["diagnosis"]["options"]:
            errors.append(f"{p['id']}.decoys: '{x}' היא אבחנה אמיתית במשחק או כפולה")

for p in patients:
    n = p["id"]
    check(p["history"], intents, f"{n}.history")
    check(p.get("recovery", {}).get("history", {}), intents, f"{n}.recovery")
    check(p["exam"], catalog["exams"], f"{n}.exam")
    check(p["tests"], catalog["tests"], f"{n}.tests")
    check(p["treatments"], catalog["treatments"], f"{n}.treatments")
    check([p["diagnosis"]["disposition"]], catalog["dispositions"], f"{n}.disposition")
    check(p["debrief"]["mustAvoid"], p["treatments"], f"{n}.mustAvoid")
    for m in p["debrief"]["mustDo"]:
        for action in [m["action"]] + ([m["alternative"]] if m.get("alternative") else []):
            kind, i = action.split(":")
            table = {"test": {**p["tests"], **p.get("panels", {})}, "treat": p["treatments"], "ask": p["history"], "exam": p["exam"]}[kind]
            check([i], table, f"{n}.mustDo")
    def check_req(req, where):
        for option in req.split("|"):  # a|b = מספיק אחד מהם
            option, _, after = option.partition("@after:")  # test:coag@after:heparin
            if after:
                check([after], catalog["treatments"], f"{where}@after")
            kind, i = option.split(":")
            i = i.split(">")[0]  # treat:fluids>3 = ניתן לפני 3 דקות לפחות
            table = {"test": catalog["tests"], "treat": catalog["treatments"],
                     "ask": p["history"], "exam": catalog["exams"]}[kind]
            check([i], table, where)
    for t, v in p["treatments"].items():
        for req in v.get("requires", []):
            check_req(req, f"{n}.{t}.requires")
        for w in v.get("when", []):
            check_req(w["if"], f"{n}.{t}.when")
            if w.get("grade") not in (None, "critical", "helpful", "optional", "partial", "unneeded", "harmful", "context"):
                errors.append(f"{n}.{t}.when: דירוג לא מוכר {w.get('grade')}")
    for c in (p.get("dischargeRequires") or {}).get("checks", []):
        for req in c["any"]:
            check_req(req, f"{n}.dischargeRequires.checks")
    for k in p.get("panelsAfterTreatment", {}):
        tid = k.split("@")[0]
        if tid not in catalog["treatments"] and tid not in catalog["panels"]:
            errors.append(f"{n}.panelsAfterTreatment: מזהה לא מוכר '{k}'")
    for a in p["diagnosis"].get("alsoAccept", []) + p["diagnosis"].get("acceptIfBetter", []):
        check([a], catalog["dispositions"], f"{n}.disposition")
        if "recoverWith" in v:
            check([v["recoverWith"]], catalog["treatments"], f"{n}.{t}.recoverWith")
    for step in p["timeline"]:
        check(step.get("unlessDone", []), catalog["treatments"], f"{n}.timeline.{step['id']}")
        check(step.get("ifFired", []) + step.get("unlessFired", []), [s["id"] for s in p["timeline"]], f"{n}.timeline.{step['id']}.ifFired")
        check(step.get("ifDone", []), catalog["treatments"], f"{n}.timeline.{step['id']}.ifDone")
        if "afterTreatment" in step:
            check([step["afterTreatment"]], catalog["treatments"], f"{n}.timeline.{step['id']}")
        if "emergency" in step:
            check([step["emergency"]["needs"]], catalog["treatments"], f"{n}.timeline.{step['id']}")

for p in patients:
    n = p["id"]
    fixed = {k: v for k, v in intents.items() if not v.get("dynamic")}  # שאלות דינמיות נענות לפי מצב המטופל
    for label, have, need in [("שאלות", p["history"], fixed), ("אזורי בדיקה", p["exam"], catalog["exams"])]:
        missing = [i for i in need if i not in have]
        if missing:
            errors.append(f"{n}: חסרות {label}: {missing}")
    if "statusLines" not in p:
        print(f"הערה: ל{p['name']} עוד אין תשובות 'מה שלומך' לפי מצב (statusLines)")
    for panel, values in p["panels"].items():
        check([panel], catalog["panels"], f"{n}.panels")
        check(values, [row[0] for row in catalog["panels"].get(panel, [])], f"{n}.panels.{panel}")

# בנק השאלות לתלמיד: כל שאלה מוכרת מופיעה בדיוק בקבוצה אחת
game = load(root / "data" / "game.json")
bank = [i for g in game["questionBank"]["groups"] for i in g["intents"]]
check(bank, intents, "questionBank")
dups = {i for i in bank if bank.count(i) > 1}
if dups: errors.append(f"questionBank: שאלות כפולות {sorted(dups)}")
if set(intents) - set(bank): errors.append(f"questionBank: חסרות {sorted(set(intents) - set(bank))}")

ids = {p["id"] for p in patients}
for e in events:
    if "patient" in e:
        check([e["patient"]], ids, f"event.{e['id']}")

# תמונות ונקודות לחיצה: כל מטופל מוכן צריך את כל התמונות שהוא מפנה אליהן, ושמונה נקודות על הגוף
regions = ["head", "eyes", "mouth", "neck", "chest", "abdomen", "arms", "legs"]
for p in patients:
    m = p.get("media", {})
    if not m.get("images", {}).get("start"):
        continue
    names = list(m["images"].values()) + ([m["companionImage"]] if m.get("companionImage") else [])
    for n in names:
        if not (root / "assets" / "img" / f"{n}.webp").exists():
            errors.append(f"{p['id']}: חסרה תמונה {n}.webp")
    hs = m.get("hotspots", {})
    if set(hs) != set(regions):
        errors.append(f"{p['id']}: נקודות לחיצה לא מלאות {sorted(set(regions) ^ set(hs))}")
    if any(not (0 <= v <= 100) for xy in hs.values() for v in xy):
        errors.append(f"{p['id']}: נקודת לחיצה מחוץ לתמונה")
    if any(e.get("emergency") for e in p["timeline"]) and "arrest" not in m["images"] and p["id"] != "shimon":
        errors.append(f"{p['id']}: יש מצב חירום בלי תמונת arrest")

# תחומים וקישור לכיתה
topics = load(root / "data" / "topics.json")["topics"]
placed = [i for x in topics for i in x["patients"]]
if sorted(placed) != sorted(ids): errors.append(f"topics: כל מטופל צריך להופיע בתחום אחד בדיוק {sorted(set(placed) ^ ids)}")
if sorted(game["linkOrder"]) != sorted(ids): errors.append(f"linkOrder: לא תואם למטופלים {sorted(set(game['linkOrder']) ^ ids)}")

for p in patients:
    print(f"{p['name']}: {len(p['history'])} תשובות, {len(p['exam'])} ממצאים בבדיקה, "
          f"{len(p['tests'])} בדיקות מותאמות, {len(p['treatments'])} טיפולים עם תגובה")
print(f"בנק שאלות: {len(intents)} | הפרעות: {len(events)}")
if errors:
    print("\n".join(errors))
    sys.exit(1)
print("תקין: אין מזהים שבורים.")
