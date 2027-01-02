/* node --test real-car/test/*.test.js — the driver's window rolls down for
 * the drive-by and shuts again: only the front pane on that side slides
 * into the door, a cracked pane stays put, and open 0 restores the glass
 * exactly (js/models/vehicle-glass.js roll). */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');

function rig() {
  const context = { console, THREE, window: null, RC: { models: {} } };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(__dirname + '/../js/models/vehicle-glass.js', 'utf8'), context);
  context.RC.models.sedan = { glassLine: { belt: 0.237, pillar: 0.13, screen: -0.9 } };
  return context.RC.models.vehicleGlass;
}

/* a pane mesh like the packed sedan's: plain vertices with normals, on a
 * material apply() marked with the 'position' kind */
function pane(verts) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts.flatMap(v => v.slice(0, 3)), 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(verts.flatMap(v => v.slice(3, 6)), 3));
  const mat = new THREE.MeshStandardMaterial();
  mat.userData.vehicleGlassKind = 'position';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'body';
  const car = new THREE.Group();
  car.add(mesh);
  return { car, mesh, geo };
}

/* [x, y, z, nx, ny, nz] */
const FRONT_L = [-0.6, 0.5, -0.3, -1, 0, 0];        /* the driver's front window */
const REAR_L = [-0.6, 0.5, 0.5, -1, 0, 0];          /* behind the B-pillar */
const FRONT_R = [0.6, 0.5, -0.3, 1, 0, 0];          /* the other side */
const SCREEN = [-0.6, 0.5, -0.5, -0.3, 0.9, -0.3];  /* windscreen corner, not sideways */
const SILL = [-0.6, 0.1, -0.3, -1, 0, 0];           /* below the belt line */
const ALL = [FRONT_L, REAR_L, FRONT_R, SCREEN, SILL];

test('roll slides only the front pane on that side down into the door', () => {
  const vg = rig();
  const p = pane(ALL);
  vg.roll(p.car, -1, 1);
  const a = p.geo.attributes.position.array;
  assert.ok(Math.abs(a[0] - (-0.6 + 0.035)) < 1e-6, 'tucked inboard, got ' + a[0]);
  assert.ok(Math.abs(a[1] - (0.5 - 0.34)) < 1e-6, 'dropped, got ' + a[1]);
  assert.ok(Math.abs(a[2] - -0.3) < 1e-6);
  for (let i = 1; i < ALL.length; i++) {
    assert.ok(Math.abs(a[i * 3] - ALL[i][0]) < 1e-6, 'vertex ' + i + ' x untouched');
    assert.ok(Math.abs(a[i * 3 + 1] - ALL[i][1]) < 1e-6, 'vertex ' + i + ' y untouched');
    assert.ok(Math.abs(a[i * 3 + 2] - ALL[i][2]) < 1e-6, 'vertex ' + i + ' z untouched');
  }
});

test('any open is idempotent and open 0 restores the pane exactly', () => {
  const vg = rig();
  const p = pane([FRONT_L, REAR_L]);
  const orig = Array.from(p.geo.attributes.position.array);
  vg.roll(p.car, -1, 0.5);
  const half = Array.from(p.geo.attributes.position.array);
  vg.roll(p.car, -1, 0.5);
  assert.deepStrictEqual(Array.from(p.geo.attributes.position.array), half, 'no drift');
  vg.roll(p.car, -1, 1);
  vg.roll(p.car, -1, 0);
  p.geo.attributes.position.array.forEach((v, i) => assert.ok(Math.abs(v - orig[i]) < 1e-6, 'shut: ' + i));
});

test('the two sides roll independently', () => {
  const vg = rig();
  const p = pane([FRONT_L, FRONT_R]);
  vg.roll(p.car, 1, 1);
  const a = p.geo.attributes.position.array;
  assert.strictEqual(a[1], 0.5, 'the left pane stays shut');
  assert.ok(Math.abs(a[4] - (0.5 - 0.34)) < 1e-6, 'the right pane dropped');
  assert.ok(Math.abs(a[3] - (0.6 - 0.035)) < 1e-6, 'tucked inboard on the right');
});

test('a cracked pane stays put, but a dent decal does not stop the roll', () => {
  const vg = rig();
  const p = pane([FRONT_L]);
  const star = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  star.name = 'crashDent';
  p.car.add(star);
  vg.roll(p.car, -1, 1);
  assert.strictEqual(p.geo.attributes.position.array[1], 0.5, 'cracked glass does not roll');
  /* a dent decal shares the name but is a Mesh, not the crack star */
  p.car.remove(star);
  const dent = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  dent.name = 'crashDent';
  p.car.add(dent);
  vg.roll(p.car, -1, 1);
  assert.ok(Math.abs(p.geo.attributes.position.array[1] - (0.5 - 0.34)) < 1e-6,
    'a dent is not a broken window');
  /* the crack star is a LineSegments */
  p.car.remove(dent);
  const crack = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  crack.name = 'crashDent';
  p.car.add(crack);
  vg.roll(p.car, -1, 0);
  vg.roll(p.car, -1, 1);
  assert.ok(Math.abs(p.geo.attributes.position.array[1] - 0.5) < 1e-6, 'the crack star stops the roll');
});

test('a car without cut panes does not roll and does not throw', () => {
  const vg = rig();
  const car = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  mesh.material.userData.vehicleGlassKind = 'atlas';   /* a road car */
  car.add(mesh);
  vg.roll(car, -1, 1);
  vg.roll(null, -1, 1);
  vg.roll(car, 0, 1);
  assert.ok(true);
});

test('a dent made after the window has moved stays through rolling and shutting', () => {
  const vg = rig();
  const p = pane([FRONT_L, SILL]);
  vg.roll(p.car, -1, 1);
  vg.roll(p.car, -1, 0);
  /* as panel-deformation.js does: a copy of the skin, bent */
  vg.roll(p.car, -1, 0.5);
  p.mesh.geometry = p.geo.clone();
  const a = p.mesh.geometry.attributes.position.array;
  a[3] += 0.1;
  vg.roll(p.car, -1, 1);
  vg.roll(p.car, -1, 0);
  assert.ok(Math.abs(a[3] - (SILL[0] + 0.1)) < 1e-6, 'the dent is still there: ' + a[3]);
  assert.ok(Math.abs(a[1] - FRONT_L[1]) < 1e-6, 'and the window shut: ' + a[1]);
});
