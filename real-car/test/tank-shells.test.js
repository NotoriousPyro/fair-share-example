/* node --test real-car/test/ — a tank shell harms what it touches. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

/* A gun 2 m up, looking north, and real boxes in front of it. */
function range(...boxes) {
  const struck = [], bursts = [], scene = new THREE.Scene();
  const solids = boxes.map(([x, z, w, d]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), new THREE.MeshBasicMaterial());
    m.position.set(x, 2, z);
    m.updateMatrixWorld();
    return m;
  });
  const RC = {
    core: { scene }, car: { groundHeight: () => 0 },
    blast: { detonate: (at, o) => bursts.push({ at: at.clone(), ghost: o.ghost }) },
    weapons: {
      shellMeets(from, step) {
        const ray = new THREE.Raycaster(from, step.clone().normalize(), 0, step.length());
        return ray.intersectObjects(solids, false)[0] || null;
      },
      shellStrike: hit => struck.push(solids.indexOf(hit.object))
    }
  };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/tank-shells.js', 'utf8'), { window, RC, THREE });
  const shell = window.RC.tankShells.fire(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 0, -1), null, true);
  for (let i = 0; i < 100 && !shell.fly(1 / 30); i++);
  assert.strictEqual(scene.children.length, 0, 'the shell is gone');
  return { struck, bursts };
}

test('a direct hit harms the target once, where it was touched', () => {
  const g = range([0, -40, 2, 4]);
  assert.deepStrictEqual(g.struck, [0]);
  assert.strictEqual(g.bursts.length, 1);
  assert.ok(g.bursts[0].ghost, 'no harm round about');
  assert.ok(Math.abs(g.bursts[0].at.z + 38) < 0.5);
});

test('a near miss leaves the target whole', () => {
  const g = range([1.2, -40, 2, 4]);
  assert.deepStrictEqual(g.struck, []);
  assert.strictEqual(g.bursts.length, 0);
});

test('a wall between stops the shell, even one the barrel pokes through', () => {
  assert.deepStrictEqual(range([0, -40, 2, 4], [0, -20, 10, 0.3]).struck, [1]);
  assert.deepStrictEqual(range([0, -40, 2, 4], [0, 4, 10, 0.3]).struck, [0], 'not what is behind the gun');
  assert.deepStrictEqual(range([0, -40, 2, 4], [0, 1, 10, 0.3]).struck, [1]);
});
