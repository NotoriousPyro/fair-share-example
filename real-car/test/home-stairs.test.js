/* node --test real-car/test/ — up a home's stairs, down again, and out on
 * to the floor without ending up in, or through, a wall. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

/* a 10 by 8 m house of two storeys, the stairs on one outer wall */
function house(m) {
  const window = { RC: {} };
  window.window = window;
  const context = vm.createContext(Object.assign(window, { THREE }));
  for (const file of ['models/house-stairs', 'homes']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + file + '.js', 'utf8'), context);
  }
  const RC = window.RC;
  const plan = { outline: [[-5, 4], [5, 4], [5, -4], [-5, -4]], floorY: 0, front: { x: 0, z: 4 } };
  plan.stairs = RC.models.houseStairs.layout(plan, m, -2, 5.7);
  const wall = (x0, z0, x1, z1) => ({ x0, z0, x1, z1, top: 2.6, wall: true });
  /* plaster 0.1 m inside the wall centres, as interiors.js builds them */
  const walls = [wall(-5, -4, -4.8, 4), wall(4.8, -4, 5, 4), wall(-5, -4, 5, -3.8), wall(-5, 3.8, 5, 4)];
  const shell = new THREE.Group();
  shell.userData = { plan, floorY: 0, frontDoor: { angle: 0, maxAngle: 1.5, opening: { x: 0, z: 4 } } };
  shell.updateMatrixWorld(true);
  const home = { shell, walls: [wall(-5, -4, 5, 4)], jambs: [], front: plan.front,
    inside: { userData: { colliders: walls } }, upper: [null, { userData: { colliders: walls } }] };
  RC.homes.list.push(home);
  const f = plan.stairs.flights[0], at = { x: (f.x0 + f.x1) / 2, z: f.zBottom + 0.4 };
  /* hold one direction at a walk */
  function walk(dx, dz, seconds) {
    for (let t = 0; t < seconds * 60; t++) {
      const to = { x: at.x + dx * 2 / 60, z: at.z + dz * 2 / 60 };
      RC.homes.move(at, to);
      Object.assign(at, to);
    }
    return at;
  }
  return { RC, f, at, walk, side: plan.stairs.side };
}

for (const m of [1, -1]) {
  test('stairs on the ' + (m > 0 ? 'left' : 'right') + ' wall lead up, down and on to the floor', () => {
    const g = house(m), h = g.RC.homes, hug = g.side * 0.15;
    g.walk(0, -1, 0.1);
    g.walk(hug, -1, 4);
    assert.ok(Math.abs(h.height() - g.f.to) < 0.01, 'up');
    assert.ok(g.at.z > -3.8, 'the end wall upstairs holds: ' + g.at.z);
    assert.strictEqual(h.stairAt(g.at.x, g.at.z), null, 'a landing is not stairs');
    g.walk(0, 1, 5);
    assert.strictEqual(h.height(), 0, 'down');
    assert.ok(h.active && g.at.z < 3.8, 'the front wall holds: ' + g.at.z);
    assert.ok(Math.abs(g.at.x) < 4.6, 'clear of the side wall: ' + g.at.x);
    g.walk(-g.side, 0, 1);
    assert.ok(Math.abs(g.at.x) < 3, 'turns away along the floor: ' + g.at.x);
  });
}

test('turning back half way up walks down again', () => {
  const g = house(1), h = g.RC.homes;
  g.walk(0, -1, 1);
  const half = h.height();
  assert.ok(half > 0.5 && half < g.f.to);
  assert.ok(h.stairAt(g.at.x, g.at.z), 'on the flight');
  g.walk(0, 1, 2);
  assert.strictEqual(h.height(), 0);
});

test('only a bed slows him, not the level floor upstairs or down', () => {
  const g = house(1), h = g.RC.homes;
  let raised = 0;
  const onBed = vm.runInNewContext('(' + fs.readFileSync(__dirname + '/../js/player.js', 'utf8')
    .match(/function onBed\(x, z, heading, way\) \{[\s\S]*?\n  \}/)[0] + ')',
  { Math, RC: g.RC, groundAt: (x, z) => h.floorAt(x, z) + raised });
  g.walk(0, -1, 0.1);
  assert.strictEqual(onBed(g.at.x, g.at.z, 0, 1), false, 'ground floor');
  g.walk(g.side * 0.15, -1, 4);
  assert.ok(h.height() > 1, 'upstairs');
  assert.strictEqual(onBed(g.at.x, g.at.z, 0, 1), false, 'the landing is a floor like any other');
  g.walk(-g.side, 0, 1);
  assert.strictEqual(onBed(g.at.x, g.at.z, Math.PI / 2, 1), false, 'and the room beyond it');
  raised = 0.4;
  assert.strictEqual(onBed(g.at.x, g.at.z, 0, 1), true, 'but something raised off the floor does');
});
