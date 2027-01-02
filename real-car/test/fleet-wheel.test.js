'use strict';
/* node --test real-car/test/fleet-wheel.test.js — the steering wheel every
 * family cabin draws must be the round, full-size rim its place() promises
 * the driver's hands, after all the fitting transforms, and it must stay
 * that way through steering. The starter keeps its own narrowed wheel. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

let shared = null;
function game() {
  if (shared) return shared;
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail',
    'models/sedan', 'models/boost-dial', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim',
    'models/fitted-cabin', 'models/road-cars', 'models/street-variants', 'models/vehicle-access',
    'models/sedan-parts', 'models/vehicles', 'models/emergency-seats', 'models/fleet-cabins']) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  context.RC.car = { state: { gear: 1, cvt: false, handbrake: false } };
  return shared = context;
}

const KINDS = ['sedan', 'hatch', 'coupe', 'estate', 'cruiser', 'van', 'ambulance'];

/* the rim centre circle as the cabin draws it: sampled through the spin
 * group's own world matrix (weld merges the torus meshes, so the geometry
 * cannot be found by type), measured back in the cabin model's metres */
function rimShape(THREE, RC, spin, model) {
  const R = RC.models.cockpit.rim.r, tilt = RC.models.cockpit.rim.tilt;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  model.updateWorldMatrix(true, true);
  const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const center = spin.getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel);
  let semiX = 0, semiP = 0, offPlane = 0;
  const pts = [];
  for (let i = 0; i < 144; i++) {
    const a = i / 144 * Math.PI * 2;
    const w = new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0).applyMatrix4(spin.matrixWorld);
    const p = w.applyMatrix4(toModel);
    pts.push(p.clone());
    const dx = p.x - center.x, dy = p.y - center.y, dz = p.z - center.z;
    semiX = Math.max(semiX, Math.abs(dx));
    semiP = Math.max(semiP, Math.abs(dy * ct + dz * st));
    offPlane = Math.max(offPlane, Math.abs(-dy * st + dz * ct));
  }
  return { center, semiX, semiP, offPlane, pts, R, tilt };
}

function fleetCabin(RC, kind) {
  const root = RC.models.vehicles[kind](0x8c3a3a);
  RC.models.sedanParts.attachRoad(root);
  const cabin = RC.models.fleetCabins.fit(root);
  assert.ok(cabin, kind + ' fits a cabin');
  root.updateMatrixWorld(true);
  return { root, cabin, model: cabin.model, spin: cabin.fitted.wheel };
}

/* apparent size through a camera sitting at the cabin's own eye anchor,
 * looking along the model's -Z, at a fixed viewport */
function apparent(THREE, RC, model, eye, pts) {
  const cam = new THREE.PerspectiveCamera(62, 1280 / 720, 0.01, 100);
  cam.position.set(eye.x, eye.y, eye.z);
  cam.lookAt(eye.x, eye.y, eye.z - 1);
  cam.updateMatrixWorld(true);
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of pts) {
    const v = p.clone().project(cam);
    const x = (v.x * 0.5 + 0.5) * 1280, y = (-v.y * 0.5 + 0.5) * 720;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { pxW: maxX - minX, pxH: maxY - minY };
}

function starterWheel(RC, THREE) {
  const packed = RC.models.sedan({});
  const model = RC.models.sedanParts.attach(packed).doorLeft.parent;
  const fitted = RC.fittedCabin.fit(model);
  assert.ok(fitted && fitted.wheel, 'the starter carries its cockpit wheel');
  packed.updateMatrixWorld(true);
  return { model, spin: fitted.wheel, eye: RC.fittedCabin.anchors.eye };
}

test('every family rim is round, full-size and where place() promises the hands', () => {
  const { RC, THREE } = game();
  for (const kind of KINDS) {
    const { root, cabin, model, spin } = fleetCabin(RC, kind);
    const placed = RC.models.fleetCabins.place(root);
    const shape = rimShape(THREE, RC, spin, model);
    const r = placed.rim.r;
    assert.ok(shape.offPlane < 1e-6, kind + ': the rim lies in its tilted plane');
    assert.ok(Math.abs(shape.semiX - shape.semiP) < 1e-3,
      kind + ': round after the fitting transforms, not ' + shape.semiX.toFixed(4) + ' x ' + shape.semiP.toFixed(4));
    assert.ok(Math.abs(shape.semiX - r) < 1e-3 && Math.abs(shape.semiP - r) < 1e-3,
      kind + ': the drawn rim matches the radius place() gives the hands (' + r.toFixed(4) + ')');
    assert.ok(Math.abs(shape.center.x - placed.rim.x) < 1e-6 &&
      Math.abs(shape.center.y - placed.rim.y) < 1e-6 &&
      Math.abs(shape.center.z - placed.rim.z) < 1e-6,
      kind + ': the rim centre is the anchor the hands reach for');
    if (kind === 'van') assert.ok(r > RC.models.cockpit.rim.r, 'van: keeps its larger wheel');
    else assert.ok(Math.abs(r - RC.models.cockpit.rim.r) < 1e-9,
      kind + ': full-size like the shared cockpit wheel, not ' + r.toFixed(4));
    RC.models.fleetCabins.dispose(root);
  }
});

test('the rim stays round and on its anchor through steering', () => {
  const { RC, THREE } = game();
  for (const kind of KINDS) {
    const { root, cabin, model, spin } = fleetCabin(RC, kind);
    const placed = RC.models.fleetCabins.place(root);
    RC.models.fleetCabins.update(root, 0.9, { speed: 0, rpm: 800, odometer: 0 });
    root.updateMatrixWorld(true);
    const shape = rimShape(THREE, RC, spin, model);
    assert.ok(Math.abs(shape.semiX - shape.semiP) < 1e-3 &&
      Math.abs(shape.semiP - placed.rim.r) < 1e-3,
      kind + ': a turned wheel is still the same round rim');
    assert.ok(Math.abs(shape.center.x - placed.rim.x) < 1e-6 &&
      Math.abs(shape.center.y - placed.rim.y) < 1e-6 &&
      Math.abs(shape.center.z - placed.rim.z) < 1e-6,
      kind + ': steering spins the rim about its own centre');
    RC.models.fleetCabins.dispose(root);
  }
});

test('from the driver seat every family wheel reads as large as the starter', () => {
  const { RC, THREE } = game();
  const starter = starterWheel(RC, THREE);
  const sShape = rimShape(THREE, RC, starter.spin, starter.model);
  const sApp = apparent(THREE, RC, starter.model, starter.eye, sShape.pts);
  /* the starter keeps the wheel its own body fit gave it: not enlarged */
  assert.ok(Math.abs(sShape.semiP - RC.models.cockpit.rim.r) < 1e-6, 'starter: full height');
  for (const kind of ['sedan', 'hatch', 'coupe', 'estate']) {
    const { root, cabin, model, spin } = fleetCabin(RC, kind);
    const shape = rimShape(THREE, RC, spin, model);
    const app = apparent(THREE, RC, model, cabin.fitted.anchors.eye, shape.pts);
    assert.ok(Math.abs(app.pxH - sApp.pxH) / sApp.pxH < 0.02,
      kind + ': as tall on screen as the starter (' + app.pxH.toFixed(1) + ' vs ' + sApp.pxH.toFixed(1) + ' px)');
    assert.ok(app.pxW >= sApp.pxW * 0.95,
      kind + ': no narrower on screen than the starter (' + app.pxW.toFixed(1) + ' vs ' + sApp.pxW.toFixed(1) + ' px)');
    RC.models.fleetCabins.dispose(root);
  }
});
