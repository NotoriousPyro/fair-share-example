'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const loadScript = require('./helpers/load-script.js');

test('a building left behind frees only what is its own, and keeps its damage', () => {
  const context = vm.createContext({});
  context.window = context;
  for (const file of ['vendor/three.min', 'world/lot-resources']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const { RC, THREE } = context;
  const shared = new THREE.BoxGeometry(), freed = [];
  function building(x) {
    const lod = new THREE.LOD();
    const own = new THREE.BoxGeometry();
    const picture = new THREE.Texture();
    own.addEventListener('dispose', () => freed.push('own' + x));
    picture.addEventListener('dispose', () => freed.push('picture' + x));
    const near = new THREE.Group();
    near.add(new THREE.Mesh(own, new THREE.MeshBasicMaterial({ map: picture })),
      new THREE.Mesh(shared, new THREE.MeshBasicMaterial()));
    lod.addLevel(near, 0);
    lod.addLevel(new THREE.Group(), 100);
    lod.position.x = x;
    RC.lotResources.add(lod);
    return { lod, own };
  }
  shared.addEventListener('dispose', () => freed.push('shared'));
  const a = building(0), b = building(1000);
  const camera = new THREE.PerspectiveCamera();
  const look = x => { camera.position.x = x; for (let i = 0; i < 3; i++) RC.lotResources.update(camera); };
  look(0);
  assert.deepEqual(freed, [], 'one never drawn near has nothing to free');
  a.own.attributes.position.array[0] = 9;          /* a dent */
  look(150);
  assert.deepEqual(freed, [], 'only just past the switch');
  look(500);
  assert.deepEqual(freed, ['own0', 'picture0']);
  assert.equal(a.lod.levels[0].object.children[0].geometry.attributes.position.array[0], 9);
  look(0); look(500);
  assert.equal(freed.length, 4, 'and again after another visit');
});
