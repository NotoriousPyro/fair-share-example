/* node --test real-car/test/ — a bay window comes off its house on its own. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function street() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const game = { console, performance: { now: () => 0 }, document: { createElement: () => ({ getContext: () => ink }) } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'models/buildings', 'models/neighbourhood-houses', 'models/structural-parts',
    'models/residential-extensions', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage', 'models/roof-debris', 'rotor-strike', 'world/building-registry',
    'building-damage'].forEach(name => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const { RC, THREE } = game;
  RC.core = { scene: new THREE.Scene() };
  RC.car = { groundHeight: () => 0 };
  const house = RC.models.buildings.house(1, 6, null, 1);
  house.position.set(40, 0, -10);
  house.rotation.y = 1;
  RC.core.scene.add(house);
  house.updateWorldMatrix(true, true);
  const bay = house.userData.bayAt;
  const front = (x, out) => house.localToWorld(new THREE.Vector3(x, 1.5, bay.z + out));
  /* corners still drawn in the room the bay takes up in front of the wall */
  const standing = () => {
    let n = 0;
    const back = new THREE.Matrix4().copy(house.matrixWorld).invert(), v = new THREE.Vector3();
    house.traverse(o => {
      if (!o.isMesh) return;
      const at = o.geometry.attributes.position, index = o.geometry.index;
      for (let t = 0; t + 2 < (index ? index.count : at.count); t += 3) {
        const p = [0, 1, 2].map(k => new THREE.Vector3()
          .fromBufferAttribute(at, index ? index.getX(t + k) : t + k).applyMatrix4(o.matrixWorld).applyMatrix4(back));
        if (new THREE.Triangle(...p).getArea() > 1e-6 && p.every(q => q.z > bay.z + 0.2 &&
            Math.abs(q.x - bay.x) < bay.w / 2 + 0.2 && q.y > bay.y0 - 0.5 && q.y < bay.y1 + 0.2)) n++;
      }
    });
    return n;
  };
  const loose = () => RC.core.scene.children.filter(o => o !== house);
  return { RC, THREE, house, bay, front, standing, loose };
}

const settle = t => { for (let i = 0; i < 200; i++) t.RC.residentialExtensions.update(0.02); };

test('a hard blow at a bay takes it off whole, and repair puts it back', () => {
  const t = street(), X = t.RC.residentialExtensions, built = t.standing();
  assert.ok(built > 20, 'the bay stands out: ' + built);
  assert.ok(!X.hit(t.house, t.front(t.bay.x, 0.5), 10000), 'a bump leaves it');
  assert.ok(!X.hit(t.house, t.front(-t.bay.x, 0.5), 90000), 'so does a blow across the door');
  assert.ok(X.hit(t.house, t.front(t.bay.x, 0.5), 90000));
  assert.strictEqual(t.standing(), 0, 'nothing of it is left on the wall');
  assert.strictEqual(t.loose().length, 1);
  settle(t);
  const box = new (t.loose()[0].position.constructor)();
  assert.ok(t.loose()[0].getWorldPosition(box).y < 0.6, 'it lies on the ground: ' + box.y);
  const lies = new t.THREE.Box3().setFromObject(t.loose()[0]);
  assert.ok(Math.abs(lies.min.y) < 0.02, 'on the ground: ' + lies.min.y);
  assert.ok(lies.max.y < 1, 'flat on its front, not propped in the air: ' + lies.max.y);
  assert.ok(!X.hit(t.house, t.front(t.bay.x, 0.5), 90000), 'only once');
  t.RC.buildingDamage.clear();
  assert.strictEqual(t.loose().length, 0);
  assert.strictEqual(t.standing(), built);
});

test('a near burst takes the bay off, a far one leaves it', () => {
  const t = street(), X = t.RC.residentialExtensions;
  assert.ok(!X.blast(t.house, t.front(t.bay.x, 8.5), 9, 320000));
  assert.ok(X.blast(t.house, t.front(t.bay.x, 2), 9, 320000));
});
