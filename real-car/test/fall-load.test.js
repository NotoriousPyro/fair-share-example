/* node --test — a falling section hits what still stands, and a floor it
 * lands on holds or gives way by what carries it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/vendor/three.min.js', 'js/models/structural-contact.js',
    'js/models/fall-load.js', 'js/structural-debris.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  return context;
}

const STANDS = part => !part.broken;

/* one bay of 4 by 4 m, two storeys of 3 m, and what the game's site does */
function house(THREE, RC, o = {}) {
  const bay = { i: 0, j: 0, x0: -2, x1: 2, z0: -2, z1: 2, top: 2, walls: {}, upper: [{}] };
  const f = { body: new THREE.Group(), storey: 3, rise: 3, bays: [bay], grid: { '0,0': bay },
    walls: [], columns: [] };
  for (const [side, ax, az, bx, bz] of [['x0', -2, -2, -2, 2], ['x1', 2, -2, 2, 2],
    ['z0', -2, -2, 2, -2], ['z1', -2, 2, 2, 2]]) {
    for (const level of [0, 1]) {
      const wall = { level, ax, az, bx, bz, taken: 0, holds: 250000,
        broken: (o.gone || []).includes(side) };
      (level ? bay.upper[0] : bay.walls)[side] = wall;
      f.walls.push(wall);
    }
  }
  if (o.column) {
    const column = { level: 0, x: 0, z: 0, taken: 0, holds: 330000, bays: [bay] };
    f.columns.push(column);
    bay.columns = [[column]];
  }
  const blows = [];
  const site = {
    around: b => RC.models.fallLoad.solids(f, b.at, b.half.length() + 1, STANDS),
    bear: (solid, energy) => { blows.push(solid.part); RC.models.fallLoad.bear(solid, energy); },
    floor: (point, energy, seen) => RC.models.fallLoad.floor(f, point, energy, seen, STANDS, false)
  };
  const floor = (x, z, y) => Math.abs(x) < 2 && Math.abs(z) < 2 && y > 3 && !(bay.smashed <= 1) ? 3 : 0;
  return { f, bay, site, floor, blows };
}

function drop(THREE, RC, at, o, h, size = [1.5, 0.3, 1.5]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size));
  mesh.position.set(...at);
  const b = RC.structuralDebris.body(mesh, Object.assign({ floor: h.floor, site: h.site }, o));
  for (let t = 0; !b.asleep && t < 10; t += 1 / 60) RC.structuralDebris.step(1 / 60);
  return mesh;
}

test('a section thrown at a standing wall stays outside it and loads it once', () => {
  const { THREE, RC } = load(), h = house(THREE, RC);
  const mesh = drop(THREE, RC, [4.5, 1.6, 0], { v: new THREE.Vector3(-8, 2, 0) }, h);
  assert.ok(mesh.position.x > 2, 'outside: ' + mesh.position.x);
  assert.deepStrictEqual(h.blows, [h.bay.walls.x1]);
  assert.ok(h.bay.walls.x1.taken > 0 && h.bay.walls.x1.taken <= 100000);
});

test('a beam from the house loads the garage wall it reaches, and no other', () => {
  const { THREE, RC } = load(), h = house(THREE, RC), garage = house(THREE, RC);
  garage.f.body.position.x = 7;
  garage.f.body.updateMatrixWorld(true);
  const weighed = [];
  h.site = RC.models.fallLoad.site(h.f, { near: () => [garage.f], stands: STANDS,
    framed: () => false, weigh: f => weighed.push(f) });
  drop(THREE, RC, [3, 1.6, 0], { v: new THREE.Vector3(8, 2, 0) }, h, [0.3, 0.3, 2]);
  assert.deepStrictEqual(weighed, [garage.f]);
  assert.deepStrictEqual(garage.f.walls.filter(w => w.taken), [garage.bay.walls.x0]);
  assert.ok(h.f.walls.every(w => !w.taken), 'clear of its own house');
});

test('a floor carried all round catches a slab and passes the load down', () => {
  const { THREE, RC } = load(), h = house(THREE, RC, { column: true });
  const mesh = drop(THREE, RC, [0, 5, 0], {}, h);
  assert.ok(mesh.position.y > 3, 'on the floor: ' + mesh.position.y);
  assert.ok(!h.bay.smashed);
  const column = h.f.columns[0];
  assert.ok(column.taken > h.bay.walls.x0.taken && h.bay.walls.x0.taken > 0, 'most on the column under it');
  assert.strictEqual(h.bay.upper[0].x0.taken, 0, 'nothing up above');
});

test('the same slab goes through a floor that has lost two walls', () => {
  const { THREE, RC } = load(), h = house(THREE, RC, { gone: ['x0', 'z0'] });
  const mesh = drop(THREE, RC, [0, 5.5, 0], {}, h, [2.5, 0.4, 2.5]);
  assert.strictEqual(h.bay.smashed, 1);
  assert.ok(mesh.position.y < 1, 'fallen on to the ground: ' + mesh.position.y);
});

/* what building-damage.js hands over: one bay of three storeys */
function frames(RC) {
  const walls = [0, 1, 2].map(level => ({ x0: { level, taken: 0, holds: 250000 } }));
  const bay = { x0: -2, x1: 2, z0: -2, z1: 2, top: 3 };
  return { walls, bay, load: RC.models.fallLoad.frames({
    wallsAt: (b, level) => walls[level] || {}, columnsAt: () => [], live: w => !w.broken,
    upright: () => true, next: () => null, sides: [], framed: () => true }) };
}

test('a floor that gave way lets a landing through to the supports below it', () => {
  const { RC } = load(), h = frames(RC);
  h.bay.smashed = 2;
  assert.strictEqual(h.load.secondary({ body: {} }, h.bay, 3, 3), true);
  assert.ok(h.walls[1].x0.taken > 0, 'the storey under the gap takes it');
  assert.strictEqual(h.walls[2].x0.taken, 0, 'not the one whose floor is gone');
});

test('bare ground takes a blow without harm', () => {
  const { RC } = load(), h = frames(RC);
  h.walls[0].x0.broken = true;
  assert.strictEqual(h.load.secondary({ body: {} }, h.bay, 1, 3), false);
});

test('a support a piece has hit does not get the same blow again from the estimate', () => {
  const { RC } = load(), h = frames(RC), wall = h.walls[0].x0;
  RC.models.fallLoad.bear({ part: wall }, 1000);
  h.load.secondary({ body: {} }, h.bay, 1, 3);
  assert.strictEqual(wall.taken, 1000);
  h.load.secondary({ body: {} }, h.bay, 1, 3);
  assert.ok(wall.taken > 1000, 'the next landing counts');
});

test('a piece comes down on the floor under a smashed one', () => {
  const { THREE, RC } = load(), h = frames(RC);
  const body = new THREE.Group();
  const floor = h.load.floorUnder({ body, rise: 3, bays: [h.bay] });
  assert.strictEqual(floor(0, 0, 7), 6);
  h.bay.smashed = 2;
  assert.strictEqual(floor(0, 0, 7), 3);
});
