/* node --test — broken-off slabs fall, rest on what is under them, and block
 * only where they stand too high to climb. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/vendor/three.min.js', 'js/structural-debris.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  return context;
}

function slab(THREE, w, h, d, x, y, z, tilt) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
  m.position.set(x, y, z);
  m.rotation.z = tilt || 0;
  return m;
}

function lowest(THREE, m) {
  m.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(m).min.y;
}

function fall(debris, bodies, dt) {
  let t = 0;
  for (; bodies.some(b => !b.asleep) && t < 20; t += dt) debris.step(dt);
  return t;
}

test('a tilted slab lies down flat on the ground, also on a slow machine', () => {
  for (const dt of [1 / 60, 0.2]) {
    const { THREE, RC } = load(), m = slab(THREE, 2, 0.15, 1.6, 0, 4, 0, 0.6);
    const b = RC.structuralDebris.body(m);
    assert.ok(fall(RC.structuralDebris, [b], dt) < 8);
    assert.ok(Math.abs(lowest(THREE, m)) < 0.06, 'neither hanging nor sunk: ' + lowest(THREE, m));
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion);
    assert.ok(Math.abs(up.y) > 0.98, 'flat: ' + up.y);
  }
});

test('it comes to rest on a car and on the pieces already down', () => {
  const { THREE, RC } = load(), debris = RC.structuralDebris;
  const car = (x) => Math.abs(x) < 1 ? 1.35 : 0;
  const onCar = slab(THREE, 1.6, 0.2, 1.6, 0, 3, 0);
  const first = debris.body(onCar, { floor: car });
  fall(debris, [first], 1 / 60);
  assert.ok(Math.abs(lowest(THREE, onCar) - 1.35) < 0.1, 'on the car: ' + lowest(THREE, onCar));
  debris.settle(first, 'house');
  const above = slab(THREE, 1.4, 0.2, 1.4, 0, 4, 0);
  fall(debris, [debris.body(above, { floor: car })], 1 / 60);
  assert.ok(lowest(THREE, above) > 1.45, 'on the slab: ' + lowest(THREE, above));
});

test('only what is too high to climb blocks, and a repair takes it away', () => {
  const { THREE, RC } = load(), debris = RC.structuralDebris;
  /* flat on the floor; a wall left standing; a slab leaning from 0 to 1.9 m */
  debris.block('a', [slab(THREE, 2, 0.15, 2, 0, 0.1, 0)], 0);
  assert.strictEqual(debris.blockers('a').length, 0);
  const lean = slab(THREE, 3, 0.15, 1, 10, 0.95, 0, Math.asin(1.9 / 3));
  debris.block('a', [lean], 0);
  const boxes = debris.blockers('a');
  assert.ok(boxes.length && boxes.every(q => q.x0 > 9.1), 'the low end stays open: ' + JSON.stringify(boxes));
  assert.strictEqual(debris.near(11, 0, 0.5).length > 0, true);
  assert.strictEqual(debris.near(5, 0, 0.5).length, 0);
  debris.clear('a');
  assert.strictEqual(debris.near(11, 0, 0.5).length, 0);
});

test('what lay on a floor that has gone holds nothing up any more', () => {
  const { THREE, RC } = load(), debris = RC.structuralDebris;
  const up = slab(THREE, 2, 0.2, 2, 0, 9, 0);
  const first = debris.body(up, { floor: () => 8 });
  fall(debris, [first], 1 / 60);
  debris.settle(first, 'house');
  debris.unsettle('house', (x, y) => y > 4);
  const next = slab(THREE, 1.4, 0.2, 1.4, 0, 12, 0);
  fall(debris, [debris.body(next)], 1 / 60);
  assert.ok(lowest(THREE, next) < 0.1, 'down to the ground: ' + lowest(THREE, next));
});

test('a long fall is not cut short in the air', () => {
  const { THREE, RC } = load(), m = slab(THREE, 2, 0.15, 1.6, 0, 200, 0);
  const b = RC.structuralDebris.body(m);
  for (let t = 0; t < 5.5; t += 1 / 60) RC.structuralDebris.step(1 / 60);
  assert.ok(!b.asleep && m.position.y > 20, 'still falling: ' + m.position.y);
});

