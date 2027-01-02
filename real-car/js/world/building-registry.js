/* Real Car — js/world/building-registry.js: a number for each building that
 * is the same on every machine. It is made of where the building stands, so
 * it does not depend on what a browser has built, or in which order.
 *
 * RC.buildingRegistry = { id(x, z), idOf(obj), find(id), catalogue(), clear() }
 * id         of what stands at x, z
 * idOf       of a building or one of its solids in the scene; -1 if not one
 * find       the solid in the scene, or null
 * catalogue  Map id -> { x, z, half, building, model } out of the layout
 *            data alone, for the dedicated server: half is from its middle
 *            to its corner (m, rounded up), building is one id for all the
 *            walls of one building
 * clear      the town was built anew */
window.RC = window.RC || {};
RC.buildingRegistry = (function () {
  'use strict';

  var CELL = 2, OFF = 5000, SPAN = 10000;   /* 0.5 m, out to 2.5 km */
  /* the placements that building-damage.js can break */
  var MODELS = /^(buildings\.(house|home|shop|frontage|blueHouse|station|clinic|hospital|airportHangar)|townDealer\.showroom|bank\.create|shops\.cashAndCarry|nature\.(barn|silo))$/;
  var HALF = 13;                            /* of all but these */
  var LARGE = { 'buildings.hospital': 39, 'buildings.station': 18, 'townDealer.showroom': 16,
    'buildings.airportHangar': 15 };
  /* built by a model of its own, not placed: the airfield's two and the
     walls of the town garage (test/building-registry.test.js) */
  var FIXED = [
    { model: 'airport-terminal', x: 30, z: 400 },
    { model: 'control-tower', x: 48, z: 418 }
  ];
  var GARAGE = [[-279, -29.75], [-274.13, -22], [-279, -12.13], [-283.88, -27.25],
    [-283.88, -22.4], [-283.87, -17.4], [-283.87, -14.9]];

  var made = null, solids = null, bodies = null;

  function id(x, z) {
    return (Math.round(x * CELL) + OFF) * SPAN + Math.round(z * CELL) + OFF;
  }

  function catalogue() {
    if (made) return made;
    made = new Map();
    function add(model, x, z, building) {
      var n = id(x, z);
      made.set(n, { x: x, z: z, half: LARGE[model] || HALF, building: building || n, model: model });
    }
    RC.data.placements.forEach(function (p) { if (MODELS.test(p.model)) add(p.model, p.x, p.z); });
    FIXED.forEach(function (p) { add(p.model, p.x, p.z); });
    GARAGE.forEach(function (p) { add('garage-wall', p[0], p[1], id(GARAGE[0][0], GARAGE[0][1])); });
    return made;
  }

  function at(obj) {
    var p = obj.getWorldPosition(new THREE.Vector3());
    return id(p.x, p.z);
  }

  /* the first solid at each place is the building's own: its levels of
     detail stand under it at the same spot */
  function scan() {
    solids = new Map();
    bodies = new Map();
    RC.core.scene.updateMatrixWorld();
    RC.core.scene.traverse(function (o) {
      if (!RC.buildingDamage.covers(o)) return;
      var n = at(o), body = RC.buildingDamage.bodyOf(o);
      if (!solids.has(n)) solids.set(n, o);
      if (!bodies.has(body)) bodies.set(body, n);
    });
  }

  function idOf(obj) {
    if (!obj) return -1;
    if (RC.buildingDamage.covers(obj)) return at(obj);
    if (!bodies || !bodies.has(obj)) scan();     /* the town garage as a whole */
    return bodies.has(obj) ? bodies.get(obj) : -1;
  }

  function find(n) {
    if (!solids || !solids.has(n)) scan();
    return solids.get(n) || null;
  }

  function clear() { solids = bodies = null; }

  return { id: id, idOf: idOf, find: find, catalogue: catalogue, clear: clear };
})();
