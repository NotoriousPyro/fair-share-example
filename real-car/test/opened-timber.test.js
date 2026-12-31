/* node --test real-car/test/ — an opened timber house: broken boards only at
 * its outer walls, and rafters under the roof that still stands. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const read = file => fs.readFileSync(__dirname + '/../js/' + file, 'utf8');

test('no columns of siding stand inside an opened house', () => {
  const window = { RC: { models: {} } };
  vm.runInNewContext(read('models/exposed-room.js'), { window, RC: window.RC, THREE });
  /* two rooms side by side, both open to the fallen row in front */
  const bay = (i, j, fallen) => ({ i, j, fallen, x0: i * 3, x1: i * 3 + 3, z0: j * 3, z1: j * 3 + 3 });
  const bays = [bay(0, 0), bay(1, 0), bay(0, 1, true), bay(1, 1, true)];
  const next = (b, side) => bays.find(o => o.i === b.i + side[1] && o.j === b.j + side[2]);
  const paint = '#00ff00';
  const mesh = window.RC.models.exposedRoom.create({ bays, next, top: 3, base: 0.3,
    brick: '#aaaaaa', boards: paint, real: true });
  const pos = mesh.geometry.attributes.position, col = mesh.geometry.attributes.color;
  const painted = [];
  for (let i = 0; i < pos.count; i++) {
    if (col.getY(i) > 0.9 && col.getX(i) < 0.01) painted.push(pos.getX(i));
  }
  assert.ok(painted.some(x => x < 0.6) && painted.some(x => x > 5.4), 'torn at both outer walls');
  assert.ok(painted.every(x => x < 0.6 || x > 5.4), 'none between the two rooms');
});

test('rafters follow a standing slope and stop where the roof is gone', () => {
  const source = read('building-damage.js');
  const from = source.indexOf('function rafters(');
  const rafters = vm.runInNewContext('(' + source.slice(from, source.indexOf('/* (x, z) -> the lowest face', from)) + ')');
  const blocks = [];
  const roof = x => x > 0 ? null : 5 + x * 0.4;       /* only the west half stands */
  rafters({ x: 11, z: 9 }, 3, x => roof(x), (...b) => blocks.push(b));
  assert.ok(blocks.length > 20);
  for (const [x, y, , , , , , , lean] of blocks) {
    assert.ok(x < 0, 'under the standing half only');
    assert.ok(y < roof(x) && y > roof(x) - 0.4, 'just under it');
    assert.ok(Math.abs(Math.tan(lean) - 0.4) < 0.01, 'at its pitch');
  }
});
