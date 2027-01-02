'use strict';
/* The high country round the map (js/models/backdrop.js range()): it stands
 * clear of the town and the ridges, and hides the far end of the flat
 * ground from a low flyer in every direction. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = { console };
window.window = window.self = window;
const context = vm.createContext(window);
for (const file of ['js/vendor/three.min.js', 'js/models/backdrop.js']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
}
const mesh = window.RC.models.backdrop.range();
const position = mesh.geometry.getAttribute('position');
const points = Array.from({ length: position.count }, (_, i) =>
  ({ x: position.getX(i), y: position.getY(i), z: position.getZ(i) }));

test('the far hills keep clear of the town, its corners and the ridges round it', () => {
  /* the ridges and their corner bends end within 600 m on either axis */
  for (const p of points) assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) > 650);
});

test('a skyline stands all the way round, above a low flyer', () => {
  const SECTORS = 72, crest = new Array(SECTORS).fill(0);
  for (const p of points) {
    const at = Math.floor((Math.atan2(p.z, p.x) / (2 * Math.PI) + 0.5) * SECTORS) % SECTORS;
    crest[at] = Math.max(crest[at], p.y);
  }
  assert.ok(Math.min(...crest) > 40, 'lowest stretch ' + Math.min(...crest));
  assert.ok(Math.max(...crest) - Math.min(...crest) > 20, 'summits differ');
});

test('it faces up, so that the sun lights its slopes', () => {
  const normal = mesh.geometry.getAttribute('normal');
  let up = 0;
  for (let i = 0; i < normal.count; i++) up += normal.getY(i) > 0 ? 1 : 0;
  assert.strictEqual(up, normal.count);
});
