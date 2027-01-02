/* node --test real-car/test/*.test.js — cars leave tracks in lying snow; new
 * snow fills them, a thaw takes them, and their number has a limit. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

test('tracks are laid under the rear wheels, filled, melted and bounded', () => {
  const context = { THREE };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'snow-road-tracks.js'), 'utf8'), context);
  const RC = context.RC, scene = new THREE.Scene(), car = new THREE.Group();
  RC.weather = { state: { snow: 0, to: 'snow' } };
  RC.core = { scene };
  RC.car = { mesh: car };
  RC.player = { state: { mode: 'driving' } };
  const drive = metres => {
    for (let i = 0; i < metres; i++) { car.position.z -= 1; RC.snowTracks.update(0.05); }
  };
  drive(10);
  assert.strictEqual(RC.snowTracks.count(), 0, 'no snow, no tracks');
  RC.weather.state.snow = 0.5;
  drive(10);
  assert.strictEqual(RC.snowTracks.count(), 18, 'two wheels, each metre after the first');
  const tracks = scene.getObjectByName('tyre-tracks').geometry;
  assert.ok(Math.abs(Math.abs(tracks.attributes.position.getX(0)) - 0.8) < 0.2, 'under a wheel');
  const solid = () => tracks.attributes.color.getW(0);
  assert.strictEqual(solid(), 1);
  RC.weather.state.snow = 0.9;
  RC.snowTracks.update(2);
  assert.strictEqual(solid(), 0, 'filled by new snow');
  drive(2000);
  assert.strictEqual(RC.snowTracks.count(), 3000);
  RC.weather.state.snow = 0;
  RC.snowTracks.update(0.05);
  assert.strictEqual(RC.snowTracks.count(), 0, 'melted');
});
