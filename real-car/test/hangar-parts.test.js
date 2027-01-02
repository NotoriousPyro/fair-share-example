/* The hangar's trusses: what a broken joint takes with it, and what stays. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const context = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  context.window = context.self = context;
  vm.createContext(context);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/house-structure', 'models/airfield-structure', 'models/hangar-parts', 'models/structural-parts',
    'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
    'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion',
    'structural-debris', 'building-damage'].forEach(name => {
    const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
      .replace('return { carve: carve,', 'return { frameOf: frameOf, carve: carve,');
    loadScript.run(source, context);
  });
  return context;
}

const around = m => [m.box[0], m.box[1], m.box[2], m.box[3], m.box[4], m.box[5]];
const gone = (s, prefix) => Array.from(s.members).filter(m => m.gone && m.id.startsWith(prefix)).map(m => m.id);

test('a broken joint drops the span it carried; the stubs by the posts and the other trusses stay', () => {
  const { RC } = game(), parts = RC.models.hangarParts, s = parts.register();
  const chord = s.byId['t2/top3'];
  const result = parts.strike(s, [-2.5, -2.4, 18.9, 19, -0.01, 0.01], 250000);
  assert.ok(chord.gone && result.broke.includes(chord));
  assert.deepStrictEqual(gone(s, 't2/top'), ['t2/top2', 't2/top3', 't2/top4', 't2/top5']);
  assert.ok(!gone(s, 't1/').length && !gone(s, 't3/').length && !gone(s, 'post').length);
  assert.deepStrictEqual(gone(s, 'roof'), [1, 2].flatMap(b => [2, 3, 4, 5].map(k => 'roof' + b + '/' + k)));
  assert.ok(parts.cuts(result.broke.concat(result.fell)).length >= 8, 'the sheets over it leave holes in the roof');
});

test('without one post a truss holds out only from the other, and only its own bay loses sheets', () => {
  const { RC } = game(), parts = RC.models.hangarParts, s = parts.register();
  parts.strike(s, around(s.byId['post0/0']).map((v, i) => i === 3 ? 1 : v), 500000);
  assert.deepStrictEqual(gone(s, 'post'), ['post0/0']);
  assert.deepStrictEqual(gone(s, 't0/top'), [0, 1, 2, 3, 4, 5].map(k => 't0/top' + k));
  assert.deepStrictEqual(gone(s, 'roof'), [0, 1, 2, 3, 4, 5].map(k => 'roof0/' + k));
});

/* the game with the real hangar standing in it */
function standing() {
  const g = game(), { THREE, RC } = g;
  /* a canvas that takes any drawing */
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  g.document = { createElement: () => ({ getContext: () => ink }) };
  RC.models.brokenPane = { create: () => Object.assign(new THREE.Group(), { userData: { hit: () => 0, dispose() {} } }) };
  RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };
  RC.buildingRestoration = { touch() {}, clear() {}, update() {} };
  const body = RC.models.buildings.airportHangar(), scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  return { g, body };
}

test('a blast high on the roof of the real hangar opens it there, and repair closes it', () => {
  const { g, body } = standing(), { THREE, RC } = g;
  const frame = body.children.find(o => o.name === 'hangar-frame');
  const whole = frame.geometry.attributes.position.count;
  RC.buildingDamage.blast(new THREE.Vector3(0, 19.5, 0.5), 6, 600000);
  for (let i = 0; i < 240; i++) RC.buildingDamage.update(1 / 30);
  const f = RC.buildingDamage.frameOf(body);
  assert.ok(f.structure.byId['t2/top3'].gone, 'the truss under it has fallen');
  assert.ok(f.walls.every(w => !w.broken), 'the walls stand');
  assert.ok(f.saved.some(s => s.was.parameters && s.was.parameters.openEnded), 'the barrel is cut open over it');
  const heights = Array.from(f.pieces, p => p.position.y);
  assert.ok(heights.length && heights.every(y => y >= 0 && y < 2), 'the fallen steel lies on the floor: ' + heights);
  assert.ok(RC.buildingDamage.restore(body));
  assert.strictEqual(frame.geometry.attributes.position.count, whole);
});

test('one blast at the front of the real hangar costs the panels it hits and no more', () => {
  const { g, body } = standing(), { THREE, RC } = g;
  RC.buildingDamage.blast(new THREE.Vector3(8, 1.5, 10.5), 6, 600000);
  for (let i = 0; i < 900; i++) RC.buildingDamage.update(1 / 30);
  const f = RC.buildingDamage.frameOf(body);
  const broken = f.walls.filter(w => w.broken);
  assert.ok(broken.length && broken.every(w => w.side === 'z1'), 'only the front is holed');
  assert.ok(f.bays.every(b => b.top === f.storeys), 'the whole roof stays on its side walls');
});

test('blasts that take away both ends of a span bring it down, and the rest stands', () => {
  const { g, body } = standing(), { THREE, RC } = g;
  const f = RC.buildingDamage.frameOf(body);
  for (const x of [13.5, 13.5, 13.5, -13.5, -13.5, -13.5]) {
    RC.buildingDamage.blast(new THREE.Vector3(x, 1.5, 6.75), 3, 600000);
  }
  for (let i = 0; i < 90; i++) RC.buildingDamage.update(1 / 30);
  const down = f.bays.filter(b => b.top < f.storeys).map(b => b.j);
  assert.ok(down.includes(3), 'the span whose ends are gone has fallen');
  assert.ok(f.bays.filter(b => b.j < 2).every(b => b.top === f.storeys), 'the spans clear of it stand');
});

