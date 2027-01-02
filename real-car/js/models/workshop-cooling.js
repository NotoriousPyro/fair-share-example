/* Real Car — the charge cooler in front of the radiator: its mounts, core,
 * end tanks and charge pipes, in the same metres as models/workshop-engine.js.
 * The water side is the radiator and its hoses there; none of it is here.
 *
 * RC.models.workshopCooling.build(k, level, turbo, throttle)
 *   k         a workshopEngine kit; the cooler is tagged 'intercooler'
 *   level     0 empty mounts, 1 sports core, 2 race core
 *   turbo     [x, y, z] of the compressor outlet, or null
 *   throttle  [x, y, z] of the throttle body the cooled air goes to
 *   -> THREE.Vector3 the centre of the core, fitted or not */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopCooling = (function () {
  'use strict';

  /* core: width as a share of the bay's half width, height and depth in m */
  var CORES = [null, { wide: 1.04, high: 0.16, deep: 0.038, tubes: 7, cap: 'alloy', pipe: 'blue' },
    { wide: 1.14, high: 0.2, deep: 0.048, tubes: 10, cap: 'red', pipe: 'alloy' }];
  var AT = 0.958;          /* along the bay: ahead of the radiator at 0.9 */
  var DOWN = 0.17;         /* m under the bonnet, to the core's centre */
  var TANK = 0.032;        /* m, radius of an end tank */

  function build(k, level, turbo, throttle) {
    var x = k.x, z = k.z, under = k.under, W = k.W;
    var cy = under(AT, DOWN), cz = z(AT), core = CORES[level];
    var rail = cy - CORES[2].high / 2 - 0.035;
    /* the paint's half width where the cooler stands */
    var paint = k.side(cz) + 0.015;

    k.select('intercooler');
    /* the mounts stay where they are, whatever sits on them */
    k.box('steel', Math.min(1.0 * W, 2 * (paint - 0.01)), 0.022, 0.03, 0, rail, cz);
    var bottom = cy - (core || CORES[1]).high / 2;
    [-1, 1].forEach(function (s) {
      k.box('steel', 0.04, bottom - rail, 0.022, x(s * 0.32), (rail + bottom) / 2, cz);
      k.box('steel', 0.09, 0.01, 0.07, x(s * 0.32), bottom - 0.02, cz);     /* saddle */
      k.can('rubber', 0.022, 0.016, x(s * 0.32), bottom - 0.008, cz);
      k.bolt(x(s * 0.44), rail + 0.011, cz);
    });
    if (core) {
      var half = Math.min(core.wide * W / 2, paint - TANK - 0.01), high = core.high;
      k.box('black', half * 2, high, core.deep * 0.5, 0, cy, cz);
      [-1, 1].forEach(function (s) {
        k.box('alloy', half * 2, 0.016, core.deep + 0.008, 0, cy + s * (high / 2 - 0.008), cz);
        k.can('alloy', TANK, high, s * half, cy, cz);
        k.can(core.cap, TANK + 0.003, 0.014, s * half, cy + high / 2, cz);
        k.can(core.cap, TANK + 0.003, 0.014, s * half, cy - high / 2, cz);
      });
      /* flat tubes run from tank to tank, with fine fins between them */
      for (var t = 1; t < core.tubes; t++) {
        k.box('alloy', half * 2, 0.007, core.deep, 0, cy - high / 2 + t * high / core.tubes, cz);
      }
      for (var f = 1; f < 40; f++) {
        k.box('cast', 0.0025, high - 0.02, core.deep * 0.8, -half + f * half / 20, cy, cz);
      }
    }
    k.select();
    if (!core) return new THREE.Vector3(0, cy, cz);

    /* out of each tank, round the radiator's side posts, and back */
    var r = 0.026 + level * 0.003;
    function port(s) { return [s * (half + TANK * 0.6), cy + core.high * 0.2, cz]; }
    function past(s) { return [x(s * 0.82), under(0.9, 0.11), z(0.91)]; }
    k.hose(r, [port(-1), past(-1), [x(-0.7), under(0.72, 0.08), z(0.72)],
      [x(-0.6), under(0.35, 0.07), z(0.33)], throttle], core.pipe);
    if (turbo) {
      k.hose(r, [turbo, [x(0.46), under(0.48, 0.1), z(0.48)], [x(0.47), under(0.76, 0.12), z(0.76)],
        past(1), port(1)], core.pipe);
    }
    return new THREE.Vector3(0, cy, cz);
  }

  return { build: build };
})();
