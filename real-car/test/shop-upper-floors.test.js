/* node --test real-car/test/ — up the stairs of every business block, into
 * each room up there, and back down to the shop. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const load = require('./helpers/load-shops.js');

const game = load(['homes']);
const RC = game.RC, THREE = game.THREE;
/* the light baked on the households' furniture needs a page: none here */
RC.models.upperFurnishings = { themeOf: () => ({ wall: ['#ddd'], wood: '#a87' }),
  place: () => ({ group: new THREE.Group(), jobs: [], colliders: [] }), bakeJobs: () => {} };

/* a walker of half-width 0.22 over the plan, in 10 cm steps */
function reaches(boxes, from, to) {
  const R = 0.22, S = 0.1;
  const free = (x, z) => !boxes.some(b => x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R);
  const seen = new Set(), todo = [[Math.round(from.x / S), Math.round(from.z / S)]];
  while (todo.length) {
    const [i, j] = todo.pop(), x = i * S, z = j * S, key = i + ',' + j;
    if (seen.has(key) || Math.abs(x) > 8 || Math.abs(z) > 8 || !free(x, z)) continue;
    if (Math.hypot(x - to.x, z - to.z) < 0.4) return true;
    seen.add(key);
    todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  return false;
}

test('stairs lead from every shop to the rooms above it and back', () => {
  for (let variant = 0; variant < 16; variant++) {
    for (const corner of [-1, 0, 1]) {
      const name = `variant ${variant}, corner ${corner}`;
      const shell = RC.models.buildings.frontage(variant, corner, 2);
      const premises = shell.userData.premises, plan = premises.plan, stairs = plan.stairs;
      shell.updateMatrixWorld(true);
      shell.userData.plan = plan;
      shell.userData.floorY = plan.floorY;
      shell.userData.frontDoor = { angle: 1.5, maxAngle: 1.5, opening: plan.front };
      const inside = RC.shopInteriors.build(premises);
      const upper = [null];
      for (let k = 1; k < stairs.levels.length; k++) upper.push(RC.models.shopUpperFloors.build(premises, k));
      assert.strictEqual(upper.length, Math.round((shell.userData.size.height - 3.7) / 3) + 1, name);
      RC.homes.list.length = 0;
      RC.homes.clear();
      const [a, b, c] = plan.outline;
      RC.homes.list.push({ shell, walls: [{ x0: a[0], x1: b[0], z0: c[1], z1: a[1], top: 3 }], jambs: premises.jambs, front: plan.front, commercial: true,
        inside, upper });

      const f = stairs.flights[0], mid = (f.x0 + f.x1) / 2;
      const at = { x: mid, z: f.zBottom + 0.4 };
      assert.ok(reaches(inside.userData.colliders, { x: plan.front.x, z: plan.front.z - 0.4 }, at),
        name + ': no way to the foot of the stairs');
      function walk(dx, dz, metres) {
        for (let t = 0; t < metres * 30; t++) {
          const to = { x: at.x + dx / 30, z: at.z + dz / 30 };
          RC.homes.move(at, to);
          Object.assign(at, to);
        }
      }
      walk(0, -1, 0.1);
      for (let k = 1; k < stairs.levels.length; k++) {
        walk(0, -1, f.zBottom - f.zTop + 0.6);
        assert.ok(Math.abs(RC.homes.height() - stairs.levels[k]) < 0.01, name + ': up to floor ' + k);
        const floor = upper[k].userData, top = { x: at.x, z: at.z };
        for (const room of floor.rooms) {
          const goal = { x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2 };
          /* round whatever stands in the very middle */
          const near = [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]
            .some(([dx, dz]) => reaches(floor.colliders, top, { x: goal.x + dx, z: goal.z + dz }));
          assert.ok(near, name + ', floor ' + k + ': no way into the ' + room.name);
        }
        assert.strictEqual(floor.doors.length, 2, name);
        assert.ok(floor.windows.length >= 8, name + ': windows');
        if (k + 1 < stairs.levels.length) {
          /* round to the foot of the next flight, on the floor */
          const foot = { x: mid, z: f.zBottom + 0.4 };
          assert.ok(reaches(floor.colliders, top, foot), name + ': no way to the next flight');
          Object.assign(at, foot);
          walk(0, -1, 0.1);
        }
      }
      for (let k = stairs.levels.length - 2; k >= 0; k--) {
        walk(0, 1, f.zBottom - f.zTop + 0.6);
        assert.ok(Math.abs(RC.homes.height() - stairs.levels[k]) < 0.01, name + ': down to floor ' + k);
        if (k) {
          const back = { x: mid, z: f.zTop - 0.4 };
          assert.ok(reaches(upper[k].userData.colliders, at, back), name + ': no way to the flight down');
          Object.assign(at, back);
        }
      }
    }
  }
});
