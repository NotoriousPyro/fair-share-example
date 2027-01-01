/* A city that runs in the host program, with no browser of its own: the
 * pieces put together. server.js hands it the connections. */
'use strict';
const transport = require('./transport.js');
const rules = require('./rules.js');
const sessions = require('./session.js');
const worlds = require('./world.js');
const permissions = require('./permissions.js');
const snapshots = require('./snapshot.js');

function create({ read, name, capacity, password, log = () => {} }) {
  const game = rules.load(read);
  const world = worlds.create(game), snapshot = snapshots.create(game);
  const session = sessions.create(world.seed, {
    join(player) {
      const at = world.place(player.id);
      snapshot.add(player, at);
      session.send(player, 'here', at);
      world.welcome(session, player);
    },
    leave: player => snapshot.remove(player),
    message(player, type, data, number) {
      if (type === 'm') snapshot.input(player, data, number);
      else if (type === 'at') snapshot.at(player, data);
      else if (Object.prototype.hasOwnProperty.call(world.actions, type)) {
        world.actions[type](session, player, data, snapshot.walkers.get(player.id));
      }
    }
  }, log, capacity, permissions.create(password));

  const timers = [
    setInterval(() => snapshot.tick(session), snapshot.PERIOD),
    setInterval(() => session.broadcast('clock', world.time()), world.CLOCK)
  ];
  timers.forEach(t => t.unref());

  return {
    accept(request, socket) {
      const link = transport.upgrade(request, socket);
      if (!link) return socket.destroy();
      session.connect(link, request.socket.remoteAddress);
    },
    info: () => ({ name, players: session.players.size, capacity: session.capacity,
      locked: session.access.locked }),
    stop() {
      timers.forEach(clearInterval);
      session.players.forEach(p => {
        p.link.send(JSON.stringify({ t: 'stopped' }));
        p.link.close();
      });
    },
    session, world, snapshot
  };
}

module.exports = { create };
