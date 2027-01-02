/* Real Car — js/models/airfield-fittings.js: the glass and the stairs of the
 * airfield buildings as parts of the shared system — each pane and each
 * flight with a stable id, the actual level it stands at and the supports
 * that hold it, so a blow breaks the section it strikes and what loses its
 * support comes down.
 *
 * Wraps the factories of js/models/airport.js (load AFTER js/models/
 * airport-rooms.js, whose turn makes the shell the building): every terminal
 * and control tower built carries its panes on userData.airfieldPanes (plain
 * data, JSON-safe, so it survives cloning, streaming and LAN), and its
 * flights are read from the premises plan js/shop-access.js sets, the same
 * plan js/homes.js walks.
 *
 * RC.models.airfieldFittings
 *   .panes(shell)       the live pane records: { id, level, floor, supports,
 *                       shape, curved, mesh, gone }
 *   .struck(body, win)  the pane a blow landed on (win as building-damage.js
 *                       describes windows) marked gone, its section cut out
 *                       of the visible glass, which keeps its material
 *   .clear(body)        every pane of body (all, when body is null) as built
 *   .owns(body)         whether the body is the control tower, whose flights
 *   .bears(f, wall, z0, z1, y)  the shaft wall still carries that stretch —
 *                       read by js/building-damage.js floorsGiveWay, which
 *                       drops the landings and flights that lose it
 *
 * The tower's cab is one curved sheet; its eight sections sit between the
 * mullions js/models/airport.js stands, and a section comes out by angle, so
 * the glazing that survives stays transparent and the cabin stays in sight.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.airfieldFittings = (function () {
  'use strict';

  var CAB_R = 3.2, CAB_H = 2, CAB_Y = 10.25, SECTIONS = 8;  /* as airport.js draws the cab */
  var live = new WeakMap();      /* shell -> { panes, byId, base } */
  var shells = [];               /* every shell registered, for clear() */

  /* the frame record in the shell's frame: airport-rooms.js turns the model
     a quarter inside its shell, and a model point (x, z) sits at (z, -x) */
  function turned(record, size) {
    if (!record || !record.outline || !size) return record;
    var xs = record.outline.map(function (p) { return p[0]; });
    var zs = record.outline.map(function (p) { return p[1]; });
    var wide = Math.max.apply(null, xs) - Math.min.apply(null, xs);
    var deep = Math.max.apply(null, zs) - Math.min.apply(null, zs);
    /* already the shell's frame: the extents agree with the size */
    if (Math.abs(wide - size.x) < 0.01 && Math.abs(deep - size.z) < 0.01) return record;
    var out = JSON.parse(JSON.stringify(record));
    out.outline = record.outline.map(function (p) { return [p[1], -p[0]]; });
    if (record.columns) {
      out.columns = { x: record.columns.z.slice(),
        z: record.columns.x.map(function (v) { return -v; }).sort(function (a, b) { return a - b; }) };
    }
    return out;
  }

  function levelOf(floors, bottom) {
    var level = 0;
    floors.forEach(function (y, k) { if (y <= bottom + 0.01) level = k; });
    return { level: level, floor: floors[level] };
  }

  /* the two column lines either side of u: a pane whose normal is along x
     stands in a wall that runs along z, between two z lines, and the other
     way round */
  function supports(columns, normalX, u) {
    var lines = (normalX ? columns.z : columns.x) || [];
    var at = normalX ? 'z' : 'x';
    var below = null, above = null;
    lines.forEach(function (v) {
      if (v <= u + 0.01 && (below === null || v > below)) below = v;
      if (v >= u - 0.01 && (above === null || v < above)) above = v;
    });
    return [below === null ? null : at + '=' + below, above === null ? null : at + '=' + above]
      .filter(function (s) { return s; });
  }

  /* matrices of a mesh up to the level object, as building-damage.js reads
     its panes */
  function upTo(mesh, level) {
    var to = new THREE.Matrix4();
    for (var o = mesh; o !== level; o = o.parent) { o.updateMatrix(); to.premultiply(o.matrix); }
    return to;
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
        supports: supports(frame.columns || {}, normalX, normalX ? mid.z : mid.x),
        shape: [box.min.x, box.max.x, box.min.y, box.max.y, box.min.z, box.max.z],
        mesh: mesh, root: level, gone: false });
    }
  }

  /* the cab: one curved sheet, read as the sections between its mullions.
     The model stands turned a quarter in its shell, so its mullion at angle
     a sits at a - PI/2 in the shell's frame and the sections start there. */
  function cabPanes(shell, level, mesh, frame, into) {
    var at = levelOf(frame.floors, CAB_Y - CAB_H / 2);
    var step = Math.PI * 2 / SECTIONS, start = -Math.PI / 2;
    for (var k = 0; k < SECTIONS; k++) {
      var a0 = start + k * step, a1 = a0 + step, mid = (a0 + a1) / 2;
      var nx = Math.cos(mid), nz = Math.sin(mid);
      var xs = [0, CAB_R * Math.cos(a0), CAB_R * Math.cos(a1), CAB_R * nx];
      var zs = [0, CAB_R * Math.sin(a0), CAB_R * Math.sin(a1), CAB_R * nz];
      into.push({ id: shell.name + '/cab' + k, kind: 'pane', curved: true,
        x: nx * CAB_R, y: CAB_Y, z: nz * CAB_R, nx: nx, nz: nz,
        w: 2 * CAB_R * Math.sin(step / 2), h: CAB_H, level: at.level, floor: at.floor,
        supports: ['mullion' + k, 'mullion' + ((k + 1) % SECTIONS), 'cab-floor'],
        shape: [Math.min.apply(null, xs), Math.max.apply(null, xs),
          CAB_Y - CAB_H / 2, CAB_Y + CAB_H / 2,
          Math.min.apply(null, zs), Math.max.apply(null, zs)],
        mesh: mesh, root: level, a0: a0, a1: a1, gone: false });
    }
  }

  function isCab(mesh) {
    var p = mesh.geometry && mesh.geometry.parameters;
    return !!(p && p.radiusTop === CAB_R && p.radiusBottom === CAB_R && p.height === CAB_H &&
      mesh.material && mesh.material.transparent);
  }

  function register(shell) {
    var frame = RC.models.airfieldStructure && RC.models.airfieldStructure.frame(shell.name);
    if (!frame || !shell.levels || !shell.levels[0]) return null;
    /* the record turns with the model inside the shell, so the damage bays
       and the panes agree with the walls that are actually there */
    shell.userData.structure = turned(shell.userData.structure, shell.userData.size);
    frame = turned(frame, shell.userData.size);
    var level = shell.levels[0].object, panes = [], byId = {};
    level.traverse(function (mesh) {
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      if (mesh.name === 'window-glass') flatPanes(shell, level, mesh, frame, panes);
      else if (isCab(mesh)) cabPanes(shell, level, mesh, frame, panes);
    });
    panes.forEach(function (p) { byId[p.id] = p; });
    /* plain data on the shell; the mesh references stay in this module */
    shell.userData.airfieldPanes = panes.map(function (p) {
      return { id: p.id, kind: p.kind, curved: p.curved, x: p.x, y: p.y, z: p.z,
        nx: p.nx, nz: p.nz, w: p.w, h: p.h, level: p.level, floor: p.floor,
        supports: p.supports, shape: p.shape };
    });
    var rec = { panes: panes, byId: byId, base: new Map() };
    panes.forEach(function (p) { rec.base.set(p.mesh, p.mesh.geometry); });
    live.set(shell, rec);
    if (shells.indexOf(shell) < 0) shells.push(shell);
    return rec;
  }

  /* cut the pane's triangles out of the mesh's current geometry, tested in
     the shell's frame; the mesh and its material stay, so the glazing that
     survives keeps its transparency and the cabin stays in sight */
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
    ['position', 'normal', 'uv'].forEach(function (name) {
      var attr = geo.attributes[name];
      if (!attr) return;
      var size = attr.itemSize, values = [];
      keep.forEach(function (i) {
        var n = index ? index.getX(i) : i;
        for (var k = 0; k < size; k++) values.push(attr.array[n * size + k]);
      });
      out.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    });
    mesh.geometry = out;
  }

  /* the pane a blow landed on, by the window building-damage.js describes */
  function struck(body, win) {
    var rec = live.get(body);
    if (!rec) return false;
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

  function clear(body) {
    shells.forEach(function (shell) {
      if (body && shell !== body) return;
      var rec = live.get(shell);
      if (!rec) return;
      rec.panes.forEach(function (p) {
        p.gone = false;
        var base = rec.base.get(p.mesh);
        if (base && p.mesh.geometry !== base) {
          p.mesh.geometry.dispose();
          p.mesh.geometry = base;
        }
      });
    });
    if (!body) shells.length = 0;
  }

  /* the tower's flights hang on the shaft wall: whether the wall near
     x=wall still carries the stretch z0..z1 at height y, by the wall
     segments building-damage.js has cut (f.walls, one a side and storey).
     The flights stand on the floor groups' own wall line, inside the shaft,
     so the nearest segment of the shaft answers for it. */
  function bears(f, wall, z0, z1, y) {
    var floor = f.body.userData.floorY || 0;
    var band = Math.max(0, Math.floor((y - floor) / (f.storey || 3)));
    var mid = (z0 + z1) / 2, best = null, bestD = Infinity;
    (f.walls || []).forEach(function (w) {
      if (w.side !== 'x0' && w.side !== 'x1') return;    /* walls along z at a constant x */
      if (w.level !== band) return;
      if (mid < Math.min(w.az, w.bz) - 0.01 || mid > Math.max(w.az, w.bz) + 0.01) return;
      var d = Math.abs(w.ax - wall);
      if (d < bestD) { bestD = d; best = w; }
    });
    /* no shaft wall near the stretch: nothing has given way there */
    if (!best || bestD > 1.6) return true;
    return !best.broken;
  }

  function owns(body) { return !!body && body.name === 'control-tower'; }

  /* wrap the factories: every shell built carries its panes */
  var airport = RC.models.airport;
  ['terminal', 'controlTower'].forEach(function (name) {
    if (!airport || typeof airport[name] !== 'function') return;
    var make = airport[name];
    airport[name] = function () {
      var shell = make.apply(this, arguments);
      if (shell) register(shell);
      return shell;
    };
  });

  /* the cab's sections as the windows building-damage.js reads for the
     tower, in the shell's frame between the mullions */
  var landmark = RC.models.landmarkDamage;
  if (landmark && typeof landmark.windows === 'function') {
    var windows = landmark.windows;
    landmark.windows = function (name) {
      if (name !== 'control-tower') return windows.apply(this, arguments);
      var out = [], step = Math.PI * 2 / SECTIONS, start = -Math.PI / 2;
      for (var k = 0; k < SECTIONS; k++) {
        var mid = start + (k + 0.5) * step, nx = Math.cos(mid), nz = Math.sin(mid);
        out.push({ x: nx * CAB_R, y: CAB_Y, z: nz * CAB_R, nx: nx, nz: nz,
          w: 2 * CAB_R * Math.sin(step / 2), h: CAB_H, clear: true });
      }
      return out;
    };
  }

  return { panes: function (shell) { var r = live.get(shell); return r ? r.panes : []; },
    struck: struck, clear: clear, owns: owns, bears: bears, register: register,
    CAB: { r: CAB_R, h: CAB_H, y: CAB_Y, sections: SECTIONS } };
})();
