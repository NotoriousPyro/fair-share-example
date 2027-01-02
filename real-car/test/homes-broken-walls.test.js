/* node --test real-car/test/ — a wall broken through wants its rooms now.
 * Only the two nearest street views used to build and show their furnished
 * rooms; any house further off kept the plain distant rooms behind its
 * windows (js/models/distant-rooms.js), so a hole blasted through its wall
 * showed a grey slab until its rooms happened to be built — in a pursuit,
 * never. js/homes.js hears of a hole (rc:wall-holed when its skin goes,
 * rc:structure-damaged when a wall breaks through) and, while the hole can
 * be seen, builds that house's rooms ahead of the queue and shows them, as
 * it already does for a car come through a wall. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the modules as the page loads them, plus a canvas stub for the bakers.
 * One context for the whole file: the modules and the plans they cache are
 * immutable fixtures. Every case empties the homes list and clears the
 * module state before it builds its own houses, so no case sees another's.
 */
let shared = null;
function boot() {
  if (shared) return shared;
  const window = { RC: {} };
  const ctx2d = new Proxy(function () {}, {
    get: (t, k) => (k === 'canvas' ? { width: 4, height: 4 } : ctx2d),
    set: () => true,
    apply: () => ctx2d
  });
  window.document = {
    createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d })
  };
  window.window = window;
  window.console = { warn() {}, log() {} };
  window.performance = performance;
  const listeners = {};
  window.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
  window.dispatchEvent = event => (listeners[event.type] || []).forEach(fn => fn(event));
  vm.createContext(window);
  const root = path.join(__dirname, '..', 'js');
  for (const name of ['vendor/three.min', 'models/buildings', 'models/house-stairs',
    'models/interiors', 'models/upper-furnishings', 'models/upper-rooms',
    'models/shop-upper-floors', 'models/city-frontages', 'models/shop-interiors',
    'shop-access', 'building-access', 'models/airport-rooms', 'homes']) {
    loadScript.run(fs.readFileSync(path.join(root, name + '.js'), 'utf8'), window, { filename: name });
  }
  return shared = window;
}

/* a clean slate for each case: no homes, no opened walls, no half-built
 * rooms and no frame budget left over from an earlier case */
function fresh(window) {
  window.RC.homes.list.length = 0;
  window.RC.homes.clear();
  delete window.RC.frameBudget;
}

/* the update loop's world around the homes, as app.js provides it */
function world(window, carAt, wanted, camAt) {
  const RC = window.RC, THREE = window.THREE;
  RC.app = { getState: () => 'play' };
  RC.player = { state: { mode: 'driving' }, down: false, touch: () => false };
  RC.car = { state: { pos: carAt.clone() } };
  RC.police = { state: { wanted: wanted } };
  RC.buildingDamage = { fallen: () => false, furnished: () => false };
  RC.camera = { camera: new THREE.PerspectiveCamera() };
  RC.camera.camera.position.copy(camAt || carAt);
}

/* a real two-storey street house, the kind a blast opens */
function house(window, x, z) {
  const RC = window.RC, THREE = window.THREE;
  const plan = RC.models.interiors.streetPlan(8, 14, 10, 6);
  const shell = new THREE.Group();
  new THREE.Group().add(shell);   /* prepare hangs the rooms on shell.parent */
  shell.position.set(x || 0, 0, z || 0);
  shell.userData = { plan: plan, floorY: plan.floorY, wallFinish: 'lap',
    size: { x: 14, z: 10, height: 6 } };
  const hinge = new THREE.Object3D();   /* the leaf doorControl swings */
  hinge.name = 'front-door';
  shell.add(hinge);
  shell.userData.frontDoor = RC.models.buildings.kit.doorControl(shell, plan);
  shell.updateMatrixWorld(true);
  RC.homes.add('test house', plan.kind, shell);
  return { shell: shell, home: RC.homes.list[RC.homes.list.length - 1], plan: plan };
}

function blast(window, shell, type) {
  window.dispatchEvent({ type: type || 'rc:wall-holed',
    detail: { body: shell, level: 1, x0: 0, x1: 2, z0: 5, z1: 5 } });
}

