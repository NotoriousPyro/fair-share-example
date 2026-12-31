/* node --test real-car/test/ — rooms do not make a new material each time. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('every room with the same surface shares one material', () => {
  const RC = { models: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/interiors.js', 'utf8'),
    { window: { RC }, RC, THREE, performance });
  const make = name => RC.models.interiors.finishRoom(new THREE.BufferGeometry(), name).material;
  assert.strictEqual(make('plain'), make('plain'));
  assert.notStrictEqual(make('plain'), make('stone'));
});

test('what joins the town later gets its shader for every number of lamps', () => {
  const scene = new THREE.Scene(), built = new Map();
  let lamps = 1;                       /* lit while the game draws */
  const renderer = {
    info: { programs: [] },
    compile(part) {
      part.traverse(o => {
        if (!o.material) return;
        if (!built.has(o.material)) built.set(o.material, new Set());
        built.get(o.material).add(lamps);
        renderer.info.programs.push(lamps);
      });
    }
  };
  const RC = { core: { renderer, scene }, camera: { camera: null },
    emergencyLighting: { eachCount(fn) { [0, 2].forEach(n => { const was = lamps; lamps = n; fn(); lamps = was; }); } } };
  const window = { RC, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/app.js', 'utf8'),
    { window, RC, THREE, performance, document: { readyState: 'loading' } });
  const grass = new THREE.MeshBasicMaterial();
  scene.add(new THREE.Mesh(new THREE.BufferGeometry(), grass));
  for (let frame = 0; frame < 100; frame++) window.RC.app.warmNewcomers();
  assert.deepStrictEqual([...built.get(grass)].sort(), [0, 1, 2]);
});
