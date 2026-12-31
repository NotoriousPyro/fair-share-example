const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

const window = { RC: {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/camera.js', 'utf8'),
  { window, RC: window.RC, THREE: { Vector3: function () {}, Ray: function () {}, Matrix4: function () {} } });
const near = window.RC.camera.nearCut;

test('the cut opens the wall behind him and never reaches his back', () => {
  for (const room of [0, 0.2, 0.48, 1]) {
    const cut = near(1.42, room);
    assert.ok(cut <= 1.42 - 0.3 + 1e-9, 'his back stays in the picture');
    if (room > 0.34) assert.ok(cut > 1.42 - room, 'a wall that far behind is left out');
  }
  assert.equal(near(0.2, 0.5), 0);
});
