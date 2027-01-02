/* Fighting in a city that has no host player. Guns, fists, explosions and
 * wounds are judged by the files a browser host judges them with
 * (js/lan/combat.js, foot-combat.js, wounds.js), in the town's thread
 * (population.js), where there are walls to take cover behind and people to
 * hit. Who says it and where they stand is the server's to know; what a
 * browser says of a shot is checked as a host checks it. */
'use strict';

/* what a player says that the town judges */
const JUDGED = ['gun', 'fist', 'bomb', 'wounds', 'died', 'guardhit', 'fall'];
/* and of those, what the others hear as it was said (js/lan/combat.js) */
const HEARD = ['died'];

/* from a player to the town; true if it was theirs to take */
function message(session, player, type, data, town) {
  if (!JUDGED.includes(type)) return false;
  if (HEARD.includes(type)) {
    if (data !== 0 && data !== 1) return true;
    session.relay(player, type, data);
  }
  town.message(player.id, type, data);
  return true;
}

/* In the town's thread, which is given this function's text: so it names
 * nothing from outside itself. Stands in for what a host's browser draws of
 * the others: their figures, and the cars they drive. What a blow reaches and
 * what a shot hits are measured from those same drawings — the figure's reach
 * (js/lan/world.js figure(), js/models/fight-poses.js) and each car's size
 * (js/lan/vehicles.js sizeOf) — not guessed at here.
 *   update(dt, cars)  a step; cars as vehicles.js's driven() */
function inTown(RC) {
  const THREE = globalThis.THREE;
  /* the real module, before the stand-ins below replace it: the figure every
     player is drawn as, and the reach fight-poses measures of it */
  const world = RC.lanWorld;
  if (!world || !world.figure) throw new Error('The town needs js/lan/world.js figure()');
  const drawn = world.figure();
  const reach = RC.fightPoses.make(drawn.rig, drawn.root).reach;
  const figures = new Map(), driven = new Map(), nothing = () => {};
  let clock = 0;

  function figure(seat) {
    const walker = RC.lanMotion.player(seat);
    if (!walker) return null;
    let a = figures.get(seat);
    if (!a) {
      a = { root: new THREE.Group(), fall: null,
        fight: { guard: nothing, punch: () => false, kick: () => false, hit: nothing, stop: nothing } };
      figures.set(seat, a);
    }
    a.root.position.set(walker.x, walker.y, walker.z);
    a.root.rotation.y = walker.h;
    a.root.updateMatrixWorld(true);
    return a;
  }

  RC.lanWorld = { avatar: figure };
  RC.lanArms = null;                       /* the server passes the picture on */
  RC.weapons.heard = nothing;              /* and has no ears of its own */
  /* walls break in the players' towns, by the city's list (city.js): one
     broken here alone would be cover to them and none to the town */
  RC.buildingDamage.blast = () => 0;
  /* the warhead's front and cloud are each browser's, and city.js's */
  RC.warheadWave.start = nothing;
  RC.warheadEffects.start = nothing;
  /* the player the town takes for its host is a stand-in (population.js):
     whom a blast hurts is each player's own game to say */
  RC.satnavHealth.hurt = nothing;
  RC.lanNames = { of: () => '' };
  Object.assign(RC.lanVehicles, {
    occupied: () => [...driven].map(([driver, { mesh, vx, vz }]) => ({ driver, mesh, vx, vz })),
    carOf: seat => [...driven].find(([driver, car]) => driver === seat || car.riders.includes(seat))?.[0] ?? null
  });
  RC.melee = Object.create(RC.melee, { player: { value: { poses: { reach: reach } } } });
  RC.lanFoot.init();
  RC.lanCombat.init();
  RC.lanWounds.init();
  RC.armyBunker.init(RC.core.scene);
  RC.lanFalls.init();

  /* The bunker's guards stand while a player is near. None walks here: each
     browser walks its own, and says where one stood when he was struck. */
  function guards() {
    const site = RC.models.armyBunker.SITE;
    const near = RC.lan.peers.some(seat => {
      const w = RC.lanMotion.player(seat);
      return w && Math.hypot(w.x - site.x, w.z - site.z) <= RC.lanFalls.AWAY;
    });
    if (near) RC.armyBunker.post();
    else RC.armyBunker.relieve();
  }

  function update(dt, cars) {
    for (const seat of figures.keys()) if (!RC.lanMotion.player(seat)) figures.delete(seat);
    clock += dt;
    const now = new Set();
    for (const [driver, x, y, z, h, riders, type, colour] of cars) {
      let car = driven.get(driver);
      if (!car) {
        driven.set(driver, car = { mesh: new THREE.Group(), vx: 0, vz: 0, since: clock });
        car.mesh.position.set(x, y, z);
      }
      /* the size a browser judges this car by — the copy it would draw, made
         once per kind of car — renewed when the driver changes cars */
      if (car.type !== type || car.colour !== colour) {
        car.type = type;
        car.colour = colour;
        car.mesh.userData.size = RC.lanVehicles.sizeOf(type, colour);
      }
      const at = car.mesh.position;
      /* how fast, from one word of it to the next: a shot from it may start
         that much further off */
      if (at.x !== x || at.z !== z) {
        if (clock > car.since) {
          car.vx = (x - at.x) / (clock - car.since);
          car.vz = (z - at.z) / (clock - car.since);
        }
        car.since = clock;
      } else if (clock - car.since > 0.5) car.vx = car.vz = 0;
      car.mesh.position.set(x, y, z);
      car.mesh.rotation.y = h;
      car.riders = riders;
      now.add(driver);
    }
    for (const driver of driven.keys()) if (!now.has(driver)) driven.delete(driver);
    RC.blast.update(dt);
    RC.weapons.stepEffects(dt);            /* or nobody shot here tips over */
    RC.lanCombat.update(dt);
    RC.lanFoot.update(dt);
    guards();
    RC.lanFalls.update(dt);
    RC.lanWounds.update(dt);
  }

  /* The city's warhead (city.js) takes the town's own people and cars as a
     browser host's takes a friend's: walls and bunker are the city's. */
  function warhead({ at, seat }) {
    RC.blast.detonate(at, { kind: 'warhead', remote: seat });
  }

  return { update, warhead };
}

module.exports = { message, inTown, JUDGED };
