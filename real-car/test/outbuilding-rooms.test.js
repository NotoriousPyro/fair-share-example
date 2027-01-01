/* node --test real-car/test/ — he walks into the smallest shed and a narrow
 * garage, turns round and leaves, and their walls hold. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load() {
  const window = { RC: {} };
  window.window = window;
  const context = vm.createContext(Object.assign(window, { THREE }));
  const run = f => vm.runInContext(fs.readFileSync(__dirname + '/../js/' + f + '.js', 'utf8'), context);
  ['models/outbuilding-rooms', 'homes', 'interior-view'].forEach(run);
  window.RC.models.buildings = { kit: { mat: () => new THREE.MeshBasicMaterial(), merge: g => g,
    box: (w, h, d) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d)) } };
  return window.RC;
}

for (const [kind, w, d] of [['shed', 2.6, 2.2], ['garage', 2.4, 4]]) {
  test('in at the ' + kind + ' door, round and out again; the walls hold', () => {
    const RC = load(), plan = RC.models.outbuildings.plan(kind, w, d);
    const shell = new THREE.Group();
    shell.userData = { plan, floorY: plan.floorY,
      frontDoor: { angle: 1.65, maxAngle: 1.65, opening: { x: plan.front.x, z: plan.front.z } } };
    shell.updateMatrixWorld(true);
    const inside = plan.furnish().next().value;
    RC.homes.add(kind, kind, shell);
    RC.homes.list[0].inside = inside;
    const at = { x: plan.front.x, z: d / 2 + 0.9 };
    function walk(x, z) {
      for (let i = 0; i < 300 && Math.hypot(x - at.x, z - at.z) > 0.05; i++) {
        const far = Math.hypot(x - at.x, z - at.z);
        const to = { x: at.x + (x - at.x) / far * 0.04, z: at.z + (z - at.z) / far * 0.04 };
        RC.homes.move(at, to);
        Object.assign(at, to);
      }
      assert.ok(Math.hypot(x - at.x, z - at.z) < 0.1, 'stopped at ' + at.x.toFixed(2) + ', ' + at.z.toFixed(2));
    }
    walk(plan.front.x, d / 2 - 0.5);
    walk(plan.front.x + 0.4, 0);
    /* the camera behind him stays this side of the back wall */
    const head = new THREE.Vector3(at.x, 1.6, at.z);
    const clear = RC.interiorView.clear(head, new THREE.Vector3(at.x, 1.8, -d), undefined, RC.homes.list[0]);
    assert.ok(clear < d, 'camera outside: ' + clear);
    walk(plan.front.x, d / 2 - 0.5);
    walk(plan.front.x, d / 2 + 0.9);
    /* and not through a wall from beside it */
    Object.assign(at, { x: w / 2 + 0.6, z: 0 });
    const to = { x: w / 2 - 0.4, z: 0 };
    RC.homes.move(at, to);
    assert.ok(to.x > w / 2, 'through the side wall: ' + to.x);
  });
}
