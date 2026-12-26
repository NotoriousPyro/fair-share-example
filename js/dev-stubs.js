/* Toy Trains — development modules.
   Runs the whole game on its own: track logic, a small canvas view of the
   carpet, the piece shapes, the train movement, saved tracks and a simple
   grid editor. Everything attaches to window.TT as classic scripts. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis;
  root.TT = root.TT || {};
  var TT = root.TT;

  /* ---------------------------------------------------------- TT.track */
  TT.track = (function () {
    var DIRS = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
    var OPP = { N: 'S', S: 'N', E: 'W', W: 'E' };
    var ORDER = ['N', 'E', 'S', 'W']; // clockwise seen from above

    function rotDir(dir, rot) {
      var i = ORDER.indexOf(dir);
      if (i < 0) return dir;
      return ORDER[(i + (rot || 0)) % 4];
    }
    function key(x, z) { return x + ',' + z; }
    function create(cols, rows) {
      return { cols: cols, rows: rows, pieces: {}, depot: null, houses: [] };
    }
    function get(track, x, z) { return track.pieces[key(x, z)] || null; }
    function set(track, piece) {
      track.pieces[key(piece.x, piece.z)] = piece;
      return piece;
    }
    function remove(track, x, z) { delete track.pieces[key(x, z)]; }
    function edges(piece) {
      var base;
      if (piece.type === 'straight') base = ['W', 'E'];
      else if (piece.type === 'curve') base = ['N', 'E'];
      else if (piece.type === 'junction') base = ['W', piece.state === 'b' ? 'S' : 'N'];
      else base = [];
      return base.map(function (d) { return rotDir(d, piece.rot); });
    }
    function next(track, x, z, dir) {
      var d = DIRS[dir];
      if (!d) return null;
      var nx = x + d[0], nz = z + d[1];
      var p = get(track, nx, nz);
      if (!p) return null;
      var entry = OPP[dir];
      if (edges(p).indexOf(entry) < 0) return null;
      return { x: nx, z: nz, dir: entry };
    }
    function switchJunction(track, x, z) {
      var p = get(track, x, z);
      if (p && p.type === 'junction') p.state = p.state === 'b' ? 'a' : 'b';
      return p;
    }
    function serialize(track) { return JSON.stringify(track); }
    function deserialize(json) {
      var t = typeof json === 'string' ? JSON.parse(json) : json;
      var track = create(t.cols | 0, t.rows | 0);
      if (t.pieces && typeof t.pieces === 'object') {
        Object.keys(t.pieces).forEach(function (k) {
          var p = t.pieces[k];
          if (p && typeof p.x === 'number' && typeof p.z === 'number' && p.type) {
            track.pieces[key(p.x, p.z)] = {
              x: p.x, z: p.z, type: p.type,
              rot: (p.rot | 0) % 4,
              state: p.state === 'b' ? 'b' : 'a',
              fixed: !!p.fixed
            };
          }
        });
      }
      if (t.depot && typeof t.depot.x === 'number') {
        track.depot = { x: t.depot.x, z: t.depot.z };
        if (t.depot.fixed) track.depot.fixed = true;
      }
      if (Array.isArray(t.houses)) {
        track.houses = t.houses.filter(function (h) {
          return h && typeof h.x === 'number' && typeof h.z === 'number';
        }).map(function (h) {
          var out = { x: h.x, z: h.z, color: h.color || '#e06666', wants: h.wants || 1 };
          if (h.fixed) out.fixed = true;
          return out;
        });
      }
      return track;
    }
    function clone(track) { return deserialize(serialize(track)); }
    return {
      DIRS: DIRS, OPP: OPP, rotDir: rotDir,
      create: create, key: key, get: get, set: set, remove: remove,
      edges: edges, next: next, switchJunction: switchJunction,
      serialize: serialize, deserialize: deserialize, clone: clone
    };
  })();

  /* ---------------------------------------------------------- TT.train */
  TT.train = (function () {
    var CELL = 2; // world units per cell
    var SPEED = [0, 0.9, 1.5, 2.4]; // cells per second, by notch
    var DIRV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
    var OPP = { N: 'S', S: 'N', E: 'W', W: 'E' };
    var ROTY = { E: 0, S: -Math.PI / 2, W: Math.PI, N: Math.PI / 2 };

    function create(track, x, z, dir) {
      // dir is the live edge the train faces; an invalid dir faces the first live edge
      var piece = TT.track.get(track, x, z);
      var live = piece ? TT.track.edges(piece) : [];
      if (live.length && live.indexOf(dir) < 0) dir = live[0];
      var train = { x: x, z: z, dir: dir || 'E', progress: 0.5, speed: 0, wagons: [false, false], trail: [] };
      remember(train);
      return train;
    }
    function remember(train) {
      var p = worldPos(train);
      var trail = train.trail;
      var last = trail[trail.length - 1];
      if (!last || Math.abs(last.x - p.x) + Math.abs(last.z - p.z) > 0.05) {
        trail.push({ x: p.x, z: p.z });
        if (trail.length > 80) trail.shift();
      }
    }
    function setSpeed(train, notch) {
      train.speed = Math.max(0, Math.min(3, notch | 0));
    }
    function update(train, track, dt) {
      var events = [];
      if (train.speed <= 0 || !(dt > 0)) return events;
      train.progress += SPEED[train.speed] * dt;
      var guard = 0;
      while (train.progress >= 1 && guard++ < 64) {
        // dir is the live edge faced; the junction state was read on entry
        var n = TT.track.next(track, train.x, train.z, train.dir);
        if (!n) {
          // the track ends here: halt at the end of the last piece
          train.speed = 0;
          train.progress = 1;
          events.push({ type: 'buffer' });
          break;
        }
        train.progress -= 1;
        train.x = n.x;
        train.z = n.z;
        // at the new cell, face its other live edge (not the one we entered by)
        var entered = OPP[train.dir];
        var nlive = TT.track.edges(TT.track.get(track, n.x, n.z));
        train.dir = nlive.filter(function (e) { return e !== entered; })[0] || entered;
        events.push({ type: 'enter', x: n.x, z: n.z });
      }
      remember(train);
      return events;
    }
    function worldPos(train) {
      var d = DIRV[train.dir] || DIRV.E;
      var off = (train.progress - 0.5) * CELL;
      return {
        x: train.x * CELL + CELL / 2 + d[0] * off,
        z: train.z * CELL + CELL / 2 + d[1] * off,
        angle: ROTY[train.dir] || 0
      };
    }
    function wagonPos(train, i) {
      // walk back along the path the engine has driven, so the cars follow the rails
      var need = (i + 1) * 1.35;
      var trail = train.trail || [];
      var acc = 0;
      for (var k = trail.length - 1; k > 0; k--) {
        var a = trail[k], b = trail[k - 1];
        var dx = b.x - a.x, dz = b.z - a.z;
        var seg = Math.sqrt(dx * dx + dz * dz);
        if (seg > 0.0001 && acc + seg >= need) {
          var t = (need - acc) / seg;
          return { x: a.x + dx * t, z: a.z + dz * t, angle: Math.atan2(-(a.z - b.z), a.x - b.x) };
        }
        acc += seg;
      }
      var p = worldPos(train);
      var d = DIRV[train.dir] || DIRV.E;
      return { x: p.x - d[0] * need, z: p.z - d[1] * need, angle: p.angle };
    }
    function aboard(train) {
      return train.wagons.filter(function (w) { return w; }).length;
    }
    function load(train) {
      var n = 0;
      for (var i = 0; i < train.wagons.length; i++) {
        if (!train.wagons[i]) { train.wagons[i] = true; n++; }
      }
      return n > 0;
    }
    function unload(train) {
      for (var i = train.wagons.length - 1; i >= 0; i--) {
        if (train.wagons[i]) { train.wagons[i] = false; return true; }
      }
      return false;
    }
    return {
      create: create, setSpeed: setSpeed, update: update,
      worldPos: worldPos, wagonPos: wagonPos,
      aboard: aboard, load: load, unload: unload
    };
  })();

  /* ---------------------------------------------------------- TT.store */
  TT.store = (function () {
    var KEY = 'toy-trains-v1';
    var state = { tracks: [], stars: {}, muted: false };
    var canPersist = true;
    var counter = 0;

    function load() {
      var raw = null;
      try {
        raw = root.localStorage.getItem(KEY);
      } catch (e) {
        canPersist = false;
      }
      if (raw) {
        try {
          var data = JSON.parse(raw);
          if (data && typeof data === 'object') {
            state.tracks = Array.isArray(data.tracks) ? data.tracks : [];
            state.stars = data.stars && typeof data.stars === 'object' ? data.stars : {};
            state.muted = !!data.muted;
          }
        } catch (e) { /* unreadable data: start with a clean slate */ }
      }
      return get();
    }
    function persist() {
      if (!canPersist) return;
      try {
        root.localStorage.setItem(KEY, JSON.stringify(state));
      } catch (e) {
        canPersist = false;
      }
    }
    function get() {
      return {
        tracks: tracks(),
        stars: JSON.parse(JSON.stringify(state.stars)),
        muted: !!state.muted
      };
    }
    function saveTrack(name, track) {
      name = String(name == null ? '' : name).trim() || 'My track';
      var existing = null;
      state.tracks.forEach(function (t) { if (t.name === name) existing = t; });
      var entry = {
        id: existing ? existing.id : 'tr' + Date.now().toString(36) + (counter++).toString(36),
        name: name,
        cols: track.cols,
        rows: track.rows,
        updatedAt: new Date().toISOString(),
        data: TT.track.serialize(track)
      };
      if (existing) state.tracks.splice(state.tracks.indexOf(existing), 1, entry);
      else state.tracks.push(entry);
      persist();
      return entry.id;
    }
    function tracks() {
      return state.tracks.map(function (t) {
        return { id: t.id, name: t.name, cols: t.cols, rows: t.rows, updatedAt: t.updatedAt };
      });
    }
    function loadTrack(id) {
      for (var i = 0; i < state.tracks.length; i++) {
        if (state.tracks[i].id === id) {
          try { return TT.track.deserialize(state.tracks[i].data); } catch (e) { return null; }
        }
      }
      return null;
    }
    function deleteTrack(id) {
      state.tracks = state.tracks.filter(function (t) { return t.id !== id; });
      persist();
    }
    function setStars(levelId, n) {
      n = Math.max(0, Math.min(3, n | 0));
      if (n > (state.stars[levelId] || 0)) {
        state.stars[levelId] = n;
        persist();
      }
    }
    function getStars(levelId) { return state.stars[levelId] || 0; }
    function setMuted(b) { state.muted = !!b; persist(); }
    function muted() { return !!state.muted; }
    return {
      load: load, get: get,
      saveTrack: saveTrack, tracks: tracks, loadTrack: loadTrack, deleteTrack: deleteTrack,
      setStars: setStars, getStars: getStars, setMuted: setMuted, muted: muted
    };
  })();

  /* --------------------------------------------------------- TT.engine */
  TT.engine = (function () {
    var K1 = 0.866, K2 = 0.5, K3 = 0.8; // ground projection
    var canvas = null, ctx = null, container = null;
    var scene = null;
    var cam = { x: 0, z: 0, tx: 0, tz: 0, scale: 40, baseScale: 40, scaleTarget: 40, follow: false };
    var grid = { cols: 0, rows: 0 };
    var raf = 0, loopFn = null, lastT = 0;
    var resizeCbs = [];
    var dpr = 1;
    var resizeBound = false;

    function makeVec() {
      return {
        x: 0, y: 0, z: 0,
        set: function (x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
      };
    }
    function Mesh(draw) {
      this.children = [];
      this.position = makeVec();
      this.rotation = { x: 0, y: 0, z: 0 };
      this.visible = true;
      this.name = '';
      this.draw = draw || null;
      this.parent = null;
      this.userData = {};
    }
    Mesh.prototype.add = function (m) {
      if (m.parent) m.parent.remove(m);
      m.parent = this;
      this.children.push(m);
      return m;
    };
    Mesh.prototype.remove = function (m) {
      var i = this.children.indexOf(m);
      if (i >= 0) this.children.splice(i, 1);
      m.parent = null;
    };
    Mesh.prototype.getObjectByName = function (name) {
      if (this.name === name) return this;
      for (var i = 0; i < this.children.length; i++) {
        var f = this.children[i].getObjectByName(name);
        if (f) return f;
      }
      return null;
    };

    function init(cont) {
      container = cont;
      container.innerHTML = '';
      canvas = document.createElement('canvas');
      canvas.style.display = 'block';
      canvas.style.position = 'absolute';
      canvas.style.left = '0';
      canvas.style.top = '0';
      container.appendChild(canvas);
      ctx = canvas.getContext('2d');
      scene = new Mesh(null);
      cam.follow = false;
      if (!resizeBound) {
        window.addEventListener('resize', resize);
        resizeBound = true;
      }
      // the stage may be hidden at init: resize when it gains a size
      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(function () { resize(); }).observe(container);
      }
      resize();
      // the module exposes renderer/scene/camera after init (app-lifetime singleton)
      api.renderer = { domElement: canvas };
      api.scene = scene;
      api.camera = {};
      return { renderer: api.renderer, scene: scene, camera: api.camera };
    }
    function clearScene() {
      if (!scene) return;
      scene.children.slice().forEach(function (m) { scene.remove(m); });
    }
    function resize() {
      if (!canvas || !container) return;
      var w = container.clientWidth || 360;
      var h = container.clientHeight || 480;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var cw = Math.max(1, Math.round(w * dpr));
      var ch = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        resizeCbs.forEach(function (cb) { cb(); });
      }
    }
    function onResize(cb) { resizeCbs.push(cb); }

    function project(wx, wy, wz) {
      var rx = wx - cam.x, rz = wz - cam.z;
      var w = canvas.width / dpr, h = canvas.height / dpr;
      return {
        x: w / 2 + (rx - rz) * K1 * cam.scale,
        y: h / 2 + (rx + rz) * K2 * cam.scale - wy * K3 * cam.scale
      };
    }
    function follow(pos) {
      cam.tx = pos.x;
      cam.tz = pos.z;
      cam.follow = true;
      cam.scaleTarget = cam.baseScale * 1.5;
    }
    function overview(cols, rows) {
      grid.cols = cols;
      grid.rows = rows;
      if (!canvas) return;
      var w = canvas.width / dpr || 360, h = canvas.height / dpr || 480;
      var worldW = cols * 2, worldH = rows * 2;
      var projW = (worldW + worldH) * K1;
      var projH = (worldW + worldH) * K2 + 2.4 * K3;
      cam.scale = Math.max(8, Math.min(w * 0.92 / projW, h * 0.92 / projH));
      cam.baseScale = cam.scale;
      cam.scaleTarget = cam.scale;
      cam.x = worldW / 2;
      cam.z = worldH / 2;
      cam.tx = cam.x;
      cam.tz = cam.z;
      cam.follow = false;
    }
    function worldOf(x, z) { return { x: x * 2 + 1, z: z * 2 + 1 }; }
    function cellAt(clientX, clientY) {
      if (!canvas) return null;
      var r = canvas.getBoundingClientRect();
      var w = canvas.width / dpr, h = canvas.height / dpr;
      var sx = clientX - r.left, sy = clientY - r.top;
      var u = (sx - w / 2) / (K1 * cam.scale); // rx - rz
      var v = (sy - h / 2) / (K2 * cam.scale); // rx + rz
      var wx = (u + v) / 2 + cam.x;
      var wz = (v - u) / 2 + cam.z;
      var x = Math.floor(wx / 2), z = Math.floor(wz / 2);
      if (grid.cols && (x < 0 || z < 0 || x >= grid.cols || z >= grid.rows)) return null;
      return { x: x, z: z };
    }
    // screen position of a cell centre, for automated drives
    function screenOfCell(x, z) {
      if (!canvas) return null;
      var r = canvas.getBoundingClientRect();
      var w = worldOf(x, z);
      var s = project(w.x, 0, w.z);
      return { x: r.left + s.x, y: r.top + s.y };
    }
    function blobShadow() { /* the canvas view paints its own shadows */ }

    function startLoop(fn) {
      stopLoop();
      loopFn = fn;
      lastT = performance.now();
      var step = function (t) {
        if (!loopFn) return;
        var dt = Math.min((t - lastT) / 1000, 0.1);
        lastT = t;
        loopFn(dt);
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }
    function stopLoop() {
      loopFn = null;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    /* ----- drawing ----- */
    function xf(it, lx, ly, lz) {
      var cos = Math.cos(it.wry), sin = Math.sin(it.wry);
      return project(
        it.wx + lx * cos + lz * sin,
        it.wy + ly,
        it.wz - lx * sin + lz * cos
      );
    }
    function poly(it, pts, fill, stroke, lw) {
      ctx.beginPath();
      for (var i = 0; i < pts.length; i++) {
        var s = xf(it, pts[i][0], pts[i][1], pts[i][2]);
        if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
      }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
    }
    function line(it, pts, color, width) {
      ctx.beginPath();
      for (var i = 0; i < pts.length; i++) {
        var s = xf(it, pts[i][0], pts[i][1], pts[i][2]);
        if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    function box(it, x0, x1, z0, z1, y0, y1, cols) {
      poly(it, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], cols.top);
      poly(it, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], cols.front);
      poly(it, [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], cols.side);
    }
    function shadow(it, rx, rz) {
      // keep the shadow on the carpet even when the mesh is lifted to rail height
      var pts = [];
      for (var i = 0; i < 14; i++) {
        var a = (i / 14) * Math.PI * 2;
        pts.push([Math.cos(a) * rx, 0.02 - it.wy, Math.sin(a) * rz]);
      }
      poly(it, pts, 'rgba(60,40,20,0.16)');
    }
    function shade(hex, f) {
      var n = parseInt(hex.slice(1), 16);
      var r = Math.min(255, Math.round(((n >> 16) & 255) * f));
      var g = Math.min(255, Math.round(((n >> 8) & 255) * f));
      var b = Math.min(255, Math.round((n & 255) * f));
      return 'rgb(' + r + ',' + g + ',' + b + ')';
    }
    var RAIL = '#efd9a7', RAIL_DIM = '#9aa3ad', SLEEPER = '#a9825a', SLEEPER_DIM = '#8d8d8d';
    var WOOD = { rail: RAIL, railDim: RAIL_DIM, sleeper: SLEEPER, sleeperDim: SLEEPER_DIM };
    var GREY = { rail: '#d8d8d8', railDim: '#a8a8a8', sleeper: '#b0b0b0', sleeperDim: '#909090' };

    function drawStraightArm(it, x0, z0, x1, z1, live, pal) {
      // arm along the segment (x0,z0)-(x1,z1); rails offset perpendicular
      var dx = x1 - x0, dz = z1 - z0;
      var len = Math.sqrt(dx * dx + dz * dz) || 1;
      var px = -dz / len * 0.3, pz = dx / len * 0.3;
      var rail = live ? pal.rail : pal.railDim;
      var sleeper = live ? pal.sleeper : pal.sleeperDim;
      var w = Math.max(1.5, cam.scale * (live ? 0.1 : 0.07));
      line(it, [[x0 + px, 0.07, z0 + pz], [x1 + px, 0.07, z1 + pz]], rail, w);
      line(it, [[x0 - px, 0.07, z0 - pz], [x1 - px, 0.07, z1 - pz]], rail, w);
      var n = Math.max(2, Math.round(len / 0.5));
      for (var i = 1; i < n; i++) {
        var t = i / n;
        var cx = x0 + dx * t, cz = z0 + dz * t;
        line(it, [
          [cx + px * 1.9, 0.04, cz + pz * 1.9],
          [cx - px * 1.9, 0.04, cz - pz * 1.9]
        ], sleeper, Math.max(2, cam.scale * 0.13));
      }
    }
    function drawCurve(it, pal) {
      // authored curve connects the north and east edges; centre (1,-1), r 1
      var cx = 1, cz = -1;
      var steps = 7;
      function arc(r, y) {
        var pts = [];
        for (var i = 0; i <= steps; i++) {
          var t = Math.PI - (i / steps) * (Math.PI / 2);
          pts.push([cx + Math.cos(t) * r, y, cz + Math.sin(t) * r]);
        }
        return pts;
      }
      line(it, arc(0.7, 0.07), pal.rail, Math.max(1.5, cam.scale * 0.1));
      line(it, arc(1.3, 0.07), pal.rail, Math.max(1.5, cam.scale * 0.1));
      for (var i = 1; i < steps; i++) {
        var t = Math.PI - (i / steps) * (Math.PI / 2);
        var c = Math.cos(t), s = Math.sin(t);
        line(it, [
          [cx + c * 0.62, 0.04, cz + s * 0.62],
          [cx + c * 1.38, 0.04, cz + s * 1.38]
        ], pal.sleeper, Math.max(2, cam.scale * 0.11));
      }
    }
    function drawMesh(it) {
      var d = it.mesh.draw;
      if (!d) return;
      // fixed pieces wear a greyish tint (palette swap, no canvas filter: fast)
      var pal = it.fixed ? GREY : WOOD;
      var w = Math.max(1.5, cam.scale * 0.1);
      if (d.kind === 'straight') {
        drawStraightArm(it, -1, 0, 1, 0, true, pal);
      } else if (d.kind === 'curve') {
        drawCurve(it, pal);
      } else if (d.kind === 'junction') {
        var liveN = d.state !== 'b';
        drawStraightArm(it, -1, 0, 0, 0, true, pal);
        drawStraightArm(it, 0, 0, 0, -1, liveN, pal);
        drawStraightArm(it, 0, 0, 0, 1, !liveN, pal);
        // highlight the live branch
        if (!it.fixed) {
          var hx = 0, hz = liveN ? -0.5 : 0.5;
          var s = xf(it, hx, 0.09, hz);
          ctx.beginPath();
          ctx.arc(s.x, s.y, Math.max(2, cam.scale * 0.09), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,220,120,0.85)';
          ctx.fill();
        }
      } else if (d.kind === 'depot') {
        shadow(it, 0.95, 0.75);
        box(it, -0.75, 0.75, -0.55, 0.55, 0, 0.6,
          { top: '#d9a05b', front: '#b5651d', side: '#9c5518' });
        box(it, -0.85, 0.85, -0.65, 0.65, 0.6, 0.74,
          { top: '#8c4a12', front: '#7a3f0e', side: '#6b370c' });
        poly(it, [[-0.2, 0, 0.551], [0.2, 0, 0.551], [0.2, 0.36, 0.551], [-0.2, 0.36, 0.551]], '#5b3a1e');
      } else if (d.kind === 'house') {
        var col = d.color || '#e06666';
        shadow(it, 0.7, 0.55);
        box(it, -0.5, 0.5, -0.4, 0.4, 0, 0.5,
          { top: shade(col, 1.15), front: col, side: shade(col, 0.8) });
        box(it, -0.6, 0.6, -0.5, 0.5, 0.5, 0.64,
          { top: shade(col, 0.7), front: shade(col, 0.6), side: shade(col, 0.5) });
        line(it, [[0.42, 0.64, 0], [0.42, 1.35, 0]], '#6b4f2a', Math.max(1.5, cam.scale * 0.05));
      } else if (d.kind === 'flag') {
        poly(it, [[0, 0, 0], [0.32, 0, 0], [0.32, 0.2, 0], [0, 0.2, 0]], '#ffd94d', '#c9a227', 1);
      } else if (d.kind === 'engine') {
        shadow(it, 0.8, 0.45);
        box(it, -0.65, 0.65, -0.32, 0.32, 0.08, 0.5,
          { top: '#e74c3c', front: '#c0392b', side: '#96281b' });
        box(it, -0.65, -0.2, -0.3, 0.3, 0.5, 0.85,
          { top: '#f16456', front: '#c0392b', side: '#96281b' });
        box(it, 0.3, 0.5, -0.1, 0.1, 0.5, 0.82,
          { top: '#4d4d4d', front: '#333333', side: '#262626' });
      } else if (d.kind === 'wagon') {
        var wc = d.color || '#4d7ea8';
        shadow(it, 0.55, 0.36);
        box(it, -0.45, 0.45, -0.28, 0.28, 0.08, 0.42,
          { top: shade(wc, 1.15), front: wc, side: shade(wc, 0.8) });
      } else if (d.kind === 'parcel') {
        box(it, -0.16, 0.16, -0.16, 0.16, 0, 0.3,
          { top: '#d9b57c', front: '#c8a165', side: '#a8834e' });
      } else if (d.kind === 'buffer') {
        box(it, -0.1, 0.1, -0.65, 0.65, 0, 0.45,
          { top: '#f17067', front: '#e74c3c', side: '#c0392b' });
        poly(it, [[0.101, 0.08, -0.6], [0.101, 0.08, -0.25], [0.101, 0.37, -0.25], [0.101, 0.37, -0.6]], '#fdfefe');
        poly(it, [[0.101, 0.08, 0.25], [0.101, 0.08, 0.6], [0.101, 0.37, 0.6], [0.101, 0.37, 0.25]], '#fdfefe');
      }
    }
    function collect(mesh, px, py, pz, pry, items) {
      if (!mesh.visible) return;
      var cos = Math.cos(pry), sin = Math.sin(pry);
      var lx = mesh.position.x, ly = mesh.position.y, lz = mesh.position.z;
      var wx = px + lx * cos + lz * sin;
      var wz = pz - lx * sin + lz * cos;
      var wy = py + ly;
      var wry = pry + mesh.rotation.y;
      if (mesh.draw) {
        items.push({
          mesh: mesh, wx: wx, wy: wy, wz: wz, wry: wry,
          fixed: !!(mesh.userData && mesh.userData.__ttFixed)
        });
      }
      for (var i = 0; i < mesh.children.length; i++) {
        collect(mesh.children[i], wx, wy, wz, wry, items);
      }
    }
    function drawGrid() {
      var cols = grid.cols, rows = grid.rows;
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1;
      for (var x = 0; x <= cols; x++) {
        var a = project(x * 2, 0, 0), b = project(x * 2, 0, rows * 2);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (var z = 0; z <= rows; z++) {
        var c = project(0, 0, z * 2), d = project(cols * 2, 0, z * 2);
        ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
      }
    }
    function render() {
      if (!ctx || !canvas) return;
      var w = canvas.width / dpr, h = canvas.height / dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#8fce6f';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      for (var i = 0; i < w; i += 30) ctx.fillRect(i, 0, 15, h);
      if (cam.follow) {
        cam.x += (cam.tx - cam.x) * 0.18;
        cam.z += (cam.tz - cam.z) * 0.18;
        cam.scale += (cam.scaleTarget - cam.scale) * 0.08;
      }
      if (grid.cols && grid.rows && !cam.follow) drawGrid();
      var items = [];
      collect(scene, 0, 0, 0, 0, items);
      items.sort(function (a, b) { return (a.wx + a.wz) - (b.wx + b.wz); });
      for (var j = 0; j < items.length; j++) drawMesh(items[j]);
    }

    var api = {
      Mesh: Mesh,
      init: init, follow: follow, overview: overview,
      render: render, startLoop: startLoop, stopLoop: stopLoop,
      onResize: onResize, cellAt: cellAt, worldOf: worldOf,
      blobShadow: blobShadow, screenOfCell: screenOfCell,
      clearScene: clearScene,
      renderer: null, scene: null, camera: null
    };
    return api;
  })();

  /* --------------------------------------------------------- TT.pieces */
  TT.pieces = (function () {
    var RAIL_TOP = 0.16; // rail height: vehicle meshes sit at this y
    function mesh(draw) { return new TT.engine.Mesh(draw); }
    function straight() { return mesh({ kind: 'straight' }); }
    function curve() { return mesh({ kind: 'curve' }); }
    function junction(state) {
      var m = mesh({ kind: 'junction', state: state === 'b' ? 'b' : 'a' });
      m.setState = function (s) { m.draw.state = s === 'b' ? 'b' : 'a'; };
      return m;
    }
    // every piece mesh goes through here: position, rotation, fixed flag
    function place(m, piece) {
      var w = TT.engine.worldOf(piece.x, piece.z);
      m.position.set(w.x, 0, w.z);
      m.rotation.y = -(piece.rot || 0) * Math.PI / 2;
      if (piece.fixed) m.userData.__ttFixed = true;
      return m;
    }
    function tintFixed(m) {
      m.userData.__ttFixed = true;
      return m;
    }
    function train() {
      var g = mesh(null);
      g.name = 'train';
      var engine = mesh({ kind: 'engine' });
      engine.name = 'engine';
      engine.position.set(0, 0, 0);
      var w1 = mesh({ kind: 'wagon', color: '#4d7ea8' });
      w1.name = 'wagon-1';
      w1.position.set(-0.95, 0, 0);
      var w2 = mesh({ kind: 'wagon', color: '#8e6bbf' });
      w2.name = 'wagon-2';
      w2.position.set(-1.8, 0, 0);
      g.add(engine);
      g.add(w1);
      g.add(w2);
      return g;
    }
    function depot() { return mesh({ kind: 'depot' }); }
    function house(color) {
      var g = mesh({ kind: 'house', color: color || '#e06666' });
      g.name = 'house';
      var flag = mesh({ kind: 'flag' });
      flag.name = 'flag';
      flag.position.set(0.42, 0.62, 0);
      g.add(flag);
      return g;
    }
    function parcel() { return mesh({ kind: 'parcel' }); }
    function bufferStop() { return mesh({ kind: 'buffer' }); }
    return {
      RAIL_TOP: RAIL_TOP,
      place: place, tintFixed: tintFixed,
      straight: straight, curve: curve, junction: junction,
      train: train, depot: depot, house: house,
      parcel: parcel, bufferStop: bufferStop
    };
  })();

  /* -------------------------------------------------------- TT.builder */
  TT.builder = (function () {
    var STYLE = '' +
      '.tt-builder{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;flex-direction:column;' +
      'background:#8fce6f;align-items:center;padding:8px;box-sizing:border-box;z-index:5;gap:6px;overflow:hidden}' +
      '.tt-palette{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;flex:0 0 auto}' +
      '.tt-grid-wrap{flex:1 1 auto;min-height:0;width:100%;overflow:auto;display:flex;' +
      'align-items:center;justify-content:center}' +
      '.tt-tool{min-width:44px;min-height:44px;border-radius:10px;border:2px solid #6b4f2a;background:#fdf3e0;' +
      'font-size:13px;font-weight:bold;color:#5b3a1e;padding:4px 7px}' +
      '.tt-tool.tt-on{background:#ffd94d;border-color:#b8860b}' +
      '.tt-grid{display:grid;gap:1px;background:#6fae52;padding:3px;border-radius:8px}' +
      '.tt-cell{position:relative;background:#cfe8c0;border-radius:2px;min-width:16px;min-height:16px}' +
      '.tt-piece{position:absolute;left:8%;top:8%;width:84%;height:84%}' +
      '.tt-piece.tt-fixed{filter:grayscale(1) brightness(0.75)}' +
      '.tt-straight:before{content:"";position:absolute;left:0;right:0;top:40%;height:20%;background:#c89b6a;border-radius:3px}' +
      '.tt-curve:before{content:"";position:absolute;left:45%;top:0;width:55%;height:55%;border-top:5px solid #c89b6a;' +
      'border-right:5px solid #c89b6a;border-top-right-radius:100%}' +
      '.tt-junction:before{content:"";position:absolute;left:0;top:40%;width:55%;height:20%;background:#c89b6a}' +
      '.tt-junction:after{content:"";position:absolute;left:40%;top:0;width:20%;height:55%;background:#c89b6a}' +
      '.tt-junction.tt-sb:after{top:45%;height:55%}' +
      '.tt-depot{position:absolute;left:30%;top:30%;width:40%;height:40%;background:#b5651d;border-radius:4px;' +
      'border:2px solid #7a3f0e}' +
      '.tt-house{position:absolute;left:32%;top:32%;width:36%;height:36%;border-radius:3px;border:2px solid rgba(0,0,0,0.3)}' +
      '.tt-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;flex:0 0 auto}' +
      '.tt-note{font-size:13px;color:#3d5c2a;max-width:92vw;text-align:center;flex:0 0 auto}' +
      '.tt-done{background:#8fd14f;border-color:#4e7a3a;color:#1e3a0c}';

    function open(container, track, opts, cb) {
      opts = opts || {};
      cb = cb || {};
      var tools = opts.tools || ['straight', 'curve', 'junction', 'erase'];
      var allowFixed = !!opts.allowFixedEdits;
      var tool = tools[0];
      var rot = 0;
      var undoStack = [];
      var clearArmed = 0;
      var dragging = false;
      var dragPrev = null;
      var houseColors = ['#e06666', '#6fa8dc', '#93c47d', '#f6b26b', '#8e6bbf', '#f1c232'];

      if (!document.getElementById('tt-builder-style')) {
        var st = document.createElement('style');
        st.id = 'tt-builder-style';
        st.textContent = STYLE;
        document.head.appendChild(st);
      }

      var root = document.createElement('div');
      root.className = 'tt-builder';

      var palette = document.createElement('div');
      palette.className = 'tt-palette';
      var toolButtons = {};
      tools.forEach(function (t) {
        var b = document.createElement('button');
        b.className = 'tt-tool';
        b.id = 'tt-tool-' + t;
        b.textContent = t.charAt(0).toUpperCase() + t.slice(1);
        b.addEventListener('click', function () {
          if (tool === t && t !== 'erase' && t !== 'depot' && t !== 'house') {
            rot = (rot + 1) % 4;
          } else {
            tool = t;
          }
          paintPalette();
        });
        toolButtons[t] = b;
        palette.appendChild(b);
      });
      var rotBtn = document.createElement('button');
      rotBtn.className = 'tt-tool';
      rotBtn.id = 'tt-rotate';
      rotBtn.addEventListener('click', function () { rot = (rot + 1) % 4; paintPalette(); });
      palette.appendChild(rotBtn);
      root.appendChild(palette);

      var gridWrap = document.createElement('div');
      gridWrap.className = 'tt-grid-wrap';
      var gridEl = document.createElement('div');
      gridEl.className = 'tt-grid';
      gridWrap.appendChild(gridEl);
      var cells = {};
      var size = 30; // measured and fitted below, once the root is in the document
      root.appendChild(gridWrap);

      var actions = document.createElement('div');
      actions.className = 'tt-actions';
      var undoBtn = document.createElement('button');
      undoBtn.className = 'tt-tool';
      undoBtn.id = 'tt-undo';
      undoBtn.textContent = 'Undo';
      undoBtn.addEventListener('click', function () { undo(); });
      var clearBtn = document.createElement('button');
      clearBtn.className = 'tt-tool';
      clearBtn.id = 'tt-clear';
      clearBtn.textContent = 'Clear';
      clearBtn.addEventListener('click', function () {
        var now = Date.now();
        if (now - clearArmed < 3000) {
          clearArmed = 0;
          snapshot();
          Object.keys(track.pieces).forEach(function (k) {
            if (!track.pieces[k].fixed || allowFixed) delete track.pieces[k];
          });
          if (!track.depot || !track.depot.fixed) track.depot = null;
          track.houses = track.houses.filter(function (h) { return h.fixed && !allowFixed; });
          changed();
        } else {
          clearArmed = now;
          clearBtn.textContent = 'Tap again';
          setTimeout(function () {
            if (Date.now() - clearArmed >= 3000) {
              clearArmed = 0;
              clearBtn.textContent = 'Clear';
            }
          }, 3100);
        }
      });
      var doneBtn = document.createElement('button');
      doneBtn.className = 'tt-tool';
      doneBtn.id = 'tt-done';
      doneBtn.textContent = 'Done';
      doneBtn.className = 'tt-tool tt-done';
      doneBtn.addEventListener('click', function () { handle.destroy(); });
      actions.appendChild(undoBtn);
      actions.appendChild(clearBtn);
      actions.appendChild(doneBtn);
      root.appendChild(actions);

      var note = document.createElement('div');
      note.className = 'tt-note';
      note.textContent = 'Tap a cell to place. Tap the same tool again to rotate. Drag with Straight to lay a run. Done when ready — the driving buttons wake up then.';
      root.appendChild(note);

      container.appendChild(root);
      if (TT.engine.clearScene) TT.engine.clearScene(); // the builder opens on a clear scene

      // fit the grid to the space actually visible: palette, actions and the
      // note stay on screen, the grid takes what is left (and scrolls if tiny)
      var wrapW = gridWrap.clientWidth || 300;
      var wrapH = gridWrap.clientHeight || 200;
      var cellByW = Math.floor((wrapW - 10 - (track.cols - 1)) / track.cols);
      var cellByH = Math.floor((wrapH - 10 - (track.rows - 1)) / track.rows);
      size = Math.max(16, Math.min(44, cellByW, cellByH));
      gridEl.style.gridTemplateColumns = 'repeat(' + track.cols + ', ' + size + 'px)';
      gridEl.style.width = (size * track.cols + (track.cols - 1) + 8) + 'px';
      for (var gz = 0; gz < track.rows; gz++) {
        for (var gx = 0; gx < track.cols; gx++) {
          var cell = document.createElement('div');
          cell.className = 'tt-cell';
          cell.style.width = size + 'px';
          cell.style.height = size + 'px';
          cell.dataset.x = gx;
          cell.dataset.z = gz;
          (function (cx, cz, el) {
            el.addEventListener('pointerdown', function (ev) {
              ev.preventDefault();
              dragging = true;
              dragPrev = { x: cx, z: cz };
              applyTool(cx, cz);
            });
            el.addEventListener('pointerenter', function () {
              if (!dragging || tool !== 'straight') return;
              var dx = cx - dragPrev.x, dz = cz - dragPrev.z;
              if (dx === 0 && dz === 0) return;
              rot = Math.abs(dx) >= Math.abs(dz) ? 0 : 1;
              dragPrev = { x: cx, z: cz };
              applyTool(cx, cz);
              paintPalette();
            });
          })(gx, gz, cell);
          cells[gx + ',' + gz] = cell;
          gridEl.appendChild(cell);
        }
      }

      function endDrag() { dragging = false; dragPrev = null; }
      document.addEventListener('pointerup', endDrag);

      function paintPalette() {
        tools.forEach(function (t) {
          toolButtons[t].className = 'tt-tool' + (tool === t ? ' tt-on' : '');
        });
        rotBtn.textContent = 'Rotate';
      }
      function snapshot() {
        undoStack.push(TT.track.serialize(track));
        if (undoStack.length > 20) undoStack.shift();
      }
      function undo() {
        var s = undoStack.pop();
        if (!s) return;
        var snap = TT.track.deserialize(s);
        track.pieces = snap.pieces;
        track.depot = snap.depot;
        track.houses = snap.houses;
        changed();
      }
      function editable(piece) { return allowFixed || !piece.fixed; }
      function applyTool(x, z) {
        var key = x + ',' + z;
        var piece = TT.track.get(track, x, z);
        if (tool === 'erase') {
          var touched = false;
          if (piece && editable(piece)) { snapshot(); TT.track.remove(track, x, z); touched = true; }
          if (track.depot && track.depot.x === x && track.depot.z === z && (!track.depot.fixed || allowFixed)) {
            if (!touched) snapshot();
            track.depot = null;
            touched = true;
          }
          var hi = houseIndexAt(x, z);
          if (hi >= 0 && (!track.houses[hi].fixed || allowFixed)) {
            if (!touched) snapshot();
            track.houses.splice(hi, 1);
            touched = true;
          }
          if (touched) changed();
          return;
        }
        if (tool === 'depot') {
          snapshot();
          var hi2 = houseIndexAt(x, z);
          if (hi2 >= 0) track.houses.splice(hi2, 1);
          track.depot = { x: x, z: z };
          changed();
          return;
        }
        if (tool === 'house') {
          var hi3 = houseIndexAt(x, z);
          snapshot();
          if (hi3 >= 0) track.houses.splice(hi3, 1);
          else if (track.houses.length < 6) {
            track.houses.push({
              x: x, z: z,
              color: houseColors[track.houses.length % houseColors.length],
              wants: 1
            });
          }
          changed();
          return;
        }
        // track pieces
        if (piece) {
          if (!editable(piece)) return;
          if (piece.type === tool) {
            snapshot();
            piece.rot = (piece.rot + 1) % 4;
          } else {
            snapshot();
            TT.track.set(track, { x: x, z: z, type: tool, rot: rot, state: 'a', fixed: false });
          }
        } else {
          snapshot();
          TT.track.set(track, { x: x, z: z, type: tool, rot: rot, state: 'a', fixed: false });
        }
        changed();
      }
      function houseIndexAt(x, z) {
        for (var i = 0; i < track.houses.length; i++) {
          if (track.houses[i].x === x && track.houses[i].z === z) return i;
        }
        return -1;
      }
      function changed() {
        paint();
        if (cb.onChange) cb.onChange(track);
      }
      function paint() {
        Object.keys(cells).forEach(function (k) {
          var parts = k.split(',');
          var x = +parts[0], z = +parts[1];
          var el = cells[k];
          el.innerHTML = '';
          var piece = TT.track.get(track, x, z);
          if (piece) {
            var p = document.createElement('div');
            p.className = 'tt-piece tt-' + piece.type + (piece.fixed ? ' tt-fixed' : '') +
              (piece.type === 'junction' && piece.state === 'b' ? ' tt-sb' : '');
            p.style.transform = 'rotate(' + (piece.rot * 90) + 'deg)';
            el.appendChild(p);
          }
          if (track.depot && track.depot.x === x && track.depot.z === z) {
            var d = document.createElement('div');
            d.className = 'tt-depot';
            el.appendChild(d);
          }
          var hi = houseIndexAt(x, z);
          if (hi >= 0) {
            var h = document.createElement('div');
            h.className = 'tt-house';
            h.style.background = track.houses[hi].color;
            el.appendChild(h);
          }
        });
      }
      paint();
      paintPalette();

      var closed = false;
      var handle = {
        getTrack: function () { return track; },
        destroy: function () {
          if (closed) return;
          closed = true;
          document.removeEventListener('pointerup', endDrag);
          if (root.parentNode) root.parentNode.removeChild(root);
          if (cb.onExit) cb.onExit(); // closing notifies through the callback
        }
      };
      return handle;
    }
    return { open: open };
  })();
})();
