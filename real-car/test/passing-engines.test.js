/* node --test real-car/test/passing-engines.test.js — nearby engines are a
 * small, smooth pool, never a second copy of the car the driver already hears. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function param(value) {
  return { value, calls: [],
    setTargetAtTime(v, t, c) { this.calls.push(['target', v, t, c]); this.value = v; },
    cancelScheduledValues(t) { this.calls.push(['cancel', t]); },
    setValueAtTime(v, t) { this.calls.push(['set', v, t]); this.value = v; },
    exponentialRampToValueAtTime(v, t) { this.calls.push(['exp', v, t]); this.value = v; } };
}

function harness(kind = 'buffer') {
  const ac = { currentTime: 1, sampleRate: 48000,
    createGain() { return { gain: param(1), connect() {}, disconnect() {} }; },
    createBiquadFilter() { return { type: '', frequency: param(18000), Q: { value: 0 },
      connect() {}, disconnect() {} }; },
    createStereoPanner() { return { pan: param(0), connect() {}, disconnect() {} }; } };
  const master = { context: ac, gain: param(1), connect() {}, disconnect() {} };
  const hosts = [], timers = [], intervals = [], tuned = [], gearLines = [];
  let appState = 'play', contextState = 'running', muted = false;
  const motors = { everyday: { name: 'petrol' }, pumper: { name: 'diesel' } };
  const RC = {
    synth: { outputNode: () => master, contextState: () => contextState },
    app: { getState: () => appState },
    audio: { isMuted: () => muted },
    car: { mesh: null, state: { pos: { x: 0, z: 0 }, heading: 0 } },
    player: { state: { mode: 'foot', pos: { x: 0, z: 0 }, heading: 0, car: null } },
    camera: { camera: { position: { x: 0, y: 1.5, z: 0 },
      matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
      updateWorldMatrix() {} } },
    traffic: { vehicles: [] },
    engineFamilies: { FAMILIES: {
      everyday: { level: 1, motor: motors.everyday },
      pumper: { level: 1.3, motor: motors.pumper }
    }, of: mesh => mesh.userData.family || 'everyday' },
    engineParts: { of(motor, parts) {
      tuned.push(parts);
      const key = JSON.stringify(parts || {});
      motor.tuned = motor.tuned || {};
      return motor.tuned[key] || (motor.tuned[key] = Object.assign({}, motor, { parts, tuned: null }));
    } },
    engineGears: { shafts(line, speed) {
      gearLines.push({ line, speed });
      return line ? { shaft: 12, ratio: 2, final: 5, cvt: false } :
        { shaft: 0, ratio: 0, final: 0, cvt: false };
    } },
    engineAcoustics: { create() {
      const host = { buses: { outlet: {}, intake: {}, block: {} }, nodes: [], updates: [], stops: [],
        update(spec, controls) { this.updates.push({ spec, controls }); this.controls = controls; },
        stop(when) { this.stops.push(when); }, kind: () => kind };
      hosts.push(host);
      return host;
    } }
  };
  const context = { RC, console, Math, WeakMap, Object, Array, Float32Array,
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    setInterval(fn, ms) { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval() {} };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/sounds/passing-engines.js'), 'utf8'), context);

  function mesh(name, x, z, family) {
    return { name, position: { x, y: 0, z }, userData: { family: family || 'everyday' } };
  }
  function local(mesh, x, z, speed = 10, extra = {}) {
    const v = Object.assign({ mesh, type: mesh.name, x, z, speed, dead: false }, extra);
    RC.traffic.vehicles.push(v);
    return v;
  }
  function move(v, x, z) {
    v.x = v.mesh.position.x = x;
    v.z = v.mesh.position.z = z;
  }
  function flush() { timers.splice(0).forEach(t => t.fn()); }
  return { RC, ac, hosts, timers, intervals, tuned, gearLines, mesh, local, move, flush,
    setAppState: s => { appState = s; }, setContextState: s => { contextState = s; },
    setMuted: m => { muted = m; } };
}

test('the nearest running vehicles get three voices, not parked, dead or heard cars', () => {
  const h = harness(), own = h.mesh('own', 0, -1);
  h.RC.car.mesh = own;
  h.local(own, 0, -1);
  h.local(h.mesh('parked', 0, -2), 0, -2, 0, { trip: { phase: 'park' } });
  h.local(h.mesh('wreck', 0, -3), 0, -3, 0, { wreck: true });
  h.local(h.mesh('dead', 0, -4), 0, -4, 0, { dead: true });
  h.local(h.mesh('stopped', 0, -5), 0, -5, 0, { engineRunning: false });
  h.local(h.mesh('far', 0, -70), 0, -70);
  const cars = [5, 10, 15, 20, 25].map((d, i) => h.local(h.mesh('car' + i, 0, -d), 0, -d));
  h.RC.passingEngines.update();
  let info = h.RC.passingEngines.info();
  assert.strictEqual(info.cap, 3);
  assert.strictEqual(info.count, 3);
  assert.deepStrictEqual(Array.from(info.voices, v => v.d), [5, 10, 15]);
  assert.strictEqual(h.hosts.length, 3, 'one model per selected vehicle');
  assert.ok(info.voices.every(v => !/own|parked|wreck|dead|stopped|far/.test(v.name)));

  h.move(cars[3], 0, -4);
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  info = h.RC.passingEngines.info();
  assert.strictEqual(info.count, 2, 'the replacement waits for a free slot');
  assert.strictEqual(info.connected, 3, 'the fading voice still counts against the cap');
  assert.ok(info.retiring >= 1, 'the old voice fades instead of clicking off');
  h.flush();
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  info = h.RC.passingEngines.info();
  assert.strictEqual(info.connected, 3, 'a swap never exceeds the connected cap');
  assert.ok(info.voices.some(v => v.name === 'car3'), 'a closer car gets the released slot');
  assert.strictEqual(new Set(info.voices.map(v => v.id)).size, 3, 'no duplicated model');
  assert.strictEqual(info.retiring, 0, 'retired nodes are released');
  const made = h.hosts.length;
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.hosts.length, made, 'steady traffic reuses its models');
});

test('retiring voices share the cap and a re-entering car recycles before replacement', () => {
  const h = harness();
  const old = [5, 10, 15].map((d, i) => h.local(h.mesh('old' + i, 0, -d), 0, -d));
  h.RC.passingEngines.update();
  [0.5, 0.75, 1].forEach((d, i) => h.local(h.mesh('new' + i, 0, -d), 0, -d));
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  let info = h.RC.passingEngines.info();
  assert.strictEqual(info.count, 0, 'replacements wait while all three old voices fade');
  assert.strictEqual(info.connected, 3, 'three fading voices still fill the cap');
  assert.strictEqual(h.hosts.length, 3, 'no sixth engine is connected');

  h.move(old[0], 0, -0.25);
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  info = h.RC.passingEngines.info();
  assert.strictEqual(info.count, 1, 'the re-entering car does not wait for the old fade');
  assert.strictEqual(info.voices[0].name, 'old0');
  assert.strictEqual(info.connected, 3, 'its old host is disconnected before the new one starts');
  assert.strictEqual(h.hosts.length, 4);
  h.flush();
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().connected, 3);
});

test('traffic and LAN copies of one net vehicle get one voice, preferring LAN telemetry', () => {
  const h = harness(), original = h.mesh('traffic-copy', 0, -10);
  original.userData.net = 42;
  h.local(original, 0, -10, 5);
  const copy = h.mesh('lan-copy', 0, -10), row = [];
  row[6] = 1;
  row[7] = 42;
  copy.userData.net = 42;
  const state = { rpm: 2300, speed: 5, throttle: 1, gear: 2, engine: { parts: {} } };
  let linked = false;
  h.RC.lanVehicles = { engines(fn) { if (linked) fn(copy, state, { row, speed: 5 }); }, ridden: () => null };
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().voices[0].name, 'traffic-copy');
  linked = true;
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  const info = h.RC.passingEngines.info();
  assert.strictEqual(info.connected, 1, 'the two meshes never get two hosts');
  assert.strictEqual(info.count, 1, 'the old host is silent before the LAN host starts');
  assert.strictEqual(info.voices[0].name, 'lan-copy');
  assert.strictEqual(info.voices[0].net, 'net:42');
  assert.ok(Math.abs(info.voices[0].rpm - 2300) < 1, 'the LAN telemetry wins');
});

test('without a camera the on-foot listener is the player, not the parked car', () => {
  const h = harness();
  h.RC.camera = null;
  h.RC.player.state.pos = { x: 100, z: 0 };
  h.RC.car.state.pos = { x: 0, z: 0 };
  h.local(h.mesh('beside-player', 100, -10), 100, -10);
  h.RC.passingEngines.update();
  const info = h.RC.passingEngines.info();
  assert.strictEqual(info.count, 1);
  assert.strictEqual(info.voices[0].d, 10);
});

test('a LAN fire engine uses its transmitted engine and is excluded when heard directly', () => {
  const h = harness('worklet'), fire = h.mesh('fire-truck', 0, -12, 'pumper');
  const state = { rpm: 2200, speed: 12, throttle: 1, gear: 3,
    driveline: { ratio: 2.1, final: 4.8, shiftTime: 0.1, radius: 0.33 },
    engine: { parts: { turbo: 'turbo-conversion' }, boost: 0.4, rotor: 0.5 } };
  let ridden = null;
  h.RC.lanVehicles = { engines(fn) { fn(fire, state, { speed: 12 }); }, ridden: () => ridden };
  h.RC.lanTuning = { read: () => state };
  h.RC.passingEngines.update();
  let info = h.RC.passingEngines.info();
  assert.strictEqual(info.count, 1);
  assert.strictEqual(info.voices[0].family, 'pumper');
  assert.strictEqual(info.voices[0].kind, 'worklet');
  assert.ok(Math.abs(info.voices[0].rpm - 2200) < 1);
  assert.strictEqual(h.hosts[0].updates[0].spec.simple, true, 'nearby runners are reduced');
  assert.strictEqual(h.hosts[0].updates[0].controls.boost, 0.4);
  assert.strictEqual(h.hosts[0].updates[0].controls.rotor, 0.5);
  assert.strictEqual(h.hosts[0].updates[0].controls.shaft, 12, 'the transmitted driveline reaches the kernel');
  assert.strictEqual(h.gearLines[0].line, state.driveline);
  assert.strictEqual(h.gearLines[0].speed, 12);
  assert.deepStrictEqual(h.tuned[0], { turbo: 'turbo-conversion' });

  ridden = { mesh: fire };
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0, 'the passenger voice owns this truck now');
  assert.strictEqual(h.hosts[0].stops.length, 1, 'its pool voice retires');
  assert.strictEqual(h.hosts[0].stops[0], h.ac.currentTime, 'it is silent before the direct voice starts');
  ridden = null;
  h.RC.car.mesh = fire;                 /* he took it and then got out: still one idle */
  h.flush();
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0, 'the existing local idle is not duplicated');
});

