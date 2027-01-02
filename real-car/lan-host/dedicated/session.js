/* Who is in the city: seats, names, joining and leaving. The server is seat 1
 * and has no body, so no player is ever the host. Players have seats 2 onwards,
 * as many as the operator chose. A seat is free for the next one once left; g
 * numbers each connection, so nothing of the one before is taken for his. */
'use strict';
const permissions = require('./permissions.js');

const CAPACITY = 32, MOST = 64;   /* players at once: unless told, and at all */
const HELLO = 5000;           /* ms to say who one is */

const clean = text => typeof text !== 'string' ? '' :
  Array.from(text.slice(0, 100).replace(/[^\p{L}\p{M}\p{N} '_-]/gu, '').replace(/ +/g, ' ').trim())
    .slice(0, 24).join('').trim();

/* events: join(player), leave(player), message(player, type, data, number) */
function create(seed, events, log = () => {}, capacity = CAPACITY, access = permissions.create()) {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MOST) {
    throw new Error('A city holds from 1 to ' + MOST + ' players, not ' + capacity);
  }
  const players = new Map(), waiting = new Set();
  let joinings = 0;

  const text = (type, data, extra) => JSON.stringify(Object.assign({ t: type, id: 1, d: data }, extra));
  function send(player, type, data) { player.link.send(text(type, data)); }
  function broadcast(type, data, except) {
    players.forEach(p => { if (p !== except) send(p, type, data); });
  }

  /* one player's word to all the others, under their own seat */
  function relay(from, type, data) {
    const said = JSON.stringify({ t: type, id: from.id, d: data });
    players.forEach(p => { if (p !== from) p.link.send(said); });
  }

  function settle(player, wanted) {
    let name = clean(wanted);
    if (/^(host|player \d+)$/i.test(name)) name = '';
    const taken = [...players.values()].filter(p => p !== player).map(p => p.name.toLowerCase());
    for (let n = 2, base = name; name && taken.includes(name.toLowerCase()); n++) name = base + ' ' + n;
    const same = player.name === name;
    player.name = name;
    if (same) return;
    const all = {};
    players.forEach(p => { if (p.name) all[p.id] = p.name; });
    broadcast('names', all);
  }

  /* the same browser again, before its lost connection was given up: that one
     goes now, so he is not in the city twice */
  function replace(key) {
    if (!key) return;
    players.forEach(p => { if (p.key === key) p.link.close(); });
  }

  function admit(link, key) {
    let id = 2;
    while (players.has(id)) id++;
    if (players.size >= capacity) {
      link.send(JSON.stringify({ t: 'full', capacity }));
      link.close();
      return null;
    }
    const player = { id, g: ++joinings, link, key, name: null };
    link.send(JSON.stringify({ t: 'welcome', id, seed, g: player.g, dedicated: true, capacity }));
    players.forEach(other => {
      other.link.send(JSON.stringify({ t: 'join', id, g: player.g }));
      link.send(JSON.stringify({ t: 'join', id: other.id, g: other.g }));
    });
    players.set(id, player);
    return player;
  }

  function connect(link, address = '') {
    /* no more half-open visitors than seats, twice over */
    if (waiting.size >= capacity * 2) return link.close();
    let player = null;
    waiting.add(link);
    const late = setTimeout(() => link.close(), HELLO);
    link.onmessage = raw => {
      let m;
      try { m = JSON.parse(raw); } catch { return link.close(); }
      if (!m || typeof m.t !== 'string') return link.close();
      if (!player) {
        if (m.t !== 'hello') return link.close();
        waiting.delete(link);
        clearTimeout(late);
        const no = access.refuse(m.p, address);
        if (no) {
          link.send(JSON.stringify({ t: 'denied', why: no }));
          return link.close();
        }
        const key = typeof m.k === 'string' && m.k.length >= 16 && m.k.length <= 64 ? m.k : '';
        replace(key);
        player = admit(link, key);
        if (!player) return;
        settle(player, m.d);
        log((player.name || 'Player ' + player.id) + ' joined (' + players.size + ' of ' + capacity + ')');
        events.join(player);
      } else if (m.t === 'bye') link.close();
      else if (m.t === 'names') settle(player, m.d);
      else if (players.get(player.id) === player) events.message(player, m.t, m.d, m.n);
    };
    link.onclose = () => {
      waiting.delete(link);
      clearTimeout(late);
      if (!player || players.get(player.id) !== player) return;
      players.delete(player.id);
      players.forEach(p => p.link.send(JSON.stringify({ t: 'leave', id: player.id })));
      log((player.name || 'Player ' + player.id) + ' left (' + players.size + ' of ' + capacity + ')');
      events.leave(player);
    };
  }

  /* the operator's: shows a player out */
  function kick(player) {
    player.link.send(JSON.stringify({ t: 'kicked' }));
    player.link.close();
  }

  /* the operator's: lets this connection do what a host may, or no longer */
  function own(player, on) {
    player.owner = on;
    player.link.send(JSON.stringify({ t: 'owner', d: on }));
  }

  return { connect, send, broadcast, relay, kick, own, players, capacity, access };
}

module.exports = { create, clean, CAPACITY, MOST };
