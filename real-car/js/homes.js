/* Real Car — homes: the houses the player can walk into, the four family
 * homes and the street houses.
 *
 * RC.homes = {
 *   add(id, kind, shell)   placement.js hands in each house it has set down;
 *                    id is "x,z" of the place, the same after a reload
 *   list             [{ id, kind, shell, inside }], inside is null until
 *                    preparation finishes
 *   active           the one he is in, or null: decided by where he stands
 *   action(pos)      what the enter key does at a front door: swing it open
 *                    or shut, { text, hint, run } or null
 *   move(from, pos)  keeps a step out of walls, furniture and the door leaf;
 *                    changes pos. He walks through the doorway himself
 *   depth(pos)       0 outside and on the threshold, 1 well inside: for the
 *                    camera to change over without a jump
 *   threshold(pos)   1 in an open doorway, 0 away from it
 *   floorAt(x, z)    height of a floor, porch or doorstep there, or null
 *   cameraRoom(pos, x, z, far)   clear metres from him towards x, z, at most
 *                    far, before a wall of the room or of a home beside him;
 *                    an open doorway lets the view through
 *   update()         once a frame, for nearby rooms and the hint line
 *   clear()          back to nobody indoors, at every round start
 * }
 *
 * The house stays standing while he is inside: its walls and panes face
 * outward only, so from a room one sees the street through the windows. The
 * furnished inside (models/interiors.js) is prepared on approach and
 * kept. player.js asks all of this and burglary.js lets him take things. */
