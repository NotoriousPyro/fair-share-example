/* node --test real-car/test/ — an upper floor with no windows must not abort
 * the rest of every game update (js/homes.js sightlines). Reproduced live at
 * the airport control tower: its floors are built with windows: [], and
 * sightlines read data.windows[0][4] every frame once the stack is visible. */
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

test('the airport control tower plan: windowless upper floors never abort update', () => {
  const window = boot();
  const RC = window.RC, THREE = window.THREE;
  /* the tower as world/placement.js landmarks it, through the real
     buildingAccess -> shopAccess -> homes registration chain */
  const shell = new THREE.Group();
  shell.position.set(48, 0, 418);
  shell.levels = [{ object: new THREE.Group() }];
  shell.userData = {};
  const root = new THREE.Group();
  root.add(shell);
  assert.ok(RC.buildingAccess.register('airport.controlTower', shell), 'tower registered');
  const home = RC.homes.list.find(h => h.shell === shell);
  assert.ok(home, 'the tower is a home');
  assert.ok(home.commercial && home.shell.userData.premises.build, 'real premises.build path');

  const cam = world(window, new THREE.Vector3(40, 0, 410), new THREE.Vector3(40, 1.7, 410));

  /* drive the real update: prepare lays the ground floor, storeys builds the
     three upper floors one per call, then sightlines runs on the visible stack */
  for (let i = 0; i < 8; i++) RC.homes.update();

  assert.ok(home.inside, 'ground floor prepared');
  assert.strictEqual(home.upper.length, 4, 'all three upper floors built');
  const floors = home.upper.filter(Boolean);
  assert.strictEqual(floors.length, 3);
  const cab = floors.pop();                 /* glazed all round, unlike the shaft */
  assert.strictEqual(cab.userData.windows.length, 4, 'the cab lists its glass');
  /* from far off the view is flat enough to pass over the cab's floor */
  cam.position.set(-100, 1.7, 418);
  RC.homes.update();
  assert.ok(cab.fittings.every(e => e.item.visible), 'and shows what stands behind it');
  cam.position.set(40, 1.7, 410);
  RC.homes.update();
  floors.forEach(f => {
    assert.strictEqual(f.userData.windows.length, 0, 'the shaft floor is genuinely windowless');
    assert.ok(f.visible, 'the finished stack is visible');
    assert.ok(f.fittings.length > 0, 'fittings were collected');
  });

  /* from the street the windowless floors keep their wall plane but hide
     what stands inside it; step inside and everything shows again */
  const count = f => f.fittings.filter(e => e.item.visible).length;
  const street = floors.map(count);
  floors.forEach((f, i) => assert.ok(street[i] < f.fittings.length,
    'floor ' + i + ' hides its interior from the street'));
  cam.position.set(48, 4.5, 418);           /* inside the tower footprint */
  RC.homes.update();
  floors.forEach((f, i) => assert.strictEqual(count(f), f.fittings.length,
    'floor ' + i + ' shows everything from inside'));
});

test('a floor with no window data at all is left alone, and other storeys still run', () => {
  const window = boot();
  const RC = window.RC, THREE = window.THREE;
  const shell = new THREE.Group();
  shell.position.set(48, 0, 418);
  shell.levels = [{ object: new THREE.Group() }];
  shell.userData = {};
  new THREE.Group().add(shell);
  RC.buildingAccess.register('airport.controlTower', shell);
  const home = RC.homes.list.find(h => h.shell === shell);
  const cam = world(window, new THREE.Vector3(40, 0, 410), new THREE.Vector3(40, 1.7, 410));
  for (let i = 0; i < 8; i++) RC.homes.update();
  const floors = home.upper.filter(Boolean);
  assert.strictEqual(floors.length, 3);

  /* missing data (never generated) is not the same as generated-empty:
     that floor is left exactly as it was, and the others still update */
  const gone = floors[0];
  const was = gone.fittings.map(e => e.item.visible);
  delete gone.userData.windows;
  assert.doesNotThrow(() => RC.homes.update());
  assert.deepStrictEqual(gone.fittings.map(e => e.item.visible), was,
    'the floor with missing data is left untouched');
  cam.position.set(48, 4.5, 418);
  assert.doesNotThrow(() => RC.homes.update());
  floors.slice(1).forEach(f => assert.strictEqual(
    f.fittings.filter(e => e.item.visible).length, f.fittings.length,
    'the other storeys still show everything from inside'));
});

test('window views on floors that have windows still work', () => {
  const window = boot();
  const RC = window.RC, THREE = window.THREE;
  /* a real street plan with stairs, built by the real upper-rooms builder */
  const plan = RC.models.interiors.streetPlan(0, 10, 8, 5);
  assert.ok(plan.stairs && plan.stairs.levels.length > 1, 'the plan has upper floors');
  const shell = new THREE.Group();
  shell.position.set(40, 0, 430);
  shell.userData = { plan: plan, frontDoor: { angle: 0, maxAngle: 1.6 } };
  new THREE.Group().add(shell);
  RC.homes.add('control ' + shell.position.x + ',' + shell.position.z, plan.kind, shell);
  const home = RC.homes.list.find(h => h.shell === shell);
  home.inside = new THREE.Group();       /* finished ground floor: storeys builds the uppers */
  const cam = world(window, new THREE.Vector3(40, 0, 410), new THREE.Vector3(40, 1.7, 410));
  for (let i = 0; i < 8; i++) RC.homes.update();

  const floors = (home.upper || []).filter(Boolean);
  assert.ok(floors.length > 0, 'upper floors built');
  const floor = floors[0];
  assert.ok(floor.userData.windows.length > 0, 'this floor really has windows');
  assert.ok(floor.fittings.length > 0);
  const street = floor.fittings.filter(e => e.item.visible).length;
  assert.ok(street > 0 && street < floor.fittings.length,
    'from the street some fittings show through the windows and the rest stay hidden');
  cam.position.set(40, 4.5, 430);           /* inside the footprint */
  RC.homes.update();
  assert.strictEqual(floor.fittings.filter(e => e.item.visible).length, floor.fittings.length,
    'from inside, every fitting shows');
});
