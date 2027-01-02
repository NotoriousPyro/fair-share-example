/* node --test — a second view of the town is drawn in a corner of the canvas
 * and copied, and the frame that follows finds everything as it was. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('corner view: drawn small, copied, and everything put back', () => {
  const now = { view: [0, 0, 1280, 720], cut: [1, 2, 3, 4], cutOn: false };
  const scene = { matrixWorldAutoUpdate: true };
  const seen = [];
  const look = name => seen.push([name, now.view, now.cut, now.cutOn,
    renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate, scene.matrixWorldAutoUpdate]);
  const asSet = args => (args.length === 1 ? args[0] : args);
  const renderer = {
    shadowMap: { autoUpdate: false, needsUpdate: true },
    getPixelRatio: () => 2,
    getViewport: () => now.view, getScissor: () => now.cut, getScissorTest: () => now.cutOn,
    setViewport: (...args) => { now.view = asSet(args); },
    setScissor: (...args) => { now.cut = asSet(args); },
    setScissorTest: on => { now.cutOn = on; },
    render: () => look('render')
  };
  const context = { THREE: { Vector4: class {} } };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/corner-view.js'), 'utf8'), context);
  context.RC.cornerView.draw(renderer, scene, {}, 128, 64, () => look('copy'));

  /* 128 x 64 pixels of a canvas with two to the unit */
  const corner = [[0, 0, 64, 32], [0, 0, 64, 32], true, false, false, false];
  assert.deepStrictEqual(seen, [['render', ...corner], ['copy', ...corner]]);
  assert.deepStrictEqual(now, { view: [0, 0, 1280, 720], cut: [1, 2, 3, 4], cutOn: false });
  assert.deepStrictEqual(renderer.shadowMap, { autoUpdate: false, needsUpdate: true });
  assert.strictEqual(scene.matrixWorldAutoUpdate, true);
});
