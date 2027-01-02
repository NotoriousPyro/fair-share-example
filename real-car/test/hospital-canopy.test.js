/* node --test real-car/test/hospital-canopy.test.js — the emergency canopy is
 * a structure of its own. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 }, document: { createElement: () => ({ getContext: () => ink }) } };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript(context, path.join(__dirname, '..', file));
  ['js/vendor/three.min.js', 'js/models/wall-courses.js', 'js/models/buildings.js', 'js/models/residential-detail.js', 'js/models/airport.js',
    'js/models/nature.js', 'js/models/civic-detail.js', 'js/models/civic-structure.js',
    'js/models/building-parts.js', 'js/models/landmark-damage.js', 'js/models/canopy-parts.js',
    'js/models/exposed-room.js', 'js/models/roof-debris.js',
    'js/world/building-registry.js', 'js/models/support-motion.js', 'js/building-damage.js'].forEach(load);
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.models.fracturedWall = { pieces: () => null, strike() {}, collapse() {}, cut: () => () => 0, clear() {}, update() {},
    register() {} };
  RC.models.brokenPane = { create(pane) {
    const mesh = new THREE.Group();
    mesh.userData = { pane, hit: () => 1, dispose() {} };
    return mesh;
  } };
  return { RC, scene, THREE };
}

test('the emergency canopy outlives the hospital, breaks by itself and stands again', () => {
  const t = town(), body = t.RC.models.buildings.hospital(), D = t.RC.buildingDamage;
  const C = t.RC.models.canopyParts;
  t.scene.add(body);
  t.RC.rotorStrike = t.RC.structuralParts = t.RC.models.interiorDamage = { update() {}, clear() {}, blast() {} };
  t.RC.models.fracturedWall.restore = () => {};
  let touched = 0;
  t.RC.buildingRestoration = { touch() { touched++; }, update() {} };
  const shown = () => {
    let n = 0;
    body.traverse(o => { if (o.userData.canopyPart && o.visible) n++; });
    return n;
  };
  const whole = shown(), loose = () => t.scene.children.length;
  const { x, z } = body.userData.size;
  for (let round = 0; round < 3; round++) {
    for (const [px, pz] of [[0, -z / 2 - 2], [x / 2 + 2, 0], [-x / 2 - 2, 0]]) {
      D.blast({ x: px, y: 1, z: pz }, 45, 900000);
    }
  }
  for (let frame = 0; frame < 4000; frame++) D.update(0.05);
  assert.ok(D.fallen(body));
  assert.strictEqual(shown(), whole, 'the canopy stands');
  body.updateMatrixWorld(true);
  let cut = 0;
  body.traverse(o => { if (o.userData.canopy && o.isMesh && !o.geometry.attributes.position.count) cut++; });
  assert.strictEqual(cut, 0);

  const before = touched, parts = loose();
  assert.ok(D.post(body, 0, 100000, { nx: 0, nz: 1 }));
  assert.ok(C.standing(body, 'roofL'), 'the other column still holds it');
  assert.ok(touched > before, 'the five minutes start again');
  assert.ok(D.post(body, 1, 100000, { nx: 0, nz: 1 }));
  assert.ok(!C.standing(body, 'roofL') && !C.standing(body, 'sign') && C.standing(body, 'roofR'));
  assert.ok(shown() < whole, 'the fallen pieces leave the view');
  assert.ok(loose() > parts);
  /* a burst out in front, beyond the reach of the walls' box */
  D.blast({ x: 8, y: 1, z: z / 2 + 12 }, 12, 900000);
  assert.ok(!C.standing(body, 'column3'));

  assert.ok(D.restore(body));
  assert.strictEqual(shown(), whole);
  assert.strictEqual(t.scene.children.map(o => o === body ? "" : o.name || o.type).join(), "",
    "no rubble and no second copy");
});
