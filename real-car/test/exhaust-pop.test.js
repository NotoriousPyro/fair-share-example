/* node --test real-car/test/exhaust-pop.test.js — one ignition pulse at a
 * tailpipe sounds once, localised there, muffled from the cabin, silent
 * before the unlock, outside play, when muted and beyond 40 m. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/* ---- the pure shaping ---- */

function loadShape() {
  const window = { RC: {} };
  window.window = window;
  const context = vm.createContext(window);
  loadScript.run(read('js/sounds/exhaust-pop.js'), context);
  return window.RC.exhaustPop;
}

test('a strong pulse near at hand is three layers: crack, body, tail', () => {
  const shape = loadShape().shape;
  const specs = shape(0.9, 4200, { distance: 2 }, 1);
  assert.strictEqual(specs.length, 3);
  assert.strictEqual(specs.map(s => s.kind).join(','), 'noise,osc,noise');
  assert.strictEqual(specs[0].filter.type, 'bandpass', 'the crack is broadband');
  assert.ok(specs[0].filter.q <= 1, 'never a piercing tone');
  assert.strictEqual(specs[1].type, 'triangle');
  assert.ok(Math.abs(specs[1].freq - 140) < 1e-9, 'the body follows 4200 rpm: ' + specs[1].freq);
  assert.ok(Math.abs(specs[1].freqEnd - 56) < 1e-9, 'and falls away');
  assert.strictEqual(specs[2].filter.type, 'lowpass', 'the tail decays down the pipe');
  specs.forEach(s => {
    assert.ok(s.peak > 0 && s.peak < 1.5, 'a bounded peak: ' + s.peak);
    assert.ok(s.dur > 0 && s.dur < 0.5, 'brief: ' + s.dur);
  });
});

test('the body note follows the revs, and falls back when they are unknown', () => {
  const shape = loadShape().shape;
  const body = (rpm) => shape(0.8, rpm, { distance: 2 }, 1)[1].freq;
  assert.ok(Math.abs(body(2100) - 70) < 1e-9);
  assert.ok(Math.abs(body(6000) - 170) < 1e-9, 'clamped at the top');
  assert.ok(Math.abs(body(900) - 55) < 1e-9, 'clamped at the bottom');
  assert.ok(Math.abs(body(undefined) - 105) < 1e-9, 'a LAN pop keeps a fixed note');
});

test('a wider bore lowers the note, and vary changes timbre and strength', () => {
  const shape = loadShape().shape;
  const wide = shape(0.8, 4200, { distance: 2, bore: 0.116 }, 1)[1].freq;
  assert.ok(Math.abs(wide - 70) < 1e-9, 'twice the bore, half the note: ' + wide);
  const low = shape(0.8, 4200, { distance: 2 }, 0.9);
  const high = shape(0.8, 4200, { distance: 2 }, 1.1);
  assert.ok(high[1].freq > low[1].freq, 'vary turns the timbre');
  assert.notStrictEqual(high[0].peak, low[0].peak, 'and the strength');
});

test('distance attenuates, and beyond 40 m nothing is heard', () => {
  const shape = loadShape().shape;
  const near = shape(0.9, 4200, { distance: 5 }, 1);
  const far = shape(0.9, 4200, { distance: 20 }, 1);
  assert.ok(far[0].peak < near[0].peak, 'fainter further away');
  assert.ok(far[1].peak < near[1].peak);
  assert.strictEqual(shape(0.9, 4200, { distance: 40 }, 1).length, 0, 'silent at 40 m');
  assert.strictEqual(shape(0.9, 4200, { distance: 100 }, 1).length, 0);
});

test('inside the cabin the pop is muffled and softer', () => {
  const shape = loadShape().shape;
  const out = shape(0.9, 4200, { distance: 2, cabin: 0 }, 1);
  const inCar = shape(0.9, 4200, { distance: 2, cabin: 1 }, 1);
  assert.ok(inCar[0].filter.freq < out[0].filter.freq, 'the top comes off');
  assert.ok(inCar[2].filter.freq < out[2].filter.freq);
  inCar.forEach((s, i) => assert.ok(s.peak < out[i].peak, 'and some level'));
});

