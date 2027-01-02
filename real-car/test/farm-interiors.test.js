'use strict';
/* the barn: its sliding doors, and the stair to the loft */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function farm() {
  const context = { THREE, performance: { now: () => context.time }, time: 0 };
  context.window = context;
  vm.createContext(context);
  for (const file of ['models/farm-interiors.js', 'world/building-registry.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8'), context);
  }
  /* as building-damage.js, for the barn */
  context.RC.buildingDamage = { covers: o => o === barn, bodyOf: o => o, fallen: () => false };
  const barn = new THREE.Group();
  barn.name = 'barn';
  barn.position.set(100, 0, 50);
  barn.rotation.y = Math.PI / 2;
  const door = new THREE.Group();
  door.name = 'barn-door';
  door.userData = { slide: 2.1, slideSide: -1 };
  barn.add(door);
  /* the stair and loft of models/barn-fittings.js */
  barn.userData.fittings = { stair: { x0: -3.85, x1: -2.75, z0: 4.8, y0: 0.12, z1: -2.2, y1: 5.45 }, solids: [] };
  const world = new THREE.Group();
  world.name = 'world';
  world.add(barn);
  const scene = new THREE.Scene();
  scene.add(world);
  context.RC.core = { scene };
  const at = (x, z) => barn.localToWorld(new THREE.Vector3(x, 0, z));
  return { context, F: context.RC.farm, barn, door, at };
}

test('the barn doors slide open, cut the walls anew and shut again', () => {
  const t = farm();
  const here = t.at(0, -7);
  assert.strictEqual(t.F.action(here).text, 'Open');
  t.F.action(here).run();
  for (let i = 0; i < 20; i++) { t.context.time += 100; t.F.update(); }
  assert.strictEqual(t.door.position.x, 2.1);
  assert.strictEqual(t.barn.userData.doorStamp, 1);
  assert.strictEqual(t.F.action(here).text, 'Close');
  t.F.reset();
  assert.strictEqual(t.door.position.x, 0);
});

test('he climbs the stair into the loft, stays on it and comes down again', () => {
  const t = farm();
  let pos = t.at(-3.3, 5.2);
  const walk = (dx, dz, n) => {
    for (let i = 0; i < n; i++) {
      const p = t.barn.worldToLocal(pos.clone());
      const to = t.at(p.x + dx, p.z + dz);
      t.F.move(pos, to);
      pos = to;
    }
    return t.barn.worldToLocal(pos.clone());
  };
  const height = () => t.F.floorAt(pos.x, pos.z);
  walk(0, -0.1, 80);
  assert.strictEqual(height(), 5.45, 'up');
  assert.ok(walk(0, -0.1, 30).z > -3.3, 'the landing ends at its rail');
  walk(0.1, 0, 40);
  assert.ok(walk(0.1, 0, 100).x < 9.6, 'no further than the wall');
  assert.strictEqual(height(), 5.45);
  walk(-0.1, 0, 200);
  assert.strictEqual(walk(0, 0.1, 82).z > 4.7, true, 'down the stair');
  assert.strictEqual(height(), 0.12, 'on the earth again');
});

test('the real barn and silo: fittings, doors and hatch, the barn\'s gaps to see out of', () => {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, time: 0, performance: { now: () => context.time }, document: { createElement: () => ({ getContext: () => ink }) } };
  context.window = context.self = context;
  vm.createContext(context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/residential-detail.js',
    'js/models/barn-fittings.js', 'js/models/nature.js', 'js/models/farm-interiors.js',
    'js/world/building-registry.js'].forEach(file =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context));
  const { RC, THREE: three } = context;
  const barn = RC.models.nature.barn(), silo = RC.models.nature.silo();
  silo.position.x = 22;
  const world = new three.Group();
  world.name = 'world';
  world.add(barn, silo);
  const scene = new three.Scene();
  scene.add(world);
  RC.core = { scene };
  RC.buildingDamage = { covers: o => o === barn || o === silo, bodyOf: o => o, fallen: () => false };
  const count = (body, name) => body.levels[0].object.children.filter(c => c.name === name).length;
  assert.strictEqual(count(barn, 'barn-door'), 4);
  assert.strictEqual(count(silo, 'silo-hatch'), 1);
  assert.ok(barn.levels[0].object.userData.fittings, 'the stair is known');
  let pos = new three.Vector3(-3.3, 0, 5.2);
  for (let z = 5.1; z > -2.5; z -= 0.1) {
    const to = new three.Vector3(-3.3, 0, z);
    RC.farm.move(pos, to);
    pos = to;
  }
  assert.strictEqual(RC.farm.floorAt(pos.x, pos.z), 5.45);
  RC.farm.reset();   /* down from the loft */
  /* for world/indoor-visibility.js */
  const eye = new three.Vector3(0, 1.5, 0);
  const doorways = () => RC.farm.shelter(eye).openings.filter(b => b.min.y < 1 && Math.abs(b.min.x + b.max.x) < 0.1);
  assert.strictEqual(doorways().length, 0, 'the doors are shut');
  assert.ok(RC.farm.shelter(eye).openings.length > 0, 'windows and eaves');
  RC.farm.action(new three.Vector3(0, 0, -7)).run();
  context.time += 100;
  RC.farm.update();
  assert.deepStrictEqual(Array.from(doorways(), b => Math.round(b.min.z)), [-6], 'only the opened side');
  assert.strictEqual(RC.farm.shelter(new three.Vector3(0, 1.5, -7)), null, 'outside');
});
