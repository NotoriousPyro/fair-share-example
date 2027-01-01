/* Real Car — js/world/residential-infill.js: the southern half of the
 * Mill Lane suburb, filled in with terraces and small houses along new
 * lanes. Every building joins RC.data.placements, so the world gives it
 * rooms, stairs, theft, damage and repair like any other house.
 *
 * RC.residentialInfill = { lanes: [lane], homes: [placement] }
 * Loads after outer-suburb.js, before the world is built. Extends
 * RC.outerSuburb.lanes so models/outer-suburb.js paves the new roads. */
window.RC = window.RC || {};
RC.residentialInfill = (function () {
  'use strict';

  var homes = [];
  var UP = 0, DOWN = Math.PI, EAST = Math.PI / 2, WEST = -Math.PI / 2;

  /* new lanes: extend the north-south cut south, and two east-west streets */
  var lanes = [
    { x0: 20, x1: 26, z0: 166.5, z1: 290 },       /* the cut, extended south */
    { x0: -38, x1: 97, z0: 206.5, z1: 213.5 },     /* first new street */
    { x0: -38, x1: 97, z0: 256.5, z1: 263.5 }      /* second new street */
  ];

  function add(x, z, r, variant, height) {
    homes.push({ model: 'buildings.house', variant: variant, height: height,
      x: x, z: z, rotationY: r });
  }

  function build() {
    var list = RC.data && RC.data.placements;
    if (!list || !RC.outerSuburb) return;

    /* extend the suburb's lanes so the new streets are paved */
    lanes.forEach(function (l) { RC.outerSuburb.lanes.push(l); });

    /* Row at z=200, facing south toward the first new street (z~210).
       x positions skip the north-south cut (20-26) and the eastern flats (72-82). */
    [-35, -22, -9, 4, 32, 45, 58].forEach(function (x, i) {
      add(x, 200, UP, i % 2 ? 9 : 0, 6);
    });

    /* Row at z=222, facing north toward the first new street. */
    [-35, -22, -9, 4, 32, 45, 58].forEach(function (x, i) {
      add(x, 222, DOWN, i % 2 ? 0 : 9, 6);
    });

    /* Row at z=248, facing south toward the second new street (z~260). */
    [-35, -22, -9, 4, 32, 45, 58].forEach(function (x, i) {
      add(x, 248, UP, i % 2 ? 9 : 0, 6);
    });

    /* Row at z=272, facing north toward the second new street. */
    [-35, -22, -9, 4, 32, 45, 58].forEach(function (x, i) {
      add(x, 272, DOWN, i % 2 ? 0 : 9, 6);
    });

    /* Flats along the eastern edge, facing the x=100 road.
       Existing flats are at z=198, 218; fill the gaps and extend south. */
    [134, 150, 234, 248, 272].forEach(function (z, i) {
      add(77, z, EAST, i % 2 ? 9 : 0, 9);
    });

    /* Homes along the west side of the extended cut, facing east.
       Clear of the existing row at z=185. */
    [228, 244, 276].forEach(function (z, i) {
      add(14, z, EAST, i % 2 ? 0 : 9, 6);
    });

    homes.forEach(function (p) { list.push(p); });
  }

  build();
  return { lanes: lanes, homes: homes };
})();