test('a small follow-up crackle is softer and duller than the primary', () => {
  const shape = loadShape().shape;
  const primary = shape(0.9, 4200, { distance: 2 }, 1);
  const follow = shape(0.3, 4200, { distance: 2 }, 1);
  follow.forEach((s, i) => assert.ok(s.peak < primary[i].peak, 'softer'));
  assert.ok(follow[0].filter.freq < primary[0].filter.freq, 'duller');
});

test('a weak pulse is silent, and a null intensity counts as 0.8', () => {
  const shape = loadShape().shape;
  assert.strictEqual(shape(0.01, 4200, { distance: 2 }, 1).length, 0);
  assert.strictEqual(shape(0, 4200, { distance: 2 }, 1).length, 0);
  assert.strictEqual(shape(null, 4200, { distance: 2 }, 1).length, 3,
    'the flame module default for a remote pop');
  assert.strictEqual(shape(0.8, 4200, { distance: 2 }).length, 3, 'vary defaults to 1');
});

/* ---- the wiring in js/audio.js ---- */

function loadAudio(opts) {
  opts = opts || {};
  const voices = [], panners = [], timers = [], intervals = [];
  let appState = opts.appState || 'play';
  const ac = { currentTime: 10, sampleRate: 44100,
    createStereoPanner() {
      const p = { pan: { value: 0 }, connected: null, disconnected: 0,
        connect(n) { this.connected = n; }, disconnect() { this.disconnected++; } };
      panners.push(p);
      return p;
    } };
  const master = { context: ac, gain: { value: 0.7 } };
  const punch = { name: 'punch' };
  const handle = () => { const h = { stopped: false, stop(f) { h.stopped = true; h.fade = f; } }; return h; };
  const window = { RC: {
    synth: { outputNode: () => master, punchNode: () => punch, contextState: () => opts.context || 'running',
      setMuted() {},
      noiseVoice(o) { const h = handle(); voices.push({ kind: 'noise', o, h }); return h; },
      oscVoice(o) { const h = handle(); voices.push({ kind: 'osc', o, h }); return h; } },
    app: { getState: () => appState },
    player: { state: { mode: 'foot', pos: { x: 0, z: 0 }, heading: 0 } },
    models: { exhaustTips: { outlets: () => opts.outlets === undefined
      ? [{ position: { x: 0, y: 0.3, z: -2.2 }, radius: 0.058 }]
      : opts.outlets } },
  } };
  window.window = window;
  window.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  window.setInterval = (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; };
  window.addEventListener = () => {};
  window.removeEventListener = () => {};
  const context = vm.createContext(window);
  loadScript.run(read('js/sounds/exhaust-pop.js'), context);
  loadScript.run(read('js/audio.js'), context);
  return { RC: window.RC, voices, panners, timers, intervals, ac,
    setAppState: s => { appState = s; } };
}

test('a pop schedules its three voices once, panned at the tailpipe', () => {
  const g = loadAudio({ outlets: [{ position: { x: 5, y: 0.3, z: -2.2 }, radius: 0.058 }] });
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(g.voices.length, 3, 'one pop, three layers');
  assert.deepStrictEqual(g.voices.map(v => v.kind), ['noise', 'osc', 'noise']);
  g.voices.forEach(v => {
    assert.strictEqual(v.o.when, 10, 'scheduled on the audio clock now');
    assert.strictEqual(v.o.dest, g.panners[0], 'through the pop panner');
  });
  assert.strictEqual(g.panners.length, 1);
  assert.strictEqual(g.panners[0].connected, g.RC.synth.punchNode(),
    'past the compressor, which would press it into the engine');
  /* the tailpipe 5 m to the right of a listener facing -Z: pan right */
  assert.ok(Math.abs(g.panners[0].pan.value - 5 / 30 * 0.8) < 1e-9,
    'panned to its side: ' + g.panners[0].pan.value);
});

test('the panner is released once the pop has ended', () => {
  const g = loadAudio();
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(g.timers.length, 1);
  const longest = Math.max(...g.voices.map(v => v.o.dur));
  assert.strictEqual(g.timers[0].ms, (longest + 0.1) * 1000);
  g.timers[0].fn();
  assert.strictEqual(g.panners[0].disconnected, 1, 'released once');
  g.timers[0].fn();
  assert.strictEqual(g.panners[0].disconnected, 2, 'a repeated release is safe');
});

