// A road car is furnished as it is made, not first when somebody gets in.
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of ['vendor/three.min', 'assets/models', 'data/tuning', 'tuning-parts',
    'tuning-mass', 'parts/cage', 'models/starter-body', 'models/starter-detail',
    'models/sedan', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim',
    'models/fitted-cabin', 'models/road-cars', 'models/street-variants', 'models/vehicle-access',
    'models/sedan-parts', 'models/vehicles', 'models/emergency-seats', 'models/firetruck-cabin',
    'models/fleet-cabins', 'models/cabin-occupants', 'models/roll-cage', 'models/chassis-bracing']) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  const RC = context.RC;
  const data = { carParts: {}, ownedCars: [] };
  let wallet = 10000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  const visit = { open: false, slot: null, proposed: {}, mesh: null };
  RC.workshop = { state: () => visit };
  context.RC.car = { state: { gear: 1, cvt: false, handbrake: false } };
  return { RC, THREE: context.THREE, visit, data };
}

test('an unentered road car shows seats and door cards, once', () => {
  const { RC } = game();
  const count = (root, name) => {
    let n = 0;
    root.traverse(o => { if (o.name === name) n++; });
    return n;
  };
  for (const kind of ['sedan', 'hatch', 'coupe', 'estate', 'van']) {
    const car = RC.models.vehicles[kind](0x8c3a3a);
    assert.equal(count(car, 'sedan-interior'), 1, kind);
    assert.equal(count(car, 'door-lining'), 2, kind);
    assert.equal(car.getObjectByName('engine-block').visible, false, kind);
    RC.models.sedanParts.attachRoad(car);
    assert.equal(count(car, 'sedan-interior'), 1, kind + ' entered');
    assert.equal(count(car, 'door-lining'), 0, kind + ': the split doors bring their own');
    assert.equal(count(car, 'door-fittings'), 2, kind);
    assert.equal(car.getObjectByName('engine-block').visible, true, kind);
  }
});

test('the cabin fittings keep their own kind\'s scale', () => {
  const { RC } = game();
  for (const kind of ['sedan', 'hatch', 'coupe', 'estate', 'van']) {
    const car = RC.models.vehicles[kind](0x8c3a3a);
    const cabin = car.getObjectByName('sedan-interior');
    const want = (RC.models.streetVariants || {})[kind] || {};
    assert.ok(cabin, kind + ': furnished as it is made');
    assert.strictEqual(cabin.scale.z, want.cabinZ || 1.06, kind + ': cabin length');
    assert.strictEqual(cabin.scale.y, want.roof || 1, kind + ': cabin height');
  }
});
