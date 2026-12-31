/* node --test real-car/test/*.test.js — a fast car goes through a timber wall. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

/* a house 8 m by 6 m, and a car 1.8 m wide driving at its front from +z */
function house(kind) {
  const THREE = require('../js/vendor/three.min.js');
  const RC = {}, window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/vehicle-breach.js', 'utf8'), { window, RC, THREE, console });
  const shell = new THREE.Object3D();
  shell.name = 'home';
  shell.userData = { kind, size: { x: 8, z: 6 }, floorY: 0.3,
    plan: { outline: [[-4, 3], [4, 3], [4, -3], [-4, -3]] } };
  const broke = [], obstacle = { obj: shell };
  RC.homes = { list: [] };
  RC.buildingDamage = { timber: b => b.userData.kind !== 'ranch', fallen: () => false,
    openings: () => null, version: () => 0, breach: (b, rect) => broke.push(rect) };
  const drive = (x, speed) => RC.vehicleBreach.strike(shell, { x, z: 3, nx: 0, nz: 1 },
    { x, z: 5, heading: 0, hx: 0.9, hz: 2, vx: 0, vz: -speed }, 1400);
  return { RC, shell, broke, drive, solids: () => RC.vehicleBreach.solids(obstacle) };
}
const front = (boxes, x) => boxes.some(b => Math.abs(b.x - x) < b.hx && b.z > 2);

test('a fast car breaks a hole as wide as itself and keeps most of its speed', () => {
  const h = house('cottage');
  assert.ok(front(h.solids(), 0));
  const kept = h.drive(0, 30);
  assert.ok(kept > 0.9 && kept < 1);
  assert.equal(h.broke.length, 1);
  assert.ok(!front(h.solids(), 0));
  assert.ok(front(h.solids(), 2.5));
  assert.equal(h.drive(0, 30), null, 'the hole costs nothing again');
  assert.ok(h.drive(1.5, 30) > kept, 'widening costs less than the first hole');
  assert.ok(!front(h.solids(), 1.8));
});

test('a tap, a brick house and a corner stop the car', () => {
  assert.equal(house('cottage').drive(0, 5), null);
  assert.equal(house('ranch').drive(0, 30), null);
  const h = house('cottage');
  h.drive(3.8, 30);
  assert.ok(front(h.solids(), 3.85));
});

test('indoors the walls stop it, low things give way', () => {
  const h = house('cottage');
  const bed = { x0: -1, x1: 1, z0: 0, z1: 1.6, top: 0.5 };
  const wall = { x0: -4, x1: 4, z0: -0.5, z1: -0.3, top: 2.6 };
  h.RC.homes.list.push({ shell: h.shell, jambs: [], inside: { id: 1, userData: { height: 2.6, colliders: [bed, wall] } } });
  h.drive(0, 30);
  assert.ok(!h.solids().some(b => Math.abs(b.z - 0.8) < 0.1));
  assert.ok(h.solids().some(b => Math.abs(b.z + 0.4) < 0.05));
});
