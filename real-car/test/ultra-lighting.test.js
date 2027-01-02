/* node --test real-car/test/ — Ultra lighting: stable close-range sun
   shadows and restrained contact shading at wall bases, all of it switched
   out and let go on every other profile. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');

function canvasStub() {
  return {
    width: 0, height: 0,
    getContext: kind => kind === '2d' ? {
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {},
      fillStyle: null
    } : null
  };
}

const ULTRA = { mode: 'ultra', scale: 1, shadows: 'high', fineShadows: true, fineTextures: false, nativeClarity: true };
const HIGH = { mode: 'manual', scale: 1, shadows: 'high', fineShadows: false, fineTextures: false, nativeClarity: false };

function home(THREE, x, z, outline) {
  const shell = new THREE.Object3D();
  shell.position.set(x, 0, z);
  shell.userData.plan = { floorY: 0, outline: outline || [[-4.7, 4], [4.7, 4], [4.7, -4], [-4.7, -4]] };
  shell.userData.floorY = 0;
  shell.updateMatrixWorld(true);
  return { shell: shell };
}

/* homes: an array of [x, z] positions to place cottage outlines at */
function boot(homes, groundHeight) {
  const context = vm.createContext({ console: { warn() {}, log() {} } });
  context.window = context;
  context.document = { createElement: () => canvasStub() };
  loadScript.run(read('js/vendor/three.min.js'), context);
  const THREE = context.THREE;
  loadScript.run(read('js/shadow-stability.js'), context);
  loadScript.run(read('js/ultra-lighting.js'), context);
  const RC = context.RC;
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xfff1de, 3.0);
  sun.position.set(70, 110, 45);
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.left = -130; sun.shadow.camera.right = 130;
  sun.shadow.camera.top = 130; sun.shadow.camera.bottom = -130;
  sun.shadow.camera.near = 20; sun.shadow.camera.far = 320;
  sun.shadow.normalBias = 0.10;
  scene.add(sun);
  scene.add(sun.target);
  RC.core = { sun: sun, scene: scene };
  RC.car = { groundHeight: groundHeight || (() => 0) };
  RC.data = { atmosphere: { sun: { shadowNormalBias: 0.10 } } };
  RC.homes = { list: (homes || []).map(h => home(THREE, h[0], h[1])) };
  return { RC, THREE, scene, sun, context, makeHome: (x, z) => home(THREE, x, z) };
}

function contact(scene) {
  return scene.children.find(o => o.name === 'ultra-contact') || null;
}

test('Ultra builds one merged contact mesh and tightens the sun bias', () => {
  const { RC, THREE, scene, sun } = boot([[10, 20]]);
  RC.ultraLighting.apply(ULTRA);
  assert.strictEqual(RC.ultraLighting.on, true);
  assert.strictEqual(sun.shadow.normalBias, 0.06, 'tighter than the atmosphere 0.10');
  const mesh = contact(scene);
  assert.ok(mesh, 'contact mesh in the scene');
  assert.strictEqual(mesh.matrixAutoUpdate, false);
  assert.strictEqual(mesh.geometry.attributes.position.count, 32, '4 edges x 2 quads x 4 vertices');
  assert.strictEqual(mesh.geometry.index.count, 48);
  assert.strictEqual(mesh.geometry.groups.length, 2, 'wall and ground groups');
  const mats = mesh.material;
  assert.strictEqual(mats.length, 2);
  assert.strictEqual(mats[0].opacity, 0.30);
  assert.strictEqual(mats[1].opacity, 0.26);
  mats.forEach(m => {
    assert.strictEqual(m.transparent, true);
    assert.strictEqual(m.depthWrite, false, 'writes no depth: cannot halo glass or smoke');
    assert.strictEqual(m.fog, false, 'no distance fog on the contact');
    assert.strictEqual(m.side, THREE.DoubleSide);
    assert.ok(m.map, 'gradient texture');
  });
  assert.strictEqual(mats[0].map, mats[1].map, 'one texture shared by both groups');
  const uv = mesh.geometry.attributes.uv;
  assert.strictEqual(uv.getY(0), 0, 'wall bottom is the dark end of the gradient');
  assert.strictEqual(uv.getY(2), 1, 'wall top is clear');
});

