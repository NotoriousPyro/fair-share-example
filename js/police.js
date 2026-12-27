/* Real Car — police: wanted level 0-3, cruiser pursuit, Busted.
 *
 * RC.police = { init(scene), update(dt), reset(), setWanted(n),
 *   addStars(n), report(event, detail), respawn(), state: { wanted } }
 *
 * Stars rise one at a time from speeding (checked here against the road
 * class limit) and from crimes other modules report through report()
 * (collisions, car theft, harm to a person, moving-car jacking, shootings
 * with witnesses). Each event respects its data threshold and a per-event
 * cooldown, capped at the data maximum. Cruisers are traffic vehicles
 * spawned behind the player on the road graph: they steer toward the
 * player at every node, hold the player's speed times the data pursuit
 * factor, flash their light bar and run the police siren while within
 * siren range. Stars clear one at a time when every cruiser stays beyond
 * the data escape distance for the data escape time. A cruiser within
 * catch range of a slow player ends the chase: the app shows Busted, and
 * respawn() clears the stars and places the car stationary at the nearest
 * respawn spot.
 *
 * Classic script, self-registers on window.RC. No THREE, no DOM.
 */
window.RC = window.RC || {};
RC.police = (function () {
  'use strict';

  /* Judgment calls the data leaves to the module. */
  var SPEED_COOLDOWN = 10;    /* s between stars for continued speeding */
  var REPORT_COOLDOWN = 4;    /* s dedupe window for reported crimes */
  var CATCH_RADIUS = 6.5;     /* m: a cruiser this close means caught */
  var CATCH_KMH = 10;         /* ...while the player is slower than this */
  var CRUISE_MIN = 6;         /* m/s: cruisers still close in on a slow player */
  var SIREN_RANGE = 70;       /* m: same range ambient sirens use */
  var LANE = 1.75;            /* lane center offset, mirrors traffic */
  var ACCEL = 6, BRAKE = 10;  /* m/s^2, mirrors the traffic feel */
  var OFF_ROAD = 10;          /* m from the centerline: beyond this, no limit */

  var scene = null;
  var graph = null, nodes = null, edges = null, incident = {};
  var state = { wanted: 0 };
  var cruisers = [];
  var time = 0, escapeTimer = 0, speedTimer = 0;
  var cooldowns = {};
  var sirenOn = false;
  var rngState = 20261227;

  function rand() {
    rngState |= 0;
    var t = (rngState += 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function data() { return (RC.data && RC.data.police) || {}; }

  function maxStars() {
    var m = data().maxStars;
    return typeof m === 'number' ? m : 3;
  }

  function playerPos() {
    return (RC.car && RC.car.state && RC.car.state.pos) || null;
  }

  function playerSpeed() {
    return (RC.car && RC.car.state) ? Math.abs(RC.car.state.speed) : 0;
  }

  function playerForward() {
    var h = (RC.car && RC.car.state) ? RC.car.state.heading : 0;
    return { x: -Math.sin(h), z: -Math.cos(h) };
  }

  function stopSiren() {
    if (!sirenOn) return;
    sirenOn = false;
    if (RC.audio && typeof RC.audio.siren === 'function') {
      try { RC.audio.siren(); } catch (e) {}
    }
  }

  /* ---------------- graph ---------------- */

  function buildGraph() {
    graph = (RC.world && RC.world.graph) || (RC.data && RC.data.graph);
    if (!graph || !graph.nodes || !graph.edges) { graph = null; return; }
    nodes = graph.nodes;
    edges = graph.edges;
    incident = {};
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      (incident[e.a] = incident[e.a] || []).push(i);
      (incident[e.b] = incident[e.b] || []).push(i);
    }
  }

  function findEdge(a, b) {
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return e;
    }
    return null;
  }

  function edgeLen(e) {
    var A = nodes[e.a], B = nodes[e.b];
    var dx = B.x - A.x, dz = B.z - A.z;
    return Math.sqrt(dx * dx + dz * dz) || 1;
  }

  function nearestNode(p) {
    var best = null, bestD = Infinity;
    for (var id in nodes) {
      var n = nodes[id];
      var dx = n.x - p.x, dz = n.z - p.z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }

  /* ---------------- wanted level ---------------- */

  function setWanted(n) {
    var v = Math.floor(n);
    if (isNaN(v)) v = 0;
    v = Math.max(0, Math.min(maxStars(), v));
    var old = state.wanted;
    state.wanted = v;
    if (v > old) spawnCruisers(v - old);
    else if (v < old) despawnExtras();
  }

  function addStars(n) { setWanted(state.wanted + n); }

  function raiseStar(event) {
    var wait = event === 'speeding' ? SPEED_COOLDOWN : REPORT_COOLDOWN;
    if (typeof cooldowns[event] === 'number' && time - cooldowns[event] < wait) {
      return false;
    }
    cooldowns[event] = time;
    addStars(1);
    return true;
  }

  function findTrigger(event) {
    var list = data().triggers || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].event === event) return list[i];
    }
    return null;
  }

  function passes(trig, detail) {
    var th = trig.threshold || {};
    switch (trig.event) {
      case 'speeding':
        return (detail.overKmh || 0) >= (th.overLimitKmh || 0);
      case 'collision':
        return (detail.impactKmh || 0) >= (th.impactKmh || 0);
      case 'carTheft':
        return !th.parkedCar || detail.parkedCar !== false;
      case 'personHarm':
        return !th.confirmedHit || detail.confirmedHit !== false;
      case 'carJacking':
        return !th.movingCar || detail.movingCar !== false;
      case 'shooting':
        if (th.witnessesNear && detail.witnessesNear === false) return false;
        if (th.witnessesNear && detail.witnesses === 0) return false;
        return true;
      default:
        return true;
    }
  }

  /* Other modules report crimes here, e.g.
     report('collision', { impactKmh: 30 }),
     report('carTheft', { parkedCar: true }),
     report('shooting', { witnesses: 2 }). */
  function report(event, detail) {
    var trig = findTrigger(event);
    if (!trig) return false;
    if (!passes(trig, detail || {})) return false;
    return raiseStar(event);
  }

  function checkSpeeding(dt) {
    speedTimer -= dt;
    if (speedTimer > 0) return;
    speedTimer = 0.25;
    var limits = data().speedLimitsKmh || {};
    var trig = findTrigger('speeding');
    var over = (trig && trig.threshold &&
      typeof trig.threshold.overLimitKmh === 'number')
      ? trig.threshold.overLimitKmh : 20;
    var pp = playerPos();
    if (!pp || !RC.world || typeof RC.world.nearestRoad !== 'function') return;
    var nr = RC.world.nearestRoad(pp);
    if (!nr || !nr['class'] || nr.dist > OFF_ROAD) return;
    var limit = limits[nr['class']];
    if (typeof limit !== 'number') return;
    var kmh = playerSpeed() * 3.6;
    if (kmh > limit + over) report('speeding', { overKmh: kmh - limit });
  }

  /* ---------------- cruisers ---------------- */

  function placeImmediate(v) {
    var A = nodes[v.edge.a], B = nodes[v.edge.b];
    if (!A || !B) return;
    var len = edgeLen(v.edge);
    var ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
    var d = v.dir > 0 ? v.progress : len - v.progress;
    var fx = ux * v.dir, fz = uz * v.dir;
    v.x = A.x + ux * d - fz * LANE;
    v.z = A.z + uz * d + fx * LANE;
    v.fx = fx; v.fz = fz;
    if (v.mesh) {
      v.mesh.position.set(v.x, 0, v.z);
      v.mesh.rotation.y = Math.atan2(-fx, -fz);
    }
  }

  function clearOfTraffic(x, z, minDist) {
    var list = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o.dead) continue;
      var dx = o.x - x, dz = o.z - z;
      if (dx * dx + dz * dz < minDist * minDist) return false;
    }
    return true;
  }

  /* Spawn spot on the player's own road, the data distance behind them. */
  function spawnSpotBehind(pp) {
    if (!RC.world || typeof RC.world.nearestRoad !== 'function') return null;
    var nr = RC.world.nearestRoad(pp);
    if (!nr || !nr.edge || nr.dist > OFF_ROAD + 4) return null;
    var e = findEdge(nr.edge[0], nr.edge[1]);
    if (!e || e.class === 'ramp') return null;
    var len = edgeLen(e);
    var A = nodes[e.a], B = nodes[e.b];
    var ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
    var f = playerForward();
    var dir = (f.x * ux + f.z * uz) >= 0 ? 1 : -1;
    var back = typeof data().spawnDistance === 'number' ? data().spawnDistance : 60;
    var fromA = nr.t * len;
    var prog = dir > 0 ? fromA - back : (len - fromA) - back;
    if (prog < 0) prog = 0;
    if (prog > len) prog = len;
    return { edge: e, dir: dir, progress: prog };
  }

  /* Fallback when the player is off the graph: the nearest provided
     pursuit anchor, on the edge that points most toward the player. */
  function anchorSpot(pp) {
    var routes = RC.data && RC.data.routes;
    var pursuit = routes && routes.policePursuit;
    var anchors = pursuit && pursuit.spawnAnchors;
    if (!anchors || !anchors.length || !graph) return null;
    var best = null, bestD = Infinity;
    for (var i = 0; i < anchors.length; i++) {
      var n = nodes[anchors[i]];
      if (!n) continue;
      var dx = n.x - pp.x, dz = n.z - pp.z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = anchors[i]; }
    }
    if (!best) return null;
    var list = incident[best] || [];
    var pick = null, pickD = Infinity;
    for (var k = 0; k < list.length; k++) {
      var e = edges[list[k]];
      if (e.class === 'ramp') continue;
      var other = e.a === best ? e.b : e.a;
      if (other === 'H1' || other === 'H5') continue;
      if (e.oneWay && e.a !== best) continue;
      var on = nodes[other];
      if (!on) continue;
      var dx2 = on.x - pp.x, dz2 = on.z - pp.z;
      var d2 = dx2 * dx2 + dz2 * dz2;
      if (d2 < pickD) { pickD = d2; pick = e; }
    }
    if (!pick) return null;
    return { edge: pick, dir: pick.a === best ? 1 : -1, progress: 0 };
  }

  function spawnCruiser() {
    var pp = playerPos();
    if (!pp || !graph) return false;
    var V = RC.models && RC.models.vehicles;
    if (!V || typeof V.cruiser !== 'function') return false;
    var spot = spawnSpotBehind(pp) || anchorSpot(pp);
    if (!spot) return false;
    var len = edgeLen(spot.edge);
    var offs = [0, -14, -28, 14, -42];
    var chosen = null;
    for (var i = 0; i < offs.length; i++) {
      var prog = Math.max(0, Math.min(len, spot.progress + offs[i]));
      var probe = { edge: spot.edge, dir: spot.dir, progress: prog, mesh: null };
      placeImmediate(probe);
      if (clearOfTraffic(probe.x, probe.z, 10)) { chosen = prog; break; }
    }
    if (chosen === null) chosen = spot.progress;
    var mesh = V.cruiser();
    if (scene) scene.add(mesh);
    var v = {
      mesh: mesh, type: 'cruiser', edge: spot.edge, dir: spot.dir,
      progress: chosen, speed: 0, age: 0, area: 'police',
      emergency: false, phase: rand(),
      x: 0, z: 0, fx: 0, fz: -1, dead: false
    };
    placeImmediate(v);
    v.myEdge = spot.edge;
    cruisers.push(v);
    var list = RC.traffic && RC.traffic.vehicles;
    if (list) list.push(v);
    return true;
  }

  function spawnCruisers(n) {
    for (var i = 0; i < n; i++) {
      if (!spawnCruiser()) break;
    }
  }

  function removeCruiser(v) {
    v.dead = true;
    if (v.mesh && v.mesh.parent) v.mesh.parent.remove(v.mesh);
    var i = cruisers.indexOf(v);
    if (i >= 0) cruisers.splice(i, 1);
    var list = RC.traffic && RC.traffic.vehicles;
    if (list) {
      var j = list.indexOf(v);
      if (j >= 0) list.splice(j, 1);
    }
  }

  function despawnExtras() {
    var pp = playerPos();
    while (cruisers.length > state.wanted && cruisers.length) {
      var worst = null, worstD = -1;
      for (var i = 0; i < cruisers.length; i++) {
        var v = cruisers[i];
        var dx = pp ? v.x - pp.x : 0, dz = pp ? v.z - pp.z : 0;
        var d = dx * dx + dz * dz;
        if (d > worstD) { worstD = d; worst = v; }
      }
      if (!worst) break;
      removeCruiser(worst);
    }
  }

  function clearCruisers() {
    while (cruisers.length) removeCruiser(cruisers[0]);
  }

  function sweepDead() {
    for (var i = cruisers.length - 1; i >= 0; i--) {
      if (cruisers[i].dead) cruisers.splice(i, 1);
    }
  }

  /* ---------------- pursuit ---------------- */

  function edgeTowardPoint(from, pp) {
    /* Already at the player's node: take the edge that stays closest. */
    var list = incident[from] || [];
    var pick = null, pickD = Infinity;
    for (var i = 0; i < list.length; i++) {
      var e = edges[list[i]];
      var other = e.a === from ? e.b : e.a;
      if (other === 'H1' || other === 'H5') continue;
      if (e.oneWay && e.a !== from) continue;
      var on = nodes[other];
      if (!on || !pp) continue;
      var dx = on.x - pp.x, dz = on.z - pp.z;
      var d = dx * dx + dz * dz;
      if (d < pickD) { pickD = d; pick = e; }
    }
    if (!pick) return null;
    return { edge: pick, dir: pick.a === from ? 1 : -1 };
  }

  function nextEdgeToward(from, target, pp) {
    if (from === target) return edgeTowardPoint(from, pp);
    var prev = {};
    var seen = {};
    seen[from] = true;
    var queue = [from];
    var found = false;
    while (queue.length && !found) {
      var cur = queue.shift();
      var list = incident[cur] || [];
      for (var i = 0; i < list.length; i++) {
        var e = edges[list[i]];
        var other = e.a === cur ? e.b : e.a;
        if (other === 'H1' || other === 'H5') continue;
        if (e.oneWay && e.a !== cur) continue;
        if (seen[other]) continue;
        seen[other] = true;
        prev[other] = { from: cur, edge: e, dir: e.a === cur ? 1 : -1 };
        if (other === target) { found = true; break; }
        queue.push(other);
      }
    }
    if (!seen[target]) return null;
    var step = prev[target];
    var node = target;
    while (step && step.from !== from) {
      node = step.from;
      step = prev[node];
    }
    if (!step) return null;
    return { edge: step.edge, dir: step.dir };
  }

  /* Traffic moves the cruisers and picks a random edge at each node;
     after each arrival we re-point them along the shortest path to the
     player, so the chase follows the road graph toward them. */
  function steerCruisers(pp) {
    var target = nearestNode(pp);
    if (!target) return;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead) continue;
      if (v.edge === v.myEdge) continue;
      v.myEdge = v.edge;
      var atNode = v.dir > 0 ? v.edge.a : v.edge.b;
      var next = nextEdgeToward(atNode, target, pp);
      if (next) {
        v.edge = next.edge;
        v.dir = next.dir;
        v.progress = 0;
        v.myEdge = next.edge;
      }
    }
  }

  function matchSpeeds(dt) {
    var f = data().pursueSpeedFactor;
    if (typeof f !== 'number') f = 0.95;
    var target = Math.max(playerSpeed() * f, CRUISE_MIN);
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead) continue;
      if (v.speed < target) v.speed = Math.min(target, v.speed + ACCEL * dt);
      else v.speed = Math.max(target, v.speed - BRAKE * dt);
    }
  }

  function flashLights() {
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead || !v.mesh || !v.mesh.userData) continue;
      var bar = v.mesh.userData.lightbar;
      if (!bar || !bar.red || !bar.blue) continue;
      var on = ((time * 3 + v.phase) % 1) < 0.5;
      bar.red.emissiveIntensity = on ? 1.5 : 0.05;
      bar.blue.emissiveIntensity = on ? 0.05 : 1.5;
    }
  }

  function updateSiren(pp) {
    if (!RC.audio || typeof RC.audio.siren !== 'function') return;
    var near = false;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead) continue;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      if (dx * dx + dz * dz < SIREN_RANGE * SIREN_RANGE) { near = true; break; }
    }
    var want = near && state.wanted > 0;
    if (want) {
      sirenOn = true;
      try { RC.audio.siren('police'); } catch (e) {}
    } else {
      stopSiren();
    }
  }

  /* ---------------- escape, busted, respawn ---------------- */

  function updateEscape(dt, pp) {
    if (state.wanted <= 0) { escapeTimer = 0; return; }
    var d = data();
    var far = typeof d.escapeDistance === 'number' ? d.escapeDistance : 150;
    var need = typeof d.escapeTime === 'number' ? d.escapeTime : 15;
    var allFar = true;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead) continue;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      if (dx * dx + dz * dz <= far * far) { allFar = false; break; }
    }
    if (!allFar) { escapeTimer = 0; return; }
    escapeTimer += dt;
    if (escapeTimer >= need) {
      escapeTimer = 0;
      setWanted(state.wanted - 1);
    }
  }

  function checkBusted(pp) {
    if (state.wanted <= 0) return;
    if (playerSpeed() * 3.6 > CATCH_KMH) return;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead) continue;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      if (dx * dx + dz * dz <= CATCH_RADIUS * CATCH_RADIUS) {
        stopSiren();
        if (RC.app && typeof RC.app.setState === 'function') {
          RC.app.setState('busted');
        }
        return;
      }
    }
  }

  function nearestRespawn(pp) {
    var list = (RC.data && RC.data.pois && RC.data.pois.respawns) || [];
    var best = null, bestD = Infinity;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var dx = pp ? s.x - pp.x : 0, dz = pp ? s.z - pp.z : 0;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best || list[0] || null;
  }

  function respawnHeading(spot) {
    var f = playerForward();
    var h = Math.atan2(-f.x, -f.z);
    if (RC.world && typeof RC.world.nearestRoad === 'function') {
      var nr = RC.world.nearestRoad({ x: spot.x, y: 0, z: spot.z });
      if (nr && nr.tangent) {
        var t = nr.tangent;
        var th = Math.atan2(-t.x, -t.z);
        h = (t.x * f.x + t.z * f.z) >= 0 ? th : th + Math.PI;
      }
    }
    return h;
  }

  function respawn() {
    var pp = playerPos();
    var spot = nearestRespawn(pp);
    var heading = spot ? respawnHeading(spot) : 0;
    clearCruisers();
    state.wanted = 0;
    escapeTimer = 0;
    speedTimer = 0;
    cooldowns = {};
    stopSiren();
    if (spot && RC.car && typeof RC.car.reset === 'function') {
      RC.car.reset({ x: spot.x, y: 0, z: spot.z }, heading);
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
    }
    if (RC.app && typeof RC.app.setState === 'function') {
      RC.app.setState('play');
    }
  }

  /* ---------------- module ---------------- */

  function init(s) {
    scene = s || null;
    buildGraph();
  }

  function reset() {
    clearCruisers();
    state.wanted = 0;
    escapeTimer = 0;
    speedTimer = 0;
    cooldowns = {};
    stopSiren();
  }

  function update(dt) {
    if (dt <= 0) return;
    time += dt;
    if (!graph) buildGraph();
    var pp = playerPos();
    if (!pp) return;
    checkSpeeding(dt);
    steerCruisers(pp);
    matchSpeeds(dt);
    flashLights();
    updateSiren(pp);
    updateEscape(dt, pp);
    checkBusted(pp);
    sweepDead();
  }

  return {
    init: init,
    update: update,
    reset: reset,
    setWanted: setWanted,
    addStars: addStars,
    report: report,
    respawn: respawn,
    state: state
  };
})();
