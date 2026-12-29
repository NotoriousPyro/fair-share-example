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
 *   follows the route waypoint order; at a route end the walker turns
 *   around and walks back (ping-pong), so nobody walks in the street.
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
 *   officers on foot patrol. Maker choice, documented here: the
 *   uniform look is the most uniform palette of the list (coat
 *   0x3f4a5a, trousers 0x38465a) plus a small navy cap mesh added on
 *   the figure in both asset wirings. Their root carries
 *   userData.victimType = 'officer' (everyone else 'pedestrian') so
 *   the weapons module reports the victim type and the police module
 *   can apply its instant-wanted rules (a shot officer, or harm with
 *   police near).
 * - Shooting: every root is tagged userData.weaponTarget = 'person'
 *   with its origin at ground level (feet), so a hit tips the figure
 *   over around the feet — the weapons module animates the fall and
 *   guards repeats with userData.shotDown — and bystanders count as
 *   witnesses for the police rules. A hit walker stops walking and its
 *   userData.onShot hook starts a flee wave; independently, every
 *   increment of RC.weapons.state.shotsFired starts a flee wave for
 *   walkers near the player. Fleeing walkers run along their route
 *   away from the player at run speed for a few seconds, then resume
 *   the walk.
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

  /* Spawn probability per slot, by road class: city busy, country
   * visibly fewer (proportionally random per road type). */
  var SLOT_CHANCE = { street: 0.22, arterial: 0.30, country: 0.10 };

  /* Officer uniform (maker choice): the most uniform palette of the
   * clothing list, plus the navy cap added in both asset wirings. */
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

  function routeData() {
    if (routes) return routes;
    routes = [];
    var data = RC.data && RC.data.pedestrianRoutes;
    var list = data && data.routes;
    if (!list || !list.length) return routes;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || !r.waypoints || r.waypoints.length < 2) continue;
      var slots = [];
      for (var w = 0; w < r.waypoints.length; w++) {
        slots.push(slotKey(r, w));
      }
      routes.push({ route: r, slots: slots });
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
    var h = (root.userData.size && root.userData.size.height) || 1.8;
    var mat = new THREE.MeshStandardMaterial({
      color: CAP_COLOR, roughness: 0.85
    });
    var cap = new THREE.Group();
    cap.name = 'officer-cap';
    var crown = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.10, 0.28), mat);
    crown.position.set(0, h - 0.04, 0.01);
    var brim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.14), mat);
    brim.position.set(0, h - 0.095, -0.16); /* forward is -Z */
    cap.add(crown);
    cap.add(brim);
    cap.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
    root.add(cap);
  }

  function buildWalker(slotId, route, wpIndex, x, z) {
    var characters = RC.models && RC.models.characters;
    if (!characters || typeof characters.pedestrian !== 'function') {
      return null;
    }
    var variant = hash01(slotId + '|variant') < 0.5 ? 0 : 1;
    var root = characters.pedestrian(variant);
    if (!root) return null;

    var officer = hash01(slotId + '|officer') < OFFICER_SHARE;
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

    var walker = {
      id: slotId,
      root: root,
      route: route,
      seg: wpIndex,
      t: 0,
      dir: wpIndex >= route.waypoints.length - 1 ? -1 : 1,
      officer: officer,
      down: false,
      fleeUntil: 0,
      phase: hash01(slotId + '|phase') * Math.PI * 2,
      age: 0,
      x: x,
      z: z
    };
    /* The hit reaction: stop walking (the weapons module tips the
       figure over) and start a flee wave around the victim. */
    root.userData.onShot = function () {
      walker.down = true;
      fleeWave(walker.x, walker.z);
    };

    root.position.set(x, 0, z);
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

  /* ---- movement --------------------------------------------------- */

  function stepWalker(w, dt, px, pz) {
    if (w.down) return; /* the weapons module animates the fall */
    var pts = w.route.waypoints;
    var fleeing = time < w.fleeUntil;
    var speed = fleeing ? RUN_SPEED : WALK_SPEED;

    if (fleeing) {
      /* run along the route, whichever way moves away from the player */
      var fwd = pts[w.seg + w.dir], back = pts[w.seg - w.dir];
      var dFwd = fwd ? dist2(fwd.x, fwd.z, px, pz) : -1;
      var dBack = back ? dist2(back.x, back.z, px, pz) : -1;
      if (dBack > dFwd) w.dir = -w.dir;
    }

    var remaining = speed * dt;
    while (remaining > 0) {
      var a = pts[w.seg];
      var b = pts[w.seg + w.dir];
      if (!a || !b) { w.dir = -w.dir; break; } /* route end: turn around */
      var segLen = Math.sqrt(dist2(a.x, a.z, b.x, b.z));
      if (segLen < 1e-6) { w.seg += w.dir; continue; }
      var left = segLen * (1 - w.t);
      if (remaining < left) {
        w.t += remaining / segLen;
        remaining = 0;
      } else {
        remaining -= left;
        w.seg += w.dir;
        w.t = 0;
        if (w.seg < 0 || w.seg >= pts.length - 1) {
          w.seg = Math.max(0, Math.min(pts.length - 2, w.seg));
          w.dir = -w.dir; /* ping-pong at the route ends */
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
    w.root.position.set(w.x, Math.abs(Math.sin(w.phase)) * BOB_HEIGHT, w.z);
    w.age += dt;
  }

  function fleeWave(x, z) {
    var until = time + FLEE_SECONDS;
    for (var i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      if (w.down) continue;
      if (dist2(w.x, w.z, x, z) <= FLEE_RADIUS * FLEE_RADIUS) {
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
        var w = buildWalker(slotId, route, s, wp.x, wp.z);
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
      stepWalker(w, dt, px, pz);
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
