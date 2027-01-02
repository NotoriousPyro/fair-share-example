/* node --test real-car/test/*.test.js — the shaped engine-bay hardware
 * (js/models/workshop-engine-detail.js): the stock reference points and
 * anchors are unchanged, everything stays inside the opening the bonnet
 * leaves, the belt seats on its pulleys, and the radiator core keeps its
 * depth behind the face a charge cooler is mounted on. Geometry is checked
 * by its actual vertices; the look tool is used separately for composition. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const ROOT = path.join(__dirname, '..');
function modelGame() {
  const context = { THREE, console };
  context.window = context;
  vm.createContext(context);
  ['models/workshop-engine-detail.js', 'models/workshop-engine.js', 'models/workshop-cooling.js', 'models/workshop-oil-cooler.js', 'models/workshop-upgrades.js']
    .forEach(file => loadScript.run(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), context));
  return context;
}
function flatBay() {
  return { half: 0.63, cowl: -1, nose: -2, top: () => 0.22, edge: () => 0.17, side: () => 0.61 };
}
/* a bonnet that falls and narrows towards the nose, as a real one does */
function taperedBay() {
  return { half: 0.63, cowl: -1, nose: -2,
    top: z => 0.18 + (z + 2) * 0.12, edge: z => 0.12 + (z + 2) * 0.12,
    side: z => 0.61 + (z + 1) * 0.05 };
}
function bayVertices(group) {
  const out = [];
  group.traverse(object => {
    /* the shell (tub, walls, towers) is workshop-bonnet.test.js's concern */
    if (object.isMesh && /^bay-/.test(object.name) && object.name !== 'bay-paint') {
      const at = object.geometry.attributes.position;
      for (let i = 0; i < at.count; i++) out.push([at.getX(i), at.getY(i), at.getZ(i), object.name]);
    }
  });
  return out;
}

test('the shaped hardware keeps every stock reference point and anchor', () => {
  const { RC } = modelGame();
  const bay = flatBay();
  const group = RC.models.workshopEngine.build(bay, {}, null);
  const a = group.userData.anchors;
  /* the same coordinates workshop-upgrades.js duplicates for its feeds */
  assert.ok(a.engine.distanceTo(new THREE.Vector3(-0.04 * 0.63, 0.22 - 0.085, -1.45)) < 1e-9, 'engine');
  assert.ok(a.cooling.distanceTo(new THREE.Vector3(0, 0.22 - 0.09, -1.9)) < 1e-9, 'cooling');
  assert.ok(a.battery.distanceTo(new THREE.Vector3(0.72 * 0.63, 0.22 - 0.12, -1.58)) < 1e-9, 'battery');
  assert.ok(a.fluids.distanceTo(new THREE.Vector3(0.72 * 0.63, 0.22 - 0.11, -1.79)) < 1e-9, 'fluids');
});

test('all the shaped hardware stays inside the opening the bonnet leaves', () => {
  const { RC } = modelGame();
  for (const bay of [flatBay(), taperedBay()]) {
    const group = RC.models.workshopEngine.build(bay, {}, null);
    const verts = bayVertices(group);
    assert.ok(verts.length > 1000, 'the bay is built');
    for (const [x, y, z, name] of verts) {
      assert.ok(y <= bay.top(z) + 1e-6, name + ' under the crown at ' + [x, y, z].join(','));
      assert.ok(Math.abs(x) <= bay.side(z) + 0.03, name + ' inside the side at ' + [x, y, z].join(','));
      assert.ok(z >= bay.nose - 0.05 && z <= bay.cowl + 0.01, name + ' within the opening at ' + z);
    }
  }
});

test('the belt seats on the rim between the pulley flanges', () => {
  const { RC } = modelGame();
  const k = RC.models.workshopEngine.kit(flatBay());
  const D = RC.models.workshopEngineDetail;
  const r = 0.06, path = r + 0.008;
  D.groovedPulley(k, 0, 0, 0, r, 0.026);
  const points = [];
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    points.push([0, Math.cos(a) * path, Math.sin(a) * path]);
  }
  k.pipe('rubber', 0.011, points, true);
  const group = new THREE.Group();
  k.finish(group, 't');
  const belt = group.getObjectByName('t-rubber').geometry.attributes.position;
  let min = Infinity, max = 0, wide = 0;
  for (let i = 0; i < belt.count; i++) {
    const d = Math.hypot(belt.getY(i), belt.getZ(i));
    min = Math.min(min, d); max = Math.max(max, d);
    wide = Math.max(wide, Math.abs(belt.getX(i)));
  }
  /* the belt's inner face reaches the rim, and is not swallowed by it */
  assert.ok(min <= r + 0.002, 'the belt touches the rim, inner face at ' + min);
  assert.ok(min >= r - 0.011 - 0.004, 'the belt is not buried in the pulley, at ' + min);
  assert.ok(max <= path + 0.011 + 0.004, 'the belt keeps its round, outer face at ' + max);
  /* and it runs in the pulley's plane, between the flanges */
  assert.ok(wide <= 0.011 + 1e-6, 'the belt stays in its plane, at ' + wide);
});

test('the radiator core keeps its depth behind the face plane', () => {
  const { RC } = modelGame();
  const k = RC.models.workshopEngine.kit(flatBay());
  const face = -1.9;
  RC.models.workshopEngineDetail.radiatorCore(k, 0, 0, face, 0.8, 0.2, 0.05);
  const group = new THREE.Group();
  k.finish(group, 't');
  /* brass is the core's tubes; alloy its fins */
  for (const name of ['t-brass', 't-alloy']) {
    const at = group.getObjectByName(name).geometry.attributes.position;
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < at.count; i++) {
      min = Math.min(min, at.getZ(i)); max = Math.max(max, at.getZ(i));
    }
    assert.ok(min >= face - 1e-6, name + ' reaches forward of the face, at ' + min);
    assert.ok(max <= face + 0.05 + 1e-6, name + ' loses its depth behind the face, at ' + max);
    assert.ok(max - min > 0.03, name + ' has real depth, ' + (max - min));
  }
});
