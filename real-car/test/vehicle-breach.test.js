/* node --test real-car/test/*.test.js — a fast car goes through a timber wall. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

/* a house 8 m by 6 m, and a car 1.8 m wide driving at its front from +z */
function house(kind) {
  const THREE = require('../js/vendor/three.min.js');
  const RC = {}, window = { RC };
  ['models/building-parts', 'vehicle-breach'].forEach(name =>
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), { window, RC, THREE, console }));
  const shell = new THREE.Object3D();
  shell.name = 'home';
  shell.userData = { kind, size: { x: 8, z: 6 }, floorY: 0.3,
    construction: { walls: kind === 'ranch' ? 'masonry' : 'timber' },
    plan: { outline: [[-4, 3], [4, 3], [4, -3], [-4, -3]] } };
  const broke = [], obstacle = { obj: shell };
  RC.homes = { list: [] };
  RC.buildingDamage = { fallen: () => false,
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

/* a brick shop with a window from x -3 to 1 and a door at 2.5 */
function shop() {
  const h = house('shop');
  h.shell.name = 'shop';
  h.shell.userData.construction = { walls: 'masonry', windows: 'shopfront' };
  h.shell.userData.plan = { outline: h.shell.userData.plan.outline, front: { x: 2.5, z: 3 },
    windows: [[-1, 3, 4, 2.2, 1]] };
  return h;
}

test('a shop gives at its window, where it was hit, and nowhere in its brick', () => {
  assert.equal(shop().drive(3.6, 30), null, 'the brick pier');
  const h = shop();
  assert.ok(h.drive(-1, 12) > 0);
  assert.ok(!front(h.solids(), -1), 'open at the window');
  assert.ok(front(h.solids(), 2.5) && front(h.solids(), -3.5), 'the door and pier stand');
  h.drive(0.9, 30);
  assert.ok(front(h.solids(), 1.3), 'the hole ends with the glazing');
});

test('the hole takes the frames and sill of the windows it reaches, on a house or a shop', () => {
  const h = shop(), parts = h.RC.buildingParts;
  const cut = parts.hit(h.shell, { x0: -2, x1: 0, z0: 2.7, z1: 3.3 });
  assert.equal(cut.boxes.length, 1);
  assert.deepEqual(Array.from(cut.boxes[0].slice(0, 2)), [-2, 0], 'only as wide as the hole');
  assert.ok(cut.boxes[0][3] > 3.5, 'to over the head of a window 1 + 2.2 up, above the floor at 0.3');
  assert.ok(cut.boxes[0][4] < 3 && cut.boxes[0][5] > 3, 'in and out of the wall');
  assert.deepEqual(Array.from(cut.debris), ['glass'], 'a shop window throws glass, not brick');
  assert.equal(parts.hit(h.shell, { x0: 3.4, x1: 3.7, z0: 2.7, z1: 3.3 }).boxes.length, 0, 'plain wall');
});

test('a lintel stays while wall stands beside it, and comes down without it', () => {
  const h = shop(), parts = h.RC.buildingParts;
  const body = parts.register(h.shell);
  const front = body.parts.filter(p => p.id.startsWith('f0/'));
  const door = front.find(p => p.kind === 'door');
  const lintel = front.find(p => p.kind === 'lintel' && p.u0 === door.u0);
  assert.ok(body.parts.every(p => p.mass > 0 && p.shape.length === 6 && p.links.length));
  const wallsAt = u => ({ x0: u - 0.01, x1: u + 0.01, z0: 2.7, z1: 3.3 });
  parts.hit(h.shell, { x0: door.u1, x1: 3.7, z0: 2.7, z1: 3.3 });
  assert.ok(parts.supported(h.shell).has(lintel.id), 'held from the other side');
  const left = front.find(p => p.kind === 'wall' && Math.abs(p.u1 - door.u0) < 1e-9);
  const broke = parts.hit(h.shell, { x0: left.u0, x1: left.u1, z0: 2.7, z1: 3.3 });
  assert.ok(!parts.supported(h.shell).has(lintel.id));
  assert.ok(broke.boxes.some(b => b[2] === lintel.shape[2]), 'and it is cut out');
  assert.ok(parts.supported(h.shell).has('floor1'), 'the posts hold the floor over the rooms');
  parts.mend(h.shell);
  assert.ok(parts.supported(h.shell).has(lintel.id));
});

test('what the walls carry comes from the parts the building is made of', () => {
  const h = shop(), parts = h.RC.buildingParts, body = parts.register(h.shell);
  const loads = parts.loads(h.shell);
  const floor = body.parts.find(p => p.kind === 'floor');
  const round = body.faces.reduce((n, f) => n + f.to - f.from, 0);
  assert.ok(Math.abs(loads.wall * round + floor.mass - body.parts.reduce((n, p) => n + p.mass, 0)) < 1e-6);
  assert.ok(loads.floor > 0);
});
