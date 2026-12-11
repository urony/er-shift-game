// מנוע המשחק: זמן, מטופלים, בדיקות, טיפולים, הידרדרות וחירום. בלי DOM.
// כל המצב נמצא באובייקט אחד (S) כדי שאפשר יהיה לשמור אותו בדפדפן ולחזור אליו.
const Engine = (() => {
  let D, S, emit = () => {};
  const MIN = 60000;
  const byId = id => D.patients.find(p => p.id === id);
  const parseBp = bp => { const [s, d] = String(bp).split("/").map(Number); return { sys: s, dia: d }; };

  function toVitals(v) {
    const out = {};
    for (const k of ["hr", "rr", "spo2", "temp"]) if (v[k] != null) out[k] = v[k];
    if (v.bp) Object.assign(out, parseBp(v.bp));
    return out;
  }

  // opts: shift (מספר התורנות), roster (מזהי מטופלים), arrivals (דקת הגעה לכל אחד)
  function newShift(team, opts = {}) {
    S = {
      v: 1, team: team || "", elapsed: 0, paused: false, started: true, ended: false,
      seenAt: {}, misses: [], notes: "", emergency: null, resources: {},
      order: [], patients: {}, nurseFor: [], shift: opts.shift || 0, nurseLeft: false, tourDone: false
    };
    const roster = (opts.roster || D.game.roster).map(byId).filter(Boolean);
    const arr = opts.arrivals || [];
    roster.forEach((p, i) => {
      S.order.push(p.id);
      S.patients[p.id] = {
        id: p.id, room: i + 1, arrived: false, arriveAt: (arr[i] != null ? arr[i] : Math.max(0.08, p.arrivalMinute)) * MIN,
        triage: null, state: "start", vitals: toVitals(p.vitals), monitor: false, nibp: null,
        log: [], asked: {}, examined: {}, tests: {}, given: [], fired: {}, skipped: {},
        lastAsk: 0, hints: 0, crash: null, away: null, closed: null, outcome: null,
        calmed: false, recovered: false, visits: 0, lastVisit: null, alarmSilencedUntil: 0
      };
    });
    S.nurseFor = S.order.slice();
    return S;
  }

  const now = () => S.elapsed;
  const P = id => S.patients[id];
  const data = id => byId(id);
  const sinceArrival = p => (S.elapsed - p.arriveAt) / MIN;
  const log = (p, entry) => { entry.t = S.elapsed; p.log.push(entry); emit("log", { pid: p.id, entry }); return entry; };
  const done = (p, tid) => p.given.some(g => g.id === tid && !g.blocked);
  const doneAt = (p, tid) => (p.given.find(g => g.id === tid && !g.blocked) || {}).t;

  function setState(p, st, vitals) {
    p.state = st;
    if (vitals) Object.assign(p.vitals, toVitals(vitals));
    emit("state", { pid: p.id });
  }

  // ---------- זמן ----------
  function tick(dtMs) {
    if (!S || !S.started || S.ended || S.paused) return;
    S.elapsed += dtMs;
    for (const id of S.order) {
      const p = P(id), d = data(id);
      if (!p.arrived && S.elapsed >= p.arriveAt) {
        p.arrived = true;
        log(p, { type: "sys", text: `הגיע/ה למיון. ${d.triage.nurseNote}` });
        emit("arrival", { pid: id });
      }
      if (!p.arrived || p.closed) continue;
      // תוצאות בדיקות
      for (const [tid, t] of Object.entries(p.tests)) {
        if (!t.arrived && S.elapsed >= t.readyAt) { t.arrived = true; t.arrivedAt = t.readyAt; deliverResult(p, tid); }
      }
      // חזרה מחדר הצנתורים
      if (p.away && S.elapsed >= p.away.until) { p.away = null; emit("state", { pid: id }); }
      if (S.emergency && S.emergency.pid === id) continue;
      runTimeline(p, d);
    }
    if (S.emergency && S.elapsed >= S.emergency.deadline) emergencyFail();
  }

  function runTimeline(p, d) {
    for (const step of d.timeline) {
      if (p.fired[step.id] || p.skipped[step.id]) continue;
      if (step.afterTreatment) {
        const at = doneAt(p, step.afterTreatment);
        if (at == null) continue;
        if ((step.unlessDone || []).some(t => done(p, t))) { p.skipped[step.id] = true; continue; }
        if (S.elapsed >= at + step.afterMinutes * MIN) fire(p, d, step);
      } else {
        if ((step.unlessDone || []).some(t => done(p, t))) { p.skipped[step.id] = true; continue; }
        if (sinceArrival(p) >= step.afterMinutes) fire(p, d, step);
      }
    }
  }

  function fire(p, d, step) {
    p.fired[step.id] = S.elapsed;
    const fromCompanion = d.companion && step.message.startsWith(d.companion.name);
    if (step.emergency) {
      const pre = { state: p.state, vitals: { ...p.vitals } };
      setState(p, "arrest");
      p.vitals.rhythm = step.emergency.needs === "defib" ? "vf" : null;
      S.emergency = { pid: p.id, step: step.id, needs: step.emergency.needs, start: S.elapsed,
        deadline: S.elapsed + step.emergency.withinSeconds * 1000, actions: [], pre };
      log(p, { type: "event", level: "crit", text: step.message });
      emit("emergency", { pid: p.id });
      return;
    }
    let level = "warn";
    if (step.afterTreatment) {
      const tr = d.treatments[step.afterTreatment] || {};
      if (tr.effect === "stabilize" || tr.effect === "improve") {
        level = "good";
        setState(p, "better", step.vitals || d.betterVitals);
      } else if (step.vitals) Object.assign(p.vitals, toVitals(step.vitals));
    } else if (step.vitals) {
      if (p.state === "crash" && p.crash) Object.assign(p.crash.vitals, toVitals(step.vitals));
      else if (p.state !== "better") setState(p, "worse", step.vitals);
    }
    log(p, { type: "event", level, text: step.message, companion: fromCompanion });
    emit("event", { pid: p.id, level, text: step.message, companion: fromCompanion });
  }

  // ---------- שיחה ----------
  function ask(pid, intent) {
    const p = P(pid), d = data(pid);
    const label = D.intents[intent].label;
    const again = !!p.asked[intent];
    p.asked[intent] = p.asked[intent] || S.elapsed;
    p.lastAsk = S.elapsed;
    if (intent === "how_now") {
      const sl = d.statusLines || {};
      const text = sl[p.state] || sl[p.state === "crash" ? "worse" : "start"] || sl.start || d.history.what_happened.answer;
      log(p, { type: "a", who: "patient", text, label, intent });
      return;
    }
    const h = d.history[intent];
    let text = h.answer;
    if (h.afterCalmAnswer && p.calmed) text = h.afterCalmAnswer;
    if (h.privateAnswer && p.asked.private_talk) text = h.privateAnswer;
    if (p.recovered && d.recovery && d.recovery.history && d.recovery.history[intent]) text = d.recovery.history[intent].answer;
    log(p, { type: "a", who: "patient", text, label, intent, again });
    if (h.companionAdds && d.companion && !(intent === "private_talk")) log(p, { type: "a", who: "companion", text: h.companionAdds });
  }

  // ---------- בדיקה גופנית ----------
  function exam(pid, region) {
    const p = P(pid), d = data(pid);
    p.examined[region] = p.examined[region] || S.elapsed;
    const text = (d.exam[region]) || D.catalog.exams[region].default;
    log(p, { type: "exam", region, label: D.catalog.exams[region].name, text });
  }

  // ---------- בדיקות עזר ----------
  function order(pid, tid) {
    const p = P(pid), c = D.catalog.tests[tid];
    if (p.tests[tid] && !p.tests[tid].arrived) {
      log(p, { type: "sys", text: `${c.name} כבר בדרך.` });
      return;
    }
    let start = S.elapsed, queued = false;
    if (c.resource) {
      const busy = S.resources[c.resource] || 0;
      if (busy > start) { start = busy; queued = true; }
      S.resources[c.resource] = start + c.duration * MIN;
    }
    const repeat = !!p.tests[tid];
    p.tests[tid] = { orderedAt: S.elapsed, readyAt: start + c.duration * MIN, arrived: false, read: false, repeat };
    log(p, { type: "order", test: tid, label: c.name, readyAt: p.tests[tid].readyAt, queued });
  }

  function resultFor(p, d, tid) {
    if (D.catalog.panels[tid]) {
      const vals = Object.assign({}, d.panels[tid] || {}, p.recovered && d.panelsAfterTreatment ? (d.panelsAfterTreatment[tid] || {}) : {});
      const rows = D.catalog.panels[tid].map(([key, name, unit, range, normal]) => {
        const shown = (d.sex === "female" && D.catalog.femaleRanges[key]) || range;
        const value = vals[key] ?? normal;
        const [lo, hi] = shown.split("-").map(Number);
        const flag = +value < lo ? "low" : +value > hi ? "high" : "";
        return { key, name, unit, range: shown, value, flag };
      });
      return { rows };
    }
    return { text: (d.tests[tid] && d.tests[tid].result) || D.catalog.tests[tid].default };
  }

  function deliverResult(p, tid) {
    const d = data(p.id);
    const r = resultFor(p, d, tid);
    const t = p.tests[tid];
    t.result = r;
    log(p, { type: "result", test: tid, label: D.catalog.tests[tid].name, ...r });
    emit("result", { pid: p.id, test: tid });
  }

  function markRead(pid) {
    const p = P(pid);
    for (const t of Object.values(p.tests)) if (t.arrived && !t.read) { t.read = true; t.readAt = S.elapsed; }
    p.lastVisit = S.elapsed;
  }

  // ---------- טיפולים ----------
  function reqMet(p, req) {
    return req.split("|").some(opt => {
      const [kind, id] = opt.split(":");
      if (kind === "test") return p.tests[id] && p.tests[id].arrived;
      if (kind === "treat") return done(p, id);
      if (kind === "ask") return !!p.asked[id];
      if (kind === "exam") return !!p.examined[id];
      return false;
    });
  }

  function treat(pid, tid, opts = {}) {
    const p = P(pid), d = data(pid), c = D.catalog.treatments[tid];
    const tr = d.treatments[tid];
    const label = c.name;
    if (tid === "monitor") {
      if (p.monitor) { log(p, { type: "sys", text: "כבר מחובר למוניטור." }); return; }
      p.monitor = true;
      measureBp(pid, true);
    }
    if (tr && tr.requires) {
      for (const req of tr.requires) {
        if (reqMet(p, req)) continue;
        const miss = (tr.ifMissing || {})[req];
        if (miss && miss.blocked) {
          p.given.push({ id: tid, t: S.elapsed, blocked: true });
          log(p, { type: "treat", id: tid, label, text: miss.response, blocked: true });
          return;
        }
      }
    }
    if (done(p, tid) && tid !== "monitor" && !(tr && tr.repeatable) && !(p.state === "crash" && p.crash && p.crash.recoverWith === tid)) {
      log(p, { type: "sys", text: `${label}: כבר ניתן.` });
      return;
    }
    let text = tr ? (tr.response || (p.recovered ? tr.afterRecovery : tr.beforeRecovery || {}).response) : c.default;
    if (tr && (tr.beforeRecovery || tr.afterRecovery)) text = (p.recovered ? tr.afterRecovery : tr.beforeRecovery).response;
    const grade = tr ? tr.grade : "unlisted";
    p.given.push({ id: tid, t: S.elapsed, grade, state: p.state });
    log(p, { type: "treat", id: tid, label, text });

    // יציאה מחדר (צנתור)
    const away = D.game.awayTreatments[tid];
    if (tr && tr.effect === "stabilize" && away) {
      const step = d.timeline.find(s => s.afterTreatment === tid);
      p.away = { label: away, until: S.elapsed + (step ? step.afterMinutes : 3) * MIN };
      if (p.state === "crash") p.crash = null;
    }
    // תיקון קריסה
    if (p.state === "crash" && p.crash && p.crash.recoverWith === tid) {
      const back = p.crash;
      p.crash = null;
      Object.assign(p.vitals, back.vitals, tr && tr.vitals ? toVitals(tr.vitals) : {});
      setState(p, back.state === "crash" ? "worse" : back.state);
      log(p, { type: "event", level: "good", text: "לחץ הדם מתייצב." });
      return;
    }
    if (tr && tr.vitals && !(p.state === "crash")) {
      const harmful = tr.grade === "harmful";
      if (harmful && (tr.effect === "crash" || tr.recoverWith || hasDrop(tr.vitals))) {
        p.crash = { state: p.state, vitals: { ...p.vitals }, by: tid, recoverWith: tr.recoverWith || null };
        setState(p, "crash", tr.vitals);
        emit("event", { pid, level: "crit", text: `${d.name.split(" ")[0]}: ${text}` });
      } else {
        Object.assign(p.vitals, toVitals(tr.vitals));
        emit("state", { pid });
      }
    } else if (tr && tr.vitals && p.state === "crash") {
      Object.assign(p.vitals, toVitals(tr.vitals));
      emit("state", { pid });
    }
    if (tr && tr.effect === "calm") p.calmed = true;
    if (tr && tr.effect === "recover") p.recovered = true;
    if (tr && tr.effect === "improve" && !d.timeline.some(s => s.afterTreatment === tid)) setState(p, "better", d.betterVitals);
    if (tr && tr.effect === "stabilize" && !d.timeline.some(s => s.afterTreatment === tid) && !away) setState(p, "better", d.betterVitals);
  }

  const hasDrop = v => { const b = v.bp ? parseBp(v.bp) : null; return (b && b.sys < 90) || (v.hr && v.hr < 45) || (v.spo2 && v.spo2 < 90); };

  function measureBp(pid, auto) {
    const p = P(pid);
    p.nibp = { sys: p.vitals.sys, dia: p.vitals.dia, t: S.elapsed };
    if (!auto) log(p, { type: "sys", text: `לחץ דם נמדד: ${p.vitals.sys}/${p.vitals.dia}` });
    emit("state", { pid });
  }

  // ---------- חירום ----------
  function emergencyAction(action, name) {
    const E = S.emergency;
    if (!E) return null;
    const p = P(E.pid), d = data(E.pid);
    E.actions.push({ id: action, t: S.elapsed });
    log(p, { type: "sys", text: `בחירום: ${name || action}` });
    if (action === E.needs) {
      const step = d.timeline.find(s => s.id === E.step);
      S.emergency = null;
      delete p.vitals.rhythm;
      setState(p, "postArrest");
      Object.assign(p.vitals, E.pre.vitals);
      delete p.vitals.rhythm;
      p.given.push({ id: action, t: S.elapsed, grade: "critical", emergency: true });
      p.rescued = { step: E.step, actions: E.actions.map(a => a.id), seconds: Math.round((S.elapsed - E.start) / 1000) };
      log(p, { type: "event", level: "good", text: step.emergency.success });
      emit("emergencyEnd", { pid: p.id, ok: true, text: step.emergency.success });
      return "ok";
    }
    return "continue";
  }

  function emergencyFail() {
    const E = S.emergency, p = P(E.pid), d = data(E.pid);
    const step = d.timeline.find(s => s.id === E.step);
    S.emergency = null;
    p.outcome = "icu";
    p.rescued = { step: E.step, actions: E.actions.map(a => a.id), failed: true };
    log(p, { type: "event", level: "crit", text: step.emergency.fail });
    p.closed = { dest: "icu", auto: true, t: S.elapsed };
    emit("emergencyEnd", { pid: p.id, ok: false, text: step.emergency.fail });
  }

  // ---------- סיום ----------
  function setTriage(pid, color) { P(pid).triage = color; emit("state", { pid }); }
  function dispose(pid, dx, dest, reason) {
    const p = P(pid);
    p.closed = { dx, dest, reason, t: S.elapsed };
    log(p, { type: "sys", text: `הועבר/ה: ${D.catalog.dispositions[dest]}.` });
    emit("state", { pid });
  }

  // ---------- הערכה לדוח ----------
  function debrief(pid) {
    const p = P(pid), d = data(pid);
    const arrive = p.arriveAt;
    const mins = t => t == null ? null : Math.max(0, (t - arrive) / MIN);
    const mustDo = d.debrief.mustDo.map(m => {
      const [kind, id] = m.action.split(":");
      let t = null, name = "";
      if (kind === "test") { t = p.tests[id] && p.tests[id].orderedAt; name = D.catalog.tests[id].name; }
      if (kind === "treat") { t = doneAt(p, id); name = D.catalog.treatments[id].name; }
      if (kind === "ask") { t = p.asked[id] || null; name = D.intents[id].label; }
      const m2 = mins(t);
      const ok = t != null && (!m.withinMinutes || m2 <= m.withinMinutes);
      return { name, done: t != null, minute: m2, within: m.withinMinutes, ok, why: m.why, alternative: m.alternative };
    });
    const avoided = d.debrief.mustAvoid.map(id => ({ id, name: D.catalog.treatments[id].name, given: done(p, id), why: (d.treatments[id] || {}).why }));
    const harmful = p.given.filter(g => g.grade === "harmful" && !d.debrief.mustAvoid.includes(g.id))
      .map(g => ({ id: g.id, name: D.catalog.treatments[g.id].name, why: (d.treatments[g.id] || {}).why }));
    const dxOk = p.closed && p.closed.dx === d.diagnosis.options[0];
    const accept = [d.diagnosis.disposition, ...(d.diagnosis.alsoAccept || [])];
    const destOk = p.closed && accept.includes(p.closed.dest);
    const keyAsked = Object.entries(d.history).filter(([, h]) => h.key).map(([id]) => ({ id, label: D.intents[id].label, asked: !!p.asked[id] }));
    return { mustDo, avoided, harmful, dxOk, destOk, keyAsked, teaching: d.debrief.teachingPoints, links: d.debrief.curriculumLinks,
      correctDx: d.diagnosis.options[0], correctDest: D.catalog.dispositions[d.diagnosis.disposition], hidden: d.hiddenDiagnosis };
  }

  return {
    init(data, saved, onEvent) { D = data; emit = onEvent || emit; S = saved || null; return S; },
    note(pid, entry) { return log(P(pid), entry); },
    newShift, tick, now, P, data, ask, exam, order, treat, measureBp, emergencyAction, setTriage, dispose,
    markRead, debrief, sinceArrival, toVitals,
    get S() { return S; }, get D() { return D; }, MIN
  };
})();
