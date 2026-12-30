/* Real Car — js/world.js: the large connected map (city grid, country
 * farms, highway) and the RC.world interface its consumers use.
 *
 * Interface (plan.md): RC.world = {
 *   init(scene), startPose(), nearestRoad(pos), pointAt(t),
 *   lightState(id, dir?, atMs?), stopLineDist(nodeId, fromNodeId),
 *   graph, points, halfWidth, laneOffset,
 *   sampleCount, length }
 *
 * Built from the canonical data modules (all merged, classic scripts):
 *   RC.data.graph       road graph (58 nodes / 82 edges, map-layout.md
 *                       v2 sec.3) — also exported as RC.world.graph so the
 *                       HUD minimap draws the real map;
 *   RC.data.placements  every building/prop instance (sec.7/8/9);
 *   RC.data.pois        start pose, quest markers, respawns (sec.9);
 *   RC.data.atmosphere  sun/fog/ambient/sky values;
 *   RC.roads.build      road surface geometry (ribbons, intersection
 *                       patches, sidewalks, shoulders, ramp arcs);
 *   RC.textures         procedural canvas textures;
 *   RC.models.*         buildings, nature, street, vehicles factories.
 *
 * What this file adds on top of the data (all derived from map-layout.md
 * v2; section numbers below refer to it):
 *   - ground plane + gradient sky dome + tree-line backdrop beyond
 *     +/-550 (sec.1), with a gap where the highway passes; the low hill
 *     ring uses RC.models.backdrop.hillRidge when that model is loaded
 *     (fallback: simple stretched-sphere ridges), placed at +/-585 so
 *     the station and its tracks sit in front of the west line;
 *   - per-class road texturing of the RC.roads output (planar UVs baked
 *     per mesh; one material per road class per build — same-class meshes
 *     share it, so tinting one ribbon tints the whole class);
 *   - lane markings per road class (sec.4) and stop lines at city
 *     approaches (sec.6), merged into two draw calls (white + yellow);
 *   - traffic lights at every city intersection, one head per approach
 *     (sec.6: "4 heads per intersection" — corner intersections have
 *     fewer approaches, so they get fewer heads), with a deterministic
 *     36 s cycle; lightState(id, dir) answers per approach. Country
 *     approaches have only a 1 m gravel shoulder beside the surface,
 *     so their pole center is clamped 0.5 m into that shoulder (4.5 m
 *     from the centerline) and the base stays on the paved verge;
 *   - highway guardrails at x=400+/-8.5 except the west-side ramp merge
 *     zones (sec.5), overhead sign gantries at z=-150/+150 with the
 *     pinned texts (sec.5), median light poles every 60 m (sec.5),
 *     "road closed" barriers across the carriageway at z=+/-570 (sec.1);
 *   - parked cars in the street-class parking lanes: placed from
 *     RC.data.parkedCars when that data file is loaded (the police
 *     module reads the same list for the car-theft trigger, so positions
 *     must match), falling back to a derived 2 per street-edge side
 *     (sec.4) when it is not; cars within 12 m of the start pose are
 *     skipped either way;
 *   - placements from RC.data.placements, plus guarded placements for
 *     model files that are not merged yet (airport terminal/tower/plane,
 *     station rail tracks, ground decals): the code is in place and
 *     activates as soon as those RC.models.* exist — adding their
 *     <script> tags is all that is needed.
 *
 * Performance (leader ruling M-1819, plan addendum 17 — binding;
 * bands pinned across the LOD tasks: full <60 m, mid 60-150 m, far
 * >150 m, measured from the placed origin):
 *   - Distance LOD: building and nature factories (models/buildings.js,
 *     models/nature.js) return THREE.LOD with the pinned bands, so
 *     placements get LOD automatically. This file's backdrop treeline
 *     is batched instead (backdropTree descriptors + InstancedMesh per
 *     band, see buildBackdropBatch): same pinned bands, same
 *     trunk + two-cone silhouette per band, only segment counts drop
 *     (full 6/7, mid 4/5, far 3/4). The 60 m switch is
 *     below fog near, so mid keeps the full shape pixel-close; far
 *     starts without castShadow for driving, and the menu enables it
 *     for the backdrop view.
 *   - Menu nature batch (bounded experiment): in weak mode and only
 *     while the state is 'menu', the placed tree LODs swap to two
 *     vertex-color batches baked from their far levels (all trees stay
 *     in the far band for the whole menu orbit), cutting up to 64 menu
 *     draws to 2; a per-frame frustum test keeps tree-free angles at
 *     zero. Play, intro and the strong-GPU path are untouched.
 *   - Occlusion culling: three.js frustum-culls objects outside the
 *     view; this file adds distance culling for the rest. Small props
 *     register in `cullables` at build time; the frame tick
 *     hides them beyond scene.fog.far + 20 m — fully fogged means
 *     invisible, so drawing them is pure waste. Throttled to ~5 Hz;
 *     the cull distance reads fog.far live so day-cycle and weather
 *     changes apply without re-registration. The 20 m margin keeps
 *     the switch hidden inside the fog ramp, never at a visible edge.
 *     Traffic-light heads and streetlight poles left `cullables` for
 *     per-frame InstancedMesh batches (makeTrafficLightBatch,
 *     makeStreetlightBatch) that apply the same fog + 20 m rule plus
 *     a per-part frustum test once per rendered frame.
 *   - Tree placement check (matador M-3734/M-3825): nature.tree
 *     placements are tested against roads (nearestRoad centerline
 *     distance vs class half-width + sidewalk + crown margin) and the
 *     two park-path decals before placement; trees on pavement are
 *     dropped. Guardrails (1,036 post meshes) are the largest
 *     remaining per-mesh cost — their length (1,140 m) makes
 *     center-based distance culling incorrect, so they are left to
 *     frustum culling; merging their post geometry is the follow-up.
 *
 * Consumer notes:
 *   - startPose() returns the sec.9 START pose: right lane of 1st Ave at
 *     (-497,-150), heading 0 = north (-Z), matching the car heading
 *     convention forward = (-sin h, -cos h);
 *   - nearestRoad(pos) returns {dist, point, index, t, tangent, edge,
 *     class} over every edge centerline (ramp arcs sampled from the
 *     built arc geometry); car.js uses dist vs halfWidth for off-road
 *     drag — halfWidth is the WIDEST road half width (highway 8.5) so
 *     the check never false-positives on any pavement;
 *   - pointAt(t)/length/points are a compatibility shim for the
 *     skeleton consumers (traffic.js, missions.js, hud.js): t samples a
 *     depth-first walk of the whole graph by arc length. The walk jumps
 *     between disjoint branches — real traffic routing is the traffic
 *     belongs to the traffic module; this only keeps older consumers
 *     alive without errors;
 *   - lightState(id, dir, atMs?): id = intersection node id ("C33") or
 *     combined "C33:n"; dir = approach TRAVEL direction 'n'|'s'|'e'|'w'
 *     (n = -Z). Returns 'green'|'yellow'|'red'; 'green' for
 *     non-signalized nodes. atMs overrides the clock (tests). Cycle per
 *     sec.6: 36 s, arterial-priority intersections green 0-18/yellow
 *     18-21/red 21-36 on the primary axis with the cross axis red
 *     0-21/green 21-33/yellow 33-36; non-arterial intersections
 *     alternate 15 s green + 3 s yellow per axis; phases offset by
 *     (node.x + node.z) mod 36. Cross traffic never gets green at the
 *     same time. The lamp materials (userData.lamps of each
 *     street.trafficLight) are switched by this file's own frame tick.
 *   - The sun (RC.core.sun) follows the player car so the shadow camera
 *     (±130 m) covers the area being driven; shadow.normalBias = 0.10
 *     (model convention); fog/sky/ambient from
 *     RC.data.atmosphere. The sun ANGLE is a shared input: when the day
 *     cycle module (RC.daycycle) is present, followSun reads its
 *     direction — an exposed direction member wins, otherwise the angle
 *     is derived from the module's phase and the same atmosphere
 *     presets — and places the sun from it, so the cycle's low evening
 *     sun is authoritative; without the module, or when it exposes
 *     nothing readable, the fixed daylight direction applies and
 *     behavior is unchanged.
 *
 * Conventions: classic script, self-registers on window.RC, touches
 * THREE only inside function bodies (script order never matters), meters,
 * +Y up, north = -Z, materials and textures created per call (no
 * module-level caches), all textures canvas-generated (file:// rule).
 */
