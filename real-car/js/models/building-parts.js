/* Real Car — js/models/building-parts.js: a building as the walls, windows
 * and doors it is put together from, for whatever breaks it.
 *
 * A generator opts its building in with
 *   userData.construction = { walls: material, windows: material }
 * (windows defaults to the walls') next to the userData.plan it already has
 * (outline, windows [x, z, w, h, sill], front door). Materials: timber,
 * shopfront, masonry.
 *
 * RC.buildingParts.of(shell) -> { floor, faces } or null if it did not opt in
 *   face  { alongX, from, to, plane, out, parts }: one side of the outline,
 *         along x or z from..to at `plane`, outside towards `out`
 *   part  { id, kind: wall|window|door, u0, u1, material, top }: its stretch
 *         of that side; top is the head of an opening
 * .span(face, u)       { from, to, holds }: the stretch about u that one car
 *                      can break, holds in J per metre; null where none can
 * .openings(shell, rect) the boxes [x0, x1, y0, y1, z0, z1] holding what is
 *                      fitted in the windows and doors that rect reaches into */
window.RC = window.RC || {};
RC.buildingParts = (function () {
  'use strict';

  /* J a car must bring for each metre; what is not here stops it */
  var HOLDS = { timber: 35000, shopfront: 20000 };
  var DOOR = { w: 0.96, h: 2.16 };
  var ON = 0.05;                 /* m, an opening lies on its wall's line */
  var IN = 0.3, OUT = 0.4;       /* m about the wall that frames and sills reach */
  var HEAD = 0.15;               /* m of frame over an opening */
  var SILL = 0.02;               /* m above the floor, which stays */

  var made = new WeakMap();

  function sides(outline) {
    return outline.map(function (a, i) {
      var b = outline[(i + 1) % outline.length], alongX = a[1] === b[1];
      var k = alongX ? 0 : 1, sign = Math.sign(b[k] - a[k]);
      return { alongX: alongX, from: Math.min(a[k], b[k]), to: Math.max(a[k], b[k]),
        plane: a[1 - k], out: alongX ? sign : -sign };
    });
  }

  /* the openings that lie on this side, and the wall between them */
  function partsOf(face, i, openings, material) {
    var parts = [], at = face.from;
    function add(kind, u0, u1, of, top) {
      if (u1 - u0 < 0.001) return;
      parts.push({ id: 'f' + i + '/' + parts.length, kind: kind, u0: u0, u1: u1, material: of, top: top });
    }
    openings.filter(function (o) {
      var u = face.alongX ? o.x : o.z, d = face.alongX ? o.z : o.x;
      return Math.abs(d - face.plane) < ON && u > face.from && u < face.to;
    }).map(function (o) {
      var u = face.alongX ? o.x : o.z;
      return { kind: o.kind, u0: u - o.w / 2, u1: u + o.w / 2, material: o.material, top: o.top };
    }).sort(function (a, b) { return a.u0 - b.u0; }).forEach(function (o) {
      add('wall', at, o.u0, material);
      add(o.kind, Math.max(at, o.u0), Math.min(face.to, o.u1), o.material, o.top);
      at = Math.max(at, o.u1);
    });
    add('wall', at, face.to, material);
    return parts;
  }

  function of(shell) {
    var known = made.get(shell);
    if (known) return known;
    var data = shell.userData, build = data.construction, plan = data.plan;
    if (!build || !plan) return null;
    var floor = data.floorY || plan.floorY || 0, door = data.doorSize || DOOR;
    var openings = (plan.windows || []).map(function (w) {
      return { kind: 'window', x: w[0], z: w[1], w: w[2], top: floor + w[4] + w[3],
        material: build.windows || build.walls };
    });
    if (plan.front) {
      openings.push({ kind: 'door', x: plan.front.x, z: plan.front.z, w: door.w, top: floor + door.h,
        material: build.walls });
    }
    known = { floor: floor, faces: sides(plan.outline).map(function (face, i) {
      face.parts = partsOf(face, i, openings, build.walls);
      return face;
    }) };
    made.set(shell, known);
    return known;
  }

  function span(face, u) {
    var found = null;
    face.parts.forEach(function (p) {
      var holds = HOLDS[p.material];
      if (found && found.to === p.u0 && found.holds === holds) found.to = p.u1;
      else if (!found || u > found.to) found = holds ? { from: p.u0, to: p.u1, holds: holds } : null;
    });
    return found && u >= found.from && u <= found.to ? found : null;
  }

  function openings(shell, rect) {
    var body = of(shell), boxes = [];
    if (!body) return boxes;
    body.faces.forEach(function (f) {
      var lo = f.alongX ? rect.z0 : rect.x0, hi = f.alongX ? rect.z1 : rect.x1;
      if (f.plane < lo || f.plane > hi) return;
      var d0 = f.plane - f.out * IN, d1 = f.plane + f.out * OUT;
      var near = Math.min(d0, d1), far = Math.max(d0, d1);
      f.parts.forEach(function (p) {
        if (p.kind === 'wall') return;
        var a = Math.max(p.u0, f.alongX ? rect.x0 : rect.z0);
        var b = Math.min(p.u1, f.alongX ? rect.x1 : rect.z1);
        if (b <= a) return;
        var y0 = body.floor + SILL, y1 = p.top + HEAD;
        boxes.push(f.alongX ? [a, b, y0, y1, near, far] : [near, far, y0, y1, a, b]);
      });
    });
    return boxes;
  }

  return { of: of, span: span, openings: openings };
})();
