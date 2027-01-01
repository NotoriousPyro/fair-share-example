/* Real Car — js/flight-dynamics.js: how the aeroplane and the jet answer
 * their controls. js/flight.js moves them and handles what they run into.
 *
 * RC.flightDynamics.wing(c)          the figures of this aircraft
 * RC.flightDynamics.fly(c, k, dt, floor)  one step; returns the climb in m/s
 * c.flaps: 0 up, 1 half, 2 full.
 * k = { more, less, up, down: held; keys: -1, 0, 1 from keys or buttons,
 * stick: -1..1 as far as it is pushed, yaw: pedals -1, 0, 1 } (+1 = right) */
window.RC = window.RC || {};
RC.flightDynamics = (function () {
  'use strict';

  var G = 9.81;
  /* How a fixed wing flies: thrust and drag, the speeds it lifts off and
     stalls at, wheel brakes, bank and roll rate, how tightly a bank turns
     it, the steepest climb and descent, and the sink a landing bears. */
  /* Stalling speeds, clean and with full flaps: the aeroplane's are a Cessna
     Skyhawk's (48 and 40 knots); the jet's are a light jet trainer's scaled
     down to this short runway. loadShare: how much of a turn's g its wing
     takes (the jet's tail and computer spare it most). */
  var PROP = { steer: 9, curve: 1, thrust: 7, drag: 0.0016, top: 58, rotate: 27, stall: 24.7, flapStall: 20.5,
    flapDrag: 0.0012, induced: 0.8, loadShare: 1, brake: 6, airbrake: 1.2,
    bank: 0.6, roll: 1.1, turn: 1, climb: 0.24, sink: -0.11, flare: -0.11, pitch: 0.3, hard: -4.5,
    ceiling: 160, easy: 35, homeBank: 0.75, ahead: 0, grace: 10 };
  var JET = { steer: 18, curve: 1.6, thrust: 15, drag: 0.0021, top: 84, rotate: 34, stall: 31, flapStall: 26,
    flapDrag: 0.0016, induced: 2.2, loadShare: 0.4, brake: 14, airbrake: 5,
    bank: 1.15, roll: 2.6, turn: 1.4, climb: 0.42, sink: -0.17, flare: -0.07, pitch: 0.6, hard: -6,
    ceiling: 230, easy: 48, homeBank: 1.15, ahead: 1.5, grace: 4 };
  function wing(c) { return c.mesh.userData && c.mesh.userData.jet ? JET : PROP; }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function toward(v, want, step) { return v < want ? Math.min(want, v + step) : Math.max(want, v - step); }

  /* A key is all or nothing, so its pull comes on in a quarter of a second
     and goes a little quicker; a stick says for itself how far. */
  function command(c, k, dt) {
    var keys = k.keys || 0;
    if (keys * c.keyTurn < 0) c.keyTurn = 0;
    c.keyTurn = toward(c.keyTurn || 0, keys, (keys ? 4 : 6) * dt);
    return clamp(c.keyTurn + (k.stick || 0), -1, 1);
  }

  function fly(c, k, dt, floor) {
    var w = wing(c), p = c.mesh.position, vy = 0;
    var turn = command(c, k, dt), yaw = k.yaw || 0;
    /* a tap moves the throttle a little, a held key soon runs it through */
    c.powerHeld = k.more || k.less ? (c.powerHeld || 0) + dt : 0;
    c.power = clamp(c.power + ((k.more ? 1 : 0) - (k.less ? 1 : 0)) * (c.powerHeld > 0.4 ? 0.7 : 0.2) * dt, 0, 1);
    if (c.guided) c.flaps = 0;
    var air = RC.flightApproach.forces({ airspeed: c.speed, roll: c.roll, grounded: c.grounded,
      power: c.power, braking: k.less, pull: k.up, push: k.down, guided: c.guided, flaps: c.flaps,
      dt: dt, wing: w, state: c });
    c.buffet = air.buffet;
    c.warned = air.warning;
    c.speed = clamp(c.speed + (Math.pow(c.power, w.curve) * w.thrust - air.drag -
      (c.grounded ? 0 : G * Math.sin(c.pitch))) * dt, 0, w.top);
    if (c.grounded) {
      c.roll = 0;
      c.yaw -= clamp(turn + yaw, -1, 1) * Math.min(c.speed, w.steer) / 12 * dt;
      /* the nose comes up only once there is air enough under the wings */
      c.pitch = toward(c.pitch, k.up && c.speed > w.rotate - 3 ? 0.17 : 0, 0.25 * dt);
      if (c.speed > w.rotate && c.pitch > 0.08) c.grounded = false;
    } else {
      /* the first touch of a key rolls it softly, so a tap is a nudge */
      var soft = k.keys && !k.stick ? 0.35 + 0.65 * Math.abs(c.keyTurn) : 1;
      c.roll = toward(c.roll, -turn * (c.guided ? w.homeBank : w.bank), w.roll * soft * dt);
      c.yaw += (G * Math.tan(c.roll) * w.turn / Math.max(c.speed, 18) - yaw * 0.25) * dt;
      /* a descent it can land from; near the ground a jet flares itself */
      /* with flaps out the flare is gentler still */
      var want = k.up ? w.climb : k.down ? (p.y - floor < 14 ? w.flare * (c.flaps ? 0.65 : 1) : w.sink) : 0;
      if (p.y > w.ceiling) want = Math.min(want, 0);
      if (air.stall) want = air.stall.pitch;
      c.pitch = toward(c.pitch, want, (air.stall ? air.stall.rate : w.pitch) * dt);
      vy = c.speed * Math.sin(c.pitch) - air.sink;
    }
    c.climb = vy;
    return vy;
  }

  return { wing: wing, fly: fly };
})();
