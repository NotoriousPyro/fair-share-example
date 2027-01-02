/* Real Car — js/workshop-lighting.js: lamplight on the car in the drive-in
 * bay while the workshop is open. The bay itself is lit once per vertex by
 * js/models/town-garage.js and needs no light in the scene; this gives the
 * driven car's paint the treatment the car on the lift gets — its own
 * colour as a soft emissive fill — so dark paint stays readable day and
 * night without washing out, and without a single extra light for the
 * renderer to pay for. Only the paint is filled: wheels, glass, lamps and
 * the cabin fittings carry their own textures and shading, and a flat
 * emissive would flood them. The materials' own emissive is restored when
 * the visit ends; paint changes colour, never emissive, so a respray in
 * the bay still stands.
 *
 * js/garage.js calls update(driven) every frame the workshop is open and
 * close() when it closes. Classic script, self-registers on window.RC. */
window.RC = window.RC || {};
RC.workshopLighting = (function () {
  'use strict';

  var lit = null;        /* { mesh, mats: [{ m, e, i }] } while a car is filled */

  /* 0 by day, 1 at night, blended through the transitions */
  function night() {
    var k = 0, p = RC.daycycle && RC.daycycle.phase;
    if (p) {
      if (p.from === p.to) k = p.name === 'night' ? 1 : 0;
      else k = p.from === 'night' ? 1 - p.blend : p.to === 'night' ? p.blend : 0;
    }
    return k;
  }

  /* dark paint needs the most fill and light paint the least, so a pale
     car never washes out */
  function base(m) {
    var c = m.color, lum = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
    return Math.max(0.3, Math.min(0.7, 0.7 - 0.4 * lum));
  }

  function restore() {
    if (!lit) return;
    lit.mats.forEach(function (s) {
      s.m.emissive.setHex(s.e);
      s.m.emissiveIntensity = s.i;
    });
    lit = null;
  }

  function collect(mesh) {
    var mats = [];
    mesh.traverse(function (o) {
      /* the paint panels only, named as js/garage-paint.js names them */
      if (!o.isMesh || o.isInstancedMesh || !/(^|-)body-paint$/.test(o.name)) return;
      [].concat(o.material).forEach(function (m) {
        if (!m || !m.emissive || m.transparent || m.emissiveMap) return;
        if (m.emissive.getHex() !== 0) return;     /* lamps keep their own light */
        if (mats.some(function (s) { return s.m === m; })) return;
        mats.push({ m: m, e: m.emissive.getHex(), i: m.emissiveIntensity });
        m.emissive.copy(m.color);
      });
    });
    lit = { mesh: mesh, mats: mats };
  }

  /* every frame the workshop is open: the driven car wears the fill, and
     it follows resprays (colour) and the hour (intensity) */
  function update(driven) {
    var mesh = driven && driven.mesh;
    if (!mesh) { restore(); return; }
    if (!lit || lit.mesh !== mesh) { restore(); collect(mesh); }
    if (!lit) return;
    var k = 0.8 + 0.5 * night();
    lit.mats.forEach(function (s) {
      s.m.emissive.copy(s.m.color);
      s.m.emissiveIntensity = base(s.m) * k;
    });
  }

  return { update: update, close: restore };
})();
