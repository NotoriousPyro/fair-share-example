'use strict';
/* The starter car's nose: layered headlamps with real depth in the pockets
 * the body sinks (housing bowl, reflector, emissive lens and projector dome
 * behind a clear cover, seal, distinct indicator), a recessed grille cavity
 * behind merged bars with a rim, a lower intake and the plate mount — with
 * the names the damage rig breaks and the anchors the next redesign starts
 * from. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = { RC: {} };
vm.createContext(Object.assign(window, { window }));
window.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({
  clearRect() {}, fillRect() {}, beginPath() {}, rect() {}, roundRect() {}, fill() {},
  createLinearGradient: () => ({ addColorStop() {} })
}) }) };
for (const name of ['vendor/three.min', 'models/panel-deformation', 'models/starter-body', 'models/starter-detail', 'models/sedan']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), window);
}
const THREE = window.THREE;

function nose() {
  const group = new THREE.Group();
  /* a flat-fronted body for the surface rays to hit */
  const model = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.4),
    new THREE.MeshStandardMaterial());
  model.position.y = 0.725;
  group.add(model);
  const probe = {
    lampL: { x: -0.40, y: 0.62, z: -2.15, nx: -0.25, nz: -0.97 },
    lampR: { x: 0.40, y: 0.62, z: -2.15, nx: 0.25, nz: -0.97 },
    plateY: 0.52, plateFrontZ: -2.18
  };
  const size = { x: 1.8, z: 4.4, height: 1.45 };
  const out = window.RC.models.sedan.buildNose(group, model, probe, size, {});
  return { group, probe, out };
}

test('the lenses are meshes the damage rig can break, and nothing else matches', () => {
  const { group, out } = nose();
  const lampName = /^(head|tail)light([_-]|$)/;
  for (const tag of ['L', 'R']) {
    const lens = group.getObjectByName('headlight_' + tag);
    assert.ok(lens && lens.isMesh, 'headlight_' + tag + ' is a mesh');
    assert.ok(lampName.test(lens.name) && !/pool|spot/.test(lens.name));
    assert.equal(lens.material, out.lensMaterial);
  }
  for (const name of ['lamp-housing_L', 'lamp-reflector_L', 'lamp-indicator_L',
    'grille', 'grille-slat', 'lower-intake', 'plate-mount']) {
    const o = group.getObjectByName(name);
    assert.ok(o, name + ' exists');
    assert.ok(!lampName.test(o.name), name + ' is not taken for a lamp');
  }
  assert.equal(group.children.filter(o => o.name === 'grille-slat').length, 1,
    'the bars are one merged mesh, not a draw per slat');
});

test('the lamps take real depth inside their pockets, and nothing stands proud', () => {
  const { group, probe } = nose();
  const depth = window.RC.models.starterBody.front.lamp.depth;
  for (const [tag, p] of [['L', probe.lampL], ['R', probe.lampR]]) {
    const n = new THREE.Vector3(p.nx, 0, p.nz).normalize();
    const mouth = new THREE.Vector3(p.x, p.y, p.z).addScaledVector(n, depth);
    for (const name of ['headlight_' + tag, 'lamp-housing_' + tag, 'lamp-cover_' + tag,
      'lamp-reflector_' + tag, 'lamp-indicator_' + tag, 'lamp-bezel_' + tag]) {
      const mesh = group.getObjectByName(name);
      assert.ok(mesh, name + ' exists');
      const pos = mesh.geometry.attributes.position;
      let out = -Infinity, back = Infinity;
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        const d = v.fromBufferAttribute(pos, i).sub(mouth).dot(n);
        out = Math.max(out, d); back = Math.min(back, d);
      }
      assert.ok(out <= 0.012, name + ' stands proud of the fascia: ' + out.toFixed(3));
      assert.ok(back >= -depth - 0.006, name + ' sinks through the pocket floor: ' + back.toFixed(3));
      if (name === 'lamp-housing_' + tag) {
        assert.ok(out - back > 0.025, 'the housing is flat as a decal: ' + (out - back).toFixed(3));
      }
    }
  }
});

