/* Real Car — js/helicopter-controls.js: how a helicopter answers its
 * controls. js/flight.js moves it and handles what it runs into, and what a
 * broken rotor does to it.
 *
 * RC.helicopterControls.fly(c, k, dt, hurt)  one step; returns the climb in
 * m/s. k is what js/flight-dynamics.js takes; hurt(c, damage, dt) is called
 * for a damaged rotor before the controls act. */
window.RC = window.RC || {};
RC.helicopterControls = (function () {
  'use strict';

  var G = 9.81, CEILING = 160;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function toward(v, want, step) { return v < want ? Math.min(want, v + step) : Math.max(want, v - step); }

  /* A key is all or nothing, so its pull comes on in a fifth of a second
     and goes a little quicker; a stick says for itself how far. */
  function command(c, k, dt) {
    var keys = k.keys || 0;
    if (keys * c.keyTurn < 0) c.keyTurn = 0;
    c.keyTurn = toward(c.keyTurn || 0, keys, (keys ? 5 : 6) * dt);
    return clamp(c.keyTurn + (k.stick || 0), -1, 1);
  }

  function fly(c, k, dt, hurt) {
    var p = c.mesh.position, turn = command(c, k, dt);
    c.power = 1;
    var previousClimb = c.climb, damage = c.mesh.userData.rotorDamage;
    var up = c.spin > 0.9 && (!damage || damage.lift > 0.75);
    if (damage) hurt(c, damage, dt);
    c.climb = toward(c.climb, up && k.up && p.y < CEILING ? 6 * (damage ? damage.lift : 1) : k.down ? -3.5 : up ? 0 : -2, 7 * dt);
    if (c.grounded && c.climb > 0.5) c.grounded = false;
    if (c.grounded) {
      c.climb = Math.max(0, c.climb);
      c.speed = c.pitch = c.roll = 0;
      return 0;
    }
    if (damage && damage.failed) {
      /* no control left: it keeps its way, rolls over and drops */
      c.climb = Math.max(-32, previousClimb - G * dt);
      c.pitch = toward(c.pitch, -0.55, 0.5 * dt);
      c.roll = toward(c.roll, c.lean > 0 ? 1.2 : -1.2, 0.8 * dt);
    } else {
      var go = k.more ? 30 : k.less ? -8 : 0;
      c.speed = toward(c.speed, go, (go ? 6 : 8) * dt);
      c.yaw -= clamp(turn + (k.yaw || 0), -1, 1) * 0.9 * dt;
      c.pitch = toward(c.pitch, (k.more ? -0.16 : k.less ? 0.13 : 0) + c.nod, 0.3 * dt);
      c.roll = toward(c.roll, c.lean - turn * 0.18 * Math.min(1, Math.abs(c.speed) / 12), 0.5 * dt);
    }
    return c.climb;
  }

  return { fly: fly };
})();
