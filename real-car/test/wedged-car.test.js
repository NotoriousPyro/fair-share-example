/* node --test real-car/test/ — a car wedged between two solids lies still. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const IDLE = { steer: 0, throttle: 0, brake: 0 };

/* the real car between two thin walls along z, their middles at `walls`;
 * `hit` strikes it once it lies there */
function wedged(walls, dt, hit) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/inputMap', 'tyre-forces',
    'models/wheel-damage', 'vehicle-handling', 'data/transmissions', 'transmission', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'car'].forEach(name => loadScript.run(
    fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const scene = new game.THREE.Scene();
  game.RC.core = { scene, input: { keys: {} } };
  const car = game.RC.car;
  car.init(scene);
  const hedge = new game.THREE.Object3D();
  hedge.userData.solids = walls.map(x => ({ x: car.state.pos.x + x, z: car.state.pos.z, hx: 0.06, hz: 3 }));
  const world = new game.THREE.Group();
  world.name = 'world';
  world.add(hedge);
  scene.add(world);
  const start = car.state.pos.x, at = [];
  const run = frames => {
    for (let i = 0; i < frames; i++) {
      car.update(dt, IDLE);
      at.push(car.state.pos.x - start);
    }
  };
  run(120);
  if (hit) {
    /* its driver has got out */
    game.RC.player = { isDriving: () => false, state: { mode: 'foot' }, props: [] };
    run(1);
    hit(car);
    run(Math.round(6 / dt));
  }
  return at.slice(-30);
}

for (const fps of [20, 60, 144]) {
  test(`a car squeezed between two walls comes to rest between them at ${fps} frames a second`, () => {
    const tail = wedged([-0.5, 0.9], 1 / fps);
    assert.ok(Math.max(...tail) - Math.min(...tail) < 0.001, 'still: ' + tail.slice(-4));
    /* in the middle of the two, so as deep in one as in the other */
    assert.ok(Math.abs(tail.at(-1) - 0.2) < 0.01, 'between them: ' + tail.at(-1));
  });
}

test('a car in a gap too narrow for it comes to rest, though it starts against one side', () => {
  const tail = wedged([-1.1, 0.5], 1 / 60);
  assert.ok(Math.max(...tail) - Math.min(...tail) < 0.001, 'still: ' + tail.slice(-4));
  assert.ok(Math.abs(tail.at(-1) + 0.3) < 0.01, 'between them: ' + tail.at(-1));
});

test('a blast still throws a wedged car, and it comes to rest again', () => {
  let from, to;
  const tail = wedged([-0.5, 0.9], 1 / 60, car => {
    from = car.state.pos.z;
    car.blast({ x: car.state.pos.x, y: 1, z: from - 3 }, 8, 12, 0, 8, null, null, () => true);
    to = car.state.pos;
  });
  assert.ok(to.z - from > 0.5, 'thrown: ' + (to.z - from));
  assert.ok(Math.max(...tail) - Math.min(...tail) < 0.001, 'still again: ' + tail.slice(-4));
});

test('a car against one wall is put clear of it', () => {
  const at = wedged([0.7], 1 / 60).at(-1);
  assert.ok(at < -0.25 && at > -0.4, 'clear: ' + at);
});
