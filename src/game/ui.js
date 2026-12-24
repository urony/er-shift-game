// ממשק המשחק: מסכים, יומן, מוניטור, חלונות, דוח.
(() => {
  const { catalog, intents, aliases, game } = DATA;
  const $ = id => document.getElementById(id);
  const KEY = "er-shift-v1";
  const MIN = 60000;
  const speed = Math.max(0.1, Math.min(30, Number(new URLSearchParams(location.search).get("speed")) || 1));
  const IMG = name => (typeof IMAGES !== "undefined" && IMAGES[name]) || `../../assets/img/${name}.webp`;
  const first = name => name.split(" ")[0];

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "html") el.innerHTML = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(k));
    return el;
  }
  const num = v => h("bdi", { class: "n" }, String(v));
  // טקסט עברי עם מונחים באנגלית ומספרים: כל רצף לטיני מבודד כדי שלא יתהפך
  function rt(text) {
    const f = document.createDocumentFragment();
    String(text ?? "").split(/([A-Za-z0-9][A-Za-z0-9 ,.:/%+\-–]*[A-Za-z0-9%]|[A-Za-z0-9])/).forEach((part, i) => {
      if (!part) return;
      f.append(i % 2 ? h("bdi", { dir: "ltr" }, part) : document.createTextNode(part));
    });
    return f;
  }

  // ---------- זמן ----------
  const [sh, sm] = game.shiftStart.split(":").map(Number);
  const clockAt = ms => { const m = sh * 60 + sm + Math.floor(ms / MIN); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
  const minsAgo = ms => Math.max(0, Math.round((S().elapsed - ms) / MIN));

  // ---------- מצב ----------
  const S = () => Engine.S;
  const P = id => Engine.P(id);
  const Dt = id => Engine.data(id);
  let view = "start", mode = "ask", suggIdx = -1, suggList = [], monitor, lastNums = 0, toastQueue = [];
  const modalOpen = () => $("layer").children.length > 0;
  let tourOn = false;

  // ---------- מקורות לזיהוי הקלדה ----------
  const SOURCES = {
    ask: Object.entries(intents).map(([id, v]) => ({ id, label: v.label, phrases: [v.label, ...v.phrasings, ...(aliases.ask[id] || [])] })),
    test: Object.entries(catalog.tests).map(([id, v]) => ({ id, label: v.name, phrases: [v.name, ...(aliases.test[id] || [])] })),
    treat: Object.entries(catalog.treatments).map(([id, v]) => ({ id, label: v.name, phrases: [v.name, ...(aliases.treat[id] || [])] }))
  };
  const labelOf = (kind, id) => SOURCES[kind].find(x => x.id === id).label;

  // ---------- תמונות ----------
  function stateImage(pid) {
    const p = P(pid), m = Dt(pid).media || {}, imgs = m.images || {};
    return IMG(imgs[p.state] || imgs.start || "");
  }
  // media.face: מרכז הפנים באחוזים מהתמונה, לחיתוך תמונה עגולה קטנה
  const faceStyle = pid => { const f = (Dt(pid).media || {}).face; return { backgroundImage: `url("${IMG(((Dt(pid).media || {}).images || {}).start || "")}")`, ...(f ? { backgroundPosition: `${f[0]}% ${f[1]}%` } : {}) }; };

  // ---------- שמירה ----------
  function save() { try { if (S()) localStorage.setItem(KEY, JSON.stringify(S())); } catch (e) { /* מצב פרטי */ } }
  function loadSaved() { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.v === 1 && !s.ended ? s : null; } catch (e) { return null; } }

  // ---------- הודעות קופצות ----------
  function toast({ title, text, level = "", pid, avatar, letter }) {
    const av = h("div", { class: "av", style: avatar ? { backgroundImage: `url("${avatar}")` } : null }, avatar ? "" : (letter || "!"));
    const t = h("div", { class: `toast ${level}`, role: "status" }, av, h("div", {}, h("b", {}, title), text ? h("span", {}, text) : null),
      h("button", { class: "x", "aria-label": "סגירה", onclick: e => { e.stopPropagation(); t.remove(); } }, "×"));
    if (pid) t.addEventListener("click", () => { t.remove(); go(pid); });
    $("toasts").prepend(t);
    while ($("toasts").children.length > 4) $("toasts").lastChild.remove();
    setTimeout(() => t.remove(), level === "crit" ? 14000 : 9000);
  }

  // ---------- אירועים מהמנוע ----------
  function onEvent(type, e) {
    const pid = e && e.pid;
    if (type === "log") { if (view === pid) appendLog(e.entry, true); return; }
    if (type === "arrival") {
      Sound.arrival();
      const d = Dt(pid);
      toast({ title: `מטופל חדש בחדר ${P(pid).room}`, text: `${d.name}, ${d.age}: ${d.triage.complaint}`, pid, avatar: stateImage(pid) });
      if (!modalOpen() && !S().emergency) triageModal(pid); else toastQueue.push(pid);
      renderNav(); if (view === "map") renderMap();
      return;
    }
    if (type === "result") {
      Sound.chime();
      const c = catalog.tests[e.test];
      if (view !== pid) toast({ title: `תוצאה הגיעה: ${c.name}`, text: `${Dt(pid).name}, חדר ${P(pid).room}`, pid, letter: "✓" });
      else { Engine.markRead(pid); renderTools(); }
      renderNav(); if (view === "map") renderMap();
      return;
    }
    if (type === "event") {
      const d = Dt(pid);
      if (e.level === "crit") Sound.warn(); else if (e.level === "warn") Sound.warn(); else Sound.soft();
      const avatar = e.companion && d.media.companionImage ? IMG(d.media.companionImage) : stateImage(pid);
      if (view !== pid || e.level !== "good") toast({ title: e.level === "good" ? `חדר ${P(pid).room}: עדכון` : `חדר ${P(pid).room}: ${first(d.name)}`, text: e.text, level: e.level, pid, avatar });
      scheduleNibp(pid);
      refresh(pid);
      return;
    }
    if (type === "state") { scheduleNibp(pid); refresh(pid); return; }
    if (type === "emergency") { closeModals(); showEmergency(pid); return; }
    if (type === "emergencyEnd") { emergencyOutcome(e.ok, e.text); refresh(pid); return; }
  }

  function scheduleNibp(pid) {
    const p = P(pid);
    if (p.monitor && p.nibp && Math.abs(p.nibp.sys - p.vitals.sys) >= 8) p.nibpDue = S().elapsed + 15000;
  }

  function refresh(pid) {
    renderNav();
    if (view === "map") renderMap();
    if (view === pid) { renderScene(); renderTools(); renderFoot(); renderPath(); }
  }

  // ---------- ניווט ----------
  function go(to) {
    if (to === view) return;
    view = to;
    $("start").hidden = to !== "start";
    $("bar").hidden = to === "start";
    $("map").hidden = to !== "map";
    $("room").hidden = !(to in (S() ? S().patients : {}));
    $("report").hidden = to !== "report";
    if (to === "map") renderMap();
    if (to === "report") renderReport();
    if (S() && to in S().patients) openRoom(to);
    else Sound.alarm("view", false);
    renderNav();
  }

  function renderNav() {
    if (!S()) return;
    const nav = $("nav"); nav.textContent = "";
    nav.append(h("button", { class: "tab map-tab", "aria-current": String(view === "map"), onclick: () => go("map") },
      h("span", { html: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2 9h16M8 3v14M13 9v8" stroke="currentColor" stroke-width="1.4"/></svg>' }), h("span", { class: "lbl" }, "מפת המיון")));
    // הרבה מטופלים (תורנות 3): לשוניות צפופות יותר כדי שכולן ייכנסו בשורה
    nav.classList.toggle("many", S().order.filter(id => P(id).arrived).length > 4);
    for (const id of S().order) {
      const p = P(id); if (!p.arrived) continue;
      const d = Dt(id);
      const unread = Object.values(p.tests).filter(t => t.arrived && !t.read).length;
      const alarm = (S().emergency && S().emergency.pid === id) || (p.monitor && alarmLevel(p) === 2);
      const b = h("button", { class: "tab", "aria-current": String(view === id), onclick: () => go(id), title: d.name },
        h("span", { class: "face", style: faceStyle(id) }),
        h("span", { class: `tri tri-${p.triage || "none"}` }),
        String(p.room), h("span", { class: "nm" }, ` · ${first(d.name)}`), p.closed ? " ✓" : "");
      if (alarm) b.append(h("span", { class: "badge alarm" }, "!"));
      else if (unread) b.append(h("span", { class: "badge" }, String(unread)));
      nav.append(b);
    }
    const cur = nav.querySelector('[aria-current="true"]');
    // רק כשעוברים מסך, כדי לא להילחם בגלילה של המשתמש
    if (cur && nav.dataset.view !== view && nav.scrollWidth > nav.clientWidth) cur.scrollIntoView({ block: "nearest", inline: "nearest" });
    nav.dataset.view = view;
  }

  // ---------- מפה ----------
  function renderMap() {
    const plan = $("plan"); plan.textContent = "";
    const byRoom = {};
    for (const id of S().order) { const p = P(id); if (p.arrived) byRoom[p.room] = id; }
    const bay = n => {
      const id = byRoom[n];
      if (!id) return h("div", { class: "bay empty" }, h("span", {}, `חדר ${n}`), h("span", {}, "פנוי"));
      const p = P(id), d = Dt(id);
      const unread = Object.values(p.tests).filter(t => t.arrived && !t.read).length;
      const pending = Object.values(p.tests).filter(t => !t.arrived).length;
      const meta = [];
      if (S().emergency && S().emergency.pid === id) meta.push(h("span", { class: "chip alarm" }, "חירום"));
      else if (p.monitor && alarmLevel(p) === 2) meta.push(h("span", { class: "chip alarm" }, "אזעקה במוניטור"));
      if (p.closed) meta.push(h("span", { class: "chip closed" }, p.closed.auto ? "הועבר לטיפול נמרץ" : `הועבר: ${catalog.dispositions[p.closed.dest]}`));
      else if (p.away) meta.push(h("span", { class: "chip away" }, p.away.label));
      if (unread) meta.push(h("span", { class: "chip result" }, `${unread} תוצאות חדשות`));
      if (pending) meta.push(h("span", { class: "chip" }, `${pending} בדיקות בדרך`));
      if (!p.closed) meta.push(h("span", { class: "chip" }, p.lastVisit == null ? "עוד לא נבדק" : `ביקור אחרון לפני ${minsAgo(p.lastVisit)} דק׳`));
      return h("button", { class: "bay occupied", onclick: () => go(id), "aria-label": `חדר ${n}: ${d.name}` },
        h("div", { class: "no" }, `חדר ${n}`),
        h("div", {},
          h("div", { class: "who" }, h("div", { class: "face", style: faceStyle(id) }),
            h("div", {}, h("div", { class: "name" }, h("span", { class: `tri tri-${p.triage || "none"}`, style: { display: "inline-block", width: "10px", height: "10px", borderRadius: "50%", marginInlineEnd: "6px" } }), `${d.name}, ${d.age}`),
              h("div", { class: "cc" }, d.triage.complaint))),
          h("div", { class: "meta" }, meta)));
    };
    const rooms = Math.max(game.rooms, S().order.length);
    plan.classList.toggle("big", rooms > game.rooms);
    for (let n = 1; n <= Math.ceil(rooms / 2); n++) plan.append(bay(n));
    plan.append(h("div", { class: "station" }, h("span", {}, "עמדת האחיות"), nurseOn() ? h("span", {}, `· ${game.nurse.title} ${game.nurse.name} במשמרת`) : null));
    for (let n = Math.ceil(rooms / 2) + 1; n <= rooms; n++) plan.append(bay(n));
    const waiting = S().order.filter(id => !P(id).arrived).length;
    $("mapLede").textContent = waiting ? "לוחצים על חדר כדי להיכנס. עוד מטופלים בדרך." : "לוחצים על חדר כדי להיכנס.";
  }

  // ---------- חדר ----------
  let curImg = "";
  function openRoom(pid) {
    const p = P(pid), d = Dt(pid);
    p.visits++;
    p.enteredAt = S().elapsed;
    Engine.markRead(pid);
    $("chartTitle").textContent = `${d.name}, ${d.age}`;
    curImg = "";
    renderScene(true);
    renderNurse();
    const log = $("log"); log.textContent = "";
    if (!p.log.some(e => e.type === "a")) {
      Engine.note(pid, { type: "a", who: "patient", text: d.openingLine, opening: true });
    } else p.log.forEach(e => appendLog(e, false));
    log.scrollTop = log.scrollHeight;
    setMode(p.closed ? "ask" : mode);
    renderTools(); renderFoot(); renderPath();
    monitor.reset();
    if (!S().tourDone && !p.closed) setTimeout(() => { if (view === pid && !modalOpen() && !S().emergency) startTour(); }, 450);
    if (!p.closed && !p.away && !matchMedia("(max-width: 860px)").matches) $("text").focus();
  }

  function renderScene(force) {
    const pid = view, p = P(pid), d = Dt(pid);
    const scene = $("scene");
    scene.className = `scene ${p.state}`;
    const src = stateImage(pid);
    if (force || !curImg) { $("ptImg").src = src; curImg = src; $("ptImg").alt = `${d.name} במיטה`; }
    else if (src !== curImg) {
      const a = $("ptImg"), b = $("ptImg2");
      b.src = src; b.style.opacity = 0; b.classList.remove("next");
      requestAnimationFrame(() => { b.style.opacity = 1; });
      setTimeout(() => { a.src = src; b.style.opacity = 0; b.classList.add("next"); }, 1450);
      curImg = src;
    }
    // צמיד
    $("bandClip").className = `clip tri-${p.triage || "none"}`;
    $("bandClip").onclick = () => triageModal(pid);
    $("bandName").textContent = `${d.name}, ${d.age}`;
    $("bandSub").textContent = `חדר ${p.room} · הגיע ב-${clockAt(p.arriveAt)} · ${d.triage.complaint}`;
    // מוניטור
    const on = p.monitor && !p.away && !p.closed;
    $("monitor").classList.toggle("off", !on);
    $("monScr").hidden = !on; $("monFoot").hidden = !on;
    $("monOff").hidden = on;
    if (!on) {
      const v = Engine.toVitals(d.vitals);
      $("monOff").replaceChildren(...[
        h("div", {}, p.closed || p.away ? "המוניטור מנותק" : "המוניטור לא מחובר"),
        h("div", { class: "tri-vitals" },
          h("span", {}, h("small", {}, "HR"), v.hr), h("span", {}, h("small", {}, "BP"), `${v.sys}/${v.dia}`),
          h("span", {}, h("small", {}, "SpO2"), `${v.spo2}%`), h("span", {}, h("small", {}, "RR"), v.rr), h("span", {}, h("small", {}, "T"), v.temp)),
        h("small", {}, `מדדים מהטריאז׳, ${clockAt(p.arriveAt)}`),
        !p.closed && !p.away ? h("button", { class: "btn", onclick: () => act("treat", "monitor") }, "חיבור למוניטור") : null].filter(Boolean));
    }
    $("monTemp").textContent = `T ${p.vitals.temp ?? "--"}°C`;
    // נקודות בדיקה
    const hs = $("hotspots"); hs.textContent = "";
    const spots = (d.media && d.media.hotspots) || {};
    const short = { head: "ראש ופנים", eyes: "עיניים", mouth: "פה וגרון", neck: "צוואר", chest: "לב וריאות", abdomen: "בטן", arms: "ידיים", legs: "רגליים" };
    for (const [r, [x, y]] of Object.entries(spots)) {
      hs.append(h("button", { class: `hot${p.examined[r] ? " done" : ""}`, style: { left: x + "%", top: y + "%" }, "aria-label": `בדיקה: ${catalog.exams[r].name}`, onclick: () => act("exam", r) }, h("span", {}, short[r] || catalog.exams[r].name)));
    }
    hs.hidden = mode !== "exam" || !!p.closed || !!p.away;
    // יציאה מהחדר / סיום
    $("awayBox").hidden = !p.away;
    if (p.away) $("awayBox").replaceChildren(h("b", {}, `${first(d.name)} ${p.away.label}`), h("span", {}, "יחזור בעוד כמה דקות. בינתיים אפשר לעבור למטופלים אחרים."));
    $("closedBox").hidden = !p.closed;
    if (p.closed) $("closedBox").replaceChildren(h("b", {}, p.closed.auto ? "צוות ההחייאה העביר אותו לטיפול נמרץ." : `הועבר: ${catalog.dispositions[p.closed.dest]}`),
      p.closed.dx ? h("div", {}, `האבחנה שלכם: ${p.closed.dx}`) : null, h("div", { class: "note" }, "התיק נשמר. המשוב המלא יופיע בדוח בסוף המשמרת."));
    const disabled = !!p.closed || !!p.away;
    $("text").disabled = disabled; $("cmd").querySelector(".btn.primary").disabled = disabled;
  }

  function renderFoot() {
    const p = P(view);
    $("disposeBtn").disabled = !!p.closed || !!p.away;
  }

  // ---------- האחות ----------
  // מרים נמצאת רק בדקות הראשונות של המשמרת
  const nurseMs = () => game.nurse.minutes * MIN;
  function nurseOn() { return !!S() && !S().nurseLeft && S().elapsed < nurseMs(); }
  function nurseLeftMin() { return Math.max(1, Math.ceil((nurseMs() - S().elapsed) / MIN)); }
  function letterDone(p, l) { return l.intents.some(i => p.asked[i]); }
  function renderNurse() {
    const pid = view, p = P(pid), box = $("nurse");
    box.hidden = !nurseOn(pid);
    if (box.hidden) return;
    const N = game.nurse;
    const min = !!S().nurseMin;
    box.className = `nurse${min ? " min" : ""}`;
    box.replaceChildren(
      h("header", {}, h("span", { class: "av" }, N.name[0]), h("span", {}, h("b", {}, `${N.name}, ${N.title}`)), h("span", { class: "grow" }),
        h("span", { class: "left", title: `${N.name} איתכם רק ב-${N.minutes} הדקות הראשונות` }, `איתכם עוד ${nurseLeftMin()} דק׳`),
        h("button", { type: "button", onclick: () => { S().nurseMin = !min; renderNurse(); } }, min ? "הצגה" : "הסתרה")),
      h("div", { class: "groups" }, N.groups.map(g => h("div", { class: "group" }, h("i", {}, g.name),
        g.letters.map(l => h("span", { class: `letter${letterDone(p, l) ? " on" : ""}`, tabindex: "0", "aria-label": `${l.en}: ${l.he}${letterDone(p, l) ? ", נשאל" : ""}` },
          h("b", {}, l.letter), h("small", {}, l.he), h("span", { class: "tip" }, `${l.en}: ${l.he}`)))))));
  }

  // רמז ממרים כשנתקעים: לפי הצעד הבא במסלול, או אות שעוד לא נשאלה
  function nurseCheck() {
    const pid = view;
    if (!S() || !(pid in S().patients) || !nurseOn() || modalOpen() || S().emergency || S().paused || tourOn) return;
    const p = P(pid), d = Dt(pid), N = game.nurse;
    if (p.closed || p.away || p.hints >= N.maxHints) return;
    const base = Math.max(p.lastAct || 0, p.lastAsk || 0, p.lastHintAt || 0, p.enteredAt || 0);
    if (S().elapsed - base < N.hintAfterSeconds * 1000) return;
    const said = p.nurseSaid || (p.nurseSaid = {});
    const miss = N.groups.flatMap(g => g.letters).find(l => !letterDone(p, l));
    const cur = PATH.find(s => !pathDone(p, s.id));
    let key = null, text = null;
    if (!p.monitor && (d.treatments.monitor || {}).grade === "helpful" && !said.monitor) { key = "monitor"; text = N.stepHints.monitor; }
    else if (cur && cur.id === "history" && miss) { text = N.hintText[miss.intents[0]] || miss.he; }
    else if (cur && N.stepHints[cur.id] && !said[cur.id]) { key = cur.id; text = N.stepHints[cur.id]; }
    else if (miss) { text = N.hintText[miss.intents[0]] || miss.he; }
    if (!text) return;
    if (key) said[key] = true;
    p.hints++; p.lastHintAt = S().elapsed;
    Engine.note(pid, { type: "nurse", text });
  }

  function nurseClock() {
    if (!S() || S().ended || S().nurseLeft) return;
    const N = game.nurse, inRoom = view in S().patients && !P(view).closed;
    if (!S().nurseWarned && S().elapsed >= nurseMs() - MIN) {
      S().nurseWarned = true;
      if (inRoom) Engine.note(view, { type: "nurse", text: N.warnText });
    }
    if (S().elapsed >= nurseMs()) {
      S().nurseLeft = true;
      if (inRoom) Engine.note(view, { type: "nurse", text: N.leaveText });
      toast({ title: `${N.name} הלכה לחדר אחר`, text: "מכאן ממשיכים לבד. מסלול הטיפול ומנהל המיון נשארים.", letter: N.name[0] });
      if (view in S().patients) renderNurse();
      if (view === "map") renderMap();
      return;
    }
    const m = nurseLeftMin();
    if (m !== S().nurseShownMin) { S().nurseShownMin = m; if (view in S().patients) renderNurse(); }
  }

  // ---------- מסלול הטיפול ----------
  const PATH = game.path;
  function pathDone(p, id) {
    switch (id) {
      case "triage": return !!p.triage;
      case "history": return Object.keys(p.asked).length >= 5;
      case "exam": return Object.keys(p.examined).length >= 2;
      case "tests": return Object.keys(p.tests).length > 0;
      case "treat": return p.given.some(g => !g.blocked && !g.emergency && g.id !== "monitor");
      case "dispose": return !!p.closed;
    }
    return false;
  }
  function goStep(s) {
    if (s.id === "triage") return triageModal(view);
    if (s.id === "dispose") return disposeModal();
    setMode(s.mode);
    if (s.mode !== "exam") $("text").focus();
  }
  function renderPath() {
    const pid = view; if (!S() || !(pid in S().patients)) return;
    const p = P(pid), box = $("path");
    const cur = PATH.find(s => !pathDone(p, s.id));
    const kind = alarmKind(p);
    const off = !!p.closed || !!p.away;
    const steps = h("ol", { class: "steps" }, PATH.map((s, i) => {
      const done = pathDone(p, s.id);
      return h("li", { class: done ? "done" : s === cur ? "cur" : "" },
        h("button", { type: "button", title: s.how, disabled: off ? true : null, onclick: () => goStep(s) }, h("i", {}, done ? "✓" : String(i + 1)), h("span", {}, s.label)));
    }));
    let next;
    if (p.closed) next = h("div", { class: "next" }, h("b", {}, "סיימתם: "), "הטיפול הסתיים והתיק נשמר.");
    else if (p.away) next = h("div", { class: "next" }, h("b", {}, "עכשיו: "), "המטופל מחוץ לחדר. הוא יחזור בעוד כמה דקות.");
    else if (kind) next = h("div", { class: "next alarm" }, h("span", { class: "ic" }, "!"), h("span", {}, h("b", {}, "אזעקה: "), `${game.alarms[kind].title}. `, h("button", { type: "button", class: "link", onclick: () => alarmHelp(kind) }, "מה עושים?")));
    else if (cur) next = h("div", { class: "next" }, h("b", {}, "הצעד הבא: "), cur.how, " ", h("button", { type: "button", class: "link", onclick: () => goStep(cur) }, cur.go));
    box.replaceChildren(steps, next);
    box.dataset.kind = kind || "";
  }

  // ---------- אזעקות: מה זה אומר ומה עושים ----------
  function alarmKind(p) {
    const v = displayVitals(p);
    if (!v.on || v.rhythm === "vf" || Monitor.alarmLevel(v) < 2) return null;
    if (p.nibp && p.nibp.sys < 80) return "lowBp";
    if (v.hr < 40) return "lowHr";
    if (v.spo2 < 88) return "lowSpo2";
    if (v.hr > 150) return "highHr";
    return null;
  }
  function alarmValue(p, kind) {
    if (kind === "lowBp") return `${p.nibp.sys}/${p.nibp.dia}`;
    if (kind === "lowSpo2") return `${p.vitals.spo2}%`;
    return String(p.vitals.hr);
  }
  function alarmHelp(kind) {
    const A = game.alarms[kind]; if (!A) return;
    modal([h("header", {}, h("span", { class: "alarm-ic" }, "!"), h("div", { class: "grow" }, h("h2", {}, `אזעקה: ${A.title}`), h("div", { class: "note" }, "תקין: ", rt(A.normal))), h("button", { class: "btn", onclick: closeModals }, "סגירה")),
      h("div", { class: "body help" },
        h("p", {}, A.means),
        h("h3", {}, "מה עושים כשיש אזעקה"),
        h("ol", {}, game.alarmSteps.map(x => h("li", {}, x))),
        h("h3", {}, "שאלות לחשוב עליהן"),
        h("ul", {}, A.think.map(x => h("li", {}, rt(x))))),
      h("div", { class: "foot" }, h("button", { class: "btn primary", onclick: closeModals }, "הבנתי"))]);
  }

  // ---------- עזרה וסיור ----------
  function helpModal() {
    const inRoom = S() && view in S().patients;
    modal([h("header", {}, h("div", { class: "grow" }, h("h2", {}, "איך מטפלים במטופל")), h("button", { class: "btn", onclick: closeModals }, "סגירה")),
      h("div", { class: "body help" },
        h("ol", {}, PATH.map(s => h("li", {}, h("b", {}, `${s.label}: `), s.how))),
        h("p", { class: "note" }, "אין סדר מחייב. המסלול שמעל השיחה מראה מה כבר עשיתם."),
        h("h3", {}, "כשיש אזעקה במוניטור"),
        h("ol", {}, game.alarmSteps.map(x => h("li", {}, x))),
        h("h3", {}, "מנהל המיון"),
        h("p", {}, game.director.about),
        h("p", { class: "note" }, "השעון ממשיך לרוץ גם כשהחלון פתוח. 'עצירה' בסרגל עוצרת אותו.")),
      h("div", { class: "foot" }, h("button", { class: "btn primary", onclick: closeModals }, "הבנתי"),
        inRoom ? h("button", { class: "btn", onclick: () => { closeModals(); startTour(); } }, "סיור בחדר שוב") : null)], { wide: false });
  }

  function startTour() {
    if (tourOn || !S() || !(view in S().patients)) return;
    const visible = el => el && el.getClientRects().length > 0;
    const steps = game.tour.filter(s => visible(document.querySelector(s.el)));
    if (!steps.length) return;
    tourOn = true;
    const wasPaused = S().paused; S().paused = true;
    let i = 0;
    const spot = h("div", { class: "spot" }), bub = h("div", { class: "bub", role: "dialog", "aria-modal": "true", "aria-live": "polite" });
    const wrap = h("div", { id: "tour" }, spot, bub);
    document.body.append(wrap);
    const end = () => { wrap.remove(); removeEventListener("resize", place); document.removeEventListener("keydown", key, true); tourOn = false; S().tourDone = true; S().paused = wasPaused; save(); };
    const nextStep = () => { if (++i >= steps.length) end(); else place(); };
    function key(e) { if (e.key === "Escape") { e.stopPropagation(); end(); } }
    function place() {
      const s = steps[i], r = document.querySelector(s.el).getBoundingClientRect(), pad = 6;
      Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
      const last = i === steps.length - 1;
      bub.replaceChildren(h("div", { class: "k" }, `${i + 1} מתוך ${steps.length}`), h("h3", {}, s.title), h("p", {}, s.text),
        h("div", { class: "row" }, h("button", { class: "btn primary", onclick: nextStep }, last ? "מתחילים" : "הבא"), last ? null : h("button", { class: "btn ghost", onclick: end }, "דילוג על הסיור")));
      const bw = Math.min(340, innerWidth - 24); bub.style.width = `${bw}px`;
      const bh = bub.offsetHeight;
      let top = r.bottom + 14;
      if (top + bh > innerHeight - 12) top = r.top - bh - 14;
      if (top < 12) top = Math.min(innerHeight - bh - 12, Math.max(12, r.top + 16));
      const left = Math.max(12, Math.min(innerWidth - bw - 12, r.left + r.width / 2 - bw / 2));
      bub.style.top = `${top}px`; bub.style.left = `${left}px`;
      bub.querySelector(".btn").focus();
    }
    addEventListener("resize", place);
    document.addEventListener("keydown", key, true);
    place();
  }

  // ---------- מנהל המיון: שאלות שעולות קרדיט ----------
  const credit = () => S().credit ?? game.director.start;
  function renderCredit() {
    if (!S()) return;
    const c = credit(), el = $("credit");
    el.querySelector("b").textContent = c;
    el.classList.toggle("low", c < game.director.start * 0.8);
  }
  function consultModal() {
    const pid = view; if (!(pid in S().patients)) return;
    const p = P(pid), B = game.director;
    modal([h("header", {}, h("span", { class: "boss-av" }, B.letter), h("div", { class: "grow" }, h("h2", {}, `${B.name}, ${B.title}`), h("div", { class: "note" }, `כל שאלה מורידה ${B.cost} נקודות. יש לכם ${credit()} נקודות קרדיט.`)), h("button", { class: "btn", onclick: closeModals }, "סגירה")),
      h("div", { class: "body" }, h("div", { class: "qs" }, B.questions.map(q => h("button", { type: "button", class: "btn", disabled: p.closed || p.away ? true : null, onclick: () => { closeModals(); consult(pid, q); } },
        h("span", {}, q.label), h("small", {}, `−${B.cost}`)))),
        h("p", { class: "note" }, "המנהל עונה לפי מה שאתם יודעים עכשיו על המטופל. הקרדיט מופיע בדוח בסוף."))]);
  }
  function consult(pid, q) {
    const s = S(), B = game.director;
    s.credit = credit() - B.cost; s.consults = (s.consults || 0) + 1;
    Engine.note(pid, { type: "q", text: `למנהל המיון: ${q.label}` });
    Engine.note(pid, { type: "senior", text: bossAnswer(pid, q.id) });
    P(pid).lastAct = s.elapsed;
    renderCredit(); save();
  }
  function bossAnswer(pid, kind) {
    const p = P(pid), d = Dt(pid), b = Engine.debrief(pid), A = game.director.answers;
    const next = k => d.debrief.mustDo.map((m, i) => ({ m, r: b.mustDo[i] })).find(x => x.m.action.startsWith(k + ":") && !x.r.done);
    if (kind === "ask") { const k = b.keyAsked.find(x => !x.asked); return k ? `הייתי שואל: "${k.label}"` : A.askDone; }
    if (kind === "test") { const x = next("test"); return x ? `הייתי מזמין: ${x.r.name}. ${x.m.why}` : A.testDone; }
    if (kind === "treat") {
      if (p.state === "crash" && p.crash && p.crash.recoverWith) return `קודם כול לייצב: ${catalog.treatments[p.crash.recoverWith].name}. משהו ממה שנתן קודם הפיל את המדדים.`;
      const x = next("treat"); return x ? `הצעד הבא שלי: ${x.r.name}. ${x.m.why}` : A.treatDone;
    }
    if (kind === "avoid") { const a = b.avoided.find(x => !x.given); return a ? `הייתי נזהר מ: ${a.name}. ${a.why || ""}` : A.avoidDone; }
    return "";
  }

  // ---------- יומן ----------
  function appendLog(e, scroll) {
    const pid = view, d = Dt(pid), log = $("log");
    const time = h("span", { class: "t" }, clockAt(e.t));
    let li;
    switch (e.type) {
      case "q": li = h("li", { class: `q${e.via === "bank" ? " via-bank" : ""}` }, e.via === "bank" ? h("span", { class: "from" }, "מהרשימה") : null, e.text, time); break;
      case "a":
        if (e.who === "companion") {
          const img = d.media.companionImage ? IMG(d.media.companionImage) : "";
          li = h("li", { class: "a comp" }, h("span", { class: "av", style: { backgroundImage: `url("${img}")` } }),
            h("div", {}, h("span", { class: "who" }, `${d.companion.name}, ${d.companion.role}`), rt(e.text)));
        } else {
          li = h("li", { class: "a" }, h("span", { class: "who" }, first(d.name), time), e.label ? h("span", { class: "understood" }, `הבנתי: ${e.label}`) : null, rt(e.text));
        }
        break;
      case "exam": li = h("li", { class: "card exam" }, h("h4", {}, `בדיקה: ${e.label}`, time), rt(e.text)); break;
      case "order": {
        const mins = Math.max(1, Math.round((e.readyAt - e.t) / MIN));
        li = h("li", { class: "order" }, "הוזמן: ", h("b", {}, e.label), ` · התוצאה בעוד כ-${mins} דק׳`, e.queued ? " (יש תור)" : "", time);
        break;
      }
      case "result": {
        const body = e.rows ? panelTable(e.rows) : h("div", {}, rt(e.text));
        li = h("li", { class: "card result", id: `res-${e.test}-${e.t}` }, h("h4", {}, `תוצאה: ${e.label}`, time), body);
        break;
      }
      case "treat": li = h("li", { class: `card treat${e.blocked ? " blocked" : ""}` }, h("h4", {}, `${e.blocked ? "לא בוצע" : "טיפול"}: ${e.label}`, time), rt(e.text)); break;
      case "event": li = h("li", { class: `ev ${e.level}` }, h("span", { class: "ic" }, e.level === "good" ? "✓" : "!"), h("div", {}, rt(e.text), time)); break;
      case "senior": li = h("li", { class: "senior-say" }, h("span", { class: "av" }, game.director.letter), h("div", {}, h("b", {}, `${game.director.name}: `), rt(e.text)), time); break;
      case "alarm": {
        const A = game.alarms[e.kind] || { title: "אזעקה", normal: "" };
        li = h("li", { class: "ev crit alarm-card" }, h("span", { class: "ic" }, "!"),
          h("div", {}, h("b", {}, `אזעקה במוניטור: ${A.title} `), num(e.value), time,
            h("div", { class: "norm" }, "תקין: ", rt(A.normal), " · ", h("button", { type: "button", class: "link", onclick: () => alarmHelp(e.kind) }, "מה עושים?"))));
        break;
      }
      case "nurse": li = h("li", { class: "nurse-say" }, h("span", { class: "av" }, game.nurse.name[0]), h("div", {}, h("b", {}, `${game.nurse.name}: `), e.text)); break;
      case "unsure": {
        const opts = h("div", { class: "opts" });
        for (const o of e.options) opts.append(o.kind === "bank"
          ? h("button", { class: "btn bankopt", type: "button", onclick: bankModal }, o.label)
          : h("button", { class: "btn", type: "button", disabled: e.resolved ? true : null, onclick: () => { e.resolved = true; [...opts.children].forEach(b => b.disabled = true); act(o.kind, o.id); } }, o.label));
        li = h("li", { class: "unsure" }, e.text, opts);
        break;
      }
      default: li = h("li", { class: "sys" }, rt(e.text), time);
    }
    log.append(li);
    if (scroll) log.scrollTop = log.scrollHeight;
  }

  function panelTable(rows) {
    return h("table", { class: "panel" }, h("tr", {}, h("th", {}, "מדד"), h("th", {}, "תוצאה"), h("th", {}, "טווח תקין")),
      rows.map(r => h("tr", { class: r.flag ? "flag" : "" }, h("td", {}, r.name),
        h("td", {}, num(`${r.value} ${r.unit}`), r.flag ? h("span", { class: "arrow" }, r.flag === "high" ? " ▲" : " ▼") : ""),
        h("td", {}, num(r.range)))));
  }

  // ---------- כלים לפי מצב ----------
  const MODES = [
    ["ask", "לשאול", '<path d="M3 4h14v9H8l-4 3v-3H3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'],
    ["exam", "לבדוק", '<circle cx="10" cy="5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 18v-5a5 5 0 0 1 10 0v5" fill="none" stroke="currentColor" stroke-width="1.6"/>'],
    ["test", "בדיקות", '<path d="M7 2h6M8 2v6l-4 8a1.5 1.5 0 0 0 1.3 2h9.4A1.5 1.5 0 0 0 16 16l-4-8V2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'],
    ["treat", "טיפול", '<rect x="3" y="7" width="14" height="6" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 7v6" stroke="currentColor" stroke-width="1.6"/>']
  ];
  const PLACE = { ask: "אפשר כמה שאלות, עם פסיק: ממתי זה כואב, יש חום?", test: "איזו בדיקה? למשל: ספירת דם", treat: "איזה טיפול? כתבו בחופשיות", exam: "לוחצים על אזור בתמונה" };
  function setMode(m) {
    mode = m; document.body.dataset.mode = m;
    $("modes").replaceChildren(...MODES.map(([id, name, ic]) => h("button", { type: "button", "aria-pressed": String(id === m), onclick: () => { setMode(id); if (id !== "exam") $("text").focus(); } },
      h("span", { html: `<svg viewBox="0 0 20 20" aria-hidden="true">${ic}</svg>` }), name)));
    $("text").placeholder = PLACE[m];
    $("text").closest(".inputrow").hidden = m === "exam";
    hideSugg();
    if (view in (S() ? S().patients : {})) { renderTools(); const p = P(view); $("hotspots").hidden = m !== "exam" || !!p.closed || !!p.away; }
  }

  function renderTools() {
    const pid = view, p = P(pid), tools = $("tools");
    tools.textContent = "";
    renderSide();
    if (mode === "ask" && sideOn()) {
      tools.append(h("div", { class: "hint" }, "לא בטוחים איך לנסח? הרשימה בצד מראה שאלות שהמחשב מכיר."));
    } else if (mode === "ask") {
      tools.append(h("div", { class: "hint inline" }, "לא בטוחים איך לנסח?"),
        h("button", { type: "button", id: "bankBtn", class: `chip bank${S().bankNudge ? " nudge" : ""}`, onclick: bankModal, disabled: p.closed || p.away ? true : null },
          h("span", { html: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4h12M4 8h12M4 12h8M4 16h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>' }), game.questionBank.title));
    } else if (mode === "exam") {
      tools.append(h("div", { class: "hint" }, "לוחצים על אזור בגוף שבתמונה. בדיקות נוספות:"));
      const onBody = new Set(Object.keys((Dt(pid).media || {}).hotspots || {}));
      for (const [id, e] of Object.entries(catalog.exams)) {
        if (onBody.has(id)) continue;
        tools.append(h("button", { type: "button", class: `chip${p.examined[id] ? " done" : ""}`, onclick: () => act("exam", id), disabled: p.closed || p.away ? true : null }, e.name));
      }
    } else if (mode === "test") {
      const list = Object.entries(p.tests);
      if (!list.length) tools.append(h("div", { class: "hint" }, "הבדיקות רצות ברקע. אפשר להמשיך לעבוד בזמן שמחכים."));
      for (const [id, t] of list) {
        const pct = t.arrived ? 100 : Math.min(99, Math.round(100 * (S().elapsed - t.orderedAt) / (t.readyAt - t.orderedAt)));
        const left = Math.max(0, Math.ceil((t.readyAt - S().elapsed) / 1000));
        tools.append(h("button", { type: "button", class: `chip${t.arrived ? " ready" : ""}`, style: { "--p": pct + "%" }, title: t.arrived ? "לחצו כדי לראות את התוצאה" : "בדרך",
          onclick: () => { const el = [...$("log").querySelectorAll(`[id^="res-${id}-"]`)].pop(); if (el) el.scrollIntoView({ behavior: "smooth", block: "center" }); } },
          h("span", { class: "ring" }), catalog.tests[id].name, t.arrived ? "" : h("span", { class: "t" }, num(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`))));
      }
    } else if (mode === "treat") {
      const given = p.given.filter(g => !g.blocked && !g.emergency);
      if (!given.length) tools.append(h("div", { class: "hint" }, "כותבים את שם הטיפול או מה הוא עושה. גם עם שגיאות כתיב."));
      const seen = new Set();
      for (const g of given) { if (seen.has(g.id)) continue; seen.add(g.id); tools.append(h("span", { class: "chip done" }, catalog.treatments[g.id].name)); }
    }
  }

  // ---------- פעולות ----------
  // via: "bank" כשהשאלה נבחרה מבנק השאלות, אחרת נכתבה לבד. נרשם רק בפעם הראשונה שהשאלה נשאלת.
  function act(kind, id, via) {
    const pid = view, p = P(pid);
    if (!pid || !(pid in S().patients) || p.closed || p.away) return;
    if (kind === "ask") {
      p.via = p.via || {};
      if (!p.asked[id]) p.via[id] = via === "bank" ? "bank" : "typed";
      S().missStreak = 0; S().bankNudge = false;
      Engine.ask(pid, id);
    }
    if (kind === "exam") Engine.exam(pid, id);
    if (kind === "test") Engine.order(pid, id);
    if (kind === "treat") Engine.treat(pid, id);
    p.lastVisit = S().elapsed; p.lastAct = S().elapsed;
    if (kind === "treat") scheduleNibp(pid);
    if (kind === "ask") renderNurse();
    renderScene(); renderTools(); renderNav(); renderPath(); save();
  }

  function send(text) {
    const pid = view;
    if (!text.trim()) return;
    P(pid).lastAct = S().elapsed;
    if (mode === "ask") Engine.note(pid, { type: "q", text });
    else Engine.note(pid, { type: "q", text: `${mode === "test" ? "בדיקה" : "טיפול"}: ${text}` });
    // כמה שאלות בהודעה אחת: עונים על כל אחת בנפרד
    if (mode === "ask") {
      const many = Matcher.matchMany(text, SOURCES.ask);
      if (many.length > 1) {
        for (const { text: part, result: r } of many) {
          if (r.status === "ok") act("ask", r.id);
          else if (r.status === "unsure") Engine.note(pid, { type: "unsure", text: `על "${part}": התכוונתם ל...`, options: r.options.map(id => ({ kind: "ask", id, label: labelOf("ask", id) })) });
          else askMiss(pid, part, `את החלק "${part}" לא הבנתי. נסו לשאול אותו שוב במילים אחרות, או לבחור מהרשימה.`);
        }
        renderTools();
        return;
      }
    }
    const r = Matcher.match(text, SOURCES[mode]);
    // מילה אחת שמתאימה לכמה בדיקות או טיפולים (למשל "קריש") לא מבצעת כלום: מציגים את כל האפשרויות
    const amb = mode !== "ask" && ambiguous(text, r);
    const offer = () => Engine.note(pid, { type: "unsure", text: amb.length > 1 ? `"${text}" מתאים לכמה ${mode === "test" ? "בדיקות" : "טיפולים"} שונים. בחרו את מה שהתכוונתם:` : "התכוונתם ל...?", options: amb.map(id => ({ kind: mode, id, label: labelOf(mode, id) })) });
    if (amb && r.status !== "none") return offer();
    if (r.status === "ok") return act(mode, r.id);
    // אולי זה שייך למקום אחר (למשל צנתור: בדיקה או טיפול?)
    // משאלה לבדיקה או לטיפול עוברים רק כשההתאמה חזקה, כדי ש"משתנה" לא יהפוך ל"שתן"
    for (const other of ["test", "treat", "ask"].filter(k => k !== mode)) {
      const o = Matcher.match(text, SOURCES[other]);
      if (o.status === "ok" && (other !== "ask" || mode !== "exam") && (mode !== "ask" || o.score >= 0.95)) {
        const where = { test: "בבדיקות", treat: "בטיפולים", ask: "בשאלות" }[other];
        Engine.note(pid, { type: "unsure", text: `זה נמצא ${where}:`, options: [{ kind: other, id: o.id, label: labelOf(other, o.id) }] });
        return;
      }
    }
    if (amb) return offer();
    if (r.status === "unsure") {
      Engine.note(pid, { type: "unsure", text: "התכוונתם ל...", options: r.options.map(id => ({ kind: mode, id, label: labelOf(mode, id) })) });
      return;
    }
    if (mode === "ask") return askMiss(pid, text, "לא הבנתי. נסו לכתוב אחרת, במילה או שתיים, או לבחור מהרשימה.");
    S().misses.push({ pid, mode, text, t: S().elapsed });
    Engine.note(pid, { type: "sys", text: "לא הבנתי. נסו לכתוב אחרת, במילה או שתיים." });
  }

  function ambiguous(text, r) {
    if (r.status === "ok" && r.score >= 1.2) return null;           // שם מלא או כינוי מוכר במדויק
    if (Matcher.clean(text).split(" ").filter(Boolean).length !== 1) return null;
    const rk = Matcher.rank(text, SOURCES[mode], 6);
    if (!rk.length) return null;
    const ties = rk.filter(x => rk[0].score - x.score < 0.06).map(x => x.id);
    const ids = [...new Set(ties.length >= 2 ? ties : [...(r.status === "none" ? [] : r.options), ...ties])].slice(0, 4);
    return ids.length >= 2 || (r.status === "none" && ids.length) ? ids : null;   // גם הצעה אחת עדיפה על "לא הבנתי"
  }

  // ---------- בנק השאלות: רשימה כללית של כל מה שהמשחק מבין ----------
  // אחרי "לא הבנתי" מציעים את הבנק; אחרי שתי החמצות ברצף הוא נפתח מעצמו.
  function askMiss(pid, text, msg) {
    const s = S();
    s.misses.push({ pid, mode: "ask", text, t: s.elapsed });
    s.missStreak = (s.missStreak || 0) + 1; s.bankNudge = true;
    Engine.note(pid, { type: "unsure", text: msg, bank: true, options: [{ kind: "bank", label: game.questionBank.title }] });
    renderTools();
    if (s.missStreak >= 2 && !modalOpen() && !sideOn()) setTimeout(() => { if (!modalOpen() && view === pid) bankModal(); }, 700);
  }
  // ---------- רשימת השאלות בצד (מסך רחב) ----------
  // כברירת מחדל הרשימה פתוחה בצד, כי הניסוח הוא הקושי הגדול. אפשר להסתיר אותה, והבחירה נשמרת.
  const sideWanted = () => { try { return localStorage.getItem("er-qside") !== "0"; } catch (e) { return true; } };
  const sideFits = () => matchMedia("(min-width: 1200px)").matches;
  const sideOn = () => sideWanted() && sideFits();
  function setSide(on) {
    try { localStorage.setItem("er-qside", on ? "1" : "0"); } catch (e) {}
    renderSide(); renderTools();
  }
  function renderSide() {
    const box = $("qside"), room = $("room");
    const on = !!(S() && view in S().patients) && sideWanted();
    room.classList.toggle("with-qside", on);
    if (!on) { box.textContent = ""; box.dataset.sig = ""; return; }
    const pid = view, p = P(pid), Q = game.questionBank, locked = p.closed || p.away;
    // המסך מתעדכן כל כמה שניות. בונים את הרשימה מחדש רק כשמשהו בה השתנה, ושומרים על מקום הגלילה
    const sig = `${pid}|${!!locked}|${Object.keys(p.asked).join()}|${S().bankNudge ? S().misses.length : ""}`;
    if (box.dataset.sig === sig && box.firstChild) return;
    const old = box.querySelector(".qs-body"), keep = old && box.dataset.pid === pid ? old.scrollTop : 0;
    box.dataset.sig = sig; box.dataset.pid = pid;
    box.textContent = "";
    box.append(
      h("div", { class: "qs-head" }, h("h2", {}, Q.title), h("button", { type: "button", class: "btn ghost", onclick: () => setSide(false), title: "הסתרת הרשימה. אפשר להחזיר אותה מהכפתור מתחת לשיחה" }, "הסתרה")),
      h("p", { class: "qs-intro" }, "רשימה כללית, זהה לכל המטופלים. מה חשוב לשאול את המטופל הזה, מחליטים אתם. לחיצה שואלת."),
      h("div", { class: "qs-body" }, Q.groups.map(g => h("section", {}, h("h3", {}, g.name),
        h("div", { class: "bq" }, g.intents.map(id => h("button", { type: "button", class: `chip${p.asked[id] ? " done" : ""}`, disabled: locked ? true : null, title: p.asked[id] ? "כבר נשאל. לחיצה שואלת שוב" : null,
          onclick: () => { Engine.note(pid, { type: "q", text: intents[id].label, via: "bank" }); act("ask", id, "bank"); } },
          p.asked[id] ? h("span", { class: "tick", "aria-hidden": "true" }, "✓") : null, intents[id].label)))))));
    box.querySelector(".qs-body").scrollTop = keep;
    if (S().bankNudge) { box.classList.remove("nudge"); void box.offsetWidth; box.classList.add("nudge"); }
  }
  function bankModal() {
    const pid = view; if (!S() || !(pid in S().patients)) return;
    const p = P(pid), Q = game.questionBank, locked = p.closed || p.away;
    S().bankNudge = false; renderTools();
    modal([h("header", {}, h("div", { class: "grow" }, h("h2", {}, Q.title), h("div", { class: "note" }, Q.intro)),
        sideFits() ? h("button", { class: "btn", onclick: () => { closeModals(); setSide(true); } }, "להציג בצד") : null,
        h("button", { class: "btn", onclick: closeModals }, "סגירה")),
      h("div", { class: "body bank" },
        Q.groups.map(g => h("section", {}, h("h3", {}, g.name),
          h("div", { class: "bq" }, g.intents.map(id => h("button", { type: "button", class: `chip${p.asked[id] ? " done" : ""}`, disabled: locked ? true : null, title: p.asked[id] ? "כבר נשאל. לחיצה שואלת שוב" : null,
            onclick: () => { closeModals(); Engine.note(pid, { type: "q", text: intents[id].label, via: "bank" }); act("ask", id, "bank"); } },
            p.asked[id] ? h("span", { class: "tick", "aria-hidden": "true" }, "✓") : null, intents[id].label))))),
        h("p", { class: "note" }, Q.note))], { wide: true });
  }

  // הצעות תוך כדי הקלדה (בדיקות וטיפולים)
  function showSugg() {
    const v = $("text").value.trim();
    if (mode === "ask" || v.length < 2) return hideSugg();
    suggList = Matcher.rank(v, SOURCES[mode], 4);
    if (!suggList.length) return hideSugg();
    suggIdx = -1;
    $("sugg").replaceChildren(...suggList.map((s, i) => h("li", { role: "option", "aria-selected": "false", onmousedown: ev => { ev.preventDefault(); pickSugg(i); } }, labelOf(mode, s.id))));
    $("sugg").hidden = false;
  }
  function hideSugg() { $("sugg").hidden = true; suggList = []; suggIdx = -1; }
  function pickSugg(i) {
    const s = suggList[i]; if (!s) return;
    Engine.note(view, { type: "q", text: `${mode === "test" ? "בדיקה" : "טיפול"}: ${$("text").value.trim()}` });
    $("text").value = ""; hideSugg(); act(mode, s.id);
  }

  // ---------- מוניטור ----------
  function displayVitals(p) {
    const d = Dt(p.id), mon = d.monitor || {};
    const vf = p.vitals.rhythm === "vf";
    return { on: p.monitor && !p.away && !p.closed, rhythm: vf ? "vf" : ((p.state === "better" && mon.rhythmAfter) || mon.rhythm || "sinus"), hr: p.vitals.hr, spo2: p.vitals.spo2, rr: p.vitals.rr,
      sys: p.nibp ? p.nibp.sys : p.vitals.sys, st: p.state === "better" ? (mon.stAfter || 0) : (mon.st || 0) };
  }
  function alarmLevel(p) { return Monitor.alarmLevel(displayVitals(p)); }

  function updateNums(force) {
    const pid = view; if (!(pid in S().patients)) return;
    const p = P(pid), v = displayVitals(p);
    if (!v.on) return;
    const t = performance.now();
    if (!force && t - lastNums < 1000) return;
    lastNums = t;
    const vf = v.rhythm === "vf";
    const set = (id, text, cls) => { const el = $(id); el.querySelector("b").textContent = text; el.classList.toggle("lo", cls === 1); el.classList.toggle("crit", cls === 2); };
    const jit = (x, a) => Math.round(x + (Math.random() * 2 - 1) * a);
    set("nHr", vf ? "---" : jit(v.hr, 1), vf || v.hr < 40 ? 2 : v.hr < 50 || v.hr > 120 ? 1 : 0);
    set("nSp", vf ? "--" : Math.min(100, jit(v.spo2, 0.6)), !vf && v.spo2 < 88 ? 2 : !vf && v.spo2 < 92 ? 1 : 0);
    set("nRr", vf ? "--" : jit(v.rr, 0.6), 0);
    const bp = p.nibp;
    $("nBp").querySelector("b").textContent = bp ? `${bp.sys}/${bp.dia}` : "--/--";
    $("nBp").querySelector("i").textContent = bp ? `נמדד ${clockAt(bp.t)}` : "";
    $("nBp").classList.toggle("crit", !!bp && bp.sys < 80);
    $("nBp").classList.toggle("lo", !!bp && bp.sys >= 80 && bp.sys < 90);
    const lvl = Monitor.alarmLevel(v);
    const kind = alarmKind(p);
    const txt = vf ? "פרפור חדרים" : kind ? `${game.alarms[kind].title} · מה עושים?` : "";
    $("alarmTxt").hidden = !txt; $("alarmTxt").textContent = txt; $("alarmTxt").dataset.kind = kind || "";
    if (($("path").dataset.kind || "") !== (kind || "")) renderPath();
    const silenced = p.alarmSilencedUntil > S().elapsed;
    $("silenceBtn").hidden = lvl < 2;
    $("silenceBtn").textContent = silenced ? "מושתק" : "השתקה";
    $("scene").classList.toggle("alarming", lvl === 2 && !silenced);
  }

  function alarmsTick() {
    if (!S() || S().paused || S().ended) { Sound.alarm("room", false); return; }
    let any = false;
    for (const id of S().order) {
      const p = P(id); if (!p.arrived || p.closed) continue;
      if (p.monitor && !p.away) {
        if (!p.nibp || S().elapsed - p.nibp.t > 3 * MIN || (p.nibpDue && S().elapsed >= p.nibpDue)) { p.nibpDue = 0; if (p.vitals.rhythm !== "vf") Engine.measureBp(id, true); }
        if (alarmLevel(p) === 2 && p.alarmSilencedUntil <= S().elapsed) any = true;
        const k = alarmKind(p);
        if (k && p.alarmKind !== k) { p.alarmKind = k; Engine.note(id, { type: "alarm", kind: k, value: alarmValue(p, k) }); }
        else if (!k && p.alarmKind) p.alarmKind = null;
      }
    }
    Sound.alarm("room", any && !S().emergency);
  }

  // ---------- חלונות ----------
  function closeModals() { $("layer").textContent = ""; }
  function modal(content, { wide, onclose } = {}) {
    closeModals();
    const veil = h("div", { class: "veil", onclick: e => { if (e.target === veil && onclose !== false) { closeModals(); onclose && onclose(); } } }, h("div", { class: `sheet${wide ? " wide" : ""}`, role: "dialog", "aria-modal": "true" }, content));
    $("layer").append(veil);
    const f = veil.querySelector("[autofocus], button, input, textarea"); if (f) f.focus();
    return veil;
  }
  function nextQueued() { const pid = toastQueue.shift(); if (pid) setTimeout(() => triageModal(pid), 300); }

  function triageModal(pid) {
    const p = P(pid), d = Dt(pid), v = Engine.toVitals(d.vitals);
    const opts = [["red", "r", "אדום", "מיידי"], ["yellow", "y", "צהוב", "דחוף"], ["green", "g", "ירוק", "יכול לחכות"]];
    const pick = h("div", { class: "tri-pick" }, opts.map(([c, k, n, s]) => h("button", { type: "button", class: k, "aria-pressed": String(p.triage === c), onclick: () => { Engine.setTriage(pid, c); closeModals(); go(pid); refresh(pid); save(); nextQueued(); } }, h("b", {}, n), h("span", {}, s))));
    modal([
      h("header", {}, h("div", { class: "face", style: faceStyle(pid) }), h("div", { class: "grow" }, h("h2", {}, `${d.name}, ${d.age}`), h("div", { class: "note" }, `חדר ${p.room} · הגיע ב-${clockAt(p.arriveAt)}`))),
      h("div", { class: "body" },
        h("div", {}, h("b", {}, "תלונה: "), d.triage.complaint),
        h("p", { class: "quote" }, h("b", {}, "אחות הטריאז׳: "), d.triage.nurseNote),
        h("div", { class: "vit" }, [["דופק", v.hr], ["לחץ דם", `${v.sys}/${v.dia}`], ["נשימות", v.rr], ["ריווי", `${v.spo2}%`], ["חום", v.temp]].map(([k, x]) => h("div", {}, h("small", {}, k), num(x)))),
        h("div", {}, h("b", {}, p.triage ? "שינוי דחיפות:" : "כמה זה דחוף לדעתכם?"), h("div", { class: "note" }, "אתם מחליטים. המשחק לא מגלה מה נכון עד הדוח.")),
        pick),
      h("div", { class: "foot" }, h("button", { class: "btn", onclick: () => { closeModals(); nextQueued(); } }, p.triage ? "סגירה" : "אחליט אחר כך"))
    ], { onclose: nextQueued });
  }

  function hashOrder(arr, seed) {
    let s = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    return arr.map(x => { s = (s * 1103515245 + 12345) >>> 0; return [s, x]; }).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }

  function disposeModal() {
    const pid = view, p = P(pid), d = Dt(pid);
    // האבחנות של המקרה + אבחנות הסחה שלא מגיעות למיון אף פעם, כדי שהרשימה לא תסגיר מי עוד יגיע
    const dxs = hashOrder([...d.diagnosis.options, ...(d.diagnosis.decoys || [])], "dx:" + pid);
    const OTHER = "__other";
    const form = h("form", { class: "body", onsubmit: ev => {
      ev.preventDefault();
      const fd = new FormData(form);
      let dx = fd.get("dx"); const dest = fd.get("dest"), reason = (fd.get("reason") || "").trim();
      if (dx === OTHER) {
        const own = (fd.get("dxOther") || "").trim();
        if (own.length < 2) { err.textContent = "בחרתם \"אחר\": כתבו מה האבחנה שלכם."; return; }
        dx = `אחר: ${own}`;
      }
      if (!dx || !dest || reason.length < 6) { err.textContent = "צריך לבחור אבחנה, יעד, ולכתוב משפט נימוק."; return; }
      Engine.dispose(pid, dx, dest, reason); closeModals(); refresh(pid); save();
      toast({ title: `${first(d.name)} הועבר`, text: catalog.dispositions[dest], level: "good", avatar: stateImage(pid) });
    } },
      h("fieldset", {}, h("legend", {}, "מה האבחנה?"), h("div", { class: "choices" }, ...dxs.map(x => h("label", {}, h("input", { type: "radio", name: "dx", value: x }), x)),
        h("label", { class: "other" }, h("input", { type: "radio", name: "dx", value: OTHER }), "אחר:",
          h("input", { type: "text", name: "dxOther", class: "other-text", maxlength: "60", placeholder: "כתבו את האבחנה שלכם",
            onfocus: ev => { ev.target.closest("label").querySelector("input[type=radio]").checked = true; } })))),
      h("fieldset", {}, h("legend", {}, "לאן הוא עובר?"), h("div", { class: "choices" }, Object.entries(catalog.dispositions).map(([k, x]) => h("label", {}, h("input", { type: "radio", name: "dest", value: k }), x)))),
      h("label", {}, h("b", {}, "משפט נימוק אחד: "), h("span", { class: "note" }, "על סמך מה החלטתם?"), h("textarea", { class: "reason", name: "reason", maxlength: "300" })),
      h("p", { class: "note", style: { color: "var(--red)" } }),
      h("div", { style: { display: "flex", gap: "10px" } }, h("button", { class: "btn primary" }, "סיום והעברה"), h("button", { class: "btn", type: "button", onclick: closeModals }, "עוד לא")));
    const err = form.querySelector("p.note");
    modal([h("header", {}, h("div", { class: "face", style: faceStyle(pid) }), h("div", { class: "grow" }, h("h2", {}, `סיום טיפול: ${d.name}`), h("div", { class: "note" }, "אחרי הסיום אי אפשר לחזור לטפל בו. התיק נשמר."))), form]);
  }

  function fileModal() {
    const pid = view, d = Dt(pid);
    modal([h("header", {}, h("div", { class: "face", style: faceStyle(pid) }), h("div", { class: "grow" }, h("h2", {}, `התיק של ${d.name}`), h("div", { class: "note" }, "כל מה שנאסף עד עכשיו")), h("button", { class: "btn", onclick: closeModals }, "סגירה")),
      h("div", { class: "body doc" }, chartSections(pid))], { wide: true });
  }

  // ---------- חירום ----------
  // הסדר הנכון בחירום, לפי סוג האירוע (לא כל חירום הוא דום לב)
  function emergencyOrder(pid, stepId) {
    const st = (Dt(pid).timeline.find(s => s.id === stepId) || {}).emergency || {};
    if (st.order) return `הסדר הנכון: ${st.order}`;
    return st.needs === "defib"
      ? "הסדר הנכון: מוודאים שאין דופק ונשימה תקינה, קוראים לצוות, מתחילים עיסויים, ושוק חשמלי רק כשהמכשיר מזהה קצב שמתאים לשוק."
      : "הסדר הנכון: בודקים הכרה, נשימה ודופק, קוראים לצוות, ונותנים מיד את הטיפול בסיבה.";
  }
  function showEmergency(pid) {
    const E = S().emergency, p = P(pid), d = Dt(pid);
    Sound.alarm("em", true);
    if (view !== pid) go(pid);
    const step = d.timeline.find(s => s.id === E.step);
    const msg = p.monitor ? step.message : `${d.companion ? d.companion.name + " צועקת: \"הוא לא מגיב!\" " : ""}${step.message.replace("אזעקה במוניטור: ", "")}`;
    const acts = h("div", { class: "acts" }, game.emergencyActions.map(a => h("button", { type: "button", onclick: ev => {
      const r = Engine.emergencyAction(a.id, a.name);
      if (r === "continue") { ev.currentTarget.classList.add("used"); trail.textContent = "בוצע: " + E.actions.map(x => (game.emergencyActions.find(y => y.id === x.id) || {}).name).join(" ← "); }
      save();
    } }, a.name)));
    const trail = h("div", { class: "trail" });
    const box = h("div", { class: "em", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "emT" },
      h("header", {}, h("div", { class: "grow" }, h("h2", { id: "emT" }, `חירום בחדר ${p.room}: ${first(d.name)}`), h("p", {}, msg)), h("div", { class: "count", id: "emCount" }, h("b", {}, "60"))),
      h("div", { class: "body", id: "emBody" }, h("b", {}, "מה עושים? לחצו לפי הסדר שבו הייתם פועלים."), acts, trail));
    $("emergency").replaceChildren(box); $("emergency").hidden = false; $("emergency").classList.remove("done");
    acts.querySelector("button").focus();
  }
  function emergencyTick() {
    const E = S() && S().emergency; if (!E || $("emergency").hidden) return;
    const total = E.deadline - E.start, left = Math.max(0, E.deadline - S().elapsed);
    const c = $("emCount"); if (!c) return;
    c.style.setProperty("--p", (100 * left / total) + "%");
    c.querySelector("b").textContent = Math.ceil(left / 1000 / speed);
  }
  function emergencyOutcome(ok, text) {
    Sound.alarm("em", false);
    $("emergency").classList.add("done");
    const body = $("emBody"); if (!body) return;
    body.replaceChildren(h("div", { class: `outcome ${ok ? "ok" : "bad"}` }, text),
      h("button", { class: "btn primary big", onclick: () => { $("emergency").hidden = true; renderScene(); nextQueued(); }, autofocus: true }, "חזרה לחדר"));
    body.querySelector("button").focus();
    save();
  }

  // ---------- תיק ודוח ----------
  // כמה שאלות (שונות) נכתבו לבד וכמה נבחרו מבנק השאלות
  function viaCount(pids) {
    const c = { typed: 0, bank: 0 };
    for (const id of pids) { const p = P(id); for (const q of Object.keys(p.asked)) c[(p.via || {})[q] === "bank" ? "bank" : "typed"]++; }
    return c;
  }
  const qn = n => n === 1 ? "שאלה אחת" : `${n} שאלות`;
  const viaText = c => `${qn(c.typed)} ${c.typed === 1 ? "נכתבה" : "נכתבו"} לבד · ${qn(c.bank)} ${c.bank === 1 ? "נבחרה" : "נבחרו"} מהרשימה של המחשב`;
  function chartSections(pid) {
    const p = P(pid), d = Dt(pid);
    const out = [];
    const qa = p.log.filter(e => e.type === "a" && e.who === "patient" && e.intent);
    const seen = new Set();
    out.push(h("h3", {}, "אנמנזה"));
    const vc = viaCount([pid]);
    if (vc.typed + vc.bank) out.push(h("p", { class: "note via-line" }, viaText(vc)));
    const qaRows = qa.filter(e => !seen.has(e.intent) && seen.add(e.intent));
    out.push(qaRows.length ? h("dl", {}, qaRows.flatMap(e => {
      const comp = p.log[p.log.indexOf(e) + 1];
      const extra = comp && comp.type === "a" && comp.who === "companion" ? ` (${d.companion.name}: ${comp.text})` : "";
      return [h("dt", {}, intents[e.intent].label, (p.via || {})[e.intent] === "bank" ? h("span", { class: "from" }, "מהרשימה") : null), h("dd", {}, rt(e.text + extra))];
    })) : h("p", { class: "note" }, "לא נשאלו שאלות."));
    out.push(h("h3", {}, "בדיקה גופנית"));
    const ex = Object.keys(p.examined);
    out.push(ex.length ? h("dl", {}, ex.flatMap(r => [h("dt", {}, catalog.exams[r].name), h("dd", {}, rt(d.exam[r] || catalog.exams[r].default))])) : h("p", { class: "note" }, "לא נבדק."));
    out.push(h("h3", {}, "בדיקות עזר"));
    const ts = Object.entries(p.tests);
    out.push(ts.length ? h("table", { class: "ttable" }, h("tr", {}, h("th", {}, "בדיקה"), h("th", {}, "הוזמנה"), h("th", {}, "התקבלה"), h("th", {}, "תוצאה")),
      ts.map(([id, t]) => h("tr", {}, h("td", {}, catalog.tests[id].name), h("td", { class: "time" }, clockAt(t.orderedAt)), h("td", { class: "time" }, t.arrived ? clockAt(t.readyAt) : "עוד לא"),
        h("td", {}, !t.arrived ? "" : t.result.rows ? (t.result.rows.filter(r => r.flag).map(r => `${r.name} ${r.value} ${r.flag === "high" ? "▲" : "▼"}`).join(", ") || "הכול תקין") : rt(t.result.text)))))
      : h("p", { class: "note" }, "לא הוזמנו בדיקות."));
    out.push(h("h3", {}, "טיפולים"));
    const gv = p.given;
    out.push(gv.length ? h("table", { class: "ttable" }, gv.map(g => {
      const e = p.log.find(x => x.type === "treat" && x.id === g.id && x.t === g.t);
      return h("tr", {}, h("td", { class: "time" }, clockAt(g.t)), h("td", {}, (catalog.treatments[g.id] || game.emergencyActions.find(a => a.id === g.id) || { name: g.id }).name + (g.blocked ? " (לא בוצע)" : "")), h("td", {}, e ? rt(e.text) : ""));
    })) : h("p", { class: "note" }, "לא ניתנו טיפולים."));
    const evs = p.log.filter(e => e.type === "event");
    if (evs.length) { out.push(h("h3", {}, "אירועים")); out.push(h("table", { class: "ttable" }, evs.map(e => h("tr", {}, h("td", { class: "time" }, clockAt(e.t)), h("td", {}, rt(e.text)))))); }
    return out;
  }

  function shiftName(s) { const sh = game.shifts.find(x => x.id === s.shift); const n = s.shiftName || (sh && sh.name); return n ? n + " · " : ""; }
  function verdict(ok, text, mid) { return h("span", { class: `verdict${ok ? "" : mid ? " mid" : " no"}` }, text); }

  function renderReport() {
    const s = S(), rep = $("report");
    const pcs = s.order.filter(id => P(id).arrived).map(id => {
      const p = P(id), d = Dt(id), b = Engine.debrief(id);
      const tri = { red: "אדום", yellow: "צהוב", green: "ירוק" }[p.triage] || "לא נקבעה";
      return h("article", { class: "pcard" },
        h("header", {}, h("div", { class: "face", style: { backgroundPosition: "69% 20%", ...faceStyle(id), width: "60px", height: "60px", borderRadius: "12px", backgroundSize: "420%" } }),
          h("div", {}, h("h2", {}, `${d.name}, ${d.age}`), h("div", { class: "note" }, `חדר ${p.room} · הגיע ב-${clockAt(p.arriveAt)} · תלונה: ${d.triage.complaint} · דחיפות שנתתם: ${tri}`))),
        h("h3", {}, "ההחלטה שלכם"),
        p.closed ? h("dl", {}, h("dt", {}, "אבחנה"), h("dd", {}, p.closed.dx || "לא נקבעה"), h("dt", {}, "יעד"), h("dd", {}, catalog.dispositions[p.closed.dest] || p.closed.dest),
          h("dt", {}, "נימוק"), h("dd", {}, p.closed.reason || (p.closed.auto ? "הועבר על ידי צוות ההחייאה" : "")), h("dt", {}, "שעה"), h("dd", {}, clockAt(p.closed.t)))
          : h("p", { class: "note" }, "המטופל עוד היה במיון כשהמשמרת נגמרה."),
        chartSections(id),
        h("h3", {}, "משוב לדיון"),
        h("dl", {},
          h("dt", {}, "אבחנה"), h("dd", {}, p.closed && p.closed.dx ? verdict(b.dxOk, b.dxOk ? "נכונה" : `לא. האבחנה: ${b.correctDx}`) : `האבחנה: ${b.correctDx}`),
          h("dt", {}, "יעד"), h("dd", {}, p.closed && !p.closed.auto ? verdict(b.destOk, b.destOk ? "מתאים" : `המתאים: ${b.correctDest}`) : `המתאים: ${b.correctDest}`),
          b.discharge.length ? [h("dt", {}, "בשחרור"), h("dd", {}, b.discharge.map(x => h("div", {}, verdict(false, x))))] : null,
          h("dt", {}, "מה היה בעצם"), h("dd", {}, b.hidden)),
        h("h3", {}, "מה היה חשוב לעשות"),
        h("ul", {}, b.mustDo.map(m => h("li", {}, verdict(m.ok, m.name, m.done && !m.ok), m.done ? ` · בדקה ${Math.round(m.minute)}${m.within ? ` (היעד: עד ${m.within} דק׳)` : ""}` : " · לא בוצע", h("div", { class: "note" }, m.why)))),
        h("h3", {}, "מה היה חשוב לא לעשות"),
        h("ul", {}, b.avoided.map(a => h("li", {}, verdict(!a.given, a.name, false), a.given ? " · ניתן" : " · לא ניתן, יפה", a.why ? h("div", { class: "note" }, a.why) : null)),
          b.harmful.map(a => h("li", {}, verdict(false, a.name), " · ניתן, ועלול להזיק", a.why ? h("div", { class: "note" }, a.why) : null))),
        p.rescued ? [h("h3", {}, "החייאה"), h("p", { class: "note" }, `הסדר שלכם: ${p.rescued.actions.map(x => (game.emergencyActions.find(a => a.id === x) || { name: x }).name).join(" ← ")}. ${p.rescued.failed ? "" : `תוך ${p.rescued.seconds} שניות.`}${p.rescued.byTeam ? " הצוות הבכיר הגיע וביצע את הפעולה המצילה. קריאה לצוות הייתה נכונה, ובפעם הבאה אפשר להתחיל בה בעצמכם." : ""} ${emergencyOrder(id, p.rescued.step)}`)] : null,
        h("h3", {}, "שאלות מפתח"),
        h("ul", {}, b.keyAsked.map(k => h("li", {}, verdict(k.asked, k.label, false), k.asked ? ((p.via || {})[k.id] === "bank" ? " · מהרשימה" : "") : " · לא נשאל"))),
        h("h3", {}, "נקודות ללמידה"),
        h("ul", {}, b.teaching.map(t => h("li", {}, t))),
        h("p", { class: "note" }, "קשור בתוכנית הלימודים: " + b.links.join(", ")));
    });
    const missN = s.misses.length;
    rep.replaceChildren(h("div", { class: "rep" },
      h("header", {}, h("div", { class: "grow" }, h("h1", {}, s.shift ? "דוח התורנות" : "דוח משמרת"), h("p", {}, `${s.team ? s.team + " · " : ""}${shiftName(s)}${new Date().toLocaleDateString("he-IL")} · ${Math.round(s.elapsed / MIN)} דקות, `, num(`${game.shiftStart}–${clockAt(s.elapsed)}`)),
          h("p", { class: "credit-line" }, `קרדיט בסוף: ${credit()} מתוך ${game.director.start} · ${s.consults ? `${s.consults} שאלות למנהל המיון` : "בלי שאלות למנהל המיון"}`),
          h("p", { class: "credit-line" }, `שאלות למטופלים: ${viaText(viaCount(s.order.filter(id => P(id).arrived)))}`)),
        h("button", { class: "btn primary noprint", onclick: () => window.print() }, "שמירה כ-PDF / הדפסה"),
        h("button", { class: "btn noprint", onclick: () => { if (confirm("להתחיל משמרת חדשה? הדוח הזה יימחק מהמחשב.")) { localStorage.removeItem(KEY); location.reload(); } } }, s.shift ? "תורנות חדשה" : "משמרת חדשה")),
      h("p", { class: "disclaimer noprint" }, "כדי לשלוח בוואטסאפ: לוחצים \"שמירה כ-PDF\", ובחלון ההדפסה בוחרים \"שמירה כ-PDF\" במקום מדפסת."),
      pcs,
      disturbReport(),
      h("p", { class: "disclaimer" }, `זו סימולציה ללמידה. הזמנים מקוצרים. ${missN ? `המשחק לא הבין ${missN} ניסוחים במשמרת הזו.` : ""}`)));
  }

  // ---------- סרגל ----------
  function setPaused(on) {
    if (!S()) return;
    S().paused = on;
    $("pause").hidden = !on;
    if (on) { Sound.stopAll(); $("resumeShift").focus(); } else if (S().emergency) Sound.alarm("em", true);
    save();
  }
  const SOUND_MODES = [
    { id: "all", label: "כל הצלילים", short: "צליל", note: "מוניטור, אזעקות והתראות" },
    { id: "monitor", label: "בלי צפצוף מוניטור", short: "בלי מוניטור", note: "שומעים עדיין: מטופל חדש, תוצאה שהגיעה, הודעות וחירום" },
    { id: "none", label: "בלי צלילים בכלל", short: "מושתק", note: "שקט מלא. ההתראות מופיעות רק על המסך" }
  ];
  function setSoundMode(m) {
    if (!SOUND_MODES.some(x => x.id === m)) m = "all";
    Sound.setMode(m);
    const b = $("soundBtn");
    b.dataset.mode = m;
    b.setAttribute("aria-pressed", String(m === "all"));
    b.querySelector("span").textContent = SOUND_MODES.find(x => x.id === m).short;
    $("waves").style.display = m === "none" ? "none" : "";
    try { localStorage.setItem("er-sound", m); } catch (e) {}
  }
  function soundMenu() {
    const old = document.getElementById("soundMenu");
    if (old) { old.remove(); return; }
    const btn = $("soundBtn"), r = btn.getBoundingClientRect();
    const menu = h("div", { id: "soundMenu", role: "menu", "aria-label": "צלילים" },
      SOUND_MODES.map(x => h("button", { type: "button", role: "menuitemradio", "aria-checked": String(Sound.mode === x.id),
        onclick: () => { Sound.unlock(); setSoundMode(x.id); menu.remove(); if (x.id !== "none") Sound.soft(); } },
        h("b", {}, x.label), h("small", {}, x.note))));
    menu.style.top = `${r.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(innerWidth - 300, r.left + r.width / 2 - 150))}px`;
    document.body.append(menu);
    setTimeout(() => {
      const away = ev => { if (!menu.contains(ev.target) && ev.target !== btn && !btn.contains(ev.target)) { menu.remove(); document.removeEventListener("pointerdown", away); } };
      document.addEventListener("pointerdown", away);
    }, 0);
    menu.querySelector('[aria-checked="true"]').focus();
  }
  function endShift() {
    modal([h("header", {}, h("h2", {}, "לסיים את המשמרת?")), h("div", { class: "body" }, h("p", {}, "השעון ייעצר ויופיע דוח המשמרת: לכל מטופל, מה נשאל, מה נבדק, מה ניתן, ומשוב לדיון.")),
      h("div", { class: "foot" }, h("button", { class: "btn primary", onclick: finishShift }, "כן, לדוח"), h("button", { class: "btn", onclick: closeModals }, "עוד לא"))]);
  }
  function finishShift() { closeModals(); S().ended = true; document.body.classList.add("ended"); Sound.stopAll(); $("emergency").hidden = true; save(); go("report"); }
  // בתורנות קטנה: כשכל המטופלים סיימו, מציעים לעבור לדוח
  function shiftDoneCheck() {
    const s = S();
    if (!s.shift || s.endOffered || s.emergency || modalOpen() || tourOn) return;
    if (!s.order.every(id => P(id).arrived && P(id).closed)) return;
    s.endOffered = true;
    const names = s.order.map(id => first(Dt(id).name)).join(", ");
    setTimeout(() => modal([h("header", {}, h("h2", {}, "התורנות הסתיימה")),
      h("div", { class: "body" }, h("p", {}, `טיפלתם ב${names} עד הסוף. בדוח תראו מה עשיתם, מה היה חשוב, ומה אפשר ללמוד.`), h("p", { class: "note" }, `קרדיט: ${credit()} מתוך ${game.director.start}.`)),
      h("div", { class: "foot" }, h("button", { class: "btn primary", onclick: finishShift }, "לדוח התורנות"), h("button", { class: "btn", onclick: closeModals }, "עוד רגע"))]), 1600);
  }

  // ---------- פתיחה ----------
  function startEcg() {
    const c = $("startEcg"), ctx = c.getContext("2d");
    let x = 0, prev = null, t0 = performance.now(), last = 0;
    const W = () => c.clientWidth, H = () => c.clientHeight;
    function fit() { c.width = W() * devicePixelRatio; c.height = H() * devicePixelRatio; ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); }
    fit(); addEventListener("resize", fit);
    const g = (s, m, w) => Math.exp(-((s - m) ** 2) / (2 * w * w));
    (function f(now) {
      if (view !== "start") return;
      requestAnimationFrame(f);
      const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      const steps = Math.round(dt * W() / 4);
      for (let i = 0; i < steps; i++) {
        const t = (now - t0) / 1000 - (steps - i) * (4 / W()), s = t % 0.95;
        const v = 0.1 * g(s, 0.1, 0.025) + g(s, 0.21, 0.01) - 0.25 * g(s, 0.23, 0.01) + 0.3 * g(s, 0.4, 0.05);
        const y = H() * 0.62 - v * H() * 0.5;
        ctx.clearRect(x + 1, 0, 18, H());
        if (prev != null) { ctx.strokeStyle = "#46F08E"; ctx.lineWidth = 2.2; ctx.shadowColor = "#46F08E"; ctx.shadowBlur = 8; ctx.beginPath(); ctx.moveTo(x, prev); ctx.lineTo(x + 1, y); ctx.stroke(); }
        prev = y; x++; if (x > W()) { x = 0; prev = null; }
      }
    })(performance.now());
  }

  // ---------- הפרעות מבחוץ (התורנות הגדולה) ----------
  // בוחרים 3 עד 4 הפרעות: קודם אלה שקשורות למטופלים שבמשמרת, ואחר כך כלליות. לכל בחירה יש מחיר בזמן.
  function planDisturbances(opts) {
    const sh = (opts || {}).def || {};
    const s = S(); s.disturb = []; s.disturbLog = []; s.trust = 0;
    if (!sh.events) return;
    const shuffle = a => [...a].sort(() => Math.random() - 0.5);
    const mine = shuffle(DATA.events.filter(e => e.patient && s.order.includes(e.patient)));
    const general = shuffle(DATA.events.filter(e => !e.patient));
    const n = sh.events + (Math.random() < 0.5 ? 1 : 0);
    const chosen = [...mine.slice(0, Math.ceil(n / 2)), ...general].slice(0, n);
    s.disturb = chosen.map(e => {
      let at = e.minute * (sh.eventStretch || 1) * MIN;
      if (e.patient) at = Math.max(at, P(e.patient).arriveAt + 3 * MIN);   // רק אחרי שהמטופל כבר במיון
      return { id: e.id, at };
    }).sort((a, b) => a.at - b.at);
  }
  function disturbTick() {
    const s = S();
    if (!s || !s.disturb || !s.disturb.length || s.ended || s.paused || s.emergency || modalOpen() || tourOn) return;
    if (s.elapsed < s.disturb[0].at) return;
    const { id } = s.disturb.shift();
    const e = DATA.events.find(x => x.id === id);
    if (!e || (e.patient && (!P(e.patient).arrived || P(e.patient).closed))) return;   // המטופל כבר יצא: מדלגים
    if (e.onlyIfNotRecovered && e.patient && P(e.patient).recovered) return;          // כבר התעורר: ההפרעה לא רלוונטית
    Sound.warn();
    const icon = { family: "👪", phone: "☎", chaos: "⚠", request: "🩺" }[e.type] || "!";
    modal([h("header", {}, h("div", { class: "face disturb-ic", "aria-hidden": "true" }, icon), h("div", { class: "grow" }, h("h2", {}, e.who), h("div", { class: "note" }, "הפרעה מבחוץ · הזמן ממשיך לרוץ"))),
      h("div", { class: "body" }, h("p", { class: "quote" }, e.text)),
      h("div", { class: "foot col" }, e.choices.map(c => h("button", { class: "btn", onclick: () => chooseDisturb(e, c) }, c.text)))], { onclose: false });
  }
  function dynamicOutcome(kind) {
    const s = S();
    const open = s.order.filter(id => P(id).arrived && !P(id).closed);
    const rank = id => ({ arrest: 0, crash: 1, worse: 2, postArrest: 3, start: 4, better: 5 }[P(id).state] ?? 6);
    const sick = [...open].sort((a, b) => rank(a) - rank(b));
    if (kind === "critical_result") {
      for (const id of sick) {
        const d = Dt(id), k = Object.entries(d.tests).find(([, t]) => t.key && t.result);
        if (k) return { pid: id, text: `"${first(d.name)}: ${catalog.tests[k[0]].name}: ${k[1].result}"` };
      }
      return { text: '"בסוף זה תקין. סליחה על הבהלה."' };
    }
    if (kind === "senior_feedback") {
      for (const id of sick) {
        const m = Engine.debrief(id).mustDo.find(x => !x.done);
        if (m) return { pid: id, text: `ד"ר לוי: "הכי מדאיג אותי ${first(Dt(id).name)}. עוד לא עשיתם: ${m.name}."` };
      }
      return { text: "ד\"ר לוי: \"נראה שאתם שולטים במצב. יפה.\"" };
    }
    return { text: "" };
  }
  function chooseDisturb(e, c) {
    closeModals();
    const s = S();
    // הזמן שהצוות היה תפוס עובר בבת אחת, והמטופלים ממשיכים להשתנות בינתיים
    for (let i = 0; i < (c.blockSeconds || 0); i++) Engine.tick(1000);
    const dyn = String(c.outcome).startsWith("dynamic:") ? dynamicOutcome(c.outcome.slice(8)) : { text: c.outcome, pid: e.patient };
    s.trust = (s.trust || 0) + (c.trust || 0);
    s.disturbLog.push({ id: e.id, who: e.who, choice: c.text, outcome: dyn.text, seconds: c.blockSeconds || 0, trust: c.trust || 0, t: s.elapsed });
    if (dyn.pid) Engine.note(dyn.pid, { type: "event", level: "warn", text: `${e.who}: ${dyn.text}` });
    toast({ title: e.who, text: dyn.text + (c.blockSeconds ? ` (${c.blockSeconds} שניות)` : ""), level: "", pid: dyn.pid });
    if (dyn.pid && view === dyn.pid) refresh(dyn.pid);
    save();
  }
  function disturbReport() {
    const L = S().disturbLog || [];
    if (!L.length) return null;
    const secs = L.reduce((a, x) => a + x.seconds, 0);
    return h("article", { class: "pcard" }, h("h2", {}, "הפרעות במשמרת"),
      h("p", { class: "note" }, `${L.length} הפרעות. בסך הכול היו תפוסים בהן `, num(Math.round(secs)), " שניות. ",
        `בחירות שבנו אמון: ${L.filter(x => x.trust > 0).length} מתוך ${L.length}.`),
      h("ul", {}, L.map(x => h("li", {}, h("b", {}, x.who), ` (${clockAt(x.t)}): ${x.choice}`, h("div", { class: "note" }, x.outcome)))),
      h("p", { class: "note" }, "לדיון: איזו הפרעה הייתה חשובה (היה בה מידע או סכנה), ואיזו אפשר היה לדחות?"));
  }

  function begin(saved, opts) {
    Sound.unlock();
    if (saved) Engine.init(DATA, saved, onEvent);
    else { Engine.newShift($("teamName").value.trim(), opts); S().shiftName = opts.def.name; S().classCode = opts.classCode; planDisturbances(opts); }
    if (saved) S().paused = false;
    renderCredit();
    save();
    go("map");
  }

  // ---------- בחירת תורנות ----------
  // קישור לכיתה: ?class=קוד. מציגים רק תורנויות עם המטופלים שהמורה בחר, בלי לגלות מי הם או מאיזה תחום.
  const classCode = new URLSearchParams(location.search).get("class");
  const classSet = classCode == null ? null : ClassLink.decode(classCode, game.linkOrder);
  const shiftList = () => classSet ? ClassLink.shiftsFor(classSet.ids.length, classSet.surprise, game.shifts) : game.shifts;
  function renderShifts(saved) {
    if (classCode != null && !classSet) {
      // קישור שנחתך: לא פותחים את כל המטופלים בשקט, כי ייתכן שיש ביניהם כאלה שהכיתה לא למדה
      $("shifts").replaceChildren(h("div", { class: "linkbad", role: "alert" }, h("b", {}, "הקישור לא שלם"),
        h("span", {}, "כנראה שחלק ממנו נחתך בהעתקה. בקשו מהמורה לשלוח אותו שוב."),
        h("a", { href: location.pathname }, "או כניסה למשחק עם כל המטופלים")));
      return;
    }
    if (classSet) $("pickTitle").textContent = "בחרו תורנות (הוכנה לכיתה שלכם)";
    $("shifts").replaceChildren(...shiftList().map(s => h("div", { class: `shift${s.ready ? "" : " soon"}` },
      h("div", { class: "no" }, s.no),
      h("div", { class: "grow" }, h("b", {}, s.name), h("span", {}, s.about)),
      s.ready ? h("button", { class: "btn primary", id: s.no === "1" ? "startBtn" : null, onclick: () => startShift(s, saved) }, "התחלה") : h("span", { class: "tag" }, "בקרוב"))));
  }
  function startShift(s, saved) {
    if (saved && !confirm("להתחיל תורנות חדשה? המשמרת השמורה תימחק.")) return;
    localStorage.removeItem(KEY);
    const want = new URLSearchParams(location.search).get("patient");
    const pool = DATA.patients.map(p => p.id);
    let last = null; try { last = localStorage.getItem("er-last"); } catch (e) {}
    let pick;
    if (want && pool.includes(want)) pick = [want];
    else if (classSet) pick = ClassLink.draw(s, classSet.ids, game.linkOrder, id => Dt(id).trueUrgency === 1, last);
    else if (s.patients) pick = s.patients.filter(id => pool.includes(id)); // תורנות עם מטופלים קבועים
    else if (s.groups) {
      // מטופל אחד מכל קבוצה (למשל: אחד דחוף מאוד ושניים פחות), בלי כפילויות, ובסדר הגעה מעורבב
      const shuffle = a => [...a].sort(() => Math.random() - 0.5);
      pick = [];
      for (const g of s.groups) { const c = shuffle(g.filter(id => pool.includes(id) && !pick.includes(id))); if (c.length) pick.push(c[0]); }
      pick = shuffle(pick);
    } else {
      const choices = pool.length > s.count ? pool.filter(id => id !== last) : pool;
      pick = [...choices].sort(() => Math.random() - 0.5).slice(0, s.count);
    }
    try { localStorage.setItem("er-last", pick[0]); } catch (e) {}
    begin(null, { shift: s.id, roster: pick, arrivals: s.arrivals, def: s, classCode: classSet ? classCode : "" });
  }

  function boot() {
    Engine.init(DATA, null, onEvent);
    monitor = Monitor.create($("monCanvas"), v => {
      Sound.beat(v.spo2);
      const ht = $("heart"); ht.classList.add("on"); setTimeout(() => ht.classList.remove("on"), 120);
    });
    monitor.setSource(() => {
      if (!S() || !(view in S().patients)) return { on: false };
      const v = displayVitals(P(view));
      if (S().paused) v.on = false;
      return v;
    });
    monitor.start();
    $("startImg").src = IMG((DATA.patients[0].media.images || {}).start || "");
    const saved = loadSaved();
    // ממשיכים רק משמרת שהתחילה מאותו קישור
    if (saved && (saved.classCode || "") === (classCode || "")) { $("resumeBtn").hidden = false; $("resumeBtn").textContent = `המשך המשמרת השמורה (${clockAt(saved.elapsed)})`; }
    renderShifts(saved);
    // הרבה לשוניות: גלגלת העכבר מזיזה את שורת המטופלים (מימין לשמאל)
    $("nav").addEventListener("wheel", e => { const n = $("nav"); if (n.scrollWidth <= n.clientWidth || !e.deltaY) return; e.preventDefault(); n.scrollLeft -= e.deltaY; }, { passive: false });
    $("helpBtn").onclick = helpModal;
    $("askBoss").onclick = consultModal;
    $("alarmTxt").onclick = () => { const k = $("alarmTxt").dataset.kind; if (k) alarmHelp(k); };
    $("resumeBtn").onclick = () => begin(saved);
    $("pauseBtn").onclick = () => setPaused(true);
    $("resumeShift").onclick = () => setPaused(false);
    $("soundBtn").onclick = () => { Sound.unlock(); soundMenu(); };
    $("endBtn").onclick = endShift;
    $("fileBtn").onclick = fileModal;
    $("disposeBtn").onclick = disposeModal;
    $("nibpBtn").onclick = () => { Engine.measureBp(view, false); updateNums(true); };
    $("silenceBtn").onclick = () => { const p = P(view); p.alarmSilencedUntil = S().elapsed + 2 * MIN; Sound.alarm("room", false); updateNums(true); };
    $("cmd").onsubmit = e => {
      e.preventDefault();
      if (suggIdx >= 0) return pickSugg(suggIdx);
      const t = $("text").value.trim(); $("text").value = ""; hideSugg();
      if (t) send(t);
      save();
    };
    $("text").addEventListener("input", showSugg);
    $("text").addEventListener("blur", () => setTimeout(hideSugg, 120));
    $("text").addEventListener("keydown", e => {
      if ($("sugg").hidden) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        suggIdx = (suggIdx + (e.key === "ArrowDown" ? 1 : -1) + suggList.length) % suggList.length;
        [...$("sugg").children].forEach((li, i) => li.setAttribute("aria-selected", String(i === suggIdx)));
      }
      if (e.key === "Escape") hideSugg();
    });
    matchMedia("(min-width: 1200px)").addEventListener("change", () => { if (S() && view in S().patients) renderTools(); });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && document.getElementById("soundMenu")) { document.getElementById("soundMenu").remove(); $("soundBtn").focus(); return; }
      if (e.key === "Escape" && modalOpen()) closeModals();
    });
    try { setSoundMode(localStorage.getItem("er-sound") || (localStorage.getItem("er-muted") === "1" ? "none" : "all")); } catch (e) { setSoundMode("all"); }
    startEcg();

    // הלולאה הראשית
    let last = performance.now(), saveAt = 0, mapAt = 0;
    setInterval(() => {
      const now = performance.now(), dt = now - last; last = now;
      if (!S() || view === "start") return;
      Engine.tick(dt * speed);
      $("clock").textContent = clockAt(S().elapsed);
      $("clockSub").textContent = `דקה ${Math.floor(S().elapsed / MIN)} במשמרת`;
      if (view in S().patients) {
        updateNums();
        if (mode === "test" && Object.values(P(view).tests).some(t => !t.arrived)) renderTools();
        const p = P(view);
        if (p.away !== undefined && $("awayBox").hidden === !!p.away) renderScene();
        nurseCheck();
      }
      nurseClock();
      shiftDoneCheck();
      if (view === "map" && now - mapAt > 5000) { renderMap(); mapAt = now; }
      alarmsTick();
      emergencyTick();
      disturbTick();
      if (now - saveAt > 2000) { save(); saveAt = now; }
    }, 250);
    addEventListener("beforeunload", save);
  }

  boot();
})();
