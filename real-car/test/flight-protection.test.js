'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function game(kind) {
  const listeners = {}, deaths = { count: 0 };
  let solids = [], protectedCraft = true, spin = 0;
  const element = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {}, addEventListener() {}, setAttribute() {} });
  const document = { createElement: element, getElementById: element,
    head: element(), body: element() };
  const RC = {
    core: { scene: new THREE.Scene(), input: { keys: {}, touch: { stick: null } } },
    camera: { camera: new THREE.PerspectiveCamera(), leaveAircraft() {}, snap() {} },
    car: { groundHeight: () => 0, solidsNear: () => solids },
    carFirefx: { burnt: () => ({ group: new THREE.Group() }), remove() {} },
    audio: { engine() {} }, app: { getState: () => 'play', die() { deaths.count++; } },
    player: { state: { mode: 'foot', pos: new THREE.Vector3(), heading: 0, speed: 0 }, hideBody() {} },
    police: { report() {} }, buildingDamage: { covers: () => false },
    rotorStrike: { handles: () => false },
    cheats: { invincible: false, protectsVehicle: mesh => protectedCraft && mesh === craft.mesh },
    data: { inputMap: { keys: {
      throttleUp: ['KeyW'], throttleDown: ['KeyS'], steerRight: ['ArrowRight'], steerLeft: ['ArrowLeft'],
      yawRight: ['KeyD'], yawLeft: ['KeyA'], camera: ['KeyZ'], flaps: ['KeyF'], enterExit: ['KeyF']
    } } }
  };
  const window = { RC, addEventListener(type, fn) { listeners[type] = fn; }, dispatchEvent() {},
    matchMedia: () => ({ matches: true }) };
  const context = { window, RC, THREE, document, performance,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } } };
  vm.createContext(context);
  ['flight-approach', 'flight-dynamics', 'helicopter-controls', 'flight'].forEach(name =>
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context));
  const mesh = new THREE.Group();
  mesh.userData.mount = kind === 'plane' ? new THREE.Vector3() : { door: new THREE.Vector3() };
  mesh.userData.update = (dt, state) => {
    if (kind !== 'heli') return;
    spin = state.stopped ? 0 : Math.min(1, spin + dt / 8);
    return spin;
  };
  const craft = RC.flight.add(kind, mesh);
  return { RC, craft, mesh, deaths,
    wall(z) {
      const obj = new THREE.Group();
      obj.userData.size = { height: 10 };
      return { obj, x: 0, z, cos: 1, sin: 0, hx: 6, hz: 0.5 };
    },
    solids(list) { solids = list; },
    protect(value) { protectedCraft = value; },
    rotorReady() { spin = 1; craft.spin = 1; }
  };
}

function outside(craft, solid) {
  const local = craft.kind === 'plane' ? new THREE.Vector3(0, 1, -3.2) : new THREE.Vector3(0, 1, -2.4);
  const at = craft.mesh.localToWorld(local), dx = at.x - solid.x, dz = at.z - solid.z;
  const x = dx * solid.cos - dz * solid.sin, z = dx * solid.sin + dz * solid.cos;
  return Math.abs(x) >= solid.hx - 1e-6 || Math.abs(z) >= solid.hz - 1e-6;
}

test('a protected helicopter takes off and lifts normally', () => {
  const g = game('heli');
  g.RC.core.input.keys.Space = true;
  assert.ok(g.RC.flight.board('heli'));
  for (let i = 0; i < 200; i++) g.RC.flight.update(0.05);
  assert.strictEqual(g.craft.grounded, false);
  assert.ok(g.mesh.position.y > 0.5, 'height ' + g.mesh.position.y);
  assert.strictEqual(g.deaths.count, 0);
});

