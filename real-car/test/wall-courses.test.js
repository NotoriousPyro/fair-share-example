/* node --test real-car/test/wall-courses.test.js — upper boards and brick
 * courses break at the storey and span that was hit, inside and out. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(files) {
  const context = { console, performance };
  context.window = context.self = context;
  vm.createContext(context);
  files.forEach(file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context,
    { filename: file }));
  return context;
}

const COURSES = ['js/vendor/three.min.js', 'js/models/wall-courses.js'];

test('one material choice covers finishes, construction and home variants', () => {
  const { RC } = load(COURSES), timber = RC.models.wallCourses.timber;
  const body = (name, data) => ({ name, userData: data || {} });
  assert.strictEqual(timber(body('house', { wallFinish: 'lap' })), true);
  assert.strictEqual(timber(body('house', { wallFinish: 'batten' })), true);
  assert.strictEqual(timber(body('house', { wallFinish: 'brick' })), false);
  assert.strictEqual(timber(body('home', { construction: { walls: 'timber' } })), true);
  assert.strictEqual(timber(body('home', { construction: { walls: 'masonry' } })), false);
  assert.strictEqual(timber(body('home', { kind: 'cottage' })), true);
  assert.strictEqual(timber(body('home', { kind: 'bungalow' })), true);
  assert.strictEqual(timber(body('home', { kind: 'farmhouse' })), true);
  assert.strictEqual(timber(body('home', { kind: 'ranch' })), false);
  assert.strictEqual(timber(body('barn', {})), true);
  assert.strictEqual(timber(body('outbuilding', {})), true);
  assert.strictEqual(timber(body('custom', {}), true), true);
});

test('building damage exposes that same material choice', () => {
  const { RC } = load(COURSES.concat(['js/world/building-registry.js',
    'js/models/support-motion.js', 'js/building-damage.js']));
  const body = (name, data) => ({ name, userData: data });
  assert.strictEqual(RC.buildingDamage.timber(body('house', { wallFinish: 'lap' })), true);
  assert.strictEqual(RC.buildingDamage.timber(body('house', { wallFinish: 'batten' })), true);
  assert.strictEqual(RC.buildingDamage.timber(body('house', { wallFinish: 'brick' })), false);
  assert.strictEqual(RC.buildingDamage.timber(body('home', { kind: 'cottage' })), true);
  assert.strictEqual(RC.buildingDamage.timber(body('home', { kind: 'ranch' })), false);
});

test('course bonds restart at each storey without reusing piece rows', () => {
  const { RC } = load(COURSES), wall = { timber: false,
    body: { name: 'house', userData: { size: { height: 6 }, wallFinish: 'brick' } } };
  const rows = RC.models.wallCourses.courses(8, wall, true);
  assert.ok(rows.length > 32, 'the upper storey has courses too');
  assert.strictEqual(rows[32].row, 32, 'piece rows stay globally ordered');
  assert.strictEqual(rows[32].storey, 1);
  assert.strictEqual(rows[32].course, 0, 'the bond starts again upstairs');
  assert.ok(Math.abs(rows[32].y - 3.14) < 1e-6);
  assert.strictEqual(rows[32].thru, rows[0].thru);
  assert.strictEqual(rows[33].thru, rows[1].thru);
  assert.ok(rows.some(row => row.y > 4));
  assert.ok(rows[rows.length - 1].top <= 6 + 1e-6);
});

function fracture(finish) {
  const context = load(['js/vendor/three.min.js', 'js/models/rubble-support.js',
    'js/models/wall-courses.js', 'js/models/fractured-wall.js', 'js/models/breach-lining.js',
    'js/models/interior-damage.js']);
  const { RC, THREE } = context, scene = new THREE.Scene(), cuts = [];
  RC.core = { scene };
  RC.car = { state: { pos: new THREE.Vector3(100, 0, 100) }, groundHeight: () => 0 };
  RC.models.interiors = { night: { value: 0 } };
  RC.buildingDamage = {
    wallChanged() {}, straight(body, work) { work(); }, indoors: () => null,
    unbent: (body, mesh) => mesh.geometry,
    carve: function* (geo, matrix, boxes) { cuts.push(boxes.map(box => Array.from(box))); return null; }
  };
  const body = new THREE.Group(), material = new THREE.MeshStandardMaterial({ color: 0xe9e1cd });
  body.name = 'house';
  body.userData = { size: { x: 8, z: 6, height: 6 }, floorY: 0.28,
    wallFinish: finish, wallColour: '#e9e1cd' };
  scene.add(body);
  function panel(x0, x1, y0, y1, z) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0)
      .translate((x0 + x1) / 2, (y0 + y1) / 2, z === undefined ? 3 : z), material);
    body.add(mesh);
    return mesh;
  }
  const split = 3.14;
  panel(-4, 4, 0, split);
  panel(-4, -1, split, 6); panel(1, 4, split, 6);
  panel(-1, 1, split, 4); panel(-1, 1, 5.1, 6);
  const bay = panel(-1, 1, 4, 5.1, 3.25), bayGeometry = bay.geometry;
  const inside = new THREE.Group(), ground = new THREE.Group(), upper = new THREE.Group();
  ground.add(new THREE.Mesh(new THREE.PlaneGeometry(8, 3), material));
  upper.add(new THREE.Mesh(new THREE.PlaneGeometry(8, 3).translate(0, split, 0), material));
  inside.add(ground);
  scene.add(inside, upper);
  RC.homes = { list: [{ shell: body, inside, upper: [upper] }] };
  RC.models.breachLining = { add: function* () { return null; } };
  return { RC, THREE, body, bay, bayGeometry, cuts, split, wall: RC.models.fracturedWall };
}

test('a strike above the bay breaks only upper boards and cuts the room at that height', () => {
  const { RC, body, bay, bayGeometry, cuts, split, wall } = fracture('lap');
  const touched = wall.strike(body, { x: 0, y: 5.55, z: 3, nx: 0, nz: 1 }, 30, false);
  assert.ok(touched > 0, 'the upper cladding takes the blow');
  const pieces = Array.from(wall.pieces(body).values());
  assert.ok(pieces.some(p => p.center.y > split && p.storey === 1), 'storey-local upper pieces exist');
  const fallen = pieces.filter(p => p.detached || p.removed);
  assert.ok(fallen.length > 0);
  assert.ok(fallen.every(p => p.center.y > split), 'the lower wall still stands');
  assert.ok(fallen.some(p => p.size.x > 0.6), 'lap finish breaks as boards, not bricks');
  assert.ok(pieces.filter(p => p.center.y > split && Math.abs(p.center.x) > 2.5)
    .every(p => !p.detached && !p.removed && p.damage === 0), 'far spans are untouched');
  assert.ok(pieces.every(p => !(Math.abs(p.center.x) < 0.75 && p.center.y > 4.05 && p.center.y < 5.05)),
    'no course is invented across the window');
  assert.strictEqual(bay.geometry, bayGeometry, 'the projecting bay keeps its own geometry');
  assert.ok(pieces.every(p => p.center.z <= 3.1), 'off-plane bay parts are not reclassified');
  for (let i = 0; i < 30; i++) RC.models.interiorDamage.update();
  const boxes = cuts.flat();
  assert.ok(boxes.length > 0, 'the upper room is cut');
  assert.ok(boxes.every(box => box[2] >= split - 1e-6), 'no interior hole is cut on the ground floor');
});

test('the same upper opening is cut in the close and far levels', () => {
  const { RC, THREE, body, wall } = fracture('lap');
  const lod = new THREE.LOD(), far = body.clone(true);
  lod.name = 'house';
  lod.userData = body.userData;
  lod.addLevel(body, 0);
  lod.addLevel(far, 100);
  RC.core.scene.add(lod);
  RC.homes.list[0].shell = lod;
  assert.ok(wall.strike(lod, { x: 0, y: 5.55, z: 3, nx: 0, nz: 1 }, 30, false) > 0);
  const fallen = Array.from(wall.pieces(lod).values()).filter(p => p.detached || p.removed);
  function cutIn(root, piece) {
    let cut = false;
    root.traverse(mesh => {
      if (mesh.isMesh && piece.spans.some(span => span.geo === mesh.geometry)) cut = true;
    });
    return cut;
  }
  const close = fallen.filter(piece => cutIn(body, piece));
  assert.ok(close.length > 0, 'the close level loses the struck boards');
  assert.ok(close.every(piece => cutIn(far, piece)), 'the far level loses the same boards, not a second set');
});

test('a vehicle punch keeps its original ground-only reach', () => {
  const { body, wall } = fracture('brick');
  const count = wall.punch(body, { x0: -4, x1: 4, z0: 2.8, z1: 3.2 }, { x: 0, z: -1 }, 10);
  assert.ok(count > 0);
  const pieces = Array.from(wall.pieces(body).values());
  assert.ok(pieces.some(p => p.center.y > 3), 'the fixture has upper courses');
  const affected = pieces.filter(p => p.face.rows[p.row].y >= 1.65 && (p.detached || p.removed || p.damage !== 0));
  assert.deepStrictEqual(affected.map(p => ({ y: p.center.y, row: p.row, damage: p.damage,
    detached: !!p.detached, removed: !!p.removed, discarded: !!p.discarded })), [],
  'the car does not tear off the upper storey');
});

test('a blow that can wait is jointed over frames, then lands once', () => {
  const { RC, body, wall } = fracture('lap');
  const hit = { x: 0, y: 5.55, z: 3, nx: 0, nz: 1 };
  const broken = () => Array.from(wall.pieces(body).values()).filter(p => p.detached || p.removed).length;
  let waits = 0;
  /* a frame with no time to spare takes one step of the work */
  RC.frameBudget = { run: (most, work) => work(0) };
  wall.strikeSoon(body, hit, 30, false);
  assert.strictEqual(broken(), 0, 'nothing is built in the frame of the blow');
  while (!broken() && waits < 1000) { wall.update(0.016); waits++; }
  assert.ok(waits > 1 && waits < 1000, 'spread over frames: ' + waits);
  const now = fracture('lap');
  now.wall.strike(now.body, hit, 30, false);
  assert.strictEqual(broken(), Array.from(now.wall.pieces(now.body).values())
    .filter(p => p.detached || p.removed).length, 'the same pieces as an immediate blow');
});
