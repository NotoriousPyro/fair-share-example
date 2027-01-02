/* Real Car — js/quality-schedule.js: expensive graphics changes wait for a
 * quiet frame. RC.qualitySchedule = { push(kind, value), step(spanMs, apply) }.
 *
 * A bigger shadow map, a new pixel ratio or Ultra's extra lighting each cost
 * a long frame on their own; applied all at once on a switch frame, stacked
 * on a loading frame, they can cost the driver its watchdog and with it the
 * GL context. push() records the latest value per kind (a newer choice
 * replaces an older pending one), and step() applies at most one pending
 * change per call, and only when the frame that just ended was quiet — so
 * the costs land spread out, each on a frame of its own. core.js owns the
 * kinds and what applying them means; this module only orders them. */
window.RC = window.RC || {};
RC.qualitySchedule = (function () {
  'use strict';

  var QUIET_MS = 250;        /* a frame longer than this is not quiet;
                               * generous enough for a loaded machine's
                               * ordinary driving frames, tight enough to
                               * keep clear of loading and switch spikes */
  var pending = {};

  function push(kind, value) {
    pending[kind] = value;
  }

  /* returns true when a change was applied */
  function step(spanMs, apply) {
    if (!(spanMs <= QUIET_MS)) return false;
    for (var kind in pending) {
      var value = pending[kind];
      delete pending[kind];
      apply(kind, value);
      return true;
    }
    return false;
  }

  return { push: push, step: step };
})();