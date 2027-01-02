/* Where the things a browser may ask the city for really are. The places come
 * from the game's own layout files (rules.js); the doors and valuables of a
 * home as the game's town thread measured them (population.js); what only
 * exists as a model in a browser is repeated here, and a test holds it to the
 * game's. Reaches are the game's, with SLACK for the walk between two
 * messages. */
'use strict';

const SLACK = 0.5;
const LEVEL = 1.5;      /* m of height, as the game: more is another floor */
const near = (at, p, m) => !!at && Math.hypot(at.x - p.x, at.z - p.z) <= m;

/* a building's own x, z (+z is its front) in the world */
function out(p, lx, lz) {
  const r = p.rotationY || 0, c = Math.cos(r), s = Math.sin(r);
  return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c };
}

/* m from an estate house's middle: as far as its yard and shed reach */
const YARD = 20;

/* Sheds and garages are in no list: the town puts them on a house's plot. */
function plot(rules, x, z) {
  return rules.cityLots.parcels.some(l =>
    x >= l.bounds.x0 && x <= l.bounds.x1 && z >= l.bounds.z0 && z <= l.bounds.z1) ||
    rules.outerSuburb.homes.some(h => Math.hypot(x - h.x, z - h.z) <= YARD);
}

/* the other way round: the world's x, z as the building's own */
function into(p, at) {
  const r = p.rotationY || 0, c = Math.cos(r), s = Math.sin(r), x = at.x - p.x, z = at.z - p.z;
  return { x: x * c - z * s, z: x * s + z * c };
}

/* m from a point to a line [x, z, x, z] */
function off(p, [ax, az, bx, bz]) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - ax - dx * t, p.z - az - dz * t);
}

/* js/models/bank.js: the three drawers, the vault's shelves, the vault door */
const BANK = [[-4.82, -0.82], [-1.05, -0.82], [2.72, -0.82],
  [-5.45, -4.88], [-4.55, -4.88], [-5, -4.88]];
const BANK_REACH = 1.15, DOOR = [-4.9, -2.2];
const DOOR_REACH = 1.6 + 0.4;    /* where the drill stops, js/bank-robbery.js */
/* js/models/legacy-shop-rooms.js: the counter and the room it stands in */
const TILL = [-2.1, -4.6], TILL_REACH = 2.4, SHOP = { x0: -4.7, x1: 4.7, z0: -5.7, z1: 5.7 };
const STANDS = ['launcher', 'grenade', 'tnt'];      /* js/weapons.js */
const GUNS = [[-393, -131], [-487, -192], [-158, -491]]; /* js/extra-weapons.js */
const WALKED = 1.3, RETURN = 60;  /* js/weapons.js, js/extra-weapons.js */
const INDOORS = 20;              /* m: anything in a building, from its middle */
const FRONT = { x: 1.1, z: 1.45 };    /* to a front door, js/homes.js */
const LEAF = 1;                       /* to an inner one, js/interior-doors.js */
const VALUABLE = 1.25;                /* js/burglary.js */

