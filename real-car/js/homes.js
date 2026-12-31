/* Real Car — homes: the four houses the player can walk into.
 *
 * RC.homes = {
 *   add(id, kind, shell)   placement.js hands in each house it has set down;
 *                    id is "x,z" of the place, the same after a reload
 *   list             [{ id, kind, shell, inside }], inside is null until
 *                    preparation finishes
 *   active           the one he is in, or null
 *   busy             true while passing through the door
 *   action(pos)      what the enter key does here: { text, hint, run } or null
 *   move(from, pos)  keeps a step out of walls and furniture; changes pos.
 *                    Walking out through the front door leaves the house
 *   floorAt(x, z)    height of a floor, porch or doorstep there, or null
 *   cameraRoom(pos, x, z, far)   clear metres from him towards x, z, at most
 *                    far, before a wall of the room or of a home beside him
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

  var REACH = 1.2;         /* m before the door */
  var AWAY = 1.9;          /* m from the door after passing it: room for the camera */
  var BODY = 0.22;         /* m, half his width */
  var STEP = 0.1;          /* m, no wall is thinner than two of these */
  var TALL = 1.9;          /* m, what is as high as this blocks the view */
  var DARK_MS = 220;
  var SWING_MS = 650;      /* the front door opens or shuts */

  var list = [];
  var active = null;
  var timer = 0;
  var preparing = null, entering = null;
  var curtain = null, hintEl = null;
  var swing = null;        /* the door on the move */
  var ray = null;

  function add(id, kind, shell) {
    var plan = shell.userData.plan, o = plan.outline;
    /* the outer walls as boxes; the farmhouse has a wing beside its porch */
    var walls = o.length === 4 ? [box(o[3], o[1])] : [box(o[5], o[1]), box([o[2][0], o[4][1]], o[3])];
    shell.updateMatrixWorld(true);
    list.push({ id: id, kind: kind, shell: shell, inside: null, front: plan.front, walls: walls });
    if (RC.models.houseMarker && shell.userData.door) {
      shell.userData.door.add(RC.models.houseMarker());
    }
  }

  function box(a, b) { return { x0: a[0], z0: a[1], x1: b[0], z1: b[1], top: 3 }; }

  function toHome(home, x, z) { return home.shell.worldToLocal(new THREE.Vector3(x, 0, z)); }
  function toWorld(home, x, z) { return home.shell.localToWorld(new THREE.Vector3(x, 0, z)); }

  function nearest(x, z, far) {
    for (var i = 0; i < list.length; i++) {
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

  function enter(home) {
    if (!home.inside) {
      entering = home;
      setTimeout(prepareEntry, 0, home);
      return;
    }
    if (swing || timer) return;
    sound('doorOpen');
    home.inside.visible = true;        /* the room shows through the doorway */
    swingTo(home, door(home).maxAngle, function () {
      pass(function () { goIn(home); }, true);
    });
  }

  function door(home) { return home.shell.userData.frontDoor; }

  function swingTo(home, to, then) {
    swing = { home: home, from: door(home).angle, to: to, at: performance.now(), then: then };
  }

  function swingDoor() {
    if (!swing) return;
    var t = Math.min(1, (performance.now() - swing.at) / SWING_MS), s = swing;
    door(s.home).angle = s.from + (s.to - s.from) * t * t * (3 - 2 * t);
    if (t < 1) return;
    swing = null;
    s.then();
  }

  /* Drop a door on the move and shut it: nobody is going through. */
  function shut(home) {
    swing = null;
    if (!home) return;
    door(home).angle = 0;
    if (home !== active && home.inside) home.inside.visible = false;
  }

  function pass(run, quiet) {
    if (timer) return;
    if (!curtain) {
      curtain = document.createElement('div');
      curtain.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;z-index:9;' +
        'pointer-events:none;transition:opacity ' + DARK_MS / 1000 + 's';
      document.body.appendChild(curtain);
    }
    if (!quiet) sound('doorOpen');
    curtain.style.opacity = 1;
    timer = setTimeout(function () {
      timer = 0;
      var ps = RC.player.state;
      if (ps.mode === 'foot' && !RC.player.down && (!RC.app || RC.app.getState() === 'play')) {
        run();
        if (!swing) sound('doorClose');
      } else list.forEach(function (home) {
        if (home !== active && door(home).angle) shut(home);
      });
      requestAnimationFrame(function () { curtain.style.opacity = 0; });
    }, DARK_MS + 30);
  }

  function goIn(home) {
    var gone = RC.loot ? RC.loot.taken(home.id) : [];
    home.inside.userData.valuables.forEach(function (v, i) { v.object.visible = gone.indexOf(i) < 0; });
    home.inside.visible = true;
    active = home;
    door(home).angle = 0;
    RC.player.place(toWorld(home, home.front.x, home.front.z - AWAY), home.shell.rotation.y);
  }

  function goOut() {
    var home = active;
    clear();
    RC.player.place(toWorld(home, home.front.x, home.front.z + AWAY), home.shell.rotation.y + Math.PI);
    /* it falls shut behind him */
    home.inside.visible = true;
    door(home).angle = door(home).maxAngle;
    swingTo(home, 0, function () {
      home.inside.visible = false;
      sound('doorClose');
    });
  }

  function clear() {
    list.forEach(function (home) {
      if (door(home).angle) { door(home).angle = 0; if (home.inside) home.inside.visible = false; }
    });
    swing = null;
    if (active) active.inside.visible = false;
    active = entering = null;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
      curtain.style.opacity = 0;
    }
  }

  function action(pos) {
    if (timer || entering || swing) return null;
    var home = active || nearest(pos.x, pos.z, 12);
    if (!home) return null;
    var at = toHome(home, pos.x, pos.z), off = at.z - home.front.z;
    if (Math.abs(at.x - home.front.x) > 0.9) return null;
    if (active) {
      return off > -REACH ? { text: 'Leave', hint: 'Press F to go out', run: function () { pass(goOut); } } : null;
    }
    return off > 0 && off < REACH + BODY ?
      { text: 'Enter', hint: 'Press F to go in', run: function () { enter(home); } } : null;
  }

  /* ---- walls and floors ---- */

  function blocked(boxes, x, z) {
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (x > b.x0 - BODY && x < b.x1 + BODY && z > b.z0 - BODY && z < b.z1 + BODY) return true;
    }
    return false;
  }

  /* Small steps, x and z one after the other, so he slides along a wall.
     Whoever stands in one already may walk on: he must get out again. */
  function move(from, pos) {
    var home = active || nearest(pos.x, pos.z, 12);
    if (!home) return;
    var boxes = active ? active.inside.userData.colliders : home.walls;
    var a = toHome(home, from.x, from.z), b = toHome(home, pos.x, pos.z);
    var n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP));
    var dx = (b.x - a.x) / n, dz = (b.z - a.z) / n, x = a.x, z = a.z;
    for (var i = 0; i < n; i++) {
      var stuck = blocked(boxes, x, z);
      if (stuck || !blocked(boxes, x + dx, z)) x += dx;
      if (stuck || !blocked(boxes, x, z + dz)) z += dz;
    }
    if (active && z > home.front.z - 0.3) {
      z = home.front.z - 0.3;
      pass(goOut);
    }
    var p = toWorld(home, x, z);
    pos.x = p.x;
    pos.z = p.z;
  }

  function floorAt(x, z) {
    if (active) return active.shell.userData.floorY;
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
    var best = far, boxes = active ? active.inside.userData.colliders : home.walls;
    /* the front door is a gap for him, not for the view */
    if (active && uz > 0) best = Math.min(best, (active.front.z - 0.2 - a.z) / (uz / len));
    for (var i = 0; i < boxes.length; i++) {
      var c = boxes[i];
      if (c.top < TALL) continue;
      var t0 = 0, t1 = best;
      [[a.x, ux / len, c.x0, c.x1], [a.z, uz / len, c.z0, c.z1]].forEach(function (s) {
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
    return Math.max(0, best);
  }

  /* ---- the hint line; phones have the Enter button instead ---- */

  function update() {
    var ps = RC.player && RC.player.state;
    swingDoor();
    if (entering && (!ps || ps.mode !== 'foot' || RC.player.down)) entering = null;
    if (ps && !RC.player.down && (!RC.app || RC.app.getState() === 'play')) {
      var pos = ps.mode === 'foot' ? ps.pos : RC.car.state.pos;
      var home = active || entering;
      if (!home && pos) {
        var distance = 32 * 32;
        for (var i = 0; i < list.length; i++) {
          var d = list[i].shell.position.distanceToSquared(pos);
          if (d < distance) { distance = d; home = list[i]; }
        }
      }
      if (home && !(entering && home.inside)) prepare(home);
      if (entering && entering.inside) {
        entering = null;
        enter(home);
      }
    }
    var on = ps && ps.pos && ps.mode === 'foot' && !RC.player.down && !RC.player.touch() &&
      (!RC.app || RC.app.getState() === 'play') && !(RC.weapons && RC.weapons.state.aiming);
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
    add: add, list: list, action: action, move: move, floorAt: floorAt,
    cameraRoom: cameraRoom, update: update, clear: clear,
    get active() { return active; },
    get busy() { return !!(timer || entering || (swing && !active)); }
  };
})();
