/* node --test — the turbo's gauge shows what the driven car reads, and is
 * gone from a car with none. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const path = require('node:path');
const vm = require('node:vm');
const fs = require('node:fs');

test('the dial follows the pressure and shows only with a turbo', () => {
  const window = { RC: {} }, sandbox = vm.createContext({ window, RC: window.RC });
  sandbox.self = sandbox;
  ['js/vendor/three.min.js', 'js/models/boost-dial.js'].forEach(file =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox));
  const THREE = sandbox.THREE || window.THREE || sandbox.self.THREE;
  const dial = new THREE.Group(), needle = new THREE.Group();
  dial.userData = { radius: 0.05, needle };
  const pod = window.RC.models.boostDial.create(dial, new THREE.MeshBasicMaterial());
  const turned = bar => { pod.userData.show(bar); return +needle.rotation.z.toFixed(3); };

  assert.strictEqual(pod.visible, false, 'nothing until a turbo reads');
  assert.strictEqual(turned(0), 2.3);
  assert.ok(pod.visible);
  assert.strictEqual(turned(0.75), 0, 'half way round');
  assert.strictEqual(turned(9), -2.3, 'never past the end');
  for (const none of [null, undefined]) {
    pod.userData.show(none);
    assert.strictEqual(pod.visible, false);
  }
});
