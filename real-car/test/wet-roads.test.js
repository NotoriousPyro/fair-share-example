/* node --test — rainwater runs along the gutters and the road looks wet. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function loadWetRoads(wetness) {
  const math = Object.create(Math);
  math.random = () => 0.5;
  const context = { window: null, console, Math: math };
  context.window = context;
  context.THREE = require('../js/vendor/three.min.js');
  const scene = new context.THREE.Group();
  context.RC = {
    weather: { state: { wetness, intensity: 0.5, wind: { x: 0, z: 0 }, snow: 0 } },
    core: { scene },
    car: { groundHeight: () => 0 },
    camera: { camera: { position: { x: 0, y: 0, z: 0 } } },
    precipitation: { sheltered: () => false }
  };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/wet-roads.js'), 'utf8'), context);
  const api = context.RC.wetRoads;
  api.context = context;
  api.scene = scene;
  return api;
}

/* a car heading north (-Z) at the origin: the drops it would draw */
const WHEELS = [{ x: -0.8, z: -1.4 }, { x: 0.8, z: -1.4 }, { x: -0.8, z: 1.4 }, { x: 0.8, z: 1.4 }];
function burst(wr, speed = 20) {
  wr.spray({ x: 0, y: 1, z: 0, heading: 0 }, WHEELS, speed);
}
function drops(wr) {
  const cloud = wr.scene.children.find(child => child.name === 'wet-roads-spray');
  if (!cloud || !cloud.visible) return [];
  const at = cloud.geometry.attributes.position, tint = cloud.geometry.attributes.color;
  const out = [];
  for (let i = 0; i < cloud.geometry.drawRange.count; i++) {
    out.push({ x: at.getX(i), y: at.getY(i), z: at.getZ(i), alpha: tint.getW(i) });
  }
  return out;
}

test('wet-roads: dry road has no spray', () => {
  const wr = loadWetRoads(0);
  wr.init();
  burst(wr);
  wr.update(0.01);
  assert.strictEqual(drops(wr).length, 0, 'dry road emits nothing');
  assert.strictEqual(wr.wetness, 0, 'starts dry');
});

test('wet-roads: spray rises from the trailing tyres, forwards and in reverse', () => {
  for (const speed of [8, -8]) {
    const wr = loadWetRoads(1);
    wr.init();
    burst(wr, speed);
    wr.update(0.001);
    const way = Math.sign(speed);
    assert.ok(drops(wr).length > 0);
    for (const d of drops(wr)) {
      assert.ok(Math.abs(Math.abs(d.x) - 0.8) < 0.2, 'at a wheel, not through the middle: ' + d.x);
      assert.ok(d.z * way > 1.2, 'behind the last axle: ' + d.z);
      assert.ok(d.y >= 1 && d.y < 1.3, 'low over the road: ' + d.y);
    }
  }
});

test('wet-roads: the particle setting thins the spray, and off clears it', () => {
  const wr = loadWetRoads(1);
  const fx = { particles: 2, count: n => fx.particles === 2 ? n : fx.particles ? Math.ceil(n * 0.4) : 0 };
  wr.context.RC.effectsQuality = fx;
  wr.init();
  burst(wr);
  wr.update(0.001);
  const full = drops(wr).length;
  fx.particles = 0;
  wr.update(0.001);
  assert.strictEqual(drops(wr).length, 0, 'gone at once when switched off');
  fx.particles = 1;
  burst(wr);
  wr.update(0.001);
  assert.ok(drops(wr).length > 0 && drops(wr).length < full);
});

test('wet-roads: wetness eases toward the weather target', () => {
  const wr = loadWetRoads(0.8);
  wr.init();
  /* update a few frames: currentWet should rise toward 0.8 */
  for (let i = 0; i < 30; i++) wr.update(1 / 60);
  assert.ok(wr.wetness > 0.1, `wetness rose to ${wr.wetness.toFixed(2)}`);
});

test('wet-roads: clear() restores dry state', () => {
  const wr = loadWetRoads(0.8);
  wr.init();
  for (let i = 0; i < 30; i++) wr.update(1 / 60);
  wr.clear();
  assert.strictEqual(wr.wetness, 0, 'clear restores dry');
});

test('wet-roads: wind carries spray sideways', () => {
  const wr = loadWetRoads(1);
  wr.context.RC.weather.state.wind = { x: 10, z: 0 };
  wr.init();
  burst(wr);
  wr.update(0.001);
  const before = drops(wr)[0].x;
  wr.update(0.05);
  assert.ok(drops(wr)[0].x > before + 0.05, 'wind did not move the spray');
});

test('wet-roads: lying snow suppresses tyre spray', () => {
  const wr = loadWetRoads(1);
  wr.context.RC.weather.state.snow = 1;
  wr.init();
  burst(wr);
  wr.update(0.001);
  assert.strictEqual(drops(wr).length, 0);
});

test('wet-roads: shelter slows drying instead of merely brightening wetness', () => {
  const open = loadWetRoads(1), sheltered = loadWetRoads(1);
  for (let i = 0; i < 30; i++) { open.update(1 / 60); sheltered.update(1 / 60); }
  open.context.RC.weather.state.wetness = 0;
  sheltered.context.RC.weather.state.wetness = 0;
  sheltered.context.RC.precipitation.sheltered = () => true;
  open.update(1);
  sheltered.update(1);
  assert.ok(sheltered.wetness > open.wetness,
    `sheltered ${sheltered.wetness} did not dry more slowly than open ${open.wetness}`);
});

