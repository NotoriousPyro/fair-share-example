/* node --test real-car/test/canopy-parts.test.js — the canopies of the civic
 * buildings (the station's platform, the hospital's emergency entrance) are
 * one structure each, run by one engine off the frame civic-structure.js
 * registers. clinic-rooms.js open() turns the station (its levels sit in an
 * inner group turned -PI/2), so its frame and drawn pieces are both read in
 * that turned frame, as the game has them; the hospital is not turned. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 }, document: { createElement: () => ({ getContext: () => ink }) } };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript(context, path.join(__dirname, '..', file));
  ['js/vendor/three.min.js', 'js/models/wall-courses.js', 'js/models/buildings.js', 'js/models/residential-detail.js', 'js/models/airport.js',
    'js/models/nature.js', 'js/models/civic-detail.js', 'js/models/civic-structure.js',
    'js/models/building-parts.js', 'js/models/landmark-damage.js', 'js/models/canopy-parts.js',
    'js/models/clinic-rooms.js', 'js/models/station-rooms.js',
    'js/models/exposed-room.js', 'js/models/roof-debris.js',
    'js/world/building-registry.js', 'js/models/support-motion.js', 'js/building-damage.js'].forEach(load);
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.models.fracturedWall = { pieces: () => null, strike() {}, collapse() {}, cut: () => () => 0, clear() {}, update() {},
    register() {} };
  RC.models.brokenPane = { create(pane) {
    const mesh = new THREE.Group();
    mesh.userData = { pane, hit: () => 1, dispose() {} };
    return mesh;
  } };
  return { RC, scene, THREE };
}

function rig(t) {
  const body = t.RC.models.buildings.station();
  t.scene.add(body);
  t.RC.rotorStrike = t.RC.structuralParts = t.RC.models.interiorDamage = { update() {}, clear() {}, blast() {} };
  t.RC.models.fracturedWall.restore = () => {};
  t.RC.buildingRestoration = { touch() {}, update() {} };
  body.updateMatrixWorld(true);
  return body;
}

/* arrays out of the vm realm fail deepStrictEqual on their prototype */
function eq(actual, expected) {
  assert.strictEqual(JSON.stringify(actual), JSON.stringify(expected));
}

test('the frame and the parts graph are the canopy that is drawn', () => {
  const t = town(), body = rig(t), BP = t.RC.buildingParts, THREE = t.THREE;
  const frame = body.userData.structure.canopy;
  assert.strictEqual(frame.columns.length, 3);
  assert.strictEqual(frame.roof.length, 2);
  const drawn = new Set();
  body.traverse(o => { if (o.userData.canopyPart) drawn.add(o.userData.canopyPart); });
  ['column0', 'column1', 'column2', 'roof0', 'roof1'].forEach(name => {
    assert.ok(drawn.has(name), name + ' is drawn as its own piece');
  });

  const graph = BP.canopy(body);
  const cols = graph.parts.filter(p => p.kind === 'post');
  const spans = graph.parts.filter(p => p.kind === 'floor');
  assert.strictEqual(cols.length, 3);
  assert.strictEqual(spans.length, 2);
  assert.ok(cols.every(p => p.anchored), 'the columns are anchored to the ground');
  assert.ok(spans.every(p => !p.anchored), 'the spans stand on their columns');
  eq(spans[0].links.slice().sort(), ['column0', 'column1']);
  eq(spans[1].links.slice().sort(), ['column1', 'column2']);
  /* local hit volumes: the boxes of the drawn pieces, in the turned frame */
  eq(cols[0].shape, [7.65, 8.35, 0.3, 4.5, 18.15, 18.85]);
  eq(spans[0].shape, [0, 9, 4.5, 4.9, 14, 19]);
  eq(spans[1].shape, [-9, 0, 4.5, 4.9, 14, 19]);
  assert.strictEqual(BP.canopySupported(body, new Set()).size, 5, 'all of it reaches the ground');

  /* the drawn pieces sit where the frame says (open() turns the levels) */
  const near = (a, b) => Math.abs(a - b) < 0.01;
  body.traverse(o => {
    if (!o.userData.canopyPart) return;
    const b = new THREE.Box3().setFromObject(o);
    const part = graph.parts.find(p => p.id === o.userData.canopyPart);
    const s = part.shape;
    assert.ok(near(b.min.x, s[0]) && near(b.max.x, s[1]) && near(b.min.y, s[2]) &&
      near(b.max.y, s[3]) && near(b.min.z, s[4]) && near(b.max.z, s[5]),
      o.userData.canopyPart + ' is drawn at ' + JSON.stringify([b.min.toArray(), b.max.toArray()]) +
      ', the frame says ' + JSON.stringify(s));
  });
});

