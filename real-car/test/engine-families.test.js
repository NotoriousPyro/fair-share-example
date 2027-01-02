/* Which recorded engine each vehicle has, and that its loops are there. */
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const window = { RC: {} };
const game = vm.createContext({ window, RC: window.RC });
const read = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), game);
read('js/vehicle-handling.js');
read('js/sounds/engine-families.js');
const families = window.RC.engineFamilies;

test('the starter car, the hatch, the muscle coupe and the van each have their own', () => {
  const of = (name, handling, parts) => families.of({ name, userData: { handling } }, parts);
  assert.strictEqual(of('sedan'), 'everyday');
  assert.strictEqual(of('hatch', 'compact'), 'light');
  assert.strictEqual(of('coupe', 'sports'), 'muscle');
  assert.strictEqual(of('van'), 'heavy');
  assert.strictEqual(of('fire-truck'), 'heavy');
  assert.strictEqual(of('police-cruiser'), 'sports');
  /* fitted parts never swap in another car's whole recording: the car
     keeps its own voice, the parts show in the revs and the load */
  assert.strictEqual(of('sedan', '', { cams: 'cams-race' }), 'everyday');
  assert.strictEqual(of('sedan', '', { turbo: 'turbo-conversion', stage: 'turbo-stage-2' }), 'everyday');
  assert.strictEqual(of('sedan', '', { turbo: 'turbo-conversion', stage: 'turbo-stage-3' }), 'everyday');
  assert.strictEqual(of('hatch', 'compact', { cams: 'cams-race' }), 'light');
  assert.strictEqual(of('sedan', '', { cams: 'cams-sports' }), 'everyday');
  assert.strictEqual(of('coupe', 'sports', { cams: 'cams-race' }), 'muscle');
  assert.strictEqual(of('coupe', 'sports', { turbo: 'turbo-conversion', stage: 'turbo-stage-3' }), 'muscle');
});

test('the light car has loops of its own, not the everyday ones', () => {
  assert.notStrictEqual(families.FAMILIES.light.set, families.FAMILIES.everyday.set);
});

test('every family\'s loops are packed', () => {
  for (const name in families.FAMILIES) {
    const set = families.FAMILIES[name].set;
    read('assets/audio/engines/' + set + '/loops.js');
    const loops = window.RC.engineLoops[set];
    assert.ok(loops.idle && loops.low, set);
    for (const loop in loops) {
      assert.strictEqual(Buffer.from(loops[loop].wav, 'base64').toString('ascii', 0, 4), 'RIFF');
    }
  }
});
