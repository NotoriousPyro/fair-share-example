/* A city that runs in the host program, with no browser of its own: the
 * pieces put together. server.js hands it the connections. */
'use strict';
const transport = require('./transport.js');
const rules = require('./rules.js');
const sessions = require('./session.js');
const worlds = require('./world.js');
const snapshots = require('./snapshot.js');

function create({ read, name, capacity, log = () => {} }) {
  const game = rules.load(read);
  const world = worlds.create(game), snapshot = snapshots.create(game);
  const left = new Map();     /* a browser's key -> where its player stood */
  const session = sessions.create(world.seed, {
    join(player) {
      const at = world.place(snapshot.walkers.values(), left.get(player.key));
      left.delete(player.key);
      snapshot.add(player, at);
      session.send(player, 'here', at);
      world.welcome(session, player);
    },
    leave(player) {
      const was = snapshot.remove(player);
      if (!was || !player.key) return;
      left.set(player.key, was);
      if (left.size > 200) left.delete(left.keys().next().value);
    },
    message(player, type, data, number) {
      if (type === 'm') snapshot.input(player, data, number);
      else if (type === 'at') snapshot.at(player, data);
      else if (type === 'up') snapshot.up(player, data);
      else if (Object.prototype.hasOwnProperty.call(world.actions, type)) {
        world.actions[type](session, player, data);
      }
    }
  }, log, capacity);

  const timers = [
    setInterval(() => snapshot.tick(session), snapshot.PERIOD),
    setInterval(() => session.broadcast('clock', world.time()), world.CLOCK)
  ];
  timers.forEach(t => t.unref());

  return {
    accept(request, socket) {
      const link = transport.upgrade(request, socket);
      if (!link) return socket.destroy();
      session.connect(link);
    },
    info: () => ({ name, players: session.players.size, capacity: session.capacity }),
    stop() {
      timers.forEach(clearInterval);
      session.players.forEach(p => p.link.close());
    },
    session, world, snapshot
  };
}

module.exports = { create };
