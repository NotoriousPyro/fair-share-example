/* node --test — on a graphics card too, the parts a street of cars repeats
 * are drawn once for all of them, and every car keeps its own meshes. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
camera.position.set(0, 3, 20);
let drawn;
const renderer = {
  render() {
    drawn = { own: [], batches: {} };
    scene.traverseVisible(o => {
      if (!o.isMesh) return;
      if (o.isInstancedMesh) {
        const part = o.name.split('-').slice(1, -2).join('-');
        drawn.batches[part] = (drawn.batches[part] || 0) + o.count;
      } else drawn.own.push(o.name);
    });
  }
};
const RC = { core: { weak: false, renderer }, camera: { camera },
  traffic: { vehicles: [], wrecks: [] }, player: { state: { mode: 'foot' } } };
for (const name of ['models/vehicle-glass', 'car-lod']) {
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'),
    { window: { RC }, RC, THREE });
}

const shape = new THREE.BoxGeometry(1, 1, 1), skin = new THREE.MeshStandardMaterial();
const person = shape.clone();
function car(x) {
  const group = new THREE.Group();
  group.name = 'traffic-sedan';
  group.position.x = x;
  const part = (name, geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    return mesh;
  };
  /* see-through things are sorted by their own distance: no batch has one */
  group.add(part('body', shape, RC.models.vehicleGlass.apply(new THREE.MeshStandardMaterial(), 'atlas')),
    part('body-paint', shape, new THREE.MeshStandardMaterial({ color: 0x8c3a3a })),
    part('taillight', shape, new THREE.MeshStandardMaterial({ color: 0xff0000 })),
    part('wheel-front-left', shape, new THREE.MeshStandardMaterial()));
  const seat = new THREE.Group();
  group.add(seat);
  group.crew = [seat];
  scene.add(group);
  RC.carLod.attach(group, () => { throw new Error('no stand-ins on a graphics card'); });
  return { group, seat, join: () => RC.traffic.vehicles.push({ mesh: group }), sit: () => seat.add(part('cabin-crew', person, skin)) };
}

test('cars share their opaque parts, glass and what is their own stay', () => {
  const a = car(-3), b = car(3);
  const frame = () => { RC.carLod.update(); renderer.render(scene, camera); return drawn; };
  frame(); frame();
  assert.deepStrictEqual(drawn.batches, {}, 'not yet in the traffic');
  a.join(); b.join();
  let seen = frame();
  assert.deepStrictEqual(seen.batches, { 'body-paint': 2, taillight: 2, 'wheel-front-left': 2 });
  assert.deepStrictEqual(seen.own.sort(), ['body', 'body']);
  assert.ok(a.group.children.every(o => o.visible), 'whole again between frames');

  a.sit(); b.sit();                       /* the crew take their seats later */
  seen = frame();
  assert.strictEqual(seen.batches['cabin-crew'], 2);
  b.seat.visible = false;                 /* pulled out */
  assert.strictEqual(frame().batches['cabin-crew'], 1);

  a.group.children[2].material.emissiveIntensity = 3;   /* braking */
  seen = frame();
  assert.strictEqual(seen.batches.taillight, 2, 'in a batch of its own brightness');

  RC.traffic.vehicles.splice(0, 1);       /* taken over */
  seen = frame();
  assert.strictEqual(seen.batches['body-paint'], 1);
  assert.strictEqual(seen.own.filter(n => n === 'body-paint').length, 1, 'draws itself');
  assert.doesNotThrow(() => RC.carLod.repaint(a.group));
});

test('parked cars of one body share their merged parts until knocked', () => {
  const parked = [-6, 6].map((x, i) => {
    const group = new THREE.Group();
    group.name = 'traffic-sedan';
    group.position.x = x;
    group.userData = { colour: 2, unmerge() {} };
    /* merged where each stands: the same shape but for rounding */
    const part = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1 + i * 1e-7),
      new THREE.MeshStandardMaterial());
    part.name = 'parked-static-0';
    group.add(part);
    scene.add(group);
    RC.carLod.attach(group, () => null);
    return group;
  });
  const frame = () => { RC.carLod.update(); renderer.render(scene, camera); return drawn; };
  frame();
  assert.strictEqual(frame().batches['parked-static-0'], 2);
  delete parked[0].userData.unmerge;       /* hit: on its own from now */
  assert.strictEqual(frame().batches['parked-static-0'], 1);
});

test('a car in the town\'s traffic is drawn once, also when its crew change', () => {
  const town = new THREE.Scene(), eye = new THREE.PerspectiveCamera();
  eye.position.set(0, 3, 20);
  let wheels;
  const screen = { render() {
    wheels = 0;
    town.traverseVisible(o => {
      if (/wheel-front-left/.test(o.name)) wheels += o.isInstancedMesh ? o.count : 1;
    });
  } };
  const seat = new THREE.Group();
  const game = { core: { weak: false, renderer: screen }, camera: { camera: eye },
    player: { state: { mode: 'foot' } }, models: { vehicles: { van() {
      const group = new THREE.Group();
      group.name = 'van';
      group.userData.size = { x: 2, z: 5, height: 2 };
      ['body', 'contact-shadow', 'wheel-front-left', 'wheel-front-right',
        'wheel-back-left', 'wheel-back-right'].forEach(name => {
        const mesh = new THREE.Mesh(shape, new THREE.MeshStandardMaterial());
        mesh.name = name;
        group.add(mesh);
      });
      group.add(seat);
      group.crew = [seat];
      game.carLod.attach(group, () => null);
      return group;
    } } } };
  ['car-lod', 'traffic'].forEach(name => vm.runInNewContext(
    fs.readFileSync(__dirname + `/../js/${name}.js`, 'utf8'), { window: { RC: game }, RC: game, THREE }));
  game.traffic.init(town);
  const frame = () => {
    game.traffic.mirror([{ id: 1, type: 'van', x: 0, z: 0, h: 0 }], 0.016);
    game.carLod.update();
    screen.render(town, eye);
    return wheels;
  };
  frame();                                 /* the shared shaders are built */
  assert.strictEqual(frame(), 1);
  seat.add(new THREE.Object3D());
  frame();
  assert.strictEqual(frame(), 1, 'with somebody in the seat');
});
