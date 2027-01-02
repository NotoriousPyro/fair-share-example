/* node --test real-car/test/*.test.js — a shader once built stays built when
 * the materials that used it are thrown away. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

test('each shader is held once, however often it is looked at', () => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/core.js', 'utf8'),
    { window, RC: window.RC });
  const programs = [{ usedTimes: 1 }];
  window.RC.core.keepShaders(programs);
  programs.push({ usedTimes: 2 });
  window.RC.core.keepShaders(programs);
  /* what three.js does on dispose: it frees a shader only at zero */
  assert.deepStrictEqual(programs.map(p => p.usedTimes), [2, 3]);
});
