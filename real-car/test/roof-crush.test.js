/* Which touches of a helicopter fold a car, and how often. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  let hurt = 0, folds = 0;
  class Vector3 { set() { return this; } }
  const RC = {
    panelDeformation: {},
    car: { health: { damage: () => hurt++ } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'roof-crush.js'), 'utf8'), {
    window: { RC }, RC,
    THREE: { Vector3, Matrix4: class {} }
  });
  const car = { userData: {}, rotation: { y: 0 }, position: {}, updateWorldMatrix() {},
    matrixWorld: { clone: () => ({ invert() {} }) }, traverse: () => folds++ };
  const touch = (severity, load) => RC.roofCrush.touch({ vehicle: car, severity, load,
    mass: 1400, support: { x: 0, z: 0 }, side: false, dt: 0.1 });
  return { touch, update: RC.roofCrush.update, hurt: () => hurt, folds: () => folds };
}

test('a light landing and a helicopter resting on a roof leave it alone', () => {
  const g = load();
  for (let i = 0; i < 100; i++) g.touch(1.5, 10600);
  assert.strictEqual(g.hurt() + g.folds(), 0);
});

test('a heavy strike crushes once; the next arrival crushes again', () => {
  const g = load();
  g.touch(3.5, 10600);
  g.touch(3.5, 10600);
  g.touch(0.6, 10600);
  assert.strictEqual(g.hurt(), 1);
  g.update(1);
  g.touch(3.5, 10600);
  assert.strictEqual(g.hurt(), 2);
});

test('pressing down hard for long sags the roof once', () => {
  const g = load();
  for (let i = 0; i < 100; i++) g.touch(0.6, 17700);
  assert(g.folds() > 0);
  const once = g.folds();
  for (let i = 0; i < 100; i++) g.touch(0.6, 17700);
  assert.strictEqual(g.folds(), once);
});
