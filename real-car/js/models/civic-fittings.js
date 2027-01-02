/* Real Car — js/models/civic-fittings.js: the glass and the stairs of the
 * civic buildings — hospital, clinic, station — as parts of the shared
 * system: each pane and each flight with a stable id, the actual level it
 * stands at and the supports that hold it, so a blow breaks the section it
 * strikes and what loses its support comes down.
 *
 * Wraps the factories of js/models/buildings.js (load AFTER
 * js/models/clinic-rooms.js, js/models/station-rooms.js and
 * js/models/hospital-rooms.js, whose turns make the shell the building).
 * Every building built carries its panes on userData.civicPanes (plain
 * data, JSON-safe, so it survives cloning, streaming and LAN); the clinic
 * and the station read their flights from the premises plan
 * js/models/clinic-rooms.js lays out, the same plan js/homes.js walks, and
 * the hospital's own flights and landings (js/hospital-floors.js) are
 * registered on the damage frame for whoever asks.
 *
 * RC.models.civicFittings
 *   .panes(shell)       the live pane records: { id, level, floor, supports,
 *                       shape, mesh, gone }
 *   .struck(body, win, share)  the pane a blow landed on (win as
 *                       building-damage.js describes windows, share the part
 *                       of its glass the blow took) marked gone when glass
 *                       broke, its section cut out of the visible glass,
 *                       which keeps its material
 *   .clear(body)        every pane of body (all, when body is null) as built
 *   .owns(body)         whether the body is one of the three
 *   .bears(f, wall, z0, z1, y)  the wall still carries that stretch — read
 *                       by js/building-damage.js floorsGiveWay for the
 *                       clinic and the station
 *   .giveWay(f)         the hospital's own evaluator: landings and flights
 *                       that lost their storey, their slab or their landing
 *   .surfaceGone(body, x, z, s)  whether the walkable surface at (x, z, s)
 *                       in the hospital's frame has fallen — read by
 *                       js/hospital-floors.js surfaces()
 *
 * The glazing of the three is flat pane quads (js/models/civic-detail.js
 * emits them named 'window-glass'); a struck pane comes out by the box it
 * owns, so the glazing that survives keeps its transparency.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.civicFittings = (function () {
  'use strict';

  var NAMES = { hospital: 1, clinic: 1, station: 1 };
  /* the hospital's stairwell, as js/hospital-floors.js lays it out */
  var H_HIGH = 4, H_FLOORS = 6, H_FRONT = 19.2, H_TOP = 16.4, H_BACK = 12.9, H_END = 11;
  var live = new WeakMap();      /* shell -> { panes, byId, base } */
  var shells = [];               /* every shell registered, for clear() */

  function frameOf(shell) {
    return RC.models.civicStructure && RC.models.civicStructure.frame(shell.name);
  }

  function levelOf(floors, bottom) {
    var level = 0;
    floors.forEach(function (y, k) { if (y <= bottom + 0.01) level = k; });
    return { level: level, floor: floors[level] };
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
      into.push({ id: shell.name + '/pane' + (n++), kind: 'pane',
        x: mid.x, y: mid.y, z: mid.z, nx: Math.round(out.x), nz: Math.round(out.z),
        w: normalX ? size.z : size.x, h: size.y, level: at.level, floor: at.floor,
        supports: supports(frame, normalX, normalX ? mid.z : mid.x),
        shape: [box.min.x, box.max.x, box.min.y, box.max.y, box.min.z, box.max.z],
        mesh: mesh, root: level, gone: false });
    }
  }

  function register(shell) {
    var frame = frameOf(shell);
    if (!frame || !shell.levels || !shell.levels[0]) return null;
    var level = shell.levels[0].object, panes = [], byId = {};
    level.traverse(function (mesh) {
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      if (mesh.name === 'window-glass') flatPanes(shell, level, mesh, frame, panes);
    });
    panes.forEach(function (p) { byId[p.id] = p; });
    shell.userData.civicPanes = panes.map(function (p) {
      return { id: p.id, kind: p.kind, x: p.x, y: p.y, z: p.z, nx: p.nx, nz: p.nz,
        w: p.w, h: p.h, level: p.level, floor: p.floor, supports: p.supports, shape: p.shape };
    });
    var rec = { panes: panes, byId: byId, base: new Map() };
    panes.forEach(function (p) { rec.base.set(p.mesh, p.mesh.geometry); });
    live.set(shell, rec);
    if (shells.indexOf(shell) < 0) shells.push(shell);
    return rec;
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
      var gone = c.x > p.shape[0] - 0.01 && c.x < p.shape[1] + 0.01 &&
        c.y > p.shape[2] - 0.01 && c.y < p.shape[3] + 0.01 &&
        c.z > p.shape[4] - 0.01 && c.z < p.shape[5] + 0.01;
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

  /* the pane a blow landed on, by the window building-damage.js describes;
     a blow that only cracked the glass (share 0) leaves the pane whole */
  function struck(body, win, share) {
    var rec = live.get(body);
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

  function owns(body) { return !!body && !!NAMES[body.name]; }

  /* whether the wall near x=wall still carries the stretch z0..z1 at
     height y, by the wall segments building-damage.js has cut (f.walls,
     one a side and storey). The flights stand on the floor groups' own
     wall line inside the outline, so the nearest segment answers. */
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

  /* ---- the hospital's own flights and landings ---- */

  function hospitalUp(f, k) {
    /* is storey k still standing at the stairwell? the same question
       js/hospital-floors.js asks of storeysAt */
    var damage = RC.buildingDamage;
    if (!damage || !damage.storeysAt || !f.body) return true;
    var b = f.body;
    b.updateWorldMatrix(true, false);
    var at = b.localToWorld(new THREE.Vector3(0, 0, (H_BACK + H_TOP) / 2));
    var top = damage.storeysAt(b, at.x, at.z);
    return top === null || k < top;
  }

  /* does a blow's box take the landing's slab? landing boxes are
     [x0, x1, z0, z1] at height y, blow boxes [x0, x1, y0, y1, z0, z1] */
  function slabHit(s, b) {
    return s.box[0] < b[1] && s.box[1] > b[0] && s.box[2] < b[5] && s.box[3] > b[4] &&
      s.y > b[2] - 0.4 && s.y < b[3] + 0.4;
  }

  /* the hospital's flights and landings on the damage frame: flights
     indexed 2k (left, climbs from floor k) and 2k+1 (right, from the half
     landing), landings as sections floorGone reads */
  function hospitalRecords(f) {
    if (f.civicHospital) return f.civicHospital;
    var flights = [], spans = f.spans || (f.spans = []);
    for (var k = 0; k < H_FLOORS - 1; k++) {
      flights[2 * k] = { id: 'hospital/flightL' + k, level: 2 * k, wall: -3,
        y: k * H_HIGH + H_HIGH / 2, box: [-3, -0.15, H_BACK, H_TOP],
        foot: 'floor' + k, head: 'half' + k, gone: false };
      flights[2 * k + 1] = { id: 'hospital/flightR' + k, level: 2 * k + 1, wall: 3,
        y: (k + 1) * H_HIGH, box: [0.15, 3, H_BACK, H_TOP],
        foot: 'half' + k, head: 'floor' + (k + 1), gone: false };
      spans.push({ id: 'hospital/half' + k, level: k, wall: 0,
        y: k * H_HIGH + H_HIGH / 2, box: [-3, 3, H_END, H_BACK], gone: false, kind: 'half' + k });
      if (k) spans.push({ id: 'hospital/floor' + k, level: k, wall: 0,
        y: k * H_HIGH, box: [-3, 3, H_TOP, H_FRONT + 1], gone: false, kind: 'floor' + k });
    }
    return (f.civicHospital = { flights: flights, spans: spans });
  }

  /* what of the hospital's stairs has lost what held it: a landing whose
     storey came down or whose slab a blow took, and the flights stranded
     on a landing that went */
  function giveWay(f) {
    if (!owns(f.body) || f.body.name !== 'hospital') return;
    var rec = hospitalRecords(f), byKind = {};
    rec.spans.forEach(function (s) { if (s.kind) byKind[s.kind] = s; });
    var boxes = (f.notches || []).concat(f.exposed || []);
    function slabGone(s) {
      if (s.gone) return true;
      if (!hospitalUp(f, s.level)) return (s.gone = true);
      for (var i = 0; i < boxes.length; i++) {
        if (slabHit(s, boxes[i])) return (s.gone = true);
      }
      return false;
    }
    rec.spans.forEach(function (s) { if (s.kind) slabGone(s); });
    for (var pass = 0; pass < 2; pass++) {
      rec.flights.forEach(function (fl) {
        if (!fl || fl.gone) return;
        var foot = byKind[fl.foot], head = byKind[fl.head];
        if (!hospitalUp(f, Math.floor(fl.y / H_HIGH)) ||
            (foot && foot.gone) || (head && head.gone)) fl.gone = true;
      });
    }
    f.flights = rec.flights;
  }

  /* whether the walkable surface at (x, z, s) in the hospital's own frame
     has fallen: the flight or landing it lies on, asked through the public
     accessors building-damage.js gives */
  function surfaceGone(body, x, z, s) {
    if (!body || body.name !== 'hospital') return false;
    if (Math.abs(x) >= 3 || z <= H_END || z >= H_FRONT + 1) return false;
    if (z >= H_TOP) {
      var k = Math.round(s / H_HIGH);
      return !!RC.buildingDamage.floorGone(body, k, x, z);
    }
    if (z < H_BACK) {
      var h = Math.round((s - H_HIGH / 2) / H_HIGH);
      return !!RC.buildingDamage.floorGone(body, h, x, z);
    }
    var left = x < 0;
    var k2 = left ? Math.floor(s / H_HIGH) : Math.floor((s - H_HIGH / 2) / H_HIGH);
    return !!RC.buildingDamage.flightGone(body, left ? 2 * k2 : 2 * k2 + 1);
  }

  /* wrap the factories: every shell built carries its panes */
  var buildings = RC.models.buildings;
  ['hospital', 'clinic', 'station'].forEach(function (name) {
    if (!buildings || typeof buildings[name] !== 'function') return;
    var make = buildings[name];
    buildings[name] = function () {
      var shell = make.apply(this, arguments);
      if (shell) register(shell);
      return shell;
    };
  });

  return { panes: function (shell) { var r = live.get(shell); return r ? r.panes : []; },
    struck: struck, clear: clear, owns: owns, bears: bears, giveWay: giveWay,
    surfaceGone: surfaceGone, register: register };
})();
