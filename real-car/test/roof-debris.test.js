/* node --test real-car/test/roof-debris.test.js — what a broken panel comes
 * apart into: ways it faces get sheets of their own, solid things stay whole. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const window = {};
const context = vm.createContext({ window, THREE, get RC() { return window.RC; }, console });
loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models/roof-debris.js'), 'utf8'), context);
const debris = window.RC.roofDebris;
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z).toNonIndexed();

test('a long board or trim bar falls as one solid, not as its faces', () => {
  for (const geo of [box(1.6, 0.45, 0.08), box(0.12, 0.14, 2.4)]) {
    assert.strictEqual(debris.sheets(geo, new THREE.Matrix4()).length, 1);
  }
});

test('a panel deep both ways still parts into the ways it faces', () => {
  assert.ok(debris.sheets(box(2, 1.4, 1.8), new THREE.Matrix4()).length > 1);
});

test('what lies upstairs is not merged with what lies on the ground', () => {
  const bay = {};
  const lying = y => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(box(1, 0.1, 1), new THREE.MeshBasicMaterial()));
    g.position.y = y;
    g.supportBay = bay;
    g.userData.high = true;
    return g;
  };
  const heights = debris.batch([lying(0.1), lying(0.4), lying(3.2)])
    .map(pile => new THREE.Box3().setFromObject(pile).min.y);
  assert.strictEqual(heights.length, 2);
  assert.ok(Math.max(...heights) > 3, 'the upper pile can still fall on its own');
});

const run = parts => {
  const steps = debris.gather(parts, new THREE.Matrix4());
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
};

test('items cut out in one cell but not touching do not fall as one', () => {
  const geo = box(0.2, 0.1, 2);
  const apart = box(0.2, 0.1, 2).translate(0, 1.5, 0);
  const both = new THREE.BufferGeometry();
  both.setAttribute('position', new THREE.Float32BufferAttribute(
    [...geo.attributes.position.array, ...apart.attributes.position.array], 3));
  assert.strictEqual(run([{ mesh: { matrixWorld: new THREE.Matrix4() }, geo: both }]).length, 2);
});

test('touching parts stay together and neighbouring scraps share a body', () => {
  const mesh = { matrixWorld: new THREE.Matrix4() };
  const part = (size, x) => ({ mesh, geo: box(size, 0.1, 0.1).translate(x, 1, 0) });
  assert.strictEqual(run([part(1, 0), part(1, 0.9)]).length, 1);
  assert.strictEqual(run([part(0.2, 0.2), part(0.2, 0.6), part(0.2, 1)]).length, 1);
  assert.strictEqual(run([part(0.2, 0.2), part(0.2, 6)]).length, 2, 'not across the house');
});