test('direct ownership silences active and fading voices inside the control interval', () => {
  for (const fading of [false, true]) {
    const h = harness(), mesh = h.mesh('friend', 0, -9);
    const state = { rpm: 1800, speed: 4, throttle: 1, gear: 2, engine: { parts: {} } };
    let ridden = null;
    h.RC.lanVehicles = { engines(fn) { fn(mesh, state, { speed: 4 }); }, ridden: () => ridden };
    h.RC.lanTuning = { read: () => state };
    h.RC.passingEngines.update();
    if (fading) {
      mesh.position.z = -100;
      h.ac.currentTime += 0.2;
      h.RC.passingEngines.update();
      assert.strictEqual(h.RC.passingEngines.info().retiring, 1);
      mesh.position.z = -9;
    }
    ridden = { mesh };
    h.ac.currentTime += 0.01;
    h.RC.passingEngines.update();
    const info = h.RC.passingEngines.info();
    assert.strictEqual(info.count, 0);
    assert.strictEqual(h.hosts[0].stops[h.hosts[0].stops.length - 1], h.ac.currentTime,
      fading ? 'the old fade is silenced before the direct voice' : 'the active voice is silenced inside 80 ms');
    assert.strictEqual(info.connected, fading ? 0 : 1);
  }
});

test('the pool waits for the direct passenger fade before taking the car back', () => {
  const h = harness(), mesh = h.mesh('friend', 0, -9);
  const state = { rpm: 1800, speed: 4, throttle: 1, gear: 2, engine: { parts: {} } };
  let ridden = { mesh };
  h.RC.lanVehicles = { engines(fn) { fn(mesh, state, { speed: 4 }); }, ridden: () => ridden };
  h.RC.lanTuning = { read: () => state };
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0, 'the direct passenger voice owns it');
  ridden = null;
  h.ac.currentTime += 0.1;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0, 'the direct fade is still sounding');
  assert.strictEqual(h.hosts.length, 0, 'no overlapping pool host is built');
  h.ac.currentTime += 0.3;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 1, 'the pool starts after the direct fade');
});

