/* node --test — a falling section that comes down hard parts in two; the body
 * handed out still answers for all of it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/vendor/three.min.js', 'js/building-damage.js', 'js/models/impact-fracture.js',
    'js/models/structural-contact.js',
    'js/structural-debris.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  context.scene = new context.THREE.Scene();
  return context;
}

/* a wall panel of 4 x 2.4 m, 0.25 m thick, let go `height` m up */
function drop(context, height, options) {
  const { THREE, RC } = context;
  const panel = new THREE.Group();
  panel.add(new THREE.Mesh(new THREE.BoxGeometry(4, 2.4, 0.25).toNonIndexed(), new THREE.MeshBasicMaterial()));
  panel.position.set(0, height + 0.125, 0);
  panel.rotation.x = Math.PI / 2;
  context.scene.add(panel);
  return { panel, body: RC.structuralDebris.body(panel, options) };
}

function run(debris, body) {
  for (let i = 0; i < 1200 && !body.asleep; i++) debris.step(1 / 60);
  assert.ok(body.asleep, 'came to rest');
}

function span(THREE, object) {
  object.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(object);
}

test('a short drop leaves a section whole', () => {
  const context = load(), { RC } = context;
  const { panel, body } = drop(context, 1);
  run(RC.structuralDebris, body);
  assert.strictEqual(panel.children.length, 1);
  assert.strictEqual(body.halves, null);
});

test('a hard landing parts it without a jump, and it rests and settles as one', () => {
  const context = load(), { THREE, RC } = context, debris = RC.structuralDebris;
  const { panel, body } = drop(context, 6, { v: new THREE.Vector3(1, 0, 0), w: new THREE.Vector3(0, 0, 0.4) });
  let before = span(THREE, panel);
  while (!body.halves) {
    before = span(THREE, panel);
    debris.step(1 / 60);
  }
  const after = span(THREE, panel);
  assert.ok(before.min.distanceTo(after.min) < 0.3 && before.max.distanceTo(after.max) < 0.3, 'no jump');
  assert.strictEqual(panel.children.length, 2);
  assert.strictEqual(body.halves.length, 2);
  assert.ok(body.hit > 6, 'and the blow is still heard: the caller asks the body it was given');
  /* a rigid body parted: each half goes as its middle did */
  const [a, b] = body.halves;
  assert.ok(a.v.distanceTo(b.v) <= a.w.length() * a.at.distanceTo(b.at) + 0.5);
  run(debris, body);
  assert.ok(span(THREE, panel).min.y > -0.08 && span(THREE, panel).max.y < 1.4, 'both on the ground');
  debris.settle(body, 'house', { block: -1 });
  assert.ok(debris.blockers('house').length, 'it is in the way');
  debris.unsettle('house', () => true);
  assert.ok(!body.asleep, 'waking a half wakes the whole');
  assert.strictEqual(debris.blockers('house').length, 0);
  run(debris, body);
});
