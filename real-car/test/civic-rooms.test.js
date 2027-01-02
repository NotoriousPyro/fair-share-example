/* node --test real-car/test/ — the clinic and the station: in at the door,
 * up every flight, and down again. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const load = require('./helpers/load-shops.js');

const game = load(['models/house-stairs', 'models/civic-detail', 'building-access',
  'models/clinic-rooms', 'models/station-rooms', 'homes']);
const RC = game.RC, THREE = game.THREE;

function reaches(boxes, from, want, bounds) {
  const R = 0.22, S = 0.1, seen = new Set(), todo = [[Math.round(from.x / S), Math.round(from.z / S)]];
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

for (const [name, floors] of [['clinic', 2], ['station', 3]]) {
  test(`the ${name}: from outdoors to the foot of every flight, and glass to see through`, () => {
    const shell = RC.models.buildings[name](), premises = shell.userData.premises, plan = premises.plan;
    const size = shell.userData.size, stairs = plan.stairs;
    assert.strictEqual(shell.userData.doorSide, '+z');
    assert.strictEqual(stairs.levels.length, floors);
    const bounds = { x0: -size.x / 2 - 1, x1: size.x / 2 + 1, z0: -size.z / 2, z1: size.z / 2 + 1 };
    const foot = stairs.flights[0], mid = (foot.x0 + foot.x1) / 2;
    for (let k = 0; k < floors; k++) {
      const floor = premises.build(k), boxes = floor.userData.colliders.filter(c => !c.stairs || k < floors);
      /* he comes in, or off the flight below at its head */
      const start = k ? { x: mid, z: foot.zTop - 0.35 } : { x: 0, z: size.z / 2 + 0.6 };
      if (k < floors - 1) {
        assert.ok(reaches(boxes, start, (x, z) => Math.abs(x - mid) < 0.15 && z > foot.zBottom + 0.25 &&
          z < foot.zBottom + 0.5, bounds), `floor ${k}: to the flight up`);
      }
      const far = { x: size.x / 2 - 1.6, z: size.z / 4 };
      assert.ok(reaches(boxes, start, (x, z) => Math.hypot(x - far.x, z - far.z) < 1.2, bounds), `floor ${k}: across`);
      assert.ok(floor.userData.windows.length > 0, `floor ${k}: windows`);
    }
    shell.updateMatrixWorld(true);
    /* a ray through a front window meets nothing solid but glass and rooms */
    const pane = premises.panes.find(p => p.nz === 1);
    const ray = new THREE.Raycaster(new THREE.Vector3(pane.x, pane.y, size.z / 2 + 2), new THREE.Vector3(0, 0, -1));
    const first = ray.intersectObject(shell.levels[0].object, true)[0];
    assert.strictEqual(first.object.name, 'window-glass');
    assert.ok(first.object.material.transparent);
    assert.ok(!ray.intersectObject(shell.levels[0].object, true)
      .some(h => h.object.name !== 'window-glass' && h.distance < 2.5), 'a real opening');
  });

  test(`the ${name}: the door key works at its front door`, () => {
    const shell = RC.models.buildings[name](), scene = new THREE.Group();
    shell.position.set(100, 0, 100);
    shell.rotation.y = Math.PI / 2;
    scene.add(shell);
    RC.buildingAccess.register('buildings.' + name, shell);
    const front = shell.localToWorld(new THREE.Vector3(0, 0, shell.userData.size.z / 2 + 1));
    assert.strictEqual(RC.homes.action(front).text, 'Open');
  });

  test(`the ${name} registers as premises with a door`, () => {
    const added = [], homes = RC.homes;
    RC.homes = { add: (id, kind, s) => added.push(s) };
    const shell = RC.models.buildings[name]();
    assert.ok(RC.buildingAccess.register('buildings.' + name, shell));
    assert.strictEqual(added.length, 1);
    shell.userData.frontDoor.angle = 1;
    assert.strictEqual(shell.userData.frontDoor.angle, 1);
    RC.homes = homes;
  });
}

test('what the windows show: every floor, in one mesh each', () => {
  const stand = RC.models.buildings.station().userData.premises.stand();
  assert.strictEqual(stand.children.length, 3);
  for (const floor of stand.children) {
    assert.strictEqual(floor.children.filter(m => !m.material.map).length, 1);
  }
});

test('the station and the clinic say one footprint: the walls that are drawn', () => {
  const structured = load(['models/civic-detail', 'models/civic-structure', 'models/house-stairs',
    'building-access', 'models/clinic-rooms', 'models/station-rooms']).RC;
  for (const name of ['station', 'clinic']) {
    const shell = structured.models.buildings[name](), size = shell.userData.size;
    const outline = shell.userData.structure.outline;
    assert.deepStrictEqual([Math.max(...outline.map(c => c[0])) * 2, Math.max(...outline.map(c => c[1])) * 2],
      [size.x, size.z], name + ': the frame that breaks');
    for (const level of shell.levels) {
      assert.deepStrictEqual([level.object.userData.size.x, level.object.userData.size.z], [size.x, size.z],
        name + ': what stops a car');
    }
    shell.updateMatrixWorld(true);
    const wall = new THREE.Raycaster(new THREE.Vector3(40, 1.5, size.z / 2 - 1), new THREE.Vector3(-1, 0, 0))
      .intersectObject(shell.levels[0].object, true)[0];
    assert.ok(Math.abs(wall.point.x - size.x / 2) < 0.3, name + ': the long wall drawn at ' + wall.point.x.toFixed(2));
  }
});
