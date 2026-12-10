# מרכיב את דף הניסיון לקובץ אחד שנפתח בלי אינטרנט.  הרצה: python tools/build_tryout.py
import json, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
load = lambda p: json.loads(p.read_text(encoding="utf-8"))
data = {
    "catalog": load(root / "data" / "catalog.json"),
    "intents": load(root / "data" / "intents.json")["intents"],
    "aliases": load(root / "data" / "aliases.json"),
    "patients": [load(p) for p in sorted((root / "patients").glob("*.json"))],
}
html = (root / "src" / "tryout.html").read_text(encoding="utf-8")
blob = "const DATA = " + json.dumps(data, ensure_ascii=False).replace("</", "<\\/") + ";"
html = html.replace("/*DATA*/", blob).replace("/*MATCHER*/", (root / "src" / "matcher.js").read_text(encoding="utf-8"))
(root / "דף ניסיון.html").write_text(html, encoding="utf-8")
print("ok")
