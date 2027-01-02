'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

test('a punched passer-by is not taken for an officer behind cover', () => {
  const RC = {};
  const context = { window: { RC }, RC, THREE: { Vector3: function () {} } };
  for (const name of ['police', 'pedestrian-defence']) {
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context);
  }
  const walker = { id: 7 };
  RC.pedestrianDefence.decide(walker, 0, { visible: true, distance: 1, provocation: 'hit' });
  const memory = walker.defence;
  assert.ok(memory, 'he remembers the blow');
  RC.police.leaveCover(walker);    /* each frame he is in the fight */
  assert.strictEqual(walker.defence, memory, 'and goes on remembering it');
});
