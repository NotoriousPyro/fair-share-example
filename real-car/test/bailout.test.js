/* node --test real-car/test/*.test.js — leaving a moving car: he keeps the
 * car's speed, rolls further the faster it went, stops at walls, gets up. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function bail(speed, solids, traffic) {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  ['js/vendor/three.min.js'].forEach(load);
  function load(file) { loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context); }
  const { THREE } = context;
  context.RC = { car: { groundHeight: () => 0, solidsNear: () => solids || [] } };
  context.RC.traffic = traffic && { vehicles: traffic(context.THREE) };
  context.RC.models = { vehicleAccess: { get: (car, side) => ({ swing() {}, handle: null,
    seat: new THREE.Vector3(side * 0.4, 0.45, -0.2), sill: new THREE.Vector3(side * 0.8, 0.4, -0.2) }) } };
  load('js/models/bailout.js');
  const figure = new THREE.Group(), spine = new THREE.Group(), rig = { spine };
  for (const side of ['L', 'R']) {
    for (const part of ['leg', 'knee', 'foot', 'elbow']) rig[part + side] = new THREE.Group();
    spine.add(rig['arm' + side] = new THREE.Group());
  }
  figure.add(spine);
  const car = new THREE.Group();     /* heading 0: it drives towards -z */
  const run = context.RC.bailout.start(car, { figure, rig }, { velocity: { x: 0, z: -speed } });
  const seen = [];
  let now;
  for (let i = 0; i < 600; i++) {
    car.position.z -= speed / 60;
    now = run.update(1 / 60);
    if (seen[seen.length - 1] !== now.phase) seen.push(now.phase);
    if (now.phase === 'done') break;
  }
  return { run, now, seen, figure };
}

test('he braces, leaves with the speed of the car, rolls and gets up', () => {
  const { run, now, seen, figure } = bail(12);
  assert.deepStrictEqual(seen, ['brace', 'air', 'roll', 'rise', 'done']);
  assert.strictEqual(run.release.velocity.z, -12);
  assert.ok(run.release.velocity.x < -1, 'out of the driver\'s side');
  assert.ok(now.z < -15, 'carried on along the road');
  const up = figure.position.clone().set(0, 1, 0).applyQuaternion(figure.quaternion);
  assert.ok(up.y > 0.99 && Math.abs(figure.position.y) < 0.01, 'on his feet');
  assert.ok(bail(5).now.z > now.z + 6, 'a slower car throws him less far');
});

test('a wall stops the roll', () => {
  const wall = { x: 0, z: -14, cos: 1, sin: 0, hx: 50, hz: 0.5 };
  assert.ok(bail(12, [wall]).now.z > -13.6);
});

test('a car in the traffic stops the roll too', () => {
  const inTheWay = (THREE) => {
    const mesh = new THREE.Group();
    mesh.position.set(-6, 0, -14);
    mesh.userData.size = { x: 30, z: 4 };
    return [{ mesh }];
  };
  assert.ok(bail(12, [], inTheWay).now.z > -12);
});
