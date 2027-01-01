/* node --test real-car/test/ — the driver sits on the seat, both hands on the
 * wheel, which they follow. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const window = {};
const context = vm.createContext(Object.assign(window, { window, console }));
for (const name of ['vendor/three.min', 'models/drive-by-arm']) {
  vm.runInContext(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context);
}
const { THREE, RC } = window;
RC.models.vehicleAccess = { get: () => ({ seat: new THREE.Vector3(-0.4, 0.55, -0.1) }) };

/* a plain figure with the driver's bones */
function figure() {
  const root = new THREE.Group(), spine = new THREE.Bone();
  spine.position.y = 0.85;
  root.add(spine);
  const rig = { seated: false };
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    const arm = new THREE.Bone(), elbow = new THREE.Bone(), leg = new THREE.Bone(), knee = new THREE.Bone();
    arm.position.set(s * 0.2, 0.5, 0);
    elbow.position.set(0, -0.28, 0);
    leg.position.set(s * 0.09, 0.85, 0);
    spine.add(arm); arm.add(elbow); root.add(leg); leg.add(knee);
    Object.assign(rig, { ['arm' + side]: arm, ['elbow' + side]: elbow, ['leg' + side]: leg,
      ['knee' + side]: knee, ['palm' + side]: new THREE.Vector3(0, -0.56, 0) });
  }
  return { root, rig };
}

function hands(f) {
  return ['L', 'R'].map(s => f.rig['elbow' + s].localToWorld(
    f.rig['palm' + s].clone().sub(f.rig['elbow' + s].position)));
}

test('hips on the seat and hands on the wheel of a car that is turned and moved', () => {
  const car = new THREE.Group(), f = figure();
  car.position.set(40, 0, -7);
  car.rotation.y = 1.2;
  assert.ok(RC.models.driveByArm.seat(f.root, f.rig, car, 0));
  const seat = car.localToWorld(new THREE.Vector3(-0.4, 0.46, -0.1));
  const hips = f.rig.legL.getWorldPosition(new THREE.Vector3())
    .add(f.rig.legR.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
  assert.ok(hips.distanceTo(seat) < 0.01, 'hips ' + hips.distanceTo(seat));
  const wheel = car.localToWorld(new THREE.Vector3(-0.4, 0.89, -0.53));
  const straight = hands(f);
  for (const h of straight) assert.ok(Math.abs(h.distanceTo(wheel) - 0.16) < 0.03, 'off the rim ' + h.distanceTo(wheel));
  /* a left turn lifts the right hand and drops the left one */
  RC.models.driveByArm.seat(f.root, f.rig, car, -1);
  const left = hands(f);
  assert.ok(left[1].y > straight[1].y + 0.03 && left[0].y < straight[0].y - 0.03);
  assert.ok(RC.models.driveByArm.points(car, f.rig).window.x !== undefined);
  RC.models.driveByArm.rest(f.rig);
  assert.ok(Math.abs(f.rig.armL.quaternion.w - 1) < 1e-9, 'arms at his sides again');
});

test('hips follow a sprung cabin that moves inside a taken car', () => {
  const car = new THREE.Group(), chassis = new THREE.Group(), f = figure();
  car.add(chassis);
  const local = new THREE.Vector3(-0.4, 0.55, -0.1), original = RC.models.vehicleAccess.get;
  RC.models.vehicleAccess.get = mesh => {
    mesh.updateWorldMatrix(true, true);
    return { seat: mesh.worldToLocal(chassis.localToWorld(local.clone())), pivot: { parent: chassis } };
  };
  try {
    assert.ok(RC.models.driveByArm.seat(f.root, f.rig, car, 0));
    chassis.position.y = 0.12;
    chassis.rotation.z = 0.25;
    car.updateMatrixWorld(true);
    assert.ok(RC.models.driveByArm.seat(f.root, f.rig, car, 0));
    const expected = chassis.localToWorld(local.clone().add(new THREE.Vector3(0, -0.09, 0)));
    const hips = f.rig.legL.getWorldPosition(new THREE.Vector3())
      .add(f.rig.legR.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    assert.ok(hips.distanceTo(expected) < 0.01, 'hips left the moving cushion by ' + hips.distanceTo(expected));
    const turned = chassis.getWorldQuaternion(new THREE.Quaternion());
    assert.ok(f.root.quaternion.angleTo(turned) < 1e-6, 'the driver does not follow the cabin roll');
  } finally {
    RC.models.vehicleAccess.get = original;
  }
});