window.RC = window.RC || {};
RC.world = (function () {
  'use strict';

  var HALF_WIDTH = 8.5;   /* widest road half width (highway, sec.4) */
  var LANE_OFFSET = 1.75; /* lane center offset (sec.1) */
  var MARKING_Y = 0.03;   /* paint height (roadPaint convention) */
  var intersectionMarks = null; /* decals.js placement list, computed once in init */
  var CYCLE = 36;         /* traffic light period, seconds (sec.6) */
  var SUN_DIST = 140;     /* sun distance from its target */
  var SKY_R = 600;        /* sky dome radius (< camera far 700) */

  var scene = null;
  var root = null;
  var built = false;
  var graph = null;
  var segs = [];          /* nearestRoad segments */
  var walkPts = [];       /* pointAt shim polyline ({x,z}) */
  var walkCum = [0];      /* cumulative length per walk point */
  var walkTotal = 0;
  var lights = [];        /* {node, axis, lamps, last} */
  var trafficLightBatch = null;
  var infoCache = {};
  var patchCache = {};
  var incident = {};
  var nodeWidth = {};
  var placedByPoi = {};
  var placedHouses = [];
  var sun = null;
  var sunDir = null;
  var skyDome = null;
  var startPos = null;
  var startHeading = 0;
  var t0 = nowMs();
  /* Distance-culling registry (occlusion culling, leader ruling
     M-1819): small props register {obj, x, z} at build time; the tick
     hides them beyond the current fog far — fully fogged means
     invisible, so drawing them is pure waste. */
  var cullables = [];
  var lastCullMs = 0;

  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now)
      ? performance.now() : Date.now();
  }

  /* Deterministic hash -> [0,1). */
  function hash01(n) {
    n = n | 0;
    n = (n ^ 61) ^ (n >>> 16);
    n = n + (n << 3);
    n = n ^ (n >>> 4);
    n = Math.imul(n, 0x27d4eb2d);
    n = n ^ (n >>> 15);
    return (n >>> 0) / 4294967296;
  }

  function widthOf(cls) {
    var w = RC.roads && RC.roads.widths;
    return (w && w[cls]) || 12;
  }

  /* ---------------- graph prep (mirrors the roads builder's rules) ---- */

  function prepGraph() {
    var edges = graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      var w = widthOf(e.class);
      (incident[e.a] = incident[e.a] || []).push(e);
      (incident[e.b] = incident[e.b] || []).push(e);
      nodeWidth[e.a] = Math.max(nodeWidth[e.a] || 0, w);
      nodeWidth[e.b] = Math.max(nodeWidth[e.b] || 0, w);
    }
  }

  function isRampMid(id) {
    var nd = graph.nodes[id];
    if (nd && nd.class === 'ramp') return true;
    var list = incident[id] || [];
    if (!list.length) return false;
    for (var k = 0; k < list.length; k++) {
      if (list[k].class !== 'ramp') return false;
    }
    return true;
  }

  function needsPatch(id) {
    if (patchCache[id] !== undefined) return patchCache[id];
    var list = incident[id] || [];
    var res = false;
    if (list.length >= 2 && !isRampMid(id)) {
      if (list.length > 2) {
        res = true;
      } else {
        var e1 = list[0], e2 = list[1];
        if (e1.class !== e2.class) {
          res = true;
        } else {
          var n1 = graph.nodes[e1.a === id ? e1.b : e1.a];
          var n2 = graph.nodes[e2.a === id ? e2.b : e2.a];
          var n0 = graph.nodes[id];
          var d1x = n1.x - n0.x, d1z = n1.z - n0.z;
          var d2x = n2.x - n0.x, d2z = n2.z - n0.z;
          var l1 = Math.sqrt(d1x * d1x + d1z * d1z) || 1;
          var l2 = Math.sqrt(d2x * d2x + d2z * d2z) || 1;
          res = (d1x * d2x + d1z * d2z) / (l1 * l2) > -0.999;
        }
      }
    }
    patchCache[id] = res;
    return res;
  }

  function patchHalf(id) {
    return needsPatch(id) ? (nodeWidth[id] || 12) / 2 : 0;
  }

  /* ---------------- start pose (sec.9) ---------------- */

  function computeStart() {
    var p = RC.data && RC.data.pois && RC.data.pois.start;
    if (p) {
      startPos = new THREE.Vector3(p.x, 0, p.z);
      var hv = p.headingVector || { x: 0, z: -1 };
      /* car convention: forward = (-sin h, -cos h) */
      startHeading = Math.atan2(-hv.x, -hv.z);
    } else {
      startPos = new THREE.Vector3(-497, 0, -150);
      startHeading = 0;
    }
  }

  function startPose() {
    if (!startPos) computeStart();
    return { pos: startPos.clone(), heading: startHeading };
  }

  /* ---------------- nearestRoad ---------------- */

  function buildSegments(roadsGroup) {
    var edges = graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if (e.class === 'ramp') continue; /* arcs sampled from geometry */
      var a = graph.nodes[e.a], b = graph.nodes[e.b];
      if (!a || !b) continue;
      segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, cls: e.class, edge: [e.a, e.b] });
    }
    if (roadsGroup) {
      roadsGroup.traverse(function (o) {
        if (!o.isMesh || !o.userData || !o.userData.arc) return;
        var pos = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
        if (!pos) return;
        var prev = null;
        for (var k = 0; k + 1 < pos.count; k += 2) {
          /* arc ribbon vertices come in left/right pairs; the midpoint
             of each pair is a centerline sample */
          var x = (pos.getX(k) + pos.getX(k + 1)) / 2;
          var z = (pos.getZ(k) + pos.getZ(k + 1)) / 2;
          if (prev) {
            segs.push({
              ax: prev.x, az: prev.z, bx: x, bz: z, cls: 'ramp',
              edge: (o.userData.edges && o.userData.edges[0]) || null
            });
          }
          prev = { x: x, z: z };
        }
      });
    }
  }

  function nearestRoad(pos) {
    var best = {
      dist: Infinity, point: null, index: 0, t: 0,
      tangent: null, edge: null, 'class': null
    };
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      var abx = s.bx - s.ax, abz = s.bz - s.az;
      var apx = pos.x - s.ax, apz = pos.z - s.az;
      var len2 = abx * abx + abz * abz;
      var t = len2 > 0 ? (apx * abx + apz * abz) / len2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      var px = s.ax + abx * t, pz = s.az + abz * t;
      var dx = pos.x - px, dz = pos.z - pz;
      var dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < best.dist) {
        var l = Math.sqrt(len2) || 1;
        best.dist = dist;
        best.point = new THREE.Vector3(px, 0, pz);
        best.index = i;
        best.t = t;
        best.tangent = new THREE.Vector3(abx / l, 0, abz / l);
        best.edge = s.edge;
        best['class'] = s.cls;
      }
    }
    return best;
  }

  /* ---------------- pointAt compatibility shim ---------------- */

  function buildWalk() {
    var nodes = graph.nodes;
    var adj = {};
    var edges = graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      (adj[e.a] = adj[e.a] || []).push({ to: e.b, i: i });
      (adj[e.b] = adj[e.b] || []).push({ to: e.a, i: i });
    }
    /* start from the node nearest the start pose */
    var startId = null, bestD = Infinity;
    for (var id in nodes) {
      var d = (nodes[id].x - startPos.x) * (nodes[id].x - startPos.x) +
              (nodes[id].z - startPos.z) * (nodes[id].z - startPos.z);
      if (d < bestD) { bestD = d; startId = id; }
    }
    var visited = {};
    walkPts = [{ x: nodes[startId].x, z: nodes[startId].z }];
    (function dfs(cur) {
      var list = adj[cur] || [];
      for (var k = 0; k < list.length; k++) {
        if (visited[list[k].i]) continue;
        visited[list[k].i] = true;
        var n = nodes[list[k].to];
        walkPts.push({ x: n.x, z: n.z });
        dfs(list[k].to);
        walkPts.push({ x: nodes[cur].x, z: nodes[cur].z }); /* backtrack */
      }
    })(startId);
    walkCum = [0];
    walkTotal = 0;
    for (var j = 1; j < walkPts.length; j++) {
      var dx = walkPts[j].x - walkPts[j - 1].x;
      var dz = walkPts[j].z - walkPts[j - 1].z;
      walkTotal += Math.sqrt(dx * dx + dz * dz);
      walkCum.push(walkTotal);
    }
  }

  function pointAt(t) {
    if (walkPts.length < 2) {
      return {
        pos: startPos ? startPos.clone() : new THREE.Vector3(),
        tangent: new THREE.Vector3(0, 0, -1),
        right: new THREE.Vector3(1, 0, 0)
      };
    }
    var f = (((t % 1) + 1) % 1) * walkTotal;
    var i = 0;
    while (i < walkCum.length - 2 && walkCum[i + 1] < f) i++;
    var segLen = walkCum[i + 1] - walkCum[i];
    var frac = segLen > 0 ? (f - walkCum[i]) / segLen : 0;
    var a = walkPts[i], b = walkPts[i + 1];
    var dx = b.x - a.x, dz = b.z - a.z;
    var l = Math.sqrt(dx * dx + dz * dz) || 1;
    var tan = new THREE.Vector3(dx / l, 0, dz / l);
    return {
      pos: new THREE.Vector3(a.x + dx * frac, 0, a.z + dz * frac),
      tangent: tan,
      right: new THREE.Vector3(-tan.z, 0, tan.x)
    };
  }

  /* ---------------- traffic lights (sec.6) ---------------- */

  function intersectionInfo(nodeId) {
    if (infoCache[nodeId]) return infoCache[nodeId];
    var list = incident[nodeId] || [];
    var nd = graph.nodes[nodeId];
    var ewArt = false, nsArt = false, firstAxis = null;
    for (var k = 0; k < list.length; k++) {
      var e = list[k];
      var a = graph.nodes[e.a], b = graph.nodes[e.b];
      var axis = Math.abs(b.x - a.x) >= Math.abs(b.z - a.z) ? 'ew' : 'ns';
      if (firstAxis === null) firstAxis = axis;
      if (e.class === 'arterial') {
        if (axis === 'ew') ewArt = true; else nsArt = true;
      }
    }
    var info = {
      primary: ewArt ? 'ew' : (nsArt ? 'ns' : (firstAxis || 'ew')),
      arterial: ewArt || nsArt,
      signalized: !!nd && nd.class === 'city' && list.length >= 2
    };
    infoCache[nodeId] = info;
    return info;
  }

  function dirAxis(d) {
    if (d === 'e' || d === 'w') return 'ew';
    if (d === 'n' || d === 's') return 'ns';
    return null;
  }

  function stateFor(nodeId, axis, atMs) {
    var info = intersectionInfo(nodeId);
    if (!info.signalized) return 'green';
    var nd = graph.nodes[nodeId];
    var phase = ((nd.x + nd.z) % CYCLE + CYCLE) % CYCLE;
    var seconds = (atMs === undefined ? nowMs() - t0 : atMs) / 1000;
    var t = (((seconds - phase) % CYCLE) + CYCLE) % CYCLE;
    var primary = axis === info.primary;
    if (info.arterial) {
      if (primary) return t < 18 ? 'green' : (t < 21 ? 'yellow' : 'red');
      return t < 21 ? 'red' : (t < 33 ? 'green' : 'yellow');
    }
    if (primary) return t < 15 ? 'green' : (t < 18 ? 'yellow' : 'red');
    return t < 18 ? 'red' : (t < 33 ? 'green' : 'yellow');
  }

  function lightState(id, dir, atMs) {
    if (!graph) return 'green';
    var nodeId = id, d = dir;
    if (typeof id === 'string' && id.indexOf(':') >= 0) {
      var parts = id.split(':');
      nodeId = parts[0];
      if (!d) d = parts[1];
    }
    if (!graph.nodes[nodeId]) return 'red';
    var axis = dirAxis(d);
    if (!axis) return 'red';
    return stateFor(nodeId, axis, atMs);
  }

  function dirLetter(dx, dz) {
    if (Math.abs(dx) >= Math.abs(dz)) return dx > 0 ? 'e' : 'w';
    return dz > 0 ? 's' : 'n';
  }

  /* ---------------- small geometry helpers ---------------- */

  function planarUV(mesh, tile) {
    mesh.updateMatrixWorld(true);
    var geo = mesh.geometry;
    var pos = geo.attributes.position;
    if (!pos) return;
    var uv = new Float32Array(pos.count * 2);
    var v = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      uv[i * 2] = v.x / tile;
      uv[i * 2 + 1] = v.z / tile;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }

  /* Push one flat quad (two triangles) into arr: centerline p1->p2,
     lateral offset, width, at MARKING_Y. */
  /* Deterministic paint wear brightness at a world position, from
     decals.js when loaded (patchy noise, ~0.2..1 linear); 1 when absent. */
  function paintWear(x, z) {
    var D = RC.models && RC.models.decals;
    if (D && typeof D.wearAt === 'function') return D.wearAt(x, z);
    return 1;
  }

  /* Deterministic hash -> [0,1) for placement jitter (manholes). */
  function edgeHash(n) {
    var h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) | 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /* `along` is how far the piece starts from the start of its dashed line,
     in metres; without it the line is solid. Only quadPush1 and
     thinLines use it. */
  function quadPush(arr, colArr, x1, z1, x2, z2, offset, width, along) {
    var dx = x2 - x1, dz = z2 - z1;
    var l = Math.sqrt(dx * dx + dz * dz);
    if (l < 0.001) return;
    /* split into ~0.5 m pieces so the per-vertex wear varies within a
       stroke instead of grading corner to corner over metres */
    var n = Math.max(1, Math.round(l / 0.5));
    for (var i = 0; i < n; i++) {
      quadPush1(arr, colArr,
        x1 + dx * (i / n), z1 + dz * (i / n),
        x1 + dx * ((i + 1) / n), z1 + dz * ((i + 1) / n), offset, width,
        along === undefined ? along : along + l * i / n);
    }
  }

  function quadPush1(arr, colArr, x1, z1, x2, z2, offset, width, along) {
    var dx = x2 - x1, dz = z2 - z1;
    var l = Math.sqrt(dx * dx + dz * dz);
    if (l < 0.001) return;
    var ux = dx / l, uz = dz / l;
    var nx = -uz, nz = ux;
    var ox = nx * offset, oz = nz * offset;
    var hw = width / 2;
    var ax = x1 + ox + nx * hw, az = z1 + oz + nz * hw;
    var bx = x1 + ox - nx * hw, bz = z1 + oz - nz * hw;
    var cx = x2 + ox + nx * hw, cz = z2 + oz + nz * hw;
    var ex = x2 + ox - nx * hw, ez = z2 + oz - nz * hw;
    arr.push(ax, MARKING_Y, az, bx, MARKING_Y, bz, cx, MARKING_Y, cz);
    arr.push(bx, MARKING_Y, bz, ex, MARKING_Y, ez, cx, MARKING_Y, cz);
    /* per-vertex wear brightness so the paint reads patchy and faded */
    var wa = paintWear(ax, az), wb = paintWear(bx, bz);
    var wc = paintWear(cx, cz), we = paintWear(ex, ez);
    colArr.push(wa, wa, wa, wb, wb, wb, wc, wc, wc);
    colArr.push(wb, wb, wb, we, we, we, wc, wc, wc);
    if (!arr.line) return;
    var s1 = along === undefined ? -1 : along;
    var s2 = along === undefined ? -1 : along + l;
    arr.line.push(nx, nz, width, s1, -nx, -nz, width, s1, nx, nz, width, s2);
    arr.line.push(-nx, -nz, width, s1, -nx, -nz, width, s2, nx, nz, width, s2);
  }

  function emitSolid(arr, colArr, sx, sz, ux, uz, usable, offset, width) {
    /* quadPush splits the stroke into ~0.5 m pieces for the wear */
    quadPush(arr, colArr, sx, sz, sx + ux * usable, sz + uz * usable, offset, width);
  }

  var DASH = 3, DASH_GAP = 6;   /* m */

  function emitDashed(arr, colArr, sx, sz, ux, uz, usable, offset, width) {
    var period = DASH + DASH_GAP;
    for (var s = 0; s + DASH <= usable + 0.001; s += period) {
      quadPush(arr, colArr, sx + ux * s, sz + uz * s,
        sx + ux * (s + DASH), sz + uz * (s + DASH), offset, width, s);
      /* thinLines needs the gap too, to blend it with the dashes far away */
      if (arr.line && s + period + DASH <= usable + 0.001) {
        quadPush1(arr, colArr, sx + ux * (s + DASH), sz + uz * (s + DASH),
          sx + ux * (s + period), sz + uz * (s + period), offset, width, s + DASH);
      }
    }
  }

  /* Weak computers draw few pixels and no antialiasing: far off, a painted
     line gets thinner than a pixel and breaks into pieces. There it is
     drawn at least LINE_PX wide and as much fainter, and dashes shorter
     than a pixel melt into an even line. Needs the `line` attribute:
     direction to this side of the line (x, z), width, metres along it. */
  var LINE_PX = 1.5;

  function thinLines(mat, mesh) {
    var size = { value: new THREE.Vector4(0, 0, 1, 1) };
    mat.transparent = true;
    mat.forceSinglePass = true;   /* else both sides are drawn, one after the other */
    mesh.renderOrder = -1;   /* below the see-through shadows on the road */
    mesh.onBeforeRender = function (renderer) {
      renderer.getCurrentViewport(size.value);
      mat.uniformsNeedUpdate = true;
    };
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.lineView = size;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', [
          '#include <common>',
          'attribute vec4 line;',
          'uniform vec4 lineView;',
          'varying float vLineAlpha;',
          'varying float vLineAlong;'].join('\n'))
        .replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'vLineAlpha = 1.0;',
          'vLineAlong = line.w;',
          'vec3 across = vec3(line.x, 0.0, line.y);',
          'mat4 toClip = projectionMatrix * modelViewMatrix;',
          'vec4 at = toClip * vec4(position, 1.0);',
          'if (at.w > 2.0) {',
          /* how far one metre across and one along move on the screen */
          '  vec4 a = toClip * vec4(across, 0.0);',
          '  vec4 b = toClip * vec4(-line.y, 0.0, line.x, 0.0);',
          '  vec2 px = lineView.zw * 0.5 / (at.w * at.w);',
          '  vec2 wide = (a.xy * at.w - at.xy * a.w) * px;',
          '  vec2 run = (b.xy * at.w - at.xy * b.w) * px;',
          '  float perMetre = abs(wide.x * run.y - wide.y * run.x) / max(length(run), 1e-6);',
          '  float drawn = clamp(' + LINE_PX.toFixed(2) + ' / max(perMetre, 1e-4), line.z, line.z * 100.0);',
          '  vLineAlpha = line.z / drawn;',
          '  transformed += across * (drawn - line.z) * 0.5;',
          '}'].join('\n'));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', [
          '#include <common>',
          'varying float vLineAlpha;',
          'varying float vLineAlong;',
          /* metres of paint between the start of the line and s */
          'float linePaint(float s) {',
          '  return floor(s / ' + (DASH + DASH_GAP).toFixed(1) + ') * ' + DASH.toFixed(1) +
            ' + min(mod(s, ' + (DASH + DASH_GAP).toFixed(1) + '), ' + DASH.toFixed(1) + ');',
          '}'].join('\n'))
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float lineStep = max(fwidth(vLineAlong), 0.01);',
          'diffuseColor.a *= vLineAlpha;',
          'if (vLineAlong > -0.5) {',
          '  diffuseColor.a *= (linePaint(vLineAlong + lineStep * 0.5) -',
          '    linePaint(vLineAlong - lineStep * 0.5)) / lineStep;',
          '}',
          'if (diffuseColor.a < 0.01) discard;'].join('\n'));
    };
  }

  /* quadPush1 writes six corners for each half metre. Let a piece use the
     end of the piece before it: a third of the corners to compute. */
  function shareCorners(geo) {
    var names = Object.keys(geo.attributes), from = geo.attributes;
    var count = from.position.count, keep = [], index = [], end = null;
    function same(i, j) {
      return names.every(function (n) {
        var a = from[n], k = a.itemSize;
        for (var c = 0; c < k; c++) {
          if (Math.abs(a.array[i * k + c] - a.array[j * k + c]) > 0.0005) return false;
        }
        return true;
      });
    }
    function add(i) { keep.push(i); return keep.length - 1; }
    for (var i = 0; i < count; i += 6) {
      var joined = end && same(i, keep[end[0]]) && same(i + 1, keep[end[1]]);
      var a = joined ? end[0] : add(i), b = joined ? end[1] : add(i + 1);
      end = [add(i + 2), add(i + 4)];
      index.push(a, b, end[0], b, end[1], end[0]);
    }
    names.forEach(function (n) {
      var k = from[n].itemSize, out = new Float32Array(keep.length * k);
      keep.forEach(function (v, at) {
        for (var c = 0; c < k; c++) out[at * k + c] = from[n].array[v * k + c];
      });
      geo.setAttribute(n, new THREE.BufferAttribute(out, k));
    });
    geo.setIndex(index);
  }

  function markingsMesh(arr, colArr, color) {
    if (!arr.length) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
    geo.computeVertexNormals();
    var mat = new THREE.MeshStandardMaterial({
      color: color, roughness: 0.85, metalness: 0,
      side: THREE.DoubleSide, vertexColors: true,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    var m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    if (arr.line) {
      geo.setAttribute('line', new THREE.Float32BufferAttribute(arr.line, 4));
      shareCorners(geo);
      thinLines(mat, m);
    }
    return m;
  }

  /* Bake many small decal groups into one mesh (position, normal,
     color; world transform applied) so a hundred small paint markings
     or covers cost a single draw call. Returns null when empty. */
  function mergeDecalMeshes(groups, matParams, name) {
    var pos = [], nrm = [], col = [], uvs = [];
    var v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    var any = false;
    groups.forEach(function (g) {
      g.updateMatrixWorld(true);
      g.traverse(function (o) {
        if (!o.isMesh || !o.geometry) return;
        var p = o.geometry.attributes.position;
        if (!p) return;
        any = true;
        var no = o.geometry.attributes.normal;
        var co = o.geometry.attributes.color;
        nm.getNormalMatrix(o.matrixWorld);
        var idx = o.geometry.index;
        var count = idx ? idx.count : p.count;
        for (var i = 0; i < count; i++) {
          var vi = idx ? idx.getX(i) : i;
          v.fromBufferAttribute(p, vi).applyMatrix4(o.matrixWorld);
          pos.push(v.x, v.y, v.z);
          if (no) {
            n.fromBufferAttribute(no, vi).applyMatrix3(nm).normalize();
            nrm.push(n.x, n.y, n.z);
          } else {
            nrm.push(0, 1, 0);
          }
          if (co) col.push(co.getX(vi), co.getY(vi), co.getZ(vi));
          else col.push(1, 1, 1);
          var uo = o.geometry.attributes.uv;
          if (uo) uvs.push(uo.getX(vi), uo.getY(vi));
          else uvs.push(0, 0);
        }
      });
    });
    if (!any) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    if (uvs.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    var params = matParams || {};
    params.vertexColors = true;
    var m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(params));
    m.name = name;
    m.receiveShadow = true;
    return m;
  }

  /* Dispose the source groups of a mergeDecalMeshes bake. */
  function disposeGroups(groups) {
    groups.forEach(function (g) {
      if (g.parent) g.parent.remove(g);
      g.traverse(function (o) {
        if (o.isMesh) {
          o.geometry.dispose();
          if (o.material) o.material.dispose();
        }
      });
    });
  }

  function canvasTexture(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* ---------------- builders ---------------- */

  function buildSky() {
    var atmo = RC.data && RC.data.atmosphere;
    var top = (atmo && atmo.sky && atmo.sky.topColor) || '#72a7d8';
    var horizon = (atmo && atmo.sky && atmo.sky.horizonColor) || '#9ec4e4';
    var tex = canvasTexture(4, 256, function (g, w, h) {
      var grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, top);
      /* pure horizon color from just above the equator down, so
         fog-saturated distant geometry blends into the sky band */
      grad.addColorStop(0.45, horizon);
      grad.addColorStop(1, horizon);
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
    var mat = new THREE.MeshBasicMaterial({
      side: THREE.BackSide, fog: false, depthWrite: false
    });
    if (tex) mat.map = tex; else mat.color = new THREE.Color(horizon);
    skyDome = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 24, 16), mat);
    skyDome.name = 'sky';
    skyDome.renderOrder = -1000;
    skyDome.frustumCulled = false;
    root.add(skyDome);
  }

  function buildGround() {
    var mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    if (RC.textures && RC.textures.grass) {
      var tex = RC.textures.grass();
      tex.repeat.set(300, 300); /* 8 m tiles over 2400 m */
      mat.map = tex;
    } else {
      mat.color = new THREE.Color(0x4a7c3a);
    }
    /* SwiftShader can draw grass over the road and dashboard when a
       grid vertex lies exactly in the eye plane (clip w = 0). Nudge
       only those vertices, still well behind the 0.1 m near plane. */
    if (RC.core && RC.core.renderer && !RC.core.renderer.shadowMap.enabled) {
      mat.onBeforeCompile = function (shader) {
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\n' +
          'if (abs(gl_Position.w) < 0.0001) gl_Position = projectionMatrix * vec4(mvPosition.xy, -0.001, 1.0);');
      };
    }
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 64, 64), mat);
    /* Tessellated: a single 2-triangle quad interpolates depth across its
       whole span, which beats the road ribbons (y=0.02) at grazing
       angles and flickers grass through the asphalt in the distance. */
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'ground';
    root.add(ground);
  }

  function textureRoads(roadsGroup) {
    var mats = {};
    function roadMat(key, texName, tile, css) {
      if (mats[key]) return mats[key];
      var m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
      if (RC.textures && typeof RC.textures[texName] === 'function') {
        m.map = RC.textures[texName]();
        /* Gravel must keep its true size at driving (grazing) angles:
           without anisotropy the mip chain smears the stones into big
           soft blobs down the road. Clamp to what the renderer supports. */
        var maxAniso = 1;
        if (RC.core && RC.core.renderer && RC.core.renderer.capabilities &&
            typeof RC.core.renderer.capabilities.getMaxAnisotropy === 'function') {
          maxAniso = RC.core.renderer.capabilities.getMaxAnisotropy();
        }
        if (maxAniso > 1) m.map.anisotropy = maxAniso;
      }
      m.color = new THREE.Color(css);
      mats[key] = m;
      return m;
    }
    var tints = {
      street: '#ffffff', arterial: '#f2f2f2', country: '#e6ddcc',
      highway: '#ececec', ramp: '#f0f0f0'
    };
    roadsGroup.traverse(function (o) {
      if (!o.isMesh) return;
      var ud = o.userData || {};
      if (ud.kind === 'surface' || ud.kind === 'intersection') {
        var cls = ud['class'] || 'street';
        o.material = roadMat('road-' + cls, 'asphalt', 8, tints[cls] || '#ffffff');
        planarUV(o, 8);
      } else if (ud.kind === 'sidewalk') {
        o.material = roadMat('sidewalk', 'sidewalk', 3, '#ffffff');
        planarUV(o, 3);
      } else if (ud.kind === 'shoulder') {
        o.material = roadMat('shoulder', 'dirt', 4, '#ffffff');
        planarUV(o, 4);
      }
      o.castShadow = false;
      o.receiveShadow = true;
    });
  }

  /* Segments and markings need individual arcs first. Keep sidewalks
     distinct for the car's kerb raycasts and retain the road depth bias. */
  function batchRoads(group) {
    var batches = new Map();
    group.children.forEach(function (mesh) {
      var items = batches.get(mesh.material);
      if (!items) {
        items = [];
        batches.set(mesh.material, items);
      }
      mesh.updateMatrix();
      items.push({ geo: mesh.geometry, matrix: mesh.matrix, mesh: mesh });
    });
    group.clear();
    batches.forEach(function (items, material) {
      var first = items[0].mesh;
      var part = new THREE.Mesh(mergeStaticGeos(items), material);
      part.userData.kind = first.userData.kind;
      part.receiveShadow = first.receiveShadow;
      part.onBeforeRender = first.onBeforeRender;
      group.add(part);
    });
  }

  /* Where a city approach's road paint starts, measured from the node
     along the edge: the sec.6 stop-line spot — behind the crosswalk
     when decals.js placed one on the approach, else crossHalf + 2.
     Null when the approach gets no stop line (not a city node, or a
     one-way edge that starts at the node). Also returns the frame
     the stop-line bar is drawn in. */
  function approachStop(id, e2) {
    var nd = graph.nodes[id];
    if (!nd || nd.class !== 'city') return null;
    if (e2.oneWay === 1 && e2.a === id) return null;
    var other = graph.nodes[e2.a === id ? e2.b : e2.a];
    if (!other) return null;
    var ddx = nd.x - other.x, ddz = nd.z - other.z;
    var dl = Math.sqrt(ddx * ddx + ddz * ddz) || 1;
    var ux2 = ddx / dl, uz2 = ddz / dl;       /* travel direction */
    var rx = -uz2, rz = ux2;                  /* right of travel */
    var crossHalf = (nodeWidth[id] || 12) / 2;
    var appHalf = widthOf(e2.class) / 2;
    var stopDist = crossHalf + 2;
    var marks = intersectionMarks || [];
    for (var mi = 0; mi < marks.length; mi++) {
      var mk = marks[mi];
      if (mk.make !== 'crosswalk') continue;
      var ax2 = mk.x - nd.x, az2 = mk.z - nd.z;
      /* along = distance from the node toward the APPROACH side
         (opposite the travel direction) — the approach's own
         crosswalk sits there; the one across the node must not
         match (it used to, by the flipped sign, which put stop
         lines on the box side of the zebra at T-junctions) */
      var along = -(ax2 * ux2 + az2 * uz2);
      var lat = ax2 * rx + az2 * rz;
      /* crosswalk on this approach: band half-depth 1.5 + GAP */
      if (along > 0 && along < crossHalf + 9 && Math.abs(lat) <= appHalf) {
        var outer = along + 1.5 + 0.3;
        if (outer + 0.2 > stopDist) stopDist = outer + 0.2;
      }
    }
    return { dist: stopDist, ux: ux2, uz: uz2, rx: rx, rz: rz,
      appHalf: appHalf };
  }

  /* Distance from a city node along the edge from fromNodeId where the
     stop line is drawn (null when that approach has none) — traffic.js
     holds red-light cars at this line. */
  function stopLineDist(nodeId, fromNodeId) {
    if (!graph || !graph.edges) return null;
    for (var i = 0; i < graph.edges.length; i++) {
      var e = graph.edges[i];
      var other = e.a === nodeId ? e.b : (e.b === nodeId ? e.a : null);
      if (other !== fromNodeId) continue;
      var st = approachStop(nodeId, e);
      return st ? st.dist : null;
    }
    return null;
  }

  function buildMarkings(roadsGroup) {
    var white = [], yellow = [], colWhite = [], colYellow = [];
    var core = RC.core;
    if (core && core.weak && core.renderer && core.renderer.capabilities.isWebGL2) {
      white.line = [];
      yellow.line = [];
    }
    /* Both interchanges meet the west edge of the north-south highway.
       Clip each ramp stripe there and leave the shoulder open between
       the two intersections. The paired semicircles share this opening. */
    var openings = {};
    var shoulder = 7;
    if (roadsGroup) {
      roadsGroup.traverse(function (o) {
        if (!o.isMesh || !o.userData || !o.userData.arc) return;
        var arc = o.userData.arc, ids = o.userData.nodes;
        var h = graph.nodes[ids[0]].class === 'highway' ? ids[0] : ids[ids.length - 1];
        /* Walk the actual strip from the highway, clipping the first
           segment of each stripe at the shoulder. */
        var edgeX = graph.nodes[h].x - shoulder;
        var pos = o.geometry.attributes.position;
        var fromHighway = ids[0] === h;
        var country = graph.nodes[fromHighway ? ids[ids.length - 1] : ids[0]];
        var joinsRoad = Math.abs(graph.nodes[ids[1]].z) < Math.abs(country.z);
        var inset = 0.1 / o.userData.width;
        var gap = openings[h] = {};
        for (var side = 0; side < 2; side++) {
          var x, z;
          for (var j = 0; j < pos.count; j += 2) {
            var base = fromHighway ? j : pos.count - 2 - j;
            var a = base + side, b = base + 1 - side;
            var nx = pos.getX(a) + (pos.getX(b) - pos.getX(a)) * inset;
            var nz = pos.getZ(a) + (pos.getZ(b) - pos.getZ(a)) * inset;
            /* End before the country junction or its continuing lane. */
            if ((nx < arc.x && Math.abs(nz - country.z) < 4) ||
                (joinsRoad && Math.abs(nx - country.x) <= 4)) break;
            if (j && nx < edgeX) {
              if (x >= edgeX) {
                z += (nz - z) * (edgeX - x) / (nx - x);
                x = edgeX;
                gap[side ? 'inner' : 'outer'] = Math.abs(z - arc.z);
              }
              quadPush(white, colWhite, x, z, nx, nz, 0, 0.15);
            }
            x = nx; z = nz;
          }
        }
      });
    }
    var edges = graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if (e.class === 'ramp') continue; /* arcs handled below */
      var a = graph.nodes[e.a], b = graph.nodes[e.b];
      if (!a || !b) continue;
      var dx = b.x - a.x, dz = b.z - a.z;
      var len = Math.sqrt(dx * dx + dz * dz);
      if (len < 0.001) continue;
      var ux = dx / len, uz = dz / len;
      var trimA = patchHalf(e.a), trimB = patchHalf(e.b);
      /* Lane paint stops at each approach's stop line (0.3 m clear) —
         never through the stop line or the zebra in front of it.
         Approaches without a stop line keep the patch-edge trim. */
      var stA = approachStop(e.a, e), stB = approachStop(e.b, e);
      var offA = stA ? Math.max(trimA, stA.dist + 0.3) : trimA;
      var offB = stB ? Math.max(trimB, stB.dist + 0.3) : trimB;
      var usable = len - offA - offB;
      if (usable < 2) continue;
      var sx = a.x + ux * offA, sz = a.z + uz * offA;
      if (e.class === 'street') {
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, 0, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, 5.9, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, -5.9, 0.15);
      } else if (e.class === 'arterial') {
        emitSolid(yellow, colYellow, sx, sz, ux, uz, usable, 0.16, 0.12);
        emitSolid(yellow, colYellow, sx, sz, ux, uz, usable, -0.16, 0.12);
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, 3.5, 0.15);
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, -3.5, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, 7, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, -7, 0.15);
      } else if (e.class === 'country') {
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, 0, 0.15);
      } else if (e.class === 'highway') {
        emitSolid(yellow, colYellow, sx, sz, ux, uz, usable, 0.16, 0.12);
        emitSolid(yellow, colYellow, sx, sz, ux, uz, usable, -0.16, 0.12);
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, 3.5, 0.15);
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, -3.5, 0.15);
        var ga = openings[e.a], gb = openings[e.b];
        var from = ga ? ga.outer : offA, to = gb ? len - gb.outer : len - offB;
        emitSolid(white, colWhite, a.x + ux * from, a.z + uz * from, ux, uz, to - from, shoulder, 0.15);
        if (ga) emitSolid(white, colWhite, sx, sz, ux, uz, ga.inner - offA, shoulder, 0.15);
        if (gb) emitSolid(white, colWhite, b.x - ux * gb.inner, b.z - uz * gb.inner,
                          ux, uz, gb.inner - offB, shoulder, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, -shoulder, 0.15);
      }
    }
    /* stop lines at city approaches (sec.6): across the approach lanes,
       before the crossing road's edge. Skipped on one-way edges that
       start at the node (no approaching traffic). Placed behind this
       approach's crosswalk when decals.js placed one — the real order
       is box, zebra, stop line — else ~2 m before the edge. */
    var nodes = graph.nodes;
    for (var id in nodes) {
      if (nodes[id].class !== 'city') continue;
      var list = incident[id] || [];
      for (var k2 = 0; k2 < list.length; k2++) {
        var st = approachStop(id, list[k2]);
        if (!st) continue;
        var nd = nodes[id];
        var cx = nd.x - st.ux * st.dist + st.rx * (st.appHalf / 2);
        var cz = nd.z - st.uz * st.dist + st.rz * (st.appHalf / 2);
        var barLen = Math.max(2, st.appHalf - 0.5);
        quadPush(white, colWhite,
          cx - st.rx * barLen / 2, cz - st.rz * barLen / 2,
          cx + st.rx * barLen / 2, cz + st.rz * barLen / 2, 0, 0.4);
      }
    }
    var wm = markingsMesh(white, colWhite, 0xf0f0e8);
    if (wm) { wm.name = 'markings-white'; root.add(wm); }
    var ym = markingsMesh(yellow, colYellow, 0xe8c21a);
    if (ym) { ym.name = 'markings-yellow'; root.add(ym); }
  }

  function buildTrafficLights() {
    if (!RC.models || !RC.models.street || !RC.models.street.trafficLight) return;
    var nodes = graph.nodes;
    var records = [];
    for (var id in nodes) {
      if (nodes[id].class !== 'city') continue;
      var list = incident[id] || [];
      for (var k = 0; k < list.length; k++) {
        var e = list[k];
        var other = graph.nodes[e.a === id ? e.b : e.a];
        var nd = nodes[id];
        var ddx = nd.x - other.x, ddz = nd.z - other.z;
        var dl = Math.sqrt(ddx * ddx + ddz * ddz) || 1;
        var ux = ddx / dl, uz = ddz / dl;       /* travel direction */
        var rx = -uz, rz = ux;                  /* right of travel */
        var crossHalf = (nodeWidth[id] || 12) / 2;
        var appHalf = widthOf(e.class) / 2;
        /* Lateral offset of the pole center. City sidewalks are 3 m, so
           appHalf + 1.5 already stands on them; country approaches have
           only a 1 m gravel shoulder beside the surface, so the offset
           is clamped to keep the pole center on that shoulder — the
           heads stay on every approach. */
        var lateral = appHalf + 1.5;
        if (e.class === 'country') lateral = Math.min(lateral, appHalf + 0.5);
        var head = RC.models.street.trafficLight();
        /* pole on the right sidewalk ~2 m before the crossing edge;
           the arm (local +X) reaches left over the approach lanes and
           the lamp face (local -Z) looks at the oncoming traffic */
        head.position.set(
          nd.x - ux * (crossHalf + 2) + rx * lateral,
          0,
          nd.z - uz * (crossHalf + 2) + rz * lateral
        );
        head.rotation.y = Math.atan2(ux, uz);
        head.updateMatrixWorld(true);
        var light = null;
        if (head.userData && head.userData.lamps) {
          light = {
            node: id,
            axis: dirAxis(dirLetter(ux, uz)),
            lamps: head.userData.lamps,
            last: null
          };
          lights.push(light);
        }
        var record = {
          head: head, light: light,
          x: head.position.x, z: head.position.z,
          staticMesh: head.children[0], lampMeshes: {}
        };
        head.children.forEach(function (mesh) {
          ['red', 'yellow', 'green'].forEach(function (color) {
            if (head.userData.lamps && mesh.material === head.userData.lamps[color]) {
              record.lampMeshes[color] = mesh;
            }
          });
        });
        records.push(record);
      }
    }
    trafficLightBatch = makeTrafficLightBatch(records);
    if (trafficLightBatch) root.add(trafficLightBatch.group);
    updateLamps();
  }

  /* One static draw plus on/off draws per lens color. Factory heads stay
     detached as matrix and state records; visible instances are packed
     per part so distance and frustum culling keep their old behavior. */
  function makeTrafficLightBatch(records) {
    if (!records.length) return null;
    var first = records[0];
    var group = new THREE.Group();
    group.name = 'trafficLight-batches';
    var all = [];
    function add(name, template, material) {
      var mesh = new THREE.InstancedMesh(template.geometry, material, records.length);
      mesh.name = name;
      mesh.castShadow = template.castShadow;
      mesh.receiveShadow = template.receiveShadow;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      /* the instances change with the view: a sphere kept from the first
         shot would let later shots fly through the poles */
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      mesh.userData.next = 0;
      group.add(mesh);
      all.push(mesh);
      return mesh;
    }
    var staticBatch = add('trafficLight-static', first.staticMesh, first.staticMesh.material);
    var lamps = {};
    ['red', 'yellow', 'green'].forEach(function (color) {
      var template = first.lampMeshes[color];
      if (!template) return;
      var on = template.material.clone(), off = template.material.clone();
      on.emissiveIntensity = 1;
      off.emissiveIntensity = 0;
      lamps[color] = {
        on: add('trafficLight-' + color + '-on', template, on),
        off: add('trafficLight-' + color + '-off', template, off)
      };
    });
    return {
      group: group, records: records, static: staticBatch, lamps: lamps, all: all,
      colors: ['red', 'yellow', 'green'],
      frustum: new THREE.Frustum(), projection: new THREE.Matrix4(),
      worldMatrix: new THREE.Matrix4(), sphere: new THREE.Sphere()
    };
  }

  function trafficPartVisible(batch, mesh, matrix) {
    var geometry = mesh.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    batch.worldMatrix.multiplyMatrices(batch.group.matrixWorld, matrix);
    batch.sphere.copy(geometry.boundingSphere).applyMatrix4(batch.worldMatrix);
    return batch.frustum.intersectsSphere(batch.sphere);
  }

  function pushTrafficInstance(mesh, matrix) {
    var index = mesh.userData.next;
    mesh.setMatrixAt(index, matrix);
    mesh.userData.next = index + 1;
  }

  function updateTrafficLightBatches(camera) {
    var batch = trafficLightBatch;
    if (!batch || !camera) return;
    /* Off lenses stay dark at every hour (emissive 0 since the batch
       build): unlit glass reads as dark, and any glow would read as a
       second lit colour next to the live lamp. */
    batch.group.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    batch.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    batch.frustum.setFromProjectionMatrix(batch.projection);
    for (var i = 0; i < batch.all.length; i++) batch.all[i].userData.next = 0;
    var far = scene && scene.fog ? scene.fog.far : 0;
    for (var r = 0; r < batch.records.length; r++) {
      var record = batch.records[r];
      var dx = record.x - camera.position.x, dz = record.z - camera.position.z;
      /* a pole just out of view still throws its shadow into it */
      var near = dx * dx + dz * dz < 60 * 60;
      if (typeof far === 'number' && far > 0) {
        var limit = far + 20;
        if (dx * dx + dz * dz >= limit * limit) continue;
      }
      if (near || trafficPartVisible(batch, batch.static, record.staticMesh.matrixWorld)) {
        pushTrafficInstance(batch.static, record.staticMesh.matrixWorld);
      }
      for (var c = 0; c < 3; c++) {
        var color = batch.colors[c];
        var mesh = record.lampMeshes[color], pair = batch.lamps[color];
        if (!mesh || !pair) continue;
        var state = record.light && record.light.last;
        if (!state && record.light) state = stateFor(record.light.node, record.light.axis);
        var target = state === color ? pair.on : pair.off;
        if (trafficPartVisible(batch, target, mesh.matrixWorld)) {
          pushTrafficInstance(target, mesh.matrixWorld);
        }
      }
    }
    for (var b = 0; b < batch.all.length; b++) {
      var mesh = batch.all[b];
      mesh.count = mesh.userData.next;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function buildGuardrails() {
    if (!RC.models || !RC.models.street || !RC.models.street.guardrail) return;
    var G = RC.models.street.guardrail;
    /* east side x=408.5: continuous z=-570..570, face toward -X */
    var east = G(1140);
    east.position.set(408.5, 0, 0);
    east.rotation.y = -Math.PI / 2;
    root.add(east);
    /* west side x=391.5: face toward +X, gaps at the ramp merge zones
       (sec.5: west side z in [-360,-240] and [240,360]) */
    var westSegs = [[-570, -360], [-240, 240], [360, 570]];
    for (var i = 0; i < westSegs.length; i++) {
      var z1 = westSegs[i][0], z2 = westSegs[i][1];
      var seg = G(z2 - z1);
      seg.position.set(391.5, 0, (z1 + z2) / 2);
      seg.rotation.y = Math.PI / 2;
      root.add(seg);
    }
  }

  function buildGantries() {
    if (!RC.models || !RC.models.street || !RC.models.street.gantry) return;
    /* z=-150 faces northbound (-Z) traffic: rotated PI so the boards
       face +Z; local signL lands on the driver's right (east) */
    var north = RC.models.street.gantry(['Fairview Farms 1 km', 'City Center 2 km']);
    north.position.set(400, 0, -150);
    north.rotation.y = Math.PI;
    root.add(north);
    /* z=+150 faces southbound (+Z) traffic at rotation 0; local signL
       (west) is the southbound driver's right */
    var south = RC.models.street.gantry(['Airport 1 km', 'Harbor 5 km']);
    south.position.set(400, 0, 150);
    root.add(south);
  }

  function buildBarriers() {
    /* "road closed" barriers across the highway carriageway at
       z=-570 and z=+570 (sec.1) */
    var signTex = canvasTexture(256, 64, function (g, w, h) {
      g.fillStyle = '#b03028';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#f0f0e8';
      g.lineWidth = 4;
      g.strokeRect(6, 6, w - 12, h - 12);
      g.fillStyle = '#f0f0e8';
      g.font = 'bold 34px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('ROAD CLOSED', w / 2, h / 2 + 2);
    });
    var postMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.5, metalness: 0.5 });
    var beamMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.6 });
    var signMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    if (signTex) signMat.map = signTex; else signMat.color = new THREE.Color(0xb03028);
    var zs = [-570, 570];
    for (var i = 0; i < zs.length; i++) {
      var g = new THREE.Group();
      g.name = 'road-closed-barrier';
      for (var s = -1; s <= 1; s += 2) {
        var post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.3, 0.2), postMat);
        post.position.set(s * 7.5, 0.65, 0);
        post.castShadow = true;
        g.add(post);
      }
      var beam = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.3, 0.15), beamMat);
      beam.position.set(0, 1.15, 0);
      beam.castShadow = true;
      g.add(beam);
      var sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), signMat);
      sign.position.set(0, 2.1, 0.05);
      g.add(sign);
      g.position.set(400, 0, zs[i]);
      if (zs[i] > 0) g.rotation.y = Math.PI; /* face north (-Z) */
      root.add(g);
    }
  }

  /* true when (x,z) falls inside or beside an intersection box:
     street furniture must not stand on a crossing road's pavement */
  function nearIntersection(x, z) {
    for (var id in graph.nodes) {
      if (!needsPatch(id)) continue;
      var n = graph.nodes[id];
      var dx = x - n.x, dz = z - n.z;
      var r = patchHalf(id) + 4.5;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  /* Streetlights, batched the way the traffic-light heads are: one
     factory template stays detached and donates its three parts —
     merged statics, lamp lens, ground pool — to three InstancedMeshes;
     every pole is a matrix record packed per rendered frame with the
     same fog + 20 m distance rule and a per-part frustum test, so the
     whole set costs three draws instead of three per visible pole.
     The lens and pool keep their per-frame night poll, now once per
     batch instead of once per pole (one shared night state either
     way). Pole positions stay in group.userData.poles for measurement
     harnesses, since the poles are no longer scene objects. */
  var streetlightBatch = null;

  function buildStreetlights() {
    if (!RC.models || !RC.models.street || !RC.models.street.streetlight) return;
    var template = RC.models.street.streetlight();
    template.updateMatrixWorld(true);
    var parts = {};
    template.children.forEach(function (mesh) {
      parts[mesh.name] = {
        geometry: mesh.geometry, material: mesh.material,
        matrix: mesh.matrixWorld.clone(),
        castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow,
        poll: mesh.onBeforeRender
      };
    });
    var records = [];
    function addPole(px, pz, prot) {
      var base = new THREE.Matrix4().makeRotationY(prot);
      base.setPosition(px, 0, pz);
      records.push({
        x: px, z: pz,
        static: base.clone().multiply(parts['streetlight-static'].matrix),
        lamp: base.clone().multiply(parts['streetlight-lamp'].matrix),
        pool: base.clone().multiply(parts['lampPool'].matrix)
      });
    }
    /* highway median poles every 60 m (sec.5), double armed; skip the
       interchange nodes (z=-300/+300, where the ramp arcs merge) and
       the barriers (z=+/-570) */
    for (var z = -540; z <= 540; z += 60) {
      if (z === -300 || z === 300) continue;
      /* keep clear of the sign gantries at z=-150/+150 so no pole
         visually pierces the signs */
      if (Math.abs(z + 150) < 35 || Math.abs(z - 150) < 35) continue;
      for (var s = 0; s < 2; s++) {
        addPole(400, z, s === 0 ? 0 : Math.PI); /* arms east / west */
      }
    }
    /* city arterials: every 60 m, alternating sides, arm over the road */
    var arterials = [
      { fixed: -300, axis: 'x', from: -480, to: -120 },  /* Main St (z=-300) */
      { fixed: -300, axis: 'z', from: -480, to: -120 }   /* Central Ave (x=-300) */
    ];
    for (var a = 0; a < arterials.length; a++) {
      var art = arterials[a];
      var side = 1;
      for (var v = art.from; v <= art.to; v += 60) {
        var px, pz, prot;
        if (art.axis === 'x') {
          /* road runs along X at z=art.fixed; pole on the +/-Z sidewalk */
          px = v; pz = art.fixed + side * 9.5;
          /* arm (local +X) must point toward the road: -side * Z */
          prot = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        } else {
          /* road runs along Z at x=art.fixed; pole on the +/-X sidewalk */
          px = art.fixed + side * 9.5; pz = v;
          prot = side > 0 ? Math.PI : 0;
        }
        if (nearIntersection(px, pz)) { side = -side; continue; }
        addPole(px, pz, prot);
        side = -side;
      }
    }
    streetlightBatch = makeStreetlightBatch(parts, records);
    if (streetlightBatch) root.add(streetlightBatch.group);
  }

  function makeStreetlightBatch(parts, records) {
    if (!records.length) return null;
    var group = new THREE.Group();
    group.name = 'streetlight-batches';
    group.userData.poles = records.map(function (r) { return { x: r.x, z: r.z }; });
    var all = [];
    function add(name, part) {
      var mesh = new THREE.InstancedMesh(part.geometry, part.material, records.length);
      mesh.name = name;
      mesh.castShadow = part.castShadow;
      mesh.receiveShadow = part.receiveShadow;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      /* the instances change with the view: a sphere kept from the first
         shot would let later shots fly through the poles */
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      mesh.userData.next = 0;
      /* the template's night poll, now fired once per batch render */
      if (part.poll) mesh.onBeforeRender = part.poll;
      group.add(mesh);
      all.push(mesh);
      return mesh;
    }
    return {
      group: group, records: records, all: all,
      static: add('streetlight-static', parts['streetlight-static']),
      lamp: add('streetlight-lamp', parts['streetlight-lamp']),
      pool: add('streetlight-pool', parts['lampPool']),
      frustum: new THREE.Frustum(), projection: new THREE.Matrix4(),
      worldMatrix: new THREE.Matrix4(), sphere: new THREE.Sphere()
    };
  }

  function streetPartVisible(batch, mesh, matrix) {
    var geometry = mesh.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    batch.worldMatrix.multiplyMatrices(batch.group.matrixWorld, matrix);
    batch.sphere.copy(geometry.boundingSphere).applyMatrix4(batch.worldMatrix);
    return batch.frustum.intersectsSphere(batch.sphere);
  }

  function pushStreetInstance(mesh, matrix) {
    var index = mesh.userData.next;
    mesh.setMatrixAt(index, matrix);
    mesh.userData.next = index + 1;
  }

  function updateStreetlightBatch(camera) {
    var batch = streetlightBatch;
    if (!batch || !camera) return;
    batch.group.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    batch.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    batch.frustum.setFromProjectionMatrix(batch.projection);
    for (var i = 0; i < batch.all.length; i++) batch.all[i].userData.next = 0;
    var far = scene && scene.fog ? scene.fog.far : 0;
    /* the near rule exists for the shadow pass: a pole just out of view
       still throws its shadow into it. With no shadow pass (weak mode)
       it would only draw poles main frustum-culls, so it stays off. */
    var shadowsOn = !!(RC.core && RC.core.renderer && RC.core.renderer.shadowMap &&
      RC.core.renderer.shadowMap.enabled);
    for (var r = 0; r < batch.records.length; r++) {
      var record = batch.records[r];
      var dx = record.x - camera.position.x, dz = record.z - camera.position.z;
      var near = shadowsOn && dx * dx + dz * dz < 60 * 60;
      if (typeof far === 'number' && far > 0) {
        var limit = far + 20;
        if (dx * dx + dz * dz >= limit * limit) continue;
      }
      if (near || streetPartVisible(batch, batch.static, record.static)) {
        pushStreetInstance(batch.static, record.static);
      }
      if (streetPartVisible(batch, batch.lamp, record.lamp)) {
        pushStreetInstance(batch.lamp, record.lamp);
      }
      if (streetPartVisible(batch, batch.pool, record.pool)) {
        pushStreetInstance(batch.pool, record.pool);
      }
    }
    for (var b = 0; b < batch.all.length; b++) {
      var mesh = batch.all[b];
      mesh.count = mesh.userData.next;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /* Backdrop trees, batched. The treeline used to be one THREE.LOD per
     tree — ~3 draw calls per visible tree, ~96 along a row — so the
     whole set is now six InstancedMeshes (trunk + cones per band) and
     costs a handful of draws total. The look is unchanged: same pinned
     bands (leader ruling M-1819, plan addendum 17: full <60 m, mid
     60-150 m, far >150 m, 3D distance / camera.zoom, no hysteresis —
     exactly what the per-tree LODs did), same geometries per band with
     only segment counts dropping (full 6/7, mid 4/5, far 3/4), same
     per-tree height, rotation, scale and leaf color. Full+mid cast;
     far starts off for driving and is enabled for the menu backdrop,
     whose camera can be far from the player while the shadow camera
     still covers the trees. Cone heights vary per tree, so cones are
     unit geometry with radius and height in the instance matrix; this
     three version divides instance normals by the column lengths, so
     the non-uniform scale keeps the original shading exactly. Distance
     culling keeps the cullables rule (hidden beyond fog.far + 20 m,
     horizontal distance) but runs per rendered frame here. */
  var backdropTrees = [];       /* descriptors, filled by buildBackdrop */
  var backdropBatch = null;     /* { bands: [...] } once built */
  var backdropSig = null;       /* last camera/fog signature updated for */

  /* Descriptor for one backdrop tree (was: a THREE.LOD per tree). */
  function backdropTree(x, z, seed) {
    return {
      x: x, z: z,
      h: 5 + hash01(seed) * 4,
      rotY: hash01(seed + 11) * Math.PI * 2,
      scale: 1,                 /* buildBackdrop jitters this per tree */
      color: new THREE.Color().setHSL(0.28 + hash01(seed + 7) * 0.06, 0.55,
        0.13 + hash01(seed + 3) * 0.07),
      matrices: null            /* [trunk, cone1, cone2] world matrices */
    };
  }

  function backdropConeMatrix(base, radius, height, y) {
    return base.clone()
      .multiply(new THREE.Matrix4().makeTranslation(0, y, 0))
      .multiply(new THREE.Matrix4().makeScale(radius, height, radius));
  }

  /* Six InstancedMeshes for the whole treeline: per band (full/mid/far)
     one trunk mesh and one cone mesh — both cones of a tree share the
     cone mesh, two instances per tree. Materials are shared across all
     trees now (the old per-tree materials are gone): one brown trunk
     material, one white leaf material whose per-tree color rides as
     instanceColor. */
  function buildBackdropBatch() {
    if (!backdropTrees.length || !root) return;
    var trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 });
    var leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    var segs = [{ trunk: 6, cone: 7 }, { trunk: 4, cone: 5 }, { trunk: 3, cone: 4 }];
    var n = backdropTrees.length;
    var bands = [];
    for (var b = 0; b < 3; b++) {
      var cast = b < 2;   /* far starts off; the menu can enable it */
      var trunk = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.22, 0.3, 2.2, segs[b].trunk), trunkMat, n);
      var cones = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1, 1, segs[b].cone), leafMat, n * 2);
      [trunk, cones].forEach(function (m) {
        m.name = 'backdrop-tree';
        m.castShadow = cast;
        m.frustumCulled = true;   /* per-band sphere, recomputed on rebuild */
        m.visible = false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        root.add(m);
      });
      bands.push({ trunk: trunk, cones: cones });
    }
    /* Per-tree world matrices for the three parts, built once (trees
       never move). Cone geometry is unit radius/height; radius, height
       and height position ride in the instance matrix — cone 1: r 2.1,
       h*0.6 at y 2.2+h*0.3; cone 2: r 1.4, h*0.45 at y 2.2+h*0.62,
       the original placements. */
    var q = new THREE.Quaternion(), e = new THREE.Euler();
    backdropTrees.forEach(function (t) {
      e.set(0, t.rotY, 0);
      q.setFromEuler(e);
      var base = new THREE.Matrix4().compose(
        new THREE.Vector3(t.x, 0, t.z), q,
        new THREE.Vector3(t.scale, t.scale, t.scale));
      t.matrices = [
        base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.1, 0)),
        backdropConeMatrix(base, 2.1, t.h * 0.6, 2.2 + t.h * 0.3),
        backdropConeMatrix(base, 1.4, t.h * 0.45, 2.2 + t.h * 0.62)
      ];
    });
    backdropBatch = { bands: bands };
  }

  /* Re-assign every tree to its LOD band and rebuild the instance
     lists. Runs from scene.onBeforeRender — once per rendered frame,
     with the same camera the renderer is about to use, the moment the
     old per-tree LODs switched levels. Skipped when nothing moved. */
  function updateBackdropBatch(camera) {
    if (!backdropBatch) {
      if (!backdropTrees.length || !root) return;
      buildBackdropBatch();
    }
    /* The menu camera can be far from the player while its treeline is
       still inside the shadow camera. Far pines cast there; gameplay
       keeps the far-band optimization. */
    var menu = RC.app && typeof RC.app.getState === 'function' &&
      RC.app.getState() === 'menu';
    backdropBatch.bands[2].trunk.castShadow = menu;
    backdropBatch.bands[2].cones.castShadow = menu;
    var fog = scene && scene.fog;
    var far = fog && typeof fog.far === 'number' && fog.far > 0 ? fog.far : 0;
    var limit = far > 0 ? far + 20 : Infinity;   /* the cullables rule */
    var cp = camera.position;
    var zoom = camera.zoom || 1;
    var sig = far + '|' + cp.x.toFixed(2) + '|' + cp.y.toFixed(2) + '|' +
      cp.z.toFixed(2) + '|' + zoom;
    if (sig === backdropSig) return;
    backdropSig = sig;
    var counts = [0, 0, 0];
    var limit2 = limit * limit;
    for (var i = 0; i < backdropTrees.length; i++) {
      var t = backdropTrees[i];
      var dx = t.x - cp.x, dz = t.z - cp.z;
      if (dx * dx + dz * dz >= limit2) continue;       /* fogged out */
      var dy = -cp.y;                                   /* trees sit at y=0 */
      var d3 = Math.sqrt(dx * dx + dy * dy + dz * dz) / zoom;
      var b = d3 < 60 ? 0 : d3 < 150 ? 1 : 2;           /* the pinned bands */
      var band = backdropBatch.bands[b];
      var slot = counts[b]++;
      band.trunk.setMatrixAt(slot, t.matrices[0]);
      band.cones.setMatrixAt(slot * 2, t.matrices[1]);
      band.cones.setMatrixAt(slot * 2 + 1, t.matrices[2]);
      band.cones.setColorAt(slot * 2, t.color);
      band.cones.setColorAt(slot * 2 + 1, t.color);
    }
    for (var b2 = 0; b2 < 3; b2++) {
      var band2 = backdropBatch.bands[b2];
      var n = counts[b2];
      [band2.trunk, band2.cones].forEach(function (m) {
        m.count = m === band2.cones ? n * 2 : n;
        m.visible = n > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        /* fresh bounds so the renderer frustum-culls the whole band
           when none of its trees are in view (menu, town centre) */
        if (n > 0) m.computeBoundingSphere();
      });
    }
  }

  /* ---- menu nature batch (bounded experiment) ------------------------
   * The 29 placed tree LODs cost up to 64 draws in the menu, yet every
   * one of them stays in the far LOD band for the whole orbit (closest
   * 3D camera distance 151.0 m against the 150 m band edge), so their
   * far levels are static for the entire menu. In WEAK mode only, and
   * only while the state is 'menu', they are swapped for two
   * vertex-color batches (flat/smooth) baked from those far levels:
   * each source material's linear color is copied into a per-vertex
   * color attribute and one shared white material renders the batch.
   * Play, intro and the strong-GPU path never see the swap. */

  var menuNature = null;        /* { trees, batches, spheres } once built */
  var menuNatureTried = false;
  var menuNatureSwap = false;
  var menuNatureFrustum = new THREE.Frustum();
  var menuNatureMatrix = new THREE.Matrix4();

  function bakeMenuNatureGeos(items) {
    /* mergeStaticGeos math plus a per-vertex color copied from each
       source material's linear color; inputs are NOT disposed - the
       original LODs stay alive for play and the strong path */
    var vTotal = 0, iTotal = 0;
    for (var a = 0; a < items.length; a++) {
      var g = items[a].geo;
      vTotal += g.attributes.position.count;
      iTotal += g.index ? g.index.count : g.attributes.position.count;
    }
    var positions = new Float32Array(vTotal * 3);
    var normals = new Float32Array(vTotal * 3);
    var uvs = new Float32Array(vTotal * 2);
    var colors = new Float32Array(vTotal * 3);
    var indices = new (vTotal > 65535 ? Uint32Array : Uint16Array)(iTotal);
    var v = new THREE.Vector3();
    var nm = new THREE.Matrix3();
    var vOff = 0, iOff = 0;
    for (var m = 0; m < items.length; m++) {
      var geo = items[m].geo, mat4 = items[m].matrix;
      var pos = geo.attributes.position, nor = geo.attributes.normal;
      var uv = geo.attributes.uv, index = geo.index;
      var vCount = pos.count;
      var iCount = index ? index.count : vCount;
      var col = items[m].material.color;
      nm.getNormalMatrix(mat4);
      for (var i = 0; i < vCount; i++) {
        var o3 = (vOff + i) * 3, o2 = (vOff + i) * 2;
        v.fromBufferAttribute(pos, i).applyMatrix4(mat4);
        positions[o3] = v.x; positions[o3 + 1] = v.y; positions[o3 + 2] = v.z;
        if (nor) {
          v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
          normals[o3] = v.x; normals[o3 + 1] = v.y; normals[o3 + 2] = v.z;
        }
        if (uv) { uvs[o2] = uv.getX(i); uvs[o2 + 1] = uv.getY(i); }
        colors[o3] = col.r; colors[o3 + 1] = col.g; colors[o3 + 2] = col.b;
      }
      for (var k = 0; k < iCount; k++) {
        indices[iOff + k] = (index ? index.getX(k) : k) + vOff;
      }
      vOff += vCount; iOff += iCount;
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    out.setIndex(new THREE.BufferAttribute(indices, 1));
    return out;
  }

  function buildMenuNature() {
    /* weak mode only: core.js sets shadowMap.enabled = !weak, the same
       idiom world.js:675 and pedestrians.js:424 already use */
    var r = RC.core && RC.core.renderer;
    if (!r || !r.shadowMap || r.shadowMap.enabled) return null;
    var trees = [];
    root.children.forEach(function (c) {
      if (c.isLOD && c.name && c.name.indexOf('tree_') === 0) trees.push(c);
    });
    if (!trees.length) return null;
    root.updateMatrixWorld(true);
    var groups = { flat: [], smooth: [] };
    var spheres = [];
    trees.forEach(function (t) {
      var far = t.levels[0];
      t.levels.forEach(function (l) { if (l.distance > far.distance) far = l; });
      far.object.traverse(function (c) {
        if (!c.isMesh) return;
        var item = { geo: c.geometry, matrix: c.matrixWorld.clone(),
          material: c.material };
        (c.material.flatShading ? groups.flat : groups.smooth).push(item);
        /* world-space sphere mirroring the renderer's own per-mesh
           culling, so tree-free menu angles draw nothing */
        var g = c.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        spheres.push(g.boundingSphere.clone().applyMatrix4(c.matrixWorld));
      });
    });
    var batches = [];
    [['flat', groups.flat], ['smooth', groups.smooth]].forEach(function (pair) {
      var items = pair[1];
      if (!items.length) return;
      var mat = items[0].material.clone();
      mat.color.setRGB(1, 1, 1);          /* linear white: vColor carries the hue */
      mat.vertexColors = true;
      var mesh = new THREE.Mesh(bakeMenuNatureGeos(items), mat);
      mesh.name = 'menu-nature-' + pair[0];
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      root.add(mesh);
      batches.push(mesh);
    });
    return { trees: trees, batches: batches, spheres: spheres };
  }

  function applyMenuNatureSwap(on) {
    if (!menuNature || on === menuNatureSwap) return;
    menuNatureSwap = on;
    menuNature.trees.forEach(function (t) { t.visible = !on; });
    menuNature.batches.forEach(function (b) { b.visible = on; });
  }

  function updateMenuNature(camera) {
    var st = RC.app && typeof RC.app.getState === 'function' ?
      RC.app.getState() : null;
    if (st !== 'menu') {
      applyMenuNatureSwap(false);
      return;
    }
    if (!menuNature) {
      if (menuNatureTried) return;      /* strong path: never built */
      menuNatureTried = true;
      menuNature = buildMenuNature();
      if (!menuNature) return;
    }
    /* any original nature mesh inside the frustum? mirrors the
       renderer's per-mesh culling so tree-free angles draw nothing */
    if (camera.parent === null) camera.updateMatrixWorld();
    menuNatureMatrix.copy(camera.matrixWorld).invert();
    menuNatureMatrix.premultiply(camera.projectionMatrix);
    menuNatureFrustum.setFromProjectionMatrix(menuNatureMatrix);
    var spheres = menuNature.spheres, any = false;
    for (var i = 0; i < spheres.length; i++) {
      if (menuNatureFrustum.intersectsSphere(spheres[i])) { any = true; break; }
    }
    applyMenuNatureSwap(any);
  }

  function buildBackdrop() {
    /* tree line beyond +/-550 (sec.1) with a gap where the highway
       passes; the station and its tracks sit in front of the west line */
    var step = 22;
    var seed = 1;
    function row(fixed, axis, skipHi) {
      for (var v = -554; v <= 554; v += step) {
        if (skipHi && v > 378 && v < 422) continue; /* highway gap */
        /* Seeded jitter so the row reads as a treeline, not a picket
           fence: along-row +/-5 m (gaps 12-32 m around the 22 m step),
           lateral 0-2.5 m OUTWARD only, so no trunk ever moves toward
           the roads, the station tracks or the highway, and scale
           0.92-1.08 about the grounded origin. Height, leaf color and
           rotation already vary per seed inside backdropTree. Near the
           highway gap the along-row jitter clamps back to the slot. */
        var jv = v + (hash01(seed + 13) - 0.5) * 10;
        if (skipHi && jv > 376 && jv < 424) jv = v;
        /* Leave the view down both tracks clear of the first pine.
           The eastern rail stop ends at x=-551.15, crowns reach 2.3 m. */
        if (axis === 'x' && fixed < 0) jv = Math.max(jv, -548);
        var jf = fixed + (fixed < 0 ? -1 : 1) * hash01(seed + 17) * 2.5;
        var x = axis === 'x' ? jv : jf;
        var z = axis === 'x' ? jf : jv;
        var tree = backdropTree(x, z, seed);
        tree.scale = 0.92 + hash01(seed + 19) * 0.16;
        backdropTrees.push(tree);
        seed++;
      }
    }
    row(-562, 'x', true);   /* north (crosses the tracks' north end) */
    row(562, 'x', true);    /* south */
    row(-562, 'z', false);  /* west (behind the station tracks) */
    row(562, 'z', false);   /* east */
    /* a few trees across the tracks' south end (z=-340): the map fades
       both track ends into the tree line. Keep even the nearer crowns
       beyond the buffer stops, which extend to z=-338.44. */
    for (var t = 0; t < 6; t++) {
      var tx = -560 + t * 4.5, tz = -335 + (t % 2) * 3;
      backdropTrees.push(backdropTree(tx, tz, 7000 + t));
    }
    buildBackdropBatch();
    if (RC.models && RC.models.backdrop &&
        typeof RC.models.backdrop.hillRidge === 'function') {
      buildHillRing();
      return;
    }
    /* fallback when the backdrop model is not loaded: stretched spheres */
    var hillMat = new THREE.MeshLambertMaterial({ color: 0x6b8a5a });
    var hills = [
      { x: 0, z: -640, sx: 700, sz: 50 },
      { x: 0, z: 640, sx: 700, sz: 50 },
      { x: -640, z: 0, sx: 50, sz: 700 },
      { x: 640, z: 0, sx: 50, sz: 700 }
    ];
    for (var i = 0; i < hills.length; i++) {
      var h = hills[i];
      var m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10), hillMat);
      m.scale.set(h.sx, 40, h.sz);
      m.position.set(h.x, -6, h.z);
      root.add(m);
    }
  }

  /* Ring of low hill ridges beyond the tree line (map sec.1). The model
     runs along X at rotation.y = 0; the ring sits at +/-585 so its
     meandering foot stays clear of the tree rows (+/-562), the station
     and tracks (west edge exception: the station sits in front of the
     line), and the highway passes through the gap at x 380..420. */
  function buildHillRing() {
    var H = RC.models.backdrop.hillRidge;
    var R = 585, L = 140, HT = 12;
    var centers = [-490, -350, -210, -70, 70, 210, 350, 490];
    function seg(x, z, len, rotY) {
      var m = H(len, HT);
      m.position.set(x, 0, z);
      m.rotation.y = rotY || 0;
      root.add(m);
    }
    for (var i = 0; i < centers.length; i++) {
      var c = centers[i];
      seg(R, c, L, Math.PI / 2);   /* east side, runs along Z */
      seg(-R, c, L, Math.PI / 2);  /* west side */
      if (c === 350) {
        /* north/south: short segment ending before the highway gap */
        seg(330, -R, 100, 0);
        seg(330, R, 100, 0);
      } else {
        seg(c, -R, L, 0);          /* north side, runs along X */
        seg(c, R, L, 0);           /* south side */
      }
    }
  }

  /* Placement check (matador M-3734/M-3825): no tree may stand on
     paved paths, sidewalks or roads — trunk OR crown. Returns true
     when the position is on or too close to a paved surface. Checks
     the road graph via nearestRoad (centerline distance vs class
     half-width + 3 m sidewalk + 2.5 m crown margin) and the two
     park-path decals (hardcoded in buildGuardedExtras: 84 m x 3 m
     crossing at (-450,-150); margin is path half-width 1.5 + crown
     radius 2.1 rounded up to 2.5). */
  function treeOnPaved(x, z) {
    var near = nearestRoad({ x: x, z: z });
    if (near && near.dist < Infinity) {
      var widths = (RC.roads && RC.roads.widths) || {};
      var half = (widths[near['class']] || 12) / 2;
      var sidewalk = near['class'] === 'ramp' ? 0 : 3; /* ramps have none */
      if (near.dist < half + sidewalk + 2.5) return true;
    }
    var PATH_HALF = 1.5 + 2.5; /* path half-width + crown margin */
    /* Path along X at z=-150, x in [-492, -408] */
    if (x >= -492 && x <= -408 && Math.abs(z + 150) < PATH_HALF) return true;
    /* Path along Z at x=-450, z in [-192, -108] */
    if (z >= -192 && z <= -108 && Math.abs(x + 450) < PATH_HALF) return true;
    return false;
  }

  function buildPlacements() {
    var list = (RC.data && RC.data.placements) || [];
    if (!RC.models) return;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var parts = String(p.model).split('.');
      var coll = RC.models[parts[0]];
      var fn = coll && coll[parts[1]];
      if (typeof fn !== 'function') continue; /* model file not merged */
      /* Tree placement check: drop trees on paved paths/roads. */
      if (p.model === 'nature.tree' && treeOnPaved(p.x, p.z)) continue;
      var obj;
      if (p.model === 'nature.fence') obj = fn(p.variant);       /* variant = length */
      else if (p.model === 'nature.tree') obj = fn(p.variant);
      else if (p.model === 'buildings.house') obj = fn(p.variant, p.height);
      else obj = fn();
      if (!obj) continue;
      obj.position.set(p.x, 0, p.z);
      obj.rotation.y = p.rotationY || 0;
      if (p.radius !== undefined) obj.userData.radius = p.radius;
      if (p.poi) {
        obj.userData.poi = p.poi;
        /* record POI buildings for the driveway derivation below;
           marker rings share the poi key and come later in the list */
        if (parts[0] === 'buildings' && !placedByPoi[p.poi]) {
          placedByPoi[p.poi] = obj;
        }
      }
      if (p.model === 'buildings.house' && !p.poi && obj.userData.size) {
        placedHouses.push({ x: p.x, z: p.z, rotY: p.rotationY || 0, size: obj.userData.size });
      }
      root.add(obj);
    }
  }

  var parkedBatchParts = [];

  /* Merge transformed position/normal/uv geometries into one. The
     vendored three r152 has no BufferGeometryUtils; inputs are disposed
     after their vertices are copied. Batch items may also carry car and
     own: their original index ranges let a driven root leave and rejoin
     its shared batch without moving the other cars' geometry. */
  function mergeStaticGeos(items) {
    var vTotal = 0, iTotal = 0;
    for (var a = 0; a < items.length; a++) {
      var g = items[a].geo;
      vTotal += g.attributes.position.count;
      iTotal += g.index ? g.index.count : g.attributes.position.count;
    }
    var positions = new Float32Array(vTotal * 3);
    var normals = new Float32Array(vTotal * 3);
    var uvs = new Float32Array(vTotal * 2);
    var indices = new (vTotal > 65535 ? Uint32Array : Uint16Array)(iTotal);
    var ranges = [];
    var v = new THREE.Vector3();
    var nm = new THREE.Matrix3();
    var vOff = 0, iOff = 0;
    for (var m = 0; m < items.length; m++) {
      var geo = items[m].geo, mat4 = items[m].matrix;
      var pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
      var index = geo.index;
      var vCount = pos.count;
      var iCount = index ? index.count : vCount;
      nm.getNormalMatrix(mat4);
      for (var i = 0; i < vCount; i++) {
        var o3 = (vOff + i) * 3, o2 = (vOff + i) * 2;
        v.fromBufferAttribute(pos, i).applyMatrix4(mat4);
        positions[o3] = v.x; positions[o3 + 1] = v.y; positions[o3 + 2] = v.z;
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        normals[o3] = v.x; normals[o3 + 1] = v.y; normals[o3 + 2] = v.z;
        uvs[o2] = uv.getX(i); uvs[o2 + 1] = uv.getY(i);
      }
      var rangeStart = iOff;
      for (var k = 0; k < iCount; k++) {
        indices[iOff + k] = (index ? index.getX(k) : k) + vOff;
      }
      if (items[m].car) {
        ranges.push({ car: items[m].car, own: items[m].own,
          start: rangeStart, count: iCount,
          indices: indices.slice(rangeStart, rangeStart + iCount) });
      }
      vOff += vCount; iOff += iCount;
      geo.dispose();
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    out.setIndex(new THREE.BufferAttribute(indices, 1));
    if (ranges.length) out.userData.parkedRanges = ranges;
    return out;
  }

  function parkedMaterialKey(mesh) {
    var m = mesh.material;
    return [m.type, m.map ? m.map.uuid : '-', m.color ? m.color.getHexString() : '-',
      m.emissive ? m.emissive.getHexString() : '-', m.emissiveIntensity,
      m.roughness, m.metalness, m.side, m.transparent, m.opacity,
      mesh.castShadow, mesh.receiveShadow, mesh.renderOrder].join('|');
  }

  /* Merge repeated static material groups while preserving the root's
     collision metadata. Each root keeps its own shadow mesh for driving;
     the shared batch and the root copy are switched in the frame tick. */
  function mergeParkedCar(car, shadowItems) {
    car.updateMatrixWorld(true);
    var invCar = new THREE.Matrix4().copy(car.matrixWorld).invert();
    var invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    var groups = {}, order = [], shadowMeshes = [];
    car.traverse(function (o) {
      if (!o.isMesh) return;
      if (o.name === 'contact-shadow') {
        shadowMeshes.push(o);
        shadowItems.push({
          geo: o.geometry.clone(),
          matrix: new THREE.Matrix4().multiplyMatrices(invRoot, o.matrixWorld),
          material: o.material.clone(), car: car, own: o,
          renderOrder: o.renderOrder,
          castShadow: o.castShadow, receiveShadow: o.receiveShadow
        });
        return;
      }
      var key = parkedMaterialKey(o);
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(o);
    });
    var parts = [], mergedMeshes = [];
    order.forEach(function (key) {
      var meshes = groups[key];
      if (meshes.length < 2) return;
      var items = meshes.map(function (o) {
        return { geo: o.geometry,
          matrix: new THREE.Matrix4().multiplyMatrices(invCar, o.matrixWorld) };
      });
      var first = meshes[0];
      var part = new THREE.Mesh(mergeStaticGeos(items), first.material);
      part.name = 'parked-static-' + parts.length;
      part.castShadow = first.castShadow;
      part.receiveShadow = first.receiveShadow;
      part.renderOrder = first.renderOrder;
      parts.push(part);
      mergedMeshes.push.apply(mergedMeshes, meshes);
      for (var i = 1; i < meshes.length; i++) {
        if (meshes[i].material !== first.material) meshes[i].material.dispose();
      }
    });
    mergedMeshes.forEach(function (o) { if (o.parent) o.parent.remove(o); });
    shadowMeshes.forEach(function (o) { o.visible = false; });
    parts.forEach(function (part) { car.add(part); });
  }

  /* Keep the emissive mesh under its root for driving, and put a cloned
     copy in the shared parked batch. Body paint stays a separate material. */
  function batchParkedTaillights(car, items) {
    car.updateMatrixWorld(true);
    var invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    var meshes = [];
    car.traverse(function (o) {
      if (!o.isMesh || o.name !== 'taillight') return;
      meshes.push(o);
      items.push({
        geo: o.geometry.clone(),
        matrix: new THREE.Matrix4().multiplyMatrices(invRoot, o.matrixWorld),
        material: o.material.clone(), car: car, own: o,
        renderOrder: o.renderOrder,
        castShadow: o.castShadow, receiveShadow: o.receiveShadow
      });
    });
    meshes.forEach(function (o) { o.visible = false; });
  }

  function buildParkedBatches(items, name) {
    var groups = {}, order = [];
    items.forEach(function (item) {
      var key = parkedMaterialKey(item);
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(item);
    });
    order.forEach(function (key, index) {
      var group = groups[key], first = group[0];
      var geo = mergeStaticGeos(group);
      var mesh = new THREE.Mesh(geo, first.material);
      mesh.name = name + (index ? '-' + index : '');
      mesh.renderOrder = first.renderOrder;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      (geo.userData.parkedRanges || []).forEach(function (range) {
        parkedBatchParts.push({ car: range.car, own: range.own, mesh: mesh,
          start: range.start, count: range.count, indices: range.indices,
          inWorld: true });
      });
      for (var i = 1; i < group.length; i++) {
        if (group[i].material !== first.material) group[i].material.dispose();
      }
      root.add(mesh);
    });
  }

  function updateParkedBatchParts() {
    for (var i = 0; i < parkedBatchParts.length; i++) {
      var part = parkedBatchParts[i];
      var inWorld = part.car.parent === root;
      if (inWorld === part.inWorld) continue;
      var index = part.mesh.geometry.index;
      if (inWorld) index.array.set(part.indices, part.start);
      else index.array.fill(0, part.start, part.start + part.count);
      index.needsUpdate = true;
      part.own.visible = !inWorld;
      part.inWorld = inWorld;
    }
  }

  function buildParkedCars() {
    if (!RC.models || !RC.models.vehicles) return;
    var shadowItems = [], taillightItems = [];
    root.updateMatrixWorld(true);
    /* Pinned spawn list (pure data, also read by the police module for
       the car-theft trigger): place exactly these when present. */
    var list = RC.data && RC.data.parkedCars;
    if (list && list.length) {
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (startPos) {
          var sdx = p.x - startPos.x, sdz = p.z - startPos.z;
          if (sdx * sdx + sdz * sdz < 144) continue; /* keep the start clear */
        }
        var parts = String(p.model || 'vehicles.sedan').split('.');
        var coll = RC.models[parts[0]];
        var fn = coll && coll[parts[1]];
        if (typeof fn !== 'function') continue;
        var obj = p.variant !== undefined ? fn(p.variant) : fn();
        if (!obj) continue;
        obj.position.set(p.x, 0, p.z);
        obj.rotation.y = p.rotationY || 0;
        root.add(obj);
        mergeParkedCar(obj, shadowItems);
        batchParkedTaillights(obj, taillightItems);
      }
      buildParkedBatches(shadowItems, 'parked-car-contact-shadows');
      buildParkedBatches(taillightItems, 'parked-car-taillights');
      return;
    }
    /* Fallback when the data file is not loaded: derive 2 cars per
       street-edge side in the parking lane (offset +/-4.75). */
    var palette = [0x4f86c6, 0xb8443a, 0x3f7a4f, 0xd8d8d8, 0x2e2e34, 0xc9a227, 0x7a4f9e];
    var edges = graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if (e.class !== 'street') continue; /* parking lanes: street only */
      var a = graph.nodes[e.a], b = graph.nodes[e.b];
      var dx = b.x - a.x, dz = b.z - a.z;
      var len = Math.sqrt(dx * dx + dz * dz) || 1;
      var ux = dx / len, uz = dz / len;
      var nx = -uz, nz = ux; /* right of a->b (drive on the right) */
      for (var s = -1; s <= 1; s += 2) {
        for (var k = 0; k < 2; k++) {
          var h = hash01(i * 97 + (s + 1) * 13 + k * 7);
          var t = 0.2 + h * 0.6;
          var px = a.x + dx * t + nx * s * 4.75;
          var pz = a.z + dz * t + nz * s * 4.75;
          /* keep the pinned start pose clear of parked cars */
          if (startPos) {
            var sdx = px - startPos.x, sdz = pz - startPos.z;
            if (sdx * sdx + sdz * sdz < 144) continue;
          }
          /* that side's travel direction (drive on the right): the s>0 side
             is the right of a->b, where a->b traffic drives */
          var fx = s > 0 ? ux : -ux;
          var fz = s > 0 ? uz : -uz;
          var ci = Math.floor(hash01(i * 31 + k * 17 + (s + 1) * 5) * palette.length) % palette.length;
          var car = RC.models.vehicles.sedan(palette[ci]);
          car.position.set(px, 0, pz);
          car.rotation.y = Math.atan2(-fx, -fz);
          root.add(car);
          mergeParkedCar(car, shadowItems);
          batchParkedTaillights(car, taillightItems);
        }
      }
    }
    buildParkedBatches(shadowItems, 'parked-car-contact-shadows');
    buildParkedBatches(taillightItems, 'parked-car-taillights');
  }

  /* Guarded placements for model files not merged yet: the code below
   * activates as soon as RC.models.airport / .railway / .decals exist
   * (adding their script tags activates them). Coordinates per
   * map-layout.md v2 sec.7/8. */
  /* Distance along the ray (ox,oz)+t*(dx,dz), t>0, where it crosses edge
     e's centreline segment, or -1 when it misses. 2D cross products. */
  function rayEdgeT(ox, oz, dx, dz, e) {
    var a = graph.nodes[e.a], b = graph.nodes[e.b];
    if (!a || !b) return -1;
    var ex = b.x - a.x, ez = b.z - a.z;
    var den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-6) return -1;
    var t = ((a.x - ox) * ez - (a.z - oz) * ex) / den;
    var s = ((a.x - ox) * dz - (a.z - oz) * dx) / den;
    if (t <= 0 || s < 0 || s > 1) return -1;
    return t;
  }

  function buildGuardedExtras() {
    if (!RC.models) return;
    var M = RC.models;

    if (M.airport) {
      if (M.airport.terminal) {
        var terminal = M.airport.terminal();
        terminal.position.set(30, 0, 400);
        root.add(terminal);
      }
      if (M.airport.controlTower) {
        var tower = M.airport.controlTower();
        tower.position.set(48, 0, 418);
        root.add(tower);
      }
      if (M.airport.propPlane) {
        var plane = M.airport.propPlane();
        plane.position.set(-70, 0, 480);
        plane.rotation.y = Math.PI / 2; /* aligned with the runway */
        root.add(plane);
      }
    }

    if (M.railway && M.railway.railTrackPair) {
      /* two visual-only tracks, z=-560..-340 (sec.7), placed as one
         paired batch (plain parts merged across the pair, each track
         keeps its own gravel top). The pair sits at x=-555.5, so the
         tracks run at -558.5/-552.5: the station's west wall is at
         -549.3 and the backdrop tree line starts near -562.5, so both
         tracks pass behind the building with clear grass on either
         side (the old -552/-546 placement put the eastern track
         through the station's back wall). The world fades the ends
         into the tree line/fog */
      var pair = M.railway.railTrackPair(220, 6);
      pair.position.set(-555.5, 0, -450);
      root.add(pair);
      cullables.push({ obj: pair, x: -555.5, z: -450, reach: 112 });
    }

    if (M.decals) {
      var D = M.decals;
      function decal(fn, args, x, z, rotY) {
        if (typeof fn !== 'function') return null;
        var obj = fn.apply(null, args);
        if (!obj) return null;
        obj.position.set(x, 0, z);
        obj.rotation.y = rotY || 0;
        root.add(obj);
        return obj;
      }
      function drivewayZ(x, zFrom, zTo) {
        var len = Math.abs(zTo - zFrom);
        if (len >= 2) decal(D.driveway, [len], x, (zFrom + zTo) / 2, 0);
      }
      function drivewayX(z, xFrom, xTo) {
        var len = Math.abs(xTo - xFrom);
        if (len >= 2) decal(D.driveway, [len], (xFrom + xTo) / 2, z, Math.PI / 2);
      }
      /* hospital driveway: Main St north edge (z=-308) to the building's
         south face (sec.7) */
      var hosp = placedByPoi.hospital;
      if (hosp && hosp.userData.size) {
        drivewayZ(-250, hosp.position.z + hosp.userData.size.z / 2, -308);
      }
      /* clinic driveway: x=100 road west edge (x=96) to the east face */
      var clinic = placedByPoi.clinic;
      if (clinic && clinic.userData.size) {
        drivewayX(-450, clinic.position.x + clinic.userData.size.x / 2, 96);
      }
      /* blue house driveway: North St south edge (z=-494) to the north face */
      var bh = placedByPoi.blueHouse;
      if (bh && bh.userData.size) {
        drivewayZ(-150, -494, bh.position.z - bh.userData.size.z / 2);
      }
      /* farm driveways (sec.8 table; barns are 20x12 per the map) */
      drivewayX(-430, 104, 144);   /* A: x=100 road -> barn west face */
      drivewayZ(250, 66, 96);      /* B: z=100 road -> barn south face */
      drivewayZ(-150, 266, 296);   /* C: z=300 road -> barn south face */
      drivewayZ(250, 304, 444);    /* D: z=300 road -> barn north face */
      /* crop fields over the sec.8 field rects, rows along the long axis */
      decal(D.cropField, [100, 120], 170, -430, Math.PI / 2);  /* A 120x100 */
      decal(D.cropField, [100, 150], 215, -10, Math.PI / 2);    /* B 150x100 */
      decal(D.cropField, [160, 200], -150, 200, Math.PI / 2);   /* C 200x160 */
      decal(D.cropField, [140, 190], 245, 450, Math.PI / 2);    /* D 190x140 */
      /* runway (sec.8): 240x24 centered (0,480) */
      decal(D.runwayStrip, [], 0, 480, 0);
      /* parking: clinic lot + airport turnaround at N24 */
      decal(D.parkingLot, [20, 14], 80, -468, 0);
      decal(D.parkingLot, [30, 20], 0, 432, 0);
      /* park block paths (sec.7): a crossing at the park center. 84 m so
         each end tucks 1 m under the raised block-side sidewalks (inner
         edges 82 m apart) - at 80 m every end stopped 1 m short on grass
         with a squared cut. Curb ramps carry the flush path up to the
         raised sidewalk tops at all four ends. */
      decal(D.parkPath, [84, true], -450, -150, 0);
      decal(D.parkPath, [84, true], -450, -150, Math.PI / 2);

      /* Front paths for city houses: a paved walk from each door to the nearest road's
         sidewalk, built from the park path factory (sidewalk texture,
         curb ramp at the road end). Both ends tuck under what they meet
         — the door end hides its ramp inside the house, the road end
         tucks 1 m under the raised sidewalk so the ramp meets its top —
         and the tiling is baked into the UVs so the whole set bakes into
         one mesh (one draw call) like the intersection paint below. */
      if (typeof D.parkPath === 'function' && graph && placedHouses.length) {
        var pathGroups = [];
        for (var hi = 0; hi < placedHouses.length; hi++) {
          var hs = placedHouses[hi];
          var outX = Math.sin(hs.rotY), outZ = Math.cos(hs.rotY);
          var halfD = (hs.size ? hs.size.z : 8) / 2 + 0.12;
          var ox = hs.x + outX * halfD, oz = hs.z + outZ * halfD;
          var bestT = -1, bestCls = 'street';
          for (var ei2 = 0; ei2 < graph.edges.length; ei2++) {
            var t2 = rayEdgeT(ox, oz, outX, outZ, graph.edges[ei2]);
            if (t2 > 0 && (bestT < 0 || t2 < bestT)) { bestT = t2; bestCls = graph.edges[ei2].class; }
          }
          if (bestT < 0 || bestT > 45) continue;
          var vis = bestT - widthOf(bestCls) / 2 - 3;  /* stop at the 3 m sidewalk */
          if (vis < 3) continue;
          var pathL = vis + 1 + 2.5;                /* road tuck 1 m + door tuck 2.5 m */
          if (pathL <= 4) continue;
          var midD = (vis - 1.5) / 2;
          var grp = decal(D.parkPath, [pathL, true],
            ox + outX * midD, oz + outZ * midD, Math.atan2(outX, outZ));
          if (!grp) continue;
          /* bake the 3 m tiling into the UVs so one shared material
             serves every path (plane v spans the length, ramps are in
             metres from the extrude UV generator) */
          var planeUv = grp.children[0] && grp.children[0].geometry &&
            grp.children[0].geometry.attributes.uv;
          if (planeUv) {
            for (var ui = 0; ui < planeUv.count; ui++) planeUv.setY(ui, planeUv.getY(ui) * (pathL / 3));
          }
          for (var ci = 1; ci < grp.children.length; ci++) {
            var cuv = grp.children[ci].geometry && grp.children[ci].geometry.attributes.uv;
            if (!cuv) continue;
            for (var ui2 = 0; ui2 < cuv.count; ui2++) {
              cuv.setX(ui2, cuv.getX(ui2) / 3);
              cuv.setY(ui2, cuv.getY(ui2) / 3);
            }
          }
          pathGroups.push(grp);
        }
        if (pathGroups.length) {
          var walkTex = null;
          try {
            if (RC.textures && typeof RC.textures.sidewalk === 'function') walkTex = RC.textures.sidewalk();
          } catch (e) { walkTex = null; }
          if (walkTex) {
            walkTex.wrapS = THREE.RepeatWrapping;
            walkTex.wrapT = THREE.RepeatWrapping;
            walkTex.repeat.set(1, 1);
          }
          var pathsMerged = mergeDecalMeshes(pathGroups, {
            map: walkTex, color: walkTex ? 0xffffff : 0x99998f, roughness: 0.95, metalness: 0
          }, 'front-paths');
          if (pathsMerged) root.add(pathsMerged);
          disposeGroups(pathGroups);
        }
      }

      /* intersection paint: the deterministic placement list from
         decals.js (crosswalks, lane arrows), created through the same
         decal() helper as the other decals, then baked into one mesh
         so ~a hundred small paint quads cost a single draw call */
      if (intersectionMarks && intersectionMarks.length) {
        var paintGroups = [];
        for (var mi = 0; mi < intersectionMarks.length; mi++) {
          var mk = intersectionMarks[mi];
          var obj = decal(D[mk.make], mk.args, mk.x, mk.z, mk.rotY);
          if (obj) paintGroups.push(obj);
        }
        var paintMerged = mergeDecalMeshes(paintGroups, {
          color: 0xf0f0e8, roughness: 0.9, metalness: 0,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
        }, 'markings-intersection');
        if (paintMerged) root.add(paintMerged);
        disposeGroups(paintGroups);
      }

      /* manhole covers: deterministic, in a lane center along city
         streets and arterials, clear of junctions and of the
         intersection paint; baked into one mesh like the paint */
      if (typeof D.manhole === 'function') {
        var marks = intersectionMarks || [];
        var mhGroups = [];
        for (var ei = 0; ei < graph.edges.length; ei++) {
          var e3 = graph.edges[ei];
          if (e3.class !== 'street' && e3.class !== 'arterial') continue;
          var a3 = graph.nodes[e3.a], b3 = graph.nodes[e3.b];
          if (!a3 || !b3) continue;
          var dx3 = b3.x - a3.x, dz3 = b3.z - a3.z;
          var len3 = Math.sqrt(dx3 * dx3 + dz3 * dz3);
          if (len3 < 1) continue;
          var ux3 = dx3 / len3, uz3 = dz3 / len3;
          var trimA3 = patchHalf(e3.a), trimB3 = patchHalf(e3.b);
          var usable3 = len3 - trimA3 - trimB3;
          if (usable3 < 14) continue;
          var sx3 = a3.x + ux3 * trimA3, sz3 = a3.z + uz3 * trimA3;
          var s3 = 8 + edgeHash(ei * 3 + 1) * 16;
          while (s3 < usable3 - 8) {
            var lat3 = (edgeHash(ei * 7 + Math.floor(s3 * 5)) < 0.5 ? -1 : 1) * LANE_OFFSET;
            var mx = sx3 + ux3 * s3 - uz3 * lat3;
            var mz = sz3 + uz3 * s3 + ux3 * lat3;
            var clear = true;
            for (var q = 0; q < marks.length; q++) {
              var qx = marks[q].x - mx, qz = marks[q].z - mz;
              if (qx * qx + qz * qz < 6.25) { clear = false; break; } /* 2.5 m */
            }
            if (clear) {
              var mh = decal(D.manhole, [], mx, mz,
                edgeHash(ei * 11 + Math.floor(s3 * 7)) * Math.PI * 2);
              if (mh) mhGroups.push(mh);
            }
            s3 += 24 + edgeHash(ei * 13 + Math.floor(s3 * 3)) * 22;
          }
        }
        var mhMerged = mergeDecalMeshes(mhGroups, {
          roughness: 0.7, metalness: 0.1,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
        }, 'manholes');
        if (mhMerged) root.add(mhMerged);
        disposeGroups(mhGroups);
      }
    }
  }

  /* ---------------- atmosphere + per-frame tick ---------------- */

  function applyAtmosphere() {
    var atmo = RC.data && RC.data.atmosphere;
    if (!atmo) return;
    sun = RC.core && RC.core.sun;
    if (sun) {
      if (atmo.sun) {
        if (atmo.sun.color) sun.color = new THREE.Color(atmo.sun.color);
        if (atmo.sun.intensity !== undefined) sun.intensity = atmo.sun.intensity;
        var az = (atmo.sun.azimuthDeg || 0) * Math.PI / 180;
        var el = (atmo.sun.elevationDeg || 0) * Math.PI / 180;
        /* azimuth clockwise from north (-Z), east (+X) at 90 deg */
        sunDir = new THREE.Vector3(
          Math.sin(az) * Math.cos(el),
          Math.sin(el),
          -Math.cos(az) * Math.cos(el)
        ).normalize();
        if (atmo.sun.shadowNormalBias !== undefined) {
          sun.shadow.normalBias = atmo.sun.shadowNormalBias;
        }
        var sc = atmo.sun.shadowCamera;
        if (sc) {
          sun.shadow.camera.left = sc.left;
          sun.shadow.camera.right = sc.right;
          sun.shadow.camera.top = sc.top;
          sun.shadow.camera.bottom = sc.bottom;
          sun.shadow.camera.near = sc.near;
          sun.shadow.camera.far = sc.far;
          sun.shadow.camera.updateProjectionMatrix();
        }
      }
    }
    if (scene) {
      if (scene.fog && atmo.fog) {
        if (atmo.fog.color) scene.fog.color = new THREE.Color(atmo.fog.color);
        if (atmo.fog.near !== undefined) scene.fog.near = atmo.fog.near;
        if (atmo.fog.far !== undefined) scene.fog.far = atmo.fog.far;
      }
      if (atmo.sky && atmo.sky.horizonColor) {
        scene.background = new THREE.Color(atmo.sky.horizonColor);
      }
      if (atmo.ambient) {
        scene.traverse(function (o) {
          if (o.isHemisphereLight) {
            if (atmo.ambient.color) o.color = new THREE.Color(atmo.ambient.color);
            if (atmo.ambient.intensity !== undefined) o.intensity = atmo.ambient.intensity;
          }
        });
      }
    }
  }

  function updateLamps() {
    for (var i = 0; i < lights.length; i++) {
      var L = lights[i];
      var st = stateFor(L.node, L.axis);
      if (st === L.last) continue;
      L.last = st;
      var lamps = L.lamps;
      if (lamps.red) lamps.red.emissiveIntensity = st === 'red' ? 1 : 0.05;
      if (lamps.yellow) lamps.yellow.emissiveIntensity = st === 'yellow' ? 1 : 0.05;
      if (lamps.green) lamps.green.emissiveIntensity = st === 'green' ? 1 : 0.05;
    }
  }

  /* Unit vector from sun angles; azimuth clockwise from north (-Z),
     east (+X) at 90 deg — same convention as applyAtmosphere. */
  function dirFromAngles(azimuthDeg, elevationDeg) {
    var az = azimuthDeg * Math.PI / 180;
    var el = elevationDeg * Math.PI / 180;
    return new THREE.Vector3(
      Math.sin(az) * Math.cos(el),
      Math.sin(el),
      -Math.cos(az) * Math.cos(el)
    ).normalize();
  }

  /* The atmosphere preset a cycle phase name refers to: 'day' is the
     flat keys, 'evening' the .dusk preset, 'night' the .night preset. */
  function sunPreset(atmo, name) {
    var preset = name === 'evening' ? atmo.dusk : name === 'night' ? atmo.night : atmo;
    return preset && preset.sun ? preset.sun : null;
  }

  /* Shared sun-direction input. When the day cycle module is present,
     read its direction: an exposed member (sunDirection/direction, as
     angles, a vector, or a function returning either) wins; otherwise
     the angle is derived from the module's phase (or stateAt(time))
     blended over the shared atmosphere presets. Returns null when the
     module is absent or exposes nothing readable — the caller then uses
     the fixed daylight direction, so behavior without the module is
     unchanged. Read lazily every frame: script order never matters. */
  function cycleSunDir() {
    var dc = RC.daycycle;
    if (!dc) return null;
    var d = dc.sunDirection;
    if (typeof d === 'function') d = d();
    if (!d) d = dc.direction;
    if (typeof d === 'function') d = d();
    if (d && typeof d.azimuthDeg === 'number' && typeof d.elevationDeg === 'number') {
      return dirFromAngles(d.azimuthDeg, d.elevationDeg);
    }
    if (d && typeof d.x === 'number' && typeof d.y === 'number' && typeof d.z === 'number') {
      return new THREE.Vector3(d.x, d.y, d.z).normalize();
    }
    var ph = dc.phase;
    if (!ph && typeof dc.stateAt === 'function' && typeof dc.time === 'function') {
      ph = dc.stateAt(dc.time());
    }
    var atmo = RC.data && RC.data.atmosphere;
    if (ph && atmo && atmo.sun) {
      var a = sunPreset(atmo, ph.from), b = sunPreset(atmo, ph.to);
      if (a && b) {
        var k = ph.blend || 0;
        return dirFromAngles(
          a.azimuthDeg + (b.azimuthDeg - a.azimuthDeg) * k,
          a.elevationDeg + (b.elevationDeg - a.elevationDeg) * k
        );
      }
    }
    return null;
  }

  function followSun() {
    if (!sun || !sunDir || !startPos) return;
    /* The cycle's direction when the module presents one, else the
       fixed daylight direction — the sun always follows the player. */
    var dir = cycleSunDir() || sunDir;
    var p = (RC.car && RC.car.state && RC.car.state.pos) || startPos;
    sun.position.set(
      p.x + dir.x * SUN_DIST,
      p.y + dir.y * SUN_DIST,
      p.z + dir.z * SUN_DIST
    );
    sun.target.position.set(p.x, 0, p.z);
    sun.target.updateMatrixWorld();
  }

  function followSky() {
    if (!skyDome) return;
    var cam = RC.camera && RC.camera.camera;
    if (cam) skyDome.position.set(cam.position.x, 0, cam.position.z);
  }

  /* Distance culling (occlusion culling, leader ruling M-1819): props
     beyond the current fog far are fully fogged — invisible — so skip
     drawing them. three.js already frustum-culls objects outside the
     view; this catches the rest (in-frustum but beyond fog). Runs
     throttled (~5 Hz): distances change slowly at driving speed. The
     cull distance reads scene.fog.far live, so day-cycle and weather
     fog changes apply without re-registration. A 20 m margin keeps
     the switch hidden inside the fog ramp, never at a visible edge. */
  function cullDistantProps() {
    var cam = RC.camera && RC.camera.camera;
    if (!cam || !scene || !scene.fog) return;
    var far = scene.fog.far;
    if (typeof far !== 'number' || far <= 0) return;
    var cx = cam.position.x, cz = cam.position.z;
    for (var i = 0; i < cullables.length; i++) {
      var c = cullables[i];
      var dx = c.x - cx, dz = c.z - cz;
      /* reach: half length of a long prop, so its near end counts */
      var limit = far + 20 + (c.reach || 0);
      c.obj.visible = (dx * dx + dz * dz) < limit * limit;
    }
  }

  function tick() {
    if (!built) return;
    updateLamps();
    updateParkedBatchParts();
    followSun();
    followSky();
    var now = nowMs();
    if (now - lastCullMs > 200) {
      lastCullMs = now;
      cullDistantProps();
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
  }

  /* ---------------- init ---------------- */

  function init(s) {
    if (built) return;
    built = true;
    scene = s;
    root = new THREE.Group();
    root.name = 'world';
    graph = (RC.data && RC.data.graph) || null;
    computeStart();
    applyAtmosphere();
    buildSky();
    buildGround();
    var roadsGroup = null;
    if (graph && RC.roads && typeof RC.roads.build === 'function') {
      prepGraph();
      roadsGroup = RC.roads.build(graph);
      textureRoads(roadsGroup);
      root.add(roadsGroup);
      buildSegments(roadsGroup);
      buildWalk();
      if (RC.models && RC.models.decals &&
          typeof RC.models.decals.intersectionMarkings === 'function') {
        intersectionMarks = RC.models.decals.intersectionMarkings();
      }
      buildMarkings(roadsGroup);
      batchRoads(roadsGroup);
      buildTrafficLights();
      buildGuardrails();
      buildGantries();
      buildBarriers();
      buildStreetlights();
      buildParkedCars();
    }
    buildBackdrop();
    buildPlacements();
    buildGuardedExtras();
    if (scene) {
      scene.add(root);
      /* Band assignment rides the render itself: once per rendered
         frame, with the exact camera the renderer is about to use. */
      scene.onBeforeRender = function (renderer, sc, camera) {
        updateBackdropBatch(camera);
        updateMenuNature(camera);
        updateTrafficLightBatches(camera);
        updateStreetlightBatch(camera);
      };
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
  }

  return {
    init: init,
    startPose: startPose,
    nearestRoad: nearestRoad,
    pointAt: pointAt,
    lightState: lightState,
    stopLineDist: stopLineDist,
    /* Re-runs the distance culling from the current camera. Exported so
       the app's play-view warm-up can cull from the play pose before it
       renders; the regular tick re-culls from the live camera. */
    cullDistantProps: cullDistantProps,
    get graph() { return graph; },
    get points() { return walkPts; },
    get sampleCount() { return walkPts.length; },
    get length() { return walkTotal; },
    halfWidth: HALF_WIDTH,
    laneOffset: LANE_OFFSET
  };
})();
