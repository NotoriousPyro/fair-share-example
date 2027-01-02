/* node --test real-car/test/passing-engines-kernel.test.js — the shared
 * worklet/buffer numerical kernel with a full driver and three nearby voices. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const context = { console, Math, performance, RC: {} };
context.window = context;
vm.createContext(context);
for (const name of ['engine-geometry', 'engine-pipes', 'engine-resonance', 'engine-boost',
  'engine-gears', 'engine-cycle', 'engine-families']) {
  loadScript(context, path.join(__dirname, '../js/sounds', name + '.js'));
}
const RC = context.RC;
const BLOCK = 128, BLOCKS = 256;

function engine(motor, rpm, simple) {
  const made = RC.engineCycle.create(motor.rate);
  made.receive({ spec: Object.assign({}, motor, { simple }), controls: { rpm, load: 0.7 } });
  return made;
}

function render(rate, neighbours) {
  const families = RC.engineFamilies.FAMILIES;
  const driverMotor = Object.assign({ rate }, families.everyday.motor);
  const driver = engine(driverMotor, 3000, false);
  const pool = neighbours ? ['everyday', 'muscle', 'pumper'].map((name, i) =>
    engine(Object.assign({ rate }, families[name].motor), 2400 + i * 300, true)) : [];
  const buses = [0, 1, 2].map(() => new Float32Array(BLOCK));
  const driverOutlet = new Float32Array(BLOCK * BLOCKS), times = [];
  for (let block = 0; block < 32; block++) {       /* warm the JIT, not the measurement */
    driver.render(buses[0], buses[1], buses[2], BLOCK);
    pool.forEach(made => made.render(buses[0], buses[1], buses[2], BLOCK));
  }
  for (let block = 0; block < BLOCKS; block++) {
    const started = performance.now();
    driver.render(buses[0], buses[1], buses[2], BLOCK);
    driverOutlet.set(buses[0], block * BLOCK);
    pool.forEach(made => made.render(buses[0], buses[1], buses[2], BLOCK));
    times.push(performance.now() - started);
  }
  return { driver, pool, driverOutlet, times, buses };
}

for (const rate of [44100, 48000]) {
  test('driver phase is unchanged by three neighbours at ' + rate + ' Hz', () => {
    const alone = render(rate, false), together = render(rate, true);
    assert.deepStrictEqual(together.driverOutlet, alone.driverOutlet,
      'neighbours never restart or rephase the driver');
    assert.deepStrictEqual(Array.from(together.driver.fired), Array.from(alone.driver.fired));
    assert.ok(together.driverOutlet.every(v => Number.isFinite(v) && Math.abs(v) < 1));
    together.pool.forEach(made => {
      assert.ok(made.fired.every(n => n > 0), 'every cylinder keeps firing');
      assert.ok(Math.max(...made.fired) - Math.min(...made.fired) <= 1, 'cylinders stay in turn');
    });
    together.buses.forEach(bus => assert.ok(bus.every(v => Number.isFinite(v) && Math.abs(v) < 1)));
    const sorted = together.times.slice().sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    const quantum = BLOCK / rate * 1000;
    console.log('driver + three nearby engines at ' + rate + ' Hz: p95 ' +
      p95.toFixed(3) + ' ms per ' + quantum.toFixed(3) + ' ms quantum (' +
      (p95 / quantum * 100).toFixed(1) + '%)');
  });
}
