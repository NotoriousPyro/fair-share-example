/* node --test real-car/test/ — flame has a torn outline, not a soft circle,
 * and nothing of it reaches the edge of its square. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const window = {};
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/flame-texture.js', 'utf8'), { window, RC: window.RC = {}, Uint8Array, Math });
const shapes = window.RC.flameTexture;

test('flame is torn into tongues and fades out inside its square', () => {
  const px = shapes.pixels('flame', 0), n = shapes.size, mid = (n - 1) / 2;
  const alpha = (x, y) => px[(Math.round(y) * n + Math.round(x)) * 4 + 3];
  const reach = [];
  for (let a = 0; a < 6.28; a += 0.1) {
    let r = mid;
    while (r > 0 && alpha(mid + Math.cos(a) * r, mid + Math.sin(a) * r) < 128) r--;
    reach.push(r / mid);
  }
  assert.ok(Math.max(...reach) - Math.min(...reach) > 0.3, 'some far out, some bitten deep in');
  for (let i = 0; i < n; i++) assert.strictEqual(alpha(i, 0) + alpha(i, n - 1) + alpha(0, i) + alpha(n - 1, i), 0);
});
