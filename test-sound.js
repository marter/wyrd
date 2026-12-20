// node test-sound.js -- tests the Sound module without a browser: first as a no-op, then against a fake AudioContext.
const assert = require('assert');
let passed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('FAIL  ' + name + '\n      ' + (e && e.stack || e)); process.exitCode = 1; }
}
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

const NAMES = ['click', 'deal', 'play-unit', 'play-hero', 'play-siege', 'spy', 'medic', 'horn', 'frost', 'fog', 'rain',
  'clear', 'wildfire', 'pass', 'error', 'turn', 'round-win', 'round-lose', 'round-draw', 'victory', 'defeat'];

// ---------------------------------------------------------------- 1. plain Node: everything is a harmless no-op
const Sound = require('./sound');
console.log('no-op in Node (no AudioContext)');
t('API surface', () => {
  for (const k of ['play', 'ambient', 'setMuted', 'isMuted', 'setVolume', 'getVolume', 'unlock', 'supported'])
    assert.strictEqual(typeof Sound[k], 'function', k);
});
t('supported() is false, unlock() false, play() false, nothing throws', () => {
  assert.strictEqual(Sound.supported(), false);
  assert.strictEqual(Sound.unlock(), false);
  for (const n of NAMES) assert.strictEqual(Sound.play(n), false);
  Sound.play('nope'); Sound.play(); Sound.play(null); Sound.play(42, {});
  Sound.ambient('rain'); Sound.ambient(null); Sound.ambient('bogus');
});
t('defaults: not muted, volume 0.6', () => {
  assert.strictEqual(Sound.isMuted(), false);
  assert.strictEqual(Sound.getVolume(), 0.6);
});
t('mute / volume getters and clamping', () => {
  Sound.setMuted(true); assert.strictEqual(Sound.isMuted(), true);
  Sound.setMuted(false); assert.strictEqual(Sound.isMuted(), false);
  Sound.setVolume(0.25); assert.strictEqual(Sound.getVolume(), 0.25);
  Sound.setVolume(7); assert.strictEqual(Sound.getVolume(), 1);
  Sound.setVolume(-3); assert.strictEqual(Sound.getVolume(), 0);
  Sound.setVolume('abc'); assert.strictEqual(Sound.getVolume(), 0);
  Sound.setVolume(0.6);
});
t('exports the full name list', () => {
  const have = Sound.names();
  for (const n of NAMES) assert.ok(have.includes(n), 'missing ' + n);
  assert.deepStrictEqual(Sound.ambients().sort(), ['fog', 'frost', 'rain']);
});

