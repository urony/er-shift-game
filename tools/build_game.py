# מרכיב את המשחק לקובץ HTML אחד שעובד בלי אינטרנט (גופנים ותמונות בפנים).
# הרצה: python tools/build_game.py
import base64, json, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
src = root / "src" / "game"
load = lambda p: json.loads(p.read_text(encoding="utf-8"))
game = load(root / "data" / "game.json")
patients = {p.stem.split("-", 1)[1]: load(p) for p in sorted((root / "patients").glob("*.json"))}
# במשחק נכללים רק מטופלים מוכנים: עם תמונות מצב
roster = [p for p in patients.values() if p.get("media", {}).get("images", {}).get("start")]
data = {
    "catalog": load(root / "data" / "catalog.json"),
    "intents": load(root / "data" / "intents.json")["intents"],
    "aliases": load(root / "data" / "aliases.json"),
    "events": load(root / "data" / "events.json")["events"],
    "game": game,
    "patients": roster,
}
b64 = lambda p: base64.b64encode(p.read_bytes()).decode()

# רק התמונות שהמטופלים במשמרת משתמשים בהן
names = set()
for p in roster:
    m = p.get("media", {})
    names.update(m.get("images", {}).values())
    if m.get("companionImage"): names.add(m["companionImage"])
images = {n: "data:image/webp;base64," + b64(root / "assets" / "img" / f"{n}.webp") for n in sorted(names)}

fonts = []
for w in (400, 500, 600, 700):
    fonts.append(f'@font-face{{font-family:"Plex";font-weight:{w};font-display:swap;src:url(data:font/woff2;base64,{b64(root/"assets"/"fonts"/f"plex-hebrew-{w}.woff2")}) format("woff2");unicode-range:U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F;}}')
    fonts.append(f'@font-face{{font-family:"Plex";font-weight:{w};font-display:swap;src:url(data:font/woff2;base64,{b64(root/"assets"/"fonts"/f"plex-latin-{w}.woff2")}) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}}')
for w in (500, 600, 700):
    fonts.append(f'@font-face{{font-family:"BarlowSC";font-weight:{w};font-display:swap;src:url(data:font/woff2;base64,{b64(root/"assets"/"fonts"/f"barlow-sc-{w}.woff2")}) format("woff2");}}')

js = lambda s: s.replace("</script", "<\\/script")
html = (src / "game.html").read_text(encoding="utf-8")
parts = {
    "/*FONTS*/": "\n".join(fonts),
    "/*CSS*/": (src / "game.css").read_text(encoding="utf-8"),
    "/*DATA*/": "const DATA = " + json.dumps(data, ensure_ascii=False).replace("</", "<\\/") + ";",
    "/*IMAGES*/": "const IMAGES = " + json.dumps(images) + ";",
    "/*MATCHER*/": js((root / "src" / "matcher.js").read_text(encoding="utf-8")),
    "/*CLASSLINK*/": js((root / "src" / "classlink.js").read_text(encoding="utf-8")),
    "/*AUDIO*/": js((src / "audio.js").read_text(encoding="utf-8")),
    "/*MONITOR*/": js((src / "monitor.js").read_text(encoding="utf-8")),
    "/*ENGINE*/": js((src / "engine.js").read_text(encoding="utf-8")),
    "/*UI*/": js((src / "ui.js").read_text(encoding="utf-8")),
}
for k, v in parts.items():
    assert k in html, k
    html = html.replace(k, v, 1)
out = root / "חדר מיון - המשחק.html"
out.write_text(html, encoding="utf-8")
print(f"ok: {out.name}, {out.stat().st_size // 1024} KB, {len(roster)} מטופלים, {len(images)} תמונות")
