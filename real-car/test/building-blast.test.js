/* node --test real-car/test/*.test.js — a blast looks at the buildings about
 * it and no others, and every part of a building is the building. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const context = { console, performance };
  context.window = context.self = context;
  vm.createContext(context);
  ['js/vendor/three.min.js', 'js/world/building-registry.js', 'js/models/support-motion.js', 'js/models/wall-courses.js', 'js/building-damage.js'].forEach(file =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context));
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.models.fracturedWall = { pieces: () => null, strike: () => null, clear() {} };
  function solid(name, x, size, parent = scene) {
    const o = new THREE.Group();
    o.name = name;
    o.position.x = x;
    o.userData.size = size;
    parent.add(o);
    return o;
  }
  return { context, RC, THREE, scene, solid };
}

const HOUSE = { x: 8, z: 8, height: 6 };

test('only the buildings about a point are looked at, and the town is walked once', () => {
  const { RC, THREE, scene, solid } = town();
  const beside = solid('house', 10, HOUSE);
  solid('house', 400, HOUSE);
  let walks = 0;
  const walk = scene.traverse.bind(scene);
  scene.traverse = visit => { walks++; walk(visit); };
  const near = () => RC.buildingRegistry.near(new THREE.Vector3(0, 1, 0), 7).map(e => e.body);
  assert.deepStrictEqual([...near()], [beside]);
  assert.deepStrictEqual([...near()], [beside]);
  assert.strictEqual(walks, 1);
  const built = solid('house', -6, HOUSE);
  RC.models.fracturedWall.register = () => {};
  RC.buildingDamage.prepare(built);               /* streamed in later */
  assert.strictEqual(near().length, 2);
});

test('a post of the garage is the garage, as far out as it stands', () => {
  const { RC, THREE, scene, solid } = town();
  const garage = new THREE.Group(), walls = new THREE.Group();
  garage.add(walls);
  scene.add(garage);
  garage.position.x = 50;
  const wall = solid('garage-wall', 0, { x: 20, z: 0.2, height: 4 }, walls);
  const post = solid('garage-wall', 30, { x: 0.35, z: 0.4, height: 4 }, walls);
  assert.ok(RC.buildingDamage.covers(post));
  const number = RC.buildingRegistry.id(50, 0);
  for (const o of [wall, post, garage]) assert.strictEqual(RC.buildingRegistry.idOf(o), number);
  const [found, ...more] = RC.buildingRegistry.near(new THREE.Vector3(81, 1, 0), 2);
  assert.strictEqual(found.body, garage);
  assert.strictEqual(more.length, 0);
});

test('a burst upstairs opens a hole in that floor\'s wall', () => {
  const { RC, THREE, solid } = town();
  const house = solid('house', 0, { x: 10, z: 8, height: 9 });
  house.userData.storeys = 3;
  house.userData.wallHeight = 9;
  house.userData.floorY = 0;
  const front = new THREE.Mesh(new THREE.PlaneGeometry(10, 9), new THREE.MeshBasicMaterial());
  front.position.set(0, 4.5, 4);
  house.add(front);
  RC.car = { groundHeight: () => 0 };
  RC.rotorStrike = { update() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {} };
  RC.models.fracturedWall = { pieces: () => null, strike: () => null, strikeSoon() {}, update() {}, changed: () => false };
  const ray = y => {
    house.updateMatrixWorld(true);
    return new THREE.Raycaster(new THREE.Vector3(0.1, y, 20), new THREE.Vector3(0, 0, -1))
      .intersectObject(house, true).length;
  };
  assert.ok(ray(7.5));
  RC.buildingDamage.blast(new THREE.Vector3(0, 7.5, 5), 4, 500000);     /* one length of wall */
  for (let i = 0; i < 100; i++) RC.buildingDamage.update(0.05);
  assert.strictEqual(ray(7.5), 0, 'through');
  assert.ok(ray(1.5), 'the ground floor stands');
});

test('a burst upstairs gives the facing courses that height', () => {
  const { RC, THREE, solid } = town();
  const house = solid('house', 0, { x: 10, z: 8, height: 9 });
  house.userData.storeys = 3;
  house.userData.wallHeight = 9;
  house.userData.floorY = 0;
  house.add(new THREE.Mesh(new THREE.PlaneGeometry(10, 9).translate(0, 4.5, 4),
    new THREE.MeshBasicMaterial()));
  RC.car = { groundHeight: () => 0 };
  RC.rotorStrike = { update() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {} };
  const calls = [];
  RC.models.fracturedWall = { pieces: () => null, register() {}, clear() {},
    strikeSoon: (body, contact) => calls.push(contact) };
  RC.buildingDamage.blast(new THREE.Vector3(0, 7.5, 5), 4, 500000);
  assert.ok(calls.length > 0, 'the upper facing courses are struck');
  assert.ok(calls.every(contact => contact.y > 6), 'the blast height reaches the fracture caller');
});

