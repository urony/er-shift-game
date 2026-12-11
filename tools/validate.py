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
        kind, i = m["action"].split(":")
        table = {"test": {**p["tests"], **p.get("panels", {})}, "treat": p["treatments"], "ask": p["history"]}[kind]
        check([i], table, f"{n}.mustDo")
    for t, v in p["treatments"].items():
        for req in v.get("requires", []):
            for option in req.split("|"):  # a|b = מספיק אחד מהם
                kind, i = option.split(":")
                table = {"test": catalog["tests"], "treat": catalog["treatments"],
                         "ask": p["history"], "exam": catalog["exams"]}[kind]
                check([i], table, f"{n}.{t}.requires")
        if "recoverWith" in v:
            check([v["recoverWith"]], catalog["treatments"], f"{n}.{t}.recoverWith")
    for step in p["timeline"]:
        check(step.get("unlessDone", []), catalog["treatments"], f"{n}.timeline.{step['id']}")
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

for p in patients:
    print(f"{p['name']}: {len(p['history'])} תשובות, {len(p['exam'])} ממצאים בבדיקה, "
          f"{len(p['tests'])} בדיקות מותאמות, {len(p['treatments'])} טיפולים עם תגובה")
print(f"בנק שאלות: {len(intents)} | הפרעות: {len(events)}")
if errors:
    print("\n".join(errors))
    sys.exit(1)
print("תקין: אין מזהים שבורים.")
