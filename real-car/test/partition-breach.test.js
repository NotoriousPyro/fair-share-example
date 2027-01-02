/* node --test real-car/test/*.test.js — the walls between the rooms of a
 * broken house: solid to a slow car, broken through by a faster one. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/wall-courses.js', 'js/models/buildings.js', 'js/models/residential-detail.js', 'js/models/blue-house-exterior.js', 'js/models/blue-house-interior.js',
    'js/world/building-registry.js', 'js/models/support-motion.js', 'js/building-damage.js'].forEach(load);
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.models.fracturedWall = { pieces: () => null, strike: () => null, collapse() {}, clear() {} };
  RC.models.brokenPane = { create() {
    const mesh = new THREE.Group();
    mesh.userData = { hit: () => 1, dispose() {} };
    return mesh;
  } };
  const cuts = [];
  RC.models.interiorDamage = { struck() {}, gap: (body, boxes) => cuts.push(...boxes), update() {}, clear() {} };
  const body = RC.models.buildings.blueHouse();   /* 14 x 12 */
  scene.add(body);
  const inside = new THREE.Group();               /* one wall across the middle */
  inside.userData.colliders = [{ x0: -6.9, x1: 6.9, z0: -0.1, z1: 0.1, top: 2.7, wall: true }];
  inside.add(new THREE.Group());
  RC.homes = { list: [{ shell: body, inside }] };
  return { damage: RC.buildingDamage, body, cuts };
}

const within = (boxes, x, z) => boxes.some(b => Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz);

test('a wall between rooms stops a slow car and gives way to a faster one', () => {
  const { damage, body, cuts } = town();
  damage.blast({ x: 8, y: 1, z: 3 }, 3, 900000);
  assert.ok(within(damage.footprint(body), 2, 0), 'solid');
  const contact = { x: 2, z: 0.1, nx: 0, nz: 1 };
  damage.hit(body, contact, 1);
  assert.ok(within(damage.footprint(body), 2, 0), 'a nudge leaves it');
  damage.hit(body, contact, 4);
  const standing = damage.footprint(body);
  assert.ok(!within(standing, 2, 0), 'driven through');
  assert.ok(within(standing, -3, 0), 'the rest of it stands');
  assert.ok(damage.openings(body).holes.some(h => h.x0 < 2 && h.x1 > 2 && h.z0 < 0 && h.z1 > 0), 'one can walk through');
  assert.ok(cuts.length, 'and it is seen');
});

test('from outside, where a room wall meets it, the outer wall takes the blow', () => {
  const { damage, body, cuts } = town();
  damage.blast({ x: 8, y: 1, z: 3 }, 3, 900000);
  damage.hit(body, { x: -7.05, z: 0, nx: -1, nz: 0 }, 6);
  assert.equal(cuts.length, 0);
});
