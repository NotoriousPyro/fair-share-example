/* node --test real-car/test/*.test.js — the workshop looks at the driven car
 * from outside, so it must show the whole vehicle whatever the driving view
 * hid, and hand the view back exactly as the chosen mode has it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function shop() {
  const context = { THREE, innerWidth: 960, innerHeight: 540,
    document: { getElementById: () => null } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'workshop-focus.js'), 'utf8'), context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'workshop-camera.js'), 'utf8'), context);
  const RC = context.RC;
  /* his own car, built like car.js: a root with the exterior group (body,
     wheels, glass, plate, upgrades, damage decals) and the interior group */
  const root = new THREE.Object3D();
  root.name = 'own-root';
  const exterior = new THREE.Object3D();
  exterior.name = 'car-exterior';
  const plate = new THREE.Object3D();
  plate.name = 'plate';
  exterior.add(plate);
  const interior = new THREE.Object3D();
  interior.name = 'car-interior';
  root.add(exterior); root.add(interior);
  root.position.set(2, 0, -2.9);
  let mode = 'chase';
  const calls = [];
  RC.car = { mesh: root, setCockpitView(on) {
    calls.push(!!on);
    exterior.visible = !on;
    interior.visible = !!on;
  } };
  const camera = new THREE.PerspectiveCamera(60, 960 / 540, 0.1, 100);
  camera.position.set(1, 2, 3);
  RC.camera = { camera, getMode: () => mode,
    setMode(m) { mode = m; RC.car.setCockpitView(m === 'cockpit'); } };
  const building = { x: 0, z: 0 };
  const taken = new THREE.Object3D();
  taken.position.set(2, 0, -2.9);
  return { RC, root, exterior, interior, plate, taken, building, camera, calls,
    mode: m => { mode = m; }, drive: m => RC.camera.setMode(m),
    open: mesh => RC.workshopCamera.update(mesh || root, building),
    close: () => RC.workshopCamera.release() };
}

test('cockpit drive-in shows the whole car, closing restores the cockpit view', () => {
  const t = shop();
  t.drive('cockpit');                       /* exterior hidden, interior shown */
  assert.strictEqual(t.exterior.visible, false);
  const pose = t.camera.position.clone(), fov = t.camera.fov;
  assert.ok(!t.RC.workshopCamera.outside());
  t.open();
  assert.ok(t.RC.workshopCamera.outside(), 'so player.js seats him at the wheel');
  assert.strictEqual(t.exterior.visible, true, 'the bodywork is shown');
  assert.strictEqual(t.interior.visible, false, 'the bare shell is not');
  assert.strictEqual(t.plate.visible, true, 'plate, upgrades and damage ride with it');
  assert.strictEqual(t.RC.camera.getMode(), 'cockpit', 'the selected mode is untouched');
  assert.ok(!t.camera.position.equals(pose), 'the eye moved outside');
  t.close();
  assert.strictEqual(t.exterior.visible, false, 'cockpit hides the bodywork again');
  assert.strictEqual(t.interior.visible, true);
  assert.ok(t.camera.position.equals(pose), 'the camera handed back as it was');
  assert.strictEqual(t.camera.fov, fov);
  assert.strictEqual(t.RC.camera.getMode(), 'cockpit');
});

test('driving in twice from cockpit shows the whole car both times', () => {
  const t = shop();
  t.drive('cockpit');
  for (let visit = 0; visit < 2; visit++) {
    t.open();
    assert.strictEqual(t.exterior.visible, true, 'visit ' + visit);
    t.close();
    assert.strictEqual(t.exterior.visible, false, 'visit ' + visit + ' handed back');
    assert.strictEqual(t.interior.visible, true);
  }
});

test('a mode switch mid-session is kept, not reset', () => {
  const t = shop();
  t.drive('cockpit');
  t.open();
  t.drive('chase');                         /* he toggles the view mid-session */
  t.open();
  assert.strictEqual(t.exterior.visible, true, 'still whole after the switch');
  t.close();
  assert.strictEqual(t.exterior.visible, true, 'chase keeps the bodywork');
  assert.strictEqual(t.interior.visible, false);
  assert.strictEqual(t.RC.camera.getMode(), 'chase');
  /* and the other way: chase, switch to cockpit, close back into cockpit */
  t.open();
  t.drive('cockpit');
  t.open();
  assert.strictEqual(t.exterior.visible, true, 'the workshop still shows it whole');
  t.close();
  assert.strictEqual(t.exterior.visible, false, 'back into the cockpit view');
  assert.strictEqual(t.interior.visible, true);
  assert.strictEqual(t.RC.camera.getMode(), 'cockpit');
});

