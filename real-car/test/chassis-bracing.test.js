'use strict';
/* node --test real-car/test/ — the bracing and the cage as geometry on the
 * car: a strut brace hung under the skin over its span and above what the
 * bay holds, rails under the sills, the hoop and the competition cage from
 * js/models/roll-cage.js, swapped without leftovers, and the road yielding
 * to the workshop's preview. js/models/chassis-bracing.js, js/parts/cage.js. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of ['vendor/three.min', 'assets/models', 'data/tuning', 'tuning-parts',
    'tuning-mass', 'parts/cage', 'models/starter-body', 'models/starter-detail',
    'models/sedan', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim',
    'models/fitted-cabin', 'models/road-cars', 'models/street-variants', 'models/vehicle-access',
    'models/sedan-parts', 'models/vehicles', 'models/emergency-seats', 'models/firetruck-cabin',
    'models/fleet-cabins', 'models/cabin-occupants', 'models/roll-cage', 'models/chassis-bracing']) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  const RC = context.RC;
  const data = { carParts: {}, ownedCars: [] };
  let wallet = 10000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  const visit = { open: false, slot: null, proposed: {}, mesh: null };
  RC.workshop = { state: () => visit };
  context.RC.car = { state: { gear: 1, cvt: false, handbrake: false } };
  return { RC, THREE: context.THREE, visit, data };
}

function roadCar(RC, kind) {
  const root = RC.models.vehicles[kind](0x8c3a3a);
  RC.models.sedanParts.attachRoad(root);
  return root;
}

/* the fixed shell and its shut bonnet, in the root's frame */
function skin(THREE, root) {
  const OPENING = /door|trunk|boot|bumper/i, SKIN = /(^|-)body(-paint)?$/;
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const pts = [];
  root.traverse(o => {
    if (!o.isMesh || !SKIN.test(o.name || '')) return;
    for (let a = o.parent; a && a !== root; a = a.parent) {
      if (OPENING.test(a.name || '')) return;
    }
    const at = o.geometry.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      pts.push(v.clone());
    }
  });
  return pts;
}

function groupVerts(THREE, root, group) {
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const out = [];
  group.traverse(o => {
    if (!o.isMesh) return;
    const at = o.geometry.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      out.push(v.clone());
    }
  });
  return out;
}

function counts(root, name) {
  let n = 0;
  root.traverse(o => { if (o.name === name) n++; });
  return n;
}

const KINDS = ['sedan', 'hatch', 'coupe', 'estate', 'cruiser'];

test('the brace and the rails stay inside the skin they were measured from', () => {
  const { RC, THREE } = game();
  const brace = RC.models.chassisBracing;
  const cars = [['starter', RC.models.sedan({})]]
    .concat(KINDS.map(k => [k, roadCar(RC, k)]));
  for (const [label, root] of cars) {
    RC.models.cabinOccupants.fit(root);   /* as he drives it */
    const sk = skin(THREE, root);
    const sideMax = Math.max(...sk.map(p => Math.abs(p.x)));
    const lowY = Math.min(...sk.map(p => p.y));
    for (const lvl of [1, 2]) {
      const rec = brace.apply(root, lvl);
      assert.ok(rec && rec.built && rec.group, label + ' level ' + lvl + ' builds');
      assert.equal(brace.level(root), lvl);
      const g = root.getObjectByName('chassis-bracing');
      assert.ok(g, label + ' level ' + lvl + ' hangs on the car');
      const verts = groupVerts(THREE, root, g);
      assert.ok(verts.length > 50, label + ' level ' + lvl + ' has geometry');
      for (const v of verts) {
        assert.ok(Math.abs(v.x) <= sideMax + 0.02,
          label + ' level ' + lvl + ' through the side at ' + v.toArray().map(n => n.toFixed(2)));
        assert.ok(v.y >= lowY - 0.02,
          label + ' level ' + lvl + ' under the car at ' + v.toArray().map(n => n.toFixed(2)));
        /* skin directly overhead: the fitting is under the car's own
         * panels, not above them */
        const over = sk.some(s => Math.abs(s.x - v.x) <= 0.15 && Math.abs(s.z - v.z) <= 0.15 &&
          s.y >= v.y + 0.005);
        assert.ok(over, label + ' level ' + lvl + ' above the skin at ' +
          v.toArray().map(n => n.toFixed(2)));
      }
      g.traverse(o => {
        if (!o.isMesh) return;
        assert.equal(o.userData.noDent, true);
        assert.equal(o.userData.workshopHardware, true);
      });
    }
    brace.apply(root, 0);
  }
});

