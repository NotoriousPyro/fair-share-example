/* Toy Trains — pieces: the wooden toy meshes. Classic script; defines
 * window.TT.pieces. Needs js/vendor/three.min.js (window.THREE); works
 * standalone (no engine needed to build meshes, so node can smoke-test
 * the factories with global.THREE set).
 *
 * Every factory returns a NEW THREE.Group, centred at the cell centre
 * (origin), authored with +X = east, +Z = south, y up from the carpet
 * (y=0). Place a track piece at TT.engine.worldOf(x, z) with
 * rotation.y = -rot * PI/2 (rot turns 90° clockwise per step seen from
 * above, matching js/track.js edges()).
 *
 * Track geometry (shared with js/train.js, which runs the train on the
 * same centrelines): cell size 2; every path meets its edge midpoints
 * with the tangent perpendicular to the edge, so rail ends always meet
 * across cell boundaries. Straights run along the cell axis; curves and
 * junction branches are quarter arcs of radius 1 around the corner
 * between their two edges. Rails: two lines at +-0.22 from the
 * centreline (GAUGE 0.44), top at y=0.16 (RAIL_TOP) on wooden sleepers.
 *
 *   straight()          — connects W and E (authored)
 *   curve()             — connects N and E (authored)
 *   junction(state)     — stem W, branches N (state 'a') and S ('b').
 *                         Both branches always carry rails (a real
 *                         switch); the LIVE branch is highlighted with
 *                         bright rails and a trackside lever that points
 *                         at it. group.setState(state) re-highlights
 *                         without rebuilding, so a junction can be
 *                         switched while a train is inside its cell (the
 *                         train keeps the branch it committed to on
 *                         entry, see js/train.js).
 *   train()             — engine + 2 wagons facing +X, as one group whose
 *                         children are exactly [engine, wagon, wagon]
 *                         (names 'engine', 'wagon', 'wagon', in that
 *                         order, at x = 0, -0.95, -1.8 — matching the
 *                         distances in js/train.js). Add the children to
 *                         the scene individually and position them each
 *                         frame with TT.train.worldPos / wagonPos, or add
 *                         the whole group for a static consist. Authored
 *                         with wheel bottoms at y=0: place at y = RAIL_TOP
 *                         so the wheels ride the rails.
 *   depot()             — a station canopy on posts with side platforms;
 *                         the track runs under it. Authored with its
 *                         opening along X; rotate the group to match the
 *                         track under it.
 *   house(color)        — a painted block house raised on legs (the track
 *                         runs under it), with a flag on the roof. The
 *                         flag is a child group named 'flag', authored in
 *                         its DOWN position; serving the house raises it
 *                         by flag.position.y += 0.7 (up to
 *                         flag.userData.upY, from flag.userData.downY).
 *   parcel()            — a small kraft parcel, base at y=0.
 *   bufferStop()        — a red buffer stop that caps a track running
 *                         along X at the group origin; rotate to match.
 *
 * Low-poly, no shadow maps. For moving things add
 * TT.engine.blobShadow(mesh) (mesh must be a direct child of the scene);
 * track pieces sit on the carpet and need none.
 *
 *   place(mesh, piece)    — puts a piece mesh on the track: world position
 *                           via TT.engine.worldOf(piece.x, piece.z),
 *                           rotation.y = -rot*PI/2 (rot turns 90° clockwise
 *                           per step seen from above, matching
 *                           js/track.js edges()), and
 *                           mesh.userData.__ttFixed = true when
 *                           piece.fixed — the game tints fixed meshes and
 *                           the builder refuses to edit them off that
 *                           flag. Game and builder place every piece mesh
 *                           through this. Needs TT.engine loaded (the load
 *                           order has engine.js before pieces.js).
 *   tintFixed(mesh)       — greys a fixed piece's materials so it reads as
 *                           unmovable. The greying keeps each material's
 *                           relative luminance, so a junction's live branch
 *                           still stands out from its dead one; it is
 *                           idempotent, and safe to call again after
 *                           setState() (which restores the shared
 *                           materials) to re-grey a switched junction.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var TT = root.TT = root.TT || {};

  var GAUGE = 0.44;      /* distance between the two rails */
  var RAIL_TOP = 0.16;   /* y of the rail tops: train wheel bottoms ride here */
  var RailH = 0.07;

  function mat(color, roughness) {
    return new THREE.MeshStandardMaterial({
      color: color,
      roughness: roughness === undefined ? 0.55 : roughness,
      metalness: 0.02
    });
  }

  /* Darken/lighten a color by factor f. Accepts anything THREE.Color
   * accepts (0xRRGGBB, '#rrggbb', 'red', ...): callers pass level house
   * colors as CSS strings and palette colors as names, and a bit-shift
   * on a string would come out NaN (black). Numeric input keeps the old
   * raw-byte path; strings round-trip through THREE.Color in sRGB. */
  function shade(color, f) {
    var r, g, b;
    if (typeof color === 'number') {
      r = (color >> 16) & 255;
      g = (color >> 8) & 255;
      b = color & 255;
    } else {
      var c = new THREE.Color(color);
      c.convertLinearToSRGB();
      r = c.r * 255;
      g = c.g * 255;
      b = c.b * 255;
    }
    r = Math.min(255, Math.round(r * f));
    g = Math.min(255, Math.round(g * f));
    b = Math.min(255, Math.round(b * f));
    return (r << 16) | (g << 8) | b;
  }

  var MAT = {
    rail: mat(0xc89b5a),
    railLive: mat(0xf2c14e, 0.4),
    railDead: mat(0xa89880),
    sleeper: mat(0x8b5e34, 0.8),
    wood: mat(0xb98a4b, 0.7),
    woodDark: mat(0x6b4a2f, 0.8),
    dark: mat(0x3a3a3a, 0.6),
    black: mat(0x2b2b2b, 0.5),
    red: mat(0xd94f3d, 0.5),
    redDark: mat(0x9c3f3c, 0.6),
    yellow: mat(0xf2c14e, 0.45),
    white: mat(0xf5f0e0, 0.5),
    grey: mat(0xb8b0a0, 0.9),
    kraft: mat(0xc8a165, 0.9),
    blue: mat(0x4a90d9, 0.5),
    green: mat(0x6fbf5e, 0.5)
  };

  /* Box whose BOTTOM sits at yBase (mesh helper). */
  function box(w, h, d, material, x, yBase, z) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  function cyl(r, h, material, x, yBase, z, seg) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 10), material);
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  /* ---- authored centrelines (cell frame: origin at cell centre) ---- */

  function linePath(ax, az, bx, bz) {
    var dx = bx - ax;
    var dz = bz - az;
    var ang = Math.atan2(-dz, dx);
    return {
      length: Math.sqrt(dx * dx + dz * dz),
      at: function (t) { return { x: ax + dx * t, z: az + dz * t, angle: ang }; }
    };
  }

  /* Quarter arc of radius 1 around (cx, cz), from angle thA sweeping
   * dTh (+-PI/2). Angles are measured in the (x, z) plane: a point at
   * angle th sits at (cx + cos th, cz + sin th). */
  function arcPath(cx, cz, thA, dTh) {
    var sgn = dTh >= 0 ? 1 : -1;
    return {
      length: Math.abs(dTh),
      at: function (t) {
        var th = thA + dTh * t;
        var tx = -Math.sin(th) * sgn;
        var tz = Math.cos(th) * sgn;
        return {
          x: cx + Math.cos(th),
          z: cz + Math.sin(th),
          angle: Math.atan2(-tz, tx)
        };
      }
    };
  }

  var PATH = {
    /* straight, authored W->E */
    straight: linePath(-1, 0, 1, 0),
    /* curve, authored N->E: arc around the NE corner (1, -1) */
    curve: arcPath(1, -1, Math.PI, -Math.PI / 2),
    /* junction branch a, authored W->N: arc around the NW corner (-1, -1) */
    junctionA: arcPath(-1, -1, Math.PI / 2, -Math.PI / 2),
    /* junction branch b, authored W->S: arc around the SW corner (-1, 1) */
    junctionB: arcPath(-1, 1, -Math.PI / 2, Math.PI / 2)
  };

  /* Lay sleepers and both rails along a path. Returns the rail meshes
   * (so a junction can re-highlight them). opts: {from, to, railMat,
   * railLift, sleeperEvery, sleepers:false} */
  function layTrack(group, path, opts) {
    opts = opts || {};
    var from = opts.from || 0;
    var to = opts.to === undefined ? 1 : opts.to;
    var railMat = opts.railMat || MAT.rail;
    var railLift = opts.railLift || 0;
    var span = to - from;
    var length = path.length * span;
    var rails = [];

    if (opts.sleepers !== false) {
      var every = opts.sleeperEvery || 0.34;
      for (var s = every * 0.5; s < length; s += every) {
        var p = path.at(from + s / path.length);
        var sleeper = box(0.56, 0.05, 0.13, MAT.sleeper, p.x, 0.02, p.z);
        sleeper.rotation.y = p.angle + Math.PI / 2;
        group.add(sleeper);
      }
    }

    [-1, 1].forEach(function (side) {
      var segs = Math.max(2, Math.ceil(length / 0.2));
      for (var i = 0; i < segs; i++) {
        var p0 = path.at(from + span * (i / segs));
        var p1 = path.at(from + span * ((i + 1) / segs));
        var dx = p1.x - p0.x;
        var dz = p1.z - p0.z;
        var segLen = Math.sqrt(dx * dx + dz * dz);
        if (segLen < 1e-6) continue;
        var ang = Math.atan2(-dz, dx);
        var off = side * GAUGE / 2;
        /* perpendicular of the tangent (cos ang, -sin ang) is
         * (sin ang, cos ang) in the (x, z) plane */
        var rail = box(
          segLen * 1.3, RailH, 0.06, railMat,
          (p0.x + p1.x) / 2 + off * Math.sin(ang),
          0.09 + railLift,
          (p0.z + p1.z) / 2 + off * Math.cos(ang)
        );
        rail.rotation.y = ang;
        group.add(rail);
        rails.push(rail);
      }
    });
    return rails;
  }

  function straight() {
    var g = new THREE.Group();
    layTrack(g, PATH.straight);
    return g;
  }

  function curve() {
    var g = new THREE.Group();
    layTrack(g, PATH.curve);
    return g;
  }

  function junction(state) {
    var g = new THREE.Group();
    var live = state === 'b' ? 'b' : 'a';
    var railsA = layTrack(g, PATH.junctionA, {
      railMat: live === 'a' ? MAT.railLive : MAT.railDead,
      sleepers: false
    });
    /* branch b sits a hair higher so the two branches' rails, which
     * coincide at the stem, never z-fight */
    var railsB = layTrack(g, PATH.junctionB, {
      railMat: live === 'b' ? MAT.railLive : MAT.railDead,
      railLift: 0.004,
      sleepers: false
    });
    /* sleepers: a short stem along the axis, then along each branch */
    for (var x = -0.85; x <= -0.45; x += 0.34) {
      g.add(box(0.56, 0.05, 0.13, MAT.sleeper, x, 0.02, 0));
    }
    [PATH.junctionA, PATH.junctionB].forEach(function (path) {
      for (var s = 0.42; s < path.length; s += 0.34) {
        var p = path.at(s / path.length);
        var sleeper = box(0.56, 0.05, 0.13, MAT.sleeper, p.x, 0.02, p.z);
        sleeper.rotation.y = p.angle + Math.PI / 2;
        g.add(sleeper);
      }
    });
    /* trackside switch lever, pointing at the live branch */
    var lever = new THREE.Group();
    lever.position.set(-0.55, 0, 0.42);
    lever.add(cyl(0.05, 0.04, MAT.dark, 0, 0, 0));
    lever.add(cyl(0.025, 0.16, MAT.dark, 0, 0.04, 0));
    var arm = box(0.20, 0.035, 0.035, MAT.yellow, 0.08, 0.17, 0);
    lever.add(arm);
    g.add(lever);

    function applyState(st) {
      var liveBranch = st === 'b' ? 'b' : 'a';
      railsA.forEach(function (r) {
        r.material = liveBranch === 'a' ? MAT.railLive : MAT.railDead;
      });
      railsB.forEach(function (r) {
        r.material = liveBranch === 'b' ? MAT.railLive : MAT.railDead;
      });
      /* arm authored along +X; rotation.y = +-PI/2 points it north/south */
      arm.rotation.y = liveBranch === 'a' ? Math.PI / 2 : -Math.PI / 2;
      arm.position.x = 0;
      arm.position.z = 0;
    }
    applyState(live);
    g.setState = function (st) { applyState(st); };
    return g;
  }

  /* ---- rolling stock ---- */

  function wheels(g, xs, zs, r, w) {
    xs.forEach(function (x) {
      zs.forEach(function (z) {
        /* discs in the X-Y plane (axis along Z); centre at y=r so the
         * wheel bottom touches y=0 */
        var wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 12), MAT.black);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(x, r, z);
        g.add(wheel);
        var hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.4, r * 0.4, w + 0.01, 8), MAT.yellow);
        hub.rotation.x = Math.PI / 2;
        hub.position.set(x, r, z);
        g.add(hub);
      });
    });
  }

  function engineMesh() {
    var g = new THREE.Group();
    wheels(g, [-0.21, 0.21], [-0.185, 0.185], 0.08, 0.05);
    g.add(box(0.72, 0.07, 0.34, MAT.dark, 0, 0.10, 0)); /* chassis */
    var boiler = cyl(0.11, 0.40, MAT.red, 0.10, 0.16, 0, 12);
    boiler.rotation.z = Math.PI / 2; /* axis along X */
    boiler.position.y = 0.27;
    g.add(boiler);
    g.add(cyl(0.04, 0.12, MAT.black, 0.26, 0.33, 0, 8)); /* chimney */
    g.add(cyl(0.055, 0.03, MAT.black, 0.26, 0.45, 0, 8));
    g.add(cyl(0.05, 0.05, MAT.yellow, 0.02, 0.35, 0, 8)); /* dome */
    g.add(box(0.26, 0.24, 0.36, MAT.red, -0.23, 0.17, 0)); /* cab */
    g.add(box(0.30, 0.04, 0.40, MAT.dark, -0.23, 0.41, 0)); /* cab roof */
    g.add(box(0.05, 0.08, 0.36, MAT.yellow, 0.37, 0.12, 0)); /* buffer beam */
    return g;
  }

  function wagonMesh(colorMat) {
    var g = new THREE.Group();
    wheels(g, [-0.17, 0.17], [-0.17, 0.17], 0.07, 0.045);
    g.add(box(0.56, 0.06, 0.32, MAT.dark, 0, 0.09, 0));
    g.add(box(0.50, 0.16, 0.30, colorMat, 0, 0.15, 0));
    g.add(box(0.54, 0.03, 0.34, shadeMat(colorMat), 0, 0.31, 0));
    return g;
  }

  var shadeCache = {};
  function shadeMat(m) {
    var c = m.color.getHex();
    if (!shadeCache[c]) shadeCache[c] = mat(shade(c, 0.75), 0.6);
    return shadeCache[c];
  }

  function train() {
    var g = new THREE.Group();
    var engine = engineMesh();
    engine.name = 'engine';
    var w0 = wagonMesh(MAT.blue);
    w0.name = 'wagon';
    w0.position.x = -0.95;
    var w1 = wagonMesh(MAT.green);
    w1.name = 'wagon';
    w1.position.x = -1.8;
    g.add(engine);
    g.add(w0);
    g.add(w1);
    return g;
  }

  /* ---- scenery (track may run under these) ---- */

  function depot() {
    var g = new THREE.Group();
    /* platforms beside the rails (rails at |z| <= 0.25) */
    g.add(box(1.7, 0.09, 0.32, MAT.grey, 0, 0, 0.62));
    g.add(box(1.7, 0.09, 0.32, MAT.grey, 0, 0, -0.62));
    /* posts standing on the platforms, carrying the canopy roof */
    [[-0.8, 0.6], [0.8, 0.6], [-0.8, -0.6], [0.8, -0.6]].forEach(function (p) {
      g.add(cyl(0.045, 0.69, MAT.woodDark, p[0], 0.09, p[1], 8));
    });
    g.add(box(1.8, 0.07, 1.3, MAT.red, 0, 0.78, 0));
    g.add(box(1.1, 0.06, 0.8, MAT.redDark, 0, 0.85, 0));
    /* a little hut on the south platform */
    g.add(box(0.34, 0.26, 0.26, MAT.wood, -0.55, 0.09, 0.62));
    g.add(box(0.40, 0.05, 0.32, MAT.redDark, -0.55, 0.35, 0.62));
    return g;
  }

  function house(color) {
    var g = new THREE.Group();
    var wallMat = mat(color, 0.5);
    var roofMat = mat(shade(color, 0.7), 0.6);
    /* legs keep the floor clear of the train passing underneath */
    [[-0.5, 0.42], [0.5, 0.42], [-0.5, -0.42], [0.5, -0.42]].forEach(function (p) {
      g.add(cyl(0.05, 0.74, MAT.woodDark, p[0], 0, p[1], 8));
    });
    g.add(box(1.25, 0.08, 1.05, MAT.wood, 0, 0.74, 0)); /* floor */
    g.add(box(1.05, 0.42, 0.85, wallMat, 0, 0.82, 0)); /* walls */
    var roof = new THREE.Mesh(new THREE.ConeGeometry(0.82, 0.32, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 1.24 + 0.16;
    g.add(roof);
    g.add(box(0.16, 0.24, 0.03, MAT.woodDark, 0.53, 0.82, 0)); /* door */
    g.add(box(0.14, 0.12, 0.03, MAT.white, 0.2, 1.01, 0.43)); /* window */
    /* flag on a pole at the roof corner; authored DOWN, raised +0.7.
     * Yellow so it contrasts with any house colour. */
    g.add(cyl(0.015, 0.85, MAT.dark, 0.35, 1.24, 0.3, 6));
    var flag = new THREE.Group();
    flag.name = 'flag';
    flag.position.set(0.35, 1.31, 0.3);
    flag.add(box(0.20, 0.12, 0.02, MAT.yellow, 0.11, -0.06, 0));
    flag.userData.downY = 1.31;
    flag.userData.upY = 2.01; /* downY + 0.7, just under the pole top */
    g.add(flag);
    return g;
  }

  function parcel() {
    var g = new THREE.Group();
    g.add(box(0.2, 0.16, 0.2, MAT.kraft, 0, 0, 0));
    g.add(box(0.21, 0.02, 0.04, MAT.white, 0, 0.16, 0));
    g.add(box(0.04, 0.02, 0.21, MAT.white, 0, 0.16, 0));
    return g;
  }

  function bufferStop() {
    var g = new THREE.Group();
    g.add(box(0.34, 0.04, 0.62, MAT.dark, 0, 0, 0));
    g.add(cyl(0.035, 0.22, MAT.dark, 0, 0.04, 0.2, 8));
    g.add(cyl(0.035, 0.22, MAT.dark, 0, 0.04, -0.2, 8));
    g.add(box(0.10, 0.14, 0.56, MAT.red, 0, 0.20, 0));
    g.add(box(0.11, 0.14, 0.08, MAT.white, 0, 0.20, 0.14));
    g.add(box(0.11, 0.14, 0.08, MAT.white, 0, 0.20, -0.14));
    return g;
  }

  /* Place a piece mesh on the track (see the header). Returns the mesh. */
  function place(mesh, piece) {
    var w = TT.engine.worldOf(piece.x, piece.z);
    mesh.position.set(w.x, 0, w.z);
    mesh.rotation.y = -(piece.rot || 0) * Math.PI / 2;
    if (piece.fixed) mesh.userData.__ttFixed = true;
    return mesh;
  }

  /* Grey a fixed piece's materials (see the header). Each source material
   * maps to one cached grey clone, so every fixed piece shares the same
   * greys and re-tinting never compounds. */
  var tintCache = {};
  var tintedIds = {};
  function tintFixed(mesh) {
    mesh.traverse(function (o) {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      var src = o.material;
      if (tintedIds[src.uuid]) return; /* already greyed */
      var t = tintCache[src.uuid];
      if (!t) {
        t = src.clone();
        if (t.color) {
          var c = t.color;
          var lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
          var v = Math.min(0.95, 0.12 + lum * 0.8);
          t.color.setRGB(v, v * 0.98, v * 0.93); /* a warm grey */
        }
        tintCache[src.uuid] = t;
        tintedIds[t.uuid] = true;
      }
      o.material = t;
    });
    return mesh;
  }

  TT.pieces = {
    straight: straight,
    curve: curve,
    junction: junction,
    train: train,
    depot: depot,
    house: house,
    parcel: parcel,
    bufferStop: bufferStop,
    place: place,
    tintFixed: tintFixed,
    /* helpers for the game (not part of the pinned contract) */
    RAIL_TOP: RAIL_TOP,
    GAUGE: GAUGE
  };
})();
