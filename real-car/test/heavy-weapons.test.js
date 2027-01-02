/* node --test real-car/test/*.test.js — launcher shots: what one costs, and
 * that none goes off while paused or is left after a new start. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* a new round, the player standing on the launcher lying by the road */
function start() {
  let app = 'play';
  const blasts = [];
  const window = { addEventListener() {}, innerWidth: 800, innerHeight: 600 };
  /* enough of a page for the buttons and flashes weapons.js builds */
  const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
    k === 'style' ? {} : any(), apply: () => any(), set: () => true });
  const document = { createElement: any, getElementById: () => null, querySelector: () => null,
    addEventListener() {}, body: { appendChild() {} } };
  const context = vm.createContext({ window, document, console, performance });
  const run = file => loadScript.run(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
  run('vendor/three.min.js');
  const THREE = context.THREE || window.THREE;
  context.THREE = THREE;
  const RC = context.RC = window.RC = {};
  const player = { mode: 'foot', pos: new THREE.Vector3(), heading: 0 };
  const scene = new THREE.Scene();
  RC.app = { getState: () => app };
  RC.core = { scene, input: { keys: {} } };
  RC.camera = { camera: new THREE.PerspectiveCamera() };
  RC.player = { state: player, crouch: () => ({ active: false }) };
  RC.car = { state: { pos: new THREE.Vector3(), heading: 0 }, groundHeight: () => 0 };
  RC.data = {};
  RC.blast = { detonate: (at, o) => blasts.push(o.kind) };
  RC.models = { heavyWeapons: { make: () => new THREE.Object3D(), pickup: () => new THREE.Object3D() } };
  let heavy = null;
  RC.combatInput = { available: () => app === 'play', unarmed: false, get heavy() { return heavy; },
    holster() { heavy = null; }, init() {}, sync() {}, clear() {} };
  run('cheats.js');
  run('projectile-collision.js');
  run('weapons.js');
  RC.weapons.equip();
  RC.weapons.update(0.02);
  const stand = scene.children.filter(o => o.type === 'Object3D')[0];
  player.pos.copy(stand.position);
  RC.weapons.update(0.02);
  player.pos.set(0, 0, 0);
  heavy = 'launcher';
  return {
    weapons: RC.weapons, cheats: RC.cheats, blasts, scene, RC, THREE,
    state(s) { app = s; },
    wait() { for (let i = 0; i < 40; i++) RC.weapons.update(0.1); }
  };
}

test('one shot spends one rocket and goes off once', () => {
  const g = start();
  assert.strictEqual(g.weapons.carried('launcher'), 2);
  assert.ok(g.weapons.fire().fired);
  assert.strictEqual(g.weapons.carried('launcher'), 1);
  g.wait();
  assert.deepStrictEqual(g.blasts, ['rocket']);
});

test('nothing is fired while paused', () => {
  const g = start();
  g.state('pause');
  assert.ok(!g.weapons.fire().fired);
  assert.strictEqual(g.weapons.carried('launcher'), 2);
  g.state('play');
  g.wait();
  assert.deepStrictEqual(g.blasts, []);
});

test('a new start takes the rocket in the air and what he carried', () => {
  const g = start();
  g.weapons.fire();
  g.weapons.equip();
  g.wait();
  assert.deepStrictEqual(g.blasts, []);
  assert.strictEqual(g.weapons.carried('launcher'), 0);
  assert.ok(!g.weapons.fire().reason.includes('ok'));
});

test('infinite ammunition keeps a rocket and the normal launch cooldown', () => {
  const g = start();
  g.cheats.set('infiniteAmmo', true);
  assert.ok(g.weapons.fire().fired);
  assert.strictEqual(g.weapons.carried('launcher'), 2);
  assert.strictEqual(g.weapons.fire().reason, 'cooldown');
  g.cheats.set('infiniteAmmo', false);
  g.wait();
  assert.deepStrictEqual(g.blasts, ['rocket']);
});

test('grant fills the actual pistol and heavy inventory', () => {
  const g = start();
  let futureStock = 0;
  g.weapons.registerInventoryItem('future', () => { futureStock = 4; });
  g.cheats.grant();
  assert.strictEqual(futureStock, 4);
  assert.strictEqual(g.weapons.ammoState().mag, 12);
  assert.strictEqual(g.weapons.ammoState().reserve, 60);
  for (const kind of ['launcher', 'grenade', 'tnt']) assert.ok(g.weapons.carried(kind) > 0);
});

test('a friend\'s explosion takes their copy in the air, however far behind it is', () => {
  const g = start(), before = g.scene.children.length;
  g.weapons.ghostThrow('grenade', { x: 0, y: 2, z: 0 }, { x: 0, y: 3, z: -15 }, 2);
  g.weapons.ghostGone('grenade', 3);
  assert.strictEqual(g.scene.children.length, before + 1, 'not another friend\'s');
  g.weapons.ghostGone('grenade', 2);            /* it went off far from the copy */
  assert.strictEqual(g.scene.children.length, before);
  g.wait();
  assert.deepStrictEqual(g.blasts, [], 'a copy harms nothing');
});

test('a shell bursts in front of the wall it hit, and an army tank is not destroyed by one', () => {
  const g = start(), bursts = [], harm = [];
  const wall = new g.THREE.Object3D(), tank = { group: new g.THREE.Object3D() };
  g.RC.buildingDamage = { blast: at => bursts.push(at.z) };
  g.RC.car.health = { damage: (root, n) => harm.push(n) };
  g.RC.armyResponse = { units: [{ tank }] };
  const dir = new g.THREE.Vector3(0, 0, -1), point = new g.THREE.Vector3(0, 1, -20);
  assert.strictEqual(g.weapons.shellStrike({ object: wall, point }, dir, null, true), 'solid');
  assert.ok(bursts[0] > -20, 'on the side the shell came from');
  assert.strictEqual(g.weapons.shellStrike({ object: tank.group, point }, dir, null, true), 'car');
  assert.ok(harm[0] > 0 && harm[0] < 30, 'armour takes most of it');
});

test('a grenade come to rest on something stays on it, at any frame rate', () => {
  for (const fps of [30, 60, 144]) {
    for (const from of [1.3, 1.5, 1.77, 2.1, 2.6]) {
      const g = start(), { THREE, scene } = g;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(6, 0.2, 6), new THREE.MeshBasicMaterial());
      roof.position.set(20, 0.9, 0);
      scene.add(roof);
      scene.updateMatrixWorld(true);
      const before = scene.children.length;
      g.weapons.ghostThrow('grenade', { x: 20, y: from, z: 0 }, { x: 0, y: 0, z: 0 }, 2);
      const grenade = scene.children[before];
      for (let i = 0; i < fps * 2.5; i++) g.weapons.update(1 / fps);
      assert.ok(grenade.position.y > 0.95, fps + ' fps from ' + from + ': ' + grenade.position.y);
    }
  }
});
