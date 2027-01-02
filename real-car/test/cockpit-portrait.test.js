'use strict';
/* The seated view on a phone held upright frames the whole instrument
 * cluster — the turbo pod at its right end included, with a small margin —
 * while desktop and landscape screens keep their framing and the driver's
 * eye stays where it was. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game(files, width, height) {
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, performance: { now: () => Date.now() },
    innerWidth: width, innerHeight: height, addEventListener() {},
    document: { createElement: () => ({ getContext: () => ctx }), addEventListener() {},
      body: { matches: () => false }, querySelectorAll: () => [], pointerLockElement: null } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of files) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  return context;
}

const FLEET = ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail',
  'models/sedan', 'models/boost-dial', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim',
  'models/fitted-cabin', 'models/road-cars', 'models/street-variants', 'models/vehicle-access',
  'models/sedan-parts', 'models/vehicles', 'models/emergency-seats', 'models/fleet-cabins',
  'data/tuning', 'camera'];
const STARTER = ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail',
  'models/sedan', 'models/boost-dial', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim',
  'models/fitted-cabin', 'data/tuning', 'camera'];

/* the pod's furthest right angle from the eye, in the model's frame */
function podRight(RC, THREE, model, eye) {
  const pod = model.getObjectByName('cockpit-boost');
  assert.ok(pod, 'the cabin has the boost pod');
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let right = -Infinity;
  pod.traverse(o => {
    if (!o.isMesh) return;
    const at = o.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
      const p = model.worldToLocal(v.clone());
      const fwd = eye.z - p.z;               /* cars face -Z */
      if (fwd > 0.05) right = Math.max(right, Math.atan2(p.x - eye.x, fwd));
    }
  });
  return right;
}

/* boot the real camera in cockpit mode and read the framed window */
function frame(context, mesh, seatEye) {
  const { RC, THREE } = context;
  const resize = [];
  RC.core.onResize = fn => resize.push(fn);
  RC.core.renderer = null;
  RC.save = { load: () => ({}) };
  RC.player = { state: { mode: 'driving', car: mesh ? { mesh } : null } };
  const carState = { pos: new THREE.Vector3(0, 0, 0), heading: 0, speed: 0, seatEye };
  RC.car = { state: carState, setCockpitView() {} };
  RC.camera.init();
  RC.camera.setMode('cockpit');
  RC.camera.snap(carState);
  for (let i = 0; i < 5; i++) RC.camera.update(1 / 60, carState);
  const read = () => {
    const cam = RC.camera.camera, m = cam.projectionMatrix.elements;
    return { fov: cam.fov, left: Math.atan((m[8] - 1) / m[0]), right: Math.atan((m[8] + 1) / m[0]),
      shift: m[8], eye: cam.position.clone() };
  };
  /* rotate the phone: the window changes size, the resize handlers run */
  const turn = (w, h) => {
    context.innerWidth = w;
    context.innerHeight = h;
    resize.forEach(fn => fn());
    for (let i = 0; i < 5; i++) RC.camera.update(1 / 60, carState);
    return read();
  };
  return { read, turn };
}

const MARGIN = 0.02;   /* rad beyond the bezel: a small margin */

test('a phone held upright frames the whole turbo pod in every family cabin', () => {
  const context = game(FLEET, 390, 844);
  const { RC, THREE } = context;
  for (const kind of ['sedan', 'hatch', 'coupe', 'estate', 'cruiser', 'van', 'ambulance']) {
    const root = RC.models.vehicles[kind](0x8c3a3a);
    const body = root.getObjectByName('body'), model = body.parent;
    const cabin = RC.models.fleetCabins.fit(root);
    const e = cabin.fitted.anchors.eye;
    const eye = new THREE.Vector3(e.x, e.y, e.z);
    const need = podRight(RC, THREE, model, eye);
    const f = frame(context, root, null).read();
    assert.ok(f.right >= need + MARGIN, kind + ': the frame reaches ' + f.right.toFixed(3) +
      ' rad right, the pod needs ' + need.toFixed(3));
    assert.ok(f.left <= -0.39, kind + ': the left edge holds at ' + f.left.toFixed(3) + ' rad');
    RC.models.fleetCabins.dispose(root);
  }
});

test('the starter cabin frames its pod on a phone held upright', () => {
  const context = game(STARTER, 390, 844);
  const { RC, THREE } = context;
  for (const model of Object.values(RC.assets.models)) model.tex = null;
  const car = RC.models.sedan();
  let glass;
  car.traverse(o => { if (o.isMesh && o.name === 'body') glass = o; });
  const model = glass.parent.parent;
  RC.fittedCabin.fit(model);
  const e = RC.fittedCabin.anchors.eye;
  const eye = new THREE.Vector3(e.x, e.y, e.z);
  const need = podRight(RC, THREE, model, eye);
  const f = frame(context, null, { x: e.x, y: e.y, z: e.z }).read();
  assert.ok(f.right >= need + MARGIN, 'starter: the frame reaches ' + f.right.toFixed(3) +
    ' rad right, the pod needs ' + need.toFixed(3));
  assert.ok(f.left <= -0.39, 'starter: the left edge holds at ' + f.left.toFixed(3) + ' rad');
  assert.ok(f.eye.distanceTo(eye) < 0.01, 'starter: the eye stays at ' +
    f.eye.toArray().map(n => n.toFixed(3)).join(',') + ' against ' +
    eye.toArray().map(n => n.toFixed(3)).join(','));
});

test('desktop and landscape keep their framing, and rotation restores the portrait frame', () => {
  const context = game(STARTER, 390, 844);
  const { RC, THREE } = context;
  for (const model of Object.values(RC.assets.models)) model.tex = null;
  const car = RC.models.sedan();
  let glass;
  car.traverse(o => { if (o.isMesh && o.name === 'body') glass = o; });
  const model = glass.parent.parent;
  RC.fittedCabin.fit(model);
  const e = RC.fittedCabin.anchors.eye;
  const view = frame(context, null, { x: e.x, y: e.y, z: e.z });
  const portrait = view.read();
  assert.ok(portrait.shift !== 0, 'portrait widens to the right');

  const land = view.turn(844, 390);
  assert.strictEqual(land.fov, 62, 'landscape keeps the plain lens: ' + land.fov);
  assert.strictEqual(land.shift, 0, 'landscape keeps a symmetric frame');
  const desk = view.turn(1280, 720);
  assert.strictEqual(desk.fov, 62, 'desktop keeps the plain lens: ' + desk.fov);
  assert.strictEqual(desk.shift, 0, 'desktop keeps a symmetric frame');
  const back = view.turn(390, 844);
  assert.ok(back.shift !== 0, 'rotating back to portrait widens again');
  assert.ok(Math.abs(back.right - portrait.right) < 0.001, 'the portrait frame returns');
});