test('wet-roads: a storm emits more spray than drizzle at the same speed', () => {
  const drizzle = loadWetRoads(1), storm = loadWetRoads(1);
  drizzle.context.RC.weather.state.intensity = 0.5;
  storm.context.RC.weather.state.intensity = 1;
  drizzle.init(); storm.init();
  burst(drizzle, 6); burst(storm, 6);
  drizzle.update(0.001); storm.update(0.001);
  const light = drops(drizzle).length;
  const heavy = drops(storm).length;
  assert.ok(heavy > light, `storm emitted ${heavy}, drizzle emitted ${light}`);
});

test('road-runoff: module loads and has the expected API', () => {
  const context = { window: null, console };
  context.window = context;
  context.THREE = {
    Group: class { constructor() { this.children = []; this.name = ''; } add(c) { this.children.push(c); } remove() {} },
    Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; } },
    MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } },
    BufferGeometry: class { setAttribute() {} setIndex() {} dispose() {} },
    Float32BufferAttribute: class { constructor() {} },
    CircleGeometry: class { rotateX() { return this; } translate() { return this; } }
  };
  context.RC = {
    weather: { state: { wetness: 0, intensity: 0 } },
    core: { scene: null },
    roadProfile: { ready: false },
    models: { streetIronwork: { inlets: [] } },
    camera: { camera: { position: { x: 0, y: 0, z: 0 } } }
  };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/world/road-runoff.js'), 'utf8'), context);
  const rr = context.RC.roadRunoff;
  assert.strictEqual(typeof rr.init, 'function');
  assert.strictEqual(typeof rr.update, 'function');
  assert.strictEqual(typeof rr.active, 'function');
  assert.strictEqual(typeof rr.clear, 'function');
  assert.strictEqual(rr.active(), false, 'inactive when dry');
});
function roadMaterial() {
  const color = () => ({
    r: 1, g: 1, b: 1,
    clone() { return color(); },
    copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; },
    multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
  });
  return { color: color(), roughness: 0.95, needsUpdate: false };
}

function fakeUltra(wr, cube) {
  const dressed = new Map();
  wr.context.RC.ultraReflections = {
    texture: () => cube,
    dress: (m, strength) => dressed.set(m, strength),
    undress: m => dressed.delete(m)
  };
  return dressed;
}

test('wet-roads: the Ultra cube rides the wetness and leaves when the road dries', () => {
  const wr = loadWetRoads(1);
  const dressed = fakeUltra(wr, { isCubeTexture: true });
  const mat = roadMaterial();
  wr.scene.add(Object.assign(new wr.context.THREE.Object3D(),
    { isMesh: true, name: 'road-surface', material: mat }));
  wr.init();
  for (let i = 0; i < 30; i++) wr.update(1 / 60);
  assert.ok(wr.wetness > 0.5, `road is wet (${wr.wetness.toFixed(2)})`);
  const strength = dressed.get(mat);
  assert.ok(strength, 'wet asphalt is dressed with the city chunk');
  assert.ok(strength.value > 0, `strength ${strength.value}`);
  const first = strength;
  wr.update(1 / 60);
  assert.strictEqual(dressed.get(mat), first, 'one dress per material, strength driven per frame');
  wr.context.RC.weather.state.wetness = 0;
  wr.update(10);
  assert.strictEqual(wr.wetness, 0, 'dried');
  assert.strictEqual(dressed.get(mat), undefined, 'dry asphalt is undressed');
});

test('wet-roads: dry road is never dressed even when Ultra offers the cube', () => {
  const wr = loadWetRoads(0);
  const dressed = fakeUltra(wr, { isCubeTexture: true });
  const mat = roadMaterial();
  wr.scene.add(Object.assign(new wr.context.THREE.Object3D(),
    { isMesh: true, name: 'road-surface', material: mat }));
  wr.init();
  wr.update(1 / 60);
  assert.strictEqual(dressed.get(mat), undefined, 'no bright plastic dry road');
});

test('wet-roads: without Ultra the road is never dressed', () => {
  const wr = loadWetRoads(1);
  const dressed = fakeUltra(wr, null);
  const mat = roadMaterial();
  wr.scene.add(Object.assign(new wr.context.THREE.Object3D(),
    { isMesh: true, name: 'road-surface', material: mat }));
  wr.init();
  for (let i = 0; i < 30; i++) wr.update(1 / 60);
  assert.ok(wr.wetness > 0.5, 'road is wet');
  assert.strictEqual(dressed.get(mat), undefined, 'lower profiles dress nothing');
});

test('wet-roads: a road undressed behind its back is dressed again', () => {
  const wr = loadWetRoads(1);
  const dressed = fakeUltra(wr, { isCubeTexture: true });
  const mat = roadMaterial();
  wr.scene.add(Object.assign(new wr.context.THREE.Object3D(),
    { isMesh: true, name: 'road-surface', material: mat }));
  wr.init();
  for (let i = 0; i < 30; i++) wr.update(1 / 60);
  dressed.clear();                        /* Ultra left and chosen again in the menu */
  wr.update(1 / 60);
  assert.ok(dressed.get(mat), 'dressed again');
});
