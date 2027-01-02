const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

/* The real camera and three.js, in a house that is all air but for the
   room cameraRoom() reports behind and beside him. */
function house(room) {
  const context = { RC: {}, innerWidth: 960, innerHeight: 540, addEventListener() {},
    matchMedia: () => ({ matches: false }), performance: { now: () => 0 },
    document: { addEventListener() {} } };
  const window = context.window = context.self = context;
  vm.createContext(context);
  const run = f => loadScript.run(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), context);
  run('vendor/three.min.js');
  run('data/tuning.js');
  const RC = window.RC;
  RC.core = { onResize() {} };
  RC.armyBunker = { inside: () => false };
  RC.save = { load: () => ({ aimView: 'shoulder' }) };
  RC.player = { state: { mode: 'foot', pos: null }, crouch: () => ({ active: false }),
    hidden: false, hideBody(on) { this.hidden = on; } };
  RC.homes = { active: {}, list: [], depth: () => 0, threshold: () => 0, fromFront: () => 99,
    ceiling: () => null, stairAt: () => room.stairs ? {} : null, stairView: () => null,
    /* he looks along -z: behind him is +z, his right +x */
    cameraRoom: (at, x, z, far) => Math.min(far, z > 0.7 ? room.back : x > 0.7 ? room.right :
      x < -0.7 ? room.left : far) };
  run('camera.js');
  RC.camera.init();
  /* its walls, far off; a room with `open` set has none */
  const THREE = context.THREE;
  RC.homes.active.shell = room.open ? new THREE.Group() : new THREE.Mesh(
    new THREE.BoxGeometry(12, 12, 12), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  if (room.beam) {
    /* a floor's edge ahead of him, just over his head */
    const walls = RC.homes.active.shell;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(4, 0.6, 0.3), walls.material);
    beam.position.set(0, room.beam + 0.3, -3);
    RC.homes.active.shell = new THREE.Group().add(walls, beam);
    RC.homes.active.shell.updateMatrixWorld(true);
  }
  const pos = new context.THREE.Vector3();
  if (room.stairs) RC.homes.inside = null;
  RC.player.state.pos = pos;
  for (let i = 0; i < 60; i++) RC.camera.update(0.05, { pos, heading: 0, speed: 0, aim: true });
  return { near: RC.camera.camera.near, z: RC.camera.camera.position.z,
    y: RC.camera.camera.position.y, hidden: RC.player.hidden };
}

test('with a wall behind him the view stays back and sees through it', () => {
  const t = house({ back: 0.4, right: 1.5, left: 1.7 });
  assert.ok(t.z > 1.3, 'the camera keeps its place');
  assert.ok(t.near > 1, 'the wall is left out');
  assert.ok(!t.hidden);
});

test('beside a side wall it comes in instead, and cuts nothing', () => {
  const t = house({ back: 0.4, right: 0.6, left: 1.7 });
  assert.equal(t.near, 0.1);
  assert.ok(t.z < 0.5);
});

test('where the sight would leave the house, it cuts nothing', () => {
  assert.equal(house({ back: 0.4, right: 1.5, left: 1.7, open: true }).near, 0.1);
});

test('with room behind him nothing is cut', () => {
  assert.equal(house({ back: 5, right: 5, left: 5 }).near, 0.1);
});

test('on the stairs the shoulder view stays, between the walls of the well', () => {
  const t = house({ stairs: true, back: 0.4, right: 0.45, left: 0.45 });
  assert.ok(t.z > 0.9, 'the camera stays behind him');
  assert.ok(t.near > 0.5, 'what stands behind him is left out');
  assert.ok(!t.hidden);
});

test('on the stairs a floor overhead does not hang across the crosshair', () => {
  const stairs = { stairs: true, back: 0.4, right: 0.45, left: 0.45 };
  const high = house(stairs);
  const low = house({ ...stairs, beam: high.y - 0.1 });
  assert.ok(low.y < high.y - 0.15, 'the camera comes down under it');
  assert.ok(low.z > 0.7, 'and stays behind him');
});

test('the cut never reaches his back', () => {
  const { window } = { window: { RC: {} } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/camera.js', 'utf8'),
    { window, RC: window.RC, THREE: { Vector3: function () {}, Ray: function () {}, Matrix4: function () {} } });
  for (const room of [0, 0.2, 0.48, 1]) {
    assert.ok(window.RC.camera.nearCut(1.42, room) <= 1.42 - 0.3 + 1e-9);
  }
});
