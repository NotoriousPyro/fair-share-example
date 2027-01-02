/* node --test real-car/test/ — a car driven into a standing inner column
 * stops at it; one that breaks it pays once and drives on. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the car, and one column 12 m up the road that takes `holds` joules */
function town(holds) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/inputMap', 'tyre-forces',
    'models/wheel-damage', 'vehicle-handling', 'data/transmissions', 'transmission', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'models/interior-columns', 'car'].forEach(name => loadScript.run(
    fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const { RC, THREE } = game;
  RC.core = { scene: new THREE.Scene(), input: { keys: {} } };
  const world = new THREE.Group();
  world.name = 'world';
  RC.core.scene.add(world);
  RC.car.init(RC.core.scene);
  const from = RC.car.state.pos, h = RC.car.state.heading;
  const at = new THREE.Vector3(from.x - Math.sin(h) * 12, 0, from.z - Math.cos(h) * 12);
  const body = new THREE.Group();
  body.name = 'hospital';
  body.position.copy(at);
  body.userData.structure = { columns: {} };
  const column = { standing: true, blows: [] };
  let version = 0;
  RC.buildingDamage = { version: () => version, revision: () => 0, busy: () => false, covers: () => false,
    fallenAt: () => false, surface: () => 0, fallen: () => false,
    columns: () => [{ level: 0, standing: column.standing, a: new THREE.Vector3(), b: new THREE.Vector3(0, 4, 0) }],
    column(b, i, joules) {
      column.blows.push(joules);
      if (joules < holds) return 0;
      column.standing = false;
      version++;
      return holds;
    } };
  RC.camera = { camera: { position: at.clone() } };
  RC.interiorColumns.add(body);
  RC.interiorColumns.update();
  /* m past the column's middle, along the way the car set off */
  const past = () => -(RC.car.state.pos.x - at.x) * Math.sin(h) - (RC.car.state.pos.z - at.z) * Math.cos(h);
  return { RC, column, past };
}

function drive(t, seconds, speed) {
  t.RC.car.state.speed = speed;
  for (let i = 0; i < seconds * 60; i++) t.RC.car.update(1 / 60, { steer: 0, throttle: 1, brake: 0 });
}

test('a column that holds stops the car', () => {
  const t = town(Infinity);
  drive(t, 4, 5);
  assert.ok(t.past() < -1.5, 'its nose is at the column: ' + t.past());
  assert.ok(t.column.standing);
});

test('a column that gives way costs its strength once and lets the car through', () => {
  const t = town(50000);
  drive(t, 1.5, 20);
  assert.ok(!t.column.standing);
  assert.strictEqual(t.column.blows.length, 1);
  assert.ok(t.past() > 3, 'driven on: ' + t.past());
  assert.ok(t.RC.car.state.speed > 5 && t.RC.car.state.speed < 25);
});
