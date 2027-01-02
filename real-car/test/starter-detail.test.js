/* The starter car's wheels (js/models/starter-detail.js) and the lamps at
 * its tail beside the red ones (js/models/starter-body.js). */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({ console });
context.window = context.self = context;
for (const name of ['vendor/three.min', 'models/starter-body', 'models/starter-detail']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), context);
}
const { THREE, RC } = context;
const box = mesh => new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);

test('a wheel is as big as asked, and faces its own side with the caliper aft on both', () => {
  for (const out of [-1, 1]) {
    const wheel = RC.models.starterDetail.wheel(0.33, out);
    const [tyre, alloy, disc] = wheel.spin.map(box);
    assert.ok(Math.abs(tyre.max.y - 0.33) < 1e-3 && Math.abs(tyre.min.y + 0.33) < 1e-3);
    assert.ok(Math.max(-alloy.min.x, alloy.max.x) <= 0.33 * 0.36, 'within the tyre');
    assert.ok(out * (alloy.min.x + alloy.max.x) > 0, 'spokes and hub outward');
    const caliper = box(wheel.caliper);
    assert.ok(caliper.min.z > 0 && caliper.min.y > 0, 'high up behind the hub');
    assert.ok(caliper.max.y < disc.max.y + 0.05);
  }
  const first = RC.models.starterDetail.wheel(0.33, 1), second = RC.models.starterDetail.wheel(0.33, 1);
  assert.strictEqual(first.spin[0].geometry, second.spin[0].geometry);
});

test('the tail has its own reverse, indicator and reflector lenses, each on its side', () => {
  const shape = RC.models.starterBody.build();
  const at = name => new THREE.Box3().setFromBufferAttribute(shape[name].attributes.position);
  assert.ok(at('indicatorLeft').max.x < 0 && at('indicatorRight').min.x > 0);
  for (const name of ['lamps', 'reverse', 'reflectors']) {
    assert.ok(at(name).min.x < -0.4 && at(name).max.x > 0.4, name);
  }
  assert.ok(at('indicatorRight').min.z < 2.23 - 0.15, 'runs round the corner onto the flank');
});
