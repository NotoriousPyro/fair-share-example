/* What is done to the city, kept while the program runs: every blow on a
 * building in order (js/lan/state.js breaks each browser's town from that
 * list), its repair, the bunker's doors and the one warhead (js/warhead.js).
 * The clocks run whether or not anybody is there. The server has no town, but
 * knows every building (js/world/building-registry.js) and keeps for each
 * the time it was last harmed. It times the warhead's front itself; what a
 * building shields from an ordinary blast only the town knows (sight). */
'use strict';
const { plot } = require('./places.js');

const EPOCH = 1, BATCH = 4;      /* blows a tick to each, as a browser host */
const MOST = 4000;
const QUIET = 300000, FRIEND = 80; /* ms and m, as js/building-restoration.js */
const FUSE = 30, RESTOCK = 300;  /* s, as js/warhead.js */
/* ms between the two presses, as js/warhead.js, give or take the wire */
const SOONEST = 500, LATEST = 6500;
const NEAR = 5;                  /* m: this close to a case or the cradle */
const SMALL = 3;                 /* m from a shed's or garage's middle to its corner */
const SITE = { x: -440, z: 430 }; /* the bunker, as js/models/army-bunker.js */
const CRADLE = { x: -440, z: 419 };
const INSIDE = 30;               /* m from its middle: at one of its doors */
const BUNKER = -1;               /* its number among what mends, as js/lan/state.js */
const LOOK = 1000;               /* ms between repairs and warhead pictures */
const near = (at, p, m) => !!at && Math.hypot(at.x - p.x, at.z - p.z) <= m;
const DOORS = ['front', 'vault', 'back'];
/* the furniture the warhead throws: radius and joules, as js/blast-effects.js */
const WAR = [70, 2200000];
/* the blows on one building, which name it first */
const ON_ONE = /^(hit|porch|post|column|rotor|breach|contact)$/;
/* the blows a browser may ask for; the rest are the city's to say */
const ASKED = ['blast', 'hit', 'porch', 'post', 'column', 'rotor', 'furniture', 'bunker', 'bunkerHit', 'breach', 'contact'];

/* sight(point, radius, done): done(ids) the buildings a blast there gets at,
   or done() where there is no saying. detonated(point, seat): the warhead
   that seat armed has gone off */
