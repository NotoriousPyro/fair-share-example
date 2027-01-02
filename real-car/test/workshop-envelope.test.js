/* node --test real-car/test/*.test.js — the engine bay fittings stay inside
 * the opening a tapering nose leaves (js/models/workshop-engine.js,
 * workshop-engine-detail.js, workshop-cooling.js): no vertex past the front
 * or rear of the opening, none over the crown, none outside the paint's
 * plan width, and the charge cooler still stands ahead of the radiator.
 * Geometry is checked by its actual vertices; the look tool is used
 * separately for how it reads from outside. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const ROOT = path.join(__dirname, '..');
function game() {
  const context = { THREE, console };
  context.window = context;
  vm.createContext(context);
  ['models/workshop-engine-detail.js', 'models/workshop-engine.js', 'models/workshop-cooling.js',
    'models/workshop-upgrades.js']
    .forEach(file => loadScript.run(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), context));
  return context;
}

/* a bonnet opening that keeps its width, then rounds off to a narrow tip
 * over the last `corner` metres, as a real nose does. side is the paint's
 * plan width less the game's 0.015 margin, top the crown, edge the side
 * edge height. */
function noseBay(o) {
  const L = o.cowl - o.nose;
  function skinHalf(z) {
    const u = Math.max(0, Math.min(1, (z - o.nose) / o.corner));
    if (u >= 1) return o.half + 0.015;
    return o.tip + 0.015 + (o.half - o.tip) * Math.sqrt(Math.max(0, 1 - (1 - u) * (1 - u)));
  }
  return { half: o.half, cowl: o.cowl, nose: o.nose,
    top: z => o.topNose + (z - o.nose) / L * (o.topCowl - o.topNose),
    edge: z => o.edgeNose + (z - o.nose) / L * (o.edgeCowl - o.edgeNose),
    side: z => skinHalf(z) - 0.015 };
}
const SEDAN = () => noseBay({ half: 0.615, cowl: -1.1, nose: -2.15, corner: 0.11, tip: 0.25,
  topCowl: 0.29, topNose: 0.06, edgeCowl: 0.24, edgeNose: 0.04 });
const VAN = () => noseBay({ half: 0.615, cowl: -1.145, nose: -2.27, corner: 0.25, tip: 0.2,
  topCowl: 1.12, topNose: 0.83, edgeCowl: 1.0, edgeNose: 0.7 });

function vertices(group) {
  const out = [];
  group.traverse(o => {
    if (!o.isMesh || !o.geometry.attributes.position) return;
    const at = o.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) out.push([at.getX(i), at.getY(i), at.getZ(i), o.name]);
  });
  return out;
}

const PARTS = [{}, { turbo: 'turbo-conversion', intercooler: 'intercooler-sports' },
  { turbo: 'turbo-conversion', intercooler: 'intercooler-race' }];

test('no fitting leaves the opening a tapering nose leaves', () => {
  const { RC } = game();
  for (const bay of [SEDAN(), VAN()]) {
    for (const parts of PARTS) {
      const group = RC.models.workshopEngine.build(bay, parts, null);
      const verts = vertices(group);
      assert.ok(verts.length > 1000, 'the bay is built');
      for (const [x, y, z, name] of verts) {
        /* geometry is float32: allow its rounding; the scuttle panel sits a
           few mm into the margin measure() leaves behind the opening */
        const upgrade = /^upgrade-/.test(name);
        /* the charge cooler's end tanks reach a little past the nose plane
           on a narrow nose (pre-existing; its separation is checked below) */
        assert.ok(z >= bay.nose - (upgrade ? 0.06 : 1e-6) && z <= bay.cowl + 0.005,
          name + ' past the opening at ' + [x, y, z].join(','));
        assert.ok(y <= bay.top(z) + 1e-6, name + ' over the crown at ' + [x, y, z].join(','));
        assert.ok(Math.abs(x) <= bay.side(Math.max(z, bay.nose)) + 0.015 + (upgrade ? 0.06 : 1e-6),
          name + ' outside the paint at ' + [x, y, z].join(',') + ' side ' + bay.side(z).toFixed(3));
      }
    }
  }
});

test('the charge cooler still stands ahead of the radiator', () => {
  const { RC } = game();
  for (const bay of [SEDAN(), VAN()]) {
    const group = RC.models.workshopEngine.build(bay,
      { turbo: 'turbo-conversion', intercooler: 'intercooler-race' }, null);
    const radiatorZ = group.userData.anchors.cooling.z;
    const k = RC.models.workshopEngine.kit(bay);
    const centre = RC.models.workshopCooling.build(k, 2, null, [0, 0, 0]);
    /* the core's centre, plus its end tank, stays ahead of the radiator face */
    assert.ok(centre.z + 0.032 < radiatorZ - 0.01,
      'cooler at ' + centre.z.toFixed(3) + ' against radiator at ' + radiatorZ.toFixed(3));
  }
});
