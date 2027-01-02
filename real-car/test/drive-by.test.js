/* node --test real-car/test/*.test.js — aiming from the driver's window. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function game() {
  const on = {}, canvas = {}, car = new THREE.Group();
  const state = { mode: 'driving', car: { kind: 'own' } };
  let owned = true, app = 'play', free = 1;
  const camera = new THREE.PerspectiveCamera();
  const RC = {
    app: { getState: () => app }, core: { scene: new THREE.Scene(), renderer: { domElement: canvas } },
    player: { state, body: { rig: {} } }, car: { state: { heading: 0 }, exposedCabin: () => car, mesh: car },
    camera: { camera, freeShare: () => free, update() { camera.position.set(0, 3, 6); camera.lookAt(0, 1, 0); } },
    weapons: { state: { equipped: true, dropped: false }, canAct: () => true, carried: () => owned, flashTexture: () => null },
    models: { driveByArm: { points: () => ({ window: new THREE.Vector3(-0.8, 1.2, 0),
      shoulder: new THREE.Vector3(-0.45, 1.01, 0) }) },
      pistol: () => gun(), extraWeapons: { make: () => gun() } }
  };
  function gun() {
    const g = new THREE.Group(), muzzle = new THREE.Object3D();
    muzzle.position.z = -0.2;
    g.add(muzzle);
    g.userData = { muzzle, grips: { right: new THREE.Vector3() } };
    return g;
  }
  const element = () => ({ style: {}, setAttribute() {} });
  const window = { RC, addEventListener: (t, f) => (on[t] = on[t] || []).push(f) };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/drive-by.js', 'utf8'),
    { window, RC, THREE, document: { createElement: element, body: { appendChild() {} } } });
  const fire = (type, e) => (on[type] || []).forEach(f => f(Object.assign(
    { pointerType: 'mouse', target: canvas, preventDefault() {} }, e)));
  const frames = n => { for (let i = 0; i < n; i++) RC.camera.update(0.05, {}); };
  return { RC, camera, fire, frames, state, wall: share => { free = share; }, menu: s => { app = s; }, lose: () => { owned = false; } };
}

test('holding the right button goes to the window, and letting go gives the view back', () => {
  const g = game();
  g.frames(2);
  const usual = g.camera.position.clone();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  assert.ok(g.RC.driveBy.active && g.camera.position.distanceTo(usual) > 3);
  const shot = g.RC.driveBy.shot();
  assert.strictEqual(shot.weapon, 'pistol');
  assert.ok(shot.from.distanceTo(shot.window) < 0.6, 'from the barrel at the window');
  /* the aim keeps its direction in the world while the car turns */
  g.RC.car.state.heading = 1.2;
  g.frames(1);
  assert.ok(g.RC.driveBy.aim().distanceTo(shot.aim) < 1e-9);
  g.fire('pointermove', { button: -1, buttons: 2, movementX: 600 });
  assert.ok(g.RC.driveBy.aim().angleTo(shot.aim) > 1);
  g.fire('pointerup', { button: 2, buttons: 0 });
  g.frames(10);
  assert.ok(!g.RC.driveBy.active && g.camera.position.distanceTo(usual) < 1e-6);
  assert.strictEqual(g.RC.driveBy.shot(), null);
});

test('Q takes only a gun he owns; a menu, getting out or a motorbike end the aim', () => {
  const g = game();
  g.fire('keydown', { code: 'KeyQ' });
  assert.strictEqual(g.RC.driveBy.weapon(), 'smg');
  g.lose();
  assert.strictEqual(g.RC.driveBy.weapon(), 'pistol');
  for (const end of [() => g.menu('pause'), () => { g.state.mode = 'foot'; },
    () => { g.state.car = { kind: 'motorbike' }; }]) {
    g.menu('play');
    g.state.mode = 'driving';
    g.state.car = { kind: 'own' };
    g.fire('pointerdown', { button: 2, buttons: 2 });
    g.frames(2);
    assert.ok(g.RC.driveBy.active);
    end();
    g.frames(1);
    assert.ok(!g.RC.driveBy.active);
  }
});

