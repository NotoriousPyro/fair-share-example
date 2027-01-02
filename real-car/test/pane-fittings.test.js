/* node --test real-car/test/ — the shared fittings machinery,
 * js/models/pane-fittings.js: a struck pane cut out of the visible glass
 * keeps every attribute the glass was drawn with (the colour included, or
 * the surviving panes would turn black), a blow that only cracks leaves the
 * pane whole, and clear puts the glass back. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

/* a shell with one glass mesh of two upright quads side by side, every
 * vertex carrying its own colour, so a carried-over value is recognisable */
function glass() {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/pane-fittings.js', 'utf8'),
    { window: { RC }, RC, THREE });
  const fit = RC.models.paneFittings;
  const pos = [], nor = [], uv = [], col = [];
  let n = 0;
  const quad = x0 => {
    [[x0, 0], [x0 + 1, 0], [x0 + 1, 1], [x0, 0], [x0 + 1, 1], [x0, 1]].forEach(c => {
      pos.push(c[0], c[1], 0); nor.push(0, 0, 1); uv.push(c[0], c[1]);
      col.push(n, n + 1, n + 2);       /* a colour unique to the vertex */
      n += 3;
    });
  };
  quad(0); quad(2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true }));
  mesh.name = 'window-glass';
  const level = new THREE.Group();
  level.add(mesh);
  const shell = new THREE.Group();
  shell.name = 'clinic';
  shell.levels = [{ object: level }];
  shell.userData = {};
  const frame = { floors: [0, 4], columns: { x: [0, 3], z: [0] } };
  fit.register(shell, frame, 'testPanes', ['id', 'x', 'y', 'z'], (level, into) => {
    level.traverse(o => {
      if (o.isMesh && o.name === 'window-glass') fit.flatPanes(shell, level, o, frame, into);
    });
  });
  return { fit, shell, mesh };
}

test('a carved pane keeps every attribute, with the values of what stayed', () => {
  const { fit, shell, mesh } = glass();
  assert.strictEqual(fit.panes(shell).length, 2, 'two panes read off the glass');
  assert.strictEqual(shell.userData.testPanes.length, 2, 'plain data on the shell');
  JSON.parse(JSON.stringify(shell.userData.testPanes));   /* JSON-safe */
  const win = { x: 0.5, y: 0.5, z: 0, nx: 0, nz: 1, w: 1, h: 1 };
  assert.strictEqual(fit.struck(shell, win, 0), false, 'a blow that only cracks leaves the pane');
  assert.strictEqual(mesh.geometry.attributes.position.count, 12, 'cracked glass is not cut out');
  assert.strictEqual(fit.struck(shell, win, 1), true, 'the blow lands on the pane');
  fit.flush();   /* the cut is batched: one pass per glass mesh */
  const g = mesh.geometry;
  assert.strictEqual(g.attributes.position.count, 6, 'one quad of six corners comes out');
  ['position', 'normal', 'uv', 'color'].forEach(name => {
    assert.ok(g.attributes[name], name + ' is still there');
    assert.strictEqual(g.attributes[name].count, 6, name + ': one value a vertex');
  });
  /* the far quad stands, and its vertices kept their own colours and uvs */
  const pos = g.attributes.position, col = g.attributes.color, uv = g.attributes.uv;
  for (let i = 0; i < 6; i++) {
    assert.ok(pos.getX(i) >= 2, 'only the far quad stands');
    const n = col.getX(i);
    assert.ok(n >= 18, 'the far quad keeps its own colours: ' + n);
    assert.strictEqual(col.getY(i), n + 1);
    assert.strictEqual(col.getZ(i), n + 2);
    assert.strictEqual(uv.getX(i), pos.getX(i), 'the uv went with its vertex');
    assert.strictEqual(uv.getY(i), pos.getY(i));
  }
  assert.strictEqual(fit.struck(shell, win, 1), false, 'the same pane does not break twice');
});

test('clear puts the glass back, whole and coloured', () => {
  const { fit, shell, mesh } = glass();
  const win = { x: 0.5, y: 0.5, z: 0, nx: 0, nz: 1, w: 1, h: 1 };
  fit.struck(shell, win, 1);
  fit.clear(shell);
  assert.strictEqual(mesh.geometry.attributes.position.count, 12, 'clear puts the glass back');
  assert.strictEqual(mesh.geometry.attributes.color.count, 12, 'and its colours');
  assert.strictEqual(fit.panes(shell)[0].gone, false);
  /* a new game puts everything back */
  fit.struck(shell, win, 1);
  fit.clear(null);
  assert.strictEqual(mesh.geometry.attributes.position.count, 12, 'still restored after a reset of all');
  /* and again: the shell still stands, so it is still on the list */
  fit.struck(shell, win, 1);
  fit.clear(null);
  assert.strictEqual(mesh.geometry.attributes.position.count, 12, 'restored after a second reset of all');
});

test('a row of struck panes is cut in one flush, each with its own box', () => {
  const { fit, shell, mesh } = glass();
  const near = { x: 0.5, y: 0.5, z: 0, nx: 0, nz: 1, w: 1, h: 1 };
  const far = { x: 2.5, y: 0.5, z: 0, nx: 0, nz: 1, w: 1, h: 1 };
  assert.strictEqual(fit.struck(shell, near, 1), true);
  assert.strictEqual(fit.struck(shell, far, 1), true);
  assert.strictEqual(mesh.geometry.attributes.position.count, 12, 'nothing is cut before the flush');
  fit.flush();
  assert.strictEqual(mesh.geometry.attributes.position.count, 0, 'both panes come out in one pass');
  assert.strictEqual(fit.panes(shell).filter(p => p.gone).length, 2, 'both panes marked gone');
  /* and the glass comes back whole on clear, with the queue empty */
  fit.clear(shell);
  assert.strictEqual(mesh.geometry.attributes.position.count, 12, 'clear restores the whole mesh');
  fit.flush();
  assert.strictEqual(mesh.geometry.attributes.position.count, 12, 'no stale carve after a clear');
});
