/* node --test real-car/test/ — no grass inside the car he looks out of. */
'use strict';
const test = require('node:test');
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
