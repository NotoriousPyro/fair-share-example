/* The workshop wall seen from the room side, cut to the actual breach.
 * Run: node --test (from real-car/). */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const context = { console, performance };
context.window = context.self = context;
vm.createContext(context);
['js/vendor/three.min.js', 'js/models/breach-lining.js', 'js/models/interior-damage.js'].forEach(function (file) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
});
const { RC, THREE } = context;

/* a triangle-soup clipper for the test: drops the triangles whose centre
   falls inside one of the boxes, which is what a breach takes with it */
function carveStub(geo, matrix, boxes) {
  return (function* () {
    const pos = geo.attributes.position, index = geo.index;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const keep = [];
    for (let i = 0; i < index.count; i += 3) {
      const i0 = index.getX(i), i1 = index.getX(i + 1), i2 = index.getX(i + 2);
      a.fromBufferAttribute(pos, i0).applyMatrix4(matrix);
      b.fromBufferAttribute(pos, i1).applyMatrix4(matrix);
      c.fromBufferAttribute(pos, i2).applyMatrix4(matrix);
      const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
      const inside = boxes.some(function (bx) {
        return x > bx[0] && x < bx[1] && y > bx[2] && y < bx[3] && z > bx[4] && z < bx[5];
      });
      if (!inside) keep.push(i0, i1, i2);
    }
    yield;
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', geo.attributes.position);
    out.setIndex(keep);
    return { keep: out, edges: null };
  })();
}

function rig(marker) {
  const scene = new THREE.Scene();
  const body = new THREE.Group(), near = new THREE.Group();
  body.name = 'town-garage';
  body.userData = { floorY: 0.03 };
  if (marker) body.userData.roomSide = { x0: -9.75, x1: 9.75, z0: -4.75, z1: 4.75, inner: 'garage-in' };
  body.levels = [{ object: near }];
  body.add(near);
  scene.add(body);
  const mat = () => new THREE.MeshBasicMaterial({ color: 0xffffff });
  /* the back wall: the skin the fracture reads, the leaf behind it, the finish */
  const skin = new THREE.Mesh(new THREE.BoxGeometry(19.5, 4, 0.14), mat());
  skin.name = 'garage-brick';
  skin.position.z = -4.93;
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(19.5, 4, 0.11, 20, 4, 1), mat());
  leaf.name = 'garage-inBack';
  leaf.position.z = -4.805;
  const finish = new THREE.Mesh(new THREE.PlaneGeometry(19.5, 4.65, 20, 5), mat());
  finish.name = 'garage-inWall';
  finish.position.set(0, 2.325, -4.745);
  const detail = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.5, 2, 1, 1), mat());
  detail.name = 'garage-inMetal';
  detail.position.set(0, 1, -4.5);
  near.add(skin, leaf, finish, detail);
  scene.updateMatrixWorld(true);
  return { body, near, skin, leaf, finish, detail };
}

function blow(RC) {
  /* one piece of the back wall gone, the way fractured-wall.js records it */
  const face = { i: 2, axis: 0, plane: -5, nx: 0, nz: -1, start: -9.75, sign: 1, length: 19.5 };
  const gone = { detached: true, face, row: 0, col: 4, damage: 1,
    lo: [-1, 0.4, -5], hi: [1, 1.6, -4.86],
    center: new THREE.Vector3(0, 1, -4.93), size: new THREE.Vector3(2, 1.2, 0.14) };
  RC.models.fracturedWall = { pieces: () => new Map([['2/0/4', gone]]) };
}

function stubs(RC) {
  RC.homes = { list: [] };
  RC.buildingDamage = {
    straight: (b, work) => work(), indoors: () => null, timber: () => false,
    unbent: (b, mesh) => mesh.geometry, carve: carveStub
  };
}

test('the workshop wall is cut to the breach from the room side, and clear mends it', function () {
  const { body, skin, leaf, finish, detail } = rig(true);
  stubs(RC);
  blow(RC);
  const was = { skin: skin.geometry, leaf: leaf.geometry, finish: finish.geometry, detail: detail.geometry };
  const counts = { leaf: leaf.geometry.index.count, finish: finish.geometry.index.count, detail: detail.geometry.index.count };

  RC.models.interiorDamage.struck(body);
  for (let i = 0; i < 12; i++) RC.models.interiorDamage.update();

  assert.notStrictEqual(finish.geometry, was.finish, 'the room finish is cut anew');
  assert.ok(finish.geometry.index.count < counts.finish, 'the finish loses the triangles in the breach');
  assert.notStrictEqual(leaf.geometry, was.leaf, 'the backing leaf is cut anew');
  assert.ok(leaf.geometry.index.count < counts.leaf, 'the backing loses its share of the breach');
  assert.notStrictEqual(detail.geometry, was.detail, 'the attached detail is cut anew');
  assert.strictEqual(skin.geometry, was.skin, 'the fracture own skin is never replaced');

  /* a second blow somewhere else widens the cut, and clear puts it all back */
  RC.models.interiorDamage.clear(body);
  assert.strictEqual(finish.geometry, was.finish, 'clear puts the finish back');
  assert.strictEqual(leaf.geometry, was.leaf, 'clear puts the backing back');
  assert.strictEqual(detail.geometry, was.detail, 'clear puts the detail back');
});

test('a shell without the marker and without rooms is left alone', function () {
  const { body, finish } = rig(false);
  stubs(RC);
  blow(RC);
  const was = finish.geometry;
  RC.models.interiorDamage.struck(body);
  for (let i = 0; i < 6; i++) RC.models.interiorDamage.update();
  assert.strictEqual(finish.geometry, was, 'no marker, no rooms: nothing is cut');
  RC.models.interiorDamage.clear();
});
