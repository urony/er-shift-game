# בונה את אתר המורה: קובץ HTML אחד שעובד בלי אינטרנט, שנבנה מתוך אותם קובצי הנתונים של המשחק,
# ולכן תמיד מעודכן למשחק. הרצה: python tools/build_teacher.py  ->  teachers.html
import base64, html, io, json, pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
load = lambda p: json.loads(p.read_text(encoding="utf-8"))
catalog = load(root / "data" / "catalog.json")
intents = load(root / "data" / "intents.json")["intents"]
game = load(root / "data" / "game.json")
topics = load(root / "data" / "topics.json")["topics"]
patients = [load(p) for p in sorted((root / "patients").glob("*.json"))]
patients = [p for p in patients if p.get("media", {}).get("images", {}).get("start")]

TREAT, TEST, EXAM = catalog["treatments"], catalog["tests"], catalog["exams"]
DISPO = catalog["dispositions"]
GRADES = [  # סדר התצוגה, תווית, צבע, הסבר קצר
    ("critical", "חיוני", "g-critical", "בלי זה המטופל לא מקבל את הטיפול שמציל אותו"),
    ("helpful", "מועיל", "g-helpful", "עוזר, אבל לא מכריע"),
    ("partial", "חלקי", "g-neutral", "עוזר רק חלקית"),
    ("context", "תלוי מצב", "g-neutral", "נכון בשלב אחד ולא נכון באחר"),
    ("optional", "לא הכרחי", "g-neutral", "מותר, אבל לא משנה"),
    ("unneeded", "מיותר", "g-unneeded", "אין צורך, ולפעמים מבזבז זמן"),
    ("harmful", "מזיק", "g-harmful", "מחמיר את המצב או מסכן"),
]
GL = {g[0]: g for g in GRADES}

esc = lambda s: html.escape(str(s), quote=True)
LATIN = re.compile(r"[A-Za-z0-9][A-Za-z0-9\-/.+%µ³⁶]*(?: [A-Za-z0-9][A-Za-z0-9\-/.+%µ³⁶]*)*")


def t(s):
    """טקסט בטוח ל-HTML, עם הפרדה של מילים באנגלית ומספרים כדי שהכיוון לא יתבלגן."""
    s = str(s)
    out, pos = [], 0
    for m in LATIN.finditer(s):                       # מסמנים לפני ההמרה, כדי שלא לשבור את &quot; וכדומה
        out.append(esc(s[pos:m.start()]) + f"<bdi>{esc(m.group(0))}</bdi>")
        pos = m.end()
    return "".join(out) + esc(s[pos:])


def tname(key):
    """'insulin@3' / 'fluids>3' -> שם הטיפול עם הסבר הזמן."""
    base, _, lag = key.partition("@")
    base, _, since = base.partition(">")
    n = TREAT[base]["name"]
    if lag:
        n += f" (ניתן לפחות {lag} דק׳ משחק לפני הדגימה)"
    if since:
        n += f" (לפני {since} דק׳ משחק לפחות)"
    return n


def name_of(ref):
    """'test:coag' -> שם הבדיקה בעברית. תומך גם ב-a|b וב-x@after:y."""
    out = []
    for opt in ref.split("|"):
        base, _, after = opt.partition("@after:")
        kind, _, i = base.partition(":")
        n = {"test": lambda: TEST[i]["name"], "treat": lambda: tname(i),
             "ask": lambda: intents[i]["label"], "exam": lambda: EXAM[i]["name"]}[kind]()
        out.append(n + (f" (חדשה, אחרי {TREAT[after]['name']})" if after else ""))
    return " או ".join(out)


KIND_HE = {"ask": "שאלה", "test": "בדיקה", "treat": "טיפול", "exam": "בדיקה גופנית"}


def ref_he(ref):
    first = ref.split("|")[0].partition(":")[0]
    return f"{KIND_HE[first]}: {name_of(ref)}"


