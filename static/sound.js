// Sound effects, synthesized live with the Web Audio API (no audio files needed).
//
// Browsers only allow audio after a user gesture, so the context is created/resumed on the
// first key press, mouse click or touch (e.g. the Fullscreen button).
// Sound.play(name, volume = 1); Sound.toggleMute(); Sound.status() -> "on" | "muted" | "locked"
const Sound = (() => {
  let ac = null, master = null, noise = null;
  let muted = localStorage.getItem("beamer-muted") === "1";
  const lastPlayed = {};

  function init() {
    if (ac) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.6;
    // safety limiter for everything: no single sound may ever jump out of the mix
    const lim = ac.createDynamicsCompressor();
    lim.threshold.value = -20; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.15;
    master.connect(lim); lim.connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  // Browsers only start audio after a user gesture. Try on EVERY kind of gesture until it is running
  // (Safari only accepts some events, e.g. click / touchend), also called by the fullscreen button
  // and on controller button presses.
  function unlock() {
    init();
    if (ac && ac.state !== "running" && ac.state !== "closed") ac.resume().catch(() => {});
  }
  ["pointerdown", "mousedown", "mouseup", "click", "touchstart", "touchend", "keydown", "keyup"]
    .forEach(ev => addEventListener(ev, unlock, { passive: true, capture: true }));

  // --- building blocks ---------------------------------------------------
  // A tone with pitch sweep f0 -> f1 and a fast decay envelope.
  function tone({ f0, f1 = f0, dur = 0.1, type = "sine", vol = 0.2, delay = 0 }) {
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  // A burst of filtered noise (footsteps, whooshes, scratching ...).
  function burst({ f = 1000, f1 = f, q = 1, type = "bandpass", dur = 0.08, vol = 0.2, delay = 0 }) {
    const t = ac.currentTime + delay, s = ac.createBufferSource(), flt = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noise;
    flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(flt); flt.connect(g); g.connect(master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);

  // A cartoon "voice": sawtooth through two formant filters (vowel), pitch sweep f0 -> f1, optional vibrato.
  function vocal({ f0, f1 = f0, dur = 0.2, vol = 0.15, fm1 = 750, fm2 = 1250, vib = 0, delay = 0, attack = 0.02 }) {
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    if (vib) {
      const l = ac.createOscillator(), lg = ac.createGain();
      l.frequency.value = vib; lg.gain.value = f0 * 0.03; l.connect(lg); lg.connect(o.frequency);
      l.start(t); l.stop(t + dur + 0.05);
    }
    for (const fm of [fm1, fm2]) {
      const b = ac.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = fm; b.Q.value = 5;
      const bg = ac.createGain(); bg.gain.value = (fm === fm1 ? 1 : 0.7) * 0.5;   // vowel filters boost the level, compensate
      o.connect(b); b.connect(bg); bg.connect(g);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // The scream while falling: one long voice whose pitch follows the fall speed.
  // Several random flavours so it stays funny. `gain` evens out their loudness (measured with an A-weighted
  // offline render over the whole pitch range), so that no flavour is much louder or quieter than the others.
  const SCREAMS = [
    { name: "aaaah", gain: 0.64, base: 430, fm1: 800, fm2: 1250, vib: 6, rise: 0.6 },
    { name: "wheee", gain: 0.8, base: 520, fm1: 330, fm2: 2300, vib: 9, rise: 0.9 },
    { name: "deep", gain: 0.85, base: 250, fm1: 650, fm2: 1100, vib: 5, rise: 0.5 },
    { name: "woah", gain: 0.85, base: 380, fm1: 420, fm2: 1000, vib: 7, rise: 0.7, slide: [420, 900] },
  ];
  let voice = null, testMode = false, forceK = -1;
  function screamStart() {
    if (muted) return;
    init();
    if (!ac || (ac.state !== "running" && !testMode) || voice) return;
    const k = SCREAMS[forceK >= 0 ? forceK : Math.floor(Math.random() * SCREAMS.length)], t = ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain(), l = ac.createOscillator(), lg = ac.createGain();
    o.type = "sawtooth"; o.frequency.setValueAtTime(k.base * 0.8, t);
    l.frequency.value = k.vib; lg.gain.value = k.base * 0.035; l.connect(lg); lg.connect(o.frequency);
    const filters = [k.fm1, k.fm2].map((fm, n) => {
      const b = ac.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = fm; b.Q.value = 5;
      const bg = ac.createGain(); bg.gain.value = n ? 0.7 : 1;
      o.connect(b); b.connect(bg); bg.connect(g);
      return b;
    });
    if (k.slide) filters[0].frequency.linearRampToValueAtTime(k.slide[1], t + 0.9);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.022 * (k.gain || 1), t + 0.08);   // a sustained, filtered saw sounds much louder than its number: keep it low
    // The voice goes through its own hard compressor: whatever the flavour or pitch (the formant filters boost some
    // pitches a lot), it can never get louder than a fixed ceiling. Make-up gain brings it back up to a gentle level.
    const sc = ac.createDynamicsCompressor();
    sc.threshold.value = -38; sc.knee.value = 0; sc.ratio.value = 20; sc.attack.value = 0.001; sc.release.value = 0.05;
    const mk = ac.createGain(); mk.gain.value = 1.6;
    g.connect(sc); sc.connect(mk); mk.connect(master); o.start(t); l.start(t);
    voice = { o, l, g, k, t0: performance.now() };
  }
  function screamPitch(speed) {
    if (!voice || voice.fading) return;
    if (performance.now() - voice.t0 > 7000) return screamStop(false);   // safety net
    const x = Math.max(0, Math.min(1, (speed - 8) / 10));
    voice.o.frequency.setTargetAtTime(voice.k.base * (0.9 + x * voice.k.rise), ac.currentTime, 0.08);
  }
  // Falling out of the picture: the scream gets quieter and lower, as if the figure falls into the distance.
  function screamFade() {
    if (!voice) return;
    const t = ac.currentTime, { o, g, k } = voice;
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t); g.gain.linearRampToValueAtTime(0.0001, t + 1.0);
    o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.exponentialRampToValueAtTime(k.base * 0.5, t + 1.0);
    voice.fading = true;
  }
  function screamStop(hard = true) {
    if (!voice) return;
    const t = ac.currentTime, { o, l, g } = voice;
    g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, hard ? 0.01 : 0.1);
    o.stop(t + (hard ? 0.06 : 0.5)); l.stop(t + 0.6);
    voice = null;
  }
  function scream(name, v) {
    if (name === "scream") screamStart();
    else if (name === "screamPitch") screamPitch(v);
    else if (name === "screamFade") screamFade();
    else if (name === "screamStop") screamStop(v > 0.5);
  }

  // --- the sounds --------------------------------------------------------
  const FX = {
    step: v => { burst({ f: rnd(700, 1100), q: 1.2, dur: 0.05, vol: 0.12 * v }); tone({ f0: rnd(110, 140), f1: 65, dur: 0.06, vol: 0.12 * v }); },
    jump: v => { tone({ f0: 240, f1: 520, dur: 0.16, vol: 0.14 * v, type: "triangle" }); burst({ f: 500, f1: 1800, dur: 0.14, vol: 0.06 * v }); },
    jumpoff: v => { tone({ f0: 200, f1: 420, dur: 0.14, vol: 0.12 * v, type: "triangle" }); burst({ f: 900, f1: 300, dur: 0.12, vol: 0.08 * v }); },
    land: v => { burst({ f: 500, type: "lowpass", q: 0.7, dur: 0.14, vol: 0.28 * v }); tone({ f0: 100, f1: 45, dur: 0.14, vol: 0.32 * v }); },
    grab: v => { burst({ f: 2600, q: 2, dur: 0.035, vol: 0.14 * v }); tone({ f0: 650, f1: 300, dur: 0.06, vol: 0.1 * v, type: "triangle" }); },
    release: v => burst({ f: 1300, q: 1, dur: 0.05, vol: 0.07 * v }),
    swing: v => burst({ f: 350, f1: 1000, q: 0.8, dur: 0.28, vol: 0.09 * v }),
    turn: v => burst({ f: 1600, f1: 900, q: 0.8, dur: 0.09, vol: 0.06 * v }),
    stomp: v => { burst({ f: 380, type: "lowpass", q: 0.7, dur: 0.11, vol: 0.3 * v }); tone({ f0: 85, f1: 42, dur: 0.12, vol: 0.34 * v }); },
    scratch: v => burst({ f: 3500, type: "highpass", q: 0.7, dur: 0.07, vol: 0.09 * v }),
    groan: v => {   // stretching: effortful "nnngh..." followed by a relieved "aaah"
      vocal({ f0: 130, f1: 210, dur: 0.9, vol: 0.09 * v, fm1: 500, fm2: 900, vib: 5, attack: 0.15 });
      burst({ f: 500, f1: 250, q: 0.7, type: "lowpass", dur: 0.6, vol: 0.05 * v, delay: 1.0 });
      vocal({ f0: 260, f1: 150, dur: 0.6, vol: 0.08 * v, fm1: 750, fm2: 1200, delay: 1.0 });
    },
    chute: v => { burst({ f: 900, f1: 300, q: 0.6, type: "lowpass", dur: 0.25, vol: 0.12 * v }); tone({ f0: 140, f1: 60, dur: 0.2, vol: 0.12 * v, type: "triangle", delay: 0.05 }); },
    prop: v => { burst({ f: 160 + 80 * v, f1: 90, q: 0.8, type: "lowpass", dur: 0.07, vol: 0.05 }); },
    boing: v => { tone({ f0: 180, f1: 620, dur: 0.22, type: "triangle", vol: 0.12 * v }); tone({ f0: 620, f1: 240, dur: 0.3, type: "sine", vol: 0.1 * v, delay: 0.2 }); tone({ f0: 900, f1: 1300, dur: 0.08, type: "square", vol: 0.03 * v, delay: 0.5 }); },
    // --- things in the world ---
    clink: v => { const f = rnd(2300, 3800); tone({ f0: f, f1: f * 0.97, dur: 0.07, vol: 0.05 * v }); tone({ f0: f * 1.5, f1: f * 1.45, dur: 0.04, vol: 0.02 * v }); },   // marble on glass/stone
    bounce: v => { tone({ f0: 240, f1: 85, dur: 0.12, vol: 0.14 * v }); burst({ f: 500, type: "lowpass", q: 0.7, dur: 0.07, vol: 0.06 * v }); },   // ball
    tok: v => { tone({ f0: rnd(260, 340), f1: 140, dur: 0.06, type: "square", vol: 0.05 * v }); burst({ f: 1300, q: 1.5, dur: 0.04, vol: 0.07 * v }); },   // wooden block
    boop: v => tone({ f0: 360, f1: 250, dur: 0.11, vol: 0.07 * v, type: "triangle" }),   // balloon bumped
    balloonFree: v => { burst({ f: 3000, type: "highpass", q: 0.7, dur: 0.05, vol: 0.08 * v }); tone({ f0: 500, f1: 1200, dur: 0.28, type: "triangle", vol: 0.07 * v, delay: 0.04 }); },
    squeak: v => { const f = rnd(1000, 1500); tone({ f0: f, f1: f * 1.4, dur: 0.1, vol: 0.03 * v }); tone({ f0: f * 1.4, f1: f * 1.1, dur: 0.1, vol: 0.025 * v, delay: 0.1 }); },   // rubber of a floating balloon
    creak: v => { tone({ f0: rnd(90, 130), f1: rnd(60, 80), dur: 0.16, type: "sawtooth", vol: 0.025 * v }); burst({ f: 700, f1: 300, q: 2, dur: 0.12, vol: 0.03 * v }); },   // rope bridge
    burner: v => { burst({ f: 700, f1: 400, q: 0.5, type: "lowpass", dur: 1.0, vol: 0.06 * v }); burst({ f: 2200, f1: 1200, q: 0.8, dur: 0.7, vol: 0.02 * v, delay: 0.1 }); },   // hot air burner
    snore: v => {   // breathe in (rasp), breathe out (rumble)
      burst({ f: 180, f1: 420, q: 0.8, type: "lowpass", dur: 0.55, vol: 0.05 * v });
      burst({ f: 420, f1: 160, q: 0.8, type: "lowpass", dur: 0.7, vol: 0.07 * v, delay: 0.6 });
      tone({ f0: 62, f1: 48, dur: 0.7, vol: 0.05 * v, type: "sawtooth", delay: 0.6 });
    },
    yawn: v => {   // a long "aaaah-ooooh" with a slight vibrato
      const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      const lfo = ac.createOscillator(), lg = ac.createGain();
      o.type = "sawtooth"; f.type = "lowpass"; f.frequency.value = 700; f.Q.value = 3;
      o.frequency.setValueAtTime(190, t); o.frequency.linearRampToValueAtTime(330, t + 0.45); o.frequency.linearRampToValueAtTime(140, t + 1.4);
      lfo.frequency.value = 6; lg.gain.value = 5; lfo.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1 * v, t + 0.3);
      g.gain.linearRampToValueAtTime(0.1 * v, t + 0.9); g.gain.linearRampToValueAtTime(0.0001, t + 1.45);
      o.connect(f); f.connect(g); g.connect(master);
      o.start(t); lfo.start(t); o.stop(t + 1.5); lfo.stop(t + 1.5);
    },
    beat: v => { tone({ f0: 150, f1: 45, dur: 0.15, vol: 0.3 * v }); },
    hat: v => burst({ f: 7000, type: "highpass", q: 0.7, dur: 0.035, vol: 0.07 * v }),
    respawn: v => { tone({ f0: 300, f1: 950, dur: 0.12, vol: 0.06 * v, type: "triangle" }); tone({ f0: 600, f1: 1400, dur: 0.1, vol: 0.025 * v, delay: 0.05 });
                    vocal({ f0: 480, f1: 760, dur: 0.12, vol: 0.05 * v, fm1: 450, fm2: 2200, delay: 0.1 }); },   // happy "yip!"
    fanfare: v => [[523, 0], [659, 0.13], [784, 0.26], [1047, 0.4], [784, 0.58], [1047, 0.72]].forEach(([f, d]) => tone({ f0: f, f1: f, dur: d > 0.5 ? 0.3 : 0.16, vol: 0.07 * v, type: "triangle", delay: d })),   // goal reached
    megaFanfare: v => { const seq = [[523, 0], [659, 0.14], [784, 0.28], [1047, 0.42], [784, 0.62], [1047, 0.76], [1319, 0.95], [1047, 1.2], [1319, 1.35], [1568, 1.55]];
                        for (const rep of [0, 2.3, 4.6]) seq.forEach(([f, d]) => tone({ f0: f * (rep ? 1.12 : 1), f1: f * (rep ? 1.12 : 1), dur: 0.2, vol: 0.07 * v, type: "triangle", delay: d + rep })); },   // all levels done
    yahoo: v => { vocal({ f0: 300, f1: 460, dur: 0.14, vol: 0.14 * v, fm1: 800, fm2: 1300 });
                  vocal({ f0: 400, f1: 700, dur: 0.22, vol: 0.14 * v, fm1: 450, fm2: 900, delay: 0.14, vib: 12 }); },
    oof: v => vocal({ f0: 170, f1: 85, dur: 0.16, vol: 0.2 * v, fm1: 600, fm2: 1000 }),
    splat: v => { burst({ f: 700, type: "lowpass", q: 0.7, dur: 0.2, vol: 0.15 * v });
                  tone({ f0: 320, f1: 55, dur: 0.18, vol: 0.14 * v });
                  tone({ f0: 160, f1: 420, dur: 0.22, vol: 0.07 * v, type: "triangle", delay: 0.12 });   // little cartoon boing
                  vocal({ f0: 200, f1: 100, dur: 0.18, vol: 0.08 * v, fm1: 600, fm2: 1000, delay: 0.1 }); },
    gasp: v => burst({ f: 500, f1: 2200, q: 1.5, dur: 0.22, vol: 0.09 * v }),
    pling: v => { tone({ f0: 1568, dur: 0.16, vol: 0.07 * v, type: "triangle" }); tone({ f0: 2349, dur: 0.28, vol: 0.05 * v, type: "sine", delay: 0.07 }); },   // an item is back
    tick: v => tone({ f0: 900, f1: 650, dur: 0.035, vol: 0.07 * v, type: "triangle" }),
  };

  function play(name, v = 1) {
    if (muted || !FX[name]) return;
    init();
    if (!ac || ac.state !== "running") return;
    const now = performance.now();
    if (now - (lastPlayed[name] || 0) < 35) return;   // no machine-gun doubles
    lastPlayed[name] = now;
    FX[name](Math.max(0, Math.min(1.5, v)));
  }
  // Trumpet: a brassy note at frequency f (sawtooth + a softer square an octave down, filter opens like a breath, slight vibrato)
  function horn(f) {
    if (muted) return;
    init();
    if (!ac || ac.state !== "running") return;
    const t = ac.currentTime, dur = 0.55;
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain();
    const flt = ac.createBiquadFilter(), g = ac.createGain();
    o1.type = "sawtooth"; o2.type = "square"; o1.frequency.value = f; o2.frequency.value = f / 2;
    lfo.frequency.value = 5.5; lg.gain.value = f * 0.012; lfo.connect(lg); lg.connect(o1.frequency); lg.connect(o2.frequency);
    flt.type = "lowpass"; flt.Q.value = 2; flt.frequency.setValueAtTime(500, t); flt.frequency.exponentialRampToValueAtTime(2600, t + 0.09); flt.frequency.exponentialRampToValueAtTime(1400, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1, t + 0.05); g.gain.setValueAtTime(0.1, t + dur - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const m2 = ac.createGain(); m2.gain.value = 0.35;
    o1.connect(flt); o2.connect(m2); m2.connect(flt); flt.connect(g); g.connect(master);
    for (const o of [o1, o2, lfo]) { o.start(t); o.stop(t + dur + 0.02); }
  }
  // Biplane engine: a continuous putt-putt drone whose pitch, putt rate and wind noise follow the speed.
  // Sound.engine(level) with level 0..1 (idle .. full speed), a negative level switches it off.
  let eng = null;
  function engineStop() {
    if (!eng) return;
    const e = eng, t = ac.currentTime; eng = null;
    e.out.gain.setTargetAtTime(0, t, 0.08);
    setTimeout(() => { try { e.o1.stop(); e.o2.stop(); e.lfo.stop(); e.ns.stop(); } catch (_) {} }, 600);
  }
  function engine(level) {
    if (muted || level < 0 || !ac || ac.state !== "running") return engineStop();
    const t = ac.currentTime, l = Math.max(0, Math.min(1, level));
    if (!eng) {
      const o1 = ac.createOscillator(), o2 = ac.createOscillator(), lfo = ac.createOscillator();
      const flt = ac.createBiquadFilter(), amp = ac.createGain(), lg = ac.createGain(), out = ac.createGain();
      const ns = ac.createBufferSource(), nf = ac.createBiquadFilter(), ng = ac.createGain();
      o1.type = "sawtooth"; o2.type = "square"; flt.type = "lowpass"; flt.frequency.value = 420;
      lfo.type = "sine"; lg.gain.value = 0.5; amp.gain.value = 0.5;   // putt-putt: amplitude wobbles between 0 and 1
      lfo.connect(lg); lg.connect(amp.gain);
      o1.connect(flt); o2.connect(flt); flt.connect(amp); amp.connect(out);
      ns.buffer = noise; ns.loop = true; nf.type = "bandpass"; nf.Q.value = 0.6; nf.frequency.value = 900; ng.gain.value = 0;
      ns.connect(nf); nf.connect(ng); ng.connect(out);
      out.gain.value = 0; out.connect(master);
      o1.start(); o2.start(); lfo.start(); ns.start();
      eng = { o1, o2, lfo, flt, ng, nf, out };
    }
    const f = 48 + 62 * l;                       // engine pitch (Hz)
    eng.o1.frequency.setTargetAtTime(f, t, 0.12); eng.o2.frequency.setTargetAtTime(f * 0.5, t, 0.12);
    eng.lfo.frequency.setTargetAtTime(9 + 20 * l, t, 0.12);   // putt rate
    eng.flt.frequency.setTargetAtTime(300 + 500 * l, t, 0.12);
    eng.ng.gain.setTargetAtTime(0.05 * l * l, t, 0.15);       // wind
    eng.out.gain.setTargetAtTime(0.05 + 0.045 * l, t, 0.1);
  }
  // Rolling / sliding: a soft continuous rumble, level 0..1 (the loudest rolling thing), negative = off.
  let rollN = null;
  function roll(level) {
    if (muted || level <= 0.02 || !ac || ac.state !== "running") {
      if (rollN) { rollN.g.gain.setTargetAtTime(0, ac.currentTime, 0.06); }
      return;
    }
    if (!rollN) {
      const ns = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      ns.buffer = noise; ns.loop = true; f.type = "bandpass"; f.Q.value = 0.9; g.gain.value = 0;
      ns.connect(f); f.connect(g); g.connect(master); ns.start();
      rollN = { f, g };
    }
    const t = ac.currentTime, l = Math.min(1, level);
    rollN.f.frequency.setTargetAtTime(180 + 420 * l, t, 0.08);
    rollN.g.gain.setTargetAtTime(0.012 + 0.05 * l, t, 0.06);
  }
  function toggleMute() {
    if (!muted) engineStop();
    muted = !muted;
    if (muted) screamStop(true);
    localStorage.setItem("beamer-muted", muted ? "1" : "0");
    unlock();
    return muted;
  }
  function status() { return muted ? "muted" : ac && ac.state === "running" ? "on" : "locked"; }

  // Test hook (used by the loudness measurement, not by the game): run on a given (offline) context
  function _test(ctx) {
    ac = ctx; master = ac.createGain(); master.gain.value = 0.6; master.connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    muted = false; voice = null; testMode = true;
    return { fx: FX, screamStart, screamStop, flavour: i => (forceK = i) };
  }
  return { play, horn, scream, engine, roll, unlock, toggleMute, status, _test };
})();
