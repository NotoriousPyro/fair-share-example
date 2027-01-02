/* Real Car — js/models/structural-contact.js: what a falling section hits on
 * its way: vehicles on the move and other sections still falling.
 *
 * RC.structuralContact = {
 *   vehicles() -> list        who can be hit this frame, where they end it
 *   vehicle(b, v, lag, solver) -> v's speed over the ground, or null when b
 *                             does not touch it. lag: s before the end of
 *                             the frame that b is at, so that a slow frame
 *                             does not carry a car past what falls on it
 *   piece(a, b, solver) -> true when a lies in b; the two push each other
 * }
 * a and b are bodies of js/structural-debris.js: { at, q, half, points, v, w }.
 * solver: { give(b, r, n) how far turning lets b yield at r along n,
 *           push(b, r, dv) the change of speed dv, felt at r } */
window.RC = window.RC || {};
RC.structuralContact = (function () {
  'use strict';

  var DENSITY = 1800;           /* kg/m3 of masonry */
  var LIGHTEST = 5, HEAVIEST = 6000;   /* kg: a box is more air than a section */
  var BOUNCE = 0.18, GRIP = 0.7;
  var SILL = 0.2;               /* m of a car's height that is open under it */
  var MOST_PUSH = 5;            /* m/s one section can change a vehicle's speed */
  var DENT = 2;                 /* m/s of change that shows on the bodywork */
  var MOST_OUT = 0.12;          /* m a section is moved out of another a step */

  function massOf(b) {
    return Math.min(HEAVIEST, Math.max(LIGHTEST, 8 * b.half.x * b.half.y * b.half.z * DENSITY));
  }

  /* is the world point p inside b's box? then the way out of it, and how deep */
  function inside(b, p) {
    var l = p.clone().sub(b.at).applyQuaternion(b.q.clone().invert()), best = null;
    ['x', 'y', 'z'].some(function (axis) {
      var deep = b.half[axis] - Math.abs(l[axis]);
      if (deep <= 0) return !(best = null);
      if (!best || deep < best.depth) best = { depth: deep, axis: axis, way: Math.sign(l[axis]) || 1 };
    });
    if (!best) return null;
    best.normal = new THREE.Vector3();
    best.normal[best.axis] = best.way;
    best.normal.applyQuaternion(b.q);
    return best;
  }

  function corners(b) {
    return b.points.map(function (p) { return p.clone().applyQuaternion(b.q).add(b.at); });
  }

  /* how fast the point of b at r from its middle moves */
  function speedAt(b, r) { return b.w.clone().cross(r).add(b.v); }

  /* ---- vehicles ---- */

  function vehicles() {
    var car = RC.car;
    if (!car || !car.contactVehicles) return [];
    return car.contactVehicles().map(function (v) {
      /* the way it came this frame, which a blow does not change */
      v.came = { x: v.vx, z: v.vz };
      return v;
    });
  }

  /* the deepest contact of b with the box of v at (x, z): points of either
     in the other, as a wide slab can lie on a roof with no corner over it */
  function touching(b, v, x, z) {
    var reach = Math.hypot(v.hx, v.hz) + b.half.length();
    if (Math.hypot(b.at.x - x, b.at.z - z) > reach || b.at.y - b.half.length() > v.y + v.height) return null;
    var sin = Math.sin(v.heading), cos = Math.cos(v.heading), best = null;
    var low = v.y + SILL, top = v.y + v.height;
    function keep(at, normal, depth) {
      if (!best || depth > best.depth) best = { at: at, normal: normal, depth: depth };
    }
    corners(b).forEach(function (p) {
      var dx = p.x - x, dz = p.z - z, side = dx * cos - dz * sin, along = dx * sin + dz * cos;
      var aside = v.hx - Math.abs(side), ahead = v.hz - Math.abs(along), under = top - p.y;
      if (aside <= 0 || ahead <= 0 || under <= 0 || p.y < low) return;
      var least = Math.min(aside, ahead, under);
      var normal = least === under ? new THREE.Vector3(0, 1, 0) : least === aside ?
        new THREE.Vector3(cos, 0, -sin).multiplyScalar(Math.sign(side) || 1) :
        new THREE.Vector3(sin, 0, cos).multiplyScalar(Math.sign(along) || 1);
      keep(p, normal, least);
    });
    for (var i = -1; i <= 1; i++) {
      for (var j = -1; j <= 1; j++) {
        var side = i * v.hx, along = j * v.hz;
        var roof = new THREE.Vector3(x + side * cos + along * sin, top, z - side * sin + along * cos);
        var hit = inside(b, roof);
        /* from the car into the section is back along the way out of it */
        if (hit) keep(roof, hit.normal.negate(), hit.depth);
      }
    }
    return best;
  }

  /* the dents and the damage of a section's first hard touch */
  function harm(v, hit, change) {
    if (RC.car.crash) RC.car.crash(v.mesh, change * 2);   /* as between two cars */
    if (change * 2 < DENT) return;
    if (RC.vehicleDamage) {
      RC.vehicleDamage.hit(v.mesh, hit.at, { x: -hit.normal.x, z: -hit.normal.z }, change * 2);
    }
    if (RC.audio && RC.audio.crash) RC.audio.crash(Math.min(1, change / 6));
  }

  function vehicle(b, v, lag, solver) {
    var hit = touching(b, v, v.x - v.came.x * lag, v.z - v.came.z * lag);
    if (!hit) return null;
    var n = hit.normal, r = hit.at.clone().sub(b.at), mass = massOf(b);
    var rel = speedAt(b, r).sub(new THREE.Vector3(v.vx, 0, v.vz)), closing = -rel.dot(n);
    b.at.addScaledVector(n, Math.min(hit.depth, MOST_OUT));
    var speed = Math.hypot(v.came.x, v.came.z);
    if (closing <= 0) return speed;
    var flat = n.x * n.x + n.z * n.z;   /* a car does not yield downwards */
    var j = closing * (1 + BOUNCE) / ((1 + solver.give(b, r, n)) / mass + flat / v.mass);
    var slide = rel.addScaledVector(n, closing), sliding = slide.length();
    var impulse = n.clone().multiplyScalar(j);
    if (sliding > 1e-4) impulse.addScaledVector(slide, -Math.min(GRIP * j, sliding * mass) / sliding);
    solver.push(b, r, impulse.clone().divideScalar(mass));
    var used = b.pushed.get(v.mesh) || 0;
    var back = new THREE.Vector3(-impulse.x / v.mass, 0, -impulse.z / v.mass).clampLength(0, MOST_PUSH - used);
    b.pushed.set(v.mesh, used + back.length());
    if (back.lengthSq() > 0) RC.car.contactPush(v, back.x, back.z);
    if (!b.harmed.has(v.mesh)) {
      b.harmed.add(v.mesh);
      harm(v, hit, j / v.mass);
    }
    return speed;
  }

  /* ---- one section and another ---- */

  function piece(a, b, solver) {
    if (a.at.distanceTo(b.at) > a.half.length() + b.half.length()) {
      a.apart.add(b);
      return false;
    }
    var hit = null, at = null;
    corners(a).forEach(function (p) {
      var found = inside(b, p);
      if (found && (!hit || found.depth > hit.depth)) { hit = found; at = p; }
    });
    if (!hit) { a.apart.add(b); return false; }
    /* what broke apart together starts inside one another: that is no blow */
    if (!a.apart.has(b)) return false;
    var n = hit.normal, ra = at.clone().sub(a.at), rb = at.clone().sub(b.at);
    var ma = massOf(a), mb = massOf(b), closing = -speedAt(a, ra).sub(speedAt(b, rb)).dot(n);
    a.at.addScaledVector(n, Math.min(hit.depth, MOST_OUT) * mb / (ma + mb));
    b.at.addScaledVector(n, -Math.min(hit.depth, MOST_OUT) * ma / (ma + mb));
    if (closing <= 0) return true;
    var j = closing * (1 + BOUNCE) / ((1 + solver.give(a, ra, n)) / ma + (1 + solver.give(b, rb, n)) / mb);
    solver.push(a, ra, n.clone().multiplyScalar(j / ma));
    solver.push(b, rb, n.clone().multiplyScalar(-j / mb));
    return true;
  }

  return { vehicles: vehicles, vehicle: vehicle, piece: piece };
})();
