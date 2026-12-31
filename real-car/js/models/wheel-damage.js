/* Real Car — js/models/wheel-damage.js: what a hard blow does to a wheel
 * (bent suspension, puncture, the wheel torn off) and what that does to the
 * car: how it sits, pulls, grips, drives and stops. The state stays on the
 * car (car.userData.wheelDamage), so it goes with it to whoever drives it.
 *
 * A car is described as { car, body, wheels: [{ x, z, restY, node }] }: the
 * object that carries the state, the sprung part that leans (or null) and the
 * four wheels in the car's own frame (x right, z back).
 *
 * RC.models.wheelDamage.strike(rig, at, speed, rear, most)
 *   a blow at `at` {x, z} (car frame), closing at speed m/s; `rear` for a
 *   car run into from behind, `most` wheels it may lose. Returns
 *   { index, lost } where lost says that wheel has just come off, or null.
 * .effects(car)  null while sound, else { pull, steer, muFront, muRear,
 *   drive, brake, drag, maxSpeed, pitch, roll, heave, lost: [wheels], can }
 * .visual(car)   leans the damaged wheels; call after steering them
 * .pose(rig)     sits a car that is not being driven the way it now stands
 * .repair(car), .clear() */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.wheelDamage = (function () {
  'use strict';

  var FELT = 7, PUNCTURE = 11, TEAR = 15;   /* m/s */
  var FLAT_DROP = 0.08, LOST_DROP = 0.24;
  var damaged = [];

  function stateOf(car) { return car && car.userData && car.userData.wheelDamage; }

  function ensure(rig) {
    var s = stateOf(rig.car);
    if (s) return s;
    s = rig.car.userData.wheelDamage = { rig: null, wheels: rig.wheels.map(function (w) {
      return { x: w.x, z: w.z, restY: w.restY, node: w.node, flat: false, bend: 0, lost: false };
    }), effects: null };
    damaged.push(rig.car);
    return s;
  }

  function work(s) {
    var fx = { pull: 0, steer: 1, muFront: 1, muRear: 1, drive: 1, brake: 1, drag: 0,
      maxSpeed: Infinity, pitch: 0, roll: 0, heave: 0, lost: [], can: true };
    var drop = { left: 0, right: 0, front: 0, back: 0 }, xs = 0, zs = 0, frontLost = 0;
    s.wheels.forEach(function (w) {
      var front = w.z < 0, side = w.x < 0 ? -1 : 1;
      var sag = w.lost ? LOST_DROP : w.flat ? FLAT_DROP : 0;
      drop[side < 0 ? 'left' : 'right'] += sag / 2;
      drop[front ? 'front' : 'back'] += sag / 2;
      fx.heave += sag / 4;
      xs += Math.abs(w.x) / 2;
      zs += Math.abs(w.z) / 2;
      var mu = 1;
      if (w.lost) {
        /* the hub drags on the road */
        fx.lost.push(w);
        fx.pull += side * (front ? 0.075 : 0.035);
        mu = 0.55;
        fx.drag += 3;
        fx.brake *= 0.65;
        fx.maxSpeed = Math.min(fx.maxSpeed, 8);
        /* the front wheels drive and steer */
        fx.drive *= front ? 0.4 : 0.8;
        if (front) { fx.steer *= 0.55; frontLost++; }
      } else {
        if (w.flat) {
          fx.pull += side * (front ? 0.018 : 0.008);
          mu = 0.75;
          fx.drag += 0.7;
          fx.brake *= 0.88;
          fx.maxSpeed = Math.min(fx.maxSpeed, 22);
        }
        fx.pull += side * w.bend * (front ? 0.022 : 0.012);
        fx.brake *= 1 - 0.1 * w.bend;
      }
      if (front) fx.muFront -= (1 - mu) / 1.5;
      else fx.muRear -= (1 - mu) / 1.5;
    });
    fx.pitch = Math.atan2(drop.back - drop.front, zs * 2 || 2.7);
    fx.roll = Math.atan2(drop.left - drop.right, xs * 2 || 1.5);
    if (fx.lost.length >= 2 || frontLost >= 2) {
      fx.can = false;
      fx.drive = 0;
      fx.drag += 3;
    }
    return fx;
  }

  function strike(rig, at, speed, rear, most) {
    if (speed < FELT || !rig || !rig.car || rig.wheels.length !== 4) return null;
    var list = stateOf(rig.car) ? stateOf(rig.car).wheels : rig.wheels;
    var index = -1, near = 2.1, lost = 0;
    list.forEach(function (w, i) {
      if (w.lost) { lost++; return; }
      var d = Math.hypot(w.x - at.x, w.z - at.z);
      if (d < near) { near = d; index = i; }
    });
    /* a bumper takes a blow from behind: only a crushed corner reaches */
    if (index < 0 || (rear && near > 0.65)) return null;
    var s = ensure(rig), w = s.wheels[index];
    var torn = speed >= TEAR && near <= 1.9 && lost < most;
    if (torn) w.lost = true;
    else {
      w.bend = Math.min(1, w.bend + (speed >= PUNCTURE ? (speed - 7) / 8 : 0.25));
      if (speed >= PUNCTURE) w.flat = true;
    }
    s.effects = work(s);
    return { index: index, lost: torn };
  }

  function effects(car) {
    var s = stateOf(car);
    return s ? s.effects : null;
  }

  function visual(car) {
    var s = stateOf(car);
    if (!s) return;
    s.wheels.forEach(function (w) {
      var node = w.node;
      if (!node) return;
      var side = w.x < 0 ? -1 : 1;
      if (node.rotation.order !== 'YXZ') node.rotation.reorder('YXZ');
      /* top leaning in, and pointing a little wide */
      node.rotation.z = side * w.bend * 0.2;
      if (w.z >= 0) node.rotation.y = -side * w.bend * 0.1;
      else node.rotation.y += -side * w.bend * 0.1;
      /* only a wheel that turns inside its node can be squashed */
      if (node.userData.spin) node.scale.y = w.flat ? 0.86 : 1;
    });
  }

  function pose(rig) {
    var s = stateOf(rig.car);
    if (!s || !rig.body) return;
    var fx = s.effects, body = rig.body;
    lower(body, fx.heave);
    body.rotation.set(fx.pitch, 0, fx.roll);
    var cp = Math.cos(fx.pitch), sp = Math.sin(fx.pitch), cr = Math.cos(fx.roll), sr = Math.sin(fx.roll);
    s.wheels.forEach(function (w) {
      if (w.node) w.node.position.y = (w.restY + fx.heave - cp * sr * w.x + sp * w.z) / (cp * cr);
    });
    visual(rig.car);
  }

  /* lets the sprung part down by `by` from where it was built */
  function lower(body, by) {
    if (body.userData.builtAt === undefined) body.userData.builtAt = body.position.y;
    body.position.y = body.userData.builtAt - by;
  }

  function repair(car) {
    var s = stateOf(car);
    if (!s) return;
    s.wheels.forEach(function (w) {
      var node = w.node;
      if (!node) return;
      node.rotation.set(node.rotation.x, 0, 0);
      node.scale.y = 1;
      node.position.y = w.restY;
    });
    delete car.userData.wheelDamage;
    damaged.splice(damaged.indexOf(car), 1);
  }

  function clear() {
    damaged.slice().forEach(repair);
  }

  return { strike: strike, effects: effects, visual: visual, pose: pose, lower: lower,
    repair: repair, clear: clear };
})();
