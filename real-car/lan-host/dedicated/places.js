/* Where the things a browser may ask the city for really are. The places come
 * from the game's own layout files (rules.js); what only exists as a model in
 * a browser is repeated here, and a test holds it to the game's. Every check
 * allows SLACK for the walk between two messages. */
'use strict';

const SLACK = 1.5;
const near = (at, p, m) => !!at && Math.hypot(at.x - p.x, at.z - p.z) <= m;

/* a building's own x, z (+z is its front) in the world */
function out(p, lx, lz) {
  const r = p.rotationY || 0, c = Math.cos(r), s = Math.sin(r);
  return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c };
}

/* js/models/bank.js: the three drawers, the vault's shelves, the vault door */
const BANK = [[-4.82, -0.82], [-1.05, -0.82], [2.72, -0.82],
  [-5.45, -4.88], [-4.55, -4.88], [-5, -4.88]];
const BANK_REACH = 1.15, DOOR = [-4.9, -2.2], DOOR_REACH = 1.6 + 0.4;
const TILL = [-2.1, -4.6], TILL_REACH = 2.4;  /* js/models/legacy-shop-rooms.js */
const STANDS = ['launcher', 'grenade', 'tnt'];      /* js/weapons.js */
const GUNS = [[-393, -131], [-487, -192], [-158, -491]]; /* js/extra-weapons.js */
const WALKED = 1.3, RETURN = 60;
const INDOORS = 20;              /* m: anything in a building, from its middle */
const FRONT = 3;                 /* m to a front door, as js/lan/motion.js */

function create(rules) {
  const { pois, placements, tuning } = rules.data;
  const ammo = tuning.weapons.pistol;
  const named = new Map(placements.map(p => [p.x + ',' + p.z, p]));
  const homePlans = rules.models.buildings.homePlans;
  const bank = placements.find(p => p.poi === 'bank');
  const shop = placements.find(p => p.poi === 'shop');

  /* the x, z a building's id ends in, if there is such a building */
  function building(id) {
    const m = /^(?:(.*) )?(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(id);
    if (!m) return null;
    const x = Number(m[2]), z = Number(m[3]);
    const p = named.get(x + ',' + z);
    if (p) return p;
    /* sheds and garages are named by where they stand on a plot */
    return /^(shed|garage)$/.test(m[1]) && rules.cityLots.parcels.some(l =>
      x >= l.bounds.x0 && x <= l.bounds.x1 && z >= l.bounds.z0 && z <= l.bounds.z1) ? { x, z } : null;
  }

  const indoors = (id, at) => {
    /* an upper floor's things are named "x,z/storey" (js/upper-loot.js) */
    const p = building(id.replace(/\/\d+$/, ''));
    return !!p && near(at, p, INDOORS);
  };

  /* a front door from outside or in; an inner one on the storey he is on */
  function door(id, level, index, at) {
    const p = building(id);
    if (!p || !at) return false;
    if (index < 0) {
      const plan = p.model === 'buildings.home' && homePlans[p.variant];
      return level === 0 && (plan ? near(at, out(p, plan.front.x, plan.front.z), FRONT + SLACK) :
        near(at, p, INDOORS));
    }
    return near(at, p, INDOORS) && (level === 0 || at.y > level * 2);
  }

  /* things 0..5 of the bank, 6 the shop's till */
  function loot(n, at) {
    if (n === 6) return near(at, out(shop, ...TILL), TILL_REACH + SLACK);
    return near(at, out(bank, ...BANK[n]), BANK_REACH + SLACK);
  }
  const atVault = at => near(at, out(bank, ...DOOR), DOOR_REACH + SLACK);

  /* the pickups in the order a browser lists them: how near, how long */
  const start = pois.start, way = start.headingVector;
  const length = Math.hypot(way.x, way.z), fx = way.x / length, fz = way.z / length;
  const spots = ammo.pickups.map(p => ({ x: p.x, z: p.z, reach: ammo.pickupRadius + 6,
    wait: ammo.pickupRespawnSec }))
    .concat(STANDS.map((kind, i) => ({ x: start.x - fz * 6 + fx * (3 + i * 3),
      z: start.z + fx * 6 + fz * (3 + i * 3), reach: WALKED + SLACK, wait: RETURN })));
  const guns = GUNS.map(([x, z]) => ({ x, z, reach: WALKED + SLACK, wait: RETURN }));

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

  return { building, indoors, door, loot, atVault, pickups: { spots, guns }, garden, near };
}

module.exports = { create, out, BANK, DOOR, TILL, GUNS };