test('a taken car is shown whole and no unrelated car stands in for it', () => {
  const t = shop();
  /* driving a taken car in cockpit, as player.js leaves it every frame */
  t.drive('cockpit');
  t.root.visible = true;
  t.taken.visible = false;
  t.open(t.taken);
  assert.strictEqual(t.taken.visible, true, 'the driven car is shown');
  assert.strictEqual(t.root.visible, false, 'his own shell is not shown instead');
  t.close();
  assert.strictEqual(t.taken.visible, false, 'cockpit hides the taken body again');
  assert.strictEqual(t.root.visible, true, 'and shows his own interior');
  /* in chase the taken car stays shown after closing */
  t.drive('chase');
  t.taken.visible = true;
  t.root.visible = false;
  t.open(t.taken);
  assert.strictEqual(t.taken.visible, true);
  assert.strictEqual(t.root.visible, false);
  t.close();
  assert.strictEqual(t.taken.visible, true);
  assert.strictEqual(t.root.visible, false);
});

test('a fleet-fitted taken car stays visible when the workshop closes', () => {
  const t = shop();
  t.RC.models = { fleetCabins: { of: mesh => mesh === t.taken ? { mesh } : null } };
  t.drive('cockpit');
  t.root.visible = true;
  t.taken.visible = false;
  t.open(t.taken);
  t.close();
  assert.strictEqual(t.taken.visible, true);
  assert.strictEqual(t.root.visible, false);
});

test('losing the car or leaving the bay restores the view on that path too', () => {
  const t = shop();
  t.drive('cockpit');
  const pose = t.camera.position.clone();
  t.open();
  assert.strictEqual(t.exterior.visible, true);
  t.taken.position.set(50, 0, 50);          /* out of reach: update releases */
  t.RC.workshopCamera.update(t.taken, t.building);
  assert.strictEqual(t.exterior.visible, false, 'cockpit view restored');
  assert.strictEqual(t.interior.visible, true);
  assert.ok(t.camera.position.equals(pose));
  t.open();
  t.RC.workshopCamera.update(null, t.building);   /* no car: releases, no throw */
  assert.strictEqual(t.exterior.visible, false);
  t.close();                                 /* a close with nothing open is safe */
});

test('the camera goes round to each part, stays out of the car and inside the walls', () => {
  const t = shop();
  const mesh = t.root, building = { x: 0, z: 0 };
  mesh.position.set(0, 0, -2.9);
  mesh.rotation.y = -Math.PI / 2;                 /* nose to the back wall */
  let clock = 0;
  const go = (system, slot) => {
    for (let i = 0; i < 60; i++) {
      t.RC.workshopCamera.update(mesh, building, null, { system, slot }, clock += 1 / 30);
      const p = t.camera.position, f = p.x, s = p.z + 2.9;
      assert.ok(Math.abs(f) > 2.4 || Math.abs(s) > 1 || p.y > 1.6, 'outside the car at ' + [f, p.y, s]);
      assert.ok(p.x <= 4.36 && p.x >= -4.51 && p.z >= -4.76, 'in the room at ' + p.toArray());
    }
    return t.camera.position.clone();
  };
  const first = go('service');
  assert.ok(first.x > 2 && first.z < -2.9, 'the near front corner, from the office side');
  assert.ok(go('Engine', 'exhaust').x < mesh.position.x - 2, 'behind for the tailpipe');
  assert.ok(go('Chassis', 'tyres').distanceTo(first) > 1, 'another angle for a wheel');
  assert.ok(go('service').distanceTo(first) < 0.05, 'and back');
  t.RC.workshopCamera.turn(200, 0);
  assert.ok(go('service').distanceTo(first) > 0.5, 'a drag looks further');
  t.RC.workshopCamera.refocus();
  assert.ok(go('service').distanceTo(first) < 0.05, 'and returns');
  t.close();
});

test('the opening view looks more at the nose than the paint view does', () => {
  const t = shop();
  const of = system => t.RC.workshopFocus.of(t.root, { system }, hardwareFrame);
  const opening = of('service');
  assert.ok(opening.az >= 25 && opening.az <= 28, 'just off the nose: ' + opening.az);
  assert.ok(of('paint').az > 45, 'paint still shows the side');
  t.close();
});

test('a view aimed at a part in the world looks at that part', () => {
  const t = shop();
  const mesh = t.root, part = new THREE.Vector3(1.2, 0.8, -2.6);
  mesh.position.set(0, 0, -2.9);
  mesh.rotation.y = -Math.PI / 2;
  t.RC.workshopCamera.update(mesh, { x: 0, z: 0 },
    { forward: 2.7, side: 0.85, up: 2.15, atWorld: part }, {}, 0);
  const ahead = t.camera.getWorldDirection(new THREE.Vector3());
  assert.ok(ahead.angleTo(part.clone().sub(t.camera.position)) < 0.01);
  t.close();
});

test('an offset view follows a moving component anchor', () => {
  const t = shop();
  const mesh = t.root, part = new THREE.Vector3(0, 0.8, -1.5);
  mesh.position.set(0, 0, -2.9);
  mesh.rotation.y = 0;
  const view = () => ({ atWorld: part, offset: { forward: 1.5, side: 0.8, up: 1.2 } });
  t.RC.workshopCamera.update(mesh, { x: 0, z: 0 }, view(), {}, 0);
  const first = t.camera.position.clone();
  part.x += 0.45;
  for (let i = 1; i <= 30; i++) t.RC.workshopCamera.update(mesh, { x: 0, z: 0 }, view(), {}, i / 30);
  assert.ok(t.camera.position.distanceTo(first) > 0.1, 'the eye follows the part');
  const ahead = t.camera.getWorldDirection(new THREE.Vector3());
  assert.ok(ahead.angleTo(part.clone().sub(t.camera.position)) < 0.02, 'it keeps looking at the part');
  t.close();
});

