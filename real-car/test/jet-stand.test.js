/* node --test real-car/test/*.test.js — the fighter jet's stand is signed from
 * the airport road, and neither sign stands in the way there. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('signs lead to the jet and their posts leave the way free', () => {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const window = { RC: { models: {} }, THREE };
  const document = { createElement: () => ({ getContext: () => ink }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js/models/fighter-jet.js'), 'utf8'),
    { window, RC: window.RC, THREE, document });
  const root = new THREE.Group();
  window.RC.models.fighterJet.place(root);
  root.updateMatrixWorld(true);
  const posts = [];
  for (const name of ['jet-road-sign', 'jet-stand-sign']) {
    const sign = root.getObjectByName(name);
    assert.ok(sign, name);
    sign.userData.solids.forEach(b => posts.push(sign.localToWorld(new THREE.Vector3(b.x, 0, b.z))));
  }
  /* south from the road's end at x -8, then west along z 463 to the jet: a
     car is under 2 m wide */
  const leg = (p, x0, x1, z0, z1) => Math.hypot(p.x - Math.max(x0, Math.min(x1, p.x)),
    p.z - Math.max(z0, Math.min(z1, p.z)));
  posts.forEach(p => {
    assert.ok(leg(p, -8, -8, 414, 463) > 1.5, 'in the way south: ' + p.x + ' ' + p.z);
    assert.ok(leg(p, -90, -8, 463, 463) > 1.5, 'in the way west: ' + p.x + ' ' + p.z);
  });
});
