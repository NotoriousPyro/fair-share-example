/* The police views on the maps. Run: node --test (from real-car/). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

/* One officer at the origin looking -Z, with a wall across the view at
   z = -10. draw() gives the outline it paints. */
function radar() {
  let now = 1000;
  const cone = { eye: { x: 0, z: 0 }, yaw: 0, visible: false };
  const context = { performance: { now: () => now } };
  context.window = context;
  context.RC = {
    player: { state: { mode: 'foot', pos: { x: 0, z: 0 } } },
    police: { state: { wanted: 1 } },
    policeSight: { cones: [cone], visible: false, outline: () => [{ x: -10, z: -10 }, { x: 10, z: -10 }] }
  };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/police-radar.js'), 'utf8'), context);
  return {
    cone,
    later: (ms) => { now += ms; },
    draw: () => {
      const points = [];
      const add = (x, y) => points.push([x, y]);
      context.RC.policeRadar.draw({ save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {},
        moveTo: add, lineTo: add }, (p) => ({ x: p.x, y: p.z }));
      return points;
    }
  };
}

test('a turning, moving cruiser does not carry its wall cut-off with it', function () {
  const r = radar();
  const before = r.draw();
  r.cone.yaw = 0.15;
  r.cone.eye.x = 1;
  r.later(50);                          /* not yet time to cast again */
  assert.deepStrictEqual(r.draw(), before);
});

test('one that has turned or moved well away is cast again at once', function () {
  const r = radar();
  r.draw();
  r.cone.eye.x = 6;
  r.later(50);
  assert.deepStrictEqual(r.draw()[0], [6, 0]);
});
