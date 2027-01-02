/* node --test real-car/test/ — which things get a shadow shader at load. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function Mesh(geometry, material) { this.geometry = geometry; this.material = material; this.isMesh = true; }
function InstancedMesh(geometry, material) {
  Mesh.call(this, geometry, material);
  this.isInstancedMesh = true;
  this.setColorAt = () => { this.instanceColor = {}; };
}
const window = { RC: {} };
const THREE = { Mesh, InstancedMesh, Color: function () {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/core.js', 'utf8'),
  { window, RC: window.RC, THREE });

test('one stand-in for each kind that throws a shadow, near or far', () => {
  const plain = { attributes: {}, morphAttributes: {} };
  const mapped = { attributes: { uv: {} }, morphAttributes: {} };
  const paint = { side: 0 };
  const thing = (mesh, casts, extra) => Object.assign(mesh, { castShadow: casts }, extra);
  const all = [
    thing(new Mesh(plain, paint), true),
    thing(new Mesh(plain, paint), true, { visible: false }),       /* same kind */
    thing(new Mesh(mapped, paint), true),
    thing(new InstancedMesh(plain, paint), true, { instanceColor: {} }),
    thing(new Mesh(plain, { side: 2 }), false)                      /* no shadow */
  ];
  const samples = window.RC.core.shadowSamples({ traverse: f => all.forEach(f) });
  assert.strictEqual(samples.length, 3);
  assert.ok(samples.every(s => s.castShadow && s.frustumCulled === false));
  assert.ok(samples[2].isInstancedMesh && samples[2].instanceColor);
});
