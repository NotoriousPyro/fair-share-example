/* node --test real-car/test/ — taking off from the pad: lift held since before
 * boarding still counts, and the instruments say how ready the rotor is. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');

const made = [];
const element = () => {
  const e = { style: {}, classList: { add() {}, remove() {} }, appendChild() {},
    addEventListener() {}, setAttribute() {} };
  made.push(e);
  return e;
};
global.window = global;
global.document = { createElement: element, getElementById: element, head: element(), body: element() };
global.addEventListener = () => {};
let fine = true;
global.matchMedia = () => ({ matches: fine });
global.THREE = require('../js/vendor/three.min.js');
global.RC = {
  core: { scene: new THREE.Scene(), input: { keys: {}, touch: {} } },
  camera: { camera: new THREE.PerspectiveCamera() },
  car: { update() {}, groundHeight: () => 0, solidsNear: () => [] },
  audio: { engine() {} },
  app: { getState: () => 'play' },
  player: { state: { mode: 'foot', pos: new THREE.Vector3() }, hideBody() {} },
  data: { inputMap: { keys: { camera: ['KeyZ'], enterExit: ['KeyF'] } } }
};
require('../js/helicopter-controls.js');
require('../js/flight.js');

const mesh = new THREE.Group();
let spin = 0;
Object.assign(mesh.userData, { mount: { door: new THREE.Vector3() },
  update: (dt, state) => (spin = state.stopped ? 0 : Math.min(1, spin + dt / 8)) });
const craft = RC.flight.add('heli', mesh);

test('lift held while boarding takes it up as soon as the rotor is ready', () => {
  RC.core.input.keys.Space = true;
  RC.flight.board('heli');
  for (let i = 0; i < 100; i++) RC.flight.update(0.05);
  assert.ok(craft.grounded, 'not before the rotor is ready');
  assert.match(RC.flight.hint(craft, true), /^Rotor \d+% .*keep holding/);
  for (let i = 0; i < 100; i++) RC.flight.update(0.05);
  assert.ok(!craft.grounded && mesh.position.y > 0.5, 'up at ' + mesh.position.y);
});

test('on the pad the instruments count the rotor up, then name the lift control', () => {
  const pad = Object.assign({}, craft, { grounded: true, spin: 0.45 });
  assert.equal(RC.flight.hint(pad, false), 'Rotor 50% \u00b7 spinning up\u2026');
  pad.spin = 1;
  assert.equal(RC.flight.hint(pad, false), 'Rotor ready \u00b7 hold Space');
  assert.equal(RC.flight.hint(pad, true), '', 'nothing to say while it lifts');
  fine = false;
  assert.equal(RC.flight.hint(pad, false), 'Rotor ready \u00b7 hold Up');
  pad.mesh = { userData: { rotorDamage: { lift: 0.9, yaw: 1 } } };
  assert.equal(RC.flight.hint(pad, false), 'Damaged rotor ready \u00b7 hold Up');
  pad.mesh.userData.rotorDamage.lift = 0.5;
  assert.match(RC.flight.hint(pad, false), /^Rotor broken/);
});
