/* node --test real-car/test/ — burning cars and houses share one allowance of
 * detail: each further one costs less, the nearest danger stays clear. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function town() {
  const pen = new Proxy({}, { get: (t, k) => k in t ? t[k] :
    () => ({ addColorStop() {} }), set: (t, k, v) => { t[k] = v; return true; } });
  const game = vm.createContext({ document: { createElement: () => ({ getContext: () => pen }) },
    console: { log() {}, warn() {} }, requestAnimationFrame() {} });
  game.window = game;
  loadScript.run(read('js/vendor/three.min.js'), game);
  const scene = new game.THREE.Scene(), camera = new game.THREE.PerspectiveCamera();
  game.RC = { core: { scene }, camera: { camera } };
  ['js/smoke-budget.js', 'js/car-firefx.js', 'js/models/fire.js'].forEach(f => loadScript.run(read(f), game));
  const RC = game.RC;
  RC.fire.init({ scene, camera });
  const step = () => { RC.carFirefx.update(0.1); RC.fire.update(0.1); };
  const burn = x => { const h = RC.carFirefx.ignite({ x, y: 0, z: -10 }, { size: 2 }); scene.add(h.group); return h; };
  const drawn = (group, name) => group.children.filter(m => m.visible && (!name || m.name === name)).length;
  const all = () => { let n = 0; scene.traverse(o => { if (o.isMesh && o.visible) n++; }); return n; };
  return { RC, scene, camera, step, burn, drawn, all };
}

test('each further burning car costs less, and the nearest keeps its whole warning', () => {
  const t = town(), near = t.burn(0);
  t.step();
  const alone = t.drawn(near.group);
  const others = [8, 16, 24, 32, 40].map(t.burn);
  t.step();
  assert.strictEqual(t.drawn(near.group), alone);
  const cost = others.map(h => t.drawn(h.group));
  assert.ok(cost.every((n, i) => !i || n <= cost[i - 1]) && cost[4] < alone / 2, alone + ' ' + cost);
  assert.ok(t.drawn(others[4].group, 'car-fire-smoke') >= 3, 'the last still shows');
  assert.ok(t.all() < alone * 3.5, 'six fires: ' + t.all() + ' of ' + alone);
});

test('columns in one spot are one column of smoke, and what is gone gives its share back', () => {
  const t = town(), a = t.burn(0), b = t.burn(1);
  t.step();
  assert.ok(t.drawn(b.group, 'car-fire-smoke') <= 4 && t.drawn(b.group, 'car-fire-flame') > 20);
  const apart = t.burn(30);
  t.step();
  const shared = t.drawn(apart.group);
  t.RC.carFirefx.remove(a);
  t.RC.carFirefx.remove(b);
  t.step();
  assert.ok(t.drawn(apart.group) > shared);
  t.RC.carFirefx.clear();
  assert.strictEqual(t.RC.smokeBudget.columns(), 0);
});

test('houses share it with cars, and fire too far off to see is not drawn', () => {
  const t = town();
  t.RC.fire.ignite(0, -12, 6);
  t.step();
  const alone = t.all();
  t.RC.fire.ignite(20, -30, 6);
  t.RC.fire.ignite(0, -900, 6);
  t.step();
  assert.ok(t.all() > alone && t.all() < alone * 1.8, t.all() + ' of ' + alone);
  t.RC.fire.clear();
  assert.strictEqual(t.RC.smokeBudget.columns(), 0);
});
