/* node --test real-car/test/ — a house's rooms are made as he comes near, a
 * step at a time, let go when far, and kept once it is damaged. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console };
game.window = game;
vm.createContext(game);
for (const name of ['vendor/three.min', 'world/streaming', 'world/building-stream']) {
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
}
const { THREE, RC } = game;
let made = 0, harmed = false;
RC.models = { interiors: { night: { value: 0 } }, distantRooms: {
  *job() {
    yield;
    yield;
    made++;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = 'distant-rooms';
    mesh.userData.show = ground => { mesh.visible = ground; };
    return mesh;
  },
  forget() {}
} };
RC.buildingDamage = { harmed: () => harmed, fallen: () => false };
RC.streaming.reach(100, 140, 0, 3);

function house(x) {
  const building = new THREE.LOD();
  RC.buildingStream.add(building, 'street:' + x, {}, [], new THREE.PlaneGeometry());
  building.position.x = x;
  return building;
}
const camera = new THREE.PerspectiveCamera();
function at(x) {
  camera.position.set(x, 0, 0);
  RC.streaming.update(camera);
}
const rooms = b => b.children.filter(o => o.name === 'distant-rooms');
const panes = b => b.getObjectByName('pane-stand-in').visible;

test('rooms come on approach, go far behind, and stay on a damaged house', () => {
  const near = house(0), far = house(2000);
  at(0);
  assert.strictEqual(made, 1, 'only the house near him');
  assert.ok(rooms(near).length === 1 && !panes(near));
  assert.ok(rooms(far).length === 0 && panes(far), 'plain panes on the other');
  near.userData.rooms(false);
  assert.strictEqual(rooms(near)[0].visible, false);
  at(2000);
  assert.ok(rooms(near).length === 0 && panes(near), 'let go');
  assert.strictEqual(rooms(far).length, 1);
  harmed = true;
  at(0);
  assert.strictEqual(rooms(far).length, 1, 'a damaged house keeps its rooms');
  harmed = false;
});

test('a collapse has the rooms put on a step at a time, and only once', () => {
  const b = house(5000);
  const job = RC.buildingStream.steps(b);
  assert.ok(!job.next().done && rooms(b).length === 0, 'not all at once');
  while (!job.next().done);
  assert.ok(RC.buildingStream.steps(b).next().done);
  assert.ok(rooms(b).length === 1 && !panes(b));
  at(5000);
  assert.strictEqual(rooms(b).length, 1);
});

test('the camera may finish the rooms first', () => {
  const b = house(8000), before = made;
  const job = RC.buildingStream.steps(b);
  job.next();
  at(8000);
  assert.ok(job.next().done);
  assert.strictEqual(rooms(b).length, 1);
  assert.strictEqual(made, before + 1, 'the other work is dropped');
});

test('rooms of a repaired house are let go again', () => {
  const b = house(11000);
  harmed = true;
  for (const step of RC.buildingStream.steps(b)) ;
  harmed = false;
  at(11000);
  at(0);
  assert.strictEqual(rooms(b).length, 0);
});

test('walls are jointed anew when detail takes their place, and a blow puts it on first', () => {
  const remade = [];
  RC.models.fracturedWall = { restore: b => remade.push(b) };
  const shop = house(14000), home = house(17000);
  let worn = false;
  RC.buildingStream.defer(shop, { reshapes: true, build: function* () { yield; return 'front'; },
    attach() { worn = true; }, detach() { worn = false; }, dispose() {} });
  RC.buildingStream.finish(shop);
  assert.ok(worn);
  assert.deepStrictEqual(remade, [shop]);
  RC.buildingStream.finish(home);
  assert.strictEqual(rooms(home).length, 0, 'rooms behind the walls wait their turn');
  delete RC.models.fracturedWall;
});
