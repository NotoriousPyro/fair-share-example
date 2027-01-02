/* Ram damage seen from the rooms. Run: node --test (from real-car/). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const context = { console, performance };
context.window = context.self = context;
vm.createContext(context);
['js/vendor/three.min.js', 'js/models/wall-courses.js', 'js/models/breach-lining.js', 'js/models/interior-damage.js'].forEach(function (file) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
});
const { RC, THREE } = context;

test('only the wall where a piece is gone is cut, upstairs too', function () {
  const scene = new THREE.Scene(), body = new THREE.Group(), inside = new THREE.Group();
  body.name = 'home';
  body.userData = { floorY: 0.3 };
  scene.add(body, inside);
  const room = () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  const ground = room(), upper = room(), upperRooms = new THREE.Group();
  inside.add(new THREE.Group().add(ground));
  upperRooms.add(upper);
  const face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
  const gone = { detached: true, face, row: 2, col: 3, damage: 1, lo: [1, 0.5, 3.86], hi: [1.25, 0.58, 4],
    center: new THREE.Vector3(1.12, 0.54, 3.93), size: new THREE.Vector3(0.25, 0.08, 0.14) };
  const cuts = [];
  RC.homes = { list: [{ shell: body, inside, upper: [null, upperRooms] }] };
  RC.buildingDamage = {
    straight: (b, work) => work(), indoors: () => null, timber: () => false, unbent: (b, mesh) => mesh.geometry,
    carve: function* (geo, matrix, boxes) { cuts.push(boxes); return null; }
  };
  RC.models.fracturedWall = { pieces: () => new Map([['a', gone]]) };
  RC.models.interiorDamage.struck(body);
  for (let i = 0; i < 4; i++) RC.models.interiorDamage.update();

  assert.strictEqual(cuts.length, 2, 'ground floor and upper room, once each');
  const box = Array.from(cuts[0][0]);
  assert.strictEqual(cuts[0].length, 1);
  assert.deepStrictEqual(box.slice(0, 4), [1, 1.25, 0.5, 0.58]);

  /* bedding pressed down a little: the holes stay as they are */
  const corners = ground.geometry.attributes.position;
  corners.setY(0, corners.getY(0) - 0.03);
  corners.needsUpdate = true;
  RC.models.interiorDamage.update();
  assert.strictEqual(cuts.length, 2);

  /* furniture pushed about inside the same mesh: cut anew */
  corners.setX(0, corners.getX(0) + 1);
  corners.needsUpdate = true;
  RC.models.interiorDamage.update();
  assert.strictEqual(cuts.length, 3);

  /* shoved along a little at a time, it has gone far all the same */
  for (let i = 0; i < 6; i++) {
    corners.setX(0, corners.getX(0) + 0.05);
    corners.needsUpdate = true;
    RC.models.interiorDamage.update();
  }
  assert.ok(cuts.length > 3, 'measured from where it was cut, not from the last frame');
});

test('a piece with a hole in it, shoved slowly, is cut anew', function () {
  const body = new THREE.Group(), inside = new THREE.Group();
  body.name = 'home';
  body.userData = { floorY: 0.3 };
  new THREE.Scene().add(body, inside);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  inside.add(new THREE.Group().add(mesh));
  const face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
  const gone = { detached: true, face, row: 2, col: 3, damage: 1, lo: [1, 0.5, 3.86], hi: [1.25, 0.58, 4],
    center: new THREE.Vector3(1.12, 0.54, 3.93), size: new THREE.Vector3(0.25, 0.08, 0.14) };
  let cuts = 0;
  RC.models.interiorDamage.clear();
  RC.homes = { list: [{ shell: body, inside, upper: [] }] };
  RC.buildingDamage = {
    straight: (b, work) => work(), indoors: () => null, timber: () => false, unbent: (b, m) => m.userData.holed ? m.userData.holed.geo : m.geometry,
    carve: function* (geo) {
      cuts++;
      const out = geo.clone();
      out.userData.from = Int32Array.from({ length: geo.attributes.position.count }, (v, i) => i);
      return { keep: out, took: geo.clone() };
    }
  };
  RC.models.fracturedWall = { pieces: () => new Map([['a', gone]]) };
  RC.models.interiorDamage.struck(body);
  for (let i = 0; i < 3; i++) RC.models.interiorDamage.update();
  assert.strictEqual(cuts, 1);
  const corners = mesh.userData.holed.bare.attributes.position;
  for (let i = 0; i < 6; i++) {
    corners.setX(0, corners.getX(0) + 0.05);
    corners.needsUpdate = true;
    RC.models.interiorDamage.update();
  }
  assert.ok(cuts > 1);
});

