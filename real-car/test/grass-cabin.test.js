/* node --test real-car/test/ — no grass inside the car he looks out of. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('the car\'s outline is cut from the grass in the driver\'s view only', () => {
  let view = 'cockpit';
  const RC = {
    player: { state: { mode: 'driving' } },
    camera: { getMode: () => view },
    car: { state: { pos: { x: 5, z: 7 }, heading: 0 }, mesh: { userData: { size: { x: 2, z: 4 } } } }
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/vergeGrass.js', 'utf8'),
    { window: { RC }, RC, THREE });
  const cabin = RC.models.grassCabin, half = cabin.uniforms().cabinHalf.value;
  cabin.update();
  assert.deepStrictEqual([half.x, half.y], [1, 2]);
  view = 'chase';
  cabin.update();
  assert.ok(half.x < -1, 'seen from outside, the lawn is whole');
  view = 'cockpit';
  RC.player.state.mode = 'foot';
  cabin.update();
  assert.ok(half.x < -1);
});

test('the outline is set also with the lawn blades turned off: the verges remain', () => {
  let calls = 0;
  const RC = {
    worldParts: {},
    app: { getState: () => 'play' },
    sceneryQuality: { off: true },
    models: { grassCabin: { update: () => calls++ } }
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/world/grass.js', 'utf8'),
    { window: { RC }, RC, THREE });
  RC.worldParts.grass({}).update({}, { position: { y: 2 } });
  assert.strictEqual(calls, 1);
});
