/* node --test real-car/test/ — a passenger chooses his own view. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const THREE = require('../js/vendor/three.min.js');

test('the camera key switches the passenger\'s own view, a tank\'s in a tank, and the driver\'s for a driver', () => {
  const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
  const toggle = app.match(/function toggleCamera\([\s\S]*?\n  }\n/)[0];
  const set = [];
  let mine = 0;
  const ps = { mode: 'passenger' };
  const RC = { player: { state: ps }, camera: { getMode: () => 'chase', setMode: m => set.push(m), snap() {} },
    save: { save() {} }, car: { state: {} }, lanVehicles: { toggleView() { mine++; } } };
  const press = new Function('RC', 'var save = {}, state = "play";' + toggle + 'toggleCamera();');
  press(RC);
  assert.deepStrictEqual(set, []);
  assert.strictEqual(mine, 1);
  ps.mode = 'tank';
  RC.tankDrive = { toggleView() { mine++; } };
  press(RC);
  assert.deepStrictEqual(set, []);
  assert.strictEqual(mine, 2);
  ps.mode = 'driving';
  press(RC);
  assert.deepStrictEqual(set, ['cockpit']);
});

test('a passenger\'s eyes come from the car\'s own cabin, and its outside is never hidden', () => {
  const RC = { models: { vehicleAccess: { get: () => ({ seat: { x: -0.4, y: 0.6, z: -0.1 } }) } } };
  const group = () => ({ children: [], position: { set() {} }, scale: {},
    add(...o) { this.children.push(...o); }, remove(o) { this.children.splice(this.children.indexOf(o), 1); } });
  new Function('window', 'RC', 'THREE', fs.readFileSync(__dirname + '/../js/lan/passenger-camera.js', 'utf8'))(
    { RC }, RC, { Group: function () { return group(); } });
  const view = RC.lanPassengerCamera;
  /* with no cabin module the eyes keep the guessed offsets from the driver's seat */
  assert.ok(view.eye({}, 1).x > 0 && view.eye({}, 2).x < 0 && view.eye({}, 3).x > 0);
  assert.ok(view.eye({}, 2).z > view.eye({}, 1).z + 0.5);

  /* with the cabin module the eyes are its real seat anchors */
  const fitted = { speed: null, gauges(s) { this.speed = s; } };
  let record = null;
  RC.models.cabinOccupants = {
    of: () => record,
    fit: mesh => { mesh.fitted = (mesh.fitted || 0) + 1; return record = fitted; },
    eye: (mesh, seat) => ({ x: seat, y: 1.2, z: -0.1 }),
  };
  /* with the cabin module the eyes are its real seat anchors; a rear seat
     leans inboard from its anchor, a front seat keeps it exactly */
  assert.deepStrictEqual(view.eye({}, 1), { x: 1, y: 1.2, z: -0.1 });
  const leaned = view.eye({}, 2);
  assert.ok(leaned.x < 2 && leaned.x > 0 && leaned.z < -0.1 && leaned.yaw < 0,
    'the rear eye leans toward the middle from its anchor: ' + JSON.stringify(leaned));

  /* the car's own cabin is fitted once, its dials follow, and nothing of the
     outside is hidden or replaced */
  const car = group(), body = { visible: true }, off = { visible: false };
  car.add(body, off);
  view.cabin(car, 4);
  view.cabin(car, 4);
  assert.strictEqual(body.visible, true, 'the outside is never hidden');
  assert.strictEqual(off.visible, false);
  assert.strictEqual(car.children.length, 2, 'no stretched cabin is added');
  assert.strictEqual(car.fitted, 1, 'the cabin is fitted once');
  assert.strictEqual(fitted.speed, 4, 'the dials follow the car');
});

test('a rear passenger leans inboard so the road ahead shows past the front seat', () => {
  const RC = { models: { vehicleAccess: { get: () => ({ seat: { x: -0.4, y: 0.6, z: -0.1 } }) } } };
  new Function('window', 'RC', 'THREE', fs.readFileSync(__dirname + '/../js/lan/passenger-camera.js', 'utf8'))(
    { RC }, RC, {});
  const view = RC.lanPassengerCamera;
  /* the cabin's own anchors: rear left behind the driver, rear right beside it */
  RC.models.cabinOccupants = { of: () => ({}), fit: () => ({}), eye: (mesh, seat) =>
    seat > 1 ? { x: seat === 2 ? -0.36 : 0.36, y: 1.15, z: 0.55 } : { x: -0.36, y: 1.2, z: -0.1 } };
  const rear = view.eye({}, 2);
  assert.ok(rear.x > -0.36, 'the eye leans toward the middle of the car: ' + rear.x);
  assert.ok(rear.x < 0, 'but stays on his own side, inside the cabin');
  assert.ok(rear.z < 0.55, 'and a little forward');
  assert.ok(rear.yaw > 0, 'the sightline turns inboard, past the front seat: ' + rear.yaw);
  const right = view.eye({}, 3);
  assert.ok(right.x < 0.36 && right.x > 0 && right.yaw < 0, 'mirrored for the rear right seat');
  /* the front seats keep their own eyes exactly as the cabin anchors them */
  assert.deepStrictEqual(view.eye({}, 1), { x: -0.36, y: 1.2, z: -0.1 });
  /* a centre rear seat has no front seat to lean past */
  RC.models.cabinOccupants.eye = () => ({ x: 0, y: 1.15, z: 0.55 });
  assert.deepStrictEqual(view.eye({}, 2), { x: 0, y: 1.15, z: 0.55 });
});

test('a seat yaw turns the look direction without moving the eye around the car', () => {
  const source = fs.readFileSync(__dirname + '/../js/camera.js', 'utf8');
  const target = source.match(/function cockpitTarget\([\s\S]*?\n  }\n/)[0];
  const run = new Function('RC', 'fittedMesh', 'fittedCabinApi', 'tuning', 'lookYaw', 'lookPitch',
    'camera', 'THREE', 'carState', 'outPos', 'outLook', target + '\ncockpitTarget(carState, outPos, outLook);');
  const RC = { vehicleRoll: { state: null } }, camera = { up: new THREE.Vector3() };
  function view(eyeYaw) {
    const carState = { eye: { x: 1, y: 1.2, z: 2 }, pos: new THREE.Vector3(10, 0, 20),
      heading: 0.3, bodyPitch: 0, bodyRoll: 0, eyeYaw };
    const outPos = new THREE.Vector3(), outLook = new THREE.Vector3();
    run(RC, () => null, () => null, { cockpitEye: {} }, 0, 0, camera, THREE, carState, outPos, outLook);
    return { pos: outPos, look: outLook };
  }
  const straight = view(0), turned = view(-Math.PI / 2);
  assert.ok(straight.pos.distanceTo(turned.pos) < 1e-9, 'the eye stays in the same world place');
  const direction = turned.look.clone().sub(turned.pos).normalize();
  const expected = new THREE.Vector3(Math.sin(-Math.PI / 2), 0, -Math.cos(-Math.PI / 2))
    .applyEuler(new THREE.Euler(0, 0.3, 0, 'YXZ'));
  assert.ok(direction.distanceTo(expected) < 1e-6, 'only the look direction takes the seat yaw: ' +
    direction.toArray() + ' vs ' + expected.toArray());
});
