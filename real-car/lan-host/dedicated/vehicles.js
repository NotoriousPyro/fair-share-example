/* The vehicles of a city that has no host player: who drives, who rides,
 * where every car, tank and aircraft stands. The server takes the host's
 * part with the very rules a browser host uses (js/lan/vehicles.js,
 * aircraft.js and their helpers), so the two cannot come apart. It has no
 * town and draws nothing: what those rules would draw is stood in for here.
 *
 * Its own: a car stays where its driver disconnected, tanks are passed on
 * as their drivers tell them, and where the motorbike and the standby
 * ambulance were left is remembered for who joins. */
'use strict';
const vm = require('node:vm');

const FILES = ['js/vendor/three.min.js', 'js/data/pois.js', 'js/lan/tuning.js', 'js/lan/vehicles.js',
  'js/lan/aircraft-state.js', 'js/lan/aircraft.js', 'js/lan/jet-wreck.js', 'js/lan/aircraft-contact.js',
  'js/lan/respawn.js', 'js/lan/vehicle-respawn.js', 'js/vehicle-respawn.js'];
const STRAY = 1000;           /* cars of those who have left are numbered from here */
const STRAYS = 16;            /* most of them; the oldest goes first */
const CRAFTS = 8;
const OWN = 5, BIKE = 6;      /* car types, as vehicles.js numbers them */
const STANDBY = -1, DRIVEN = 6, NET = 7, CAR = 0;

const whole = (d, n) => Array.isArray(d) && d.length === n &&
  d.every(v => Number.isInteger(v) && Math.abs(v) <= 1e9);

