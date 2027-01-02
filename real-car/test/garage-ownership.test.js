/* node --test real-car/test/*.test.js — which car the workshop may tune: only
 * one he has a record of, whatever the car itself says. */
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
  ['data/tuning', 'data/transmissions', 'vehicle-handling', 'transmission', 'tuning-parts']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [] };
  RC.save = { load: () => data, save() {} };
  RC.player = { state: { mode: 'driving', car: null } };
  const drive = car => { RC.player.state.car = car; return RC.tuningParts.current(); };
  return { RC, data, drive };
}

const bought = { kind: 'parked', entry: { edgeId: 'dealership', t: 'van', owned: true } };

test('a borrowed car is not his to tune', () => {
  const t = game();
  assert.strictEqual(t.drive({ kind: 'parked', entry: {} }), null);
  assert.strictEqual(t.drive({ kind: 'own' }), 'own');
});

test('a bought car is his only while its record is kept', () => {
  const t = game();
  t.data.ownedCars.push({ id: 'van', name: 'Van', model: 'vehicles.van' });
  assert.strictEqual(t.drive(bought), 'van');
  t.data.ownedCars.length = 0;
  assert.strictEqual(t.drive(bought), null);
  t.RC.player.state.mode = 'foot';
  assert.strictEqual(t.RC.tuningParts.current(), 'own', 'on foot it falls back to his own car');
});
