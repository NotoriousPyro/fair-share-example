/* The game's weapons in a new round, as far as they need a page. */
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');

/* a new round on foot, a parked car 10 m ahead of the camera */
/* tuning: the game's, for a round with ammo lying about */
function start(tuning) {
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
  RC.data = { inputMap: { keys: { fire: ['Space'], reload: ['KeyR'] } }, police: { triggers: [{ event: 'shooting' }] }, tuning };
  RC.police = { state: { wanted: 0 }, report: event => reports.push(event) };
  RC.crimeReports = { latest: null };
  RC.models = { extraWeapons: { pickup: () => new THREE.Object3D() } };
  let heavy = null;
  RC.combatInput = { available: () => true, unarmed: false, get heavy() { return heavy; },
    holster() { heavy = null; }, init() {}, sync() {}, clear() {} };
  run('cheats.js');
  run('projectile-collision.js');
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
    RC, THREE, run, said, tags, weapons: RC.weapons, guns: RC.extraWeapons, cheats: RC.cheats, damage, reports, keys, step,
    hold(id) { heavy = id; RC.weapons.cancelFire(); },
    walkTo(id) { player.pos.copy(RC.extraWeapons.stand(id)); step(0.05); player.pos.set(0, 0, 0); }
  };
}

module.exports = start;
