/* node --test real-car/test/ — the shops that sell goods: their stock leaves
 * the way behind the counter, the door and the stairs clear. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const load = require('./helpers/load-shops.js');

const game = load(['models/shop-retail']);
const RC = game.RC;
const TRADES = { BAKERY: 0, CHEMIST: 4, BOOKS: 8, GROCER: 3, HARDWARE: 7, GREENGROCER: 11 };

function reaches(boxes, from, want, bounds) {
  const R = 0.2, S = 0.1, seen = new Set(), todo = [[Math.round(from.x / S), Math.round(from.z / S)]];
  while (todo.length) {
    const [i, j] = todo.pop(), x = i * S, z = j * S;
    if (seen.has(i + ',' + j) || x < bounds.x0 || x > bounds.x1 || z < bounds.z0 || z > bounds.z1 ||
        boxes.some(b => x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R)) continue;
    if (want(x, z)) return true;
    seen.add(i + ',' + j);
    todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  return false;
}

test('every shop with goods, wide or narrow, keeps its ways clear', () => {
  for (const [trade, first] of Object.entries(TRADES)) {
    const narrow = first % 4 === 0 ? 12 : 15;
    for (const variant of [first, narrow + (first >> 2 & 3) * 0, first + 16]) {
      for (const corner of [-1, 0, 1]) {
        const shell = RC.models.buildings.frontage(variant % 16, corner, 2), premises = shell.userData.premises;
        const name = `${premises.trade} ${variant}, corner ${corner}`;
        const inside = RC.shopInteriors.build(premises), front = premises.plan.front, room = premises.room;
        const size = shell.userData.size, colliders = inside.userData.colliders;
        const bounds = { x0: -size.x / 2 - 1, x1: size.x / 2 + 1, z0: -size.z / 2, z1: size.z / 2 + 1 };
        assert.ok(reaches(colliders.concat(premises.jambs), { x: front.x, z: size.z / 2 + 0.5 },
          (x, z) => z < room.z0 + 1.3 && z > room.z0 + 0.5 && Math.abs(x) < 1.5, bounds), name + ': counter');
        const stair = corner < 0 ? [room.x1 - 1.2, room.x1] : [room.x0, room.x0 + 1.2];
        for (const c of colliders.filter(c => !c.stairs && c.x1 - c.x0 < 5 && c.z0 > room.z0 + 0.3 && c.z1 < room.z1)) {
          assert.ok(!(c.x1 > stair[0] + 0.01 && c.x0 < stair[1] - 0.01 && c.z0 < room.z0 + 3), name + ': stairs');
          assert.ok(!(c.x1 > front.x - 1 && c.x0 < front.x + 1 && c.z1 > room.z1 - 1.5), name + ': door');
        }
      }
    }
  }
});

test('each trade shows its own goods, the same from outside', () => {
  const seen = new Set();
  for (const [trade, variant] of Object.entries(TRADES)) {
    const premises = RC.models.buildings.frontage(variant, 0, 2).userData.premises;
    assert.strictEqual(premises.trade, trade);
    const count = group => group.children.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    const inside = count(RC.shopInteriors.build(premises).children[0]), stand = RC.shopInteriors.stand(premises);
    assert.strictEqual(stand.children.length, 1);
    assert.ok(count(stand) > 3000 && count(stand) < inside, trade);
    assert.strictEqual(RC.shopInteriors.stand(premises).children[0].geometry, stand.children[0].geometry);
    seen.add(count(stand));
    assert.ok(RC.shopRetail.window(trade, 2, () => {}));
  }
  assert.strictEqual(seen.size, 6);
});

test('the shelves show through the glass until the real room stands there', () => {
  const shell = RC.models.buildings.frontage(8, 0, 2);
  RC.homes = { add: () => {} };
  RC.shopAccess.register('shop 3,4', shell, shell.userData.premises);
  const shelves = shell.levels[0].object.children[shell.levels[0].object.children.length - 1];
  shell.userData.rooms(true);           /* as js/homes.js calls it with no room drawn */
  assert.ok(shelves.visible);
  shell.userData.rooms(false);
  assert.ok(!shelves.visible);
});
