/* What the players of a city that has no host player are seen to do with
 * their guns: what one holds and where they point it, their shots and what
 * they throw, passed on to the others under their own seat. Only the picture;
 * nothing here harms anybody. Each browser says again, once a second, what is
 * held out, so one who joins later sees it without hearing any shot again. */
'use strict';
const vm = require('node:vm');

/* the words and their limits are the browsers' own */
const FILES = ['js/lan/drive-by.js', 'js/lan/arms.js'];
const PER_SECOND = { arms: 15, lean: 15, shot: 20, throw: 5 };
const FALLEN = 96;            /* pose bits of one off their feet (js/lan/motion.js) */
const REACH = 15;             /* m from the sender a round or a throw can start */
const AT_WHEEL = [0, 2];      /* the pistol and the smg, as js/lan/arms.js numbers them */

/* driving(seat): the kind of vehicle that seat drives, or null */
function create(read, { walkers, driving }, now = Date.now) {
  const types = new Map(), counts = new WeakMap();
  const window = { RC: { lan: { define: (type, spec) => types.set(type, spec), on() {} } } };
  window.window = window;
  const context = vm.createContext(window);
  for (const name of FILES) {
    const code = read(name);
    if (!code) throw new Error('The game is missing ' + name);
    vm.runInContext(String(code), context, { filename: name });
  }
  window.RC.lanArms.init();

  function often(player, type) {
    const all = counts.get(player) || {};
    counts.set(player, all);
    const c = all[type] || (all[type] = { since: 0, n: 0 });
    if (now() - c.since >= 1000) { c.since = now(); c.n = 0; }
    return ++c.n > PER_SECOND[type];
  }

  /* whether one where they now are can be doing that; putting away always */
  function can(type, d, id, at) {
    const drives = !!driving(id);
    if (type === 'lean') return !d.length || drives;
    if (type === 'arms') return d[0] < 0 || !drives;
    if (Math.hypot(d[1] / 100 - at.x, d[3] / 100 - at.z) > REACH) return false;
    if (type === 'throw') return !drives;
    return !drives || AT_WHEEL.includes(d[0]);
  }

  function message(session, player, type, data) {
    const clean = types.get(type).valid(data), at = walkers.get(player.id);
    if (!clean || !at || often(player, type)) return;
    const putAway = type === 'lean' && !clean.length || type === 'arms' && clean[0] < 0;
    if (!putAway && (at.pose & FALLEN || !can(type, clean, player.id, at))) return;
    session.relay(player, type, clean);
  }

  return { handles: type => types.has(type), message };
}

module.exports = { create };
