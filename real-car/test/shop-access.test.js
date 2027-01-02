/* node --test real-car/test/ — every shop in the town can be walked into:
 * from the pavement through its door to behind the counter, and out. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const load = require('./helpers/load-shops.js');

const game = load();
const RC = game.RC, THREE = game.THREE;

/* a walker of half-width 0.19 over the plan, in 10 cm steps */
function reaches(boxes, from, want, bounds) {
  const R = 0.2, S = 0.1;
  const free = (x, z) => !boxes.some(b => x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R);
  const key = (i, j) => i + ',' + j, seen = new Set(), todo = [[Math.round(from.x / S), Math.round(from.z / S)]];
  while (todo.length) {
    const [i, j] = todo.pop(), x = i * S, z = j * S;
    if (seen.has(key(i, j)) || x < bounds.x0 || x > bounds.x1 || z < bounds.z0 || z > bounds.z1 || !free(x, z)) continue;
    if (want(x, z)) return true;
    seen.add(key(i, j));
    todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  return false;
}

test('every form has a door from the pavement to behind its counter', () => {
  for (let variant = 0; variant < 16; variant++) {
    for (const corner of [-1, 0, 1]) {
      const shell = RC.models.buildings.frontage(variant, corner, 2);
      const premises = shell.userData.premises, name = `variant ${variant}, corner ${corner}`;
      const inside = RC.shopInteriors.build(premises), front = premises.plan.front, room = premises.room;
      const boxes = inside.userData.colliders.concat(premises.jambs);
      const size = shell.userData.size;
      const street = { x: front.x, z: size.z / 2 + 0.5 };
      const bounds = { x0: -size.x / 2 - 1, x1: size.x / 2 + 1, z0: -size.z / 2, z1: size.z / 2 + 1 };
      const behind = (x, z) => z < room.z0 + 1.3 && z > room.z0 + 0.5 && Math.abs(x) < 1.5;
      assert.ok(reaches(boxes, street, behind, bounds), name + ': no way behind the counter');
      /* and only by the door: with it shut off nothing gets in */
      const shut = boxes.concat({ x0: front.x - 0.5, x1: front.x + 0.5, z0: front.z - 0.1, z1: front.z });
      assert.ok(!reaches(shut, street, (x, z) => z < room.z1 - 0.5 && Math.abs(x) < size.x / 2 - 0.8, bounds), name + ': a gap beside the door');
      assert.ok(shell.levels.every(l => l.object.getObjectByName('front-door')), name + ': a leaf at every detail');
      for (const c of inside.userData.colliders) {
        assert.ok(!(c.x1 > front.x - 0.45 && c.x0 < front.x + 0.45 && c.z1 > room.z1 - 1.1 && c.z0 < room.z1 - 0.01),
          name + ': something in the swing of the door');
      }
    }
  }
});

test('a registered shop is premises, not a home, and its door works', () => {
  const shell = RC.models.buildings.frontage(1, 1, 2), added = [];
  RC.homes = { add: (id, kind, s) => added.push([id, kind, s]) };
  assert.ok(RC.shopAccess.register('shop 1,2', shell, shell.userData.premises));
  assert.deepStrictEqual(added.map(a => a.slice(0, 2)), [['shop 1,2', 'shop']]);
  assert.ok(shell.userData.plan.commercial);
  const door = shell.userData.frontDoor;
  door.angle = door.maxAngle;
  assert.ok(shell.levels.every(l => l.object.getObjectByName('front-door').rotation.y === door.maxAngle));
});

test('every frontage in the world inventory registers a commercial room', () => {
  const world = load(['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements',
    'data/pois', 'world/city-lots', 'homes']), RC = world.RC;
  const placements = RC.data.placements.filter(p => p.model === 'buildings.frontage');
  assert.ok(placements.length > 0);
  const ids = new Set();
  placements.forEach(p => {
    const shell = RC.models.buildings.frontage(p.variant, p.corner, p.apron);
    shell.position.set(p.x, 0, p.z);
    shell.rotation.y = p.rotationY || 0;
    const id = 'shop ' + p.x + ',' + p.z;
    assert.ok(RC.shopAccess.register(id, shell, shell.userData.premises), id);
    const home = RC.homes.list.find(h => h.id === id);
    assert.ok(home && home.commercial, id);
    assert.ok(home.shell.userData.frontDoor, id);
    assert.ok(home.front && home.shell.userData.premises.room, id);
    ids.add(id);
  });
  assert.strictEqual(ids.size, placements.length, 'stable, unique placement IDs');
  assert.strictEqual(RC.homes.list.filter(h => h.commercial).length, placements.length);
});

test('a module can furnish its own trade', () => {
  let got = null;
  RC.shopInteriors.dress('BOOKS', room => { got = room; room.put(1, 1, 1, '#fff', 0, 0, 0, true); });
  const shell = RC.models.buildings.frontage(8, 0, 2);
  assert.strictEqual(shell.userData.premises.trade, 'BOOKS');
  const inside = RC.shopInteriors.build(shell.userData.premises);
  assert.ok(got && got.swing && got.stairs);
  assert.ok(inside.userData.colliders.some(c => c.x0 === -0.5 && c.x1 === 0.5));
});

test('a shop\'s fittings sit in one ground floor, where a ruin and a breach cut them', () => {
  const premises = RC.models.buildings.frontage(1, 1, 2).userData.premises;
  const inside = RC.shopInteriors.build(premises);
  assert.strictEqual(inside.children.length, 1);
  assert.ok(inside.children[0].children.length > 5 && inside.children[0].children.every(m => m.isMesh));
});
