// צלילים מסונתזים בדפדפן: בלי קבצים ובלי אינטרנט.
const Sound = (() => {
  let ctx = null, master = null, muted = false, quietMonitor = false;
  const alarmTimers = {};

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, { type = "sine", vol = 0.2, attack = 0.005, release = 0.04 } = {}) {
    if (!ensure()) return;
    const t = ctx.currentTime + start;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  return {
    unlock: ensure,
    setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.9; },
    get muted() { return muted; },
    // "all": הכול נשמע · "monitor": בלי צפצוף ואזעקות מוניטור, שאר ההתראות נשמעות · "none": שקט מלא
    setMode(mode) { quietMonitor = mode === "monitor"; this.setMuted(mode === "none"); },
    get mode() { return muted ? "none" : quietMonitor ? "monitor" : "all"; },
    // צפצוף של המוניטור בכל פעימה. הגובה יורד כשהריווי יורד, כמו במוניטור אמיתי.
    beat(spo2 = 98) {
      if (muted || quietMonitor) return;
      const f = 520 + Math.max(0, Math.min(100, spo2) - 80) * 16;
      tone(f, 0, 0.07, { type: "sine", vol: 0.07 });
    },
    // תוצאה הגיעה
    chime() { if (muted) return; tone(784, 0, 0.18, { type: "triangle", vol: 0.12 }); tone(1046, 0.14, 0.3, { type: "triangle", vol: 0.1 }); },
    // מטופל חדש
    arrival() { if (muted) return; [659, 523, 392].forEach((f, i) => tone(f, i * 0.32, 0.5, { type: "sine", vol: 0.13, release: 0.3 })); },
    // הודעה רגילה
    soft() { if (muted) return; tone(587, 0, 0.12, { type: "sine", vol: 0.08 }); },
    // התראה בעדיפות בינונית: שלושה צלילים
    warn() { if (muted) return; [0, 0.22, 0.44].forEach(s => tone(698, s, 0.16, { type: "square", vol: 0.035 })); },
    // אזעקה בעדיפות גבוהה, חוזרת עד שמפסיקים
    alarm(key, on) {
      if (!on) { clearInterval(alarmTimers[key]); delete alarmTimers[key]; return; }
      if (alarmTimers[key]) return;
      const burst = () => {
        // אזעקת חירום ("em") נשמעת גם כשהמוניטור מושתק: זו קריאה לצוות, לא צפצוף של מכשיר
        if (muted || (quietMonitor && key !== "em")) return;
        [0, 0.15, 0.3, 0.7, 0.85].forEach((s, i) => tone(i < 3 ? 988 : 1175, s, 0.12, { type: "square", vol: 0.045 }));
      };
      burst();
      alarmTimers[key] = setInterval(burst, 2600);
    },
    stopAll() { Object.keys(alarmTimers).forEach(k => this.alarm(k, false)); }
  };
})();