test('a round kicks the gun and the hand up, then they settle; no round, no kick', () => {
  const g = game();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  const gun = g.RC.driveBy.gun(), hand = g.RC.driveBy.hand().clone();
  const up = () => gun.getWorldDirection(new THREE.Vector3()).negate().y;
  const level = up();
  assert.strictEqual(g.RC.driveBy.recoil, 0);
  g.RC.driveBy.kick();
  assert.ok(up() > level + 0.2, 'up at once');
  assert.ok(g.RC.driveBy.hand().distanceTo(hand) > 0.04, 'the hand is thrown back with it');
  /* one very slow frame must still show it */
  g.RC.camera.update(0.5, {});
  assert.ok(g.RC.driveBy.recoil > 0.2);
  g.frames(20);
  assert.ok(g.RC.driveBy.recoil < 0.001 && Math.abs(up() - level) < 0.01);
  g.RC.driveBy.kick();
  g.fire('pointerup', { button: 2, buttons: 0 });
  g.frames(10);
  g.RC.driveBy.kick();
  assert.strictEqual(g.RC.driveBy.shot(), null);
});

test('a wall beside him brings the view in over the roof, looking the same way', () => {
  const g = game();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  const open = g.camera.position.clone(), way = g.camera.quaternion.clone();
  g.wall(0.3);
  g.frames(1);
  const window = g.RC.driveBy.shot().window, at = g.camera.position;
  const flat = p => Math.hypot(p.x - window.x, p.z - window.z);
  assert.ok(flat(at) < 0.3 * flat(open), 'this side of the wall');
  assert.ok(at.y > window.y + 0.5, 'clear of the roof');
  assert.ok(g.camera.quaternion.angleTo(way) < 1e-6);
});

test('the view sits over his shoulder, and the hand stays while the view eases back', () => {
  const g = game();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  const pose = g.RC.driveBy.pose();
  assert.ok(pose && pose.blend > 0.9, 'blended in');
  assert.ok(Math.abs(pose.turn) < 1e-9, 'the aim is along the nose at first');
  const shoulder = new THREE.Vector3(-0.45, 1.01, 0);
  assert.ok(g.camera.position.distanceTo(shoulder) < 1.2,
    'over the shoulder, got ' + g.camera.position.distanceTo(shoulder));
  g.fire('pointerup', { button: 2, buttons: 0 });
  g.frames(2);
  assert.ok(g.RC.driveBy.blend > 0 && g.RC.driveBy.blend < 1, 'easing back');
  assert.ok(g.RC.driveBy.hand(), 'the hand is still out while easing back');
  assert.ok(g.RC.driveBy.pose(), 'the pose eases with it');
  g.frames(10);
  assert.strictEqual(g.RC.driveBy.hand(), null, 'the hand is back at the wheel');
  assert.strictEqual(g.RC.driveBy.pose(), null);
});

test('the pose turns after the aim off the nose, wrapped to one turn', () => {
  const g = game();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  g.fire('pointermove', { button: -1, buttons: 2, movementX: 200 });
  g.frames(1);
  assert.ok(g.RC.driveBy.pose().turn < -0.05, 'turned after the aim');
  g.RC.car.state.heading = 1.2;
  g.frames(1);
  const turned = g.RC.driveBy.pose().turn;
  assert.ok(Math.abs(turned) <= Math.PI + 1e-9, 'wrapped to one turn, got ' + turned);
  g.fire('pointermove', { button: -1, buttons: 2, movementX: 100000 });
  g.frames(1);
  assert.ok(Math.abs(g.RC.driveBy.pose().turn) <= Math.PI + 1e-9, 'still one turn');
});

test('the driver window rolls down with the aim and shuts with it', () => {
  const g = game();
  const calls = [];
  g.RC.models.vehicleGlass = { roll: (mesh, side, open) => calls.push([side, +open.toFixed(3)]) };
  g.frames(2);
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  const down = calls[calls.length - 1];
  assert.strictEqual(down[0], -1, 'the driver side');
  assert.ok(down[1] > 0.9, 'rolled down with the aim, got ' + down[1]);
  g.fire('pointerup', { button: 2, buttons: 0 });
  g.frames(10);
  assert.strictEqual(calls[calls.length - 1][1], 0, 'shut again');
});
