/* Real Car — road network geometry builder.
 *
 * RC.roads = { build(graph) -> THREE.Group, widths }
 *
 * build(graph) reads a road graph of the shape RC.data.graph produces
 * ({ nodes: { id: {x, z, class} }, edges: [{a, b, class, oneWay}] }) —
 * pass it explicitly or omit it to use RC.data.graph — and returns a
 * THREE.Group containing, in meters with +Y up:
 *
 * - one flat surface ribbon per edge, at y = 0.02, width per road class
 *   (map road-class table; the classes are built from the 3.5 m lane
 *   width): street 12, arterial 16, country 8, highway 17, ramp 6;
 * - one square intersection patch per junction node (nodes where roads
 *   actually cross or turn), slightly above the ribbons so joints join
 *   cleanly without z-fighting — turns and V-joints get 1.5x the widest
 *   incident road to cover the outer corner wedge, crossings 1.15x;
 * - curb/sidewalk strips raised 0.15 along street and arterial edges,
 *   stopped short of the intersection patches (corner radius);
 * - 1 m gravel shoulder ribbons along country edges.
 *
 * Plain materials only — texturing is the world integration's job via
 * RC.textures. Materials are created fresh on every build call.
 * Meshes are tagged in userData (kind, edge/node, class, width) so
 * consumers can find them. Ramp edges are drawn as straight ribbons
 * between their nodes; smoothing ramp chains into curves is an
 * integration refinement.
 *
 * Classic script, self-registers on window.RC, touches THREE only inside
 * function bodies. No external assets.
 */
window.RC = window.RC || {};
RC.roads = RC.roads || {};

RC.roads = (function () {
  'use strict';

  var SURFACE_Y = 0.02;   // road surface height (map conventions)
  var PATCH_Y = 0.025;    // intersection patches sit just above ribbons
  var SHOULDER_Y = 0.021;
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

    /* does a node need an intersection patch? yes when roads cross or
       turn there; no for dead ends and straight same-class pass-throughs */
    function needsPatch(id) {
      var list = incident[id] || [];
      if (list.length < 2) return false;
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
      /* turns and V-joints (2 incident edges) need the wider patch to
         cover the outer corner wedge; crossings (3+ edges) only need a
         slight margin over the crossing box */
      var list = incident[id] || [];
      var w = nodeWidth[id] || WIDTHS.street;
      return list.length <= 2 ? w * 1.5 : w * 1.15;
    }

    var counts = { surfaces: 0, patches: 0, sidewalks: 0, shoulders: 0 };

    /* surfaces, sidewalks, shoulders */
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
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
        /* 1 m gravel shoulders at road level */
        for (var s2 = -1; s2 <= 1; s2 += 2) {
          var off2 = (w / 2 + SHOULDER_W / 2) * s2;
          var sh = ribbon(a.x, a.z, b.x, b.z, SHOULDER_W, SHOULDER_Y, shoulderMat, off2);
          if (sh) {
            sh.userData = { kind: 'shoulder', edge: [e.a, e.b], side: s2, class: cls };
            group.add(sh);
            counts.shoulders++;
          }
        }
      }
    }

    /* intersection patches */
    for (var id in nodes) {
      if (!needsPatch(id)) continue;
      var n = nodes[id];
      var side = patchSide(id);
      /* color by the widest incident road class */
      var bestCls = 'street';
      var bestW = 0;
      var list = incident[id] || [];
      for (i = 0; i < list.length; i++) {
        var ew = widthOf(list[i].edge.class);
        if (ew > bestW) { bestW = ew; bestCls = list[i].edge.class; }
      }
      var patch = boxAt(side, 0.02, side, matFor(bestCls),
        n.x, PATCH_Y - 0.01, n.z, 0);
      patch.userData = { kind: 'intersection', node: id, size: side, class: bestCls };
      group.add(patch);
      counts.patches++;
    }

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
