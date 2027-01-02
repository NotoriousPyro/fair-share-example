/* The torn lining round a hole in an outer wall. Run: node --test (from real-car/). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const context = { console };
context.window = context.self = context;
vm.createContext(context);
loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models/breach-lining.js'), 'utf8'), context);
const lining = context.RC.models.breachLining;

/* A wall along x at z = 4, 10 pieces of 0.25 m by 8 courses; behind it a room. */
const face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
const pieces = [];
for (let row = 0; row < 8; row++) {
  for (let col = 0; col < 10; col++) {
    pieces.push({ face, row, col, lo: [col * 0.25, 0.3 + row * 0.2, 3.86], hi: [(col + 1) * 0.25, 0.5 + row * 0.2, 4] });
  }
}
const block = (c0, c1, r0, r1) => pieces.filter((p) => p.col >= c0 && p.col < c1 && p.row >= r0 && p.row < r1);

function build(gone, options) {
  const out = [];
  const job = lining.add(Object.assign({
    pieces, gone, gather: function* () {}, floors: [0.3], timber: false, inset: () => 0.2,
    rooms: [{ x0: 0, x1: 2.5, z0: 1, z1: 3.8 }],
    paper: () => '#335533', opening: () => false, skip: () => false,
    tri: (a, b, c, css) => out.push({ v: [a, b, c].map((p) => Array.from(p)), css })
  }, options));
  while (!job.next().done);
  return out;
}

/* on the wall, between the floor and a little in front of the plaster */
const hung = (tri) => tri.v.every((p) => p[2] > 3.6 && p[1] > 0.4 && p[1] < 1.85);

test('a second blow leaves no torn edge standing across the wider hole', function () {
  const first = build(block(4, 6, 0, 3));
  assert.ok(first.some((t) => t.css === '#335533'), 'paper peels');
  const second = build(block(2, 8, 0, 5));
  const inside = (p) => p[0] > 0.8 && p[0] < 1.7 && p[1] > 0.5 && p[1] < 0.9 && p[2] > 3.7;
  assert.ok(first.some((t) => t.v.some((p) => p[0] > 0.9 && p[0] < 1.1 && p[1] < 0.9)), 'there was a rim');
  assert.ok(!second.some((t) => t.v.every(inside)), 'and it is gone');
});

test('every corner of the torn face is a number', function () {
  for (const t of build(block(2, 8, 0, 5), { timber: true })) assert.ok(t.v.every((p) => p.every(Number.isFinite)));
});

test('nothing is hung where no wall is left to hang it on', function () {
  /* the whole wall gone: only rubble, on the floor of the room */
  const all = build(pieces);
  assert.ok(all.length > 0);
  assert.ok(!all.some(hung));
});

test('the wall over the header is torn too, but nothing is drawn over a window', function () {
  /* pieces up to 1.9 m, and none in the columns of a window */
  const walls = pieces.filter((p) => p.col < 6 || p.row < 2);
  const out = build(walls.filter((p) => p.col >= 3 && p.col < 6), { pieces: walls });
  const above = out.filter((t) => t.v.every((p) => p[1] > 1.95 && p[2] < 3.9));
  assert.ok(above.length > 0);
  assert.ok(above.every((t) => t.v.every((p) => p[0] < 1.6)));
});

test("nothing of the torn face crosses the room's window", function () {
  const out = build(block(4, 6, 0, 3), { opening: (f, u) => u < 1 });
  assert.ok(!out.some((t) => t.v.every((p) => p[0] < 0.94 && p[2] > 3.795 && p[1] > 0.4)));
});

test('rubble lies in the room, thrown the way the blow went, and there is only so much of it', function () {
  const gone = block(2, 8, 0, 5).map((p) => Object.assign({}, p, { velocity: { x: 3, z: -3 } }));
  const all = pieces.map((p) => gone.find((g) => g.row === p.row && g.col === p.col) || p);
  const rubble = build(gone, { pieces: all }).filter((t) => t.v.every((p) => p[1] <= 0.4) &&
    t.v.some((p) => p[2] < 3.76));
  for (const t of rubble) {
    for (const p of t.v) assert.ok(p[2] < 3.9 && p[2] > 0.9 && p[0] > -0.4 && p[0] < 2.9, String(p));
  }
  const mean = rubble.reduce((sum, t) => sum + t.v[0][0], 0) / rubble.length;
  assert.ok(mean > 1.35, 'slewed towards +x: ' + mean);
  assert.ok(rubble.length <= 110 * 3);
});

test('brick and timber walls show what they are built of', function () {
  const colours = (timber) => new Set(build(block(4, 6, 0, 3), { timber }).map((t) => t.css));
  assert.ok(colours(false).has('#a89f90'), 'mortar');
  assert.ok(!colours(true).has('#a89f90'));
  assert.ok(colours(true).has('#3a2b1e'), 'dark between the laths');
});
