/* Road cars one can see into: clear glass that stays clear on copies, a
   crew only where somebody drives, and meshes a parked car can merge. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');

/* the real seats, with a skinned stand-in for the packed figures */
function cabins(extra) {
  const RC = Object.assign({ models: {} }, extra);
  const context = { window: { RC }, RC, THREE, Float32Array, performance };
  for (const name of ['vehicle-crew', 'drive-by-arm', 'vehicle-cabins']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', name + '.js'), 'utf8'), context);
  }
  RC.pedestrians = { dress: () => {} };
  RC.models.firefighter = { LOOK: {}, wear: () => {} };
  RC.models.characters = { officer: figure, pedestrian: figure, skin };
  return RC;
}
function figure() {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry(0.4, 1.8, 0.2);
  geometry.translate(0, 0.9, 0);
  root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
  return root;
}
function skin(src) {
  const bone = (x, y, parent) => {
    const b = new THREE.Bone();
    b.position.set(x, y, 0);
    if (parent) parent.add(b);
    return b;
  };
  const spine = bone(0, 0.9), legL = bone(-0.1, 0.9), legR = bone(0.1, 0.9);
  const armL = bone(-0.2, 0.5, spine), armR = bone(0.2, 0.5, spine);
  const rig = { spine, legL, legR, armL, armR, kneeL: bone(0, -0.45, legL), kneeR: bone(0, -0.45, legR),
    elbowL: bone(0, -0.3, armL), elbowR: bone(0, -0.3, armR),
    palmL: new THREE.Vector3(0, -0.6, 0), palmR: new THREE.Vector3(0, -0.6, 0) };
  const geometry = src.geometry.clone(), count = geometry.attributes.position.count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(count * 4).map((v, i) => i % 4 ? 0 : 1), 4));
  const skinned = new THREE.SkinnedMesh(geometry, src.material), pivot = new THREE.Group();
  pivot.add(spine, legL, legR, skinned);
  pivot.updateMatrixWorld(true);
  skinned.bind(new THREE.Skeleton([spine]));
  return { pivot, skinned, rig };
}
function fitted(RC, kind) {
  const model = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  body.name = 'body';
  model.add(body);
  return { model, crew: RC.vehicleCabins.fit(model, kind) };
}

