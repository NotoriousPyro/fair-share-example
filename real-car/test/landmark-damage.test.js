/* node --test real-car/test/*.test.js — the hospital and the airport break
 * where struck, and keep standing. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance, document: { createElement: () => ({ getContext: () => ink }) } };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/airport.js',
    'js/models/landmark-damage.js', 'js/building-damage.js'].forEach(load);
  const { RC, THREE } = context;
  const scene = new THREE.Scene(), struck = [];
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.models.fracturedWall = { pieces: () => null, strike: body => struck.push(body), collapse() {}, clear() {}, update() {} };
  RC.models.brokenPane = { create(pane) {
    const mesh = new THREE.Group();
    mesh.userData = { pane, hit: () => 1, dispose() {} };
    return mesh;
  } };
  const glass = () => scene.children.filter(o => o.userData.pane).length;
  return { RC, scene, struck, glass };
}

for (const [name, make, at] of [
  ['hospital', m => m.buildings.hospital(), { x: 13, y: 1, z: 27 }],
  ['airportHangar', m => m.buildings.airportHangar(), { x: -15, y: 1, z: 0 }],
  ['control-tower', m => m.airport.controlTower(), { x: 0, y: 10, z: 5 }]]) {
  test('a blast beside the ' + name + ' breaks glass and leaves it standing', () => {
    const t = town(), body = make(t.RC.models);
    t.scene.add(body);
    t.RC.buildingDamage.blast(at, 8, 400000);
    assert.ok(t.glass() > 0);
    assert.strictEqual(t.struck.length > 0, name !== 'control-tower');
    assert.ok(!t.RC.buildingDamage.fallen(body));
    assert.strictEqual(t.RC.buildingDamage.footprint(body), null);
  });
}

test('the terminal breaks where struck and never comes down into bedrooms', () => {
  const t = town(), body = t.RC.models.airport.terminal();
  t.scene.add(body);
  assert.ok(t.RC.buildingDamage.covers(body));
  t.RC.buildingDamage.blast({ x: -13, y: 1, z: -5 }, 8, 400000);
  assert.ok(t.glass() > 0);
  assert.ok(!t.RC.buildingDamage.fallen(body));
  assert.strictEqual(t.RC.buildingDamage.footprint(body), null);
});

test('windows broken far off are not drawn until the eye is near again', () => {
  const t = town(), body = t.RC.models.buildings.hospital();
  t.scene.add(body);
  t.RC.buildingDamage.blast({ x: 13, y: 1, z: 27 }, 8, 400000);
  const panes = t.scene.children.filter(o => o.userData.pane);
  const camera = { position: { x: 500, y: 2, z: 0 } };
  t.RC.camera = { camera };
  t.RC.rotorStrike = t.RC.structuralParts = t.RC.models.interiorDamage = { update() {} };
  t.RC.buildingDamage.update(0.02);
  assert.ok(panes.every(p => !p.visible));
  camera.position.x = 13;
  camera.position.z = 30;
  t.RC.buildingDamage.update(0.02);
  assert.ok(panes.some(p => p.visible));
});
