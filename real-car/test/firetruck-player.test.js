'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function boot(fleet) {
  const scene = new THREE.Scene(), own = new THREE.Group(), truck = new THREE.Group(), van = new THREE.Group();
  own.name = 'player-car';
  truck.name = 'fire-truck';
  van.name = 'van';
  scene.add(own, truck, van);
  const carState = { pos: new THREE.Vector3(), heading: 0, speed: 0, steer: 0,
    rpm: 700, odometer: 0, handbrake: false };
  const camera = { mode: 'chase', getMode() { return this.mode; },
    setMode(mode) { this.mode = mode; }, snap() {} };
  const heads = [], seats = [];
  const packed = new THREE.Group();
  packed.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.8, 0.2), new THREE.MeshStandardMaterial()));
  const bone = () => new THREE.Object3D();
  const rig = { seated: false, body: packed.children[0], armR: { parent: bone(), rotation: new THREE.Euler() },
    legL: bone(), legR: bone(), kneeL: bone(), kneeR: bone(),
    armL: bone(), elbowL: bone(), elbowR: bone() };
  const RC = {
    core: { scene, input: { keys: {}, touch: { stick: null },
      state: () => ({ steer: 0, throttle: 0, brake: 0 }) } },
    car: { mesh: own, state: carState, groundHeight: () => 0, exposedCabin: () => own,
      health: { state: () => 'ok' }, refreshObstacles() {}, reset() {}, sliding: () => false },
    camera,
    models: {
      playerInjury: { reset() {}, update: () => null, lasting() {} },
      characters: { driver: () => packed, pedestrian: () => packed,
        skin() {
          const pivot = new THREE.Group(), skinned = packed.children[0];
          pivot.add(skinned);
          return { pivot, skinned, rig, minY: 0, size: { height: 1.8 } };
        }, reachGrip() {} },
      driveByArm: { rest() {}, seat(root, bones, mesh) { seats.push(mesh); bones.seated = true; return true; } },
      firetruckCabin: { of: mesh => mesh === truck ? { mesh } : null, fit() {} },
      fleetCabins: fleet ? { of: mesh => mesh === van ? { mesh } : null, fit() {}, dispose() {} } : null
    },
    gait: { make: () => ({ rest() {}, step() {}, fade() {} }) },
    vehicleEntry: { active: false, cancel() {}, update() {} },
    driverExtraction: { clear() {}, update() {} },
    vehicleRoll: { pose() {}, lie: () => null, state: {}, reset() {}, clear() {},
      base: () => null, move() {}, forget() {} },
    traffic: { vehicles: [], wrecks: [] }, police: { roadblocks: [], report() {} },
    data: { inputMap: { keys: { enterExit: ['KeyF'] }, touch: {} }, parkedCars: [] },
    app: { getState: () => 'play' },
    homes: { clear() {}, update() {}, active: null, floorAt: () => null },
    farm: { reset() {}, update() {}, floorAt: () => null },
    burglary: { clear() {} }, guardFacing: { reset() {}, update: () => 0 },
    weapons: { cancelFire() {}, state: { equipped: false, aiming: false } },
    combatInput: { unarmed: true, guarding: false }, satnavHealth: { value: 100, hurt() {} },
    lanPassengerCamera: { head(bones, off) { heads.push(off); } },
    lanPopulation: { guest: () => false, watchers: () => [] },
    flight: { active: () => false }, aircraftHulls: { walk() {} }
  };
  const context = { RC, THREE, console, performance: { now: () => 0 },
    innerWidth: 1280, innerHeight: 720, navigator: { maxTouchPoints: 0 },
    matchMedia: () => ({ matches: false }), addEventListener() {} };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/player.js', 'utf8'), context);
  RC.player.init();
  RC.player.state.mode = 'driving';
  return { RC, own, truck, van, camera, heads, seats };
}

test('the taken fire engine and one headless driver stay visible in cockpit and chase', () => {
  const b = boot();
  b.RC.player.state.car = { kind: 'traffic', mesh: b.truck };
  b.camera.mode = 'cockpit';
  b.RC.player.update(0.05);
  assert.strictEqual(b.truck.visible, true, 'the real truck is not hidden');
  assert.strictEqual(b.own.visible, false, 'the starter car stays hidden');
  const body = b.RC.player.body;
  assert.strictEqual(body.figure.visible, true, 'the driver remains in the real cab');
  assert.strictEqual(b.heads[b.heads.length - 1], true, 'only his head is out of the eye');
  assert.strictEqual(b.seats[b.seats.length - 1], b.truck, 'he sits on the truck anchor');

  b.camera.mode = 'chase';
  b.RC.player.update(0.05);
  assert.strictEqual(b.truck.visible, true);
  assert.strictEqual(b.own.visible, false);
  assert.strictEqual(body.figure.visible, true);
  assert.strictEqual(b.heads[b.heads.length - 1], false, 'his head returns outside');
});

test('pulling the driver out restores his head in the real cab', () => {
  const b = boot();
  b.RC.player.state.car = { kind: 'traffic', mesh: b.truck };
  b.camera.mode = 'cockpit';
  b.RC.player.update(0.05);
  assert.strictEqual(b.heads[b.heads.length - 1], true);
  b.RC.player.posePulled(0.5, -1, 0, false);
  assert.strictEqual(b.RC.player.body.figure.visible, true, 'the driver stays visible through the open door');
  assert.strictEqual(b.heads[b.heads.length - 1], false, 'his head returns for the outward pose');
});

test('an ordinary taken van keeps the existing starter-cockpit substitution', () => {
  const b = boot();
  b.RC.player.state.car = { kind: 'traffic', mesh: b.van };
  b.camera.mode = 'cockpit';
  b.RC.player.update(0.05);
  assert.strictEqual(b.van.visible, false);
  assert.strictEqual(b.own.visible, true);
  assert.strictEqual(b.RC.player.body.figure.visible, false);
});

test('the driver is hidden only while the workshop cutaway needs the view', () => {
  const b = boot();
  let cutaway = false;
  b.RC.workshopCamera = { outside: () => true, cutaway: () => cutaway };
  b.RC.player.state.car = { kind: 'own', mesh: b.own };
  b.RC.player.update(0.05);
  assert.strictEqual(b.RC.player.body.figure.visible, true, 'the ordinary workshop view keeps him');
  cutaway = true;
  b.RC.player.update(0.05);
  assert.strictEqual(b.RC.player.body.figure.visible, false, 'his legs do not cover the part');
  cutaway = false;
  b.RC.player.update(0.05);
  assert.strictEqual(b.RC.player.body.figure.visible, true, 'leaving the cutaway brings him back');
});

test('a fleet-fitted van keeps its own body and headless driver in cockpit', () => {
  const b = boot(true);
  b.RC.player.state.car = { kind: 'traffic', mesh: b.van };
  b.camera.mode = 'cockpit';
  b.RC.player.update(0.05);
  assert.strictEqual(b.van.visible, true);
  assert.strictEqual(b.own.visible, false);
  assert.strictEqual(b.RC.player.body.figure.visible, true);
  assert.strictEqual(b.heads[b.heads.length - 1], true);
  assert.strictEqual(b.seats[b.seats.length - 1], b.van);
});
