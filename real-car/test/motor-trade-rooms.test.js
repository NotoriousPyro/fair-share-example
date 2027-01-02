/* The showroom and garage can be walked into: the ways through stay clear. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const provided = {};
global.window = { RC: { buildingAccess: { provide: (model, make) => { provided[model] = make; } } } };
global.RC = window.RC;
eval(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'motor-trade-rooms.js'), 'utf8'));

/* what town-garage.js hands over: seven pieces of its shell, then its things */
const bench = { position: { x: -2.1, z: -4.39 }, userData: { size: { x: 5.4, z: 0.72 } } };
const shell = { getObjectByName: () => ({ children: Array(7).fill(null).concat(bench) }) };

/* no point of the way, as wide as he is, lies in anything solid */
function blocked(premises, way) {
  for (let i = 1; i < way.length; i++) {
    for (let t = 0; t <= 1; t += 0.01) {
      const x = way[i - 1][0] + (way[i][0] - way[i - 1][0]) * t;
      const z = way[i - 1][1] + (way[i][1] - way[i - 1][1]) * t;
      if (premises.solids.some(b => x > b.x0 - 0.22 && x < b.x1 + 0.22 &&
          z > b.z0 - 0.22 && z < b.z1 + 0.22)) return [x, z];
    }
  }
  return null;
}

test('the showroom has a way in, down the aisles and past the desk', () => {
  const p = provided['townDealer.showroom'](shell).premises;
  assert.strictEqual(blocked(p, [[0, 8], [0, 3.5], [-4, 3.5], [-4, -1], [-11, -1], [-12, 4]]), null);
  assert.ok(blocked(p, [[3, 8], [3, 3]]), 'the glass front stops him');
  assert.ok(blocked(p, [[0, 0], [0, -4]]), 'so does the reception desk');
});

test('the garage office, open bay and third bay can be walked into', () => {
  const p = provided['buildings.townGarage'](shell).premises;
  assert.strictEqual(blocked(p, [[-6.38, 7], [-6.38, 3]]), null);
  assert.strictEqual(blocked(p, [[-2.9, 8], [-2.9, 0]]), null);
  assert.strictEqual(blocked(p, [[7.1, 8], [7.1, 2]]), null);
  assert.ok(blocked(p, [[-8.4, 8], [-8.4, 3]]), 'the office window stops him');
  assert.ok(blocked(p, [[-2.9, -2], [-2.9, -5]]), 'so does the bench');
});

test('both tell where one sees out, for leaving the town out of the picture', () => {
  const showroom = provided['townDealer.showroom'](shell).premises.plan.openings;
  const garage = provided['buildings.townGarage'](shell).premises.plan.openings;
  const sees = (boxes, x, y, z) => boxes.some(b =>
    x >= b[0] && y >= b[1] && z >= b[2] && x <= b[3] && y <= b[4] && z <= b[5]);
  assert.ok(sees(showroom, 7, 3, 5.9) && sees(showroom, 14.85, 2, 1), 'glass front and corners');
  assert.ok(!sees(showroom, 0, 2, -5.9) && !sees(showroom, -14.85, 2, -4), 'the back is solid');
  assert.ok(sees(garage, -2.9, 2, 4.9) && sees(garage, -8, 2, 4.9), 'open bay and office window');
  assert.ok(!sees(garage, 0, 2, -5), 'the back wall');
});
