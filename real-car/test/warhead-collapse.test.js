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

/* the fault these pin: every fall re-clipped the whole shell, a room
   arriving mid-fall re-clipped it again, and every frame undid and redid
   the swap — each a stall against the frame's cutting share */
function clipSpy() {
  const clip = RC.models.fracturedWall.clip;
  const spy = { clips: 0 };
  RC.models.fracturedWall.clip = function () { spy.clips++; return clip.apply(this, arguments); };
  spy.restore = () => { RC.models.fracturedWall.clip = clip; };
  return spy;
}

test('a second fall of the same shell only places the sections it kept', () => {
  const f = house();
  const spy = clipSpy();
  try {
    collapse.sink(f, 1);
    const first = spy.clips;
    assert.ok(first > 0, 'the first fall clips the triangles');
    collapse.end(f);
    collapse.sink(f, 1);
    assert.strictEqual(spy.clips, first, 'the second fall clips nothing: ' + spy.clips + ' vs ' + first);
    collapse.end(f);
  } finally { spy.restore(); }
});

test('a room arriving mid-fall costs only its own triangles', () => {
  const f = house();
  const spy = clipSpy();
  try {
    collapse.sink(f, 1);
    const first = spy.clips;
    const room = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 2).translate(0, 7, 0), f.walls.material);
    f.body.add(room);
    collapse.sink(f, 1);
    const added = spy.clips - first;
    assert.ok(added > 0, 'the room is cut');
    assert.ok(added < first, 'the shell is not clipped again: ' + added + ' vs ' + first);
    collapse.end(f);
  } finally { spy.restore(); }
});

test('a fall that changes nothing only poses, and does not swap the shell again', () => {
  const f = house();
  collapse.sink(f, 1);
  const s = f.sinking, hidden = s.hidden;
  let writes = 0, mask = f.walls.layers.mask;
  Object.defineProperty(f.walls.layers, 'mask', {
    get: () => mask, set: v => { writes++; mask = v; }, configurable: true
  });
  collapse.sink(f, 0.1);
  collapse.sink(f, 0.1);
  assert.strictEqual(writes, 0, 'the layer swap is not redone: ' + writes + ' writes');
  assert.strictEqual(f.sinking.hidden, hidden, 'the hidden list is not rebuilt');
  collapse.end(f);
});

test('sections prepared ahead of a fall cost nothing when it comes', () => {
  const f = house();
  const spy = clipSpy();
  try {
    collapse.prepare(f.body, f.storey);
    collapse.work(performance.now() + 1000);
    const prepared = spy.clips;
    assert.ok(prepared > 0, 'preparing clips the triangles once');
    collapse.sink(f, 1);
    assert.strictEqual(spy.clips, prepared, 'the fall itself clips nothing');
    collapse.end(f);
  } finally { spy.restore(); }
});

test('a shell too big for one frame is cut across frames, and falls meanwhile', () => {
  const f = house();
  const extra = new THREE.Mesh(new THREE.BoxGeometry(10, 9, 8).translate(0, 4.5, 0), f.walls.material);
  f.near.add(extra);
  /* no time left this frame: one mesh is still cut (progress is guaranteed),
     the rest stands drawn */
  assert.strictEqual(collapse.sink(f, 1, [], true, performance.now()), true);
  assert.strictEqual(f.sinking.heap.todo.length, 1, 'one mesh still to cut');
  assert.ok(!drawn(f.walls) && drawn(extra), 'the cut mesh is off the camera, the rest stands');
  /* the next frame, with time: the cut finishes and the fall goes on */
  collapse.sink(f, 10, [], true, performance.now() + 1000);
  assert.strictEqual(f.sinking.heap.todo.length, 0, 'all cut');
  assert.ok(!drawn(f.walls) && !drawn(extra), 'the cut shell is off the camera');
  assert.ok(highest(f.body) < 4, 'nothing left standing: ' + highest(f.body));
  collapse.end(f);
  assert.ok(drawn(f.walls) && drawn(extra), 'and back as it was');
});

/* every corner of the cut sections, as one sorted list of numbers */
function sectionSignature(f) {
  const nums = [];
  f.body.traverseVisible(o => {
    if (!o.isMesh || !o.userData.heapPart) return;
    const at = o.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) {
      nums.push(+at.getX(i).toFixed(3), +at.getY(i).toFixed(3), +at.getZ(i).toFixed(3));
    }
  });
  nums.sort((a, b) => a - b);
  return nums.join(',');
}

test('a geometry swapped between slices starts its division over', () => {
  const heavy = () => new THREE.BoxGeometry(10, 9, 8, 40, 40, 4).translate(0, 4.5, 0);
  const plain = () => new THREE.BoxGeometry(10, 9, 8).translate(0, 4.5, 0);
  /* one slice of a heavy wall, then the mesh is re-cut while it sinks
     (a notch does this): the new geometry is much smaller, so a division
     resumed from the old cursor would keep the old triangles */
  const f = house();
  f.walls.geometry = heavy();
  collapse.sink(f, 1, [], true, performance.now());
  assert.ok(f.sinking.heap.items, 'the first slice stopped mid-division');
  f.walls.geometry = plain();
  for (let i = 0; i < 50 && f.sinking.heap.items; i++) {
    collapse.sink(f, 1, [], true, performance.now() + 1000);
  }
  assert.ok(!f.sinking.heap.items, 'the division finished');
  /* a house cut from scratch with the same new geometry comes out the same */
  const g = house();
  g.walls.geometry = plain();
  collapse.sink(g, 1, [], true, performance.now() + 1000);
  assert.ok(sectionSignature(g).length > 0, 'the control has cut sections');
  assert.strictEqual(sectionSignature(f), sectionSignature(g),
    'the swapped shell keeps triangles of the old geometry');
  collapse.end(f);
  collapse.end(g);
});

test('kept sections are released when their source geometry is disposed', () => {
  const f = house();
  collapse.sink(f, 1);
  const geo = f.walls.geometry;
  let disposed = 0;
  const disp = THREE.BufferGeometry.prototype.dispose;
  THREE.BufferGeometry.prototype.dispose = function () { disposed++; return disp.call(this); };
  try {
    geo.dispose();
  } finally { THREE.BufferGeometry.prototype.dispose = disp; }
  assert.ok(disposed > 1, 'the source and its kept sections are disposed: ' + disposed);
  /* and a fall after that cuts again rather than using released sections */
  const g = house();
  g.walls.geometry = geo;
  const spy = clipSpy();
  try {
    collapse.sink(g, 1);
    assert.ok(spy.clips > 0, 'cut again after the release');
  } finally { spy.restore(); }
  collapse.end(f);
  collapse.end(g);
});

test('the same model placed elsewhere uses the sections already cut', () => {
  const f = house(), g = house();
  g.walls.geometry = f.walls.geometry;
  g.body.position.set(137.3, 0.4, 91.9);
  g.body.rotation.y = 0.7;
  const spy = clipSpy();
  try {
    collapse.sink(f, 1);
    const first = spy.clips;
    collapse.sink(g, 1);
    assert.strictEqual(spy.clips, first, 'the second house clips nothing: ' + spy.clips + ' vs ' + first);
  } finally { spy.restore(); }
  collapse.end(f);
  collapse.end(g);
});
