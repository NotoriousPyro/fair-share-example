/* node --test real-car/test/ — reduced graphics keeps a skyline. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('what is too far to draw is stood in for, without flicker, and ruins stay as they are', () => {
  const fallen = new Set(), scene = new THREE.Scene(), world = new THREE.Group();
  world.name = 'world';
  scene.add(world);
  let change;
  const RC = { core: { scene }, buildingDamage: { fallen: o => fallen.has(o) },
    graphicsQuality: { onChange: f => { change = f; } } };
  const context = { window: { RC }, RC, THREE };
  for (const name of ['distant-scenery', 'scenery-quality']) {
    vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
    Object.assign(RC, context.window.RC);
  }
  const thing = (name, x) => {
    const o = new THREE.Group();
    o.name = name;
    o.position.x = x;
    o.userData.size = { x: 10, z: 8, height: 7 };
    o.add(new THREE.Mesh(new THREE.BoxGeometry(10, 7, 8), new THREE.MeshBasicMaterial({ color: 0x804020 })));
    scene.add(o);
    return o;
  };
  const near = thing('house', 100), far = thing('house', 600), ruin = thing('house', 700);
  const tree = thing('tree', 500), bush = thing('garden', 500);
  [near, far, ruin].forEach(o => RC.sceneryQuality.add(o, false));
  [tree, bush].forEach(o => RC.sceneryQuality.add(o, true));
  fallen.add(ruin);
  change({ scenery: 'off' });
  const camera = { position: { x: 0, z: 0 }, zoom: 1 };
  const draw = () => { RC.sceneryQuality.before(camera); const v = [near, far, ruin, tree, bush].map(o => o.visible);
    RC.sceneryQuality.after(); return v; };
  assert.deepStrictEqual(draw(), [true, false, true, false, false]);
  const count = mesh => {
    const m = new THREE.Matrix4();
    let n = 0;
    for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); if (m.elements[0] || m.elements[2]) n++; }
    return n;
  };
  assert.strictEqual(RC.distantScenery.root.parent, world, 'hidden with the town, as in the intro');
  const [walls, roofs, crowns, points] = RC.distantScenery.root.children;
  /* the walls' mesh holds the tree's trunk too */
  assert.deepStrictEqual([count(walls), count(roofs), count(crowns), count(points)], [2, 1, 1, 0]);
  /* just inside the limit it stays a silhouette until well inside */
  const limit = 240 + Math.hypot(10, 8) / 2;
  camera.position.x = 600 - limit + 5;
  assert.strictEqual(draw()[1], false);
  camera.position.x = 600 - limit + 20;
  assert.strictEqual(draw()[1], true);
  camera.position.x = 0;
  draw();
  change({ scenery: 'high' });
  assert.deepStrictEqual([count(walls), count(roofs), count(crowns), count(points)], [0, 0, 0, 0]);
});

test('a house stands as high as its model, not only as its walls', () => {
  const scene = new THREE.Scene();
  const window = { RC: { core: { scene } } };
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/distant-scenery.js`, 'utf8'), { window, RC: window.RC, THREE });
  const home = new THREE.Group();
  home.name = 'home';
  home.userData.size = { x: 11, z: 9, height: 3 };
  const roof = new THREE.Mesh(new THREE.BoxGeometry(11, 6, 9), new THREE.MeshBasicMaterial());
  roof.position.y = 3;
  home.add(roof);
  scene.add(home);
  window.RC.distantScenery.show(window.RC.distantScenery.add(home), true);
  const [walls, roofs] = window.RC.distantScenery.root.children, m = new THREE.Matrix4();
  roofs.getMatrixAt(0, m);
  assert.deepStrictEqual([m.elements[13], m.elements[5]], [3, 3]);
  walls.getMatrixAt(0, m);
  assert.strictEqual(m.elements[5], 3);
});
