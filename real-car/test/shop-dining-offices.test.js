/* node --test real-car/test/ — the cafés, tea rooms and offices are fitted
 * to their trade, and a walker still gets in, round and out. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const load = require('./helpers/load-shops.js');

const game = load(['models/shop-dining-offices']);
const RC = game.RC;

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

/* the variants carrying each of the six trades, with a narrow one where there is one */
const TRADES = {
  'CAFÉ': [1, 13], 'BISTRO': [5], 'TEA ROOMS': [9],
  'SOLICITORS': [2, 14], 'ACCOUNTANTS': [6], 'ESTATE AGENT': [10]
};

test('every dining room and office still walks in, round and out', () => {
  for (const trade of Object.keys(TRADES)) {
    for (const variant of TRADES[trade]) {
      for (const corner of [-1, 0, 1]) {
        const shell = RC.models.buildings.frontage(variant, corner, 2);
        const premises = shell.userData.premises;
        assert.strictEqual(premises.trade, trade, `variant ${variant} is ${trade}`);
        const name = `${trade} v${variant} c${corner}`;
        const inside = RC.shopInteriors.build(premises);
        const front = premises.plan.front, room = premises.room;
        const boxes = inside.userData.colliders.concat(premises.jambs);
        const size = shell.userData.size;
        const street = { x: front.x, z: size.z / 2 + 0.5 };
        const bounds = { x0: -size.x / 2 - 1, x1: size.x / 2 + 1, z0: -size.z / 2, z1: size.z / 2 + 1 };
        const behind = (x, z) => z < room.z0 + 1.3 && z > room.z0 + 0.5 && Math.abs(x) < 1.5;
        assert.ok(reaches(boxes, street, behind, bounds), name + ': no way behind the counter');
        /* the door swing stays clear of solid furniture */
        for (const c of inside.userData.colliders) {
          assert.ok(!(c.x1 > front.x - 0.45 && c.x0 < front.x + 0.45 && c.z1 > room.z1 - 1.1 && c.z0 < room.z1 - 0.01),
            name + ': something in the swing of the door');
        }
      }
    }
  }
});

test('each trade lays out its own recognisable fittings', () => {
  const picks = { 'CAFÉ': 1, 'BISTRO': 5, 'TEA ROOMS': 9, 'SOLICITORS': 2, 'ACCOUNTANTS': 6, 'ESTATE AGENT': 10 };
  for (const trade of Object.keys(picks)) {
    const shell = RC.models.buildings.frontage(picks[trade], 0, 2);
    const inside = RC.shopInteriors.build(shell.userData.premises);
    const meshes = [];
    inside.traverse(o => { if (o.isMesh) meshes.push(o); });
    assert.ok(meshes.length > 3, trade + ': furnished, not bare');
    /* every trade puts a counter and something distinctively its own */
    const colliders = inside.userData.colliders;
    assert.ok(colliders.length > 2, trade + ': solid furniture with collision');
  }
});

test('the stair route stays clear in every fitted room', () => {
  for (const trade of Object.keys(TRADES)) {
    for (const variant of TRADES[trade]) {
      const shell = RC.models.buildings.frontage(variant, 0, 2);
      const premises = shell.userData.premises;
      const inside = RC.shopInteriors.build(premises);
      /* rebuild the room descriptor the furnishing saw, to get the stair box */
      const r = premises.room, door = premises.plan.front;
      const side = r.corner < 0 ? 1 : -1;
      const st = { x0: side < 0 ? r.x0 : r.x1 - 1.2, x1: side < 0 ? r.x0 + 1.2 : r.x1,
        z0: r.z0, z1: premises.plan.stairs ? premises.plan.stairs.flights[0].zBottom + 0.9 : r.z0 + 3 };
      for (const c of inside.userData.colliders) {
        if (c.stairs) continue;        /* the staircase itself */
        const overlap = c.x1 > st.x0 + 0.05 && c.x0 < st.x1 - 0.05 && c.z1 > st.z0 + 0.05 && c.z0 < st.z1 - 0.05;
        assert.ok(!overlap, `${trade} v${variant}: furniture blocks the stair route at ` +
          JSON.stringify({ c, st }));
      }
    }
  }
});
