# מפרסם את המשחק ואת אתר המורה לענף gh-pages (GitHub Pages), בלי להחליף ענף ובלי לגעת בקבצים.
# להריץ רק באישור אורי, אחרי build_game.py ו-build_teacher.py.
# הרצה: python -X utf8 tools/publish.py
import os, pathlib, subprocess, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILES = {"index.html": ROOT / "חדר מיון - המשחק.html", "teachers.html": ROOT / "teachers.html"}


def git(*args, check=True, **kw):
    r = subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, encoding="utf-8", check=check, **kw)
    return r.stdout.strip()


with tempfile.TemporaryDirectory() as tmp:
    env = {**os.environ, "GIT_INDEX_FILE": str(pathlib.Path(tmp) / "index")}
    entries = {name: git("hash-object", "-w", str(path)) for name, path in FILES.items()}
    entries[".nojekyll"] = git("hash-object", "-w", "--stdin", input="")
    for name, sha in entries.items():
        git("update-index", "--add", "--cacheinfo", f"100644,{sha},{name}", env=env)
    tree = git("write-tree", env=env)

git("fetch", "-q", "origin", "gh-pages", check=False)
parent = git("rev-parse", "-q", "--verify", "refs/remotes/origin/gh-pages", check=False)
if parent and git("rev-parse", f"{parent}^{{tree}}") == tree:
    print("אין שינוי: הגרסה המפורסמת כבר מעודכנת.")
else:
    head = git("rev-parse", "--short", "HEAD")
    message = f"Publish game and teacher site from {head}\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
    commit = git("commit-tree", tree, *(["-p", parent] if parent else []), "-m", message)
    git("push", "-q", "origin", f"{commit}:refs/heads/gh-pages")
    print("פורסם:", commit[:7])