test('a broken wall builds and shows its rooms, outside the two nearest views and in a pursuit', () => {
  const window = boot();
  fresh(window);
  const RC = window.RC, THREE = window.THREE;
  /* the car is far off with two nearer houses; the camera looks at the
     blasted house, as a scene that holds the camera apart does */
  const nearA = house(window, 0, -290), nearB = house(window, 0, -286);
  const { shell, home } = house(window, 0, 30);
  const seen = [];
  shell.userData.rooms = (ground, upper) => seen.push([ground, upper]);
  world(window, new THREE.Vector3(0, 0, -300), 5, new THREE.Vector3(0, 4, 34));

  /* driving past with a wanted level: no neighbour is built, and this house
     is not one of the two nearest street views either */
  for (let i = 0; i < 5; i++) RC.homes.update();
  assert.ok(!home.job && !home.inside && !home.near, 'no rooms before the blast');
  assert.ok(!nearA.home.job && !nearB.home.job, 'a pursuit builds no neighbour');

  /* the blast breaks the upper wall through */
  blast(window, shell);
  RC.homes.update();
  assert.ok(home.job || home.inside, 'the broken-through house is prepared at once');

  /* and it finishes: the ground floor, then the upper storey */
  for (let i = 0; i < 3000 &&
      !(home.inside && home.upper && home.upper.length > 1 && home.upper[1] && home.upper[1].visible); i++) {
    RC.homes.update();
  }
  assert.ok(home.inside, 'the ground floor is built');
  assert.ok(home.upper && home.upper.length > 1 && home.upper[1] && home.upper[1].visible,
    'the upper storey is built behind the hole');

  /* shown though it is not a near street view: the plain rooms stand down */
  assert.ok(!home.near, 'still not one of the two nearest views');
  assert.ok(home.inside.visible, 'the furnished rooms are shown while the hole can be seen');
  assert.deepEqual(seen[seen.length - 1], [false, false], 'the plain rooms are hidden');
  assert.ok(!nearA.home.inside && !nearB.home.inside, 'the pursuit still builds no neighbour');

  /* out of sight the plain rooms return; back in sight the furnished ones
     do, the mark outliving the building */
  RC.camera.camera.position.set(0, 4, 500);
  RC.homes.update();
  assert.ok(!home.inside.visible, 'out of sight the plain rooms are kept');
  RC.camera.camera.position.set(0, 4, 34);
  RC.homes.update();
  assert.ok(home.inside.visible, 'back in sight the furnished rooms return');

  /* made good: the hole is gone, the plain rooms are enough again */
  window.dispatchEvent({ type: 'rc:structure-restored', detail: { body: shell } });
  RC.homes.update();
  assert.ok(!home.inside.visible, 'a house made good keeps its plain rooms');
  assert.deepEqual(seen[seen.length - 1], [true, true], 'the plain rooms are shown again');
});

test('a house made good before its rooms are built wants no rooms', () => {
  const window = boot();
  fresh(window);
  const RC = window.RC, THREE = window.THREE;
  const { shell, home } = house(window, 0, 30);
  world(window, new THREE.Vector3(0, 0, -300), 5, new THREE.Vector3(0, 4, 34));
  blast(window, shell, 'rc:structure-damaged');
  window.dispatchEvent({ type: 'rc:structure-restored', detail: { body: shell } });
  for (let i = 0; i < 5; i++) RC.homes.update();
  assert.ok(!home.job && !home.inside, 'no rooms are built for a wall made good');
});

test('a blast that opens a whole street builds the nearest, and drops none to build another', () => {
  const window = boot();
  fresh(window);
  const RC = window.RC, THREE = window.THREE;
  const street = [0, 1, 2, 3, 4, 5, 6].map(i => house(window, i * 6, 30));
  world(window, new THREE.Vector3(0, 0, -300), 5, new THREE.Vector3(0, 4, 34));
  street.forEach(h => blast(window, h.shell));
  RC.frameBudget = { run: (most, work) => work(Infinity) };   /* a room a frame */
  const built = new Set();
  let dropped = 0;
  for (let i = 0; i < 60; i++) {
    RC.homes.update();
    street.forEach((h, n) => {
      if (h.home.inside) built.add(n);
      else if (built.delete(n)) dropped++;
    });
  }
  assert.strictEqual(dropped, 0, 'no rooms are thrown away to build others');
  assert.ok(built.has(0) && built.size < street.length, 'the nearest: ' + [...built]);
});