// ---------------------------------------------------------------- 2. fake AudioContext
class FParam {
  constructor(owner, name, value) { this.owner = owner; this.name = name; this._v = value || 0; this.events = []; }
  get value() { return this._v; }
  set value(v) { assert.ok(Number.isFinite(v), 'param value finite: ' + this.name); this._v = v; }
  _ev(type, v, time) {
    assert.ok(Number.isFinite(v), `${type} value must be finite (${this.owner.kind}.${this.name}=${v})`);
    assert.ok(Number.isFinite(time) && time >= 0, `${type} time must be finite >= 0 (${time})`);
    const prev = this.events[this.events.length - 1];
    if (prev) assert.ok(time >= prev.time - 1e-9, `${this.owner.kind}.${this.name} events out of order: ${type}@${time} after ${prev.type}@${prev.time}`);
    this.events.push({ type, v, time });
  }
  setValueAtTime(v, t) { this._ev('set', v, t); this._v = v; return this; }
  linearRampToValueAtTime(v, t) { this._ev('lin', v, t); return this; }
  exponentialRampToValueAtTime(v, t) { assert.ok(v > 0, 'exponential ramp target must be > 0 (' + v + ')'); this._ev('exp', v, t); return this; }
  setTargetAtTime(v, t) { this._ev('target', v, t); return this; }
  cancelScheduledValues(t) { this.events = this.events.filter((e) => e.time < t); return this; }
}
function makeFake() {
  const all = [];
  class FNode {
    constructor(kind, params) {
      this.kind = kind; this.out = []; this.disconnected = false; this.disconnectCalls = 0;
      for (const [k, v] of Object.entries(params || {})) this[k] = new FParam(this, k, v);
      all.push(this);
    }
    connect(dest) { assert.ok(dest instanceof FNode || dest instanceof FParam, 'connect target'); this.out.push(dest); return dest; }
    disconnect() { this.disconnected = true; this.disconnectCalls++; }
  }
  class FSource extends FNode {
    constructor(kind, params) { super(kind, params); this.starts = []; this.stops = []; this.isSource = true; }
    start(t, off) { assert.ok(Number.isFinite(t) && t >= 0, 'start time'); this.starts.push({ t, off }); }
    stop(t) { assert.ok(Number.isFinite(t), 'stop time'); this.stops.push(t); }
  }
  class FakeAudioContext {
    constructor() { this.currentTime = 1; this.sampleRate = 44100; this.state = 'running'; this.destination = new FNode('destination'); this.resumed = 0; }
    resume() { this.resumed++; this.state = 'running'; return Promise.resolve(); }
    createGain() { return new FNode('gain', { gain: 1 }); }
    createOscillator() { const o = new FSource('osc', { frequency: 440, detune: 0 }); o.type = 'sine'; return o; }
    createBufferSource() { const s = new FSource('buffersource', { playbackRate: 1 }); s.loop = false; s.buffer = null; return s; }
    createBiquadFilter() { const f = new FNode('biquad', { frequency: 350, Q: 1, gain: 0 }); f.type = 'lowpass'; return f; }
    createDelay(max) { assert.ok(max > 0); return new FNode('delay', { delayTime: 0 }); }
    createDynamicsCompressor() { return new FNode('compressor', { threshold: 0, knee: 0, ratio: 1, attack: 0, release: 0 }); }
    createWaveShaper() { const w = new FNode('waveshaper'); w.curve = null; return w; }
    createBuffer(ch, len, rate) {
      const data = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: rate, duration: len / rate, getChannelData() { return data; } };
    }
  }
  return { FakeAudioContext, all };
}

console.log('with a fake AudioContext');
const { FakeAudioContext, all } = makeFake();
global.AudioContext = FakeAudioContext;
// in-memory localStorage to check persistence
const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };

const sources = () => all.filter((n) => n.isSource);
const mark = () => all.length;
const since = (i) => all.slice(i);

t('supported() true; play before unlock lazily creates the context and works', () => {
  assert.strictEqual(Sound.supported(), true);
  const before = mark();
  assert.strictEqual(Sound.play('click'), true);
  assert.ok(mark() > before);
  sleep(45);
});

t('unlock() creates context and resumes', () => {
  assert.strictEqual(Sound.unlock(), true);
});

for (const name of NAMES) {
  t(`play("${name}") schedules finite, stoppable, disconnectable audio`, () => {
    sleep(45); // outrun the per-name throttle
    const i = mark();
    assert.strictEqual(Sound.play(name), true, 'play returned false');
    const made = since(i);
    const srcs = made.filter((n) => n.isSource);
    assert.ok(srcs.length > 0, 'no sources created');
    for (const s of srcs) {
      assert.strictEqual(s.starts.length, 1, `${s.kind} started once`);
      assert.strictEqual(s.stops.length, 1, `${s.kind} must be stopped (leaked source)`);
      assert.ok(s.stops[0] > s.starts[0].t, 'stop after start');
      assert.ok(s.stops[0] - s.starts[0].t < 6, 'source runs unreasonably long: ' + (s.stops[0] - s.starts[0].t));
    }
    // overall duration
    const t0 = Math.min(...srcs.map((s) => s.starts[0].t)), t1 = Math.max(...srcs.map((s) => s.stops[0]));
    const isFan = name === 'victory' || name === 'defeat';
    assert.ok(t1 - t0 < (isFan ? 6 : 3.5), `${name} total ${(t1 - t0).toFixed(2)}s life (incl. echo tail and silent keeper) is too long`);
    // feedback loops must decay: no unity-or-more gain node feeding a delay
    const reaches = (from, target, seen = new Set()) => {
      if (from === target) return true;
      if (seen.has(from)) return false;
      seen.add(from);
      return (from.out || []).some((x) => reaches(x, target, seen));
    };
    for (const n of made) {
      if (n.kind !== 'gain') continue;
      for (const d of n.out) if (d.kind === 'delay' && d.out.some((x) => reaches(x, n))) assert.ok(n.gain.value < 1, 'feedback loop gain must be < 1 (runaway feedback)');
    }
    // simulate the audio engine finishing every source: whole voice graph must disconnect itself
    for (const s of srcs) if (typeof s.onended === 'function') s.onended();
    for (const n of made) assert.ok(n.disconnectCalls > 0, `${n.kind} node not disconnected after voice ended`);
  });
}

