/* node --test real-car/test/*.test.js — the workshop's preview: what a part
 * would change, and what comes off with one. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function workshop() {
  const context = {};
  context.window = context;
  vm.createContext(context);
  ['data/tuning.js', 'data/physicsTuning.js', 'vehicle-handling.js', 'data/transmissions.js', 'transmission.js', 'tuning-parts.js',
    'tuning-engine.js', 'tuning-chassis.js', 'tuning-menu.js'].forEach(f =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [] };
  let wallet = 2000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  const base = { maxSpeed: RC.data.tuning.car.maxSpeed, knots: RC.data.tuning.car.accelCurve };
  const figures = parts => RC.tuningMenu.figures({ id: 'own' }, base, parts, {});
  return { RC, figures, wallet: () => wallet };
}

test('a turbo shows more pull and a quicker car before any money is spent', () => {
  const t = workshop();
  const stock = t.figures({}), turbo = t.figures(t.RC.tuningMenu.propose({}, 'turbo', 'turbo-conversion'));
  assert.ok(turbo.torque > stock.torque && turbo.power > stock.power);
  assert.ok(turbo.top > stock.top && turbo.sprint < stock.sprint);
  assert.strictEqual(t.wallet(), 2000);
});

test('refitting stock takes off what stood on the part, and refitting it is free', () => {
  const t = workshop(), parts = t.RC.tuningParts;
  parts.fit('own', 'turbo-conversion');
  parts.fit('own', 'turbo-stage-1');
  const left = t.wallet();
  assert.deepStrictEqual({ ...t.RC.tuningMenu.propose(parts.fitted('own'), 'turbo', null) }, {});
  parts.remove('own', 'turbo');
  parts.fit('own', 'turbo-conversion');
  assert.strictEqual(t.wallet(), left);
});

test('tyres and suspension show in the handling figures, not in the pull', () => {
  const t = workshop();
  const stock = t.figures({}), fitted = t.figures({ tyres: 'tyres-race', suspension: 'suspension-sports' });
  assert.ok(fitted.grip > stock.grip && fitted.front < 0 && fitted.roll < stock.roll);
  assert.strictEqual(fitted.torque, stock.torque);
});
