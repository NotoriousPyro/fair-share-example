/* The walking: each browser sends the steps it asks for, the server takes
 * them at the game's own speeds and tells everybody where all are. Walls,
 * floors and stairs are still each browser's own business: the server has no
 * town geometry yet, so a browser says how high it stands. */
'use strict';
const { SPEED } = require('./rules.js');

const PERIOD = 50;            /* ms between pictures */
const NEAR = 150;             /* m: closer than this, one is in every picture */
const FAR_EVERY = 5;          /* farther off, in one of so many: for the map */
const FAR = 1400;             /* m, the edge of the map */
const LOW = -20, HIGH = 99;   /* m, the floors there could be */

function create(rules) {
  const walkers = new Map();
  let number = 0;
  const round = Math.round;

  function add(player, at) {
    walkers.set(player.id, { x: at.x, y: at.y || 0, z: at.z, h: at.h, pose: 1, m: 1, ack: 0,
      credit: 100, at: performance.now(), seen: new Map() });
  }

  function input(player, data, n) {
    const w = walkers.get(player.id), d = rules.lanMotion.clean(data, true);
    if (!w || !d || !Number.isSafeInteger(n)) return;
    if (d[0] <= w.ack || w.input && w.input[0] >= d[0]) return;
    w.input = d;
  }

  /* driving, or put somewhere else: the browser says where, in cm */
  function at(player, d) {
    const w = walkers.get(player.id);
    if (!w || !Array.isArray(d) || d.length !== 2 || !d.every(Number.isSafeInteger)) return;
    w.x = Math.max(-FAR, Math.min(FAR, d[0] / 100));
    w.z = Math.max(-FAR, Math.min(FAR, d[1] / 100));
    w.input = null;
  }

  /* on a floor or a stair: cm */
  function up(player, d) {
    const w = walkers.get(player.id);
    if (w && Number.isSafeInteger(d)) w.y = Math.max(LOW, Math.min(HIGH, d / 100));
  }

  function move(w) {
    rules.lanMotion.stride(w, SPEED.run, SPEED.crouch,
      (x, z) => {
        w.x = Math.max(-FAR, Math.min(FAR, x));
        w.z = Math.max(-FAR, Math.min(FAR, z));
      });
  }

  /* Each gets his own picture: himself and those near him every time, those
     far off now and then. What his connection did not take stays due. */
  function tick(session) {
    const rows = [];
    session.players.forEach(p => {
      const w = walkers.get(p.id);
      if (!w) return;
      move(w);
      rows.push({ id: p.id, g: p.g, w, text: JSON.stringify(
        [p.id, p.g, round(w.x * 1000), round(w.y * 1000), round(w.z * 1000), round(w.h * 1000), w.pose, w.ack]) });
    });
    if (!rows.length) return;
    const n = ++number;
    session.players.forEach(p => {
      const me = walkers.get(p.id);
      if (!me) return;
      const due = rows.filter(r => {
        if (r.id === p.id) return true;
        const last = me.seen.get(r.id);
        return !last || last.g !== r.g || n - last.n >= FAR_EVERY ||
          Math.hypot(r.w.x - me.x, r.w.z - me.z) < NEAR;
      });
      const frame = '{"t":"m","id":1,"n":' + n + ',"d":[' + due.map(r => r.text).join(',') + ']}';
      if (p.link.send(frame, true) === false) return;
      due.forEach(r => me.seen.set(r.id, { n, g: r.g }));
    });
  }

  /* gives back where he stood, for when he returns */
  function remove(player) {
    const w = walkers.get(player.id);
    walkers.delete(player.id);
    return w && { x: w.x, y: w.y, z: w.z, h: w.h };
  }

  return { add, at, up, input, tick, walkers, PERIOD, remove };
}

module.exports = { create };
