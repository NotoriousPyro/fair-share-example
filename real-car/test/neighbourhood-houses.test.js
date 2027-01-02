/* node --test real-car/test/ — the neighbourhood varies its houses without
 * breaking the plot each one stands on. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const read = f => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8');

function world() {
  const window = { RC: {} };
  const RC = window.RC;
  const fakeGrad = { addColorStop() {} };
  const fakeCtx = {
    createRadialGradient: () => fakeGrad, createLinearGradient: () => fakeGrad,
    fillRect() {}, clearRect() {}, drawImage() {}, fillStyle: null, strokeStyle: null,
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, fillText() {},
    measureText: () => ({ width: 0 }), getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData() {}, createPattern: () => null
  };
  const document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx, style: {} }),
    createElementNS: () => ({ style: {} })
  };
  const ctx = { window, RC, THREE, document, performance, console,
    Image: function () { return {}; }, requestAnimationFrame: () => 0 };
  vm.runInNewContext(read('models/buildings.js'), ctx);
  vm.runInNewContext(read('models/outbuilding-rooms.js'), ctx);
  vm.runInNewContext(read('models/neighbourhood-houses.js'), ctx);
  return RC;
}

/* a parcel and its placement, as city-lots.js leaves them */
function parcel(RC, id, model, variant, extra) {
  const [x, z] = id.split(',').map(Number);
  const p = Object.assign({ model, variant, paint: 0, x, z, rotationY: 0 }, extra);
  RC.data.placements.push(p);
  const lot = {
    id, built: true, district: 'outer', model, kind: model.split('.')[1],
    x, z, rotationY: 0,
    footprint: { x0: -5, x1: 5, z0: -4, z1: 4 },
    frontage: { x0: x - 5, x1: x + 5, z0: z + 8, z1: z + 8 },
    path: { x0: -0.8, x1: 0.8, z0: 4, z1: 12 },
    side: { x0: -8, x1: -5, z0: -4, z1: 4 },
    drive: { x0: 5.2, x1: 10.4, z0: -4, z1: 12 },
    yard: { x0: -8, x1: 10.4, z0: -10, z1: -4 },
    pool: null,
    toWorld: (lx, lz) => ({ x: x + lx, z: z + lz })
  };
  RC.cityLots.parcels.push(lot);
  return { p, lot };
}

function base() {
  const RC = world();
  RC.data = { placements: [] };
  RC.cityLots = { parcels: [] };
  return RC;
}

test('neighbours do not wear the same template, and the footprint stays', () => {
  const RC = base();
  /* two adjacent houses the fill gave the same variant */
  const a = parcel(RC, '0,0', 'buildings.house', 1);
  const b = parcel(RC, '12,0', 'buildings.house', 1);
  b.lot.frontage = { x0: 7, x1: 17, z0: 8, z1: 8 };
  RC.models.neighbourhoodHouses.assign();
  assert.notStrictEqual(b.p.variant, a.p.variant, 'the neighbour changed template');
  /* same footprint class: the plot rectangles still fit */
  const size = v => {
    const s = String(v); let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return [10 + (h % 3) * 2, 8 + ((h >> 3) % 3) * 2].join('x');
  };
  assert.strictEqual(size(b.p.variant), size(1), 'same footprint class');
  assert.strictEqual(a.p.variant, 1, 'the first house keeps its template');
});

test('family homes repaint instead of changing kind, and the suburb is left alone', () => {
  const RC = base();
  const a = parcel(RC, '0,0', 'buildings.home', 'cottage', { paint: 0 });
  const b = parcel(RC, '11,0', 'buildings.home', 'cottage', { paint: 0 });
  b.lot.frontage = { x0: 6, x1: 16, z0: 8, z1: 8 };
  const worn = parcel(RC, '30,0', 'buildings.house', 4, { worn: 0.5 });
  RC.models.neighbourhoodHouses.assign();
  assert.strictEqual(b.p.variant, 'cottage', 'the kind is the footprint');
  assert.notStrictEqual(b.p.paint, a.p.paint, 'the paint moves instead');
  assert.strictEqual(worn.p.variant, 4, 'the run-down suburb is not touched');
  assert.strictEqual(worn.p.dress, undefined, 'and gets no dress');
});

