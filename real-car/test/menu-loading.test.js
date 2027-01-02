/* node --test real-car/test/*.test.js — the loading screen does not spend its
 * time waiting for the next frame. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');

const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
const part = (name) => app.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n  }\\n'))[0];

test('one frame builds more than one shader without parallel compile', () => {
  const programs = [];
  const renderer = {
    info: { programs },
    compile: (scene) => scene.traverse((mesh) => programs.push(mesh))
  };
  const RC = { core: { renderer, scene: {} }, camera: {},
    emergencyLighting: { withCount: (n, work) => work() } };
  new Function('RC', 'performance', 'var shaderQueue = [1, 2, 3], lampCounts = [], lampCount = 0,' +
    'LOADING_MS = 30, beside = null;' + part('buildNextShader') + 'buildNextShader();')(RC, { now: () => 0 });
  assert.strictEqual(programs.length, 3);
});

test('a slice whose preparation takes longer than its time still builds shaders', () => {
  let now = 0, built = 0;
  /* compile() reads the lights before it asks for the first mesh */
  const renderer = { info: { programs: [] },
    compile: (scene) => { now += 100; scene.traverse(() => { built++; now += 10; }); } };
  const RC = { core: { renderer, scene: {} }, camera: {},
    emergencyLighting: { withCount: (n, work) => work() } };
  new Function('RC', 'performance', 'var shaderQueue = [1, 2, 3, 4, 5], lampCounts = [], lampCount = 0,' +
    'LOADING_MS = 30, beside = null;' + part('buildNextShader') + 'buildNextShader();')(RC, { now: () => now });
  assert.strictEqual(built, 3, 'its time is counted from the first mesh');
});

test('one frame draws the town until its time is up', () => {
  let now = 0, slices = 0;
  const done = new Function('performance', 'drawSlice',
    'var LOADING_MS = 30;' + part('drawTown') + 'return drawTown();')(
    { now: () => now }, () => { slices++; now += 10; return false; });
  assert.strictEqual(done, false);
  assert.strictEqual(slices, 3);
});

test('a round started before the menu is ready builds the chase shaders', () => {
  const vm = require('node:vm');
  const window = { RC: { core: { renderer: { compile: () => compiled++ }, scene: {} }, camera: {} } };
  let compiled = 0;
  /* the real lamps module: a stand-in would answer to whatever is called */
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/emergency-lighting.js', 'utf8'),
    { window, RC: window.RC, THREE: require('../js/vendor/three.min.js') });
  new Function('RC', 'var chaseBuilt = false, chaseParts = {};' +
    'function makeChaseParts() {}' + part('buildChaseShaders') + 'buildChaseShaders();')(window.RC);
  assert.strictEqual(compiled, 1);
});
