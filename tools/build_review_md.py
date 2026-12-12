# מפיק קובץ Markdown אחד עם כל התוכן הרפואי של המטופלים, לביקורת רפואית חיצונית (למשל ChatGPT).
# הרצה: python -X utf8 tools/build_review_md.py [מזהה מזהה ...]   (בלי מזהים: כל המטופלים)
import json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
load = lambda p: json.loads(p.read_text(encoding="utf-8"))
cat = load(ROOT / "data/catalog.json")
intents = load(ROOT / "data/intents.json")["intents"]
patients = [load(f) for f in sorted((ROOT / "patients").glob("*.json"))]
only = sys.argv[1:]
if only:
    patients = [p for p in patients if p["id"] in only]

GRADE = {"critical": "חיוני", "helpful": "מועיל", "partial": "עוזר חלקית", "context": "תלוי הקשר",
         "optional": "אפשרי", "unneeded": "מיותר", "harmful": "מזיק"}
URG = {1: "1 (מיידי)", 2: "2 (דחוף)", 3: "3 (דחוף פחות)", 4: "4 (לא דחוף)", 5: "5"}
SEX = {"male": "זכר", "female": "נקבה"}
out = []
w = out.append

w("# חדר מיון: כל התוכן הרפואי של המטופלים, לביקורת")
w("")
w("## הנחיה למבקר")
w("")
w("זהו משחק הדמיה לתלמידי תיכון במגמת מדעי הבריאות (מערכות רפואיות, ישראל). התלמיד הוא \"רופא במיון\": שואל, בודק, מזמין בדיקות, נותן טיפולים, קובע אבחנה ויעד. "
  "המשחק הוא כלי לימודי ולא כלי קליני, אבל חשוב שהתוכן יהיה נכון רפואית ועקבי.")
w("")
w("בקשה: עבור כל מטופל, בדקו ודווחו על:")
w("1. טעויות רפואיות (פיזיולוגיה, ערכי מעבדה, תוצאות בדיקות, תגובה לטיפול, זמנים).")
w("2. דירוג טיפולים שגוי (חיוני / מועיל / מיותר / מזיק) או הסבר שגוי.")
w("3. חוסר עקביות בין הסיפור, הבדיקה, המעבדה והטיפול.")
w("4. דברים חשובים שחסרים, ברמה של תלמיד תיכון (לא ברמת מומחה).")
w("5. ניסוחים שעלולים ללמד משהו לא נכון.")
w("")
w("כללים קבועים של המשחק (לא לתקן אותם): בטקסט לתלמידים לא מופיעים שמות מסחריים או גנריים של תרופות, רק קבוצה או פעולה (חריג: אספירין). "
  "מינונים לא מופיעים. מחלות נבחרו מתוך תוכנית הלימודים. ערכים שלא צוינו בטבלת מעבדה מוצגים כתקינים.")
w("")
w("בכל ממצא כתבו: מטופל, סעיף, מה כתוב, מה נכון, ועד כמה זה חשוב (קריטי / בינוני / קטן).")
w("")
w("## ערכי ייחוס במעבדה (מה שהמשחק מציג כתקין)")
w("")
for pid, rows in cat["panels"].items():
    name = cat["tests"].get(pid, {}).get("name", pid)
    w(f"**{name}**: " + "; ".join(f"{r[1]} {r[3]} {r[2]} (ברירת מחדל {r[4]})" for r in rows))
    w("")

