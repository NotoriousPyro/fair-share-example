/* node --test real-car/test/ — the business buildings' outside parts. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const FACTORIES = { 'shop': ['buildings', 'shop', 10, 12], 'town-garage': ['buildings', 'townGarage', 20, 10],
  'cash-and-carry': ['shops', 'cashAndCarry', 10, 8], 'bank': ['bank', 'create', 14, 11],
  'showroom': ['townDealer', 'showroom', 30, 12] };

function load() {
  const window = { RC: { models: {} } };
  for (const [group, name] of Object.values(FACTORIES)) {
    (window.RC.models[group] = window.RC.models[group] || {})[name] = () => new THREE.Group();
  }
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/commercial-detail.js', 'utf8'),
    { window, RC: window.RC, THREE });
  return window.RC.models;
}

test('every business building gets its parts, close to its walls, fewer far away', () => {
  const models = load();
  assert.deepStrictEqual(Array.from(models.commercialDetail.kinds).sort(), Object.keys(FACTORIES).sort());
  for (const [kind, [group, name, w, d]] of Object.entries(FACTORIES)) {
    const bands = models[group][name]().getObjectByName('commercial-detail');
    assert.ok(bands && bands.isLOD, kind);
    const [near, far, gone] = bands.levels.map((l) => l.object);
    const count = (m) => m.geometry.attributes.position.count;
    assert.ok(count(far) > 0 && count(far) < count(near), kind);
    assert.strictEqual(gone.children.length, 0, kind);
    near.geometry.computeBoundingBox();
    const box = near.geometry.boundingBox;
    assert.ok(box.min.y >= -0.01, kind + ' under the ground');
    /* but for the shop's path, out from its door on +z */
    const extra = kind === 'shop' ? { x: 1.2, z: 7 } : { x: 1.2, z: 1.2 };
    assert.ok(Math.max(-box.min.x, box.max.x) < w / 2 + extra.x, kind + ' x');
    assert.ok(Math.max(-box.min.z, box.max.z) < d / 2 + extra.z, kind + ' z');
  }
});

test('the game loads it after the buildings it adds to', () => {
  const page = fs.readFileSync(__dirname + '/../index.html', 'utf8');
  const at = page.indexOf('js/models/commercial-detail.js');
  for (const file of ['buildings', 'town-garage', 'shops', 'town-dealer', 'bank']) {
    const from = page.indexOf('js/models/' + file + '.js');
    assert.ok(from >= 0 && from < at, file);
  }
});

test('the corner shop detail sits in the frame the model is authored in', () => {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient') ? () => grad : () => ({}),
    set: () => true
  });
  const window = { RC: { models: {} }, document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) } };
  const context = { window, RC: window.RC, THREE, document: window.document };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/buildings.js', 'utf8'), context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/commercial-detail.js', 'utf8'), context);
  const shop = window.RC.models.buildings.shop();
  const bands = shop.getObjectByName('commercial-detail');
  assert.ok(bands && bands.isLOD, 'detail wrapped on the real shop');
  const near = bands.levels[0].object;
  near.geometry.computeBoundingBox();
  const box = near.geometry.boundingBox;
  /* the frame is 10 x 12 with the front on +z: the path runs out +z and
     nothing reaches far out -x (the old frame put it at x -12.7) */
  assert.ok(box.max.z > 12 && box.min.x > -6.5,
    'path out +z, nothing far out -x: ' + JSON.stringify(box));
  /* and no part stands inside the wall envelope: the old frame left the
     painted reveals and the bins floating inside the room */
  const pos = near.geometry.attributes.position;
  let inside = 0;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < 5 && Math.abs(pos.getX(i)) < 4.95 && Math.abs(pos.getZ(i)) < 5.95) inside++;
  }
  assert.strictEqual(inside, 0, 'no detail inside the walls, got ' + inside);
});