t('rapid repeated play() of one name is throttled', () => {
  sleep(45);
  const i = mark();
  assert.strictEqual(Sound.play('click'), true);
  const n1 = mark();
  for (let k = 0; k < 20; k++) assert.strictEqual(Sound.play('click'), false);
  assert.strictEqual(mark(), n1);
  assert.ok(n1 > i);
  // a different name is not blocked by it
  assert.strictEqual(Sound.play('deal'), true);
  sleep(45);
  assert.strictEqual(Sound.play('click'), true);
});

t('unknown names and bad args never throw and schedule nothing', () => {
  const i = mark();
  for (const bad of ['nope', '', undefined, null, 5, {}, '__proto__', 'constructor', 'toString'])
    assert.strictEqual(Sound.play(bad), false);
  Sound.play('click', null); // may be throttled; just must not throw
  assert.strictEqual(mark() >= i, true);
});

t('opts.volume / opts.pitch accepted', () => {
  sleep(45);
  assert.strictEqual(Sound.play('click', { volume: 0.4, pitch: 1.1 }), true);
  sleep(45);
  assert.strictEqual(Sound.play('click', { volume: 'x', pitch: -2 }), true);
});

t('muted -> nothing is scheduled at all', () => {
  Sound.setMuted(true);
  sleep(45);
  const i = mark();
  for (const n of NAMES) assert.strictEqual(Sound.play(n), false);
  assert.strictEqual(mark(), i, 'nodes were created while muted');
  Sound.ambient('rain');
  assert.strictEqual(sources().filter((s) => s.loop && !s.stops.length && s.starts.length).length, 0, 'ambient running while muted');
  Sound.setMuted(false);
  Sound.ambient(null);
});

t('suspended context that cannot resume drops sounds instead of queueing them', () => {
  const ctxs = all; // find the real context's state via a fresh instance
  const C2 = class extends FakeAudioContext { resume() { return Promise.resolve(); } };
  // new module instance with its own context that stays suspended
  delete require.cache[require.resolve('./sound')];
  global.AudioContext = class extends C2 { constructor() { super(); this.state = 'suspended'; } };
  const S2 = require('./sound');
  assert.strictEqual(S2.unlock() !== undefined, true);
  sleep(1100); // outlive the post-unlock grace period
  const i = mark();
  assert.strictEqual(S2.play('click'), false);
  assert.strictEqual(mark(), i);
  global.AudioContext = FakeAudioContext;
  delete require.cache[require.resolve('./sound')];
});

t('persistence: mute+volume saved under wyrd.sound, restored by a fresh module', () => {
  Sound.setVolume(0.35); Sound.setMuted(true);
  assert.deepStrictEqual(JSON.parse(store['wyrd.sound']), { muted: true, volume: 0.35 });
  delete require.cache[require.resolve('./sound')];
  const S2 = require('./sound');
  assert.strictEqual(S2.isMuted(), true);
  assert.strictEqual(S2.getVolume(), 0.35);
  S2.setMuted(false); S2.setVolume(0.6);
  delete require.cache[require.resolve('./sound')];
});

