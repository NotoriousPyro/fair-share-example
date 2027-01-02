/* node --test real-car/test/ — a friend aiming out of their car: where the arm
 * and gun are goes as the car stands, and is replayed on the copy of the car. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function car(x, heading) {
  const mesh = new THREE.Object3D();
  mesh.position.set(x, 0, 0);
  mesh.rotation.y = heading;
  mesh.updateMatrixWorld(true);
  return mesh;
}

function load() {
  const clock = { ms: 0, now: () => clock.ms }, handlers = {}, sent = [], rolled = [], seated = [], laid = [];
  let specs;
  const own = car(0, 0), state = { pose: null, hand: null, aim: null };
  const RC = {
    lan: { id: 1, send: (t, d) => sent.push(d), define: (t, s) => { specs = s; }, on: (t, fn) => { handlers[t] = fn; } },
    player: { state: { mode: 'driving', car: { mesh: own } } },
    driveBy: {
      pose: () => state.pose, hand: () => state.hand, aim: () => state.aim, weapon: () => 'smg',
      settle: (up, dt) => up * Math.exp(-dt / 0.1), rise: up => up + 0.1,
      model: () => {
        const gun = new THREE.Object3D(), muzzle = new THREE.Object3D();
        gun.add(muzzle);
        gun.userData = { muzzle, flash: { visible: false } };
        return gun;
      },
      lay: (gun, at, dir, up) => { gun.position.copy(at); gun.updateMatrixWorld(true); laid.push({ dir: dir.clone(), up }); }
    },
    models: {
      vehicleGlass: { roll: (mesh, side, open) => rolled.push(open) },
      driveByArm: { seat: (root, rig, mesh, steer, hand, aim) => { seated.push({ hand: hand && hand.clone(), aim }); return true; } }
    },
    core: { scene: new THREE.Scene() }
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/lan/drive-by.js', 'utf8'),
    { window: { RC }, RC, THREE, performance: clock });
  RC.lanDriveBy.init();
  return { RC, state, sent, handlers, rolled, seated, laid, clock, own, valid: d => specs.valid(d) };
}

/* the driver's words, as a friend gets them */
function aiming() {
  const driver = load();
  driver.state.pose = { blend: 1, turn: 0.5, recoil: 0 };
  driver.state.hand = new THREE.Vector3(-1, 1.2, 0);
  driver.state.aim = new THREE.Vector3(0, 0, -1);
  driver.RC.lanDriveBy.update(0.1);
  return driver;
}

test('the arm and gun ride on the watched copy of the car, the window down', () => {
  const driver = aiming(), word = driver.sent[0];
  assert.ok(driver.valid(word));
  assert.strictEqual(driver.valid(word.slice(1)), null);

  const watcher = load(), a = { root: new THREE.Object3D(), rig: {} }, copy = car(50, Math.PI / 2);
  watcher.handlers.lean(word, 2);
  for (let i = 0; i < 10; i++) watcher.RC.lanDriveBy.seat(a, 2, copy, 0, 0.05);
  const last = watcher.seated.at(-1);
  assert.deepStrictEqual(last.hand.toArray().map(v => +v.toFixed(2)), [50, 1.2, 1], 'by the copy, as it is turned');
  assert.strictEqual(last.aim.blend, 1);
  assert.strictEqual(watcher.rolled.at(-1), 1);
  assert.ok(Math.abs(watcher.laid.at(-1).dir.x - -Math.sin(Math.PI / 2 + 0.5)) < 1e-6, 'aimed off its nose');

  const from = new THREE.Vector3();
  assert.ok(!watcher.RC.lanDriveBy.shot(a, 2, 'pistol', from), 'not the gun in their hand');
  assert.ok(watcher.RC.lanDriveBy.shot(a, 2, 'smg', from));
  assert.strictEqual(+from.x.toFixed(2), 50);
  assert.strictEqual(watcher.laid.at(-1).up, 0.1, 'one kick for one round');
});

test('no more words, or an empty one, draws the arm in and shuts the window', () => {
  for (const silent of [false, true]) {
    const watcher = load(), a = { root: new THREE.Object3D(), rig: {} }, copy = car(0, 0);
    watcher.handlers.lean(aiming().sent[0], 2);
    for (let i = 0; i < 10; i++) watcher.RC.lanDriveBy.seat(a, 2, copy, 0, 0.05);
    if (silent) watcher.clock.ms = 3000;
    else watcher.handlers.lean([], 2);
    for (let i = 0; i < 10; i++) watcher.RC.lanDriveBy.seat(a, 2, copy, 0, 0.05);
    assert.strictEqual(watcher.seated.at(-1).hand, null);
    assert.strictEqual(watcher.rolled.at(-1), 0);
    assert.strictEqual(a.lean.gun, null);
    watcher.RC.lanDriveBy.leave(a);
    assert.strictEqual(watcher.RC.core.scene.children.length, 0);
  }
});

test('out of the aim the driver says so once and then stays quiet', () => {
  const driver = aiming();
  driver.state.pose = null;
  for (let i = 0; i < 30; i++) driver.RC.lanDriveBy.update(0.1);
  assert.strictEqual(driver.sent.length, 2);
  assert.strictEqual(driver.sent[1].length, 0);
});
