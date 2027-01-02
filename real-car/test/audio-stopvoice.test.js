/* node --test real-car/test/ — the stopVoice regression: after the engine
 * bank conversion there is no v.o1, and the old fade attached onended to
 * it, so RC.audio.engine(0) threw after pausing and the HUD pause and
 * satnav never showed. These tests drive engine() through build, stop,
 * repeated stop and rebuild on a fake WebAudio and assert: no throw, the
 * fade intact, nodes released exactly once via a real live source (or a
 * timer when no source is live), and the voice rebuilds on resume. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function param(v0) {
  return { value: v0, calls: [],
    setTargetAtTime(v, t, c) { this.calls.push(['target', v, t, c]); this.value = v; },
    cancelScheduledValues(t) { this.calls.push(['cancel', t]); },
    setValueAtTime(v, t) { this.calls.push(['set', v, t]); this.value = v; },
    exponentialRampToValueAtTime(v, t) { this.calls.push(['exp', v, t]); this.value = v; },
    linearRampToValueAtTime(v, t) { this.calls.push(['lin', v, t]); this.value = v; } };
}

function makeAc() {
  const ac = { currentTime: 10, sampleRate: 22050, sources: [], nodes: [],
    createGain() {
      const n = { gain: param(1), connect() {}, disconnect() { n.disconnected = (n.disconnected || 0) + 1; } };
      ac.nodes.push(n); return n;
    },
    createBiquadFilter() {
      const n = { type: '', frequency: param(350), Q: { value: 1 }, connect() {},
        disconnect() { n.disconnected = (n.disconnected || 0) + 1; } };
      ac.nodes.push(n); return n;
    },
    createBufferSource() {
      const s = { buffer: null, loop: false, playbackRate: param(1), onended: null, stops: 0,
        connect() {}, disconnect() { s.disconnected = (s.disconnected || 0) + 1; },
        start() {},
        stop(when) { if (s.stops) throw new Error('already stopped'); s.stops++; s.stopWhen = when; } };
      ac.sources.push(s); ac.nodes.push(s); return s;
    },
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; },
    createChannelSplitter() {
      const n = { connect() {}, disconnect() { n.disconnected = (n.disconnected || 0) + 1; } };
      ac.nodes.push(n); return n;
    } };
  return ac;
}

/* all but the engine's rendered blocks, which play once and go by themselves */
const voiceNodes = ac => ac.nodes.filter(n => n.loop !== false);

function loadAudio(opts) {
  opts = opts || {};
  const ac = makeAc();
  const timers = [];
  const master = { context: ac, gain: param(1), connect() {}, disconnect() {} };
  let appState = 'play';
  const context = { console, Math, WeakMap, Float32Array, Uint8Array, atob: s => Buffer.from(s, 'base64').toString('binary') };
  context.window = context;
  context.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  context.RC = {
    synth: { outputNode: () => master, contextState: () => 'running' },
    app: { getState: () => appState },
    car: { state: { speed: 0.5, rpm: 2000, gear: 2, throttle: 1, surface: 'asphalt', slip: 0 } },
  };
  if (opts.roadLoading) {
    context.RC.roadAudio = { buffers: () => null,
      map: () => { throw new Error('map must not run while loading'); },
      create: () => { throw new Error('create must not run while loading'); } };
  }
  vm.createContext(context);
  ['engine-state', 'engine-geometry', 'engine-pipes', 'engine-resonance', 'engine-boost', 'engine-gears', 'engine-cycle', 'engine-parts', 'engine-buffer', 'engine-acoustics',
    'engine-perspective']
    .forEach(n => loadScript.run(read('js/sounds/' + n + '.js'), context));
  loadScript.run(read('js/audio.js'), context);
  return { RC: context.RC, ac, timers, setAppState: s => { appState = s; } };
}

test('engine(0) after driving no longer throws, fades, and releases nodes once', () => {
  const { RC, ac } = loadAudio();
  RC.audio.engine(2000);                       /* drive: the voice is built */
  const info = RC.audio.engineInfo();
  assert.ok(info && info.rpm === 2000, 'the voice runs while driving');
  const outNode = ac.nodes.find(n => n.gain && n.gain.calls.some(c => c[0] === 'exp'));
  assert.ok(outNode, 'a gain node took the fade-in ramp');

  assert.doesNotThrow(() => RC.audio.engine(0), 'engine(0) must not throw (was: v.o1.onended)');
  const fade = outNode.gain.calls.filter(c => c[0] === 'exp');
  assert.ok(fade.some(c => c[1] === 0.0001), 'the fade-out to 0.0001 is intact');
  const stopped = ac.sources.filter(s => s.stops === 1);
  assert.ok(stopped.length >= 2, 'the live sources were stopped');
  const anchor = stopped[stopped.length - 1];
  const held = voiceNodes(ac);
  assert.strictEqual(typeof anchor.onended, 'function', 'a real live source carries the release');

  const before = held.map(n => n.disconnected || 0);
  anchor.onended();                             /* the source ends: release */
  const after = held.map(n => n.disconnected || 0);
  assert.ok(after.every((d, i) => d === before[i] + 1), 'every node disconnected exactly once');
  anchor.onended();                             /* a second end changes nothing */
  assert.deepStrictEqual(held.map(n => n.disconnected || 0), after, 'release runs once');

  assert.doesNotThrow(() => RC.audio.engine(0), 'a repeated stop is safe');
  assert.doesNotThrow(() => RC.audio.engine(2000), 'the voice rebuilds on resume');
  assert.ok(RC.audio.engineInfo(), 'audio is restored after the stop');
});

