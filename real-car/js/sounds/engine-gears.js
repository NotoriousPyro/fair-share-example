/* Real Car — js/sounds/engine-gears.js: the gearbox and final drive, sample
 * by sample. A pair of wheels sings as often as its teeth meet, so the note
 * follows the two shafts: the gear's pitch steps with each change, a
 * continuously variable box's belt glides, and the final drive hums with the
 * road speed alone. Loaded teeth are louder; standing still they are silent.
 *
 * It runs where engine-cycle.js runs, and allocates nothing while it does.
 *
 * RC.engineGears = { shafts(box, speed), mesh(c) -> { gear, final, shaft },
 *   create(rate) -> { tune(c), run() -> sample } }
 * box    { ratio (now), final, radius: m of the driven wheels, cvt }, or none
 * speed  m/s on the road
 * c      { shaft: output shaft rev/s, ratio, final, cvt, load: 0..1 }
 * mesh   the three frequencies, Hz */
(function (root) {
  'use strict';
  var RC = root.RC = root.RC || {};

  /* teeth of both wheels of a pair together: they share one centre distance,
     so a lower gear has fewer on its driving wheel */
  var GEAR_TEETH = 60, FINAL_TEETH = 50;
  /* levels in the block's ringing, well under the engine */
  var GEAR = 0.016, BELT = 0.009, FINAL = 0.008, SHAFT = 0.01;
  var ROLLING = 20;             /* output rev/s at which they are fully heard */
  var GLIDE = 0.04;             /* s */

  function shafts(box, speed) {
    if (!box || !box.radius) return { shaft: 0, ratio: 0, final: 0, cvt: false };
    return { shaft: Math.abs(speed) / (2 * Math.PI * box.radius) * box.final,
      ratio: box.ratio, final: box.final, cvt: !!box.cvt };
  }

  function driving(all, ratio) { return all / (1 + ratio); }

  function mesh(c) {
    var teeth = c.ratio ? driving(GEAR_TEETH, c.ratio) : 0;
    /* a belt has no whole teeth to count: its pitch moves with its radius */
    if (!c.cvt) teeth = Math.round(teeth);
    return { gear: c.shaft * c.ratio * teeth,
      final: c.final ? c.shaft * Math.round(driving(FINAL_TEETH, c.final)) : 0,
      shaft: c.shaft };
  }

  function create(rate) {
    var follow = 1 - Math.exp(-1 / (GLIDE * rate));
    var hz = [0, 0, 0], to = [0, 0, 0], phase = [0, 0, 0], level = [0, 0, 0], toLevel = [0, 0, 0];
    var ratio = 0;

    function tune(c) {
      var now = mesh(c), rolling = Math.min(1, c.shaft / ROLLING);
      var pressed = 0.25 + 0.75 * c.load;
      to[0] = now.gear;
      to[1] = now.final;
      to[2] = now.shaft;
      toLevel[0] = rolling * pressed * (c.cvt ? BELT : GEAR);
      toLevel[1] = rolling * pressed * FINAL;
      toLevel[2] = rolling * SHAFT;
      /* another pair of wheels is at its own pitch at once, not swept there */
      if (!c.cvt && c.ratio !== ratio) hz[0] = now.gear;
      ratio = c.ratio;
    }

    function run() {
      var out = 0;
      for (var i = 0; i < 3; i++) {
        hz[i] += follow * (to[i] - hz[i]);
        level[i] += follow * (toLevel[i] - level[i]);
        phase[i] += hz[i] / rate;
        phase[i] -= phase[i] | 0;
        out += level[i] * Math.sin(2 * Math.PI * phase[i]);
      }
      return out;
    }

    return { tune: tune, run: run };
  }

  RC.engineGears = { shafts: shafts, mesh: mesh, create: create };
})(typeof window !== 'undefined' ? window : globalThis);
