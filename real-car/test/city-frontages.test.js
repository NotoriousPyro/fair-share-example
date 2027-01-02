'use strict';
/* The business blocks: what the town reads of them, and where they stand. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load(names) {
  const window = { RC: {} };
  vm.createContext(Object.assign(window, { window, console }));
  for (const name of names) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), window);
  }
  return window;
}

const FRONTAGES = ['vendor/three.min', 'models/buildings', 'models/house-stairs',
  'models/shop-upper-floors', 'models/city-frontages'];

test('each block is a shop to the town, with a wall the size its plot has', () => {
  const w = load(FRONTAGES);
  const { buildings } = w.RC.models;
  const lots = load(['data/placements', 'data/pois', 'data/missions', 'world/city-lots']).RC.cityLots;
  const built = lots.parcels.filter(p => p.kind === 'frontage');
  assert.ok(built.length > 10);
  for (let variant = 0; variant < 4; variant++) {
    const b = buildings.frontage(variant, 1, 2);
    assert.strictEqual(b.name, 'shop');
    assert.strictEqual(b.levels.length, 3);
    assert.deepStrictEqual([b.userData.size.x, b.userData.size.z], [...buildings.frontage.size(variant)]);
    const glass = b.levels[0].object.getObjectByName('window-glass');
    assert.strictEqual(glass.geometry.attributes.position.count % 6, 0);
    assert.ok(glass.material.side !== w.THREE.DoubleSide || glass.material.forceSinglePass,
      'glass seen from both sides is one draw, not two');
    const plot = built.find(p => p.footprint.x1 * 2 === b.userData.size.x);
    assert.ok(plot, 'a plot of this size');
    assert.strictEqual(plot.footprint.z1 * 2, b.userData.size.z);
  }
});

test('the shops and some windows upstairs are lit after dark, and only then', () => {
  const w = load(FRONTAGES);
  const block = w.RC.models.buildings.frontage(0, 1, 2);
  for (const level of block.levels) {
    const lit = level.object.getObjectByName('night-windows');
    assert.ok(lit && lit.geometry.attributes.position.count > 0);
    assert.ok(lit.material.emissive.getHex() > 0);
    const shader = { uniforms: {}, vertexShader: '',
      fragmentShader: '#include <color_fragment>\n#include <emissivemap_fragment>' };
    lit.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /totalEmissiveRadiance \*= nightMix/);
    w.RC.models.buildings.setNight(1);
    assert.strictEqual(shader.uniforms.nightMix.value, 1);
    w.RC.models.buildings.setNight(0);
    assert.strictEqual(shader.uniforms.nightMix.value, 0);
  }
});

test('a distant shop wears its front only; the rest comes on approach and stays once hit', () => {
  const w = load([...FRONTAGES, 'world/streaming', 'world/building-stream']);
  const { THREE, RC } = w;
  RC.streaming.reach(100, 140, 0, 50);
  const shop = RC.models.buildings.frontage(0, 1, 2);
  const [full, mid, far] = shop.levels.map(l => l.object);
  const size = g => {
    let n = 0;
    g.traverse(o => { if (o.isMesh) n += o.geometry.attributes.position.count; });
    return n;
  };
  const hinge = full.getObjectByName('front-door');
  const stand = new THREE.Group();
  full.add(stand);                              /* the room seen from the street */
  const front = size(far);
  assert.strictEqual(size(full), front);
  assert.ok(full.getObjectByName('window-glass'), 'its windows show from far off');

  const camera = new THREE.PerspectiveCamera();
  function at(x) {
    camera.position.set(x, 0, 0);
    for (let i = 0; i < 4; i++) RC.streaming.update(camera);
  }
  at(0);
  const whole = size(full);
  assert.ok(whole > front, 'the near parts came: ' + whole + ' of ' + front);
  assert.strictEqual(full.getObjectByName('front-door'), hinge, 'the door he holds is the same');
  assert.ok(hinge.children.length > 0);
  assert.strictEqual(stand.parent, full);
  at(1000);
  assert.strictEqual(size(full), front, 'let go far behind');
  assert.strictEqual(stand.parent, full);

  RC.buildingDamage = { harmed: b => b === shop, fallen: () => false };
  for (const step of RC.buildingStream.steps(shop)) ;  /* it falls, before he ever came back */
  assert.strictEqual(size(full), whole);
  at(0);
  at(1000);
  assert.strictEqual(size(full), whole, 'a struck shop keeps what was struck');
  assert.ok(size(mid) > front);
});

test('sign faces are shared town-wide, and freeing a look spares them', () => {
  const window = { RC: {} };
  const ink = { fillRect() {}, fillText() {} };
  vm.createContext(Object.assign(window, { window, console,
    document: { createElement: () => ({ getContext: () => ink, style: {} }) } }));
  for (const name of [...FRONTAGES, 'world/shop-plan', 'world/streaming', 'world/building-stream']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), window);
  }
  const { THREE, RC } = window;
  RC.streaming.reach(100, 140, 0, 50);
  const camera = new THREE.PerspectiveCamera();
  function at(x) {
    camera.position.set(x, 0, 0);
    for (let i = 0; i < 6; i++) RC.streaming.update(camera);
  }
  const signed = g => {
    const found = [];
    g.traverse(o => { if (o.isMesh && o.material && !Array.isArray(o.material) && o.material.map) found.push(o); });
    return found;
  };
  /* two frontages of one trade, a street apart */
  const a = RC.models.buildings.frontage(0, 1, 2);
  const b = RC.models.buildings.frontage(0, 1, 2);
  b.position.set(300, 0, 0);
  at(0);
  const signsA = signed(a.levels[0].object);
  assert.strictEqual(signsA.length, 1, 'a corner shop wears its two sign faces as one call');
  const signMat = signsA[0].material;
  const glassMat = a.levels[0].object.getObjectByName('window-glass').material;
  let signFreed = 0, mapFreed = 0, glassFreed = 0;
  const signDispose = signMat.dispose, mapDispose = signMat.map.dispose, glassDispose = glassMat.dispose;
  signMat.dispose = function () { signFreed++; return signDispose.apply(this, arguments); };
  signMat.map.dispose = function () { mapFreed++; return mapDispose.apply(this, arguments); };
  glassMat.dispose = function () { glassFreed++; return glassDispose.apply(this, arguments); };
  at(300);
  const signsB = signed(b.levels[0].object);
  assert.strictEqual(signsB.length, 1);
  assert.strictEqual(signsB[0].material, signMat, 'one trade wears one sign material');
  assert.strictEqual(signFreed, 0, 'freeing a look spares the shared sign');
  assert.strictEqual(mapFreed, 0, 'and its lettering');
  assert.strictEqual(glassFreed, 1, 'what is the look\'s own is freed');
});