test('contact quads hug the outside of the walls, on the real ground', () => {
  const { RC, scene } = boot([[0, 0]]);
  RC.ultraLighting.apply(ULTRA);
  const pos = contact(scene).geometry.attributes.position;
  /* the first outline edge is the front wall (z = +4), outward +z */
  assert.ok(Math.abs(pos.getX(0) - -4.7) < 1e-6);
  assert.ok(Math.abs(pos.getZ(0) - 4.02) < 1e-6, 'wall quad lifted just outside the wall, not inside');
  assert.ok(Math.abs(pos.getY(0) - 0.02) < 1e-6, 'on the ground plus the lift');
  assert.ok(Math.abs(pos.getZ(16) - 4.02) < 1e-6, 'ground quad starts at the wall');
  assert.ok(Math.abs(pos.getZ(18) - 4.7) < 1e-6, 'ground quad reaches 0.7 m out from the wall');
});

test('the strip follows the ground height the game reports', () => {
  const { RC, scene } = boot([[0, 0]], () => -0.3);
  RC.ultraLighting.apply(ULTRA);
  const pos = contact(scene).geometry.attributes.position;
  assert.ok(Math.abs(pos.getY(0) - -0.28) < 1e-6, 'wall base on the sampled ground');
  assert.ok(Math.abs(pos.getY(18) - -0.28) < 1e-6, 'ground quad outer corner too');
});

test('update snaps sun and target onto the texel grid without changing the light', () => {
  const { RC, THREE, sun } = boot([[10, 20]]);
  RC.ultraLighting.apply(ULTRA);
  const s = 260 / 4096;
  sun.target.position.set(1.234, 0, 5.678);
  sun.position.set(71.234, 110, 50.678);
  const dir = sun.position.clone().sub(sun.target.position).normalize();
  const before = sun.target.position.clone();
  RC.ultraLighting.update();
  const moved = sun.target.position.clone().sub(before);
  assert.ok(Math.abs(moved.dot(dir)) < 1e-9, 'offset lies in the light plane');
  assert.ok(moved.length() <= s * Math.SQRT2 / 2 + 1e-9, 'at most half a texel per axis');
  const dirAfter = sun.position.clone().sub(sun.target.position).normalize();
  assert.ok(dirAfter.distanceTo(dir) < 1e-9, 'light direction preserved');
  /* on the grid now: running update again with no raw move changes nothing */
  const grid = sun.target.position.clone();
  RC.ultraLighting.update();
  assert.ok(sun.target.position.distanceTo(grid) < 1e-9, 'idempotent on the grid');
  /* a raw move smaller than half a texel snaps back to the same texel:
     the shadow map cannot swim under a slow drive */
  const proj = v => v.clone().sub(dir.clone().multiplyScalar(v.dot(dir)));
  const g1 = proj(sun.target.position);
  const delta = new THREE.Vector3(0.01, 0, -0.008);
  sun.target.position.add(delta);
  sun.position.add(delta);
  RC.ultraLighting.update();
  assert.ok(proj(sun.target.position).distanceTo(g1) < 1e-9, 'sub-texel move keeps the same texel');
  const dirFinal = sun.position.clone().sub(sun.target.position).normalize();
  assert.ok(dirFinal.distanceTo(dir) < 1e-9, 'direction still preserved');
});

test('update keeps the Ultra bias against atmosphere re-applies and eases contact at night', () => {
  const { RC, scene, sun } = boot([[10, 20]]);
  RC.ultraLighting.apply(ULTRA);
  const mesh = contact(scene);
  sun.shadow.normalBias = 0.10;             /* the atmosphere re-applied its own */
  sun.intensity = 3;
  RC.ultraLighting.update();
  assert.strictEqual(sun.shadow.normalBias, 0.06, 'Ultra bias re-asserted');
  assert.ok(Math.abs(mesh.material[0].opacity - 0.30) < 1e-9, 'full contact by day');
  sun.intensity = 0.3;                       /* night */
  RC.ultraLighting.update();
  assert.ok(Math.abs(mesh.material[0].opacity - 0.30 * 0.35) < 1e-9, 'restrained trace at night');
  assert.ok(Math.abs(mesh.material[1].opacity - 0.26 * 0.35) < 1e-9);
  sun.intensity = 0;
  RC.ultraLighting.update();
  assert.ok(Math.abs(mesh.material[0].opacity - 0.30 * 0.35) < 1e-9, 'the night floor holds');
});

