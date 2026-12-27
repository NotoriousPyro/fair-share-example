/* Real Car — js/traffic.js: ambient AI vehicles on the road graph.
 *
 * RC.traffic = { init(scene), update(dt), reset(), vehicles } — the
 * interface app.js already calls (init at boot, reset() on round start,
 * update(dt) in the play/menu/passed/busted states).
 *
 * Vehicles are built from RC.models.vehicles geometry (sedan(color),
 * van, ambulance, firetruck; a plain box fallback if the models are not
 * loaded). Spawn points, vehicle types and target densities come from
 * RC.data.routes (spawns per area, densities {city, country, highway});
 * per that data no cruisers spawn here — police vehicles are the police
 * module's job. Highway spawns are H2/H4 inside the playable extent;
 * vehicles despawn at the road-closed barriers (z = -570/+570) before
 * the routing-only endpoints H1/H5, and far-from-player vehicles are
 * recycled so the population stays near the action.
 *
 * Behavior:
 * - Follows the RC.world road graph edge by edge. Straight edges are
 *   driven as segments; one-way ramp edges are driven as the semicircle
 *   arcs the road builder draws (circumcircle through the chain nodes,
 *   sampled), so ramp traffic curves instead of cutting the chord.
 * - Keeps right: lane center offset +1.75 m from the centerline on the
 *   right-hand side of the travel direction (map sec.1).
 * - Obeys lights: approaching a signalized node, RC.world.lightState(
 *   nodeId, dir) is queried with the travel direction; red (and yellow
 *   when far enough to stop) holds the vehicle at the stop line, green
 *   lets it through at reduced speed.
 * - Never drives through the player: vehicles slow for the player car
 *   ahead in their lane and hard-stop inside 5.5 m; they also keep
 *   distance from each other.
 * - Emergency vehicles (ambulance, firetruck) flash their light bar /
 *   beacons (userData.lightbar / userData.beacons materials) and run
 *   the siren through RC.audio.siren(type) when near the player —
 *   one ambient siren channel, so the nearest emergency vehicle within
 *   70 m owns it; silence when none is near.
 * - Speeds per road class (map sec.4, calmed): city ~12 m/s, country
 *   ~18, highway ~24, ramps ~11, slower through intersections.
 *
 * Conventions: classic script, self-registers on window.RC, THREE
 * touched only inside function bodies, file:// safe, no external
 * assets, deterministic seeded randomness for spawn/route choices.
 */
