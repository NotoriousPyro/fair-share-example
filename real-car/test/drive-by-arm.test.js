/* node --test real-car/test/ — the driver sits on the seat, both hands on the
 * wheel, which they follow. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = {};
const context = vm.createContext(Object.assign(window, { window, console }));
for (const name of ['vendor/three.min', 'models/drive-by-arm']) {
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context);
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

test('a fleet cabin puts both hands on its own rim', () => {
  const car = new THREE.Group(), f = figure();
  RC.models.fleetCabins = { place: mesh => ({
    point: new THREE.Vector3(-0.4, 0.55, -0.1), frame: mesh,
    rim: { x: -0.4, y: 1.0, z: -0.6, r: 0.2, tilt: -0.35 }
  }) };
  try {
    assert.ok(RC.models.driveByArm.seat(f.root, f.rig, car, 0));
    const centre = car.localToWorld(new THREE.Vector3(-0.4, 1.0, -0.6));
    for (const hand of hands(f)) assert.ok(Math.abs(hand.distanceTo(centre) - 0.2) < 0.03);
  } finally {
    delete RC.models.fleetCabins;
    RC.models.driveByArm.forget(car);
  }
});

test('a pedal anchor plants both heels and skips the fixed leg bend', () => {
  const car = new THREE.Group(), f = figure();
  f.rig.footL = new THREE.Bone(); f.rig.legL.add(f.rig.footL);
  f.rig.footR = new THREE.Bone(); f.rig.legR.add(f.rig.footR);
  const planted = [];
  RC.vehicleEntry = { plant: (leg, knee, foot, target, weight) => {
    planted.push({ leg, knee, foot, target: target.clone(), weight });
  } };
  try {
    const at = new THREE.Vector3(-0.4, 0.55, -0.1), pedals = new THREE.Vector3(-0.4, 0.1, -0.9);
    RC.models.driveByArm.sit(f.root, f.rig, car, at, 0, null, null, null, pedals);
    assert.strictEqual(planted.length, 2, 'both heels are planted');
    const left = car.localToWorld(new THREE.Vector3(-0.57, 0.02, -0.68));
    const right = car.localToWorld(new THREE.Vector3(-0.38, 0.02, -0.78));
    assert.ok(planted[0].target.distanceTo(left) < 1e-9, 'left heel beside the pedals');
    assert.ok(planted[1].target.distanceTo(right) < 1e-9, 'right heel at the pedals');
    assert.strictEqual(planted[0].leg, f.rig.legL);
    assert.strictEqual(planted[0].knee, f.rig.kneeL);
    assert.strictEqual(planted[0].foot, f.rig.footL);
    assert.strictEqual(planted[1].foot, f.rig.footR);
    assert.strictEqual(planted[0].weight, 1);
    /* the fixed bend is not laid over the plant */
    assert.strictEqual(f.rig.legL.rotation.x, 0, 'no fixed bend with a plant');
    assert.strictEqual(f.rig.kneeL.rotation.x, 0);
  } finally {
    delete RC.vehicleEntry;
  }
});

test('a compact emergency footwell shortens the heel reach from its anchor', () => {
  const car = new THREE.Group(), f = figure();
  f.rig.footL = new THREE.Bone(); f.rig.legL.add(f.rig.footL);
  f.rig.footR = new THREE.Bone(); f.rig.legR.add(f.rig.footR);
  const planted = [];
  RC.vehicleEntry = { plant: (leg, knee, foot, target) => planted.push(target.clone()) };
  try {
    const at = new THREE.Vector3(-0.55, 1.26, -1.43), pedals = new THREE.Vector3(-0.48, 0.86, -1.75);
    pedals.aheadL = 0.02;
    pedals.aheadR = 0.01;
    RC.models.driveByArm.sit(f.root, f.rig, car, at, null, null, null, null, pedals);
    assert.strictEqual(planted.length, 2);
    assert.ok(planted[0].distanceTo(car.localToWorld(new THREE.Vector3(-0.65, 0.78, -1.73))) < 1e-9);
    assert.ok(planted[1].distanceTo(car.localToWorld(new THREE.Vector3(-0.46, 0.78, -1.74))) < 1e-9);
  } finally {
    delete RC.vehicleEntry;
  }
});

test('without a plant to run the legs keep their old fixed bend', () => {
  const car = new THREE.Group(), f = figure();
  const at = new THREE.Vector3(-0.4, 0.55, -0.1), pedals = new THREE.Vector3(-0.4, 0.1, -0.9);
  /* no RC.vehicleEntry at all: the anchor alone must not leave the legs out */
  RC.models.driveByArm.sit(f.root, f.rig, car, at, 0, null, null, null, pedals);
  assert.strictEqual(f.rig.legL.rotation.x, 1.5);
  assert.strictEqual(f.rig.kneeL.rotation.x, -0.7);
  assert.strictEqual(f.rig.legR.rotation.x, 1.5);
  /* and with no pedal anchor either, as before */
  const g = figure();
  RC.models.driveByArm.sit(g.root, g.rig, car, at, 0, null, null, null, null);
  assert.strictEqual(g.rig.legL.rotation.x, 1.5);
  assert.strictEqual(g.rig.kneeL.rotation.x, -0.7);
});

