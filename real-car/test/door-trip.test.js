'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the real door trip, on a bare car and a figure made of empty joints */
function setup(options) {
  const context = vm.createContext({});
  context.window = context;
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/vendor/three.min.js'), 'utf8'), context);
  const T = context.THREE;
  const camera = { camera: new T.PerspectiveCamera(), setMode() {} };
  const grips = [];
  context.RC = {
    camera,
    car: { solidsNear: () => [], groundHeight: () => 0, health: { state: () => 'ok' } },
    traffic: { vehicles: [], wrecks: [] }, police: { roadblocks: [] }, player: { props: [] },
    arrest: {}, audio: { arrest() {} }, models: { characters: { reachGrip: (...args) => grips.push(args) } }
  };
  const heads = [];
  context.RC.lanPassengerCamera = { head: (rig, off) => heads.push(off) };
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/entry-camera.js'), 'utf8'), context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/vehicle-entry.js'), 'utf8'), context);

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
  Object.assign(trip, options || {});
  Object.keys(trip).forEach(key => {
    if (Array.isArray(trip[key])) trip[key] = new T.Vector3().fromArray(trip[key]);
  });
  const entry = context.RC.vehicleEntry;
  let out = false;
  entry.begin(trip, null, () => { out = true; });
  const state = { pos: new T.Vector3() };
  const frame = () => entry.update(0.05, figure, rig, state, { rest() {} });
  return { T, car, trip, entry, figure, rig, state, frame, camera: camera.camera, heads, grips, out: () => out };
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

test('a raised cab puts a foot on its step and a hand on its rail', () => {
  const t = setup({ stand: [-1.4, 0, -1.9], seat: [-0.55, 1.26, -2.05],
    step: [-1, 0.42, -1.58], handhold: [-1.1, 1.45, -1.68] });
  t.trip.door.sill.set(-1, 1, -2.05);
  t.trip.door.seat.copy(t.trip.seat);
  let nearest = Infinity, held = false;
  for (let i = 0; i < 35; i++) {
    t.frame();
    t.car.updateMatrixWorld(true);
    t.figure.updateMatrixWorld(true);
    const step = t.car.localToWorld(t.trip.step.clone().add(new t.T.Vector3(0, 0.09, 0)));
    for (const side of ['L', 'R']) {
      const foot = t.rig['foot' + side].getWorldPosition(new t.T.Vector3());
      nearest = Math.min(nearest, foot.distanceTo(step));
    }
    const rail = t.car.localToWorld(t.trip.handhold.clone());
    for (const grip of t.grips) {
      const target = t.rig.spine.localToWorld(grip[3].clone());
      if (grip[5] > 0 && target.distanceTo(rail) < 1e-6) held = true;
    }
  }
  assert.ok(nearest < 0.5, 'the foot follows the raised step: ' + nearest);
  assert.ok(held, 'the hand reaches the actual handhold');
});
