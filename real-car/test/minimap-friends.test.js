const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = { window };
window.RC = context.RC = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/minimap-friends.js'), 'utf8'), context);
const { layout } = window.RC.minimapFriends;

/* a flat map, one pixel a metre, him in the middle */
function map(heading) {
  const c = Math.cos(heading), s = Math.sin(heading);
  return { width: 160, height: 160, round: true, r: 7, center: { x: 0, z: 0 }, heading,
    project: (p) => ({ x: 80 + p.x * c - p.z * s, y: 80 + p.x * s + p.z * c }),
    taken: [{ x: 80, y: 80, w: 9 }] };
}
const friend = (id, x, z) => ({ id, letter: String(id), colour: 'red', pos: { x, z } });
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('friends in his own car stand beside him and each other', () => {
  const marks = layout([friend(2, 0, 0), friend(3, 0, 0), friend(4, 0, 0)], map(0));
  assert.strictEqual(marks.length, 3);
  marks.forEach((m, i) => {
    assert.ok(apart(m, { x: 80, y: 80 }) >= 16 && apart(m, { x: 80, y: 80 }) < 40);
    marks.slice(i + 1).forEach((o) => assert.ok(apart(m, o) >= 14));
  });
});

test('a friend off the map points the way from the rim, also with the map turned', () => {
  /* looking west (heading +90°), one far to the west is at the top */
  const [m] = layout([friend(2, -900, 0)], map(Math.PI / 2));
  assert.ok(Math.abs(m.x - 80) < 1 && m.y < 20 && m.y >= 7, JSON.stringify(m));
  assert.ok(Math.sin(m.angle) < -0.99, 'points up');
  const two = layout([friend(2, 900, 0), friend(3, 900, 0)], map(0));
  assert.ok(apart(two[0], two[1]) >= 13.5);
});

test('a crowd of 31, here or far off, is marked without covering each other', () => {
  for (const x of [0, 900]) {
    const marks = layout(Array.from({ length: 31 }, (_, i) => friend(i + 2, x, 0)), map(0));
    marks.forEach((m, i) => {
      assert.ok(m.x > 0 && m.x < 160 && m.y > 0 && m.y < 160, JSON.stringify(m));
      marks.slice(i + 1).forEach(o => assert.ok(apart(m, o) >= 12, x + ': ' + m.id + ' on ' + o.id));
    });
  }
});
