/* node --test — upper floors and stairs: what still has a wall under it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console: { warn() {} } };
game.window = game.self = game;
vm.createContext(game);
for (const name of ['residential-parts', 'residential-spans', 'residential-stairs']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models', name + '.js'), 'utf8'), game);
}
const { residentialParts: parts, residentialSpans: spans, residentialStairs: stairs } = game.RC.models;

/* 10 by 8 m, three floors, the stairs against the west wall */
const outline = [[-5, 4], [5, 4], [5, -4], [-5, -4]];
const flight = (from, to) => ({ x0: -4.9, x1: -3.95, zBottom: 3, zTop: -0.6, from, to, steps: 14 });
const plan = { outline, floor: 0.3, levels: [0, 2.8, 5.6], well: [-4.9, -3.95, -0.6, 3],
  stairs: { side: -1, flights: [flight(0, 2.8), flight(2.8, 5.6)] } };

function house(timber) {
  const structure = parts.register({ outline, floor: 0.3, storey: 2.8, top: 8.7, windows: [], timber });
  const floors = spans.register(plan), flights = stairs.register(plan);
  const fallen = () => stairs.fallen(flights, floors, (wall, z0, z1, y) => spans.bears(structure, wall, z0, z1, y));
  /* the foot of a wall at x, along the whole of it */
  const breakFoot = x => parts.strike(structure, [x - 0.5, x + 0.5, 0.5, 1.2, -4, 4], 1e7);
  return { floors, flights, fallen, breakFoot };
}

for (const timber of [true, false]) {
  const name = timber ? 'timber' : 'masonry';

  test(name + ': nothing falls from a whole house', () => {
    assert.strictEqual(house(timber).fallen().length, 0);
  });

  test(name + ': one side broken, the other side of each floor stands', () => {
    const h = house(timber);
    h.breakFoot(5);
    h.fallen();
    assert.ok(h.floors.filter(s => s.wall > 0).every(s => s.gone), 'the east half is down');
    assert.ok(h.floors.filter(s => s.wall < 0).every(s => !s.gone), 'the west half stands');
    assert.ok(h.flights.every(f => !f.gone), 'and the stairs on it');
    assert.ok(spans.at(h.floors, 1, 2, 0).gone);
    assert.ok(!spans.at(h.floors, 1, -2, 0).gone);
    h.breakFoot(-5);
    h.fallen();
    assert.ok(h.floors.every(s => s.gone) && h.flights.every(f => f.gone), 'then the rest');
  });
}

test('no floor is laid over the stair well', () => {
  assert.strictEqual(spans.at(house(true).floors, 1, -4.4, 1), null);
});

test('he is kept off a floor that has gone, and is not left standing where it was', () => {
  const game = { window: null, THREE: require('../js/vendor/three.min.js') };
  game.window = game;
  game.RC = {};
  vm.createContext(game);
  for (const name of ['models/house-stairs', 'homes']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
  }
  const { RC, THREE } = game;
  const up = { levels: plan.levels, flights: plan.stairs.flights, side: -1 };
  const shell = new THREE.Group();
  shell.userData = { plan: { outline, floorY: 0.3, front: { x: 0, z: 4 }, stairs: up }, floorY: 0.3,
    frontDoor: { angle: 1.65, maxAngle: 1.65, opening: { x: 0, z: 4 } } };
  shell.updateMatrixWorld(true);
  RC.homes.add('h', 'house', shell);
  const home = RC.homes.list[0], room = { colliders: [], doors: [], floorY: 0.3, height: 2.6 };
  home.inside = { userData: room };
  home.upper = [null, { userData: room }, { userData: room }];
  let broken = false;
  RC.buildingDamage = { openings: () => null, fallen: () => false, furnished: () => false,
    floorGone: (body, level, x) => broken && x > 0, flightGone: () => false };
  const at = { x: -4.4, z: 3.3 };
  function walk(x, z) {
    for (let i = 0; i < 400 && Math.hypot(x - at.x, z - at.z) > 0.05; i++) {
      const far = Math.hypot(x - at.x, z - at.z);
      const to = { x: at.x + (x - at.x) / far * 0.04, z: at.z + (z - at.z) / far * 0.04 };
      RC.homes.move({ x: at.x, z: at.z }, to);
      Object.assign(at, to);
    }
  }
  walk(-4.4, -1.2);
  assert.strictEqual(RC.homes.level(), 1, 'up the stairs');
  walk(2, -1.2);
  assert.ok(Math.abs(at.x - 2) < 0.1, 'across the whole floor');
  broken = true;
  walk(2.5, -1.2);
  assert.strictEqual(RC.homes.level(), 0, 'what was under him went');
  Object.assign(at, { x: -4.4, z: 3.3 });
  broken = false;
  walk(-4.4, -1.2);
  broken = true;
  walk(3, -1.2);
  assert.ok(at.x < 0.1, 'no stepping off the edge: ' + at.x);
  assert.strictEqual(RC.homes.level(), 1);
});
