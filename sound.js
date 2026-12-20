// Wyrd sound: every effect is synthesized live with the Web Audio API. No audio files.
// Browser: <script src="sound.js"> -> global `Sound`. Node: require('./sound') (all methods are safe no-ops
// unless a (fake) AudioContext is put on globalThis, which is looked up lazily).
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.Sound = factory();
})(this, function () {
  'use strict';

  const KEY = 'wyrd.sound';
  const THROTTLE_MS = 40;
  const AMBIENT_FADE = 1.2; // seconds, cross-fade between weather loops

  // ------------------------------------------------------------------ state
  let muted = false;
  let volume = 0.6;
  let ctx = null;       // live AudioContext (created lazily by unlock())
  let bus = null;       // { input, comp, shaper, master }
  let unlockedAt = 0;   // performance time of the last unlock() call (a gesture)
  let wantedAmbient = null;
  let amb = null;       // currently running ambient { name, out, srcs, nodes }
  const lastPlayed = {};
  let loaded = false;

  const g = (typeof globalThis !== 'undefined') ? globalThis : (typeof window !== 'undefined' ? window : {});
  const Ctor = () => g.AudioContext || g.webkitAudioContext || null;
  const nowMs = () => (g.performance && typeof g.performance.now === 'function') ? g.performance.now() : Date.now();
  const clamp01 = (x) => Math.max(0, Math.min(1, x));

  function storage() { try { return g.localStorage || null; } catch (e) { return null; } }
  function load() {
    if (loaded) return;
    loaded = true;
    try {
      const s = storage();
      const raw = s && s.getItem(KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        if (typeof o.muted === 'boolean') muted = o.muted;
        if (typeof o.volume === 'number' && isFinite(o.volume)) volume = clamp01(o.volume);
      }
    } catch (e) { /* blocked or corrupt storage: keep defaults */ }
  }
  function save() {
    try { const s = storage(); if (s) s.setItem(KEY, JSON.stringify({ muted, volume })); } catch (e) { /* ignore */ }
  }

  // Perceptual-ish volume taper; 0.6 -> 0.32.
  const masterGain = (v) => 0.9 * v * v;

  // ------------------------------------------------------------------ bus
  // input -> compressor -> soft clip (tanh) -> master gain -> destination. The soft clipper keeps peaks < 1.
  function buildBus(c, vol) {
    const input = c.createGain();
    const comp = c.createDynamicsCompressor();
    setp(comp.threshold, -20); setp(comp.knee, 14); setp(comp.ratio, 10);
    setp(comp.attack, 0.002); setp(comp.release, 0.14);
    const shaper = c.createWaveShaper();
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * 1.2) / Math.tanh(1.2); }
    shaper.curve = curve;
    try { shaper.oversample = '2x'; } catch (e) { /* older engines */ }
    const master = c.createGain();
    master.gain.value = masterGain(vol);
    input.connect(comp); comp.connect(shaper); shaper.connect(master); master.connect(c.destination);
    return { input, comp, shaper, master };
  }
  function setp(p, v) { try { p.value = v; } catch (e) { /* ignore */ } }

  function ensureCtx() {
    if (ctx) return ctx;
    const C = Ctor();
    if (!C) return null;
    try {
      try { ctx = new C({ latencyHint: 'interactive' }); } catch (e) { ctx = new C(); }
      bus = buildBus(ctx, muted ? 0 : volume);
    } catch (e) { ctx = null; bus = null; }
    return ctx;
  }

  // True when we may schedule sound now. A context that was just unlocked from a gesture may still report
  // "suspended" for a moment while resume() settles; we allow that for ~1 s.
  function ready() {
    const c = ensureCtx();
    if (!c) return false;
    if (c.state === 'running') return true;
    try { if (typeof c.resume === 'function') { const p = c.resume(); if (p && p.catch) p.catch(() => {}); } } catch (e) { /* ignore */ }
    return c.state === 'suspended' && unlockedAt > 0 && nowMs() - unlockedAt < 1000;
  }

  // ------------------------------------------------------------------ noise
  const noiseBufs = new WeakMap();
  function noiseBuffer(c) {
    let b = noiseBufs.get(c);
    if (b) return b;
    const rate = c.sampleRate || 44100;
    b = c.createBuffer(1, Math.floor(rate * 2.5), rate);
    const d = b.getChannelData(0);
    let s = 0x1234567;
    for (let i = 0; i < d.length; i++) { // xorshift white noise, deterministic
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      d[i] = ((s >>> 0) / 4294967295) * 2 - 1;
    }
    noiseBufs.set(c, b);
    return b;
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ------------------------------------------------------------------ voice: one played sound
  const FLOOR = 0.0001;
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  // Gain envelope. Percussive (no `sus`): attack a, exponential decay to silence at t+dur.
  // Sustained (`sus` = level 0..1 relative to g): attack a, optional decay `dec` to sus, hold until t+dur, release `rel`.
  // Returns the time at which the sound is silent.
  function envelope(p, t, dur, o) {
    const gain = o.g === undefined ? 0.3 : o.g;
    const a = Math.max(0.001, Math.min(o.a === undefined ? 0.004 : o.a, dur * 0.8));
    p.setValueAtTime(FLOOR, t);
    p.linearRampToValueAtTime(Math.max(gain, FLOOR), t + a);
    if (o.sus === undefined) {
      p.exponentialRampToValueAtTime(FLOOR, t + Math.max(dur, a + 0.01));
      return t + Math.max(dur, a + 0.01);
    }
    const rel = o.rel === undefined ? 0.1 : o.rel;
    let level = gain;
    if (o.dec) {
      level = Math.max(gain * o.sus, FLOOR);
      p.exponentialRampToValueAtTime(level, t + a + o.dec);
    }
    p.setValueAtTime(level, t + dur);
    p.exponentialRampToValueAtTime(FLOOR, t + dur + rel);
    return t + dur + rel;
  }

  function Voice(E, o) {
    this.E = E; this.c = E.ctx; this.rnd = E.rnd;
    this.pitch = o.pitch > 0 && isFinite(o.pitch) ? Number(o.pitch) : 1;
    this.t = E.t0;
    this.end = E.t0;
    this.tail = 0;
    this.nodes = [];
    this.srcs = [];
    this.out = this.node(this.c.createGain());
    const ov = Number(o.volume);
    this.out.gain.value = (o.volume === undefined || !isFinite(ov) ? 1 : clamp01(ov)) * (E.level === undefined ? 1 : E.level);
    this.out.connect(E.dest);
    this.in = this.node(this.c.createGain()); // everything sources connect to
    this.in.connect(this.out);
  }
  Voice.prototype.node = function (n) { this.nodes.push(n); return n; };
  Voice.prototype.src = function (s, stopAt) {
    this.srcs.push(s);
    if (stopAt > this.end) this.end = stopAt;
    return s;
  };

  // Tone: oscillator with envelope and optional filter / vibrato / glide.
  // o: type f f1(glide target) glide t dur g a sus dec rel detune lp lpPk lpPkT lp1 q vib{rate,depth(cents)} to
  Voice.prototype.tone = function (o) {
    const c = this.c, t = o.t === undefined ? this.t : o.t;
    const osc = c.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f * this.pitch, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1 * this.pitch, t + (o.glide || o.dur));
    if (o.detune) osc.detune.value = o.detune;
    const amp = this.node(c.createGain());
    const silent = envelope(amp.gain, t, o.dur, o);
    let head = osc;
    if (o.lp) {
      const lp = this.node(c.createBiquadFilter());
      lp.type = 'lowpass'; lp.Q.value = o.q || 0.7;
      lp.frequency.setValueAtTime(o.lp, t);
      if (o.lpPk) lp.frequency.exponentialRampToValueAtTime(o.lpPk, t + Math.min(o.lpPkT || o.dur * 0.3, o.dur * 0.7));
      if (o.lp1) lp.frequency.exponentialRampToValueAtTime(o.lp1, t + o.dur);
      osc.connect(lp); head = lp;
    }
    head.connect(amp);
    amp.connect(o.to || this.in);
    const stopAt = silent + 0.03;
    osc.start(t); osc.stop(stopAt);
    this.src(osc, stopAt);
    if (o.vib) {
      const lfo = c.createOscillator(), depth = this.node(c.createGain());
      lfo.frequency.value = o.vib.rate; depth.gain.value = o.vib.depth;
      lfo.connect(depth); depth.connect(osc.detune);
      lfo.start(t); lfo.stop(stopAt);
      this.src(lfo, stopAt);
    }
    return amp;
  };

  // Noise: shared white-noise buffer through a filter. o: type f f1 Q t dur g a sus dec rel hp
  Voice.prototype.noise = function (o) {
    const c = this.c, t = o.t === undefined ? this.t : o.t;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    const room = Math.max(0, src.buffer.duration - o.dur - (o.rel || 0) - 0.1);
    const off = this.rnd() * room;
    const f = this.node(c.createBiquadFilter());
    f.type = o.type || 'bandpass'; f.Q.value = o.Q || 0.8;
    f.frequency.setValueAtTime(o.f * this.pitch, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1 * this.pitch, t + (o.fdur || o.dur));
    const amp = this.node(c.createGain());
    const silent = envelope(amp.gain, t, o.dur, o);
    src.connect(f); f.connect(amp); amp.connect(o.to || this.in);
    const stopAt = silent + 0.03;
    src.start(t, off); src.stop(stopAt);
    this.src(src, stopAt);
    return amp;
  };

  // Noise with many tiny bursts (rain drops, fire crackle). One source, gain automation per burst.
  // o: t dur type f Q fvar(0..1 random freq spread) g density(bursts per s, may be fn of progress) decay swell(fn progress->0..1)
  Voice.prototype.crackle = function (o) {
    const c = this.c, t = o.t === undefined ? this.t : o.t;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    const off = this.rnd() * Math.max(0, src.buffer.duration - o.dur - 0.1);
    const f = this.node(c.createBiquadFilter());
    f.type = o.type || 'bandpass'; f.Q.value = o.Q || 0.8;
    f.frequency.setValueAtTime(o.f * this.pitch, t);
    const amp = this.node(c.createGain());
    amp.gain.setValueAtTime(FLOOR, t);
    let at = t + 0.002;
    const endT = t + o.dur;
    while (at < endT) {
      const prog = (at - t) / o.dur;
      const dens = typeof o.density === 'function' ? o.density(prog) : o.density;
      const swell = o.swell ? o.swell(prog) : 1;
      const dec = o.decay * (0.6 + this.rnd() * 0.8);
      const peak = Math.max(FLOOR * 2, o.g * swell * (0.25 + this.rnd() * 0.75));
      f.frequency.setValueAtTime(o.f * this.pitch * (1 + (this.rnd() * 2 - 1) * (o.fvar || 0)), at);
      amp.gain.setValueAtTime(FLOOR, at);
      amp.gain.linearRampToValueAtTime(peak, at + 0.0015);
      amp.gain.exponentialRampToValueAtTime(FLOOR, at + dec);
      at += dec + (0.4 + this.rnd() * 1.2) / Math.max(1, dens);
    }
    src.connect(f); f.connect(amp); amp.connect(o.to || this.in);
    const stopAt = at + 0.05;
    src.start(t, off); src.stop(stopAt);
    this.src(src, stopAt);
    return amp;
  };

  // Echo: feedback delay mixed back into the voice output.
  Voice.prototype.echo = function (o) {
    const c = this.c;
    const d = this.node(c.createDelay(1));
    d.delayTime.value = o.time;
    const fb = this.node(c.createGain()); fb.gain.value = Math.min(o.fb, 0.7);
    const lp = this.node(c.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = o.lp || 3000;
    const wet = this.node(c.createGain()); wet.gain.value = o.wet;
    this.in.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet); wet.connect(this.out);
    this.tail = Math.max(this.tail, Math.min(o.time * Math.log(0.01) / Math.log(Math.min(o.fb, 0.7)), 1.6));
  };

  // Cheap fake reverb: three parallel damped feedback delays (comb filters) of unrelated lengths.
  Voice.prototype.verb = function (o) {
    const c = this.c, size = o.size || 1, wet = this.node(c.createGain());
    wet.gain.value = o.wet;
    wet.connect(this.out);
    const times = [0.0297, 0.0371, 0.0437, 0.0531];
    for (const tm of times) {
      const d = this.node(c.createDelay(1)); d.delayTime.value = tm * size;
      const lp = this.node(c.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = o.lp || 2600;
      const fb = this.node(c.createGain()); fb.gain.value = o.fb || 0.62;
      this.in.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet);
    }
    const fbv = o.fb || 0.62;
    this.tail = Math.max(this.tail, Math.min(times[3] * size * Math.log(0.01) / Math.log(fbv), 1.4));
  };

  // Close out the voice: a silent keeper oscillator outlives every source and echo tail and, when it ends,
  // disconnects the whole graph so nothing leaks.
  Voice.prototype.finish = function () {
    const c = this.c;
    const keep = c.createOscillator();
    const z = this.node(c.createGain());
    z.gain.value = 0;
    keep.connect(z); z.connect(this.out);
    const stopAt = this.end + this.tail + 0.05;
    keep.start(this.t); keep.stop(stopAt);
    this.srcs.push(keep);
    const nodes = this.nodes, srcs = this.srcs;
    keep.onended = function () {
      for (const s of srcs) { try { s.disconnect(); } catch (e) { /* ignore */ } }
      for (const n of nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } }
    };
    this.endAll = stopAt;
    return stopAt - this.t;
  };

  // ------------------------------------------------------------------ building blocks
  function bell(v, f, t, gain, dec) {
    v.tone({ f, t, dur: dec, g: gain, a: 0.003 });
    if (f * 2.76 < 14000) v.tone({ f: f * 2.76, t, dur: dec * 0.4, g: gain * 0.28, a: 0.002 });
    if (f * 5.4 < 14000) v.tone({ f: f * 5.4, t, dur: dec * 0.18, g: gain * 0.1, a: 0.002 });
  }
  function chime(v, f, t, gain, dec) { // softer, pure
    v.tone({ f, t, dur: dec, g: gain, a: 0.014 });
    v.tone({ f: f * 2, t, dur: dec * 0.5, g: gain * 0.22, a: 0.02 });
  }
  function brass(v, f, t, dur, gain, o) {
    o = o || {};
    const lp0 = o.lp0 || 450, pk = o.pk || 2300, end = o.end || 1200;
    for (const d of [-8, 8]) {
      v.tone({ type: 'sawtooth', f, t, dur, g: gain * 0.5, a: o.a || 0.06, sus: 1, rel: o.rel || 0.14, detune: d,
        lp: lp0, lpPk: pk, lpPkT: o.pkT || 0.16, lp1: end, q: 1.4, vib: { rate: 5.4, depth: 7 } });
    }
    v.tone({ type: 'triangle', f: f / 2, t, dur, g: gain * 0.35, a: o.a || 0.06, sus: 1, rel: o.rel || 0.14 });
  }
  function timp(v, t, f, gain) {
    v.tone({ f: f * 1.7, f1: f, glide: 0.06, t, dur: 0.55, g: gain, a: 0.002 });
    v.tone({ f: f * 2.3, f1: f * 1.6, glide: 0.1, t, dur: 0.2, g: gain * 0.3, a: 0.002 });
    v.noise({ t, dur: 0.05, type: 'lowpass', f: 700, g: gain * 0.5, a: 0.001 });
  }
  function pad(v, f, t, dur, gain, o) { // soft sustained triangle+sine with a lowpass
    o = o || {};
    v.tone({ type: 'triangle', f, t, dur, g: gain, a: o.a || 0.08, sus: 1, rel: o.rel || 0.3, lp: o.lp || 1100, detune: o.detune || 0 });
    v.tone({ type: 'sine', f: f * 2, t, dur, g: gain * 0.3, a: o.a || 0.08, sus: 1, rel: o.rel || 0.3 });
  }

  // ------------------------------------------------------------------ the sounds
  // Each takes (voice, T) where T is the start time. Levels are tuned empirically (see LEVEL below).
  const SOUNDS = {};

  SOUNDS.click = (v, T) => {
    v.tone({ f: 1500, f1: 820, glide: 0.04, t: T, dur: 0.05, g: 0.5, a: 0.001 });
    v.noise({ t: T, dur: 0.02, type: 'highpass', f: 3500, g: 0.18, a: 0.001 });
  };

  SOUNDS.deal = (v, T) => { // card flicked across felt
    v.noise({ t: T, dur: 0.11, type: 'bandpass', f: 1700, f1: 5200, Q: 1.1, g: 0.55, a: 0.012 });
    v.tone({ f: 540, f1: 300, glide: 0.05, t: T + 0.07, dur: 0.07, g: 0.22, a: 0.003 });
  };

  SOUNDS['play-unit'] = (v, T) => { // soft thud + wooden tok
    v.tone({ f: 210, f1: 80, glide: 0.12, t: T, dur: 0.18, g: 0.75, a: 0.002 });
    v.noise({ t: T, dur: 0.05, type: 'lowpass', f: 900, g: 0.5, a: 0.001 });
    v.tone({ type: 'triangle', f: 430, f1: 350, glide: 0.08, t: T, dur: 0.09, g: 0.2, a: 0.002 });
  };

  SOUNDS['play-hero'] = (v, T) => { // thud + rising bell shimmer
    v.verb({ wet: 0.3, size: 1.2, fb: 0.6 });
    v.tone({ f: 170, f1: 70, glide: 0.14, t: T, dur: 0.22, g: 0.55, a: 0.002 });
    v.noise({ t: T, dur: 0.05, type: 'lowpass', f: 900, g: 0.4, a: 0.001 });
    [79, 83, 86, 91].forEach((m, i) => bell(v, hz(m), T + 0.05 + i * 0.07, 0.24 - i * 0.02, 0.9));
    v.noise({ t: T + 0.05, dur: 0.6, type: 'bandpass', f: 3500, f1: 9000, Q: 2, g: 0.07, a: 0.2 });
    pad(v, hz(67), T + 0.02, 0.5, 0.1, { a: 0.12, rel: 0.4 });
  };

  SOUNDS['play-siege'] = (v, T) => { // heavy thud, creak and rumble
    v.tone({ f: 120, f1: 36, glide: 0.35, t: T, dur: 0.62, g: 0.85, a: 0.003 });
    v.tone({ type: 'triangle', f: 58, f1: 40, glide: 0.4, t: T, dur: 0.5, g: 0.35, a: 0.004 });
    v.noise({ t: T, dur: 0.38, type: 'lowpass', f: 600, f1: 110, Q: 0.7, g: 0.6, a: 0.002 });
    v.noise({ t: T + 0.01, dur: 0.04, type: 'bandpass', f: 1300, Q: 3, g: 0.28, a: 0.001 });
    v.noise({ t: T + 0.12, dur: 0.22, type: 'bandpass', f: 220, f1: 120, Q: 5, g: 0.2, a: 0.04 }); // rumbling timbers
  };

  SOUNDS.spy = (v, T) => { // sneaky staccato chromatic descent + whisper
    v.echo({ time: 0.09, fb: 0.28, wet: 0.2, lp: 2200 });
    [76, 75, 74, 73, 72, 69].forEach((m, i) => {
      v.tone({ type: 'triangle', f: hz(m), t: T + i * 0.075, dur: i === 5 ? 0.3 : 0.1, g: 0.42, a: 0.004, lp: 1800 });
    });
    v.noise({ t: T, dur: 0.5, type: 'bandpass', f: 3600, f1: 1100, Q: 1.8, g: 0.09, a: 0.08 });
  };

  SOUNDS.medic = (v, T) => { // soft rising chime
    v.verb({ wet: 0.35, size: 1.2, fb: 0.62 });
    [72, 76, 79, 84].forEach((m, i) => chime(v, hz(m), T + i * 0.095, 0.3, 0.7));
    pad(v, hz(60), T, 0.55, 0.08, { a: 0.15, rel: 0.4 });
  };

  SOUNDS.horn = (v, T) => { // war horn: two overlapping fifths, scooped in
    v.echo({ time: 0.15, fb: 0.28, wet: 0.2, lp: 1800 });
    brass(v, hz(46), T, 0.55, 0.62, { a: 0.09, rel: 0.15, pk: 1900 });
    brass(v, hz(53), T + 0.36, 0.5, 0.62, { a: 0.07, rel: 0.25, pk: 2300, end: 1000 });
    v.noise({ t: T, dur: 0.2, type: 'bandpass', f: 600, f1: 1800, Q: 1, g: 0.1, a: 0.06 }); // breath
  };

  SOUNDS.frost = (v, T) => { // glassy sweep + scattered icy pings
    v.verb({ wet: 0.3, size: 1, fb: 0.6, lp: 6000 });
    v.noise({ t: T, dur: 0.75, type: 'bandpass', f: 2500, f1: 9000, Q: 3, g: 0.2, a: 0.12 });
    v.tone({ f: 1600, f1: 5200, glide: 0.5, t: T, dur: 0.6, g: 0.1, a: 0.1 });
    const pings = [3136, 3951, 2637, 4699, 3520, 5274];
    pings.forEach((f, i) => bell(v, f, T + 0.04 + i * 0.085, 0.14, 0.45));
  };

  SOUNDS.fog = (v, T) => { // hollow, breathy swell
    v.echo({ time: 0.17, fb: 0.28, wet: 0.25, lp: 900 });
    pad(v, hz(50), T, 0.55, 0.32, { a: 0.3, rel: 0.35, lp: 520 });
    pad(v, hz(57) * 1.004, T + 0.04, 0.53, 0.26, { a: 0.3, rel: 0.35, lp: 520 });
    v.noise({ t: T, dur: 0.7, type: 'bandpass', f: 320, f1: 220, Q: 5, g: 0.5, a: 0.3, sus: 0.7, rel: 0.3 });
  };

  SOUNDS.rain = (v, T) => { // pattering drops
    v.crackle({ t: T, dur: 1.0, type: 'bandpass', f: 4200, Q: 0.9, fvar: 0.45, g: 0.5, density: 55, decay: 0.014,
      swell: (p) => Math.min(1, p * 4) * Math.min(1, (1 - p) * 4) });
    v.noise({ t: T, dur: 1.0, type: 'highpass', f: 1800, Q: 0.5, g: 0.16, a: 0.25, sus: 0.8, rel: 0.4 });
    v.noise({ t: T, dur: 1.0, type: 'lowpass', f: 900, Q: 0.5, g: 0.1, a: 0.25, sus: 0.8, rel: 0.4 });
  };

  SOUNDS.clear = (v, T) => { // bright airy upward sweep with a sparkle
    v.verb({ wet: 0.3, size: 1.1, fb: 0.6, lp: 5500 });
    v.noise({ t: T, dur: 0.7, type: 'bandpass', f: 700, f1: 6500, Q: 1.4, g: 0.38, a: 0.18 });
    v.tone({ f: 660, f1: 1320, glide: 0.45, t: T, dur: 0.55, g: 0.14, a: 0.12 });
    [88, 91, 95].forEach((m, i) => bell(v, hz(m), T + 0.38 + i * 0.07, 0.14, 0.5));
  };

  SOUNDS.wildfire = (v, T) => { // roar + crackle + low boom
    v.tone({ type: 'sawtooth', f: 62, f1: 38, glide: 1.0, t: T, dur: 1.2, g: 0.28, a: 0.05, lp: 220 });
    v.tone({ f: 90, f1: 34, glide: 0.4, t: T, dur: 0.6, g: 0.7, a: 0.003 });
    v.noise({ t: T, dur: 1.15, type: 'lowpass', f: 1400, f1: 350, Q: 0.8, g: 0.65, a: 0.07 });
    v.noise({ t: T, dur: 0.35, type: 'bandpass', f: 300, f1: 2200, Q: 1.2, g: 0.4, a: 0.1 }); // whoosh
    v.crackle({ t: T + 0.05, dur: 1.1, type: 'highpass', f: 2600, Q: 0.9, fvar: 0.5, g: 0.55,
      density: (p) => 55 - 40 * p, decay: 0.012 });
  };

  SOUNDS.pass = (v, T) => { // soft falling sigh
    v.tone({ type: 'triangle', f: hz(67), f1: hz(62), glide: 0.3, t: T, dur: 0.34, g: 0.4, a: 0.02, lp: 1400 });
    v.noise({ t: T, dur: 0.3, type: 'bandpass', f: 1800, f1: 700, Q: 0.8, g: 0.07, a: 0.06 });
  };

  SOUNDS.error = (v, T) => { // dull double bonk, not buzzy
    [0, 0.1].forEach((d, i) => {
      v.tone({ type: 'triangle', f: 175 - i * 22, f1: 140 - i * 20, glide: 0.08, t: T + d, dur: 0.1, g: 0.55, a: 0.003, lp: 800 });
    });
  };

  SOUNDS.turn = (v, T) => { // gentle two-note ping
    v.verb({ wet: 0.22, size: 0.9, fb: 0.55, lp: 4000 });
    bell(v, hz(84), T, 0.3, 0.55);
    bell(v, hz(91), T + 0.11, 0.26, 0.6);
  };

  SOUNDS['round-win'] = (v, T) => { // short-short-long major
    v.echo({ time: 0.14, fb: 0.3, wet: 0.2, lp: 2500 });
    brass(v, hz(60), T, 0.13, 0.4, { a: 0.02, rel: 0.05, pk: 1700 });
    brass(v, hz(64), T + 0.14, 0.13, 0.4, { a: 0.02, rel: 0.05, pk: 1700 });
    [67, 72, 76].forEach((m) => brass(v, hz(m), T + 0.28, 0.55, 0.32, { a: 0.03, rel: 0.3, pk: 2000 }));
    timp(v, T, 90, 0.4);
    [88, 91, 95].forEach((m, i) => bell(v, hz(m), T + 0.3 + i * 0.07, 0.1, 0.6));
  };

  SOUNDS['round-lose'] = (v, T) => { // falling minor, slow
    v.echo({ time: 0.17, fb: 0.28, wet: 0.22, lp: 1600 });
    [69, 65, 62].forEach((m, i) => {
      const d = i * 0.2, last = i === 2;
      pad(v, hz(m), T + d, last ? 0.45 : 0.24, 0.36, { a: 0.03, rel: last ? 0.35 : 0.1, lp: 1000 });
    });
    [50, 53, 57].forEach((m) => pad(v, hz(m), T + 0.4, 0.4, 0.16, { a: 0.05, rel: 0.3, lp: 600 }));
    v.tone({ f: 80, f1: 46, glide: 0.3, t: T + 0.4, dur: 0.45, g: 0.35, a: 0.004 });
  };

  SOUNDS['round-draw'] = (v, T) => { // two level notes, open fifth
    v.echo({ time: 0.14, fb: 0.25, wet: 0.18, lp: 2000 });
    [0, 0.2].forEach((d) => pad(v, hz(67), T + d, 0.15, 0.32, { a: 0.012, rel: 0.1, lp: 1500 }));
    pad(v, hz(62), T + 0.4, 0.35, 0.28, { a: 0.03, rel: 0.3, lp: 1300 });
    pad(v, hz(69), T + 0.4, 0.35, 0.24, { a: 0.03, rel: 0.3, lp: 1300 });
  };

  SOUNDS.victory = (v, T) => { // triumphant fanfare, ~2.8 s
    v.verb({ wet: 0.25, size: 1.0, fb: 0.56, lp: 3000 });
    timp(v, T, 82, 0.5);
    const q = 0.17; // triplet-ish pulse
    brass(v, hz(60), T + 0.02, 0.15, 0.42, { a: 0.02, rel: 0.05, pk: 1800 });
    brass(v, hz(64), T + 0.02 + q, 0.15, 0.42, { a: 0.02, rel: 0.05, pk: 1800 });
    brass(v, hz(67), T + 0.02 + q * 2, 0.15, 0.42, { a: 0.02, rel: 0.05, pk: 1800 });
    brass(v, hz(72), T + 0.02 + q * 3, 0.6, 0.45, { a: 0.03, rel: 0.12, pk: 2200 });
    const T2 = T + 1.1;
    brass(v, hz(67), T2, 0.22, 0.4, { a: 0.02, rel: 0.05, pk: 2000 });
    brass(v, hz(71), T2 + 0.24, 0.22, 0.4, { a: 0.02, rel: 0.05, pk: 2000 });
    [48, 60, 64, 67, 72, 76].forEach((m) => brass(v, hz(m), T2 + 0.5, 0.95, 0.3, { a: 0.05, rel: 0.5, pk: 2400, end: 1500 }));
    timp(v, T2 + 0.5, 82, 0.5);
    [84, 88, 91, 96, 100].forEach((m, i) => bell(v, hz(m), T2 + 0.7 + i * 0.08, 0.14, 0.75));
  };

  SOUNDS.defeat = (v, T) => { // somber: slow minor descent over a low drone, ~2.6 s
    v.verb({ wet: 0.3, size: 1.2, fb: 0.58, lp: 1800 });
    pad(v, hz(38), T, 1.7, 0.42, { a: 0.3, rel: 0.7, lp: 400 }); // D2 drone
    [62, 60, 58, 57].forEach((m, i) => {
      const last = i === 3;
      pad(v, hz(m), T + 0.1 + i * 0.42, last ? 0.9 : 0.46, 0.3, { a: 0.1, rel: last ? 0.7 : 0.2, lp: 900 });
    });
    [50, 53].forEach((m) => pad(v, hz(m), T + 1.36, 0.6, 0.14, { a: 0.2, rel: 0.5, lp: 500 }));
    timp(v, T + 0.1, 62, 0.4);
    timp(v, T + 1.36, 55, 0.35);
  };

  // Per-name loudness trim (post-tuning), so every effect lands at a similar perceived level.
  const LEVEL = {
    click: 1.7, deal: 1.5, 'play-unit': 1.5, 'play-hero': 1, 'play-siege': 1.3, spy: 1, medic: 1, horn: 1, frost: 1,
    fog: 1, rain: 1, clear: 1, wildfire: 1, pass: 1.6, error: 0.9, turn: 1, 'round-win': 1, 'round-lose': 1,
    'round-draw': 1, victory: 1, defeat: 1,
  };
  const NAMES = Object.keys(SOUNDS);

  // Synthesize `name` into whatever context/destination `E` describes. Returns total length in seconds.
  function synth(E, name, o) {
    const fn = SOUNDS[name];
    E.level = LEVEL[name];
    const v = new Voice(E, o || {});
    fn(v, E.t0);
    return v.finish();
  }

  // ------------------------------------------------------------------ ambient loops
  const AMBIENTS = {};

  // Looping noise source -> returns the source node (registered in `a`).
  function loopNoise(a, c, rnd) {
    const s = c.createBufferSource();
    s.buffer = noiseBuffer(c);
    s.loop = true;
    a.srcs.push(s);
    s.start(c.currentTime, rnd() * 1.5);
    return s;
  }
  function an(a, n) { a.nodes.push(n); return n; }
  function lfo(a, c, rate, depth, param) {
    const o = c.createOscillator(), d = an(a, c.createGain());
    o.frequency.value = rate; d.gain.value = depth;
    o.connect(d); d.connect(param);
    o.start(c.currentTime);
    a.srcs.push(o);
  }

  AMBIENTS.frost = (a, c, rnd) => { // wind: two slowly sweeping band-passed noise layers
    const n1 = loopNoise(a, c, rnd), f1 = an(a, c.createBiquadFilter()), g1 = an(a, c.createGain());
    f1.type = 'bandpass'; f1.frequency.value = 520; f1.Q.value = 0.9; g1.gain.value = 0.7;
    n1.connect(f1); f1.connect(g1); g1.connect(a.out);
    lfo(a, c, 0.11, 260, f1.frequency); lfo(a, c, 0.07, 0.3, g1.gain);
    const n2 = loopNoise(a, c, rnd), f2 = an(a, c.createBiquadFilter()), g2 = an(a, c.createGain());
    f2.type = 'bandpass'; f2.frequency.value = 1500; f2.Q.value = 3; g2.gain.value = 0.16;
    n2.connect(f2); f2.connect(g2); g2.connect(a.out);
    lfo(a, c, 0.09, 450, f2.frequency); lfo(a, c, 0.05, 0.1, g2.gain);
    return 0.2;
  };

  AMBIENTS.fog = (a, c, rnd) => { // hollow drone with slow tremolo and breath
    const lp = an(a, c.createBiquadFilter()), body = an(a, c.createGain());
    lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 1.2; body.gain.value = 0.6;
    [[82.41, 'triangle', 0], [123.47, 'sine', 3], [164.81, 'triangle', -4], [41.2, 'sine', 0]].forEach(([f, type, det]) => {
      const o = c.createOscillator(), og = an(a, c.createGain());
      o.type = type; o.frequency.value = f; o.detune.value = det; og.gain.value = f < 50 ? 0.8 : 0.45;
      o.connect(og); og.connect(lp); o.start(c.currentTime); a.srcs.push(o);
    });
    lp.connect(body); body.connect(a.out);
    lfo(a, c, 0.15, 0.22, body.gain);
    const n = loopNoise(a, c, rnd), bp = an(a, c.createBiquadFilter()), ng = an(a, c.createGain());
    bp.type = 'bandpass'; bp.frequency.value = 270; bp.Q.value = 6; ng.gain.value = 0.7;
    n.connect(bp); bp.connect(ng); ng.connect(a.out);
    lfo(a, c, 0.05, 0.4, ng.gain);
    return 0.05;
  };

  AMBIENTS.rain = (a, c, rnd) => { // steady wash + brighter hiss
    const n1 = loopNoise(a, c, rnd), hp = an(a, c.createBiquadFilter()), lp = an(a, c.createBiquadFilter());
    hp.type = 'highpass'; hp.frequency.value = 650; lp.type = 'lowpass'; lp.frequency.value = 6500;
    n1.connect(hp); hp.connect(lp); lp.connect(a.out);
    const n2 = loopNoise(a, c, rnd), bp = an(a, c.createBiquadFilter()), g2 = an(a, c.createGain());
    bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 0.6; g2.gain.value = 0.5;
    n2.connect(bp); bp.connect(g2); g2.connect(a.out);
    lfo(a, c, 0.17, 0.12, g2.gain);
    return 0.06;
  };

  function buildAmbient(name, c, dest, rnd, level) {
    const a = { name, srcs: [], nodes: [], c };
    a.out = an(a, c.createGain());
    a.out.gain.setValueAtTime(FLOOR, c.currentTime);
    a.out.connect(dest);
    a.level = AMBIENTS[name](a, c, rnd) * (level === undefined ? 1 : level);
    return a;
  }
  function fadeIn(a, c, secs) {
    const T = c.currentTime;
    a.out.gain.cancelScheduledValues(T);
    a.out.gain.setValueAtTime(FLOOR, T);
    a.out.gain.linearRampToValueAtTime(a.level, T + secs);
  }
  function fadeOutAndStop(a, secs) {
    const c = a.c, T = c.currentTime;
    let cur = FLOOR;
    try { cur = Math.max(a.out.gain.value, FLOOR); } catch (e) { /* ignore */ }
    try {
      a.out.gain.cancelScheduledValues(T);
      a.out.gain.setValueAtTime(cur, T);
      a.out.gain.linearRampToValueAtTime(FLOOR, T + secs);
    } catch (e) { /* ignore */ }
    let left = a.srcs.length;
    const done = () => {
      if (--left > 0) return;
      for (const n of a.nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } }
    };
    for (const s of a.srcs) {
      s.onended = () => { try { s.disconnect(); } catch (e) { /* ignore */ } done(); };
      try { s.stop(T + secs + 0.05); } catch (e) { done(); }
    }
  }

  function applyAmbient() {
    if (!ctx || !bus) return;
    const want = (!muted && ready()) ? wantedAmbient : null;
    if (amb && (!want || amb.name !== want)) {
      fadeOutAndStop(amb, muted || !want ? 0.35 : AMBIENT_FADE);
      amb = null;
    }
    if (want && !amb) {
      try {
        amb = buildAmbient(want, ctx, bus.input, Math.random);
        fadeIn(amb, ctx, AMBIENT_FADE);
      } catch (e) { amb = null; }
    }
  }

  // ------------------------------------------------------------------ public API
  function supported() { return !!Ctor(); }

  function unlock() {
    load();
    const c = ensureCtx();
    if (!c) return false;
    unlockedAt = nowMs();
    try {
      if (c.state !== 'running' && typeof c.resume === 'function') {
        const p = c.resume();
        if (p && typeof p.then === 'function') p.then(applyAmbient, () => {});
      }
    } catch (e) { /* ignore */ }
    applyAmbient();
    return c.state === 'running' || c.state === 'suspended';
  }

  // Returns true if the sound was scheduled.
  function play(name, opts) {
    try {
      load();
      if (muted) return false;
      if (!SOUNDS[name]) return false;
      if (!ready()) return false;
      const t = nowMs();
      if (lastPlayed[name] !== undefined && t - lastPlayed[name] < THROTTLE_MS) return false;
      lastPlayed[name] = t;
      const E = { ctx, dest: bus.input, t0: ctx.currentTime + 0.005, rnd: Math.random };
      synth(E, name, opts);
      return true;
    } catch (e) { return false; }
  }

  function ambient(name) {
    try {
      load();
      if (name != null && !AMBIENTS[name]) return false;
      wantedAmbient = name == null ? null : name;
      if (!ctx) return true; // starts on unlock()
      applyAmbient();
      return true;
    } catch (e) { return false; }
  }

  function setMuted(m) {
    load();
    muted = !!m;
    save();
    try {
      if (bus && ctx) {
        const p = bus.master.gain, T = ctx.currentTime;
        p.cancelScheduledValues(T);
        p.setTargetAtTime(muted ? 0 : masterGain(volume), T, 0.02);
      }
      applyAmbient();
    } catch (e) { /* ignore */ }
    return muted;
  }
  function isMuted() { load(); return muted; }

  function setVolume(v) {
    load();
    v = Number(v);
    if (!isFinite(v)) return volume;
    volume = clamp01(v);
    save();
    try {
      if (bus && ctx && !muted) {
        const p = bus.master.gain, T = ctx.currentTime;
        p.cancelScheduledValues(T);
        p.setTargetAtTime(masterGain(volume), T, 0.02);
      }
    } catch (e) { /* ignore */ }
    return volume;
  }
  function getVolume() { load(); return volume; }

  // First user gesture anywhere unlocks audio automatically (browsers only).
  (function autoUnlock() {
    const d = typeof document !== 'undefined' ? document : null;
    if (!d || typeof d.addEventListener !== 'function') return;
    const evs = ['pointerdown', 'touchend', 'mousedown', 'keydown'];
    const handler = function () {
      try { unlock(); } catch (e) { /* ignore */ }
      if (ctx && ctx.state === 'running') evs.forEach((e) => d.removeEventListener(e, handler, true));
    };
    evs.forEach((e) => d.addEventListener(e, handler, true));
  })();

  return {
    play, ambient, setMuted, isMuted, setVolume, getVolume, unlock, supported,
    names: () => NAMES.slice(),
    ambients: () => Object.keys(AMBIENTS),
    // ---- test / QA hooks (not part of the game API) ----
    _render(name, c, o) { // synth into an (Offline)AudioContext through the real master bus; returns seconds of sound
      o = o || {};
      const b = o.bus || buildBus(c, o.volume === undefined ? volume : o.volume);
      return synth({ ctx: c, dest: b.input, t0: o.t0 === undefined ? 0.01 : o.t0, rnd: mulberry(o.seed || 7) }, name, o);
    },
    _bus(c, vol) { return buildBus(c, vol); },
    _renderAmbient(name, c, o) { // start an ambient at t=0 in `c` with a fade-in; caller stops via c length
      o = o || {};
      const b = buildBus(c, o.volume === undefined ? volume : o.volume);
      const a = buildAmbient(name, c, b.input, mulberry(o.seed || 7));
      fadeIn(a, c, AMBIENT_FADE);
      return a;
    },
  };
});
