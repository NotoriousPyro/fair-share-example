/* node --test real-car/test/*.test.js — no public building shows the grass's
 * green on an edge or ceiling seen from below. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
  apply: () => ink, set: () => true });
const context = { console, performance, document: { createElement: () => ({ getContext: () => ink }) } };
context.window = context.self = context;
vm.createContext(context);
['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/residential-detail.js', 'js/models/airport.js',
  'js/models/commercial-detail.js']
  .forEach(file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context));
const m = context.RC.models;

/* the plain parts with a face that looks down and still takes the green */
function green(root) {
  let n = 0;
  root.traverse(o => {
    if (!o.isMesh || Array.isArray(o.material) || o.userData.undersideTint) return;
    const normal = o.geometry.attributes.normal;
    for (let i = 0; i < normal.count; i++) if (normal.getY(i) < -0.5) { n++; return; }
  });
  return n;
}

for (const [name, make] of [
  ['hospital', () => m.buildings.hospital()],
  ['station', () => m.buildings.station()],
  ['clinic', () => m.buildings.clinic()],
  ['shop', () => m.buildings.shop()],
  ['airport hangar', () => m.buildings.airportHangar()],
  ['airport terminal', () => m.airport.terminal()],
  ['control tower', () => m.airport.controlTower()]]) {
  test('the ' + name + ' has no green undersides', () => assert.strictEqual(green(make()), 0));
}
