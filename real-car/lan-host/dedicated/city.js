/* What is done to the city, kept while the program runs: every blow on a
 * building in order (js/lan/state.js breaks each browser's town from that
 * list), its repair, the bunker's doors and the one warhead (js/warhead.js).
 * The clocks run whether or not anybody is there. The server has no town, so
 * a patch is mended by where it was struck, not by which buildings fell. */
'use strict';

const EPOCH = 1, BATCH = 4;      /* blows a tick to each, as a browser host */
const MOST = 4000;
const QUIET = 300000, FRIEND = 80; /* ms and m, as js/building-restoration.js */
const FUSE = 30, RESTOCK = 300;  /* s, as js/warhead.js */
/* ms between the two presses, as js/warhead.js, give or take the wire */
const SOONEST = 500, LATEST = 6500;
const NEAR = 5;                  /* m: this close to a case or the cradle */
const SITE = { x: -440, z: 430 }; /* the bunker, as js/models/army-bunker.js */
const CRADLE = { x: -440, z: 419 };
const INSIDE = 30;               /* m from its middle: at one of its doors */
const LOOK = 1000;               /* ms between repairs and warhead pictures */
const near = (at, p, m) => !!at && Math.hypot(at.x - p.x, at.z - p.z) <= m;
const DOORS = ['front', 'vault', 'back'];
/* the warhead's outer ring and joules, as js/blast-effects.js */
const WAR = [70, 2200000];
/* the blows a browser may ask for; the rest are the city's to say */
const ASKED = ['blast', 'hit', 'porch', 'post', 'rotor', 'furniture', 'breach'];

function create(rules, now = Date.now) {
  const log = [], sent = new WeakMap(), open = new Set();
  let blows = [];                /* not yet mended: { n, x, z, r, when } */
  let stocked = true, due = 0, number = 0, last = now();
  const carriers = new Map();    /* seat -> 'cradle' or 'case' */
  const pressed = new Map();     /* seat -> when he first pressed to arm */
  let bombs = [], cases = [];    /* { id, at: [x, y, z, h], seat, from, left } */
  let looked = now();

  function note(kind, data, x, z, r) {
    if (log.length >= MOST) return;
    if (x !== undefined) {
      const body = /^(hit|porch|post|rotor|breach)$/.test(kind) ? data[0] : null;
      blows.push({ n: log.length, x, z, r, body, when: now() });
    }
    log.push([kind, data, now()]);
  }

  /* where a blow landed, and how far it reaches */
  function struck(kind, d, at) {
    if (kind === 'blast' || kind === 'furniture') return [d[0], d[2], d[3]];
    if (kind === 'hit' || kind === 'porch') return [d[1], d[2], 2];
    if (kind === 'rotor') return [d[1], d[3], 5];
    return at ? [at.x, at.z, 8] : [];
  }

  function blow(player, m, at) {
    if (!Array.isArray(m) || !ASKED.includes(m[0]) || !rules.lanState.blow(m[0], m[1])) return;
    note(m[0], m[1], ...struck(m[0], m[1], at));
  }

  /* one a look, quiet for long enough, with nobody near: a building that was
     struck by itself is mended by itself; a blast's patch waits until nothing
     fresher lies near it */
  function mend(walkers) {
    const here = [...walkers], old = b => now() - b.when >= QUIET;
    const touch = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= a.r + b.r + 15;
    const same = (a, b) => a.body !== null ? a.body === b.body :
      b.body === null && a.x === b.x && a.z === b.z && a.r === b.r;
    const one = blows.find(b => old(b) &&
      !blows.some(o => !old(o) && (same(b, o) || (b.body === null || o.body === null) && touch(o, b))) &&
      !here.some(w => Math.hypot(w.x - b.x, w.z - b.z) < b.r + FRIEND));
    if (!one || log.length >= MOST) return;
    blows = blows.filter(b => {
      if (!same(one, b)) return true;
      log[b.n] = ['skip', [], b.when];   /* a late joiner need not break it */
      return false;
    });
    if (one.body !== null) note('restore', [one.body]);
    else note('mend', [one.x, one.z, one.r]);
  }

  /* each is sent the list from where he has got to */
  function stream(session) {
    session.players.forEach(p => {
      let n = sent.get(p) || 0;
      for (const end = Math.min(log.length, n + BATCH); n < end; n++) {
        let [kind, d, when] = log[n];
        if (kind === 'warhead') d = d.slice(0, 3).concat(Math.round((now() - when) / 1000));
        session.send(p, 'op', [EPOCH, n, kind, d]);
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
      note('blast', [x, y, z, ...WAR], x, z, WAR[0]);
      note('furniture', [x, y, z, ...WAR], x, z, WAR[0]);
      tell(session);
    });
    if (now() - looked >= LOOK) {
      looked = now();
      mend(walkers);
      if (bombs.length) tell(session);     /* the one fuse everybody reads */
    }
    stream(session);
  }

  /* note(kind, data): also for later rules of the city's own, such as its
     mending or the warhead's wave; each browser takes them in order */
  return { blow, bunker, welcome, leave, tick, log, note,
    /* one who started his own town over, or missed some */
    again(player) { sent.set(player, 0); },
    from(player, n) { if (Number.isSafeInteger(n) && n >= 0) sent.set(player, Math.min(n, log.length)); }
  };
}

module.exports = { create };
