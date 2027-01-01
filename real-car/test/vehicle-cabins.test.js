/* Road cars one can see into: clear glass that stays clear on copies, a
   crew only where somebody drives, and meshes a parked car can merge. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');

test('an ambulance gets clear glass, a cab and a crew that shows when it drives', () => {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'vehicle-cabins.js'), 'utf8'),
    { window: { RC }, RC, THREE, Float32Array });
  const model = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial();
  paint.onBeforeCompile = () => {};
  paint.customProgramCacheKey = () => 'road-car';
  const body = new THREE.Mesh(new THREE.BoxGeometry(), paint);
  body.name = 'body';
  model.add(body);
  const crew = RC.vehicleCabins.fit(model, 'ambulance');
  for (const m of [paint, paint.clone()]) {
    const shader = { fragmentShader: '#include <map_fragment>\n#include <output_fragment>' };
    m.onBeforeCompile(shader);
    assert(m.transparent && m.userData.clear && /gl_FragColor\.a \*=/.test(shader.fragmentShader));
  }
  model.children.forEach(c => assert(c === body || c.geometry.attributes.uv, c.name + ' has no uv'));
  assert.strictEqual(crew.length, 2);
  assert(!crew[0].visible);

  const car = { mesh: { crew }, parked: false };
  RC.traffic = { vehicles: [car] };
  RC.vehicleCabins.update();
  assert(crew[0].visible);
  car.driverOut = true;
  RC.vehicleCabins.update();
  assert(!crew[0].visible);
});

test('in the car he drives he sits alone, and leaves it empty', () => {
  const ps = { mode: 'driving' };
  const RC = { player: { state: ps } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'vehicle-cabins.js'), 'utf8'),
    { window: { RC }, RC, THREE, Float32Array });
  const model = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  body.name = 'body';
  model.add(body);
  const crew = RC.vehicleCabins.fit(model, 'ambulance'), theirs = crew[0].geometry;
  crew.forEach(c => { c.visible = true; });          /* as it drove up */
  RC.car = { contactVehicles: () => [{ own: true, mesh: { crew } }] };
  RC.vehicleCabins.update();
  assert.strictEqual(crew.map(c => c.visible).join(), 'true,false');
  assert.notStrictEqual(crew[0].geometry, theirs, 'in his own jacket');
  ps.mode = 'foot';
  RC.vehicleCabins.update();
  assert.strictEqual(crew.map(c => c.visible).join(), 'false,false');
  assert.strictEqual(crew[0].geometry, theirs);
});

test('a pane that is see-through already is not thinned twice', () => {
  const RC = {};
  const context = { window: { RC }, RC, THREE, Float32Array };
  for (const name of ['vehicle-glass', 'vehicle-cabins']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', name + '.js'), 'utf8'), context);
  }
  const model = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial();
  RC.models.vehicleGlass.apply(paint, 'atlas');
  const body = new THREE.Mesh(new THREE.BoxGeometry(), paint);
  body.name = 'body';
  model.add(body);
  RC.vehicleCabins.fit(model, 'ambulance');
  for (const m of [paint, paint.clone()]) {
    const shader = { fragmentShader: '#include <map_fragment>\n#include <output_fragment>' };
    m.onBeforeCompile(shader);
    assert.strictEqual(shader.fragmentShader.match(/gl_FragColor\.a \*=/g).length, 1);
    assert(/diffuseColor\.rgb = vec3/.test(shader.fragmentShader), 'no painted seats');
  }
});
