/* node --test real-car/test/*.test.js — chassis bracing and the roll cage
 * as catalogue fittings: four levels in one slot, priced as fitted jobs,
 * weighing once on the axles, stiffening the shell against body roll, and
 * refused on the vans and ambulances no cage is made for. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const context = {};
  context.window = context;
  vm.createContext(context);
  ['data/tuning', 'data/physicsTuning', 'tuning-parts', 'tuning-mass', 'tuning-chassis',
    'parts/cage']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [
    { id: 'v1', name: 'Van', model: 'vehicles.van' },
    { id: 'a1', name: 'Ambulance', model: 'vehicles.ambulance' },
    { id: 'h1', name: 'Hatch', model: 'vehicles.hatch' }
  ] };
  let wallet = 10000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  return RC;
}

test('four fittings in one chassis slot, each a priced job', () => {
  const RC = game(), tp = RC.tuningParts;
  const cat = tp.CATEGORIES.filter(c => c.id === 'cage')[0];
  assert.ok(cat && cat.system === 'Chassis' && cat.name === 'Roll cage');
  const parts = Array.from(tp.catalogue().filter(p => p.slot === 'cage'));
  assert.deepStrictEqual(parts.map(p => [p.id, p.level, p.price]), [
    ['brace-strut', 1, 340], ['brace-body', 2, 780],
    ['cage-hoop', 3, 1450], ['cage-competition', 4, 2900]
  ]);
});

test('no cage is made for a van or an ambulance, and the hatch takes one', () => {
  const RC = game(), tp = RC.tuningParts;
  for (const id of ['brace-strut', 'brace-body', 'cage-hoop', 'cage-competition']) {
    assert.strictEqual(tp.blocker('v1', id), 'Not made for this car');
    assert.strictEqual(tp.blocker('a1', id), 'Not made for this car');
    assert.strictEqual(tp.blocker('h1', id), null);
    assert.strictEqual(tp.blocker('own', id), null);
  }
  assert.strictEqual(tp.fit('v1', 'cage-hoop').ok, false);
});

test('the fitting weighs once, on the axle its bars sit over', () => {
  const RC = game(), tp = RC.tuningParts;
  const weigh = () => RC.tuningMass.forCar('own', { kg: 1500 });
  const stock = weigh();
  assert.strictEqual(stock.kg, 1500);
  assert.strictEqual(tp.fit('own', 'cage-hoop').ok, true);
  assert.strictEqual(RC.save.wallet(), 10000 - 1450);
  const hoop = weigh();
  assert.strictEqual(hoop.kg, 1524, 'the hoop counted once');
  assert.ok(hoop.front < stock.front, 'its weight sits behind the front axle');
  /* the competition cage replaces the hoop in the same slot: no double count */
  assert.strictEqual(tp.fit('own', 'cage-competition').cost, 2900);
  const full = weigh();
  assert.strictEqual(full.kg, 1542);
  assert.ok(full.kg < hoop.kg + 42, 'the hoop is not counted on top');
  /* the strut brace sits over the front axle */
  tp.remove('own', 'cage');
  tp.fit('own', 'brace-strut');
  const strut = weigh();
  assert.strictEqual(strut.kg, 1504);
  assert.ok(strut.front > stock.front, 'its weight sits over the front axle');
  tp.remove('own', 'cage');
  assert.strictEqual(weigh().kg, 1500);
});

test('a braced shell rolls less, and stock rolls as it did', () => {
  const RC = game(), chassis = RC.tuningChassis;
  const stock = chassis.of({}, {});
  assert.strictEqual(stock.roll, 1);
  assert.strictEqual(chassis.of({ cage: 'brace-strut' }, {}).roll, 0.95);
  assert.strictEqual(chassis.of({ cage: 'brace-body' }, {}).roll, 0.9);
  assert.strictEqual(chassis.of({ cage: 'cage-hoop' }, {}).roll, 0.82);
  assert.strictEqual(chassis.of({ cage: 'cage-competition' }, {}).roll, 0.7);
  /* the road reads it through forCar, as fitted */
  RC.tuningParts.fit('own', 'cage-competition');
  assert.strictEqual(chassis.forCar('own').roll, 0.7);
  /* other chassis figures are untouched by the bracing */
  const braced = chassis.of({ cage: 'cage-competition' }, {});
  assert.strictEqual(braced.grip, stock.grip);
  assert.strictEqual(braced.spring, stock.spring);
});

test('the workshop preview puts the candidate\'s own level on the car', () => {
  const RC = game();
  const calls = [];
  RC.models = { chassisBracing: { apply: (root, level) => calls.push([root, level]) } };
  const family = RC.tuningParts.family('cage');
  const build = { group: name => ({ name }) };
  const car = { mesh: { name: 'car' } };
  /* the candidate map reaches hardware as its fourth argument
   * (js/models/workshop-running-gear.js) */
  family.hardware({}, build, car, { cage: 'cage-competition' });
  family.hardware({}, build, car, { cage: 'brace-strut' });
  family.hardware({}, build, car, {});
  assert.deepStrictEqual(calls, [[car.mesh, 4], [car.mesh, 1], [car.mesh, 0]]);
  const g = family.hardware({}, build, car, { cage: 'cage-hoop' });
  assert.equal(g.name, 'workshop-cage', 'an empty group for the visit to clear');
});

test('the comparison carries its own rows', () => {
  const RC = game(), family = RC.tuningParts.family('cage');
  assert.ok(family && family.rows && family.mass && family.flex && family.hardware);
  const row = (name, unit, from, to, more, digits) => ({ name, unit, from, to, more, digits });
  const a = { mass: 1500, frontKg: 900, roll: 1, response: 1, sprint: 9 },
    b = { mass: 1542, frontKg: 913, roll: 0.7, response: 1.02, sprint: 9.2 };
  const rows = Array.from(family.rows(a, b, row));
  assert.deepStrictEqual(rows.map(r => r.name),
    ['Weight', 'On front axle', 'Body roll', 'Turn-in', '0–100 km/h']);
  assert.strictEqual(rows[0].unit, 'kg');
  assert.strictEqual(rows[2].from, 100);
  assert.strictEqual(rows[2].to, 70);
});
