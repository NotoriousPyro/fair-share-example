/* What the city is like whoever is in it: the seed, the time of day, where
 * newcomers stand and which doors are open. It goes on while nobody is there.
 * Later features keep their state here or beside it. */
'use strict';
const crypto = require('node:crypto');
const cities = require('./city.js');
const places = require('./places.js');

const CLOCK = 2000;           /* ms between times of day */
const LYING = 20, REACH = 4.3; /* as js/host-spawn.js: most at once, m to take one */
const ROOM = 0.8;             /* m, closer than this two figures overlap */
const MEND = 120000, UNSEEN = 70; /* as js/world/garden-boundaries.js: ms, m */
const CAN = 4.2;              /* m to a can (js/ammo-caches.js) */
const TILL = 6, OPEN = 7;     /* of js/bank-robbery.js: the till, the vault door */
const CRACK = 9000 - 250;     /* ms the game drills, less what two messages may differ */
const ALARM = 65;             /* s: a house alarm's delay and ringing (js/burglary.js) */

const whole = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
function door(d) {
  return Array.isArray(d) && d.length === 4 && typeof d[0] === 'string' && d[0].length <= 48 &&
    whole(d[1], 0, 12) && whole(d[2], -1, 32) && whole(d[3], 0, 100);
}

function thing(d) {
  return Array.isArray(d) && d.length === 2 && typeof d[0] === 'string' && d[0].length <= 48 && whole(d[1], 0, 63);
}

