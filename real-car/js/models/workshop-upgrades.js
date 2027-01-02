/* Real Car — the parts that change in the engine bay, and the local view of
 * the part being considered. The bay and all positions are in the car model's
 * metres, with -Z ahead, just like models/workshop-engine.js.
 *
 * RC.models.workshopUpgrades.build(bay, parts, slot) -> THREE.Group
 *   parts  the fitted or proposed slot map
 *   slot   the selected catalogue slot; its fine outline and, for internals,
 *          its sectioned assembly are built into this group
 *   userData.anchors  component positions for the workshop camera
 *   userData.cutaway  whether this build contains the internal assembly */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopUpgrades = (function () {
  'use strict';

  var lineMaterial = null;

  function material(name) {
    return RC.models.workshopEngine.material(name);
  }

  function level(parts, slot) {
    var id = parts && parts[slot];
    if (!id) return 0;
    if (id === true) return 1;
    if (slot === 'stage') {
      var match = /^turbo-stage-(\d+)$/.exec(id);
      return match ? Number(match[1]) : 0;
    }
    if (slot === 'turbo') return id === 'turbo-conversion' ? 1 : 0;
    if (slot === 'balancing') return id === 'balancing' ? 1 : 0;
    if (/-race$/.test(id)) return 2;
    if (/-sports$/.test(id)) return 1;
    return 1;
  }

  function ink() {
    if (!lineMaterial) {
      lineMaterial = new THREE.LineBasicMaterial({ color: 0xf0b712,
        transparent: true, opacity: 0.72, depthWrite: false });
    }
    return lineMaterial;
  }

  function build(bay, parts, slot) {
    parts = parts || {};
    var bins = {}, anchors = {};
    var W = bay.half, L = bay.cowl - bay.nose;

    function put(name, geometry, x, y, z, rx, ry, rz) {
      var g = geometry.index ? geometry.toNonIndexed() : geometry;
      if (g !== geometry) geometry.dispose();
      var m = new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
        new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      (bins[name] = bins[name] || []).push(g);
    }
    function box(name, w, h, d, x, y, z, rx, ry, rz) {
      put(name, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
    }
    function can(name, r, h, x, y, z, rx, rz, sides, r2) {
      put(name, new THREE.CylinderGeometry(r2 === undefined ? r : r2, r, h, sides || 16),
        x, y, z, rx, 0, rz);
    }
    function pipe(name, r, points, closed) {
      var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
        return new THREE.Vector3(p[0], p[1], p[2]);
      }), !!closed);
      put(name, new THREE.TubeGeometry(curve, Math.max(8, points.length * 8), r, 8, !!closed));
      return curve;
    }
    function clamp(curve, t, r) {
      var p = curve.getPointAt(t), dir = curve.getTangentAt(t);
      var ring = new THREE.TorusGeometry(r, 0.004, 6, 16);
      ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
      put('steel', ring, p.x, p.y, p.z);
      box('steel', 0.01, 0.01, 0.01, p.x, p.y + r + 0.003, p.z);
    }
    function hose(r, points, name) {
      var c = pipe(name || 'rubber', r, points);
      clamp(c, 0.07, r + 0.002);
      clamp(c, 0.93, r + 0.002);
    }
    function bolt(x, y, z) {
      can('steel', 0.011, 0.012, x, y + 0.006, z, 0, 0, 6);
      can('black', 0.016, 0.004, x, y, z, 0, 0, 10);
    }
    function x(u) { return u * W; }
    function z(v) { return bay.cowl - v * L; }
    function under(v, down) { return bay.top(z(v)) - down; }

    /* These are the same engine reference points as the stock bay. Keeping
       them here lets every feed end on the actual head, plenum or radiator. */
    var eTop = under(0.46, 0.085), ex = x(-0.04), ez = z(0.45);
    var eW = Math.min(0.62, 1.05 * W), eD = Math.min(0.36, 0.44 * L);
    var pz = z(0.18), py = under(0.18, 0.1);
    var ax = x(-0.72), ay = under(0.6, 0.15), az = z(0.6);
    var throttleX = ex - eW * 0.49;

    /* The air box is a real replacement, not an extra box over the stock
       one. The lid colour and the element change with the catalogue level. */
    var filterLevel = level(parts, 'filter');
    var filterW = 0.36 * W * (1 + filterLevel * 0.08);
    var filterD = 0.3 * L * (1 + filterLevel * 0.06);
    box('black', filterW, 0.13 + filterLevel * 0.012, filterD, ax, ay - 0.04, az);
    box(filterLevel === 1 ? 'blue' : filterLevel === 2 ? 'red' : 'plastic',
      filterW + 0.02 * W, 0.045, filterD + 0.02 * L, ax, ay + 0.045 + filterLevel * 0.006, az);
    for (var f = -2; f <= 2; f++) {
      box(filterLevel ? 'alloy' : 'black', filterW * 0.84, 0.008, 0.014,
        ax, ay + 0.07 + filterLevel * 0.006, az + f * 0.045 * L);
    }
    [-1, 1].forEach(function (k) {
      box('steel', 0.012, 0.06, 0.028, ax + k * filterW * 0.53, ay + 0.02, az);
      bolt(ax + k * filterW * 0.53, ay + 0.052, az);
    });
    /* The air-box mounting feet stay connected to the bay wall. */
    [-1, 1].forEach(function (k) {
      box('steel', 0.025, 0.025, filterD * 0.7, ax + k * filterW * 0.58, ay - 0.1, az);
      bolt(ax + k * filterW * 0.58, ay - 0.085, az - filterD * 0.25);
      bolt(ax + k * filterW * 0.58, ay - 0.085, az + filterD * 0.25);
    });
    can('alloy', 0.047 + filterLevel * 0.004, 0.07, ax, ay + 0.02, az + filterD * 0.53,
      Math.PI / 2, 0, 16);
    anchors.filter = new THREE.Vector3(ax, ay + 0.04, az);

    /* The intake duct runs from that air box to a throttle body on the
       plenum. Sports and race parts have a larger bore and different
       couplers, but keep the same connected route. */
    var intakeLevel = level(parts, 'intake');
    var intakeR = 0.042 + intakeLevel * 0.005;
    hose(intakeR, [[ax, ay + 0.02, az + filterD * 0.53],
      [x(-0.72), under(0.3, 0.12), z(0.28)], [throttleX - 0.035, py, pz]],
      intakeLevel === 2 ? 'black' : 'rubber');
    can(intakeLevel === 1 ? 'blue' : intakeLevel === 2 ? 'red' : 'alloy',
      0.05 + intakeLevel * 0.005, 0.07 + intakeLevel * 0.008,
      throttleX, py, pz, 0, Math.PI / 2, 18);
    can('black', 0.032 + intakeLevel * 0.003, 0.012,
      throttleX + 0.042, py, pz, 0, Math.PI / 2, 16);
    box('steel', 0.018, 0.09, 0.025, throttleX, py - 0.055, pz);
    bolt(throttleX, py - 0.1, pz);
    anchors.intake = new THREE.Vector3(throttleX, py, pz);

    /* The manifold owns the plenum and its four runners. Its flange bolts
       and support bracket make the change readable from the open bonnet. */
    var manifoldLevel = level(parts, 'manifold');
    var plenumR = 0.055 + manifoldLevel * 0.007;
    var plenumMat = manifoldLevel === 1 ? 'alloy' : manifoldLevel === 2 ? 'black' : 'plastic';
    can(plenumMat, plenumR, eW * (0.86 + manifoldLevel * 0.04), ex, py, pz,
      0, Math.PI / 2, 20);
    for (var i = 0; i < 4; i++) {
      var rx = ex - eW * 0.33 + i * eW * 0.22;
      pipe(manifoldLevel === 2 ? 'steel' : 'alloy', 0.026 + manifoldLevel * 0.003,
        [[rx, py, pz], [rx, under(0.24, 0.065), z(0.25)],
          [rx, eTop - 0.08, ez + eD * 0.42]]);
      can(manifoldLevel ? 'blue' : 'steel', 0.03 + manifoldLevel * 0.003, 0.012,
        rx, py, pz, 0, Math.PI / 2, 14);
      bolt(rx, eTop - 0.065, ez + eD * 0.44);
    }
    box('steel', 0.025, 0.12, 0.035, ex + eW * 0.43, py - 0.06, pz);
    bolt(ex + eW * 0.43, py - 0.12, pz);
    anchors.manifold = new THREE.Vector3(ex, py, pz);

    /* A stock ECU is present too, so selecting Stock has a real component
       to show. It sits beside the fuse box and battery, where the open
       bonnet leaves it visible; the upgrade changes cover and connectors. */
    var ecuLevel = level(parts, 'ecu');
    var ux = x(0.52), uy = under(0.38, 0.14), uz = z(0.38);
    box('steel', 0.23 + ecuLevel * 0.015, 0.018, 0.18, ux, uy - 0.055, uz);
    box(ecuLevel === 1 ? 'blue' : ecuLevel === 2 ? 'red' : 'black',
      0.2 + ecuLevel * 0.015, 0.075 + ecuLevel * 0.008, 0.15, ux, uy, uz);
    box('alloy', 0.16 + ecuLevel * 0.01, 0.008, 0.11, ux, uy + 0.043 + ecuLevel * 0.004, uz);
    for (var c = 0; c < 2 + ecuLevel; c++) {
      can('plastic', 0.018, 0.035, ux - 0.065 + c * 0.065, uy - 0.005, uz + 0.09,
        Math.PI / 2, 0, 12);
    }
    [-1, 1].forEach(function (k) {
      bolt(ux + k * 0.085, uy + 0.052, uz - 0.055);
      box('steel', 0.018, 0.08, 0.025, ux + k * 0.12, uy - 0.02, uz);
    });
    hose(0.012, [[ux, uy - 0.01, uz + 0.1], [x(0.42), under(0.3, 0.08), z(0.3)],
      [x(0.18), under(0.25, 0.06), z(0.25)], [ex + eW * 0.2, eTop - 0.02, ez + eD * 0.34]]);
    anchors.ecu = new THREE.Vector3(ux, uy + 0.04, uz);

    /* Turbo conversion and its stages share one assembly. Stage changes the
       compressor, charge pipe and supports; the oil and water feeds stay
       attached to the engine rather than floating beside it. */
    var turboLevel = level(parts, 'turbo'), stageLevel = level(parts, 'stage');
    if (turboLevel) {
      var tx = x(0.45), ty = under(0.27, 0.11), tz = z(0.27);
      var compressorR = 0.042 + stageLevel * 0.006;
      put('heat', new THREE.TorusGeometry(0.062 + stageLevel * 0.004,
        0.038 + stageLevel * 0.002, 10, 24), tx, ty, tz, Math.PI / 2);
      can(stageLevel >= 3 ? 'red' : 'alloy', compressorR, 0.075 + stageLevel * 0.008,
        tx, ty + 0.005, tz, 0, 0, 20);
      can('black', 0.026 + stageLevel * 0.002, 0.012, tx, ty + 0.044 + stageLevel * 0.004, tz,
        0, 0, 16);
      can('steel', 0.01, 0.016, tx, ty + 0.05 + stageLevel * 0.004, tz, 0, 0, 6);
      for (var h = 0; h < 6; h++) {
        bolt(tx + Math.cos(h * 1.047) * 0.062, ty + 0.038, tz + Math.sin(h * 1.047) * 0.062);
      }
      /* Oil feed and drain, plus a bracket back to the block. */
      pipe('steel', 0.007, [[ex + eW * 0.28, eTop - 0.04, ez], [x(0.35), under(0.2, 0.06), z(0.2)],
        [tx, ty + 0.065, tz]]);
      hose(0.012, [[tx, ty - 0.055, tz], [x(0.38), under(0.35, 0.16), z(0.35)],
        [ex + eW * 0.25, eTop - 0.16, ez]]);
      box('steel', 0.025, 0.16, 0.03, tx + 0.075, ty - 0.07, tz);
      bolt(tx + 0.075, ty - 0.15, tz);
      if (stageLevel >= 2) {
        box('steel', 0.02, 0.02, 0.22, tx - 0.07, ty + 0.02, tz + 0.08);
        bolt(tx - 0.07, ty + 0.02, tz + 0.18);
      }
      var chargeR = 0.032 + stageLevel * 0.003;
      if (parts.intercooler) {
        hose(chargeR, [[tx, ty + 0.02, tz + 0.09], [x(0.47), under(0.45, 0.1), z(0.48)],
          [x(0.42), under(0.7, 0.14), z(0.72)], [x(0.4), under(0.84, 0.16), z(0.84)]],
          stageLevel >= 2 ? 'alloy' : 'blue');
      } else {
        hose(chargeR, [[tx, ty + 0.02, tz + 0.09], [x(0.47), under(0.45, 0.1), z(0.48)],
          [x(0.15), under(0.32, 0.08), z(0.32)], [throttleX + 0.04, py + 0.02, pz]],
          stageLevel >= 2 ? 'alloy' : 'blue');
      }
      anchors.turbo = new THREE.Vector3(tx, ty, tz);
      if (stageLevel) anchors.stage = new THREE.Vector3(tx, ty + 0.055 + stageLevel * 0.004, tz);
    }

    /* The intercooler sits on the radiator support, with its own brackets
       and a outlet hose back to the throttle body. */
    var intercoolerLevel = level(parts, 'intercooler');
    if (intercoolerLevel) {
      var iy = under(0.96, 0.11), iz = z(0.955);
      var coreW = (1.0 + intercoolerLevel * 0.08) * W;
      var coreH = 0.15 + intercoolerLevel * 0.025;
      box('black', coreW, coreH, 0.03 + intercoolerLevel * 0.008, 0, iy - 0.08, iz);
      for (var q = 0; q <= 26 + intercoolerLevel * 8; q++) {
        box('alloy', 0.007, coreH, 0.045 + intercoolerLevel * 0.006,
          x(-0.48 + q * 0.96 / (26 + intercoolerLevel * 8)), iy - 0.08, iz);
      }
      [-1, 1].forEach(function (k) {
        can(intercoolerLevel === 2 ? 'red' : 'alloy', 0.045 + intercoolerLevel * 0.004,
          coreH + 0.01, x(k * 0.54), iy - 0.08, iz, 0, 0, 16);
        box('steel', 0.025, coreH + 0.08, 0.035, x(k * 0.62), iy - 0.1, iz + 0.025);
        bolt(x(k * 0.62), iy - 0.1 + coreH * 0.35, iz + 0.025);
        bolt(x(k * 0.62), iy - 0.1 - coreH * 0.35, iz + 0.025);
      });
      hose(0.032 + intercoolerLevel * 0.002,
        [[x(-0.54), iy - 0.01, iz], [x(-0.5), under(0.75, 0.09), z(0.72)],
          [ex - eW * 0.55, under(0.35, 0.07), z(0.33)], [throttleX + 0.04, py + 0.03, pz]],
        intercoolerLevel === 2 ? 'alloy' : 'blue');
      anchors.intercooler = new THREE.Vector3(0, iy, iz);
    }

    /* Hidden parts get a small sectioned assembly only while one of them is
       selected. It is local to the engine, not a second engine in the bay. */
    var internal = slot === 'cams' || slot === 'pistons' || slot === 'balancing';
    if (internal) {
      var camLevel = level(parts, 'cams'), pistonLevel = level(parts, 'pistons');
      var balanceLevel = level(parts, 'balancing');
      var sectionY = eTop + 0.025;
      box('black', eW * 0.84, 0.025, eD * 0.82, ex, sectionY, ez);
      box('alloy', eW * 0.8, 0.035, eD * 0.76, ex, sectionY + 0.028, ez);
      for (var b = 0; b < 4; b++) {
        var px = ex - eW * 0.3 + b * eW * 0.2;
        can('black', 0.038, 0.012, px, sectionY + 0.05, ez, 0, 0, 18);
        var pistonY = sectionY + 0.105 + (b % 2) * 0.018;
        can(pistonLevel ? 'steel' : 'alloy', 0.032 + pistonLevel * 0.002, 0.045,
          px, pistonY, ez, 0, 0, 18);
        can(pistonLevel === 2 ? 'red' : 'black', 0.033 + pistonLevel * 0.002, 0.008,
          px, pistonY + 0.025, ez, 0, 0, 18);
        pipe('steel', 0.008, [[px, pistonY - 0.022, ez],
          [px + eW * 0.025, sectionY + 0.025, ez + 0.018]]);
        /* The cam lobes and the valves below them. */
        [-1, 1].forEach(function (k) {
          var camZ = ez + k * eD * 0.23;
          can(camLevel ? 'steel' : 'cast', 0.025 + camLevel * 0.005, 0.018,
            px, sectionY + 0.22, camZ, 0, Math.PI / 2, 14);
          pipe('steel', 0.005, [[px, sectionY + 0.2, camZ], [px, sectionY + 0.07, camZ]]);
          can('alloy', 0.014, 0.035, px, sectionY + 0.12, camZ, 0, 0, 12);
        });
        box(balanceLevel ? 'steel' : 'cast', 0.045, 0.035, 0.07,
          px, sectionY + 0.005, ez + (b % 2 ? 0.035 : -0.035), 0, 0, b * 0.35);
        if (balanceLevel) can('black', 0.008, 0.04, px, sectionY + 0.005, ez, 0, Math.PI / 2, 10);
      }
      [-1, 1].forEach(function (k) {
        can('steel', 0.012, eW * 0.76, ex, sectionY + 0.22, ez + k * eD * 0.23,
          0, Math.PI / 2, 14);
      });
      can('steel', 0.018, eW * 0.8, ex, sectionY + 0.005, ez, 0, Math.PI / 2, 16);
      anchors.cams = new THREE.Vector3(ex, sectionY + 0.22, ez - eD * 0.23);
      anchors.pistons = new THREE.Vector3(ex, sectionY + 0.11, ez);
      anchors.balancing = new THREE.Vector3(ex, sectionY + 0.005, ez);
    } else {
      /* The camera still has a sensible fallback before a section is built. */
      anchors.cams = new THREE.Vector3(ex, eTop + 0.03, ez - eD * 0.2);
      anchors.pistons = new THREE.Vector3(ex, eTop + 0.03, ez);
      anchors.balancing = new THREE.Vector3(ex, eTop - 0.08, ez);
    }

    var group = new THREE.Group();
    group.name = 'engine-upgrades';
    Object.keys(bins).forEach(function (name) {
      var positions = [], normals = [];
      bins[name].forEach(function (g) {
        var p = g.attributes.position, n = g.attributes.normal;
        for (var j = 0; j < p.array.length; j++) positions.push(p.array[j]);
        if (n) for (var k = 0; k < n.array.length; k++) normals.push(n.array[k]);
        g.dispose();
      });
      var merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      var mesh = new THREE.Mesh(merged, material(name));
      mesh.name = 'upgrade-' + name;
      mesh.receiveShadow = true;
      group.add(mesh);
    });

    /* One fine outline, only for the current target. It does not recolour
       the whole material batch or add a light to the mobile scene. */
    var outlineAt = null, outlineSize = null;
    if (slot === 'filter') { outlineAt = anchors.filter; outlineSize = [filterW + 0.05, 0.2, filterD + 0.05]; }
    else if (slot === 'intake') { outlineAt = anchors.intake; outlineSize = [0.16, 0.16, 0.16]; }
    else if (slot === 'manifold') { outlineAt = anchors.manifold; outlineSize = [eW * 0.95, 0.18, eD * 0.65]; }
    else if (slot === 'ecu') { outlineAt = anchors.ecu; outlineSize = [0.27, 0.15, 0.22]; }
    else if (slot === 'turbo' && anchors.turbo) { outlineAt = anchors.turbo; outlineSize = [0.2, 0.2, 0.22]; }
    else if (slot === 'stage' && anchors.stage) { outlineAt = anchors.stage; outlineSize = [0.16, 0.14, 0.16]; }
    else if (slot === 'intercooler' && anchors.intercooler) {
      outlineAt = anchors.intercooler; outlineSize = [coreW + 0.08, coreH + 0.08, 0.12];
    } else if (internal) {
      outlineAt = anchors[slot];
      outlineSize = slot === 'cams' ? [eW * 0.86, 0.14, eD * 0.65] :
        slot === 'pistons' ? [eW * 0.78, 0.18, eD * 0.35] : [eW * 0.86, 0.12, eD * 0.3];
    }
    if (outlineAt && outlineSize) {
      var edge = new THREE.EdgesGeometry(new THREE.BoxGeometry(outlineSize[0], outlineSize[1], outlineSize[2]));
      var line = new THREE.LineSegments(edge, ink());
      line.name = 'target-' + slot;
      line.position.copy(outlineAt);
      line.renderOrder = 4;
      group.add(line);
      group.userData.outline = line;
    }
    group.userData.anchors = anchors;
    group.userData.cutaway = internal;
    return group;
  }

  return { build: build, level: level };
})();
