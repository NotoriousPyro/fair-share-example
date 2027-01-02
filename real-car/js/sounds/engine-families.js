/* Real Car — js/sounds/engine-families.js: which recorded engine a vehicle
 * has, by its model. Fitted parts never swap the recording — the car keeps
 * its own voice and the parts show in the revs, the load and the induction.
 *
 * RC.engineFamilies = { FAMILIES, of(mesh, parts) -> name }
 *
 * set     the loops, assets/audio/engines/<set>/ (engine-bank.js loads them)
 * pitch   how much higher or lower they are played than the revs say.
 *         The bank is asked for rpm/30, a four-cylinder's firing rate, so
 *         pitch scales that to the engine's own cadence: a four-stroke
 *         fires half its cylinders per revolution, and pitch is that
 *         count over two — 1 for a four-cylinder, 1.5 for a six.
 * low     Hz under which the engine is thinned out, 0 for none
 * tone    how far the low-pass is opened, times the stock car's
 * level   loudness, times the stock car's
 * pull    how much louder again under full load
 * Classic script, self-registers on window.RC. */
window.RC = window.RC || {};
RC.engineFamilies = (function () {
  'use strict';

  /* Cylinder counts are read off the recordings' measured idle firing
     rates (see the READMEs under assets/audio/engines): the Lacetti, FR-S, Mini and
     the import dyno car are four-cylinders; the Caprice idles at 33.5
     firings a second, which fits a V6 near 670 rpm (a V8 would sit near
     500, too slow to idle), and the diesel at 39.5, which fits a
     six-cylinder near 790 rpm (a four-cylinder would need 1185, too fast
     for a diesel idle). */
  var FAMILIES = {
    everyday: { set: 'stock', pitch: 1, low: 0, tone: 1, level: 1, pull: 0 },
    light: { set: 'variants/light', pitch: 1, low: 70, tone: 1.25, level: 0.9, pull: 0.25 },
    muscle: { set: 'variants/muscle', pitch: 1.5, low: 0, tone: 0.9, level: 1.2, pull: 0.35 },
    sports: { set: 'variants/sports', pitch: 1, low: 60, tone: 1.6, level: 1.05, pull: 0.2 },
    heavy: { set: 'variants/heavy', pitch: 1.5, low: 0, tone: 0.55, level: 1.25, pull: 0.15 }
  };
  /* by how the model drives (vehicle-handling.js) */
  var BY_KIND = { compact: 'light', sports: 'muscle', police: 'sports', bike: 'sports',
    van: 'heavy', truck: 'heavy', firetruck: 'heavy' };

  function of(mesh, parts) {
    var handling = RC.vehicleHandling;
    var kind = 'sedan';
    if (handling && mesh) {
      var profile = handling.of(mesh);
      for (var k in handling.PROFILES) if (handling.PROFILES[k] === profile) kind = k;
    }
    /* Fitted cams or a turbo change how the engine pulls, not which
       recording it is: the car keeps its own voice, and the extra air and
       fuel show in the revs, the load and the induction layer. Swapping in
       another car's whole recording would change the engine's identity. */
    return BY_KIND[kind] || 'everyday';
  }

  return { FAMILIES: FAMILIES, of: of };
})();
