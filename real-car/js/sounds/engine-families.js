/* Real Car — js/sounds/engine-families.js: which engine a vehicle has, by
 * its model. Fitted parts never swap the engine — the car keeps its own
 * voice and the parts show in the revs, the load and the breathing.
 *
 * RC.engineFamilies = { FAMILIES, of(mesh, parts) -> name }
 *
 * motor   the layout engine-cycle.js runs (see its spec). The cars are
 *         fictional, so these are assumed: inline fours, a V6 with an
 *         uneven beat for the muscle coupe, and an inline-six diesel for
 *         vans and trucks.
 * set     the recordings under assets/audio/engines this was read from
 * pitch   cylinders over four
 * level   loudness, times the stock car's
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
  var FOUR = { fire: [0, 540, 180, 360], bank: [0, 0, 0, 0] };
  /* cylinders 1-6-5-4-3-2, banks in turn, 90 and 150 degrees apart */
  var VEE_SIX = { fire: [0, 570, 480, 330, 240, 90], bank: [0, 1, 0, 1, 0, 1] };
  var STRAIGHT_SIX = { fire: [0, 480, 240, 600, 120, 360], bank: [0, 0, 0, 0, 0, 0] };
  function motor(layout, compression, muffle, diesel) {
    return { fire: layout.fire, bank: layout.bank, compression: compression,
      muffle: muffle, diesel: !!diesel };
  }

  var FAMILIES = {
    everyday: { set: 'stock', pitch: 1, level: 1, motor: motor(FOUR, 10, 1500) },
    light: { set: 'variants/light', pitch: 1, level: 0.9, motor: motor(FOUR, 10.5, 2100) },
    muscle: { set: 'variants/muscle', pitch: 1.5, level: 1.2, motor: motor(VEE_SIX, 9.5, 1300) },
    sports: { set: 'variants/sports', pitch: 1, level: 1.05, motor: motor(FOUR, 11.5, 2800) },
    heavy: { set: 'variants/heavy', pitch: 1.5, level: 1.25, motor: motor(STRAIGHT_SIX, 17, 800, true) }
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
       engine it is: the car keeps its own voice, and the extra air and
       fuel show in the revs, the load and the induction layer. Swapping in
       another car's whole engine would change the engine's identity. */
    return BY_KIND[kind] || 'everyday';
  }

  return { FAMILIES: FAMILIES, of: of };
})();
