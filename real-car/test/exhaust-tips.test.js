/* node --test real-car/test/ — every road car has hollow tips at the back,
 * and says where its flames would come out, wherever the car is. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

/* the atlas is painted on a canvas: any call on it will do */
const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
  k === 'data' ? new Uint8ClampedArray(1 << 22) : any(), apply: () => any(), set: () => true });

function load() {
  const window = { RC: { models: {} } };
  const context = { window, RC: window.RC, THREE, document: { createElement: () => ({ getContext: any }) } };
  for (const file of ['exhaust-tips', 'road-cars', 'street-variants']) {
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/' + file + '.js', 'utf8'), context);
  }
  return window.RC.models;
}

test('each car has its outlets at the tail, two on the muscle coupe', () => {
  const { roadCars, exhaustTips } = load();
  for (const kind of ['sedan', 'hatch', 'coupe', 'estate', 'van', 'cruiser']) {
    const car = roadCars.build(kind, 0x8c3a3a);
    const outlets = exhaustTips.outlets(car);
    assert.strictEqual(outlets.length, kind === 'coupe' ? 2 : 1, kind);
    const body = car.getObjectByName('body').geometry;
    body.computeBoundingBox();
    for (const o of outlets) {
      assert.ok(o.direction.z > 0.99, 'backwards');
      assert.ok(o.position.z > body.boundingBox.max.z - 0.25, kind + ' at the tail: ' + o.position.z);
      /* the tip is in the body's own mesh, around the outlet */
      const p = body.attributes.position;
      let rim = 0;
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getX(i) - o.position.x, p.getY(i) - o.position.y);
        if (Math.abs(p.getZ(i) - o.position.z) < 1e-4 && r <= o.radius + 1e-4) rim++;
      }
      assert.ok(rim > 12, kind + ' has a rim there');
    }
  }
});

test('the outlets go where the car goes, and lean with its body', () => {
  const { exhaustTips } = load();
  const car = new THREE.Group(), body = new THREE.Group();
  car.add(body);
  exhaustTips.fit(body);
  car.position.set(10, 0, 5);
  car.rotation.y = Math.PI / 2;
  const level = exhaustTips.outlets(car)[0];
  assert.ok(level.direction.x > 0.99, 'points out of the back');
  assert.ok(level.position.x > 11.5, 'behind the car');
  body.rotation.x = 0.1;        /* nose up: the tail dips */
  assert.ok(exhaustTips.outlets(car)[0].position.y < level.position.y - 0.1);
});

test('the game loads the tips before the bodies that carry them', () => {
  const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
  const tips = html.indexOf('js/models/exhaust-tips.js');
  assert.ok(tips > 0 && tips < html.indexOf('js/models/road-cars.js') && tips < html.indexOf('js/car.js"'));
});
