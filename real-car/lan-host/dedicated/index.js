/* A city that runs in the host program, with no browser of its own: the
 * pieces put together. server.js hands it the connections. */
'use strict';
const transport = require('./transport.js');
const rules = require('./rules.js');
const sessions = require('./session.js');
const worlds = require('./world.js');
const permissions = require('./permissions.js');
const snapshots = require('./snapshot.js');
const garage = require('./vehicles.js');
const populations = require('./population.js');
const errands = require('./missions.js');
const weapons = require('./arms.js');
const combat = require('./combat.js');

function create({ read, name, capacity, password, log = () => {}, town = true }) {
  const game = rules.load(read);
  const world = worlds.create(game, Date.now, (...ask) => population.sight(...ask),
      (...blast) => population.warhead(...blast)),
    snapshot = snapshots.create(game);
  const left = new Map();     /* a browser's key -> where its player stood */
  const session = sessions.create(world.seed, {
    join(player) {
      const at = world.place(snapshot.walkers.values(), left.get(player.key));
      left.delete(player.key);
      snapshot.add(player, at);
      session.send(player, 'here', at);
      world.welcome(session, player);
      vehicles.join(player);
      missions.join(session, player);
    },
    leave(player) {
      vehicles.leave(player);
      missions.leave(player);
      const was = snapshot.remove(player);
      world.city.leave(session, player);
      if (!was || !player.key) return;
      left.set(player.key, was);
      if (left.size > 200) left.delete(left.keys().next().value);
    },
    message(player, type, data, number) {
      if (type === 'crime' || type === 'hijack' || type === 'wear') population.message(player.id, type, data);
      else if (type === 'm') snapshot.input(player, data, number);
      else if (type === 'at') snapshot.at(player, data);
      else if (type === 'up') snapshot.up(player, data);
      else if (type === 'errand') missions.message(session, player, data);
      else if (Object.prototype.hasOwnProperty.call(world.actions, type)) {
        world.actions[type](session, player, data, snapshot.walkers.get(player.id));
      } else if (combat.message(session, player, type, data, population)) return;
      else if (arms.handles(type)) arms.message(session, player, type, data);
      else if (vehicles.handles(type)) vehicles.message(player, type, data);
    }
  }, log, capacity, permissions.create(password));
  const vehicles = garage.create(read, session, snapshot.walkers, net => population.taken(net));

  const arms = weapons.create(read, { walkers: snapshot.walkers, driving: vehicles.driving });

  const missions = errands.create(game, { walkers: snapshot.walkers, driving: vehicles.driving });

  /* traffic, passers-by and police round every player */
  const population = populations.create({ read, log, walkers: snapshot.walkers,
    surveyed: world.surveyed, built: world.city.built, cars: vehicles.driven,
    send(type, data, id) {
      if (id === undefined) return session.broadcast(type, data);
      const p = session.players.get(id);
      if (p) p.link.send(JSON.stringify({ t: type, id: 1, d: data }), type !== 'busted');
    } });

  const timers = [
    setInterval(() => {
      snapshot.tick(session);
      world.city.tick(session, snapshot.walkers.values());
      world.watch(snapshot.walkers);
      missions.tick(session);
      world.restock(session);
    }, snapshot.PERIOD),
    setInterval(() => { if (town) population.tick(); }, population.STEP),
    setInterval(() => {
      session.broadcast('clock', world.time());
      world.mend(session, snapshot.walkers.values());
    }, world.CLOCK),
    setInterval(() => vehicles.tick(), 1000)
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
      population.stop();
      session.players.forEach(p => {
        p.link.send(JSON.stringify({ t: 'stopped' }));
        p.link.close();
      });
    },
    session, world, snapshot, vehicles, population, missions
  };
}

module.exports = { create };
