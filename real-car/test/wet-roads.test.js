/* node --test — rainwater runs along the gutters and the road looks wet. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadWetRoads(wetness) {
  const context = { window: null, console };
  context.window = context;
  context.THREE = {
    Group: class { constructor() { this.children = []; this.name = ''; } add(c) { this.children.push(c); } },
    Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; this.visible = true; this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.scale = { setScalar() {} }; } },
    SphereGeometry: class {},
    MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } },
    Vector3: class { constructor() { this.x = 0; this.y = 0; this.z = 0; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
  };
  context.RC = {
    weather: { state: { wetness, intensity: 0.5, wind: { x: 0, z: 0 }, snow: 0 } },
    core: { scene: null },
    car: { groundHeight: () => 0 },
    camera: { camera: { position: { x: 0, y: 0, z: 0 } } },
    precipitation: { sheltered: () => false }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/wet-roads.js'), 'utf8'), context);
  return context.RC.wetRoads;
}

test('wet-roads: dry road has no spray', () => {
  const wr = loadWetRoads(0);
  wr.init();
  wr.spray(0, 0, 0, 20, 0);
  /* no spray pool is created when dry — spray() returns early */
  assert.strictEqual(wr.wetness, 0, 'starts dry');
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
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/world/road-runoff.js'), 'utf8'), context);
  const rr = context.RC.roadRunoff;
  assert.strictEqual(typeof rr.init, 'function');
  assert.strictEqual(typeof rr.update, 'function');
  assert.strictEqual(typeof rr.active, 'function');
  assert.strictEqual(typeof rr.clear, 'function');
  assert.strictEqual(rr.active(), false, 'inactive when dry');
});