t('broken / blocked storage never throws', () => {
  const saved = global.localStorage;
  global.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  delete require.cache[require.resolve('./sound')];
  const S2 = require('./sound');
  assert.strictEqual(S2.getVolume(), 0.6); assert.strictEqual(S2.isMuted(), false);
  S2.setVolume(0.5); S2.setMuted(true); S2.setMuted(false);
  Object.defineProperty(global, 'localStorage', { get() { throw new Error('SecurityError'); }, configurable: true });
  delete require.cache[require.resolve('./sound')];
  const S3 = require('./sound');
  S3.setVolume(0.4); assert.strictEqual(S3.getVolume(), 0.4);
  delete global.localStorage;
  global.localStorage = saved;
  store['wyrd.sound'] = JSON.stringify({ muted: false, volume: 'garbage' });
  delete require.cache[require.resolve('./sound')];
  assert.strictEqual(require('./sound').getVolume(), 0.6);
  delete require.cache[require.resolve('./sound')];
});

// ---------------------------------------------------------------- ambient
const S = require('./sound');
S.setMuted(false); S.setVolume(0.6);
const running = () => sources().filter((s) => s.starts.length && !s.stops.length);

t('ambient: starts looping sources, crossfades on switch, stops on null', () => {
  S.unlock();
  const i = mark();
  assert.strictEqual(S.ambient('rain'), true);
  const rainSrcs = since(i).filter((n) => n.isSource);
  assert.ok(rainSrcs.length > 0 && rainSrcs.every((s) => s.starts.length === 1 && !s.stops.length), 'rain loop sources running');
  assert.ok(rainSrcs.some((s) => s.loop === true), 'noise loops');
  const wasRunning = running().length;
  // same name again: no new nodes
  const j = mark(); S.ambient('rain'); assert.strictEqual(mark(), j);
  // switch -> old ones get a scheduled stop, new ones start
  const k = mark();
  S.ambient('frost');
  const frost = since(k).filter((n) => n.isSource);
  assert.ok(frost.length > 0);
  assert.ok(rainSrcs.every((s) => s.stops.length === 1), 'old ambient scheduled to stop');
  assert.ok(frost.every((s) => !s.stops.length));
  // end of fade: old graph disconnects
  for (const s of rainSrcs) s.onended && s.onended();
  assert.ok(rainSrcs.every((s) => s.disconnectCalls > 0));
  S.ambient('fog');
  S.ambient(null);
  assert.strictEqual(running().length, 0, 'every ambient source has a scheduled stop after ambient(null)');
  assert.ok(wasRunning > 0);
});

t('ambient requested before unlock starts after unlock; mute stops it, unmute restores', () => {
  delete require.cache[require.resolve('./sound')];
  const S3 = require('./sound');
  S3.setMuted(false);
  assert.strictEqual(S3.ambient('fog'), true);
  const i = mark();
  assert.strictEqual(since(i).length, 0, 'nothing built before unlock');
  S3.unlock();
  const a = since(i).filter((n) => n.isSource && n.loop !== false);
  assert.ok(a.length > 0, 'ambient started on unlock');
  S3.setMuted(true);
  assert.ok(since(i).filter((n) => n.isSource).every((s) => s.stops.length === 1), 'mute stops ambient');
  const j = mark();
  S3.setMuted(false);
  assert.ok(since(j).filter((n) => n.isSource).length > 0, 'unmute restarts wanted ambient');
  S3.ambient(null);
  delete require.cache[require.resolve('./sound')];
});

t('no source is left unstopped by one-shot sounds (only ambient may loop)', () => {
  const leaked = sources().filter((s) => s.starts.length && !s.stops.length);
  assert.strictEqual(leaked.length, 0, leaked.length + ' leaked');
});

console.log(`\n${passed} checks passed${process.exitCode ? ' (with failures)' : ''}`);