function create(rules, now = Date.now, sight = (at, radius, done) => done(), detonated = () => {}) {
  const log = [], sent = new WeakMap(), open = new Set();
  const catalogue = new Map(rules.buildingRegistry.catalogue());
  const harmed = new Map();      /* building or BUNKER -> when last */
  let blows = [];                /* with buildings still broken: { n, left } */
  let stocked = true, due = 0, number = 0, last = now();
  const carriers = new Map();    /* seat -> 'cradle' or 'case' */
  const pressed = new Map();     /* seat -> when he first pressed to arm */
  let bombs = [], cases = [];    /* { id, at: [x, y, z, h], seat, from, left } */
  let looked = now();
  const waves = [];              /* fronts under way: { at, since, queue } */

  /* the sheds and garages, from the town once it is built
     (dedicated/population.js): [[id, { x, z, half }]] */
  function built(list) {
    list.forEach(([id, b]) => catalogue.set(id, b));
  }

  /* whether the city has such a building. Until the town has told of its
     sheds and garages, or with no town, one is learnt of when first struck */
  function known(id) {
    if (catalogue.has(id)) return true;
    if (!Number.isSafeInteger(id)) return false;
    const { x, z } = rules.buildingRegistry.at(id);
    if (!plot(rules, x, z)) return false;
    catalogue.set(id, { x, z, half: SMALL });
    return true;
  }

  /* the buildings a blow may have harmed */
  function reached(kind, d, only) {
    if (only) return only;
    if (ON_ONE.test(kind)) return [d[0]];
    if (kind === 'wave') return [d[3]];
    if (kind === 'bunker') return Math.hypot(SITE.x - d[0], SITE.z - d[2]) <= d[3] + INSIDE ? [BUNKER] : [];
    if (kind === 'bunkerHit') return Math.hypot(SITE.x - d[0], SITE.z - d[2]) <= INSIDE ? [BUNKER] : [];
    if (kind !== 'blast' && kind !== 'furniture') return [];
    const [x, , z, radius] = d;
    return [...catalogue].filter(([, b]) => Math.hypot(b.x - x, b.z - z) <= radius + b.half)
      .map(([id]) => id);
  }

  function note(kind, data, only) {
    if (log.length >= MOST) return;
    const left = reached(kind, data, only).filter(id => id === BUNKER || known(id));
    left.forEach(id => harmed.set(id, now()));
    if (left.length) blows.push({ n: log.length, left: new Set(left) });
    log.push([kind, data, now(), only]);
  }

  function blow(player, m) {
    if (!Array.isArray(m) || !ASKED.includes(m[0]) || !rules.lanState.blow(m[0], m[1]) ||
        ON_ONE.test(m[0]) && !known(m[1][0])) return;
    const [kind, d, spared] = m;
    if (kind !== 'blast') return note(kind, d);
    sight({ x: d[0], y: d[1], z: d[2] }, d[3], ids =>
      note(kind, d, ids && ids.filter(id => id !== spared).slice(0, 100)));
  }

  /* the buildings a front will get to, and when */
  function front([x, y, z]) {
    const queue = [...catalogue].map(([id, b]) => [id, Math.max(0, Math.hypot(b.x - x, b.z - z) - b.half)])
      .filter(([, d]) => d < rules.warheadWave.REACH)
      .map(([id, d]) => ({ id, after: rules.warheadEffects.arrival(d) }))
      .sort((a, b) => a.after - b.after);
    waves.push({ at: [x, y, z], since: now(), queue });
  }

  function advance() {
    waves.forEach(w => {
      while (w.queue.length && w.queue[0].after <= (now() - w.since) / 1000) {
        note('wave', [...w.at, w.queue.shift().id]);
      }
    });
    while (waves.length && !waves[0].queue.length) waves.shift();
  }

  /* one a look, the longest quiet first, with nobody near. A blow whose
     buildings all stand again is not shown to one who comes later. The bunker
     is mended shut, or a door that broke while open would differ between them */
  function mend(session, walkers) {
    const here = [...walkers];
    const due = [...harmed].filter(([id, when]) => now() - when >= QUIET &&
      !here.some(w => near(w, id === BUNKER ? SITE : catalogue.get(id), FRIEND))).sort((a, b) => a[1] - b[1])[0];
    if (!due || log.length >= MOST) return;
    const id = due[0];
    harmed.delete(id);
    blows = blows.filter(b => {
      b.left.delete(id);
      if (b.left.size) return true;
      log[b.n] = ['skip', [], log[b.n][2]];
      return false;
    });
    note('restore', [id]);
    if (id !== BUNKER) return;
    open.clear();
    DOORS.forEach(name => session.broadcast('bunker', ['door', name, false]));
  }

  /* each is sent the list from where he has got to */
  function stream(session) {
    session.players.forEach(p => {
      let n = sent.get(p) || 0;
      for (const end = Math.min(log.length, n + BATCH); n < end; n++) {
        let [kind, d, when, only] = log[n];
        if (kind === 'warhead') d = d.slice(0, 3).concat(Math.round((now() - when) / 1000));
        session.send(p, 'op', rules.lanCatchUp.dated(only ? [EPOCH, n, kind, d, only] : [EPOCH, n, kind, d], now() - when));
      }
      sent.set(p, n);
    });
  }

  /* ---- the warhead ---- */

  const state = () => ['state', [stocked ? 1 : 0, carriers.size ? 1 : 0,
    bombs.map(b => [b.id, ...b.at, b.left]), cases.map(c => [c.id, ...c.at]), 0]];
  const tell = session => session.broadcast('bunker', state());

  function giveBack(from) {
    if (from === 'cradle') {
      stocked = true;
      due = 0;
    }
  }

  function reclaim(seat) {
    const from = carriers.get(seat);
    carriers.delete(seat);
    pressed.delete(seat);
    bombs.filter(b => b.seat === seat).forEach(b => giveBack(b.from));
    bombs = bombs.filter(b => b.seat !== seat);
    giveBack(from);
  }

  function bunker(session, player, m, at) {
    if (!Array.isArray(m) || m.length > 3 || typeof m[0] !== 'string') return;
    const [what, value, flag] = m, seat = player.id;
    if (what === 'door') {
      if (!DOORS.includes(value) || !near(at, SITE, INSIDE)) return;
      if (flag) open.add(value);
      else open.delete(value);
      return session.broadcast('bunker', ['door', value, !!flag], player);
    }
    if (what === 'take' && !carriers.has(seat)) {
      let from = 'cradle';
      if (value) {
        const c = cases.find(c => c.id === value);
        if (!c || !at || Math.hypot(at.x - c.at[0], at.z - c.at[2]) > NEAR) return;
        cases = cases.filter(o => o !== c);
        from = 'case';
      } else {
        if (!stocked || !near(at, CRADLE, NEAR)) return;
        stocked = false;
        due = RESTOCK;
      }
      carriers.set(seat, from);
      session.send(player, 'bunker', ['yours', from]);
    } else if (what === 'press' && carriers.has(seat)) {
      pressed.set(seat, now());
      return;
    } else if (what === 'arm' && carriers.has(seat) && at) {
      const since = now() - pressed.get(seat);
      if (!(since >= SOONEST && since <= LATEST)) return;
      pressed.delete(seat);
      bombs.push({ id: ++number, seat, from: carriers.get(seat), left: FUSE,
        at: [at.x - Math.sin(at.h) * 0.8, (at.y || 0) + 0.2, at.z - Math.cos(at.h) * 0.8, at.h + Math.PI / 2] });
      carriers.delete(seat);
    } else if (what === 'back') reclaim(seat);
    else return;
    tell(session);
  }

  function leave(session, player) {
    reclaim(player.id);
    tell(session);
  }

  function welcome(session, player) {
    DOORS.forEach(name => session.send(player, 'bunker', ['door', name, open.has(name)]));
    session.send(player, 'bunker', state());
  }

  function tick(session, walkers) {
    const dt = (now() - last) / 1000;
    last = now();
    if (!stocked) {
      due -= dt;
      /* five minutes after it was taken, whatever became of it */
      if (due <= 0) {
        stocked = true;
        tell(session);
      }
    }
    bombs.slice().forEach(b => {
      b.left -= dt;
      if (b.left > 0) return;
      bombs = bombs.filter(o => o !== b);
      const [x, y, z] = b.at;
      note('warhead', [x, y, z, 0]);
      note('furniture', [x, y, z, ...WAR]);
      note('bunker', [x, y, z, ...WAR]);
      front(b.at);
      detonated({ x, y, z }, b.seat);
      tell(session);
    });
    if (now() - looked >= LOOK) {
      looked = now();
      mend(session, walkers);
      if (bombs.length) tell(session);     /* the one fuse everybody reads */
    }
    advance();
    stream(session);
  }

  /* note(kind, data): also for later rules of the city's own, such as its
     mending or the warhead's wave; each browser takes them in order */
  return { blow, bunker, welcome, leave, tick, log, note, built,
    /* one who started his own town over, or missed some */
    again(player) { sent.set(player, 0); },
    from(player, n) { if (Number.isSafeInteger(n) && n >= 0) sent.set(player, Math.min(n, log.length)); }
  };
}

module.exports = { create };
