/* node --test real-car/test/ — a bay window comes off its house on its own. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function street(options) {
  options = options || {};
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const game = { console, performance: { now: () => 0 }, document: { createElement: () => ({ getContext: () => ink }) } };
  game.window = game.self = game;
  vm.createContext(game);
  const names = ['vendor/three.min', 'models/buildings', 'models/neighbourhood-houses', 'models/structural-parts',
    'models/residential-extensions', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room',
    'models/interior-damage', 'models/roof-debris', 'rotor-strike', 'world/building-registry',
    'building-damage', 'structural-debris'];
  if (options.contact) names.push('models/structural-contact');
  names.forEach(name => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const { RC, THREE } = game;
  RC.core = { scene: new THREE.Scene() };
  RC.car = { groundHeight: () => 0 };
  const house = RC.models.buildings.house(1, 6, null, 1);
  house.position.set(40, options.y || 0, -10);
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
  /* a loose piece outside the scene, as a fallen one is, to drop on what
     lies below; with the body that makes it fall */
  const holder = new THREE.Group();
  const probe = (w, h, d, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
    mesh.position.set(x, y, z);
    holder.add(mesh);
    return { mesh, body: RC.structuralDebris.body(mesh) };
  };
  return { RC, THREE, house, bay, front, standing, loose, probe };
}

const worldBox = (t, object) => {
  object.updateMatrixWorld(true);
  return new t.THREE.Box3().setFromObject(object);
};

/* one frame as building-damage.js runs it: the shared step moves what is
   falling, then what has come to rest is settled into its house's heap */
function frame(t, dt) {
  t.RC.structuralDebris.step(dt);
  t.RC.residentialExtensions.update(dt);
}

function run(t, seconds, dt) {
  dt = dt || 1 / 60;
  for (let s = 0; s < seconds - 1e-9; s += dt) frame(t, dt);
}

/* a car parked on the street: the fake vehicle structural-contact.js asks
   RC.car for, moved by hand between frames */
function parkCar(t, x, z, heading) {
  const car = { x, z, heading, speed: 0, harm: [], pushes: [] };
  const mesh = {};
  t.RC.car.contactVehicles = () => [{ mesh, x: car.x, y: 0, z: car.z, heading: car.heading,
    vx: car.speed * Math.sin(car.heading), vz: car.speed * Math.cos(car.heading),
    hx: 1, hz: 2.2, height: 1.5, mass: 1400 }];
  t.RC.car.contactPush = (v, dx, dz) => { car.pushes.push([dx, dz]); };
  t.RC.car.crash = (m, impact) => { car.harm.push(impact); };
  return car;
}

/* the outward way of the house's front, the way along its wall, and the wall
   point under the bay */
function outward(t) {
  const turn = t.house.getWorldQuaternion(new t.THREE.Quaternion());
  const face = new t.THREE.Vector3(0, 0, 1).applyQuaternion(turn);
  const along = new t.THREE.Vector3(1, 0, 0).applyQuaternion(turn);
  const wall = t.house.localToWorld(new t.THREE.Vector3(t.bay.x, 0, t.bay.z));
  return { face, along, wall };
}

