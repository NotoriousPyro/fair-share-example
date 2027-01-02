/* Real Car — js/lan/collapse-contacts.js: what falling sections do to a
 * building's supports and floors in a LAN game. Each browser's rubble falls
 * its own way, by its frame rate and detail, so one browser decides: the
 * host, or in a dedicated city the lowest seat connected. It says it in the
 * list of blows (state.js), and the others do to their walls only that.
 * What it costs the supports is gathered and said in steps, not per touch.
 *
 * RC.lanCollapse
 *   decide(f, what, i, value)  one of RC.models.fallLoad's effects, as this
 *                              browser's rubble saw it; does nothing where
 *                              another decides
 *   hear([building, what, i, value])  one from the list */
window.RC = window.RC || {};
RC.lanCollapse = (function () {
  'use strict';

  var STEP = 0.1;             /* of what a support holds: less waits for more */

  function decides(lan) {
    return lan.role === 'host' ||
      lan.dedicated && lan.peers.every(function (seat) { return lan.id < seat; });
  }

  function decide(f, what, i, value) {
    var lan = RC.lan, fall = RC.models.fallLoad;
    var id = lan && lan.role ? RC.buildingRegistry.idOf(f.body) : -1;
    if (id < 0) return fall.effect(f, what, i, value);
    if (!decides(lan)) return;
    if (what !== fall.FLOOR) {
      var part = fall.part(f, what, i);
      part.owed = (part.owed || 0) + value;
      if (part.owed < part.holds * STEP) return;
      value = Math.round(part.owed);
      part.owed = 0;
    }
    /* the host has it at once; in a dedicated city it comes back in the list */
    if (lan.role === 'host') fall.effect(f, what, i, value);
    RC.lanState.share('contact', [id, what, i, value]);
  }

  function hear(d) {
    var solid = RC.buildingRegistry.find(d[0]);
    if (!solid) return;
    RC.buildingDamage.told(RC.buildingDamage.bodyOf(solid), function (f) {
      RC.models.fallLoad.effect(f, d[1], d[2], d[3]);
    });
  }

  return { decide: decide, hear: hear };
})();