function hardwareFrame(node, world) {
  const p = (world || node.getWorldPosition(new THREE.Vector3())).clone();
  return [-p.z, p.x, p.y];
}

test('suspension and transmission focus use the actual hardware bounds', () => {
  const t = shop();
  t.root.position.set(0, 0, 0);
  const spring = new THREE.Group();
  spring.name = 'workshop-spring';
  spring.position.set(-0.55, 0.3, -1.2);
  spring.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.12), new THREE.MeshBasicMaterial()));
  t.root.add(spring);
  const gearbox = new THREE.Group();
  gearbox.name = 'workshop-gearbox';
  gearbox.position.set(0, 0.25, -0.36);
  gearbox.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.58), new THREE.MeshBasicMaterial()));
  t.root.add(gearbox);
  t.root.updateMatrixWorld(true);

  const suspension = t.RC.workshopFocus.of(t.root, { slot: 'suspension' }, hardwareFrame);
  assert.strictEqual(suspension.inside, true, 'the spring can be inspected between the panels');
  assert.ok(suspension.max[0] - suspension.min[0] < 0.7, 'the coil fills the view, not a wheel-sized box');
  assert.ok(suspension.min[2] > -0.1 && suspension.max[2] < 0.7, 'the measured coil height and attachments');

  const transmission = t.RC.workshopFocus.of(t.root, { slot: 'transmission' }, hardwareFrame);
  assert.strictEqual(transmission.inside, true, 'the gearbox can be inspected between the panels');
  assert.ok(transmission.max[0] - transmission.min[0] < 1, 'the housing, not the whole driveline or car');
  assert.ok(Math.abs((transmission.min[2] + transmission.max[2]) / 2 - 0.25) < 1e-6,
    'the camera centres on the actual housing');
});

test('the transmission camera moves inside the cutaway to the measured housing', () => {
  const t = shop(), mesh = t.root;
  assert.strictEqual(t.RC.workshopCamera.cutaway(), false, 'no cutaway before the workshop opens');
  mesh.position.set(0, 0, -2.9);
  mesh.rotation.y = 0;
  mesh.userData.size = { x: 1.8, z: 4.5, height: 1.45 };
  const gearbox = new THREE.Group();
  gearbox.name = 'workshop-gearbox';
  gearbox.position.set(0, 0.25, -0.36);
  gearbox.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.58), new THREE.MeshBasicMaterial()));
  mesh.add(gearbox);
  mesh.updateMatrixWorld(true);
  for (let i = 0; i <= 60; i++) {
    t.RC.workshopCamera.update(mesh, { x: 0, z: 0 }, null, { slot: 'transmission' }, i / 30);
  }
  assert.strictEqual(t.RC.workshopCamera.cutaway(), true, 'the internal view reports its cutaway');
  const target = new THREE.Vector3(0, 0.25, -3.26);
  const distance = t.camera.position.distanceTo(target);
  assert.ok(distance < 1.6, 'close enough to read the gears: ' + distance);
  const ahead = t.camera.getWorldDirection(new THREE.Vector3());
  assert.ok(ahead.angleTo(target.clone().sub(t.camera.position)) < 0.02, 'the housing stays centred');
  t.close();
  assert.strictEqual(t.RC.workshopCamera.cutaway(), false, 'leaving clears the cutaway');
});

test('leaving an internal view eases back outside without a camera jump', () => {
  const t = shop(), mesh = t.root;
  mesh.position.set(0, 0, -2.9);
  mesh.rotation.y = 0;
  mesh.userData.size = { x: 1.8, z: 4.5, height: 1.45 };
  const gearbox = new THREE.Group();
  gearbox.name = 'workshop-gearbox';
  gearbox.position.set(0, 0.25, -0.36);
  gearbox.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.58), new THREE.MeshBasicMaterial()));
  mesh.add(gearbox);
  mesh.updateMatrixWorld(true);
  for (let i = 0; i <= 60; i++) {
    t.RC.workshopCamera.update(mesh, { x: 0, z: 0 }, null, { slot: 'transmission' }, i / 30);
  }
  let previous = t.camera.position.clone(), longest = 0;
  for (let i = 61; i <= 120; i++) {
    t.RC.workshopCamera.update(mesh, { x: 0, z: 0 }, null, { system: 'service' }, i / 30);
    longest = Math.max(longest, t.camera.position.distanceTo(previous));
    previous = t.camera.position.clone();
  }
  assert.ok(longest < 0.75, 'the return is a glide, not a jump: ' + longest);
  t.close();
});
