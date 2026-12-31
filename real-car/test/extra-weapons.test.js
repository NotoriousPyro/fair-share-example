/* node --test real-car/test/*.test.js — shotgun, SMG and rifle: found, taken
 * in hand, fired, reloaded and run dry. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

/* a new round on foot, a parked car 10 m ahead of the camera */
function start() {
  const damage = [], reports = [], keys = {};
  const window = { addEventListener() {}, innerWidth: 800, innerHeight: 600 };
  const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
    k === 'style' ? {} : any(), apply: () => any(), set: () => true });
  const document = { createElement: any, getElementById: () => null, querySelector: () => null,
    addEventListener() {}, body: { appendChild() {} } };
  const context = vm.createContext({ window, document, console, performance, setTimeout() {} });
  const run = file => vm.runInContext(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
  run('vendor/three.min.js');
  const THREE = context.THREE || window.THREE;
  context.THREE = THREE;
  const RC = context.RC = window.RC = {};
  const player = { mode: 'foot', pos: new THREE.Vector3(), heading: 0 };
  const scene = new THREE.Scene();
  const car = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 1), new THREE.MeshBasicMaterial());
  car.userData.weaponTarget = 'car';
  car.position.set(0, 1, -10);
  scene.add(car);
  scene.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.25, 1);
  let now = 0;
  context.performance = { now: () => now };
  RC.app = { getState: () => 'play' };
  RC.core = { scene, input: { keys } };
  RC.camera = { camera };
  RC.player = { state: player, crouch: () => ({ active: false }) };
  RC.car = { state: { pos: new THREE.Vector3(), heading: 0 }, groundHeight: () => 0,
    health: { damage: (root, n) => damage.push(n) } };
  RC.homes = { height: () => 0 };
  RC.data = { inputMap: { keys: { fire: ['Space'], reload: ['KeyR'] } }, police: { triggers: [{ event: 'shooting' }] } };
  RC.police = { state: { wanted: 0 }, report: event => reports.push(event) };
  RC.crimeReports = { latest: null };
  RC.models = { extraWeapons: { pickup: () => new THREE.Object3D() } };
  let heavy = null;
  RC.combatInput = { available: () => true, unarmed: false, get heavy() { return heavy; },
    holster() { heavy = null; }, init() {}, sync() {}, clear() {} };
  run('cheats.js');
  run('weapons.js');
  run('extra-weapons.js');
  const said = [], tags = [];
  RC.hud = { flash: text => said.push(text) };
  RC.player.touch = () => false;
  document.body.classList = { contains: () => false };
  RC.launcherGuide = { tag: (stand, text) => tags.push(text) };
  RC.weapons.equip();
  const step = s => { for (let t = 0; t < s - 1e-9; t += 0.02) { now += 20; RC.weapons.update(0.02); } };
  step(0.1);
  return {
    said, tags, weapons: RC.weapons, guns: RC.extraWeapons, cheats: RC.cheats, damage, reports, keys, step,
    hold(id) { heavy = id; RC.weapons.cancelFire(); },
    walkTo(id) { player.pos.copy(RC.extraWeapons.stand(id)); step(0.05); player.pos.set(0, 0, 0); }
  };
}

test('each one wears a name tag and says which key takes it', () => {
  const g = start();
  assert.deepStrictEqual(g.tags, ['SHOTGUN', 'SMG', 'RIFLE']);
  g.walkTo('smg');
  assert.deepStrictEqual(g.said, ['SMG collected: press 7, or hold Q to choose it']);
});

test('walking onto one takes it loaded, and it lies there again later', () => {
  const g = start();
  assert.strictEqual(g.weapons.carried('shotgun'), 0);
  g.walkTo('shotgun');
  assert.strictEqual(g.weapons.carried('shotgun'), 1);
  g.hold('shotgun');
  let a = g.weapons.ammoState();
  assert.deepStrictEqual([a.mag, a.reserve], [6, 12]);
  g.walkTo('shotgun');
  assert.strictEqual(g.weapons.ammoState().reserve, 12);
  g.step(61);
  g.walkTo('shotgun');
  assert.strictEqual(g.weapons.ammoState().reserve, 24);
  assert.strictEqual(g.weapons.ammoState('pistol').reserve, 0);
});

test('one pull of the shotgun is eight pellets, one shell and one report', () => {
  const g = start();
  g.walkTo('shotgun');
  g.hold('shotgun');
  assert.strictEqual(g.weapons.fire().hit, 'car');
  assert.strictEqual(g.damage.length, 8);
  assert.strictEqual(g.weapons.ammoState().mag, 5);
  assert.deepStrictEqual(g.reports, ['shooting']);
  assert.strictEqual(g.weapons.state.shotsFired, 1);
  assert.strictEqual(g.weapons.fire().reason, 'cooldown');
});

test('shells go in one at a time, and switching away stops it', () => {
  const g = start();
  g.walkTo('shotgun');
  g.hold('shotgun');
  g.guns.ammo('shotgun').mag = 2;
  g.keys.KeyR = true;
  g.step(0.04);
  g.keys.KeyR = false;
  g.step(0.6);
  assert.strictEqual(g.weapons.ammoState().mag, 3);
  g.hold(null);
  g.step(3);
  assert.strictEqual(g.guns.ammo('shotgun').mag, 3);
  assert.strictEqual(g.guns.ammo('shotgun').reloading, false);
});

test('a held key fires the SMG until it is dry, but the rifle only once', () => {
  const g = start();
  g.walkTo('smg');
  g.hold('smg');
  g.keys.Space = true;
  g.step(4);
  assert.deepStrictEqual([g.weapons.ammoState().mag, g.damage.length], [0, 30]);
  assert.strictEqual(g.weapons.fire().reason, 'empty');
  g.keys.Space = false;
  g.step(2);
  g.walkTo('rifle');
  g.hold('rifle');
  g.keys.Space = true;
  g.step(4);
  assert.strictEqual(g.weapons.ammoState().mag, 4);
});

test('infinite ammunition spends nothing, and switched off it spends again', () => {
  const g = start();
  g.cheats.grant();
  for (const id of g.guns.IDS) {
    g.hold(id);
    g.cheats.set('infiniteAmmo', true);
    g.step(2);
    assert.ok(g.weapons.fire().fired);
    assert.strictEqual(g.weapons.ammoState().mag, g.guns.GUNS[id].mag);
    g.cheats.set('infiniteAmmo', false);
    g.step(2);
    assert.ok(g.weapons.fire().fired);
    assert.strictEqual(g.weapons.ammoState().mag, g.guns.GUNS[id].mag - 1);
  }
});

test('a new start takes all three', () => {
  const g = start();
  g.cheats.grant();
  g.weapons.restock();
  for (const id of g.guns.IDS) assert.strictEqual(g.weapons.carried(id), 0);
});