def why_link(text, label="הסבר רפואי"):
    if not text:
        return ""
    return f'<details class="why"><summary>{label}</summary><p>{t(text)}</p></details>'


def thumb(name, size=(360, 270)):
    from PIL import Image
    im = Image.open(root / "assets" / "img" / f"{name}.webp").convert("RGB")
    im.thumbnail(size)
    b = io.BytesIO()
    im.save(b, "WEBP", quality=72)
    return "data:image/webp;base64," + base64.b64encode(b.getvalue()).decode()


# ---------- מטופל ----------
def mustdo_why(p):
    """הסבר לפי מה שכתוב ב'מה היה צריך לעשות' בדוח."""
    return {m["action"]: m for m in p["debrief"]["mustDo"]}


def sec(title, body, cls="", open_=True, sid=None):
    return (f'<details class="sec {cls}"{" open" if open_ else ""}{f" id={chr(34)}{sid}{chr(34)}" if sid else ""}>'
            f'<summary><h3>{t(title)}</h3></summary><div class="secbody">{body}</div></details>')


def render_patient(p):
    pid = p["id"]
    md = mustdo_why(p)
    comp = p.get("companion")
    img = thumb(p["media"]["images"]["start"])
    urg = p["trueUrgency"]
    urg_col = "אדום" if urg <= 2 else "צהוב" if urg == 3 else "ירוק"
    v = p["vitals"]
    o = []
    o.append(f'<section class="patient" id="p-{pid}" hidden>')
    o.append(f'<div class="phead"><img src="{img}" alt="{esc(p["name"])}">'
             f'<div><h2>{t(p["name"])}, {p["age"]}</h2><p class="headline">{t(p["headline"])}</p>'
             f'<p class="dx"><b>מה באמת קורה:</b> {t(p["hiddenDiagnosis"])}</p>'
             f'<p class="meta">דחיפות רפואית {urg} מתוך 5 (1 הכי דחוף; בקירוב: {urg_col}) · מגיע בדקה {p["arrivalMinute"]} של התורנות'
             f'{" · עם " + t(comp["name"] + ", " + comp["role"]) if comp else ""}</p></div></div>')

    jump = "".join(f'<a href="#{pid}" data-jump="{pid}-{k}">{lbl}</a>' for k, lbl in
                   [("route", "המסלול הנכון"), ("time", "מהלך התורנות"), ("ask", "שאלות"), ("exam", "בדיקה גופנית"), ("test", "בדיקות עזר"), ("treat", "טיפולים"), ("end", "סיום"), ("teach", "למידה")])
    o.append(f'<nav class="jump" aria-label="קפיצה לחלק">{jump}</nav>')
    # תקציר
    o.append(sec("תקציר", f"""
<div class="kv">
<div><b>מה אומרים בטריאז׳</b>{t(p["triage"]["complaint"])}</div>
<div><b>האחות בטריאז׳</b>{t(p["triage"]["nurseNote"])}</div>
<div><b>מדדים בכניסה</b>דופק {v["hr"]}{(" (" + t(v["hrNote"]) + ")") if v.get("hrNote") else ""} · לחץ דם <bdi>{v["bp"]}</bdi> · נשימות {v["rr"]} · ריווי {v["spo2"]}% · חום {v["temp"]}</div>
<div><b>דמות המטופל</b>{t(p["persona"]["character"])}</div>
<div><b>איך הוא מדבר</b>{t(p["persona"]["speech"])}</div>
<div><b>מה הוא מסתיר</b>{t(p["persona"]["secret"])}</div>
<div><b>איך הסיפור מתפתח</b>{t(p["persona"]["arc"])}</div>
{('<div><b>המלווה</b>' + t(comp["character"]) + '</div>') if comp else ''}
</div>""", sid=f"{pid}-sum"))

    # מסלול נכון
    rows = []
    for m in p["debrief"]["mustDo"]:
        alt = f' <span class="alt">(במקום זה נספר גם: {t(name_of(m["alternative"]))})</span>' if m.get("alternative") else ""
        within = f' <span class="when">עד דקה {m["withinMinutes"]} מההגעה</span>' if m.get("withinMinutes") else ""
        rows.append(f'<li><b>{t(ref_he(m["action"]))}</b>{within}{alt}<div class="note">{t(m["why"])}</div></li>')
    avoid = []
    for a in p["debrief"]["mustAvoid"]:
        w = (p["treatments"].get(a) or {}).get("why", "")
        avoid.append(f'<li><b>{t(TREAT[a]["name"])}</b>{("<div class=" + chr(34) + "note" + chr(34) + ">" + t(w) + "</div>") if w else ""}</li>')
    dr = p.get("dischargeRequires")
    dis = ""
    if dr:
        dis = (f'<h4>אם משחררים הביתה</h4><ul class="plain"><li>חייבים: {t(", ".join(name_of("test:" + x) for x in dr["tests"]))}</li>'
               f'<li>רצוי: {t(", ".join(name_of("test:" + x) for x in dr["recommended"]))}</li>'
               f'<li>וגם טיפול: {t(" או ".join(TREAT[x]["name"] for x in dr["anyTreatment"]))}</li>'
               + "".join(f'<li>וגם: {t(" או ".join(name_of(a) for a in c["any"]))}</li>' for c in dr.get("checks", []))
               + '<li class="note">בכל שחרור המשחק בודק גם: מצב שהתייצב, מדדים סבירים (דופק עד 110, לחץ סיסטולי מ-95, ריווי מ-93%, נשימות עד 24), ושכל תוצאה שהוזמנה חזרה.</li>'
               f'<li class="note">בלי בדיקה: "{t(dr["ifMissingTests"])}"</li><li class="note">בלי טיפול: "{t(dr["ifMissingTreatment"])}"</li></ul>')
    o.append(sec("המסלול הנכון", f'<h4>מה צריך לעשות</h4><ol class="route">{"".join(rows)}</ol>'
                 f'<h4>ממה להימנע</h4><ul class="avoid">{"".join(avoid)}</ul>{dis}', sid=f"{pid}-route"))

    # מהלך התורנות
    ev = []
    for e in p["timeline"]:
        cond = []
        if e.get("afterTreatment"):
            cond.append(f'{e["afterMinutes"]} דקות אחרי: {name_of("treat:" + e["afterTreatment"])}')
        else:
            cond.append(f'{e["afterMinutes"]} דקות אחרי שהמטופל הגיע')
        if e.get("unlessDone"):
            cond.append("אלא אם ניתן: " + " או ".join(TREAT[x]["name"] for x in e["unlessDone"]))
        if e.get("delayedByMinutes"):
            cond.append("נדחה אם ניתן: " + ", ".join(f'{TREAT[x]["name"]} (ב-{m} דק׳)' for x, m in e["delayedByMinutes"].items()))
        if e.get("ifDone"):
            cond.append("רק אחרי שניתנו גם: " + ", ".join(TREAT[x]["name"] for x in e["ifDone"]))
        if e.get("ifFired"):
            cond.append("רק אם קודם קרה האירוע הקודם")
        if e.get("unlessFired"):
            cond.append("לא קורה אם המטופל כבר התייצב")
        if e.get("force"):
            cond.append("קורה גם אחרי טיפול נכון")
        extra = ""
        if e.get("emergency"):
            em = e["emergency"]
            extra += (f'<div class="em"><b>מצב חירום:</b> צריך {t(TREAT[em["needs"]]["name"])} תוך {em["withinSeconds"]} שניות.'
                      f'<br>הצלחה: {t(em["success"])}<br>כישלון: {t(em["fail"])}'
                      + (f'<br>הסדר הנכון: {t(em["order"])}' if em.get("order") else "")
                      + '<br><span class="note">אפשר גם לקרוא לצוות ההחייאה: הוא מגיע אחרי כ-40 שניות ומבצע את הפעולה.</span></div>')
        if e.get("fixWith"):
            extra += f'<div class="note">מתקנים עם: {t(" או ".join(TREAT[x]["name"] for x in e["fixWith"]))}</div>'
        if e.get("state") == "worse":
            extra += '<div class="note">המטופל מחמיר.</div>'
        ev.append(f'<li><span class="when">{t("; ".join(cond))}</span><div>{t(e["message"])}</div>{extra}</li>')
    rec = p.get("recovery")
    recx = (f'<p class="note">אחרי {t(name_of("treat:" + rec["trigger"]))} המטופל מתעורר תוך {rec["delayMinutes"]} דקות ופתאום אפשר לדבר איתו: '
            f'"{t(rec["openingLine"])}"</p>') if rec else ""
    o.append(sec("מה קורה במהלך התורנות", f'<p class="note">אם לא מטפלים, ההתפתחויות האלה קורות לבד. כל שורה היא אירוע אחד.</p><ul class="timeline">{"".join(ev)}</ul>{recx}', sid=f"{pid}-time"))

    # שאלות
    bank_order = [i for g in game["questionBank"]["groups"] for i in g["intents"]]
    ids = [i for i in bank_order if i in p["history"]] + [i for i in p["history"] if i not in bank_order]
    rows = []
    for i in ids:
        h = p["history"][i]
        why = md.get(f"ask:{i}", {}).get("why")
        key = '<span class="badge key">שאלת מפתח</span>' if h.get("key") else ""
        ans = f'<div class="ans"><b>עונה:</b> {t(h["answer"])}</div>'
        if h.get("companionAdds"):
            ans += f'<div class="ans"><b>{t(comp["name"]) if comp else "המלווה"} מוסיף:</b> {t(h["companionAdds"])}</div>'
        rows.append(f'<li class="{"keyrow" if h.get("key") else ""}"><div class="q"><b>{t(intents[i]["label"])}</b> {key}</div>{ans}{why_link(why)}</li>')
    o.append(sec(f"שאלות ({len(ids)})", f'<p class="note">התלמידים מנסחים בחופשיות, וההתאמה לשאלה נעשית אוטומטית. מה שלא מופיע כאן מקבל תשובה כללית.</p><ul class="rows">{"".join(rows)}</ul>', open_=False, sid=f"{pid}-ask"))

    # בדיקה גופנית
    rows = []
    for k, e in EXAM.items():
        txt = p["exam"].get(k)
        if k == "belongings" and not txt:
            continue
        rows.append(f'<li><div class="q"><b>{t(e["name"])}</b></div><div class="ans">{t(txt) if txt else t(e["default"])}'
                    f'{"" if txt else " <span class=" + chr(34) + "badge" + chr(34) + ">ממצא רגיל</span>"}</div></li>')
    o.append(sec("בדיקה גופנית", f'<ul class="rows">{"".join(rows)}</ul>', open_=False, sid=f"{pid}-exam"))

    # בדיקות עזר
    rows = []
    for k, e in TEST.items():
        r = p["tests"].get(k)
        why = (r or {}).get("info") or md.get(f"test:{k}", {}).get("why")
        key = '<span class="badge key">בדיקת מפתח</span>' if (r or {}).get("key") else ""
        if r:
            res = f'<div class="ans"><b>תוצאה:</b> {t(r["result"])}</div>'
            for at, label in (("afterTreatment", "אחרי"), ("afterEvent", "אחרי אירוע")):
                for kk, vv in (r.get(at) or {}).items():
                    nm = tname(kk) if at == "afterTreatment" else kk
                    res += f'<div class="ans sub">{label} {t(nm)}: {t(vv)}</div>'
        else:
            res = f'<div class="ans muted"><b>תוצאה:</b> {t(e.get("default") or "תוצאה רגילה, בלי ממצא חריג.")} <span class="badge">רגיל או לא רלוונטי</span></div>'
        rows.append(f'<li class="{"keyrow" if (r or {}).get("key") else ""}"><div class="q"><b>{t(e["name"])}</b> <span class="dur">{e["duration"]} דק׳ משחק</span> {key}</div>{res}{why_link(why)}</li>')
    o.append(sec(f"בדיקות עזר ({len(TEST)})", f'<ul class="rows">{"".join(rows)}</ul>', open_=False, sid=f"{pid}-test"))

    # טיפולים
    by = {g[0]: [] for g in GRADES}
    for k, e in TREAT.items():
        tr = p["treatments"].get(k)
        if not tr:
            continue
        g = tr["grade"]
        phase = ""
        if tr.get("beforeRecovery") or tr.get("afterRecovery"):
            b, a = tr.get("beforeRecovery") or {}, tr.get("afterRecovery") or {}
            phase = (f'<div class="ans"><b>לפני שהתעורר ({GL[b["grade"]][1]}):</b> {t(b["response"])}'
                     f'{why_link(b.get("why"), "למה זה מזיק")}</div>'
                     f'<div class="ans"><b>אחרי שהתעורר ({GL[a["grade"]][1]}):</b> {t(a["response"])}</div>')
            resp = ""
        else:
            resp = f'<div class="ans"><b>במשחק:</b> {t(tr["response"])}</div>'
        for v in tr.get("when", []):
            resp += (f'<div class="ans sub"><b>כש{t(name_of(v["if"]))} ({GL[v["grade"]][1]}):</b> {t(v.get("response", ""))}'
                     f'{why_link(v.get("why"), "למה")}</div>')
        req = ""
        if tr.get("requires"):
            items = "".join(f"<li>{t(name_of(r))}" + (f' <span class="note">אם חסר, המשחק עונה: {t(tr["ifMissing"][r]["response"])}</span>' if tr.get("ifMissing", {}).get(r) else "") + "</li>" for r in tr["requires"])
            req = f'<div class="req"><b>תנאים לפני שמותר:</b><ul>{items}</ul></div>'
        why = tr.get("why") or tr.get("info")
        label = "למה זה לא נכון" if g in ("harmful", "unneeded") else "הסבר רפואי"
        note = ""
        if tr.get("repeatable"):
            note += ' <span class="badge">אפשר לתת שוב</span>'
        by[g].append(f'<li><div class="q"><b>{t(e["name"])}</b>{note}</div>{resp}{phase}{req}{why_link(why, label)}</li>')
    groups = []
    for g, label, cls, expl in GRADES:
        if not by[g]:
            continue
        groups.append(f'<details class="grp {cls}"{" open" if g not in ("harmful", "unneeded") else ""}><summary><span class="gtag {cls}">{label}</span> <b>{len(by[g])}</b> <span class="gexp">{expl}</span></summary><ul class="rows">{"".join(by[g])}</ul></details>')
    others = [e["name"] for k, e in TREAT.items() if k not in p["treatments"]]
    oth = (f'<p class="note">טיפולים שקיימים במשחק ואין להם תגובה מיוחדת אצל המטופל הזה (תגובה כללית: "אין התוויה"): {t(", ".join(others))}.</p>') if others else ""
    o.append(sec(f"טיפולים ({len(TREAT)})", f'<p class="note">לפי מה שהטיפול עושה למטופל הזה. כל שורה נפתחת להסבר.</p>{"".join(groups)}{oth}', sid=f"{pid}-treat"))

    # סיום
    dx = p["diagnosis"]
    opts = "".join(f'<li{" class=" + chr(34) + "right" + chr(34) if o_ == dx["options"][0] else ""}>{t(o_)}{" <b>(נכון)</b>" if o_ == dx["options"][0] else ""}</li>' for o_ in dx["options"])
    o.append(sec("סיום הטיפול", f'<p>האבחנה הנכונה: <b>{t(dx["options"][0])}</b>. ההעברה הנכונה: <b>{t(DISPO[dx["disposition"]])}</b>'
                 f'{(" (מתקבל גם: " + t(", ".join(DISPO[x] for x in dx["alsoAccept"])) + ")") if dx.get("alsoAccept") else ""}'
                 f'{(" (מתקבל רק אם המטופל כבר התייצב: " + t(", ".join(DISPO[x] for x in dx["acceptIfBetter"])) + ")") if dx.get("acceptIfBetter") else ""}.</p>'
                 f'<p class="note">רשימת האבחנות שהתלמידים רואים (בלי סימון): {t(", ".join(dx["options"]))}, ועוד אבחנות הסחה משותפות ואפשרות "אחר".</p>', sid=f"{pid}-end"))

    # למידה
    tp = "".join(f"<li>{t(x)}</li>" for x in p["debrief"]["teachingPoints"])
    cl = "".join(f'<span class="chip">{t(x)}</span>' for x in p["debrief"]["curriculumLinks"])
    o.append(sec("נקודות ללמידה וקשר לתוכנית הלימודים", f'<ul>{tp}</ul><div class="chips">{cl}</div>', sid=f"{pid}-teach"))
    o.append("</section>")
    return "".join(o)


