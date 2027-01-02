/* node --test — the intro hides the town but not its lights: shaders are
 * built for a number of lights, and the drive must start with the same. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/intro.js'), 'utf8');

const thing = (children = [], isLight = false) => ({ visible: true, isLight, children });

test('a lamp in a hidden group stays lit until and after the intro', () => {
  const lamp = thing([], true), lens = thing(), car = thing([thing([lamp, lens])]), town = thing([thing()]);
  const sun = thing([], true), scene = { children: [sun, car, town] };
  const element = () => ({ style: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {},
    appendChild() {} });
  const RC = { core: { scene } };
  const window = { RC, addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(source, { window, RC, document: { createElement: element, body: element() },
    THREE: { PerspectiveCamera: function () {} }, setTimeout, clearTimeout });

  RC.intro.start();
  const lit = o => o.visible && (o === lamp || o.children.some(lit));
  assert.ok(lit(car), 'the lamp is still in view');
  assert.ok(sun.visible);
  assert.deepStrictEqual([lens.visible, town.visible], [false, false]);

  RC.intro.stop();
  assert.deepStrictEqual([lens.visible, town.visible, car.visible], [true, true, true]);
});

test('card 1 is made ready a mesh at a call, and it is the one shown', () => {
  const mesh = () => ({ material: { map: {} }, visible: true, children: [] });
  function Group() {
    const group = { visible: true, children: [], add(o) { this.children.push(o); },
      traverse(visit) { visit(this); this.children.forEach(visit); } };
    return group;
  }
  const textures = [], compiled = [];
  const scene = { children: [], add(o) { this.children.push(o); } };
  const camera = { position: { set() {} }, lookAt() {} };
  const RC = { core: { scene, renderer: { initTexture: t => textures.push(t),
    compile: part => part.traverse(o => compiled.push(o)) } }, camera: { camera } };
  const pen = { createLinearGradient: () => ({ addColorStop() {} }), fillRect() {} };
  const element = () => ({ style: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {},
    appendChild() {}, getContext: () => pen });
  const window = { RC, addEventListener() {}, removeEventListener() {} };
  const anything = function () { return { position: { set() {}, y: 0 }, rotation: {}, material: null }; };
  const card = { camera: { pos: {}, target: {} }, props: [] };
  RC.data = { introScenes: [card] };
  const ground = mesh();
  vm.runInNewContext(source, { window, RC, document: { createElement: element, body: element() },
    THREE: { Group, Mesh: function () { return Object.assign(anything(), ground); }, Color: anything,
      MeshStandardMaterial: anything, CanvasTexture: anything, MeshBasicMaterial: anything, PlaneGeometry: anything,
      SphereGeometry: anything, PerspectiveCamera: function () { return camera; } },
    setTimeout, clearTimeout });

  let calls = 1;
  while (!RC.intro.prepare()) calls++;
  assert.strictEqual(compiled.length, 2, 'sky and ground');
  assert.strictEqual(calls, 3, 'one call to build, one a mesh');
  assert.strictEqual(textures.length, 2);
  assert.strictEqual(scene.children.length, 0, 'nothing retained in the town');
  RC.intro.start();
  assert.ok(scene.children[0].children.includes(compiled[0]), 'the card made ready');
  RC.intro.stop();
});
