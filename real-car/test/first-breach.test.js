/* node --test — the first hole of a blasted house: one cut in the wall that
 * faces the blast, at once, of the meshes there alone. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load() {
  const context = { THREE };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/models/first-breach.js'), 'utf8'), context);
  return context.RC.models.firstBreach;
}

const wall = (z, o = {}) => ({ level: 0, broken: true, ax: -4, az: z, bx: 4, bz: z, ...o });

test('the nearest broken ground wall is opened, through the meshes there only', () => {
  const cut = [], commits = [];
  const body = new THREE.Group();
  const at = z => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 0.2));
    mesh.position.set(0, 1.5, z);
    body.add(mesh);
    return mesh;
  };
  const front = at(5), back = at(-5);
  const breach = load().create({
    carve: function* (geo) { cut.push(geo); return { keep: 'kept' }; },
    ragged: gap => [[gap.x0, gap.x1, 0, 2, gap.z0, gap.z1]],
    meshes: () => [front, back],
    commit: (f, boxes, torn) => commits.push({ boxes, torn })
  });
  const f = { body };
  const work = breach.plan(f, { a: { w: wall(-5), t: 0.5, d: 9 }, b: { w: wall(5), t: 0.5, d: 2 } });
  while (!work.next().done);
  assert.deepStrictEqual(cut, [front.geometry]);
  assert.strictEqual(commits.length, 1);
  assert.strictEqual(commits[0].torn[0].mesh, front);
  assert.strictEqual(commits[0].torn[0].geo, 'kept');
});

test('no hole where no ground wall has given way', () => {
  const breach = load().create({});
  assert.strictEqual(breach.plan({}, { a: { w: wall(5, { broken: false }), t: 0, d: 1 },
    b: { w: wall(5, { level: 1 }), t: 0, d: 1 } }), null);
});
