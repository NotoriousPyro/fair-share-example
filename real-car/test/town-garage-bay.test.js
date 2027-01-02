/* node --test real-car/test/*.test.js — the dressed drive-in bay builds
 * batched, and nothing new stands in the way of a car driving in. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function build() {
  /* canvas 2d calls all no-op through this proxy, so the painted maps cost
     nothing and need no canvas in node */
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  function node() {
    return { style: {}, children: [], width: 0, height: 0,
      appendChild(c) { this.children.push(c); return c; },
      getContext: () => ink, addEventListener() {}, classList: { add() {}, remove() {} } };
  }
  const context = { console, THREE, navigator: {}, innerWidth: 960,
    document: { createElement: node, body: node(), getElementById: () => null,
      addEventListener() {} },
    addEventListener() {}, performance: { now: () => 0 } };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'town-garage.js'), 'utf8'), context);
  return context.RC.models.buildings.townGarage();
}

test('the bay builds batched: one merged mesh per material, props included', () => {
  const root = build();
  assert.strictEqual(root.name, 'town-garage');
  const near = root.children.find(l => l.name === 'town-garage-near');
  assert.ok(near, 'the near level stands');
  const meshes = [];
  near.traverse(o => { if (o.isMesh) meshes.push(o); });
  const names = meshes.map(m => m.name);
  assert.ok(names.indexOf('garage-inBay') >= 0, 'the painted bay floors are in: ' + names.join(','));
  assert.strictEqual(names.filter(n => n === 'garage-inBay').length, 1, 'both bay floors merge into one mesh');
  assert.ok(meshes.length <= 22, 'main builds 21; the dressed bay adds one merged floor mesh, nothing per prop: ' + meshes.length);
  assert.ok(!names.some(n => /cart|hose|coil/.test(n)), 'no per-prop meshes: ' + names.join(','));
});

test('nothing new stands in the way of a car driving into the open bay', () => {
  const root = build();
  const stops = root.getObjectByName('garage-walls');
  assert.ok(stops, 'the collision group stands');
  /* the corridor a car takes: the marked bay between the yellow lines,
     from the door to where it parks */
  const corridor = { x0: -3.9, x1: -1.9, z0: -1.2, z1: 4.7 };
  stops.children.forEach(o => {
    const s = o.userData.size, x = o.position.x, z = o.position.z;
    const hit = x - s.x / 2 < corridor.x1 && x + s.x / 2 > corridor.x0 &&
      z - s.z / 2 < corridor.z1 && z + s.z / 2 > corridor.z0;
    assert.ok(!hit, 'a solid at ' + x + ',' + z + ' blocks the drive in');
  });
  /* the cart is solid itself, beside the corridor */
  const cart = stops.children.find(o => Math.abs(o.position.x + 1.45) < 0.01 &&
    Math.abs(o.position.z - 0.5) < 0.01);
  assert.ok(cart, 'the service cart stops cars and walkers');
});
