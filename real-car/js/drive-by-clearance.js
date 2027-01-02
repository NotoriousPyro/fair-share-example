/* Real Car — js/drive-by-clearance.js: where the driver can put the gun out of
 * the window without the barrel or the round meeting their own car: its
 * pillars, roof, door, mirror or a pane still up.
 *
 * RC.driveByClearance = {
 *   find(mesh, window, dir, reach, barrel)
 *     mesh    the car     window  the middle of the window (world)
 *     dir     the aim     reach   m the grip is out along it
 *     barrel  m from grip to muzzle
 *     -> { out, up } m to move the grip, out of the car and up, or null when
 *        no position of the arm is clear
 *   grip(mesh, window, dir, reach, move) -> the world place of the grip
 * } */
window.RC = window.RC || {};
RC.driveByClearance = (function () {
  'use strict';

  /* the easiest on the arm first */
  var MOVES = [[0, 0], [0.12, 0], [0.24, 0], [0.12, -0.08], [0.24, 0.08], [0.18, 0.18]];
  var SIGHT = 4;                    /* m of the round's way: past its own nose or tail */
  var STALE = 15;                   /* calls an answer is kept: glass moves, panels tear */
  var ray = null, last = null;

  /* the car's own surfaces, not what flashes or sits on it */
  function surfaces(mesh) {
    var list = [];
    (function add(o) {
      if (!o.visible || o.userData.weaponEffect) return;
      if (o.isMesh) list.push(o);
      o.children.forEach(add);
    })(mesh);
    return list;
  }

  function grip(mesh, window_, dir, reach, move) {
    /* the driver sits on the car's left; roll and pitch go with the car */
    var out = new THREE.Vector3(-1, 0, 0).transformDirection(mesh.matrixWorld);
    var up = new THREE.Vector3(0, 1, 0).transformDirection(mesh.matrixWorld);
    return window_.clone().addScaledVector(dir, reach)
      .addScaledVector(out, move.out).addScaledVector(up, move.up);
  }

  /* is there nothing of the car between the two points; `through` leaves
     out what the arm may pass */
  function open(list, from, to, through) {
    var way = to.clone().sub(from), length = way.length();
    ray.set(from, way.divideScalar(length));
    ray.far = length;
    return ray.intersectObjects(list, false).every(function (hit) { return through && through(hit); });
  }

  /* A cab's glass is part of its skin and never rolls down
     (js/models/vehicle-glass.js): the arm goes out through it. A window
     that can roll and is still up, or cracked, is in the way. */
  function paneOfCab(list) {
    var rolls = list.some(function (o) {
      var rolled = o.geometry.userData.rolledLeft;
      return !!rolled && rolled.at.length > 0;
    });
    return rolls ? null : function (hit) { return [].concat(hit.object.material)[0].transparent; };
  }

  function find(mesh, window_, dir, reach, barrel) {
    if (!ray) ray = new THREE.Raycaster();
    mesh.updateWorldMatrix(true, true);
    /* the car's frame is what it was: only the aim in it tells them apart */
    var aim = dir.clone().transformDirection(mesh.matrixWorld.clone().invert());
    if (last && last.mesh === mesh && last.barrel === barrel && ++last.age < STALE &&
        aim.distanceTo(last.aim) < 0.02) return last.found;
    var list = surfaces(mesh), materials = [];
    /* from inside the cab a panel is met from behind */
    list.forEach(function (o) {
      [].concat(o.material).forEach(function (m) { materials.push([m, m.side]); m.side = THREE.DoubleSide; });
    });
    var found = null, through = paneOfCab(list);
    for (var i = 0; i < MOVES.length && !found; i++) {
      var move = { out: MOVES[i][0], up: MOVES[i][1] };
      var hand = grip(mesh, window_, dir, reach, move);
      /* out through the window to the hand, then along the gun and on */
      if (open(list, window_, hand, through) &&
          open(list, hand, hand.clone().addScaledVector(dir, barrel + SIGHT))) found = move;
    }
    /* newest first: a material shared by two parts gets its own side back */
    for (var j = materials.length - 1; j >= 0; j--) materials[j][0].side = materials[j][1];
    last = { mesh: mesh, barrel: barrel, aim: aim, found: found, age: 0 };
    return found;
  }

  return { find: find, grip: grip };
})();
