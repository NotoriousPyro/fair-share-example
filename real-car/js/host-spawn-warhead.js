/* Real Car — js/host-spawn-warhead.js: the warhead case in the host's
 * Spawn menu (Settings → Cheats → Spawn → Warhead).
 *
 * The case itself is warhead.js's own, not a host-spawn thing: it lies
 * in that module's cases list, is taken with the same F prompt as the
 * bunker cradle's, arms on a second Fire press and goes off the same
 * way, and syncs to friends through the bunker's LAN channel. Each
 * press of the menu button puts down a fresh, separate, unarmed case —
 * no auto-equip, no countdown, no touch of the cradle's restock, and
 * earlier cases and planted bombs stay where they are.
 *
 * Registering here only puts the button in the merged picker and
 * forwards the press to RC.warhead.spawn(); host-spawn.js's spawn()
 * sees the spec's own spawn and steps aside. Loads after warhead.js
 * and host-spawn.js. */
window.RC = window.RC || {};
(function () {
  'use strict';
  if (!RC.hostSpawn || typeof RC.hostSpawn.register !== 'function') return;
  RC.hostSpawn.register('warhead', {
    name: 'Warhead',
    spawn: function (pos, heading) {
      return RC.warhead && typeof RC.warhead.spawn === 'function'
        ? RC.warhead.spawn(pos, heading)
        : false;
    }
  });
})();
