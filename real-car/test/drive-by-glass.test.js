/* node --test real-car/test/*.test.js — the driver's window rolls down for
 * the drive-by and shuts again: the shader cuts the glass of that side from
 * the top down, no geometry moves, and a cracked pane stays shut
 * (js/models/vehicle-glass.js). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const ROAD = { x: 0.5, front: -0.82, frontAt: 0.95, rake: 1.4, back: 0.24, belt: 0.9, top: 1.34 };

function rig() {
  const context = { console, THREE, window: null, RC: { models: {} } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/vehicle-glass.js', 'utf8'), context);
  context.RC.models.sedan = { glassLine: { belt: 0.237, pillar: 0.13, screen: -0.9, rake: 1.7 } };
  context.RC.models.sedanParts = { window: () => ROAD };
  return context.RC.models.vehicleGlass;
}

/* a car whose glass is in two meshes of one material, as a split door is */
function car(vg, kind) {
  const material = vg.apply(new THREE.MeshStandardMaterial(), kind);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(), material),
    new THREE.Mesh(new THREE.BoxGeometry(), material));
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>',
    fragmentShader: '#include <output_fragment>' };
  material.onBeforeCompile(shader);
  return { group, shader, cut: () => shader.uniforms.rollCut.value };
}

test('the window comes down from its head to the sill, and shuts again', () => {
  const vg = rig();
  for (const [kind, top, belt] of [['position', 0.64, 0.237], ['atlas', 1.34, 0.9]]) {
    const c = car(vg, kind);
    const shut = c.cut()[0];
    assert.ok(shut > 100, 'nothing cut while shut');
    vg.roll(c.group, -1, 0.5);
    assert.ok(Math.abs(c.cut()[0] - (top + belt) / 2) < 1e-9, kind + ' half way');
    vg.roll(c.group, -1, 1);
    assert.ok(Math.abs(c.cut()[0] - belt) < 1e-9, kind + ' right down');
    assert.strictEqual(c.cut()[1], shut, 'the other side stays shut');
    vg.roll(c.group, -1, 0);
    assert.strictEqual(c.cut()[0], shut);
  }
});

test('the glass is cut by the shader; the geometry and other cars stay', () => {
  const vg = rig();
  const a = car(vg, 'atlas'), b = car(vg, 'atlas');
  const before = Array.from(a.group.children[0].geometry.attributes.position.array);
  vg.roll(a.group, 1, 1);
  assert.match(a.shader.fragmentShader, /discard/);
  assert.match(a.shader.vertexShader, /vRollAt = position/);
  assert.deepStrictEqual(Array.from(a.group.children[0].geometry.attributes.position.array), before);
  assert.ok(b.cut()[1] > 100, 'another car keeps its window');
});

test('a copy of a car skin rolls its own window', () => {
  const vg = rig();
  const a = car(vg, 'atlas'), copy = new THREE.MeshStandardMaterial();
  const original = a.group.children[0].material;
  Object.assign(copy.userData, { vehicleGlass: true, vehicleGlassKind: 'atlas' });
  /* as models/vehicle-cabins.js hands a copy the original's shader */
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
  original.onBeforeCompile.call(copy, shader);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(), copy));
  vg.roll(group, -1, 1);
  assert.ok(shader.uniforms.rollCut.value[0] < 1, 'the copy is down');
  assert.ok(a.cut()[0] > 100, 'the original stays shut');
});

test('a cracked pane stays shut, but a dent decal does not stop the roll', () => {
  const vg = rig();
  const c = car(vg, 'position');
  const dent = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  dent.name = 'crashDent';
  c.group.add(dent);
  vg.roll(c.group, -1, 1);
  assert.ok(c.cut()[0] < 1);
  const star = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  star.name = 'crashDent';
  c.group.add(star);
  vg.roll(c.group, -1, 1);
  assert.ok(c.cut()[0] > 100);
});

test('a car without glass and a missing car are left alone', () => {
  const vg = rig();
  const bare = new THREE.Group();
  bare.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  vg.roll(bare, -1, 1);
  vg.roll(null, -1, 1);
});

test('a ray finds the window gone only where it has been cut away', () => {
  const vg = rig();
  const c = car(vg, 'atlas'), pane = c.group.children[0];
  const at = (x, y, z) => vg.opened(pane, new THREE.Vector3(x, y, z));
  assert.ok(!at(-0.8, 1.2, 0), 'shut');
  vg.roll(c.group, -1, 0.5);                       /* down to 1.12 */
  assert.ok(at(-0.8, 1.2, 0), 'above the glass that is left');
  assert.ok(!at(-0.8, 1, 0), 'the glass that is left');
  assert.ok(!at(0.8, 1.2, 0), 'the other side');
  assert.ok(!at(-0.8, 1.4, 0), 'the roof');
  assert.ok(!at(-0.8, 1.2, 0.4), 'behind the door');
  assert.ok(!at(-0.8, 1.2, -0.8), 'the windscreen post');
});
