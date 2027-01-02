/* node --test real-car/test/*.test.js — what breaks off a rotor blade. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const context = vm.createContext({ console });
context.window = context;
for (const file of ['vendor/three.min.js', 'rotor-strike.js']) {
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
}
const { rotorStrike } = context.RC;
const blade = { tail: false, full: 5.2, panel: { material: {} }, tip: { material: {} } };

/* the span a mesh covers, and whether any of it is painted or torn open */
function look(part) {
  const g = part.mesh.geometry;
  g.computeBoundingBox();
  return { from: part.mid + g.boundingBox.min.x, to: part.mid + g.boundingBox.max.x,
    chord: g.boundingBox.max.z - g.boundingBox.min.z,
    kinds: Array.from(g.groups, x => x.materialIndex) };
}

test('a tip strike sheds one short painted piece with a torn inner end', () => {
  const parts = rotorStrike.pieces(blade, 4.7, 5.2);
  assert.strictEqual(parts.length, 1);
  const p = look(parts[0]);
  assert.ok(Math.abs(p.to - 5.2) < 0.01 && p.from > 4.5 && p.from < 4.9);
  assert.ok(Math.abs(p.chord - 0.24) < 0.001);
  assert.ok(p.kinds.includes(1) && p.kinds.includes(2));
});

test('a long break gives at most four pieces, painted only at the tip', () => {
  const parts = Array.from(rotorStrike.pieces(blade, 0.6, 5.2), look);
  assert.strictEqual(parts.length, 4);
  assert.deepStrictEqual(parts.map(p => p.kinds.includes(1)), [false, false, false, true]);
  assert.ok(parts.every(p => p.kinds.includes(2)));
});

test('a piece from the middle of a shortened blade has no paint', () => {
  assert.ok(!look(rotorStrike.pieces(blade, 2, 3)[0]).kinds.includes(1));
});

test('a protected rotor stays whole but the wall still takes the blow', () => {
  const T = context.THREE, RC = context.RC, scene = new T.Scene();
  const mesh = new T.Group(), rotor = new T.Group(), tail = new T.Group();
  const material = new T.MeshBasicMaterial(), blades = [];
  for (let i = 0; i < 3; i++) {
    const arm = new T.Group(), panel = new T.Mesh(new T.BoxGeometry(4.5, 0.03, 0.24), material);
    const tip = new T.Mesh(new T.BoxGeometry(0.2, 0.032, 0.242), material);
    arm.rotation.y = i * Math.PI * 2 / 3;
    tip.position.x = 5.1;
    arm.add(panel, tip); rotor.add(arm);
    blades.push({ panel, tip, angle: arm.rotation.y, sign: 1, tail: false, start: 0.5, end: 5, full: 5.2 });
  }
  mesh.add(rotor, tail); scene.add(mesh);
  const wall = new T.Group();
  wall.name = 'barn';
  wall.userData.size = { x: 0.2, z: 4, height: 4 };
  wall.position.x = 4.5;
  wall.add(new T.Mesh(new T.BoxGeometry(0.2, 4, 4), material));
  scene.add(wall);
  const blown = [];
  let protectedRotor = true;
  RC.core = { scene };
  RC.buildingDamage = { covers: () => true, rotor: (...args) => blown.push(args) };
  RC.cheats = { protectsVehicle: () => protectedRotor };
  const strike = rotorStrike.create(mesh, blades, rotor, tail);
  strike.damage.yaw = 0;
  strike.update(1 / 60, 30);
  assert.ok(blown.length > 0, 'the sweep really hit the wall');
  assert.ok(blades.every(blade => blade.radius === blade.full), 'no blade or tip is shed');
  assert.strictEqual(strike.damage.lift, 1);
  assert.strictEqual(strike.damage.failed, false);
  assert.ok(strike.damage.last, 'the hit still gives the airframe its jolt');
  protectedRotor = false;
  rotor.rotation.y = -0.1;
  strike.update(1 / 60, 30);
  assert.ok(blades.some(blade => blade.radius < blade.full), 'the same contact cuts a blade when protection ends');
  assert.ok(blown.length > 1, 'the wall is damaged in both cases');
});
