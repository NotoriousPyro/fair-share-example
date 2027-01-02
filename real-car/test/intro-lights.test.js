/* node --test — the intro hides the town but not its lights: shaders are
 * built for a number of lights, and the drive must start with the same. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/intro.js'), 'utf8');

const thing = (children = [], isLight = false) => ({ visible: true, isLight, children });

test('a lamp in a hidden group stays lit until and after the intro', () => {
  const lamp = thing([], true), lens = thing(), car = thing([thing([lamp, lens])]), town = thing([thing()]);
  const sun = thing([], true), scene = { children: [sun, car, town] };
  const element = () => ({ style: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {},
    appendChild() {} });
  const RC = { core: { scene } };
  const window = { RC, addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(source, { window, RC, document: { createElement: element, body: element() },
    THREE: { PerspectiveCamera: function () {} }, setTimeout, clearTimeout });

  RC.intro.start();
  const lit = o => o.visible && (o === lamp || o.children.some(lit));
  assert.ok(lit(car), 'the lamp is still in view');
  assert.ok(sun.visible);
  assert.deepStrictEqual([lens.visible, town.visible], [false, false]);

  RC.intro.stop();
  assert.deepStrictEqual([lens.visible, town.visible, car.visible], [true, true, true]);
});