function create(rules, now = Date.now, sight, detonated) {
  const seed = crypto.randomBytes(4).readUInt32BE(0);
  const born = now(), doors = new Map(), things = new Map(), looted = new Map();
  const farmDoors = new Map();    /* the barn doors and silo hatches standing open */
  let cheats = null, weather = null, number = 0;
  const city = cities.create(rules, now, sight, detonated);
  const where = places.create(rules);
  const farms = new Map([...rules.buildingRegistry.catalogue()]
    .filter(([, b]) => /^nature\./.test(b.model)));
  const cans = rules.ammoCaches ? rules.ammoCaches.layout(seed) : [];
  const emptied = new Set(), robbed = new Set(), alarms = new Map();
  /* s until each pickup is back, as the browsers know them */
  const timers = { spots: [], guns: [] };
  let counted = now();
  const restocked = new Set();       /* kinds with one back, not yet told */
  Object.keys(timers).forEach(type => { timers[type] = where.pickups[type].map(() => 0); });
  const list = type => timers[type].map(Math.ceil);
  function count() {
    const dt = (now() - counted) / 1000;
    counted = now();
    Object.entries(timers).forEach(([type, left]) => left.forEach((s, i) => {
      if (!s) return;
      left[i] = Math.max(0, s - dt);
      if (!left[i]) restocked.add(type);
    }));
  }
  function restock(session) {
    count();
    restocked.forEach(type => session.broadcast(type, list(type)));
    restocked.clear();
  }
  /* who is drilling the vault door, and since when */
  const cracking = new Map();
  function watch(walkers) {
    cracking.forEach((since, id) => {
      const w = walkers.get(id);
      if (!w || !where.atVault(w)) cracking.delete(id);
    });
  }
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
    city.welcome(session, player);
    emptied.forEach(id => session.send(player, 'cachegone', [id, 0]));
    robbed.forEach(n => session.send(player, 'heist', [n, 0]));
    alarms.forEach((from, id) => {
      const since = Math.round((now() - from) / 1000);
      if (since < ALARM) session.send(player, 'alarm', [id, since]);
      else alarms.delete(id);
    });
    count();
    /* all of them: one who comes back may still hide what is there again */
    Object.keys(timers).forEach(type => session.send(player, type, list(type)));
    looted.forEach(d => session.send(player, 'looted', d));
  }
  const actions = {
    /* a thing goes to whoever asks for it first */
    /* a can goes to whoever stands by it and asks first */
    cachetake(session, player, id, at) {
      const can = cans.find(c => c.id === id);
      if (!can || emptied.has(id) || !at || Math.hypot(at.x - can.x, at.z - can.z) > CAN) return;
      emptied.add(id);
      session.broadcast('cachegone', [id, player.id]);
    },
    heist(session, player, d, at) {
      if (!Array.isArray(d) || !whole(d[0], 0, OPEN) || !at) return;
      const n = d[0];
      if (n === OPEN) {
        if (!where.atVault(at)) return;
        if (d[1] === 1) return void cracking.set(player.id, now());    /* the drill starts */
        if (!(now() - cracking.get(player.id) >= CRACK)) return;
      } else if (n === TILL && d[1] !== 1 ||     /* a hold-up: he says he aims */
          !where.loot(n, at) || n > 2 && n < TILL && !robbed.has(OPEN)) return;
      if (robbed.has(n)) return session.send(player, 'heist', [n, 0]);
      robbed.add(n);
      session.broadcast('heist', [n, player.id]);
    },
    alarm(session, player, d, at) {
      if (!Array.isArray(d) || typeof d[0] !== 'string' || d[0].length > 48 ||
          !where.indoors(d[0], at)) return;
      if (alarms.has(d[0]) && now() - alarms.get(d[0]) < ALARM * 1000 || alarms.size >= 500) return;
      alarms.set(d[0], now());
      session.broadcast('alarm', [d[0], 0], player);
    },
    /* a browser asks for one pickup, [kind, place]; the first in reach has it */
    pickup(session, player, d, at) {
      if (!Array.isArray(d) || d.length !== 2 || !whole(d[0], 0, 1) || !at) return;
      const type = ['spots', 'guns'][d[0]], p = where.pickups[type][d[1]];
      if (!p) return;
      count();
      /* taken already: his browser shows it lying there, so tell him again */
      if (timers[type][d[1]]) return session.send(player, type, list(type));
      /* the stands and guns are on the ground, and the game wants him there */
      if (!where.near(at, p, p.reach) || p.height && !(Math.abs(at.y || 0) <= p.height)) return;
      timers[type][d[1]] = p.wait;
      session.send(player, 'pickup', d);
      session.broadcast(type, list(type));
    },
    claim(session, player, d, at) {
      if (!thing(d) || !where.valuable(d[0], d[1], at)) return;
      const key = d.join(':');
      if (looted.has(key)) return session.send(player, 'looted', d);
      if (looted.size >= 2000) return;
      looted.set(key, d);
      session.send(player, 'claim', d);
      session.broadcast('looted', d, player);
    },
    leaf(session, player, d, at) {
      if (!door(d) || !where.door(d[0], d[1], d[2], at)) return;
      const key = d.slice(0, 3).join(':');
      if (!doors.has(key) && doors.size >= 500) return;
      doors.set(key, d);
      session.broadcast('leaf', d, player);
    },
    /* as js/models/farm-interiors.js: the building's number, door, open */
    farmdoor(session, player, d) {
      if (!Array.isArray(d) || d.length !== 3 || !farms.has(d[0]) ||
          !whole(d[1], 0, 1) || !whole(d[2], 0, 1)) return;
      const key = d[0] + ':' + d[1];
      if (d[2]) farmDoors.set(key, d);
      else farmDoors.delete(key);
      session.broadcast('farmdoor', d, player);
    },
    garden(session, player, d, at) {
      if (!Array.isArray(d) || d.length !== 3 || !whole(d[0], 0, 3) || d[0] === 2 ||
          !whole(d[1], 0, 19999) || !whole(d[2], 0, 1) || !where.garden(d[0], d[1], at)) return;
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
    again(session, player) {
      standing(session, player);
      city.again(player);
    },
    from(session, player, n) { city.from(player, n); },
    blow(session, player, d) {
      /* what falling rubble broke is for one browser to say (lan/collapse-contacts.js) */
      if (Array.isArray(d) && d[0] === 'contact' &&
          [...session.players.values()].some(p => p.id < player.id)) return;
      city.blow(player, d);
    },
    bunker: city.bunker,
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

  return { seed, time, place, welcome, mend, watch, restock, actions, city, CLOCK,
    surveyed: where.surveyed };
}

module.exports = { create };
