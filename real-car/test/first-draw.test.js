/* node --test real-car/test/*.test.js — the town's first drawing is spread
 * over many calls, each thing drawn once, and the scene left as it was. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const scissor = { setScissor() {}, setScissorTest() {} };

test('each thing is drawn once, a few at a time, and then left as it was', () => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/first-draw.js', 'utf8'),
    { window, RC: window.RC, performance });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  scene.add(sun);
  const add = () => { const m = new THREE.Mesh(); scene.add(m); return m; };
  const things = Array.from({ length: 100 }, add);
  const hidden = add();
  hidden.visible = false;
  const drawn = [];
  const renderer = { ...scissor, render() {
    const now = scene.children.filter(o => o.isMesh && o.layers.test(cam.layers));
    assert.ok(sun.layers.test(cam.layers), 'lit as the town is');
    assert.ok(now.length <= 256);
    drawn.push(...now);
  } };
  const step = window.RC.firstDraw.create();
  let calls = 0;
  while (!step(renderer, scene, sun, cam)) calls++;
  assert.ok(calls > 1);
  assert.strictEqual(new Set(drawn).size, 100);
  assert.strictEqual(drawn.length, 100);
  assert.ok(things.every(m => m.frustumCulled && m.layers.mask === 1));
  assert.strictEqual(cam.layers.mask, 1);
  /* what shows later is drawn then, and only that */
  hidden.visible = true;
  while (!step(renderer, scene, sun, cam)) calls++;
  assert.strictEqual(drawn.length, 101);
});

test('a scene that keeps gaining things does not keep the caller waiting', () => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/first-draw.js', 'utf8'),
    { window, RC: window.RC, performance });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  scene.add(new THREE.Mesh());
  const step = window.RC.firstDraw.create();
  const renderer = { ...scissor, render() { scene.add(new THREE.Mesh()); } };
  let calls = 0;
  while (!step(renderer, scene, sun, cam)) assert.ok(++calls < 100, 'still not done');
});

test('shadow stand-ins are drawn once for each number of emergency lamps, over many calls', () => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/first-draw.js', 'utf8'),
    { window, RC: window.RC, performance });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  scene.add(sun, new THREE.Mesh());                 /* the town: not drawn */
  const samples = Array.from({ length: 10 }, () => new THREE.Mesh());
  let count = null;
  const lamps = { count: 2, withCount(n, work) { count = n; work(); count = null; } };
  const drawn = [[], [], []];
  const renderer = { ...scissor, render() {
    assert.ok(sun.layers.test(cam.layers), 'lit as the town is');
    drawn[count].push(...scene.children.filter(o => o.isMesh && o.layers.test(cam.layers)));
  } };
  const step = window.RC.firstDraw.standIns(samples, lamps);
  let calls = 1;
  while (!step(renderer, scene, sun, cam)) {
    calls++;
    assert.strictEqual(scene.children.length, 2, 'nothing left behind between calls');
    sun.shadow.needsUpdate = false;
  }
  assert.ok(calls > 3);
  drawn.forEach(one => assert.deepStrictEqual(one, samples));
  assert.strictEqual(step.drawn(), step.total());
  assert.strictEqual(scene.children.length, 2);
  assert.strictEqual(cam.layers.mask, 1);
  assert.ok(sun.shadow.needsUpdate, 'the next frame draws the town\'s shadows');
});

test('where one render already takes long, more things still go in each, into one pixel', () => {
  const window = { RC: {} };
  let now = 0;
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/first-draw.js', 'utf8'),
    { window, RC: window.RC, performance: { now: () => now } });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  for (let i = 0; i < 300; i++) scene.add(new THREE.Mesh());
  let clipped = false, box = null;
  const renderer = {
    setScissor(...a) { box = a; }, setScissorTest(on) { clipped = on; },
    /* going through the scene costs 40 ms, each thing next to nothing */
    render() {
      assert.ok(clipped && box[2] === 1 && box[3] === 1, 'one pixel');
      now += 40 + scene.children.filter(o => o.layers.test(cam.layers)).length * 0.1;
    }
  };
  const step = window.RC.firstDraw.create();
  let calls = 0;
  while (!step(renderer, scene, sun, cam)) calls++;
  assert.ok(calls < 20, 'not one by one: ' + calls);
  assert.strictEqual(clipped, false, 'and the picture is whole again');
});

/* draws 2000 things on a clock that `cost` moves; how many in each render */
function renders(cost) {
  const window = { RC: {} };
  let now = 0;
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/first-draw.js', 'utf8'),
    { window, RC: window.RC, performance: { now: () => now } });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  for (let i = 0; i < 2000; i++) scene.add(new THREE.Mesh());
  const sizes = [];
  const renderer = { ...scissor, render() {
    sizes.push(scene.children.filter(o => o.layers.test(cam.layers)).length);
    now += cost(sizes[sizes.length - 1], sizes.length);
  } };
  const step = window.RC.firstDraw.create();
  while (!step(renderer, scene, sun, cam));
  return sizes;
}

test('renders that turn slow, however few they draw, do not go down to one by one', () => {
  const sizes = renders((n, call) => call < 4 ? 10 : 55);
  assert.ok(sizes.length < 40, 'renders: ' + sizes.length);
});

test('a graphics card that slows with the number drawn still gets few at a time', () => {
  const sizes = renders(n => 5 + 2 * n);
  assert.ok(Math.max(...sizes) <= 32, 'most in one render: ' + Math.max(...sizes));
});

test('only one triangle of each thing is drawn, and the whole of it again after', () => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/first-draw.js', 'utf8'),
    { window, RC: window.RC, performance });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  const shared = new THREE.BoxGeometry(), part = new THREE.BoxGeometry();
  part.setDrawRange(6, 12);
  scene.add(new THREE.Mesh(shared), new THREE.Mesh(shared), new THREE.Mesh(part));
  const renderer = { ...scissor, render() {
    scene.children.filter(o => o.layers.test(cam.layers)).forEach(o => {
      assert.strictEqual(o.geometry.drawRange.count, 3);
    });
  } };
  const step = window.RC.firstDraw.create();
  while (!step(renderer, scene, sun, cam));
  assert.deepStrictEqual([shared.drawRange.start, shared.drawRange.count], [0, Infinity]);
  assert.deepStrictEqual([part.drawRange.start, part.drawRange.count], [6, 12]);
});
