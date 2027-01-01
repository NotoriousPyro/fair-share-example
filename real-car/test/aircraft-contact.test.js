/* A flown helicopter and a moving car push on each other. */
'use strict';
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

console.log('aircraft contact: ok');