window.RC = window.RC || {};
RC.homes = (function () {
  'use strict';

  var REACH = 1.45;        /* m from the door, on either side */
  var PLANE = 0.1;         /* m behind the house front: past it he is indoors */
  var LEAF = 0.9;          /* m, width of the door leaf */
  var BODY = 0.22;         /* m, half his width */
  var STEP = 0.1;          /* m, no wall is thinner than two of these */
  var TALL = 1.9;          /* m, what is as high as this blocks the view */
  var SWING_MS = 650;      /* the front door opens or shuts */
  var KEPT = 5;            /* furnished insides held at once */

  var list = [];
  var active = null;
  var preparing = null, waiting = null;   /* a door asked for before its room is ready */
  var hintEl = null;
  var swing = null;        /* the door on the move */
  var ray = null;

  function add(id, kind, shell) {
    var plan = shell.userData.plan, o = plan.outline;
    /* the outer walls as boxes; the farmhouse has a wing beside its porch */
    var walls = o.length === 4 ? [box(o[3], o[1])] : [box(o[5], o[1]), box([o[2][0], o[4][1]], o[3])];
    shell.updateMatrixWorld(true);
    /* posts and recess walls beside a front door, indoors or out */
    var jambs = (shell.userData.jambs || []).map(function (j) {
      return { x0: j.x0, z0: j.z0, x1: j.x1, z1: j.z1, top: 3 };
    });
    list.push({ id: id, kind: kind, shell: shell, inside: null, front: plan.front, walls: walls,
      jambs: jambs });
    if (RC.models.houseMarker && shell.userData.door) {
      var sign = RC.models.houseMarker();
      shell.userData.door.add(sign);
      list[list.length - 1].sign = sign;
    }
  }

  function box(a, b) { return { x0: a[0], z0: a[1], x1: b[0], z1: b[1], top: 3 }; }

  function toHome(home, x, z) { return home.shell.worldToLocal(new THREE.Vector3(x, 0, z)); }
  function toWorld(home, x, z) { return home.shell.localToWorld(new THREE.Vector3(x, 0, z)); }

  function nearest(x, z, far) {
    for (var i = 0; i < list.length; i++) {
      /* a home that has partly come down has no door or rooms left to use */
      if (RC.buildingDamage && RC.buildingDamage.fallen(list[i].shell)) continue;
      var p = list[i].shell.position;
      if (Math.abs(p.x - x) < far && Math.abs(p.z - z) < far) return list[i];
    }
    return null;
  }

  /* ---- in and out ---- */

  function sound(name) {
    try {
      if (RC.synth && RC.synth[name]) RC.synth[name]();
    } catch (e) { /* a broken sound never blocks a door */ }
  }

  /* Advance one nearby house per frame. Discard unfinished geometry only
     when switching houses. Completed rooms keep their lighting jobs. */
  function prepare(home) {
    if (!home.job && home.inside) return;
    if (preparing && preparing !== home && !preparing.inside) {
      preparing.job.return();
      preparing.job = null;
    }
    preparing = home;
    if (!home.inside) release(home);
    if (!home.job) home.job = RC.models.interiors.prepare(home.kind);
    var end = performance.now() + 3;
    do {
      var step = home.job.next();
      if (step.done) {
        preparing = home.job = null;
        return;
      }
      if (step.value === true) return;  /* waiting on the lighting worker */
      if (step.value) {
        var inside = home.inside = step.value;
        inside.visible = false;
        inside.position.copy(home.shell.position);
        inside.rotation.copy(home.shell.rotation);
        home.shell.parent.add(inside);
        inside.updateMatrixWorld(true);
        if (RC.lanMotion) RC.lanMotion.restore(home, 0, inside);
        return;   /* open with basic lighting before starting the bake */
      }
    } while (performance.now() < end);
  }

  /* A software frame can take hundreds of milliseconds. Yield to input
     between slices without requiring another render for every slice. */
  function prepareEntry(home) {
    if (entering !== home || home.inside || (RC.app && RC.app.getState() !== 'play')) return;
    prepare(home);
    if (!home.inside) setTimeout(prepareEntry, 0, home);
  }

  function door(home) { return home.shell.userData.frontDoor; }

  /* A street has many houses: the furthest insides are given up, and made
     again when he comes back. Never one he is in, nor one near by whose door
     is open; far off, an open door shuts behind him. */
  function release(next) {
    var held = list.filter(function (h) {
      return h.inside && !h.job && !(RC.lanMotion && RC.lanMotion.occupied(h)) && h !== next && h !== active && h !== waiting &&
        (door(h).angle < 0.001 || h.shell.position.distanceTo(next.shell.position) > 40);
    });
    var at = next.shell.position;
    held.sort(function (a, b) {
      return b.shell.position.distanceToSquared(at) - a.shell.position.distanceToSquared(at);
    });
    held.slice(0, Math.max(0, held.length - KEPT + 1)).forEach(function (h) {
      h.inside.parent.remove(h.inside);
      h.inside.traverse(function (o) { if (o.isMesh) o.geometry.dispose(); });
      h.inside = h.beds = h.upper = null;
      door(h).angle = 0;
    });
  }

  /* The inner face of the leaf, from the hinge, as it hangs at an angle. */
  function leafDistance(home, angle, x, z) {
    var o = door(home).opening;
    var hx = o.x - LEAF / 2, hz = o.z - 0.08, ux = Math.cos(angle), uz = -Math.sin(angle);
    var t = Math.max(0, Math.min(LEAF, (x - hx) * ux + (z - hz) * uz));
    return Math.hypot(x - hx - ux * t, z - hz - uz * t);
  }

  function toggle(home) {
    if (!home.inside) {
      waiting = home;
      setTimeout(prepareWaiting, 0, home);
      return;
    }
    var opening = swing && swing.home === home ? swing.to > 0 : door(home).angle > door(home).maxAngle / 2;
    var to = opening ? 0 : door(home).maxAngle;
    if (swing && swing.home !== home) door(swing.home).angle = swing.to;
    if (to) {
      var gone = RC.loot ? RC.loot.taken(home.id) : [];
      home.inside.userData.valuables.forEach(function (v, i) { v.object.visible = gone.indexOf(i) < 0; });
      home.inside.visible = true;
      sound('doorOpen');
    }
    swing = { home: home, from: door(home).angle, to: to, at: performance.now() };
  }

  /* The leaf never pushes into him: it stops where it would touch, and the
     next press swings it back. */
  function swingDoor() {
    if (!swing) return;
    var s = swing, d = door(s.home), ps = RC.player && RC.player.state;
    var t = Math.min(1, (performance.now() - s.at) / (SWING_MS * Math.abs(s.to - s.from) / d.maxAngle || 1));
    var next = s.from + (s.to - s.from) * t * t * (3 - 2 * t);
    if (ps && ps.mode === 'foot' && ps.pos) {
      var at = toHome(s.home, ps.pos.x, ps.pos.z);
      var near = leafDistance(s.home, next, at.x, at.z);
      if (near < BODY && near < leafDistance(s.home, d.angle, at.x, at.z) - 1e-4) {
        swing = null;
        s.home.stuck = s.to;
        return;
      }
    }
    s.home.stuck = null;
    d.angle = next;
    if (RC.lanMotion) RC.lanMotion.door(s.home, null, next / d.maxAngle);
    if (t < 1) return;
    swing = null;
    if (!s.to) sound('doorClose');
  }

  /* A software frame can take hundreds of milliseconds. Yield to input
     between slices without requiring another render for every slice. */
  function prepareWaiting(home) {
    if (waiting !== home || home.inside || (RC.app && RC.app.getState() !== 'play')) return;
    prepare(home);
    if (!home.inside) setTimeout(prepareWaiting, 0, home);
  }

  function within(home, x, z) {
    return home.walls.some(function (b) {
      return x > b.x0 && x < b.x1 && z > b.z0 && z < (b.z1 === home.front.z ? b.z1 - PLANE : b.z1);
    });
  }

  /* who is indoors follows from where he stands */
  function locate(x, z) {
    var home = nearest(x, z, 12);
    if (home && home.inside) {
      var at = toHome(home, x, z);
      if (within(home, at.x, at.z)) return home;
    }
    return null;
  }

  function depth(pos) {
    if (!active) return 0;
    if (upstairs(active)) return 1;
    var at = toHome(active, pos.x, pos.z);
    function ease(v) { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); }
    return Math.max(ease((active.front.z - PLANE - at.z) / 1.3),
      ease((Math.abs(at.x - active.front.x) - 0.6) / 0.8));
  }

  /* 1 in an open doorway, 0 a step away from it */
  function threshold(pos) {
    var home = active || nearest(pos.x, pos.z, 12);
    if (!home || upstairs(home) || door(home).angle < 0.3) return 0;
    var at = toHome(home, pos.x, pos.z);
    if (Math.abs(at.x - home.front.x) > 0.7) return 0;
    return Math.max(0, Math.min(1, (1 - Math.abs(at.z - home.front.z)) / 0.4));
  }

  /* m from the house front, where a camera would look along the wall */
  function fromFront(x, z) {
    var home = active || nearest(x, z, 12);
    return home ? Math.abs(toHome(home, x, z).z - home.front.z) : Infinity;
  }

  function clear() {
    list.forEach(function (home) {
      door(home).angle = 0;
      home.stuck = null;
      if (home.inside) home.inside.visible = false;
    });
    swing = active = waiting = null;
    list.forEach(function (home) { reset(); storeys(home); });
    if (RC.interiorDoors) RC.interiorDoors.reset();
  }

  function action(pos) {
    if (waiting) return null;
    var home = active || nearest(pos.x, pos.z, 12);
    if (!home) return null;
    var at = toHome(home, pos.x, pos.z);
    if (upstairs(home) || Math.abs(at.x - home.front.x) > 1.1 || Math.abs(at.z - home.front.z) > REACH) {
      return active && RC.interiorDoors ? RC.interiorDoors.action(active, pos) : null;
    }
    var open = swing && swing.home === home ? swing.to > 0 :
      home.stuck != null ? home.stuck > 0 : door(home).angle > door(home).maxAngle / 2;
    return {
      text: open ? 'Close' : 'Open',
      hint: 'Press F to ' + (open ? 'close' : 'open') + ' the door',
      run: function () {
        /* stopped half way: the other way now */
        if (home.stuck != null) {
          var back = home.stuck ? 0 : door(home).maxAngle;
          home.stuck = null;
          swing = { home: home, from: door(home).angle, to: back, at: performance.now() };
          return;
        }
        toggle(home);
      }
    };
  }

  /* ---- storeys ----
   *
   * The flights stand one above the other, so where he is on the plan does
   * not say which floor he is on: that is followed step by step. */

  var storey = 0;          /* the floor he is on, or the flight's foot */
  var flight = -1;         /* the flight he is on, or -1 */
  var walking = null;      /* the home those two belong to */
  var climbZ = 0;          /* where on the flight he is, in the plan */

  function stairsOf(home) {
    var plan = home && home.shell.userData.plan;
    return plan && plan.stairs && plan.stairs.flights.length ? plan.stairs : null;
  }

  function reset() { storey = 0; flight = -1; walking = null; }

  function upstairs(home) { return home === walking && (storey > 0 || flight >= 0); }

  /* the rooms of the floor he is on: walls, furniture and doors */
  function data(home) {
    var up = home === walking && storey > 0 && home.upper && home.upper[storey];
    return up ? up.userData : home.inside.userData;
  }

  /* above the ground floor of the house */
  function height() {
    if (!active || active !== walking) return 0;
    var st = stairsOf(active);
    if (flight >= 0) return RC.models.houseStairs.walkY(st.flights[flight], climbZ);
    return st ? st.levels[storey] : 0;
  }

  /* the ceiling over an upper floor, in the world; null elsewhere */
  function ceiling() {
    if (!active || active !== walking || flight >= 0 || !storey) return null;
    var up = data(active);
    return up.floorY + up.height;
  }

  function ends(f, x) { return x > f.x0 + 0.1 && x < f.x1 - 0.1; }

  /* One small step over the floor: false where the stairs or the well are in
     the way; steps onto a flight from its foot or its head. */
  function ontoStairs(home, x, z, nx, nz) {
    var st = stairsOf(home);
    if (!st) return true;
    var f = st.flights[0];
    if (!(nx > f.x0 - BODY && nx < f.x1 + BODY && nz > f.zTop && nz < f.zBottom)) return true;
    var up = z >= f.zBottom && storey < st.flights.length, down = z <= f.zTop && storey > 0;
    if ((!up && !down) || !ends(f, x) || !ends(f, nx) || !home.inside) return false;
    flight = up ? storey : storey - 1;
    walking = home;
    climbZ = nz;
    return true;
  }

  /* Walks him along the flight he is on, between its wall and its rail. */
  function climb(st, x, z) {
    var f = st.flights[flight];
    /* a finger clear of the outer wall: left touching it he counts as stuck
       at the head of the stairs, and a stuck man walks through walls */
    x = Math.max(f.x0 + BODY + 0.02, Math.min(f.x1 - BODY - 0.02, x));
    climbZ = z;
    if (z > f.zBottom) { storey = flight; flight = -1; }
    else if (z < f.zTop) { storey = flight + 1; flight = -1; }
    return x;
  }

  /* The floors above are made when he first takes the stairs; only the one
     he is on and its neighbours are drawn. */
  function storeys(home) {
    var st = stairsOf(home);
    if (!st || !home.inside) return;
    var here = home === walking ? (flight >= 0 ? flight : storey) : 0;
    var on = home === walking && (flight >= 0 || storey > 0);
    if (on && !home.upper) {
      home.upper = [null];
      for (var k = 1; k < st.levels.length; k++) {
        var made = RC.models.upperRooms.build(home.shell.userData.plan, k);
        home.inside.add(made);
        made.updateMatrixWorld(true);
        home.upper.push(made);
      if (RC.lanMotion) RC.lanMotion.restore(home, home.upper.length - 1, made);
      }
    }
    if (!home.upper) return;
    home.upper.forEach(function (g, k) { if (g) g.visible = on && Math.abs(k - here) <= 1; });
    home.inside.children[0].visible = !on || here <= 1;
  }

  /* The body and camera follow walkY's continuous grade. Only shoe
     placement needs the actual treads, including the first and last step
     while the body is still on the landing. */
  function stairAt(x, z, remoteY) {
    var remote = remoteY !== undefined;
    var home = remote ? nearest(x, z, 12) : active;
    var st = stairsOf(home);
    if (!st || (!remote && !home.inside)) return null;
    var at = toHome(home, x, z), first = st.flights[0];
    if (!ends(first, at.x) || at.z < first.zTop - 0.48 || at.z > first.zBottom + 0.48) return null;
    var index = flight >= 0 ? flight : at.z >= first.zBottom ? storey : storey - 1;
    var f = st.flights[index];
    if (remote) {
      /* The flights overlap in plan. Use the interpolated foot height,
         never the viewer's current flight, to pick the right treads. */
      f = st.flights.find(function (candidate) {
        var y = home.shell.userData.floorY + RC.models.houseStairs.walkY(candidate, at.z);
        return Math.abs(y - remoteY) < 0.35;
      });
    }
    if (!f || (!remote && flight < 0 && at.z > f.zTop && at.z < f.zBottom)) return null;
    var origin = toWorld(home, (f.x0 + f.x1) / 2, f.zBottom);
    var m = home.shell.matrixWorld.elements;
    return { x: origin.x, z: origin.z, dx: -m[8], dz: -m[10],
      base: home.shell.userData.floorY + f.from, rise: (f.to - f.from) / f.steps,
      run: (f.zBottom - f.zTop) / f.steps, steps: f.steps, half: (f.x1 - f.x0) / 2 };
  }

  /* On the stairs the camera stays in the well, a little behind him. */
  function stairView(heading) {
    if (!active || active !== walking || flight < 0) return null;
    var st = stairsOf(active), f = st.flights[flight];
    var q = active.shell.getWorldQuaternion(new THREE.Quaternion()).invert();
    var ahead = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading)).applyQuaternion(q);
    var x = (f.x0 + f.x1) / 2, up = ahead.z < 0;
    /* going up under another flight, that one hangs low behind him: stay close */
    var under = up && flight + 1 < st.flights.length;
    var back = (under ? 0.7 : 1.5) * (up ? 1 : -1);
    var z = Math.max(f.zTop - 0.6, Math.min(f.zBottom + 0.6, climbZ + back));
    var floor = active.shell.userData.floorY - active.shell.position.y;
    var walk = RC.models.houseStairs.walkY, floor0 = active.shell.userData.plan.floorY;
    var eye = walk(f, climbZ) + (up ? 1.92 : 2.15);
    /* over a landing it stays under that floor's ceiling */
    if (z > f.zBottom) eye = Math.min(eye, f.from + 2.4);
    if (z < f.zTop) eye = Math.min(eye, f.to + 2.4);
    /* and nowhere through the ceiling over the well, or the steps overhead */
    var above = active.upper && active.upper[flight + 1];
    if (above) eye = Math.min(eye, above.userData.floorY + above.userData.height - floor0 - 0.2);
    if (flight + 1 < st.flights.length) eye = Math.min(eye, walk(st.flights[flight + 1], z) - 0.3);
    return {
      eye: active.shell.localToWorld(new THREE.Vector3(x, floor + eye, z)),
      look: active.shell.localToWorld(new THREE.Vector3(x, floor + walk(f, climbZ) + 1.12, climbZ - back * 0.14))
    };
  }

  /* ---- walls and floors ---- */

  /* He turns a shoulder to get past furniture; walls keep him further off. */
  var SIDEWAYS = 0.19;

  /* how far the body reaches into a box: rounded, so he slides off corners */
  function overlap(box, x, z) {
    var b = box.head || box, r = b.top < 1.5 ? SIDEWAYS : BODY;
    var nx = x - Math.max(b.x0, Math.min(b.x1, x)), nz = z - Math.max(b.z0, Math.min(b.z1, z));
    var d = Math.hypot(nx, nz);
    if (!d) return x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 ? { depth: r, x: 0, z: 0 } : null;
    return d < r ? { depth: r - d, x: nx / d, z: nz / d } : null;
  }

  function blocked(boxes, x, z) {
    for (var i = 0; i < boxes.length; i++) if (overlap(boxes[i], x, z)) return true;
    return false;
  }

  /* ---- beds: he can get up on them, only the headboard stays solid ---- */

  function beds(home) {
    if (upstairs(home)) return null;
    if (!home.beds && home.inside && RC.models.bedSupport) {
      home.beds = RC.models.bedSupport.make(home.inside);
      home.beds.beds.forEach(function (bed) {
        /* the frame stands out more along the bed than across it, and most
           at the head */
        var c = bed.collider, alongX = c.x1 - c.x0 - (bed.x1 - bed.x0) > c.z1 - c.z0 - (bed.z1 - bed.z0);
        var k = alongX ? ['x0', 'x1'] : ['z0', 'z1'];
        var low = bed[k[0]] - c[k[0]], high = c[k[1]] - bed[k[1]];
        var head = { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1, top: c.top };
        if (low > high) head[k[1]] = bed[k[0]]; else head[k[0]] = bed[k[1]];
        c.head = head;
        bed.headEnd = { axis: alongX ? 'x' : 'z', way: low > high ? -1 : 1,
          at: low > high ? bed[k[0]] : bed[k[1]] };
      });
    }
    return home.beds;
  }

  /* A shoe at spot, its toe (dx, dz) ahead, is drawn back off the
     headboard: past the mattress there it would drop to the floor. */
  function clearHead(spot, dx, dz) {
    var on = active && beds(active);
    if (!on) return;
    var p = toHome(active, spot.x, spot.z);
    var ends = [p, toHome(active, spot.x + dx, spot.z + dz),
      toHome(active, spot.x - dx * 0.6, spot.z - dz * 0.6)];
    on.beds.forEach(function (bed) {
      var c = bed.collider, h = bed.headEnd;
      if (p.x < c.x0 || p.x > c.x1 || p.z < c.z0 || p.z > c.z1) return;
      var over = Math.max.apply(null, ends.map(function (q) { return (q[h.axis] - h.at) * h.way; }));
      if (over <= 0) return;
      var back = p.clone();
      back[h.axis] -= over * h.way;
      active.shell.localToWorld(back);
      spot.x = back.x;
      spot.z = back.z;
    });
  }

  /* something close on both sides of him, as he faces: too narrow to walk
     through square on */
  function narrow(pos, heading) {
    if (!active || !active.inside) return false;
    if (flight >= 0) return false;
    var boxes = data(active).colliders;
    return [1, -1].every(function (side) {
      return [0.25, 0.33, 0.4].some(function (far) {
        var p = toHome(active, pos.x + Math.cos(heading) * far * side, pos.z - Math.sin(heading) * far * side);
        return boxes.some(function (c) {
          var b = c.head || c;
          return p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1;
        });
      });
    });
  }

  /* the feet that stand on a bed press into it: [{ x, z, load }] in the world */
  function press(dt, feet) {
    var b = active && beds(active);
    if (!b) return;
    b.update(dt, feet.map(function (f) {
      var p = toHome(active, f.x, f.z);
      return { x: p.x, z: p.z, load: f.load };
    }));
  }

  /* Small steps, x and z one after the other, so he slides along a wall.
     Whoever stands in one already may walk on: he must get out again. */
  function move(from, pos) {
    var home = active || nearest(pos.x, pos.z, 12);
    if (!home) return;
    /* the walls of the room have the doorway in them */
    if (walking && walking !== home) reset();
    function solids() {
      return (!home.inside ? home.walls :
        data(home).colliders.filter(function (c) { return !c.stairs; })).concat(home.jambs);
    }
    var boxes = solids();
    var a = toHome(home, from.x, from.z), b = toHome(home, pos.x, pos.z);
    var n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP));
    var dx = (b.x - a.x) / n, dz = (b.z - a.z) / n, x = a.x, z = a.z;
    var angle = door(home).angle;
    beds(home);
    function free(nx, nz) {
      if (blocked(boxes, nx, nz)) return false;
      if (!home.inside || upstairs(home)) return true;
      var near = leafDistance(home, angle, nx, nz);
      return near >= BODY || near >= leafDistance(home, angle, x, z);
    }
    for (var i = 0; i < n; i++) {
      if (flight >= 0 && walking === home) {
        var was = storey;
        x = climb(stairsOf(home), x + dx, z + dz);
        z += dz;
        if (flight < 0) { storey !== was && storeys(home); boxes = solids(); }
        continue;
      }
      var stuck = blocked(boxes, x, z), x0 = x, z0 = z;
      if ((stuck || free(x + dx, z)) && ontoStairs(home, x, z, x + dx, z)) x += dx;
      if (flight < 0 && (stuck || free(x, z + dz)) && ontoStairs(home, x, z, x, z + dz)) z += dz;
      else if (flight < 0) {
        /* a shoulder on the post of an open door: he slips past it */
        var off = home.front.x - x;
        if (angle > 1.2 && Math.abs(off) < 0.55 && Math.abs(z - home.front.z) < 0.6) {
          var side = x + (off < 0 ? -1 : 1) * Math.min(Math.abs(off), Math.abs(dz));
          if (free(side, z)) x = side;
        }
      }
      /* at an end of the flight, a little to one side of it: line him up */
      var st = stairsOf(home), f = st && st.flights[0];
      if (f && flight < 0 && z === z0 && dz && x > f.x0 - 0.25 && x < f.x1 + 0.25 && !ends(f, x) &&
          (dz < 0 ? z >= f.zBottom && z + dz < f.zBottom : z <= f.zTop && z + dz > f.zTop)) {
        var line = x + Math.max(-Math.abs(dz), Math.min(Math.abs(dz), (f.x0 + f.x1) / 2 - x));
        if (free(line, z)) x = line;
      }
      /* stopped dead on a corner: round it */
      if (!stuck && x === x0 && z === z0) {
        var round = push(x + dx, z + dz);
        var step = Math.hypot(round.x - x, round.z - z);
        if (step > 0.002 && step <= Math.hypot(dx, dz) * 1.5 && free(round.x, round.z) &&
            ontoStairs(home, x, z, round.x, round.z)) { x = round.x; z = round.z; }
      }
    }
    function push(px, pz) {
      for (var j = 0; j < boxes.length; j++) {
        var o = overlap(boxes[j], px, pz);
        if (o) { px += o.x * (o.depth + 0.001); pz += o.z * (o.depth + 0.001); }
      }
      return { x: px, z: pz };
    }
    var p = toWorld(home, x, z);
    pos.x = p.x;
    pos.z = p.z;
    active = locate(p.x, p.z);
    if (!active) reset();
  }

  /* Share the same collision and stair rules with a remote walker. The
     local player's current room and flight must survive every guest step. */
  function remoteStep(w, from, pos, ms) {
    var near = nearest(from.x, from.z, 12);
    if (near && !near.inside && (!preparing || preparing === near || preparing.inside)) prepare(near);
    var saved = [active, walking, flight, storey, climbZ];
    try {
      active = locate(from.x, from.z);
      walking = active && active === w.room ? active : null;
      flight = walking ? w.flight : -1;
      storey = walking ? w.storey : 0;
      climbZ = walking ? w.climbZ : 0;
      var stair = stairAt(from.x, from.z);
      if (stair) {
        var distance = Math.hypot(pos.x - from.x, pos.z - from.z);
        var limit = Math.min(0.76, stair.run / 0.34) * ms / 1000;
        if (distance > limit) {
          pos.x = from.x + (pos.x - from.x) * limit / distance;
          pos.z = from.z + (pos.z - from.z) * limit / distance;
        }
      }
      RC.player.stopAtWalls(from, pos);
      var remote = walking;
      w.room = active;
      w.flight = flight;
      w.storey = storey;
      w.climbZ = climbZ;
      var floor = floorAt(pos.x, pos.z);
      return floor === null ? RC.car.groundHeight(pos.x, pos.z) : floor;
    } finally {
      active = saved[0]; walking = saved[1]; flight = saved[2]; storey = saved[3]; climbZ = saved[4];
      if (remote && remote !== walking) storeys(remote);
      if (walking) storeys(walking);
    }
  }

  function floorAt(x, z) {
    if (active) {
      if (upstairs(active)) {
        var st = stairsOf(active), f = flight >= 0 && st.flights[flight];
        return active.shell.userData.floorY + (f ?
          RC.models.houseStairs.walkY(f, toHome(active, x, z).z) : st.levels[storey]);
      }
      var on = beds(active), at = on && toHome(active, x, z);
      var bed = at && on.sample(at.x, at.z);
      return active.shell.userData.floorY + (bed ? bed.height : 0);
    }
    var home = nearest(x, z, 10);
    if (!home) return null;
    if (!ray) ray = new THREE.Raycaster();
    ray.set(new THREE.Vector3(x, 0.4, z), new THREE.Vector3(0, -1, 0));
    ray.far = 0.4;
    var hit = ray.intersectObject(home.shell.levels[0].object, true)[0];
    return hit ? hit.point.y : null;
  }

  function cameraRoom(pos, x, z, far) {
    var home = active || nearest(pos.x, pos.z, 16);
    if (!home) return far;
    var a = toHome(home, pos.x, pos.z), b = toHome(home, pos.x + x, pos.z + z);
    var ux = b.x - a.x, uz = b.z - a.z, len = Math.hypot(ux, uz) || 1;
    var best = far, open = home.inside && door(home).angle > 0.02;
    var boxes = home.inside ? data(home).colliders : home.walls;
    function hit(c, grow) {
      var t0 = 0, t1 = best;
      [[a.x, ux / len, c.x0 - grow, c.x1 + grow], [a.z, uz / len, c.z0, c.z1]].forEach(function (s) {
        if (Math.abs(s[1]) < 1e-6) {
          if (s[0] < s[2] || s[0] > s[3]) t1 = -1;
          return;
        }
        var n = (s[2] - s[0]) / s[1], m = (s[3] - s[0]) / s[1];
        t0 = Math.max(t0, Math.min(n, m));
        t1 = Math.min(t1, Math.max(n, m));
      });
      if (t0 <= t1) best = t0;
    }
    for (var i = 0; i < boxes.length; i++) {
      var c = boxes[i];
      /* keep the picture clear of the door posts */
      /* on a flight he stands inside the stairs' own box: it would pull
         the sights back into his head */
      if (c.stairs && flight >= 0 && home === walking) continue;
      if (c.top >= TALL || c.stairs) hit(c, open && c.z1 === home.front.z ? 0.08 : 0);
    }
    /* The cottage's two 17 cm porch posts sit outside the wall boxes.
       Ease in over the shoulder of the sightline before a post crosses
       the player, so grazing a corner cannot snap the camera forward. */
    if (home.kind === 'cottage') {
      var dz = home.front.z + 1.45 - a.z;
      for (var side = -1; side <= 1; side += 2) {
        var dx = home.front.x + side * 1.2 - a.x;
        var along = (dx * ux + dz * uz) / len;
        if (along <= 0 || along - 0.22 >= best) continue;
        var across = Math.abs(dx * uz - dz * ux) / len;
        if (across >= 0.55) continue;
        var k = Math.max(0, (across - 0.2) / 0.35);
        best += (along - 0.22 - best) * (1 - k * k * (3 - 2 * k));
      }
    }
    if (home.inside && !upstairs(home)) {
      var shut = home.front, angle = door(home).angle;
      for (var t = 0.1; t < best; t += 0.08) {
        if (Math.abs(a.z + uz / len * t - shut.z) < 1.1 &&
            leafDistance(home, angle, a.x + ux / len * t, a.z + uz / len * t) < 0.07) best = t;
      }
    }
    return Math.max(0, best);
  }

  /* ---- the hint line; phones have the Enter button instead ---- */

  /* From outside only the doorway shows the room: what the camera cannot
     see through it is moved to a layer nobody draws. Layers, so that what
     is hidden for other reasons (things taken) stays as it is. */
  var UNSEEN = 31;
  var view = null, bounds = null, point = [];

  function drawn(o, on) {
    o.layers.set(on ? 0 : UNSEEN);
  }

  function throughDoor(home, outside) {
    var camera = RC.camera && RC.camera.camera;
    var front = home.front, floor = home.shell.userData.floorY;
    var eye = outside && camera ? home.shell.worldToLocal(camera.position.clone()) : null;
    /* near the door, or past it, the view is wide: draw it all */
    if (!eye || eye.z < front.z + 1) {
      if (home.culled) home.inside.traverse(function (o) { if (o.isMesh) drawn(o, true); });
      home.culled = false;
      return;
    }
    if (!view) {
      view = new THREE.Frustum();
      bounds = new THREE.Box3();
      for (var i = 0; i < 6; i++) point.push(new THREE.Vector3());
    }
    /* the opening, generously: the camera moves on before this is drawn */
    var half = LEAF / 2 + 0.5, low = floor - 0.4, high = floor + 2.6;
    var corner = [[-half, low], [half, low], [half, high], [-half, high]].map(function (c, n) {
      return home.shell.localToWorld(point[n].set(front.x + c[0], c[1], front.z));
    });
    var from = camera.position;
    /* a point seen through the middle of it, to turn the planes inward */
    var beyond = home.shell.localToWorld(point[4].set(front.x, floor + 1, front.z));
    beyond.multiplyScalar(1.5).addScaledVector(from, -0.5);
    view.planes.forEach(function (plane, n) {
      if (n < 4) plane.setFromCoplanarPoints(from, corner[n], corner[(n + 1) % 4]);
      else plane.setFromCoplanarPoints(corner[0], corner[1], corner[2]);
      if (plane.distanceToPoint(beyond) < 0) plane.negate();
    });
    home.inside.traverse(function (o) {
      if (!o.isMesh) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      drawn(o, view.intersectsBox(bounds.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)));
    });
    home.culled = true;
  }

  function update() {
    var ps = RC.player && RC.player.state;
    var playing = !RC.app || RC.app.getState() === 'play';
    if (playing) swingDoor();
    if (waiting && (!ps || ps.mode !== 'foot' || RC.player.down)) waiting = null;
    active = ps && ps.mode === 'foot' && ps.pos ? locate(ps.pos.x, ps.pos.z) : null;
    if (walking && active !== walking) {
      var left = walking;
      reset();
      storeys(left);
    }
    if (active) storeys(active);
    if (RC.interiorDoors) RC.interiorDoors.update(active);
    if (ps && !RC.player.down && playing) {
      var pos = ps.mode === 'foot' ? ps.pos : RC.car.state.pos;
      var home = active || waiting;
      if (!home && pos) {
        var distance = 32 * 32;
        for (var i = 0; i < list.length; i++) {
          var d = list[i].shell.position.distanceToSquared(pos);
          if (d < distance) { distance = d; home = list[i]; }
        }
      }
      if (home && !(waiting && home.inside)) prepare(home);
      if (waiting && waiting.inside) {
        var asked = waiting;
        waiting = null;
        toggle(asked);
      }
    }
    /* the room shows through an open doorway, from either side */
    list.forEach(function (h) {
      /* a house partly down shows its cut-open copy (building-damage.js) */
      var down = !!RC.buildingDamage && RC.buildingDamage.fallen(h.shell);
      if (h.inside && down) h.inside.visible = false;
      else if (h.inside) h.inside.visible = h === active || (door(h).angle > 0.001 && !!ps && !!ps.pos &&
        h.shell.position.distanceToSquared(ps.mode === 'foot' ? ps.pos : RC.car.state.pos) < 60 * 60);
      if (h.inside) throughDoor(h, h.inside.visible && h !== active);
      /* behind the glass there are always rooms: simple ones wherever the
         furnished ones are not drawn */
      if (h.shell.userData.rooms) h.shell.userData.rooms(
        down ? !RC.buildingDamage.furnished(h.shell) : !(h.inside && h.inside.visible),
        !(h.inside && h.inside.visible && h.upper && h.upper.some(function (g) { return g && g.visible; })));
      /* the plaque marks a shut door from the street */
      if (h.sign) h.sign.visible = h !== active && door(h).angle < 0.05 && !down;
    });
    var on = ps && ps.pos && ps.mode === 'foot' && !RC.player.down && !RC.player.touch() &&
      playing && !(RC.weapons && RC.weapons.state.aiming);
    var a = on ? action(ps.pos) : null;
    if (!hintEl) {
      if (!a) return;
      hintEl = document.createElement('div');
      hintEl.className = 'shop-msg';
      hintEl.style.top = '80%';
      document.body.appendChild(hintEl);
    }
    hintEl.style.display = a ? '' : 'none';
    if (a && hintEl.textContent !== a.hint) hintEl.textContent = a.hint;
  }

  return {
    remoteStep: remoteStep,
    add: add, list: list, action: action, move: move, press: press, clearHead: clearHead, narrow: narrow, floorAt: floorAt,
    data: data, height: height, ceiling: ceiling, stairView: stairView, stairAt: stairAt,
    upstairs: function () { return !!active && upstairs(active); },
    cameraRoom: cameraRoom, depth: depth, threshold: threshold, fromFront: fromFront, update: update, clear: clear,
    get active() { return active; }
  };
})();
