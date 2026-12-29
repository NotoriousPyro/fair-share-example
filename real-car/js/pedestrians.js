/* Real Car — js/pedestrians.js: ambient people walking the sidewalks.
 *
 * RC.pedestrians = { update(dt), reset() } — update(dt) runs every play
 * frame and reset() on round start; the shell join wires the calls,
 * this file only defines the module.
 *
 * What it does:
 * - Walkers follow the deterministic sidewalk routes of
 *   RC.data.pedestrianRoutes (consumed as merged — routes and
 *   forEdge(edgeId); nothing is derived here). Walking direction
 *   follows the route waypoint order, and each sidewalk runs with its
 *   adjacent traffic lane. At a route end the walker goes on round the
 *   corner onto a route that starts at that node, walking through the
 *   sidewalk corner point so the path stays continuous; where no route
 *   starts there it crosses to the opposite side of the same edge only
 *   while out of the player's sight, or walks straight out of sight and
 *   despawns. Nobody turns round in view, nobody jumps, and nobody
 *   walks against the lane.
 * - A simple walk bob (a small vertical step synced to distance
 *   walked) animates the walk; the packed figures are single static
 *   meshes, so there is no limb swing.
 * - Walkers spawn near the player on free route slots and despawn
 *   beyond the live fog distance (fully fogged, so never in view).
 *   Spawns also skip the active camera frustum and a minimum distance,
 *   so nobody pops into plain view; when the population cap is reached
 *   the farthest walker is recycled only while out of view.
 * - Presence per road type is proportional and deterministic: city
 *   streets and arterials busy, country routes visibly fewer, with a
 *   seeded per-slot draw so some side streets sit empty at times. The
 *   city-scale guide is 20-30 walkers near the player.
 * - Models come from the RC.models.characters variants
 *   (pedestrian(variant): the packed pedestrian models when
 *   js/assets/models.js is loaded, the primitive box figure otherwise).
 * - Clothing: every walker draws a deterministic palette through
 *   RC.data.pedestrianPalettes.assignPalette(id). The runtime builder
 *   does not support recolor on the packed JPEG colormaps (cars keep
 *   raw RGBA for recolor; characters do not), so packed figures keep
 *   their baked clothing and the palette is applied to the primitive
 *   flat-color figures by part name (torso and arms take the coat,
 *   legs the trousers, head and neck the skin).
 * - Officers: a seeded minority (about 1 in 12) of walkers are police
 *   officers on foot patrol. They walk as the man (pedestrian variant
 *   0: the packed character-ped-m model, the primitive box figure
 *   without the packed script) with a round navy cap that sits on the
 *   head — a cylinder crown and a round visor, no boxes. Without the
 *   packed script the figure can be coloured, so the uniform palette
 *   (coat 0x3f4a5a, trousers 0x38465a) paints it. Their root carries
 *   userData.victimType = 'officer' (everyone else 'pedestrian') so
 *   the weapons module reports the victim type and the police module
 *   can apply its instant-wanted rules (a shot officer, or harm with
 *   police near).
 * - Shooting: every root is tagged userData.weaponTarget = 'person'
 *   with its origin at foot level on the walking surface (0.15 m on
 *   the raised street and arterial sidewalks, 0 on country shoulders —
 *   the height comes from the road class, roads.js SIDEWALK_H), so a
 *   hit tips the figure over around the feet, and the module lifts the
 *   pivot through the fall (FALL_LIFT over FALL_SECONDS) so the lying
 *   body comes to rest on top of the surface instead of sinking
 *   through it — the weapons module animates the fall and
 *   guards repeats with userData.shotDown — and bystanders count as
 *   witnesses for the police rules. A hit walker stops walking and its
 *   userData.onShot hook starts a flee wave; independently, every
 *   increment of RC.weapons.state.shotsFired starts a flee wave for
 *   walkers near the player. Fleeing walkers run along their route
 *   away from the player at run speed for a few seconds, then resume
 *   the walk with the lane. Every turn round (flee start, flee end)
 *   mirrors the segment — the waypoint headed to becomes the new
 *   origin and the progress becomes 1-t — so a turn never jumps.
 * - No interaction beyond the existing collision rules: walkers do not
 *   collide with the car or with each other.
 *
 * Determinism: no Math.random anywhere. Every draw is an fnv1a hash of
 * a stable slot id (the same PRNG convention as the data files), so
 * the same player position produces the same walkers on every load.
 *
 * Conventions: classic script, self-registers on window.RC, touches
 * THREE and the other modules only inside function bodies (script
 * order never matters). Units meters; +Y up; north = -Z; east = +X;
 * figures face -Z at rotation.y = 0.
 */
