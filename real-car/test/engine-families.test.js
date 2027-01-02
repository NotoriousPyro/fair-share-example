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

test('every family keeps the cadence its cylinder count says', () => {
  /* audio.js asks the bank for rpm/30, a four-cylinder's firing rate, and
     scales it by the family's pitch; pitch is half the firings per
     revolution, so the heard cadence matches the engine: 1 for a
     four-cylinder, 1.5 for the six-cylinder muscle and heavy cars (see
     the cylinder notes in js/sounds/engine-families.js). */
  assert.strictEqual(families.FAMILIES.everyday.pitch, 1);
  assert.strictEqual(families.FAMILIES.light.pitch, 1);
  assert.strictEqual(families.FAMILIES.sports.pitch, 1);
  assert.strictEqual(families.FAMILIES.muscle.pitch, 1.5);
  assert.strictEqual(families.FAMILIES.heavy.pitch, 1.5);
});

/* the groups engine-bank.js crossfades, in the order it walks them */
const PULL = ['idle', 'low', 'mid', 'high'];
const COAST = ['idle', 'low', 'coastLow', 'coastHigh'];

function samples(wav) {
  const b = Buffer.from(wav, 'base64');
  assert.strictEqual(b.toString('ascii', 0, 4), 'RIFF');
  assert.strictEqual(b.toString('ascii', 8, 12), 'WAVE');
  assert.strictEqual(b.readUInt32LE(24), 22050, 'sample rate');
  assert.strictEqual(b.readUInt16LE(22), 1, 'mono');
  assert.strictEqual(b.readUInt16LE(34), 16, '16-bit');
  const data = b.readUInt32LE(40);
  const out = new Int16Array(data / 2);
  for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(44 + i * 2);
  return out;
}

test('every family\'s loops are packed, in tune and seamless', () => {
  for (const name in families.FAMILIES) {
    const set = families.FAMILIES[name].set;
    read('assets/audio/engines/' + set + '/loops.js');
    const loops = window.RC.engineLoops[set];
    /* both groups complete, so no rev range falls back to a far-off loop */
    for (const n of PULL.concat(COAST)) assert.ok(loops[n], set + ' ' + n);
    /* labels ascend in the order the bank walks each group: its weights
       assume it, and a loop plays nearest its own recorded rate */
    for (const group of [PULL, COAST]) {
      for (let i = 1; i < group.length; i++) {
        assert.ok(loops[group[i]].hz > loops[group[i - 1]].hz,
          set + ' ' + group[i - 1] + ' ' + loops[group[i - 1]].hz +
          ' must sit below ' + group[i] + ' ' + loops[group[i]].hz);
      }
    }
    let bytes = 0;
    for (const loop in loops) {
      const s = samples(loops[loop].wav);
      bytes += s.length * 2;
      /* the wrap may not step: a seam clicks when the last sample jumps
         to the first. 0.06 of full scale is far below the old stock
         idle's 0.6 step, which was plainly audible. */
      const step = Math.abs(s[0] - s[s.length - 1]) / 32768;
      assert.ok(step < 0.06, set + ' ' + loop + ' seam step ' + step.toFixed(3));
    }
    /* compact: a set is fetched whole the first time such a car is driven */
    assert.ok(bytes < 400 * 1024, set + ' holds ' + bytes + ' bytes');
  }
});
