/* node --test real-car/test/*.test.js — the inner side of a roof or ceiling
 * opened up shows the paint, not the colour made up for an underside. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('a porch ceiling lined from above is not pink', () => {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  loadScript.run(read('js/vendor/three.min.js'), context);
  loadScript.run(read('js/models/buildings.js'), context);
  const source = read('js/building-damage.js');
  const from = source.indexOf('function* lined('), to = source.indexOf('/* The separate pieces', from);
  const lined = vm.runInContext('(' + source.slice(from, to).trim() + ')', context);
  const { RC, THREE } = context;
  const tint = RC.models.buildings.undersideTint(-1);
  const ceiling = new THREE.BufferGeometry();
  const three = list => new THREE.Float32BufferAttribute([].concat(list, list, list), 3);
  ceiling.setAttribute('position', new THREE.Float32BufferAttribute([0, 3, 0, 1, 3, 0, 0, 3, 1], 3));
  ceiling.setAttribute('normal', three([0, -1, 0]));
  ceiling.setAttribute('color', three(tint));
  const job = lined(ceiling, new THREE.Matrix4(), 2, true);
  let step;
  do { step = job.next(); } while (!step.done);
  const colour = step.value.attributes.color, normal = step.value.attributes.normal;
  assert.strictEqual(colour.count, 6, 'both sides');
  for (let i = 0; i < 6; i++) {
    const white = [colour.getX(i), colour.getY(i), colour.getZ(i)];
    const wanted = normal.getY(i) > 0 ? [1, 1, 1] : tint;
    wanted.forEach((v, c) => assert.ok(Math.abs(white[c] - v) < 1e-6));
  }
});
