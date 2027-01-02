/* node --test real-car/test/ — from reception up the hospital's stairs to the
 * top floor and back. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('he walks to the top floor and back, and not through walls', () => {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    { window: { RC }, RC, THREE, performance });
  const h = RC.hospitalFloors, world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  building.position.set(100, 0, 50);
  world.add(building);
  h.scene = { getObjectByName: () => world };
  const at = { x: 100, z: 70 };
  const go = (x, z) => {
    for (let n = 0; n < 2000; n++) {
      const dx = 100 + x - at.x, dz = 50 + z - at.z, d = Math.hypot(dx, dz);
      if (d < 0.05) break;
      const from = { x: at.x, z: at.z }, k = Math.min(0.1, d) / d;
      at.x += dx * k;
      at.z += dz * k;
      h.move(from, at);
    }
    return [at.x - 100, at.z - 50, h.height].map(v => Math.round(v * 10) / 10);
  };
  go(0, 17.5);
  assert.ok(h.active, 'through the door behind reception');
  for (let floor = 1; floor <= 5; floor++) {
    go(-1.5, 17);
    go(-1.5, 12);
    go(1.5, 12);
    assert.deepStrictEqual(go(1.5, 17.2), [1.5, 17.2, floor * 4]);
  }
  go(-12, 17.8);
  assert.deepStrictEqual(go(-12, 23), [-12, 23, 20], 'into a room by its door');
  assert.ok(go(-12, 30)[1] < 24.5, 'the outside wall holds');
  go(-12, 17.8);
  go(1.5, 17.8);
  for (let floor = 4; floor >= 0; floor--) {
    go(1.5, 17);
    go(1.5, 12);
    go(-1.5, 12);
    assert.strictEqual(go(-1.5, 17.2)[2], floor * 4);
  }
  go(0, 18);
  go(0, 21);
  assert.strictEqual(h.active, false, 'back in reception');
  assert.strictEqual(h.rooms.length, 80);
});

test('wherever he crosses the stair door, he can walk on and back out', () => {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    { window: { RC }, RC, THREE, performance });
  const h = RC.hospitalFloors, world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  world.add(building);
  h.scene = { getObjectByName: () => world };
  const walk = (at, dx, dz, n) => {
    for (let i = 0; i < n; i++) {
      const from = { x: at.x, z: at.z };
      at.x += dx;
      at.z += dz;
      h.move(from, at);
    }
    return at;
  };
  /* reception's walls nudge him off the jamb, so a step can aim wider than it
     lands, or leave him already a little way in */
  for (const [from, to] of [[[1.1, 19.23], [1.36, 19.15]], [[-1.34, 19.17], [-1.4, 19.1]]]) {
    h.reset();
    const pos = { x: to[0], z: to[1] };
    assert.ok(h.move({ x: from[0], z: from[1] }, pos) && h.active, 'caught at ' + from);
  }
  /* walking straight out a little wide of the door */
  for (const side of [-1, 1]) {
    h.reset();
    const at = walk({ x: 0, z: 19.4 }, 0, -0.07, 25);
    walk(at, side * 0.07, 0, 19);
    assert.ok(Math.abs(at.x) > 1.2 && walk(at, 0, 0.07, 60).z > 19.2, 'round the jamb: ' + at.x + ' ' + at.z);
  }
  /* straight and aslant, both jambs */
  for (const x of [-1.24, -1.18, -0.6, 0, 0.6, 1.18, 1.24]) {
    for (const slant of [-0.05, 0, 0.05]) {
      h.reset();
      const at = walk({ x: x - slant * 3, z: 19.4 }, slant, -0.07, 3);
      walk(at, 0, -0.07, 20);
      assert.ok(h.active && at.z < 18, 'in at ' + x + ' ' + slant + ': ' + at.z);
      walk(at, 0, 0.07, 30);
      assert.ok(!h.active && at.z > 19.2, 'out at ' + x + ' ' + slant + ': ' + at.z);
    }
  }
});

