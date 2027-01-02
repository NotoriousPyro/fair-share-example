/* node --test real-car/test/ — the arrest, stretcher and army warm-ups build
 * their shaders one stage a call, so the loading screen draws between them. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

test('the stretcher warm-up builds its shaders in one call, then cleans up in the next', () => {
  const renders = [];
  const ambulance = new THREE.Group();
  ambulance.userData.size = { x: 2, y: 2, z: 5 };
  const RC = {
    core: { scene: new THREE.Scene(), renderer: { render: (s, c) => renders.push('render') } },
    car: { state: { pos: new THREE.Vector3(), heading: 0 } },
    models: {
      vehicles: { ambulance: () => ambulance },
      characters: {
        pedestrian: () => new THREE.Group(),
        dadHurt: () => new THREE.Group(),
        skin: () => null
      }
    }
  };
  const window = { RC };
  const context = vm.createContext({ window, RC, THREE });
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/patient-stretcher.js', 'utf8'), context);
  const warmUp = window.RC.models.patientStretcher.warmUp;
  /* stage 0: builds and draws, says more is left */
  assert.strictEqual(warmUp({}), true, 'stage 0: more work left');
  assert.strictEqual(renders.length, 1, 'one render in stage 0');
  /* stage 1: cleanup, says done */
  assert.strictEqual(warmUp({}), false, 'stage 1: done');
  assert.strictEqual(renders.length, 1, 'no second render in stage 1');
  /* a third call is a no-op */
  assert.strictEqual(warmUp({}), false, 'stage 2: still done');
  assert.strictEqual(renders.length, 1, 'no more renders');
});

test('the army warm-up draws the tank-entry crew, then the spare tank, one per call', () => {
  const renders = [];
  let tankEntryCalled = 0;
  const RC = {
    core: { scene: new THREE.Scene(), renderer: { render: (s, c) => renders.push('render') } },
    car: { state: { pos: new THREE.Vector3(), heading: 0 } },
    tankEntry: { warmUp: () => { tankEntryCalled++; } },
    models: { armyTank: { create: () => ({ group: new THREE.Group() }) } }
  };
  const window = { RC };
  const context = vm.createContext({ window, RC, THREE });
  loadScript.run(fs.readFileSync(__dirname + '/../js/army-response.js', 'utf8'), context);
  const warmUp = window.RC.armyResponse.warmUp;
  /* stage 0: tank-entry crew, says more is left */
  assert.strictEqual(warmUp({}), true, 'stage 0: more work left');
  assert.strictEqual(tankEntryCalled, 1, 'tank-entry warmed in stage 0');
  assert.strictEqual(renders.length, 0, 'no render of its own in stage 0');
  /* stage 1: spare tank drawn, says done */
  assert.strictEqual(warmUp({}), false, 'stage 1: done');
  assert.strictEqual(renders.length, 1, 'one render in stage 1');
  /* a third call is a no-op */
  assert.strictEqual(warmUp({}), false, 'stage 2: still done');
  assert.strictEqual(renders.length, 1, 'no more renders');
});
