/* Real Car — road network geometry builder.
 *
 * RC.roads = { build(graph) -> THREE.Group, widths }
 *
 * build(graph) reads a road graph of the shape RC.data.graph produces
 * ({ nodes: { id: {x, z, class} }, edges: [{a, b, class, oneWay}] }) —
 * pass it explicitly or omit it to use RC.data.graph — and returns a
 * THREE.Group containing, in meters with +Y up:
 *
 * - one flat surface ribbon per non-ramp edge, at y = 0.02, width per
 *   road class (map road-class table; the classes are built from the
 *   3.5 m lane width): street 12, arterial 16, country 8, highway 17,
 *   ramp 6;
 * - ramp edges drawn as smooth curves, not straight segments (map
 *   road-class spec: "draw a smooth curve, radius >= 40 m, from the
 *   highway edge lane to the country road end through the ramp mid
 *   node"): each loop uses two 40 m bends and straight approaches
 *   tangent to the right-hand lanes. The mid node identifies the
 *   outside of the loop, 10 m inside the new crest.
 *   Height hierarchy keeps every overlap coplanar-safe: road surfaces
 *   y = 0.02 < shoulders 0.021 < ramp arcs 0.022 < patches 0.025, so
 *   the merge overlaps (arc over highway/country surface, arc over
 *   shoulder line, patch over arc end) never z-fight. A chain whose
 *   nodes are not cocircular, or a stray ramp edge, falls back to a
 *   straight ribbon at y = 0.02;
 * - one square intersection patch per junction node (nodes where roads
 *   actually cross or turn), side = the widest incident road width —
 *   the box between centerlines per the map road-class spec ("the
 *   crossing roads' surfaces overlap in the box between centerlines")
 *   — centered on the node, top at y = 0.025 just above the ribbons
 *   so joints join cleanly without z-fighting. No overshoot multipliers:
 *   the patch edge aligns with the widest road's edges, so no dark
 *   pavement bulges onto grass. Ramp mid nodes get no patch — the arc
 *   passes smoothly through them, there is no V-joint;
 * - curb/sidewalk strips raised 0.15 along street and arterial edges.
 *   Trim is side-aware: a strip end stops short of the patch
 *   only when a crossing arm leaves the node toward that strip's side;
 *   otherwise it runs to the node center to meet the continuing strip.
 *   The old unconditional trim left 26 outer-ring ends dead-ending on
 *   grass because the patch never reaches the strip offset;
 * - corner curbs (map-layout sec.4 "corner radius ~8 m curbs,
 *   visual only"): where two untrimmed perpendicular strip ends meet
 *   at a node, a raised quarter-annulus of sidewalk centered on the
 *   node (inner radius = wider road half-width, outer = inner + 3 m,
 *   with top face, side walls and end caps like the box sidewalks)
 *   fills the corner gap; where a collinear country road continues
 *   past a node with no connecting sidewalk, the strip runs straight
 *   past the node (negative trim = patch half) to where the country
 *   road's surface begins;
 * - 1 m gravel shoulder ribbons along country edges, stopped short of
 *   the junction patches like the sidewalks, so no shoulder strip
 *   pokes onto the crossing road's pavement at corners;
 *
 * Plain materials only — texturing is the world integration's job via
 * RC.textures. Materials are created fresh on every build call.
 * Meshes are tagged in userData (kind, edge/edges/node, class, width;
 * arc meshes also carry arc {x, z, radius} and oneWay) so consumers
 * can find them. The graph itself is never modified — this file only
 * draws it.
 *
 * Z-fighting fix (T-131, godly M-1473): the road surface at y = 0.02
 * z-fought the ground plane at y = 0 under software rendering — the
 * depth buffer could not resolve the 2 cm gap, so the road randomly
 * lost the depth tie and grass rendered through the pavement. Fixed
 * with polygonOffset (factor -2, units -4) applied via an onBeforeRender
 * hook on every road mesh: world.js textureRoads() replaces the build-
 * time materials, so the offset must be applied at draw time to
 * whichever material is current. This is the standard polygonOffset
 * fix; raising SURFACE_Y was rejected because RC.roads.surfaceY is a
 * map convention other consumers read.
 *
 * Classic script, self-registers on window.RC, touches THREE only inside
 * function bodies. No external assets.
 */
