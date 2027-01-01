/* node --test real-car/test/ — a passenger chooses his own view. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

test('the camera key switches the passenger\'s own view, and the driver\'s for a driver', () => {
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
  ps.mode = 'driving';
  press(RC);
  assert.deepStrictEqual(set, ['cockpit']);
});

test('a passenger\'s eyes are in his own seat, and leaving it gives the car its outside back', () => {
  const RC = { models: { vehicleAccess: { get: () => ({ seat: { x: -0.4, y: 0.6, z: -0.1 } }) } } };
  const group = () => ({ children: [], position: { set() {} }, scale: {},
    add(...o) { this.children.push(...o); }, remove(o) { this.children.splice(this.children.indexOf(o), 1); } });
  const part = () => { const g = group(); g.userData = {}; g.position.z = 0; return g; };
  RC.models.cockpit = { dashboard: part, wheel: part, seat: part, frame: part };
  new Function('window', 'RC', 'THREE', fs.readFileSync(__dirname + '/../js/lan/passenger-camera.js', 'utf8'))(
    { RC }, RC, { Group: function () { return group(); } });
  const view = RC.lanPassengerCamera;
  assert.ok(view.eye({}, 1).x > 0 && view.eye({}, 2).x < 0 && view.eye({}, 3).x > 0);
  assert.ok(view.eye({}, 2).z > view.eye({}, 1).z + 0.5);
  const car = group(), body = { visible: true }, off = { visible: false };
  car.add(body, off);
  view.cabin(car);
  view.cabin(car);
  assert.strictEqual(body.visible, false);
  assert.strictEqual(car.children.length, 3);
  view.cabin(null);
  assert.deepStrictEqual([body.visible, off.visible, car.children.length], [true, false, 2]);
});
