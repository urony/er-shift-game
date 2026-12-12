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
  window.addEventListener("hashchange", show);
  // הדפסה: פותחים הכול כדי שההסברים יודפסו
  window.addEventListener("beforeprint", () => current().querySelectorAll("details").forEach(d => d.open = true));
  show();
})();