test('pausing and resuming repeatedly never throws and always restores audio', () => {
  const { RC, setAppState } = loadAudio();
  for (let i = 0; i < 3; i++) {
    RC.audio.engine(2000);
    assert.ok(RC.audio.engineInfo(), 'audible while driving, round ' + i);
    setAppState('pause');
    assert.doesNotThrow(() => RC.audio.engine(2000), 'pause stop must not throw, round ' + i);
    setAppState('play');
    assert.doesNotThrow(() => RC.audio.engine(2000), 'resume must not throw, round ' + i);
    assert.ok(RC.audio.engineInfo(), 'audio restored after resume, round ' + i);
  }
});

test('stop is safe when no source is live and when samples are still loading', () => {
  const { RC, ac, timers } = loadAudio({ roadLoading: true });
  RC.audio.engine(2000);                       /* road samples still loading */
  assert.ok(RC.audio.engineInfo(), 'the synthesized fallback voice runs');
  ac.sources.forEach(s => { s.stops = 1; });   /* every source already ended */
  assert.doesNotThrow(() => RC.audio.engine(0), 'no live source must not throw');
  assert.strictEqual(timers.length, 1, 'a timer releases the nodes when no source is live');
  assert.strictEqual(timers[0].ms, 300, 'the release waits out the fade');
  const held = voiceNodes(ac);
  const before = held.map(n => n.disconnected || 0);
  timers[0].fn();
  assert.ok(held.every((n, i) => (n.disconnected || 0) === before[i] + 1), 'timer release disconnects once');
  timers[0].fn();
  assert.deepStrictEqual(held.map(n => n.disconnected || 0), before.map(d => d + 1), 'still once');
});

test('the engine is weighed by where the camera is, and on foot the whole car fades', () => {
  const { RC, ac } = loadAudio();
  const at = { x: 0, y: 2, z: 6, clone() { return this; } };
  RC.camera = { camera: { position: at } };
  RC.car.mesh = { userData: {}, updateWorldMatrix() {}, worldToLocal: p => p, getObjectByName: () => null };
  RC.car.state.pos = { x: 0, z: 0 };
  RC.audio.engine(2000);
  const filters = ac.nodes.filter(n => n.type === 'lowpass' && n.Q.value === -3);
  assert.strictEqual(filters.length, 3, 'one for each source');
  const corner = n => n.frequency.calls.filter(c => c[0] === 'target').pop()[1];
  assert.ok(corner(filters[0]) > 15000, 'open behind the car');
  Object.assign(at, { x: -0.3, y: 1.2, z: 0 });
  RC.audio.engine(2000);
  assert.ok(corner(filters[0]) < 1000, 'filtered from the seat');
  RC.player = { state: { mode: 'foot', pos: { x: 60, z: 0 } } };
  RC.audio.engine(2000);
  assert.ok(ac.nodes.some(n => n.gain && n.gain.calls.some(c => c[0] === 'target' && c[1] === 0)),
    'far off on foot the car is silent');
});

test('a passenger hears the friend\'s car, and nothing once nobody drives it', () => {
  const { RC } = loadAudio();
  let ridden = null, heard = null, revs;
  const read = RC.engineState.read;
  RC.engineState.read = now => { revs = now.rpm; return read(now); };
  RC.lanVehicles = { ridden: () => ridden };
  RC.lanTuning = { heard: () => heard };
  RC.audio.engine(2000);
  ridden = {};
  heard = { rpm: 4000, speed: 20, gear: 4, throttle: 1 };
  RC.audio.engine(2000);                       /* his own car's revs do not count */
  assert.strictEqual(revs, 4000);
  heard.rpm = 0;                               /* the friend stops the engine */
  RC.audio.engine(2000);
  assert.strictEqual(RC.audio.engineInfo(), null, 'zero transmitted revs is not an invented idle');
  heard.rpm = 4000;
  RC.audio.engine(2000);
  assert.strictEqual(revs, 4000, 'the direct voice returns with the running engine');
  heard = null;                                /* the driver gets out */
  RC.audio.engine(2000);
  assert.strictEqual(RC.audio.engineInfo(), null);
  ridden = null;
  RC.audio.engine(2000);
  assert.strictEqual(revs, 2000, 'out again: his own');
});

test('a gear change with the road layer absent still only envelopes the trim', () => {
  const { RC } = loadAudio();
  RC.audio.engine(2000);
  RC.car.state.gear = 3;
  assert.doesNotThrow(() => RC.audio.engine(2100), 'upshift without road samples must not throw');
  RC.car.state.gear = 1;
  RC.car.state.throttle = 1;
  RC.car.state.rpm = 1500;
  assert.doesNotThrow(() => RC.audio.engine(1500), 'kickdown without road samples must not throw');
});
