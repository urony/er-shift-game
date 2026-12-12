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

def tname(key):
    # "insulin@3" = הטיפול ניתן לפחות 3 דקות משחק לפני הדגימה; "fluids>3" = לפני 3 דקות לפחות
    base, _, lag = key.partition("@")
    base, _, since = base.partition(">")
    n = cat["treatments"][base]["name"] if base in cat["treatments"] else base
    if lag: n += f" (ניתן לפחות {lag} דק' משחק לפני הדגימה)"
    if since: n += f" (לפני {since} דק' משחק לפחות)"
    return n

def rname(ref):
    # "test:chem|treat:x" -> שמות קריאים
    out = []
    for opt in ref.split("|"):
        opt, _, after = opt.partition("@after:")
        kind, _, i = opt.partition(":")
        n = {"test": lambda: cat["tests"][i]["name"], "treat": lambda: tname(i),
             "ask": lambda: "שאלה: " + intents[i]["label"], "exam": lambda: "בדיקה גופנית: " + cat["exams"][i]["name"]}[kind]()
        out.append(n + (f" (בדיקה חדשה אחרי {tname(after)})" if after else ""))
    return " או ".join(out)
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
w("## איך המנוע עובד (חשוב לקריאת התיקים)")
w("")
w("- **זמן:** דקת משחק אחת מייצגת לפעמים דקה ולפעמים שעה רפואית. הודעות שמתארות תהליך ארוך (אינסולין, דיאליזה, עירוי) מסומנות \"במשחק הזמן מקוצר\".")
w("- **תוצאות לפי רגע הדגימה:** תוצאה משקפת את המטופל ברגע שהדגימה נלקחה (או שההדמיה בוצעה), לא ברגע שהתוצאה חוזרת. טיפול שניתן אחרי הדגימה לא משנה אותה. בבדיקות דם הטיפול צריך להינתן לפחות 2 דקות משחק לפני הדגימה, אלא אם כתוב אחרת. התוצאות הקודמות נשמרות בתיק.")
w("- **טיפול תלוי מצב:** טיפול יכול לשנות דירוג לפי המצב (למשל גלוקוז בחמצת קטוטית: מזיק בהתחלה, חיוני כשהסוכר ירד תחת אינסולין). טיפול שנחסם (\"הרוקח עוצר\") לא נכנס לגוף ולא נספר.")
w("- **קריאה לצוות בחירום:** בכל מצב חירום אפשר לקרוא לצוות ההחייאה. הצוות מגיע אחרי כ-40 שניות משחק ומבצע את הפעולה המצילה אם התלמיד עוד לא ביצע. שוק חשמלי בלי קצב שמתאים לשוק נדחה בידי המכשיר.")
w("- **שחרור הביתה:** בכל שחרור המנוע בודק גם מדדים (דופק מעל 110, לחץ סיסטולי מתחת ל-95, ריווי מתחת ל-93%, נשימות מעל 24), מצב שלא התייצב ובדיקות שהוזמנו ועוד לא חזרו. כל אחד מאלה נרשם בדוח כטעות.")
w("- **יעד מותנה:** בחלק מהתיקים יעד מסוים מתקבל רק אם המטופל כבר התייצב (למשל מחלקה פנימית אחרי הלם).")
w("")
w("## ערכי ייחוס במעבדה (מה שהמשחק מציג כתקין)")
w("")
for pid, rows in cat["panels"].items():
    name = cat["tests"].get(pid, {}).get("name", pid)
    w(f"**{name}**: " + "; ".join(f"{r[1]} {r[3]} {r[2]} (ברירת מחדל {r[4]})" for r in rows))
    w("")
nm = {r[0]: r[1] for rows in cat["panels"].values() for r in rows}
for label, key in (("טווחים לנשים בוגרות", "femaleRanges"), ("טווחים לבני נוער (מתחת לגיל 18)", "teenRanges"), ("טווחים לנערות", "teenFemaleRanges")):
    w(f"**{label}**: " + "; ".join(f"{nm[k]} {v}" for k, v in cat.get(key, {}).items()))
    w("")
