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
      seenAt: {}, misses: [], emergency: null, resources: {},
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
  const lastDoneAt = (p, tid) => { const g = p.given.filter(x => x.id === tid && !x.blocked).pop(); return g ? g.t : null; };
  // טיפול שנספר רק אחרי שהמטופל התאושש (למשל אוכל ליואב)
  const doneAfterRecovery = (p, tid) => (p.given.find(g => g.id === tid && !g.blocked && g.rec) || {}).t;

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
      // התאוששות מאוחרת (יואב: שתי דקות אחרי הגלוקוז)
      if (p.recoverAt != null && S.elapsed >= p.recoverAt) { p.recoverAt = null; recoverNow(p, d); }
      if (S.emergency && S.emergency.pid === id) continue;
      runTimeline(p, d);
    }
    if (S.emergency && S.emergency.teamAt && S.elapsed >= S.emergency.teamAt) {
      const E = S.emergency;
      rescue(P(E.pid), data(E.pid), E, E.needs, true);
    }
    if (S.emergency && S.elapsed >= S.emergency.deadline) emergencyFail();
  }

  function runTimeline(p, d) {
    // "unlessDone" של טיפול שנספר רק אחרי התאוששות (אוכל ליואב) לא חל על אוכל שניתן כשהיה מבולבל
    const done = (p, t) => (d.treatments[t] || {}).countsOnlyAfterRecovery ? doneAfterRecovery(p, t) != null : doneAt(p, t) != null;
    for (const step of d.timeline) {
      if (p.fired[step.id] || p.skipped[step.id]) continue;
      // שלב שקורה רק אם שלב אחר כבר קרה (מאיה: תגובה חלקית רק אם האדרנלין ניתן באיחור)
      if ((step.ifFired || []).some(e => p.fired[e] == null)) continue;
      // ifDone: השלב מחכה עד שכל הטיפולים האלה ניתנו (יעל מתאוששת רק אחרי נוזלים, סטרואיד וסוכר)
      if ((step.ifDone || []).some(t => !done(p, t))) continue;
      // unlessFired: שלב שכבר לא רלוונטי אחרי שלב אחר (ויקטור: אחרי שהדיאליזה הורידה את האשלגן)
      if ((step.unlessFired || []).some(e => p.fired[e] != null)) { p.skipped[step.id] = true; continue; }
      if (step.afterTreatment) {
        const at = doneAt(p, step.afterTreatment);
        if (at == null) continue;
        if ((step.unlessDone || []).some(t => done(p, t))) { p.skipped[step.id] = true; continue; }
        if (S.elapsed >= at + step.afterMinutes * MIN) fire(p, d, step);
      } else {
        if ((step.unlessDone || []).some(t => done(p, t))) { p.skipped[step.id] = true; continue; }
        // טיפול חלקי דוחה את ההידרדרות (יואב: גלוקגון)
        const delay = Object.entries(step.delayedByMinutes || {}).reduce((a, [t, m]) => a + (done(p, t) ? m : 0), 0);
        if (sinceArrival(p) >= step.afterMinutes + delay) fire(p, d, step);
      }
    }
  }

  function fire(p, d, step) {
    // רק מצב חירום אחד בכל פעם: השני מחכה שהראשון יסתיים, אחרת הוא היה דורס אותו (קורה בתורנויות עם הרבה מטופלים)
    if (step.emergency && S.emergency) return;
    p.fired[step.id] = S.elapsed;
    const fromCompanion = d.companion && step.message.startsWith(d.companion.name);
    if (step.emergency) {
      const pre = { state: p.state, vitals: { ...p.vitals } };
      setState(p, "arrest", step.vitals);
      p.vitals.rhythm = step.emergency.needs === "defib" ? "vf" : null;
      S.emergency = { pid: p.id, step: step.id, needs: step.emergency.needs, start: S.elapsed,
        deadline: S.elapsed + step.emergency.withinSeconds * 1000, actions: [], pre };
      log(p, { type: "event", level: "crit", text: step.message });
      emit("emergency", { pid: p.id });
      return;
    }
    let level = "warn";
    if (step.fixWith) {
      // הידרדרות חוזרת שצריך לתקן שוב (איתי: הצפצופים חוזרים; יואב: הסוכר יורד שוב)
      p.needFix = { step: step.id, with: step.fixWith, t: S.elapsed };
      if (p.state !== "crash") setState(p, "worse", step.vitals);
    } else if (step.afterTreatment) {
      const tr = d.treatments[step.afterTreatment] || {};
      if (step.info) { /* הודעה בלבד */ }
      else if (tr.effect === "stabilize" || tr.effect === "improve") {
        level = "good";
        setState(p, "better", step.vitals || d.betterVitals);
      } else if (step.vitals) Object.assign(p.vitals, toVitals(step.vitals));
    } else if (step.vitals || step.state) {
      // force: האירוע קורה גם אחרי טיפול נכון (טיפול מפחית סיכון ואינו ביטוח)
      if (p.state === "crash" && p.crash) Object.assign(p.crash.vitals, toVitals(step.vitals || {}));
      else if (p.state !== "better" || step.force) setState(p, step.state || "worse", step.vitals);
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
    const rex = p.recovered && d.recovery && d.recovery.exam || {};
    const text = rex[region] || d.exam[region] || D.catalog.exams[region].default;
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
    // sampleAt: מתי נלקחה הדגימה או צולמה ההדמיה. התוצאה משקפת את המטופל ברגע הזה, לא ברגע שהיא חוזרת.
    p.tests[tid] = { orderedAt: S.elapsed, sampleAt: start, readyAt: start + c.duration * MIN, arrived: false, read: false, repeat };
    log(p, { type: "order", test: tid, label: c.name, readyAt: p.tests[tid].readyAt, queued });
  }

  // האם טיפול ניתן מספיק זמן לפני רגע הדגימה. מפתח "insulin@8": אינסולין שניתן לפחות 8 דקות משחק לפני הדגימה.
  // נספר רק מתן בפועל (לא חסום) ולא מתן שסומן מזיק באותו רגע (גלוקוז שניתן להדס לפני האינסולין לא "מוריד" את הסוכר).
  function givenBefore(p, key, sampleT, defLag) {
    const [id, lag] = key.split("@");
    const need = (lag != null ? +lag : defLag) * MIN;
    const hits = p.given.filter(g => g.id === id && !g.blocked && g.grade !== "harmful" && g.t + need <= sampleT);
    return hits.length ? hits[hits.length - 1].t : null;
  }
  const PANEL_LAG = 2;   // דקות משחק עד שטיפול נראה בבדיקת דם
  function rangeFor(d, key, range) {
    const R = D.catalog;
    if (d.age != null && d.age < 18) {
      const t = (d.sex === "female" && R.teenFemaleRanges && R.teenFemaleRanges[key]) || (R.teenRanges && R.teenRanges[key]);
      if (t) return t;
    }
    return (d.sex === "female" && R.femaleRanges[key]) || range;
  }
  function resultFor(p, d, tid) {
    const sampleT = (p.tests[tid] && p.tests[tid].sampleAt != null) ? p.tests[tid].sampleAt : S.elapsed;
    if (D.catalog.panels[tid]) {
      const after = {};
      // לפי סדר הזמן שבו ניתנו הטיפולים: הטיפול האחרון קובע (דיאליזה אחרי אינסולין)
      const entries = Object.entries(d.panelsAfterTreatment || {}).map(([k, v]) => ({ k, v, at: D.catalog.treatments[k.split("@")[0]] ? givenBefore(p, k, sampleT, PANEL_LAG) : null }))
        .sort((a, b) => (a.at ?? -1) - (b.at ?? -1));
      for (const { k, v, at } of entries) {
        if (D.catalog.treatments[k.split("@")[0]]) { if (at != null) Object.assign(after, v[tid] || {}); }   // לפי טיפול שניתן לפני הדגימה
        else if (k === tid && p.recovered) Object.assign(after, v);                                          // מבנה ישן: לפי בדיקה
      }
      const given = Object.assign({}, d.panels[tid] || {}, after);
      const vals = Object.assign({}, given);
      // ספירת דם עקבית: המטוקריט נגזר מההמוגלובין, ומספר הכדוריות מהמטוקריט ומגודל הכדורית
      if (tid === "cbc") {
        const def = k => (D.catalog.panels.cbc.find(r => r[0] === k) || [])[4];
        if (given.hb != null && given.hct == null) vals.hct = String(Math.round(+given.hb * 3));
        if (given.rbc == null && (given.hct != null || given.hb != null || given.mcv != null)) {
          const hct = +(vals.hct ?? def("hct")), mcv = +(vals.mcv ?? def("mcv"));
          vals.rbc = (hct * 10 / mcv).toFixed(2);
        }
      }
      const rows = D.catalog.panels[tid].map(([key, name, unit, range, normal]) => {
        const shown = rangeFor(d, key, range);
        const value = vals[key] ?? normal;
        const [lo, hi] = shown.split("-").map(Number);
        const flag = +value < lo ? "low" : +value > hi ? "high" : "";
        return { key, name, unit, range: shown, value, flag };
      });
      return { rows };
    }
    const spec = d.tests[tid] || {};
    // התוצאה משתנה אחרי טיפול או אירוע שקרו לפני הדגימה: לוקחים את המאוחר ביותר
    let best = null;
    for (const [t, txt] of Object.entries(spec.afterTreatment || {})) { const at = givenBefore(p, t, sampleT, 0); if (at != null && (!best || at >= best.at)) best = { at, txt }; }
    for (const [e, txt] of Object.entries(spec.afterEvent || {})) { const at = p.fired[e]; if (at != null && at <= sampleT && (!best || at >= best.at)) best = { at, txt }; }
    return { text: best ? best.txt : (spec.result || D.catalog.tests[tid].default) };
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
      // "test:coag@after:heparin": אם ניתן הטיפול, צריך בדיקה חדשה שהוזמנה אחריו
      const [base, after] = opt.split("@after:");
      const [kind, id] = base.split(":");
      if (after) {
        const at = lastDoneAt(p, after);
        if (at == null) return true;
        return !!(p.tests[id] && p.tests[id].arrived && p.tests[id].orderedAt >= at);
      }
      if (kind === "test") return p.tests[id] && p.tests[id].arrived;
      // "treat:fluids>3": הטיפול ניתן לפני 3 דקות משחק לפחות (הדס: אינסולין רק אחרי שעה ראשונה של נוזלים)
      if (kind === "treat" && id.includes(">")) { const [tid, m] = id.split(">"); const at = doneAt(p, tid); return at != null && S.elapsed - at >= +m * MIN; }
      if (kind === "treat") return done(p, id);
      if (kind === "ask") return !!p.asked[id];
      if (kind === "exam") return !!p.examined[id];
      return false;
    });
  }

  // טיפול תלוי מצב: "when" הוא רשימת מצבים, והראשון שמתקיים דורס את הדירוג, התגובה וההשפעה
  // (הדס: גלוקוז מזיק בהתחלה, וחיוני כשהסוכר ירד תחת אינסולין והחמצת עוד לא נפתרה)
  function variantOf(p, base) {
    if (!base || !base.when) return base;
    const v = base.when.find(w => reqMet(p, w.if));
    return v ? Object.assign({}, base, v) : base;
  }
  function treat(pid, tid, opts = {}) {
    const p = P(pid), d = data(pid), c = D.catalog.treatments[tid];
    const tr = variantOf(p, d.treatments[tid]);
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
    const phased = tr && (tr.beforeRecovery || tr.afterRecovery);
    const givenSame = phased ? p.given.some(g => g.id === tid && !g.blocked && !!g.rec === !!p.recovered)
      : (tr && tr.when) ? p.given.some(g => g.id === tid && !g.blocked && g.grade === tr.grade) : done(p, tid);
    const fixing = p.needFix && p.needFix.with.includes(tid);
    if (givenSame && tid !== "monitor" && !(tr && tr.repeatable) && !fixing && !(p.state === "crash" && p.crash && p.crash.recoverWith === tid)) {
      log(p, { type: "sys", text: `${label}: כבר ניתן.` });
      return;
    }
    let text = tr ? (tr.response || (p.recovered ? tr.afterRecovery : tr.beforeRecovery || {}).response) : c.default;
    if (tr && (tr.beforeRecovery || tr.afterRecovery)) text = (p.recovered ? tr.afterRecovery : tr.beforeRecovery).response;
    const phase = phased ? (p.recovered ? tr.afterRecovery : tr.beforeRecovery) || {} : {};
    const grade = phase.grade || (tr ? tr.grade : "unlisted");
    p.given.push({ id: tid, t: S.elapsed, grade, state: p.state, rec: !!p.recovered, why: tr && tr.why });
    log(p, { type: "treat", id: tid, label, text });

    // תיקון הידרדרות חוזרת
    if (fixing && p.state !== "crash" && !(tr && tr.effect === "recover" && !p.recovered)) {
      p.needFix = null;
      setState(p, "better", (tr && tr.vitals) || d.betterVitals);
      log(p, { type: "event", level: "good", text: "המצב מתייצב שוב." });
      if (tr && tr.effect === "recover" && p.recovered) return;
    }

    // יציאה מחדר (צנתור)
    const away = D.game.awayTreatments[tid];
    if (tr && (tr.effect === "stabilize" || tr.effect === "improve") && away) {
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
      applyEffect(p, d, tid, tr, false);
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
    applyEffect(p, d, tid, tr, !!away);
  }

  // מה טיפול עושה למצב: הרגעה, התאוששות, שיפור או ייצוב. משמש גם כשהטיפול ניתן בחירום.
  function applyEffect(p, d, tid, tr, away) {
    if (!tr || p.state === "crash") return;
    // שלב בציר הזמן שמגיע אחרי הטיפול ומשפר (צנתור: "פתחנו") דוחה את השיפור עד אליו. info: הודעה בלבד.
    const later = d.timeline.some(s => s.afterTreatment === tid && !s.fixWith && !s.info);
    if (tr.effect === "calm") { p.calmed = true; if (p.state !== "better") setState(p, "better", tr.vitals || d.betterVitals); }
    if (tr.effect === "recover" && !p.recovered && p.recoverAt == null) {
      const delay = d.recovery && d.recovery.delayMinutes;
      if (delay) p.recoverAt = S.elapsed + delay * MIN; else recoverNow(p, d);
    }
    if ((tr.effect === "improve" || tr.effect === "stabilize") && !later && !away) setState(p, "better", tr.vitals || d.betterVitals);
  }
  function recoverNow(p, d) {
    p.recovered = true;
    const R = d.recovery || {};
    setState(p, "better", R.vitals || d.betterVitals);
    if (R.openingLine) log(p, { type: "a", who: "patient", text: R.openingLine });
    emit("event", { pid: p.id, level: "good", text: `${d.name.split(" ")[0]} מתעורר/ת` });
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
    // קריאה לצוות: הצוות הבכיר מגיע אחרי זמן קצר ומבצע את מה שנדרש, אם עד אז לא בוצע
    if (action === "call_team" && !E.teamAt) {
      E.teamAt = S.elapsed + TEAM_MS;
      E.deadline = Math.max(E.deadline, E.teamAt + 1000);
      log(p, { type: "sys", text: "צוות ההחייאה בדרך. ממשיכים לטפל עד שהוא מגיע." });
      return "continue";
    }
    // שוק חשמלי רק בקצב שמתאים לשוק (פרפור חדרים). במצב אחר המכשיר לא נותן שוק.
    if (action === "defib" && E.needs !== "defib") {
      log(p, { type: "sys", text: "המכשיר מנתח את הקצב: \"אין קצב שמתאים לשוק\". שוק חשמלי לא יעזור כאן." });
      return "continue";
    }
    if (action === E.needs) return rescue(p, d, E, action, false);
    return "continue";
  }
  const TEAM_MS = 40000;
  function rescue(p, d, E, action, byTeam) {
    {
      const step = d.timeline.find(s => s.id === E.step);
      S.emergency = null;
      delete p.vitals.rhythm;
      setState(p, "postArrest");
      Object.assign(p.vitals, E.pre.vitals);
      delete p.vitals.rhythm;
      p.given.push({ id: action, t: S.elapsed, grade: "critical", emergency: true, byTeam, rec: !!p.recovered });
      // כשהפעולה בחירום היא גם הטיפול (גלוקוז, משאף, אדרנלין), היא משפיעה כמו טיפול רגיל
      const tr = d.treatments[action];
      if (tr && tr.effect) { if (tr.vitals) Object.assign(p.vitals, toVitals(tr.vitals)); applyEffect(p, d, action, tr, false); }
      p.rescued = { step: E.step, actions: E.actions.map(a => a.id), seconds: Math.round((S.elapsed - E.start) / 1000), byTeam };
      const name = (D.game.emergencyActions.find(a => a.id === action) || {}).name || action;
      const text = byTeam ? `צוות ההחייאה הגיע ולקח פיקוד: ${name}. ${step.emergency.success}` : step.emergency.success;
      log(p, { type: "event", level: "good", text });
      emit("emergencyEnd", { pid: p.id, ok: true, text });
      return "ok";
    }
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
    p.closed = { dx, dest, reason, t: S.elapsed, state: p.state, vitals: { ...p.vitals } };
    log(p, { type: "sys", text: `הועבר/ה: ${D.catalog.dispositions[dest]}.` });
    emit("state", { pid });
  }

  // ---------- הערכה לדוח ----------
  function debrief(pid) {
    const p = P(pid), d = data(pid);
    const arrive = p.arriveAt;
    const mins = t => t == null ? null : Math.max(0, (t - arrive) / MIN);
    // מתי בוצעה פעולה (בדיקה, טיפול, שאלה או בדיקה גופנית), ובאיזה שם להציג אותה
    const when = action => {
      const [kind, id] = action.split(":");
      if (kind === "test") return [p.tests[id] && p.tests[id].orderedAt, D.catalog.tests[id].name];
      // טיפול נספר כ"בוצע" רק כשניתן בזמן שבו הוא מתאים (גלוקוז שניתן להדס לפני האינסולין לא נספר)
      if (kind === "treat") return [(d.treatments[id] || {}).countsOnlyAfterRecovery ? doneAfterRecovery(p, id)
        : (p.given.find(g => g.id === id && !g.blocked && g.grade !== "harmful") || {}).t, D.catalog.treatments[id].name];
      if (kind === "ask") return [p.asked[id] || null, D.intents[id].label];
      if (kind === "exam") return [p.examined[id] || null, (D.catalog.exams[id] || {}).name || id];
      return [null, action];
    };
    const mustDo = d.debrief.mustDo.map(m => {
      let [t, name] = when(m.action);
      // פעולה חלופית שווה ערך (למשל לבדוק את התיק במקום לשאול על תרופות)
      if (t == null && m.alternative) { const [t2] = when(m.alternative); if (t2 != null) t = t2; }
      const m2 = mins(t);
      const ok = t != null && (!m.withinMinutes || m2 <= m.withinMinutes);
      return { name, done: t != null, minute: m2, within: m.withinMinutes, ok, why: m.why, alternative: m.alternative };
    });
    // "נמנעתם" נשבר רק אם הטיפול ניתן בזמן שבו הוא מזיק (גלוקוז להדס מאוחר יותר הוא טיפול נכון)
    const avoided = d.debrief.mustAvoid.map(id => ({ id, name: D.catalog.treatments[id].name,
      given: p.given.some(g => g.id === id && !g.blocked && !["critical", "helpful"].includes(g.grade)), why: (d.treatments[id] || {}).why }));
    const harmful = p.given.filter(g => g.grade === "harmful" && !d.debrief.mustAvoid.includes(g.id))
      .map(g => ({ id: g.id, name: D.catalog.treatments[g.id].name, why: g.why || (d.treatments[g.id] || {}).why }));
    const dxOk = p.closed && p.closed.dx === d.diagnosis.options[0];
    // acceptIfBetter: יעד שמתאים רק אחרי ייצוב (יעל למחלקה פנימית רק אחרי שהלחץ עלה)
    const accept = [d.diagnosis.disposition, ...(d.diagnosis.alsoAccept || []),
      ...(p.closed && p.closed.state === "better" ? (d.diagnosis.acceptIfBetter || []) : [])];
    const destOk = p.closed && accept.includes(p.closed.dest);
    const keyAsked = Object.entries(d.history).filter(([, h]) => h.key).map(([id]) => ({ id, label: D.intents[id].label, asked: !!p.asked[id] }));
    // שחרור הביתה: האם נעשו הבדיקות והטיפול שצריך לפני ששולחים הביתה
    const discharge = [];
    const R = d.dischargeRequires;
    if (R && p.closed && p.closed.dest === "discharge") {
      if ((R.tests || []).some(t => !(p.tests[t] && p.tests[t].arrived))) discharge.push(R.ifMissingTests);
      if (R.anyTreatment && !R.anyTreatment.some(t => done(p, t))) discharge.push(R.ifMissingTreatment);
      for (const c of R.checks || []) if (!c.any.some(a => reqMet(p, a))) discharge.push(c.message);
    }
    // בכל שחרור הביתה: לא משחררים כשהמדדים עדיין חריגים או כשתוצאה עוד לא חזרה
    if (p.closed && p.closed.dest === "discharge") {
      const v = p.closed.vitals || p.vitals, bad = [];
      if (v.hr > 110) bad.push(`דופק ${v.hr}`);
      if (v.sys < 95) bad.push(`לחץ דם ${v.sys}/${v.dia}`);
      if (v.spo2 < 93) bad.push(`ריווי חמצן ${v.spo2}%`);
      if (v.rr > 24) bad.push(`${v.rr} נשימות בדקה`);
      if (["worse", "crash", "arrest"].includes(p.closed.state) || bad.length)
        discharge.push(`שחררתם הביתה כשהמצב עוד לא התייצב${bad.length ? ` (${bad.join(", ")})` : ""}. משחררים רק אחרי שיפור, מדדים יציבים ותוכנית המשך. אם אי אפשר להגיע לזה במיון, משאירים להשגחה.`);
      const pending = Object.entries(p.tests).filter(([, t]) => !t.arrived && t.orderedAt <= p.closed.t).map(([id]) => D.catalog.tests[id].name);
      if (pending.length) discharge.push(`שחררתם לפני שחזרה תוצאה שהזמנתם: ${pending.join(", ")}. בדיקה שהוזמנה צריך לקרוא לפני שמחליטים.`);
    }
    return { mustDo, avoided, harmful, dxOk, destOk, keyAsked, discharge, teaching: d.debrief.teachingPoints, links: d.debrief.curriculumLinks,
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
