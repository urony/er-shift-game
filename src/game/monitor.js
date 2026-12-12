// מוניטור ליד המיטה: עקומת אק"ג, עקומת ריווי ונשימה, ציור "בסריקה" כמו במוניטור אמיתי.
// source() מחזיר: { on, rhythm: "sinus"|"af"|"vf"|"hyperk", hr, spo2, rr, st, sys }. af: פרפור פרוזדורים, קצב לא סדיר ובלי גל P.
// hyperk: אשלגן גבוה (גל T מחודד, QRS רחב). בנתוני המטופל: monitor.rhythm, ו-monitor.rhythmAfter למצב "השתפר".
const Monitor = (() => {
  const COLORS = { ecg: "#46F08E", pleth: "#45D6F4", resp: "#F2D14B", grid: "rgba(120,190,170,0.07)" };
  const g = (x, mu, w) => Math.exp(-((x - mu) * (x - mu)) / (2 * w * w));

  function ecgShape(s, rr, st, noP, hyperK) {
    const k = Math.min(1, rr / 0.62);          // דחיסה בדופק מהיר
    const x = s / k;
    if (hyperK) {                              // אשלגן גבוה: בלי גל P, QRS רחב, גל T גבוה ומחודד
      return -0.08 * g(x, 0.15, 0.016) + 0.8 * g(x, 0.19, 0.024) - 0.3 * g(x, 0.245, 0.022) + 0.85 * g(x, 0.37, 0.03);
    }
    let v = (noP ? 0 : 0.12 * g(x, 0.08, 0.022)) - 0.1 * g(x, 0.165, 0.007) + 1.0 * g(x, 0.185, 0.009) - 0.26 * g(x, 0.205, 0.009);
    if (st) {                                  // עליית ST: מישור מורם בין ה-S ל-T
      const up = 1 / (1 + Math.exp(-(x - 0.212) / 0.006)), down = 1 / (1 + Math.exp((x - 0.33) / 0.03));
      v += st * up * down;
    }
    v += (0.28 + (st || 0) * 0.3) * g(x, 0.36, 0.045);
    return v;
  }

  function create(canvas, onBeat) {
    const ctx = canvas.getContext("2d");
    let W = 0, H = 0, dpr = 1, x = 0, lastT = 0, raf = 0, source = () => ({ on: false });
    let lastBeat = -10, nextBeat = 0, time = 0;
    const prev = { ecg: null, pleth: null, resp: null };

    function resize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(10, Math.round(r.width)); H = Math.max(10, Math.round(r.height));
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clear(0, W); x = 0; prev.ecg = prev.pleth = prev.resp = null;
    }

    function rows() {
      return { ecg: [0, H * 0.48], pleth: [H * 0.5, H * 0.28], resp: [H * 0.8, H * 0.2] };
    }

    function clear(x0, x1) {
      ctx.fillStyle = "#03080A";
      ctx.fillRect(x0, 0, x1 - x0, H);
      ctx.fillStyle = COLORS.grid;
      for (let gx = Math.ceil(x0 / 24) * 24; gx < x1; gx += 24) ctx.fillRect(gx, 0, 1, H);
    }

    function sample(v, t) {
      const R = rows();
      let ecg, pleth, resp;
      if (!v.on) { ecg = pleth = resp = 0; }
      else if (v.rhythm === "vf") {
        const a = 0.55 + 0.35 * Math.sin(t * 0.9);
        ecg = a * (0.55 * Math.sin(2 * Math.PI * 4.7 * t) + 0.3 * Math.sin(2 * Math.PI * 2.9 * t + 1.3) + 0.18 * Math.sin(2 * Math.PI * 7.4 * t + 0.4));
        pleth = 0.03 * Math.sin(2 * Math.PI * 1.1 * t);
        resp = 0;
      } else {
        const rr = 60 / Math.max(20, v.hr);
        const s = t - lastBeat;
        ecg = s >= 0 && s < rr * 1.2 ? ecgShape(s, rr, v.st || 0, v.rhythm === "af", v.rhythm === "hyperk") : 0;
        ecg += 0.012 * Math.sin(t * 50) + 0.01 * Math.sin(t * 0.7);
        if (v.rhythm === "af") ecg += 0.035 * Math.sin(2 * Math.PI * 6.3 * t) + 0.025 * Math.sin(2 * Math.PI * 8.9 * t + 0.7); // גלי f
        const p = s - 0.2, amp = Math.max(0.15, Math.min(1, (v.sys || 120) / 120));
        pleth = p < 0 ? 0.05 : p < 0.13 ? amp * Math.sin((p / 0.13) * Math.PI / 2) : amp * (Math.exp(-(p - 0.13) / 0.32) + 0.12 * g(p, 0.33, 0.03));
        resp = Math.sin(2 * Math.PI * (v.rr || 16) / 60 * t);
      }
      return {
        ecg: R.ecg[0] + R.ecg[1] * 0.68 - ecg * R.ecg[1] * 0.5,
        pleth: R.pleth[0] + R.pleth[1] * 0.92 - pleth * R.pleth[1] * 0.78,
        resp: R.resp[0] + R.resp[1] * 0.5 - resp * R.resp[1] * 0.32
      };
    }

    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (!W) return;
      const dt = Math.min(0.1, (now - lastT) / 1000 || 0);
      lastT = now;
      const v = source();
      const speed = W / 5;                     // חמש שניות למסך
      const steps = Math.max(1, Math.round(dt * speed));
      for (let i = 0; i < steps; i++) {
        time += dt / steps;
        if (v.on && v.rhythm !== "vf" && time >= nextBeat) {
          lastBeat = nextBeat || time;
          nextBeat = lastBeat + (60 / Math.max(20, v.hr)) * (v.rhythm === "af" ? 0.6 + Math.random() * 0.8 : 0.985 + Math.random() * 0.03);
          if (onBeat) onBeat(v);
        }
        const nx = x + 1;
        clear(nx, Math.min(W, nx + 14));
        const p = sample(v, time);
        for (const k of ["ecg", "pleth", "resp"]) {
          if (!v.on) continue;
          if (prev[k] != null && nx > 0) {
            ctx.strokeStyle = COLORS[k];
            ctx.lineWidth = k === "ecg" ? 2 : 1.6;
            ctx.lineJoin = "round";
            ctx.beginPath(); ctx.moveTo(x, prev[k]); ctx.lineTo(nx, p[k]); ctx.stroke();
          }
          prev[k] = p[k];
        }
        x = nx;
        if (x >= W) { x = 0; prev.ecg = prev.pleth = prev.resp = null; clear(0, 14); }
      }
      if (!v.on) { nextBeat = time; }
    }

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    return {
      setSource(fn) { source = fn; },
      start() { if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(frame); } },
      stop() { cancelAnimationFrame(raf); raf = 0; },
      reset() { resize(); }
    };
  }

  // רמת התראה לפי המדדים
  function alarmLevel(v) {
    if (!v || !v.on) return 0;
    if (v.rhythm === "vf" || v.sys < 80 || v.hr < 40 || v.spo2 < 88 || v.hr > 150) return 2;
    if (v.sys < 90 || v.hr < 50 || v.spo2 < 92 || v.hr > 120 || v.rr > 28) return 1;
    return 0;
  }

  return { create, alarmLevel };
})();
