'use strict';
/* What never moves against its neighbours in a cabin is drawn together:
 * one mesh to a material. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('a seat and the centre console take one draw for each material', () => {
  const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] :
    () => ({ addColorStop() {}, data: new Uint8ClampedArray(4), width: 1 }), set: (t, k, v) => (t[k] = v, true) });
  const context = { document: { createElement: () => ({ getContext: () => ctx }) } };
  context.window = context;
  vm.createContext(context);
  for (const name of ['vendor/three.min', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim']) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), context);
  }
  for (const part of [context.RC.models.cockpit.seat(), context.RC.cabinTrim.centre()]) {
    const meshes = [];
    part.traverse(o => { if (o.isMesh) meshes.push(o); });
    assert.strictEqual(meshes.length, new Set(meshes.map(m => m.material)).size, part.name);
  }
});