for p in patients:
    w("---")
    w("")
    w(f"## {p['name']}, {p['age']}, {SEX.get(p['sex'], p['sex'])}")
    w("")
    w(f"- **האבחנה האמיתית:** {p['hiddenDiagnosis']}")
    w(f"- **דחיפות אמיתית:** {URG.get(p['trueUrgency'], p['trueUrgency'])}")
    t = p["triage"]
    w(f"- **בטריאז':** {t['complaint']}. הערת האחות: {t['nurseNote']}")
    v = p["vitals"]
    w(f"- **מדדים בהגעה:** דופק {v['hr']}{' (' + v['hrNote'] + ')' if v.get('hrNote') else ''}, לחץ דם {v['bp']}, נשימות {v['rr']}, ריווי {v['spo2']}%, חום {v['temp']}")
    if p.get("betterVitals"):
        b = p["betterVitals"]
        w(f"- **מדדים אחרי טיפול נכון:** דופק {b['hr']}, לחץ דם {b['bp']}, נשימות {b['rr']}, ריווי {b['spo2']}%, חום {b['temp']}")
    w(f"- **דמות:** {p['persona']['character']} סוד: {p['persona']['secret']}")
    if p.get("companion"):
        w(f"- **מלווה:** {p['companion']['name']}, {p['companion']['role']}")
    w(f"- **משפט פתיחה:** {p['openingLine']}")
    w("")
    w("### תשובות לשאלות")
    w("")
    for k, a in p["history"].items():
        extra = []
        if a.get("companionAdds"): extra.append(f"המלווה מוסיף: {a['companionAdds']}")
        if a.get("privateAnswer"): extra.append(f"בשיחה פרטית: {a['privateAnswer']}")
        mark = " **[מפתח]**" if a.get("critical") else (" [חשוב]" if a.get("key") else "")
        w(f"- {intents.get(k, {}).get('label', k)}{mark}: {a['answer']}" + (" | " + " | ".join(extra) if extra else ""))
    if p.get("recovery", {}).get("history"):
        w("")
        w("אחרי התאוששות:")
        for k, a in p["recovery"]["history"].items():
            w(f"- {intents.get(k, {}).get('label', k)}: {a['answer']}")
    w("")
    w("### בדיקה גופנית")
    w("")
    for k, x in p["exam"].items():
        w(f"- {cat['exams'][k]['name'] if isinstance(cat['exams'][k], dict) else cat['exams'][k]}: {x}")
    w("")
    w("### בדיקות")
    w("")
    for k, x in p["tests"].items():
        line = f"- **{cat['tests'][k]['name']}**: {x['result']}"
        for tr, r in (x.get("afterTreatment") or {}).items():
            line += f" | אחרי {cat['treatments'][tr]['name']}: {r}"
        if x.get("info"): line += f"  \n  הסבר לתלמיד: {x['info']}"
        w(line)
    for pid, vals in (p.get("panels") or {}).items():
        if not vals: continue
        names = {r[0]: (r[1], r[2]) for r in cat["panels"][pid]}
        w(f"- **{cat['tests'][pid]['name']}** (רק ערכים שונים מהתקין): " + ", ".join(f"{names[k][0]} {val} {names[k][1]}" for k, val in vals.items()))
    for tr, pan in (p.get("panelsAfterTreatment") or {}).items():
        for pid, vals in pan.items():
            names = {r[0]: (r[1], r[2]) for r in cat["panels"][pid]}
            w(f"- אחרי {cat['treatments'][tr]['name']}, {cat['tests'][pid]['name']}: " + ", ".join(f"{names[k][0]} {val}" for k, val in vals.items()))
    w("")
    w("### טיפולים (מה שהתלמיד יכול לתת, ואיך זה מדורג)")
    w("")
    for k, x in sorted(p["treatments"].items(), key=lambda kv: list(GRADE).index(kv[1].get("grade", "optional"))):
        g = GRADE.get(x.get("grade"), x.get("grade"))
        bits = [f"**{cat['treatments'][k]['name']}** ({g})"]
        if x.get("response"): bits.append(f"תגובה: {x['response']}")
        if x.get("requires"):
            bits.append("דורש קודם: " + ", ".join(x["requires"]))
        if x.get("vitals"): bits.append(f"מדדים: {json.dumps(x['vitals'], ensure_ascii=False)}")
        if x.get("recoverWith"): bits.append(f"קריסה, מתקנים עם: {cat['treatments'][x['recoverWith']]['name']}")
        if x.get("info"): bits.append(f"הסבר: {x['info']}")
        if x.get("why"): bits.append(f"למה לא: {x['why']}")
        w("- " + " | ".join(bits))
    w("")
    w("### ציר זמן (מה קורה אם לא מטפלים)")
    w("")
    for s in p["timeline"]:
        cond = []
        if s.get("afterTreatment"): cond.append(f"{s['afterMinutes']} דק' אחרי {cat['treatments'][s['afterTreatment']]['name']}")
        elif s.get("afterMinutes") is not None: cond.append(f"דקה {s['afterMinutes']}")
        if s.get("unlessDone"): cond.append("אלא אם ניתן: " + ", ".join(cat["treatments"][u]["name"] for u in s["unlessDone"]))
        line = f"- {' · '.join(cond)}: {s['message']}"
        if s.get("vitals"): line += f" (מדדים: {json.dumps(s['vitals'], ensure_ascii=False)})"
        if s.get("emergency"):
            e = s["emergency"]
            line += f" **חירום**: צריך {e['needs']} תוך {e['withinSeconds']} שניות."
        w(line)
    w("")
    d = p["diagnosis"]
    w("### אבחנה ויעד")
    w("")
    w(f"- **התשובה הנכונה:** {d['options'][0]}")
    w(f"- אפשרויות נוספות ברשימה: {', '.join(d['options'][1:] + d.get('decoys', []))}")
    w(f"- **יעד נכון:** {cat['dispositions'][d['disposition']]}" + (f" (מתקבל גם: {', '.join(cat['dispositions'][a] for a in d['alsoAccept'])})" if d.get("alsoAccept") else ""))
    if p.get("dischargeRequires"):
        r = p["dischargeRequires"]
        w(f"- תנאי לשחרור: בדיקות {', '.join(cat['tests'][t]['name'] for t in r.get('tests', []))}; טיפול אחד מ: {', '.join(cat['treatments'][t]['name'] for t in r.get('anyTreatment', []))}")
    w("")
    db = p["debrief"]
    w("### דוח סיום: מה חובה, ממה להימנע, נקודות לימוד")
    w("")
    for m in db["mustDo"]:
        w(f"- חובה: {m['action']}" + (f" (תוך {m['withinMinutes']} דק')" if m.get("withinMinutes") else "") + f": {m['why']}")
    w("- להימנע: " + ", ".join(cat["treatments"][a]["name"] for a in db["mustAvoid"]))
    for tp in db["teachingPoints"]:
        w(f"- נקודת לימוד: {tp}")
    w("- קישור לתוכנית הלימודים: " + ", ".join(db["curriculumLinks"]))
    w("")

dest = ROOT / "docs" / ("לביקורת רפואית - " + ("מטופלים חדשים" if only else "כל המטופלים") + ".md")
dest.write_text("\n".join(out) + "\n", encoding="utf-8")
print("ok:", dest.name, len(out), "lines")