function create(rules) {
  const { pois, placements, tuning } = rules.data;
  const ammo = tuning.weapons.pistol;
  const named = new Map(placements.map(p => [p.x + ',' + p.z, p]));
  const bank = placements.find(p => p.poi === 'bank');
  const shop = placements.find(p => p.poi === 'shop');
  const homes = new Map();       /* id -> the survey of js/homes.js */
  const surveyed = home => homes.set(home.id, home);

  /* the x, z a building's id ends in, if there is such a building */
  function building(id) {
    const m = /^(?:(.*) )?(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(id);
    if (!m) return null;
    const x = Number(m[2]), z = Number(m[3]);
    const p = named.get(x + ',' + z);
    if (p) return p;
    /* sheds and garages are named by where they stand on a plot */
    return /^(shed|garage)$/.test(m[1]) && plot(rules, x, z) ? { x, z } : null;
  }

  const indoors = (id, at) => {
    /* an upper floor's things are named "x,z/storey" (js/upper-loot.js) */
    const p = building(id.replace(/\/\d+$/, ''));
    return !!p && near(at, p, INDOORS);
  };

  /* floor `level` of a home, if he stands on it, and where in its plan */
  function on(id, level, at) {
    const home = homes.get(id), floor = home && home.floors[level];
    if (!floor || !at || !(Math.abs((at.y || 0) - home.at.y - floor.y) < LEVEL)) return null;
    return { home, floor, p: into(home.at, at) };
  }

  /* the front door (index -1) from outside or in, or an inner one */
  function door(id, level, index, at) {
    const here = on(id, level, at);
    if (!here) return false;
    const { home, floor, p } = here;
    if (index < 0) {
      return level === 0 && Math.abs(p.x - home.front.x) <= FRONT.x + SLACK &&
        Math.abs(p.z - home.front.z) <= FRONT.z + SLACK;
    }
    const leaf = floor.doors[index];
    return !!leaf && leaf.some(line => off(p, line) <= LEAF + SLACK);
  }

  /* valuable `i` of a floor, named "id" or "id/level" (js/upper-loot.js) */
  function valuable(name, i, at) {
    const [, id, level] = /^(.*?)(?:\/(\d+))?$/.exec(name);
    const here = on(id, Number(level || 0), at);
    const v = here && here.floor.valuables[i];
    if (!v) return false;
    const room = q => here.floor.rooms.find(r => q.x > r.x0 && q.x < r.x1 && q.z > r.z0 && q.z < r.z1);
    return room(v) === room(here.p) &&
      Math.hypot(v.x - here.p.x, v.z - here.p.z) <= VALUABLE + SLACK;
  }

  /* things 0..5 of the bank, 6 the shop's till from inside the shop */
  function loot(n, at) {
    if (n === 6) {
      const p = into(shop, at);
      return p.x > SHOP.x0 && p.x < SHOP.x1 && p.z > SHOP.z0 && p.z < SHOP.z1 &&
        near(at, out(shop, ...TILL), TILL_REACH + SLACK);
    }
    return near(at, out(bank, ...BANK[n]), BANK_REACH + SLACK);
  }
  const atVault = at => near(at, out(bank, ...DOOR), DOOR_REACH);

  /* the pickups in the order a browser lists them: how near, how long */
  const start = pois.start, way = start.headingVector;
  const length = Math.hypot(way.x, way.z), fx = way.x / length, fz = way.z / length;
  const spots = ammo.pickups.map(p => ({ x: p.x, z: p.z, reach: ammo.pickupRadius + SLACK,
    wait: ammo.pickupRespawnSec }))
    .concat(STANDS.map((kind, i) => ({ x: start.x - fz * 6 + fx * (3 + i * 3),
      z: start.z + fx * 6 + fz * (3 + i * 3), reach: WALKED + SLACK, height: LEVEL, wait: RETURN })));
  const guns = GUNS.map(([x, z]) => ({ x, z, reach: WALKED + SLACK, height: LEVEL, wait: RETURN }));

  /* a garden gate, fence piece or suburb railing (js/lan gardens) */
  function garden(kind, i, at) {
    const { pieces, gates } = rules.gardenBoundaries.layout;
    if (kind === 0) {
      const g = gates[i];
      return !!g && near(at, { x: g.x + g.dx * g.length / 2, z: g.z + g.dz * g.length / 2 }, 4);
    }
    /* driven through: he is still moving when the server hears of it */
    if (kind === 1) return !!pieces[i] && near(at, pieces[i], 12);
    const home = rules.outerSuburb.homes[i >> 1];
    return !!home && near(at, out(home, i % 2 ? 3 : -3, 7), 12);
  }

  return { building, indoors, surveyed, door, valuable, loot, atVault, pickups: { spots, guns }, garden, near };
}

module.exports = { create, plot, out, BANK, DOOR, TILL, GUNS };
