/* Real Car — js/models/civic-structure.js: the civic buildings as the frame
 * they are put together from — their actual floor elevations, footprint,
 * column lines and core — registered on every built instance, for whatever
 * breaks them. js/building-damage.js reads userData.structure when it cuts
 * a building into bays and storeys, so a wall gives at the floor it really
 * stands on and a bay spans between the columns that really carry it.
 *
 * Classic script; defines window.RC.models.civicStructure. Needs no other
 * RC file to load: it wraps the factories of js/models/buildings.js, so
 * load it AFTER that file and the world gets the registered version of
 * every civic building (the same pattern js/models/civic-detail.js uses
 * for detail). The record is plain data — JSON-safe, so it survives
 * cloning, streaming and LAN — and adds no geometry and no draw calls.
 *
 *   userData.structure = {
 *     floors: [y, ...]              the actual slab elevations, roof last
 *     top: y                        the eaves, where the walls end
 *     outline: [[x, z], ...]        the actual footprint
 *     columns: { x: [...], z: [...] }  the actual grid lines, the
 *                                   footprint's extents first and last
 *     core: { x0, x1, z0, z1 }      the stiff stair and lift core, if any
 *   }
 *
 * The numbers are the generators' own: the hospital's floors are the
 * walkable ones of js/hospital-floors.js (floor k at y = 4k, six floors
 * under the 24 m roof) and its column lines its room grid; the clinic's
 * 3.5 m storeys are the spec of js/models/clinic-rooms.js; the station's
 * three floors sit under its 9 m walls. Slab spans are what the storey
 * model itself spans between the column lines; the canopies (the ER
 * canopy, the platform canopy) stand outside the walls as userData.canopy
 * already documents.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.civicStructure = (function () {
  'use strict';

  /* name -> the frame, in the building's own frame (metres) */
  var FRAMES = {
    hospital: {
      floors: [0, 4, 8, 12, 16, 20, 24],
      top: 24,
      outline: [[-30, 25], [30, 25], [30, -25], [-30, -25]],
      /* the room grid of js/hospital-floors.js: dividers every 12 m on the
         60 m faces, the ring corridor and room rows on the 50 m faces */
      columns: { x: [-30, -18, -6, 6, 18, 30], z: [-25, -19.2, -6.4, 6.4, 19.2, 25] },
      /* stairs and lifts: the central block hospital-floors.js walled off */
      core: { x0: -19.2, x1: 19.2, z0: -16.4, z1: 16.4 }
    },
    clinic: {
      floors: [0, 3.5, 7],
      top: 7,
      outline: [[-9, 7], [9, 7], [9, -7], [-9, -7]]
    },
    station: {
      floors: [0, 3, 6, 9],
      top: 9,
      outline: [[-14, 11], [14, 11], [14, -11], [-14, -11]]
    }
  };

  /* Wrap a factory so everything it builds carries its frame. The plain
     building still stands where a factory is missing. Each instance gets
     its own copy: the record is plain data and nothing shares a mutation. */
  function wrap(owner, key, name) {
    if (!owner || typeof owner[key] !== 'function' || !FRAMES[name]) return false;
    var orig = owner[key];
    owner[key] = function () {
      var obj = orig.apply(this, arguments);
      if (obj) {
        try { obj.userData.structure = JSON.parse(JSON.stringify(FRAMES[name])); } catch (e) { /* frozen data */ }
      }
      return obj;
    };
    return true;
  }

  var wrapped = [];
  if (RC.models.buildings) {
    [['hospital', 'hospital'], ['clinic', 'clinic'], ['station', 'station']].forEach(function (pair) {
      if (wrap(RC.models.buildings, pair[0], pair[1])) wrapped.push('buildings.' + pair[0]);
    });
  }

  return {
    wrapped: wrapped,
    /* the frame of a name, for whoever asks before a building exists */
    frame: function (name) { return FRAMES[name] || null; }
  };
})();
