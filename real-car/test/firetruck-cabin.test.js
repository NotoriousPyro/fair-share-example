'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function boot() {
  const RC = { models: {} };
  const context = { window: { RC }, RC, THREE, console };
  vm.createContext(context);
  const part = (name) => {
    const group = new THREE.Group();
    group.name = name;
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshStandardMaterial()));
    return group;
  };
  RC.models.cockpit = {
    dashboard() {
      const group = part('cockpit-dashboard');
      group.userData.updateGauges = (...args) => { group.userData.reading = args; };
      return group;
    },
    wheel() {
      const group = part('cockpit-wheel'), spin = new THREE.Group();
      group.add(spin);
      group.userData.wheel = spin;
      return group;
    },
    seat: () => part('cockpit-seat'),
    frame(bare) {
      const group = part('cockpit-frame');
      group.userData.bare = bare;
      return group;
    },
    upholstery: (colour) => new THREE.MeshStandardMaterial({ color: colour }),
    weld() {}
  };
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/emergency-seats.js', 'utf8'), context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/firetruck-cabin.js', 'utf8'), context);
  return RC;
}

function truck(packed = true) {
  const root = new THREE.Group(), chassis = new THREE.Group();
  root.name = 'fire-truck';
  chassis.position.set(0.12, 0.08, -0.04);
  root.add(chassis);
  if (packed) {
    const plain = new THREE.Group();
    plain.name = 'cab-interior';
    chassis.add(plain);
  }
  return { root, chassis };
}

const near = (a, b, message) => assert.ok(a.distanceTo(b) < 1e-6,
  (message || 'points differ') + ': ' + a.toArray() + ' vs ' + b.toArray());

test('the working cab fits the real seat, door frame and controls once', () => {
  const RC = boot(), { root, chassis } = truck();
  const cabin = RC.models.firetruckCabin.fit(root);
  assert.strictEqual(RC.models.firetruckCabin.fit(root), cabin, 'fitting is idempotent');
  assert.strictEqual(RC.models.firetruckCabin.of(root), cabin);
  assert.strictEqual(chassis.getObjectByName('cab-interior').visible, false, 'no duplicate basic cab');
  assert.ok(root.getObjectByName('firetruck-radio'));
  assert.ok(root.getObjectByName('firetruck-warning-controls'));
  assert.strictEqual(root.getObjectByName('firetruck-mirror-left'), undefined, 'no added mirror blocks the driver');
  assert.strictEqual(root.getObjectByName('firetruck-mirror-right'), undefined);
  assert.ok(root.getObjectByName('firetruck-footwell'));
  const floorPan = root.getObjectByName('floor-pan');
  assert.strictEqual(floorPan.position.y, 0.02);
  assert.strictEqual(floorPan.geometry.parameters.height, 0.04, 'the pan meets the seat rails');
  near(cabin.point, new THREE.Vector3(-0.55, 1.26, -2.40), 'driver cushion');
  near(RC.models.firetruckCabin.point(root, null, 1), new THREE.Vector3(0.55, 1.26, -2.40), 'passenger cushion');
  near(cabin.eye.position.clone().add(cabin.group.position), new THREE.Vector3(-0.55, 1.94, -2.58), 'raised eye');
  const placed = RC.models.firetruckCabin.place(root);
  assert.strictEqual(placed.frame, chassis);
  near(placed.point, cabin.point);
  const dash = root.getObjectByName('cockpit-dashboard');
  const wheel = root.getObjectByName('cockpit-wheel');
  const frame = root.getObjectByName('cockpit-frame');
  assert.ok(Math.abs(dash.position.x + 0.298) < 1e-6);
  assert.strictEqual(dash.scale.x, 0.90);
  assert.strictEqual(dash.scale.z, 1, 'the proven dash body keeps its depth');
  assert.strictEqual(dash.position.y, -0.25);
  assert.strictEqual(dash.position.z, 0.32);
  assert.ok(Math.abs(wheel.position.x + 0.27) < 1e-6);
  assert.strictEqual(wheel.position.y, -0.06);
  assert.ok(Math.abs(wheel.position.z + 0.28) < 1e-6, 'the wheel moves with the driver to the raised cluster');
  assert.ok(Math.abs(frame.scale.z - 0.68) < 1e-6, 'the roof frame fits the packed cab');
  assert.strictEqual(frame.userData.bare, true, 'the real glass and pillars stay visible');
  cabin.group.traverse(o => {
    if (o.isMesh) assert.strictEqual(o.raycast(), undefined, 'cab fittings do not take damage or block shots');
  });
});

