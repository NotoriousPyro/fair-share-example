/* node --test — the Ultra scene probe: one bounded cube face at a time,
 * only on Ultra, never reflecting the car itself, and materials dressed
 * with a live cube chunk rather than a cached envMap conversion. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const clock = { now: 0 };
  const calls = { targets: [], renders: [] };
  const renderer = {
    shadowMap: { autoUpdate: true },
    getRenderTarget: () => null,
    setRenderTarget: (t, f) => calls.targets.push([t, f]),
    render: (scene, cam) => calls.renders.push({ cam, carShown: context.RC.car.mesh.visible,
      city: calls.city && calls.city.value })
  };
  function material(extra) {
    return Object.assign({
      isMeshStandardMaterial: true, needsUpdate: false, userData: {},
      onBeforeCompile: null, customProgramCacheKey: undefined
    }, extra);
  }
  const prior = function (shader) { shader.uniforms.priorRan = true; };
  const paint = material({ onBeforeCompile: prior,
    customProgramCacheKey: function () { return 'paintKey'; } });
  const glass = material({ userData: { vehicleGlass: true } });
  const wheel = material();
  const meshes = [
    { isMesh: true, name: 'body-paint', material: paint },
    { isMesh: true, name: 'body', material: glass },
    { isMesh: true, name: 'wheel_FL', material: wheel }
  ];
  const carMesh = {
    visible: true,
    traverse(fn) { meshes.forEach(fn); }
  };
  const context = {
    window: null, console,
    performance: { now: () => clock.now },
    THREE: {
      LinearFilter: 1006,
      WebGLCubeRenderTarget: class {
        constructor(size, opts) {
          this.size = size; this.opts = opts; this.disposed = false;
          this.texture = { isCubeTexture: true, size };
        }
        dispose() { this.disposed = true; }
      },
      CubeCamera: class {
        constructor(near, far, target) {
          this.near = near; this.far = far; this.renderTarget = target;
          this.children = [0, 1, 2, 3, 4, 5].map(face => ({ face }));
          this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
        }
        updateMatrixWorld() {}
      }
    }
  };
  context.window = context;
  context.RC = {
    core: { renderer, scene: { name: 'scene' } },
    car: { mesh: carMesh, state: { pos: { x: 0, y: 0, z: 0 }, heading: 0 } }
  };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/ultra-reflections.js'), 'utf8'), context);
  const api = context.RC.ultraReflections;
  return { api, context, calls, clock, renderer, paint, glass, wheel, meshes, carMesh, prior };
}

const ULTRA = { mode: 'ultra', reflections: 'high' };

function fakeShader() {
  return { uniforms: {}, fragmentShader: '#include <lights_fragment_end>\nvoid main() { }' };
}

test('ultra-reflections: no pass at all unless Ultra with reflections on', () => {
  const { api, calls } = load();
  api.setQuality({ mode: 'high', reflections: 'high' });
  api.setQuality({ mode: 'ultra', reflections: 'off' });
  api.setQuality({ mode: 'laptop', reflections: 'low' });
  assert.strictEqual(api.active, false);
  assert.strictEqual(api.texture(), null);
  api.update();
  assert.strictEqual(calls.renders.length, 0, 'lower profiles render nothing');
  api.setQuality(ULTRA);
  assert.strictEqual(api.active, true);
  assert.ok(api.texture(), 'Ultra has a cube texture');
});

test('ultra-reflections: shaders are made into the probe a step a frame before its first face', () => {
  const { api, calls, context, renderer } = load();
  let left = 2;
  context.RC.firstDraw = { create: () => () => --left === 0 };
  api.setQuality(ULTRA);
  api.update();
  assert.strictEqual(left, 1, 'one step a frame');
  assert.ok(calls.targets[0][0], 'drawn into the probe, not the canvas');
  assert.strictEqual(calls.targets[1][0], null);
  assert.strictEqual(renderer.shadowMap.autoUpdate, true);
  api.update();
  assert.strictEqual(calls.renders.length, 0, 'no face until all are made');
  api.update();
  assert.strictEqual(calls.renders.length, 1);
});

test('ultra-reflections: one face per due update, round robin', () => {
  const { api, calls, clock } = load();
  api.setQuality(ULTRA);
  for (let i = 0; i < 8; i++) { clock.now += 300; api.update(); }
  assert.strictEqual(calls.renders.length, 8, 'one render per due update');
  const faces = calls.targets.filter(t => t[0]).map(t => t[1]);
  assert.deepStrictEqual(faces, [0, 1, 2, 3, 4, 5, 0, 1], 'faces round robin');
});

test('ultra-reflections: the car never sees itself, state is restored', () => {
  const { api, calls, carMesh, renderer } = load();
  api.setQuality(ULTRA);
  api.update();
  assert.strictEqual(calls.renders.length, 1);
  assert.strictEqual(calls.renders[0].carShown, false, 'car hidden during its own probe');
  assert.strictEqual(carMesh.visible, true, 'car visible again after');
  assert.strictEqual(renderer.shadowMap.autoUpdate, true, 'shadow autoUpdate restored');
});

test('ultra-reflections: a parked car re-renders only when time passed or it moved', () => {
  const { api, calls, clock, context } = load();
  api.setQuality(ULTRA);
  api.update();
  assert.strictEqual(calls.renders.length, 1);
  api.update();
  assert.strictEqual(calls.renders.length, 1, 'same instant, same place: no repeat render');
  clock.now += 300;
  api.update();
  assert.strictEqual(calls.renders.length, 2, 'parked scene refreshed after the idle interval');
  context.RC.car.state.pos.x = 2;
  api.update();
  assert.strictEqual(calls.renders.length, 3, 'driving on renders without waiting');
  context.RC.car.state.heading = 0.1;
  api.update();
  assert.strictEqual(calls.renders.length, 4, 'turning renders without waiting');
});

test('ultra-reflections: paint and glass are dressed with the live cube chunk', () => {
  const { api, paint, glass, wheel, prior } = load();
  api.setQuality(ULTRA);
  api.update();
  assert.notStrictEqual(paint.onBeforeCompile, prior, 'paint shader is wrapped');
  assert.ok(paint.customProgramCacheKey().indexOf('cityReflect|') === 0, 'cache key marks the chunk');
  assert.ok(paint.customProgramCacheKey().indexOf('paintKey') > 0, 'prior key is kept');
  const shader = fakeShader();
  paint.onBeforeCompile(shader, null);
  assert.strictEqual(shader.uniforms.priorRan, true, 'the prior wrapper still runs');
  assert.ok(shader.fragmentShader.indexOf('uniform samplerCube uCityMap;') === 0,
    'the sampler is declared in the shader source');
  assert.ok(shader.fragmentShader.indexOf('uniform float uCityStrength;') > 0);
  assert.strictEqual(shader.uniforms.uCityMap.value, api.texture(), 'the live cube is the uniform');
  assert.strictEqual(shader.uniforms.uCityStrength.value, 0.2, 'paint strength');
  assert.ok(shader.fragmentShader.indexOf('uCityMap') > 0, 'the chunk is in the shader');
  assert.ok(shader.fragmentShader.indexOf('reflectedLight.indirectSpecular') > 0);
  const gshader = fakeShader();
  glass.onBeforeCompile(gshader, null);
  assert.strictEqual(gshader.uniforms.uCityStrength.value, 0.45, 'glass strength');
  assert.strictEqual(gshader.uniforms.uCityMap, shader.uniforms.uCityMap, 'one shared cube uniform');
  assert.strictEqual(wheel.onBeforeCompile, null, 'wheels keep their own shading');
  assert.strictEqual(wheel.customProgramCacheKey, undefined);
});

test('ultra-reflections: a lower profile undresses and gives the target back', () => {
  const { api, paint, glass, prior } = load();
  api.setQuality(ULTRA);
  api.update();
  api.setQuality({ mode: 'laptop', reflections: 'off' });
  assert.strictEqual(api.active, false);
  assert.strictEqual(api.texture(), null);
  assert.strictEqual(paint.onBeforeCompile, prior, 'prior wrapper restored');
  assert.strictEqual(paint.customProgramCacheKey(), 'paintKey', 'prior cache key restored');
  assert.strictEqual(glass.onBeforeCompile, null);
  assert.strictEqual(paint.needsUpdate, true, 'materials recompile without the chunk');
});

test('ultra-reflections: the cache key keeps a prior wrapper without its own key', () => {
  const { api, context } = load();
  api.setQuality(ULTRA);
  const priorFn = function (shader) { shader.uniforms.marked = true; };
  const m = { isMeshStandardMaterial: true, needsUpdate: false, userData: {},
    onBeforeCompile: priorFn, customProgramCacheKey: undefined };
  api.dress(m, { value: 1 });
  assert.ok(m.customProgramCacheKey().indexOf('cityReflect|') === 0);
  assert.ok(m.customProgramCacheKey().indexOf('marked') > 0,
    'the prior wrapper source keeps its program distinct: ' + m.customProgramCacheKey().slice(0, 60));
  api.undress(m);
  assert.strictEqual(m.onBeforeCompile, priorFn);
  assert.strictEqual(m.customProgramCacheKey, undefined);
});

test('ultra-reflections: a material swapped in later is picked up', () => {
  const { api, context, paint } = load();
  api.setQuality(ULTRA);
  api.update();
  const late = { isMeshStandardMaterial: true, needsUpdate: false, userData: {},
    onBeforeCompile: null, customProgramCacheKey: undefined };
  context.RC.car.mesh.traverse = fn => {
    [{ isMesh: true, name: 'body-paint', material: paint },
     { isMesh: true, name: 'body-paint', material: late }].forEach(fn);
  };
  context.RC.car.state.pos.z = 3;
  api.update();
  const shader = fakeShader();
  late.onBeforeCompile(shader, null);
  assert.strictEqual(shader.uniforms.uCityStrength.value, 0.2, 'the swapped-in paint is dressed');
});

test('ultra-reflections: a new car undresses only its own dresses, not a road dress', () => {
  const { api, context, paint, prior } = load();
  api.setQuality(ULTRA);
  api.update();
  assert.notStrictEqual(paint.onBeforeCompile, null, 'car paint dressed');
  /* js/wet-roads.js dresses its road material in the same frame, before
   * the probe's own update runs */
  const road = { isMeshStandardMaterial: true, needsUpdate: false, userData: {},
    onBeforeCompile: null, customProgramCacheKey: undefined };
  api.dress(road, { value: 0.3 });
  const roadWrap = road.onBeforeCompile;
  /* the car changes: scan must let go of the old car's paint only */
  context.RC.car.mesh = { visible: true, traverse() {} };
  context.RC.car.state.pos.x = 5;
  api.update();
  assert.strictEqual(paint.onBeforeCompile, prior, 'old car paint undressed to its prior wrapper');
  assert.strictEqual(road.onBeforeCompile, roadWrap, 'the road dress survives the car change');
});
test('ultra-reflections: every dress takes a fresh program key', () => {
  const { api, paint } = load();
  api.setQuality(ULTRA);
  api.update();
  const first = paint.customProgramCacheKey();
  api.setQuality({ mode: 'laptop', reflections: 'off' });
  api.setQuality(ULTRA);
  api.update();
  const second = paint.customProgramCacheKey();
  assert.notStrictEqual(second, first, 'a re-dress must not reuse the old program key');
  assert.ok(second.indexOf('cityReflect|') === 0);
});

