/* Who is in the city: seats, names, joining and leaving. The server is seat 1
 * and has no body, so no player is ever the host. Seats 2 to 4 are those the
 * browser game can draw today. */
'use strict';

const SEATS = [2, 3, 4];
const HELLO = 5000;           /* ms to say who one is */

const clean = text => typeof text !== 'string' ? '' :
  Array.from(text.slice(0, 100).replace(/[^\p{L}\p{M}\p{N} '_-]/gu, '').replace(/ +/g, ' ').trim())
    .slice(0, 24).join('').trim();

/* events: join(player), leave(player), message(player, type, data, number) */
function create(seed, events, log = () => {}) {
  const players = new Map(), waiting = new Set();
  let joinings = 0;

  const text = (type, data, extra) => JSON.stringify(Object.assign({ t: type, id: 1, d: data }, extra));
  function send(player, type, data) { player.link.send(text(type, data)); }
  function broadcast(type, data, except) {
    players.forEach(p => { if (p !== except) send(p, type, data); });
  }

  function settle(player, wanted) {
    let name = clean(wanted);
    if (/^(host|player [1-4])$/i.test(name)) name = '';
    const taken = [...players.values()].filter(p => p !== player).map(p => p.name.toLowerCase());
    for (let n = 2, base = name; name && taken.includes(name.toLowerCase()); n++) name = base + ' ' + n;
    player.name = name;
    const all = {};
    players.forEach(p => { if (p.name) all[p.id] = p.name; });
    broadcast('names', all);
  }

  function admit(link) {
    const id = SEATS.find(seat => !players.has(seat));
    if (!id) {
      link.send(JSON.stringify({ t: 'full' }));
      link.close();
      return null;
    }
    const player = { id, g: ++joinings, link, name: '' };
    link.send(JSON.stringify({ t: 'welcome', id, seed, g: player.g, dedicated: true }));
    players.forEach(other => {
      other.link.send(JSON.stringify({ t: 'join', id, g: player.g }));
      link.send(JSON.stringify({ t: 'join', id: other.id, g: other.g }));
    });
    players.set(id, player);
    return player;
  }

  function connect(link) {
    /* no more half-open visitors than seats, twice over */
    if (waiting.size >= SEATS.length * 2) return link.close();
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
        player = admit(link);
        if (!player) return;
        settle(player, m.d);
        log((player.name || 'Player ' + player.id) + ' joined (' + players.size + ' of ' + SEATS.length + ')');
        events.join(player);
      } else if (m.t === 'bye') link.close();
      else if (m.t === 'names') settle(player, m.d);
      else events.message(player, m.t, m.d, m.n);
    };
    link.onclose = () => {
      waiting.delete(link);
      clearTimeout(late);
      if (!player || players.get(player.id) !== player) return;
      players.delete(player.id);
      players.forEach(p => p.link.send(JSON.stringify({ t: 'leave', id: player.id })));
      log((player.name || 'Player ' + player.id) + ' left (' + players.size + ' of ' + SEATS.length + ')');
      events.leave(player);
    };
  }

  return { connect, send, broadcast, players, capacity: SEATS.length };
}

module.exports = { create, clean };