test('a bed can still be trodden on in a room that was cut open or bent', function () {
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models/bed-support.js'), 'utf8'), context);
  const body = new THREE.Group(), bare = new THREE.BoxGeometry(1, 0.2, 2);
  const cut = bare.toNonIndexed(), bent = bare.toNonIndexed();
  const fabric = new THREE.Mesh(cut);
  fabric.name = 'home-fabric';
  fabric.userData.holed = { geo: cut, bare: bare };
  const inside = new THREE.Group().add(fabric);
  inside.userData = { supports: [{ x0: -0.5, x1: 0.5, z0: -1, z1: 1, top: 0.1,
    first: 0, count: 24, start: 0, end: 36 }] };
  /* a sagging house shows a bent copy of the shape, and knows the one under it */
  let under = cut;
  context.RC.buildingDamage = { unbent: (b, m) => m.geometry === bent ? under : m.geometry };
  const tread = () => {
    const support = context.RC.models.bedSupport.make(inside,
      context.RC.models.interiorDamage.bareOf.bind(null, body));
    assert.ok(Math.abs(support.sample(0, 0).height - 0.1) < 1e-6);
    support.update(0.1, [{ x: 0, z: 0, load: 1 }]);
  };
  tread();
  fabric.geometry = bent;               /* cut, then bent */
  tread();
  delete fabric.userData.holed;         /* bent with no hole in it */
  under = bare;
  tread();
  under = bare.toNonIndexed();          /* even a shape with no index */
  assert.doesNotThrow(() => context.RC.models.bedSupport.make(inside,
    context.RC.models.interiorDamage.bareOf.bind(null, body)).sample(0, 0));
});

test('a room that takes long to cut is cut over several frames', function () {
  const scene = new THREE.Scene(), body = new THREE.Group(), inside = new THREE.Group();
  body.name = 'home';
  body.userData = { floorY: 0.3 };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), whole = mesh.geometry;
  inside.add(new THREE.Group().add(mesh));
  scene.add(body, inside);
  const face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
  const gone = { detached: true, face, row: 2, col: 3, damage: 1, lo: [1, 0.5, 3.86], hi: [1.25, 0.58, 4],
    center: new THREE.Vector3(1.12, 0.54, 3.93), size: new THREE.Vector3(0.25, 0.08, 0.14) };
  const left = new THREE.BufferGeometry().copy(whole);
  let started = 0;
  /* A deterministic clock in place of the wall clock: a wall-clock wait
     makes the number of carve steps a frame takes depend on the machine's
     load, and a loaded machine starves the cut queue into taking its
     maximum steps at once, finishing the whole cut in one frame. Here each
     carve step spends 2 ms of the 4 ms slice, so two steps fit a frame and
     the cut spans four, whatever the load. */
  let clock = 0;
  const realPerformance = context.performance;
  context.performance = { now: () => clock };
  try {
    RC.homes = { list: [{ shell: body, inside }] };
    RC.buildingDamage = {
      straight: (b, work) => work(), indoors: () => null, timber: () => false, unbent: (b, m) => m.geometry,
      carve: function* () {
        started++;
        for (let i = 0; i < 6; i++) {
          clock += 2;
          yield;
        }
        return { keep: left, took: new THREE.BufferGeometry() };
      }
    };
    RC.models.fracturedWall = { pieces: () => new Map([['a', gone]]) };
    RC.models.interiorDamage.clear();
    RC.models.interiorDamage.struck(body);
    RC.models.interiorDamage.update();
    assert.strictEqual(mesh.geometry, whole, 'not all in the first frame');
    for (let i = 0; i < 6; i++) {
      clock += 100;
      RC.models.interiorDamage.update();
    }
    assert.strictEqual(mesh.geometry, left);
    assert.strictEqual(started, 1, 'carried on, not begun again');
  } finally {
    context.performance = realPerformance;
  }
});