window.RC = window.RC || {};
RC.roads = RC.roads || {};

RC.roads = (function () {
  'use strict';

  var SURFACE_Y = 0.02;   // road surface height (map conventions)
  var SHOULDER_Y = 0.021; // gravel shoulders, 1 mm above surfaces
  var RAMP_Y = 0.022;     // ramp arcs above shoulders, below patches
  var PATCH_Y = 0.025;    // intersection patches sit just above all
  var SIDEWALK_W = 3;     // sidewalk width (map road-class table)
  var SIDEWALK_H = 0.15;  // raised sidewalk / curb height
  var SHOULDER_W = 1;     // country gravel shoulder width

  var WIDTHS = { street: 12, arterial: 16, country: 8, highway: 17, ramp: 6 };
  var COLORS = {
    street: 0x3a3a3e,
    arterial: 0x2e2e34,
    country: 0x55524a,
    highway: 0x2a2a30,
    ramp: 0x44444a,
    sidewalk: 0x9a9a94,
    shoulder: 0x8a8578
  };

  function widthOf(cls) {
    return WIDTHS[cls] || WIDTHS.street;
  }

  function lambert(color, extra) {
    var params = { color: color, side: THREE.DoubleSide };
    if (extra) for (var k in extra) params[k] = extra[k];
    return new THREE.MeshLambertMaterial(params);
  }

  /* Z-fighting fix (T-131, godly M-1473): the road surface at y = 0.02
   * z-fights the ground plane at y = 0 under software rendering — the
   * depth buffer cannot reliably resolve the 2 cm gap at the chase
   * camera's near/far (0.1 / 700), so the road randomly loses the depth
   * tie and grass renders through the pavement.
   *
   * world.js textureRoads() replaces every road material with its own
   * MeshStandardMaterial after build() returns, so a polygonOffset set
   * on the build-time material is discarded. Instead each road mesh
   * carries an onBeforeRender hook that applies polygonOffset to
   * whatever material is current at draw time — this survives the
   * material swap. Factor -2 / units -4 biases road depth toward the
   * camera so the road always wins against the ground; the same values
   * on every road layer preserve the y-separation hierarchy between
   * road elements (surface 0.02 < shoulder 0.021 < ramp 0.022 < patch
   * 0.025). */
  function applyZFix(mesh) {
    mesh.onBeforeRender = function (renderer, scene, camera, geometry, material) {
      if (material && !material.polygonOffset) {
        material.polygonOffset = true;
        material.polygonOffsetFactor = -2;
        material.polygonOffsetUnits = -4;
        material.needsUpdate = true;
      }
    };
    return mesh;
  }

  /* Flat quad ribbon from (ax,az) to (bx,bz), width w, at height y,
     shifted sideways by offset (positive = left of a->b). */
  function ribbon(ax, az, bx, bz, w, y, material, offset) {
    var dx = bx - ax;
    var dz = bz - az;
    var len = Math.sqrt(dx * dx + dz * dz);
    if (len < 0.001) return null;
    var nx = -dz / len;
    var nz = dx / len;
    var hw = w / 2;
    var off = offset || 0;
    var ox = nx * off;
    var oz = nz * off;
    var geo = new THREE.BufferGeometry();
    var verts = new Float32Array([
      ax + nx * hw + ox, y, az + nz * hw + oz,
      ax - nx * hw + ox, y, az - nz * hw + oz,
      bx + nx * hw + ox, y, bz + nz * hw + oz,
      bx - nx * hw + ox, y, bz - nz * hw + oz
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setIndex([0, 2, 1, 1, 2, 3]);
    geo.computeVertexNormals();
    var mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  function boxAt(w, h, d, material, x, y, z, rotY) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    if (rotY) mesh.rotation.y = rotY;
    mesh.receiveShadow = true;
    return mesh;
  }

  /* Circle through three points; null when they are collinear. */
  function circumcircle(A, M, B) {
    var ax = A.x, az = A.z, mx = M.x, mz = M.z, bx = B.x, bz = B.z;
    var d = 2 * (ax * (mz - bz) + mx * (bz - az) + bx * (az - mz));
    if (Math.abs(d) < 1e-9) return null;
    var a2 = ax * ax + az * az, m2 = mx * mx + mz * mz, b2 = bx * bx + bz * bz;
    var ux = (a2 * (mz - bz) + m2 * (bz - az) + b2 * (az - mz)) / d;
    var uz = (a2 * (bx - mx) + m2 * (ax - bx) + b2 * (mx - ax)) / d;
    var r = Math.sqrt((ax - ux) * (ax - ux) + (az - uz) * (az - uz));
    if (!isFinite(r) || r < 0.001) return null;
    return { x: ux, z: uz, r: r };
  }

  /* Signed angle difference normalized to (-PI, PI]. */
  function angDiff(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a <= -Math.PI) a += 2 * Math.PI;
    return a;
  }

  /* Distance from P to the infinite line through A and B. */
  function distToLine(P, A, B) {
    var dx = B.x - A.x, dz = B.z - A.z;
    var len = Math.sqrt(dx * dx + dz * dz) || 1;
    return Math.abs((P.x - A.x) * dz - (P.z - A.z) * dx) / len;
  }

  /* Share distance along the road with traffic. A semicircle becomes
     two quarter turns joined across the crest, with straight ends.
     Other sweeps keep their original circular path. */
  function rampPath(circle, start, sweep) {
    var loop = Math.abs(Math.abs(sweep) - Math.PI) < 1e-6 && circle.r >= 40;
    var radius = loop ? 40 : circle.r;
    var lead = loop ? 20 : 0;
    var top = loop ? circle.r + 1.75 - radius : 0;
    var bend = Math.abs(sweep) * radius / 2;
    return { x: circle.x, z: circle.z, start: start, sweep: sweep,
      radius: radius, lead: lead, top: top, bend: bend, len: 2 * (lead + bend + top) };
  }

  function sampleRamp(path, d) {
    var sign = path.sweep < 0 ? -1 : 1;
    /* Measure from the nearer end, reversing the tangent on return. */
    var back = d > path.len / 2;
    var along = (back ? path.len - d : d) - path.lead;
    var angle = path.start + (back ? path.sweep : 0);
    var nx = Math.cos(angle), nz = Math.sin(angle);
    var dir = back ? -sign : sign;
    var turn = Math.max(0, Math.min(along, path.bend)) / path.radius;
    var cos = Math.cos(turn), sin = Math.sin(turn);
    var out = path.top + path.radius * cos - Math.max(0, along - path.bend);
    var forward = path.lead + path.radius * sin + Math.min(0, along);
    return {
      x: path.x + nx * out - dir * nz * forward,
      z: path.z + nz * out + dir * nx * forward,
      fx: sign * (-nz * cos - dir * nx * sin),
      fz: sign * (nx * cos - dir * nz * sin)
    };
  }

  function arcRibbon(path, w, y, material) {
    var segs = Math.max(16, 2 * Math.ceil(path.len / 6));
    var hw = w / 2;
    var verts = [];
    var idx = [];
    for (var i = 0; i <= segs; i++) {
      var sample = sampleRamp(path, path.len * i / segs);
      var px = sample.x, pz = sample.z;
      var nx = -sample.fz, nz = sample.fx;
      verts.push(px + nx * hw, y, pz + nz * hw);
      verts.push(px - nx * hw, y, pz - nz * hw);
      if (i < segs) {
        var a0 = 2 * i;
        idx.push(a0, a0 + 2, a0 + 1, a0 + 1, a0 + 2, a0 + 3);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  /* Raised annulus segment (curb corner): top face at y=h, outer and
     inner vertical walls down to y=0, and end caps — so the corner
     has the same side faces as the box sidewalks and no grass shows
     underneath when driving past. Built with ExtrudeGeometry so the
     winding is correct for FrontSide materials (world.js textureRoads
     swaps the build-time DoubleSide lambert for FrontSide standard).
     center {x,z}, inner/outer radii, from world angle thA sweeping
     `sweep` radians (signed; world angle 0 = +X, PI/2 = +Z). */
  function arcCurb(center, innerR, outerR, thA, sweep, h, material) {
    var segs = Math.max(8, Math.ceil(Math.abs(sweep) * outerR / 2));
    /* Shape XY plane maps to world XZ via rotateX(-PI/2): shape +Y
       becomes world -Z, so shape angle = -world angle. */
    var sa0 = -thA;
    var sa1 = -(thA + sweep);
    var shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, sa0, sa1, sweep > 0);
    shape.absarc(0, 0, innerR, sa1, sa0, sweep <= 0);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: false,
      curveSegments: segs
    });
    geo.rotateX(-Math.PI / 2);
    var mesh = new THREE.Mesh(geo, material);
    mesh.position.set(center.x, 0, center.z);
    mesh.receiveShadow = true;
    return mesh;
  }

  function build(graph) {
    graph = graph || (RC.data && RC.data.graph);
    if (!graph || !graph.nodes || !graph.edges) {
      throw new Error('RC.roads.build: a graph with nodes and edges is required');
    }

    /* fresh materials per call */
    var mats = {};
    function matFor(cls) {
      if (!mats[cls]) mats[cls] = lambert(COLORS[cls] || COLORS.street);
      return mats[cls];
    }
    var sidewalkMat = lambert(COLORS.sidewalk);
    var shoulderMat = lambert(COLORS.shoulder);

    var group = new THREE.Group();
    group.name = 'roads';

    var nodes = graph.nodes;
    var edges = graph.edges;

    /* incident edges per node, and each node's widest incident road */
    var incident = {};
    var nodeWidth = {};
    var i, e, a, b, cls, w;
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      w = widthOf(e.class);
      (incident[e.a] = incident[e.a] || []).push({ edge: e, dir: 1 });
      (incident[e.b] = incident[e.b] || []).push({ edge: e, dir: -1 });
      nodeWidth[e.a] = Math.max(nodeWidth[e.a] || 0, w);
      nodeWidth[e.b] = Math.max(nodeWidth[e.b] || 0, w);
    }

    /* a ramp mid node: class 'ramp', or every incident edge is a ramp —
       the arc passes smoothly through it, so it is no junction */
    function isRampMid(id) {
      var nd = nodes[id];
      if (nd && nd.class === 'ramp') return true;
      var list = incident[id] || [];
      if (!list.length) return false;
      for (var k = 0; k < list.length; k++) {
        if (list[k].edge.class !== 'ramp') return false;
      }
      return true;
    }

    /* does a node need an intersection patch? yes when roads cross or
       turn there; no for dead ends, straight same-class pass-throughs
       and ramp mid nodes (smooth arc, no V-joint) */
    function needsPatch(id) {
      var list = incident[id] || [];
      if (list.length < 2) return false;
      if (isRampMid(id)) return false;
      if (list.length > 2) return true;
      var e1 = list[0].edge;
      var e2 = list[1].edge;
      if (e1.class !== e2.class) return true;
      var n1 = nodes[e1.a === id ? e1.b : e1.a];
      var n2 = nodes[e2.a === id ? e2.b : e2.a];
      var n0 = nodes[id];
      var d1x = n1.x - n0.x, d1z = n1.z - n0.z;
      var d2x = n2.x - n0.x, d2z = n2.z - n0.z;
      var l1 = Math.sqrt(d1x * d1x + d1z * d1z) || 1;
      var l2 = Math.sqrt(d2x * d2x + d2z * d2z) || 1;
      var dot = (d1x * d2x + d1z * d2z) / (l1 * l2);
      return dot > -0.999; // not a straight pass-through
    }

    function patchSide(id) {
      /* the box between centerlines (map road-class spec): the widest
         incident road width, centered on the node — the patch edge
         aligns with the widest road's edges, zero bulge onto grass */
      return nodeWidth[id] || WIDTHS.street;
    }

    /* does an incident edge (other than skip) leave node id toward
       direction (dx, dz)? used for the side-aware sidewalk trim:
       a strip end trims only when a crossing arm leaves the node
       toward that strip's side, else it runs to the node center to
       meet the continuing strip (outer-ring dead-end fix) */
    function armTowardSide(id, skip, dx, dz) {
      var list = incident[id] || [];
      var n0 = nodes[id];
      if (!n0) return false;
      for (var k = 0; k < list.length; k++) {
        var e2 = list[k].edge;
        if (e2 === skip) continue;
        var other = nodes[e2.a === id ? e2.b : e2.a];
        if (!other) continue;
        var ddx = other.x - n0.x, ddz = other.z - n0.z;
        var dl = Math.sqrt(ddx * ddx + ddz * ddz) || 1;
        if ((ddx / dl) * dx + (ddz / dl) * dz > 0.5) return true;
      }
      return false;
    }

    /* does a country edge continue past node id in direction (dx,dz),
       with no street/arterial edge continuing the same way? used to
       run a sidewalk straight past the node to where the country
       road's surface begins, instead of stopping at the node center */
    function countryContinues(id, skip, dx, dz) {
      var list = incident[id] || [];
      var n0 = nodes[id];
      if (!n0) return false;
      var hasCountry = false;
      for (var k = 0; k < list.length; k++) {
        var e2 = list[k].edge;
        if (e2 === skip) continue;
        var other = nodes[e2.a === id ? e2.b : e2.a];
        if (!other) continue;
        var ddx = other.x - n0.x, ddz = other.z - n0.z;
        var dl = Math.sqrt(ddx * ddx + ddz * ddz) || 1;
        var dot = (ddx / dl) * dx + (ddz / dl) * dz;
        if (dot < 0.999) continue;
        if (e2.class === 'street' || e2.class === 'arterial') return false;
        if (e2.class === 'country') hasCountry = true;
      }
      return hasCountry;
    }

    var counts = { surfaces: 0, patches: 0, sidewalks: 0, shoulders: 0, rampArcs: 0, corners: 0 };

    /* surfaces, sidewalks, shoulders — non-ramp edges (ramps are
       drawn as arcs below) */
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      if (e.class === 'ramp') continue;
      a = nodes[e.a];
      b = nodes[e.b];
      if (!a || !b) continue;
      cls = e.class;
      w = widthOf(cls);

      var surface = ribbon(a.x, a.z, b.x, b.z, w, SURFACE_Y, matFor(cls), 0);
      if (surface) {
        surface.userData = { kind: 'surface', edge: [e.a, e.b], class: cls, width: w };
        group.add(surface);
        counts.surfaces++;
      }

      var dx = b.x - a.x;
      var dz = b.z - a.z;
      var len = Math.sqrt(dx * dx + dz * dz);
      if (len < 0.001) continue;
      var ux = dx / len;
      var uz = dz / len;
      var nx = -uz;
      var nz = ux;
      var rotY = Math.atan2(ux, uz);

      if (cls === 'street' || cls === 'arterial') {
        /* sidewalks raised 0.15, stopped short of the patches. Trim is
           side-aware: a strip end trims only when an arm leaves
           the node toward that strip's side; otherwise it runs to the
           node center to meet the continuing strip — the old
           unconditional trim left 26 outer-ring ends dead-ending on
           grass because the patch never reaches the strip offset. */
        for (var s = -1; s <= 1; s += 2) {
          var off = (w / 2 + SIDEWALK_W / 2) * s;
          var sdx = nx * s, sdz = nz * s;
          var trimA = armTowardSide(e.a, e, sdx, sdz) ? patchSide(e.a) / 2 : 0;
          var trimB = armTowardSide(e.b, e, sdx, sdz) ? patchSide(e.b) / 2 : 0;
          /* run straight past the node when a country road continues
             and no street/arterial edge does: negative trim extends
             the strip to where the country road's surface begins
             (past the patch), instead of stopping at the node center
             or bridging with a block that juts into the road */
          if (trimA === 0 && countryContinues(e.a, e, -ux, -uz)) {
            trimA = -patchSide(e.a) / 2;
          }
          if (trimB === 0 && countryContinues(e.b, e, ux, uz)) {
            trimB = -patchSide(e.b) / 2;
          }
          var stripLen = len - trimA - trimB;
          if (stripLen > 1) {
            var midT = trimA + stripLen / 2;
            var mx = a.x + ux * midT;
            var mz = a.z + uz * midT;
            var sw = boxAt(SIDEWALK_W, SIDEWALK_H, stripLen, sidewalkMat,
              mx + nx * off, SIDEWALK_H / 2, mz + nz * off, rotY);
            sw.userData = { kind: 'sidewalk', edge: [e.a, e.b], side: s, class: cls };
            group.add(sw);
            counts.sidewalks++;
          }
        }
      } else if (cls === 'country') {
        /* 1 m gravel shoulders at road level, stopped short of the
           junction patches like the sidewalks, so no shoulder strip
           pokes onto the crossing road's pavement at corners */
        var trimSA = needsPatch(e.a) ? patchSide(e.a) / 2 : 0;
        var trimSB = needsPatch(e.b) ? patchSide(e.b) / 2 : 0;
        var shLen = len - trimSA - trimSB;
        if (shLen > 1) {
          var saX = a.x + ux * trimSA, saZ = a.z + uz * trimSA;
          var sbX = b.x - ux * trimSB, sbZ = b.z - uz * trimSB;
          for (var s2 = -1; s2 <= 1; s2 += 2) {
            var off2 = (w / 2 + SHOULDER_W / 2) * s2;
            var sh = ribbon(saX, saZ, sbX, sbZ, SHOULDER_W, SHOULDER_Y, shoulderMat, off2);
            if (sh) {
              sh.userData = { kind: 'shoulder', edge: [e.a, e.b], side: s2, class: cls };
              group.add(sh);
              counts.shoulders++;
            }
          }
        }
      }
    }

    /* corner curbs (map-layout sec.4: "corner radius ~8 m curbs,
       visual only"): where two street/arterial edges meet at a node
       and both outward-facing sidewalk sides run untrimmed to the node
       center, the two strip ends are perpendicular and leave a corner
       gap on grass. Fill it with a quarter-arc annulus of sidewalk
       centered on the node — inner radius = the wider road's half
       width, outer = inner + SIDEWALK_W, so the arc ends land exactly
       on the two strip ends (center-line radius ~7.5 m street, the
       canon's ~8 m). Interior corners (both facing sides trimmed for
       the crossing road) are left to the patch, as before. */
    for (var nid in nodes) {
      var n0 = nodes[nid];
      var nList = [];
      var inc = incident[nid] || [];
      for (var k = 0; k < inc.length; k++) {
        var ek = inc[k].edge;
        if (ek.class === 'street' || ek.class === 'arterial') nList.push(ek);
      }
      if (nList.length < 2) continue;
      for (var p = 0; p < nList.length; p++) {
        for (var q = p + 1; q < nList.length; q++) {
          var e1 = nList[p], e2 = nList[q];
          var o1 = nodes[e1.a === nid ? e1.b : e1.a];
          var o2 = nodes[e2.a === nid ? e2.b : e2.a];
          if (!o1 || !o2) continue;
          var d1x = o1.x - n0.x, d1z = o1.z - n0.z;
          var d2x = o2.x - n0.x, d2z = o2.z - n0.z;
          var l1 = Math.sqrt(d1x * d1x + d1z * d1z) || 1;
          var l2 = Math.sqrt(d2x * d2x + d2z * d2z) || 1;
          d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
          /* collinear = straight pass-through, no corner */
          if (Math.abs(d1x * d2x + d1z * d2z) > 0.999) continue;
          /* edge normals in the a->b convention (same as sidewalk loop) */
          var e1a = nodes[e1.a], e1b = nodes[e1.b];
          var e1dx = e1b.x - e1a.x, e1dz = e1b.z - e1a.z;
          var e1l = Math.sqrt(e1dx * e1dx + e1dz * e1dz) || 1;
          var n1x = -e1dz / e1l, n1z = e1dx / e1l;
          var e2a = nodes[e2.a], e2b = nodes[e2.b];
          var e2dx = e2b.x - e2a.x, e2dz = e2b.z - e2a.z;
          var e2l = Math.sqrt(e2dx * e2dx + e2dz * e2dz) || 1;
          var n2x = -e2dz / e2l, n2z = e2dx / e2l;
          /* which side of e1 faces e2, and vice versa */
          var s1t = (n1x * d2x + n1z * d2z) >= 0 ? 1 : -1;
          var s2t = (n2x * d1x + n2z * d1z) >= 0 ? 1 : -1;
          /* the outward corner lies between the two away sides */
          var f1x = n1x * -s1t, f1z = n1z * -s1t;
          var f2x = n2x * -s2t, f2z = n2z * -s2t;
          /* both away sides must run untrimmed (no arm toward them) */
          if (armTowardSide(nid, e1, f1x, f1z)) continue;
          if (armTowardSide(nid, e2, f2x, f2z)) continue;
          var w1 = widthOf(e1.class), w2 = widthOf(e2.class);
          var innerR = Math.max(w1, w2) / 2;
          var outerR = innerR + SIDEWALK_W;
          var th1 = Math.atan2(f1z, f1x);
          var th2 = Math.atan2(f2z, f2x);
          var sweep = angDiff(th2 - th1);
          if (Math.abs(sweep) > Math.PI * 0.95 || Math.abs(sweep) < 0.01) continue;
          var arc = arcCurb({ x: n0.x, z: n0.z }, innerR, outerR,
            th1, sweep, SIDEWALK_H, sidewalkMat);
          if (arc) {
            arc.userData = {
              kind: 'sidewalk', subkind: 'corner', node: nid,
              edges: [[e1.a, e1.b], [e2.a, e2.b]]
            };
            group.add(arc);
            counts.corners++;
          }
        }
      }
    }

    /* ramp chains: maximal walks of ramp edges, following the one-way
       directions, from a non-ramp node through the ramp mid nodes to
       the next non-ramp node */
    var consumed = {};
    function rampOut(id) {
      var out = [];
      for (var k = 0; k < edges.length; k++) {
        var ek = edges[k];
        if (ek.class !== 'ramp' || consumed[k]) continue;
        if (ek.a === id) out.push({ idx: k, to: ek.b });
        else if (ek.b === id && !ek.oneWay) out.push({ idx: k, to: ek.a });
      }
      return out;
    }

    var chains = [];
    for (var id in nodes) {
      if (isRampMid(id)) continue;
      var outs = rampOut(id);
      for (var oi = 0; oi < outs.length; oi++) {
        if (consumed[outs[oi].idx]) continue;
        var chain = [id];
        var step = outs[oi];
        while (step) {
          consumed[step.idx] = true;
          chain.push(step.to);
          if (!isRampMid(step.to)) break;
          var nexts = rampOut(step.to);
          step = nexts.length ? nexts[0] : null;
        }
        if (chain.length >= 2) chains.push(chain);
      }
    }
    /* stray ramp edges no walk reached: straight fallback chains */
    for (i = 0; i < edges.length; i++) {
      if (edges[i].class === 'ramp' && !consumed[i]) {
        consumed[i] = true;
        chains.push([edges[i].a, edges[i].b]);
      }
    }

    function straightChain(chain) {
      for (var c = 0; c + 1 < chain.length; c++) {
        var ea = nodes[chain[c]], eb = nodes[chain[c + 1]];
        if (!ea || !eb) continue;
        var seg = ribbon(ea.x, ea.z, eb.x, eb.z, widthOf('ramp'), SURFACE_Y, matFor('ramp'), 0);
        if (seg) {
          seg.userData = { kind: 'surface', edge: [chain[c], chain[c + 1]], class: 'ramp', width: widthOf('ramp') };
          group.add(seg);
          counts.surfaces++;
        }
      }
    }

    for (var ci = 0; ci < chains.length; ci++) {
      var ch = chains[ci];
      if (ch.length < 3) { straightChain(ch); continue; }
      var A = nodes[ch[0]];
      var B = nodes[ch[ch.length - 1]];
      if (!A || !B) { straightChain(ch); continue; }
      /* circle through the endpoints and the mid farthest from the
         chord; every mid must lie on it and inside the sweep */
      var mids = ch.slice(1, ch.length - 1);
      var M = mids[0];
      var bestD = -1;
      for (var mi = 0; mi < mids.length; mi++) {
        var dd = distToLine(nodes[mids[mi]], A, B);
        if (dd > bestD) { bestD = dd; M = nodes[mids[mi]]; }
      }
      var circle = circumcircle(A, M, B);
      var thA = circle ? Math.atan2(A.z - circle.z, A.x - circle.x) : 0;
      var thM = circle ? Math.atan2(M.z - circle.z, M.x - circle.x) : 0;
      var thB = circle ? Math.atan2(B.z - circle.z, B.x - circle.x) : 0;
      var sweep = circle ? angDiff(thM - thA) + angDiff(thB - thM) : 0;
      var ok = !!circle && Math.abs(sweep) > 0.01;
      if (ok) {
        var s1 = angDiff(thM - thA);
        if (s1 * sweep <= 0 || Math.abs(s1) > Math.abs(sweep) + 1e-9) ok = false;
      }
      if (ok) {
        for (var mj = 0; mj < mids.length; mj++) {
          var P = nodes[mids[mj]];
          var dp = Math.sqrt((P.x - circle.x) * (P.x - circle.x) + (P.z - circle.z) * (P.z - circle.z));
          var thP = Math.atan2(P.z - circle.z, P.x - circle.x);
          var sp = angDiff(thP - thA);
          if (Math.abs(dp - circle.r) > 0.75 || sp * sweep <= 0 || Math.abs(sp) > Math.abs(sweep) + 1e-9) {
            ok = false;
            break;
          }
        }
      }
      if (!ok) { straightChain(ch); continue; }

      var path = rampPath(circle, thA, sweep);
      var arc = arcRibbon(path, widthOf('ramp'), RAMP_Y, matFor('ramp'));
      var chainEdges = [];
      for (var ce = 0; ce + 1 < ch.length; ce++) chainEdges.push([ch[ce], ch[ce + 1]]);
      /* oneWay: every edge of the chain is one-way in the walk direction */
      var allOneWay = true;
      for (var oi2 = 0; oi2 < chainEdges.length; oi2++) {
        var ee = null;
        for (var ej = 0; ej < edges.length; ej++) {
          if (edges[ej].class === 'ramp' &&
              ((edges[ej].a === chainEdges[oi2][0] && edges[ej].b === chainEdges[oi2][1]) ||
               (edges[ej].a === chainEdges[oi2][1] && edges[ej].b === chainEdges[oi2][0]))) {
            ee = edges[ej];
            break;
          }
        }
        if (!ee || !ee.oneWay) { allOneWay = false; break; }
      }
      arc.userData = {
        kind: 'surface',
        edges: chainEdges,
        nodes: ch.slice(),
        class: 'ramp',
        width: widthOf('ramp'),
        oneWay: allOneWay,
        arc: { x: circle.x, z: circle.z, radius: circle.r }
      };
      group.add(arc);
      counts.surfaces += chainEdges.length;
      counts.rampArcs++;
    }

    /* intersection patches */
    for (var pid in nodes) {
      if (!needsPatch(pid)) continue;
      var n = nodes[pid];
      var side = patchSide(pid);
      /* color by the widest incident road class */
      var bestCls = 'street';
      var bestW = 0;
      var list = incident[pid] || [];
      for (i = 0; i < list.length; i++) {
        var ew = widthOf(list[i].edge.class);
        if (ew > bestW) { bestW = ew; bestCls = list[i].edge.class; }
      }
      var patch = boxAt(side, 0.02, side, matFor(bestCls),
        n.x, PATCH_Y - 0.01, n.z, 0);
      patch.userData = { kind: 'intersection', node: pid, size: side, class: bestCls };
      group.add(patch);
      counts.patches++;
    }

    /* Apply the z-fighting fix to every road mesh. The onBeforeRender
     * hook survives world.js replacing the materials. */
    group.traverse(function (o) {
      if (o.isMesh) applyZFix(o);
    });

    group.userData = { counts: counts, edgeCount: edges.length, nodeCount: Object.keys(nodes).length };
    return group;
  }

  return {
    build: build,
    rampPath: rampPath,
    sampleRamp: sampleRamp,
    widths: WIDTHS,
    surfaceY: SURFACE_Y,
    sidewalkHeight: SIDEWALK_H
  };
})();
