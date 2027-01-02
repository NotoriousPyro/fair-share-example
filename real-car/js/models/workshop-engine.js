/* Real Car — what is under the bonnet, built only while the workshop looks
 * there. It is fitted to the opening the car's own bonnet leaves, so every
 * model gets a bay of its size. The shell (tub, walls, towers, scuttle) and
 * the reference points are built here; the hardware bolted into it — shaped
 * castings, pulleys, hoses, bottles, the harness — is built by
 * workshop-engine-detail.js from these same reference points.
 *
 * RC.models.workshopEngine.build(bay, parts, slot) -> THREE.Group
 *   bay    { half, cowl, nose, top(z), edge(z), side(z) }  the opening, in the
 *          car model's metres (-Z ahead): the height of the bonnet's crown and
 *          of its side edge over it, and how far out that edge is
 *   parts  the fitted or proposed slot map
 *   slot   the selected catalogue slot, for its outline or internal view
 *   userData.anchors  name -> Vector3 in the same metres: engine, cooling,
 *          battery, fluids and the selected hardware's component anchors
 *   userData.selection  slot -> { box: Box3, face: Vector3 } of that hardware
 *
 * RC.models.workshopEngine.kit(bay) -> shapes to build a bay with; what is
 *   put between select(slot, ...) and select() is measured, and target(slot)
 *   -> { box, edges: [x, y, z, ...] line ends along its shapes } or undefined */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopEngine = (function () {
  'use strict';

  var LOOK = {
    paint: [0x343a42, 0.55, 0.4], felt: [0x34363a, 1, 0], black: [0x17191c, 0.62, 0.1],
    plastic: [0x2b2f35, 0.38, 0.15], rubber: [0x101010, 0.85, 0], alloy: [0xaeb4ba, 0.42, 0.85],
    cast: [0x767b80, 0.68, 0.7], steel: [0xd6dade, 0.25, 0.95], red: [0xb3201a, 0.4, 0.1],
    yellow: [0xf0b712, 0.4, 0.1], blue: [0x1766c4, 0.35, 0.1], coolant: [0xd8506e, 0.25, 0],
    bottle: [0xd9dcd6, 0.22, 0], brass: [0xb08a4a, 0.35, 0.9], heat: [0x8d7c68, 0.5, 0.85]
  };
  var materials = null;
  var WALLS = 6;          /* pieces along each side of the bay */

  function material(name) {
    if (!materials) materials = {};
    if (!materials[name]) {
      var l = LOOK[name];
      materials[name] = new THREE.MeshStandardMaterial({ color: l[0], roughness: l[1], metalness: l[2] });
      materials[name].name = 'bay-' + name;
      /* the work lamp over an open bay: the car's own flanks shade it */
      materials[name].emissive.setHex(l[0]).multiplyScalar(0.28);
    }
    return materials[name];
  }

  /* What a bay is built with: shapes placed in it, welded by finish() into
     one mesh for each material, named prefix-material, added to group. */
  function kit(bay) {
    var bins = {}, targets = {}, selected = [];

    /* the lines along a shape's creases; fins and bolt heads would only
       turn an outline into a blot */
    function trace(g, target) {
      g.computeBoundingBox();
      target.box.union(g.boundingBox);
      var size = g.boundingBox.getSize(new THREE.Vector3()).toArray().sort(function (a, b) { return a - b; });
      if (size[0] < 0.012 || size[1] < 0.02) return;
      var edges = new THREE.EdgesGeometry(g, 40);
      Array.prototype.push.apply(target.edges, edges.attributes.position.array);
      edges.dispose();
    }
    function select() { selected = Array.prototype.slice.call(arguments); }
    var W = bay.half, L = bay.cowl - bay.nose;

    /* one mesh for each material */
    function put(name, geometry, x, y, z, rx, ry, rz) {
      var g = geometry.index ? geometry.toNonIndexed() : geometry;
      if (g !== geometry) geometry.dispose();
      var m = new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
        new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      selected.forEach(function (slot) {
        trace(g, targets[slot] || (targets[slot] = { box: new THREE.Box3(), edges: [] }));
      });
      (bins[name] = bins[name] || []).push(g);
    }
    function box(name, w, h, d, x, y, z, rx, ry, rz) {
      put(name, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
    }
    function can(name, r, h, x, y, z, rx, rz, sides, r2) {
      put(name, new THREE.CylinderGeometry(r2 === undefined ? r : r2, r, h, sides || 18), x, y, z, rx, 0, rz);
    }
    function pipe(name, r, points, closed) {
      var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
        return new THREE.Vector3(p[0], p[1], p[2]);
      }), !!closed);
      put(name, new THREE.TubeGeometry(curve, points.length * 10, r, 10, !!closed));
      return curve;
    }
    /* a worm-drive clip round a hose, a little way along it */
    function clamp(curve, t, r) {
      var p = curve.getPointAt(t), dir = curve.getTangentAt(t);
      var ring = new THREE.TorusGeometry(r, 0.005, 6, 18);
      ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
      put('steel', ring, p.x, p.y, p.z);
      box('steel', 0.012, 0.012, 0.012, p.x, p.y + r + 0.004, p.z);
    }
    function hose(r, points, name) {
      var c = pipe(name || 'rubber', r, points);
      clamp(c, 0.07, r + 0.002);
      clamp(c, 0.93, r + 0.002);
    }
    function bolt(x, y, z) {
      can('steel', 0.012, 0.012, x, y + 0.006, z, 0, 0, 6);
      can('black', 0.017, 0.004, x, y, z, 0, 0, 12);
    }
    /* across -1..1, along 0 (cowl) .. 1 (nose) */
    function x(u) { return u * W; }
    function z(v) { return bay.cowl - v * L; }
    /* `down` metres under the bonnet */
    function under(v, down) { return bay.top(z(v)) - down; }
    function finish(group, prefix) {
      Object.keys(bins).forEach(function (name) {
        var positions = [], normals = [];
        bins[name].forEach(function (g) {
          Array.prototype.push.apply(positions, g.attributes.position.array);
          Array.prototype.push.apply(normals, g.attributes.normal.array);
          g.dispose();
        });
        var merged = new THREE.BufferGeometry();
        merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        var mesh = new THREE.Mesh(merged, material(name));
        mesh.name = prefix + '-' + name;
        mesh.receiveShadow = true;
        group.add(mesh);
      });
    }
    return { W: W, L: L, put: put, box: box, can: can, pipe: pipe, hose: hose, bolt: bolt,
      x: x, z: z, under: under, finish: finish, select: select,
      side: bay.side, edge: bay.edge, top: bay.top, bay: bay,
      front: bay.front || function () { return bay.nose; },
      target: function (slot) { return targets[slot]; } };
  }

  function build(bay, parts, slot) {
    parts = parts || {};
    var k = kit(bay), anchors = {};
    var box = k.box, can = k.can, bolt = k.bolt;
    var x = k.x, z = k.z, under = k.under, W = k.W, L = k.L;
    var floor = Math.min(under(0, 0), under(0.5, 0), under(1, 0)) - 0.4;
    bay.floorY = floor;

    /* the pieces along each side: they overlap their neighbours but never
       reach past the opening, and the narrower end of each decides */
    var front = k.front, pieces = [];
    for (var i = 0; i < WALLS; i++) {
      var z0 = Math.min(z(i / WALLS) + 0.005, bay.cowl),
        z1 = Math.max(z((i + 1) / WALLS) - 0.005, bay.nose);
      var w = Math.min(bay.side(z0), bay.side(z1)),
        e = Math.min(bay.edge(z0), bay.edge(z1));
      /* the front end stops at the real skin over the piece's outer corners,
         which a rounded nose draws back by height and by side */
      var cx = Math.min(w * 0.965, w - 0.014), wy = e - 0.05, zf = bay.nose;
      [-1, 1].forEach(function (s) {
        zf = Math.max(zf, front(s * (w + 0.0125), wy), front(s * (w + 0.0125), floor),
          front(s * (w + 0.0125), (floor + wy) / 2),
          front(s * (cx + 0.025), wy + 0.012), front(s * (cx + 0.017), wy + 0.018));
      });
      z1 = Math.max(z1, zf + 0.008);
      if (z0 - z1 < 0.02) continue;
      pieces.push([z0, z1, w, e]);
    }
    /* the tub: nothing is seen through it. Its floor follows the walls, so
       its front corners stay inside the nose instead of squaring off at
       the bay's widest point */
    pieces.forEach(function (p) {
      box('paint', 2 * (p[2] + 0.0125), 0.02, p[0] - p[1], 0, floor, (p[0] + p[1]) / 2);
    });
    [-1, 1].forEach(function (s) {
      /* the walls keep inside the bonnet's edge all the way to the nose */
      pieces.forEach(function (p) {
        var long = p[0] - p[1], zc = (p[0] + p[1]) / 2;
        var wx = s * p[2];
        var wy = p[3] - 0.05, h = Math.max(0.02, wy - floor);
        box('paint', 0.025, h, long, wx, floor + h / 2, zc);
        /* the channel tucks in where the nose narrows, so its outer edge
           stays inside the paint */
        var cx = s * Math.min(p[2] * 0.965, p[2] - 0.014);
        box('black', 0.05, 0.012, long, cx, floor + h, zc);
        bolt(cx, floor + h + 0.006, zc);
      });
      /* strut tower with its three nuts */
      var ty = under(0.22, 0.12);
      can('paint', 0.13, ty - floor, x(s * 0.8), (ty + floor) / 2, z(0.22), 0, 0, 24, 0.095);
      can('black', 0.055, 0.025, x(s * 0.8), ty + 0.012, z(0.22));
      can('steel', 0.018, 0.03, x(s * 0.8), ty + 0.035, z(0.22), 0, 0, 6);
      [0, 2.1, 4.2].forEach(function (a) {
        bolt(x(s * 0.8) + Math.cos(a) * 0.075, ty, z(0.22) + Math.sin(a) * 0.075);
      });
    });
    var fire = under(0, 0.03) - floor;
    box('felt', 2 * W, fire, 0.025, 0, floor + fire / 2, bay.cowl - 0.012);
    box('black', 2 * W, 0.03, 0.09, 0, under(0.03, 0.05), z(0.04));              /* cowl panel */
    for (var s = -14; s <= 14; s++) box('paint', 0.012, 0.006, 0.06, s * W / 16, under(0.03, 0.033), z(0.04));

    /* the hardware, shaped by the detail module from these reference points */
    var D = RC.models.workshopEngineDetail;
    var rTop = under(0.93, 0.09), rH = rTop - floor - 0.04, rY = floor + 0.04 + rH / 2, rz = z(0.9);
    var eTop = under(0.46, 0.085), ex = x(-0.04), ez = z(0.45);
    var eW = Math.min(0.62, 1.05 * W), eD = Math.min(0.36, 0.44 * L);
    var eng = { ex: ex, ez: ez, eTop: eTop, eW: eW, eD: eD };
    var ky = under(0.76, 0.11), qy = under(0.58, 0.12), hy = under(0.07, 0.085);

    rz = D.radiator(k, { W: W, floor: floor, rTop: rTop, rH: rH, rY: rY, rz: rz,
      fanX: x(0.1), fanY: rY, fanZ: z(0.79), fanR: Math.min(0.15, rH * 0.42),
      engine: eng, bay: bay, front: front, x: x, z: z, under: under }) || rz;
    /* the cooler ahead of it fits between this face and the skin */
    bay.radiatorFront = rz - 0.01;
    anchors.cooling = new THREE.Vector3(0, rTop, rz);

    D.engine(k, { floor: floor, ex: ex, ez: ez, eTop: eTop, eW: eW, eD: eD });
    anchors.engine = new THREE.Vector3(ex, eTop, ez);

    D.belt(k, { bx: ex + eW * 0.5 + 0.035, ex: ex, eW: eW,
      wheels: [[eTop - 0.17, ez + eD * 0.27, 0.06], [eTop - 0.06, ez - eD * 0.2, 0.045],
        [eTop - 0.2, ez - eD * 0.38, 0.07]] });

    D.battery(k, { qx: x(0.72), qy: qy, qz: z(0.58), W: W, L: L, floor: floor,
      bay: bay, x: x, z: z, under: under });
    anchors.battery = new THREE.Vector3(x(0.72), qy, z(0.58));

    D.fluids(k, { ky: ky, wy: under(0.82, 0.15), my: under(0.1, 0.11), mx: x(-0.5),
      hy: hy, floor: floor, W: W, L: L, bay: bay, rTop: rTop, rz: rz, front: front,
      x: x, z: z, under: under });
    anchors.fluids = new THREE.Vector3(x(0.72), ky, z(0.79));

    D.harness(k, { hy: hy, eTop: eTop, ex: ex, ez: ez, eW: eW, eD: eD, floor: floor,
      x: x, z: z, under: under });

    var group = new THREE.Group();
    group.name = 'engine-bay';
    k.finish(group, 'bay');
    var upgrades = RC.models.workshopUpgrades.build(bay, parts, slot);
    group.add(upgrades);
    Object.keys(upgrades.userData.anchors).forEach(function (name) {
      anchors[name] = upgrades.userData.anchors[name];
    });
    group.userData.cutaway = upgrades.userData.cutaway;
    group.userData.outline = upgrades.userData.outline;
    group.userData.anchors = anchors;
    group.userData.selection = upgrades.userData.selection;
    return group;
  }

  return { build: build, kit: kit, material: material };
})();
