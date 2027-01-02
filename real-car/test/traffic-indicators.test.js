/* node --test — traffic cars signal the side they turn to. */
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
  for (const file of ['js/vendor/three.min.js', 'js/models/traffic-indicators.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  context.RC.models.roadCars = { SIZE: 1024, ART: { tailSedan: [0, 0, 256, 96] } };
  return context;
}

/* a car with one lamp picture across its tail, 2 m wide */
function car(THREE) {
  const g = new THREE.PlaneGeometry(1, 1).toNonIndexed(), other = g.clone();
  const lamps = new THREE.BufferGeometry(), pos = [], nor = [], uv = [];
  [[g, -1], [other, 1]].forEach(([plane, side]) => {
    for (let i = 0; i < 6; i++) {
      const u = plane.attributes.uv.getX(i), v = plane.attributes.uv.getY(i);
      /* the picture's right end is the outer one on both sides */
      pos.push(side * (0.5 + u * 0.5), v, 2); nor.push(0, 0, 1);
      uv.push(u * 256 / 1024, 1 - (1 - v) * 96 / 1024);
    }
  });
  lamps.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  lamps.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  lamps.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Group(), tail = new THREE.Mesh(lamps);
  tail.name = 'taillight';
  mesh.add(tail);
  return { mesh, speed: 5, turn: null };
}

const lit = v => v.mesh.children.filter(l => l.visible && /^indicator/.test(l.name)).map(l => l.name);
/* a corner heading north, out to the side x */
const corner = x => ({ inX: 0, inZ: -1, outX: x, outZ: 0 });

test('the side of the turn flashes, and stops when the car is straight again', () => {
  const { RC, THREE } = load(), signals = RC.models.trafficIndicators, v = car(THREE);
  const at = now => { signals.update(v, now); signals.sweep(); return lit(v).join(); };
  v.turn = corner(-1);
  assert.strictEqual(at(10), 'indicator-left');
  assert.strictEqual(at(10.5), '', 'dark half of the flash');
  assert.strictEqual(at(10.7), 'indicator-left');
  v.turn = corner(1);
  assert.strictEqual(at(11), 'indicator-right');
  v.turn = null;
  assert.strictEqual(at(11.1), '');
  v.turn = { p0x: 0, p0z: 0, p1x: 0, p1z: -5, p2x: -1, p2z: -10 };
  assert.strictEqual(at(12), '', 'a slight bend is not signalled');
  /* asked for before the corner, and over with it */
  v.turn = null;
  signals.intend(v, 'right');
  assert.strictEqual(at(13), 'indicator-right');
  v.turn = corner(1);
  at(14);
  v.turn = null;
  assert.strictEqual(at(15), '');
});

test('a lamp is the amber part only, on its own side, and dark once the car is gone', () => {
  const { RC, THREE } = load(), signals = RC.models.trafficIndicators, v = car(THREE);
  v.turn = corner(-1);
  signals.update(v, 0);
  signals.sweep();
  const left = v.mesh.children.find(l => l.name === 'indicator-left');
  left.geometry.computeBoundingBox();
  const box = left.geometry.boundingBox;
  assert.ok(box.max.x < -0.5 && box.min.x > -1, 'on the left, part of the lamp: ' + box.min.x + ' ' + box.max.x);
  assert.ok(Math.abs(box.max.x - box.min.x - 0.5 * 66 / 256) < 1e-3);
  assert.strictEqual(lit(v).join(), 'indicator-left');
  signals.sweep();                 /* a frame without it: taken over, or wrecked */
  assert.strictEqual(lit(v).join(), '');
});
