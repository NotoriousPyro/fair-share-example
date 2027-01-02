/* node --test real-car/test/ — a falling wall comes down in pieces. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

test('the cut wall breaks into pieces from where it was, windows stay holes, a restart clears them', () => {
  const RC = { core: { scene: new THREE.Scene() }, car: { state: { pos: new THREE.Vector3() } } };
  const window = { RC };
  ['rubble-support', 'wall-courses', 'fractured-wall'].forEach(name => vm.runInNewContext(
    fs.readFileSync(__dirname + '/../js/models/' + name + '.js', 'utf8'),
    { window, RC, THREE, performance }));
  const wall = RC.models.fracturedWall;
  const body = new THREE.Group();
  body.userData.size = { x: 8, z: 6 };
  /* the front above the ground floor, as two piers with a window between */
  const group = new THREE.Group(), paint = new THREE.MeshStandardMaterial();
  const piers = [-3, 3].map(x => {
    const geo = new THREE.PlaneGeometry(2, 3).translate(x, 3.5, 3);
    const mesh = new THREE.Mesh(geo, paint);
    group.add(mesh);
    return mesh;
  });
  const release = wall.cut(body, group, 2, false);
  /* what falls is made ready while the building still stands */
  assert.strictEqual(RC.core.scene.children.reduce((sum, o) => sum + (o.count || 0), 0), 0,
    'no piece shows before it is let go');
  const made = release();
  assert.ok(made > 50 && made <= 700);
  assert.ok(piers.every(m => m.geometry.index.count === 0), 'the sheet is gone');
  const batch = RC.core.scene.children[0], m = new THREE.Matrix4(), at = new THREE.Vector3();
  for (let i = 0; i < batch.count; i++) {
    batch.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    assert.ok(Math.abs(at.x) > 1.99 && at.y >= 2 && at.y <= 5 && Math.abs(at.z - 3) < 0.2);
  }
  wall.update(3);
  wall.update(3);
  batch.getMatrixAt(0, m);
  assert.ok(at.setFromMatrixPosition(m).y < 1, 'they have fallen');
  wall.clear();
  assert.strictEqual(RC.core.scene.children.length, 0);
});

test('pieces of a boarded house are long boards in the colour its picture shows', () => {
  const RC = { core: { scene: new THREE.Scene() }, car: { state: { pos: new THREE.Vector3() } } };
  const green = new Uint8ClampedArray(16 * 16 * 4).map((v, i) => [120, 160, 110, 255][i % 4]);
  const document = { createElement: () => ({ getContext: () => ({
    drawImage() {}, getImageData: () => ({ data: green }) }) }) };
  ['rubble-support', 'wall-courses', 'fractured-wall'].forEach(name => vm.runInNewContext(
    fs.readFileSync(__dirname + '/../js/models/' + name + '.js', 'utf8'),
    { window: { RC }, RC, THREE, performance, document }));
  const body = new THREE.Group();
  body.userData = { size: { x: 8, z: 6 }, wallFinish: 'lap' };
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(8, 3).translate(0, 3.5, 3),
    new THREE.MeshStandardMaterial({ map: new THREE.Texture({}) })));
  RC.models.fracturedWall.cut(body, group, 2, false)();
  const batch = RC.core.scene.children[0], colour = new THREE.Color(), m = new THREE.Matrix4();
  for (let i = 0; i < batch.count; i++) {
    batch.getColorAt(i, colour);
    assert.ok(colour.g > colour.r && colour.g > colour.b && colour.g < 0.4, 'green, not white or brick');
    batch.getMatrixAt(i, m);
    assert.ok(new THREE.Vector3().setFromMatrixScale(m).x > 0.6, 'a board, not a brick');
  }
});

