'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const window = {};
const context = vm.createContext({ window, THREE, get RC() { return window.RC; } });
for (const file of ['buildings.js', 'residential-detail.js', 'barn-fittings.js', 'blue-house-exterior.js',
  'blue-house-interior.js', 'nature.js', 'residential-parts.js']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models', file), 'utf8'), context);
}
const { buildings, nature } = window.RC.models;

const triangles = level => {
  let n = 0;
  level.traverse(o => { if (o.isMesh) n += (o.geometry.index || o.geometry.attributes.position).count / 3; });
  return n;
};

test('farm buildings and the blue house have depth close up and less of it far off', () => {
  for (const [lod, x, z] of [[nature.barn(), 20, 12], [nature.silo(), 10, 10], [buildings.blueHouse(), 14, 12]]) {
    assert.deepStrictEqual([lod.userData.size.x, lod.userData.size.z], [x, z], lod.name + ' keeps its footprint');
    const [full, mid, far] = lod.levels.map(l => triangles(l.object));
    assert.ok(full > mid && mid > far, lod.name + ' ' + [full, mid, far]);
    const size = new THREE.Box3().setFromObject(lod.levels[0].object).getSize(new THREE.Vector3());
    assert.ok(size.x < x + 2 && size.z < z + 2.5 + (lod.name === 'barn' ? 0.2 : 0), lod.name + ' stays on its plot: ' + size.x + ' x ' + size.z);
  }
});

test('their windows are glass one can see through, at the close levels', () => {
  for (const lod of [nature.barn(), buildings.blueHouse()]) {
    const panes = lod.levels.map(l => l.object.getObjectByName('window-glass'));
    assert.ok(panes[0] && panes[1] && !panes[2], lod.name);
    assert.ok(panes[0].material.transparent);
  }
});

test('their white eaves and sills are not lit grass green from below', () => {
  for (const lod of [nature.barn(), nature.silo(), buildings.blueHouse()]) {
    lod.levels[0].object.traverse(o => {
      if (o.isMesh && o.name !== 'window-glass') assert.ok(o.userData.undersideTint, lod.name + ' ' + o.name);
    });
  }
});

test('the barn is furnished: both doorways and the aisle between stay clear, a stair reaches the loft', () => {
  const lod = nature.barn(), data = lod.userData.fittings;
  const inTheWay = data.solids.filter(s => s.y0 < 2 && s.x1 > -2.05 && s.x0 < 2.05);
  assert.strictEqual(inTheWay.length, 0, JSON.stringify(inTheWay));
  const { stair } = data;
  assert.ok(data.floors.some(f => f.y === stair.y1 && f.x0 <= stair.x0 && f.z1 >= stair.z1), 'a floor at its head');
  const full = lod.levels[0].object;
  assert.strictEqual(full.children.filter(o => o.name === 'barn-door').length, 4);
  /* a ray in through a side window meets nothing but the glass for a while */
  lod.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(12, 2.3, 1.45), new THREE.Vector3(-1, 0, 0));
  const hit = ray.intersectObject(full, true).find(h => h.object.name !== 'window-glass');
  assert.ok(!hit || hit.point.x < 8, 'saw only ' + (hit && hit.point.x));
});

test('custom house looks do not reuse another footprint or roof', () => {
  const look = (x, z, pitch) => ({ x, z, style: ['#3f73c4', '#5c5f69', '#f0ede4', '#e8e4da',
    'lap', 'shutters', 'side', pitch, 'gable', 'veranda'] });
  const size = lod => new THREE.Box3().setFromObject(lod.levels[0].object).getSize(new THREE.Vector3());
  const wide = size(buildings.house(77, 6, look(14, 12, 0.5)));
  const narrow = size(buildings.house(77, 6, look(10, 8, 0.5)));
  const steep = size(buildings.house(77, 6, look(14, 12, 0.95)));
  assert.ok(narrow.x < wide.x - 3 && narrow.z < wide.z - 3,
    'a smaller custom look keeps its own footprint: ' + narrow.x + ' x ' + narrow.z);
  assert.ok(steep.y > wide.y + 0.5,
    'a steeper custom look keeps its own roof: ' + steep.y + ' against ' + wide.y);
});

test('the blue house keeps its tall chimney, above the ridge at every distance', () => {
  const house = buildings.blueHouse();
  for (const level of house.levels) {
    level.object.updateMatrixWorld(true);
    assert.ok(new THREE.Box3().setFromObject(level.object).max.y > 11);
  }
});

test('the inside of the barn is drawn before the town behind its walls', () => {
  /* with a canvas, as in a browser: the boards keep their own material */
  const pen = new Proxy({}, { get: (_, key) => /create/.test(key) ?
    () => ({ addColorStop() {}, data: new Uint8ClampedArray(4 * 512 * 512) }) :
    key === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }) : () => ({ width: 0 }) });
  const window = {};
  const drawn = vm.createContext({ window, THREE, get RC() { return window.RC; },
    document: { createElement: () => ({ getContext: () => pen }) } });
  for (const file of ['buildings.js', 'residential-detail.js', 'barn-fittings.js', 'nature.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models', file), 'utf8'), drawn);
  }
  const full = window.RC.models.nature.barn().levels[0].object;
  const walls = full.children.filter(o => o.isMesh && o.renderOrder < 0);
  assert.strictEqual(walls.length, 1, 'the boards lining the walls');
  assert.ok(walls[0].material.map && walls[0].material.isMeshLambertMaterial);
  assert.ok(full.getObjectByName('barn-fittings').children.every(o => o.renderOrder < 0));
});

test('no member of a wall stands in a window that is drawn, upstairs neither', () => {
  for (const lod of [buildings.blueHouse(), buildings.house(3, 9), buildings.house(8, 6)]) {
    const { size, windowLevels } = lod.userData, floor = 0.28, x = size.x / 2, z = size.z / 2;
    const storey = (size.height - floor) / windowLevels.length;
    const { members } = window.RC.models.residentialParts.register({ outline: [[-x, z], [x, z], [x, -z], [-x, -z]],
      floor, storey, top: size.height, levels: windowLevels, timber: true });
    /* every pane of the glass in the walls, from the drawn mesh itself */
    const glass = lod.levels[0].object.getObjectByName('window-glass').geometry.attributes.position;
    let panes = 0;
    for (let i = 0; i < glass.count; i += 6) {
      const box = new THREE.Box3().setFromArray(Array.from(glass.array.slice(i * 3, (i + 6) * 3)));
      const middle = box.getCenter(new THREE.Vector3());
      if (Math.abs(Math.abs(middle.x) - x) > 0.3 && Math.abs(Math.abs(middle.z) - z) > 0.3) continue;
      if (middle.y > size.height || Math.abs(middle.x) > x + 0.3 || Math.abs(middle.z) > z + 0.3) continue;
      box.expandByScalar(0.25).min.y = middle.y - 0.1;
      box.max.y = middle.y + 0.1;
      const narrow = Math.abs(middle.z) > z - 0.3 ? 'x' : 'z';
      box.min[narrow] = middle[narrow] - 0.1;
      box.max[narrow] = middle[narrow] + 0.1;
      const inside = members.filter(m => m.box[0] < box.max.x && m.box[1] > box.min.x && m.box[2] < box.max.y &&
        m.box[3] > box.min.y && m.box[4] < box.max.z && m.box[5] > box.min.z);
      assert.strictEqual(inside.map(m => m.id).join(), '', lod.name + ' ' + size.height + ' pane at ' + middle.toArray());
      panes++;
    }
    assert.ok(panes > 8, 'panes checked: ' + panes);
  }
});