# ---------- דפים כלליים ----------
def render_intro():
    sh = "".join(f'<li><b>{t(s["name"])}</b><div class="note">{t(s["about"])}</div></li>' for s in game["shifts"])
    return f"""<section class="page" id="p-intro">
<h2>אתר המורה למשחק חדר מיון</h2>
<p class="lede">כאן מוסבר, לכל מטופל, מה קורה במשחק, מה נכון לעשות, מה מזיק, ולמה מבחינה רפואית. האתר נבנה אוטומטית מאותם קבצים של המשחק, ולכן הוא תמיד מתאים לגרסה האחרונה.</p>
<p class="cta"><a href="#class">הכנת משחק לכיתה: רק עם מטופלים מתחומים שלמדתם</a></p>
<p class="note">אין כאן שום דבר סודי. אם האתר מגיע לתלמידים, זה לא נורא: בסך הכול זה משחק. אבל הוא מגלה את כל התשובות, ולכן עדיף לשלוח אותו רק למורים.</p>

<h3>איך המשחק עובד, בקצרה</h3>
<ol>
<li>הצוות (2–3 תלמידים ליד מחשב) מקבל תורנות. מטופלים מגיעים לחדרי המיון בזה אחר זה, והשעון רץ.</li>
<li>לכל מטופל: קובעים דחיפות לפי הצמיד, שואלים שאלות (בהקלדה חופשית), בודקים אותו בעזרת לחיצה על הגוף, מזמינים בדיקות, נותנים טיפולים ובסוף בוחרים אבחנה ולאן להעביר.</li>
<li>בדוח של סוף התורנות רואים לכל מטופל מה נשאל, מה נבדק, מה ניתן, מה היה חשוב ומה הזיק, ולמה. הדוח אפשר לשמור כ-PDF ולשלוח.</li>
<li>במצבי חירום (למשל פרכוס או הפרעת קצב) יש חלון של שניות לפעול.</li>
</ol>

<h3>מה התלמידים צריכים לדעת על ההקלדה</h3>
<ul>
<li>כותבים במילים חופשיות, ושגיאות כתיב בסדר. המחשב מנסה להבין, ואם הוא לא בטוח הוא מציג כמה אפשרויות לבחירה.</li>
<li><b>אפשר לשאול כמה שאלות בהודעה אחת,</b> עם פסיק או סימן שאלה ביניהן: "ממתי זה כואב, יש חום, לוקח תרופות?".</li>
<li>מילה אחת שמתאימה לכמה טיפולים או בדיקות (למשל "קריש" או "צנתור") לא מבצעת כלום, אלא מציגה את כל האפשרויות.</li>
<li>במחשב, ברשימה בצד "שאלות שהמחשב מכיר" יש שאלות לפי נושאים. לחיצה שואלת. היא לא אומרת מה חשוב לשאול את המטופל הזה. בטלפון הרשימה נפתחת מכפתור.</li>
<li>אפשר לשאול את מנהל המיון ("מה עוד כדאי לשאול?"). כל שאלה כזאת מורידה 2 נקודות קרדיט מתוך 100.</li>
<li>הצלילים: אפשר להשתיק רק את צפצוף המוניטור ולשמוע עדיין התראות, או להשתיק הכול.</li>
</ul>

<h3>התורנויות</h3>
<ul class="plain">{sh}</ul>

<h3>דברים שכדאי לדעת</h3>
<ul>
<li>אין תרופות בשמות מסחריים. הטיפולים נקראים לפי סוג או פעולה, ושמות כמו אספירין, הפרין, אינסולין ואדרנלין נשארו כי הם מופיעים בתוכנית הלימודים.</li>
<li>המטופלים הם מקרים שהתלמידים למדו. מה שלא מופיע במסלול הנכון נחשב מיותר או מזיק, ומוסבר למה.</li>
<li>המשחק שומר את התורנות בדפדפן ואפשר להמשיך אחרי רענון. שום מידע לא נשלח לשום מקום.</li>
</ul>
</section>"""


