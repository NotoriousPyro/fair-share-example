/* node --test real-car/test/*.test.js — the brake parts: pads and kits in the
 * catalogue, the race kit's bounded front bias, and what they do on the road
 * (js/tuning-parts.js, js/tuning-chassis.js, js/tyre-forces.js). Stopping
 * distances are measured with the real tyre solver, the same one driving
 * uses; the look tool is used separately for the wheel hardware. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game(store) {
  const window = { localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  } };
  window.window = window;
  const context = vm.createContext(window);
  for (const file of ['data/physicsTuning', 'save', 'tuning-parts', 'tuning-chassis', 'tyre-forces']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  return window.RC;
}

test('pads and kits are catalogue slots with stock, sports and race choices', () => {
  const RC = game({});
  const cats = RC.tuningParts.CATEGORIES.map(c => c.id);
  assert.ok(cats.indexOf('pads') >= 0 && cats.indexOf('brakes') >= 0, 'both slots exist');
  assert.strictEqual(RC.tuningParts.CATEGORIES.filter(c => c.system === 'Chassis').length, 4);
  for (const id of ['pads-sports', 'pads-race', 'brakes-sports', 'brakes-race']) {
    const p = RC.tuningParts.part(id);
    assert.ok(p && p.price > 0 && p.level >= 1, id + ' is a priced part');
  }
  assert.ok(RC.tuningParts.part('brakes-race').price > RC.tuningParts.part('brakes-sports').price);
  assert.ok(RC.tuningParts.part('pads-race').effect.brake > RC.tuningParts.part('pads-sports').effect.brake);
  /* stock is the absence of a part: nothing fitted, nothing to pay */
  assert.strictEqual(Object.keys(RC.tuningParts.fitted('own')).length, 0);
  assert.strictEqual(RC.tuningParts.performance('own').brake, 1);
});

test('the race kit needs a wheel that clears it, and the van never takes it', () => {
  const RC = game({});
  RC.save.addWallet(40000);
  assert.match(RC.tuningParts.fit('own', 'brakes-race').reason, /sports tyres/i);
  assert.strictEqual(RC.tuningParts.fit('own', 'tyres-sports').ok, true);
  assert.strictEqual(RC.tuningParts.fit('own', 'brakes-race').ok, true);
  assert.strictEqual(RC.tuningParts.fitted('own').brakes, 'brakes-race');
  /* the van's wheels never clear the race caliper */
  RC.save.saveOwnedCar({ id: '7', model: 'vehicles.van', name: 'Van' });
  assert.strictEqual(RC.tuningParts.fit('7', 'brakes-race').reason, 'Not made for this car');
  assert.strictEqual(RC.tuningParts.fit('7', 'pads-sports').ok, true, 'pads still fit the van');
  /* taking the tyres off takes the kit that stood on them */
  RC.tuningParts.remove('own', 'tyres');
  assert.strictEqual(RC.tuningParts.fitted('own').brakes, undefined);
  assert.strictEqual(RC.tuningParts.owns('own', 'brakes-race'), true, 'and stays owned');
});

test('the front bias is bounded and unlocked only by the race kit', () => {
  const RC = game({});
  RC.save.addWallet(40000);
  const bias = () => RC.tuningParts.settings('own').filter(s => s.key === 'brakeBias')[0];
  assert.strictEqual(bias().unlocked, false, 'stock and sports kits leave it locked');
  assert.strictEqual(RC.tuningParts.set('own', 'brakeBias', 0.7), false, 'cannot set it locked');
  RC.tuningParts.fit('own', 'brakes-sports');
  assert.strictEqual(bias().unlocked, false, 'the sports kit does not unlock it');
  RC.tuningParts.fit('own', 'tyres-sports');
  RC.tuningParts.fit('own', 'brakes-race');
  assert.strictEqual(bias().unlocked, true);
  assert.strictEqual(bias().value, 0.8, 'stock share until dialled');
  assert.strictEqual(RC.tuningParts.set('own', 'brakeBias', 0.7), true);
  assert.strictEqual(bias().value, 0.7);
  RC.tuningParts.set('own', 'brakeBias', 0.1);
  assert.strictEqual(bias().value, 0.65, 'bounded below');
  RC.tuningParts.set('own', 'brakeBias', 0.99);
  assert.strictEqual(bias().value, 0.85, 'bounded above');
  /* off the kit the setting keeps but stops applying */
  RC.tuningParts.remove('own', 'brakes');
  assert.strictEqual(bias().unlocked, false);
  assert.strictEqual(RC.tuningParts.settings('own').filter(s => s.key === 'brakeBias')[0].value, 0.8);
});