test('leaving Ultra disposes mesh, materials and texture and restores the atmosphere bias', () => {
  const { RC, scene, sun } = boot([[10, 20]]);
  RC.ultraLighting.apply(ULTRA);
  const mesh = contact(scene);
  let geoDisposed = false, matDisposed = 0, texDisposed = false;
  mesh.geometry.addEventListener('dispose', () => { geoDisposed = true; });
  mesh.material.forEach(m => {
    m.addEventListener('dispose', () => { matDisposed++; });
    m.map.addEventListener('dispose', () => { texDisposed = true; });
  });
  RC.ultraLighting.apply(HIGH);
  assert.strictEqual(RC.ultraLighting.on, false);
  assert.strictEqual(contact(scene), null, 'mesh removed from the scene');
  assert.ok(geoDisposed, 'geometry disposed');
  assert.strictEqual(matDisposed, 2, 'both materials disposed');
  assert.ok(texDisposed, 'gradient texture disposed');
  assert.strictEqual(sun.shadow.normalBias, 0.10, 'back to the atmosphere value');
  RC.ultraLighting.apply(HIGH);
  assert.strictEqual(RC.ultraLighting.on, false, 'idempotent');
  assert.strictEqual(sun.shadow.normalBias, 0.10);
  RC.ultraLighting.apply(ULTRA);
  assert.strictEqual(RC.ultraLighting.on, true);
  assert.ok(contact(scene), 'mesh rebuilt on re-entry');
  assert.strictEqual(sun.shadow.normalBias, 0.06);
});

test('no homes means no mesh and no crash; homes that arrive later get their contact', () => {
  const { RC, scene, sun, makeHome } = boot([]);
  RC.ultraLighting.apply(ULTRA);
  assert.strictEqual(RC.ultraLighting.on, true);
  assert.strictEqual(contact(scene), null, 'nothing to draw yet');
  assert.strictEqual(sun.shadow.normalBias, 0.06);
  for (let i = 0; i < 59; i++) RC.ultraLighting.update();
  assert.strictEqual(contact(scene), null);
  RC.homes.list.push(makeHome(10, 20));
  RC.ultraLighting.update();                 /* frame 60: the rebuild check */
  assert.ok(contact(scene), 'built once a home exists');
});

test('glass, smoke and sky are never touched', () => {
  const { RC, THREE, scene } = boot([[10, 20]]);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.25 }));
  const smoke = new THREE.Points(new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ transparent: true, opacity: 0.5 }));
  scene.add(glass); scene.add(smoke);
  scene.background = new THREE.Color(0x9ec4e4);
  RC.ultraLighting.apply(ULTRA);
  for (let i = 0; i < 5; i++) RC.ultraLighting.update();
  assert.strictEqual(glass.material.opacity, 0.25);
  assert.strictEqual(glass.material.transparent, true);
  assert.strictEqual(glass.visible, true);
  assert.strictEqual(glass.castShadow, false);
  assert.strictEqual(smoke.material.opacity, 0.5);
  assert.strictEqual(smoke.visible, true);
  assert.strictEqual(scene.background.getHex(), 0x9ec4e4);
  assert.strictEqual(scene.fog, null, 'no distance fog added');
  assert.strictEqual(contact(scene).material[0].depthWrite, false,
    'contact writes no depth over glass or smoke');
});

/* the real core.js on a stub renderer, with any further scripts it may use */
function bootCore(scripts) {
  const rafCalls = [];
  const context = vm.createContext({ console: { warn() {}, log() {} } });
  context.window = context;
  context.window.location = { search: '', hash: '' };
  context.window.devicePixelRatio = 1;
  context.window.innerWidth = 1280;
  context.window.innerHeight = 720;
  context.window.addEventListener = () => {};
  context.document = { hidden: false, createElement: () => canvasStub(), addEventListener() {} };
  context.performance = { now: () => 1000 };
  context.requestAnimationFrame = fn => { rafCalls.push(fn); return rafCalls.length; };
  loadScript.run(read('js/vendor/three.min.js'), context);
  const THREE = context.THREE;
  const rendered = [];
  function FakeRenderer() {
    this.domElement = { addEventListener() {} };
    this.shadowMap = {};
    this.capabilities = { maxTextureSize: 8192, getMaxAnisotropy: () => 16 };
    this.info = { programs: [] };
    this.outputColorSpace = '';
    this._ratio = 1;
  }
  FakeRenderer.prototype.setPixelRatio = function (v) { this._ratio = v; };
  FakeRenderer.prototype.getPixelRatio = function () { return this._ratio; };
  FakeRenderer.prototype.setSize = function () {};
  FakeRenderer.prototype.render = function (scene, cam) { rendered.push([scene, cam]); };
  THREE.WebGLRenderer = FakeRenderer;
  loadScript.run(read('js/core.js'), context);
  (scripts || []).forEach(f => loadScript.run(read(f), context));
  loadScript.run(read('js/shadow-stability.js'), context);
  loadScript.run(read('js/ultra-lighting.js'), context);
  const RC = context.RC;
  let listener = null;
  let effective = Object.assign({}, HIGH);
  RC.graphicsQuality = {
    init() {}, sample() {}, preset: null,
    get effective() { return effective; },
    onChange(fn) { listener = fn; fn(effective); }
  };
  RC.homes = { list: [home(THREE, 10, 20)] };
  RC.car = { groundHeight: () => 0 };
  RC.data = { atmosphere: { sun: { shadowNormalBias: 0.10 } } };
  RC.app = { getState: () => 'play' };
  RC.camera = { camera: new THREE.PerspectiveCamera() };
  RC.core.init({ appendChild() {} });
  return { RC, rafCalls, rendered, listening: () => !!listener,
    choose(detail) { effective = Object.assign({}, detail); listener(effective); } };
}

