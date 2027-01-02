'use strict';
/* The turbo family's ordering: conversion, then intercooler, then stage;
 * cooling before even the first stage; old paid builds keep their boost;
 * removal keeps what was bought. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const loadScript = require('./helpers/load-script.js');

function game(store) {
  const window = { localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  } };
  window.window = window;
  const context = vm.createContext(window);
  for (const file of ['save', 'tuning-parts', 'tuning-turbo']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  return window.RC;
}

test('the catalogue orders conversion, intercooler, then stage', () => {
  const RC = game({});
  const ids = RC.tuningParts.CATEGORIES.map(c => c.id);
  const turbo = ids.indexOf('turbo'), cooler = ids.indexOf('intercooler'), stage = ids.indexOf('stage');
  assert.ok(turbo >= 0 && turbo < cooler && cooler < stage,
    'order was ' + ids.slice(turbo, stage + 1).join(', '));
});

test('a fresh car cannot buy out of order, and each reason names the hardware', () => {
  const RC = game({});
  RC.save.addWallet(40000);
  const start = RC.save.wallet();
  const parts = RC.tuningParts;

  /* stage first: the conversion is named */
  assert.match(parts.fit('own', 'turbo-stage-1').reason, /turbo conversion/i);
  /* cooler before the conversion: the conversion is named again */
  assert.match(parts.fit('own', 'intercooler-sports').reason, /turbo conversion/i);
  assert.strictEqual(parts.fit('own', 'turbo-conversion').cost, 5500);
  /* stage before the cooler: the cooler is named, not a generic message */
  const reason = parts.fit('own', 'turbo-stage-1').reason;
  assert.match(reason, /intercooler/i);
  assert.match(reason, /sports intercooler/i);
  assert.strictEqual(parts.fit('own', 'intercooler-sports').cost, 1150);
  assert.strictEqual(parts.fit('own', 'turbo-stage-1').cost, 800);
  /* paid once per car: the wallet took exactly the three prices */
  assert.strictEqual(RC.save.wallet(), start - 5500 - 1150 - 800);
  /* and refitting what he owns is free */
  parts.remove('own', 'stage');
  assert.strictEqual(parts.fit('own', 'turbo-stage-1').cost, 0);
  assert.strictEqual(RC.save.wallet(), start - 5500 - 1150 - 800);
});

test('the higher stages keep their restrictions, with specific reasons', () => {
  const RC = game({});
  RC.save.addWallet(40000);
  const parts = RC.tuningParts;
  parts.fit('own', 'turbo-conversion');
  parts.fit('own', 'intercooler-sports');

  /* stage 2 is content with the sports cooler */
  assert.strictEqual(parts.fit('own', 'turbo-stage-2').cost, 2300);
  /* stage 3 wants the race cooler and forged pistons, each named */
  assert.match(parts.fit('own', 'turbo-stage-3').reason, /race intercooler/i);
  parts.fit('own', 'intercooler-race');
  assert.match(parts.fit('own', 'turbo-stage-3').reason, /forged pistons/i);
  parts.fit('own', 'pistons-sports');
  assert.strictEqual(parts.fit('own', 'turbo-stage-3').cost, 5000);
});

test('an old paid stage build gets its cooler free and keeps its boost', () => {
  /* a save from before cooling was required: stage 1 paid and fitted,
     conversion fitted, no intercooler anywhere */
  const store = { 'real-car-v1': JSON.stringify({ wallet: 90, carParts: { own: {
    owned: ['turbo-conversion', 'turbo-stage-1'],
    fitted: { turbo: 'turbo-conversion', stage: 'turbo-stage-1' },
    settings: {} } } }) };
  let RC = game(store);
  const parts = RC.tuningParts;

  const on = parts.fitted('own');
  assert.strictEqual(on.stage, 'turbo-stage-1', 'the stage stays fitted');
  assert.strictEqual(on.intercooler, 'intercooler-sports', 'the basic cooler is on');
  assert.ok(parts.owns('own', 'intercooler-sports'), 'and it is his, not billed');
  assert.strictEqual(RC.save.wallet(), 90, 'the wallet is untouched');
  /* the boost he paid for is still there, cooler and all */
  const accel = parts.performance('own').accel;
  assert.ok(Math.abs(accel - (1 + 0.04 + 0.08 + 0.02)) < 1e-9, 'accel ' + accel);

  /* opening the save again changes nothing and bills nothing */
  RC = game(store);
  assert.strictEqual(RC.tuningParts.fitted('own').intercooler, 'intercooler-sports');
  assert.strictEqual(RC.save.wallet(), 90);
  const owned = RC.tuningParts.view('own').filter(p => p.owned).map(p => p.id);
  assert.strictEqual(owned.filter(id => id === 'intercooler-sports').length, 1,
    'the cooler is owned once: ' + owned.join(', '));
});

test('an old stage 3 build gets the cooler its stage needs', () => {
  const store = { 'real-car-v1': JSON.stringify({ wallet: 50, carParts: { own: {
    owned: ['turbo-conversion', 'intercooler-race', 'pistons-sports', 'turbo-stage-3'],
    fitted: { turbo: 'turbo-conversion', intercooler: 'intercooler-race',
      pistons: 'pistons-sports', stage: 'turbo-stage-3' },
    settings: {} } } }) };
  const RC = game(store);
  /* already complete: the repair leaves it exactly as it was */
  assert.strictEqual(RC.tuningParts.fitted('own').stage, 'turbo-stage-3');
  assert.strictEqual(RC.tuningParts.fitted('own').intercooler, 'intercooler-race');
  assert.strictEqual(RC.save.wallet(), 50);

  /* the same build with the cooler taken out of the save gets it back */
  const broken = JSON.parse(store['real-car-v1']);
  delete broken.carParts.own.fitted.intercooler;
  broken.carParts.own.owned = broken.carParts.own.owned.filter(id => id !== 'intercooler-race');
  const RC2 = game({ 'real-car-v1': JSON.stringify(broken) });
  assert.strictEqual(RC2.tuningParts.fitted('own').intercooler, 'intercooler-race',
    'stage 3 needs the race cooler, and gets it free');
  assert.strictEqual(RC2.tuningParts.fitted('own').stage, 'turbo-stage-3');
  assert.strictEqual(RC2.save.wallet(), 50);
});

test('removing required hardware keeps the parts he owns', () => {
  const RC = game({});
  RC.save.addWallet(40000);
  const parts = RC.tuningParts;
  parts.fit('own', 'turbo-conversion');
  parts.fit('own', 'intercooler-sports');
  parts.fit('own', 'turbo-stage-1');
  const money = RC.save.wallet();

  parts.remove('own', 'intercooler');
  assert.strictEqual(parts.fitted('own').intercooler, undefined);
  assert.strictEqual(parts.fitted('own').stage, undefined,
    'the stage comes off while its cooler is off');
  assert.ok(parts.owns('own', 'intercooler-sports'), 'the cooler is still his');
  assert.ok(parts.owns('own', 'turbo-stage-1'), 'the stage is still his');

  /* and putting them back costs nothing */
  assert.strictEqual(parts.fit('own', 'intercooler-sports').cost, 0);
  assert.strictEqual(parts.fit('own', 'turbo-stage-1').cost, 0);
  assert.strictEqual(RC.save.wallet(), money);
});