window.RC = window.RC || {};
RC.pedestrians = (function () {
  'use strict';

  var WALK_SPEED = 1.35;     /* m/s, a relaxed city walk */
  var RUN_SPEED = 3.6;       /* m/s, fleeing */
  var FLEE_SECONDS = 6;      /* how long a flee wave lasts */
  var FLEE_RADIUS = 30;      /* m from the player or the victim */
  var NEAR_TARGET = 20;      /* walkers wanted within the near window */
  var NEAR_WINDOW = 130;     /* m: the near window around the player */
  var MAX_WALKERS = 32;      /* hard cap on live walkers */
  var SPAWN_MIN = 55;        /* m from the player: never pop in view */
  var SPAWN_MAX = 110;       /* m from the player: near enough to matter */
  var RECYCLE_AFTER = 260;   /* m: recycle only beyond this, and unseen */
  var RECYCLE_AGE = 20;      /* s: grace before a walker can be recycled */
  var FOG_FALLBACK = 420;    /* m when the scene carries no fog */
  var OFFICER_SHARE = 0.083; /* seeded share on foot patrol (1 in 12) */
  var BOB_HEIGHT = 0.035;    /* m, the walk bob amplitude */
  var BOB_RATE = 7.5;        /* rad of bob phase per meter walked */
  var SPAWN_PER_FRAME = 2;   /* spawn budget per update */
  var SIDEWALK_Y = 0.15;     /* m, raised sidewalk top (roads.js SIDEWALK_H) */
  var EXIT_SECONDS = 45;     /* s failsafe for walking straight out of sight */
  var FALL_SECONDS = 0.5;    /* s, the weapons module's fall duration */
  var FALL_LIFT = 0.22;      /* m, pivot lift through the fall so the
                                lying body rests on the surface, not in it */

  /* Spawn probability per slot, by road class: city busy, country
   * visibly fewer (proportionally random per road type). */
  var SLOT_CHANCE = { street: 0.22, arterial: 0.30, country: 0.10 };

  /* Officer uniform, painted on the colorable primitive figure (the
   * packed colormaps cannot be recolored); the round navy cap is added
   * in both asset wirings. */
  var UNIFORM = { coat: 0x3f4a5a, trousers: 0x38465a, skin: 0xe8b98a };
  var CAP_COLOR = 0x232c40;

  var walkers = [];        /* live walker records */
  var occupied = {};       /* slot id -> true while a walker holds it */
  var routes = null;       /* [{ route, slots: [slotId...] }] lazy cache */
  var lastShots = null;    /* shotsFired baseline for the flee watch */
  var time = 0;

  function hash01(str) {
    /* fnv1a -> [0,1): stable per id, the same convention as the data
       files, so every draw survives any change in call order */
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  }

  function scene() { return RC.core && RC.core.scene; }
  function camera() { return RC.camera && RC.camera.camera; }
  function playerPos() {
    var st = RC.car && RC.car.state;
    return st && st.pos ? st.pos : null;
  }

  function fogFar(sc) {
    return (sc && sc.fog && typeof sc.fog.far === 'number') ?
      sc.fog.far : FOG_FALLBACK;
  }

  /* One frustum per update, composed from the live camera. */
  var frustum = null;
  function updateFrustum(cam) {
    frustum = null;
    if (!cam || !cam.projectionMatrix) return;
    cam.updateMatrixWorld();
    var m = new THREE.Matrix4().multiplyMatrices(
      cam.projectionMatrix, cam.matrixWorldInverse);
    frustum = new THREE.Frustum().setFromProjectionMatrix(m);
  }
  var probe = null;
  function inView(x, y, z) {
    if (!frustum) return false;
    if (!probe) probe = new THREE.Vector3();
    probe.set(x, y, z);
    return frustum.containsPoint(probe);
  }

  function slotKey(route, w) {
    /* side and waypoint index first, edge id last: fnv1a avalanches
     * the early characters of a string thoroughly but its last
     * characters only weakly, so the varying parts come first */
    return route.side + '|' + w + '|' + route.edgeId;
  }

  var startsAt = {};     /* node id -> [entry...] routes starting there */

  function routeData() {
    if (routes) return routes;
    routes = [];
    startsAt = {};
    var data = RC.data && RC.data.pedestrianRoutes;
    var list = data && data.routes;
    if (!list || !list.length) return routes;
    /* graph edge lookup by edge id (node ids may contain dashes) */
    var byEdge = {};
    var graph = RC.data && RC.data.graph;
    var edges = (graph && graph.edges) || [];
    for (var e = 0; e < edges.length; e++) {
      byEdge[edges[e].a + '-' + edges[e].b] = edges[e];
    }
    var nodes = (graph && graph.nodes) || {};
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || !r.waypoints || r.waypoints.length < 2) continue;
      var slots = [];
      for (var w = 0; w < r.waypoints.length; w++) {
        slots.push(slotKey(r, w));
      }
      var entry = { route: r, slots: slots };
      /* ends and the sidewalk corner point at the far end, for going
         on round the corner without a jump (waypoints stay inset from
         the nodes, so the corner point bridges the gap) */
      var edge = byEdge[r.edgeId];
      var na = edge && nodes[edge.a], nb = edge && nodes[edge.b];
      if (na && nb) {
        var ux = nb.x - na.x, uz = nb.z - na.z;
        var len = Math.sqrt(ux * ux + uz * uz) || 1;
        ux /= len; uz /= len;
        var signed = r.side * (r.offset || 0);
        entry.startNode = r.side === 1 ? edge.a : edge.b;
        entry.endNode = r.side === 1 ? edge.b : edge.a;
        var en = nodes[entry.endNode];
        if (en) {
          /* right normal of a->b is (-uz, ux); the corner sits on the
             route's own side of the node */
          entry.cornerEnd = { x: en.x - uz * signed, z: en.z + ux * signed };
        }
        (startsAt[entry.startNode] = startsAt[entry.startNode] || []).push(entry);
      }
      routes.push(entry);
    }
    return routes;
  }

  function dist2(ax, az, bx, bz) {
    var dx = ax - bx, dz = az - bz;
    return dx * dx + dz * dz;
  }

  /* ---- figures ---------------------------------------------------- */

  function applyPalette(root, palette) {
    /* Primitive flat-color figures only: the packed colormaps cannot
     * be recolored per instance (see the module header). Parts are
     * named by the characters module; materials are per figure. */
    var painted = false;
    root.traverse(function (o) {
      if (!o.isMesh || !o.material || o.material.map) return;
      var n = o.name || '';
      var hex = null;
      if (n === 'torso' || n.indexOf('arm') === 0) hex = palette.coat;
      else if (n.indexOf('leg') === 0) hex = palette.trousers;
      else if (n === 'head' || n === 'neck') hex = palette.skin;
      if (hex !== null && o.material.color) {
        o.material.color.setHex(hex);
        painted = true;
      }
    });
    return painted;
  }

  function addOfficerCap(root) {
    /* round cap that sits on the head: a cylinder crown sunk onto the
       top of the head and a round visor in front (forward is -Z) */
    var h = (root.userData.size && root.userData.size.height) || 1.8;
    var mat = new THREE.MeshStandardMaterial({
      color: CAP_COLOR, roughness: 0.85
    });
    var cap = new THREE.Group();
    cap.name = 'officer-cap';
    var crown = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.14, 0.10, 14), mat);
    crown.position.set(0, h - 0.035, 0.005);
    var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 14), mat);
    brim.position.set(0, h - 0.09, -0.05);
    cap.add(crown);
    cap.add(brim);
    cap.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
    root.add(cap);
  }

  function buildWalker(slotId, entry, wpIndex, x, z) {
    var route = entry.route;
    var characters = RC.models && RC.models.characters;
    if (!characters || typeof characters.pedestrian !== 'function') {
      return null;
    }
    var officer = hash01(slotId + '|officer') < OFFICER_SHARE;
    /* officers walk as the man (variant 0 = character-ped-m packed) */
    var variant = officer ? 0 : (hash01(slotId + '|variant') < 0.5 ? 0 : 1);
    var root = characters.pedestrian(variant);
    if (!root) return null;

    var palettes = RC.data && RC.data.pedestrianPalettes;
    var palette = UNIFORM;
    if (!officer && palettes && typeof palettes.assignPalette === 'function' &&
        palettes.length) {
      palette = palettes[palettes.assignPalette(slotId)] || UNIFORM;
    }
    applyPalette(root, palette); /* primitive figures only; no-op packed */
    if (officer) addOfficerCap(root);

    root.userData.weaponTarget = 'person';
    root.userData.victimType = officer ? 'officer' : 'pedestrian';
    root.userData.walkerId = slotId;

    var atEnd = wpIndex >= route.waypoints.length - 1;
    var walker = {
      id: slotId,
      root: root,
      entry: entry,
      route: route,
      seg: atEnd ? route.waypoints.length - 2 : wpIndex,
      t: atEnd ? 1 : 0,
      dir: 1,                 /* waypoint order = with the lane */
      officer: officer,
      down: false,
      downAt: 0,
      fleeUntil: 0,
      phase: hash01(slotId + '|phase') * Math.PI * 2,
      age: 0,
      corners: 0,
      transition: null,       /* corner walk: { pts, i, entry } */
      exit: null,             /* straight out of sight: { dx, dz, until, switchTo } */
      dead: false,
      groundY: groundYFor(route),
      x: x,
      z: z
    };
    /* The hit reaction: stop walking (the weapons module tips the
       figure over) and start a flee wave around the victim. */
    root.userData.onShot = function () {
      walker.down = true;
      walker.downAt = time;
      root.position.y = walker.groundY; /* the fall starts from the surface */
      fleeWave(walker.x, walker.z);
    };

    root.position.set(x, walker.groundY, z);
    faceAlong(walker, 0);
    return walker;
  }

  function faceAlong(walker, dt) {
    var pts = walker.route.waypoints;
    var a = pts[walker.seg];
    var b = pts[walker.seg + walker.dir];
    if (!a || !b) return;
    var dx = b.x - a.x, dz = b.z - a.z;
    if (dx * dx + dz * dz < 1e-9) return;
    /* figures face -Z at rotation.y = 0 */
    walker.root.rotation.y = Math.atan2(-dx, -dz);
  }

  function faceToward(walker, dx, dz) {
    if (dx * dx + dz * dz < 1e-9) return;
    walker.root.rotation.y = Math.atan2(-dx, -dz);
  }

  function groundYFor(route) {
    /* raised sidewalks on street and arterial edges (roads.js
       SIDEWALK_H); country gravel shoulders sit at ground level */
    return route.class === 'country' ? 0 : SIDEWALK_Y;
  }

  function turnRound(w) {
    /* mirror the segment so the position stays exactly where it is:
       the waypoint headed to becomes the new origin, progress 1-t.
       On a waypoint (t = 0) a plain direction flip is continuous. */
    var pts = w.route.waypoints;
    var ns = w.t === 0 ? w.seg : w.seg + w.dir;
    var nd = -w.dir;
    var nt = w.t === 0 ? 0 : 1 - w.t;
    if (!pts[ns] || !pts[ns + nd]) return false;
    w.seg = ns;
    w.t = nt;
    w.dir = nd;
    return true;
  }

  function switchToEntry(w, entry) {
    /* continue on another route; continuous when arriving through a
       corner transition (its last point is this route's first
       waypoint), a cross-street jump only ever done out of sight */
    w.entry = entry;
    w.route = entry.route;
    w.seg = 0;
    w.t = 0;
    w.dir = 1;
    w.groundY = groundYFor(entry.route);
    w.transition = null;
    w.exit = null;
    var p = entry.route.waypoints[0];
    w.x = p.x;
    w.z = p.z;
  }

  function tryContinue(w) {
    /* the walker reached the far end of its route: go on round the
       corner onto a route that starts at that node. Returns true when
       the route was switched out from under the caller (out of sight). */
    var entry = w.entry;
    var endNode = entry.endNode;
    var cands = [];
    var list = startsAt[endNode] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].route !== w.route && list[i].route.edgeId !== w.route.edgeId) {
        cands.push(list[i]);
      }
    }
    if (cands.length && entry.cornerEnd) {
      var pick = cands[Math.floor(hash01(w.id + '|corner|' + endNode + '|' + w.corners) *
        cands.length) % cands.length];
      w.corners++;
      w.transition = { pts: [entry.cornerEnd, pick.route.waypoints[0]], i: 0, entry: pick };
      return false;
    }
    /* no route starts there: the opposite side of the same edge starts
       at this node — cross to it only while out of the player's sight */
    var opp = null;
    var all = routeData();
    for (var j = 0; j < all.length; j++) {
      var e = all[j];
      if (e.route.edgeId === w.route.edgeId && e.route.side !== w.route.side &&
          e.startNode === endNode) { opp = e; break; }
    }
    if (opp && !inView(w.x, 1, w.z)) {
      switchToEntry(w, opp);
      return true;
    }
    /* otherwise walk straight on, out of the player's sight, and cross
       there or despawn */
    var pts = w.route.waypoints;
    var a = pts[pts.length - 2], b = pts[pts.length - 1];
    var dx = b.x - a.x, dz = b.z - a.z;
    var len = Math.sqrt(dx * dx + dz * dz) || 1;
    w.exit = { dx: dx / len, dz: dz / len, until: time + EXIT_SECONDS, switchTo: opp };
    return false;
  }

  /* ---- movement --------------------------------------------------- */

  function stepWalker(w, dt) {
    if (w.down) {
      /* the weapons module tips the figure over around its origin;
         lift the pivot through the fall so the lying body comes to
         rest on the walking surface instead of sinking through it */
      var k = Math.min(1, (time - w.downAt) / FALL_SECONDS);
      w.root.position.y = w.groundY + k * FALL_LIFT;
      return;
    }
    var fleeing = time < w.fleeUntil;
    var speed = fleeing ? RUN_SPEED : WALK_SPEED;

    if (!fleeing && w.dir === -1 && !w.transition && !w.exit) {
      turnRound(w); /* the flee is over: back with the lane */
    }

    /* corner transition: walk through the sidewalk corner point onto
       the next route, then follow that route from its first waypoint */
    if (w.transition) {
      var tr = w.transition;
      var rem = speed * dt;
      var tguard = 0;
      while (rem > 0 && tr.i < tr.pts.length && tguard++ < 64) {
        var tp = tr.pts[tr.i];
        var tdx = tp.x - w.x, tdz = tp.z - w.z;
        var td = Math.sqrt(tdx * tdx + tdz * tdz);
        if (td < 1e-6) { tr.i++; continue; }
        faceToward(w, tdx, tdz);
        if (rem < td) {
          w.x += tdx / td * rem;
          w.z += tdz / td * rem;
          rem = 0;
        } else {
          w.x = tp.x;
          w.z = tp.z;
          rem -= td;
          tr.i++;
        }
      }
      if (tr.i >= tr.pts.length) switchToEntry(w, tr.entry);
      w.phase += speed * dt * BOB_RATE;
      w.root.position.set(w.x, w.groundY + Math.abs(Math.sin(w.phase)) * BOB_HEIGHT, w.z);
      w.age += dt;
      return;
    }

    /* straight on out of the player's sight, then cross or despawn */
    if (w.exit) {
      w.x += w.exit.dx * speed * dt;
      w.z += w.exit.dz * speed * dt;
      faceToward(w, w.exit.dx, w.exit.dz);
      if (!inView(w.x, 1, w.z) || time > w.exit.until) {
        if (w.exit.switchTo && !inView(w.x, 1, w.z)) switchToEntry(w, w.exit.switchTo);
        else w.dead = true;
      }
      w.phase += speed * dt * BOB_RATE;
      w.root.position.set(w.x, w.groundY + Math.abs(Math.sin(w.phase)) * BOB_HEIGHT, w.z);
      w.age += dt;
      return;
    }

    var pts = w.route.waypoints;
    var remaining = speed * dt;
    var guard = 0;
    while (remaining > 0 && guard++ < 64) {
      var a = pts[w.seg];
      var b = pts[w.seg + w.dir];
      if (!a || !b) {
        /* on an end waypoint: turn round on the spot (continuous at
           t = 0); this only happens to fleeing walkers */
        if (w.t === 0) { w.dir = -w.dir; continue; }
        turnRound(w);
        continue;
      }
      var segLen = Math.sqrt(dist2(a.x, a.z, b.x, b.z));
      if (segLen < 1e-6) { w.seg += w.dir; w.t = 0; continue; }
      var left = segLen * (1 - w.t);
      if (remaining < left) {
        w.t += remaining / segLen;
        remaining = 0;
      } else {
        remaining -= left;
        w.seg += w.dir;
        w.t = 0;
        if (w.seg < 0) {
          /* near end while fleeing backwards: turn on the spot */
          w.seg = 0;
          w.dir = 1;
          remaining = 0;
        } else if (w.seg >= pts.length - 1) {
          w.seg = pts.length - 1;
          if (fleeing) {
            w.dir = -1; /* turn on the spot, continuous at t = 0 */
            remaining = 0;
          } else {
            remaining = 0;
            if (tryContinue(w)) return; /* switched route out of sight */
            break;
          }
        }
      }
    }

    var p0 = pts[w.seg];
    var p1 = pts[w.seg + w.dir] || p0;
    w.x = p0.x + (p1.x - p0.x) * w.t;
    w.z = p0.z + (p1.z - p0.z) * w.t;
    faceAlong(w, dt);

    /* the walk bob: a small vertical step synced to distance walked */
    w.phase += speed * dt * BOB_RATE;
    w.root.position.set(w.x, w.groundY + Math.abs(Math.sin(w.phase)) * BOB_HEIGHT, w.z);
    w.age += dt;
  }

  function fleeWave(x, z) {
    var until = time + FLEE_SECONDS;
    for (var i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      if (w.down) continue;
      if (dist2(w.x, w.z, x, z) <= FLEE_RADIUS * FLEE_RADIUS) {
        if (w.fleeUntil <= time && !w.transition && !w.exit) {
          /* pick the away direction once, turning round without a jump
             (the mirror keeps the position exactly where it is) */
          var pts = w.route.waypoints;
          var fwd = pts[w.seg + w.dir], back = pts[w.seg - w.dir];
          var dFwd = fwd ? dist2(fwd.x, fwd.z, x, z) : -1;
          var dBack = back ? dist2(back.x, back.z, x, z) : -1;
          if (dBack > dFwd) turnRound(w);
        }
        w.fleeUntil = until;
      }
    }
  }

  /* ---- spawning and despawning ------------------------------------ */

  function removeWalker(i) {
    var w = walkers[i];
    if (w.root.parent) w.root.parent.remove(w.root);
    w.root.traverse(function (o) {
      if (o.isMesh) {
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
        if (o.material && o.material.dispose) o.material.dispose();
      }
    });
    delete occupied[w.id];
    walkers.splice(i, 1);
  }

  function trySpawn(sc, px, pz) {
    var list = routeData();
    if (!list.length) return false;
    var cam = camera();
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      var route = entry.route;
      var chance = SLOT_CHANCE[route.class] || 0.05;
      for (var s = 0; s < entry.slots.length; s++) {
        var slotId = entry.slots[s];
        if (occupied[slotId]) continue;
        if (hash01('walk|' + slotId) >= chance) continue;
        var wp = route.waypoints[s];
        var d2 = dist2(wp.x, wp.z, px, pz);
        if (d2 < SPAWN_MIN * SPAWN_MIN || d2 > SPAWN_MAX * SPAWN_MAX) continue;
        if (inView(wp.x, 1, wp.z)) continue;
        var w = buildWalker(slotId, entry, s, wp.x, wp.z);
        if (!w) return false;
        walkers.push(w);
        occupied[slotId] = true;
        if (sc) sc.add(w.root);
        return true;
      }
    }
    return false;
  }

  /* ---- the interface ---------------------------------------------- */

  function update(dt) {
    if (!(dt > 0)) return;
    var sc = scene();
    var pp = playerPos();
    if (!sc || !pp) return;
    time += dt;
    var px = pp.x, pz = pp.z;

    updateFrustum(camera());

    /* flee watch: every shot fired near the player starts a wave */
    var weapons = RC.weapons;
    var shots = (weapons && weapons.state &&
      typeof weapons.state.shotsFired === 'number') ?
      weapons.state.shotsFired : null;
    if (lastShots === null) {
      lastShots = shots;
    } else if (shots !== null && shots > lastShots) {
      fleeWave(px, pz);
    }
    if (shots !== null) lastShots = shots;

    /* move, then despawn beyond the live fog distance; at the cap,
     * recycle the farthest walkers only while they are out of view */
    var far = fogFar(sc);
    var near = 0;
    for (var i = walkers.length - 1; i >= 0; i--) {
      var w = walkers[i];
      stepWalker(w, dt);
      if (w.dead) { removeWalker(i); continue; }
      var d2 = dist2(w.x, w.z, px, pz);
      if (d2 < NEAR_WINDOW * NEAR_WINDOW) near++;
      if (d2 > (far + 20) * (far + 20)) {
        removeWalker(i);
        continue;
      }
      if (walkers.length >= MAX_WALKERS && w.age > RECYCLE_AGE &&
          d2 > RECYCLE_AFTER * RECYCLE_AFTER && !inView(w.x, 1, w.z)) {
        removeWalker(i);
      }
    }

    /* spawn up to the budget while the near window is under target */
    if (near < NEAR_TARGET && walkers.length < MAX_WALKERS) {
      for (var n = 0; n < SPAWN_PER_FRAME && walkers.length < MAX_WALKERS; n++) {
        if (!trySpawn(sc, px, pz)) break;
      }
    }
  }

  function reset() {
    for (var i = walkers.length - 1; i >= 0; i--) {
      removeWalker(i);
    }
    walkers = [];
    occupied = {};
    lastShots = null;
    time = 0;
  }

  return { update: update, reset: reset };
})();
