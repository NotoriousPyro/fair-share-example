/* Real Car — js/lan/traffic-entry.js: a friend takes a vehicle of the town.
 * The town is run elsewhere (by the host's browser, or by the server's own
 * copy of the game), so a guest asks there first and one friend at a time
 * is told it is theirs. From then on the town holds it still. The guest goes
 * through the ordinary entry, says when they have hold of the driver so that
 * everybody sees them leave, and from their first drive on the vehicle is
 * theirs like any other (vehicles.js).
 *
 * On the wire 'hijack' is [traffic id, n]: a guest says 0 to ask, and -1 or 1
 * for the side they pulled the driver out on; the town answers NO, YES or
 * EMPTY (yes, and the theft of it has been told already).
 *
 * RC.lanTrafficEntry = {
 *   init()
 *   update()          where the town runs: gives up what was never taken
 *   offers(v)         a guest may ask for this one
 *   needed(v)         true while a guest still has to ask for it
 *   ask(v)            ask; the answer starts the entry
 *   grabbed(v, side)  the guest has hold of its driver
 *   held(v)           somebody has been told it is theirs
 *   mine(id)          the town's vehicle this player is now driving
 * } */
window.RC = window.RC || {};
RC.lanTrafficEntry = (function () {
  'use strict';

  var NO = 0, YES = 1, EMPTY = 2;
  var HOLD = 10000;       /* ms to get to the wheel in, or it is given up */
  var REACH = 6;          /* m from the vehicle's middle to one at its door */
  var SLOW = 2;           /* m/s: as good as stopped, as player.js has it */

  var held = new Map();   /* in the town: id -> { seat, v, at, grabbed } */
  var answered = null;    /* for a guest: the vehicle the answer is about */

  function guest() { return !!(RC.lan && RC.lan.role === 'guest' && RC.lan.id); }

  function find(id) { return RC.traffic.vehicles.find(function (v) { return v.net === id; }); }

  /* police cars have their own officer to answer to */
  function offers(v) { return v.type !== 'cruiser'; }

  function needed(v) { return guest() && !!v.net && answered !== v; }

  function ask(v) { RC.lan.send('hijack', [v.net, 0]); }

  function grabbed(v, side) { RC.lan.send('hijack', [v.net, side]); }

  function mine(id) {
    var car = RC.player.state.car;
    return !!(car && car.mesh && car.mesh.userData.net === id);
  }

  /* ---- where the town runs ---- */

  function free(v, seat) {
    var w = RC.lanMotion.player(seat), taken = held.get(v.net);
    return !!w && !!w.m && offers(v) && !v.dead && v.speed <= SLOW &&
      (!taken || taken.seat === seat) && v !== RC.vehicleEntry.vehicle &&
      RC.car.health.state(v.mesh) !== 'burnt' &&
      Math.hypot(w.x - v.mesh.position.x, w.z - v.mesh.position.z) <= REACH;
  }

  function reserve(id, seat) {
    var v = find(id);
    if (!v || !free(v, seat)) return RC.lan.send('hijack', [id, NO], seat);
    var before = held.get(id);
    held.set(id, { seat: seat, v: v, at: performance.now(), grabbed: !!(before && before.grabbed) });
    v.pulled = true;
    v.speed = 0;
    RC.lan.send('hijack', [id, v.reported ? EMPTY : YES], seat);
  }

  function extract(id, seat, side) {
    var taken = held.get(id);
    if (!taken || taken.seat !== seat || taken.grabbed) return;
    taken.grabbed = true;
    /* the guest tells the police themselves */
    taken.v.reported = true;
    RC.vehicleCabins.board(taken.v.mesh);
    RC.driverExtraction.watch(taken.v.mesh, side);
    RC.lanVehicleCrew.pulled(taken.v, side);
  }

  /* nobody has laid a hand on it: it drives on */
  function release(taken, id) {
    held.delete(id);
    if (!taken.grabbed && !taken.v.reported) taken.v.pulled = false;
  }

  function update() {
    var now = performance.now();
    held.forEach(function (taken, id) {
      if (now - taken.at > HOLD) release(taken, id);
    });
  }

  /* ---- the guest ---- */

  function answer(id, said) {
    var v = find(id);
    if (!v) return;
    if (said === NO) return RC.hud.flash('You cannot take it just now');
    if (said === EMPTY) v.reported = true;
    answered = v;
    RC.player.take(v);
    answered = null;
  }

  function init() {
    var lan = RC.lan;
    lan.define('hijack', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && Number.isSafeInteger(d[0]) && d[0] > 0 &&
        [-1, 0, 1, 2].indexOf(d[1]) >= 0 ? d : null;
    } });
    lan.on('hijack', function (d, from) {
      if (lan.role === 'host') {
        if (d[1] === 0) reserve(d[0], from);
        else if (d[1] !== EMPTY) extract(d[0], from, d[1]);
      } else if (from === 1) answer(d[0], d[1]);
    });
    lan.on('leave', function (seat) {
      held.forEach(function (taken, id) { if (taken.seat === seat) release(taken, id); });
    });
    lan.on('welcome', function () { held.clear(); });
  }

  return { init: init, update: update, offers: offers, needed: needed, ask: ask,
    grabbed: grabbed, held: function (v) { return held.has(v.net); }, mine: mine };
})();
