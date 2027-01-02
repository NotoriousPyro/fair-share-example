'use strict';
/* The starter car's authored body (js/models/starter-body.js): it leaves the
 * wheels room, each opening panel gets its share of it, and its trim dents
 * with its paint. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] :
    () => ({ addColorStop() {}, width: 10 }) });
  const window = { RC: {}, console, atob, Image: function () {}, setTimeout: () => 0,
    document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of ['vendor/three.min', 'assets/models', 'models/panel-deformation',
    'models/starter-body', 'models/starter-detail', 'models/sedan', 'models/sedan-parts']) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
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

test('both ends curve into the sides, and the plates sit back inside their bumpers', () => {
  const car = RC.models.sedan();
  car.updateMatrixWorld(true);
  const paint = car.getObjectByName('body-paint');
  /* how far along the car the paint reaches, seen from ahead (-1) or behind */
  const reach = (end, x, y) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, end * 4), new THREE.Vector3(0, 0, -end));
    return end * ray.intersectObject(paint)[0].point.z;
  };
  for (const [end, name] of [[-1, 'license_plate_front'], [1, 'license_plate_rear']]) {
    const plate = new THREE.Box3().setFromObject(car.getObjectByName(name));
    const y = (plate.min.y + plate.max.y) / 2;
    const bumper = reach(end, plate.max.x + 0.08, y);   /* just outside the pocket */
    assert.ok(bumper - reach(end, 0.76, y) > 0.08, 'a flat face at the ' + name);
    const face = end > 0 ? plate.max.z : -plate.min.z;
    assert.ok(face < bumper - 0.005, name + ' stands out of the bumper');
    assert.ok(face > reach(end, 0, y), name + ' is buried in the paint');
  }
});
