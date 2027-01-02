/* node --test real-car/test/tuning-cooling.test.js — the radiator and oil
 * cooler: what heat a long hard run leaves, and where a cooler has no room. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const context = { console };
  context.window = context;
  vm.createContext(context);
  ['tuning-parts', 'tuning-engine', 'parts/cooling'].forEach(f =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC;
  const data = { carParts: {}, ownedCars: ['sedan', 'hatch', 'coupe'].map(m => ({ id: m, model: 'vehicles.' + m })) };
  let wallet = 50000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet, spendWallet: n => { wallet -= n; return true; } };
  return { RC, parts: RC.tuningParts, engine: RC.tuningEngine, wallet: () => wallet };
}

const TURBO = { turbo: 'turbo-conversion', stage: 'turbo-stage-3', intercooler: 'intercooler-race' };
const COOLED = { ...TURBO, radiator: 'radiator-sports', oilcooler: 'oilcooler-race' };

/* flat out for `seconds`, then the pull factor */
function drive(engine, seconds, load, speed) {
  let pull = 0;
  for (let t = 0; t < seconds; t += 0.05) pull = engine.step(0.05, 4500, load, 3, 0.2, speed);
  return pull;
}

test('a long hard pull soaks a hot turbo, cooling holds it off and it recovers', () => {
  const { engine } = game();
  engine.use(TURBO);
  const fresh = drive(engine, 4, 1, 30), soaked = drive(engine, 80, 1, 30);
  assert.ok(soaked < fresh - 0.05, 'pull fades: ' + fresh + ' to ' + soaked);
  assert.ok(engine.state.soak <= 1);
  const hot = engine.state.soak;
  drive(engine, 60, 0, 20);
  assert.ok(engine.state.soak < hot / 3, 'cools off the throttle');

  engine.use(COOLED);
  drive(engine, 80, 1, 30);
  assert.ok(engine.state.soak < 0.35, 'race cooling stays under the limit');
  const run = engine.hardRun(TURBO, 60, 30), better = engine.hardRun(COOLED, 60, 30);
  assert.ok(run.lost > 0 && run.lost <= 0.4 && better.lost === 0);
  assert.ok(run.recovery > better.recovery);
});

test('a stock car and a mild turbo never lose pull to heat', () => {
  const { engine } = game();
  engine.use({});
  assert.strictEqual(drive(engine, 60, 1, 10), 1);
  assert.strictEqual(engine.state.soak, 0);
  assert.strictEqual(engine.hardRun({ turbo: 'turbo-conversion', stage: 'turbo-stage-1' }, 600, 0).lost, 0);
});

test('every car takes an oil cooler beside a charge cooler, in either order', () => {
  const { parts } = game();
  for (const car of ['own', 'hatch', 'sedan']) {
    assert.ok(parts.fit(car, 'oilcooler-sports').ok, car);
    assert.ok(parts.fit(car, 'turbo-conversion').ok, car);
    assert.ok(parts.fit(car, 'intercooler-sports').ok, car);
    assert.ok(parts.fit(car, 'oilcooler-race').ok, car);
    assert.strictEqual(parts.fitted(car).intercooler, 'intercooler-sports');
  }
});