test('the brace clears what the bay already holds, cabin fitted as driven', () => {
  const { RC, THREE } = game();
  const brace = RC.models.chassisBracing;
  for (const kind of KINDS) {
    const root = roadCar(RC, kind);
    /* as he drives it: the cabin is fitted, with its lining in the bay */
    RC.models.cabinOccupants.fit(root);
    const rec = brace.apply(root, 1);
    assert.ok(rec.built && rec.group, kind + ' has room for a brace');
    const g = root.getObjectByName('chassis-bracing');
    const span = g.userData.bars.reduce((a, b) =>
      a[0].distanceTo(a[1]) > b[0].distanceTo(b[1]) ? a : b);
    const r = span[2] || 0.017;
    /* every obstacle vertex keeps clear of the bar's centre line */
    root.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const a = span[0], b = span[1];
    const ab = b.clone().sub(a), len2 = ab.lengthSq();
    let worst = Infinity, where = null;
    root.traverse(o => {
      if (!o.isMesh || /(^|-)body(-paint)?$/.test(o.name || '') || o.name === 'contact-shadow') return;
      if (o.userData.noDent) return;   /* the fitting itself */
      for (let n = o; n && n !== root; n = n.parent) {
        if (n.userData && n.userData.radius) return;
        if (n.name === 'chassis-bracing' || n.name === 'roll-cage') return;
      }
      const at = o.geometry.attributes.position; if (!at) return;
      const v = new THREE.Vector3();
      for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        const t = Math.max(0, Math.min(1, v.clone().sub(a).dot(ab) / len2));
        const d = v.distanceTo(a.clone().addScaledVector(ab, t));
        if (d < worst) { worst = d; where = v.clone(); }
      }
    });
    assert.ok(worst >= r + 0.01, kind + ' brace clips the bay: ' + worst.toFixed(3) +
      ' at ' + where.toArray().map(n => n.toFixed(2)).join(','));
    brace.apply(root, 0);
  }
});

test('the hoop and the cage are roll-cage’s fitting, swapped without leftovers', () => {
  const { RC } = game();
  const brace = RC.models.chassisBracing, cage = RC.models.rollCage;
  const root = roadCar(RC, 'sedan');

  let rec = brace.apply(root, 3);
  assert.ok(rec.built && rec.cage, 'the hoop builds');
  assert.equal(rec.cage.full, false);
  assert.equal(cage.of(root), rec.cage);
  assert.equal(brace.protection(root), 0.65);

  const hoop = rec.cage;
  rec = brace.apply(root, 4);
  assert.ok(rec.built && rec.cage && rec.cage !== hoop, 'the cage refits, not reuses');
  assert.equal(rec.cage.full, true);
  assert.equal(brace.protection(root), 0.45);
  assert.equal(brace.apply(root, 4).cage, rec.cage, 'the same level fits once');

  rec = brace.apply(root, 1);
  assert.equal(cage.of(root), null, 'the cage comes off for the brace');
  assert.equal(counts(root, 'roll-cage'), 0);
  assert.equal(counts(root, 'roll-cage-far'), 0);
  assert.equal(counts(root, 'chassis-bracing'), 1);
  assert.ok(rec.built);

  brace.apply(root, 0);
  assert.equal(brace.level(root), 0);
  assert.equal(brace.of(root), null);
  assert.equal(brace.protection(root), 1);
  assert.equal(counts(root, 'chassis-bracing'), 0);
  assert.equal(counts(root, 'roll-cage'), 0);

  /* a van has no cage made: nothing is built and nothing is claimed */
  const van = roadCar(RC, 'van');
  rec = brace.apply(van, 4);
  assert.equal(rec.built, false);
  assert.equal(rec.cage, null);
  assert.equal(brace.protection(van), 1, 'no cage, no saving');
  assert.equal(cage.of(van), null);
  brace.apply(van, 0);
});

test('sync fits what the tune carries and yields to the workshop preview', () => {
  const { RC, visit } = game();
  const brace = RC.models.chassisBracing, tp = RC.tuningParts;
  const root = roadCar(RC, 'sedan');
  assert.equal(tp.fit('own', 'cage-hoop').ok, true);

  visit.open = false; visit.slot = null; visit.proposed = {}; visit.mesh = null;
  brace.sync(root, 'own');
  assert.equal(brace.level(root), 3, 'the fitted hoop goes on');
  assert.equal(RC.models.rollCage.of(root).full, false);

  /* the workshop previews a candidate: the road leaves it alone */
  visit.open = true; visit.slot = 'cage';
  visit.proposed = { cage: 'cage-competition' }; visit.mesh = root;
  brace.apply(root, 4);
  brace.sync(root, 'own');
  assert.equal(brace.level(root), 4, 'the preview owns the geometry');
  visit.mesh = null;
  brace.sync(root, 'own');
  assert.equal(brace.level(root), 4, 'even without a mesh named');

  /* leaving the visit puts the fitted level back */
  visit.open = false; visit.slot = null; visit.proposed = {};
  brace.sync(root, 'own');
  assert.equal(brace.level(root), 3);
  assert.equal(RC.models.rollCage.of(root).full, false);

  /* a car that is not his carries nothing */
  brace.sync(root, null);
  assert.equal(brace.level(root), 0);

  /* and taking the part off takes the geometry off */
  brace.sync(root, 'own');
  assert.equal(brace.level(root), 3);
  tp.remove('own', 'cage');
  brace.sync(root, 'own');
  assert.equal(brace.level(root), 0);
  assert.equal(RC.models.rollCage.of(root), null);
});
