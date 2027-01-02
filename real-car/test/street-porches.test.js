/* node --test real-car/test/ — the porch of a street house breaks support by
 * support, and its canopy comes down with the last. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const STYLES = { portico: 0, deep: 1, veranda: 2, canopy: 3 };     /* a house number with each */

function street(number) {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const game = { console, performance: { now: () => 0 }, document: { createElement: () => ({ getContext: () => ink }) } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'models/buildings', 'models/house-stairs', 'models/shop-upper-floors', 'models/interiors', 'models/upper-furnishings', 'models/upper-rooms', 'models/structural-parts', 'models/wall-courses', 'models/fractured-wall',
    'models/exposed-room', 'models/interior-damage', 'models/roof-debris', 'rotor-strike', 'world/building-registry',
    'building-damage'].forEach(name => loadScript(game, path.join(__dirname, '../js', name + '.js')));
  const { RC, THREE } = game;
  RC.core = { scene: new THREE.Scene() };
  RC.car = { groundHeight: () => 0 };
  RC.buildingRestoration = { touch() {}, update() {}, clear() {} };    /* what is hurt can be repaired */
  const house = RC.models.buildings.house(number, 6);
  house.position.set(40, 0, -10);
  house.rotation.y = 1;
  RC.core.scene.add(house);
  house.updateWorldMatrix(true, true);
  const porch = house.userData.porch;
  assert.ok(house.levels.every(l => !l.object.userData.porch), 'the house has its porch once');
  /* triangles still drawn wholly inside a box of the house */
  const drawn = box => {
    let n = 0;
    const back = new THREE.Matrix4().copy(house.matrixWorld).invert();
    house.levels[0].object.traverse(o => {
      if (!o.isMesh || o.userData.weaponEffect) return;
      const at = o.geometry.attributes.position, index = o.geometry.index;
      for (let t = 0; t + 2 < (index ? index.count : at.count); t += 3) {
        const p = [0, 1, 2].map(k => new THREE.Vector3()
          .fromBufferAttribute(at, index ? index.getX(t + k) : t + k).applyMatrix4(o.matrixWorld).applyMatrix4(back));
        if (new THREE.Triangle(...p).getArea() > 1e-6 && p.every(q => q.x > box[0] && q.x < box[1] &&
            q.y > box[2] && q.y < box[3] && q.z > box[4] && q.z < box[5])) n++;
      }
    });
    return n;
  };
  const settle = () => { for (let i = 0; i < 300; i++) RC.structuralParts.update(0.02); };
  const knock = i => RC.buildingDamage.post(house, i, 1e6, { nx: 0, nz: 1 });
  return { RC, THREE, house, porch, drawn, settle, knock };
}

for (const [style, number] of Object.entries(STYLES)) {
  test('a ' + style + ' entrance loses its supports one by one, then its canopy', () => {
    const { RC, THREE, house, porch, drawn, settle, knock } = street(number);
    const whole = porch.posts.map(p => drawn(p.box)), roof = drawn(porch.roof);
    const wall = () => drawn([-2.5, 2.5, porch.roof[2], porch.roof[3], porch.hinge - 0.001, porch.hinge + 0.001]);
    const faces = wall();
    assert.ok(whole.every(n => n > 0) && roof > 0, 'each is bound to what is drawn');
    assert.ok(knock(0) > 0);
    assert.strictEqual(drawn(porch.posts[0].box), 0, 'no intact copy stays');
    assert.ok(drawn(porch.posts[1].box) >= whole[1] - 6, 'its neighbour stands, but for the top faces the canopy took');
    porch.posts.forEach((p, i) => knock(i));
    settle();
    assert.strictEqual(drawn(porch.roof), 0);
    assert.strictEqual(wall(), faces, 'the wall behind is left whole');
    const over = [-2.5, 2.5, porch.roof[2], porch.roof[2] + 0.5, porch.hinge + 0.3, porch.hinge + 2];
    assert.strictEqual(drawn(over), 0, 'nothing of it is left hanging out from the wall');
    const canopy = house.children.find(o => !o.userData.weaponEffect && o.isGroup && o.children.length &&
      o.position.z === porch.hinge) || house.children[house.children.length - 1];
    const low = new THREE.Box3().setFromObject(canopy).min.y;
    assert.ok(low > -0.2 && low < 0.4, 'the canopy lies on the ground, not at ' + low);
    RC.buildingDamage.restore(house);
    assert.deepStrictEqual(porch.posts.map(p => drawn(p.box)), whole);
    assert.strictEqual(drawn(porch.roof), roof);
    assert.ok(RC.structuralParts.posts(house).every(p => !p.gone));
  });
}

test('only a support that reaches the ground stops a bumper', () => {
  const hung = style => {
    const t = street(STYLES[style]);
    return Array.from(t.RC.structuralParts.posts(t.house), p => p.hung);
  };
  assert.deepStrictEqual(hung('portico'), [false, false]);
  assert.deepStrictEqual(hung('canopy'), [true, true]);
});
