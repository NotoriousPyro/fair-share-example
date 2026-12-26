/* Toy Trains — train: the train's run along the track. Pure logic: no
 * THREE, no DOM (node-testable). Classic script; defines window.TT.train.
 * Needs js/track.js loaded first (TT.track).
 *
 * State (from create()): {x, z, dir, progress, speed, wagons}
 *   x, z     — the cell the engine is in
 *   dir      — the LIVE edge of that cell the train is heading for (its
 *              exit edge). The entry edge is the piece's other live edge;
 *              every piece has exactly two (see js/track.js).
 *   progress — 0..1 along the crossing from the entry-edge midpoint (0)
 *              to the exit-edge midpoint (1), measured along the piece's
 *              centreline: a straight line for straights, a quarter arc
 *              (radius 1 around the corner between the two edges) for
 *              curves and junction branches — the same centrelines the
 *              meshes in js/pieces.js are built on. create() starts at
 *              0.5 (mid-cell); set train.progress to place it in-cell.
 *   speed    — notch 0..3 (0 = stopped); setSpeed() clamps and rounds.
 *   wagons   — parcels aboard (capacity 2): load()/unload()/aboard().
 * Internal fields, cached by create()/update() so that worldPos(train)
 * and wagonPos(train, i) can work WITHOUT a track argument:
 *   _path    — the current cell crossing {length, pointAt(t)}
 *   _trail   — recent crossings (oldest first) for the wagons behind
 * Do not depend on these; they are an implementation detail.
 *
 * Speeds: notch -> world units per second [0, 1.2, 2.4, 3.6]. A straight
 * cell crossing is 2 units long, a curve crossing PI/2 (~1.57).
 *
 * Junctions: the exit edge is chosen when the train ENTERS a cell, from
 * the junction state at that moment (plan: "the state is read when the
 * train enters the junction cell, so you can switch early or late").
 * update() therefore never re-checks the cell the train is already in —
 * a late toggle cannot strand it mid-cell — and validates only the NEXT
 * cell's live edges. The cached _trail also keeps the wagons on the way
 * the train actually came, even across a late toggle.
 *
 * Gaps: when the track ahead has no matching connection the train stops
 * at the end of the last piece (progress 1), speed is forced to 0 and a
 * {type:'buffer'} event is emitted — no derail. Laying track ahead and
 * driving again continues from there.
 *
 * Angles: every returned angle is a THREE rotation.y that turns a mesh
 * authored facing +X to face the direction of travel.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var TT = root.TT = root.TT || {};

  var CELL = 2; /* world units per cell, pinned by the plan */
  var SPEEDS = [0, 1.2, 2.4, 3.6]; /* world units per second, by notch */
  var WAGON_CAPACITY = 2;
  var ENGINE_TO_WAGON0 = 0.95; /* centre-to-centre distances along the rails */
  var WAGON_GAP = 0.85;
  var TRAIL_MAX = 8;

  /* Edge midpoints in the cell frame (origin at cell centre, +X east,
   * +Z south, half-cell = 1 world unit). */
  var MID = {
    N: { x: 0, z: -1 },
    E: { x: 1, z: 0 },
    S: { x: 0, z: 1 },
    W: { x: -1, z: 0 }
  };

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  /* The other live edge of a piece (every piece has exactly two). */
  function otherEdge(piece, dir) {
    var live = TT.track.edges(piece);
    for (var i = 0; i < live.length; i++) {
      if (live[i] !== dir) return live[i];
    }
    return dir;
  }

  /* The crossing of `piece` when leaving via `exitDir`: entry edge is the
   * other live edge. Returns {length, pointAt(t)} with pointAt giving
   * {x, z, angle} in the cell frame (world-aligned, origin at the cell
   * centre). Straight pieces: a line between the edge midpoints. Curves
   * and junction branches: a quarter arc of radius 1 around the corner
   * between the two edges (corner = sum of the two midpoints). */
  function cellPath(piece, exitDir) {
    var entryDir = otherEdge(piece, exitDir);
    var A = MID[entryDir];
    var B = MID[exitDir];
    if (!A || !B) return null;
    if (TT.track.opposite(entryDir) === exitDir) {
      var dx = B.x - A.x;
      var dz = B.z - A.z;
      var len = Math.sqrt(dx * dx + dz * dz);
      var ang = Math.atan2(-dz, dx);
      return {
        length: len,
        pointAt: function (t) {
          return { x: A.x + dx * t, z: A.z + dz * t, angle: ang };
        }
      };
    }
    var C = { x: A.x + B.x, z: A.z + B.z };
    var thA = Math.atan2(A.z - C.z, A.x - C.x);
    var thB = Math.atan2(B.z - C.z, B.x - C.x);
    var d = thB - thA;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    var sgn = d >= 0 ? 1 : -1;
    return {
      length: Math.abs(d),
      pointAt: function (t) {
        var th = thA + d * t;
        var tx = -Math.sin(th) * sgn;
        var tz = Math.cos(th) * sgn;
        return {
          x: C.x + Math.cos(th),
          z: C.z + Math.sin(th),
          angle: Math.atan2(-tz, tx)
        };
      }
    };
  }

  function pushTrail(train, seg) {
    train._trail.push(seg);
    if (train._trail.length > TRAIL_MAX) train._trail.shift();
  }

  function create(track, x, z, dir) {
    var piece = TT.track.get(track, x, z);
    var exitDir = dir;
    if (piece) {
      var live = TT.track.edges(piece);
      if (live.length && live.indexOf(exitDir) < 0) exitDir = live[0];
    }
    var train = {
      x: x,
      z: z,
      dir: exitDir,
      progress: 0.5,
      speed: 0,
      wagons: [],
      _path: null,
      _trail: []
    };
    if (piece) {
      train._path = cellPath(piece, exitDir);
      if (train._path) {
        pushTrail(train, {
          path: train._path,
          cx: x,
          cz: z,
          entryDir: otherEdge(piece, exitDir),
          exitDir: exitDir
        });
      }
    }
    return train;
  }

  function setSpeed(train, notch) {
    var n = Math.round(notch || 0);
    train.speed = n < 0 ? 0 : n > 3 ? 3 : n;
    return train.speed;
  }

  /* Advance the train; returns events [{type:'enter',x,z} |
   * {type:'buffer'}]. 'enter' fires when the engine crosses into a new
   * cell; 'buffer' fires when the track ahead ends (speed forced to 0). */
  function update(train, track, dt) {
    var events = [];
    if (!train || !(dt > 0) || train.speed <= 0) return events;
    var remaining = SPEEDS[train.speed] * dt;
    var guard = 0;
    while (remaining > 1e-9 && guard++ < 64) {
      var piece = TT.track.get(track, train.x, train.z);
      if (!piece || !train._path) {
        train.speed = 0;
        events.push({ type: 'buffer' });
        break;
      }
      train.progress = clamp01(train.progress);
      var path = train._path;
      var need = (1 - train.progress) * path.length;
      if (remaining < need) {
        train.progress += remaining / path.length;
        remaining = 0;
        break;
      }
      remaining -= need;
      /* Reached the exit edge. The current cell's edges are NOT re-checked
       * (a junction state is read on entry, so a late toggle cannot strand
       * the train); only the next cell must accept us. */
      var v = TT.track.delta(train.dir);
      var nx = train.x + (v ? v.x : 0);
      var nz = train.z + (v ? v.z : 0);
      var np = TT.track.get(track, nx, nz);
      var entryDir = TT.track.opposite(train.dir);
      var ok = np && entryDir && TT.track.edges(np).indexOf(entryDir) >= 0;
      if (!ok) {
        train.progress = 1;
        train.speed = 0;
        events.push({ type: 'buffer' });
        break;
      }
      events.push({ type: 'enter', x: nx, z: nz });
      var exitDir = otherEdge(np, entryDir);
      train.x = nx;
      train.z = nz;
      train.dir = exitDir;
      train.progress = 0;
      train._path = cellPath(np, exitDir);
      pushTrail(train, {
        path: train._path,
        cx: nx,
        cz: nz,
        entryDir: entryDir,
        exitDir: exitDir
      });
    }
    return events;
  }

  /* World position of the engine centre: {x, z, angle}. */
  function worldPos(train) {
    var c = { x: train.x * CELL, z: train.z * CELL };
    if (!train._path) {
      var v = TT.track.delta(train.dir) || { x: 1, z: 0 };
      return { x: c.x, z: c.z, angle: Math.atan2(-v.z, v.x) };
    }
    var p = train._path.pointAt(clamp01(train.progress));
    return { x: c.x + p.x, z: c.z + p.z, angle: p.angle };
  }

  /* World position of wagon i (0, 1, ...): {x, z, angle}. Wagons follow
   * the rails behind the engine at fixed centre-to-centre distances,
   * walked back along the cached trail; where the track behind ends they
   * wait at the start of the oldest known crossing. */
  function wagonPos(train, i) {
    var dist = ENGINE_TO_WAGON0 + WAGON_GAP * (i || 0);
    var trail = train._trail || [];
    if (!trail.length || !train._path) return worldPos(train);
    var idx = trail.length - 1;
    var travelled = clamp01(train.progress) * train._path.length;
    var remaining = dist;
    var guard = 0;
    while (idx >= 0 && guard++ < 16) {
      var seg = trail[idx];
      if (remaining <= travelled) {
        var t = seg.path.length > 0 ? (travelled - remaining) / seg.path.length : 0;
        var p = seg.path.pointAt(clamp01(t));
        return { x: seg.cx * CELL + p.x, z: seg.cz * CELL + p.z, angle: p.angle };
      }
      remaining -= travelled;
      idx--;
      if (idx < 0) {
        var first = trail[0];
        var p0 = first.path.pointAt(0);
        return { x: first.cx * CELL + p0.x, z: first.cz * CELL + p0.z, angle: p0.angle };
      }
      travelled = trail[idx].path.length;
    }
    return worldPos(train);
  }

  function aboard(train) {
    return train.wagons.length;
  }

  function load(train) {
    if (train.wagons.length >= WAGON_CAPACITY) return false;
    train.wagons.push({});
    return true;
  }

  function unload(train) {
    if (!train.wagons.length) return false;
    train.wagons.pop();
    return true;
  }

  TT.train = {
    create: create,
    setSpeed: setSpeed,
    update: update,
    worldPos: worldPos,
    wagonPos: wagonPos,
    aboard: aboard,
    load: load,
    unload: unload,
    /* exposed for tests and demos (not part of the pinned contract) */
    SPEEDS: SPEEDS,
    CELL: CELL
  };
})();
