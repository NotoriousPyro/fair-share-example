'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const window = {};
const context = vm.createContext({ window, THREE, get RC() { return window.RC; } });
for (const file of ['buildings.js', 'residential-detail.js', 'blue-house-exterior.js', 'blue-house-interior.js', 'nature.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/models', file), 'utf8'), context);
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
