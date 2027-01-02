/* A flown helicopter and a moving car push on each other. */
'use strict';
require('./helpers/script-limit.js');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.window = { RC: {} };
global.RC = window.RC;
eval(fs.readFileSync(path.join(__dirname, '..', 'js', 'aircraft-contact.js'), 'utf8'));
const contact = RC.aircraftContact;

const mesh = { parent: {}, visible: true, position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 }, userData: { size: { height: 1.5 } } };
let car, pushed, toppled;
RC.car = { contactVehicles: () => [car], contactPush: (c, x, z) => { pushed.x += x; pushed.z += z; } };
RC.vehicleRoll = { topple: () => { toppled++; return true; } };

function meet(height, x, y, over) {
  car = { mesh, x: 0, y: 0, z: 0, heading: 0, vx: 0, vz: -15, hx: 0.95, hz: 2.3, height, mass: 1400 };
  pushed = { x: 0, z: 0 };
  toppled = 0;
  return Object.assign({ kind: 'heli', yaw: 0, speed: 0, climb: -1, roll: 0, driftX: 0, driftZ: -15,
    mesh: { position: { x, y, z: 0 }, rotation: { y: 0 }, userData: {} } }, over);
}

/* clean overhead */
let c = meet(1.5, 0, 3);
assert.strictEqual(contact.press(c, {}, 1 / 60), null);

/* a gentle landing on a car going faster: the car is held back, he is taken along */
c = meet(1.5, 0, 0.9, { driftZ: -13 });
let on = contact.press(c, { down: true }, 1 / 60);
assert(on.resting && !on.crash);
assert(c.mesh.position.y > 0.9, 'lifted onto the roof');
assert(c.driftZ < -13 && pushed.z > 0, 'friction acts on both');
assert(contact.touches[0].load > 10000);

/* the loaded car sinks, and its tilt does not add up while its owner only moves it up and down */
for (let i = 0; i < 300; i++) {
  mesh.position.y = 0;
  contact.press(meet(1.5, 0.4, 0.9), { down: true }, 1 / 60);
  contact.settle(1 / 60);
}
assert(mesh.position.y < -0.05, 'sinks on its springs');
assert(Math.abs(mesh.rotation.z) < 0.08, 'tilt ' + mesh.rotation.z);

/* a hard sideways shove high on a tall vehicle */
c = meet(2.7, 1.9, 1.5, { driftX: -8 });
on = contact.press(c, {}, 1 / 60);
assert(on && contact.touches[0].side && contact.touches[0].severity > 7);
assert(c.driftX > -8 && pushed.x < 0, 'both are shoved apart');
assert.strictEqual(toppled, 1);

/* the same blow at 22 km/h does not take a loaded lorry over */
c = meet(2.7, 1.9, 1.5, { driftX: -6 });
car.mass = 12000;
contact.press(c, {}, 1 / 60);
assert(contact.touches[0].side && contact.touches[0].severity > 5);
assert.strictEqual(toppled, 0);

/* set down over the edge of a standing car: it slides off, and never ends on its back */
for (let i = 0; i < 600; i++) contact.settle(1 / 60);          /* the springs of the tests before */
mesh.position.y = 0;
mesh.rotation.x = mesh.rotation.z = 0;
for (const out of [0.9, -0.9]) {
  c = meet(1.5, out, 1.42, { driftZ: 0, climb: 0 });
  car.vz = 0;
  let worst = 0, y = 1.42;
  for (let i = 0; i < 360; i++) {
    c.mesh.position.x += c.driftX / 60;
    c.mesh.position.y = y;
    const hit = contact.press(c, {}, 1 / 60);
    y = c.mesh.position.y;
    c.roll += Math.max(-0.5 / 60, Math.min(0.5 / 60, -c.roll));   /* js/flight.js levels it */
    worst = Math.max(worst, Math.abs(c.roll));
    if (!hit) break;
  }
  assert(worst < 0.5, 'rolled ' + worst);
  assert(Math.abs(c.mesh.position.x) > 1.5, 'slid off, not ' + c.mesh.position.x);
}

console.log('aircraft contact: ok');
