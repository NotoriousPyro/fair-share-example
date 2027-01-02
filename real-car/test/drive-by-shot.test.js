/* node --test real-car/test/*.test.js — a round fired from the driver's
 * window: it kicks, and its flash is seen and leaves no light behind. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

/* at the window with the pistol out, on a page just big enough for weapons.js */
function start() {
  const window = { addEventListener() {}, innerWidth: 800, innerHeight: 600 };
  const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
    k === 'style' ? {} : any(), apply: () => any(), set: () => true });
  const document = { createElement: any, getElementById: () => null, querySelector: () => null,
    addEventListener() {}, body: { appendChild() {} } };
  const context = vm.createContext({ window, document, console, performance, setTimeout });
  const run = file => vm.runInContext(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
  run('vendor/three.min.js');
  const THREE = context.THREE || window.THREE;
  context.THREE = THREE;
  const RC = context.RC = window.RC = {};
  const scene = new THREE.Scene(), gun = new THREE.Group();
  gun.userData = { muzzle: new THREE.Object3D(), flash: new THREE.Sprite() };
  gun.userData.flash.visible = false;
  let out = true, kicks = 0;
  RC.app = { getState: () => 'play' };
  RC.core = { scene, input: { keys: {} } };
  RC.camera = { camera: new THREE.PerspectiveCamera() };
  RC.player = { state: { mode: 'driving', pos: new THREE.Vector3(), car: {} }, crouch: () => null };
  RC.car = { state: { pos: new THREE.Vector3(), heading: 0 }, groundHeight: () => 0 };
  RC.data = {};
  RC.models = { heavyWeapons: { pickup: () => new THREE.Object3D() } };
  RC.combatInput = { available: () => true, unarmed: false, heavy: null, holster() {}, init() {}, sync() {}, clear() {} };
  RC.driveBy = { active: true, weapon: () => 'pistol', gun: () => out ? gun : null, kick: () => kicks++,
    shot: () => ({ from: new THREE.Vector3(-1, 1, 0), window: new THREE.Vector3(-0.8, 1, 0),
      car: new THREE.Group() }) };
  run('cheats.js');
  run('weapons.js');
  RC.weapons.equip();
  RC.weapons.update(0.02);
  return { weapons: RC.weapons, flash: gun.userData.flash, kicks: () => kicks, away() { out = false; } };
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