w("בספירת דם: אם צוין המוגלובין בלי המטוקריט, ההמטוקריט מחושב כפי 3. אם לא צוין מספר הכדוריות, הוא מחושב מההמטוקריט ומגודל הכדורית (MCV), כדי שהספירה תהיה עקבית.")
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
            line += f" | אחרי {tname(tr)}: {r}"
        for ev, r in (x.get("afterEvent") or {}).items():
            line += f" | אחרי האירוע {ev}: {r}"
        if x.get("info"): line += f"  \n  הסבר לתלמיד: {x['info']}"
        w(line)
    for pid, vals in (p.get("panels") or {}).items():
        if not vals: continue
        names = {r[0]: (r[1], r[2]) for r in cat["panels"][pid]}
        w(f"- **{cat['tests'][pid]['name']}** (ערכים ששונו מברירת המחדל; לא בהכרח חריגים): " + ", ".join(f"{names[k][0]} {val} {names[k][1]}" for k, val in vals.items()))
    for tr, pan in (p.get("panelsAfterTreatment") or {}).items():
        for pid, vals in pan.items():
            names = {r[0]: (r[1], r[2]) for r in cat["panels"][pid]}
            w(f"- אחרי {tname(tr)}, {cat['tests'][pid]['name']}: " + ", ".join(f"{names[k][0]} {val}" for k, val in vals.items()))
    w("")
    w("### טיפולים (מה שהתלמיד יכול לתת, ואיך זה מדורג)")
    w("")
    for k, x in sorted(p["treatments"].items(), key=lambda kv: list(GRADE).index(kv[1].get("grade", "optional"))):
        g = GRADE.get(x.get("grade"), x.get("grade"))
        bits = [f"**{cat['treatments'][k]['name']}** ({g})"]
        if x.get("response"): bits.append(f"תגובה: {x['response']}")
        if x.get("requires"):
            bits.append("דורש קודם: " + "; ".join(rname(r) for r in x["requires"]))
        for v in x.get("when", []):
            bits.append(f"**כש{rname(v['if'])}:** {GRADE.get(v.get('grade'), v.get('grade'))}. תגובה: {v.get('response', '')} {('הסבר: ' + v['why']) if v.get('why') else ''}")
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
        if s.get("delayedByMinutes"): cond.append("נדחה ב: " + ", ".join(f"{cat['treatments'][u]['name']} {m} דק'" for u, m in s["delayedByMinutes"].items()))
        if s.get("ifDone"): cond.append("רק אחרי שניתנו גם: " + ", ".join(cat["treatments"][u]["name"] for u in s["ifDone"]))
        if s.get("ifFired"): cond.append("רק אם קודם קרה: " + ", ".join(s["ifFired"]))
        if s.get("unlessFired"): cond.append("לא קורה אחרי: " + ", ".join(s["unlessFired"]))
        if s.get("force"): cond.append("קורה גם אחרי טיפול נכון")
        if s.get("info"): cond.append("הודעה בלבד")
        if s.get("fixWith"): cond.append("מתקנים עם: " + ", ".join(cat["treatments"][u]["name"] for u in s["fixWith"]))
        line = f"- {' · '.join(cond)}: {s['message']}"
        if s.get("vitals"): line += f" (מדדים: {json.dumps(s['vitals'], ensure_ascii=False)})"
        if s.get("emergency"):
            e = s["emergency"]
            line += f" **חירום**: צריך {cat['treatments'][e['needs']]['name']} תוך {e['withinSeconds']} שניות. הצלחה: {e['success']} כישלון: {e['fail']}"
            if e.get("order"): line += f" הסדר הנכון: {e['order']}"
        w(line)
    w("")
    d = p["diagnosis"]
    w("### אבחנה ויעד")
    w("")
    w(f"- **התשובה הנכונה:** {d['options'][0]}")
    w(f"- אפשרויות נוספות ברשימה: {', '.join(d['options'][1:] + d.get('decoys', []))}")
    w(f"- **יעד נכון:** {cat['dispositions'][d['disposition']]}" + (f" (מתקבל גם: {', '.join(cat['dispositions'][a] for a in d['alsoAccept'])})" if d.get("alsoAccept") else "")
      + (f" (מתקבל רק אחרי ייצוב: {', '.join(cat['dispositions'][a] for a in d['acceptIfBetter'])})" if d.get("acceptIfBetter") else ""))
    if p.get("dischargeRequires"):
        r = p["dischargeRequires"]
        w(f"- תנאי לשחרור: בדיקות {', '.join(cat['tests'][t]['name'] for t in r.get('tests', []))}; טיפול אחד מ: {', '.join(cat['treatments'][t]['name'] for t in r.get('anyTreatment', []))}"
          + "".join(f"; וגם {' או '.join(rname(a) for a in c['any'])}" for c in r.get("checks", [])) + ". (בנוסף: בדיקת המדדים הכללית בכל שחרור.)")
    w("")
    db = p["debrief"]
    w("### דוח סיום: מה חובה, ממה להימנע, נקודות לימוד")
    w("")
    for m in db["mustDo"]:
        w(f"- חובה: {rname(m['action'])}" + (f" (או {rname(m['alternative'])})" if m.get("alternative") else "") + (f" (תוך {m['withinMinutes']} דק')" if m.get("withinMinutes") else "") + f": {m['why']}")
    w("- להימנע: " + ", ".join(cat["treatments"][a]["name"] for a in db["mustAvoid"]))
    for tp in db["teachingPoints"]:
        w(f"- נקודת לימוד: {tp}")
    w("- קישור לתוכנית הלימודים: " + ", ".join(db["curriculumLinks"]))
    w("")

dest = ROOT / "docs" / ("לביקורת רפואית - " + ("מטופלים חדשים" if only else "כל המטופלים") + ".md")
dest.write_text("\n".join(out) + "\n", encoding="utf-8")
print("ok:", dest.name, len(out), "lines")
