/* node --test real-car/test/ — a bending support keeps its movement: through
 * another blow, and into the fall. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = {};
game.window = game;
vm.createContext(game);
for (const name of ['vendor/three.min', 'models/support-motion', 'models/roof-debris']) {
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
}
const { THREE, RC } = game;
const motion = RC.models.supportMotion;
const near = (a, b, slack, what) => assert.ok(Math.abs(a - b) <= slack, what + ': ' + a + ' for ' + b);

function bent(to) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  return { geo, from: new Float32Array(3), to: new Float32Array(to), delays: new Float32Array(1) };
}

test('another blow adds to the movement without a stop or a jump', () => {
  const rec = bent([0, -1, 0]), y = () => rec.geo.attributes.position.array[1];
  motion.shape(rec, 0.5);
  const was = y(), speed = motion.rate(rec)[1];
  motion.carry(rec);
  rec.from.set(rec.geo.attributes.position.array);
  rec.to.set([0, -2, 0]);
  motion.shape(rec, 0);
  near(y(), was, 1e-6, 'no jump');
  motion.shape(rec, 0.001);
  near((y() - was) / 0.001, speed, 0.02, 'no pause');
  motion.shape(rec, 1);
  near(y(), -2, 1e-6, 'comes to the new bend');
  assert.strictEqual(motion.rate(rec)[1], 0, 'rest is rest');
});

test('the points of a tilting span give its turn about the right pivot', () => {
  const points = [], rates = [], w = new THREE.Vector3(0.1, 0, -0.4);
  for (const x of [2, 4]) for (const y of [3, 3.4]) for (const z of [-1, 1]) {
    points.push(x, y, z);
    rates.push(...new THREE.Vector3().crossVectors(w, new THREE.Vector3(x, y, z)).toArray());
  }
  const got = motion.fit(points, rates);
  assert.ok(got.w.distanceTo(w) < 1e-6, got.w.toArray().join());
  assert.ok(got.v.distanceTo(new THREE.Vector3().crossVectors(w, got.at)) < 1e-6);
});

test('a slab leaves its hinge as fast as it was turning on it', () => {
  for (const side of [1, -1]) {                /* and mirrored */
    const g = new THREE.Group();
    g.position.set(2 * side, 3, 0);
    const slab = RC.roofDebris.piece(g, 0, 0.5);
    slab.hinge = new THREE.Vector3(0, 3, 0);
    slab.hingeAxis = new THREE.Vector3(0, 0, -side);
    slab.preTip = 0.1;
    slab.spin0 = 0.4;
    slab.drift = new THREE.Vector3();          /* as a collapse sets it */
    const angle = t => { RC.roofDebris.step(slab, t); return -Math.atan2(g.position.y - 3, side * g.position.x); };
    near(angle(0.001) / 0.001, 0.4, 0.02, 'goes on turning while it hangs');
    const out = motion.release(RC.roofDebris.step, slab);
    assert.ok(out.w.dot(slab.hingeAxis) >= 0.38, 'spin ' + out.w.dot(slab.hingeAxis));
    assert.ok(out.v.y < -0.7, 'falling away from the hinge: ' + out.v.y);
  }
});

test('a slab with no hinge is still shoved away from the blow and turns over', () => {
  const g = new THREE.Group();
  g.position.set(0, 6, 0);
  const slab = RC.roofDebris.piece(g, 0, 0.5);
  slab.drift = new THREE.Vector3(1, 0, 0);
  const out = motion.release(RC.roofDebris.step, slab);
  assert.ok(out.v.x > 0.8, 'pushed: ' + out.v.x);
  assert.ok(out.w.length() > 0.2, 'tumbles: ' + out.w.length());
});