test('the eye and look target use the sprung truck transform exactly once', () => {
  const RC = boot(), { root, chassis } = truck();
  const cabin = RC.models.firetruckCabin.fit(root);
  root.position.set(40, 0.5, -7);
  root.rotation.set(0.03, 0.4, -0.02, 'YXZ');
  chassis.rotation.set(0.12, 0, -0.08);
  root.updateMatrixWorld(true);
  const pos = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3();
  assert.strictEqual(RC.models.firetruckCabin.target(root, pos, look, 0.3, -0.2, up), true);
  const expected = cabin.eye.getWorldPosition(new THREE.Vector3());
  near(pos, expected, 'world eye');
  const q = cabin.eye.getWorldQuaternion(new THREE.Quaternion());
  const direction = new THREE.Vector3(Math.sin(0.3) * Math.cos(-0.2), Math.sin(-0.2),
    -Math.cos(0.3) * Math.cos(-0.2)).applyQuaternion(q);
  near(look, expected.clone().addScaledVector(direction, 10), 'world look target');
  near(up, new THREE.Vector3(0, 1, 0).applyQuaternion(q), 'camera up');

  chassis.position.y += 0.15;
  chassis.rotation.x -= 0.07;
  root.updateMatrixWorld(true);
  RC.models.firetruckCabin.target(root, pos, look, 0, 0, up);
  near(pos, cabin.eye.getWorldPosition(new THREE.Vector3()), 'the eye follows the spring, not a second pose');
});

test('the wheel and gauges use the driven truck state, and seat points convert frames', () => {
  const RC = boot(), { root, chassis } = truck();
  const cabin = RC.models.firetruckCabin.fit(root), state = { speed: 12, rpm: 1800, odometer: 345, boost: 0.6 };
  RC.models.firetruckCabin.update(root, -0.4, state);
  assert.strictEqual(cabin.wheel.rotation.z, -0.4);
  const dash = root.getObjectByName('cockpit-dashboard');
  assert.deepStrictEqual(dash.userData.reading, [12, 1800, 345, 0.6]);
  const other = new THREE.Group();
  other.position.set(1, 2, 3);
  chassis.add(other);
  root.updateMatrixWorld(true);
  const converted = RC.models.firetruckCabin.point(root, other);
  const expected = other.worldToLocal(chassis.localToWorld(cabin.point.clone()));
  near(converted, expected, 'door anchor in its own frame');
});

test('the primitive road-legal fallback also gets a cab inside its shell', () => {
  const RC = boot(), { root } = truck(false);
  const cabin = RC.models.firetruckCabin.fit(root);
  assert.strictEqual(cabin.frame, root);
  const frame = root.getObjectByName('cockpit-frame');
  assert.strictEqual(frame.scale.z, 1);
  assert.strictEqual(frame.position.z, -0.56);
  assert.strictEqual(frame.userData.bare, true);
  assert.ok(root.getObjectByName('firetruck-footwell'));
  assert.ok(root.getObjectByName('firetruck-driver-eye'));
});

test('disposing a fitted cab releases its own maps and permits a clean refit', () => {
  const RC = boot(), { root, chassis } = truck();
  const cabin = RC.models.firetruckCabin.fit(root);
  let disposed = 0;
  const map = { dispose() { disposed++; } };
  const material = root.getObjectByName('cockpit-dashboard').children[0].material;
  material.map = material.emissiveMap = map;
  RC.models.firetruckCabin.dispose(root);
  assert.strictEqual(disposed, 1, 'a shared map is released only once');
  assert.strictEqual(RC.models.firetruckCabin.of(root), null);
  assert.ok(!root.getObjectByName('firetruck-cabin'));
  assert.strictEqual(chassis.getObjectByName('cab-interior').visible, true);
  assert.notStrictEqual(RC.models.firetruckCabin.fit(root), cabin, 'a later fitting starts clean');
});

