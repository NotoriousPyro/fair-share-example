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

/* a bare mock: no real geometry, so the shell falls back to one scale */
function building() {
  return { body: { scale: { y: 1 }, updateMatrix() {}, updateMatrixWorld() {}, traverse() {} } };
}

/* a real house from the game's own models with building-damage.js loaded
   for carve(), the way the game loads them. The LOD state is set by a
   camera update, as the renderer does every frame. */
let realWindow = null;
function boot() {
  if (realWindow) return realWindow;
  const context = { console, performance, THREE };
  context.window = context.self = context;
  vm.createContext(context);
  const files = [
    'js/world/building-registry.js',
    'js/models/support-motion.js',
    'js/models/wall-courses.js',
    'js/models/buildings.js',
    'js/models/residential-parts.js',
    'js/models/residential-rafters.js',
    'js/models/residential-roof.js',
    'js/building-damage.js',
    'js/models/warhead-collapse.js'
  ];
  for (const file of files) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  }
  /* building-damage.js expects these to exist */
  context.RC.core = { scene: new THREE.Scene() };
  context.RC.models.fracturedWall = context.RC.models.fracturedWall || {
    pieces: () => null, strike: () => null, clear() {}, register() {}, update() {}
  };
  return realWindow = context;
}

function realHouse(kind) {
  const context = boot();
  const RC = context.RC;
  const body = RC.models.buildings.home(kind || 'cottage');
  /* set the LOD state as the renderer does every frame */
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(20, 6, 20);
  camera.lookAt(0, 3, 0);
  camera.updateMatrixWorld();
  body.update(camera);
  body.updateMatrixWorld(true);
  return { body, storey: 3, storeys: 2, collapse: RC.models.warheadCollapse, RC };
}

test('the shell sinks by the clock, and stands true whenever it is worked on', () => {
  const f = building();
  collapse.sink(f, 0.1);
  assert(f.body.scale.y < 1, 'moving from the first frame');
  const first = f.body.scale.y;
  collapse.stand(f);
  assert.strictEqual(f.body.scale.y, 1);
  collapse.sink(f, 10);                          /* one very slow frame */
  assert(f.body.scale.y < first && f.body.scale.y > 0, 'heaped, not gone');
  const low = f.body.scale.y;
  collapse.sink(f, 10);
  assert.strictEqual(f.body.scale.y, low);
  assert.strictEqual(collapse.end(f), true, 'too late for a fall');
  assert.strictEqual(f.body.scale.y, 1);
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

test('a real house is carved into slabs that fall in sequence', () => {
  const f = realHouse('cottage');
  const c = f.collapse;

  c.sink(f, 0.5);
  const poses = c.poses(f);
  assert(poses && poses.length >= 2, 'carved into slabs: ' + (poses && poses.length));
  /* the ground slab has started dropping; higher slabs wait their stagger */
  assert(poses[0].drop > 0, 'ground slab drops first: ' + poses[0].drop);
  if (poses.length > 2) {
    assert(poses[poses.length - 1].drop < poses[0].drop, 'the roof slab lags the ground');
  }
  /* the true shell is hidden while slabs show */
  assert(f.sinking.hidden && f.sinking.hidden.length > 0, 'originals tracked');
  f.sinking.hidden.forEach(m => assert(!m.visible, 'original mesh hidden'));
  /* slab meshes are visible direct children of the body, carrying real geometry */
  const slabMeshes = f.body.children.filter(o => o.isMesh && o.visible);
  assert(slabMeshes.length >= 2, 'slab meshes visible: ' + slabMeshes.length);
  const totalVerts = slabMeshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
  assert(totalVerts > 100, 'slabs carry real vertices: ' + totalVerts);

  /* later, every slab is down and leaning */
  c.sink(f, 3.5);
  const late = c.poses(f);
  assert(late.every(p => p.drop > 0), 'all slabs have dropped');
  assert(late.some(p => p.tiltX !== 0 || p.tiltZ !== 0), 'slabs lean');

  /* stand() brings the true shell back for work */
  c.stand(f);
  f.sinking.hidden.forEach(m => assert(m.visible, 'original visible after stand'));
  const parked = f.body.children.filter(o => o.isMesh && !o.visible);
  assert(parked.length >= 2, 'slabs parked after stand');

  /* end() disposes the slabs and restores the shell for good */
  assert.strictEqual(c.end(f), true, 'too late after a long sink');
  assert.strictEqual(c.poses(f), null, 'no poses once ended');
  assert.strictEqual(f.sinking, null, 'sinking state cleared');
  const leftover = f.body.children.filter(o => o.isMesh);
  assert.strictEqual(leftover.length, 0, 'slab meshes removed');
});

test('slabs keep falling and the fall continues after stand', () => {
  const f = realHouse('cottage');
  const c = f.collapse;
  c.sink(f, 1);
  const poses1 = c.poses(f);
  const drops1 = poses1.map(p => p.drop);
  c.stand(f);
  c.sink(f, 0.5);
  const poses2 = c.poses(f);
  const drops2 = poses2.map(p => p.drop);
  for (let i = 0; i < drops1.length; i++) {
    assert(drops2[i] > drops1[i], 'slab ' + i + ' continued: ' + drops1[i] + ' -> ' + drops2[i]);
  }
  assert.strictEqual(f.sinking.slabs.length, poses1.length, 'same slab count');
  c.end(f);
});

test('end reports late and restores the shell', () => {
  const f = realHouse('cottage');
  const c = f.collapse;
  c.sink(f, 0.5);
  assert.strictEqual(c.end(f), false, 'early enough to fall');
  assert.strictEqual(f.sinking, null, 'state cleared');
  const leftover = f.body.children.filter(o => o.isMesh);
  assert.strictEqual(leftover.length, 0, 'no slabs left');

  const f2 = realHouse('bungalow');
  const c2 = f2.collapse;
  c2.sink(f2, 3.5);
  assert.strictEqual(c2.end(f2), true, 'too late for a fall');
  assert.strictEqual(c2.poses(f2), null, 'poses cleared');
});

test('without section spans the shell still breaks into height-band slabs', () => {
  const f = realHouse('cottage');
  const c = f.collapse;
  /* strip section spans to simulate models built before section-awareness */
  f.body.traverse(o => {
    if (o.isMesh && o.geometry && o.geometry.userData.sections) {
      delete o.geometry.userData.sections;
    }
  });
  c.sink(f, 1);
  const poses = c.poses(f);
  assert(poses && poses.length >= 1, 'height-band slabs created: ' + (poses && poses.length));
  /* every visible mesh is hidden and replaced by slab meshes */
  assert(f.sinking.hidden.length > 0, 'originals hidden');
  f.sinking.hidden.forEach(m => assert(!m.visible, 'original hidden'));
  const slabMeshes = f.body.children.filter(o => o.isMesh && o.visible);
  assert(slabMeshes.length > 0, 'slab meshes visible');
  c.end(f);
});