URG = {1: "מיידי", 2: "דחוף מאוד", 3: "דחוף", 4: "פחות דחוף", 5: "לא דחוף"}


def render_class():
    by = {p["id"]: p for p in patients}
    cards = []
    for tp in topics:
        rows = "".join(
            f'<li><label><input type="checkbox" name="pt" value="{i}" data-urg="{by[i]["trueUrgency"]}"><span><b>{t(by[i]["name"])}</b>, <bdi>{by[i]["age"]}</bdi>'
            f'<small>{t(by[i]["diagnosis"]["options"][0])} · {URG[by[i]["trueUrgency"]]}</small></span></label>'
            f'<a href="#{i}" title="פרטים על {esc(by[i]["name"])}">פרטים</a></li>' for i in tp["patients"] if i in by)
        cards.append(f'<fieldset class="topic"><legend><label><input type="checkbox" data-topic="{tp["id"]}"> {t(tp["name"])}</label></legend><ul>{rows}</ul></fieldset>')
    return f"""<section class="page" id="p-class" hidden>
<h2>הכנת משחק לכיתה</h2>
<p class="lede">מסמנים תחומים שהכיתה למדה, או מטופלים בודדים, ושולחים לתלמידים את הקישור שנוצר. הם ישחקו רק עם המטופלים שבחרתם.</p>
<div class="topics">{"".join(cards)}</div>
<p class="note">בגינקולוגיה אין עדיין מטופלות במשחק.</p>
<label class="surprise"><input type="checkbox" id="clsSurprise"><span><b>להוסיף מטופל מפתיע</b><small>בכל תורנות של כמה מטופלים יהיה גם אחד אקראי מאלה שלא סימנתם. ככה התלמידים לא יכולים להניח שכולם מאותו תחום. שימו לב: ייתכן שהכיתה עוד לא למדה עליו.</small></span></label>
<div class="result" aria-live="polite">
<h3 id="clsCount"></h3>
<p id="clsTip" class="tip" hidden></p>
<div id="clsOut" hidden>
<label for="clsLink"><b>הקישור לתלמידים</b></label>
<div class="linkrow"><input id="clsLink" type="text" readonly dir="ltr"><button type="button" id="clsCopy">העתקת הקישור</button><a id="clsOpen" target="_blank" rel="noopener">לנסות בעצמי</a></div>
<p id="clsLocal" class="note" hidden>האתר פתוח עכשיו מקובץ במחשב, ולכן הקישור הזה עובד רק במחשב הזה. קישור לתלמידים יוצרים מהאתר באינטרנט.</p>
<h4>התורנויות שהתלמידים יוכלו לבחור</h4>
<ul id="clsShifts"></ul>
<p class="note">התלמידים לא רואים את שמות התחומים או המטופלים לפני שהם מגיעים. אין צורך בהרשמה, והבחירה שלכם שמורה בתוך הקישור עצמו.</p>
</div></div>
</section>"""


