require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
require('../js/models/extra-weapons.js');

const assets = RC.models.extraWeapons;
assert.deepEqual(assets.kinds, ['shotgun', 'smg', 'rifle']);
for (const kind of assets.kinds) {
  const prop = assets.make(kind);
  const copy = assets.make(kind);
  const geometry = prop.children[0].geometry;
  assert.equal(prop.children.filter((o) => o.isMesh).length, 1);
  assert.equal(copy.children[0].geometry, geometry);
  assert.notEqual(copy.userData.muzzle, prop.userData.muzzle);
  assert.ok(geometry.attributes.position.count < 6500);
  assert.ok(prop.userData.sights.front.position.z < prop.userData.sights.rear.position.z);
  assert.ok(prop.userData.grips.left.z < prop.userData.grips.right.z);
  const bounds = new THREE.Box3().setFromObject(assets.pickup(kind));
  assert.ok(bounds.min.y >= 0 && bounds.min.y < 0.03);
}
assert.throws(() => assets.make('unknown'), RangeError);
console.log('Three distinct prop registrations share render meshes and expose valid grip, aim and pickup bounds.');
