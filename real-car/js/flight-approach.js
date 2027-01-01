/* Real Car — js/flight-approach.js: what the air does to a fixed wing that is
 * slow or slowing: drag, brakes and the stall.
 *
 * RC.flightApproach.forces(s) with s = { airspeed (m/s), pitch, roll (rad),
 * grounded, power (0..1), braking, load (g), wing (the aircraft's figures) }
 * returns { drag (m/s² against the motion), sink (m/s the wing drops),
 * stall: null, or { pitch, rate } the nose falls to }. */
window.RC = window.RC || {};
RC.flightApproach = (function () {
  'use strict';

  function forces(s) {
    var w = s.wing, closed = s.braking && s.power === 0;
    var lack = Math.max(0, w.stall - s.airspeed);
    return {
      drag: w.drag * s.airspeed * s.airspeed +
        (s.grounded ? 0.5 + (closed ? w.brake : 0) : closed ? w.airbrake : 0),
      sink: lack * 0.9,
      stall: lack ? { pitch: -0.35, rate: 0.6 } : null
    };
  }

  return { forces: forces };
})();