function detail(choice) {
  const game = load(), saved = { physicsDetail: choice };
  game.RC.save = { load: () => saved, save() {} };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/physics-detail.js'), 'utf8'), game);
  return game;
}

test('reduced, small fragments fly as one and rest sooner; slabs fall as ever', () => {
  const fallen = {};
  for (const choice of ['full', 'reduced']) {
    const { THREE, RC } = detail(choice), debris = RC.structuralDebris;
    const bits = [0, 1, 2, 3].map(i => slab(THREE, 0.5, 0.2, 0.3, i * 0.4, 5, 0));
    const big = slab(THREE, 3, 0.2, 3, 20, 5, 0, 0.5);
    const bodies = bits.concat(big).map(m => debris.body(m));
    const seconds = fall(debris, bodies, 1 / 60);
    bits.forEach(m => assert.ok(Math.abs(lowest(THREE, m)) < 0.08, choice + ' bit at ' + lowest(THREE, m)));
    fallen[choice] = { seconds, big: String(big.position.toArray()), led: String(bodies.filter(b => b.group).map(b => b.group.length)) };
  }
  assert.strictEqual(fallen.reduced.led, '3', 'one flies for all four');
  assert.strictEqual(fallen.reduced.big, fallen.full.big, 'the slab rests where it always did');
});

test('the choice is kept, and Auto goes by the frames with some delay both ways', () => {
  const { RC } = detail('nonsense'), physics = RC.physicsDetail;
  const frames = (dt, seconds) => { for (let t = 0; t < seconds; t += dt) physics.sample(dt); };
  assert.strictEqual(physics.mode, 'auto');
  assert.strictEqual(physics.reduced(), false);
  frames(1 / 20, 2);
  assert.strictEqual(physics.reduced(), true, 'slow frames');
  frames(1 / 60, 2);
  assert.strictEqual(physics.reduced(), true, 'not back at once');
  frames(1 / 60, 8);
  assert.strictEqual(physics.reduced(), false);
  RC.graphicsQuality = { settings: { mode: 'laptop' } };
  assert.strictEqual(physics.reduced(), true, 'the Laptop profile');
  physics.set('full');
  assert.strictEqual(RC.save.load().physicsDetail, 'full');
  assert.strictEqual(physics.reduced(), false, 'chosen by hand');
});

test('reduced, a grouped fragment neither starts far above the ground it lands on nor sinks in it', () => {
  const { THREE, RC } = detail('reduced'), debris = RC.structuralDebris;
  const high = slab(THREE, 0.5, 0.2, 0.3, 0, 5, 0), low = slab(THREE, 0.5, 0.2, 0.3, 0.4, 4.8, 0);
  const far = slab(THREE, 0.5, 0.2, 0.3, 0.4, 6, 0);
  const bodies = [high, low, far].map(m => debris.body(m));
  assert.strictEqual(bodies[0].group.length, 1, 'only the one level with it follows');
  for (let t = 0; t < 4; t += 1 / 60) {
    debris.step(1 / 60);
    assert.ok(lowest(THREE, low) > -0.08, 'under the ground: ' + lowest(THREE, low));
  }
});

test('a crowd falls in longer steps and still all comes down', () => {
  const steps = count => {
    const { THREE, RC } = load(), debris = RC.structuralDebris;
    let read = 0;
    const slabs = [], bodies = [];
    for (let i = 0; i < count; i++) {
      slabs.push(slab(THREE, 1, 0.2, 1, i * 4, 3, 0));
      bodies.push(debris.body(slabs[i], { floor: () => { if (i === 0) read++; return 0; } }));
    }
    fall(debris, bodies, 1 / 60);
    assert.ok(bodies.every(b => b.asleep));
    assert.ok(slabs.every(m => Math.abs(lowest(THREE, m)) < 0.06), 'all on the ground');
    return read;
  };
  assert.ok(steps(200) < steps(1) / 2, 'the first of many is worked out less often');
});

test('a lying slab asks for the ground under a point once a frame, not every step', () => {
  const { THREE, RC } = load(), debris = RC.structuralDebris;
  let asked = 0;
  debris.body(slab(THREE, 2, 0.15, 1.6, 0, 0.08, 0), { floor: () => (asked++, 0) });
  debris.step(0.2);
  /* 18 points, up to 24 steps in such a frame */
  assert.ok(asked < 18 * 3, 'asked ' + asked + ' times');
});
