// A razed building starts down before its cut pieces are ready.
const assert = require('assert');
const test = require('./helpers/test.js');
const THREE = require('../js/vendor/three.min.js');

global.window = global;
global.THREE = THREE;
global.RC = { models: { wallCourses: { depth: 0.1 } } };
require('../js/models/fractured-wall.js');
require('../js/models/warhead-collapse.js');
const collapse = RC.models.warheadCollapse;

/* a three-storey house whose walls each reach the whole height, with a level
   of detail not drawn and a blind that is rolled up */
function house() {
  const body = new THREE.LOD(), near = new THREE.Group(), far = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(10, 9, 8).translate(0, 4.5, 0),
    new THREE.MeshBasicMaterial());
  const blind = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), walls.material);
  blind.visible = false;
  near.add(walls, blind);
  far.add(walls.clone());
  body.addLevel(near, 0);
  body.addLevel(far, 100);
  far.visible = false;
  return { body, storey: 3, walls, blind, near, far };
}

const camera = new THREE.PerspectiveCamera();
const drawn = o => o.layers.test(camera.layers);

/* how high the highest thing drawn of it reaches */
function highest(body) {
  let top = -Infinity;
  const v = new THREE.Vector3();
  body.updateMatrixWorld(true);
  body.traverseVisible(o => {
    const at = o.isMesh && drawn(o) && o.geometry.attributes.position;
    for (let i = 0; at && i < at.count; i++) {
      top = Math.max(top, v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).y);
    }
  });
  return top;
}

test('walls taller than a storey come down in sections, the ground storey first', () => {
  const f = house();
  collapse.sink(f, 0.5);
  const early = collapse.poses(f);
  assert.strictEqual(early.length, 3);
  assert.ok(early[0].walls[0].tiltX > 0 && early[2].walls.every(w => !w.tiltX && !w.tiltZ),
    'the roof storey waits');
  assert.ok(Math.abs(early[1].base - early[0].height) < 1e-9, 'resting on the one below');
  collapse.sink(f, 10);
  assert.ok(highest(f.body) < 4, 'nothing left standing: ' + highest(f.body));
  f.near.visible = false;
  f.far.visible = true;
  assert.ok(highest(f.body) < 4, 'nor does another level of detail stand it up');
});

test('the walls tip about their feet, one after another', () => {
  const f = house();
  collapse.sink(f, 1);
  const angles = collapse.poses(f)[0].walls.map(w => Math.abs(w.tiltX + w.tiltZ));
  assert.strictEqual(new Set(angles.map(a => a.toFixed(4))).size, 4, 'each at its own time: ' + angles);
  collapse.sink(f, 10);
  const [ground, first] = collapse.poses(f).map(p => p.walls);
  assert.deepStrictEqual([ground[0].z, ground[1].z, ground[2].x, ground[3].x], [4, -4, 5, -5],
    'hinged where they stood');
  const lean = ([front, back, right, left]) => [front.tiltX, -back.tiltX, -right.tiltZ, left.tiltZ];
  assert.ok(lean(ground).every(a => a > 1.5), 'flat beside the house');
  assert.ok(lean(first).every(a => a < -1), 'in upon the floor below');
});

test('a floor hangs from the walls under it that still stand', () => {
  const f = house();
  collapse.sink(f, 1.4);
  const [ground, first] = collapse.poses(f);
  assert.ok(Math.abs(first.tiltX) + Math.abs(first.tiltZ) > 0.01, 'it leans to the side that gave way');
  assert.ok(first.base > ground.base, 'above the storey below');
});

test('it is as it was whenever it is worked on, and falls on from where it was', () => {
  const f = house();
  const before = f.body.children.slice();
  collapse.sink(f, 1);
  const base = collapse.poses(f)[2].base;
  collapse.stand(f);
  assert.deepStrictEqual(f.body.children, before);
  assert.deepStrictEqual([f.near.visible, f.far.visible, f.walls.visible, f.blind.visible],
    [true, false, true, false]);
  assert.ok(drawn(f.walls));
  assert.strictEqual(highest(f.body), 9);
  collapse.sink(f, 0.5);
  assert.ok(collapse.poses(f)[2].base < base);
  assert.strictEqual(collapse.end(f), false, 'early enough to fall');
  assert.deepStrictEqual(f.body.children, before);
  assert.strictEqual(collapse.poses(f), null);
});

test('furnished rooms standing in it come down with it', () => {
  const f = house();
  const room = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 2).translate(0, 7, 0), f.walls.material);
  collapse.sink(f, 10, [room]);
  assert.ok(!drawn(room));
  assert.ok(highest(f.body) < 4);
  collapse.stand(f);
  assert.ok(drawn(room));
  collapse.end(f);
});

test('rooms added behind the windows after it started fall too', () => {
  const f = house();
  collapse.sink(f, 2);
  const rooms = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 2).translate(0, 7, 0), f.walls.material);
  f.body.add(rooms);
  collapse.sink(f, 10);
  assert.ok(highest(f.body) < 4, 'nothing left standing: ' + highest(f.body));
  collapse.end(f);
  assert.ok(drawn(rooms));
});

test('one not yet to be cut up waits, and is then as far down as the clock says', () => {
  const f = house();
  assert.strictEqual(collapse.sink(f, 10, [], false), false);
  assert.strictEqual(highest(f.body), 9);
  assert.strictEqual(collapse.sink(f, 0, [], true), true);
  assert.ok(highest(f.body) < 4);
  collapse.end(f);
});

test('cut pieces too late to fall are reported so', () => {
  const f = house();
  collapse.sink(f, 3.5);
  assert.strictEqual(collapse.end(f), true);
  assert.strictEqual(collapse.end(f), false, 'nothing was left sinking');
});

test('a late piece lies flat on the heap', () => {
  const wall = new THREE.Group();
  wall.add(new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.3)));
  collapse.lay(wall, 10, 20, 1);
  const box = new THREE.Box3().setFromObject(wall);
  assert(Math.abs(box.min.y - 1) < 1e-6 && Math.abs(box.max.y - 1.3) < 1e-6, 'flat, on the floor');
  assert(Math.abs((box.min.x + box.max.x) / 2 - 10) < 1e-6 && Math.abs((box.min.z + box.max.z) / 2 - 20) < 1e-6);
});
