/* Real Car — police tuning data.
 *
 * RC.data.police = { maxStars, triggers, spawnDistance, pursuitOverLimitKmh,
 *   escapeDistance, escapeTime, bustedFine, respawnPolicy }
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 * Units: distances in meters, times in seconds, speeds in km/h where a
 * field name says Kmh, money in in-game dollars.
 *
 * Wanted level: 0..maxStars (3). Each trigger event below raises one star,
 * capped at maxStars. Bad things: speeding, collisions, car theft, harm to
 * a person, moving-car jacking, and shooting witnessed by people nearby.
 * Harm to a person registers non-graphically (the person falls; no wound
 * detail, no gore).
 *
 * triggers[].threshold semantics:
 * - speeding:   overLimitKmh — km/h above the road class speed limit
 *               (speedLimitsKmh below, transcribed from the map road
 *               class table) at which a star is raised.
 * - collision:  impactKmh — collisions at or above this impact speed
 *               raise a star; slower bumps are ignored.
 * - carTheft:   parkedCar — taking a parked car raises a star (parked
 *               cars sit in the street parking lanes per the map).
 * - personHarm: confirmedHit — a confirmed gunfire hit on a person
 *               raises a star; reported by the weapons module.
 *               officerVictimInstant + officerVictimStars — a shot
 *               police officer raises that many stars at once, no
 *               witness needed. policeNearInstant + policeNearRadiusM —
 *               a pedestrian shot with police within the radius raises
 *               a star at once. manyWitnesses + manyWitnessesStars —
 *               harm with at least that many witnesses (the victim
 *               never counts as their own witness) raises the higher
 *               star count instead of one.
 * - carJacking: movingCar — taking a moving car from its driver raises
 *               a star; reported by the on-foot module. The parked-car
 *               carTheft entry above is a separate crime and unchanged.
 * - shooting:   witnessesNear + witnessRadiusM — a gun fired in public
 *               view raises a star only when people who can see it are
 *               within witnessRadiusM meters (about a street width plus
 *               the near sidewalks on a 100 m city block); reported by
 *               the weapons module. A shot with no witnesses near
 *               raises nothing at once, but lingerRadiusM +
 *               lingerSeconds — staying within that radius that long
 *               after an unwitnessed shot or harm — raises a star, and
 *               continuedShots unwitnessed shots within continuedSeconds
 *               near the same spot raise one too.
 *
 * spawnDistance: police cars spawn this far behind the player, on the
 * road graph, when the wanted level rises.
 * pursuitOverLimitKmh: cruiser target speed = the road class limit plus
 * this many km/h, an array indexed by stars minus one, so pursuit is
 * proportionate to the wanted level: at 1 star the margin is 0
 * (containment — cruisers hold the limit, so a legal-limit driver is
 * followed but not closed on, and a speeder opens the escape distance),
 * at higher stars the margin grows so cruisers close on a legal-limit
 * driver; driving faster than limit plus margin still escapes.
 * escapeDistance / escapeTime: wanted stars clear when every pursuing
 * police car is farther than escapeDistance away for escapeTime seconds
 * continuously ("losing them clears the stars").
 * bustedFine: in-game dollars charged when the player is Busted.
 * Busted = fine + respawn, non-graphic.
 * respawnPolicy: on Busted, place the car at the nearest respawn spot
 * from RC.data.pois.respawns to where the chase ended, stationary, with
 * the wanted level cleared (map POI table).
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.police = {
  maxStars: 3,
  speedLimitsKmh: {
    street: 50,
    arterial: 50,
    country: 80,
    highway: 100,
    ramp: 40
  },
  triggers: [
    { event: 'speeding', threshold: { overLimitKmh: 20 } },
    { event: 'collision', threshold: { impactKmh: 25 } },
    { event: 'carTheft', threshold: { parkedCar: true } },
    { event: 'personHarm', threshold: {
      confirmedHit: true,
      officerVictimInstant: true, officerVictimStars: 2,
      policeNearInstant: true, policeNearRadiusM: 25,
      manyWitnesses: 3, manyWitnessesStars: 2
    } },
    { event: 'carJacking', threshold: { movingCar: true } },
    { event: 'shooting', threshold: {
      witnessesNear: true, witnessRadiusM: 25,
      lingerRadiusM: 30, lingerSeconds: 20,
      continuedShots: 3, continuedSeconds: 12
    } }
  ],
  spawnDistance: 60,
  pursuitOverLimitKmh: [0, 15, 30],
  escapeDistance: 150,
  escapeTime: 15,
  bustedFine: 100,
  respawnPolicy: {
    strategy: 'nearest',
    source: 'RC.data.pois.respawns',
    stationary: true,
    wantedLevelCleared: true
  }
};