test('dress adds awnings and a garage without blocking the door', () => {
  const RC = base();
  const obj = RC.models.buildings.house(1, 6, null, 1);
  const size = Object.assign({}, obj.userData.size);
  const glass = (() => { let m = null; obj.traverse(o => { if (!m && o.name === 'window-glass') m = o.material; }); return m; })();
  assert.ok(glass && glass.transparent, 'the house has transparent window glass');
  const front = size.z / 2;
  const before = new Set();
  obj.traverse(o => { if (o.isMesh) before.add(o); });
  const p = { dress: { bay: 1, awning: true, garage: true, flats: false, terrace: false },
    lot: { id: '0,0', drive: { x0: size.x / 2 + 0.2, x1: size.x / 2 + 5.4, z0: -size.z / 2, z1: 12 } },
    x: 0, z: 0 };
  RC.models.neighbourhoodHouses.dress(obj, p);
  assert.strictEqual(obj.userData.size.x, size.x, 'the footprint width is untouched');
  assert.strictEqual(obj.userData.size.z, size.z, 'the footprint depth is untouched');
  assert.strictEqual(obj.userData.size.height, size.height, 'the height is untouched');
  assert.ok(obj.userData.overhang && obj.userData.overhang.bay > 0, 'the bay is listed');
  assert.ok(obj.userData.overhang.garage >= 2.4, 'the garage is listed');
  /* the door slab and its step stay clear: nothing NEW in front of the door */
  obj.updateMatrixWorld(true);
  const doorX = obj.userData.plan ? obj.userData.plan.front.x : 0;
  let blocked = null, added = 0;
  obj.traverse(o => {
    if (!o.isMesh || before.has(o)) return;
    added++;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    // obj is at the origin here, so world == local
    if (bb.max.z > front + 0.05 && bb.min.z < front + 1.2 && bb.min.y < 2.2 &&
        bb.max.x > doorX - 0.75 && bb.min.x < doorX + 0.75) {
      if (!blocked) blocked = [bb.min.x, bb.max.x, bb.min.y, bb.max.y, bb.min.z, bb.max.z];
    }
  });
  assert.ok(added > 0, 'the dress added its parts: ' + added);
  assert.strictEqual(blocked, null, 'nothing new stands in the doorway: ' + JSON.stringify(blocked));
  /* a building of its own, drawn and broken apart from the house */
  const garage = obj.userData.outbuilding;
  assert.ok(garage.x - garage.plan.w / 2 >= size.x / 2, 'the garage stands on the drive side');
});

/* the front-facing panes of one ground-floor window: [middle x, z] of each */
function frontPanes(house, x0, x1) {
  const glass = house.levels[0].object.getObjectByName('window-glass').geometry.attributes.position;
  const found = [];
  for (let i = 0; i < glass.count; i += 6) {
    const six = [0, 1, 2, 3, 4, 5].map(k => new THREE.Vector3().fromBufferAttribute(glass, i + k));
    const box = new THREE.Box3().setFromPoints(six), mid = box.getCenter(new THREE.Vector3());
    if (box.max.z - box.min.z < 0.01 && mid.x > x0 && mid.x < x1 && mid.y < 2.5 && mid.z > 3) {
      found.push(mid.z);
    }
  }
  return found;
}

test('a bay is the window itself: one clear pane, standing out from its opening', () => {
  const RC = base();
  for (const build of [bay => RC.models.buildings.house(1, 6, null, bay),
    bay => RC.models.buildings.home('cottage', 0, bay)]) {
    const plain = build(0), fitted = build(1);
    const wall = plain.userData.size.z / 2;
    const x0 = 1, x1 = plain.userData.size.x / 2;
    const before = frontPanes(plain, x0, x1), after = frontPanes(fitted, x0, x1);
    assert.ok(before.length && before.every(z => z < wall), 'a window in the wall');
    const out = after.filter(z => z > wall);
    assert.strictEqual(out.length, 1, 'one pane stands out: ' + after);
    assert.ok(out[0] > wall + 0.3);
    assert.strictEqual(after.length, before.length, 'and none is left behind it: ' + after);
    assert.strictEqual(fitted.userData.bay, 1);
    assert.ok(fitted.userData.overhang.bay > 0.3, 'the bay is listed');
  }
});

test('where a porch is in the way the window stays as it was', () => {
  const RC = base();
  assert.strictEqual(RC.models.buildings.home('bungalow', 0, 1).userData.bay, undefined);
});

test('a terrace unit wears party stubs and eaves that run past the corners', () => {
  const RC = base();
  const obj = RC.models.buildings.house(2, 6);
  const size = obj.userData.size;
  const before = new Set();
  obj.traverse(o => { if (o.isMesh) before.add(o); });
  RC.models.neighbourhoodHouses.dress(obj, { dress: { terrace: true }, lot: { id: '0,0' }, x: 0, z: 0 });
  assert.strictEqual(obj.userData.size.x, size.x, 'the footprint is untouched');
  assert.ok(obj.userData.overhang && obj.userData.overhang.terrace > 0, 'the row overhang is listed');
  /* the dress merges its parts by material, so check the aggregate extent:
     stubs past both side walls, eaves above the wall top and past both
     front and back walls */
  const add = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
  obj.updateMatrixWorld(true);
  obj.traverse(o => {
    if (!o.isMesh || before.has(o)) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    add.x0 = Math.min(add.x0, bb.min.x); add.x1 = Math.max(add.x1, bb.max.x);
    add.y0 = Math.min(add.y0, bb.min.y); add.y1 = Math.max(add.y1, bb.max.y);
    add.z0 = Math.min(add.z0, bb.min.z); add.z1 = Math.max(add.z1, bb.max.z);
  });
  assert.ok(add.x0 < -size.x / 2 - 0.3, 'a party stub past the left wall: ' + add.x0);
  assert.ok(add.x1 > size.x / 2 + 0.4, 'stub and eave past the right wall: ' + add.x1);
  assert.ok(add.y1 > size.height + 0.1, 'the eave rides above the wall top: ' + add.y1);
  assert.ok(add.z0 < -size.z / 2 - 0.2 && add.z1 > size.z / 2 + 0.2,
    'eaves past both the front and the back: ' + add.z0 + ' .. ' + add.z1);
  /* no dress flag, no parts */
  const plain = RC.models.buildings.house(2, 6);
  const n = countMeshes(plain);
  RC.models.neighbourhoodHouses.dress(plain, { x: 50, z: 0 });
  assert.strictEqual(countMeshes(plain), n, 'no dress flag, no parts');
});

function countMeshes(obj) {
  let n = 0;
  obj.traverse(o => { if (o.isMesh) n++; });
  return n;
}
