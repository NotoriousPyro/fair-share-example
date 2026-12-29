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
 *   node"): each maximal ramp chain — walking the one-way ramp edges
 *   from a non-ramp node through the ramp mid nodes to the next
 *   non-ramp node — is drawn as the arc of the circle through its
 *   nodes, sampled into a triangle-strip ribbon 6 m wide. This map's
 *   four chains are semicircles of radius 50 m (>= 40) centered
 *   (350,-300) and (350,300), passing exactly through RN1/RN2/RS1/RS2.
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
 * - curb/sidewalk strips raised 0.15 along street and arterial edges,
 *   stopped short of the intersection patches (corner radius);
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

  /* Sampled triangle-strip ribbon along a circular arc: center circle,
     from angle thA sweeping `sweep` radians (signed), width w, at
     height y. Endpoints land exactly on the arc's end points. */
  function arcRibbon(circle, thA, sweep, w, y, material) {
    var segs = Math.max(16, Math.ceil(Math.abs(sweep) * circle.r / 3));
    var sgn = sweep >= 0 ? 1 : -1;
    var hw = w / 2;
    var verts = [];
    var idx = [];
    for (var i = 0; i <= segs; i++) {
      var th = thA + sweep * i / segs;
      var px = circle.x + circle.r * Math.cos(th);
      var pz = circle.z + circle.r * Math.sin(th);
      /* travel tangent, then its perpendicular */
      var tx = -Math.sin(th) * sgn;
      var tz = Math.cos(th) * sgn;
      var nx = -tz;
      var nz = tx;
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

    var counts = { surfaces: 0, patches: 0, sidewalks: 0, shoulders: 0, rampArcs: 0 };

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
        /* sidewalks raised 0.15, stopped short of the patches */
        var trimA = patchSide(e.a) / 2;
        var trimB = patchSide(e.b) / 2;
        var stripLen = len - trimA - trimB;
        if (stripLen > 1) {
          var midT = trimA + stripLen / 2;
          var mx = a.x + ux * midT;
          var mz = a.z + uz * midT;
          for (var s = -1; s <= 1; s += 2) {
            var off = (w / 2 + SIDEWALK_W / 2) * s;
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

      var arc = arcRibbon(circle, thA, sweep, widthOf('ramp'), RAMP_Y, matFor('ramp'));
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
    widths: WIDTHS,
    surfaceY: SURFACE_Y,
    sidewalkHeight: SIDEWALK_H
  };
})();