window.RC = window.RC || {};
RC.traffic = (function () {
  'use strict';

  var LANE = 1.75;             /* lane center offset (map sec.1) */
  var SPEEDS = { street: 12, arterial: 12, country: 18, highway: 24, ramp: 11 };
  var ACCEL = 6, BRAKE = 10;
  var BARRIER_Z = 566;         /* despawn just before the z=+/-570 barriers */
  var FAR_DESPAWN = 320;       /* recycle vehicles far from the player */
  var SIREN_RANGE = 70;
  var PALETTE = [0x4f86c6, 0xb8bcc0, 0x2e3438, 0x8c3a3a, 0x3f6b4f, 0xd9d4c7, 0x6a4f8c];

  var scene = null;
  var vehicles = [];
  var graph = null, nodes = null, edges = null;
  var polylines = {};          /* "a|b" -> { pts, cum, len } oriented a->b */
  var incident = {};           /* nodeId -> [edge indexes] */
  var nodeWidth = {};
  var rngState = 20261227;
  var time = 0;
  var spawnTimer = 0;
  var sirenType = null;
  var emergencyCooldown = { ambulance: 0, firetruck: 0 };

  function rand() {
    /* mulberry32 */
    rngState |= 0;
    rngState = (rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function widthOf(cls) {
    var w = RC.roads && RC.roads.widths;
    return (w && w[cls]) || 12;
  }

  function edgeKey(a, b) { return a + '|' + b; }

  function angDiff(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a <= -Math.PI) a += 2 * Math.PI;
    return a;
  }

  function circumcircle(A, M, B) {
    var d = 2 * (A.x * (M.z - B.z) + M.x * (B.z - A.z) + B.x * (A.z - M.z));
    if (Math.abs(d) < 1e-9) return null;
    var a2 = A.x * A.x + A.z * A.z, m2 = M.x * M.x + M.z * M.z, b2 = B.x * B.x + B.z * B.z;
    var ux = (a2 * (M.z - B.z) + m2 * (B.z - A.z) + b2 * (A.z - M.z)) / d;
    var uz = (a2 * (B.x - M.x) + m2 * (A.x - B.x) + b2 * (M.x - A.x)) / d;
    var r = Math.sqrt((A.x - ux) * (A.x - ux) + (A.z - uz) * (A.z - uz));
    if (!isFinite(r) || r < 0.001) return null;
    return { x: ux, z: uz, r: r };
  }

  function makePoly(pts) {
    var cum = [0], len = 0;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dz = pts[i].z - pts[i - 1].z;
      len += Math.sqrt(dx * dx + dz * dz);
      cum.push(len);
    }
    return { pts: pts, cum: cum, len: len };
  }

  /* Graph prep: incidence, node widths, per-edge polylines (ramp edges
     get their arc sampled from the circumcircle through the chain). */
  function buildGraphData() {
    graph = (RC.world && RC.world.graph) || (RC.data && RC.data.graph);
    if (!graph || !graph.nodes || !graph.edges) { graph = null; return; }
    nodes = graph.nodes;
    edges = graph.edges;
    polylines = {};
    incident = {};
    nodeWidth = {};
    var i, e;
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      (incident[e.a] = incident[e.a] || []).push(i);
      (incident[e.b] = incident[e.b] || []).push(i);
      var w = widthOf(e.class);
      nodeWidth[e.a] = Math.max(nodeWidth[e.a] || 0, w);
      nodeWidth[e.b] = Math.max(nodeWidth[e.b] || 0, w);
      if (e.class !== 'ramp') {
        polylines[edgeKey(e.a, e.b)] = makePoly([
          { x: nodes[e.a].x, z: nodes[e.a].z },
          { x: nodes[e.b].x, z: nodes[e.b].z }
        ]);
      }
    }
    /* ramp chains: walks of one-way ramp edges from a non-ramp node */
    var used = {};
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      if (e.class !== 'ramp' || used[i]) continue;
      if (nodes[e.a] && nodes[e.a].class === 'ramp') continue;
      var chain = [e.a], cur = i, guard = 0;
      while (cur !== null && guard++ < 8) {
        used[cur] = true;
        var ce = edges[cur];
        chain.push(ce.b);
        var next = null;
        for (var k = 0; k < edges.length; k++) {
          if (edges[k].class === 'ramp' && !used[k] && edges[k].a === ce.b) { next = k; break; }
        }
        cur = next;
        if (cur !== null && nodes[edges[cur].b] && nodes[edges[cur].b].class !== 'ramp') {
          used[cur] = true;
          chain.push(edges[cur].b);
          cur = null;
        }
      }
      if (chain.length < 3) {
        /* stray ramp edge: straight fallback */
        var se = edges[i];
        polylines[edgeKey(se.a, se.b)] = makePoly([
          { x: nodes[se.a].x, z: nodes[se.a].z },
          { x: nodes[se.b].x, z: nodes[se.b].z }
        ]);
        continue;
      }
      var A = nodes[chain[0]], B = nodes[chain[chain.length - 1]];
      var M = nodes[chain[1]], bestD = -1;
      for (var m = 1; m < chain.length - 1; m++) {
        var P = nodes[chain[m]];
        var dx = B.x - A.x, dz = B.z - A.z;
        var l = Math.sqrt(dx * dx + dz * dz) || 1;
        var dd = Math.abs((P.x - A.x) * dz - (P.z - A.z) * dx) / l;
        if (dd > bestD) { bestD = dd; M = P; }
      }
      var circle = circumcircle(A, M, B);
      if (!circle) continue;
      var thA = Math.atan2(A.z - circle.z, A.x - circle.x);
      var thM = Math.atan2(M.z - circle.z, M.x - circle.x);
      var thB = Math.atan2(B.z - circle.z, B.x - circle.x);
      var sweep = angDiff(thM - thA) + angDiff(thB - thM);
      var S = 24, pts = [];
      for (var s = 0; s <= S; s++) {
        var th = thA + sweep * s / S;
        pts.push({ x: circle.x + circle.r * Math.cos(th), z: circle.z + circle.r * Math.sin(th) });
      }
      var per = S / (chain.length - 1);
      for (var c = 0; c + 1 < chain.length; c++) {
        var seg = pts.slice(Math.round(c * per), Math.round((c + 1) * per) + 1);
        polylines[edgeKey(chain[c], chain[c + 1])] = makePoly(seg);
      }
    }
  }

  function samplePoly(poly, d) {
    if (d < 0) d = 0;
    if (d > poly.len) d = poly.len;
    var i = 0;
    while (i < poly.cum.length - 2 && poly.cum[i + 1] < d) i++;
    var segLen = poly.cum[i + 1] - poly.cum[i];
    var f = segLen > 0 ? (d - poly.cum[i]) / segLen : 0;
    var a = poly.pts[i], b = poly.pts[i + 1];
    var dx = b.x - a.x, dz = b.z - a.z;
    var l = Math.sqrt(dx * dx + dz * dz) || 1;
    return {
      x: a.x + dx * f, z: a.z + dz * f,
      fx: dx / l, fz: dz / l
    };
  }

  function dirLetter(fx, fz) {
    if (Math.abs(fx) >= Math.abs(fz)) return fx > 0 ? 'e' : 'w';
    return fz > 0 ? 's' : 'n';
  }

  function buildMesh(type) {
    var V = RC.models && RC.models.vehicles;
    if (V) {
      if (type === 'van' && typeof V.van === 'function') return V.van();
      if (type === 'ambulance' && typeof V.ambulance === 'function') return V.ambulance();
      if (type === 'firetruck' && typeof V.firetruck === 'function') return V.firetruck();
      if (type === 'cruiser' && typeof V.cruiser === 'function') return V.cruiser();
      if (typeof V.sedan === 'function') {
        return V.sedan(PALETTE[Math.floor(rand() * PALETTE.length) % PALETTE.length]);
      }
    }
    /* fallback body if the model file is not loaded */
    var g = new THREE.Group();
    var body = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.7, 4.4),
      new THREE.MeshLambertMaterial({ color: 0x3a6ea8 })
    );
    body.position.y = 0.7;
    body.castShadow = true;
    g.add(body);
    return g;
  }

  function travelDir(v, sample) {
    /* unit travel direction at the current position */
    return { x: sample.fx * v.dir, z: sample.fz * v.dir };
  }

  function placeVehicle(v) {
    var key = edgeKey(v.edge.a, v.edge.b);
    var poly = polylines[key];
    if (!poly) return null;
    var d = v.dir > 0 ? v.progress : poly.len - v.progress;
    var s = samplePoly(poly, d);
    var f = travelDir(v, s);
    /* right of travel = (-fz, fx); lane center on the right */
    var rx = -f.z, rz = f.x;
    v.x = s.x + rx * LANE;
    v.z = s.z + rz * LANE;
    v.fx = f.x; v.fz = f.z;
    v.mesh.position.set(v.x, 0, v.z);
    v.mesh.rotation.y = Math.atan2(-f.x, -f.z);
    return s;
  }

  function lightFor(v, endNode, f) {
    if (!RC.world || typeof RC.world.lightState !== 'function') return 'green';
    try {
      return RC.world.lightState(endNode, dirLetter(f.x, f.z));
    } catch (e) { return 'green'; }
  }

  function chooseNextEdge(v, endNode) {
    var list = incident[endNode] || [];
    var cands = [];
    for (var i = 0; i < list.length; i++) {
      var e = edges[list[i]];
      if (e === v.edge) continue;
      var other = e.a === endNode ? e.b : e.a;
      if (other === 'H1' || other === 'H5') continue; /* barrier ends */
      if (e.oneWay && e.a !== endNode) continue;      /* one-way against us */
      var w = 1;
      if (e.class === v.edge.class) w = 3;
      if (e.class === 'ramp') w = (v.edge.class === 'highway' || v.edge.class === 'country') ? 0.4 : 0.05;
      cands.push({ e: e, w: w });
    }
    if (!cands.length) {
      /* dead end (airport turnaround N24 etc.): turn around */
      v.dir = -v.dir;
      v.progress = 0;
      return;
    }
    var total = 0;
    for (var c = 0; c < cands.length; c++) total += cands[c].w;
    var r = rand() * total, pick = cands[0].e;
    for (var c2 = 0; c2 < cands.length; c2++) {
      r -= cands[c2].w;
      if (r <= 0) { pick = cands[c2].e; break; }
    }
    v.edge = pick;
    v.dir = pick.a === endNode ? 1 : -1;
    v.progress = 0;
    /* v.area stays the spawn pool for life: maintain() counts pools,
       and far-despawn recycles vehicles that wander too far */
  }

  function playerPos() {
    return (RC.car && RC.car.state && RC.car.state.pos) || null;
  }

  function updateVehicle(v, dt) {
    var key = edgeKey(v.edge.a, v.edge.b);
    var poly = polylines[key];
    if (!poly) { v.dead = true; return; }
    var endNode = v.dir > 0 ? v.edge.b : v.edge.a;
    var s = placeVehicle(v);
    if (!s) { v.dead = true; return; }
    var f = { x: v.fx, z: v.fz };
    var cls = v.edge.class;
    var target = SPEEDS[cls] || 12;

    /* intersection approach: lights + reduced speed through the box */
    var distToNode = poly.len - v.progress;
    var stopDist = (nodeWidth[endNode] || 12) / 2 + 3;
    if (distToNode < 45) {
      var light = lightFor(v, endNode, f);
      if (light !== 'green') {
        if (distToNode <= stopDist + 0.3) {
          v.progress = poly.len - stopDist;
          if (v.progress < 0) v.progress = 0;
          v.speed = 0;
          placeVehicle(v);
          return;
        }
        var brakeDist = Math.max(0, distToNode - stopDist);
        target = Math.min(target, Math.sqrt(2 * BRAKE * brakeDist));
      } else if (distToNode < 22) {
        target = Math.min(target, 8);
      }
    }

    /* player avoidance: slow for the player ahead in the lane, hard
       stop close in — traffic never drives through the player */
    var pp = playerPos();
    if (pp) {
      var rx = pp.x - v.x, rz = pp.z - v.z;
      var dist = Math.sqrt(rx * rx + rz * rz);
      var ahead = rx * f.x + rz * f.z;
      var lateral = Math.abs(rx * -f.z + rz * f.x);
      /* hard stop only for the player directly ahead in this lane —
         oncoming traffic in the other lane passes without stopping */
      if (dist < 4.2 && ahead > -0.5 && lateral < 2.6) {
        v.speed = 0;
        placeVehicle(v);
        return;
      }
      if (ahead > 0 && dist < 14 && lateral < 3.2) {
        target = Math.min(target, Math.max(0, (dist - 5.5) * 1.2));
      }
    }

    /* keep distance from other vehicles ahead */
    for (var i = 0; i < vehicles.length; i++) {
      var o = vehicles[i];
      if (o === v || o.dead) continue;
      var ox = o.x - v.x, oz = o.z - v.z;
      var od = Math.sqrt(ox * ox + oz * oz);
      if (od > 0.01 && od < 10) {
        var oahead = ox * f.x + oz * f.z;
        var olateral = Math.abs(ox * -f.z + oz * f.x);
        if (oahead > 0 && olateral < 2.5) {
          target = Math.min(target, Math.max(0, (od - 5) * 1.1));
        }
      }
    }

    /* accelerate / brake toward the target */
    if (v.speed < target) v.speed = Math.min(target, v.speed + ACCEL * dt);
    else v.speed = Math.max(target, v.speed - BRAKE * dt);

    v.progress += v.speed * dt;

    /* arrival at the end node */
    if (v.progress >= poly.len) {
      var overflow = v.progress - poly.len;
      chooseNextEdge(v, endNode);
      var np = polylines[edgeKey(v.edge.a, v.edge.b)];
      if (!np) { v.dead = true; return; }
      v.progress = Math.min(overflow, np.len);
    }

    placeVehicle(v);

    /* despawn at the road-closed barriers before H1/H5 */
    if ((cls === 'highway' || cls === 'ramp') && Math.abs(v.z) > BARRIER_Z) {
      v.dead = true;
      return;
    }
    /* recycle vehicles far from the player, but only old ones — newly
       spawned vehicles get a grace period to drive into range */
    v.age += dt;
    if (pp) {
      var fdx = v.x - pp.x, fdz = v.z - pp.z;
      if (fdx * fdx + fdz * fdz > FAR_DESPAWN * FAR_DESPAWN && v.age > 20) {
        v.dead = true;
      }
    }
  }

  function flashLights(v) {
    if (!v.emergency || !v.mesh.userData) return;
    var phase = (time * 3 + v.phase) % 1;
    var on = phase < 0.5;
    var bar = v.mesh.userData.lightbar;
    if (bar && bar.red && bar.blue) {
      bar.red.emissiveIntensity = on ? 1.5 : 0.05;
      bar.blue.emissiveIntensity = on ? 0.05 : 1.5;
    }
    var beacons = v.mesh.userData.beacons;
    if (beacons && beacons.length >= 2) {
      beacons[0].emissiveIntensity = on ? 1.5 : 0.05;
      beacons[1].emissiveIntensity = on ? 0.05 : 1.5;
    }
  }

  function updateSiren() {
    if (!RC.audio || typeof RC.audio.siren !== 'function') return;
    var pp = playerPos();
    if (!pp) return;
    var best = null, bestD = SIREN_RANGE * SIREN_RANGE;
    for (var i = 0; i < vehicles.length; i++) {
      var v = vehicles[i];
      if (!v.emergency || v.dead) continue;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      var d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; best = v; }
    }
    var want = best ? (best.type === 'firetruck' ? 'fire' : 'ambulance') : null;
    if (want !== sirenType) {
      try { RC.audio.siren(want || undefined); } catch (e) {}
      sirenType = want;
    }
  }

  function removeVehicle(v) {
    if (v.mesh && v.mesh.parent) v.mesh.parent.remove(v.mesh);
    v.dead = true;
  }

  function countArea(area) {
    var n = 0;
    for (var i = 0; i < vehicles.length; i++) {
      if (!vehicles[i].dead && vehicles[i].area === area) n++;
    }
    return n;
  }

  function hasType(type) {
    for (var i = 0; i < vehicles.length; i++) {
      if (!vehicles[i].dead && vehicles[i].type === type) return true;
    }
    return false;
  }

  function spawnInArea(area, onlyType) {
    var routes = RC.data && RC.data.routes;
    var spawns = (routes && routes.spawns) || [];
    var pp = playerPos();
    var cands = [];
    for (var i = 0; i < spawns.length; i++) {
      var sp = spawns[i];
      if (sp.area !== area) continue;
      if (onlyType && sp.vehicleType !== onlyType) continue;
      if ((sp.vehicleType === 'ambulance' || sp.vehicleType === 'firetruck')) {
        if (hasType(sp.vehicleType)) continue;
        if (time < emergencyCooldown[sp.vehicleType]) continue;
      }
      if (!nodes || !nodes[sp.nodeId]) continue;
      /* prefer spawn points near the player so traffic feels alive
         around them; far points remain as fallback */
      var w = 1;
      if (pp) {
        var nd = nodes[sp.nodeId];
        var dx = nd.x - pp.x, dz = nd.z - pp.z;
        if (dx * dx + dz * dz < 300 * 300) w = 3;
      }
      cands.push({ sp: sp, w: w });
    }
    if (!cands.length) return false;
    var total = 0;
    for (var c = 0; c < cands.length; c++) total += cands[c].w;
    var r = rand() * total, sp2 = cands[0].sp;
    for (var c2 = 0; c2 < cands.length; c2++) {
      r -= cands[c2].w;
      if (r <= 0) { sp2 = cands[c2].sp; break; }
    }
    var nodeId = sp2.nodeId;
    var list = incident[nodeId] || [];
    var opts = [];
    for (var k = 0; k < list.length; k++) {
      var e = edges[list[k]];
      var other = e.a === nodeId ? e.b : e.a;
      if (other === 'H1' || other === 'H5') continue;
      if (e.oneWay && e.a !== nodeId) continue;
      opts.push(e);
    }
    if (!opts.length) return false;
    var type = sp2.vehicleType;
    var mesh = buildMesh(type);
    if (scene) scene.add(mesh);
    /* find a spawn spot clear of other vehicles: with raised densities
       several vehicles can share one spawn node, and overlapping
       bodies at birth look broken. Try every edge at the node, nearest
       spots first. */
    var spots = [rand() * 6, 14, 24, 34, 44, 54];
    var v = null, placed = false;
    for (var o2 = 0; o2 < opts.length && !placed; o2++) {
      var edge = opts[(o2 + Math.floor(rand() * opts.length)) % opts.length];
      v = {
        mesh: mesh, type: type, edge: edge,
        dir: edge.a === nodeId ? 1 : -1,
        progress: 0,
        speed: 0,
        age: 0,
        /* the pool this vehicle belongs to is the spawn entry's area,
           not the edge class — a city exit spawn can start on a
           country-class edge and must still count as city */
        area: sp2.area,
        emergency: type === 'ambulance' || type === 'firetruck',
        phase: rand(),
        x: 0, z: 0, fx: 0, fz: -1, dead: false
      };
      for (var s = 0; s < spots.length && !placed; s++) {
        v.progress = spots[s];
        if (!placeVehicle(v)) break;
        placed = clearOfTraffic(v.x, v.z, 12);
      }
    }
    if (!placed || !v) { removeVehicle(v || { mesh: mesh }); return false; }
    vehicles.push(v);
    return true;
  }

  function clearOfTraffic(x, z, minDist) {
    for (var i = 0; i < vehicles.length; i++) {
      var o = vehicles[i];
      if (o.dead) continue;
      var dx = o.x - x, dz = o.z - z;
      if (dx * dx + dz * dz < minDist * minDist) return false;
    }
    return true;
  }

  function densities() {
    var r = RC.data && RC.data.routes;
    var d = (r && r.densities) || { city: 6, country: 2, highway: 4 };
    /* the data defaults keep the roads calm; scale them up so the city
       and highway feel alive (roughly 15-25 active vehicles around
       them), while the country stays sparse */
    return {
      city: Math.max(d.city || 0, 10),
      country: Math.min(d.country || 0, 3),
      highway: Math.max(d.highway || 0, 8)
    };
  }

  function spawnInitial() {
    var d = densities();
    /* both emergency services start on the road from their pinned
       spawns, so they are seen and heard from the first minute */
    ['ambulance', 'firetruck'].forEach(function (type) {
      if (!hasType(type)) spawnInArea('city', type);
    });
    var guard = 0;
    while (guard++ < 40) {
      var spawned = false;
      ['city', 'country', 'highway'].forEach(function (area) {
        if (countArea(area) < (d[area] || 0)) spawned = spawnInArea(area) || spawned;
      });
      if (!spawned) break;
    }
  }

  function maintain() {
    var d = densities();
    ['city', 'country', 'highway'].forEach(function (area) {
      if (countArea(area) < (d[area] || 0)) spawnInArea(area);
    });
  }

  function init(s) {
    scene = s || null;
    buildGraphData();
    spawnInitial();
  }

  function reset() {
    for (var i = 0; i < vehicles.length; i++) removeVehicle(vehicles[i]);
    /* keep the same array object: the exported vehicles reference
       must stay live across resets */
    vehicles.length = 0;
    sirenType = null;
    if (RC.audio && typeof RC.audio.siren === 'function') {
      try { RC.audio.siren(); } catch (e) {}
    }
    emergencyCooldown = { ambulance: 0, firetruck: 0 };
    if (!graph) buildGraphData();
    spawnInitial();
  }

  function update(dt) {
    if (dt <= 0) return;
    time += dt;
    if (!graph) buildGraphData();
    if (!graph) return;
    var i;
    for (i = 0; i < vehicles.length; i++) {
      if (!vehicles[i].dead) updateVehicle(vehicles[i], dt);
    }
    /* sweep dead vehicles */
    for (i = vehicles.length - 1; i >= 0; i--) {
      if (vehicles[i].dead) {
        if (vehicles[i].emergency) {
          emergencyCooldown[vehicles[i].type] = time + 25;
        }
        removeVehicle(vehicles[i]);
        vehicles.splice(i, 1);
      }
    }
    for (i = 0; i < vehicles.length; i++) flashLights(vehicles[i]);
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnTimer = 1.5;
      maintain();
    }
    updateSiren();
  }

  return {
    init: init,
    update: update,
    reset: reset,
    vehicles: vehicles
  };
})();
