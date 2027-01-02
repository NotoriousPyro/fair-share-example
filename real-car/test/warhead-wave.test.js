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
  for (const file of ['warhead-effects', 'vehicle-roll', 'warhead-impact', 'warhead-wave']) {
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + file + '.js', 'utf8'), context);
  }
  return { RC, scene, struck, at };
}

test('buildings are struck as the front reaches them, the nearest first', () => {
  const { RC, struck, at } = load();
  [200, 100, 30, 400, 600].forEach(x => at(x, 'house'));
  RC.warheadWave.start({ x: 0, y: 1, z: 0 });
  for (let t = 0; t < 2; t += 0.05) RC.warheadWave.update(0.05);
  assert.deepStrictEqual(struck, [30], 'the front is not at the others yet');
  for (let t = 0; t < 30; t += 0.05) RC.warheadWave.update(0.05);
  assert.deepStrictEqual(struck, [30, 100, 200, 400], 'all within reach, not the one beyond');
});

test('walls give out to 260 m, harder near the centre; further only glass', () => {
  const { RC, at } = load(), joules = {};
  const houses = [30, 120, 250, 400].map(x => at(x, 'house'));
  RC.buildingDamage.blast = (p, radius, j, sees) => houses.forEach(h => {
    if (sees(h)) joules[h.position.x] = j;
  });
  RC.warheadWave.start({ x: 0, y: 1, z: 0 });
  for (let t = 0; t < 30; t += 0.05) RC.warheadWave.update(0.05);
  assert.ok(joules[30] > joules[120] && joules[120] > joules[250] && joules[250] > 0, JSON.stringify(joules));
  assert.strictEqual(joules[400], 0);
});

test('the scorch goes once the buildings stand again, not before', () => {
  const { RC, scene, at } = load();
  let down = true;
  at(100, 'house');
  RC.buildingDamage.bodyOf = o => o;
  RC.buildingDamage.footprint = () => down ? [] : null;
  RC.scorchMark = { texture: () => null };
  RC.warheadWave.start({ x: 0, y: 1, z: 0 });
  const wait = s => { for (let t = 0; t < s; t += 0.5) RC.warheadWave.update(0.5); };
  wait(600);
  assert.ok(scene.getObjectByName('warhead-scorch'), 'the house is still down');
  down = false;
  wait(60);
  assert.ok(!scene.getObjectByName('warhead-scorch'));
});

test('cars far out are hurt as the front gets there; a guest hurts only his own', () => {
  const run = looks => {
    const { RC, at } = load(), hurt = [], own = at(300, 'mine');
    RC.car.mesh = own;
    RC.car.health = { damage: (mesh, amount) => hurt.push(amount) };
    const reached = [];
    RC.car.blast = (p, radius, to, damage, push, s, c, sees) => {
      if (sees({ x: 200, z: 0 })) reached.push(RC.warheadWave.state.t);
      assert.ok(radius > 300);
    };
    RC.warheadWave.start({ x: 0, y: 1, z: 0 }, looks, 0);
    for (let t = 0; t < 30; t += 0.05) RC.warheadWave.update(0.05);
    return { hurt, reached };
  };
  const host = run(false), guest = run(true);
  assert.strictEqual(host.reached.length, 1);
  assert.ok(host.reached[0] > 3, 'not before the front: ' + host.reached[0]);
  assert.strictEqual(guest.reached.length, 0);
  assert.strictEqual(guest.hurt.length, 1);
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
