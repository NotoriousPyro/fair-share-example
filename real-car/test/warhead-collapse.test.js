// A razed building starts down before its cut pieces are ready.
const assert = require('assert');
const test = require('./helpers/test.js');
global.window = global;
require('vm').runInThisContext(
  require('fs').readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8'));
require('../js/models/warhead-collapse.js');
const collapse = RC.models.warheadCollapse;

/* a bare mock: no real children, so the shell falls back to one scale */
function building() {
  return { body: { scale: { y: 1 }, updateMatrix() {}, updateMatrixWorld() {}, traverse() {} } };
}

/* a real THREE body: a storey of walls, an upper storey and a roof, each a
   direct child of the body at its own height */
function storeyed() {
  const body = new THREE.Group();
  body.position.y = 0;
  const storey = 3;
  const ground = new THREE.Group();
  ground.position.y = 0;
  ground.add(new THREE.Mesh(new THREE.BoxGeometry(4, storey, 4)));
  const upper = new THREE.Group();
  upper.position.y = storey;
  upper.add(new THREE.Mesh(new THREE.BoxGeometry(4, storey, 4)));
  const roof = new THREE.Group();
  roof.position.y = storey * 2;
  roof.add(new THREE.Mesh(new THREE.BoxGeometry(4, 0.3, 4)));
  body.add(ground, upper, roof);
  body.updateMatrixWorld(true);
  return { body, storey, storeys: 2 };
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

test('a storeyed shell falls in sections, the ground storey first', () => {
  const f = storeyed();
  const [ground, upper, roof] = f.body.children;
  collapse.sink(f, 0.5);
  /* the ground storey has started down; the roof has not moved yet */
  assert(ground.position.y < 0, 'the ground storey drops first');
  assert.strictEqual(roof.position.y, f.storey * 2, 'the roof waits its stagger');
  /* later, every section is down and leaning */
  collapse.sink(f, 3.5);
  assert(ground.position.y < -1, 'the ground storey is well down');
  assert(upper.position.y < f.storey, 'the upper storey follows');
  assert(roof.position.y < f.storey * 2, 'the roof comes last');
  assert(ground.rotation.x !== 0 || ground.rotation.z !== 0, 'sections lean as they drop');
  /* the poses are exposed for the collision follow-up */
  const poses = collapse.poses(f);
  assert.strictEqual(poses.length, 3, 'one pose per section');
  assert(poses[0].drop > 0 && poses[2].drop > 0, 'each section reports its drop');
  assert(poses.every(p => p.parts === 1), 'each section carries its own parts');
  /* standing back restores every part exactly */
  collapse.stand(f);
  assert.strictEqual(ground.position.y, 0);
  assert.strictEqual(upper.position.y, f.storey);
  assert.strictEqual(roof.position.y, f.storey * 2);
  assert.strictEqual(ground.rotation.x, 0);
  assert.strictEqual(ground.rotation.z, 0);
  /* stand() only lifts the shell for work; end() forgets it */
  assert.strictEqual(collapse.end(f), true, 'too late after a long sink');
  assert.strictEqual(collapse.poses(f), null, 'no poses once ended');
});

test('sections keep their interiors attached through the fall', () => {
  const f = storeyed();
  /* a room inside the upper storey: a child of the upper group */
  const room = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  room.position.y = 1;
  f.body.children[1].add(room);
  f.body.updateMatrixWorld(true);
  const roomWorldBefore = room.getWorldPosition(new THREE.Vector3());
  collapse.sink(f, 2);
  const roomWorldAfter = room.getWorldPosition(new THREE.Vector3());
  /* the room moved down with its storey, not left hanging */
  assert(roomWorldAfter.y < roomWorldBefore.y, 'the interior falls with its section');
  const upperWorldAfter = f.body.children[1].getWorldPosition(new THREE.Vector3());
  assert(Math.abs(roomWorldAfter.y - upperWorldAfter.y - 1) < 0.01,
    'still at its own place within the section');
});

test('end reports late and restores the shell', () => {
  const f = storeyed();
  collapse.sink(f, 0.5);
  assert.strictEqual(collapse.end(f), false, 'early enough to fall');
  assert.strictEqual(f.body.children[0].position.y, 0, 'stood back up');
  collapse.sink(f, 3.5);
  assert.strictEqual(collapse.end(f), true, 'too late for a fall');
  assert.strictEqual(f.body.children[0].position.y, 0, 'stood back up');
  assert.strictEqual(f.body.children[2].position.y, f.storey * 2, 'roof restored');
});
