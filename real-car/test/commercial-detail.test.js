/* node --test real-car/test/ — the business buildings' outside parts. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const FACTORIES = { 'shop': ['buildings', 'shop', 12, 10], 'town-garage': ['buildings', 'townGarage', 20, 10],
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
    /* but for the shop's path, out from its door on -x */
    assert.ok(Math.max(-box.min.x, box.max.x) < w / 2 + (kind === 'shop' ? 7 : 1.2), kind + ' x');
    assert.ok(Math.max(-box.min.z, box.max.z) < d / 2 + 1.2, kind + ' z');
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