test('a protected helicopter loses only inward speed, keeps its attitude and can depart', () => {
  const g = game('heli'), c = g.craft;
  assert.ok(g.RC.flight.board('heli'));
  g.rotorReady();
  Object.assign(c, { grounded: false, yaw: 0, speed: 10, driftX: 2, driftZ: 0,
    slideX: 1, slideZ: 0, pitch: 0.2, roll: 0.3, climb: 1 });
  g.mesh.position.set(0, 5, 0);
  const wall = g.wall(-3);
  g.solids([wall]);
  g.RC.flight.update(0.05);
  assert.ok(g.RC.flight.active(), 'the pilot stays aboard');
  assert.strictEqual(g.deaths.count, 0);
  assert.ok(outside(c, wall), 'the nose is separated from the wall');
  const vx = -Math.sin(c.yaw) * c.speed + c.driftX + c.slideX;
  const vz = -Math.cos(c.yaw) * c.speed + c.driftZ + c.slideZ;
  assert.ok(vx > 0, 'tangential motion survives: ' + vx);
  assert.ok(Math.abs(vz) < 1e-6, 'inward motion is removed: ' + vz);
  assert.ok(Math.abs(c.pitch) > 0.05 && Math.abs(c.roll) > 0.1, 'no forced level attitude');

  g.RC.core.input.keys.KeyS = true;
  for (let i = 0; i < 120; i++) g.RC.flight.update(0.05);
  assert.ok(g.mesh.position.z > 0.5, 'pilot input takes it away from the wall: ' + g.mesh.position.z);
  assert.ok(g.RC.flight.active());

  g.RC.core.input.keys.KeyS = false;
  g.protect(false);
  Object.assign(c, { grounded: false, yaw: 0, speed: 10, driftX: 0, driftZ: 0,
    slideX: 0, slideZ: 0, pitch: 0, roll: 0, climb: 0, contact: null, struck: null });
  g.mesh.position.set(0, 5, 0);
  g.RC.flight.update(0.05);
  assert.strictEqual(g.RC.flight.active(), false, 'the same hit wrecks it when protection ends');
  assert.strictEqual(g.deaths.count, 1);
  assert.ok(c.burnt, 'the unprotected wreck is still made');
});

test('a protected plane keeps tangential air velocity and its bank in a glancing hit', () => {
  const g = game('plane'), c = g.craft;
  assert.ok(g.RC.flight.board('plane'));
  Object.assign(c, { grounded: false, yaw: 0, speed: 30, air: { x: 2, y: 0, z: -10 },
    driftX: 1, driftZ: 0, slideX: 0, slideZ: 0, pitch: 0.1, roll: 0.2, climb: 0 });
  g.mesh.position.set(0, 5, 0);
  const wall = g.wall(-4);
  g.solids([wall]);
  g.RC.flight.update(0.05);
  assert.ok(g.RC.flight.active());
  assert.strictEqual(g.deaths.count, 0);
  assert.ok(outside(c, wall));
  assert.ok(c.air, 'the air velocity is resolved, not cleared');
  assert.ok(Math.abs(c.air.z + c.driftZ + c.slideZ) < 1e-6, 'only the inward component goes');
  assert.ok(c.air.x + c.driftX + c.slideX > 0, 'the tangential component remains');
  assert.ok(c.speed > 0, 'airspeed and pilot response remain');
  assert.ok(Math.abs(c.pitch) > 0.01 && Math.abs(c.roll) > 0.05, 'the bank is not forced level');
});

test('a helicopter body dents a building where it met it, not above its ground plan', () => {
  const g = game('heli');
  const hits = [];
  let met = null;
  g.RC.rotorStrike.handles = () => true;
  g.RC.rotorStrike.update = () => {};
  g.RC.buildingDamage = { covers: () => true, bodyOf: o => o, rotor: (obj, at) => hits.push({ obj, at }) };
  g.RC.flightStructure = { contact: () => met };
  const solid = g.wall(-2.4);
  g.solids([solid]);
  g.RC.core.input.keys.Space = true;
  assert.ok(g.RC.flight.board('heli'));
  g.rotorReady();
  const fly = () => { for (let i = 0; i < 40; i++) g.RC.flight.update(0.05); };
  fly();
  assert.strictEqual(hits.length, 0, 'inside the ground plan but clear of the structure');
  met = { point: new THREE.Vector3(0, 9, -2.4), normal: new THREE.Vector3(0, 0, 1), depth: 0.1 };
  fly();
  assert.strictEqual(hits.length, 1, 'one dent for one long contact');
  assert.strictEqual(hits[0].obj, solid.obj);
  assert.strictEqual(hits[0].at.y, 9);
});

test('a crashing helicopter dents with the speed it climbed or fell at', () => {
  const g = game('heli');
  const energies = [];
  let met = null;
  g.protect(false);
  g.RC.rotorStrike.handles = () => true;
  g.RC.rotorStrike.update = () => {};
  g.RC.buildingDamage = { covers: () => true, bodyOf: o => o,
    rotor: (obj, at, normal, energy) => energies.push(energy) };
  g.RC.flightStructure = { contact: () => met };
  g.RC.blast = { detonate() {} };
  g.solids([g.wall(-2.4)]);
  g.RC.core.input.keys.Space = true;
  assert.ok(g.RC.flight.board('heli'));
  g.rotorReady();
  for (let i = 0; i < 40; i++) g.RC.flight.update(0.05);
  met = { point: new THREE.Vector3(0, 9, 0), normal: new THREE.Vector3(0, -1, 0), depth: 0.1 };
  g.RC.flight.update(0.05);
  assert.strictEqual(g.deaths.count, 1);
  assert.strictEqual(energies.length, 1);
  assert.ok(energies[0] > 1000, 'energy ' + energies[0]);
});