test('a cut room keeps its lists on the graphics card and remakes only the broken part', function () {
  for (const file of ['js/world/building-registry.js', 'js/models/support-motion.js', 'js/building-damage.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  const carve = context.RC.buildingDamage.carve;
  const done = (job) => { let step; do { step = job.next(); } while (!step.done); return step.value; };
  /* a long wall in many faces, a hole at one end of it */
  const wall = new THREE.PlaneGeometry(10, 2, 100, 20);
  const cut = done(carve(wall, new THREE.Matrix4(), [[-4.53, -3.97, -0.33, 0.27, -1, 1]], true));
  const geo = cut.keep, edges = geo.edges;
  for (const name of Object.keys(wall.attributes)) assert.strictEqual(geo.attributes[name], wall.attributes[name]);
  assert.ok(edges.attributes.position.count < wall.attributes.position.count / 5, 'only what the hole touches');

  /* together they cover what a cut made all anew covers */
  const area = (g) => {
    const p = g.attributes.position, at = (n) => new THREE.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(n) : n);
    let sum = 0;
    for (let i = 0; i < (g.index ? g.index.count : p.count); i += 3) {
      sum += new THREE.Triangle(at(i), at(i + 1), at(i + 2)).getArea();
    }
    return sum;
  };
  const anew = done(carve(wall, new THREE.Matrix4(), [[-4.53, -3.97, -0.33, 0.27, -1, 1]]));
  assert.ok(Math.abs(area(geo) + area(edges) - area(anew.keep)) < 1e-4);
  assert.ok(Math.abs(area(anew.keep) - (20 - 0.56 * 0.6)) < 1e-4);
});

test('cutting and mending a room never throws its whole lists away', function () {
  const carve = context.RC.buildingDamage.carve;
  const body = new THREE.Group(), inside = new THREE.Group();
  body.name = 'home';
  body.userData = { floorY: 0.3 };
  new THREE.Scene().add(body, inside);
  const bare = new THREE.PlaneGeometry(2, 2, 20, 20);
  const mesh = new THREE.Mesh(bare);
  mesh.position.set(1.12, 0.54, 3.93);
  inside.add(new THREE.Group().add(mesh));
  inside.updateMatrixWorld(true);
  const face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
  const gone = { detached: true, face, row: 2, col: 3, damage: 1, lo: [1, 0.5, 3.86], hi: [1.25, 0.58, 4],
    center: mesh.position.clone(), size: new THREE.Vector3(0.25, 0.08, 0.14) };
  RC.models.interiorDamage.clear();
  RC.homes = { list: [{ shell: body, inside, upper: [] }] };
  RC.buildingDamage = { straight: (b, work) => work(), indoors: () => null, timber: () => false, unbent: (b, m) => m.geometry, carve };
  RC.models.fracturedWall = { pieces: () => new Map([['a', gone]]) };
  RC.models.interiorDamage.struck(body);
  for (let i = 0; i < 200; i++) RC.models.interiorDamage.update();

  assert.notStrictEqual(mesh.geometry, bare);
  assert.strictEqual(mesh.geometry.attributes.position, bare.attributes.position);
  assert.strictEqual(mesh.children.length, 1, 'the broken edges');
  const holed = mesh.geometry;
  let sent;
  holed.addEventListener('dispose', () => { sent = Object.keys(holed.attributes); });
  RC.models.interiorDamage.clear();
  assert.strictEqual(mesh.geometry, bare);
  assert.strictEqual(mesh.children.length, 0);
  assert.deepStrictEqual(sent, [], 'no shared list taken off the card');
  assert.strictEqual(holed.attributes.position, bare.attributes.position, 'still there for who was reading');
  assert.ok(bare.attributes.position);
});

function joined(parts) {
  const geo = new THREE.BufferGeometry(), at = [];
  for (const part of parts) at.push(...part.toNonIndexed().attributes.position.array);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  return geo;
}

/* a piece gone from the front wall of a family home: its rooms begin 0.2 m in */
function rammed(x0, x1, sheets, extra) {
  const carve = context.RC.buildingDamage && context.RC.buildingDamage.carve || (function () {
    for (const file of ['js/world/building-registry.js', 'js/models/support-motion.js', 'js/building-damage.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
    return context.RC.buildingDamage.carve;
  })();
  const body = new THREE.Group(), inside = new THREE.Group(), inner = new THREE.Group();
  body.name = 'home';
  body.userData = Object.assign({ floorY: 0.3, plan: { front: { x: 0, z: 4 } } }, extra);
  new THREE.Scene().add(body, inside);
  inside.userData.rooms = [{ x0: -3, x1: 3, z0: 0, z1: 3.8 }];
  inside.add(inner);
  const meshes = sheets.map(function (depth, n) {
    const papered = !n && extra && extra.papered;
    const mesh = new THREE.Mesh(papered ? joined(papered) : new THREE.PlaneGeometry(6, 2, 120, 40));
    mesh.position.set(0, papered ? 0 : 1.3, 4 - depth);
    inner.add(mesh);
    return mesh;
  });
  inside.updateMatrixWorld(true);
  const face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
  const gone = { detached: true, face, row: 2, col: 3, damage: 1, lo: [x0, 0.5, 3.86], hi: [x1, 0.9, 4],
    center: new THREE.Vector3((x0 + x1) / 2, 0.7, 3.93), size: new THREE.Vector3(x1 - x0, 0.4, 0.14) };
  const pieces = new Map([['a', gone]]);
  if (extra && extra.hurt) pieces.set('b', { face, row: 3, col: 4, damage: 0.8,
    lo: [2.7, 0.5, 3.86], hi: [3, 0.9, 4], center: new THREE.Vector3(2.85, 0.7, 3.93),
    size: new THREE.Vector3(0.3, 0.4, 0.14) });
  RC.models.interiorDamage.clear();
  RC.homes = { list: [{ shell: body, inside, upper: [] }] };
  RC.buildingDamage = { straight: (b, work) => work(), indoors: () => null, timber: () => false, unbent: (b, m) => m.geometry, carve };
  RC.models.fracturedWall = { pieces: () => pieces };
  RC.models.interiorDamage.struck(body);
  for (let i = 0; i < 400; i++) RC.models.interiorDamage.update();
  /* is there still something of the sheet at (x, y)? */
  const ray = new THREE.Raycaster();
  return { body, there: function (mesh, x, y) {
    ray.set(new THREE.Vector3(x, y, 5), new THREE.Vector3(0, 0, -1));
    return ray.intersectObject(meshes[mesh], true).length > 0;
  } };
}

test('curtains and radiators before a gone wall go with it, furniture out in the room stays', function () {
  /* wallpaper, a curtain 0.12 before it, a bed further in */
  const hit = rammed(1.5, 2.6, [0.2, 0.32, 0.5]);
  assert.strictEqual(hit.there(0, 2.01, 0.71), false, 'wallpaper');
  assert.strictEqual(hit.there(1, 2.01, 0.71), false, 'curtain');
  assert.strictEqual(hit.there(2, 2.01, 0.71), true, 'bed');
  assert.strictEqual(hit.there(0, 2.01, 1.21), true, 'wall above the strike');
});

test('the torn lining stays on the wall, and what hangs from it hangs close', function () {
  const hit = rammed(1.5, 2.6, [0.2]);
  const marks = hit.body.parent.children.find((o) => o.name === 'interior-damage');
  const p = marks.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    /* between the facade and a curl of paper before the plaster */
    if (p.getY(i) > 0.45) assert.ok(p.getZ(i) <= 4.001 && p.getZ(i) > 3.8 - 0.13, 'z ' + p.getZ(i));
  }
});

test("a shop's shelving before a gone wall no longer stops anybody", function () {
  const hit = rammed(1.5, 2.6, [0.2, 0.7], { premises: {} });
  assert.strictEqual(hit.there(1, 2.01, 0.71), false, 'shelf');
  const aisles = JSON.parse(JSON.stringify(RC.models.interiorDamage.cleared(hit.body)));
  assert.strictEqual(aisles.length, 1);
  assert.deepStrictEqual([aisles[0].x0, aisles[0].x1, aisles[0].z1], [1.5, 2.6, 3.8]);
});

test("the room's wall is asked where its windows are, without a single ray", function () {
  const proto = THREE.Raycaster.prototype, cast = proto.intersectObjects;
  let casts = 0;
  proto.intersectObjects = function () { casts++; return cast.apply(this, arguments); };
  /* a papered wall with a window from x 1.6 to 2.4, over y 1 to 1.6 */
  const pieces = [[0.3, 1.0, 0, 6], [1.0, 1.6, 0, 1.6], [1.0, 1.6, 2.4, 6], [1.6, 2.3, 0, 6]].map(function (r) {
    return new THREE.PlaneGeometry(r[3] - r[2], r[1] - r[0]).translate((r[2] + r[3]) / 2, (r[0] + r[1]) / 2, 0);
  });
  const hit = rammed(1.0, 1.6, [0.2], { papered: pieces });
  proto.intersectObjects = cast;
  assert.strictEqual(casts, 0, 'a ray a spot froze the game for seconds');
  const p = hit.body.parent.children.find((o) => o.name === 'interior-damage').geometry.attributes.position;
  let lining = 0;
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const z = Math.min(p.getZ(i), p.getZ(i + 1), p.getZ(i + 2));
    /* on the wall's face, not the cut end through it */
    if (z < 3.795 || z > 3.81) continue;
    lining++;
    assert.ok(!(x > 1.7 && x < 2.3 && y > 1.1 && y < 1.5), 'across the window at ' + x + ', ' + y);
  }
  assert.ok(lining > 0);
});

test('a long wall is lined over several frames', function () {
  const add = RC.models.breachLining.add;
  let steps = 0;
  RC.models.breachLining.add = function* (o) {
    for (const job = add(o); !job.next().done; steps++) {
      const from = performance.now();
      while (performance.now() - from < 1) {}
      yield;
    }
  };
  const hit = rammed(1.5, 2.6, [0.2]);
  RC.models.breachLining.add = add;
  assert.ok(steps > 8, 'in many steps: ' + steps);
  assert.ok(hit.body.parent.children.some((o) => o.name === 'interior-damage'), 'and finished');
});

test('with two houses hit, one wall is drawn a frame', function () {
  const add = RC.models.breachLining.add, face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
  let begun = 0;
  RC.models.breachLining.add = function* (o) {
    begun++;
    yield* add(o);
  };
  RC.models.interiorDamage.clear();
  const homes = [0, 1].map(function () {
    const body = new THREE.Group(), inside = new THREE.Group();
    body.name = 'home';
    body.userData = { floorY: 0.3 };
    new THREE.Scene().add(body, inside);
    inside.add(new THREE.Group());
    return { shell: body, inside, upper: [] };
  });
  RC.homes = { list: homes };
  RC.buildingDamage = { carve: RC.buildingDamage.carve, straight: (b, work) => work(), indoors: () => null, timber: () => false, unbent: (b, m) => m.geometry };
  RC.models.fracturedWall = { pieces: () => new Map([['a', { detached: true, face, row: 2, col: 3, damage: 1,
    lo: [1, 0.5, 3.86], hi: [2, 0.9, 4], center: new THREE.Vector3(1.5, 0.7, 3.93),
    size: new THREE.Vector3(1, 0.4, 0.14) }]]) };
  homes.forEach((home) => RC.models.interiorDamage.struck(home.shell));
  RC.models.interiorDamage.update();
  assert.strictEqual(begun, 1, 'the second waits for its turn');
  for (let i = 0; i < 400; i++) RC.models.interiorDamage.update();
  RC.models.breachLining.add = add;
  assert.strictEqual(begun, 2);
});

test('beside the front door the wall is cut too, the doorway itself is left', function () {
  const hit = rammed(-0.1, 1.1, [0.2]);
  assert.strictEqual(hit.there(0, 0.81, 0.71), false, 'wall beside the door');
  assert.strictEqual(hit.there(0, 0.21, 0.71), true, 'in the doorway');
});

test('timber cut edges keep paint and wood colours while masonry keeps its broken tint', function () {
  function colours(hit) {
    const marks = hit.body.parent.children.find(o => o.name === 'interior-damage');
    return marks.geometry.attributes.color;
  }
  function hasColour(hit, css) {
    const attribute = colours(hit), expected = new THREE.Color(css);
    for (let i = 0; i < attribute.count; i++) {
      if (Math.abs(attribute.getX(i) - expected.r) < 1e-6 && Math.abs(attribute.getY(i) - expected.g) < 1e-6 &&
          Math.abs(attribute.getZ(i) - expected.b) < 1e-6) return true;
    }
    return false;
  }
  function usesBrickRed(hit) {
    return ['#8a4632', '#9b5a41', '#7c3d2c'].some(css => hasColour(hit, css));
  }
  const timber = rammed(1.5, 2.6, [0.2], { wallFinish: 'lap', wallColour: '#e9e1cd', hurt: true });
  assert.strictEqual(usesBrickRed(timber), false, 'no generic brick-red slivers on a painted timber wall');
  assert.ok(hasColour(timber, '#e9e1cd'), 'the damaged boards keep their paint');
  assert.ok(usesBrickRed(rammed(1.5, 2.6, [0.2], { hurt: true })), 'the masonry control keeps its broken tint');
});

test('a body whose wall skin newly went is reported once, and asking drains the list', function () {
  const body = new THREE.Group(), inside = new THREE.Group();
  body.name = 'home';
  body.userData = { floorY: 0.3 };
  new THREE.Scene().add(body, inside);
  inside.add(new THREE.Group());
  const face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
  const piece = (col) => ({ detached: true, face, row: 2, col, damage: 1, lo: [1, 0.5, 3.86], hi: [1.25, 0.58, 4],
    center: new THREE.Vector3(1.12, 0.54, 3.93), size: new THREE.Vector3(0.25, 0.08, 0.14) });
  const pieces = new Map([['a', piece(3)]]);
  RC.models.interiorDamage.clear();
  RC.homes = { list: [{ shell: body, inside, upper: [] }] };
  RC.buildingDamage = {
    straight: (b, work) => work(), indoors: () => null, timber: () => false, unbent: (b, mesh) => mesh.geometry,
    carve: function* () { return null; }
  };
  RC.models.fracturedWall = { pieces: () => pieces };
  RC.models.interiorDamage.struck(body);
  RC.models.interiorDamage.update();
  /* the list is made inside the page's context: compare its parts, not it */
  let holed = RC.models.interiorDamage.newlyHoled();
  assert.strictEqual(holed.length, 1, 'reported when the skin goes');
  assert.strictEqual(holed[0], body);
  assert.strictEqual(RC.models.interiorDamage.newlyHoled().length, 0, 'asking drains the list');
  RC.models.interiorDamage.update();
  assert.strictEqual(RC.models.interiorDamage.newlyHoled().length, 0,
    'not reported again while nothing new goes');
  pieces.set('b', piece(4));
  RC.models.interiorDamage.update();
  holed = RC.models.interiorDamage.newlyHoled();
  assert.strictEqual(holed.length, 1, 'reported again when more skin goes');
  assert.strictEqual(holed[0], body);
});
