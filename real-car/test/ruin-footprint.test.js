/* node --test real-car/test/*.test.js — what of a damaged building still
 * stops a car or a walker: the walls that stand, not the whole of it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/wall-courses.js', 'js/models/buildings.js', 'js/models/residential-detail.js', 'js/models/blue-house-exterior.js', 'js/models/blue-house-interior.js',
    'js/world/building-registry.js', 'js/models/support-motion.js', 'js/building-damage.js'].forEach(load);
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.models.fracturedWall = { pieces: () => null, strike: () => null, collapse() {}, clear() {} };
  RC.models.brokenPane = { create() {
    const mesh = new THREE.Group();
    mesh.userData = { hit: () => 1, dispose() {} };
    return mesh;
  } };
  const body = RC.models.buildings.blueHouse();   /* 14 x 12 */
  scene.add(body);
  return { damage: RC.buildingDamage, body };
}

const within = (boxes, x, z) => boxes.some(b => Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz);

test('a breach opens its own length of wall and nothing else', () => {
  const { damage, body } = town();
  const before = damage.version();
  assert.strictEqual(damage.footprint(body), null);
  /* just enough for the nearest length of the +x side, not to bring it down */
  damage.blast({ x: 8, y: 1, z: 3 }, 3, 900000);
  const standing = damage.footprint(body);
  assert.ok(standing, 'breached');
  assert.ok(!damage.fallen(body), 'still up');
  assert.ok(damage.version() > before);
  assert.ok(!within(standing, 6.9, 3), 'the hole is open');
  assert.ok(within(standing, 6.9, -3), 'the rest of that side stands');
  assert.ok(within(standing, -6.9, 3), 'the far side stands');
  assert.ok(!within(standing, 0, 0), 'no block filling the inside');
});
