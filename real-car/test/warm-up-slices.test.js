/* node --test real-car/test/ — the arrest, stretcher and army warm-ups build
 * their shaders one stage a call, so the loading screen draws between them. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

test('the stretcher warm-up draws ambulance, cot, then the docked doorway, one per call', () => {
  const renders = [];
  const scene = new THREE.Scene();
  const added = [], removed = [];
  const origAdd = scene.add.bind(scene), origRemove = scene.remove.bind(scene);
  scene.add = (...objs) => { added.push(...objs); return origAdd(...objs); };
  scene.remove = (...objs) => { removed.push(...objs); return origRemove(...objs); };
  const ambulance = new THREE.Group();
  ambulance.userData.size = { x: 2, y: 2, z: 5 };
  const RC = {
    core: { scene, renderer: { render: (s, c) => renders.push('render') } },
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
  /* stage 0: the ambulance alone, added and removed in the same call */
  assert.strictEqual(warmUp({}), true, 'stage 0: more work left');
  assert.strictEqual(renders.length, 1, 'one render in stage 0');
  assert.strictEqual(added.length, 1, 'one object added in stage 0');
  assert.strictEqual(removed.length, 1, 'same object removed in stage 0');
  assert.strictEqual(scene.children.length, 0, 'nothing left in the scene');
  /* stage 1: the cot alone, added and removed in the same call */
  assert.strictEqual(warmUp({}), true, 'stage 1: more work left');
  assert.strictEqual(renders.length, 2, 'one render in stage 1');
  assert.strictEqual(scene.children.length, 0, 'nothing left in the scene');
  /* stage 2: the cot docked, doorway cut, added and removed in the same call */
  assert.strictEqual(warmUp({}), false, 'stage 2: done');
  assert.strictEqual(renders.length, 3, 'one render in stage 2');
  assert.strictEqual(scene.children.length, 0, 'nothing left in the scene');
  /* a fourth call is a no-op */
  assert.strictEqual(warmUp({}), false, 'stage 3: still done');
  assert.strictEqual(renders.length, 3, 'no more renders');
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