test('the chassis factors follow the fitted pads, kit and balance', () => {
  const RC = game({});
  const chassis = RC.tuningChassis;
  const stock = chassis.of({});
  assert.strictEqual(stock.fade, 1);
  assert.strictEqual(stock.biasShift, 0);
  const sports = chassis.of({ pads: 'pads-sports', brakes: 'brakes-sports' });
  assert.ok(sports.fade > 1.5, 'sports parts resist fade: ' + sports.fade);
  assert.strictEqual(sports.biasShift, 0, 'no race kit, no balance move');
  const race = chassis.of({ pads: 'pads-race', brakes: 'brakes-race' }, { brakeBias: 0.7 });
  assert.ok(race.fade > sports.fade);
  assert.ok(Math.abs(race.biasShift - -0.1) < 1e-9, 'the dialled share moves around the 0.8 stock');
  assert.strictEqual(chassis.of({ brakes: 'brakes-race' }, {}).biasShift, 0, 'undialled stays stock');
  assert.strictEqual(chassis.of({ brakes: 'brakes-sports' }, { brakeBias: 0.7 }).biasShift, 0,
    'the sports kit ignores the setting');
});

/* ---- the road: the real tyre solver, same stops for every fleet ---- */

function fleet(RC, input, stops) {
  const tyres = RC.tyreForces.create(), out = [];
  for (let i = 0; i < stops; i++) {
    let speed = 100 / 3.6, metres = 0;
    while (speed > 0.1 && metres < 500) {
      const m = tyres.step(1 / 60, Object.assign({ speed, brake: 1, mu: 0.9 }, input));
      speed = m.speed; metres += speed / 60;
    }
    out.push(metres);
    /* the driver lifts and cruises a moment before the next stop */
    for (let k = 0; k < 60; k++) {
      tyres.step(1 / 60, Object.assign({ speed: 100 / 3.6, brake: 0, mu: 0.9 }, input));
    }
  }
  return out;
}

const BASE = { massKg: 1400, wheelbaseM: 2.7, radiusM: 0.32, frontMu: 0.9, rearMu: 0.9 };

test('one stop from speed is exactly the stock stop, parts or not yet hot', () => {
  const RC = game({});
  const once = (extra) => fleet(RC, Object.assign({}, BASE, { brakeScale: 1, frontBias: 0.8 }, extra), 1)[0];
  const stock = once({});
  const noFade = once({ fade: 1e9 });
  assert.ok(Math.abs(stock - noFade) < 1e-9, 'a single stop never reaches the fade threshold');
  const hot = once({ brakeScale: 1.27, fade: 4.4 });
  assert.ok(hot < stock, 'better brakes stop shorter even cold: ' + hot.toFixed(2) + ' < ' + stock.toFixed(2));
});

test('repeated stops fade the stock brakes and spare the race ones', () => {
  const RC = game({});
  const stock = fleet(RC, Object.assign({}, BASE, { brakeScale: 1, frontBias: 0.8 }), 5);
  const race = fleet(RC, Object.assign({}, BASE, { brakeScale: 1.27, fade: 4.4, frontBias: 0.8 }), 5);
  assert.ok(Math.abs(stock[1] - stock[0]) < 0.5, 'the second stop is still clean');
  assert.ok(stock[4] > stock[0] + 1, 'stock brakes fade: ' + stock.map(n => n.toFixed(1)).join(', '));
  assert.ok(Math.max(...race) - Math.min(...race) < 0.5, 'race brakes hold: ' + race.map(n => n.toFixed(1)).join(', '));
  assert.ok(race[4] < stock[4] - 1.5, 'and stop shorter once hot');
  assert.ok(race[0] < stock[0], 'and from cold');
});

test('the balance moves where the braking force goes', () => {
  const RC = game({});
  const at = (bias, scale) => fleet(RC, Object.assign({}, BASE, {
    brakeScale: scale, fade: 4.4, frontBias: bias }), 1)[0];
  assert.ok(at(0.7, 1.27) < at(0.85, 1.27), 'rearward bias uses the rear axle\'s spare grip');
  assert.ok(at(0.7, 1) > at(0.8, 1), 'at stock torque a rearward bias only wastes it');
  /* and it turns the car: the same stop with a little side speed yaws more */
  function yawPeak(bias) {
    const tyres = RC.tyreForces.create();
    let speed = 100 / 3.6, peak = 0;
    while (speed > 0.1) {
      const m = tyres.step(1 / 60, Object.assign({ speed, brake: 1, mu: 0.9, lateral: 0.5 },
        BASE, { brakeScale: 1.27, fade: 4.4, frontBias: bias }));
      speed = m.speed; peak = Math.max(peak, Math.abs(m.yawRate));
    }
    return peak;
  }
  assert.ok(yawPeak(0.65) > yawPeak(0.8), 'rearward bias rotates the car more under braking');
});
