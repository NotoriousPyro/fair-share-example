/* What the city is like whoever is in it: the seed, the time of day, where
 * newcomers stand and which doors are open. It goes on while nobody is there.
 * Later features keep their state here or beside it. */
'use strict';
const crypto = require('node:crypto');

const CLOCK = 2000;           /* ms between times of day */

const whole = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
function door(d) {
  return Array.isArray(d) && d.length === 4 && typeof d[0] === 'string' && d[0].length <= 48 &&
    whole(d[1], 0, 12) && whole(d[2], -1, 32) && whole(d[3], 0, 100);
}

function thing(d) {
  return Array.isArray(d) && d.length === 2 && typeof d[0] === 'string' && d[0].length <= 48 && whole(d[1], 0, 63);
}

function create(rules, now = Date.now) {
  const seed = crypto.randomBytes(4).readUInt32BE(0);
  const born = now(), doors = new Map(), looted = new Map();
  const start = rules.data.pois.start;
  const heading = Math.atan2(-start.headingVector.x, -start.headingVector.z);

  /* s since the city began: the day goes round as in js/daycycle.js */
  const time = () => Math.round((now() - born) / 100) / 10;

  /* on the pavement side of where the game starts, two abreast */
  function place(id) {
    const back = Math.floor((id - 2) / 2) * 1.4, aside = 1.8 + (id - 2) % 2 * 0.9;
    return { x: start.x - aside * Math.cos(heading) + Math.sin(heading) * back,
      z: start.z + aside * Math.sin(heading) + Math.cos(heading) * back, h: heading };
  }

  /* extension points: what a newcomer hears, and what a player may change */
  function welcome(session, player) {
    session.send(player, 'clock', time());
    doors.forEach(d => session.send(player, 'leaf', d));
    looted.forEach(d => session.send(player, 'looted', d));
  }
  const actions = {
    /* a thing goes to whoever asks for it first */
    claim(session, player, d) {
      if (!thing(d)) return;
      const key = d.join(':');
      if (looted.has(key)) return session.send(player, 'looted', d);
      if (looted.size >= 2000) return;
      looted.set(key, d);
      session.send(player, 'claim', d);
      session.broadcast('looted', d, player);
    },
    leaf(session, player, d) {
      if (!door(d)) return;
      const key = d.slice(0, 3).join(':');
      if (!doors.has(key) && doors.size >= 500) return;
      doors.set(key, d);
      session.broadcast('leaf', d, player);
    }
  };

  return { seed, time, place, welcome, actions, CLOCK };
}

module.exports = { create };