def render_all():
    def li(items):
        return "".join(f"<li>{t(x)}</li>" for x in items)
    tests = li(f'{e["name"]} ({e["duration"]} דק׳)' for e in TEST.values())
    treats = li(e["name"] for e in TREAT.values())
    exams = li(e["name"] for e in EXAM.values())
    bank = "".join(f'<h4>{t(g["name"])}</h4><ul class="cols">{li(intents[i]["label"] for i in g["intents"])}</ul>' for g in game["questionBank"]["groups"])
    return f"""<section class="page" id="p-all" hidden>
<h2>כל מה שאפשר לעשות במשחק</h2>
<p class="lede">אותה רשימה זמינה לכל מטופל, כדי שהתפריט לא יסגיר את האבחנה. מה שלא רלוונטי למטופל מסוים מקבל תגובה כללית.</p>
<h3>בדיקות עזר ({len(TEST)})</h3><ul class="cols">{tests}</ul>
<h3>טיפולים ({len(TREAT)})</h3><ul class="cols">{treats}</ul>
<h3>בדיקה גופנית ({len(EXAM)})</h3><ul class="cols">{exams}</ul>
<h3>שאלות שהמחשב מכיר</h3><p class="note">המחשב מבין גם ניסוחים אחרים וגם שגיאות כתיב. אלה הנושאים העיקריים.</p>{bank}
<h3>מצבי חירום</h3><ul class="cols">{li(a["name"] for a in game["emergencyActions"])}</ul>
</section>"""


