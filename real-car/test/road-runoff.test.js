/* node --test real-car/test/road-runoff.test.js — water stays at real inlets and moves downhill. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function loadRunoff(inlets, weather) {
  let randomValue = 0.5;
  const math = Object.create(Math);
  math.random = () => randomValue;
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  }
  class Group {
    constructor() { this.children = []; this.name = ''; this.parent = null; }
    add(child) { this.children.push(child); child.parent = this; }
    remove(child) { this.children.splice(this.children.indexOf(child), 1); child.parent = null; }
  }
  class Mesh {
    constructor(geometry, material) {
      this.geometry = geometry; this.material = material;
      this.position = new Vector3(); this.scale = new Vector3(1, 1, 1); this.visible = true;
    }
  }
  class Material {
    constructor(options) { Object.assign(this, options); }
    clone() { return new this.constructor(Object.assign({}, this)); }
    dispose() {}
  }
  class BufferGeometry {
    constructor() { this.attributes = {}; this.type = 'BufferGeometry'; }
    setAttribute(name, attribute) { this.attributes[name] = attribute; }
    setIndex(index) { this.index = index; }
    dispose() {}
  }
  class Float32BufferAttribute {
    constructor(array, itemSize) { this.array = Array.from(array); this.itemSize = itemSize; }
  }
  class CircleGeometry extends BufferGeometry {
    constructor(radius) { super(); this.type = 'CircleGeometry'; this.radius = radius; this.center = new Vector3(); }
    rotateX() { return this; }
    translate(x, y, z) { this.center.set(x, y, z); return this; }
  }
  const scene = new Group();
  const context = {
    window: null, console, Math: math,
    THREE: { Group, Mesh, MeshBasicMaterial: Material, BufferGeometry, Float32BufferAttribute, CircleGeometry },
    RC: {
      weather: { state: Object.assign({ wetness: 1, intensity: 1, wind: { x: 0, z: 0 }, snow: 0 }, weather) },
      core: { scene },
      roadProfile: { ready: true, heightAt: () => 0.02 },
      models: { streetIronwork: { inlets } },
      camera: { camera: { position: new Vector3() } }
    }
  };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(`${__dirname}/../js/world/road-runoff.js`, 'utf8'), context);
  return {
    api: context.RC.roadRunoff, context, scene,
    group() { return scene.children.find(child => child.name === 'road-runoff'); },
    setRandom(value) { randomValue = value; }
  };
}

function worldCenter(mesh) {
  const c = mesh.geometry.center;
  return {
    x: c.x * mesh.scale.x + mesh.position.x,
    y: c.y * mesh.scale.y + mesh.position.y,
    z: c.z * mesh.scale.z + mesh.position.z
  };
}

function pools(r) {
  const group = r.group();
  return group ? group.children.filter(mesh => mesh.geometry.type === 'CircleGeometry') : [];
}

function spawnedStream() {
  const r = loadRunoff([{ x: 0, z: 0, low: false, fall: { x: 1, z: 0 } }]);
  r.api.update(1);
  r.context.RC.models.streetIronwork.inlets = [];
  const mesh = r.group().children.find(child => child.geometry.type === 'BufferGeometry');
  assert.ok(mesh, 'a stream spawned at the sloped inlet');
  return { r, mesh };
}

function brightestVertex(mesh) {
  const colors = mesh.geometry.attributes.color;
  assert.ok(colors, 'the ribbon has a moving flow colour attribute');
  let best = -Infinity, at = -1;
  for (let i = 0; i < colors.array.length; i += 3) {
    if (colors.array[i] > best) { best = colors.array[i]; at = i / 3; }
  }
  return at;
}

test('near low inlets get pools and distant pools are culled', () => {
  const inlets = Array.from({ length: 13 }, (_, i) => ({ x: 200 + i, z: 0, low: true, fall: null }));
  inlets.push({ x: 0, z: 0, low: true, fall: null });
  const r = loadRunoff(inlets);
  r.api.update(1 / 60);
  const near = pools(r).find(mesh => {
    const c = worldCenter(mesh);
    return Math.hypot(c.x, c.z) < 2 && mesh.visible;
  });
  assert.ok(near, 'the nearest low inlet is not discarded by registration order');
  for (const mesh of pools(r)) {
    const c = worldCenter(mesh);
    if (Math.hypot(c.x, c.z) > 80) assert.strictEqual(mesh.visible, false, 'distant pool is culled');
  }
});

test('a pool ripple does not move its centre away from the inlet', () => {
  const r = loadRunoff([{ x: 20, z: 10, low: true, fall: null }]);
  r.api.update(0.1);
  const mesh = pools(r)[0], before = worldCenter(mesh);
  r.api.update(0.4);
  const after = worldCenter(mesh);
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 1e-9,
    `pool moved from ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
});

test('each stream keeps its own fade instead of sharing the last opacity', () => {
  const { r, mesh } = spawnedStream(), before = mesh.material.opacity;
  r.api.update(0.5);
  assert.notStrictEqual(mesh.material.opacity, before, 'the ageing stream did not fade');
});

test('the flow highlight advances along the ribbon toward the inlet', () => {
  const { r, mesh } = spawnedStream(), before = brightestVertex(mesh);
  r.api.update(0.5);
  const after = brightestVertex(mesh);
  assert.ok(after > before, `flow highlight moved from vertex ${before} to ${after}`);
});

test('lying snow covers runoff instead of leaving water on top of it', () => {
  const r = loadRunoff([{ x: 0, z: 0, low: true, fall: null }], { snow: 1 });
  r.api.update(1 / 60);
  assert.ok(pools(r).every(mesh => !mesh.visible), 'a pool remains visible through snow');
  assert.strictEqual(r.api.active(), false);
});

test('only nearby sloped inlets share the stream spawn budget', () => {
  const inlets = Array.from({ length: 242 }, (_, i) =>
    ({ x: 500 + i, z: 0, low: false, fall: { x: 1, z: 0 } }));
  inlets.push({ x: 0, z: 0, low: false, fall: { x: 1, z: 0 } });
  const r = loadRunoff(inlets);
  r.api.update(1);
  const streams = r.group().children.filter(mesh => mesh.geometry.type === 'BufferGeometry');
  assert.strictEqual(streams.length, 1, 'distant inlets consumed the nearby spawn budget');
});