test('a struck post routes its load, and the unsupported span comes down locally', () => {
  const t = town(), body = rig(t), D = t.RC.buildingDamage, C = t.RC.models.canopyParts;
  const BP = t.RC.buildingParts;
  const shown = name => {
    let n = 0;
    body.traverse(o => { if (o.userData.canopyPart === name && o.visible) n++; });
    return n;
  };
  const walls = () => {
    let n = 0;
    body.traverse(o => { if (o.isMesh && !o.userData.canopy && o.visible) n++; });
    return n;
  };
  const posts = C.posts(body);
  eq(posts.map(p => [p.x, p.z]), [[8, 18.5], [0, 18.5], [-8, 18.5]]);
  assert.ok(posts.every(p => p.r === 0.35 && !p.gone));
  assert.strictEqual(posts[0].joules, 60000, 'what the frame says one column takes');

  const intact = walls();
  assert.strictEqual(D.post(body, 0, 30000, { nx: 0, nz: 1 }), 0, 'a light bump leaves it standing');
  assert.ok(C.standing(body, 'column0'));

  /* drive into the first post */
  const loose = t.scene.children.length;
  const cost0 = D.post(body, 0, 100000, { nx: 0, nz: 1 });
  assert.ok(Math.abs(cost0 - 60000) < 1e-6);
  assert.ok(C.gone(body, 0));
  assert.ok(C.standing(body, 'roof0'), 'the next column still holds the span');
  assert.ok(Math.abs(C.resist(body, 1) - 60000 / 1.6) < 1e-6, 'its load went to the middle column');
  assert.strictEqual(C.resist(body, 2), 60000);
  assert.ok(t.scene.children.length > loose, 'the broken column lies in the open');
  assert.strictEqual(shown('column0'), 0, 'the piece leaves the view');
  assert.strictEqual(walls(), intact, 'the building itself is untouched');

  /* break the next support: only the unsupported span comes down */
  const cost1 = D.post(body, 1, 40000, { nx: 0, nz: 1 });
  assert.ok(Math.abs(cost1 - 60000 / 1.6) < 1e-6);
  assert.ok(!C.standing(body, 'roof0'), 'no column carries roof0 any more');
  assert.ok(C.standing(body, 'roof1'), 'the adjacent bay still stands');
  assert.ok(C.standing(body, 'column2'));
  assert.ok(Math.abs(C.resist(body, 2) - 60000 / 2.2) < 1e-6, 'both broken posts load the last');
  const held = BP.canopySupported(body, new Set(['column0', 'column1', 'roof0']));
  assert.ok(!held.has('roof0') && held.has('roof1') && held.has('column2'));
  assert.strictEqual(shown('roof0'), 0);
  assert.ok(shown('roof1') > 0 && shown('column2') > 0);
  assert.strictEqual(walls(), intact, 'the entrance and the rest of the building stay');

  /* restoration stands it all up again */
  assert.ok(D.restore(body));
  assert.ok(C.standing(body, 'column0') && C.standing(body, 'column1'));
  assert.ok(C.standing(body, 'roof0') && C.standing(body, 'roof1'));
  assert.ok(shown('column0') > 0 && shown('roof0') > 0);
  assert.strictEqual(C.resist(body, 1), 60000);
  assert.strictEqual(t.scene.children.map(o => o === body ? '' : o.name || o.type).join(), '',
    'no rubble and no second copy');
});

test('a burst out on the deck, beyond the walls, breaks the canopy', () => {
  const t = town(), body = rig(t), D = t.RC.buildingDamage, C = t.RC.models.canopyParts;
  /* out on the platform, past the wall box (z > 14), by the last column */
  const at = body.localToWorld(new t.THREE.Vector3(-8, 1, 17));
  D.blast({ x: at.x, y: at.y, z: at.z }, 12, 900000);
  assert.ok(C.gone(body, 2), 'the blast reaches the column beyond the walls');
  assert.ok(!C.standing(body, 'roof1'), 'with no column under it the span comes down');
  assert.ok(C.standing(body, 'roof0'), 'the far bay still stands on its columns');
});

test('one engine owns both canopies, each driven by its own frame', () => {
  const t = town(), C = t.RC.models.canopyParts;
  const station = rig(t), hospital = t.RC.models.buildings.hospital();
  t.scene.add(hospital);
  assert.ok(C.owns(station) && C.owns(hospital), 'both civic canopies');
  assert.ok(!C.owns(t.RC.models.buildings.clinic()), 'no canopy, no engine');
  const hp = C.posts(hospital), sp = C.posts(station);
  assert.strictEqual(hp.length, 4);
  assert.strictEqual(sp.length, 3);
  assert.ok(hp.every(p => p.joules === 90000), 'the emergency entrance columns');
  assert.ok(sp.every(p => p.joules === 60000), 'the platform columns');
  eq(hp.map(p => [p.x, p.z]), [[-11, 26], [-11, 33], [11, 26], [11, 33]]);
  /* the hospital's extras hang from its spans: the sign blasts down on its
     own, the lamps only go with a span */
  const f = hospital.userData.structure.canopy;
  eq(f.extras.map(e => e.id), ['sign', 'lamps']);
  assert.strictEqual(f.extras[0].j, 15000);
  assert.strictEqual(f.extras[1].j, undefined);
});
