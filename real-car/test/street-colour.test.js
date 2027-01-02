/* node --test real-car/test/ — a street car says which body and paint it is,
   so that a friend draws the same one. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const THREE = require('../js/vendor/three.min.js');

test('sedans record their paint like the other street cars', () => {
  global.window = global;
  global.THREE = THREE;
  const pen = new Proxy({}, { get: () => () => ({ width: 10, addColorStop() {} }), set: () => true });
  global.document = { createElement: () => ({ getContext: () => pen }) };
  /* the road-car factory, as far as a street car needs it */
  global.RC = { models: { roadCars: { build() {
    const car = new THREE.Group();
    car.userData = { wheels: [], headlights: [], paint: [] };
    return car;
  } } } };
  require('../js/models/vehicles.js');
  const V = RC.models.vehicles;
  assert.equal(V.sedan(0x8c3a3a).userData.colour, 3, 'the red sedan of the lot');
  assert.equal(V.sedan(0x3f6b4f).userData.colour, 4);
  assert.equal(V.hatch(0x8c3a3a).userData.colour, 7 + 3);
});
