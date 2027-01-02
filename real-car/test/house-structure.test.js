/* node --test — what shows in a hole through a timber wall. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const game = { console: { warn() {} } };
game.window = game.self = game;
vm.createContext(game);
for (const name of ['vendor/three.min', 'models/house-structure']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
}
const framing = game.RC.models.houseStructure.framing;

/* an 8 by 6 m house of two floors with a window upstairs in front */
const wall = { outline: [[-4, 3], [4, 3], [4, -3], [-4, -3]], floor: 0.3, storey: 3, top: 6.3,
  windows: [[2, 3, 1.4, 1.4, 0.6]] };      /* upstairs from y 3.9 to 5.3 */
const corners = geo => {
  const a = geo.attributes.position.array, list = [];
  for (let i = 0; i < a.length; i += 3) list.push({ x: a[i], y: a[i + 1], z: a[i + 2] });
  return list;
};

test('a hole upstairs shows timber behind that wall, and within the hole', () => {
  const points = corners(framing(wall, [-1.2, 1.2, 3.8, 5.2, 1.8, 4.2]));
  assert.ok(points.length > 100);
  for (const p of points) {
    assert.ok(p.z > 2.7 && p.z < 3.1, 'in the front wall: ' + p.z);
    assert.ok(p.x > -1.35 && p.x < 1.35 && p.y > 3.6 && p.y < 5.4, 'in the hole: ' + p.x + ' ' + p.y);
  }
});

test('no stud stands across a window', () => {
  for (const p of corners(framing(wall, [0.8, 3.2, 3.6, 5.6, 1.8, 4.2]))) {
    assert.ok(!(p.z < 2.95 && Math.abs(p.x - 2) < 0.6 && Math.abs(p.y - 4.6) < 0.6),
      'across the window at ' + p.x + ' ' + p.y);
  }
});

test('a hole that reaches no outer wall shows none', () => {
  assert.strictEqual(framing(wall, [-1, 1, 3, 4, -1, 1]), null);
});
