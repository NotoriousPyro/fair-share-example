'use strict';
/* A helicopter's body against what is left of an upper hospital floor. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function game(holed) {
  const RC = { buildingDamage: {} };
  const context = vm.createContext({ window: { RC }, RC, THREE });
  loadScript(context, __dirname + '/../js/rotor-strike.js');
  loadScript(context, __dirname + '/../js/flight-structure-contact.js');
  RC.hospitalFloors = { surfaces: (x, z) => holed && holed(x, z) ? [] : [4, 8, 12] };
  const body = new THREE.Group();
  body.name = 'hospital';
  body.userData.size = { x: 60, y: 24, z: 50, height: 24 };
  /* its south face at z = 25, with a bay 6 m wide open on the third floor */
  const wall = (x0, x1, y0, y1) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.3));
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, 24.85);
    body.add(mesh);
  };
  wall(-30, -3, 0, 24); wall(3, 30, 0, 24); wall(-3, 3, 0, 8); wall(-3, 3, 12, 24);
  /* nose north, its nose 2.4 m ahead of the mast */
  const meets = (x, y, z) => {
    const heli = new THREE.Group();
    heli.position.set(x, y, z);
    return RC.flightStructure.contact(heli, body);
  };
  return { meets };
}

test('it strikes the wall that stands, at its own height', () => {
  const hit = game().meets(10, 9, 27);
  assert.ok(hit);
  assert.ok(hit.point.y > 9 && hit.point.y < 11.3, 'height ' + hit.point.y);
  assert.equal(hit.normal.z, 1);
  assert.ok(hit.depth > 0);
});

test('an opened bay lets it in, the edges of the bay do not', () => {
  const g = game();
  assert.equal(g.meets(0, 8.3, 27), null);
  assert.ok(g.meets(2.5, 8.3, 27), 'the side of the bay');
  assert.ok(g.meets(0, 10.5, 27), 'the wall over the bay');
});

test('inside, the slab that is left stops it and a broken one does not', () => {
  const whole = game().meets(0, 10.5, 10);
  assert.ok(whole);
  assert.equal(whole.point.y, 12);
  assert.equal(whole.normal.y, -1);
  assert.equal(game(() => true).meets(0, 10.5, 10), null);
});

test('clear of the building it is not stopped', () => {
  assert.equal(game().meets(0, 9, 40), null);
  assert.equal(game().meets(0, 26, 20), null);
});
