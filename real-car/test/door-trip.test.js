'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* the real door trip, on a bare car and a figure made of empty joints */
function setup() {
  const context = vm.createContext({});
  context.window = context;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/vendor/three.min.js'), 'utf8'), context);
  const T = context.THREE;
  const camera = { camera: new T.PerspectiveCamera(), setMode() {} };
  context.RC = {
    camera,
    car: { solidsNear: () => [], groundHeight: () => 0, health: { state: () => 'ok' } },
    traffic: { vehicles: [], wrecks: [] }, police: { roadblocks: [] }, player: { props: [] },
    arrest: {}, audio: { arrest() {} }, models: { characters: { reachGrip() {} } }
  };
  const heads = [];
  context.RC.lanPassengerCamera = { head: (rig, off) => heads.push(off) };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/entry-camera.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/vehicle-entry.js'), 'utf8'), context);

  const scene = new T.Group(), car = new T.Group(), figure = new T.Group();
  scene.add(car, figure);
  const joint = (parent, y) => {
    const o = new T.Object3D();
    o.position.y = y;
    parent.add(o);
    return o;
  };
  const rig = { body: joint(figure, 0), spine: joint(figure, 1) };
  ['L', 'R'].forEach(s => {
    rig['leg' + s] = joint(figure, 0.8);
    rig['knee' + s] = joint(rig['leg' + s], -0.4);
    rig['foot' + s] = joint(rig['knee' + s], -0.4);
    rig['arm' + s] = joint(rig.spine, 0.4);
    rig['elbow' + s] = joint(rig['arm' + s], -0.3);
    rig['palm' + s] = joint(rig['elbow' + s], -0.3);
  });
  const trip = {
    car, side: -1, out: -1, open: 1, lie: null, half: 0.9, heading: 0, distance: 0,
    right: new T.Vector3(1, 0, 0), back: new T.Vector3(0, 0, 1),
    middle: new T.Vector3(), stand: new T.Vector3(-1.4, 0, 0), seat: new T.Vector3(-0.4, 0.5, 0),
    door: { missing: true, swing() {}, sill: new T.Vector3(-0.9, 0.3, 0), seat: new T.Vector3(-0.4, 0.5, 0) }
  };
  const entry = context.RC.vehicleEntry;
  let out = false;
  entry.begin(trip, null, () => { out = true; });
  const state = { pos: new T.Vector3() };
  const frame = () => entry.update(0.05, figure, rig, state, { rest() {} });
  return { T, car, trip, entry, figure, rig, state, frame, camera: camera.camera, heads, out: () => out };
}

test('he still gets out of a car that is eased out of a broken wall', () => {
  const t = setup();
  for (let i = 0; i < 60; i++) {
    if (i < 20) t.car.position.x += 0.07;   /* 1.4 m in all */
    t.car.updateMatrixWorld(true);
    t.frame();
  }
  assert.strictEqual(t.out(), true);
  assert.ok(Math.abs(t.trip.stand.x - (-1.4 + 1.4)) < 1e-6, 'and lands beside where the car now is');
});

test('a car that is knocked away ends the trip', () => {
  const t = setup();
  t.frame();
  t.car.position.x += 0.6;
  t.car.updateMatrixWorld(true);
  t.frame();
  assert.strictEqual(t.entry.active, false);
  assert.strictEqual(t.out(), false);
});

test('broken off while he climbs in from the other way, he stands upright', () => {
  for (const heading of [Math.PI, 1.8, -1.8, 1.3]) {
    const t = setup();
    t.car.rotation.y = t.trip.heading = heading;
    t.car.updateMatrixWorld(true);
    t.trip.rotation.copy(t.car.quaternion);
    t.state.heading = heading;
    for (let i = 0; i < 25; i++) t.frame();
    assert.ok(t.entry.active, 'part way in');
    t.entry.cancel();
    const up = new t.T.Vector3(0, 1, 0).applyQuaternion(t.figure.quaternion);
    assert.ok(up.y > 0.999, 'head over feet at ' + heading);
    const facing = new t.T.Vector3(0, 0, -1).applyQuaternion(t.figure.quaternion);
    assert.ok(Math.abs(facing.x + Math.sin(heading)) < 1e-6, 'facing as he was');
    assert.strictEqual(t.rig.legL.rotation.x, 0);
  }
});

test('chosen from the driver\'s seat, the view goes out with his eyes, his head not drawn', () => {
  const t = setup();
  t.trip.eye = true;
  let furthest = 0, last = null;
  for (let i = 0; i < 60 && !t.out(); i++) {
    t.frame();
    if (t.out()) break;
    if (i > 12) {                    /* past the ease from how it began */
      const eye = t.figure.position.clone();
      furthest = Math.max(furthest, Math.hypot(t.camera.position.x - eye.x, t.camera.position.z - eye.z));
      if (last) assert.ok(t.camera.position.distanceTo(last) < 0.35, 'no jump');
      last = t.camera.position.clone();
    }
  }
  assert.ok(t.out());
  assert.ok(furthest < 0.9, 'never a look from across the road: ' + furthest);
  assert.deepStrictEqual([t.heads[0], t.heads.at(-1)], [true, false]);
});
