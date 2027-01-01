/* Real Car — the view circling a car: all the way round as often as he
 * likes, and back behind it, the short way, once he has left it alone.
 *
 * RC.carOrbit = { WAIT, turn(yaw, by), settle(value, idle, dt) }
 *   turn    the angle after turning by `by`, kept within half a turn
 *   settle  a yaw or pitch offset on its way back: untouched until nothing
 *           has moved the view for WAIT ms */
window.RC = window.RC || {};
RC.carOrbit = (function () {
  'use strict';

  var WAIT = 1500;        /* ms of quiet before the view goes back */
  var RATE = 3;           /* 1/s, eases in */
  var LEAST = 0.4;        /* rad/s, so that it arrives */

  function turn(yaw, by) {
    var a = yaw + by;
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  function settle(value, idle, dt) {
    if (idle < WAIT || !value) return value;
    var step = Math.max(Math.abs(value) * (1 - Math.exp(-RATE * dt)), LEAST * dt);
    return Math.abs(value) <= step ? 0 : value - (value > 0 ? step : -step);
  }

  return { WAIT: WAIT, turn: turn, settle: settle };
})();