test('the lens material keeps the emissive contract the light switch drives', () => {
  const { out } = nose();
  const m = out.lensMaterial;
  assert.ok(m.emissive && m.emissiveIntensity > 1, 'lit by day one');
  assert.ok(m.transparent && m.map, 'a shaped lens, not a white box');
  m.emissiveIntensity = 0.05;
  assert.equal(m.emissiveIntensity, 0.05, 'dimmed when the lights go off');
});

test('lamp anchors and the nose contour are supplied for the next redesign', () => {
  const { group, out } = nose();
  const anchors = group.userData.nose;
  assert.equal(anchors, out.anchors);
  assert.equal(anchors.lamps.length, 2);
  assert.ok(anchors.lamps[0].point.isVector3 && anchors.lamps[0].normal.isVector3);
  assert.ok(Math.abs(anchors.lamps[0].normal.z) > 0.9, 'the normal faces out of the nose');
  assert.equal(anchors.contour.length, 14);
  assert.ok(anchors.plate && typeof anchors.plate.z === 'number');
  assert.ok(anchors.grille && typeof anchors.grille.y === 'number');
});

test('a dent takes the lamps and grille with it, and repair puts them back', () => {
  const { group, probe } = nose();
  const parts = ['headlight_L', 'lamp-housing_L', 'lamp-reflector_L', 'grille']
    .map(name => group.getObjectByName(name));
  const deepest = mesh => {
    const pos = mesh.geometry.attributes.position;
    let z = -Infinity;
    for (let i = 0; i < pos.count; i++) z = Math.max(z, pos.getZ(i));
    return z;
  };
  const before = parts.map(deepest);
  window.RC.panelDeformation.hit(group, new THREE.Vector3(probe.lampL.x / 2, 0.62, -2.2),
    new THREE.Vector3(0, 0, 1), 40000);
  parts.forEach((mesh, i) => assert.ok(deepest(mesh) > before[i] + 0.02, mesh.name + ' stayed put'));
  window.RC.panelDeformation.repair(group);
  assert.deepEqual(parts.map(deepest), before);
});

test('the grille stands clear above the front plate and its mount', () => {
  const { group } = nose();
  const box = name => new THREE.Box3().setFromObject(group.getObjectByName(name));
  assert.ok(box('grille').min.y > box('plate-mount').max.y, 'the grille covers the plate');
});

test('draping tests only the shell near a piece, and gives the same shape', () => {
  /* a body of many triangles, once as the named paint shell and once not */
  const pieces = name => {
    const group = new THREE.Group();
    const model = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.4, 30, 30, 4),
      new THREE.MeshStandardMaterial());
    model.name = name;
    model.position.y = 0.725;
    group.add(model);
    let most = 0;
    const cast = THREE.Mesh.prototype.raycast;
    THREE.Mesh.prototype.raycast = function (ray, hits) {
      if (ray.far === 1.2) most = Math.max(most, this.geometry.index.count);
      return cast.call(this, ray, hits);
    };
    /* its own size, so that nothing draped before is reused */
    const size = { x: 1.8, z: 4.4, height: name ? 1.46 : 1.47 };
    try {
      window.RC.models.sedan.buildNose(group, model, { plateY: 0.52, plateFrontZ: -2.18,
        lampL: { x: -0.4, y: 0.62, z: -2.15, nx: -0.25, nz: -0.97 },
        lampR: { x: 0.4, y: 0.62, z: -2.15, nx: 0.25, nz: -0.97 } }, size, {});
    } finally { THREE.Mesh.prototype.raycast = cast; }
    const corners = group.children.filter(o => o !== model)
      .map(o => Array.from(o.geometry.attributes.position.array));
    return { corners, most, whole: model.geometry.index.count };
  };
  const shell = pieces('body-paint'), plain = pieces('');
  assert.deepStrictEqual(shell.corners, plain.corners);
  assert.ok(shell.most < shell.whole / 4, shell.most + ' of ' + shell.whole);
});
