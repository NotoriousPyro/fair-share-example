/* Real Car — js/models/pane-fittings.js: the shared machinery of the
 * buildings whose glass and stairs are fittings rather than members of the
 * frame — the airfield's (js/models/airfield-fittings.js) and the civic
 * buildings' (js/models/civic-fittings.js). One registry of every shell
 * built, and one way of reading its glazing as panes, cutting a struck
 * section out of the visible glass, putting it back, and answering whether
 * a wall still carries a flight.
 *
 * Classic script; defines window.RC.models.paneFittings. Load it BEFORE the
 * fittings modules that use it. Needs no other RC file: the modules pass it
 * their frame record and their pane collector.
 *
 * RC.models.paneFittings
 *   .register(shell, frame, key, fields, collect)  every pane of the shell
 *                       as a live record and as plain data on userData[key]
 *                       (JSON-safe, so it survives cloning, streaming, LAN);
 *                       collect(level, into) gathers the pane records
 *   .panes(shell)       the live pane records: { id, level, floor, supports,
 *                       shape, mesh, root, gone }
 *   .struck(shell, win, share)  the pane a blow landed on (win as
 *                       building-damage.js describes windows, share the part
 *                       of its glass the blow took) marked gone when glass
 *                       broke, its section cut out of the visible glass
 *   .clear(body)        every pane of body (all, when body is null) as built
 *   .bears(f, wall, z0, z1, y)  the wall still carries that stretch — read
 *                       by js/building-damage.js floorsGiveWay
 *   .flatPanes, .supports, .levelOf, .upTo, .carve  the pieces the modules
 *                       collect and cut their panes with
 *
 * A struck pane comes out by the box it owns (a curved pane by angle about
 * its axis), so the glazing that survives keeps its material and every
 * attribute it was drawn with — the colour included: glass is drawn with
 * vertexColors, and a carved pane without its colour attribute turns black.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.paneFittings = (function () {
  'use strict';

  var live = new WeakMap();      /* shell -> { panes, byId, base } */
  var shells = [];               /* every shell registered, for clear() */

  function levelOf(floors, bottom) {
    var level = 0;
    floors.forEach(function (y, k) { if (y <= bottom + 0.01) level = k; });
    return { level: level, floor: floors[level] };
  }

  /* matrices of a mesh up to the level object, as building-damage.js reads
     its panes */
  function upTo(mesh, level) {
    var to = new THREE.Matrix4();
    for (var o = mesh; o !== level; o = o.parent) { o.updateMatrix(); to.premultiply(o.matrix); }
    return to;
  }

  /* the lines either side of u that hold the pane: the frame's column
     lines where it has them, the outline's corner lines where it has not */
  function supports(frame, normalX, u) {
    var along = normalX ? 'z' : 'x';
    var lines = frame.columns ? (normalX ? frame.columns.z : frame.columns.x) : null;
    if (!lines && frame.outline) {
      lines = frame.outline.map(function (p) { return p[normalX ? 1 : 0]; });
    }
    lines = (lines || []).slice().sort(function (a, b) { return a - b; });
    var below = null, above = null;
    lines.forEach(function (v) {
      if (v <= u + 0.01 && (below === null || v > below)) below = v;
      if (v >= u - 0.01 && (above === null || v < above)) above = v;
    });
    return [below === null ? null : along + '=' + below, above === null ? null : along + '=' + above]
      .filter(function (s) { return s; });
  }

  /* one flat pane a six corners of a quad, in the shell's frame */
  function flatPanes(shell, level, mesh, frame, into) {
    var geo = mesh.geometry, index = geo.index;
    var total = index ? index.count : geo.attributes.position.count;
    var to = upTo(mesh, level);
    function corner(i) {
      var n = index ? index.getX(i) : i;
      return new THREE.Vector3().fromBufferAttribute(geo.attributes.position, n).applyMatrix4(to);
    }
    var n = into.length;
    for (var i = 0; i + 5 < total; i += 6) {
      var six = [0, 1, 2, 3, 4, 5].map(function (k) { return corner(i + k); });
      var out = six[1].clone().sub(six[0]).cross(six[2].clone().sub(six[0])).normalize();
      if (Math.abs(out.y) > 0.5) continue;      /* a pane stands upright */
      var box = new THREE.Box3().setFromPoints(six);
      var mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
      var normalX = Math.abs(out.x) > 0.5;
      var at = levelOf(frame.floors, box.min.y);
      into.push({ id: shell.name + '/pane' + (n++), kind: 'pane', curved: false,
        x: mid.x, y: mid.y, z: mid.z, nx: Math.round(out.x), nz: Math.round(out.z),
        w: normalX ? size.z : size.x, h: size.y, level: at.level, floor: at.floor,
        supports: supports(frame, normalX, normalX ? mid.z : mid.x),
        shape: [box.min.x, box.max.x, box.min.y, box.max.y, box.min.z, box.max.z],
        mesh: mesh, root: level, gone: false });
    }
  }

  /* cut the pane's triangles out of the mesh's current geometry, tested in
     the shell's frame; the mesh and its material stay, so the glazing that
     survives keeps its transparency */
  function carve(p) {
    var mesh = p.mesh, geo = mesh.geometry, index = geo.index;
    var pos = geo.attributes.position;
    var total = index ? index.count : pos.count;
    var to = upTo(mesh, p.root);
    function centre(i) {
      var n = index ? index.getX(i) : i;
      return new THREE.Vector3().fromBufferAttribute(pos, n).applyMatrix4(to);
    }
    var keep = [];
    for (var i = 0; i + 2 < total; i += 3) {
      var c = centre(i).add(centre(i + 1)).add(centre(i + 2)).multiplyScalar(1 / 3);
      var gone;
      if (p.curved) {
        /* by angle about the cab's axis, and strictly between its floor and
           roof: the caps stay, so the cab keeps its floor */
        var a = Math.atan2(c.z, c.x);
        while (a < p.a0) a += Math.PI * 2;
        gone = a >= p.a0 && a < p.a1 && c.y > p.shape[2] + 0.001 && c.y < p.shape[3] - 0.001;
      } else {
        gone = c.x > p.shape[0] - 0.01 && c.x < p.shape[1] + 0.01 &&
          c.y > p.shape[2] - 0.01 && c.y < p.shape[3] + 0.01 &&
          c.z > p.shape[4] - 0.01 && c.z < p.shape[5] + 0.01;
      }
      if (!gone) keep.push(i, i + 1, i + 2);
    }
    if (keep.length === total) return;
    var out = new THREE.BufferGeometry();
    /* every attribute the glass was drawn with, the colour included: its
       material reads vertexColors, and without the attribute the surviving
       panes turn black */
    Object.keys(geo.attributes).forEach(function (name) {
      var attr = geo.attributes[name];
      var size = attr.itemSize, values = [];
      keep.forEach(function (i) {
        var n = index ? index.getX(i) : i;
        for (var k = 0; k < size; k++) values.push(attr.array[n * size + k]);
      });
      out.setAttribute(name, new THREE.BufferAttribute(
        new attr.array.constructor(values), size, attr.normalized));
    });
    mesh.geometry = out;
  }

  /* every pane of a shell as it was built: live records here, plain data on
     the shell; collect(level, into) gathers the records, fields names what
     of each goes onto the shell */
  function register(shell, frame, key, fields, collect) {
    if (!frame || !shell.levels || !shell.levels[0]) return null;
    var level = shell.levels[0].object, panes = [], byId = {};
    collect(level, panes);
    panes.forEach(function (p) { byId[p.id] = p; });
    shell.userData[key] = panes.map(function (p) {
      var out = {};
      fields.forEach(function (name) { out[name] = p[name]; });
      return out;
    });
    var rec = { panes: panes, byId: byId, base: new Map() };
    panes.forEach(function (p) { rec.base.set(p.mesh, p.mesh.geometry); });
    live.set(shell, rec);
    if (shells.indexOf(shell) < 0) shells.push(shell);
    return rec;
  }

  function panes(shell) {
    var rec = live.get(shell);
    return rec ? rec.panes : [];
  }

  /* the pane a blow landed on, by the window building-damage.js describes;
     a blow that only cracked the glass (share 0) leaves the pane whole */
  function struck(shell, win, share) {
    var rec = live.get(shell);
    if (!rec || !(share > 0)) return false;
    var hit = null;
    rec.panes.forEach(function (p) {
      if (p.gone || hit) return;
      if (p.nx * win.nx + p.nz * win.nz < 0.7) return;
      if (Math.abs(p.y - win.y) > Math.max(p.h, win.h) / 2) return;
      var along = Math.abs(p.nx) > 0.5 ? Math.abs(p.z - win.z) : Math.abs(p.x - win.x);
      if (along > Math.max(p.w, win.w) / 2 + 0.01) return;
      if (Math.abs((p.x - win.x) * p.nx + (p.z - win.z) * p.nz) > 0.6) return;
      hit = p;
    });
    if (!hit) return false;
    hit.gone = true;
    carve(hit);
    return true;
  }

  /* put a record's panes back as they were built */
  function restore(rec) {
    rec.panes.forEach(function (p) {
      p.gone = false;
      var base = rec.base.get(p.mesh);
      if (base && p.mesh.geometry !== base) {
        p.mesh.geometry.dispose();
        p.mesh.geometry = base;
      }
    });
  }

  function clear(body) {
    if (body) {
      var rec = live.get(body);
      if (rec) restore(rec);
      return;
    }
    shells.forEach(function (shell) {
      var rec = live.get(shell);
      if (rec) restore(rec);
    });
    shells.length = 0;
  }

  /* whether the wall near x=wall still carries the stretch z0..z1 at
     height y, by the wall segments building-damage.js has cut (f.walls,
     one a side and storey). The flights stand on the floor groups' own wall
     line inside the outline, so the nearest segment answers. */
  function bears(f, wall, z0, z1, y) {
    var floor = f.body.userData.floorY || 0;
    var band = Math.max(0, Math.floor((y - floor) / (f.storey || 3)));
    var mid = (z0 + z1) / 2, best = null, bestD = Infinity;
    (f.walls || []).forEach(function (w) {
      if (w.side !== 'x0' && w.side !== 'x1') return;
      if (w.level !== band) return;
      if (mid < Math.min(w.az, w.bz) - 0.01 || mid > Math.max(w.az, w.bz) + 0.01) return;
      var d = Math.abs(w.ax - wall);
      if (d < bestD) { bestD = d; best = w; }
    });
    if (!best || bestD > 1.6) return true;
    return !best.broken;
  }

  return { levelOf: levelOf, upTo: upTo, supports: supports, flatPanes: flatPanes,
    carve: carve, register: register, panes: panes, struck: struck, clear: clear,
    bears: bears };
})();