test('loose wall pieces use oriented support, discard cut slivers and wake on a later blow', () => {
  const RC = { core: { scene: new THREE.Scene() }, car: { state: { pos: new THREE.Vector3(100, 0, 100) }, groundHeight: () => 0 },
    buildingDamage: { wallChanged() {} } };
  const context = { window: { RC }, RC, THREE, performance };
  vm.createContext(context);
  ['rubble-support', 'wall-courses', 'fractured-wall'].forEach(name => loadScript.run(
    fs.readFileSync(__dirname + '/../js/models/' + name + '.js', 'utf8'), context));
  const wall = RC.models.fracturedWall, body = new THREE.Group();
  body.name = 'home';
  body.userData = { size: { x: 8, z: 6, height: 3 }, floorY: 0,
    plan: { outline: [[-4, 3], [4, 3], [4, -3], [-4, -3]] } };
  const front = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.63, 16, 4).translate(0, 0.815, 3),
    new THREE.MeshStandardMaterial({ color: 0xaaaaaa }));
  body.add(front);
  RC.core.scene.add(body);
  wall.register(body, false);
  wall.punch(body, { x0: -4, x1: 4, z0: 2.8, z1: 3.2 }, { x: 0, z: -1 }, 10);
  const pieces = Array.from(wall.pieces(body).values()), batch = RC.core.scene.children[1];
  const discarded = pieces.filter(p => p.discarded), exposed = pieces.filter(p => !p.discarded);
  assert.ok(discarded.length > 0, 'the shortened top course leaves real cut-off slivers');
  assert.ok(exposed.length > 0, 'ordinary bricks remain');
  assert.ok(discarded.every(p => p.removed && p.slot === undefined), 'a sliver never gets a stale instance slot');
  assert.strictEqual(batch.count, exposed.length, 'only real fragments are drawn');

  for (let frame = 0; frame < 600; frame++) wall.update(1 / 60);
  const sleeping = exposed.filter(p => p.sleeping);
  assert.ok(sleeping.length > 0, 'stable fragments sleep on the floor or supported rubble');
  const p = sleeping[0];
  wall.strike(body, { x: p.position.x, z: p.position.z, nx: 0, nz: 1 }, 12, false);
  assert.strictEqual(p.sleeping, false, 'a later blow wakes a displaced fragment');
  assert.ok(p.velocity.length() > 0 && p.spin.length() > 0);
  wall.clear();
});

test('a storey falling while the wall is still being prepared does not crash', () => {
  /* the clock lets the preparation take only a few steps before the
     storey falls */
  let calls = 0;
  const clock = { now: () => (++calls > 8 ? 10000 : 0) };
  const RC = { core: { scene: new THREE.Scene() },
    car: { state: { pos: new THREE.Vector3(0, 0, 0) }, groundHeight: () => 0 },
    buildingDamage: { wallChanged() {} } };
  const context = { window: { RC }, RC, THREE, performance: clock };
  vm.createContext(context);
  ['rubble-support', 'wall-courses', 'fractured-wall'].forEach(name => loadScript.run(
    fs.readFileSync(__dirname + '/../js/models/' + name + '.js', 'utf8'), context));
  const wall = RC.models.fracturedWall, body = new THREE.Group();
  body.name = 'home';
  body.userData = { size: { x: 8, z: 6, height: 6 }, floorY: 0,
    plan: { outline: [[-4, 3], [4, 3], [4, -3], [-4, -3]] } };
  /* a dense mesh: many triangles, so a few generator steps cannot finish */
  const front = new THREE.Mesh(new THREE.PlaneGeometry(8, 6, 32, 32).translate(0, 3, 3),
    new THREE.MeshStandardMaterial({ color: 0xaaaaaa }));
  body.add(front);
  RC.core.scene.add(body);
  wall.register(body, false);
  /* one update: advance() runs a few generator steps, then the clock jumps */
  wall.update(1 / 60);
  wall.collapse(body, () => true);
  const pieces = Array.from(wall.pieces(body).values());
  assert.ok(pieces.length > 0);
  /* a piece without its stretch of the drawn wall would fall while the
     flat wall stayed */
  assert.deepStrictEqual(pieces.filter(p => !p.removed || !p.spans.length).map(p => p.id), []);
  wall.clear();
});

