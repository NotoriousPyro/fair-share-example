'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* a world point whose projection the test controls: cameraSpaceZ is what
   applyMatrix4 leaves in z (negative in front of the eye), ndc what
   project() hands back */
function point(cameraSpaceZ, ndc) {
  return { clone() {
    return { z: 0,
      applyMatrix4() { this.z = cameraSpaceZ; return this; },
      project() { return ndc; } };
  } };
}

function harness() {
  const added = [], removed = [], appended = [], rings = [];
  let ringAt = null;
  function el() {
    const classes = new Set();
    return { id: '', className: '', style: {}, children: [],
      appendChild(c) { this.children.push(c); },
      classList: { add(c) { classes.add(c); }, remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); } } };
  }
  const RC = { core: { scene: { add(o) { added.push(o); }, remove(o) { removed.push(o); } } } };
  const context = { window: { RC, innerWidth: 1280, innerHeight: 720 }, RC,
    document: { createElement: el, body: { appendChild(e) { appended.push(e); } } },
    THREE: { Mesh: function () { const r = { position: { copy(v) { ringAt = v; } },
      quaternion: { copy() {} }, material: {}, renderOrder: 0 }; rings.push(r); return r; },
      RingGeometry: function () {}, MeshBasicMaterial: function () { return {}; } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/tank-sights.js'), 'utf8'), context);
  const camera = { matrixWorldInverse: {}, quaternion: {}, updateMatrixWorld() {} };
  return { sights: context.window.RC.tankSights, added, removed, appended, rings, camera,
    ringAt: () => ringAt,
    byId: (id) => appended.find((e) => e.id === id) };
}

test('the centre sight is fixed at the screen centre and the impact ring rides the shell path', () => {
  const h = harness();
  h.sights.show(true);
  assert.strictEqual(h.added.length, 1, 'the ring joins the scene');
  const centre = h.byId('tank-centre');
  assert.ok(centre, 'the centre sight is built');
  assert.strictEqual(centre.children.length, 5, 'four ticks and a dot');
  assert.ok(h.byId('tank-cue'), 'the edge cue is built');

  const to = point(-50, { x: 0.2, y: 0.1, z: 0.5 });
  h.sights.update(0.05, { aboard: true, camera: h.camera, from: point(-50, {}), to });
  assert.strictEqual(h.ringAt(), to, 'the ring stands where the shell would burst');
  assert.ok(!h.byId('tank-cue').classList.contains('on'), 'no edge cue while it is on-screen');
});

test('off-screen and behind, an edge cue points the way to the impact', () => {
  const h = harness();
  h.sights.show(true);
  const cue = h.byId('tank-cue');

  /* off to the right: the cue sits at the right edge, pointing right */
  h.sights.update(0.05, { aboard: true, camera: h.camera, from: point(-50, {}),
    to: point(-50, { x: 2.4, y: 0.2, z: 0.5 }) });
  assert.ok(cue.classList.contains('on'));
  assert.strictEqual(cue.style.left, '97%');
  assert.ok(/rotate\(-?\d/.test(cue.style.transform), 'turned toward the point');

  /* behind the eye: still cued, never treated as on-screen */
  h.sights.update(0.05, { aboard: true, camera: h.camera, from: point(10, {}),
    to: point(10, { x: -0.5, y: 0.3, z: 1.2 }) });
  assert.ok(cue.classList.contains('on'), 'behind the camera is off-screen');

  /* back on-screen: the cue goes away */
  h.sights.update(0.05, { aboard: true, camera: h.camera, from: point(-50, {}),
    to: point(-50, { x: 0, y: 0, z: 0.5 }) });
  assert.ok(!cue.classList.contains('on'));

  /* off the tank: the ring leaves and the cue is put away */
  h.sights.show(false);
  assert.strictEqual(h.removed.length, 1);
  assert.ok(!cue.classList.contains('on'));
});

test('the centre sight leads a fine move and settles back to the middle', () => {
  const h = harness();
  h.sights.show(true);
  const centre = h.byId('tank-centre');
  const x = () => parseFloat((centre.style.transform.match(/translate\(([-\d.]+)px/) || [0, '0'])[1]);

  h.sights.nudge(10, 0);
  h.sights.update(0.05, null);
  const led = x();
  assert.ok(led > 0 && led <= 5, 'leads the move by a few pixels, got ' + led);

  /* a huge move is capped, so the sight stays near the middle */
  h.sights.nudge(1000, 0);
  h.sights.update(0.05, null);
  assert.ok(x() <= 18, 'capped, got ' + x());

  /* it settles back once the hand rests */
  for (let i = 0; i < 60; i++) h.sights.update(0.05, null);
  assert.strictEqual(x(), 0, 'settled back to the middle');

  /* hidden, it is put away and answers no move */
  h.sights.show(false);
  assert.strictEqual(centre.style.transform, '', 'cleared when hidden');
  h.sights.nudge(10, 0);
  h.sights.update(0.05, null);
  assert.strictEqual(centre.style.transform, '', 'hidden, it answers no move');
});
