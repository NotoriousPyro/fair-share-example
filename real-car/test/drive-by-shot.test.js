/* node --test real-car/test/*.test.js — a round fired from the driver's
 * window: it kicks, and its flash is seen and leaves no light behind. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* at the window with the pistol out, on a page just big enough for weapons.js */
function start(clock, arrange = () => {}) {
  const window = { addEventListener() {}, innerWidth: 800, innerHeight: 600 };
  const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
    k === 'style' ? {} : any(), apply: () => any(), set: () => true });
  const document = { createElement: any, getElementById: () => null, querySelector: () => null,
    addEventListener() {}, body: { appendChild() {} } };
  const context = vm.createContext({ window, document, console, performance: clock || performance, setTimeout });
  const run = file => loadScript.run(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
  run('vendor/three.min.js');
  const THREE = context.THREE || window.THREE;
  context.THREE = THREE;
  const RC = context.RC = window.RC = {};
  const scene = new THREE.Scene();
  function makeGun() {
    const g = new THREE.Group();
    g.userData = { muzzle: new THREE.Object3D(), flash: new THREE.Sprite() };
    g.userData.flash.visible = false;
    return g;
  }
  const gun = makeGun(), other = makeGun();
  let current = gun, out = true, kicks = 0, obstructed = false;
  RC.app = { getState: () => 'play' };
  RC.core = { scene, input: { keys: {} } };
  RC.camera = { camera: new THREE.PerspectiveCamera() };
  RC.player = { state: { mode: 'driving', pos: new THREE.Vector3(), car: {} }, crouch: () => null };
  RC.car = { state: { pos: new THREE.Vector3(), heading: 0 }, groundHeight: () => 0 };
  RC.data = {};
  RC.models = { heavyWeapons: { pickup: () => new THREE.Object3D() } };
  RC.combatInput = { available: () => true, unarmed: false, heavy: null, holster() {}, init() {}, sync() {}, clear() {} };
  RC.driveBy = { active: true, weapon: () => current === gun ? 'pistol' : 'smg',
    gun: () => out ? current : null, kick: () => kicks++,
    shot: () => ({ obstructed, from: new THREE.Vector3(-1, 1, 0), window: new THREE.Vector3(-0.8, 1, 0),
      car: new THREE.Group() }) };
  arrange(RC, THREE, scene);
  run('cheats.js');
  run('projectile-collision.js');
  run('weapons.js');
  run('extra-weapons.js');
  RC.weapons.equip();
  RC.extraWeapons.grant('smg');
  RC.weapons.update(0.02);
  return { weapons: RC.weapons, flash: gun.userData.flash, otherFlash: other.userData.flash,
    kicks: () => kicks, obstruct() { obstructed = true; }, away() { out = false; }, swap() { current = current === gun ? other : gun; } };
}

test('a live round kicks once and its flash outlives one slow frame, then goes', () => {
  const g = start();
  assert.ok(g.weapons.fire(0, 0).fired);
  assert.strictEqual(g.kicks(), 1);
  g.weapons.update(0.1);
  assert.ok(g.flash.visible && g.flash.material.opacity > 0.9);
  g.weapons.update(0.1);
  assert.ok(!g.flash.visible);
  return new Promise(done => setTimeout(done, 400)).then(() => {
    assert.ok(g.weapons.fire(0, 0).fired, 'the next one');
    assert.strictEqual(g.weapons.fire(0, 0).reason, 'cooldown');
    assert.strictEqual(g.kicks(), 2, 'no round, no kick');
  });
});

test('putting the gun away takes its flash with it', () => {
  const g = start();
  g.weapons.fire(0, 0);
  g.weapons.update(0.02);
  g.away();
  g.weapons.update(0.02);
  assert.ok(!g.flash.visible);
});

test('an SMG burst leaves no stockpile of flashes after the trigger stops', () => {
  const clock = { t: 0, now() { return this.t; } };
  const g = start(clock);
  g.swap();
  assert.ok(g.weapons.fire(0, 0).fired);
  clock.t = 100;
  assert.ok(g.weapons.fire(0, 0).fired);
  clock.t = 200;
  assert.ok(g.weapons.fire(0, 0).fired);
  assert.strictEqual(g.kicks(), 3);
  g.weapons.update(0.1);
  assert.ok(g.otherFlash.visible && g.otherFlash.material.opacity > 0.9, 'one slow frame still draws it');
  g.weapons.update(0.1);
  assert.ok(!g.otherFlash.visible, 'no queued rounds keep it going');
});

test('swapping guns between shots leaves no old flash to reappear', () => {
  const clock = { t: 0, now() { return this.t; } };
  const g = start(clock);
  assert.ok(g.weapons.fire(0, 0).fired);
  g.swap();
  clock.t = 300;
  assert.ok(g.weapons.fire(0, 0).fired);
  g.weapons.update(0.02);
  assert.ok(!g.flash.visible, 'the put-away pistol');
  g.swap();
  g.weapons.update(0.02);
  assert.ok(!g.flash.visible, 'the pistol must not flash when shown again');
  assert.ok(!g.otherFlash.visible, 'the put-away SMG');
});

test('a round their own car is in the way of is not fired at all', () => {
  const g = start();
  g.obstruct();
  const before = g.weapons.ammoState().mag;
  assert.strictEqual(g.weapons.fire(0, 0).reason, 'blocked');
  assert.strictEqual(g.weapons.ammoState().mag, before);
  assert.strictEqual(g.kicks(), 0);
});

test('a click at the wheel without taking aim does not shoot the own car', () => {
  const hurt = [];
  const g = start(null, (RC, THREE, scene) => {
    RC.driveBy.active = false;
    RC.driveBy.gun = RC.driveBy.shot = () => null;
    /* in front of the camera, as in the view from behind */
    const box = () => new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
    const own = box(), other = box();
    own.position.z = -5;
    other.position.z = -15;
    scene.add(own, other);
    scene.updateMatrixWorld(true);
    RC.player.state.car = { kind: 'own' };
    RC.car.mesh = own;
    RC.traffic = { vehicles: [{ mesh: other }] };
    RC.homes = { height: () => 0 };
    RC.car.health = { damage: root => hurt.push(root === own ? 'own' : root === other ? 'other' : '?') };
  });
  assert.ok(g.weapons.fire(0, 0).fired);
  assert.deepStrictEqual(hurt, ['other']);
});

test('in a tank a click is the big gun\'s: no round leaves the pistol as well', () => {
  const g = start(null, RC => { RC.player.state.mode = 'tank'; });
  const before = g.weapons.ammoState('pistol').mag;
  assert.ok(!g.weapons.fire(0, 0).fired);
  assert.strictEqual(g.weapons.ammoState('pistol').mag, before);
});
