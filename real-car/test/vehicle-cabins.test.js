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
