/* node --test real-car/test/interiors-art.test.js — the shared art texture
 * reaches every material that asked for it before the maps were painted:
 * a streamed room can cache material('art') while maps.art does not exist
 * yet, and a canvas uploads halfway through its painting. When the
 * incremental painting completes, the cached materials must receive the
 * finished textures and the canvases must be flagged for re-upload. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

/* a 2d context that absorbs every draw, as the page's canvas bakers do */
const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
  apply: () => ink, set: () => true });

function boot() {
  const window = { RC: {} };
  vm.createContext(Object.assign(window, { window, console, performance: { now: () => 0 },
    document: { getElementById: () => null, body: ink,
      createElement: () => ({ getContext: () => ink, style: {}, appendChild() {}, width: 0, height: 0 }) } }));
  for (const name of ['vendor/three.min', 'models/buildings', 'models/interiors']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), window);
  }
  return window;
}

function run(job) {
  let step;
  do { step = job.next(); } while (!step.done);
  return step.value;
}

test('art asked for before the maps are painted reaches the cached material when they complete', () => {
  const window = boot();
  const RC = window.RC, THREE = window.THREE, interiors = RC.models.interiors;
  /* a streamed room asks for the art material before any approach has
     painted the maps: the cache holds a material with no map yet */
  const early = interiors.finishRoom(new THREE.BoxGeometry(), 'art');
  assert.ok(!early.material.map, 'cached before the art map exists');
  /* the first approach paints every map, incrementally, and assembles */
  run(interiors.prepare(interiors.kinds[0]));
  assert.ok(early.material.map, 'the cached material receives the finished art map');
  assert.strictEqual(early.material.map.image.width, 1024, 'the real art canvas, not a placeholder');
  assert.ok(early.material.map.version > 0, 'the finished canvas is flagged for re-upload');
  /* one shared material per map: a later asker gets the same, now complete */
  const late = interiors.finishRoom(new THREE.BoxGeometry(), 'art');
  assert.strictEqual(late.material, early.material, 'one shared material per map');
  assert.strictEqual(late.material.map, early.material.map);
  /* the other maps reach their materials too */
  const plaster = interiors.finishRoom(new THREE.BoxGeometry(), 'plaster');
  assert.ok(plaster.material.map, 'plaster has its map');
});

test('a room sketched before the first approach does not keep blank art', () => {
  const window = boot();
  const RC = window.RC, THREE = window.THREE, interiors = RC.models.interiors;
  const kind = interiors.kinds[0];
  /* distant rooms are sketched at stream time, before any prepare */
  interiors.sketch(kind, new interiors.Shop());
  const early = interiors.finishRoom(new THREE.BoxGeometry(), 'art');
  assert.ok(!early.material.map, 'the sketch cached the art material with no map');
  run(interiors.prepare(kind));
  assert.ok(early.material.map, 'the completed painting reaches the sketched room\'s material');
  assert.ok(early.material.map.version > 0, 'and is re-uploaded');
});
