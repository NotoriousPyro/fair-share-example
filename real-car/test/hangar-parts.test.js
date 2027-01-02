/* The hangar's trusses: what a broken joint takes with it, and what stays. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function game() {
  const context = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  context.window = context.self = context;
  vm.createContext(context);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/house-structure', 'models/airfield-structure', 'models/hangar-parts', 'models/structural-parts',
    'models/rubble-support', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
    'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion',
    'structural-debris', 'building-damage'].forEach(name => {
    const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
      .replace('return { carve: carve,', 'return { frameOf: frameOf, carve: carve,');
    vm.runInContext(source, context);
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
