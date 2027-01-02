// A razed building starts down before its cut pieces are ready.
const assert = require('assert');
const test = require('./helpers/test.js');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

/* THREE and RC as globals for the mock-based tests and lay() */
global.window = global;
global.THREE = THREE;
global.RC = { models: {} };
require('../js/models/warhead-collapse.js');
const collapse = RC.models.warheadCollapse;

/* a bare mock: no real geometry needed — the shell scales as one piece */
function building() {
  return { body: { scale: { x: 1, y: 1, z: 1 }, rotation: { x: 0, z: 0 },
    updateMatrix() {}, updateMatrixWorld() {}, traverse() {} } };
}

/* a real house from the game's own models, the way building-damage.js sees
   one: an LOD whose levels each merge walls, floors and roof into one mesh */
let realWindow = null;
function boot() {
  if (realWindow) return realWindow;
  const window = {};
  const context = vm.createContext({ window, THREE, get RC() { return window.RC; }, console });
  for (const file of ['buildings.js', 'residential-parts.js', 'residential-rafters.js',
    'residential-roof.js', 'warhead-collapse.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models', file), 'utf8'), context);
  }
  return realWindow = window;
}

function realHouse(kind) {
  const window = boot();
  const body = window.RC.models.buildings.home(kind || 'cottage');
  body.updateMatrixWorld(true);
  return { body, storey: 3, storeys: 2, collapse: window.RC.models.warheadCollapse };
}

test('the shell sinks by the clock, and stands true whenever it is worked on', () => {
  const f = building();
  collapse.sink(f, 0.1);
  assert(f.body.scale.y < 1, 'moving from the first frame');
  const first = f.body.scale.y;
  collapse.stand(f);
  assert.strictEqual(f.body.scale.y, 1);
  assert.strictEqual(f.body.scale.x, 1);
  collapse.sink(f, 10);                          /* one very slow frame */
  assert(f.body.scale.y < first && f.body.scale.y > 0, 'heaped, not gone');
  const low = f.body.scale.y;
  collapse.sink(f, 10);
  assert.strictEqual(f.body.scale.y, low);
  assert.strictEqual(collapse.end(f), true, 'too late for a fall');
  assert.strictEqual(f.body.scale.y, 1);
  assert.strictEqual(f.body.scale.x, 1);
  assert.strictEqual(f.body.rotation.x, 0);
});

test('cut pieces ready early still fall from the top', () => {
  const f = building();
  assert.strictEqual(collapse.end(f), false, 'never sank');
  collapse.sink(f, 0.2);
  assert.strictEqual(collapse.end(f), false);
  assert.strictEqual(f.body.scale.y, 1);
});

test('a late piece lies flat on the heap', () => {
  const wall = new THREE.Group();
  wall.add(new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.3)));
  collapse.lay(wall, 10, 20, 1);
  const box = new THREE.Box3().setFromObject(wall);
  assert(Math.abs(box.min.y - 1) < 1e-6 && Math.abs(box.max.y - 1.3) < 1e-6, 'flat, on the floor');
  assert(Math.abs((box.min.x + box.max.x) / 2 - 10) < 1e-6 && Math.abs((box.min.z + box.max.z) / 2 - 20) < 1e-6);
});

test('the shell spreads and leans as it drops, not just shrinks', () => {
  const f = building();
  collapse.sink(f, 2);
  assert(f.body.scale.y < 1, 'lower than it was');
  assert(f.body.scale.x > 1, 'footprint spreads as it drops: ' + f.body.scale.x);
  assert(f.body.scale.z > 1, 'spreads both ways');
  assert(f.body.rotation.x !== 0, 'leans as it comes down');
  /* the pose is exposed for the collision follow-up */
  const poses = collapse.poses(f);
  assert(poses && poses.length === 1, 'one pose for the whole shell');
  assert(poses[0].scaleY < 1, 'reports the vertical scale');
  assert(poses[0].spread > 1, 'reports the spread');
  assert(poses[0].drop > 0, 'reports the drop in metres');
  /* standing restores every axis exactly */
  collapse.stand(f);
  assert.strictEqual(f.body.scale.y, 1);
  assert.strictEqual(f.body.scale.x, 1);
  assert.strictEqual(f.body.scale.z, 1);
  assert.strictEqual(f.body.rotation.x, 0);
  assert.strictEqual(f.body.rotation.z, 0);
});

test('a real house buckles into its footprint', () => {
  const f = realHouse('cottage');
  const c = f.collapse;
  const boxBefore = new THREE.Box3().setFromObject(f.body);
  const heightBefore = boxBefore.max.y - boxBefore.min.y;
  const widthBefore = boxBefore.max.x - boxBefore.min.x;

  c.sink(f, 3);
  const boxAfter = new THREE.Box3().setFromObject(f.body);
  const heightAfter = boxAfter.max.y - boxAfter.min.y;
  const widthAfter = boxAfter.max.x - boxAfter.min.x;

  assert(heightAfter < heightBefore, 'lower: ' + heightBefore.toFixed(2) + ' -> ' + heightAfter.toFixed(2));
  assert(widthAfter > widthBefore, 'wider: ' + widthBefore.toFixed(2) + ' -> ' + widthAfter.toFixed(2));

  const poses = c.poses(f);
  assert(poses && poses.length === 1, 'pose exposed');
  assert(poses[0].scaleY < 1 && poses[0].spread > 1, 'scale and spread reported');

  /* stand and end restore the true shape */
  c.stand(f);
  const boxStood = new THREE.Box3().setFromObject(f.body);
  assert(Math.abs((boxStood.max.y - boxStood.min.y) - heightBefore) < 0.01, 'height restored');
  c.end(f);
  assert.strictEqual(c.poses(f), null, 'no poses once ended');
});

test('end reports late and restores the shell', () => {
  const f = building();
  collapse.sink(f, 0.5);
  assert.strictEqual(collapse.end(f), false, 'early enough to fall');
  assert.strictEqual(f.body.scale.y, 1, 'stood back up');
  assert.strictEqual(f.body.scale.x, 1, 'spread restored');

  const f2 = building();
  collapse.sink(f2, 3.5);
  assert.strictEqual(collapse.end(f2), true, 'too late for a fall');
  assert.strictEqual(f2.body.scale.y, 1);
  assert.strictEqual(collapse.poses(f2), null, 'poses cleared');
});

test('stand then sink again continues the same fall', () => {
  const f = building();
  collapse.sink(f, 1);
  const y1 = f.body.scale.y;
  collapse.stand(f);
  assert.strictEqual(f.body.scale.y, 1, 'stood for work');
  collapse.sink(f, 0.5);
  assert(f.body.scale.y < y1, 'continued falling, not restarted: ' + y1 + ' -> ' + f.body.scale.y);
  collapse.end(f);
});
