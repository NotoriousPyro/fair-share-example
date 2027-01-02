/* node --test — houses that look the same draw the same shapes, once. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('two houses of one look share their geometry, tinted once; another look does not', () => {
  const context = { console, performance };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/vendor/three.min.js', 'js/models/buildings.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  const b = context.RC.models.buildings;
  const merged = house => {
    const found = [];
    house.levels[0].object.traverse(o => { if (o.isMesh && o.geometry.attributes.color) found.push(o); });
    return found;
  };
  for (const make of [() => b.house(3, 6), () => b.home('cottage', 1)]) {
    const first = merged(make()), colours = first.map(o => Array.from(o.geometry.attributes.color.array));
    const second = merged(make());
    assert.ok(first.length && first.length === second.length);
    first.forEach((o, i) => {
      assert.ok(second[i].material !== o.material && second[i].material.vertexColors);
      /* the panes and small boxes are each house's own */
      if (o.geometry.type === 'BufferGeometry') assert.strictEqual(second[i].geometry, o.geometry);
      assert.deepStrictEqual(Array.from(second[i].geometry.attributes.color.array), colours[i]);
    });
  }
  assert.notStrictEqual(merged(b.house(3, 6))[0].geometry, merged(b.house(4, 6))[0].geometry);
});
