/* node --test real-car/test/ — a shut front door is left out of the shadow
 * map, casts again while it stands open, and is cheap to draw. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('a front door casts a shadow only while it is open', () => {
  const game = { console };
  game.window = game;
  vm.createContext(game);
  for (const name of ['vendor/three.min', 'models/buildings']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
  }
  const house = game.RC.models.buildings.home('cottage');
  const casting = () => {
    let n = 0;
    house.traverse(o => {
      if (o.name === 'front-door') o.traverse(m => { if (m.isMesh && m.castShadow) n++; });
    });
    return n;
  };
  assert.strictEqual(casting(), 0);
  house.userData.frontDoor.angle = 1;
  assert.ok(casting() > 0);
  house.userData.frontDoor.angle = 0;
  assert.strictEqual(casting(), 0);
});

test('a weathered front door is drawn in one call, its finishes kept', () => {
  const game = { console };
  game.window = game;
  /* enough of a canvas for the paint picture to be made */
  const brush = new Proxy({}, { get: (o, k) => k in o ? o[k] : () => ({ addColorStop() {} }) });
  game.document = { createElement: () => ({ getContext: () => brush }) };
  vm.createContext(game);
  for (const name of ['vendor/three.min', 'models/buildings']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
  }
  const house = game.RC.models.buildings.home('cottage');
  for (const level of house.levels) {
    const leaf = level.object.getObjectByName('front-door').children;
    assert.strictEqual(leaf.length, 1);
    assert.ok(leaf[0].material.map, 'the paint is still weathered');
  }
  const geometry = house.userData.door.children[0].geometry;
  const gloss = new Set(geometry.attributes.partRoughness.array.map(r => Math.round(r * 100)));
  assert.deepStrictEqual([...gloss].sort(), [15, 30, 35, 45, 60], 'glass, brass, steel and paint shine as before');
  let mapped = 0;
  house.levels[0].object.children.forEach(o => {
    if (o.isMesh && o.material.map && o.material.vertexColors && o.material.metalness !== undefined &&
      o.material.userData.tinted) mapped++;
  });
  assert.strictEqual(mapped, 0, 'the fittings on the jamb keep their own material');
});