test('jointing a wall the car comes up to takes its time from the frame budget', () => {
  const asked = [];
  const RC = { core: { scene: new THREE.Scene() },
    car: { state: { pos: new THREE.Vector3() } },
    buildingDamage: { wallChanged() {} },
    frameBudget: { run(most) { asked.push(most); } } };
  const window = { RC };
  ['rubble-support', 'wall-courses', 'fractured-wall'].forEach(name => vm.runInNewContext(
    fs.readFileSync(__dirname + '/../js/models/' + name + '.js', 'utf8'),
    { window, RC, THREE, performance }));
  const body = new THREE.Group();
  body.userData.size = { x: 8, z: 6, height: 6 };
  body.add(new THREE.Mesh(new THREE.PlaneGeometry(8, 6, 8, 8).translate(0, 3, 3),
    new THREE.MeshStandardMaterial()));
  RC.core.scene.add(body);
  RC.models.fracturedWall.register(body, false);
  RC.models.fracturedWall.update(1 / 60);
  assert.deepStrictEqual(asked, [2]);
  RC.models.fracturedWall.clear();
});

test('a long frame step still falls bricks the right distance', () => {
  const RC = { core: { scene: new THREE.Scene() },
    car: { state: { pos: new THREE.Vector3() } },
    buildingDamage: { wallChanged() {} } };
  const window = { RC };
  ['rubble-support', 'wall-courses', 'fractured-wall'].forEach(name => vm.runInNewContext(
    fs.readFileSync(__dirname + '/../js/models/' + name + '.js', 'utf8'),
    { window, RC, THREE, performance }));
  const wall = RC.models.fracturedWall, body = new THREE.Group();
  body.userData.size = { x: 8, z: 6, height: 6 };
  body.add(new THREE.Mesh(new THREE.PlaneGeometry(8, 6, 8, 8).translate(0, 3, 3),
    new THREE.MeshStandardMaterial()));
  RC.core.scene.add(body);
  wall.register(body, false);
  wall.punch(body, { x0: -4, x1: 4, z0: 2.8, z1: 3.2 }, { x: 0, z: -1 }, 10);
  const moving = Array.from(wall.pieces(body).values()).filter(p => p.detached && !p.removed);
  assert.ok(moving.length > 0, 'pieces are moving');
  const before = moving.map(p => p.position.y);
  /* one long step, as a slow machine's elapsed time gives */
  wall.update(0.25);
  /* the pieces that started fell, and none tunneled through the floor */
  let fell = 0;
  moving.forEach((p, i) => {
    if (p.position.y < before[i]) fell++;
    assert.ok(p.position.y > -0.5, 'piece did not tunnel through the floor');
  });
  assert.ok(fell > 0, 'some pieces fell in the long step');
  wall.clear();
});

test('where physics is reduced neighbours go as one, and every piece still falls and lands', () => {
  let reduced = true;
  const RC = { core: { scene: new THREE.Scene() }, car: { state: { pos: new THREE.Vector3() } },
    physicsDetail: { reduced: () => reduced } };
  const window = { RC };
  ['rubble-support', 'wall-courses', 'fractured-wall'].forEach(name => vm.runInNewContext(
    fs.readFileSync(__dirname + '/../js/models/' + name + '.js', 'utf8'),
    { window, RC, THREE, performance }));
  const rubble = RC.models.rubbleSupport, support = rubble.support;
  let asked = new Set();
  rubble.support = (wall, p) => { asked.add(p); return support(wall, p); };
  const wall = RC.models.fracturedWall, body = new THREE.Group();
  body.userData.size = { x: 8, z: 6 };
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(8, 3).translate(0, 3.5, 3), new THREE.MeshStandardMaterial()));
  const made = wall.cut(body, group, 2, false)();
  for (let i = 0; i < 10; i++) wall.update(0.05);
  assert.ok(asked.size < made / 3, asked.size + ' of ' + made + ' simulated');
  reduced = false;                     /* a change of setting leaves the fall as it is */
  for (let i = 0; i < 160; i++) wall.update(0.05);
  const batch = RC.core.scene.children[0], m = new THREE.Matrix4(), at = new THREE.Vector3();
  for (let i = 0; i < batch.count; i++) {
    batch.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    assert.ok(at.y > 0 && at.y < 1.5, 'a piece at ' + at.y.toFixed(2) + ' m');
  }
});
