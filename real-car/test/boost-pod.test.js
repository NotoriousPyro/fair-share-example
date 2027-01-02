'use strict';
/* The turbo's boost pod stays round, inside the glass and in sight from
 * the driver's eye in every cabin a turbo can be fitted to. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game(files) {
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of files) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  context.RC.car = { state: { gear: 1, cvt: false, handbrake: false } };
  return context;
}

const FLEET = ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail',
  'models/sedan', 'models/boost-dial', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim',
  'models/fitted-cabin', 'models/road-cars', 'models/street-variants', 'models/vehicle-access',
  'models/sedan-parts', 'models/vehicles', 'models/emergency-seats', 'models/fleet-cabins'];
const STARTER = ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail',
  'models/sedan', 'models/boost-dial', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim',
  'models/fitted-cabin'];

/* the pod, its vertices in the model's metres and in its own frame, and
   the dial's radius */
function podPoints(RC, THREE, model) {
  const pod = model.getObjectByName('cockpit-boost');
  assert.ok(pod, 'the cabin has the boost pod');
  model.updateMatrixWorld(true);
  let r = 0;
  pod.traverse(o => { if (o.userData && o.userData.radius) r = o.userData.radius; });
  assert.ok(r > 0, 'the pod holds a dial');
  const pts = [], local = [], v = new THREE.Vector3();
  pod.traverse(o => {
    if (!o.isMesh) return;
    const at = o.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
      local.push(pod.worldToLocal(v.clone()));
      pts.push(model.worldToLocal(v.clone()));
    }
  });
  return { pod, pts, local, r };
}

function checkPod(RC, THREE, model, eye, label) {
  const { pod, pts, local, r } = podPoints(RC, THREE, model);
  /* round in its own frame: the cabin chain scales x per family, so the
     model's metres would shrink every dial alike; pressed flat against
     the glass the height collapses towards half */
  const box = new THREE.Box3().setFromPoints(local), size = box.getSize(new THREE.Vector3());
  assert.ok(size.y >= 2.5 * r, label + ': pod keeps its height ' + size.y.toFixed(3) +
    ' m against ' + (2.5 * r).toFixed(3) + ' m of round instrument');
  assert.ok(size.x >= 2.1 * r, label + ': pod keeps its width ' + size.x.toFixed(3) +
    ' m against ' + (2.1 * r).toFixed(3) + ' m');
  /* inside the glass: no vertex above the pane at its own x, z */
  const screen = model.userData.screen;
  let worst = -Infinity, where = null;
  for (const p of pts) {
    const over = p.y - RC.fittedCabin.underGlass(p.x, p.z, screen);
    if (over > worst) { worst = over; where = p; }
  }
  assert.ok(worst <= 0.001, label + ': pod inside the glass, worst vertex ' + worst.toFixed(3) +
    ' m over at ' + where.toArray().map(n => n.toFixed(2)).join(', '));
  /* in sight: the eye sees the whole scale (the rim circle) and the needle
     through its sweep, over the rim and the dash roll; the foot may stay
     buried in the dash */
  let dial = null;
  pod.traverse(o => { if (o.userData && o.userData.needle) dial = o; });
  assert.ok(dial, label + ': the pod holds its dial');
  const seen = [];
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    seen.push(dial.localToWorld(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0.003)));
  }
  for (const th of [2.3, 1.15, 0, -1.15, -2.3]) {
    seen.push(dial.localToWorld(new THREE.Vector3(-Math.sin(th) * 0.9 * r, Math.cos(th) * 0.9 * r, 0.004)));
  }
  seen.push(dial.localToWorld(new THREE.Vector3(0, 0, 0.005)));
  const face = seen.map(p => model.worldToLocal(p.clone()));
  const dash = model.getObjectByName('cockpit-dashboard');
  const targets = [];
  ['cockpit-wheel', 'cockpit-frame', 'cockpit-dashboard'].forEach(n => {
    const o = model.getObjectByName(n);
    if (o) o.traverse(m => {
      if (m.isMesh && !isUnder(m, pod)) targets.push(m);
    });
  });
  /* the cabin's meshes do not raycast by design (no bullets, no dents):
     give them theirs back for this look, from both sides */
  targets.forEach(m => {
    m.raycast = THREE.Mesh.prototype.raycast;
    if (m.material) m.material.side = THREE.DoubleSide;
  });
  const from = model.localToWorld(eye.clone());
  let blocked = null;
  for (const p of face) {
    const to = model.localToWorld(p.clone());
    const dir = to.clone().sub(from), far = dir.length();
    dir.normalize();
    const hit = new THREE.Raycaster(from, dir, 0, far - 0.02).intersectObjects(targets, false)[0];
    if (hit) { blocked = { p, hit }; break; }
  }
  assert.ok(!blocked, label + ': the eye sees the whole dial, not ' +
    (blocked && (blocked.hit.object.name || blocked.hit.object.geometry.type)) +
    ' over the vertex at ' + (blocked && blocked.p.toArray().map(n => n.toFixed(2)).join(', ')));
  /* anchored: the foot meets the dash, buried in it or resting on it */
  const foot = pod.getObjectByName('boost-foot');
  assert.ok(foot, label + ': the pod has its foot');
  const fb = new THREE.Box3().setFromObject(foot);
  let touches = false;
  dash.traverse(m => {
    if (m.isMesh && !isUnder(m, pod) && fb.intersectsBox(new THREE.Box3().setFromObject(m))) touches = true;
  });
  assert.ok(touches, label + ': the foot meets the dash');
}

function isUnder(o, root) {
  for (let p = o; p; p = p.parent) if (p === root) return true;
  return false;
}

test('the boost pod stays round, inside the glass and in sight in every family cabin', () => {
  const { RC, THREE } = game(FLEET);
  for (const kind of ['sedan', 'hatch', 'coupe', 'estate', 'cruiser', 'van', 'ambulance']) {
    const root = RC.models.vehicles[kind](0x8c3a3a);
    const body = root.getObjectByName('body'), model = body.parent;
    const cabin = RC.models.fleetCabins.fit(root);
    assert.ok(cabin, kind + ' fits');
    checkPod(RC, THREE, model, new THREE.Vector3(
      cabin.fitted.anchors.eye.x, cabin.fitted.anchors.eye.y, cabin.fitted.anchors.eye.z), kind);
    RC.models.fleetCabins.dispose(root);
  }
});

test('the boost pod stays round, inside the glass and in sight in the starter car', () => {
  const { RC, THREE } = game(STARTER);
  for (const model of Object.values(RC.assets.models)) model.tex = null;
  const car = RC.models.sedan();
  let glass;
  car.traverse(o => { if (o.isMesh && o.name === 'body') glass = o; });
  const model = glass.parent.parent;
  RC.fittedCabin.fit(model);
  const eye = RC.fittedCabin.anchors.eye;
  checkPod(RC, THREE, model, new THREE.Vector3(eye.x, eye.y, eye.z), 'starter');
});