test('the car\'s own cabin anchors the driver before the family fallback', () => {
  const car = new THREE.Group(), f = figure();
  RC.models.cabinOccupants = { place: mesh => ({
    point: new THREE.Vector3(-0.3, 0.5, -0.1), frame: mesh,
    rim: { x: -0.3, y: 0.95, z: -0.6, r: 0.2, tilt: -0.35 }, pedals: null
  }) };
  RC.models.fleetCabins = { place: () => { throw new Error('the fallback must not run'); } };
  try {
    assert.ok(RC.models.driveByArm.seat(f.root, f.rig, car, 0));
    const centre = car.localToWorld(new THREE.Vector3(-0.3, 0.95, -0.6));
    for (const hand of hands(f)) assert.ok(Math.abs(hand.distanceTo(centre) - 0.2) < 0.03);
  } finally {
    delete RC.models.cabinOccupants;
    delete RC.models.fleetCabins;
    RC.models.driveByArm.forget(car);
  }
});

test('rest resets the feet too, and tolerates a rig without them', () => {
  const f = figure();
  f.rig.footL = new THREE.Bone(); f.rig.footR = new THREE.Bone();
  f.rig.seated = true;
  f.rig.footL.rotation.set(0.3, 0, 0);
  f.rig.legL.rotation.set(1.5, 0, 0);
  RC.models.driveByArm.rest(f.rig);
  assert.strictEqual(f.rig.footL.rotation.x, 0, 'feet flat again');
  assert.strictEqual(f.rig.legL.rotation.x, 0);
  const bare = figure();               /* no foot bones on this rig */
  bare.rig.seated = true;
  RC.models.driveByArm.rest(bare.rig);
  assert.strictEqual(bare.rig.seated, false);
});

test('aiming leans the torso out of the window, fits the gun hand and kicks the arm', () => {
  const car = new THREE.Group(), f = figure();
  let gripped = null, fisted = null, reached = null;
  f.rig.grip = (r, l, full) => { gripped = [r, l, full ? 1 : 0]; };
  f.rig.fists = (l, r) => { fisted = [l, r]; };
  RC.models.characters = { reachGrip: (arm, elbow, palm, target, side, weight) => {
    reached = { target: target.clone(), side, weight };
  } };
  try {
    const out = car.localToWorld(new THREE.Vector3(-1.1, 1.1, -0.1));
    assert.ok(RC.models.driveByArm.seat(f.root, f.rig, car, 0, out,
      { blend: 1, turn: 0.3, recoil: 0 }));
    assert.ok(f.rig.armR.parent.rotation.z > 0.2, 'the torso leans out of the window');
    assert.ok(Math.abs(f.rig.armR.parent.rotation.y - 0.3) < 1e-9, 'the shoulder turns after the aim');
    assert.deepStrictEqual(gripped, [1, 0, 1], 'the wheel hand wraps, the gun hand closes on the grip');
    assert.strictEqual(fisted, null, 'no fist pose while gripping');
    assert.ok(reached, 'the gun hand is fitted with reachGrip');
    assert.strictEqual(reached.side, -1);
    assert.strictEqual(reached.weight, 1);
    /* reachGrip solves in spine space: the target comes back out at the gun */
    const spine = f.rig.armL.parent;
    const world = spine.localToWorld(reached.target.clone());
    assert.ok(world.distanceTo(out) < 1e-6, 'the hand goes to the gun, off by ' + world.distanceTo(out));
    /* joint limits: a wild aim turns the shoulder no further */
    RC.models.driveByArm.seat(f.root, f.rig, car, 0, out, { blend: 1, turn: 9, recoil: 0 });
    assert.ok(Math.abs(f.rig.armR.parent.rotation.y) <= 0.5 + 1e-9, 'clamped at the joint limit');
    /* the round kicks the gun arm, from the one impulse */
    const before = f.rig.armL.quaternion.clone();
    RC.models.driveByArm.seat(f.root, f.rig, car, 0, out, { blend: 1, turn: 0, recoil: 0.3 });
    assert.ok(f.rig.armL.quaternion.angleTo(before) > 0.05, 'the arm kicks with the round');
    /* letting go: back to the wheel, the grip opens, the lean goes */
    RC.models.driveByArm.seat(f.root, f.rig, car, 0, null, null);
    assert.strictEqual(f.rig.armR.parent.rotation.z, 0, 'no lean at the wheel');
    assert.deepStrictEqual(gripped, [0, 0, 0], 'the grip opens');
    assert.deepStrictEqual(fisted, [1, 1], 'fists back on the wheel');
    /* the retract eases: half blended, the hand target is halfway out */
    reached = null;
    const wheelHand = hands(f)[0].clone();
    RC.models.driveByArm.seat(f.root, f.rig, car, 0, out, { blend: 0.5, turn: 0, recoil: 0 });
    const halfway = spine.localToWorld(reached.target.clone());
    assert.ok(halfway.distanceTo(out) > 0.2 && halfway.distanceTo(wheelHand) > 0.2,
      'half way out, got ' + halfway.distanceTo(out));
  } finally {
    delete RC.models.characters;
  }
});