/* a hospital whose east end is down to `east` storeys */
function broken(origin) {
  const ox = origin ? origin.x : 0, oz = origin ? origin.z : 0;
  const RC = { car: { groundHeight: () => 0 }, weapons: { harm: [], playerBlastHarm(d) { this.harm.push(d); } } };
  const state = { east: null, version: 0 };
  RC.buildingDamage = {
    version: () => state.version,
    storeysAt: (b, x) => state.east === null ? null : x - b.position.x > 5 ? state.east : 6,
    footprint: () => null
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    { window: { RC }, RC, THREE, performance });
  const scene = new THREE.Scene(), world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  building.position.set(ox, 0, oz);
  world.add(building);
  scene.add(world);
  const h = RC.hospitalFloors, pos = new THREE.Vector3(ox, 0, oz + 20), player = { pos, mode: 'foot' };
  const go = (x, z) => {
    const tx = ox + x, tz = oz + z;
    for (let n = 0; n < 2000 && Math.hypot(tx - pos.x, tz - pos.z) >= 0.05; n++) {
      const from = { x: pos.x, z: pos.z }, k = Math.min(0.1 / Math.hypot(tx - pos.x, tz - pos.z), 1);
      pos.x += (tx - pos.x) * k;
      pos.z += (tz - pos.z) * k;
      h.move(from, pos);
    }
    h.update(scene, player, 0.05);
  };
  const collapse = east => { state.east = east; state.version++; for (let n = 0; n < 40; n++) h.update(scene, player, 0.05); };
  const bounds = k => {
    const box = new THREE.Box3();
    const floor = world.getObjectByName('hospital-floor-' + k);
    floor.updateMatrixWorld(true);
    floor.traverse(o => { if (o.isMesh && o.geometry.attributes.position.count) box.expandByObject(o); });
    return box;
  };
  const reach = k => bounds(k).max.x - ox; /* how far east storey k's meshes go */
  const minReach = k => bounds(k).min.x - ox;
  h.scene = scene;
  const climb = () => {               /* to the first floor, then out to the east */
    go(0, 17.5); go(-1.5, 17); go(-1.5, 12); go(1.5, 12); go(1.5, 17.2); go(1.5, 17.8);
  };
  return { RC, h, pos, go, collapse, reach, minReach, climb, update: () => h.update(scene, player, 0.05) };
}

test('the floors over a fallen part go with it and come back with the rebuild', () => {
  const t = broken();
  t.climb();
  for (let i = 0; i < 6; i++) t.update();
  assert.ok(t.reach(1) > 29);
  t.go(-10, 17.8);
  t.collapse(1);                      /* only the ground floor is left out east */
  for (let i = 0; i < 6; i++) t.update();
  assert.ok(t.h.upstairs, 'he is clear of it and can still get down');
  assert.ok(t.reach(1) < 8, 'nothing of floor 1 out east: ' + t.reach(1));
  assert.ok(t.reach(0) > 2);
  t.go(12, 17.8);
  assert.ok(t.pos.x < 8, 'no walking into the air');
  t.collapse(null);
  for (let i = 0; i < 6; i++) t.update();
  assert.ok(t.reach(1) > 29, 'rebuilt');
  t.go(12, 17.8);
  assert.ok(t.pos.x > 11);
});

test('pruning keeps the supported side when the hospital is away from the origin', () => {
  const t = broken({ x: 100, z: 50 });
  t.climb();
  for (let i = 0; i < 6; i++) t.update();
  t.go(-10, 17.8);
  t.collapse(1);
  for (let i = 0; i < 6; i++) t.update();
  assert.ok(t.reach(1) < 8, 'the unsupported east end is cut: ' + t.reach(1));
  assert.ok(t.minReach(1) < -20, 'the supported west rooms remain: ' + t.minReach(1));
});

test('upstairs where it falls, he ends up hurt on the ground outside', () => {
  const t = broken();
  t.climb();
  t.go(12, 17.8);
  assert.strictEqual(t.h.height, 4);
  t.collapse(0);
  assert.strictEqual(t.h.active, false);
  assert.ok(Math.abs(t.pos.z) >= 28 || Math.abs(t.pos.x) >= 33, 'outside: ' + t.pos.x + ',' + t.pos.z);
  assert.strictEqual(t.RC.weapons.harm.length, 1);
});

test('each flight gives the feet its treads, up to the landing', () => {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    { window: { RC }, RC, THREE, performance });
  const h = RC.hospitalFloors, world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  world.add(building);
  h.scene = { getObjectByName: () => world };
  assert.strictEqual(h.stairAt(-1.5, 15), null, 'he is not indoors');
  /* somebody else, by their own height: the first flight and the one above it */
  for (const [x, y, base, dz] of [[-1.5, 0.9, 0, -1], [1.5, 2.9, 2, 1], [-1.5, 5, 4, -1]]) {
    const f = h.stairAt(x, 14, y);
    assert.deepStrictEqual([f.base, f.dz], [base, dz]);
    assert.strictEqual(f.height(0), base);
    assert.strictEqual(f.height(f.steps), base + 2);
    for (let i = 1; i < f.steps; i++) {
      const up = f.height(i) - f.height(i - 1);
      assert.ok(up > 0.05 && up < 0.2, 'riser ' + i + ': ' + up);
      /* the middle of the tread lies on the slope he is carried up */
      const z = f.z + f.dz * (i - 0.5) * f.run, ramp = h.stand(x, z, f.height(i));
      assert.ok(Math.abs(ramp - f.height(i)) < 0.03, 'tread ' + i + ': ' + ramp + ' ' + f.height(i));
    }
  }
  assert.strictEqual(h.stairAt(0, 11.5, 2), null, 'the half landing is flat');
});