test('taking a traffic car preserves its net ID on the mesh used by the LAN row', () => {
  const source = fs.readFileSync(path.join(__dirname, '../js/player.js'), 'utf8');
  const start = source.indexOf('    var v = c.vehicle;');
  const end = source.indexOf('    var fx =', start);
  assert.ok(start >= 0 && end > start, 'the traffic taking path is present');
  const context = { c: { vehicle: { mesh: { userData: {} }, net: 42 } } };
  vm.runInNewContext(source.slice(start, end) + ';this.taken = v.mesh;', context);
  assert.strictEqual(context.taken.userData.net, 42);
});

test('zero transmitted revs are an engine stop, not an invented idle', () => {
  const h = harness(), mesh = h.mesh('friend', 0, -9);
  const state = { rpm: 0, speed: 0, throttle: 0, gear: 1, engine: { parts: {} } };
  h.RC.lanVehicles = { engines(fn) { fn(mesh, state, { speed: 0 }); }, ridden: () => null };
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0);
  assert.strictEqual(h.hosts.length, 0, 'no model is built for a stopped engine');
});

test('a ridden car is a pool fallback only until its own decoder can voice it', () => {
  const h = harness(), mesh = h.mesh('friend', 0, -9);
  const state = { rpm: 1800, speed: 4, throttle: 1, gear: 2, engine: { parts: {} } };
  let ridden = { mesh };
  h.RC.lanVehicles = { engines(fn) { fn(mesh, state, { speed: 4 }); }, ridden: () => ridden };
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 1, 'no decoder: the pool is audible');
  h.RC.lanTuning = { read: () => state };
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0, 'the direct passenger voice replaces it');
});

