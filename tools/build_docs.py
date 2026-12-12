# מפיק את שני מסמכי ה-Word: הארכיטקטורה (מתוך ה-md) ותיקי המטופלים (מתוך ה-JSON).
# הרצה: python tools/build_docs.py
import json, pathlib, re
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_LINE_SPACING
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ROOT = pathlib.Path(__file__).resolve().parent.parent
load = lambda p: json.loads(p.read_text(encoding="utf-8"))
HEB = re.compile(r"[֐-׿]")
LATIN = re.compile(r"([A-Za-z][A-Za-z0-9\-/\.\+]*(?: [A-Za-z][A-Za-z0-9\-/\.\+]*)*)")


def el(tag, **attrs):
    e = OxmlElement(tag)
    for k, v in attrs.items():
        e.set(qn("w:" + k), str(v))
    return e


def new_doc():
    d = Document()
    s = d.sections[0]
    s.page_width, s.page_height = Cm(21), Cm(29.7)
    s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = Cm(2.2)
    s._sectPr.append(el("w:bidi"))
    for name, size in [("Normal", 12), ("Heading 1", 16), ("Heading 2", 14), ("Heading 3", 12),
                       ("List Bullet", 12), ("List Number", 12)]:
        st = d.styles[name]
        st.font.name, st.font.size = "David", Pt(size)
        if name.startswith("Heading"):
            st.font.color.rgb = RGBColor(0x11, 0x11, 0x11)
            st.font.bold = True
        rpr = st.element.get_or_add_rPr()
        fonts = rpr.get_or_add_rFonts()
        for a in ("ascii", "hAnsi", "cs", "eastAsia"):
            fonts.set(qn("w:" + a), "David")
        for a in ("asciiTheme", "hAnsiTheme", "cstheme", "eastAsiaTheme"):
            fonts.attrib.pop(qn("w:" + a), None)
        rpr.append(el("w:szCs", val=size * 2))
        pf = st.paragraph_format
        pf.space_after = Pt(6)
        pf.line_spacing_rule, pf.line_spacing = WD_LINE_SPACING.AT_LEAST, Pt(15)
    footer = s.footer.paragraphs[0]
    footer.alignment = 1
    fld = el("w:fldSimple", instr="PAGE")
    footer._p.append(fld)
    return d


def rtl(p):
    pPr = p._p.get_or_add_pPr()
    pPr.insert_element_before(el("w:bidi"), "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind",
                              "w:contextualSpacing", "w:jc", "w:outlineLvl", "w:rPr", "w:sectPr", "w:pPrChange")


def add_runs(p, text, bold=False):
    # **מודגש** + הפרדת מקטעים לועזיים ל-run בלי rtl
    for i, chunk in enumerate(text.split("**")):
        b = bold or i % 2 == 1
        for j, part in enumerate(LATIN.split(chunk)):
            if not part:
                continue
            r = p.add_run(part)
            r.bold = b
            rPr = r._r.get_or_add_rPr()
            if b:
                rPr.append(el("w:bCs"))
            if j % 2 == 0:
                r.font.rtl = True


def para(d, text, style=None, bold=False):
    p = d.add_paragraph(style=style)
    rtl(p)
    add_runs(p, text, bold)
    return p


def head(d, text, level):
    return para(d, text, style=f"Heading {level}")


def table(d, rows, widths=None):
    t = d.add_table(rows=len(rows), cols=len(rows[0]))
    t.style = "Table Grid"
    t._tbl.tblPr.insert(1, el("w:bidiVisual"))
    total = 16.6
    widths = widths or [total / len(rows[0])] * len(rows[0])
    for ri, row in enumerate(rows):
        for ci, val in enumerate(row):
            c = t.cell(ri, ci)
            c.width = Cm(widths[ci])
            p = c.paragraphs[0]
            rtl(p)
            add_runs(p, str(val), bold=ri == 0)
            if ri == 0:
                c._tc.get_or_add_tcPr().append(el("w:shd", val="clear", color="auto", fill="E8E8E8"))
    t.rows[0]._tr.get_or_add_trPr().append(el("w:tblHeader"))
    d.add_paragraph()


def restart_numbering(d):
    numbering = d.part.numbering_part.element
    base = d.styles["List Number"].element.pPr.numPr.numId.val
    abstract = numbering.num_having_numId(base).abstractNumId.val
    num = numbering.add_num(abstract)
    num.add_lvlOverride(ilvl=0).add_startOverride(1)
    return num.numId