test('silent before the unlock, outside play, and when muted', () => {
  const locked = loadAudio({ context: 'none' });
  locked.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(locked.voices.length, 0, 'before the unlock');

  const paused = loadAudio({ appState: 'pause' });
  paused.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(paused.voices.length, 0, 'no stale pop while paused');
  paused.setAppState('menu');
  paused.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(paused.voices.length, 0, 'nor in the menu');

  const g = loadAudio();
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(g.voices.length, 3);
  g.RC.audio.setMuted(true);
  assert.ok(g.voices.every(v => v.h.stopped), 'mute stops the live pops');
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(g.voices.length, 3, 'and schedules nothing while muted');
});

test('pausing through the app watch stops the pops already sounding', () => {
  const g = loadAudio();
  g.RC.audio.init();
  const watch = g.intervals.find(i => i.ms === 200);
  assert.ok(watch, 'the 200 ms app watch is bound');
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(g.voices.length, 3);
  g.setAppState('pause');
  watch.fn();
  assert.ok(g.voices.every(v => v.h.stopped), 'the sounding pops stop on pause');
  g.setAppState('play');
  watch.fn();
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(g.voices.length, 6, 'a fresh pulse after resuming sounds');
});

test('a pop beyond 40 m schedules nothing at all', () => {
  const g = loadAudio({ outlets: [{ position: { x: 0, y: 0.3, z: -100 }, radius: 0.058 }] });
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  assert.strictEqual(g.voices.length, 0);
  assert.strictEqual(g.panners.length, 0, 'not even a panner is built');
});

test('from the seat the pop is muffled; in chase it stays bright', () => {
  const g = loadAudio();
  let mode = 'chase';
  g.RC.camera = { getMode: () => mode };
  g.RC.player.state = { mode: 'driving', car: { mesh: {} } };
  g.RC.car = { state: { pos: { x: 0, z: 0 }, heading: 0 } };
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  const chase = g.voices[0].o.filter.freq;
  g.voices.length = 0;
  mode = 'cockpit';
  g.RC.audio.exhaustPop({}, 0.9, 4200);
  const cockpit = g.voices[0].o.filter.freq;
  assert.ok(cockpit < chase, 'muffled from the cabin: ' + cockpit + ' vs ' + chase);
});

test('the live voices stay bounded under a burst of pops', () => {
  const g = loadAudio();
  for (let i = 0; i < 20; i++) g.RC.audio.exhaustPop({}, 0.9, 4200);
  const live = g.voices.filter(v => !v.h.stopped);
  assert.ok(live.length <= 24, 'at most two dozen live voices: ' + live.length);
  assert.ok(g.voices.some(v => v.h.stopped), 'the oldest were stopped first');
});

test('a car without outlets still pops from its own origin', () => {
  const g = loadAudio({ outlets: [] });
  const mesh = { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0.3, -2, 1] },
    updateWorldMatrix() {} };
  g.RC.audio.exhaustPop(mesh, 0.9, 4200);
  assert.strictEqual(g.voices.length, 3, 'the mesh origin is the fallback tailpipe');
});

test('the punch bus goes round the compressor, is limited and mutes with the rest', () => {
  const window = { RC: {} };
  window.window = window;
  window.addEventListener = () => {};
  loadScript.run(read('js/sounds/synth.js'), vm.createContext(window));
  const node = kind => {
    const n = { kind, to: [], connect(m) { n.to.push(m); } };
    ['threshold', 'knee', 'ratio', 'attack', 'release'].forEach(k => { n[k] = {}; });
    n.gain = { value: 1, cancelScheduledValues() {}, setValueAtTime(v) { n.gain.value = v; },
      linearRampToValueAtTime(v) { n.gain.value = v; } };
    return n;
  };
  const ac = { currentTime: 0, sampleRate: 8, destination: node('out'), startRendering() {},
    createGain: () => node('gain'), createDynamicsCompressor: () => node('compressor'),
    createWaveShaper: () => node('shaper'),
    createBuffer: (c, len) => ({ getChannelData: () => new Float32Array(len) }) };
  window.RC.synth.attach(ac);
  const punch = window.RC.synth.punchNode(), shaper = punch.to[0];
  assert.strictEqual(shaper.kind, 'shaper', 'not through the compressor');
  assert.strictEqual(shaper.to[0], ac.destination);
  assert.ok(Math.max(...shaper.curve) < 0.6, 'limited: ' + Math.max(...shaper.curve));
  window.RC.synth.setMuted(true);
  assert.ok(punch.gain.value < 0.001, 'muted too');
});