test('a hit house cuts the copy of its rooms that is shown, not the rooms out of sight', () => {
  const { context, RC, THREE, scene, solid } = town();
  ['collapse-interiors', 'roof-debris'].forEach(name =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/models', name + '.js'), 'utf8'), context));
  const house = solid('house', 0, { x: 10, z: 8, height: 6 });
  house.userData.floorY = 0;
  const wall = () => new THREE.Mesh(new THREE.PlaneGeometry(10, 6).translate(0, 3, 3.9), new THREE.MeshBasicMaterial());
  house.add(wall().translateZ(0.1));
  /* the furnished rooms: a lining just inside the front wall */
  const inside = new THREE.Group(), floor = new THREE.Group(), lining = wall(), whole = lining.geometry;
  floor.add(lining);
  inside.add(floor);
  scene.add(inside);
  RC.homes = { list: [{ shell: house, inside, upper: [] }] };
  RC.car = { groundHeight: () => 0 };
  RC.models.exposedRoom = { create: () => null };
  RC.rotorStrike = { update() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {} };
  RC.models.fracturedWall = { pieces: () => null, register() {}, strike: () => null, update() {}, changed: () => false, cut: () => () => {}, restore() {}, collapse() {} };
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.5, 5), 12, 3000000);
  for (let i = 0; i < 100; i++) RC.buildingDamage.update(0.05);
  assert.ok(RC.buildingDamage.fallen(house));
  assert.strictEqual(lining.geometry, whole, 'nobody sees these');
  const copy = RC.buildingDamage.indoors(house);
  assert.ok(copy, 'the copy is shown');
  copy.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(0.1, 1.5, 20), new THREE.Vector3(0, 0, -1));
  assert.strictEqual(ray.intersectObject(copy, true).length, 0, 'open where the wall is');
  /* a car takes more of the front wall away: the ruin's queue of cuts */
  RC.models.fracturedWall.punch = () => {};
  RC.buildingParts = { hit: () => ({ boxes: [[-2, 2, 0, 3, 3, 5]], debris: [] }) };
  RC.buildingDamage.breach(house, { x0: -2, x1: 2, z0: 3.5, z1: 4.5 }, { x: 0, z: 4, nx: 0, nz: 1 }, { x: 0, z: -9 });
  for (let i = 0; i < 100; i++) RC.buildingDamage.update(0.05);
  assert.strictEqual(lining.geometry, whole, 'nobody sees these still');
});

test('a mesh changed while a cut is under way is cut again, and the rest is kept', () => {
  const { RC, THREE, scene, solid } = town();
  const house = solid('house', 0, { x: 10, z: 8, height: 6 });
  house.userData.floorY = 0;
  const wall = (width, z) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 6).translate(0, 3, z), new THREE.MeshBasicMaterial());
    house.add(mesh);
    return mesh;
  };
  const first = wall(10, 3.9), second = wall(10, 4);
  RC.car = { groundHeight: () => 0 };
  RC.models.exposedRoom = { create: () => null };
  RC.rotorStrike = { update() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {} };
  RC.models.fracturedWall = { pieces: () => null, register() {}, strike: () => null, update() {}, changed: () => false, cut: () => () => {}, restore() {}, collapse() {}, punch() {} };
  RC.buildingParts = { hit: () => ({ boxes: [[-2, 2, 0, 3, 3, 5]], debris: [] }) };
  RC.buildingParts.loads = () => [];
  /* someone else makes the first wall anew once it is cut and the cut is at the second */
  let reached = false, changed = false;
  const watch = (mesh, then) => {
    const update = mesh.updateWorldMatrix;
    mesh.updateWorldMatrix = function (up, down) { then(); return update.call(this, up, down); };
  };
  watch(first, () => { reached = true; });
  watch(second, () => {
    if (!reached || changed) return;
    changed = true;
    first.geometry = new THREE.PlaneGeometry(12, 6).translate(0, 3, 3.9);
  });
  RC.buildingDamage.breach(house, { x0: -2, x1: 2, z0: 3.5, z1: 4.5 }, { x: 0, z: 4, nx: 0, nz: 1 }, { x: 0, z: -9 });
  for (let i = 0; i < 100; i++) RC.buildingDamage.update(0.05);
  assert.ok(changed, 'the wall was made anew during the cut');
  house.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(0.1, 1.5, 20), new THREE.Vector3(0, 0, -1));
  assert.strictEqual(ray.intersectObjects([first, second]).length, 0, 'both walls are open');
  first.geometry.computeBoundingBox();
  assert.ok(Math.abs(first.geometry.boundingBox.max.x - 6) < 0.01, 'the new wall was the one cut');
});