def from_markdown(src, out):
    d = new_doc()
    lines = src.read_text(encoding="utf-8").splitlines()
    i, num_id = 0, None
    while i < len(lines):
        line = lines[i].strip()
        if not re.match(r"\d+\. ", line):
            num_id = None
        if not line:
            pass
        elif line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                if not all(set(c) <= set("-: ") for c in cells):
                    rows.append(cells)
                i += 1
            table(d, rows)
            continue
        elif line.startswith("## "):
            head(d, line[3:], 2)
        elif line.startswith("# "):
            head(d, line[2:], 1)
        elif line.startswith("- "):
            para(d, line[2:], "List Bullet")
        elif re.match(r"\d+\. ", line):
            num_id = num_id or restart_numbering(d)
            p = para(d, re.sub(r"^\d+\. ", "", line), "List Number")
            numPr = p._p.get_or_add_pPr().get_or_add_numPr()
            numPr.get_or_add_ilvl().val = 0
            numPr.get_or_add_numId().val = num_id
        else:
            para(d, line)
        i += 1
    d.save(out)


def patients_doc(out):
    cat = load(ROOT / "data" / "catalog.json")
    intents = load(ROOT / "data" / "intents.json")["intents"]
    events = load(ROOT / "data" / "events.json")["events"]
    patients = [load(p) for p in sorted((ROOT / "patients").glob("*.json"))]
    grade = {"critical": "חיוני", "helpful": "מועיל", "optional": "אפשרי", "partial": "עוזר חלקית",
             "unneeded": "מיותר", "harmful": "מזיק", "context": "תלוי במצב"}
    d = new_doc()
    head(d, "חדר מיון: תיקי מטופלים (למורה)", 1)
    para(d, "המסמך כולל את כל התשובות והפתרונות, ולכן לא מיועד לתלמידים. הוא נוצר אוטומטית מקובצי הנתונים. "
            "לתיקון, מספיק לכתוב לי מה לשנות. דקה במשחק היא דקה אמיתית.")
    table(d, [["מטופל", "איך זה נראה", "אבחנה", "מגיע בדקה"]] +
          [[f"{p['name']}, {p['age']}", p["headline"], p["hiddenDiagnosis"], p["arrivalMinute"]] for p in patients],
          [3.4, 3.4, 7.3, 2.5])
    for p in patients:
        d.add_page_break()
        per = p["persona"]
        head(d, f"{p['name']}, {p['age']}: {p['headline']}", 1)
        para(d, f"**אבחנה:** {p['hiddenDiagnosis']}")
        head(d, "הדמות", 2)
        for label, key in [("אופי", "character"), ("איך מדבר", "speech"), ("מה מסתיר", "secret"), ("מה עובר עליו או עליה", "arc")]:
            para(d, f"**{label}:** {per[key]}")
        if p.get("companion"):
            c = p["companion"]
            para(d, f"**מלווה:** {c['name']}, {c['role']}. {c['character']}")
        head(d, "הגעה", 2)
        v = p["vitals"]
        para(d, f"**תלונה:** {p['triage']['complaint']}")
        para(d, f"**הערת אחות הטריאז':** {p['triage']['nurseNote']}")
        table(d, [["דופק", "לחץ דם", "נשימות", "ריווי חמצן", "חום"],
                  [f"{v['hr']} {v.get('hrNote', '')}", v["bp"], v["rr"], f"{v['spo2']}%", v["temp"]]])
        para(d, f"**משפט פתיחה:** \"{p['openingLine']}\"")
        head(d, "אנמנזה (★ = מידע מפתח)", 2)
        comp = p["companion"]["name"] if p.get("companion") else ""
        rows = [["שאלה", "תשובה"]]
        for k, a in p["history"].items():
            text = a["answer"]
            if "companionAdds" in a:
                text += f"\n{comp}: {a['companionAdds']}"
            if "privateAnswer" in a:
                text += f"\nביחידות: {a['privateAnswer']}"
            if "afterCalmAnswer" in a:
                text += f"\nאחרי הרגעה: {a['afterCalmAnswer']}"
            rows.append([("★ " if a.get("key") else "") + intents[k]["label"], text])
        table(d, rows, [4.6, 12.0])
        if "recovery" in p:
            r = p["recovery"]
            head(d, "אחרי ההתאוששות", 2)
            para(d, f"\"{r['openingLine']}\"")
            table(d, [["שאלה", "תשובה"]] + [[intents[k]["label"], a["answer"]] for k, a in r["history"].items()], [4.6, 12.0])
        head(d, "בדיקה גופנית לפי אזורי גוף", 2)
        table(d, [["בדיקה", "ממצא"]] + [[cat["exams"][k]["name"], t] for k, t in p["exam"].items()], [4.6, 12.0])
        head(d, "בדיקות עזר", 2)
        table(d, [["בדיקה", "דקות", "תוצאה"]] +
              [[("★ " if t.get("key") else "") + cat["tests"][k]["name"], cat["tests"][k]["duration"], t["result"]]
               for k, t in p["tests"].items()], [4.6, 1.5, 10.5])
        head(d, "בדיקות דם: ערכים חריגים (כל השאר תקין)", 2)
        rows = [["מדד", "תוצאה", "טווח תקין"]]
        for panel, values in p["panels"].items():
            for key, name, unit, rng, normal in cat["panels"][panel]:
                if key in values:
                    if p["age"] < 18:
                        rng = cat.get("teenFemaleRanges" if p["sex"] == "female" else "teenRanges", {}).get(key) or cat.get("teenRanges", {}).get(key, rng)
                    elif p["sex"] == "female":
                        rng = cat["femaleRanges"].get(key, rng)
                    lo, hi = map(float, rng.split("-"))
                    if not lo <= float(values[key]) <= hi:
                        rows.append([name, f"{values[key]} {unit}", rng])
        if len(rows) > 1:
            table(d, rows, [7.0, 5.0, 4.6])
        else:
            para(d, "כל הערכים תקינים.")
        head(d, "טיפולים", 2)
        rows = [["טיפול", "דירוג", "מה קורה ולמה"]]
        for k, t in p["treatments"].items():
            if "beforeRecovery" in t:
                b, a = t["beforeRecovery"], t["afterRecovery"]
                text = f"לפני ההתאוששות ({grade[b['grade']]}): {b['response']} {b.get('why', '')}\nאחריה ({grade[a['grade']]}): {a['response']}"
            else:
                text = t["response"] + (f"\nלמה: {t['why']}" if "why" in t else "")
            rows.append([cat["treatments"][k]["name"], grade[t["grade"]], text])
        table(d, rows, [4.0, 2.2, 10.4])
        head(d, "מה קורה עם הזמן", 2)
        for s in p["timeline"]:
            when = f"{s['afterMinutes']} דקות " + ("אחרי " + cat["treatments"][s["afterTreatment"]]["name"] if "afterTreatment" in s else "מההגעה")
            cond = ""
            if s.get("unlessDone"):
                cond = " (אם לא בוצע: " + ", ".join(cat["treatments"][x]["name"] for x in s["unlessDone"]) + ")"
            para(d, f"**{when}**{cond}: {s['message']}", "List Bullet")
        head(d, "לתחקיר", 2)
        db = p["debrief"]
        para(d, f"**יעד נכון:** {cat['dispositions'][p['diagnosis']['disposition']]}")
        para(d, "**חובה לעשות:**")
        for m in db["mustDo"]:
            kind, key = m["action"].split(":")
            name = {"test": lambda: cat["tests"][key]["name"], "treat": lambda: cat["treatments"][key]["name"],
                    "ask": lambda: "לשאול: " + intents[key]["label"], "exam": lambda: "לבדוק: " + cat["exams"][key]["name"]}[kind]()
            limit = f" (להזמין או לתת עד דקה {m['withinMinutes']} מההגעה)" if "withinMinutes" in m else ""
            para(d, f"{name}{limit}: {m['why']}", "List Bullet")
        para(d, "**אסור:** " + ", ".join(cat["treatments"][x]["name"] for x in db["mustAvoid"]))
        para(d, "**נקודות לימוד:**")
        for t in db["teachingPoints"]:
            para(d, t, "List Bullet")
        para(d, "**קשר לתוכנית הלימודים:** " + ", ".join(db["curriculumLinks"]))
        head(d, "לתמונות ולקול", 2)
        m = p["media"]
        para(d, f"**קול:** {m['voice']}")
        para(d, "**שורות להקלטה:** " + " | ".join(m["voiceLines"]))
        para(d, "**תיאור לתמונה (באנגלית, למחולל התמונות):**")
        d.add_paragraph(m["imagePrompt"])
    d.add_page_break()
    head(d, "הפרעות במשמרת", 1)
    for e in events:
        head(d, f"דקה {e['minute']}: {e['who']}", 2)
        para(d, f"\"{e['text']}\"")
        for c in e["choices"]:
            outcome = {"dynamic:critical_result": "מקריאים את התוצאה החריגה ביותר שעוד לא נקראה.",
                       "dynamic:senior_feedback": "ד\"ר לוי שואל שאלה מכוונת על מה שעוד לא נבדק."}.get(c["outcome"], c["outcome"])
            para(d, f"{c['text']} (תפוסים {c['blockSeconds']} שניות): {outcome}", "List Bullet")
    d.save(out)


if __name__ == "__main__":
    from_markdown(ROOT / "docs" / "ארכיטקטורה.md", ROOT / "docs" / "חדר מיון - ארכיטקטורת המשחק.docx")
    patients_doc(ROOT / "docs" / "חדר מיון - תיקי מטופלים.docx")
    print("ok")
