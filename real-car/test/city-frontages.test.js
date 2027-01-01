'use strict';
/* The business blocks: what the town reads of them, and where they stand. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(names) {
  const window = { RC: {} };
  vm.createContext(Object.assign(window, { window, console }));
  for (const name of names) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), window);
  }
  return window;
}

const FRONTAGES = ['vendor/three.min', 'models/buildings', 'models/house-stairs',
  'models/shop-upper-floors', 'models/city-frontages'];

test('each block is a shop to the town, with a wall the size its plot has', () => {
  const w = load(FRONTAGES);
  const { buildings } = w.RC.models;
  const lots = load(['data/placements', 'data/pois', 'data/missions', 'world/city-lots']).RC.cityLots;
  const built = lots.parcels.filter(p => p.kind === 'frontage');
  assert.ok(built.length > 10);
  for (let variant = 0; variant < 4; variant++) {
    const b = buildings.frontage(variant, 1, 2);
    assert.strictEqual(b.name, 'shop');
    assert.strictEqual(b.levels.length, 3);
    assert.deepStrictEqual([b.userData.size.x, b.userData.size.z], [...buildings.frontage.size(variant)]);
    const glass = b.levels[0].object.getObjectByName('window-glass');
    assert.strictEqual(glass.geometry.attributes.position.count % 6, 0);
    const plot = built.find(p => p.footprint.x1 * 2 === b.userData.size.x);
    assert.ok(plot, 'a plot of this size');
    assert.strictEqual(plot.footprint.z1 * 2, b.userData.size.z);
  }
});

test('the shops and some windows upstairs are lit after dark, and only then', () => {
  const w = load(FRONTAGES);
  const block = w.RC.models.buildings.frontage(0, 1, 2);
  for (const level of block.levels) {
    const lit = level.object.getObjectByName('night-windows');
    assert.ok(lit && lit.geometry.attributes.position.count > 0);
    assert.ok(lit.material.emissive.getHex() > 0);
    const shader = { uniforms: {}, vertexShader: '',
      fragmentShader: '#include <color_fragment>\n#include <emissivemap_fragment>' };
    lit.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /totalEmissiveRadiance \*= nightMix/);
    w.RC.models.buildings.setNight(1);
    assert.strictEqual(shader.uniforms.nightMix.value, 1);
    w.RC.models.buildings.setNight(0);
    assert.strictEqual(shader.uniforms.nightMix.value, 0);
  }
});