test('a hard blow at a bay takes it off whole, and repair puts it back', () => {
  const t = street(), X = t.RC.residentialExtensions, built = t.standing();
  assert.ok(built > 20, 'the bay stands out: ' + built);
  assert.ok(!X.hit(t.house, t.front(t.bay.x, 0.5), 10000), 'a bump leaves it');
  assert.ok(!X.hit(t.house, t.front(-t.bay.x, 0.5), 90000), 'so does a blow across the door');
  assert.ok(X.hit(t.house, t.front(t.bay.x, 0.5), 90000));
  assert.strictEqual(t.standing(), 0, 'nothing of it is left on the wall');
  assert.strictEqual(t.loose().length, 1);
  const piece = t.loose()[0], from = piece.position.clone();
  run(t, 6);
  const lies = worldBox(t, piece), at = lies.getCenter(new t.THREE.Vector3());
  assert.ok(Math.abs(lies.min.y) < 0.02, 'on the ground: ' + lies.min.y);
  assert.ok(lies.max.y < 1, 'lying flat, not propped in the air: ' + lies.max.y);
  assert.ok(Math.hypot(piece.position.x - from.x, piece.position.z - from.z) > 0.2,
    'it came off the wall outwards');
  /* at rest it is part of the heap: what falls after lies on it */
  const probe = t.probe(0.6, 0.2, 0.6, at.x, 3, at.z);
  run(t, 3);
  const onBay = worldBox(t, probe.mesh).min.y;
  assert.ok(onBay > 0.2, 'on the fallen bay: ' + onBay);
  assert.ok(!X.hit(t.house, t.front(t.bay.x, 0.5), 90000), 'only once');
  t.RC.buildingDamage.clear();
  assert.strictEqual(t.loose().length, 0);
  assert.strictEqual(t.standing(), built);
  /* repair takes its debris away too: nothing holds up what falls next */
  const after = t.probe(0.6, 0.2, 0.6, at.x, 3, at.z);
  run(t, 3);
  const through = worldBox(t, after.mesh).min.y;
  assert.ok(through < 0.1, 'through to the ground: ' + through);
});

test('a near burst takes the bay off, a far one leaves it', () => {
  const t = street(), X = t.RC.residentialExtensions;
  assert.ok(!X.blast(t.house, t.front(t.bay.x, 8.5), 9, 320000));
  assert.ok(X.blast(t.house, t.front(t.bay.x, 2), 9, 320000));
});

test('a bay knocked off above a car lands on it and falls on when the car leaves', () => {
  /* the house stands above the street, so the bay hangs over a car under it */
  const t = street({ y: 1.6, contact: true }), X = t.RC.residentialExtensions;
  const { face, along, wall } = outward(t);
  const car = parkCar(t, wall.x + face.x, wall.z + face.z, Math.atan2(along.x, along.z));
  assert.ok(X.hit(t.house, t.front(t.bay.x, 0.5), 90000));
  const piece = t.loose()[0];
  run(t, 5);
  const onCar = worldBox(t, piece);
  assert.ok(onCar.min.y > 1.2, 'held up on the car, not through to the road: ' + onCar.min.y);
  assert.ok(onCar.min.y < 1.8, 'on the roof, not left floating: ' + onCar.min.y);
  assert.ok(piece.userData.held, 'waited on by the car');
  assert.ok(car.harm.length >= 1, 'the car was struck: ' + car.harm.length);
  /* the car pulls away: what it held falls on to the road */
  car.x += face.x * 8;
  car.z += face.z * 8;
  run(t, 6);
  const down = worldBox(t, piece);
  assert.ok(Math.abs(down.min.y) < 0.02, 'down on the road: ' + down.min.y);
  assert.ok(!piece.userData.held, 'no longer held');
});

test('a bay knocked off above rubble lands on it, not through it', () => {
  const t = street({ y: 2 }), X = t.RC.residentialExtensions;
  const { face, wall } = outward(t);
  /* a slab already down where the bay will fall, part of the house's heap */
  const slab = t.probe(4, 0.4, 4, wall.x + face.x * 1.2, 0.6, wall.z + face.z * 1.2);
  run(t, 3);
  assert.ok(slab.body.asleep, 'the slab is down');
  t.RC.structuralDebris.settle(slab.body, t.house);
  assert.ok(X.hit(t.house, t.front(t.bay.x, 0.5), 90000));
  const piece = t.loose()[0];
  run(t, 6);
  const lies = worldBox(t, piece);
  assert.ok(lies.min.y > 0.25, 'held up by the rubble: ' + lies.min.y);
  assert.ok(lies.min.y < 0.9, 'not left floating: ' + lies.min.y);
});