test('a flight that has come down is not drawn, and comes back with the rebuild', () => {
  const RC = { car: { groundHeight: () => 0 } };
  const state = { version: 0, boxes: [] };
  RC.buildingDamage = {
    version: () => state.version,
    storeysAt: () => null,          /* every storey stands */
    footprint: () => null
  };
  /* what js/models/civic-fittings.js says has come down */
  RC.models = { civicFittings: { fallen: () => state.boxes, surfaceGone: () => false } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    { window: { RC }, RC, THREE, performance });
  const scene = new THREE.Scene(), world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  world.add(building);
  scene.add(world);
  const h = RC.hospitalFloors, pos = new THREE.Vector3(0, 0, 20), player = { pos, mode: 'foot' };
  h.scene = scene;
  const go = (x, z) => {
    const tx = x, tz = z;
    for (let n = 0; n < 2000 && Math.hypot(tx - pos.x, tz - pos.z) >= 0.05; n++) {
      const from = { x: pos.x, z: pos.z }, k = Math.min(0.1 / Math.hypot(tx - pos.x, tz - pos.z), 1);
      pos.x += (tx - pos.x) * k;
      pos.z += (tz - pos.z) * k;
      h.move(from, pos);
    }
    h.update(scene, player, 0.05);
  };
  const drawn = k => {
    let n = 0;
    world.getObjectByName('hospital-floor-' + k).traverse(o => {
      if (o.isMesh && o.geometry.attributes.position) n += o.geometry.attributes.position.count;
    });
    return n;
  };
  const settle = () => { for (let i = 0; i < 6; i++) h.update(scene, player, 0.05); };
  go(0, 17.5); go(-1.5, 17);       /* in through reception, onto the stairs */
  settle();
  assert.ok(h.active, 'he is inside');
  const whole = drawn(0);
  assert.ok(whole > 0, 'the ground floor is drawn: ' + whole);
  /* the left flight of the ground storey comes down */
  state.boxes = [[-3, -0.15, 0.02, 3.1, 12.9, 16.4]];
  state.version++;
  settle();
  const gone = drawn(0);
  assert.ok(gone < whole, 'the fallen flight is not drawn: ' + gone + ' of ' + whole);
  assert.ok(drawn(1) > 0, 'the floors above still stand');
  /* rebuilt, it is all back */
  state.boxes = [];
  state.version++;
  settle();
  assert.strictEqual(drawn(0), whole, 'the flight is drawn again');
});

test('only what can be seen is drawn: other floors from the stairs, the town from a way out', () => {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    { window: { RC }, RC, THREE, performance });
  const h = RC.hospitalFloors, scene = new THREE.Scene(), world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  building.position.set(100, 0, 50);
  world.add(building);
  scene.add(world);
  const player = { mode: 'foot', pos: { x: 100, z: 70 } };
  const go = (x, z) => {
    for (let n = 0; n < 2000; n++) {
      const dx = 100 + x - player.pos.x, dz = 50 + z - player.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.05) break;
      const from = { x: player.pos.x, z: player.pos.z }, k = Math.min(0.1, d) / d;
      player.pos.x += dx * k;
      player.pos.z += dz * k;
      h.move(from, player.pos);
    }
    h.update(scene, player, 0.05);
  };
  const fitted = () => [0, 1, 2].map(k =>
    scene.getObjectByName('hospital-floor-' + k).getObjectByName('hospital-fittings').visible);
  const ways = (x, y, z) => h.shelter(new THREE.Vector3(100 + x, y, 50 + z));

  h.scene = scene;
  go(0, 17.5);
  go(-1.5, 17);
  assert.strictEqual(ways(-1.5, 2, 15).openings.length, 1, 'no window in the stair hall');
  assert.ok(ways(-1.5, 2, 15).openings[0].containsPoint(new THREE.Vector3(100, 1, 69.2)), 'the door to reception');
  assert.strictEqual(ways(0, 2, 22), null, 'in reception the town is drawn');
  go(-1.5, 12);
  go(1.5, 12);
  assert.deepStrictEqual(fitted(), [true, true, true], 'on the stairs');
  go(1.5, 17.8);
  go(12, 17.8);
  assert.strictEqual(h.height, 4);
  assert.deepStrictEqual(fitted(), [false, true, false], 'in the first floor corridor');
  assert.ok(scene.getObjectByName('hospital-floor-2').visible, 'its walls still stand there');
});

test('its floors are made a slice a frame on the way there, before they are seen', () => {
  const RC = {};
  let now = 0;
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    /* each look at the clock costs a slice: one step a frame */
    { window: { RC }, RC, THREE, performance: { now: () => now += 10 } });
  const h = RC.hospitalFloors, world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  world.add(building);
  const scene = { getObjectByName: () => world }, player = { mode: 'drive', pos: { x: 0, z: 80 } };
  const made = () => world.getObjectByName('hospital-floors');
  let frames = 0;
  do { h.update(scene, player, 0.016); frames++; } while (made().children.length < 6 && frames < 200);
  assert.strictEqual(made().children.length, 6);
  assert.ok(frames > 12, 'not all at once: ' + frames);
  assert.strictEqual(made().visible, false, 'not drawn from that far');
  player.pos.z = 40;
  h.update(scene, player, 0.016);
  assert.strictEqual(made().visible, true);
});
