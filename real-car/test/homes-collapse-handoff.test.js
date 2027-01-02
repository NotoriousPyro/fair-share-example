/* node --test — from the first bay that falls until the ruin's own copy of
 * the rooms is published, the furnished rooms still standing stay in view
 * (js/homes.js update with js/models/collapse-interiors.js publish). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the modules as the page loads them, plus a canvas stub for the bakers */
function boot() {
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
  vm.createContext(window);
  const root = path.join(__dirname, '..', 'js');
  for (const name of ['vendor/three.min', 'models/buildings', 'models/house-stairs',
    'models/interiors', 'models/upper-furnishings', 'models/upper-rooms',
    'models/shop-upper-floors', 'models/city-frontages', 'models/shop-interiors',
    'shop-access', 'building-access', 'models/airport-rooms', 'homes']) {
    loadScript.run(fs.readFileSync(path.join(root, name + '.js'), 'utf8'), window, { filename: name });
  }
  return window;
}

/* the update loop's world around one home, as app.js provides it */
function world(window, carAt, camAt) {
  const RC = window.RC, THREE = window.THREE;
  RC.app = { getState: () => 'play' };
  RC.player = { state: { mode: 'driving' }, down: false, touch: () => false };
  RC.car = { state: { pos: carAt.clone() } };
  RC.police = { state: { wanted: 0 } };
  const cam = new THREE.PerspectiveCamera();
  cam.position.copy(camAt);
  RC.camera = { camera: cam };
  return cam;
}

test('the rooms still standing stay in view until the ruin copy is published', () => {
  const window = boot();
  const RC = window.RC, THREE = window.THREE;
  const shell = new THREE.Group();
  shell.position.set(48, 0, 418);
  shell.levels = [{ object: new THREE.Group() }];
  shell.userData = {};
  const root = new THREE.Group();
  root.add(shell);
  assert.ok(RC.buildingAccess.register('airport.controlTower', shell), 'tower registered');
  const home = RC.homes.list.find(h => h.shell === shell);
  assert.ok(home, 'the tower is a home');
  world(window, new THREE.Vector3(40, 0, 410), new THREE.Vector3(40, 1.7, 410));
  for (let i = 0; i < 8; i++) RC.homes.update();
  assert.ok(home.inside && home.inside.visible, 'the furnished rooms are in view before the collapse');

  let roomsArgs = null;
  shell.userData.rooms = (ground, upper) => { roomsArgs = [ground, upper]; };
  let real = null;
  RC.buildingDamage = { fallen: () => true, furnished: () => !!real, follow() {} };

  RC.homes.update();
  assert.strictEqual(home.inside.visible, true,
    'the first falling bay does not blank the standing rooms');
  assert.strictEqual(roomsArgs[0], false, 'no plain rooms are drawn over the furnished ones');

  real = new THREE.Group();                     /* the copy is published */
  const upper = home.upper;
  home.upper = null;                            /* no floor over it was built */
  RC.homes.update();
  assert.deepStrictEqual(roomsArgs, [false, true], 'the plain rooms stay over a copy without upper floors');
  home.upper = upper;
  RC.homes.update();
  assert.strictEqual(home.inside.visible, false, 'the live rooms step aside once the copy is up');
  assert.deepStrictEqual(roomsArgs, [false, false], 'the copy shows the rooms, not the plain ones');

  /* a house with nothing left in its rooms shows what it showed before */
  real = null;
  home.inside.traverse(o => { o.visible = false; });
  home.inside.visible = true;
  RC.homes.update();
  assert.strictEqual(home.inside.visible, false, 'a crushed house is not held open');
  assert.strictEqual(roomsArgs[0], true, 'the plain rooms show for it, as before');
});