def build():
    b64 = lambda p: base64.b64encode(p.read_bytes()).decode()
    fonts = []
    for w in (400, 600, 700):
        fonts.append(f'@font-face{{font-family:"Plex";font-weight:{w};font-display:swap;src:url(data:font/woff2;base64,{b64(root/"assets"/"fonts"/f"plex-hebrew-{w}.woff2")}) format("woff2");unicode-range:U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F;}}')
        fonts.append(f'@font-face{{font-family:"Plex";font-weight:{w};font-display:swap;src:url(data:font/woff2;base64,{b64(root/"assets"/"fonts"/f"plex-latin-{w}.woff2")}) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}}')
    nav = ['<a href="#intro" data-p="intro">מבוא</a>', '<a href="#class" data-p="class">הכנה לכיתה</a>'] + [f'<a href="#{p["id"]}" data-p="{p["id"]}">{t(p["name"].split()[0])}</a>' for p in patients] + ['<a href="#all" data-p="all">כל האפשרויות</a>']
    body = render_intro() + render_class() + "".join(render_patient(p) for p in patients) + render_all()
    css = (root / "src" / "teacher" / "teacher.css").read_text(encoding="utf-8")
    js = (root / "src" / "teacher" / "teacher.js").read_text(encoding="utf-8")
    link_js = (root / "src" / "classlink.js").read_text(encoding="utf-8")
    link_data = json.dumps({"order": game["linkOrder"], "shifts": [{k: s[k] for k in ("count", "arrivals", "events", "eventStretch") if k in s} for s in game["shifts"]]})
    page = f"""<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>חדר מיון: אתר למורה</title>
<style>{"".join(fonts)}
{css}</style></head><body>
<header id="top"><div class="brand">חדר מיון <small>אתר למורה</small></div>
<nav aria-label="מטופלים">{"".join(nav)}</nav>
<div class="tools"><input id="find" type="search" placeholder="חיפוש בעמוד" aria-label="חיפוש בעמוד"><button id="expand" type="button">פתיחת הכול</button><button id="collapse" type="button">סגירת הכול</button></div></header>
<main>{body}<p class="foot">נבנה אוטומטית מקובצי המשחק. תוכן רפואי: לבדיקה של המורה לפני שימוש בכיתה.</p></main>
<script>{link_js}</script><script>const LINK = {link_data};</script><script>{js}</script></body></html>"""
    out = root / "teachers.html"
    out.write_text(page, encoding="utf-8")
    print(f"ok: {out.name}, {out.stat().st_size // 1024} KB, {len(patients)} מטופלים")


build()