test('core.js applies the module on profile changes and updates it every frame', () => {
  const core = bootCore();
  const { RC, rafCalls, rendered } = core;
  assert.ok(core.listening(), 'core registered its quality listener');
  assert.strictEqual(RC.ultraLighting.on, false, 'the starting profile keeps nothing');
  assert.strictEqual(contact(RC.core.scene), null);
  core.choose(ULTRA);
  assert.strictEqual(RC.ultraLighting.on, true, 'applyQuality switched Ultra on');
  assert.ok(contact(RC.core.scene), 'contact mesh built on the real core scene');
  assert.strictEqual(RC.core.sun.shadow.normalBias, 0.06);
  assert.strictEqual(RC.core.sun.shadow.mapSize.x, 6144, 'core gave Ultra its fine map, small enough to keep the picture');
  let updates = 0;
  const realUpdate = RC.ultraLighting.update;
  RC.ultraLighting.update = function () { updates++; return realUpdate.apply(this, arguments); };
  RC.core.start(() => true);
  assert.strictEqual(rafCalls.length, 1);
  rafCalls[0](1016);
  assert.strictEqual(updates, 1, 'frame called the module update before rendering');
  assert.strictEqual(rendered.length, 1, 'frame rendered');
  /* lowering the profile, as when driving into the garage on Laptop */
  core.choose({ mode: 'laptop', scale: 0.5, shadows: 'low', fineShadows: false, fineTextures: false, nativeClarity: false });
  assert.strictEqual(RC.ultraLighting.on, false);
  assert.strictEqual(contact(RC.core.scene), null, 'every allocation let go');
  assert.strictEqual(RC.core.sun.shadow.normalBias, 0.10, 'bias back to the atmosphere');
});

test('a heavy change still waiting its turn is dropped when the player switches back', () => {
  const core = bootCore(['js/quality-schedule.js']);
  const { RC, rafCalls } = core;
  RC.core.start(() => true);
  core.choose(ULTRA);
  core.choose(HIGH);          /* before a quiet frame had its turn */
  for (let i = 1; i <= 8; i++) rafCalls[i - 1](1000 + i * 16);
  assert.strictEqual(RC.core.sun.shadow.mapSize.x, 4096, 'no fine map on High');
  assert.strictEqual(RC.ultraLighting.on, false);
});

test('no wall strip hangs across the front door', () => {
  const { RC, scene } = boot([[0, 0]]);
  RC.homes.list[0].shell.userData.plan.front = { x: 0.2, z: 4 };
  RC.ultraLighting.apply(ULTRA);
  const pos = contact(scene).geometry.attributes.position;
  /* five wall stretches now: the front edge is two, ending beside the door */
  assert.strictEqual(pos.count, 40);
  assert.ok(Math.abs(pos.getX(1) - (0.2 - 0.55)) < 1e-6, 'stops left of the door');
  assert.ok(Math.abs(pos.getX(4) - (0.2 + 0.55)) < 1e-6, 'starts again right of it');
});

test('a broken home loses its strips, and gets them back when repaired', () => {
  const { RC, scene } = boot([[0, 0], [30, 0]]);
  const holes = [];
  RC.vehicleBreach = { gaps: h => h === RC.homes.list[0] ? holes : [] };
  RC.ultraLighting.apply(ULTRA);
  const mesh = contact(scene), materials = mesh.material;
  const count = () => mesh.geometry.attributes.position.count;
  const look = () => { for (let i = 0; i < 30; i++) RC.ultraLighting.update(); };
  assert.strictEqual(count(), 64);
  holes.push({});
  look();
  assert.strictEqual(count(), 32, 'rammed: only the whole home is shaded');
  RC.buildingDamage = { fallen: () => true, openings: () => null };
  look();
  assert.strictEqual(mesh.visible, false, 'nothing left standing');
  delete RC.buildingDamage;
  holes.length = 0;
  look();
  assert.strictEqual(mesh.visible, true);
  assert.strictEqual(count(), 64, 'repaired');
  assert.strictEqual(mesh.material, materials, 'same materials: no new shader');
});
