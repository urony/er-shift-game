(function () {
  const pages = [...document.querySelectorAll(".page, .patient")];
  const links = [...document.querySelectorAll("#top nav a")];
  const $ = id => document.getElementById(id);
  function show() {
    let id = (location.hash || "#intro").slice(1);
    if (!document.getElementById("p-" + id)) id = "intro";
    pages.forEach(p => { p.hidden = p.id !== "p-" + id; });
    links.forEach(a => a.setAttribute("aria-current", a.dataset.p === id ? "page" : "false"));
    $("find").value = ""; filter("");
    window.scrollTo(0, 0);
    document.title = (id === "intro" ? "אתר למורה" : (document.querySelector("#p-" + id + " h2") || {}).textContent) + " · חדר מיון";
  }
  function current() { return pages.find(p => !p.hidden); }
  function filter(q) {
    const root = current(); if (!root) return;
    q = q.trim().toLowerCase();
    root.querySelectorAll("ul.rows > li, ol.route > li, ul.timeline > li").forEach(li => {
      const hit = !q || li.textContent.toLowerCase().includes(q);
      li.classList.toggle("hide", !hit);
      if (q && hit) { li.closest("details.sec")?.setAttribute("open", ""); li.closest("details.grp")?.setAttribute("open", ""); }
    });
  }
  $("find").addEventListener("input", e => filter(e.target.value));
  $("expand").onclick = () => current().querySelectorAll("details").forEach(d => d.open = true);
  $("collapse").onclick = () => current().querySelectorAll("details.why").forEach(d => d.open = false);
  // קפיצה לחלק בתוך מטופל: פותחים אותו וגוללים אליו (בלי לשנות את הכתובת, כדי שהמטופל לא יתחלף)
  document.addEventListener("click", e => {
    const a = e.target.closest("a[data-jump]"); if (!a) return;
    e.preventDefault();
    const el = document.getElementById(a.dataset.jump); if (!el) return;
    el.open = true; el.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  // ---------- הכנת משחק לכיתה ----------
  const boxes = [...document.querySelectorAll('#p-class input[name="pt"]')];
  const topicBoxes = [...document.querySelectorAll("#p-class input[data-topic]")];
  const kids = tb => [...tb.closest("fieldset").querySelectorAll('input[name="pt"]')];
  function classUpdate() {
    topicBoxes.forEach(tb => { const k = kids(tb), n = k.filter(b => b.checked).length; tb.checked = n === k.length; tb.indeterminate = n > 0 && n < k.length; });
    const on = boxes.filter(b => b.checked), ids = on.map(b => b.value), everyone = ids.length === LINK.order.length;
    $("clsSurprise").disabled = everyone;
    const surprise = $("clsSurprise").checked && !everyone;
    $("clsCount").textContent = !ids.length ? "עדיין לא נבחרו מטופלים" : ids.length === 1 ? "נבחר מטופל אחד" : `נבחרו ${ids.length} מטופלים`;
    $("clsOut").hidden = !ids.length;
    const touched = topicBoxes.filter(tb => tb.checked || tb.indeterminate).length;
    const tip = !ids.length ? "" : everyone ? "בחרתם את כל המטופלים, ולכן זה הקישור למשחק הרגיל, עם כל התורנויות שלו."
      : touched === 1 && !surprise ? "כל המטופלים מאותו תחום. אם התלמידים יודעים את זה, קל יותר לנחש את האבחנה. אפשר להוסיף מטופל מפתיע."
      : ids.length > 3 && on.every(b => b.dataset.urg === "1") ? "כל המטופלים שבחרתם במצב מסכן חיים. זו תורנות קשה מאוד." : "";
    $("clsTip").textContent = tip; $("clsTip").hidden = !tip;
    if (!ids.length) return;
    const local = location.protocol === "file:";
    const url = new URL(local ? "חדר מיון - המשחק.html" : "./", location.href.split("#")[0]);
    if (!everyone) url.searchParams.set("class", ClassLink.encode(ids, surprise, LINK.order));
    $("clsLink").value = url.href; $("clsOpen").href = url.href; $("clsLocal").hidden = !local;
    $("clsCopy").textContent = "העתקת הקישור";
    const list = everyone ? [] : ClassLink.shiftsFor(ids.length, surprise, LINK.shifts);
    $("clsShifts").replaceChildren(...list.map(s => {
      const li = document.createElement("li"), last = Math.round(s.arrivals[s.arrivals.length - 1]);
      li.textContent = s.name + (s.count > 1 ? `. המטופל האחרון מגיע אחרי ${last} דקות.` : ".");
      return li;
    }));
    if (everyone) $("clsShifts").innerHTML = "<li>כל התורנויות הרגילות של המשחק.</li>";
  }
  topicBoxes.forEach(tb => tb.addEventListener("change", () => { const on = tb.checked; kids(tb).forEach(b => { b.checked = on; }); classUpdate(); }));
  [...boxes, $("clsSurprise")].forEach(b => b.addEventListener("change", classUpdate));
  $("clsLink").addEventListener("focus", e => e.target.select());
  $("clsCopy").onclick = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText($("clsLink").value); ok = true; }
    catch (e) { $("clsLink").select(); try { ok = document.execCommand("copy"); } catch (e2) {} }
    $("clsCopy").textContent = ok ? "הועתק ✓" : "סמנו את הקישור והעתיקו";
  };
  classUpdate();

  window.addEventListener("hashchange", show);
  // הדפסה: פותחים הכול כדי שההסברים יודפסו
  window.addEventListener("beforeprint", () => current().querySelectorAll("details").forEach(d => d.open = true));
  show();
})();
