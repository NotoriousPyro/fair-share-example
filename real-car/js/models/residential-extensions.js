/* Real Car — js/models/residential-extensions.js: what stands out from a house
 * wall and can be knocked off it on its own. So far the bay windows: a hard
 * enough blow at one takes it off in one piece, as it was built, glass and
 * all, and leaves the wall and the rest of the house standing.
 *
 * RC.residentialExtensions.hit(home, contact, joules)  a blow at the world
 *   point { x, z }; true if something came off
 * .blast(home, point, radius, joules)  an explosion at a world point
 * .update(dt)  what is falling     .clear(home)  forgets it, or all
 *   (building-damage puts the drawn geometry back itself) */
window.RC = window.RC || {};
RC.residentialExtensions = (function () {
  'use strict';

  var BAY_J = 40000;                /* a car at about 8 m/s */
  var REACH = 0.9;                  /* m, how near a car's contact point counts */
  var UNDER = 0.55, OVER = 0.3;     /* m, its brackets below and roof above */
  var SIDE = 0.25;                  /* m, sill and roof past the window's sides */
  var GRAVITY = 9.8, TIP = Math.PI / 2, TIP_SPEED = 2.2;   /* rad, rad/s² */
  var fallen = new Map();           /* home -> its bay, once it is off */

  function bayOf(home) { return home && home.userData.bayAt; }

  function world(home, x, y, z) {
    home.updateWorldMatrix(true, false);
    return home.localToWorld(new THREE.Vector3(x, y, z));
  }

  function detach(home) {
    var bay = bayOf(home);
    if (!bay || fallen.has(home)) return false;
    var half = bay.w / 2 + SIDE, low = bay.y0 - UNDER;
    /* from a hair behind the wall's face: the backs of its boards lie on it */
    var taken = RC.buildingDamage.fold(home, 'bay',
      [bay.x - half, bay.x + half, low, bay.y1 + OVER, bay.z - 0.005, bay.z + bay.out + SIDE]);
    if (!taken) return false;
    var piece = new THREE.Group(), front = 0;
    taken.meshes.forEach(function (m) {
      m.geometry.translate(-bay.x, -low, -bay.z);
      m.geometry.computeBoundingBox();
      front = Math.max(front, m.geometry.boundingBox.max.z);
      var mesh = new THREE.Mesh(m.geometry, m.material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.weaponEffect = true;
      piece.add(mesh);
    });
    piece.position.copy(world(home, bay.x, low, bay.z));
    var turn = home.getWorldQuaternion(new THREE.Quaternion());
    piece.quaternion.copy(turn);
    RC.core.scene.add(piece);
    fallen.set(home, { piece: piece, turn: turn, out: front, tip: 0, spin: 0, drop: 0 });
    if (RC.impactDebris) {
      var face = new THREE.Vector3(0, 0, 1).applyQuaternion(turn);
      RC.impactDebris.emit('timber', world(home, bay.x, bay.y0, bay.z + bay.out), face, 14);
    }
    return true;
  }

  function hit(home, contact, joules) {
    var bay = bayOf(home);
    if (!bay || joules < BAY_J) return false;
    home.updateWorldMatrix(true, false);
    var at = home.worldToLocal(new THREE.Vector3(contact.x, home.position.y, contact.z));
    if (Math.abs(at.x - bay.x) > bay.w / 2 + REACH || Math.abs(at.z - bay.z) > bay.out + REACH) return false;
    return detach(home);
  }

  function blast(home, point, radius, joules) {
    var bay = bayOf(home);
    if (!bay) return false;
    var away = world(home, bay.x, (bay.y0 + bay.y1) / 2, bay.z + bay.out).distanceTo(point);
    var near = Math.max(0, 1 - away / radius);
    return joules * near * near >= BAY_J && detach(home);
  }

  /* It topples out from the wall as it drops, and lies flat on its front:
     stopped short of that it would stand on one edge with nothing under it. */
  function update(dt) {
    var lean = new THREE.Quaternion(), along = new THREE.Vector3(1, 0, 0);
    fallen.forEach(function (f) {
      var p = f.piece.position;
      if (f.landed) return;
      f.spin += TIP_SPEED * dt;
      f.tip = Math.min(TIP, f.tip + f.spin * dt);
      f.drop += GRAVITY * dt;
      /* its front bottom edge is what meets the ground */
      var floor = RC.car.groundHeight(p.x, p.z) + f.out * Math.sin(f.tip);
      p.y = Math.max(floor, p.y - f.drop * dt);
      f.piece.quaternion.copy(f.turn).multiply(lean.setFromAxisAngle(along, f.tip));
      f.landed = p.y === floor && f.tip === TIP;
    });
  }

  function clear(only) {
    fallen.forEach(function (f, home) {
      if (only && home !== only) return;
      fallen.delete(home);
      if (f.piece.parent) f.piece.parent.remove(f.piece);
      f.piece.children.forEach(function (m) { m.geometry.dispose(); });
    });
  }

  return { hit: hit, blast: blast, update: update, clear: clear };
})();
