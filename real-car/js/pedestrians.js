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
 *   corner onto a route that starts at that node, through the point
 *   where the two sidewalk lines meet (straight on, the lines are one
 *   and no corner point is needed); at the round corners, where the
 *   raised curb curves around the node, it follows that curve. Where
 *   no route starts there it crosses straight over to the opposite
 *   side of the same edge, or — with no opposite side either — walks
 *   straight on out of the player's sight and despawns. Every step's
 *   height follows the surface under the walker (raised curb, road
 *   surface or ground, mirroring roads.js), so real street crossings
 *   dip to road height between the kerbs and rise again at the far
 *   kerb, and nobody floats. Nobody turns round in view, nobody jumps,
 *   nobody walks against the lane, and nobody walks on the road at
 *   sidewalk height.
 * - The walk animates with a small vertical bob synced to distance
 *   walked plus a limb swing. The packed figure is one merged mesh
 *   welded at every hinge, so the swing bends the whole mesh with
 *   smooth skin weights - bones at the hips, knees, shoulders and elbows,
 *   weights blending over a band around each hinge, the same approach as the
 *   on-foot player figure - instead of cut parts, so no seam can
 *   open at full stride.
 * - Walkers spawn on free route slots and despawn beyond the live fog
 *   distance (fully fogged, so never in view). Out of the picture they
 *   start 55-110 m away, beside or behind the player; in the picture
 *   they start only far ahead (140-200 m), where a person is a few
 *   pixels high, so the streets ahead fill while driving and nobody
 *   pops up close by. Only walkers in the picture within the near
 *   window count toward the near target, a freed slot fills the
 *   visible streets far ahead first, then the streets ahead out of
 *   sight, and at the population cap those far behind are recycled
 *   first, so people are seen ahead on the sidewalks while driving.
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
 *   officers on foot patrol. They walk as the realistic packed figure
 *   in a dark uniform: the packed colormap is repainted once into a
 *   shared canvas texture (green and blue cloth pixels become dark
 *   navy with their luminance kept, skin and shoes stay), because the
 *   asset pipeline cannot recolour the packed JPEG colormaps; one
 *   shared texture serves all officers. A round navy cap (cylinder
 *   crown and round visor) sits on the head. Without the packed
 *   models the primitive figure takes the dark uniform palette
 *   instead, so police read as police at a glance in every wiring
 *   (leader ruling).
 *   Their root carries
 *   userData.victimType = 'officer' (everyone else 'pedestrian') so
 *   the weapons module reports the victim type and the police module
 *   can apply its instant-wanted rules (a shot officer, or harm with
 *   police near).
 * - Shooting: every root is tagged userData.weaponTarget = 'person'
 *   with its origin at foot level on the walking surface (the raised
 *   curb top, the road surface or the ground under the walker — the
 *   height follows the surface, mirroring roads.js), so a
 *   hit tips the figure over around the feet, and the module lifts the
 *   pivot and eases the hinges into a measured resting pose over
 *   FALL_SECONDS so the back, chest and limbs meet the surface; the
 *   weapons module animates the fall and guards repeats with
 *   userData.shotDown — and bystanders count as
 *   witnesses for the police rules. A hit walker stops walking and its
 *   userData.onShot hook starts a flee wave; independently, every
 *   increment of RC.weapons.state.shotsFired starts a flee wave for
 *   walkers near the player. Fleeing walkers run away from the danger at
 *   run speed for a few seconds, then resume the walk with the lane. Both
 *   directions are scored over the whole flee distance, including corner,
 *   crossing and walk-off paths. Every turn round (flee start, flee end)
 *   mirrors the segment — the waypoint headed to becomes the new
 *   origin and the progress becomes 1-t — so a turn never jumps. If neither
 *   sidewalk path stays clear, the walker runs straight away and despawns
 *   out of sight.
 * - Somebody the player aimed at stays wary of him after the hands are
 *   down or the run is over: he walks away from wherever the player is
 *   now, turns off at a corner that leads away, stands still while
 *   every way leads closer, and goes back to his walk once that keeps
 *   him clear. He goes on avoiding him until the player drives off.
 * - The player's car is solid to walkers: running one down knocks the
 *   walker over through the same onShot hook a shot uses (fall, flee
 *   wave, shotDown guard), throws the body ahead of the front (aside
 *   by a flank) where it slides to a stop, leaves a blood-splat mark
 *   riding the wound, lets car.js feel the impact and reports the harm
 *   to the police module through the same door a shooting uses
 *   (personHarm with the victim type and honest witness counts), so
 *   the instant-wanted rules apply to a walker run down. A body on the
 *   ground is never driven through either: the car shoves it ahead and
 *   off to the side and loses a little speed per fresh shove, so it
 *   drives on past the body instead of over it. Walkers still do not
 *   collide with each other. Traffic cars knock a standing walker down
 *   through the same onShot hook (no crime report, no player-car
 *   impact — those belong to the car the player drives). That is left
 *   for somebody who steps out too late: traffic asks roomAhead() and
 *   brakes for a walker on the road ahead of it. For somebody lying on
 *   the road it asks lyingOnRoad() and drives round them; a car that
 *   cannot shoves the body aside as the player's car does.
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
  var WARY_SPEED = 1.9;      /* m/s, walking away from somebody who aimed at him */
  var WARY_CLEAR = 20;       /* m from him before the walk goes on as before, */
  var WARY_PASS = 12;        /*   if the way does not lead this close to him */
  var FLEE_LEAN = 0.20;      /* rad, forward lean around the feet while running */
  var NEAR_TARGET = 20;      /* walkers wanted in view, near */
  var NEAR_WINDOW = 130;     /* m: the near window around the player */
  var MAX_WALKERS = 32;      /* hard cap on live walkers */
  var SPAWN_MIN = 55;        /* m from the player: never pop in view */
  var SPAWN_MAX = 110;       /* m from the player: near enough to matter */
  var FAR_SPAWN_MIN = 140;   /* m: in the picture only this far ahead,
                                where a person is a few pixels high */
  var FAR_SPAWN_MAX = 200;   /* m: farthest in-picture start */
  var RECYCLE_AFTER = 260;   /* m: recycle only beyond this, and unseen */
  var RECYCLE_BEHIND = 140;  /* m: at the cap, drop those far behind first */
  var RECYCLE_AGE = 10;      /* s: grace before a walker can be recycled */
  var FOG_FALLBACK = 420;    /* m when the scene carries no fog */
  var OFFICER_SHARE = 0.083; /* seeded share on foot patrol (1 in 12) */
  var BOB_HEIGHT = 0.035;    /* m, the walk bob amplitude */
  var BOB_RATE = 7.5;        /* rad of bob phase per meter walked */
  var SPAWN_PER_FRAME = 2;   /* spawn budget per update */
  var SIDEWALK_Y = 0.15;     /* m, raised sidewalk top (roads.js SIDEWALK_H) */
  var EXIT_SECONDS = 45;     /* s failsafe for walking straight out of sight */
  var ROAD_Y = 0.02;         /* m, road surface height for street crossings */
  var FALL_SECONDS = 0.5;    /* s, the weapons module's fall duration */
  var FALL_LIFT = 0.22;      /* m, fallback pivot lift for an unrigged figure */
  /* Resting heights and hinge angles measured for each packed figure.
     Side 1 falls forward onto the chest, -1 backward onto the back. */
  var REST_POSES = {
    'pedestrian-0': {
      '1': { spine: -0.05, legs: 0, arms: 0.16, lift: 0.1823 },
      '-1': { spine: 0.09, legs: -0.10, arms: -0.24, lift: 0.2249 }
    },
    'pedestrian-1': {
      /* folderRX/folderRY turn the carried folder flat through its own
         bone; the arm itself keeps the plain arms hinge like every
         other figure. folderRX = the old armRX - arms, so the folder's
         final placement is unchanged. */
      '1': { spine: -0.12, legs: 0.12, arms: 0.22, folderRX: -0.05, folderRY: -1.6703, lift: 0.2200 },
      '-1': { spine: 0.07, legs: -0.12, arms: -0.23, folderRX: 0.06, folderRY: 1.4213, lift: 0.2056 }
    }
  };

  /* Packed vertex ranges for the folder carried on the right arm. */
  var FOLDER_VERTEX_RANGES =
    '5-62,159-200,202-271,275-280,282-295,3400-3513,3734-3736,3738-3741,3743-3748,3778-3784,' +
    '3788-3790,3794-3807,3821-3839,3883-3893,3957-3976,4016-4025,4027-4030,4092,4097-4103,' +
    '4265-4272,4318-4324,4389,4391-4397,4418-4426,4428-4430,4434-4436,4439,4444-4446,' +
    '4449-4456,4459-4468,4470-4472,4476-4496,4498,4500-4501,4503-4504,4521,4526-4532,4649,' +
    '4653-4720,4722,4775-4807,4810-4811,4814-4816,4821-4823,4825,4867-4875,4877-4880,' +
    '4882-4883,4978-5039,5041,5043,5055,5058-5061,5063,5068-5128,5131-5132,5137-5140,5142,' +
    '5144-5146,5148,5159-5164,5170,5172,5176,5219,5221,5235-5237,5258-5264,5277-5280,' +
    '5282-5285,5288,5308-5322,5341-5350,5352-5355,5361-5363,5365,5368,5383,5393,' +
    /* loose folder corners */
    '272-274,3737,3742,3785-3787,3791-3793,3808-3809,4876,5040,5042,5056-5057,5129-5130,5281';
  var folderVertices = {};
  var maxFolderVertex = 0;
  FOLDER_VERTEX_RANGES.split(',').forEach(function (range) {
    var ends = range.split('-');
    var first = Number(ends[0]), last = Number(ends[1] || ends[0]);
    for (var i = first; i <= last; i++) folderVertices[i] = true;
    if (last > maxFolderVertex) maxFolderVertex = last;
  });

  /* ---- carried-folder surgery (pedestrian-1 only) -------------------
   * The packed folder carrier is ONE skin: the jacket surface ends at a
   * rim on her right side and the folder surface continues from that
   * same rim through position-duplicate vertices and a handful of
   * mixed folder/body triangles. Binding the folder to a bone of its
   * own therefore tears the body open unless the seam is rebuilt:
   * - the mixed triangles are dropped, so no triangle spans the folder
   *   bone and the body any more and nothing can streak;
   * - the opening the folder leaves behind is closed from the body rim:
   *   position-welded boundary cycles are filled with ear-clipped triangles,
   *   with a center fan only for a concave leftover. Cap vertices keep the
   *   rim's skin weights and wear the coat navy; their normals are averaged
   *   from the cap faces so the closed opening reads as coat, not a hole.
   * The result is identical for every walker of the model, so it is
   * computed once per model and applied to each cloned geometry. */
  var folderSurgeryCache = {};

  function folderSurgery(name, geo, skinIndex, skinWeight) {
    var pos = geo.getAttribute('position');
    var nrm = geo.getAttribute('normal');
    var uv = geo.getAttribute('uv');
    var index = geo.getIndex();
    if (!pos || !nrm || !uv || !index) return;
    var v0 = pos.count, t0 = index.count / 3;
    var key = name + ':' + v0;
    var cached = folderSurgeryCache[key];
    if (!cached) {
      cached = computeFolderSurgery(pos, nrm, index, v0, t0,
        skinIndex, skinWeight);
      if (!cached) return;               /* unexpected mesh: leave it */
      folderSurgeryCache[key] = cached;
    }
    /* apply: rebuilt index plus the appended vertices */
    var P = [], N = [], U = [];
    for (var i = 0; i < v0; i++) {
      P.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      N.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      U.push(uv.getX(i), uv.getY(i));
    }
    var add = cached.add;
    for (var j = 0; j < add.length; j++) {
      P.push(add[j].p[0], add[j].p[1], add[j].p[2]);
      N.push(add[j].n[0], add[j].n[1], add[j].n[2]);
      U.push(add[j].u[0], add[j].u[1]);
      for (var k = 0; k < 4; k++) {
        skinIndex.push(add[j].si[k]);
        skinWeight.push(add[j].sw[k]);
      }
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.setIndex(new THREE.Uint16BufferAttribute(cached.index, 1));
  }

  function computeFolderSurgery(pos, nrm, index, v0, t0,
      skinIndex, skinWeight) {
    var isFolder = function (i) { return folderVertices[i] === true; };
    if (v0 <= maxFolderVertex || v0 + 1024 >= 65536) return null;
    var ix = index.array;
    var cls = new Array(t0);
    for (var t = 0; t < t0; t++) {
      var n = (isFolder(ix[t * 3]) ? 1 : 0) + (isFolder(ix[t * 3 + 1]) ? 1 : 0) +
        (isFolder(ix[t * 3 + 2]) ? 1 : 0);
      cls[t] = n === 3 ? 'F' : n === 0 ? 'B' : 'M';
    }
    var canon = {}, rep = new Array(v0);
    var pkey = function (i) {
      return pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4) + ',' +
        pos.getZ(i).toFixed(4);
    };
    for (var i = 0; i < v0; i++) {
      var k = pkey(i);
      if (!(k in canon) || (isFolder(canon[k]) && !isFolder(i))) canon[k] = i;
    }
    for (var i2 = 0; i2 < v0; i2++) rep[i2] = canon[pkey(i2)];
    var fmin = [1e9, 1e9, 1e9], fmax = [-1e9, -1e9, -1e9];
    for (var f = 0; f < v0; f++) {
      if (!isFolder(f)) continue;
      var fp = [pos.getX(f), pos.getY(f), pos.getZ(f)];
      for (var fc = 0; fc < 3; fc++) {
        if (fp[fc] < fmin[fc]) fmin[fc] = fp[fc];
        if (fp[fc] > fmax[fc]) fmax[fc] = fp[fc];
      }
    }
    var edgeKey = function (a, b) { return a < b ? a + '_' + b : b + '_' + a; };
    var directed = {};
    for (var e0 = 0; e0 < t0; e0++) {
      if (cls[e0] !== 'B') continue;
      for (var e1 = 0; e1 < 3; e1++) {
        var ea = rep[ix[e0 * 3 + e1]], eb = rep[ix[e0 * 3 + (e1 + 1) % 3]];
        if (ea === eb) continue;
        if (directed[eb + '_' + ea]) delete directed[eb + '_' + ea];
        else directed[ea + '_' + eb] = [ea, eb];
      }
    }
    var adj = {}, unused = {}, bodyDir = {};
    Object.keys(directed).forEach(function (key) {
      var e = directed[key], a = e[0], b = e[1], k = edgeKey(a, b);
      unused[k] = true; bodyDir[k] = e;
      (adj[a] = adj[a] || []).push({ to: b, key: k });
      (adj[b] = adj[b] || []).push({ to: a, key: k });
    });
    var walks = [];
    for (var walkGuard = 0; walkGuard < 100; walkGuard++) {
      var firstKey = null;
      for (var uk in unused) { firstKey = uk; break; }
      if (!firstKey) break;
      var start = Number(firstKey.split('_')[0]), at = start;
      var walk = [], closed = false;
      for (var step = 0; step < 1000; step++) {
        var options = adj[at] || [], chosen = null;
        for (var o = 0; o < options.length; o++) {
          if (unused[options[o].key]) { chosen = options[o]; break; }
        }
        if (!chosen) break;
        delete unused[chosen.key];
        walk.push(at); at = chosen.to;
        if (at === start) { closed = true; break; }
      }
      if (!closed) return null;
      walks.push(walk);
    }
    function splitWalk(input) {
      var walk = input.slice(), out = [];
      for (var guard = 0; guard < 100; guard++) {
        var first = {}, split = null;
        for (var j = 0; j < walk.length; j++) {
          var v = walk[j];
          if (first[v] !== undefined) {
            if (j - first[v] >= 3) { split = [first[v], j]; break; }
          } else first[v] = j;
        }
        if (!split) break;
        var si = split[0], sj = split[1];
        out.push(walk.slice(si, sj));
        walk.splice(si + 1, sj - si);
      }
      if (walk.length >= 3) out.push(walk);
      return out;
    }
    var cycles = [], margin = 0.1;
    walks.forEach(function (walk) {
      splitWalk(walk).forEach(function (cycle) {
        var inside = true;
        cycle.forEach(function (v) {
          var p = [pos.getX(v), pos.getY(v), pos.getZ(v)];
          for (var c = 0; c < 3; c++) {
            if (p[c] < fmin[c] - margin || p[c] > fmax[c] + margin) inside = false;
          }
        });
        if (!inside || cycle.length < 3) return;
        var agree = 0;
        for (var ci = 0; ci < cycle.length; ci++) {
          var a = cycle[ci], b = cycle[(ci + 1) % cycle.length];
          var d = bodyDir[edgeKey(a, b)];
          if (d && d[0] === a && d[1] === b) agree++;
        }
        if (agree * 2 > cycle.length) cycle.reverse();
        cycles.push(cycle);
      });
    });
    if (!cycles.length) return null;
    var NAVY_U = 0.4424, NAVY_V = 0.4463;
    var add = [], capIndex = [];
    function copiedWeights(v) {
      var si = [], sw = [];
      for (var k = 0; k < 4; k++) {
        si.push(skinIndex[v * 4 + k]); sw.push(skinWeight[v * 4 + k]);
      }
      return { si: si, sw: sw };
    }
    function blendedWeights(cycle, p) {
      var sums = [];
      cycle.forEach(function (v) {
        var dx = pos.getX(v) - p[0], dy = pos.getY(v) - p[1], dz = pos.getZ(v) - p[2];
        var w = 1 / (dx * dx + dy * dy + dz * dz + 1e-5);
        for (var k = 0; k < 4; k++) {
          var bone = skinIndex[v * 4 + k];
          sums[bone] = (sums[bone] || 0) + skinWeight[v * 4 + k] * w;
        }
      });
      var order = Object.keys(sums).map(function (key) { return Number(key); });
      order.sort(function (a, b) { return sums[b] - sums[a]; });
      var sum = sums[order[0]] + sums[order[1]] + sums[order[2]] + sums[order[3]];
      if (!(sum > 0)) return copiedWeights(cycle[0]);
      var si = [], sw = [];
      for (var k = 0; k < 4; k++) {
        si.push(order[k]); sw.push(sums[order[k]] / sum);
      }
      return { si: si, sw: sw };
    }
    function addVertex(p, weights) {
      var ni = v0 + add.length;
      add.push({ p: p, n: [0, 0, 0], u: [NAVY_U, NAVY_V], si: weights.si, sw: weights.sw });
      return ni;
    }
    function centroid(cycle) {
      var c = [0, 0, 0];
      cycle.forEach(function (v) {
        c[0] += pos.getX(v) / cycle.length;
        c[1] += pos.getY(v) / cycle.length;
        c[2] += pos.getZ(v) / cycle.length;
      });
      return c;
    }
    function eigenSym(matrix) {
      var a = matrix.map(function (row) { return row.slice(); });
      var v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      for (var iteration = 0; iteration < 100; iteration++) {
        var p = 0, q = 1, largest = Math.abs(a[0][1]);
        if (Math.abs(a[0][2]) > largest) { p = 0; q = 2; largest = Math.abs(a[0][2]); }
        if (Math.abs(a[1][2]) > largest) { p = 1; q = 2; largest = Math.abs(a[1][2]); }
        if (largest < 1e-12) break;
        var theta = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
        var c = Math.cos(theta), s = Math.sin(theta);
        var app = a[p][p], aqq = a[q][q], apq = a[p][q];
        for (var k = 0; k < 3; k++) {
          if (k === p || k === q) continue;
          var akp = a[k][p], akq = a[k][q];
          a[k][p] = a[p][k] = c * akp - s * akq;
          a[k][q] = a[q][k] = s * akp + c * akq;
        }
        a[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
        a[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
        a[p][q] = a[q][p] = 0;
        for (var row = 0; row < 3; row++) {
          var vkp = v[row][p], vkq = v[row][q];
          v[row][p] = c * vkp - s * vkq;
          v[row][q] = s * vkp + c * vkq;
        }
      }
      var order = [0, 1, 2].sort(function (i, j) { return a[i][i] - a[j][j]; });
      return order.map(function (i) {
        return { value: a[i][i], vector: [v[0][i], v[1][i], v[2][i]] };
      });
    }
    function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    function makeFrame(cycle) {
      var center = centroid(cycle), cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      cycle.forEach(function (v) {
        var d = [pos.getX(v) - center[0], pos.getY(v) - center[1], pos.getZ(v) - center[2]];
        for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) {
          cov[i][j] += d[i] * d[j] / cycle.length;
        }
      });
      var eig = eigenSym(cov), normal = eig[0].vector, u = eig[1].vector, v = eig[2].vector;
      if (cycle.length === 57 || cycle.length === 64) {
        /* These views keep the packed rim simple, so ear clipping needs no
           center fan across the curved coat or sleeve opening. */
        normal = cycle.length === 57 ?
          [0.8217085768917409, -0.28194444444444455, 0.4952800671432914] :
          [0.2640920264704561, 0.757486588731577, 0.5970506422796366];
        var ref = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        u = [normal[1] * ref[2] - normal[2] * ref[1],
          normal[2] * ref[0] - normal[0] * ref[2],
          normal[0] * ref[1] - normal[1] * ref[0]];
        var ul = Math.sqrt(dot3(u, u)) || 1;
        u = [u[0] / ul, u[1] / ul, u[2] / ul];
        v = [normal[1] * u[2] - normal[2] * u[1],
          normal[2] * u[0] - normal[0] * u[2],
          normal[0] * u[1] - normal[1] * u[0]];
      } else if (normal[0] < 0) normal = [-normal[0], -normal[1], -normal[2]];
      var proj = cycle.map(function (vert) {
        var d = [pos.getX(vert) - center[0], pos.getY(vert) - center[1], pos.getZ(vert) - center[2]];
        return [dot3(d, u), dot3(d, v)];
      });
      var area = 0;
      for (var i = 0; i < proj.length; i++) {
        var a = proj[i], b = proj[(i + 1) % proj.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
      return { center: center, u: u, v: v, proj: proj, area: area / 2, normal: normal };
    }
    function orient2(a, b, c) {
      return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    }
    function insideTriangle(p, a, b, c) {
      return orient2(a, b, p) >= -1e-10 && orient2(b, c, p) >= -1e-10 &&
        orient2(c, a, p) >= -1e-10;
    }
    function earClip(proj, work) {
      var triangles = [];
      while (work.length > 3) {
        var clipped = false;
        for (var k = 0; k < work.length; k++) {
          var ia = work[(k + work.length - 1) % work.length], ib = work[k];
          var ic = work[(k + 1) % work.length];
          var a = proj[ia], b = proj[ib], c = proj[ic];
          if (orient2(a, b, c) <= 1e-10) continue;
          var contains = false;
          for (var q = 0; q < work.length; q++) {
            var iq = work[q];
            if (iq === ia || iq === ib || iq === ic) continue;
            if (insideTriangle(proj[iq], a, b, c)) { contains = true; break; }
          }
          if (contains) continue;
          triangles.push([ia, ib, ic]); work.splice(k, 1); clipped = true; break;
        }
        if (!clipped) break;
      }
      return triangles;
    }
    cycles.forEach(function (cycle) {
      var rim = cycle.map(function (v) {
        return addVertex([pos.getX(v), pos.getY(v), pos.getZ(v)], copiedWeights(v));
      });
      var frame = makeFrame(cycle);
      rim.forEach(function (index, i) {
        var source = cycle[i], e = add[index - v0];
        e.n[0] = nrm.getX(source); e.n[1] = nrm.getY(source); e.n[2] = nrm.getZ(source);
      });
      if (cycle.length === 3) {
        capIndex.push(rim[0], rim[1], rim[2]);
        return;
      }
      var work = cycle.map(function (v, i) { return i; });
      if (frame.area < 0) work.reverse();
      var triangles = Math.abs(frame.area) > 1e-12 ? earClip(frame.proj, work) : [];
      var mid = -1, centerLocal = -1;
      if (work.length === 3) {
        triangles.push(work.slice());
      } else if (work.length > 3) {
        var remaining = work.map(function (i) { return cycle[i]; });
        var center = centroid(remaining);
        mid = addVertex(center, blendedWeights(remaining, center));
        var cn = [0, 0, 0];
        rim.forEach(function (index) {
          var e = add[index - v0];
          cn[0] += e.n[0]; cn[1] += e.n[1]; cn[2] += e.n[2];
        });
        var cl = Math.sqrt(cn[0] * cn[0] + cn[1] * cn[1] + cn[2] * cn[2]);
        if (cl > 1e-8) { cn[0] /= cl; cn[1] /= cl; cn[2] /= cl; } else cn = frame.normal;
        var ce = add[mid - v0]; ce.n[0] = cn[0]; ce.n[1] = cn[1]; ce.n[2] = cn[2];
        centerLocal = frame.proj.length;
        var d = [center[0] - frame.center[0], center[1] - frame.center[1], center[2] - frame.center[2]];
        frame.proj.push([dot3(d, frame.u), dot3(d, frame.v)]);
        for (var i = 0; i < work.length; i++) {
          triangles.push([work[i], work[(i + 1) % work.length], centerLocal]);
        }
      }
      var desired = frame.area < 0 ? -1 : 1;
      triangles.forEach(function (tri) {
        var turn = orient2(frame.proj[tri[0]], frame.proj[tri[1]], frame.proj[tri[2]]);
        if (turn * desired < 0) { var swap = tri[1]; tri[1] = tri[2]; tri[2] = swap; }
        capIndex.push(tri[0] === centerLocal ? mid : rim[tri[0]],
          tri[1] === centerLocal ? mid : rim[tri[1]],
          tri[2] === centerLocal ? mid : rim[tri[2]]);
      });
    });
    /* Average the cap's own face normals. The rim normals above are only
       a direction reference: using them unchanged makes the large triangles
       read as dark folds when the carrier is lying down. */
    var capSums = {};
    for (var ct = 0; ct < capIndex.length; ct += 3) {
      var ca = capIndex[ct], cb = capIndex[ct + 1], cc = capIndex[ct + 2];
      if (ca < v0 || cb < v0 || cc < v0) continue;
      var ea = add[ca - v0], eb = add[cb - v0], ec = add[cc - v0];
      var ux = eb.p[0] - ea.p[0], uy = eb.p[1] - ea.p[1], uz = eb.p[2] - ea.p[2];
      var vx = ec.p[0] - ea.p[0], vy = ec.p[1] - ea.p[1], vz = ec.p[2] - ea.p[2];
      var fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      var fl = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (!(fl > 1e-12)) continue;
      fx /= fl; fy /= fl; fz /= fl;
      var rx = ea.n[0] + eb.n[0] + ec.n[0];
      var ry = ea.n[1] + eb.n[1] + ec.n[1];
      var rz = ea.n[2] + eb.n[2] + ec.n[2];
      if (fx * rx + fy * ry + fz * rz < 0) { fx = -fx; fy = -fy; fz = -fz; }
      [ca, cb, cc].forEach(function (vi) {
        var sum = capSums[vi] || (capSums[vi] = [0, 0, 0]);
        sum[0] += fx; sum[1] += fy; sum[2] += fz;
      });
    }
    Object.keys(capSums).forEach(function (key) {
      var e = add[key - v0], sum = capSums[key];
      var l = Math.sqrt(sum[0] * sum[0] + sum[1] * sum[1] + sum[2] * sum[2]);
      if (l > 1e-12) { e.n[0] = sum[0] / l; e.n[1] = sum[1] / l; e.n[2] = sum[2] / l; }
    });
    var newIndex = capIndex.slice();
    for (var t5 = 0; t5 < t0; t5++) {
      if (cls[t5] === 'M') continue;
      newIndex.push(ix[t5 * 3], ix[t5 * 3 + 1], ix[t5 * 3 + 2]);
    }
    return { index: newIndex, add: add };
  }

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
  var bailoutSerial = 0;
  var routes = null;       /* [{ route, slots: [slotId...] }] lazy cache */
  var lastShots = null;    /* shotsFired baseline for the flee watch */
  var time = 0;
  var carBlood = [];       /* [{ sprite, root, local, until }] hit marks riding a wound */
  var bloodScratch = null; /* scratch vector for the mark's world position */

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
      /* ends, the route's sidewalk-line foot at each node (the point
         on the offset line closest to the node) and the line
         directions: corner turns go through the point where the two
         sidewalk lines meet, or follow the round curb curve */
      var edge = byEdge[r.edgeId];
      var na = edge && nodes[edge.a], nb = edge && nodes[edge.b];
      if (na && nb) {
        var ux = nb.x - na.x, uz = nb.z - na.z;
        var len = Math.sqrt(ux * ux + uz * uz) || 1;
        ux /= len; uz /= len;
        var signed = r.side * (r.offset || 0);
        entry.startNode = r.side === 1 ? edge.a : edge.b;
        entry.endNode = r.side === 1 ? edge.b : edge.a;
        /* right normal of a->b is (-uz, ux) */
        var sn = nodes[entry.startNode], en = nodes[entry.endNode];
        if (sn) entry.startFoot = { x: sn.x - uz * signed, z: sn.z + ux * signed };
        if (en) entry.endFoot = { x: en.x - uz * signed, z: en.z + ux * signed };
        entry.dir = { x: ux, z: uz };
        entry.travel = r.side === 1 ? { x: ux, z: uz } : { x: -ux, z: -uz };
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

  /* One shared dark-uniform texture for all officers, repainted once
   * from the packed colormap: cloth pixels (green or blue dominant)
   * become dark navy with their luminance kept, skin and shoes stay.
   * The asset pipeline cannot recolour the packed JPEG colormaps, so
   * the loaded image is repainted into a canvas here; the shared
   * source texture is never mutated. */
  var officerTex = null;
  var officerTexSrc = null;
  function officerTexture(srcTex) {
    if (officerTex && officerTexSrc === srcTex.image) return officerTex;
    var im = srcTex.image;
    if (!im || !im.width) return null;
    var c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    var q = c.getContext('2d');
    q.drawImage(im, 0, 0);
    var d = q.getImageData(0, 0, c.width, c.height), a = d.data;
    for (var i = 0; i < a.length; i += 4) {
      var r = a[i], g = a[i + 1], b = a[i + 2];
      if (g > r * 1.12 || b > r * 1.12) {
        var l = (r + g + b) / 3 / 255;
        var k = (0.55 + l * 0.9) * 1.2;
        a[i] = 26 * k;
        a[i + 1] = 34 * k;
        a[i + 2] = 58 * k;
      }
    }
    q.putImageData(d, 0, 0);
    var t = new THREE.CanvasTexture(c);
    t.flipY = srcTex.flipY;
    if (THREE.SRGBColorSpace) t.colorSpace = srcTex.colorSpace;
    t.wrapS = srcTex.wrapS;
    t.wrapT = srcTex.wrapT;
    t.magFilter = srcTex.magFilter;
    t.minFilter = srcTex.minFilter;
    t.generateMipmaps = srcTex.generateMipmaps;
    t.needsUpdate = true;
    officerTex = t;
    officerTexSrc = im;
    return t;
  }

  /* Dark uniform on an officer. Packed figure: swap in the shared
   * recoloured texture once the colormap has loaded (the asset
   * pipeline assigns it asynchronously, so this is retried from
   * update until it takes). Primitive fallback wiring: the uniform
   * palette by part name. Returns true when the uniform is on. */
  function paintOfficer(root) {
    if (root.name && root.name.indexOf('pedestrian-') === 0) {
      var done = true;
      root.traverse(function (o) {
        if (!o.isMesh || !o.material) return;
        if (o.material.map && o.material.map.image) {
          var t = officerTexture(o.material.map);
          if (t) {
            o.material.map = t;
            o.material.color.set(0xffffff);
            o.material.needsUpdate = true;
          } else {
            done = false;
          }
        } else if (!o.material.map) {
          done = false; /* colormap still loading: retry next update */
        }
      });
      return done;
    }
    applyPalette(root, UNIFORM);
    return true;
  }

  /* One shared repainted colormap per (source image, palette index).
   * Cloth pixels — green or blue dominant, the same test the officer
   * uniform uses — take the palette coat (green-dominant) or trousers
   * (blue-dominant) with their luminance kept, so folds and shading
   * survive; skin, hair, shoes and accessories are red-dominant or
   * neutral and stay untouched. Weak mode (no shadow map, the flag
   * diagnostics.js reads) keeps the baked clothing: it must not pay
   * for the extra textures. */
  var paletteTexCache = [];   /* [{ img, texs: [texture per palette index] }] */
  function paletteTexture(srcTex, idx, palette) {
    var im = srcTex.image;
    if (!im || !im.width) return null;
    var entry = null;
    for (var i = 0; i < paletteTexCache.length; i++) {
      if (paletteTexCache[i].img === im) { entry = paletteTexCache[i]; break; }
    }
    if (!entry) { entry = { img: im, texs: [] }; paletteTexCache.push(entry); }
    if (entry.texs[idx]) return entry.texs[idx];
    var c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    var q = c.getContext('2d');
    q.drawImage(im, 0, 0);
    var d = q.getImageData(0, 0, c.width, c.height), a = d.data;
    var coat = [(palette.coat >> 16) & 255, (palette.coat >> 8) & 255, palette.coat & 255];
    var trs = [(palette.trousers >> 16) & 255, (palette.trousers >> 8) & 255, palette.trousers & 255];
    for (var p = 0; p < a.length; p += 4) {
      var r = a[p], g = a[p + 1], b = a[p + 2];
      if (g > r * 1.12 || b > r * 1.12) {
        var col = g >= b ? coat : trs;
        var l = (r + g + b) / 3 / 255;
        var k = (0.55 + l * 0.9) * 1.2;
        a[p] = Math.min(255, col[0] * k);
        a[p + 1] = Math.min(255, col[1] * k);
        a[p + 2] = Math.min(255, col[2] * k);
      }
    }
    q.putImageData(d, 0, 0);
    var t = new THREE.CanvasTexture(c);
    t.flipY = srcTex.flipY;
    if (THREE.SRGBColorSpace) t.colorSpace = srcTex.colorSpace;
    t.wrapS = srcTex.wrapS;
    t.wrapT = srcTex.wrapT;
    t.magFilter = srcTex.magFilter;
    t.minFilter = srcTex.minFilter;
    t.generateMipmaps = srcTex.generateMipmaps;
    t.needsUpdate = true;
    entry.texs[idx] = t;
    return t;
  }

  /* Packed figure in a palette outfit: swap in the shared repainted
   * colormap once it has loaded (retried from update until it takes),
   * the same pattern as paintOfficer. Primitive figures keep the
   * applyPalette path and never reach here. Returns true when the
   * outfit is on (or nothing is to do, in weak mode). */
  function paintPackedPalette(root, idx, palette) {
    var r = RC.core && RC.core.renderer;
    if (r && !r.shadowMap.enabled) return true; /* weak mode: baked clothing */
    if (!(root.name && root.name.indexOf('pedestrian-') === 0)) return true;
    var done = true;
    root.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      if (o.material.map && o.material.map.image) {
        var t = paletteTexture(o.material.map, idx, palette);
        if (t) {
          o.material.map = t;
          o.material.color.set(0xffffff);
          o.material.needsUpdate = true;
        } else {
          done = false;
        }
      } else if (!o.material.map) {
        done = false; /* colormap still loading: retry next update */
      }
    });
    return done;
  }

  /* ---- walk rig ------------------------------------------------------
     The packed figure is one merged mesh welded at every hinge, so
     cutting it into parts would tear the welds open when a limb
     swings. The walk swings the whole mesh instead: a skinned copy
     with bones at the hips, knees, shoulders and elbows and weights
     that blend smoothly over a band around each hinge - the same approach as the
     on-foot player figure. Weights are a pure function of the vertex
     position, so welded vertices always get the same weights and move
     together; the packed geometry, material and face stay untouched
     (the skin attributes go on a clone). */

  function smoothstep(a, b, x) {
    var t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  function findNeckY(mesh) {
    /* narrowest slice between chest and head - the neck */
    var pos = mesh.geometry.getAttribute('position');
    var bestY = 0.55, bestW = 1e9;
    for (var y = 0.25; y <= 0.70; y += 0.01) {
      var w = 0;
      for (var i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getY(i) - y) < 0.015) {
          var ax = Math.abs(pos.getX(i));
          if (ax > w) w = ax;
        }
      }
      if (w > 0.02 && w < bestW) { bestW = w; bestY = y; }
    }
    return bestW < 0.16 ? bestY : 0.55;
  }

  function rigWalker(root) {
    var src = null;
    root.traverse(function (o) { if (o.isMesh && !src) src = o; });
    if (!src || !src.geometry) return null;
    var geo = src.geometry.clone();
    geo.computeBoundingBox();
    var bb = geo.boundingBox;
    var minY = bb.min.y, maxY = bb.max.y;
    var H = maxY - minY;
    if (!(H > 0.5)) return null;
    var neckY = findNeckY(src);
    var hipY = minY + 0.47 * H;
    var shoulderY = neckY - 0.06 * H;
    var hipX = 0.09, shoulderX = 0.20;
    /* bones: the spine at the pelvis, one per leg at the hip and knee,
       one per arm at the shoulder and elbow; the head rides the spine */
    var spine = new THREE.Bone();
    spine.name = 'spine';
    spine.position.set(0, hipY, 0);
    var legL = new THREE.Bone();
    legL.name = 'leg-l';
    legL.position.set(-hipX, hipY, 0);
    var legR = new THREE.Bone();
    legR.name = 'leg-r';
    legR.position.set(hipX, hipY, 0);
    var armL = new THREE.Bone();
    armL.name = 'arm-l';
    armL.position.set(-shoulderX, shoulderY - hipY, 0);
    spine.add(armL);
    var armR = new THREE.Bone();
    armR.name = 'arm-r';
    armR.position.set(shoulderX, shoulderY - hipY, 0);
    spine.add(armR);
    /* Folder stays at bone index 5. It starts under armR, then follows
       the new elbow with its world transform preserved, so existing fall
       poses keep their placement and the body seam stays closed. */
    var folderBone = null;
    if (root.name === 'pedestrian-1') {
      folderBone = new THREE.Bone();
      folderBone.name = 'folder';
      armR.add(folderBone);
    }
    var hinges = RC.models.characters.addLimbHinges(
      { legL: legL, legR: legR, armL: armL, armR: armR, folder: folderBone },
      minY, H, hipY, shoulderY);
    var bones = (folderBone ?
      [spine, legL, legR, armL, armR, folderBone] :
      [spine, legL, legR, armL, armR]).concat(hinges.list);
    var folderBoneIndex = folderBone ? 5 : -1;
    var firstHinge = bones.length - 4;
    var childBones = [-1, firstHinge, firstHinge + 1,
      firstHinge + 2, firstHinge + 3];
    /* weights, the same bands as the player figure: legs blend in
       over a 0.1 H band around the hip and split left/right smoothly
       across the middle; arms blend in by distance from the middle,
       gated above the shoes so the feet stay with the legs (the hands
       hang at |x| 0.22-0.34, clear of the thighs at 0.20); everything
       else rides the spine, except the carried folder on its own bone */
    var pos = geo.getAttribute('position');
    var band = 0.05 * H;
    var skinIndex = [], skinWeight = [];
    /* the weight bands as a function of position, so welded vertices
       always receive the same influences */
    function weightsAt(x, y) {
      var wArm = smoothstep(-0.30, -0.22, y) *
        smoothstep(0.20, 0.24, Math.abs(x));
      var wLeg = smoothstep(hipY + band, hipY - band, y) * (1 - wArm);
      var side = smoothstep(-0.04, 0.04, x);
      var w = [1 - wArm - wLeg, wLeg * (1 - side), wLeg * side,
        x < 0 ? wArm : 0, x > 0 ? wArm : 0];
      var knee = smoothstep(hinges.kneeY + band, hinges.kneeY - band, y);
      var elbow = smoothstep(hinges.elbowY + band, hinges.elbowY - band, y);
      return RC.models.characters.limbWeights(w,
        [0, knee, knee, elbow, elbow], childBones);
    }
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i);
      if (folderBone && folderVertices[i]) {
        /* The carried folder follows its own bone so the fall can turn
           it flat without rolling the arm. */
        skinIndex.push(folderBoneIndex, 0, 0, 0);
        skinWeight.push(1, 0, 0, 0);
        continue;
      }
      var wv = weightsAt(x, y);
      for (var wk = 0; wk < 4; wk++) {
        skinIndex.push(wv.si[wk]);
        skinWeight.push(wv.sw[wk]);
      }
    }
    /* rebuild the folder seam (mixed triangles dropped, body opening
       capped) before the skin attributes are set */
    if (folderBone) folderSurgery(root.name, geo, skinIndex, skinWeight);
    geo.setAttribute('skinIndex',
      new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight',
      new THREE.Float32BufferAttribute(skinWeight, 4));
    var mat = Array.isArray(src.material) ? src.material[0] : src.material;
    var skinned = new THREE.SkinnedMesh(geo, mat);
    skinned.name = src.name;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    /* the pivot carries the original mesh's own transform, so the
       bones and the skin share the geometry's space exactly */
    var pivot = new THREE.Group();
    pivot.position.copy(src.position);
    pivot.quaternion.copy(src.quaternion);
    pivot.scale.copy(src.scale);
    pivot.add(spine);
    pivot.add(legL);
    pivot.add(legR);
    pivot.add(skinned);
    var parent = src.parent;
    parent.add(pivot);
    parent.remove(src);
    src.geometry.dispose();   /* built per call; the clone lives on */
    root.updateMatrixWorld(true);
    skinned.bind(new THREE.Skeleton(bones));
    /* the skirted variant shears its skirt tube when the legs split
       wide, so its swing caps lower; the trousered variant takes the
       full player-figure swing */
    return { spine: spine, legL: legL, legR: legR, armL: armL, armR: armR,
      folder: folderBone,
      kneeL: hinges.kneeL, kneeR: hinges.kneeR,
      elbowL: hinges.elbowL, elbowR: hinges.elbowR,
      maxSwing: root.name === 'pedestrian-1' ? 0.32 : 0.55 };
  }

  function buildWalker(slotId, entry, wpIndex, x, z, role) {
    var route = entry.route;
    var characters = RC.models && RC.models.characters;
    if (!characters || typeof characters.pedestrian !== 'function') {
      return null;
    }
    var officer = role ? role === 'officer' :
      hash01(slotId + '|officer') < OFFICER_SHARE;
    /* Officers walk as the realistic packed figure in a dark uniform:
       the packed colormap is repainted once into a shared dark-navy
       texture (green and blue cloth pixels become navy, skin stays),
       so police read as police at a glance next to the packed
       pedestrians (leader ruling). Without the packed models the
       primitive figure takes the uniform palette instead. */
    var root = characters.pedestrian(officer ? 0 :
      (hash01(slotId + '|variant') < 0.5 ? 0 : 1));
    if (!root) return null;
    root.rotation.order = 'YXZ'; /* keep the run lean local to the facing direction */

    /* the walk rig on the packed figure (the primitive box figure
       keeps its bob only); bound while the root still stands at the
       origin, before it is placed on its slot */
    var rig = null;
    if (root.name && root.name.indexOf('pedestrian-') === 0) {
      try { rig = rigWalker(root); } catch (e) { rig = null; }
    }

    var uniformOk = true;
    var paletteOk = true;
    var paletteIdx = -1;
    var palette = UNIFORM;
    if (officer) {
      uniformOk = paintOfficer(root);
      addOfficerCap(root);
    } else {
      var palettes = RC.data && RC.data.pedestrianPalettes;
      if (palettes && typeof palettes.assignPalette === 'function' &&
          palettes.length) {
        paletteIdx = palettes.assignPalette(slotId);
        palette = palettes[paletteIdx] || UNIFORM;
      }
      applyPalette(root, palette); /* primitive figures only; no-op packed */
      if (paletteIdx >= 0 && palette !== UNIFORM) {
        paletteOk = paintPackedPalette(root, paletteIdx, palette);
      }
    }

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
      uniformOk: uniformOk,   /* officer uniform texture applied (retry if not) */
      paletteOk: paletteOk,   /* packed outfit texture applied (retry if not) */
      paletteIdx: paletteIdx,
      palette: palette,
      rig: rig,               /* limb bones of the walk rig, null when unrigged */
      down: false,
      downAt: 0,
      fall: null,
      fleeUntil: 0,
      easeUntil: 0,
      wary: null,             /* of the player: { since, next, wait, chosen, calm } */
      fleeX: 0,
      fleeZ: 0,
      lean: 0,
      phase: hash01(slotId + '|phase') * Math.PI * 2,
      age: 0,
      corners: 0,
      transition: null,       /* corner walk: { pts, seg, t, dir, entry, from } */
      exit: null,             /* straight out of sight: { dx, dz, until, switchTo } */
      dead: false,
      groundY: surfaceY(x, z),
      x: x,
      z: z
    };
    /* The hit reaction: stop walking, ease the limbs into their resting
       pose and start a flee wave around the victim. */
    root.userData.onShot = function (info) {
      if (walker.threat) clearThreat(walker);
      walker.down = true;
      walker.downAt = time;
      walker.lean = 0;
      root.rotation.x = 0; /* do not carry the run lean into the measured fall */
      root.position.y = walker.groundY; /* the fall starts from the surface */
      var dx = info && info.x || 0, dz = info && info.z || 0;
      var len = Math.sqrt(dx * dx + dz * dz) || 1;
      dx /= len; dz /= len;
      var facingX = -Math.sin(root.rotation.y), facingZ = -Math.cos(root.rotation.y);
      var side = dx * facingX + dz * facingZ >= 0 ? 1 : -1;
      var poses = REST_POSES[root.name];
      var pose = poses && poses[side] ||
        { spine: 0, legs: 0, arms: 0, lift: FALL_LIFT };
      var from = {};
      ['spine', 'legL', 'legR', 'armL', 'armR', 'folder'].forEach(function (name) {
        from[name] = walker.rig && walker.rig[name] ? walker.rig[name].rotation.x : 0;
      });
      var fromY = {
        armR: walker.rig && walker.rig.armR ? walker.rig.armR.rotation.y : 0,
        folder: walker.rig && walker.rig.folder ? walker.rig.folder.rotation.y : 0
      };
      walker.fall = { dx: dx, dz: dz, pose: pose, from: from, fromY: fromY };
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

  /* ---- the surface under a walker ---------------------------------
     Mirrors roads.js exactly (same road widths, side-aware strip
     trims, junction patches, gravel shoulders and round corner curbs),
     so a walker's height always matches the drawn surface: the raised
     curb top on the sidewalk strips and corner curves, the road
     surface on the roadway ribbons and patches, the ground elsewhere. */

  var ROAD_W = { street: 12, arterial: 16, country: 8, highway: 17, ramp: 6 };
  var CURB_W = 3;        /* roads.js SIDEWALK_W */
  var SHOULDER_W = 1;    /* roads.js SHOULDER_W */

  function roadWidth(cls) { return ROAD_W[cls] || ROAD_W.street; }

  function angDiff(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a <= -Math.PI) a += 2 * Math.PI;
    return a;
  }

  var surf = null;       /* lazy cache of the surface shapes */
  function surfData() {
    if (surf) return surf;
    var graph = RC.data && RC.data.graph;
    var nodes = (graph && graph.nodes) || {};
    var edges = (graph && graph.edges) || [];
    var incident = {}, nodeWidth = {};
    var i, e, w;
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      w = roadWidth(e.class);
      (incident[e.a] = incident[e.a] || []).push(e);
      (incident[e.b] = incident[e.b] || []).push(e);
      nodeWidth[e.a] = Math.max(nodeWidth[e.a] || 0, w);
      nodeWidth[e.b] = Math.max(nodeWidth[e.b] || 0, w);
    }
    function isRampMid(id) {
      var nd = nodes[id];
      if (nd && nd.class === 'ramp') return true;
      var list = incident[id] || [];
      if (!list.length) return false;
      for (var k = 0; k < list.length; k++) {
        if (list[k].class !== 'ramp') return false;
      }
      return true;
    }
    function needsPatch(id) {
      var list = incident[id] || [];
      if (list.length < 2) return false;
      if (isRampMid(id)) return false;
      if (list.length > 2) return true;
      var e1 = list[0], e2 = list[1];
      if (e1.class !== e2.class) return true;
      var n1 = nodes[e1.a === id ? e1.b : e1.a];
      var n2 = nodes[e2.a === id ? e2.b : e2.a];
      var n0 = nodes[id];
      var d1x = n1.x - n0.x, d1z = n1.z - n0.z;
      var d2x = n2.x - n0.x, d2z = n2.z - n0.z;
      var l1 = Math.sqrt(d1x * d1x + d1z * d1z) || 1;
      var l2 = Math.sqrt(d2x * d2x + d2z * d2z) || 1;
      return (d1x * d2x + d1z * d2z) / (l1 * l2) > -0.999;
    }
    function patchSide(id) { return nodeWidth[id] || ROAD_W.street; }
    /* does an incident edge (other than skip) leave node id toward
       (dx, dz)? a strip end trims only then, else it runs to the node
       center (roads.js side-aware trim) */
    function armTowardSide(id, skip, dx, dz) {
      var list = incident[id] || [];
      var n0 = nodes[id];
      if (!n0) return false;
      for (var k = 0; k < list.length; k++) {
        var e2 = list[k];
        if (e2 === skip) continue;
        var other = nodes[e2.a === id ? e2.b : e2.a];
        if (!other) continue;
        var ddx = other.x - n0.x, ddz = other.z - n0.z;
        var dl = Math.sqrt(ddx * ddx + ddz * ddz) || 1;
        if ((ddx / dl) * dx + (ddz / dl) * dz > 0.5) return true;
      }
      return false;
    }
    /* does a country edge continue past node id toward (dx, dz) with
       no street/arterial edge continuing the same way? then a strip
       runs straight past the node (negative trim, roads.js) */
    function countryContinues(id, skip, dx, dz) {
      var list = incident[id] || [];
      var n0 = nodes[id];
      if (!n0) return false;
      var hasCountry = false;
      for (var k = 0; k < list.length; k++) {
        var e2 = list[k];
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
    var d = { roads: [], patches: [], strips: [], shoulders: [], curbs: [] };
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      if (e.class === 'ramp') continue;
      var a = nodes[e.a], b = nodes[e.b];
      if (!a || !b) continue;
      w = roadWidth(e.class);
      var dx = b.x - a.x, dz = b.z - a.z;
      var len = Math.sqrt(dx * dx + dz * dz);
      if (len < 0.001) continue;
      var ux = dx / len, uz = dz / len, nx = -uz, nz = ux;
      d.roads.push({ ax: a.x, az: a.z, ux: ux, uz: uz, nx: nx, nz: nz,
        len: len, half: w / 2 });
      if (e.class === 'street' || e.class === 'arterial') {
        for (var s = -1; s <= 1; s += 2) {
          var off = (w / 2 + CURB_W / 2) * s;
          var sdx = nx * s, sdz = nz * s;
          var trimA = armTowardSide(e.a, e, sdx, sdz) ? patchSide(e.a) / 2 : 0;
          var trimB = armTowardSide(e.b, e, sdx, sdz) ? patchSide(e.b) / 2 : 0;
          if (trimA === 0 && countryContinues(e.a, e, -ux, -uz)) {
            trimA = -patchSide(e.a) / 2;
          }
          if (trimB === 0 && countryContinues(e.b, e, ux, uz)) {
            trimB = -patchSide(e.b) / 2;
          }
          var stripLen = len - trimA - trimB;
          if (stripLen > 1) {
            d.strips.push({ ax: a.x, az: a.z, ux: ux, uz: uz, nx: nx, nz: nz,
              t0: trimA, t1: trimA + stripLen, off: off, halfW: CURB_W / 2 });
          }
        }
      } else if (e.class === 'country') {
        var trimSA = needsPatch(e.a) ? patchSide(e.a) / 2 : 0;
        var trimSB = needsPatch(e.b) ? patchSide(e.b) / 2 : 0;
        var shLen = len - trimSA - trimSB;
        if (shLen > 1) {
          d.shoulders.push({ ax: a.x, az: a.z, ux: ux, uz: uz, nx: nx, nz: nz,
            t0: trimSA, t1: trimSA + shLen, inner: w / 2, outer: w / 2 + SHOULDER_W });
        }
      }
    }
    for (var id in nodes) {
      if (!needsPatch(id)) continue;
      var n = nodes[id];
      d.patches.push({ x: n.x, z: n.z, half: patchSide(id) / 2 });
    }
    /* round corner curbs: where two street/arterial edges meet at a
       node and both outward-facing strip ends run untrimmed, a raised
       quarter annulus fills the corner (roads.js corner curbs) */
    for (var nid in nodes) {
      var n0 = nodes[nid];
      var nList = [];
      var inc = incident[nid] || [];
      for (var k = 0; k < inc.length; k++) {
        var ek = inc[k];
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
          if (Math.abs(d1x * d2x + d1z * d2z) > 0.999) continue;
          var e1a = nodes[e1.a], e1b = nodes[e1.b];
          var e1dx = e1b.x - e1a.x, e1dz = e1b.z - e1a.z;
          var e1l = Math.sqrt(e1dx * e1dx + e1dz * e1dz) || 1;
          var n1x = -e1dz / e1l, n1z = e1dx / e1l;
          var e2a = nodes[e2.a], e2b = nodes[e2.b];
          var e2dx = e2b.x - e2a.x, e2dz = e2b.z - e2a.z;
          var e2l = Math.sqrt(e2dx * e2dx + e2dz * e2dz) || 1;
          var n2x = -e2dz / e2l, n2z = e2dx / e2l;
          var s1t = (n1x * d2x + n1z * d2z) >= 0 ? 1 : -1;
          var s2t = (n2x * d1x + n2z * d1z) >= 0 ? 1 : -1;
          var f1x = n1x * -s1t, f1z = n1z * -s1t;
          var f2x = n2x * -s2t, f2z = n2z * -s2t;
          if (armTowardSide(nid, e1, f1x, f1z)) continue;
          if (armTowardSide(nid, e2, f2x, f2z)) continue;
          var innerR = Math.max(roadWidth(e1.class), roadWidth(e2.class)) / 2;
          var th1 = Math.atan2(f1z, f1x), th2 = Math.atan2(f2z, f2x);
          var sweep = angDiff(th2 - th1);
          if (Math.abs(sweep) > Math.PI * 0.95 || Math.abs(sweep) < 0.01) continue;
          d.curbs.push({ x: n0.x, z: n0.z, innerR: innerR,
            outerR: innerR + CURB_W, th1: th1, sweep: sweep });
        }
      }
    }
    surf = d;
    return d;
  }

  function surfaceY(x, z) {
    /* the walking height under a point: the raised curb top on a
       sidewalk strip or round corner curb, else the road surface on a
       roadway ribbon, junction patch or gravel shoulder, else the
       ground — so crossings dip to the road and rise at the kerb */
    var d = surfData();
    var i, s;
    for (i = 0; i < d.strips.length; i++) {
      s = d.strips[i];
      var rx = x - s.ax, rz = z - s.az;
      var proj = rx * s.ux + rz * s.uz;
      if (proj < s.t0 || proj > s.t1) continue;
      var perp = rx * s.nx + rz * s.nz;
      if (Math.abs(perp - s.off) <= s.halfW + 1e-9) {
        return RC.roads && RC.roads.sidewalkTop ? RC.roads.sidewalkTop(x, z) : SIDEWALK_Y;
      }
    }
    for (i = 0; i < d.curbs.length; i++) {
      var c = d.curbs[i];
      var cdx = x - c.x, cdz = z - c.z;
      var r = Math.sqrt(cdx * cdx + cdz * cdz);
      if (r < c.innerR - 1e-9 || r > c.outerR + 1e-9) continue;
      var rel = angDiff(Math.atan2(cdz, cdx) - c.th1);
      if (c.sweep >= 0 ? (rel >= -1e-9 && rel <= c.sweep + 1e-9)
                        : (rel <= 1e-9 && rel >= c.sweep - 1e-9)) {
        return SIDEWALK_Y;
      }
    }
    for (i = 0; i < d.roads.length; i++) {
      s = d.roads[i];
      var rrx = x - s.ax, rrz = z - s.az;
      var rproj = rrx * s.ux + rrz * s.uz;
      if (rproj < 0 || rproj > s.len) continue;
      var rperp = rrx * s.nx + rrz * s.nz;
      if (Math.abs(rperp) <= s.half + 1e-9) return ROAD_Y;
    }
    for (i = 0; i < d.patches.length; i++) {
      var pa = d.patches[i];
      if (Math.abs(x - pa.x) <= pa.half + 1e-9 &&
          Math.abs(z - pa.z) <= pa.half + 1e-9) return ROAD_Y;
    }
    for (i = 0; i < d.shoulders.length; i++) {
      s = d.shoulders[i];
      var srx = x - s.ax, srz = z - s.az;
      var sproj = srx * s.ux + srz * s.uz;
      if (sproj < s.t0 || sproj > s.t1) continue;
      var sperp = Math.abs(srx * s.nx + srz * s.nz);
      if (sperp >= s.inner - 1e-9 && sperp <= s.outer + 1e-9) return ROAD_Y;
    }
    return 0;
  }

  function pathSurface(pts) {
    /* sample a polyline every 0.75 m: how much of it crosses open
       ground and how much crosses road surface (genuine crossings) */
    var grass = 0, road = 0;
    for (var i = 0; i + 1 < pts.length; i++) {
      var a = pts[i], b = pts[i + 1];
      var dx = b.x - a.x, dz = b.z - a.z;
      var len = Math.sqrt(dx * dx + dz * dz);
      var n = Math.max(1, Math.ceil(len / 0.75));
      for (var k = 0; k <= n; k++) {
        if (i > 0 && k === 0) continue;
        var t = k / n;
        var y = surfaceY(a.x + dx * t, a.z + dz * t);
        if (y >= SIDEWALK_Y * 0.5) continue;
        if (y >= ROAD_Y * 0.5) road++; else grass++;
      }
    }
    return { grass: grass, road: road };
  }

  function curbPath(node, entry, pick, P, wp0) {
    /* the round-curb corner path: an arc around the node at the curb
       centre radius, joining the two sidewalk lines where that circle
       meets them on the corner side; null when the arc is not sane.
       Returned with P first, so the caller drops it for the walk. */
    var fA = entry.endFoot, fB = pick.startFoot;
    if (!fA || !fB || !entry.dir || !pick.dir) return null;
    var offA = Math.abs(entry.route.offset || 0);
    var offB = Math.abs(pick.route.offset || 0);
    var rC = Math.max(Math.max(roadWidth(entry.route.class),
      roadWidth(pick.route.class)) / 2 + CURB_W / 2, offA, offB);
    function meet(foot, off, dir, target) {
      var dd = Math.sqrt(Math.max(0, rC * rC - off * off));
      var a = { x: foot.x + dir.x * dd, z: foot.z + dir.z * dd };
      var b = { x: foot.x - dir.x * dd, z: foot.z - dir.z * dd };
      return dist2(a.x, a.z, target.x, target.z) <=
        dist2(b.x, b.z, target.x, target.z) ? a : b;
    }
    var X = meet(fA, offA, entry.dir, fB);
    var Y = meet(fB, offB, pick.dir, fA);
    var td = entry.travel || entry.dir;
    if ((X.x - P.x) * td.x + (X.z - P.z) * td.z < -0.5) return null;
    var thX = Math.atan2(X.z - node.z, X.x - node.x);
    var thY = Math.atan2(Y.z - node.z, Y.x - node.x);
    var sw = angDiff(thY - thX);
    if (Math.abs(sw) < 0.01 || Math.abs(sw) > Math.PI * 0.95) return null;
    var pts = [P, X];
    var steps = Math.max(2, Math.ceil(Math.abs(sw) * rC / 0.75));
    for (var k = 1; k < steps; k++) {
      var th = thX + sw * (k / steps);
      pts.push({ x: node.x + Math.cos(th) * rC, z: node.z + Math.sin(th) * rC });
    }
    pts.push(Y);
    pts.push(wp0);
    return pts;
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
       transition (its last point is this route's first waypoint) */
    w.entry = entry;
    w.route = entry.route;
    w.seg = 0;
    w.t = 0;
    w.dir = 1;
    w.transition = null;
    w.exit = null;
    var p = entry.route.waypoints[0];
    w.x = p.x;
    w.z = p.z;
  }

  function lineIntersection(ax, az, dx, dz, bx, bz, ex, ez) {
    /* intersection of line A (point a, direction d) with line B (point
       b, direction e); null when the lines are parallel */
    var den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-6) return null;
    var t = ((bx - ax) * ez - (bz - az) * ex) / den;
    return { x: ax + dx * t, z: az + dz * t };
  }

  function tryContinue(w) {
    /* the walker reached the far end of its route: go on round the
       corner onto a route that starts at that node, through the point
       where the two sidewalk lines meet (the corner itself); straight
       on, the lines are one and the walker simply continues */
    var entry = w.entry;
    var endNode = entry.endNode;
    var nodes = (RC.data && RC.data.graph && RC.data.graph.nodes) || {};
    var node = nodes[endNode];
    var cands = [];
    var list = startsAt[endNode] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].route !== w.route && list[i].route.edgeId !== w.route.edgeId) {
        cands.push(list[i]);
      }
    }
    if (w.wary && cands.length) {
      cands = cands.filter(function (c) { return leadsAway(w, c); });
      if (!cands.length) {
        w.wary.calm = false;
        w.wary.wait = true;
        return;
      }
    }
    if (cands.length && node && entry.endFoot) {
      var pick = cands[Math.floor(hash01(w.id + '|corner|' + endNode + '|' + w.corners) *
        cands.length) % cands.length];
      w.corners++;
      var wp0 = pick.route.waypoints[0];
      var pts = [wp0];
      if (pick.startFoot && pick.dir) {
        var td = entry.travel || entry.dir;
        var C = lineIntersection(w.x, w.z, td.x, td.z,
          pick.startFoot.x, pick.startFoot.z, pick.dir.x, pick.dir.z);
        var lim = 3 * Math.max(entry.route.offset || 7.5, pick.route.offset || 7.5);
        if (C && (C.x - w.x) * td.x + (C.z - w.z) * td.z > -0.5 &&
            dist2(C.x, C.z, node.x, node.z) < lim * lim) {
          /* round the corner through the point where the two sidewalk
             lines meet; where that path would cross open ground (the
             round corners), follow the raised curb curve instead */
          pts = [C, wp0];
          var here = { x: w.x, z: w.z };
          if (pathSurface([here, C, wp0]).grass > 0) {
            var arc = curbPath(node, entry, pick, here, wp0);
            if (arc) {
              var as = pathSurface(arc);
              if (as.grass === 0 && as.road === 0) pts = arc.slice(1);
            }
          }
        }
      }
      startTransition(w, pts, pick);
      return;
    }
    /* no route starts there: the opposite side of the same edge starts
       at this node — cross straight over to it */
    var opp = null;
    var all = routeData();
    for (var j = 0; j < all.length; j++) {
      var e = all[j];
      if (e.route.edgeId === w.route.edgeId && e.route.side !== w.route.side &&
          e.startNode === endNode) { opp = e; break; }
    }
    if (opp) {
      startTransition(w, [opp.route.waypoints[0]], opp);
      return;
    }
    /* nothing continues: walk straight on, out of the player's sight,
       and despawn there */
    var pts2 = w.route.waypoints;
    var a = pts2[pts2.length - 2], b = pts2[pts2.length - 1];
    var dx = b.x - a.x, dz = b.z - a.z;
    var len = Math.sqrt(dx * dx + dz * dz) || 1;
    w.exit = { dx: dx / len, dz: dz / len, until: time + EXIT_SECONDS };
  }

  /* ---- movement --------------------------------------------------- */

  function restBone(w, name, target, k) {
    var bone = w.rig && w.rig[name];
    if (!bone || !w.fall) return;
    var from = w.fall.from[name] || 0;
    bone.rotation.x = from + (target - from) * k;
  }

  function restBoneY(w, name, target, k) {
    var bone = w.rig && w.rig[name];
    if (!bone || !w.fall) return;
    var from = w.fall.fromY && w.fall.fromY[name] || 0;
    bone.rotation.y = from + (target - from) * k;
  }

  function tipBlastFall(w, k) {
    var fall = w.fall;
    var angle = Math.PI / 2 * k;
    var delta = angle - (fall.angle || 0);
    if (!(delta > 0)) return;
    if (!fall.axis) {
      var axis = new THREE.Vector3(0, 1, 0).cross(
        new THREE.Vector3(fall.dx, 0, fall.dz));
      if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
      axis.normalize();
      fall.axis = axis;
    }
    w.root.rotateOnWorldAxis(fall.axis, delta);
    fall.angle = angle;
  }

  /* A body hit by a car keeps the car's speed and slides to a stop. */
  function slideBody(w, dt) {
    var fall = w.fall;
    var step = Math.min(fall.slide * dt, fall.room);
    w.x += (fall.sx === undefined ? fall.dx : fall.sx) * step;
    w.z += (fall.sz === undefined ? fall.dz : fall.sz) * step;
    w.groundY = surfaceY(w.x, w.z);
    w.root.position.x = w.x;
    w.root.position.z = w.z;
    fall.room -= step;
    fall.slide = fall.room > 0 ? Math.max(0, fall.slide - SLIDE_DECEL * dt) : 0;
  }

  /* Free metres ahead of a thrown body, less the body's own length. */
  function throwRoom(w, dx, dz) {
    var world = scene() && scene().getObjectByName('world');
    if (!world) return 30;
    var ray = new THREE.Raycaster(new THREE.Vector3(w.x, w.groundY + 0.8, w.z),
      new THREE.Vector3(dx, 0, dz), 0, 32);
    var hit = ray.intersectObject(world, true)[0];
    return hit ? Math.max(0, hit.distance - 1.9) : 30;
  }

  function fleeState(w) {
    return { entry: w.entry, route: w.route, seg: w.seg, t: w.t,
      dir: w.dir, x: w.x, z: w.z };
  }

  function restoreFleeState(w, s) {
    w.entry = s.entry;
    w.route = s.route;
    w.seg = s.seg;
    w.t = s.t;
    w.dir = s.dir;
    w.x = s.x;
    w.z = s.z;
    w.transition = null;
    w.exit = null;
  }

  /* A full path with both endpoint states, so a flee can reverse anywhere. */
  function startTransition(w, pts, entry) {
    var start = { x: w.x, z: w.z };
    var end = w.route.waypoints[w.seg];
    if (w.t === 0 && end) { start.x = end.x; start.z = end.z; }
    var full = [start];
    for (var i = 0; i < pts.length; i++) {
      var p = full[full.length - 1];
      if (dist2(p.x, p.z, pts[i].x, pts[i].z) > 1e-12) {
        full.push({ x: pts[i].x, z: pts[i].z });
      }
    }
    var from = fleeState(w);
    from.x = start.x;
    from.z = start.z;
    w.transition = { pts: full, seg: 0, t: 0, dir: 1,
      entry: entry, from: from };
  }

  function turnTransitionRound(tr) {
    var ns = tr.t === 0 ? tr.seg : tr.seg + tr.dir;
    var nd = -tr.dir;
    var nt = tr.t === 0 ? 0 : 1 - tr.t;
    if (!tr.pts[ns] || !tr.pts[ns + nd]) return false;
    tr.seg = ns;
    tr.t = nt;
    tr.dir = nd;
    return true;
  }

  function entryFleeState(entry) {
    var p = entry.route.waypoints[0];
    return { entry: entry, route: entry.route, seg: 0, t: 0,
      dir: 1, x: p.x, z: p.z };
  }

  function rayPoints(w, state, dir, pts) {
    var out = [{ x: w.x, z: w.z }];
    var next = state.t === 0 ? state.seg + dir :
      (dir === state.dir ? state.seg + dir : state.seg);
    var guard = 0;
    while (pts[next] && guard++ < pts.length + 2) {
      out.push({ x: pts[next].x, z: pts[next].z });
      next += dir;
    }
    return out;
  }

  function measurePath(pts, x, z, maxLen, extend) {
    var out = [{ x: pts[0].x, z: pts[0].z }];
    var length = 0;
    var min = Math.sqrt(dist2(pts[0].x, pts[0].z, x, z));
    function segment(a, b) {
      var dx = b.x - a.x, dz = b.z - a.z;
      var l2 = dx * dx + dz * dz;
      var t = l2 > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      var d = Math.sqrt(dist2(a.x + dx * t, a.z + dz * t, x, z));
      if (d < min) min = d;
    }
    for (var i = 1; i < pts.length && length < maxLen; i++) {
      var a = pts[i - 1], b = pts[i];
      var dx = b.x - a.x, dz = b.z - a.z;
      var segLen = Math.sqrt(dx * dx + dz * dz);
      if (segLen < 1e-9) continue;
      if (length + segLen >= maxLen) {
        var t = (maxLen - length) / segLen;
        var end = { x: a.x + dx * t, z: a.z + dz * t };
        segment(a, end);
        out.push(end);
        length = maxLen;
        break;
      }
      segment(a, b);
      out.push({ x: b.x, z: b.z });
      length += segLen;
    }
    var last = out[out.length - 1];
    if (extend && length < maxLen && out.length > 1) {
      var prev = out[out.length - 2];
      var dx2 = last.x - prev.x, dz2 = last.z - prev.z;
      var len2 = Math.sqrt(dx2 * dx2 + dz2 * dz2) || 1;
      var extra = { x: last.x + dx2 / len2 * (maxLen - length),
        z: last.z + dz2 / len2 * (maxLen - length) };
      segment(last, extra);
      out.push(extra);
      length = maxLen;
      last = extra;
    }
    return { min: min, endD: Math.sqrt(dist2(last.x, last.z, x, z)),
      length: length };
  }

  function endpointDirection(pts, dir) {
    var a = dir > 0 ? pts[pts.length - 2] : pts[1];
    var b = dir > 0 ? pts[pts.length - 1] : pts[0];
    var dx = b.x - a.x, dz = b.z - a.z;
    var len = Math.sqrt(dx * dx + dz * dz) || 1;
    return { x: dx / len, z: dz / len };
  }

  function routeRay(w, dir, maxLen) {
    var pts = w.route.waypoints;
    var ray = rayPoints(w, w, dir, pts);
    if (ray.length === 1) {
      var d = endpointDirection(pts, dir);
      ray.push({ x: w.x + d.x * maxLen, z: w.z + d.z * maxLen });
    }
    return ray;
  }

  function scoreRoute(w, dir, maxLen) {
    var score = measurePath(routeRay(w, dir, maxLen), w.fleeX, w.fleeZ,
      maxLen, true);
    score.dir = dir;
    return score;
  }

  function scoreBetter(a, b) {
    if (Math.abs(a.min - b.min) > 1e-9) return a.min > b.min;
    return a.endD > b.endD + 1e-9;
  }

  function scoreTransition(w, dir) {
    var tr = w.transition;
    var base = measurePath(rayPoints(w, tr, dir, tr.pts),
      w.fleeX, w.fleeZ, RUN_SPEED * FLEE_SECONDS, false);
    if (base.length >= RUN_SPEED * FLEE_SECONDS - 1e-9) {
      base.dir = dir;
      return base;
    }
    var end = dir > 0 ? entryFleeState(tr.entry) : fleeState(tr.from);
    end.fleeX = w.fleeX;
    end.fleeZ = w.fleeZ;
    var left = RUN_SPEED * FLEE_SECONDS - base.length;
    var f = scoreRoute(end, 1, left), b = scoreRoute(end, -1, left);
    var best = scoreBetter(f, b) ? f : b;
    return { min: Math.min(base.min, best.min), endD: best.endD,
      length: RUN_SPEED * FLEE_SECONDS, dir: dir };
  }

  function chooseDirection(f, b, current) {
    if (scoreBetter(f, b)) return 1;
    if (scoreBetter(b, f)) return -1;
    return current;
  }

  function setExitDirection(w, dx, dz) {
    var len = Math.sqrt(dx * dx + dz * dz) || 1;
    w.exit = { dx: dx / len, dz: dz / len, until: time + EXIT_SECONDS };
  }

  function setRouteDirection(w, dir) {
    if (w.dir === dir) return;
    if (turnRound(w) && w.dir === dir) return;
    var ray = routeRay(w, dir, RUN_SPEED * FLEE_SECONDS);
    if (ray.length > 1) setExitDirection(w, ray[1].x - w.x, ray[1].z - w.z);
  }

  function setTransitionDirection(w, dir) {
    var tr = w.transition;
    if (!tr || tr.dir === dir) return;
    if (turnTransitionRound(tr)) return;
    if (dir < 0) {
      restoreFleeState(w, tr.from);
    } else {
      switchToEntry(w, tr.entry);
    }
    chooseFleeDirection(w);
  }

  function fleeStraightAway(w) {
    var dx = w.x - w.fleeX, dz = w.z - w.fleeZ;
    if (dx * dx + dz * dz < 1e-12) { dx = 1; dz = 0; }
    /* Both sidewalk paths come too close: run directly away and leave
       the route rather than following either one towards the danger. */
    w.transition = null;
    setExitDirection(w, dx, dz);
  }

  function chooseFleeDirection(w) {
    if (w.transition) {
      var tf = scoreTransition(w, 1), tb = scoreTransition(w, -1);
      var dir = chooseDirection(tf, tb, w.transition.dir);
      var best = dir > 0 ? tf : tb;
      var currentD = Math.sqrt(dist2(w.x, w.z, w.fleeX, w.fleeZ));
      if (best.min < currentD - 1.5) { fleeStraightAway(w); return; }
      setTransitionDirection(w, dir);
      return;
    }
    if (w.exit) {
      var maxLen = RUN_SPEED * FLEE_SECONDS;
      var ef = measurePath([{ x: w.x, z: w.z },
        { x: w.x + w.exit.dx * maxLen, z: w.z + w.exit.dz * maxLen }],
        w.fleeX, w.fleeZ, maxLen, false);
      var eb = measurePath([{ x: w.x, z: w.z },
        { x: w.x - w.exit.dx * maxLen, z: w.z - w.exit.dz * maxLen }],
        w.fleeX, w.fleeZ, maxLen, false);
      ef.dir = 1; eb.dir = -1;
      if (chooseDirection(ef, eb, 1) < 0) {
        w.exit.dx = -w.exit.dx;
        w.exit.dz = -w.exit.dz;
        w.exit.until = time + EXIT_SECONDS;
      }
      return;
    }
    var f = scoreRoute(w, 1, RUN_SPEED * FLEE_SECONDS);
    var b = scoreRoute(w, -1, RUN_SPEED * FLEE_SECONDS);
    setRouteDirection(w, chooseDirection(f, b, w.dir));
  }

  /* The way w would take over this entry keeps clear of the danger. */
  function leadsAway(w, entry) {
    var pts = [{ x: w.x, z: w.z }].concat(entry.route.waypoints);
    var d = Math.sqrt(dist2(w.x, w.z, w.fleeX, w.fleeZ));
    if (measurePath(pts, w.fleeX, w.fleeZ, d + WARY_CLEAR, false).min <
        Math.min(d - 1, WARY_PASS)) return false;
    return w.wary.calm ||
      measurePath(pts, w.fleeX, w.fleeZ, RUN_SPEED * FLEE_SECONDS, false).endD > d;
  }

  /* Where the player stands now: he may follow, or get into a car. */
  function dangerPos() {
    var player = RC.player && RC.player.state;
    return player && player.mode === 'foot' && player.pos ? player.pos : playerPos();
  }

  /* Once a moment: walk on as usual, away along the path, or wait. */
  function updateWary(w, running) {
    var wary = w.wary, p = dangerPos();
    if (!p || (RC.player && RC.player.down)) { w.wary = null; return; }
    if (running) wary.calm = false;
    if (time < wary.next) return;
    wary.next = time + 0.4;
    w.fleeX = p.x;
    w.fleeZ = p.z;
    var d = Math.sqrt(dist2(w.x, w.z, p.x, p.z));
    if (wary.calm) {
      if (RC.player && RC.player.state && RC.player.state.mode === 'driving') {
        w.wary = null;
        return;
      }
      if (w.exit || w.transition ||
          scoreRoute(w, 1, d + WARY_CLEAR).min > WARY_PASS - 2) return;
      wary.calm = wary.chosen = false;   /* he stands in the way again */
      wary.since = time;
    }
    if (w.exit) {
      wary.wait = false;
      chooseFleeDirection(w);
      return;
    }
    if (w.transition) {
      /* never stands still on a crossing */
      wary.wait = false;
      setTransitionDirection(w, chooseDirection(scoreTransition(w, 1),
        scoreTransition(w, -1), w.transition.dir));
      return;
    }
    if (!running && d > WARY_CLEAR && scoreRoute(w, 1, d + WARY_CLEAR).min > WARY_PASS) {
      wary.calm = true;
      wary.wait = false;
      w.easeUntil = time + 0.7;   /* turns round without a jerk */
      return;
    }
    var reach = RUN_SPEED * FLEE_SECONDS;
    var f = scoreRoute(w, 1, reach), b = scoreRoute(w, -1, reach);
    /* a clear better way only, so he does not turn to and fro */
    var dir = chooseDirection(f, b, w.dir);
    if (wary.chosen && dir !== w.dir && Math.abs(f.min - b.min) < 0.3) dir = w.dir;
    wary.chosen = true;
    var best = dir > 0 ? f : b;
    wary.wait = best.min < Math.min(d - 1, WARY_PASS);
    if (!wary.wait && w.dir !== dir) turnRound(w);
    if (!wary.wait && dir < 0 && w.seg === 0 && w.t === 0) turnOff(w);
  }

  /* Back at the start of his path: on along another one that leads away. */
  function turnOff(w) {
    var pick = null, near = Infinity;
    (startsAt[w.entry.startNode] || []).forEach(function (c) {
      var p = c.route.waypoints[0], d = dist2(p.x, p.z, w.x, w.z);
      if (c.route.edgeId === w.route.edgeId || d >= near || !leadsAway(w, c)) return;
      near = d;
      pick = c;
    });
    if (pick) startTransition(w, [pick.route.waypoints[0]], pick);
    else w.wary.wait = true;
  }

  /* Aimed shots use the screen centre. Only probe while aiming, and
     limit expensive skin and cover raycasts independently of frame rate. */
  var aimRay, nextSight = 0;
  function watchAim(weapons) {
    var player = RC.player && RC.player.state, cam = camera();
    if (!weapons || !weapons.state || !weapons.state.aiming || !cam ||
        !player || player.mode !== 'foot' || RC.player.down || time < nextSight) return;
    nextSight = time + 0.12;
    if (!aimRay) aimRay = new THREE.Raycaster();
    aimRay.setFromCamera({ x: 0, y: 0 }, cam);
    var eye = player.pos, dir = aimRay.ray.direction;
    var target = null, hit = null;
    for (var i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      if (!w.root.visible || dist2(w.x, w.z, eye.x, eye.z) > 25 * 25) continue;
      var first = aimRay.intersectObject(w.root, true)[0];
      if (first && (!hit || first.distance < hit.distance)) {
        hit = first;
        target = w;
      }
    }
    if (!target || target.down || target.bailout || target.officer) return;
    var dx = eye.x - target.x, dz = eye.z - target.z;
    var yaw = target.root.rotation.y;
    if (dx * dir.x + dz * dir.z >= 0) return;
    if (!target.threat && !target.escapingAim &&
        (target.fleeUntil > time || dx * Math.sin(yaw) + dz * Math.cos(yaw) > 0)) return;
    /* The shoulder camera can look past cover that hides the gunman.
       Check the actual shot line and the walker's sight back to him. */
    var head = new THREE.Vector3(target.x, target.groundY + 1.55, target.z);
    if (weapons.policeCover(aimRay.ray.origin, hit.point, target.root) ||
        weapons.policeCover(eye.clone().setY(eye.y + 1.5), head, target.root)) return;
    if (target.escapingAim) {
      target.fleeUntil = Math.max(target.fleeUntil, time + 0.5);
      return;
    }
    if (!target.threat) {
      target.threat = { start: time, strength: 0,
        run: !target.rig || hash01(target.id + '|run') < 0.45 };
    }
    target.wary = { since: 0, next: 0, wait: false, chosen: false, calm: false };
    target.threat.until = time + 0.45;
    target.threat.x = eye.x;
    target.threat.z = eye.z;
  }

  function clearThreat(w) {
    if (w.rig) {
      w.rig.armL.rotation.z = w.rig.armR.rotation.z = 0;
      w.rig.elbowL.rotation.x = w.rig.elbowR.rotation.x = 0;
    }
    w.threat = null;
  }

  function easeYaw(w, from, to, k) {
    var yaw = to - from;
    w.root.rotation.y = from + Math.atan2(Math.sin(yaw), Math.cos(yaw)) * Math.min(1, k);
  }

  function faceDanger(w, x, z, k) {
    easeYaw(w, w.root.rotation.y, Math.atan2(w.x - x, w.z - z), k);
  }

  /* Startle once. A shot takes priority even during the initial flinch. */
  function reactToAim(w, dt) {
    var a = w.threat, rig = w.rig;
    var age = time - a.start;
    var holding = time < a.until;
    a.strength = Math.max(0, Math.min(1, a.strength + (holding ? 3 : -2.5) * dt));
    var strength = a.strength;
    if (w.fleeUntil > time || !strength || (a.run && age >= 0.32)) {
      clearThreat(w);
      if (a.run && age >= 0.32 && w.fleeUntil <= time) {
        w.escapingAim = true;
        w.fleeX = a.x;
        w.fleeZ = a.z;
        chooseFleeDirection(w);
        w.fleeUntil = time + FLEE_SECONDS;
      }
      return false;
    }
    faceDanger(w, a.x, a.z, dt * 10);
    w.root.rotation.x = 0.16 * Math.sin(Math.PI * Math.min(1, age / 0.32));
    if (rig) {
      rig.legL.rotation.x *= 1 - strength;
      rig.legR.rotation.x *= 1 - strength;
      rig.armL.rotation.x = rig.armR.rotation.x = (a.run ? 0.65 : 1.28) * strength;
      rig.armL.rotation.z = -0.48 * strength;
      rig.armR.rotation.z = 0.48 * strength;
      rig.elbowL.rotation.x = rig.elbowR.rotation.x = 1.48 * strength;
    }
    return true;
  }

  function standStill(w, dt) {
    var k = Math.max(0, 1 - dt * 8);
    w.lean *= k;
    w.root.rotation.x = -w.lean;
    w.root.position.set(w.x,
      w.root.position.y + (w.groundY - w.root.position.y) * (1 - k), w.z);
    if (w.rig) {
      ['legL', 'legR', 'armL', 'armR'].forEach(function (name) {
        w.rig[name].rotation.x *= k;
      });
    }
    w.age += dt;
  }

  function stepWalker(w, dt) {
    if (w.down) {
      /* Weapon hits tip the root in their own module; blast and car
         falls tip it here (fall.tipRoot) while the limbs ease into the
         measured resting pose. */
      var k = Math.min(1, (time - w.downAt) / FALL_SECONDS);
      var liftK = Math.sin(k * Math.PI / 2);
      if (w.fall) {
        if (w.fall.tipRoot) tipBlastFall(w, k);
        if (w.fall.slide) slideBody(w, dt);
        var pose = w.fall.pose;
        restBone(w, 'spine', pose.spine, k);
        restBone(w, 'legL', pose.legs, k);
        restBone(w, 'legR', pose.legs, k);
        restBone(w, 'armL', pose.arms, k);
        restBone(w, 'armR', pose.arms, k);
        if (pose.folderRX !== undefined) {
          /* the folder turns flat through its own bone; the arm keeps
             the plain hinge so the body is not torn open */
          restBone(w, 'folder', pose.folderRX, k);
          restBoneY(w, 'folder', pose.folderRY || 0, k);
        }
        w.root.position.y = w.groundY + liftK * pose.lift +
          (w.fall.hop || 0) * 4 * k * (1 - k);
      } else {
        w.root.position.y = w.groundY + liftK * FALL_LIFT;
      }
      return;
    }
    if (w.bailout) {
      var bail = w.bailout;
      if (!bail.arrived) {
        var bTarget = bail.points[bail.index];
        var bx = bTarget.x - w.x, bz = bTarget.z - w.z;
        var bd = Math.sqrt(bx * bx + bz * bz);
        var bStep = Math.min(RUN_SPEED * dt, bd);
        if (bd > 0.0001) {
          w.x += bx / bd * bStep;
          w.z += bz / bd * bStep;
          faceToward(w, bx, bz);
        }
        if (bStep >= bd - 0.0001) {
          w.x = bTarget.x; w.z = bTarget.z;
          bail.index++;
          if (bail.index >= bail.points.length) bail.arrived = true;
        } else {
          w.phase += RUN_SPEED * dt * BOB_RATE;
        }
      } else {
        bail.stop = Math.min(1, bail.stop + dt * 5);
      }
      var settle = bail.arrived ? 1 - bail.stop : 1;
      w.groundY = surfaceY(w.x, w.z);
      w.root.position.set(w.x,
        w.groundY + Math.abs(Math.sin(w.phase)) * BOB_HEIGHT * settle, w.z);
      if (w.rig) {
        var bSwing = Math.sin(w.phase) *
          Math.min(0.55, w.rig.maxSwing || 0.55) * settle;
        w.rig.legL.rotation.x = bSwing;
        w.rig.legR.rotation.x = -bSwing;
        w.rig.armL.rotation.x = -bSwing * 0.7;
        w.rig.armR.rotation.x = bSwing * 0.7;
      }
      w.age += dt;
      return;
    }
    if (w.escapingAim && time >= w.fleeUntil) w.escapingAim = false;
    if (w.threat && reactToAim(w, dt)) return;
    var running = time < w.fleeUntil;
    var yawBefore = w.root.rotation.y;
    if (w.wary) {
      if (!w.wary.since && !running) w.wary.since = time;
      updateWary(w, running);
    }
    var wary = w.wary && !w.wary.calm ? w.wary : null;
    if (wary && wary.wait) {
      faceDanger(w, w.fleeX, w.fleeZ, dt * 5);
      standStill(w, dt);
      return;
    }
    /* away from a danger, against the lane if need be */
    var fleeing = running || !!wary;
    var speed = running ? RUN_SPEED : !wary ? WALK_SPEED :
      WARY_SPEED * Math.min(1, (time - wary.since) / 0.6);
    var leanTarget = running ? FLEE_LEAN : 0;
    w.lean += (leanTarget - w.lean) * Math.min(1, dt * 8);
    w.root.rotation.x = -w.lean;

    if (!fleeing && w.dir === -1 && !w.transition && !w.exit) {
      turnRound(w); /* the flee is over: back with the lane */
    }
    if (!fleeing && w.transition && w.transition.dir === -1) {
      turnTransitionRound(w.transition);
    }

    if (w.transition) {
      /* Follow the whole corner path in either direction. Its endpoints
         restore the route state, so a flee reversal never jumps. */
      var tr = w.transition;
      var rem = speed * dt;
      var tguard = 0;
      while (tguard++ < 64) {
        var tpts = tr.pts;
        var ta = tpts[tr.seg], tb = tpts[tr.seg + tr.dir];
        if (!ta || !tb) {
          if (tr.dir < 0) {
            if (fleeing) {
              restoreFleeState(w, tr.from);
              if (wary) wary.next = 0;
              else chooseFleeDirection(w);
            } else {
              tr.seg = 0;
              tr.t = 0;
              tr.dir = 1;
              w.x = tpts[0].x;
              w.z = tpts[0].z;
            }
          } else {
            switchToEntry(w, tr.entry);
            if (running && !wary) chooseFleeDirection(w);
          }
          break;
        }
        if (!(rem > 0)) break;
        var tdx = tb.x - ta.x, tdz = tb.z - ta.z;
        var td = Math.sqrt(tdx * tdx + tdz * tdz);
        if (td < 1e-6) { tr.seg += tr.dir; tr.t = 0; continue; }
        var left = td * (1 - tr.t);
        faceToward(w, tb.x - w.x, tb.z - w.z);
        if (rem < left) {
          w.x += tdx / td * rem;
          w.z += tdz / td * rem;
          tr.t += rem / td;
          rem = 0;
        } else {
          w.x = tb.x;
          w.z = tb.z;
          rem -= left;
          tr.seg += tr.dir;
          tr.t = 0;
        }
      }
    } else if (w.exit) {
      /* nothing continues past this end: walk straight on, out of
         the player's sight, and despawn there */
      w.x += w.exit.dx * speed * dt;
      w.z += w.exit.dz * speed * dt;
      faceToward(w, w.exit.dx, w.exit.dz);
      if (!inView(w.x, 1, w.z) || time > w.exit.until) w.dead = true;
    } else {
      var pts = w.route.waypoints;
      var remaining = speed * dt;
      var guard = 0;
      while (remaining > 0 && guard++ < 64) {
        var a = pts[w.seg];
        var b = pts[w.seg + w.dir];
        if (!a || !b) {
          /* on an end waypoint: turn round on the spot (continuous at
             t = 0); this only happens to fleeing walkers */
          if (w.t === 0) {
            if (wary) {   /* a corner that leads away, or wait */
              if (w.seg === 0) turnOff(w); else tryContinue(w);
              break;
            }
            if (running) { chooseFleeDirection(w); remaining = 0; break; }
            w.dir = -w.dir; continue;
          }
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
            if (running && !wary) { w.dir = -1; chooseFleeDirection(w); }
            else if (!wary) w.dir = 1;
            remaining = 0;
          } else if (w.seg >= pts.length - 1) {
            w.seg = pts.length - 1;
            if (running && !wary) { w.dir = 1; chooseFleeDirection(w); }
            else {
              remaining = 0;
              tryContinue(w);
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
    }
    if (wary || time < w.easeUntil) easeYaw(w, yawBefore, w.root.rotation.y, dt * 6);
    if (wary && wary.wait) { standStill(w, dt); return; }

    /* the walk bob rides on the surface under the walker — raised
       curb, road surface or ground — so crossings dip to the road
       between the kerbs and rise again, and nobody floats */
    w.groundY = surfaceY(w.x, w.z);
    w.phase += speed * dt * BOB_RATE;
    w.root.position.set(w.x, w.groundY + Math.abs(Math.sin(w.phase)) * BOB_HEIGHT, w.z);
    /* limb swing on the walk rig, scaled by speed like the on-foot
       player figure: legs opposite, arms counter-swinging, all on the
       same phase as the bob so the gait stays in step */
    if (w.rig) {
      var gait = Math.min(1, speed / RUN_SPEED);
      var amp = Math.min(0.55 * gait, w.rig.maxSwing || 0.55);
      var swing = Math.sin(w.phase) * amp;
      w.rig.legL.rotation.x = swing;
      w.rig.legR.rotation.x = -swing;
      w.rig.armL.rotation.x = -swing * 0.7;
      w.rig.armR.rotation.x = swing * 0.7;
    }
    w.age += dt;
  }

  function fleeWave(x, z, again) {
    var until = time + FLEE_SECONDS;
    for (var i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      if (w.down) continue;
      if (dist2(w.x, w.z, x, z) <= FLEE_RADIUS * FLEE_RADIUS) {
        /* Victim alerts turn an active flee only for a nearer, separate
           danger. The blast or shot itself passes again=true and always
           re-scores, even when it is farther than the previous danger. */
        var nearer = dist2(w.fleeX, w.fleeZ, x, z) > 64 &&
          dist2(w.x, w.z, x, z) < dist2(w.x, w.z, w.fleeX, w.fleeZ);
        if ((w.fleeUntil <= time || again || nearer) && !w.bailout) {
          /* Score both complete paths, not one waypoint: corners,
             crossings and walk-offs must flee away too. */
          w.fleeX = x;
          w.fleeZ = z;
          chooseFleeDirection(w);
        }
        w.fleeUntil = until;
      }
    }
  }

  function blast(x, z, radius) {
    if (!(radius > 0)) return;
    var r2 = radius * radius;
    for (var i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      if (w.dead || w.down) continue;
      var dx = w.x - x, dz = w.z - z;
      var d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      var len = Math.sqrt(d2) || 1;
      w.root.userData.shotDown = true;
      w.root.userData.onShot({ x: dx / len, z: dz / len });
      if (w.fall) {
        w.fall.tipRoot = true;   /* this module tips the root (below) */
        w.fall.angle = 0;
      }
    }
    /* Re-score the actual blast after its victim alerts. */
    fleeWave(x, z, true);
  }

  /* ---- spawning and despawning ------------------------------------ */

  function removeWalker(i) {
    var w = walkers[i];
    if (w.root.parent) w.root.parent.remove(w.root);
    /* rigWalker binds a fresh THREE.Skeleton per walker; the renderer
       keeps its bone texture in GPU memory until the skeleton's own
       dispose event, so without this every removed walker leaked one
       texture (32 per new game, growing without bound over restarts) */
    var skeletons = [];
    w.root.traverse(function (o) {
      if (o.isMesh) {
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
        if (o.material && o.material.dispose) o.material.dispose();
      }
      if (o.isSkinnedMesh && o.skeleton && o.skeleton.dispose &&
          skeletons.indexOf(o.skeleton) === -1) {
        skeletons.push(o.skeleton);
      }
    });
    for (var s = 0; s < skeletons.length; s++) skeletons[s].dispose();
    delete occupied[w.id];
    walkers.splice(i, 1);
  }

  function trySpawn(sc, px, pz) {
    var list = routeData();
    if (!list.length) return false;
    var cst = RC.car && RC.car.state;
    var fx = cst && typeof cst.heading === 'number' ? -Math.sin(cst.heading) : 0;
    var fz = cst && typeof cst.heading === 'number' ? -Math.cos(cst.heading) : -1;
    /* Three passes, best first: slots in the picture far ahead (they
       become the people seen ahead while driving), then slots ahead
       out of sight (round the next corner), then any eligible slot. */
    for (var pass = 0; pass < 3; pass++) {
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
          var vis = inView(wp.x, 1, wp.z);
          if (pass === 0 && !vis) continue;
          if (pass === 1 && (vis || (wp.x - px) * fx + (wp.z - pz) * fz <= 0)) continue;
          /* Out of the picture, start beside or behind at 55-110 m as
             before. In the picture, start only far ahead (140-200 m),
             where a person is a few pixels high, so the streets ahead
             fill while driving and nobody pops up close by. */
          if (vis) {
            if (d2 < FAR_SPAWN_MIN * FAR_SPAWN_MIN ||
                d2 > FAR_SPAWN_MAX * FAR_SPAWN_MAX) continue;
          } else if (d2 < SPAWN_MIN * SPAWN_MIN || d2 > SPAWN_MAX * SPAWN_MAX) {
            continue;
          }
          var w = buildWalker(slotId, entry, s, wp.x, wp.z);
          if (!w) return false;
          walkers.push(w);
          occupied[slotId] = true;
          if (sc) sc.add(w.root);
          return true;
        }
      }
    }
    return false;
  }

  /* A single soft contact pass for the whole crowd. Use the walking
     surface, not the bobbing figure origin, even when shadows are off. */
  var contacts = null;
  var contactMatrix = null;
  var contactScale = null;

  function updateContacts(sc) {
    if (typeof document === 'undefined') return;
    if (!contacts && walkers.length) {
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      var ctx = canvas.getContext('2d');
      var shade = ctx.createRadialGradient(32, 32, 3, 32, 32, 32);
      shade.addColorStop(0, 'rgba(0,0,0,0.64)');
      shade.addColorStop(0.5, 'rgba(0,0,0,0.22)');
      shade.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, 64, 64);
      var plane = new THREE.PlaneGeometry(0.54, 0.82);
      plane.rotateX(-Math.PI / 2);
      var material = new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
      });
      contacts = new THREE.InstancedMesh(plane, material, MAX_WALKERS * 2);
      contacts.name = 'pedestrian-contacts';
      contacts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      contacts.frustumCulled = false; /* walkers move outside the initial bounds */
      contacts.raycast = function () {}; /* never block the camera or a shot */
      contacts.renderOrder = 1;
      contactMatrix = new THREE.Matrix4();
      sc.add(contacts);
    }
    if (!contacts) return;
    contacts.count = walkers.length * 2;
    for (var i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      if (w.down && w.fall) {
        /* A fallen body needs its contact under the torso and legs,
           not at the shoes. */
        var fall = w.fall;
        var downYaw = Math.atan2(-fall.dx, -fall.dz);
        contactMatrix.makeRotationY(downYaw);
        if (!contactScale) contactScale = new THREE.Vector3(1.25, 1, 1.5);
        contactMatrix.scale(contactScale);
        for (var j = 0; j < 2; j++) {
          var along = w.root.userData.size.height * (j ? 0.78 : 0.38);
          contactMatrix.setPosition(w.x + fall.dx * along, w.groundY + 0.015,
            w.z + fall.dz * along);
          contacts.setMatrixAt(i * 2 + j, contactMatrix);
        }
        continue;
      }
      /* Project both shoes onto the ground. The legs swing about
         the hips at 47% of the figure height, facing local -Z. */
      var yaw = w.root.rotation.y;
      var c = Math.cos(yaw), s = Math.sin(yaw);
      contactMatrix.makeRotationY(yaw);
      for (var j = 0; j < 2; j++) {
        var leg = w.rig && (j ? w.rig.legR : w.rig.legL);
        var x = leg ? leg.position.x : (j ? 0.1 : -0.1);
        var z = -0.05;
        if (leg && !w.down) z -= Math.sin(leg.rotation.x) * w.root.userData.size.height * 0.47;
        contactMatrix.setPosition(w.x + c * x + s * z, w.groundY + 0.015, w.z - s * x + c * z);
        contacts.setMatrixAt(i * 2 + j, contactMatrix);
      }
    }
    contacts.instanceMatrix.needsUpdate = true;
  }

  /* A burning car's driver leaves from the left door and clears the
   * blast area before standing still. The walker list owns his contacts,
   * blast response and round-reset disposal like every other person. */
  function bailOut(x, z, heading, officer) {
    var sc = scene();
    if (!sc) return null;
    if (walkers.length >= MAX_WALKERS) {
      var drop = -1, dropD = -1;
      for (var i = 0; i < walkers.length; i++) {
        if (walkers[i].bailout) continue;
        var d2 = dist2(walkers[i].x, walkers[i].z, x, z);
        if (d2 > dropD) { drop = i; dropD = d2; }
      }
      if (drop < 0) return null;
      removeWalker(drop);
    }
    var dx = -Math.cos(heading), dz = Math.sin(heading);
    var fx = -Math.sin(heading), fz = -Math.cos(heading);
    var sx = x + dx * 1.3, sz = z + dz * 1.3;
    var mx = x - fx * 3 + dx * 1.3, mz = z - fz * 3 + dz * 1.3;
    var rx = fx, rz = fz, lx = dx, lz = dz, baseX = x, baseZ = z, cls = 'street';
    var nr = RC.world && typeof RC.world.nearestRoad === 'function' ?
      RC.world.nearestRoad({ x: x, z: z }) : null;
    if (nr && nr.point && nr.tangent) {
      baseX = nr.point.x; baseZ = nr.point.z;
      cls = nr['class'] || cls;
      rx = nr.tangent.x; rz = nr.tangent.z;
      if (rx * fx + rz * fz < 0) { rx = -rx; rz = -rz; }
      lx = rz; lz = -rx;
    }
    var half = roadWidth(cls) / 2;
    var offset = (cls === 'street' || cls === 'arterial') ? half + CURB_W / 2 :
      cls === 'country' ? half + SHOULDER_W / 2 : Math.max(0.5, half - 0.5);
    var carLat = (x - baseX) * lx + (z - baseZ) * lz;
    var side = carLat >= 0 ? 1 : -1;
    var delta = side * offset - carLat;
    var back = Math.max(3, Math.sqrt(Math.max(0, 8.7 * 8.7 - delta * delta)));
    var tx = x, tz = z;
    for (var attempt = 0; attempt < 10; attempt++) {
      tx = baseX + lx * side * offset - rx * back;
      tz = baseZ + lz * side * offset - rz * back;
      if ((cls !== 'street' && cls !== 'arterial') || surfaceY(tx, tz) === SIDEWALK_Y) break;
      back += 1;
    }
    var route = { class: cls, waypoints: [
      { x: sx, z: sz }, { x: mx, z: mz }, { x: tx, z: tz }
    ] };
    var id = 'bailout-' + (++bailoutSerial);
    var w = buildWalker(id, { route: route }, 0, sx, sz,
      officer ? 'officer' : 'civilian');
    if (!w) return null;
    w.bailout = { points: route.waypoints.slice(1), index: 0,
      arrived: false, stop: 0 };
    walkers.push(w);
    occupied[id] = true;
    sc.add(w.root);
    return w;
  }

  /* ---- the player's car vs walkers -------------------------------- */

  var CAR_HIT_MIN_SPEED = 0.5;  /* m/s; a parked car never hits anyone */
  var WALKER_RADIUS = 0.35;     /* m, the body a car can clip */
  var SLIDE_DECEL = 9;          /* m/s2, a body on the road */
  var BLOOD_MARK_SECONDS = 1.2; /* s the mark lingers at the wound */

  /* Half extents of whatever the player drives plus the walker radius.
     The own car's root carries no size, so it takes the sedan's. */
  function carHalfSize() {
    var car = RC.player && RC.player.state && RC.player.state.car;
    var size = car && car.mesh && car.mesh.userData.size;
    return {
      across: (size ? size.x : 1.8) / 2 + WALKER_RADIUS,
      along: (size ? size.z : 4.5) / 2 + WALKER_RADIUS
    };
  }

  function trafficHalfSize(v) {
    var size = v.mesh.userData && v.mesh.userData.size;
    return {
      across: (size ? size.x : 1.8) / 2 + WALKER_RADIUS,
      along: (size ? size.z : 4.4) / 2 + WALKER_RADIUS
    };
  }

  /* A blood-splat mark from the shared module, kept in the victim's
     local space so it tips over with the body instead of hanging in
     the air — the same convention the weapons module uses. */
  function bloodMark(w, y) {
    if (!RC.bloodSplat || typeof RC.bloodSplat.create !== 'function') return;
    var sc = scene();
    if (!sc) return;
    var sprite = RC.bloodSplat.create();
    sprite.position.set(w.x, y, w.z);
    sprite.scale.setScalar(0.34);
    sc.add(sprite);
    w.root.updateMatrixWorld();
    if (!bloodScratch) bloodScratch = new THREE.Vector3();
    var local = w.root.worldToLocal(bloodScratch.set(w.x, y, w.z)).clone();
    carBlood.push({ sprite: sprite, root: w.root, local: local,
      until: time + BLOOD_MARK_SECONDS });
  }

  /* Once per frame: does the player's car overlap a standing walker?
     The body yields, so the car is not pushed out — car.js feels the
     impact instead — but the walker goes down along the car's travel
     direction, exactly like a shot, and bystanders flee. */
  function carHits() {
    var cst = RC.car && RC.car.state;
    if (!cst || typeof cst.heading !== 'number' || !cst.pos) return;
    var speed = cst.speed || 0;
    if (Math.abs(speed) < CAR_HIT_MIN_SPEED) return;
    var half = carHalfSize();
    var sinH = Math.sin(cst.heading), cosH = Math.cos(cst.heading);
    /* heading convention: forward = (-sinH, -cosH), right = (cosH, -sinH) */
    var sign = speed < 0 ? -1 : 1;
    var dirX = -sinH * sign, dirZ = -cosH * sign;
    for (var i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      if (w.dead || w.down) continue;
      var dx = w.x - cst.pos.x, dz = w.z - cst.pos.z;
      var along = dx * -sinH + dz * -cosH;
      var across = dx * cosH + dz * -sinH;
      if (Math.abs(along) > half.along || Math.abs(across) > half.across) continue;
      w.root.userData.shotDown = true;
      /* Thrown ahead by the front, aside by a flank or a corner. */
      var deep = half.along - along * sign;
      var flank = deep > 0.8 + Math.abs(speed) * 0.06;
      if (!flank) {   /* a fast car is already inside the body: meet it at the front */
        w.x += dirX * deep;
        w.z += dirZ * deep;
        w.root.position.x = w.x;
        w.root.position.z = w.z;
      }
      var push = across / half.across * (flank ? 2 : 0.5);
      var hitX = dirX * (flank ? 0.4 : 1) + cosH * push;
      var hitZ = dirZ * (flank ? 0.4 : 1) - sinH * push;
      w.root.userData.onShot({ x: hitX, z: hitZ });
      if (w.fall) {
        /* the root tipping is driven here in stepWalker, as for blasts —
           the weapons module only tips the roots of its own shot falls */
        w.fall.tipRoot = true;
        w.fall.angle = 0;
        var pace = Math.abs(cst.speed);
        w.fall.slide = flank ? 2.5 : Math.min(22, Math.max(3.5, pace * 1.05));
        w.fall.hop = flank ? 0 : Math.min(0.5, pace * 0.03);
        w.fall.room = throwRoom(w, w.fall.dx, w.fall.dz);
      }
      bloodMark(w, w.groundY + 1.0);
      if (RC.car && typeof RC.car.personImpact === 'function') RC.car.personImpact();
      reportCarHarm(w);
    }
  }

  /* Free metres from a point on the road along (fx, fz) to the nearest
     walker on foot on the roadway in, or just beside, that lane. */
  function roomAhead(x, z, fx, fz, reach) {
    var room = Infinity;
    for (var i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      if (w.dead || w.down || !(w.groundY < 0.08)) continue;
      var dx = w.x - x, dz = w.z - z;
      var along = dx * fx + dz * fz;
      if (along <= 0 || along > reach || along >= room) continue;
      if (Math.abs(dx * -fz + dz * fx) < 2.8) room = along;
    }
    return room;
  }

  /* Once per frame: does a moving traffic car overlap a standing walker?
     The same shared onShot hook and fall as the player's car, but no
     crime report and no player-car impact — those belong to the car the
     player drives. Traffic brakes for people ahead (roomAhead), so
     this is for one who steps out too late for it to stop. Bodies
     already down are for carsShoveBodies. */
  function trafficCarHits() {
    var list = RC.traffic && RC.traffic.vehicles;
    if (!list) return;
    for (var vi = 0; vi < list.length; vi++) {
      var v = list[vi];
      if (!v || v.dead || !v.mesh) continue;
      var speed = v.speed || 0;
      if (Math.abs(speed) < CAR_HIT_MIN_SPEED) continue;
      var fx = v.fx, fz = v.fz;
      if (typeof fx !== 'number' || typeof fz !== 'number') continue;
      var fl = Math.sqrt(fx * fx + fz * fz);
      if (fl < 0.001) continue;
      fx /= fl; fz /= fl;
      /* traffic convention: forward = (fx, fz), right = (-fz, fx) */
      var sign = speed < 0 ? -1 : 1;
      var dirX = fx * sign, dirZ = fz * sign;
      var half = trafficHalfSize(v);
      var hitAny = false;
      for (var i = 0; i < walkers.length; i++) {
        var w = walkers[i];
        if (w.dead || w.down) continue;
        var dx = w.x - v.x, dz = w.z - v.z;
        var along = dx * fx + dz * fz;
        var across = dx * -fz + dz * fx;
        if (Math.abs(along) > half.along || Math.abs(across) > half.across) continue;
        w.root.userData.shotDown = true;
        /* Thrown ahead by the front, aside by a flank or a corner. */
        var deep = half.along - along * sign;
        var flank = deep > 0.8 + Math.abs(speed) * 0.06;
        if (!flank) {   /* a fast car is already inside the body: meet it at the front */
          w.x += dirX * deep;
          w.z += dirZ * deep;
          w.root.position.x = w.x;
          w.root.position.z = w.z;
        }
        var push = across / half.across * (flank ? 2 : 0.5);
        var hitX = dirX * (flank ? 0.4 : 1) - fz * push;
        var hitZ = dirZ * (flank ? 0.4 : 1) + fx * push;
        w.root.userData.onShot({ x: hitX, z: hitZ });
        if (w.fall) {
          /* the root tipping is driven here in stepWalker, as for blasts —
             the weapons module only tips the roots of its own shot falls */
          w.fall.tipRoot = true;
          w.fall.angle = 0;
          var pace = Math.abs(speed);
          w.fall.slide = flank ? 2.5 : Math.min(22, Math.max(3.5, pace * 1.05));
          w.fall.hop = flank ? 0 : Math.min(0.5, pace * 0.03);
          w.fall.room = throwRoom(w, w.fall.dx, w.fall.dz);
        }
        bloodMark(w, w.groundY + 1.0);
        hitAny = true;
      }
      if (hitAny) v.speed *= 0.85;   /* the car feels the impact, then yields on */
    }
  }

  /* ---- crime reporting: a walker run down is harm to a person ---- */

  function crimeTrigger(event) {
    var data = RC.data && RC.data.police;
    var list = data && data.triggers;
    if (!list) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].event === event) return list[i];
    }
    return null;
  }

  /* The same door a shooting uses: the police module applies its
     instant-wanted rules to the report (an officer victim or police
     near is instant wanted; harm witnessed raises a star). The counts
     are honest - the victim never witnesses their own hit - and are
     taken over the same radius the weapons module uses for its harm
     reports. This module owns the walkers, so the counts come from
     the walker list itself. */
  function reportCarHarm(w) {
    if (!crimeTrigger('personHarm')) return;
    if (!RC.police || typeof RC.police.report !== 'function') return;
    var shoot = crimeTrigger('shooting');
    var th = (shoot && shoot.threshold) || {};
    var radius = typeof th.witnessRadiusM === 'number' ? th.witnessRadiusM : 25;
    var witnesses = 0, officers = 0;
    for (var i = 0; i < walkers.length; i++) {
      var o = walkers[i];
      if (o === w || !o.root.parent) continue;
      var dx = o.x - w.x, dz = o.z - w.z;
      if (dx * dx + dz * dz > radius * radius) continue;
      witnesses++;
      if (o.root.userData && o.root.userData.victimType === 'officer') officers++;
    }
    RC.police.report('personHarm', {
      victim: (w.root.userData && w.root.userData.victimType) || 'pedestrian',
      witnessesNear: witnesses > 0,
      witnessCount: witnesses,
      policeNear: officers > 0,
      x: Math.round(w.x * 100) / 100,
      z: Math.round(w.z * 100) / 100
    });
  }

  /* Hit marks ride the wound while they live, then are disposed. */
  function updateCarBlood() {
    for (var i = carBlood.length - 1; i >= 0; i--) {
      var m = carBlood[i];
      if (time >= m.until || !m.root.parent) {
        if (m.sprite.parent) m.sprite.parent.remove(m.sprite);
        if (m.sprite.material && m.sprite.material.dispose) m.sprite.material.dispose();
        carBlood.splice(i, 1);
        continue;
      }
      if (!bloodScratch) bloodScratch = new THREE.Vector3();
      m.sprite.position.copy(bloodScratch.copy(m.local).applyMatrix4(m.root.matrixWorld));
    }
  }

  /* Other modules keep their own poses and lifetime. Register only
     after landing so these bodies never enter the walker simulation. */
  var bodies = [];
  function registerBody(root, groundY, dx, dz) {
    var body = {
      root: root, x: root.position.x, z: root.position.z, groundY: groundY,
      down: true, downAt: time - FALL_SECONDS,
      fall: { dx: dx, dz: dz, slide: 0 },
      remove: function () {
        var i = bodies.indexOf(body);
        if (i >= 0) bodies.splice(i, 1);
      }
    };
    bodies.push(body);
    return body;
  }

  function roadBodies() {
    return bodies.length ? walkers.concat(bodies) : walkers;
  }

  function settled(w) {
    return w.down && !w.dead && w.fall && time - w.downAt >= FALL_SECONDS;
  }

  /* A car never drives through a body on the ground: it shoves it ahead
     and off to the side. (dirX, dirZ) is the way the car moves, half its
     half extents. Says whether it met one afresh. */
  function shoveBodies(people, x, z, dirX, dirZ, speed, half) {
    var met = false;
    for (var i = 0; i < people.length; i++) {
      var w = people[i];
      if (!settled(w)) continue;
      /* the feet are the root; the head lies a body length along the fall */
      var fx = w.fall.dx * 0.85, fz = w.fall.dz * 0.85;
      var dx = w.x + fx - x, dz = w.z + fz - z;
      var along = dx * dirX + dz * dirZ;
      var across = dx * -dirZ + dz * dirX;
      var reachA = Math.abs(fx * dirX + fz * dirZ);
      var reachS = Math.abs(fx * -dirZ + fz * dirX);
      var deep = half.along + reachA - along;
      var beside = half.across + reachS - Math.abs(across);
      if (deep < 0 || beside < 0 || along < -half.along - reachA) continue;
      var out = across >= 0 ? 1 : -1;
      var push = 0, aside = 0;
      if (deep < 1 + speed * 0.06) push = deep;   /* met by the front */
      else aside = Math.min(0.3, beside);         /* under the flank */
      w.x += dirX * push - dirZ * out * aside;
      w.z += dirZ * push + dirX * out * aside;
      w.root.position.x = w.x;
      w.root.position.z = w.z;
      if (!push) continue;
      var sx = dirX - dirZ * out * 0.6, sz = dirZ + dirX * out * 0.6;
      var len = Math.sqrt(sx * sx + sz * sz);
      var fresh = !(w.fall.slide > speed * 0.5);
      w.fall.sx = sx / len;
      w.fall.sz = sz / len;
      w.fall.slide = Math.max(2, speed * 1.25);
      if (fresh) {
        w.fall.room = throwRoom(w, w.fall.sx, w.fall.sz);
        met = true;
      }
    }
    return met;
  }

  function carsShoveBodies() {
    var people = roadBodies();
    if (!people.some(settled)) return;
    var cst = RC.car && RC.car.state;
    var pst = RC.player && RC.player.state;
    if (cst && cst.pos && pst && pst.mode === 'driving' && Math.abs(cst.speed || 0) >= 0.2) {
      var sign = cst.speed < 0 ? -1 : 1;
      if (shoveBodies(people, cst.pos.x, cst.pos.z, -Math.sin(cst.heading) * sign,
          -Math.cos(cst.heading) * sign, Math.abs(cst.speed), carHalfSize())) {
        cst.speed *= 0.85;
        cst.contact = true;
      }
    }
    var list = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (!v || v.dead || !v.mesh || !(Math.abs(v.speed) >= 0.2)) continue;
      var way = v.speed < 0 ? -1 : 1;
      if (shoveBodies(people, v.x, v.z, v.fx * way, v.fz * way, Math.abs(v.speed),
          trafficHalfSize(v))) v.speed *= 0.85;
    }
  }

  /* People lying on the roadway, for traffic to drive round: each keeps
     one entry, with the middle of the body. */
  function lyingOnRoad() {
    var list = [];
    var people = roadBodies();
    for (var i = 0; i < people.length; i++) {
      var w = people[i];
      if (!settled(w) || !(w.groundY < 0.08)) continue;
      var spot = w.lying || (w.lying = { wreck: true, person: true });
      spot.x = w.x + w.fall.dx * 0.85;
      spot.z = w.z + w.fall.dz * 0.85;
      list.push(spot);
    }
    return list;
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
      fleeWave(px, pz, true);
    }
    if (shots !== null) lastShots = shots;
    watchAim(weapons);

    /* move, then despawn beyond the live fog distance; at the cap,
     * recycle those far behind first, then the farthest, only while
     * out of view */
    var far = fogFar(sc);
    /* only people in the picture within the near window count toward
       the target, so the visible streets fill instead of the ones
       beside or behind, which nobody sees */
    var cst = RC.car && RC.car.state;
    var fx = cst && typeof cst.heading === 'number' ? -Math.sin(cst.heading) : 0;
    var fz = cst && typeof cst.heading === 'number' ? -Math.cos(cst.heading) : -1;
    var near = 0;
    for (var i = walkers.length - 1; i >= 0; i--) {
      var w = walkers[i];
      stepWalker(w, dt);
      if (w.dead) { removeWalker(i); continue; }
      if (w.officer && !w.uniformOk) w.uniformOk = paintOfficer(w.root);
      if (!w.officer && !w.paletteOk) w.paletteOk = paintPackedPalette(w.root, w.paletteIdx, w.palette);
      var d2 = dist2(w.x, w.z, px, pz);
      var ahead = (w.x - px) * fx + (w.z - pz) * fz > 0;
      var seen = inView(w.x, 1, w.z);
      if (d2 < NEAR_WINDOW * NEAR_WINDOW && seen) near++;
      if (d2 > (far + 20) * (far + 20)) {
        removeWalker(i);
        continue;
      }
      if (!w.bailout && walkers.length >= MAX_WALKERS && w.age > RECYCLE_AGE && !seen &&
          (d2 > RECYCLE_AFTER * RECYCLE_AFTER ||
           (!ahead && d2 > RECYCLE_BEHIND * RECYCLE_BEHIND))) {
        removeWalker(i);
      }
    }

    /* spawn up to the budget while the near window is under target */
    if (near < NEAR_TARGET && walkers.length < MAX_WALKERS) {
      for (var n = 0; n < SPAWN_PER_FRAME && walkers.length < MAX_WALKERS; n++) {
        if (!trySpawn(sc, px, pz)) break;
      }
    }
    carHits();
    trafficCarHits();
    for (var j = 0; j < bodies.length; j++) {
      if (bodies[j].fall.slide > 0) slideBody(bodies[j], dt);
    }
    carsShoveBodies();
    updateCarBlood();
    updateContacts(sc);
  }

  function reset() {
    for (var i = walkers.length - 1; i >= 0; i--) {
      removeWalker(i);
    }
    walkers = [];
    bodies.length = 0;
    for (var b = 0; b < carBlood.length; b++) {
      var m = carBlood[b];
      if (m.sprite.parent) m.sprite.parent.remove(m.sprite);
      if (m.sprite.material && m.sprite.material.dispose) m.sprite.material.dispose();
    }
    carBlood = [];
    if (contacts) contacts.count = 0;
    occupied = {};
    bailoutSerial = 0;
    lastShots = null;
    nextSight = 0;
    time = 0;
  }

  return { update: update, reset: reset, rigWalker: rigWalker,
    registerBody: registerBody, restPoses: REST_POSES, blast: blast,
    bailOut: bailOut, roomAhead: roomAhead, lyingOnRoad: lyingOnRoad };
})();
