'use strict';
/* =====================================================================
   СКАЛА-0: процедурный звук — Web Audio API
   ===================================================================== */

const SND = (() => {
  let ctx = null, master = null, ready = false;
  let ventGain = null, windGain = null, windFilter = null;
  let alarmSrc = null, alarmGain = null;
  let noiseBuf = null;
  const lastPlay = {};

  function makeNoise(seconds) {
    const len = (ctx.sampleRate * seconds) | 0;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function init() {
    if (ready || typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch (e) { return; }
    master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(ctx.destination);

    noiseBuf = makeNoise(2);

    // --- гул вентиляции: петля шума через НЧ-фильтр + низкий дрон ---
    ventGain = ctx.createGain();
    ventGain.gain.value = 0.0;
    const ventSrc = ctx.createBufferSource();
    ventSrc.buffer = noiseBuf; ventSrc.loop = true;
    const ventF = ctx.createBiquadFilter();
    ventF.type = 'lowpass'; ventF.frequency.value = 170; ventF.Q.value = 0.6;
    ventSrc.connect(ventF); ventF.connect(ventGain); ventGain.connect(master);
    ventSrc.start();
    const drone = ctx.createOscillator();
    drone.type = 'sine'; drone.frequency.value = 52;
    const droneG = ctx.createGain(); droneG.gain.value = 0.012;
    drone.connect(droneG); droneG.connect(ventGain);
    drone.start();

    // --- ветер/метель ---
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf; windSrc.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.5;
    windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
    windSrc.start();
    // медленная модуляция тона ветра
    const lfo = ctx.createOscillator();
    lfo.type = 'sine'; lfo.frequency.value = 0.13;
    const lfoG = ctx.createGain(); lfoG.gain.value = 240;
    lfo.connect(lfoG); lfoG.connect(windFilter.frequency);
    lfo.start();

    // --- тревожный сигнал: заранее синтезированная петля сирены ---
    const aLen = (ctx.sampleRate * 1.6) | 0;
    const aBuf = ctx.createBuffer(1, aLen, ctx.sampleRate);
    const ad = aBuf.getChannelData(0);
    for (let i = 0; i < aLen; i++) {
      const t = i / ctx.sampleRate;
      const f = (t % 0.8) < 0.4 ? 640 : 460;
      const env = 0.5 + 0.5 * Math.sin(Math.PI * ((t % 0.8) / 0.8));
      ad[i] = Math.sin(2 * Math.PI * f * t) * 0.55 * env;
    }
    alarmSrc = ctx.createBufferSource();
    alarmSrc.buffer = aBuf; alarmSrc.loop = true;
    alarmGain = ctx.createGain(); alarmGain.gain.value = 0;
    alarmSrc.connect(alarmGain); alarmGain.connect(master);
    alarmSrc.start();

    ready = true;
  }

  function resume() { init(); if (ctx && ctx.state === 'suspended') ctx.resume(); }

  function throttled(key, ms) {
    const now = performance.now();
    if (lastPlay[key] && now - lastPlay[key] < ms) return false;
    lastPlay[key] = now;
    return true;
  }

  function burst(dur, filterType, freq, q, vol, decay) {
    if (!ready || !G || !G.snd) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const gn = ctx.createGain();
    const t = ctx.currentTime;
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(gn); gn.connect(master);
    src.start(t, Math.random() * 1.4, dur + 0.05);
    src.stop(t + dur + 0.06);
    if (decay) { gn.gain.setValueAtTime(vol * 0.4, t + dur * 0.6); }
  }

  function tone(type, f0, f1, dur, vol) {
    if (!ready || !G || !G.snd) return;
    const o = ctx.createOscillator();
    o.type = type;
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(gn); gn.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  return {
    resume,
    get ready() { return ready; },
    /* окружение: вентиляция + ветер */
    ambient(power, bliz) {
      if (!ready) return;
      const t = ctx.currentTime;
      ventGain.gain.setTargetAtTime((G && G.snd ? 0.05 : 0) * power, t, 0.5);
      windGain.gain.setTargetAtTime(G && G.snd ? 0.03 + bliz * 0.22 : 0, t, 0.6);
      windFilter.Q.setTargetAtTime(0.5 + bliz * 1.6, t, 0.5);
    },
    windGust() {
      if (!ready) return;
      burst(1.6, 'bandpass', 380, 0.7, 0.3);
    },
    /* отбойный молоток */
    dig() {
      if (!throttled('dig', 130)) return;
      burst(0.09, 'bandpass', ri(420, 700), 1.4, 0.35);
      tone('square', 90, 60, 0.06, 0.12);
    },
    /* резец по гермодвери */
    grind() {
      if (!throttled('grind', 500)) return;
      burst(0.5, 'highpass', 2400, 0.8, 0.1);
      tone('sawtooth', ri(50, 70), ri(80, 110), 0.5, 0.1);
    },
    doorStart() { tone('sawtooth', 55, 85, 1.4, 0.16); burst(1.2, 'lowpass', 300, 0.5, 0.18); },
    doorEnd() { tone('sawtooth', 90, 45, 1.0, 0.14); burst(0.5, 'lowpass', 260, 0.6, 0.2); },
    weld() {
      if (!throttled('weld', 160)) return;
      burst(0.06, 'highpass', 3800, 0.7, 0.1);
      tone('square', ri(140, 200), 80, 0.05, 0.06);
    },
    pick() {
      if (!throttled('pick', 200)) return;
      burst(0.07, 'bandpass', 900, 1.2, 0.22);
      tone('triangle', 220, 140, 0.06, 0.08);
    },
    shot(vol) {
      if (!throttled('shot', 70)) return;
      burst(0.07, 'highpass', 1500, 0.6, 0.4 * (vol || 1));
      tone('square', 160, 60, 0.05, 0.2 * (vol || 1));
    },
    hitDoor() {
      if (!throttled('hit', 200)) return;
      burst(0.1, 'lowpass', 500, 1, 0.3);
      tone('sine', 70, 40, 0.12, 0.2);
    },
    breach() {
      burst(0.7, 'lowpass', 200, 0.8, 0.5);
      tone('sawtooth', 60, 30, 0.7, 0.3);
    },
    alarm(on) {
      if (!ready) return;
      alarmGain.gain.setTargetAtTime(on && G && G.snd ? 0.16 : 0, ctx.currentTime, 0.2);
    },
    buildDone() { if (!ready || !G.snd) return; tone('sine', 520, 520, 0.12, 0.15); setTimeout(() => tone('sine', 780, 780, 0.18, 0.15), 130); },
    click() { tone('sine', 720, 560, 0.05, 0.08); },
    danger() { tone('sine', 300, 180, 0.35, 0.16); }
  };
})();
