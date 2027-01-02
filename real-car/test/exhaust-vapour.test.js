/* node --test real-car/test/exhaust-vapour.test.js — the exhaust vapour: it
 * comes out of the real outlet markers (twins included, following the body),
 * never from a centre fallback; idle pulses faintly, a start or a throttle
 * blip gives a short stronger plume, warmth and speed thin it; high layers
 * turbulent wisps, low sends few plain billboards, off sends none; it stops
 * on a wreck, clears on a swap, and asks the smoke budget every frame. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* one headless game for the whole file: three, the smoke shapes and the
 * module, with the live settings faked around it */
function game() {
  const context = { console, performance: { now: () => 0 } };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/flame-texture.js', 'js/models/exhaust-vapour.js'].forEach(load);
  const RC = context.RC, THREE = context.THREE;
  const fake = {
    app: { getState: () => 'play' },
    player: { state: { mode: 'driving', car: null } },
    car: { mesh: null, state: { speed: 0, throttle: 0, rpm: 700 },
      health: { state: () => 'ok' } },
    tuningEngine: { state: { rpm: 700, load: 0 } },
    daycycle: { phase: { name: 'day', from: 'day', to: 'day', blend: 0 } },
    camera: { camera: { isCamera: true } },
    core: { scene: new THREE.Scene() }
  };
  Object.assign(RC, fake);
  return { RC, THREE, context, fake };
}

/* the live quality setting, as effects-quality.js behaves */
function quality(RC, level, smoke) {
  RC.effectsQuality = { particles: level,
    count: n => level === 2 ? n : level ? Math.ceil(n * 0.4) : 0,
    smoke: smoke || (() => null) };
}

/* a car body at a world spot, with outlet markers like exhaust-tips.js marks */
function car(THREE, x, z, pipes, turn) {
  const mesh = new THREE.Group();
  mesh.position.set(x, 0, z);
  if (turn) mesh.rotation.y = turn;
  (pipes || [[-0.52, 0.25, 2.36, 0.068], [0.52, 0.25, 2.36, 0.068]]).forEach(p => {
    const node = new THREE.Object3D();
    node.name = 'exhaust-outlet';
    node.position.set(p[0], p[1], p[2]);
    node.userData.radius = p[3] || 0.058;
    mesh.add(node);
  });
  return mesh;
}

function drive(RC, mesh) {
  RC.player.state.car = { mesh };
  RC.car.mesh = mesh;
}

/* n frames of the tick at 60 fps */
function run(RC, seconds) {
  const vap = RC.models.exhaustVapour;
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) vap.update(1 / 60);
}

function maxA0(sample) {
  return sample.reduce((m, w) => Math.max(m, w.a0), 0);
}

const G = game();
const { RC, THREE } = G;

test('vapour comes out of both real pipes, not the centre', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 3);
  const vap = RC.models.exhaustVapour, sample = vap.sample();
  assert.ok(vap.outlets() === 2, 'both outlet markers cached');
  assert.ok(sample.length > 0, 'wisps are out there');
  const left = sample.filter(w => w.x < 10), right = sample.filter(w => w.x > 10);
  assert.ok(left.length > 0 && right.length > 0, 'both tailpipes emit');
  sample.forEach(w => {
    assert.ok(Math.abs(w.x - 10) > 0.15, 'none at the centre: x ' + w.x);
    assert.ok(Math.abs(w.x - 10) < 1.2, 'near a real pipe: x ' + w.x);
    assert.ok(w.z > 22.2, 'behind the pipe mouth, drifting back: z ' + w.z);
  });
  assert.ok(sample.some(w => w.z > 22.6), 'wisps leave the pipe behind in world space');
  assert.ok(sample.some(w => w.y > 0.3), 'wisps rise');
});

test('a car without outlet markers gives no vapour', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20, []));
  run(RC, 3);
  assert.ok(RC.models.exhaustVapour.outlets() === 0, 'no markers cached');
  assert.ok(RC.models.exhaustVapour.wisps() === 0, 'no centre fallback');
});

test('the outlets follow the body when it turns', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  /* turned a quarter turn: the pipes now face +X, at x 12.36, z 20.52/19.48 */
  drive(RC, car(THREE, 10, 20, null, Math.PI / 2));
  run(RC, 2);
  const sample = RC.models.exhaustVapour.sample();
  assert.ok(sample.length > 0, 'wisps are out there');
  sample.forEach(w => {
    assert.ok(w.x > 11.8, 'at the turned pipe, not the old spot: x ' + w.x);
    assert.ok(Math.abs(w.z - 20.52) < 0.8 || Math.abs(w.z - 19.48) < 0.8,
      'at a turned pipe mouth: z ' + w.z);
  });
  assert.ok(sample.some(w => w.vx > 0.05), 'drifting out along the turned pipe axis');
});

test('a start gives a short stronger plume, idle stays faint', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 0.2);
  const plume = maxA0(RC.models.exhaustVapour.sample());
  assert.ok(plume > 0.4, 'the start plume is strong: ' + plume);
  run(RC, 6);
  const idle = maxA0(RC.models.exhaustVapour.sample());
  assert.ok(idle > 0, 'idle still pulses');
  assert.ok(idle < 0.35, 'idle stays faint: ' + idle);
  assert.ok(idle < plume * 0.7, 'fainter than the plume');
  assert.ok(RC.models.exhaustVapour.warmth() > 0.05, 'the engine warms while running');
});

