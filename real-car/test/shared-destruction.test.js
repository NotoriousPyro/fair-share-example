/* node --test real-car/test/ — what a blast sets going takes its turns within
   the frame's shared time, and loose pieces are not placed only to be replaced. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load(files, RC, performance) {
  const window = { RC };
  const context = { window, RC, THREE, document: {}, performance };
  for (const file of files) vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + file + '.js', 'utf8'), context);
  return RC;
}

test('a blast breaks buildings only while the shared time lasts, one at least', () => {
  const scene = new THREE.Scene(), struck = [], clock = { ms: 0, now: () => clock.ms };
  let allowance = 0;
  const RC = load(['warhead-effects', 'vehicle-roll', 'world/building-registry', 'warhead-impact', 'warhead-wave'], {
    car: { groundHeight: () => 0, mesh: null },
    core: { scene },
    frameBudget: { run: (most, work) => work(clock.ms + Math.min(most, allowance)) },
    buildingDamage: {
      covers: () => true,
      bodyOf: o => o,
      blast: () => { struck.push(clock.ms); clock.ms += 2; }
    }
  }, clock);
  for (let x = 10; x < 20; x++) {
    const o = new THREE.Object3D();
    o.name = 'house';
    o.position.set(x, 0, 0);
    o.userData.size = { x: 1, z: 1, height: 5 };
    scene.add(o);
  }
  RC.warheadWave.start({ x: 0, y: 1, z: 0 });
  RC.warheadWave.update(1);
  assert.strictEqual(struck.length, 1, 'no time left: still one');
  allowance = 5;
  RC.warheadWave.update(0.1);
  assert.strictEqual(struck.length, 4, 'three more fill five ms');
});

test('a burst of strikes places no more pieces than can be seen', () => {
  const scene = new THREE.Scene();
  const RC = load(['models/impact-debris'], {
    core: { scene },
    car: { solidsNear: () => [], groundHeight: () => 0, state: { pos: new THREE.Vector3(100, 0, 100), heading: 0 },
      standing: () => [] },
    player: { state: {} },
    traffic: { vehicles: [] },
    police: {},
    world: { nearestRoad: () => null }
  }, { now: () => 0 });
  RC.impactDebris.init();
  const hit = () => RC.impactDebris.emit('masonry', new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 20);
  let placed = 0;
  for (let i = 0; i < 50; i++) placed += hit();
  assert.strictEqual(placed, 24, 'what the two pools hold');
  assert.strictEqual(hit(), 0);
  RC.impactDebris.update(0.5);
  assert.ok(hit() > 0, 'room again once they have flown');
});
