'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/* the real builders, with a canvas that draws nothing */
function models() {
  const pen = new Proxy({}, { get: (t, k) => k in t ? t[k] :
    () => ({ addColorStop() {}, width: 0 }), set: (t, k, v) => { t[k] = v; return true; } });
  const game = vm.createContext({ document: { createElement: () => ({ getContext: () => pen }) },
    console: { log() {}, warn() {} } });
  game.window = game;
  loadScript.run(read('js/vendor/three.min.js'), game);
  game.RC = { models: {} };
  ['road-cars', 'street-variants', 'vehicles'].forEach(n =>
    loadScript.run(read('js/models/' + n + '.js'), game));
  return game.RC.models;
}

test('three more street cars, each its own shape, driving its own way', () => {
  const V = models().vehicles;
  const [sedan, hatch, coupe, estate] = ['sedan', 'hatch', 'coupe', 'estate'].map(n => V[n](0x8c3a3a));
  for (const car of [sedan, hatch, coupe, estate]) {
    assert.strictEqual(car.name, 'traffic-sedan', 'doors and damage know it');
    assert.strictEqual(car.userData.wheels.length, 4);
    assert.ok(car.getObjectByName('body-paint'));
    assert.strictEqual(car.userData.screen.samples.length, 5, 'real windscreen samples');
    assert.strictEqual(car.userData.screen.post.length, 2, 'real A-pillar ends');
  }
  assert.ok(hatch.userData.size.z < sedan.userData.size.z - 0.3, 'a short hatch');
  assert.ok(estate.userData.size.z > sedan.userData.size.z + 0.2, 'a long estate');
  assert.ok(coupe.userData.size.height < sedan.userData.size.height - 0.05, 'a low coupe');
  assert.deepStrictEqual([hatch, coupe, estate].map(c => c.userData.handling),
    ['compact', 'sports', 'sedan']);
  /* what traffic and a LAN game send to draw the same car elsewhere */
  assert.deepStrictEqual([hatch, coupe, estate].map(c => c.userData.colour), [10, 17, 24]);
});
