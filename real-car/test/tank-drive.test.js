'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const harm = [], shoves = [], traffic = { vehicles: [], wrecks: [] };

test('a captured tank stops at walls, lets its driver out on a free side and shrugs off harm', () => {
  const calls = [], listeners = {};
  let wall = [], mode = 'foot', protectedTank = false;
  const vec = (x = 0, z = 0) => ({ x, y: 0, z, copy(o) { this.x = o.x; this.z = o.z; return this; } });
  const state = { pos: vec(), heading: 0, speed: 0 };
  const tank = { state, group: { position: state.pos, userData: {} }, bounds: { halfWidth: 1.8, halfLength: 3.5 },
    corners: () => [{ x: state.pos.x, z: state.pos.z - 3.5 }],
    drive(dt, input) { state.speed = input.throttle * 4; state.pos.z -= state.speed * dt; },
    update() {}, aim() {} };
  let input = { throttle: 1 }, stop = null;
  const RC = {
    car: { solidsNear: () => wall, groundHeight: () => 0, health: { state: () => 'ok', damage: (m, n) => harm.push(n) },
      shoveVehicle: (v, dx, dz) => { shoves.push([dx, dz]); return !v.jammed; },
      shoveStanding: () => false },
    cheats: { protectsVehicle: () => protectedTank },
    knockdown: { hit() {}, update() {}, reset() {}, inHull: () => false },
    traffic, police: { roadblocks: [] },
    player: { state: { get mode() { return mode; }, pos: vec() }, touch: () => false,
      board() { mode = 'tank'; }, alight(at) { mode = 'foot'; calls.push(at); } },
    core: { input: { state: () => input }, scene: { add() {}, remove() {} } },
    camera: { setMode() {}, snap() {}, update() { throw stop; } },
    hud: { flash() {} }, app: { getState: () => 'play' }
  };
  const any = () => ({ style: {}, addEventListener() {} });
  const context = { window: { RC, addEventListener(type, fn) { listeners[type] = fn; } }, RC,
    document: { createElement: any, body: { appendChild() {}, classList: { toggle() {} } } },
    THREE: { Mesh: function () {}, RingGeometry: function () {}, MeshBasicMaterial: function () {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/tank-drive.js'), 'utf8'), context);
  const drive = context.window.RC.tankDrive;
  const step = () => { stop = new Error('seen enough'); assert.throws(() => drive.update(0.05), /seen enough/); };

  assert.ok(drive.take(tank));
  step();
  assert.ok(state.pos.z < 0);
  /* a car in its way is shoved aside and broken, and one that cannot give
     way stops it */
  const car = { mesh: { parent: {}, position: { x: 0.5, z: state.pos.z - 4 } } };
  traffic.vehicles.push(car);
  let z = state.pos.z;
  step();
  assert.ok(state.pos.z < z, 'drives on into it');
  assert.ok(shoves[0][0] > 0 && harm[0] > 0, 'to the side it stands on');
  car.jammed = true;
  car.mesh.position.z = state.pos.z - 4;
  z = state.pos.z;
  step();
  assert.strictEqual(state.pos.z, z);
  traffic.vehicles.pop();
  step();
  const at = state.pos.z;
  wall = [{ x: 0, z: at - 4.2, cos: 1, sin: 0, hx: 3, hz: 0.6 }];
  step();
  step();
  assert.ok(state.pos.z >= at - 0.2, 'stopped short of the wall');
  assert.strictEqual(state.speed, 0);

  /* a wall along the right side: he climbs out on the left */
  wall = [{ x: state.pos.x - 2.8, z: state.pos.z, cos: 1, sin: 0, hx: 0.5, hz: 5 }];
  assert.ok(drive.leave());
  assert.ok(calls[0].x > 0);
  assert.strictEqual(drive.reach({ x: 30, z: 0 }), null);

  assert.ok(drive.take(tank));
  protectedTank = true;
  listeners['rc:vehicle-destroyed']({ detail: { mesh: tank.group } });
  assert.ok(drive.active(), 'protection prevents a forced destruction from ejecting the driver');
  protectedTank = false;
  listeners['rc:vehicle-destroyed']({ detail: { mesh: tank.group } });
  assert.strictEqual(drive.active(), false, 'a real wreck still ejects him');
});

test('a tank knocks over what stands in its way and breaks timber walls', () => {
  const box = (name, x, z, extra) => Object.assign({ x, z, cos: 1, sin: 0, hx: 0.25, hz: 0.25,
    obj: { name, userData: {}, position: {}, quaternion: {} } }, extra);
  const tipped = [], struck = [];
  let rebuilt = 0;
  const lamp = box('', 1.5, -3, {}), far = box('', 9, -3, {});
  lamp.obj.userData.poles = far.obj.userData.poles = [];
  const wall = box('home', 0, -3.5, { hx: 4, hz: 0.12 });
  const RC = {
    car: { solidsNear: () => [lamp, far, wall], refreshSolids: () => rebuilt++ },
    world: { tipPole: (x, z) => { tipped.push([x, z]); return () => {}; } },
    vehicleBreach: { strike: (obj, at, car, mass) => { struck.push({ obj, at, car, mass }); return 0.9; } }
  };
  const context = { window: { RC }, RC, THREE: { Vector3: function () { this.normalize = () => this; } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/knockdown.js'), 'utf8'), context);
  const hull = { x: 0, z: 0, heading: 0, hx: 1.75, hz: 3.45 };

  assert.ok(context.window.RC.knockdown.hit(hull, 0.1));
  assert.deepStrictEqual(tipped, [[1.5, -3]], 'the pole under the hull, not the far one');
  assert.strictEqual(rebuilt, 1);
  assert.strictEqual(struck[0].obj, wall.obj);
  assert.ok(struck[0].car.vz < -4, 'breaks it even from a crawl');
  assert.ok(Math.abs(struck[0].at.z + 3.38) < 0.01 && struck[0].mass > 30000);
});

test('A steers left and D steers right, the gun follows the camera ray and fire reads the fresh muzzle', () => {
  const driven = [], aimed = [], reports = [], sights = [];
  let input = { steer: 0, throttle: 0, brake: 0 };
  let wallAt = null;                       /* z beyond which the view is blocked */
  let muzzleAt = { x: 0, y: 2, z: -4 };    /* where the stub muzzle stands */
  function V(x, y, z) {
    return { x, y, z,
      clone() { return V(this.x, this.y, this.z); },
      copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; },
      addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; },
      applyQuaternion() { return this; },
      distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); } };
  }
  const state = { pos: V(0, 0, 0), heading: 0, speed: 0 };
  const tank = { state, group: { position: state.pos, userData: {} },
    bounds: { halfWidth: 1.75, halfLength: 3.45 }, corners: () => [],
    turret: { getWorldPosition(v) { return v.copy({ x: 0, y: 1.57, z: 0.15 }); } },
    drive(dt, inp) { driven.push(inp); },
    update() {},
    aim(point) { aimed.push({ x: point.x, y: point.y, z: point.z }); return 0; },
    muzzle: { getWorldPosition(v) { return v.copy(muzzleAt); },
      getWorldQuaternion(q) { return q; } } };
  const RC = {
    car: { solidsNear: () => [], groundHeight: () => 0,
      health: { state: () => 'ok', damage() {}, reset() {} },
      shoveVehicle: () => true, shoveStanding: () => false,
      removeDynamicStatic() {} },
    knockdown: { hit() {}, update() {}, reset() {}, inHull: () => false },
    traffic: { vehicles: [], wrecks: [] }, police: { roadblocks: [], report: (k, o) => reports.push(o) },
    blast: { clear: (from, p) => wallAt === null || p.z > wallAt, detonate() {} },
    player: { state: { pos: V(), heading: 0, speed: 0 }, touch: () => false, board() {}, alight() {} },
    core: { input: { state: () => input }, scene: { add() {}, remove() {} } },
    camera: { setMode() {}, snap() {}, update() {},
      camera: { getWorldPosition(v) { return v.copy({ x: 0, y: 5, z: 10 }); },
        getWorldDirection(v) { return v.copy({ x: 0, y: -0.1, z: -1 }); } } },
    hud: { flash() {} }, app: { getState: () => 'play' },
    audio: { explosion() {} },
    tankSights: { update(dt, view) { sights.push(view); }, show() {} },
    tankShells: { path: from => V(from.x, from.y, from.z - 50),
      fire: () => ({ fly: () => false, remove() {} }) },
    data: { inputMap: { keys: { fire: ['Space'] } } }
  };
  const any = () => ({ style: {}, addEventListener() {}, disabled: false });
  const context = { window: { RC, addEventListener() {} }, RC,
    document: { createElement: any, body: { appendChild() {}, classList: { toggle() {} } } },
    THREE: { Vector3: function (x, y, z) { return V(x || 0, y || 0, z || 0); },
      Quaternion: function () { return {}; },
      Mesh: function () { return { position: V(), quaternion: { copy() {} }, geometry: {}, material: {} }; },
      RingGeometry: function () {}, SphereGeometry: function () {},
      MeshBasicMaterial: function () { return {}; } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/tank-drive.js'), 'utf8'), context);
  const drive = context.window.RC.tankDrive;
  const step = (n = 1) => { for (let i = 0; i < n; i++) drive.update(0.05); };

  assert.ok(drive.take(tank));
  /* A is steer -1 in the game's input; the model's tracks take positive as
     left, so the driver must hand it +1. D hands it -1. */
  input = { steer: -1, throttle: 0, brake: 0 };
  step();
  assert.strictEqual(driven[0].steer, 1, 'A turns left');
  input = { steer: 1, throttle: 0, brake: 0 };
  step();
  assert.strictEqual(driven[1].steer, -1, 'D turns right');
  input = { steer: 0, throttle: 0, brake: 0 };

  /* the turret slews to where the camera's centre ray meets the ground */
  step();
  const at = aimed[aimed.length - 1];
  assert.ok(Math.abs(at.z + 40) < 3 && Math.abs(at.y - 0.2) < 0.01,
    'aims at the ray ground hit, got ' + JSON.stringify(at));
  /* a wall across the ray: the target stops at the wall, not beyond it */
  wallAt = -20;
  step();
  const atWall = aimed[aimed.length - 1];
  assert.ok(Math.abs(atWall.z + 20) < 3, 'stops at the wall, got ' + JSON.stringify(atWall));
  wallAt = null;

  /* the sights are fed the shell's path every frame */
  assert.ok(sights.length > 0 && sights[sights.length - 1].aboard === true);
  assert.ok(sights[sights.length - 1].to && sights[sights.length - 1].from);

  /* the muzzle transform is exposed and read fresh, so a shell fired
     mid-turn leaves along the barrel as it lies now */
  assert.strictEqual(typeof drive.muzzle, 'function');
  const m1 = drive.muzzle();
  assert.ok(Math.abs(m1.pos.z + 4) < 0.01 && Math.abs(m1.dir.z + 1) < 0.01);
  muzzleAt = { x: 3, y: 2, z: -2 };        /* the turret slewed meanwhile */
  const m2 = drive.muzzle();
  assert.ok(Math.abs(m2.pos.x - 3) < 0.01, 'fresh, not cached');
  step(25);                                /* reload waits out */
  assert.ok(drive.fire());
  assert.ok(Math.abs(reports[0].x - 3) < 0.01, 'fires from the barrel as it lies now');
});

test('a car between the camera and the turret does not drag the gun back, and the ring keeps up with a swing', () => {
  const aimed = [];
  let err = 0, paths = 0, from = { x: 0, y: 5, z: 10 }, dir = { x: 0, y: -0.1, z: -1 };
  let input = { steer: 0, throttle: 0, brake: 0 };
  function V(x, y, z) {
    return { x, y, z,
      clone() { return V(this.x, this.y, this.z); },
      copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; },
      addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; },
      applyQuaternion() { return this; },
      distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); } };
  }
  const state = { pos: V(0, 0, 0), heading: 0, speed: 0 };
  const tank = { state, group: { position: state.pos, userData: {} },
    bounds: { halfWidth: 1.75, halfLength: 3.45 }, corners: () => [],
    turret: { getWorldPosition(v) { return v.copy({ x: 0, y: 1.57, z: 0.15 }); } },
    drive() {}, update() {},
    aim(point) { aimed.push({ x: point.x, y: point.y, z: point.z }); return err; },
    muzzle: { getWorldPosition(v) { return v.copy({ x: 0, y: 2, z: -4 }); },
      getWorldQuaternion(q) { return q; } } };
  const RC = {
    car: { solidsNear: () => [], groundHeight: () => 0,
      health: { state: () => 'ok', damage() {}, reset() {} },
      shoveVehicle: () => true, shoveStanding: () => false, removeDynamicStatic() {} },
    knockdown: { hit() {}, update() {}, reset() {}, inHull: () => false },
    traffic, police: { roadblocks: [], report() {} },
    blast: { clear: () => true, detonate() {} },
    player: { state: { pos: V(), heading: 0, speed: 0 }, touch: () => false, board() {}, alight() {} },
    core: { input: { state: () => input }, scene: { add() {}, remove() {} } },
    camera: { setMode() {}, snap() {}, update() {},
      camera: { getWorldPosition(v) { return v.copy(from); },
        getWorldDirection(v) { return v.copy(dir); } } },
    hud: { flash() {} }, app: { getState: () => 'play' },
    audio: { explosion() {} },
    tankSights: { update() {}, show() {} },
    tankShells: { path: from2 => { paths++; return V(from2.x, from2.y, from2.z - 50); },
      fire: () => ({ fly: () => false, remove() {} }) },
    data: { inputMap: { keys: { fire: ['Space'] } } }
  };
  const any = () => ({ style: {}, addEventListener() {}, disabled: false });
  const context = { window: { RC, addEventListener() {} }, RC,
    document: { createElement: any, body: { appendChild() {}, classList: { toggle() {} } } },
    THREE: { Vector3: function (x, y, z) { return V(x || 0, y || 0, z || 0); },
      Quaternion: function () { return {}; },
      Mesh: function () { return { position: V(), quaternion: { copy() {} }, geometry: {}, material: {} }; },
      RingGeometry: function () {}, SphereGeometry: function () {},
      MeshBasicMaterial: function () { return {}; } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/tank-drive.js'), 'utf8'), context);
  const drive = context.window.RC.tankDrive;
  const step = (n = 1) => { for (let i = 0; i < n; i++) drive.update(0.05); };

  assert.ok(drive.take(tank));
  /* a cruiser right behind the hull, between the eye and the turret pivot:
     the ray must reach past it, not aim at it */
  traffic.vehicles.push({ mesh: { parent: {}, position: V(0, 0, 6) } });
  step();
  const at = aimed[aimed.length - 1];
  assert.ok(at.z < -30, 'aims past the cruiser to the road ahead, got ' + JSON.stringify(at));
  traffic.vehicles.pop();

  /* intentional rear aim: the view swung round in front of the tank looks
     back, and the gun follows it behind the hull */
  from = { x: 0, y: 5, z: -10 }; dir = { x: 0, y: -0.1, z: 1 };
  step();
  const back = aimed[aimed.length - 1];
  assert.ok(back.z > 30, 'rear aim still reaches behind the hull, got ' + JSON.stringify(back));
  from = { x: 0, y: 5, z: 10 }; dir = { x: 0, y: -0.1, z: -1 };

  /* the predicted burst is refreshed often while the gun swings and slowly
     once it has settled */
  const steady0 = paths;
  step(6);
  const steady = paths - steady0;
  assert.ok(steady <= 3, 'settled: a few refreshes, got ' + steady);
  err = 1;                                   /* the turret is still swinging */
  const swing0 = paths;
  step(6);
  const swing = paths - swing0;
  assert.ok(swing >= 5, 'swinging: the ring keeps up, got ' + swing);
});
