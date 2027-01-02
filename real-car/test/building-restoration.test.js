/* node --test real-car/test/ — a building comes back after five quiet minutes. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

/* Two houses 100 m apart, the player far off, looking away from both. */
function town(options) {
  options = options || {};
  const restored = [];
  const house = x => {
    const body = new THREE.Object3D();
    body.position.set(x, 0, 0);
    body.userData.size = { x: 8, z: 8, height: 6 };
    body.updateMatrixWorld();
    return body;
  };
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, options.camFar || 500);
  camera.position.set(0, 2, 60);
  camera.lookAt(0, 2, 200);
  const here = new THREE.Vector3(0, 0, 60);
  const RC = {
    camera: { camera },
    player: { state: { mode: 'foot', pos: here } },
    car: { state: { pos: new THREE.Vector3(0, 0, 70) } },
    core: { scene: { fog: { far: options.fogFar === undefined ? Infinity : options.fogFar } } },
    buildingDamage: { busy: () => false, restore: body => restored.push(body) > 0 }
  };
  if (options.delegate) RC.vehicleRespawn = { sight: () => options.delegate };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/building-restoration.js', 'utf8'),
    { window, RC, THREE });
  const mend = window.RC.buildingRestoration;
  RC.buildingRestoration = mend;
  const wait = seconds => { for (let t = 0; t < seconds; t++) mend.update(1); };
  return { RC, mend, wait, restored, camera, here, a: house(-50), b: house(50) };
}

test('each building keeps its own time, and another hit starts it again', () => {
  const g = town();
  g.mend.touch(g.a);
  g.mend.touch(g.b);
  g.wait(200);
  g.mend.touch(g.b);
  g.wait(99);
  assert.strictEqual(g.restored.length, 0);
  g.wait(3);
  assert.deepStrictEqual(g.restored, [g.a]);
  g.wait(200);
  assert.deepStrictEqual(g.restored, [g.a, g.b]);
  g.wait(600);
  assert.strictEqual(g.restored.length, 2, 'once');
});

test('it waits while watched or stood in, and a town comes back one at a time', () => {
  const g = town();
  g.mend.touch(g.a);
  g.mend.touch(g.b);
  g.camera.lookAt(0, 2, 0);
  g.camera.position.set(0, 2, 120);
  g.wait(400);
  assert.strictEqual(g.restored.length, 0, 'in view');
  g.camera.lookAt(0, 2, 300);
  g.here.set(-50, 0, 0);
  g.mend.update(1);
  assert.deepStrictEqual(g.restored, [g.b], 'he stands in the other');
  g.here.set(0, 0, 60);
  g.mend.update(1);
  assert.deepStrictEqual(g.restored, [g.b, g.a]);
});

test('it waits for a car he left in it, and for a tank', () => {
  const g = town();
  const mesh = { parent: {}, position: new THREE.Vector3(-50, 0, 0) };
  const tank = { state: { pos: new THREE.Vector3(50, 0, 0) } };
  g.RC.player.props = [{ mesh }];
  g.RC.tankDrive = { tank };
  g.mend.touch(g.a);
  g.mend.touch(g.b);
  g.wait(400);
  assert.strictEqual(g.restored.length, 0);
  mesh.position.x = 0;
  g.mend.update(1);
  assert.deepStrictEqual(g.restored, [g.a]);
  g.RC.tankDrive.tank = null;
  g.RC.armyResponse = { units: [{ tank }] };
  g.mend.update(1);
  assert.strictEqual(g.restored.length, 1);
  tank.state.pos.x = 0;
  g.mend.update(1);
  assert.deepStrictEqual(g.restored, [g.a, g.b]);
});

test('it does not pop back where he can still make it out through the haze', () => {
  const g = town({ delegate: 420, camFar: 2000 });
  g.mend.touch(g.a);
  g.camera.position.set(-50, 2, 370);
  g.camera.lookAt(-50, 2, 0);
  g.wait(400);
  assert.strictEqual(g.restored.length, 0);
  g.camera.position.set(-50, 2, 460);
  g.mend.update(1);
  assert.deepStrictEqual(g.restored, [g.a]);
});

test('in clear air a ruin far off still waits while it is in view', () => {
  const g = town({ fogFar: 2e7, camFar: 1600 });
  g.mend.touch(g.a);
  g.camera.position.set(-50, 2, 800);   /* 800 m off, plainly visible */
  g.camera.lookAt(-50, 2, 0);
  g.wait(400);
  assert.strictEqual(g.restored.length, 0, 'in view from far off');
  g.camera.lookAt(-50, 2, 3000);        /* looking away */
  g.mend.update(1);
  assert.deepStrictEqual(g.restored, [g.a]);
});