function blownHouse(meanwhile) {
  const { context, RC, THREE, scene, solid } = town();
  ['collapse-interiors', 'roof-debris'].forEach(name =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/models', name + '.js'), 'utf8'), context));
  /* a frame is over after one step of the work */
  let now = 0;
  context.performance = { now: () => now += 100 };
  const house = solid('house', 0, { x: 10, z: 8, height: 6 });
  house.userData.floorY = 0;
  house.add(new THREE.Mesh(new THREE.PlaneGeometry(10, 6).translate(0, 3, 4), new THREE.MeshBasicMaterial()));
  const inside = new THREE.Group(), floor = new THREE.Group();
  for (let i = 0; i < 20; i++) {
    floor.add(new THREE.Mesh(new THREE.BoxGeometry().translate(0, 1, 0), new THREE.MeshBasicMaterial()));
  }
  inside.add(floor);
  scene.add(inside);
  RC.homes = { list: [{ shell: house, inside, upper: [] }] };
  RC.car = { groundHeight: () => 0 };
  RC.models.exposedRoom = { create: () => null };
  RC.rotorStrike = { update() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {} };
  RC.models.fracturedWall = { pieces: () => null, register() {}, strike: () => null, update() {}, changed: () => false, cut: () => () => {}, restore() {}, collapse() {} };
  if (meanwhile) meanwhile(RC.homes.list[0], floor);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.5, 5), 12, 3000000);
  for (let i = 0; i < 20000 && !RC.buildingDamage.fallen(house); i++) RC.buildingDamage.update(0.05);
  assert.ok(RC.buildingDamage.fallen(house));
  return { RC, scene, house };
}

test('the rooms a house breaks open on are there with the break, not frames later', () => {
  const { RC, house } = blownHouse();
  assert.ok(RC.buildingDamage.indoors(house), 'shown in the step that brings the house down');
});

test('rooms made anew while the break is being cut are the ones shown', () => {
  let made;
  const { RC, scene } = blownHouse((home, floor) => {
    const mesh = floor.children[5], geometry = mesh.geometry;
    Object.defineProperty(mesh, 'geometry', { configurable: true, get() {
      if (!made) {
        made = home.inside;                      /* cloning reads this too */
        made = home.inside.clone();
        home.inside.parent.add(made);
        home.inside = made;
      }
      return geometry;
    } });
  });
  for (let i = 0; i < 200; i++) RC.buildingDamage.update(0.05);
  const shown = scene.getObjectByName('exposed-inside');
  assert.ok(made && shown);
  assert.ok(shown.children.every(m => m.userData.source.parent.parent === made));
});

test('a blast as wide as the warhead leaves nothing standing of the nearest building only', () => {
  const { context, RC, THREE, solid } = town();
  ['collapse-interiors', 'roof-debris'].forEach(name =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/models', name + '.js'), 'utf8'), context));
  RC.car = { groundHeight: () => 0 };
  RC.models.exposedRoom = { create: () => null };
  RC.rotorStrike = { update() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {} };
  RC.models.fracturedWall = { pieces: () => null, register() {}, strike: () => null, update() {}, changed: () => false, cut: () => () => {}, restore() {}, collapse() {} };
  const near = solid('house', 0, { x: 30, z: 30, height: 12 });
  const far = solid('house', 100, { x: 30, z: 30, height: 12 });
  /* too weak to bring a wall down by its load: only the reach counts */
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.5, 25), 520, 40000);
  for (let i = 0; i < 20000 && !RC.buildingDamage.fallen(near); i++) RC.buildingDamage.update(0.05);
  assert.ok(RC.buildingDamage.fallen(near), '10 m from its wall');
  assert.ok(!RC.buildingDamage.fallen(far), 'beyond the inner ring');
});

test('a house a warhead razes starts down in sections at once, and is cut for real later', () => {
  const { context, RC, THREE, solid } = town();
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/models/warhead-collapse.js'), 'utf8'), context);
  const house = solid('house', 0, { x: 10, z: 8, height: 9 });
  house.userData.storeys = 3;
  house.userData.wallHeight = 9;
  house.userData.floorY = 0;
  const walls = new THREE.Mesh(new THREE.BoxGeometry(10, 9, 8).translate(0, 4.5, 0),
    new THREE.MeshBasicMaterial());
  house.add(walls);
  RC.car = { groundHeight: () => 0 };
  RC.rotorStrike = { update() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {} };
  RC.models.fracturedWall = { pieces: () => null, register() {}, clear() {}, strikeSoon() {}, update() {},
    clip: poly => poly, changed: () => false };
  /* a machine that gets no further with the real cut in this frame */
  let late = 0;
  context.performance = { now: () => (late += 100) };
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.5, 5), 40, 5e7);
  RC.buildingDamage.update(0.05);
  assert.strictEqual(walls.layers.mask, 0, 'the walls as built are not drawn');
  assert.ok(house.children.some(o => o !== walls && o.isGroup), 'its sections are');
});