test('distance, pan and Doppler stay bounded and retirement is smooth', () => {
  const h = harness(), mesh = h.mesh('moving', 4, -20);
  const car = h.local(mesh, 4, -20, 10);
  h.RC.passingEngines.update();
  let voice = h.RC.passingEngines.info().voices[0];
  assert.ok(voice && Math.abs(voice.pan) <= 0.85);
  const idleRpm = voice.rpm;
  h.move(car, 4, -10);                  /* approaching quickly: bounded Doppler */
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  voice = h.RC.passingEngines.info().voices[0];
  assert.ok(voice.doppler >= 0.92 && voice.doppler <= 1.08);
  assert.ok(voice.rpm > idleRpm, 'speed and approach raise the heard revs');
  assert.ok(voice.load >= 0 && voice.load <= 1);
  h.move(car, 4, -100);
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  const info = h.RC.passingEngines.info();
  assert.strictEqual(info.count, 0, 'beyond the far line the pool is silent');
  assert.strictEqual(info.retiring, 1, 'the far voice fades out rather than stopping dead');
});

test('pause, mute and context loss stop the pool and a later pass recycles it', () => {
  const h = harness();
  h.local(h.mesh('car', 0, -8), 0, -8);
  h.RC.passingEngines.start();
  assert.strictEqual(h.intervals[0].ms, 100);
  h.intervals[0].fn();
  assert.strictEqual(h.RC.passingEngines.info().count, 1);
  h.setAppState('pause');
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0);
  h.setAppState('play');
  h.flush();
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 1, 'play rebuilds one voice');
  h.setMuted(true);
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0);
  h.setMuted(false);
  h.flush();
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 1);
  h.setContextState('suspended');
  h.ac.currentTime += 0.2;
  h.RC.passingEngines.update();
  assert.strictEqual(h.RC.passingEngines.info().count, 0);
});

test('a busy junction is quieter per voice than one neighbour', () => {
  const one = harness();
  one.local(one.mesh('one', 0, -10), 0, -10);
  one.RC.passingEngines.update();
  const single = one.RC.passingEngines.info().voices[0].gain;
  const busy = harness();
  for (let i = 0; i < 8; i++) busy.local(busy.mesh('car' + i, i - 4, -10), i - 4, -10);
  busy.RC.passingEngines.update();
  const info = busy.RC.passingEngines.info();
  assert.strictEqual(info.count, 3);
  assert.ok(info.voices.every(v => v.gain < single), 'the cap does not become a wall of noise');
});

test('the live loader registers the pool before the audio hooks', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const perspective = html.indexOf('data-src="js/sounds/engine-perspective.js"');
  const passing = html.indexOf('data-src="js/sounds/passing-engines.js"');
  const audio = html.indexOf('data-src="js/audio.js"');
  assert.ok(perspective >= 0 && passing > perspective && audio > passing);
});
