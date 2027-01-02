/* What the city is like whoever is in it: the seed, the time of day, where
 * newcomers stand and which doors are open. It goes on while nobody is there.
 * Later features keep their state here or beside it. */
'use strict';
const crypto = require('node:crypto');

const CLOCK = 2000;           /* ms between times of day */
const LYING = 20, REACH = 4.3; /* as js/host-spawn.js: most at once, m to take one */
const ROOM = 0.8;             /* m, closer than this two figures overlap */
const MEND = 120000, UNSEEN = 70; /* as js/world/garden-boundaries.js: ms, m */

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
  const born = now(), doors = new Map(), things = new Map(), looted = new Map();
  const farmDoors = new Map();    /* the barn doors and silo hatches standing open */
  let cheats = null, weather = null, number = 0;
  /* gates standing open, fence pieces down, suburb railings laid over */
  const gates = new Map(), pieces = new Map(), rails = new Map();

  function enclosures(session, player) {
    gates.forEach((m, i) => session.send(player, 'garden', m));
    pieces.forEach(p => session.send(player, 'garden', p.m));
    rails.forEach(m => session.send(player, 'garden', m));
  }

  /* the server has no town: a piece is mended once nobody is near where the
     one who broke it stood */
  function mend(session, walkers) {
    const here = [...walkers];
    pieces.forEach((p, i) => {
      if (now() - p.when < MEND ||
          p.at && here.some(w => Math.hypot(w.x - p.at.x, w.z - p.at.z) <= UNSEEN)) return;
      pieces.delete(i);
      session.broadcast('garden', [2, i, 0]);
    });
  }
  const start = rules.data.pois.start;
  const heading = Math.atan2(-start.headingVector.x, -start.headingVector.z);

  /* s since the city began: the day goes round as in js/daycycle.js */
  const time = () => Math.round((now() - born) / 100) / 10;

  const free = (at, walkers) => [...walkers].every(w => Math.hypot(at.x - w.x, at.z - w.z) >= ROOM);

  /* on the pavement side of where the game starts, two abreast, in the first
     spot where nobody stands */
  function spot(n) {
    const back = Math.floor(n / 2) * 1.4, aside = 1.8 + n % 2 * 0.9;
    return { x: start.x - aside * Math.cos(heading) + Math.sin(heading) * back,
      z: start.z + aside * Math.sin(heading) + Math.cos(heading) * back, h: heading };
  }
  /* was: where he stood when his connection went, if he comes back */
  function place(walkers, was) {
    const all = [...walkers];
    if (was && free(was, all)) return was;
    let n = 0;
    while (n < all.length && !free(spot(n), all)) n++;
    return spot(n);
  }

  /* what one who starts his own town over has to hear again */
  function standing(session, player) {
    enclosures(session, player);
    farmDoors.forEach(d => session.send(player, 'farmdoor', d));
  }

  /* extension points: what a newcomer hears, and what a player may change */
  function welcome(session, player) {
    session.send(player, 'clock', time());
    doors.forEach(d => session.send(player, 'leaf', d));
    things.forEach(t => session.send(player, 'spawn', t));
    if (cheats) session.send(player, 'cheats', cheats);
    if (weather) session.send(player, 'weather', weather);
    standing(session, player);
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
    },
    /* as js/models/farm-interiors.js: building, door, open */
    farmdoor(session, player, d) {
      if (!Array.isArray(d) || d.length !== 3 || !whole(d[0], 0, 63) ||
          !whole(d[1], 0, 1) || !whole(d[2], 0, 1)) return;
      const key = d[0] + ':' + d[1];
      if (d[2]) farmDoors.set(key, d);
      else farmDoors.delete(key);
      session.broadcast('farmdoor', d, player);
    },
    garden(session, player, d, at) {
      if (!Array.isArray(d) || d.length !== 3 || !whole(d[0], 0, 3) || d[0] === 2 ||
          !whole(d[1], 0, 19999) || !whole(d[2], 0, 1)) return;
      const [kind, i, value] = d;
      if (kind === 0) {
        if (value) gates.set(i, d);
        else gates.delete(i);
      } else if (kind === 1) {
        if (pieces.has(i) || pieces.size >= 2000) return;
        pieces.set(i, { m: d, when: now(), at: at && { x: at.x, z: at.z } });
      } else {
        if (rails.has(i) || rails.size >= 500) return;
        rails.set(i, d);
      }
      session.broadcast('garden', d, player);
    },
    /* one who started his own town over */
    again(session, player) { standing(session, player); },
    /* the owner's switches, for everybody: invincible, endless ammo, all weapons
       and, optionally, no vehicle damage */
    cheats(session, player, d) {
      if (!player.owner || !Array.isArray(d) || d.length !== 3 && d.length !== 4 ||
          !d.every(v => typeof v === 'boolean')) return;
      cheats = [d[0], d[1], false, ...d.slice(3)];
      session.broadcast('cheats', d, player);
    },
    /* and the sky he has chosen, as js/lan/weather-choice.js sends it */
    weather(session, player, d) {
      if (!player.owner || !Array.isArray(d) || d.length !== 12 ||
          !/^(auto|clear|rain|storm|fog|snow)$/.test(d[0]) || !/^(clear|rain|storm|fog|snow)$/.test(d[2]) ||
          ![d[1], ...d.slice(3)].every(v => typeof v === 'number' && Math.abs(v) <= 1e8)) return;
      weather = d;
      session.broadcast('weather', d, player);
    },
    spawnput(session, player, d) {
      if (!player.owner || !Array.isArray(d) || d.length !== 4 || things.size >= LYING ||
          !/^[a-z-]{1,24}$/.test(d[0]) ||
          !d.slice(1).every(v => typeof v === 'number' && Math.abs(v) <= 1e5)) return;
      const thing = [++number, ...d];
      things.set(number, thing);
      session.broadcast('spawn', thing);
    },
    /* whoever stands by it and asks first has it */
    spawntake(session, player, n, at) {
      const t = things.get(n);
      if (!t || !at || Math.hypot(at.x - t[2], at.z - t[4]) > REACH) return;
      things.delete(n);
      session.broadcast('spawngone', [n, player.id]);
    }
  };

  return { seed, time, place, welcome, mend, actions, CLOCK };
}

module.exports = { create };
