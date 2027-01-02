/* node --test real-car/test/ — a passenger chooses his own view. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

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
  assert.deepStrictEqual(view.eye({}, 2), { x: 2, y: 1.2, z: -0.1 });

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
