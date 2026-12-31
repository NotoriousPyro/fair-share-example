/* The list of games on this host and the passing of the two WebRTC codes
 * between a host's browser and a friend's. Kept in memory only; whatever is
 * not asked for again soon is forgotten. */
'use strict';
const crypto = require('node:crypto');

const GAME_LIFE = 15000;      /* ms a game stays listed without a word from it */
const ASK_LIFE = 120000;      /* ms a request to join lives */
const MOST_GAMES = 16, MOST_ASKS = 8;
const CODE = 16000;           /* characters of one invite or reply */

function create(now = Date.now) {
  const games = new Map(), asks = new Map();
  const secret = () => crypto.randomBytes(18).toString('base64url');
  const text = (value, most) => typeof value === 'string' ? value.slice(0, most) : '';
  const name = value => text(value, 24).replace(/[^\p{L}\p{N} '_-]/gu, '').trim() || 'A player';

  function sweep() {
    for (const [id, game] of games) if (now() - game.seen > GAME_LIFE) games.delete(id);
    for (const [id, ask] of asks) if (now() - ask.made > ASK_LIFE || !games.has(ask.game)) asks.delete(id);
  }
  function owned(body) {
    const game = games.get(body.game);
    return game && game.key === body.key ? game : null;
  }

  const actions = {
    list() {
      return { games: [...games].map(([id, g]) => ({ id, name: g.name, players: g.players })) };
    },
    open(body) {
      if (games.size >= MOST_GAMES) return { error: 'Too many games on this computer' };
      const id = secret(), key = secret();
      games.set(id, { key, name: name(body.name), players: 1, seen: now() });
      return { game: id, key };
    },
    /* the host says it is still there, and hears who is waiting */
    beat(body) {
      const game = owned(body);
      if (!game) return { gone: true };
      game.seen = now();
      game.players = Math.min(4, Math.max(1, body.players | 0));
      return { asks: [...asks].filter(([, a]) => a.game === body.game && a.state !== 'refused')
        .map(([id, a]) => ({ ask: id, name: a.name, state: a.state, reply: a.reply })) };
    },
    close(body) {
      if (owned(body)) games.delete(body.game);
      return {};
    },
    ask(body) {
      if (!games.has(body.game)) return { error: 'That game has ended' };
      if ([...asks.values()].filter(a => a.game === body.game && a.state !== 'refused').length >= MOST_ASKS) {
        return { error: 'Too many people are waiting for that game' };
      }
      const id = secret();
      asks.set(id, { game: body.game, name: name(body.name), made: now(), state: 'waiting' });
      return { ask: id };
    },
    /* the host lets one in (with its invite) or turns one away */
    answer(body) {
      const ask = owned(body) && asks.get(body.ask);
      if (!ask || ask.game !== body.game) return { error: 'That request has gone' };
      const invite = text(body.invite, CODE);
      ask.state = invite ? 'invited' : 'refused';
      ask.invite = invite;
      return {};
    },
    reply(body) {
      const ask = asks.get(body.ask);
      if (!ask || ask.state !== 'invited') return { error: 'That request has gone' };
      ask.reply = text(body.reply, CODE);
      ask.state = 'replied';
      return {};
    },
    /* the friend looks what became of the request */
    status(body) {
      const ask = asks.get(body.ask);
      if (!ask) return { state: 'gone' };
      return { state: ask.state, invite: ask.state === 'invited' ? ask.invite : undefined };
    },
    /* joined, or given up */
    done(body) {
      const ask = asks.get(body.ask);
      if (ask) asks.delete(body.ask);
      return {};
    }
  };

  return {
    run(action, body) {
      sweep();
      return Object.prototype.hasOwnProperty.call(actions, action) ? actions[action](body || {}) : null;
    }
  };
}

module.exports = { create };
