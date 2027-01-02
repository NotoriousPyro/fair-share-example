/* node --test real-car/test/ — what hits do to a tank. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function start() {
  let health = 100, protectedMesh = null;
  const said = [], thrown = [];
  const RC = {
    car: { health: { state: () => health > 0 ? 'ok' : 'burning', of: () => health } },
    cheats: { protectsVehicle: mesh => mesh === protectedMesh },
    hud: { flash: text => said.push(text) },
    camera: { camera: new THREE.PerspectiveCamera() }, core: { scene: new THREE.Scene() }
  };
  const pen = new Proxy({}, { get: (o, k) => k === 'createRadialGradient' ?
    () => ({ addColorStop() {} }) : () => {} });
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/tank-damage.js', 'utf8'),
    { window: { RC }, RC, THREE, document: { createElement: () => ({ getContext: () => pen }) } });

  const group = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.2, 6.6), new THREE.MeshBasicMaterial());
  hull.position.y = 1;
  group.add(hull);
  const tank = { group, plates: [hull], broken: [false, false], state: { limp: 1 },
    bounds: { halfWidth: 1.75, halfLength: 3.45, height: 2.55 }, dispose() {},
    throwTrack(side) { this.broken[side] = true; thrown.push(side); },
    mendTracks() { this.broken[0] = this.broken[1] = false; } };
  RC.tankDamage.attach(tank);
  /* a blast or a bullet at a point, as car.js hands it on */
  const hit = (amount, x, y, z, blast = true) => {
    const took = group.userData.plate(amount, new THREE.Vector3(x, y, z), blast);
    health -= took;
    return took;
  };
  return { tank, hull, said, thrown, hit, health: () => health,
    protect(mesh) { protectedMesh = mesh; } };
}

const scars = (hull, name) => hull.children.filter(o => o.name === name);

test('bullets chip the armour where they strike and take no health', () => {
  const g = start();
  assert.strictEqual(g.hit(45, 1.7, 1.2, 0.5, false), 0);
  const [chip] = scars(g.hull, 'tank-chip');
  const at = chip.getWorldPosition(new THREE.Vector3());
  assert.ok(at.distanceTo(new THREE.Vector3(1.7, 1.2, 0.5)) < 0.1, 'on the spot it hit');
  assert.strictEqual(g.said.length, 1);
});

test('a few rockets destroy it, sooner from astern, and a track or the engine goes first', () => {
  const side = start(), nose = start(), stern = start();
  const front = nose.hit(135, 0, 1.2, -3.3), flank = side.hit(135, 1.7, 1.4, 0);
  assert.ok(front < flank && flank < stern.hit(135, 0, 1.2, 3.3));
  assert.strictEqual(scars(side.hull, 'tank-scar').length, 1);
  assert.strictEqual(side.said[0], 'Direct hit on the tank');
  let shots = 1;
  while (side.health() > 0 && side.tank.state.limp > 0) { side.hit(135, 1.7, 1.4, 0); shots++; }
  assert.ok(side.health() > 0 && shots < 4, 'stands still before it burns');
  while (side.health() > 0) { side.hit(135, 1.7, 1.4, 0); shots++; }
  assert.ok(shots >= 3 && shots <= 5, 'destroyed by ' + shots);
});

test('hits low on a side throw that track, and repair takes it all away', () => {
  const g = start();
  g.hit(135, -1.7, 0.5, 0);
  g.hit(135, -1.7, 0.5, 0);
  assert.deepStrictEqual(g.thrown, [0]);
  assert.strictEqual(g.tank.state.limp, 0);
  g.tank.repair();
  assert.strictEqual(g.tank.state.limp, 1);
  assert.strictEqual(scars(g.hull, 'tank-scar').length, 0);
});

test('it remembers the blasts it took, for friends who see it later', () => {
  const g = start();
  g.hit(45, 1.7, 1.2, 0.5, false);
  g.hit(135, 1.7, 1.4, 0);
  assert.deepStrictEqual(Array.from(g.tank.hits, h => Array.from(h)), [[1350, 170, 140, 0, 170, 140, 0]]);
  g.tank.repair();
  assert.strictEqual(g.tank.hits.length, 0);
});

test('a protected driver keeps his existing armour and tracks without new damage', () => {
  const g = start();
  g.hit(135, -1.7, 0.5, 0);
  const health = g.health(), scarCount = scars(g.hull, 'tank-scar').length, hitCount = g.tank.hits.length,
    thrown = g.thrown.slice();
  g.protect(g.tank.group);
  assert.strictEqual(g.hit(135, -1.7, 0.5, 0), 0);
  assert.strictEqual(g.health(), health);
  assert.strictEqual(scars(g.hull, 'tank-scar').length, scarCount);
  assert.strictEqual(g.tank.hits.length, hitCount);
  assert.deepStrictEqual(g.thrown, thrown, 'no new track is thrown');
  g.protect(null);
  assert.ok(g.hit(135, -1.7, 0.5, 0) > 0, 'the same hit hurts when protection ends');
});
