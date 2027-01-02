/* node --test real-car/test/ — the artificial horizon in the aeroplane stays
 * level with the land. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('banked and nose up, the horizon turns against the bank and drops', () => {
  const ink = new Proxy({}, { get: (o, k) => k in o ? o[k] : () => ink });
  const cushion = () => new THREE.Group();
  const window = { RC: { models: { cockpit: { seat: cushion, weld: () => {},
    rounded: (w, h, d) => new THREE.BoxGeometry(w, h, d),
    upholstery: () => new THREE.MeshStandardMaterial(), wheel: cushion, frame: cushion } } } };
  const document = { createElement: () => ({ getContext: () => ink }) };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/plane-cabin.js', 'utf8'),
    { window, document, THREE, RC: window.RC });
  const cabin = window.RC.models.planeCabin.create(), horizon = cabin.getObjectByName('horizon');
  cabin.userData.update({ roll: 0.5, pitch: 0.2 });
  assert.strictEqual(horizon.rotation.z, -0.5);
  assert.ok(horizon.material.map.offset.y > 0);
});
