/* node --test real-car/test/*.test.js — what breaks off a rotor blade. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const context = vm.createContext({ console });
context.window = context;
for (const file of ['vendor/three.min.js', 'rotor-strike.js']) {
  vm.runInContext(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
}
const { rotorStrike } = context.RC;
const blade = { tail: false, full: 5.2, panel: { material: {} }, tip: { material: {} } };

/* the span a mesh covers, and whether any of it is painted or torn open */
function look(part) {
  const g = part.mesh.geometry;
  g.computeBoundingBox();
  return { from: part.mid + g.boundingBox.min.x, to: part.mid + g.boundingBox.max.x,
    chord: g.boundingBox.max.z - g.boundingBox.min.z,
    kinds: Array.from(g.groups, x => x.materialIndex) };
}

test('a tip strike sheds one short painted piece with a torn inner end', () => {
  const parts = rotorStrike.pieces(blade, 4.7, 5.2);
  assert.strictEqual(parts.length, 1);
  const p = look(parts[0]);
  assert.ok(Math.abs(p.to - 5.2) < 0.01 && p.from > 4.5 && p.from < 4.9);
  assert.ok(Math.abs(p.chord - 0.24) < 0.001);
  assert.ok(p.kinds.includes(1) && p.kinds.includes(2));
});

test('a long break gives at most four pieces, painted only at the tip', () => {
  const parts = Array.from(rotorStrike.pieces(blade, 0.6, 5.2), look);
  assert.strictEqual(parts.length, 4);
  assert.deepStrictEqual(parts.map(p => p.kinds.includes(1)), [false, false, false, true]);
  assert.ok(parts.every(p => p.kinds.includes(2)));
});

test('a piece from the middle of a shortened blade has no paint', () => {
  assert.ok(!look(rotorStrike.pieces(blade, 2, 3)[0]).kinds.includes(1));
});
