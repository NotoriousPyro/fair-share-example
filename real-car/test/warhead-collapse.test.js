// A razed building starts down before its cut pieces are ready.
const assert = require('assert');
const test = require('./helpers/test.js');
global.window = global;
require('../js/models/warhead-collapse.js');
const collapse = RC.models.warheadCollapse;

function building() {
  return { body: { scale: { y: 1 }, updateMatrix() {}, updateMatrixWorld() {}, traverse() {} } };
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
  require('vm').runInThisContext(
    require('fs').readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8'));
  const wall = new THREE.Group();
  wall.add(new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.3)));
  collapse.lay(wall, 10, 20, 1);
  const box = new THREE.Box3().setFromObject(wall);
  assert(Math.abs(box.min.y - 1) < 1e-6 && Math.abs(box.max.y - 1.3) < 1e-6, 'flat, on the floor');
  assert(Math.abs((box.min.x + box.max.x) / 2 - 10) < 1e-6 && Math.abs((box.min.z + box.max.z) / 2 - 20) < 1e-6);
});
