/* node --test real-car/test/ — rooms do not make a new material each time. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('every room with the same surface shares one material', () => {
  const RC = { models: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/interiors.js', 'utf8'),
    { window: { RC }, RC, THREE, performance });
  const make = name => RC.models.interiors.finishRoom(new THREE.BufferGeometry(), name).material;
  assert.strictEqual(make('plain'), make('plain'));
  assert.notStrictEqual(make('plain'), make('stone'));
});
