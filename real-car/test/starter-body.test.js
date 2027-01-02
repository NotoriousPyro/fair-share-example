'use strict';
/* The starter car's authored body (js/models/starter-body.js): it leaves the
 * wheels room, each opening panel gets its share of it, and its trim dents
 * with its paint. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function game() {
  const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] :
    () => ({ addColorStop() {}, width: 10 }) });
  const window = { RC: {}, console, atob, Image: function () {}, setTimeout: () => 0,
    document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of ['vendor/three.min', 'assets/models', 'models/panel-deformation',
    'models/starter-body', 'models/sedan', 'models/sedan-parts']) {
    vm.runInContext((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  return context;
}

const { RC, THREE } = game();

test('no paint stands where a tyre turns', () => {
  const p = RC.models.starterBody.build().paint.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i)) < 0.6) continue;
    for (const axle of [-1.267, 1.277]) {
      const out = Math.hypot(p.getY(i) + 0.445, p.getZ(i) - axle);
      assert.ok(out > 0.36, 'paint ' + out.toFixed(2) + ' m from an axle');
    }
  }
});

test('the doors, bonnet, boot lid and bumper each take paint, and a dent moves their trim', () => {
  const car = RC.models.sedan();
  const pivots = RC.models.sedanParts.attach(car);
  for (const name of ['doorLeft', 'doorRight', 'hood', 'trunk', 'bumper']) {
    const paint = pivots[name].getObjectByName(name + '-body-paint');
    assert.ok(paint && paint.geometry.index.count > 30, name);
  }
  const trim = pivots.doorLeft.getObjectByName('doorLeft-body');
  const before = trim.geometry.attributes.position.array.slice();
  car.updateMatrixWorld(true);
  /* on the door's rear seam, halfway up */
  RC.panelDeformation.hit(car, new THREE.Vector3(-0.86, 0.65, 0.13), new THREE.Vector3(1, 0, 0), 40000);
  const after = pivots.doorLeft.getObjectByName('doorLeft-body').geometry.attributes.position.array;
  assert.ok(after.some((v, i) => Math.abs(v - before[i]) > 0.02), 'the seals stayed put');
});