test('a throttle blip gives a plume again after a rest', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 1);
  RC.tuningEngine.state.load = 0.9;
  run(RC, 0.15);
  assert.ok(maxA0(RC.models.exhaustVapour.sample()) > 0.4, 'the blip plumes');
  RC.tuningEngine.state.load = 0;
  run(RC, 3);
  RC.tuningEngine.state.load = 0.9;
  run(RC, 0.15);
  assert.ok(maxA0(RC.models.exhaustVapour.sample()) > 0.4, 'and again after the rest');
  RC.tuningEngine.state.load = 0;
});

test('warmth and speed thin the vapour', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 4);
  const cold = maxA0(RC.models.exhaustVapour.sample());
  run(RC, 80);
  const warm = maxA0(RC.models.exhaustVapour.sample());
  assert.ok(warm < cold * 0.5, 'a warm engine thins it: ' + cold + ' -> ' + warm);
  assert.ok(RC.models.exhaustVapour.warmth() > 0.9, 'fully warm after 80 s');

  RC.models.exhaustVapour.reset();
  drive(RC, car(THREE, 10, 20));
  run(RC, 4);
  const still = maxA0(RC.models.exhaustVapour.sample());
  RC.car.state.speed = 30;
  run(RC, 3.5);
  const fast = maxA0(RC.models.exhaustVapour.sample());
  assert.ok(fast < still * 0.5, 'speed thins it: ' + still + ' -> ' + fast);
  RC.car.state.speed = 0;
});

test('low detail sends few plain billboards, high layers turbulent wisps', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 1);
  drive(RC, car(THREE, 10, 20));
  run(RC, 1);
  const low = RC.models.exhaustVapour.sample();
  assert.ok(low.length > 0, 'low still shows vapour');
  assert.ok(low.length <= 20, 'capped by the low count: ' + low.length);
  assert.ok(low.every(w => w.turb === 0), 'low billboards do not tumble');

  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 1);
  const high = RC.models.exhaustVapour.sample();
  assert.ok(high.some(w => w.turb === 1), 'high wisps are turbulent');
  assert.ok(high.length > low.length, 'high layers more wisps');
});

test('off emits nothing and what is out fades away', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 1);
  assert.ok(RC.models.exhaustVapour.wisps() > 0, 'wisps before off');
  quality(RC, 0);
  let last = RC.models.exhaustVapour.wisps();
  for (let i = 0; i < 120; i++) {
    RC.models.exhaustVapour.update(1 / 60);
    const now = RC.models.exhaustVapour.wisps();
    assert.ok(now <= last, 'off emits nothing new');
    last = now;
  }
  run(RC, 2);
  assert.ok(RC.models.exhaustVapour.wisps() === 0, 'the old wisps fade out');
});

test('a wreck stops the vapour', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 1);
  RC.car.health.state = () => 'wreck';
  let last = RC.models.exhaustVapour.wisps();
  for (let i = 0; i < 120; i++) {
    RC.models.exhaustVapour.update(1 / 60);
    const now = RC.models.exhaustVapour.wisps();
    assert.ok(now <= last, 'a wreck emits nothing new');
    last = now;
  }
  run(RC, 2);
  assert.ok(RC.models.exhaustVapour.wisps() === 0, 'what was out fades');
  RC.car.health.state = () => 'ok';
});

test('a swap clears the old car\'s wisps', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 1);
  assert.ok(RC.models.exhaustVapour.wisps() > 0, 'the first car smokes');
  drive(RC, car(THREE, 100, 200, [[0.5, 0.32, 2.17, 0.056]]));
  RC.models.exhaustVapour.update(1 / 60);
  const sample = RC.models.exhaustVapour.sample();
  assert.ok(sample.length > 0, 'the new car starts its own');
  sample.forEach(w => {
    assert.ok(Math.abs(w.x - 100.5) < 1 && Math.abs(w.z - 202.17) < 1.5,
      'only the new car\'s pipes: ' + w.x + ',' + w.z);
  });
  assert.ok(RC.models.exhaustVapour.warmth() < 0.01, 'a different car is cold');
});

test('the smoke budget is asked every frame with the camera', () => {
  RC.models.exhaustVapour.reset();
  const calls = [];
  quality(RC, 2, (share, cam) => { calls.push([share, cam]); return null; });
  drive(RC, car(THREE, 10, 20));
  run(RC, 1);
  calls.length = 0;
  run(RC, 5 / 60);
  assert.ok(calls.length === 5, 'asked each frame: ' + calls.length);
  calls.forEach(c => {
    assert.ok(c[0] === 0.08, 'this effect\'s share');
    assert.ok(c[1] === RC.camera.camera, 'with the live camera');
  });
});

test('night shades the wisps darker than day', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 0.5);
  const day = RC.models.exhaustVapour.sample();
  assert.ok(day.length > 0 && day.every(w => w.r > 0.55), 'day wisps are pale');
  RC.daycycle.phase = { name: 'night', from: 'night', to: 'night', blend: 0 };
  run(RC, 3.5);
  const night = RC.models.exhaustVapour.sample();
  assert.ok(night.length > 0 && night.every(w => w.r < 0.4), 'night wisps are dark');
  RC.daycycle.phase = { name: 'day', from: 'day', to: 'day', blend: 0 };
});

test('a pause holds the wisps still and brings no new start plume', () => {
  RC.models.exhaustVapour.reset();
  quality(RC, 2);
  drive(RC, car(THREE, 10, 20));
  run(RC, 3);
  const vap = RC.models.exhaustVapour, before = vap.sample();
  G.fake.app.getState = () => 'pause';
  run(RC, 5);
  assert.deepStrictEqual(vap.sample(), before);
  G.fake.app.getState = () => 'play';
  run(RC, 0.1);
  assert.ok(vap.wisps() <= before.length + 4, 'only idle pulses: ' + before.length + ' then ' + vap.wisps());
});
