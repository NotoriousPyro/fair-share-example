/* node --test real-car/test/*.test.js — the open door's edge panels: thin
 * walls on the swinging pivot joining the skin's cut boundary to the inner
 * card at the front, rear and bottom, flush at every hinge angle, open at
 * the top (js/models/fitted-cabin.js edges, js/models/sedan-parts.js skin
 * tags). Built on the real cars: the muscle coupe and other road cars
 * through js/models/fleet-cabins.js, the packed player sedan directly. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

let G = null;   /* one heavy context shared by the tests: cars are independent */
function game() {
  if (G) return G;
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  const files = ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tuning-parts',
    'tuning-mass', 'parts/ballast', 'tyre-forces',
    'assets/models', 'models/starter-body', 'models/starter-detail', 'models/sedan',
    'models/cockpit', 'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin',
    'models/road-cars', 'models/street-variants', 'models/vehicle-access', 'models/sedan-parts',
    'models/vehicles', 'models/emergency-seats', 'models/firetruck-cabin',
    'models/fleet-cabins', 'models/cabin-occupants'];
  files.forEach(f => loadScript.run((f.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
    fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC;
  RC.save = { load: () => ({ carParts: {}, ownedCars: [] }), save() {}, wallet: () => 100000,
    spendWallet: () => true };
  RC.car = { state: { gear: 1, cvt: false, handbrake: false } };
  return G = { RC, THREE: context.THREE };
}

/* a root's meshes' box in the door pivot's own metres: the swing never
 * enters the measure, so this is the same open or closed */
function pivotBox(THREE, door, root) {
  door.updateMatrixWorld(true);
  const toDoor = new THREE.Matrix4().copy(door.matrixWorld).invert();
  const box = new THREE.Box3(), part = new THREE.Box3(), m = new THREE.Matrix4();
  root.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    m.multiplyMatrices(toDoor, o.matrixWorld);
    part.copy(o.geometry.boundingBox).applyMatrix4(m);
    box.union(part);
  });
  return box;
}

function skinBox(THREE, door) {
  const skins = [];
  door.traverse(o => { if (o.isMesh && o.userData.skin) skins.push(o); });
  const box = new THREE.Box3();
  skins.forEach(o => box.union(pivotBox(THREE, door, o)));
  return box;
}

/* the outboard and inboard extremes of a box for a door side */
function extremes(side, box) {
  return { out: side < 0 ? box.min.x : box.max.x, inn: side < 0 ? box.max.x : box.min.x };
}

function checkDoor(THREE, car, name, why) {
  const door = car.getObjectByName(name);
  assert.ok(door, why + ': ' + name + ' exists');
  const side = name === 'doorLeft' ? -1 : 1;
  const edge = door.getObjectByName('door-edge');
  const card = door.getObjectByName('door-card');
  assert.ok(card, why + ': ' + name + ' has its inner card');
  assert.ok(edge, why + ': ' + name + ' has edge panels');
  assert.strictEqual(edge.parent, door, why + ': the edges hang on the swinging pivot');
  const eb = pivotBox(THREE, door, edge), sb = skinBox(THREE, door), cb = pivotBox(THREE, door, card);
  const e = extremes(side, eb), s = extremes(side, sb), c = extremes(side, cb);
  /* x compared in outboard coordinates (side * x grows towards the skin) */
  assert.ok(side * e.inn <= side * c.out + 0.02, why + ': the edge reaches the card face ' +
    [side * e.inn, side * c.out].join(' '));
  assert.ok(side * e.out >= side * c.out + 0.05, why + ': the edge spans the cavity out to the skin ' +
    [side * e.out, side * c.out].join(' '));
  assert.ok(side * e.out <= side * s.out + 0.01, why + ': the edge stays behind the skin ' +
    [side * e.out, side * s.out].join(' '));
  assert.ok(eb.min.z <= sb.min.z + 0.01, why + ': the front edge is closed ' +
    [eb.min.z, sb.min.z].join(' '));
  assert.ok(eb.max.z >= sb.max.z - 0.01, why + ': the rear edge is closed ' +
    [eb.max.z, sb.max.z].join(' '));
  assert.ok(eb.min.y <= sb.min.y + 0.01, why + ': the bottom edge is closed ' +
    [eb.min.y, sb.min.y].join(' '));
  assert.ok(eb.max.y <= cb.max.y + 0.01, why + ': the window opening stays clear ' +
    [eb.max.y, cb.max.y].join(' '));
  assert.ok(edge.geometry.attributes.position.count > 0, why + ': the panels have faces');
  return { door, edge, eb };
}

test('the open coupe door closes its edges between skin and card, flush at any angle', () => {
  const { RC, THREE } = game();
  const car = RC.models.vehicles.coupe(0x8c3a3a);
  assert.ok(RC.models.fleetCabins.fit(car), 'the coupe takes its fleet cabin');
  for (const name of ['doorLeft', 'doorRight']) {
    const { door, edge, eb } = checkDoor(THREE, car, name, 'coupe');
    /* flush at every hinge angle: the panels are rigid on the pivot, so
     * their pivot-local box cannot change when the door swings */
    const before = eb.clone();
    door.rotation.y = (name === 'doorLeft' ? -1 : 1) * 1.15;
    car.updateMatrixWorld(true);
    const after = pivotBox(THREE, door, edge);
    for (const k of ['min', 'max']) for (const a of ['x', 'y', 'z']) {
      assert.ok(Math.abs(before[k][a] - after[k][a]) < 1e-6,
        'coupe: the edge is rigid on the pivot, ' + k + '.' + a);
    }
    door.rotation.y = 0;
    car.updateMatrixWorld(true);
  }
});

test('the edges come off with the cabin and come back with a refit', () => {
  const { RC, THREE } = game();
  const car = RC.models.vehicles.coupe(0x8c3a3a);
  RC.models.fleetCabins.fit(car);
  const door = car.getObjectByName('doorLeft');
  assert.ok(door.getObjectByName('door-edge'), 'fitted');
  RC.models.fleetCabins.dispose(car);
  assert.strictEqual(door.getObjectByName('door-edge'), undefined, 'dispose takes the edges off');
  assert.strictEqual(door.getObjectByName('door-card'), undefined, 'and the card');
  RC.models.fleetCabins.fit(car);
  checkDoor(THREE, car, 'doorLeft', 'refit');
});

test('the other road cars and the packed player car keep their closed fit', () => {
  const { RC, THREE } = game();
  const saloon = RC.models.vehicles.sedan(0x4f86c6);
  RC.models.fleetCabins.fit(saloon);
  const van = RC.models.vehicles.van(0xb8bcc0);
  RC.models.fleetCabins.fit(van);
  for (const [tag, car] of [['saloon', saloon], ['van', van]]) {
    for (const name of ['doorLeft', 'doorRight']) checkDoor(THREE, car, name, tag);
  }
  /* the packed player sedan: panels from attach, cabin fitted directly */
  const own = RC.models.sedan({});
  const pivots = RC.models.sedanParts.attach(own);
  const model = pivots.doorLeft && pivots.doorLeft.parent;
  assert.ok(model && RC.fittedCabin.fit(model), 'the packed car takes its cabin');
  for (const name of ['doorLeft', 'doorRight']) checkDoor(THREE, own, name, 'packed');
  RC.fittedCabin.dispose(model);
  assert.strictEqual(own.getObjectByName('doorLeft').getObjectByName('door-edge'), undefined,
    'packed: dispose takes the edges off');
});
