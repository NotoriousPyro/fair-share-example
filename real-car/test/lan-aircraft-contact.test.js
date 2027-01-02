/* A friend's helicopter on a car in a LAN game: its pilot's machine decides
   each contact, the driver's machine takes it once. */
'use strict';
require('./helpers/script-limit.js');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.window = { RC: {} };
global.RC = window.RC;
let now = 0;
global.performance = { now: () => now };
for (const f of ['aircraft-contact.js', 'lan/aircraft-contact.js']) {
  eval(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'));
}
const lan = RC.lanAircraftContact;

const types = {}, on = {};
RC.lan = { id: 1, define: (t, s) => { types[t] = s; }, on: (t, f) => { on[t] = f; },
  generation: () => 7, send: () => {} };
const mesh = { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 }, userData: {} };
const car = { own: true, mesh, x: 0, y: 0, z: 0, heading: 0, hx: 0.95, hz: 2.3, height: 1.5, mass: 1400 };
const heli = { kind: 'heli', remote: 2, yaw: 0, mesh: { position: { x: 5, y: 2, z: 5 }, rotation: { y: 0 } } };
let pushed = 0, blows = 0;
RC.car = { contactVehicles: () => [car], contactPush: (c, x) => { pushed += x; } };
RC.flight = { craft: null, crafts: () => [heli] };
RC.lanVehicles = { occupied: () => [] };
RC.player = { state: { mode: 'driving' } };
RC.vehicleRoll = { state: { angle: 0 } };
RC.roofCrush = { touch: () => blows++, update: () => {} };
lan.init();

const say = (n, gen) => {
  const d = types.aircontact.valid([n, 0, 1, gen, 20, 130, -10, 0, 320, 60, 10000, 1, 20, -10, 0, 50, 0]);
  assert(d, 'valid');
  on.aircontact(d, 2);
};
say(1, 7);
say(1, 7);                 /* the same again */
say(2, 6);                 /* meant for whoever drove from that seat before */
assert.strictEqual(blows, 1);
assert(Math.abs(pushed - 0.5) < 1e-9, 'shoved once, not ' + pushed);

/* drawn on the roof of the car here, and taken along at any speed */
for (let i = 0; i < 60; i++) {
  car.z -= 0.5;
  now += 16;
  if (i % 6 === 0) say(3 + i, 7);
  lan.settle(1 / 60);
}
const p = heli.mesh.position;
assert(Math.abs(p.x - 0.2) < 0.01 && Math.abs(p.z - (car.z - 0.1)) < 0.01 && Math.abs(p.y - 1.3) < 0.01,
  JSON.stringify(p));
assert(heli.lanOn);

/* no more word: it is let go */
now += 1000;
for (let i = 0; i < 30; i++) lan.settle(1 / 60);
assert(!heli.lanOn);

/* a banked helicopter meets a roof with its low skid first */
const roof = { x: 0, y: 0, z: 0, heading: 0, hx: 1.2, hz: 2.3, height: 2.5 };
const level = { x: 0, y: 2.6, z: 0, yaw: 0 };
assert.strictEqual(RC.aircraftContact.solve(level, roof), null);
const banked = Object.assign({ q: { x: 0, y: 0, z: Math.sin(0.15), w: Math.cos(0.15) } }, level);
assert(RC.aircraftContact.solve(banked, roof).support.x < 0);

console.log('lan aircraft contact: ok');

/* set down on a friend's car that moves in jumps, he stays where he is on it */
const ghostCar = { mesh: { visible: true, rotation: { y: 0, z: 0 }, userData: { lanGhost: 2, size: {} } },
  y: 0, heading: 0, hx: 0.95, hz: 2.3, height: 1.5, mass: 1400, x: 0, z: 0 };
RC.car.contactVehicles = () => [Object.assign({}, ghostCar, { vx: 0, vz: -12 })];
RC.roofCrush = null;
const pilot = { kind: 'heli', yaw: 0, speed: 12, climb: -0.5, roll: 0, driftX: 0, driftZ: 0,
  mesh: { position: { x: 0, y: 0.9, z: 0 }, rotation: { y: 0 }, userData: {} } };
