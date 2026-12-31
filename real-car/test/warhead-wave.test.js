/* node --test real-car/test/ — past the rings the front breaks one building at
 * a time as it gets there, tips side-on cars over, and a new game clears it. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load() {
  const scene = new THREE.Scene(), struck = [];
  function at(x, name) {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(x, 0, 0);
    o.userData.size = { x: 8, z: 8, height: 5 };
    scene.add(o);
    return o;
  }
  const RC = {
    car: { groundHeight: () => 0, mesh: null },
    core: { scene },
    buildingDamage: {
      covers: o => o.name === 'house',
      blast: (point, radius, joules, sees) => scene.children.forEach(o => {
        if (o.name === 'house' && sees(o)) struck.push(Math.round(o.position.x));
      })
    }
  };
  const window = { RC };
  const context = { window, RC, THREE, document: {} };
  for (const file of ['warhead-effects', 'vehicle-roll', 'warhead-wave']) {
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + file + '.js', 'utf8'), context);
  }
  return { RC, scene, struck, at };
}

test('buildings are struck as the front reaches them, the nearest first', () => {
  const { RC, struck, at } = load();
  [200, 100, 30, 400].forEach(x => at(x, 'house'));
  RC.warheadWave.start({ x: 0, y: 1, z: 0 });
  for (let t = 0; t < 2; t += 0.05) RC.warheadWave.update(0.05);
  assert.deepStrictEqual(struck, [], 'the front is not there yet');
  for (let t = 0; t < 8; t += 0.05) RC.warheadWave.update(0.05);
  assert.deepStrictEqual(struck, [100, 200], 'not the one in the rings, nor beyond reach');
});

test('a car side-on goes over away from the blast; end-on it stays', () => {
  const { RC, scene, at } = load();
  const side = at(60, 'sedan'), end = at(90, 'sedan');
  end.rotation.y = Math.PI / 2;
  side.userData.size = end.userData.size = { x: 1.8, z: 4.5, height: 1.4 };
  RC.player = { state: { mode: 'foot' }, props: [{ mesh: side }, { mesh: end }] };
  RC.warheadWave.start({ x: 0, y: 1, z: 0 });
  for (let t = 0; t < 4; t += 0.05) {
    RC.warheadWave.update(0.05);
    RC.vehicleRoll.update(0.05);
  }
  assert.ok(Math.abs(side.rotation.z) > 1.4, 'on its side: ' + side.rotation.z);
  assert.strictEqual(end.rotation.z, 0);
  assert.ok(scene.getObjectByName('warhead-rubble').count > 0);
  RC.warheadWave.reset();
  assert.strictEqual(scene.getObjectByName('warhead-rubble').count, 0);
});

test('a LAN guest gets the rubble but strikes no building and tips no car', () => {
  const { RC, scene, struck, at } = load();
  at(100, 'house');
  const side = at(60, 'sedan');
  side.userData.size = { x: 1.8, z: 4.5, height: 1.4 };
  RC.player = { state: { mode: 'foot' }, props: [{ mesh: side }] };
  RC.warheadWave.start({ x: 0, y: 1, z: 0 }, true, 60);
  for (let t = 0; t < 1; t += 0.05) RC.warheadWave.update(0.05);
  assert.strictEqual(RC.warheadWave.state.left, 0, 'all of it lies there at once');
  assert.ok(scene.getObjectByName('warhead-rubble').count > 140);
  assert.deepStrictEqual(struck, []);
  assert.strictEqual(RC.warheadWave.state.over, 0);
});
