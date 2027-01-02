/* The people in a taken vehicle get out before the player gets in. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function setup() {
  const context = vm.createContext({});
  context.window = context;
  const run = (f) => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), context);
  run('vendor/three.min.js');
  const T = context.THREE;
  const joint = (parent, x, y) => {
    const o = new T.Object3D();
    o.position.set(x, y, 0);
    parent.add(o);
    return o;
  };
  /* somebody sitting, made of empty joints */
  const person = (place) => {
    const figure = new T.Group(), rig = {};
    figure.position.copy(place.at);
    const spine = joint(figure, 0, 1);
    ['L', 'R'].forEach((s, i) => {
      rig['leg' + s] = joint(figure, i - 0.5, 0.8);
      rig['knee' + s] = joint(rig['leg' + s], 0, -0.4);
      rig['foot' + s] = joint(rig['knee' + s], 0, -0.4);
      rig['arm' + s] = joint(spine, i - 0.5, 0.4);
      rig['elbow' + s] = joint(rig['arm' + s], 0, -0.3);
      rig['palm' + s] = joint(rig['elbow' + s], 0, -0.3);
    });
    return { figure, rig };
  };
  const fled = [], thefts = [];
  const scene = new T.Group();
  context.RC = {
    core: { scene }, audio: { arrest() {} }, car: { groundHeight: () => 0 },
    models: {
      characters: { reachGrip() {} },
      vehicleCrew: { release(place) {
        if (place.userData.gone) return null;
        place.userData.gone = true;
        return person(place);
      } }
    },
    vehicleEntry: { opening: (mesh, side) => door(side) },
    player: { flee: (figure, rig, way) => fled.push({ figure, way: way.clone() }),
      stolen: (v) => thefts.push(v) }
  };
  const door = (side) => ({ side, out: side, stand: new T.Vector3(side * 2, 0, 0),
    door: { side, missing: false, swing() {}, sill: new T.Vector3(side, 1, 0) } });
  run('driver-extraction.js');
  const mesh = new T.Group();
  const seat = (x) => ({ visible: true, userData: { gone: false }, at: new T.Vector3(x, 1, 0) });
  mesh.crew = [seat(-0.5), seat(0.5)];
  const figure = new T.Group(), hands = person({ at: new T.Vector3() });
  const trip = Object.assign(door(-1), { open: 1, seat: new T.Vector3(-0.5, 1, 0),
    right: new T.Vector3(1, 0, 0), back: new T.Vector3(0, 0, 1) });
  const player = { figure, rig: Object.assign({ spine: new T.Object3D() }, hands.rig),
    state: { pos: new T.Vector3() }, walk: { rest() {} } };
  const extraction = context.RC.driverExtraction;
  const frames = (seconds) => {
    let busy = true;
    for (let t = 0; t < seconds; t += 0.05) {
      if (busy) busy = extraction.step(trip, 0.05, player);
      extraction.update(0.05);
    }
    return busy;
  };
  return { context, mesh, trip, extraction, frames, fled, thefts, scene };
}

test('both are pulled out, one to each side, before the player climbs in', () => {
  const t = setup(), vehicle = {};
  t.trip.extract = t.extraction.plan(vehicle, t.mesh);
  assert.strictEqual(t.frames(0.4), true);
  assert.strictEqual(t.scene.children.length, 0, 'he keeps his seat until the door is open and held');
  assert.strictEqual(t.thefts.length, 0);
  assert.strictEqual(t.frames(3.5), false, 'now he may climb in');
  assert.strictEqual(t.thefts.length, 1);
  assert.strictEqual(vehicle.pulled, true, 'nobody drives it on');
  assert.strictEqual(t.fled.length, 2);
  assert.deepStrictEqual(t.fled.map((f) => f.figure), Array.from(t.scene.children), 'the very people who sat there');
  assert.ok(t.fled[0].way.x < 0 && t.fled[1].way.x > 0, 'driver left, passenger right');
  assert.ok(t.fled.every((f) => Math.abs(f.figure.position.y) < 1e-6 && Math.abs(f.figure.position.x) > 2),
    'on the road, clear of the cab');
});

test('broken off after the grip, driver and passenger still get out', () => {
  const t = setup();
  t.trip.extract = t.extraction.plan({}, t.mesh);
  for (let i = 0; i < 14; i++) t.extraction.step(t.trip, 0.05, {
    figure: t.scene.clone(), rig: Object.assign({ spine: t.scene.clone() }, jointless(t)),
    state: { pos: t.trip.stand.clone() }, walk: { rest() {} }
  });
  for (let i = 0; i < 60; i++) t.extraction.update(0.05);
  assert.strictEqual(t.fled.length, 2, 'nobody is left sitting in a car that is taken later');
});

function jointless(t) {
  const rig = {};
  for (const name of ['armL', 'armR', 'elbowL', 'elbowR', 'palmL', 'palmR']) rig[name] = t.scene.clone(false);
  return rig;
}

test('an empty, parked or police vehicle has nobody to pull out', () => {
  const t = setup();
  assert.strictEqual(t.extraction.plan({ parked: true }, t.mesh), null);
  assert.strictEqual(t.extraction.plan({ type: 'cruiser' }, t.mesh), null);
  assert.strictEqual(t.extraction.plan(null, t.mesh), null);
  t.mesh.crew[0].userData.gone = true;
  assert.strictEqual(t.extraction.plan({}, t.mesh), null, 'taken once, it stays empty');
});

test('a friend who only watches sees both leave, and the door opened for it', () => {
  const t = setup();
  let swung = 0;
  const open = t.context.RC.vehicleEntry.opening;
  t.context.RC.vehicleEntry.opening = (mesh, side) => {
    const way = Object.assign(open(mesh, side), { right: t.trip.right, back: t.trip.back });
    way.door.swing = (k) => { swung = Math.max(swung, k); };
    return way;
  };
  t.extraction.watch(t.mesh, -1);
  for (let i = 0; i < 80; i++) t.extraction.update(0.05);
  assert.strictEqual(t.fled.length, 2);
  assert.strictEqual(swung, 1);
  t.extraction.watch(t.mesh, -1);
  for (let i = 0; i < 80; i++) t.extraction.update(0.05);
  assert.strictEqual(t.fled.length, 2, 'told again, nobody comes back');
});