for (let i = 0; i < 120; i++) {
  if (i % 10 === 9) ghostCar.z -= 2;
  pilot.mesh.position.z += (-pilot.speed + pilot.driftZ) / 60;       /* js/flight.js */
  pilot.mesh.position.y = Math.min(pilot.mesh.position.y, 0.9);
  RC.aircraftContact.press(pilot, { down: true }, 1 / 60);
}
assert(Math.abs(pilot.mesh.position.z - ghostCar.z) < 0.6,
  'left behind: ' + (pilot.mesh.position.z - ghostCar.z));
console.log('lan aircraft contact, carried: ok');

/* the driver's braking and turning drag him along the roof, as far as the skids let */
function slid(ax, az) {
  RC.lanAircraftContact = { cars: () => [], pull: () => ({ x: ax, z: az }), settle: () => {} };
  const c = { kind: 'heli', yaw: 0, speed: 12, climb: -0.5, roll: 0, driftX: 0, driftZ: 0,
    mesh: { position: { x: 0, y: 0.9, z: ghostCar.z }, rotation: { y: 0 }, userData: {} } };
  for (let i = 0; i < 40; i++) {
    c.mesh.position.x += c.driftX / 60;
    c.mesh.position.z += (c.driftZ - c.speed) / 60;
    c.mesh.position.y = Math.min(c.mesh.position.y, 0.9);
    RC.aircraftContact.press(c, {}, 1 / 60);
  }
  return { x: c.mesh.position.x, z: c.mesh.position.z - ghostCar.z };
}
const still = slid(0, 0);            /* a step of his own before he is held */
assert(Math.abs(slid(0, 3).z - still.z) < 0.05, 'gentle braking: he stays');
assert(slid(0, 8).z - still.z < -0.4, 'hard braking (the car facing -z pulls back): he slides on ahead');
assert(slid(7, 0).x - still.x < -0.15, 'a hard turn: he slides outward');
console.log('lan aircraft contact, slip: ok');

/* and the driver says how hard that is */
const sent = [];
RC.lan.send = (t, d) => sent.push([t, d]);
RC.lanAircraftContact = lan;
car.vx = 0; car.vz = -15; car.z = 0;
RC.car.contactVehicles = () => [car];
for (let i = 0; i < 30; i++) {
  now += 16;
  if (i % 6 === 0) say(100 + i, 7);
  car.vz += 8 / 60;
  lan.settle(1 / 60);
}
const told = sent.filter(s => s[0] === 'carpull').pop();
assert(told && Math.abs(told[1][1] - 800) < 20 && told[1][0] === 0, JSON.stringify(told));
console.log('lan aircraft contact, pull: ok');

/* resting, then a turn that lasts: he slides off the edge and is no longer taken along */
let turning = 0;
RC.car.contactVehicles = () => [Object.assign({}, ghostCar, { vx: 0, vz: -12 })];
RC.lanAircraftContact = { cars: () => [], pull: () => ({ x: turning, z: 0 }), settle: () => {} };
const off = { kind: 'heli', yaw: 0, speed: 12, climb: -0.5, roll: 0, driftX: 0, driftZ: 0,
  mesh: { position: { x: 0, y: 0.9, z: ghostCar.z }, rotation: { y: 0 }, userData: {} } };
for (let i = 0; i < 240; i++) {
  turning = i < 60 ? 0 : 8;
  off.mesh.position.x += off.driftX / 60;
  off.mesh.position.z += (off.driftZ - off.speed) / 60;
  /* js/flight.js levels it; its height is the solver's */
  off.roll += Math.max(-0.5 / 60, Math.min(0.5 / 60, -off.roll));
  RC.aircraftContact.press(off, {}, 1 / 60);
  if (i === 59) assert(off.on && Math.abs(off.mesh.position.x) < 0.01, 'gentle: it stays');
}
assert(!off.on && off.mesh.position.x < -ghostCar.hx, 'off the side: ' + off.mesh.position.x);
assert(Math.abs(off.driftZ - off.speed + 12) < 2, 'it keeps the speed it had with the car');
console.log('lan aircraft contact, off the edge: ok');