/* the live hangar: airport-rooms.js premises applied, as the world has them —
   real front segments round the mouth, sliding door leaves, furnished inside */
function standingLive() {
  const g = game(), { THREE, RC } = g;
  /* the furnished room makes a frame's cutting work large: the clock runs, as in
     the game, so each update spends its slice and the work finishes across frames */
  g.performance = { now: () => Date.now() };
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  g.document = { createElement: () => ({ getContext: () => ink }) };
  ['shop-access', 'building-access', 'models/airport-rooms'].forEach(name => {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), g, { filename: name });
  });
  RC.models.brokenPane = { create: () => Object.assign(new THREE.Group(), { userData: { hit: () => 0, dispose() {} } }) };
  RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };
  RC.buildingRestoration = { touch() {}, clear() {}, update() {} };
  RC.homes = { add() {}, list: [] };
  const body = RC.models.buildings.airportHangar(), scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  RC.buildingAccess.register('buildings.airportHangar', body);
  const room = body.userData.premises.build();
  body.levels[0].object.add(room);
  RC.homes.list.push({ shell: body, inside: room, job: null, upper: [] });
  return { g, body, scene };
}

/* the first thing a ray from the street hits, in the hangar's frame */
function firstHitZ(THREE, body, x) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 1.5, 14), new THREE.Vector3(0, 0, -1), 0, 40);
  body.updateWorldMatrix(true, true);
  const hits = ray.intersectObject(body, true).filter(h => h.object.visible !== false);
  return hits.length ? hits[0].point.z : null;
}

test('a front hit opens a hole you can see through, debris and all, and repair closes it', () => {
  const { g, body, scene } = standingLive(), { THREE, RC } = g;
  const lanes = [-11, -9, -5, -1, 1, 3, 5, 7, 9, 11];
  lanes.forEach(x => assert.ok(firstHitZ(THREE, body, x) > 8.5, 'before: the front stops the ray at x=' + x));

  /* one front hit, the local panel impact that leaves the roof standing */
  RC.buildingDamage.blast(new THREE.Vector3(8, 1.5, 10.5), 6, 600000);
  for (let i = 0; i < 900; i++) RC.buildingDamage.update(1 / 30);

  const openings = RC.buildingDamage.openings(body);
  assert.strictEqual(openings.holes.length, 2, 'the model marks two ground panels broken');
  assert.ok(openings.whole, 'the roof still stands on its side walls');
  /* the standing walls are what stops the car now, the broken panels no longer */
  const print = RC.buildingDamage.footprint(body);
  assert.strictEqual(print.filter(b => b.z > 8).length, 3, 'only the three standing front panels stop the car');

  /* the hole is seen: rays pass the front plane where the panels broke,
     and still stop where the cladding stands */
  [[3, true], [5, true], [7, true], [9, true], [11, true],
   [-11, false], [-9, false], [-5, false], [-1, false], [1, false]].forEach(([x, through]) => {
    const z = firstHitZ(THREE, body, x);
    if (through) assert.ok(z === null || z < 8.5, 'through the hole at x=' + x + ' (first hit z=' + z + ')');
    else assert.ok(z > 8.5, 'still solid at x=' + x + ' (first hit z=' + z + ')');
  });

  /* the sections cut out came away as debris */
  assert.ok(scene.children.length > 1, 'the detached cladding lies in the open: ' + scene.children.length);
  const up = scene.children.filter(c => c.name === 'cladding')
    .map(c => +new THREE.Box3().setFromObject(c).min.y.toFixed(1));
  assert.ok(up.length && up.every(y => y < 1.5), 'and none of it hangs in the air: ' + up);

  /* repair closes it and clears the debris */
  assert.ok(RC.buildingDamage.restore(body));
  for (let i = 0; i < 60; i++) RC.buildingDamage.update(1 / 30);
  lanes.forEach(x => assert.ok(firstHitZ(THREE, body, x) > 8.5, 'restored: the front stops the ray at x=' + x));
  assert.strictEqual(scene.children.length, 1, 'no debris left after repair');
});

/* every other building has a roof over porches and gables within a panel's
   height: cut out whole, those pieces hung in the air */
test('a broken wall of a building that is no clear span sheds no cut-out cladding', () => {
  const g = game(), { THREE, RC } = g;
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  g.document = { createElement: () => ({ getContext: () => ink }) };
  g.performance = { now: () => Date.now() };
  RC.models.brokenPane = { create: () => Object.assign(new THREE.Group(), { userData: { hit: () => 0, dispose() {} } }) };
  RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };
  RC.buildingRestoration = { touch() {}, clear() {}, update() {} };
  RC.homes = { add() {}, list: [] };
  const body = RC.models.buildings.house(), scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const size = body.userData.size;
  let f = null;
  for (let j = 50000; j < 600000 && !(f && f.walls.some(w => w.broken && !w.level)); j += 25000) {
    RC.buildingDamage.blast(new THREE.Vector3(0, 1.2, size.z / 2 + 1.2), 3.5, j);
    f = RC.buildingDamage.frameOf(body);
  }
  assert.ok(f.walls.some(w => w.broken && !w.level) && f.bays.every(b => !b.fallen), 'a wall is through, the roof stands');
  for (let i = 0; i < 300; i++) RC.buildingDamage.update(1 / 30);
  assert.strictEqual(scene.children.filter(c => c.name === 'cladding').length, 0);
});