function realBoot() {
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const RC = { models: {}, core: { weak: true } };
  const context = { window: { RC, innerHeight: 1200 }, RC, THREE, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  vm.createContext(context);
  for (const name of ['cockpit', 'emergency-seats', 'firetruck-cabin']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/models/' + name + '.js', 'utf8'), context);
  }
  return RC;
}

test('the real cockpit factories stay inside the packed and primitive shells', () => {
  for (const packed of [true, false]) {
    const RC = realBoot(), { root, chassis } = truck(packed), shell = packed ? chassis : root;
    const cabin = RC.models.firetruckCabin.fit(root);
    root.updateMatrixWorld(true);
    const eye = shell.worldToLocal(cabin.eye.getWorldPosition(new THREE.Vector3()));
    near(eye, new THREE.Vector3(-0.55, 1.94, -2.58), 'real factory eye');
    const floor = shell.worldToLocal(root.getObjectByName('floor-pan').getWorldPosition(new THREE.Vector3()));
    near(floor, new THREE.Vector3(0, 0.76, -2.33), 'real floor pan');
    const dash = root.getObjectByName('cockpit-dashboard');
    const bounds = new THREE.Box3().setFromObject(dash).applyMatrix4(shell.matrixWorld.clone().invert());
    const halfWidth = packed ? 1.09 : 1.075, nose = packed ? -3.20 : -3.73;
    assert.ok(bounds.min.x >= -halfWidth - 1e-6 && bounds.max.x <= halfWidth + 1e-6,
      'dashboard width ' + bounds.min.x + '..' + bounds.max.x);
    assert.ok(bounds.max.y < eye.y - 0.05, 'dashboard top ' + bounds.max.y + ' stays below the eye');
    assert.ok(bounds.min.z >= nose - 1e-6, 'dashboard nose ' + bounds.min.z + ' vs ' + nose);
    const cluster = root.getObjectByName('cockpit-cluster');
    assert.ok(cluster, 'the instrument binnacle has its own anchor');
    assert.strictEqual(cluster.position.y, packed ? 0.28 : 0.125);
    assert.strictEqual(cluster.position.z, packed ? -0.475 : -0.175, 'the cluster keeps the driver sight line');
    const panel = root.getObjectByName('cockpit-speed-panel');
    assert.ok(panel, 'the live speed panel survives welding');
    const localEye = cabin.group.worldToLocal(cabin.eye.getWorldPosition(new THREE.Vector3()));
    const localPanel = cabin.group.worldToLocal(panel.getWorldPosition(new THREE.Vector3()));
    const angle = Math.atan2(localEye.y - localPanel.y, localEye.z - localPanel.z) * 180 / Math.PI;
    assert.ok(angle >= 20 && angle <= 30, 'cluster is ' + angle.toFixed(1) + '° below the eye');
    const camera = new THREE.PerspectiveCamera(62, 900 / 550, 0.05, 100);
    const worldEye = cabin.eye.getWorldPosition(new THREE.Vector3());
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cabin.eye.getWorldQuaternion(new THREE.Quaternion()));
    camera.position.copy(worldEye);
    camera.lookAt(worldEye.clone().add(forward));
    camera.updateMatrixWorld(true);
    const projected = panel.getWorldPosition(new THREE.Vector3()).project(camera);
    assert.ok(Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1 && projected.z > -1 && projected.z < 1,
      'cluster projects on screen at ' + projected.toArray());
  }
});

test('the speed panel is not readable off screen or behind the camera', () => {
  const RC = realBoot(), dash = RC.models.cockpit.dashboard(), root = new THREE.Group();
  root.add(dash);
  root.position.set(0.28, -0.965, -0.328);
  const camera = new THREE.PerspectiveCamera(62, 900 / 550, 0.05, 100);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  RC.camera = { camera, getMode: () => 'cockpit',
    look: () => ({ aiming: false, yaw: 0, pitch: 0 }) };
  root.updateMatrixWorld(true);
  assert.strictEqual(RC.models.cockpit.digitalSpeedVisible, true, 'centred panel is readable');
  root.position.x = 1.38;
  root.updateMatrixWorld(true);
  assert.strictEqual(RC.models.cockpit.digitalSpeedVisible, false, 'off-screen panel needs the HUD fallback');
  root.position.x = 0.28;
  root.position.z = 1;
  root.updateMatrixWorld(true);
  assert.strictEqual(RC.models.cockpit.digitalSpeedVisible, false, 'a panel behind the camera is not readable');
});
