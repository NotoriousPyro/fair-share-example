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