test('an ambulance gets clear glass, a cab and a crew that shows when it drives', () => {
  const RC = cabins();
  const model = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial();
  paint.onBeforeCompile = () => {};
  paint.customProgramCacheKey = () => 'road-car';
  const body = new THREE.Mesh(new THREE.BoxGeometry(), paint);
  body.name = 'body';
  model.add(body);
  const crew = RC.vehicleCabins.fit(model, 'ambulance');
  for (const m of [paint, paint.clone()]) {
    const shader = { uniforms: {}, vertexShader: '',
      fragmentShader: '#include <map_fragment>\n#include <output_fragment>' };
    m.onBeforeCompile(shader);
    assert(m.transparent && m.userData.clear && /gl_FragColor\.a \*=/.test(shader.fragmentShader));
  }
  model.children.forEach(c => assert(c === body || !c.isMesh || c.geometry.attributes.uv, c.name + ' has no uv'));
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

test('whoever sat in the car he takes is gone, also after he leaves it', () => {
  const ps = { mode: 'foot' };
  const RC = cabins({ player: { state: ps } });
  const { crew } = fitted(RC, 'firetruck');
  const truck = { mesh: { crew }, parked: false };
  RC.traffic = { vehicles: [truck] };
  RC.vehicleCabins.update();
  assert.strictEqual(crew.map(c => c.visible).join(), 'true,true', 'as it drives by');
  ps.mode = 'driving';
  ps.car = { mesh: truck.mesh };
  RC.vehicleCabins.update();
  ps.mode = 'foot';
  RC.vehicleCabins.update();
  assert.strictEqual(crew.map(c => c.visible).join(), 'false,false');
});

test('two different firefighters, and a driver in a traffic car; a parked one is empty', () => {
  const RC = cabins();
  const truck = fitted(RC, 'firetruck').crew, sedan = fitted(RC, 'sedan').crew;
  assert.strictEqual(truck.map(c => c.userData.role).join(), 'firefighter,firefighter');
  assert.notStrictEqual(truck[0].userData.variant, truck[1].userData.variant);
  assert.strictEqual(sedan.length, 1);
  RC.traffic = { vehicles: [{ mesh: { crew: truck }, parked: true }] };
  RC.vehicleCabins.update();
  assert(truck.every(c => !c.visible && !c.children.length), 'nobody, and nothing built');
  RC.vehicleCabins.board({ crew: truck });
  assert(truck.every(c => c.visible && c.children.length === 1));
});

test('a seated one is drawn with fewer triangles further off, and not at all far away', () => {
  const RC = cabins();
  RC.models.characters.pedestrian = () => {
    const root = figure();
    root.children[0].geometry = new THREE.SphereGeometry(0.4, 64, 48).translate(0, 0.9, 0);
    return root;
  };
  const { crew } = fitted(RC, 'sedan');
  RC.vehicleCabins.board({ crew });
  const levels = crew[0].children[0].levels;
  const triangles = (level) => {
    let n = 0;
    level.object.traverse(o => { if (o.isMesh) n += o.geometry.index.count / 3; });
    return n;
  };
  assert(triangles(levels[1]) > 0 && triangles(levels[1]) < triangles(levels[0]) / 2);
  assert.strictEqual(triangles(levels[2]), 0);
});

test('a seated one can be taken out as a rigged figure, once', () => {
  const RC = cabins();
  const { model, crew } = fitted(RC, 'ambulance');
  model.position.set(10, 0, 20);
  RC.vehicleCabins.board({ crew });
  model.updateMatrixWorld(true);
  const out = RC.models.vehicleCrew.release(crew[0]);
  assert(out.rig.seated && out.figure.position.distanceTo(new THREE.Vector3(9.54, 0, 19.1)) < 1.5);
  assert.strictEqual(RC.models.vehicleCrew.release(crew[0]), null);
  RC.vehicleCabins.board({ crew });
  assert.strictEqual(crew.map(c => c.visible).join(), 'false,true');
});

test('a pane that is see-through already is not thinned twice', () => {
  const RC = { models: {} };
  const context = { window: { RC }, RC, THREE, Float32Array, performance };
  for (const name of ['vehicle-glass', 'drive-by-arm', 'vehicle-cabins']) {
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
    const shader = { uniforms: {}, vertexShader: '',
      fragmentShader: '#include <map_fragment>\n#include <output_fragment>' };
    m.onBeforeCompile(shader);
    assert.strictEqual(shader.fragmentShader.match(/gl_FragColor\.a \*=/g).length, 1);
    assert(/diffuseColor\.rgb = vec3/.test(shader.fragmentShader), 'no painted seats');
  }
});

test('with no time to spare, one crew a frame is looked at and none is left out', () => {
  /* a frame whose spare time is already gone */
  const RC = cabins({ frameBudget: { run: (most, work) => work(-1) } });
  const crews = [0, 1, 2].map(() => fitted(RC, 'sedan').crew);
  RC.traffic = { vehicles: crews.map(crew => ({ mesh: { crew }, parked: false })) };
  const seated = () => crews.filter(c => c[0].visible).length;
  const counts = [1, 2, 3].map(() => { RC.vehicleCabins.update(); return seated(); });
  assert.deepStrictEqual(counts, [1, 2, 3]);
});

test('with no time to spare, a driver who got out is still hidden at once', () => {
  let spare = 1e12;
  const RC = cabins({ frameBudget: { run: (most, work) => work(spare) } });
  const crews = [0, 1, 2].map(() => fitted(RC, 'sedan').crew);
  RC.traffic = { vehicles: crews.map(crew => ({ mesh: { crew }, parked: false })) };
  RC.vehicleCabins.update();
  spare = -1;
  RC.traffic.vehicles.forEach(v => { v.driverOut = true; });
  RC.vehicleCabins.update();
  assert.ok(crews.every(c => !c[0].visible));
});

test('a close car is seated before the round reaches it, and no car starves', () => {
  /* no time to spare, and the close cars sit late in the list */
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 1.6, 0);
  const RC = cabins({ camera: { camera: cam }, frameBudget: { run: (most, work) => work(-1) } });
  const far = fitted(RC, 'sedan').crew, near = fitted(RC, 'sedan').crew, nearer = fitted(RC, 'sedan').crew;
  const car = (crew, x, z) => ({ mesh: { crew, position: new THREE.Vector3(x, 0, z) }, parked: false });
  const farCar = car(far, 200, 0), nearCar = car(near, 10, 0), nearerCar = car(nearer, 0, 20);
  RC.traffic = { vehicles: [farCar, nearCar, nearerCar] };
  RC.vehicleCabins.update();
  assert(!far[0].children.length, 'the far car waits for the round');
  assert(near[0].children.length && near[0].visible, 'the close car is seated at once');
  assert(!nearer[0].children.length, 'one build when there is no time');
  RC.vehicleCabins.update();
  assert(nearer[0].children.length, 'the next close car the frame after');
  assert(!far[0].children.length, 'still no time for the far car');
  RC.vehicleCabins.update();
  assert(far[0].children.length && far[0].visible, 'the round still reaches the far car');
  nearCar.driverOut = true;
  RC.vehicleCabins.update();
  assert(!near[0].visible, 'a close driver who got out is hidden at once');
  /* a build that takes the frame's time must not keep a later car's driver */
  nearCar.driverOut = false;
  RC.vehicleCabins.update();
  const fresh = fitted(RC, 'sedan').crew;
  RC.traffic.vehicles.unshift(car(fresh, 5, 5));
  nearCar.driverOut = true;
  RC.vehicleCabins.update();
  assert(fresh[0].visible && !near[0].visible, 'hidden in the frame of a build');
});