function create(read, session, walkers, taken = () => {}) {
  const window = { RC: {}, addEventListener() {}, performance, console };
  window.window = window.self = window;
  const context = vm.createContext(window);
  const RC = window.RC;
  const types = new Map(), listeners = {};
  const rows = new Map(), burnt = new Set(), tanks = new Map(), hits = new Map();
  const spots = { bikeat: null, ambulanceat: null };
  const strays = [];
  let number = STRAY;

  function emit(type, a, b) { (listeners[type] || []).forEach(fn => fn(a, b)); }

  /* what is said to everybody tells what stands where */
  function note(type, d) {
    if (type === 'drive') {
      const id = d[0], row = d.slice(1);
      if (row[DRIVEN]) burnt.delete(id);
      const was = rows.get(id);
      if (row[DRIVEN] && row[NET] > 0 && !(was && was[NET] === row[NET])) taken(row[NET]);
      rows.set(id, row);
      const spot = row[DRIVEN] ? null : [row[2], row[4], row[5] * 1];
      if (row[0] === BIKE) spots.bikeat = spot;
      if (row[NET] === STANDBY) spots.ambulanceat = spot;
    } else if (type === 'boom') burnt.add(d);
    else if (type === 'gone' && d[0] === CAR) rows.delete(d[1]);
  }

  RC.lan = {
    role: 'host', id: 1, dedicated: true, capacity: session.capacity,
    get peers() { return [...session.players.keys()]; },
    generation: seat => session.players.get(seat) && session.players.get(seat).g,
    define(type, spec) { types.set(type, spec); },
    on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    send(type, data, to) {
      note(type, data);
      if (!to) return session.broadcast(type, data);
      const player = session.players.get(to);
      if (player) session.send(player, type, data);
    }
  };

  function put(id, x, z, h) {
    const w = walkers.get(id);
    if (w) Object.assign(w, { x, z, h, input: null });
  }
  RC.lanMotion = { player: id => walkers.get(id) || null, place: put, ride: put };

  FILES.forEach(name => {
    /* three must be there before the stand-ins are made of it */
    const code = read(name);
    if (!code) throw new Error('The game is missing ' + name);
    if (name === 'js/lan/tuning.js') standIns();
    vm.runInContext(String(code), context, { filename: name });
  });

  function standIns() {
    const THREE = window.THREE;
    const mesh = () => Object.assign(new THREE.Group(), { userData: {} });
    const nothing = () => {};
    const crafts = [];
    RC.core = { scene: { add: nothing, remove: nothing } };
    /* no player of its own: far from everything */
    RC.player = { state: { mode: 'foot', pos: new THREE.Vector3(1e9, 0, 1e9) } };
    RC.car = { addDynamicStatic: nothing, removeDynamicStatic: nothing, groundHeight: () => 0 };
    RC.traffic = { vehicles: [], build: mesh };
    RC.models = { sedan: mesh, sedanParts: { attach: nothing }, motorbike: { vehicle: mesh } };
    RC.carFirefx = { burnt: () => ({ group: null }), explode: () => null, remove: nothing };
    RC.audio = { explosion: nothing, farHorn: nothing };
    RC.jetWreck = { update: nothing, active: () => false, clear: nothing };
    RC.flight = {
      craft: null,
      crafts: () => crafts,
      pose(c, to) {
        c.mesh.position.set(to.x, to.y, to.z);
        c.yaw = to.yaw;
        c.speed = to.speed;
        c.power = to.power;
        c.grounded = to.grounded;
      },
      wreck(c) { c.burnt = true; c.speed = 0; },
      still(c) { c.speed = 0; },
      stand(c) {
        c.burnt = false;
        c.remote = null;
        c.mesh.position.copy(c.home);
        c.mesh.rotation.set(0, c.homeYaw, 0);
        c.yaw = c.homeYaw;
        c.speed = c.power = 0;
        c.grounded = true;
      }
    };
    /* a friend's tank left standing is timed like their car */
    RC.lanTanks = { abandoned: () => [...tanks].filter(([, d]) => !d[5]).map(([seat, d]) =>
      ({ seat, tank: { state: { pos: new THREE.Vector3(d[0] / 100, 0, d[1] / 100) } } })) };
  }

  /* The server has no airfield: the first browser says where the aircraft
     stand, which is the same in all of them. Centimetres and milliradians:
     [x, y, z, heading, door x, door z, jet] a craft. */
  function stands(list) {
    if (!Array.isArray(list) || list.length > CRAFTS || !list.every(s => whole(s, 7))) return;
    const THREE = window.THREE, crafts = RC.flight.crafts();
    for (let i = crafts.length; i < list.length; i++) {
      const [x, y, z, yaw, dx, dz, jet] = list[i].map((v, k) => k === 3 ? v / 1000 : v / 100);
      const mesh = new THREE.Group();
      mesh.userData = { jet: jet > 0 };
      const craft = { mesh, home: new THREE.Vector3(x, y, z), homeYaw: yaw, door: { x: dx, z: dz } };
      RC.flight.stand(craft);
      crafts.push(craft);
    }
  }

  RC.lanVehicles.init();
  RC.lanAircraftContact.init();
  RC.lanStartAgain.init();
  RC.lanRespawn.init();
  RC.lanAircraft.init();

  /* tanks: no town to fly a shell in, so each driver's word is passed on,
     and what a blast did to their own armour goes to everybody */
  const pose = d => whole(d, 6) ? d : null;
  const hit = d => whole(d, 7) && d[0] > 0 && d[0] <= 10000 ? d : null;
  types.set('tank', { relay: true, valid: pose });
  types.set('tankfire', { relay: true, valid: pose });
  types.set('tankgone', { relay: true, valid: d => d === 1 ? d : null });
  types.set('hurt', { valid: hit });
  types.set('carried', { valid: hit });
  function armour(d, from) {
    const list = hits.get(from) || [];
    if (list.length >= 200) return;
    list.push(d);
    hits.set(from, list);
    /* what they carried over they have already; the others do not */
    return [from].concat(d);
  }
  RC.lan.on('tank', (d, from) => tanks.set(from, d));
  RC.lan.on('tankgone', (d, from) => { tanks.delete(from); hits.delete(from); });
  RC.lan.on('hurt', (d, from) => {
    const said = tanks.has(from) && armour(d, from);
    if (said) session.broadcast('armour', said);
  });
  RC.lan.on('carried', (d, from) => {
    const said = armour(d, from);
    if (said) session.players.forEach(p => { if (p.id !== from) session.send(p, 'armour', said); });
  });

  function message(player, type, data) {
    if (type === 'stands') return stands(data);
    const spec = types.get(type);
    const clean = spec && spec.valid(data);
    if (clean === null || clean === undefined) return;
    if (spec.relay) session.relay(player, type, clean);
    emit(type, clean, player.id);
  }

  function join(player) {
    emit('join', player.id);
    for (const type in spots) if (spots[type]) session.send(player, type, spots[type]);
    hits.forEach((list, seat) => list.forEach(d => session.send(player, 'armour', [seat].concat(d))));
  }

  function leave(player) {
    const id = player.id, row = rows.get(id), wreck = burnt.has(id);
    rows.delete(id);
    burnt.delete(id);
    tanks.delete(id);
    hits.delete(id);
    emit('leave', id);
    if (!row) return;
    const spot = [row[2], row[4], row[5]];
    if (row[0] === BIKE && row[DRIVEN]) spots.bikeat = spot;
    if (row[NET] === STANDBY && row[DRIVEN]) spots.ambulanceat = spot;
    /* the bike and the standby ambulance each browser stands up itself; a
       player's own sedan goes with them */
    if (row[0] === OWN || row[0] === BIKE || row[NET] === STANDBY) return;
    const left = row.slice();
    left[DRIVEN] = 0;
    const stray = number++;
    emit('car', left, stray);
    strays.push(stray);
    if (wreck) {
      burnt.add(stray);
      session.broadcast('wreck', stray);
    }
    while (strays.length > STRAYS) {
      const old = strays.shift();
      if (!rows.has(old)) continue;
      session.broadcast('gone', [CAR, old, rows.get(old)[2], rows.get(old)[4]]);
      RC.lanVehicles.retire(old);
      rows.delete(old);
      burnt.delete(old);
    }
  }

  /* one who joins later hears which of the cars left behind are wrecks */
  RC.lan.on('join', id => {
    const player = session.players.get(id);
    strays.forEach(s => { if (burnt.has(s) && rows.has(s) && player) session.send(player, 'wreck', s); });
  });

  /* a second of the city's time: what lies left long enough is cleared */
  function tick() { RC.vehicleRespawn.update(1); }

  /* the kind of vehicle that seat is driving, or null */
  function driving(id) {
    const row = rows.get(id);
    return row && row[DRIVEN] && !burnt.has(id) ? RC.lanVehicles.TYPES[row[0]] : null;
  }

  /* every vehicle under way: [driver, x, y, z, h, riders, type, colour, net] */
  const driven = () => [...rows].filter(([id]) => driving(id))
    .map(([id, row]) => {
      /* a borrowed car answers to the seat at its wheel: the town's thread
         looks the driver up by seat, not by the car's own row number */
      const wheel = [...session.players.keys()].find(seat => {
        const s = RC.lanVehicles.sitting(seat);
        return s && s.seat === 0 && RC.lanVehicles.carOf(seat) === id;
      });
      return [wheel === undefined ? id : wheel, row[2] / 100, row[3] / 100, row[4] / 100, row[5] / 1000,
        [...session.players.keys()].filter(seat => seat !== id && RC.lanVehicles.carOf(seat) === id),
        row[0], row[1], row[7]];
    });

  return { message, join, leave, tick, driving, driven, handles: type => type === 'stands' || types.has(type) };
}

module.exports = { create, FILES, STRAY };
