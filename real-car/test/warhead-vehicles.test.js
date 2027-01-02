/* node --test real-car/test/ — the warhead's flash wrecks cars at once. */
const test = require('./helpers/test.js'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function town(mode) {
  const scene = new THREE.Scene(), game = { Math };
  game.window = game;
  game.THREE = THREE;
  vm.createContext(game);
  const car = x => { const m = new THREE.Group(); m.position.set(x, 0, 0); scene.add(m); return m; };
  const own = car(5), parked = car(40), moving = car(90), far = car(400), hidden = car(10);
  hidden.visible = false;
  const wrecked = [], dressed = [];
  game.RC = {
    car: { mesh: own, health: {
      all: () => [parked, moving, far, hidden],
      wreck: root => !wrecked.includes(root) && !!wrecked.push(root),
      dress: (root, o) => dressed.push([root, o.plain]),
    } },
    traffic: { vehicles: [{ mesh: moving }] },
    player: { state: { mode, car: null }, props: [{ mesh: parked }] },
  };
  for (const name of ['warhead-impact', 'warhead-vehicles']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
  }
  return { RC: game.RC, scene, car, own, parked, moving, wrecked, dressed };
}
const at = { x: 0, y: 1, z: 0 };

test('every car inside is a wreck in the flash, each once; the look follows', () => {
  const t = town('driving');
  t.RC.warheadImpact.strike(at);
  assert.deepEqual(t.wrecked, [t.own, t.parked, t.moving]);
  assert.equal(t.dressed.length, 0);
  t.RC.warheadVehicles.update();
  assert.deepEqual(t.dressed.map(d => d[0]), [t.own, t.parked, t.moving], 'nearest first');
  t.RC.warheadImpact.strike(at);
  assert.equal(t.wrecked.length, 3, 'no car twice');
});

test('a few are charred a frame, and only the nearest smoke', () => {
  const t = town('driving');
  const more = Array.from({ length: 20 }, (v, i) => t.car(100 + i));
  t.RC.car.health.all = () => more.slice().reverse();
  t.RC.warheadImpact.strike(at);
  t.RC.warheadVehicles.update();
  assert.equal(t.dressed.length, 4);
  for (let i = 0; i < 10; i++) t.RC.warheadVehicles.update();
  assert.equal(t.RC.warheadVehicles.state.waiting, 0);
  assert.equal(t.dressed.filter(d => !d[1]).length, 8);
});

test("a LAN guest wrecks only the car he drives", () => {
  const t = town('driving');
  t.RC.warheadImpact.strike(at, true);
  assert.deepEqual(t.wrecked, [t.own]);
});
