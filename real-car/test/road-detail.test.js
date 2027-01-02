'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/* the real builders, with a canvas that draws nothing; withDetail says
 * whether js/models/road-detail.js is loaded, as index.html loads it */
function models(withDetail) {
  const pen = new Proxy({}, { get: (t, k) => k in t ? t[k] :
    () => ({ addColorStop() {}, width: 0 }), set: (t, k, v) => { t[k] = v; return true; } });
  const game = vm.createContext({ document: { createElement: () => ({ getContext: () => pen }) },
    console: { log() {}, warn() {} } });
  game.window = game;
  loadScript.run(read('js/vendor/three.min.js'), game);
  game.RC = { models: {} };
  const files = ['road-cars', 'street-variants', 'vehicles'];
  if (withDetail) files.unshift('road-detail');
  files.forEach(n => loadScript.run(read('js/models/' + n + '.js'), game));
  return game.RC.models;
}

function meshes(group) {
  const out = [];
  group.traverse(o => { if (o.isMesh) out.push(o); });
  return out;
}
function verts(mesh) { return mesh.geometry.attributes.position.count; }

const KINDS = ['sedan', 'hatch', 'coupe', 'estate', 'cruiser', 'van', 'ambulance', 'firetruck'];

test('every street, dealer and emergency car still builds with the detail loaded', () => {
  const V = models(true).vehicles;
  for (const kind of KINDS) {
    const car = V[kind](0x8c3a3a);
    assert.ok(car, kind + ' builds');
    assert.ok(car.userData.wheels.length >= 4, kind + ' wheels');
    assert.ok(car.userData.size.z > 3, kind + ' has a size');
  }
});

test('lamps and grilles gain relief, and the fleet still shares one geometry per kind', () => {
  const withD = models(true), withoutD = models(false);
  for (const kind of KINDS) {
    const a = withD.roadCars.build(kind, 0x8c3a3a), b = withoutD.roadCars.build(kind, 0x8c3a3a);
    const ma = meshes(a), mb = meshes(b);
    /* same draws: the detail lands in the same merged parts */
    assert.strictEqual(ma.length, mb.length, kind + ' keeps its draw count');
    assert.deepStrictEqual(ma.map(m => m.name), mb.map(m => m.name), kind + ' keeps its part names');
    const bodyA = a.getObjectByName('body'), bodyB = b.getObjectByName('body');
    assert.ok(verts(bodyA) > verts(bodyB), kind + ' body carries the surrounds');
    assert.ok(verts(bodyA) < verts(bodyB) * 1.8, kind + ' body growth stays bounded');
    /* the lens itself is domed: same triangles, moved vertices */
    const tailA = a.getObjectByName('taillight'), tailB = b.getObjectByName('taillight');
    if (tailA && tailB) {
      assert.ok(verts(tailA) - verts(tailB) <= 400, kind + ' lens growth stays bounded');
      assert.notDeepStrictEqual(Array.from(tailA.geometry.attributes.position.array),
        Array.from(tailB.geometry.attributes.position.array), kind + ' lens is domed');
    }
    /* geometry sharing between cars of a kind is untouched */
    const again = withD.roadCars.build(kind, 0x4f86c6);
    assert.strictEqual(meshes(again)[0].geometry, ma[0].geometry, kind + ' shares its geometry');
  }
});

test('without road-detail.js the kit falls back to its flat patches', () => {
  const V = models(false).vehicles;
  for (const kind of KINDS) {
    const car = V[kind](0x8c3a3a);
    assert.ok(car && car.userData.size.z > 3, kind + ' still builds flat');
  }
});