test('ultra-reflections: a wrapper replaced from outside is dressed again', () => {
  const { api, context, paint } = load();
  api.setQuality(ULTRA);
  api.update();
  const mine = paint.onBeforeCompile;
  /* the colormap swap replaces onBeforeCompile behind our back */
  const foreign = function (shader) { shader.uniforms.foreign = true; };
  paint.onBeforeCompile = foreign;
  context.RC.car.state.pos.x = 4;
  api.update();
  assert.notStrictEqual(paint.onBeforeCompile, foreign, 'the foreign wrapper is wrapped again');
  assert.notStrictEqual(paint.onBeforeCompile, mine, 'a fresh wrapper with a fresh key');
  const shader = fakeShader();
  paint.onBeforeCompile(shader, null);
  assert.strictEqual(shader.uniforms.foreign, true, 'the foreign wrapper still runs inside');
  assert.ok(shader.uniforms.uCityMap, 'and the city uniforms are back');
});

test('ultra-reflections: nothing samples the cube while it is drawn into', () => {
  const { api, calls, paint } = load();
  api.setQuality(ULTRA);
  const shader = fakeShader();
  api.dress(paint, { value: 0.2 });
  paint.onBeforeCompile(shader, null);
  calls.city = shader.uniforms.uCityMap;
  api.update();
  assert.strictEqual(calls.renders[0].city, null, 'unbound during the probe');
  assert.strictEqual(calls.city.value, api.texture(), 'bound again after');
});

test('ultra-reflections: dressed again round another wrapper, the chunk is there once', () => {
  const { api, paint } = load();
  api.setQuality(ULTRA);
  api.dress(paint, { value: 0.2 });
  const dressed = paint.onBeforeCompile;
  paint.onBeforeCompile = shader => dressed.call(paint, shader);
  api.dress(paint, { value: 0.2 });
  const shader = fakeShader();
  paint.onBeforeCompile(shader, null);
  assert.strictEqual(shader.fragmentShader.split('uniform samplerCube').length, 2, 'declared once');
});
