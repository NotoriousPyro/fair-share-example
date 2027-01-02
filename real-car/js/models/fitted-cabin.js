/* Real Car — js/models/fitted-cabin.js: the cockpit of models/cockpit.js
 * fitted into the starter car's own body, so that it is the same car from
 * outside, through an open door and from the seat behind its wheel.
 *
 * RC.fittedCabin = { fit(model), of(model), view(cabin, on), anchors }
 * fit      build the set into a packed player sedan (models/sedan-parts.js):
 *          -> { group, wheel, gauges(speed, rpm, odometer), driver, pose }
 * view     on: the driver's own eyes are in it (hands and legs, no head)
 * anchors  points in the car model's metres (-Z ahead): seat, eye, rim,
 *          pedals, doorLeft, doorRight */
window.RC = window.RC || {};
RC.fittedCabin = (function () {
  'use strict';

  /* where cockpit coordinates lie in the model: its floor on the car's floor,
     narrowed to fit between its doors */
  var SCALE = 0.86, AT = { x: -0.06, y: -0.72, z: -0.08 };
  var cabins = new WeakMap(), cloth = null;

  function place(x, y, z) { return { x: x * SCALE + AT.x, y: y + AT.y, z: z + AT.z }; }

  var anchors = {
    seat: place(-0.28, 0.5, 0.18), eye: place(-0.28, 1.2, 0), rim: place(-0.28, 0.905, -0.52),
    pedals: place(-0.28, 0.12, -0.9), doorLeft: { x: -0.78, y: -0.1, z: -0.2 },
    doorRight: { x: 0.78, y: -0.1, z: -0.2 }
  };

  /* Trim on the inside of every painted panel: the back of the car's own
     skin, so pillars, roof and door frames meet the glass exactly. It goes
     with a door that opens and follows a dent. */
  function line(model) {
    if (!cloth) {
      cloth = RC.cabinMaterials().headlining.clone();
      cloth.side = THREE.BackSide;
      cloth.polygonOffset = true;                /* over a two-faced paint */
      cloth.polygonOffsetFactor = -2;
      cloth.polygonOffsetUnits = -4;
    }
    var skins = [];
    model.traverse(function (o) { if (o.isMesh && /body-paint$/.test(o.name)) skins.push(o); });
    skins.forEach(function (skin) {
      var lining = new THREE.Mesh(skin.geometry, cloth);
      lining.name = 'cabin-lining';
      lining.raycast = function () {};
      lining.onBeforeRender = function () {
        if (this.geometry !== this.parent.geometry) this.geometry = this.parent.geometry;
      };
      skin.add(lining);
    });
  }

  /* A round post has no back face for the lining to show on, so each
     windscreen post gets its own trim, worn only from inside: painted
     outside. The post stays with the body when its door opens. */
  function pillars(model) {
    var post = RC.models.sedan && RC.models.sedan.windscreenPost;
    if (!post) return [];
    return [-1, 1].map(function (side) {
      var ends = post.ends.map(function (p) { return new THREE.Vector3(side * p[0], p[1], p[2]); });
      var trim = RC.cabinTrim.pillar(ends[0], ends[1], post.radius);
      trim.name = 'cabin-post';
      model.add(trim);
      return trim;
    });
  }

  /* each door's inner trim is part of the door: it opens and is lost with it */
  function cards(model) {
    [['doorLeft', -1], ['doorRight', 1]].forEach(function (side) {
      var door = model.getObjectByName(side[0]);
      if (!door) return;
      door.traverse(function (o) {         /* the garage renames a door's meshes */
        if (/door-plain-card$/.test(o.name)) o.visible = false;
      });
      var card = RC.cabinTrim.doorCard(side[1]);
      card.position.sub(door.position);
      door.add(card);
    });
  }

  function fit(model) {
    if (cabins.has(model)) return cabins.get(model);
    var c = RC.models && RC.models.cockpit;
    if (!c) return null;
    var group = new THREE.Group();
    group.name = 'car-interior';          /* the wheel takes hands in this one */
    var dash = c.dashboard(), wheel = c.wheel(), seat = c.seat(), passenger = c.seat();
    var roof = c.frame(true);
    group.add(dash, wheel, seat, passenger, roof, RC.cabinTrim.centre());
    /* the mirror inside this raked windscreen, which meets its roof further back */
    roof.position.set(0, -0.11, 0.3);
    group.name = 'fitted-cabin';
    passenger.position.x = 0.76;
    var driver = c.driver && c.driver();
    if (driver) group.add(driver);
    group.scale.x = SCALE;
    group.position.set(AT.x, AT.y, AT.z);
    /* nothing here stops a bullet or takes a dent: the skin round it does */
    group.traverse(function (o) { if (o.isMesh) o.raycast = function () {}; });
    model.add(group);
    /* the plain seats and dash it takes the place of */
    var plain = model.getObjectByName('front-furniture');
    if (plain) plain.visible = false;
    line(model);
    cards(model);
    var cabin = { group: group, pillars: pillars(model), wheel: wheel.userData.wheel || null,
      gauges: dash.userData.updateGauges || null, driver: driver || null,
      pose: driver && driver.userData.update || null,
      hands: group.getObjectByName('driver-hands') || null };
    cabins.set(model, cabin);
    view(cabin, false);
    return cabin;
  }

  function view(cabin, on) {
    if (cabin.driver) cabin.driver.visible = on;
    if (cabin.hands) cabin.hands.visible = on;
    cabin.pillars.forEach(function (pillar) { pillar.visible = on; });
  }

  return { fit: fit, view: view, anchors: anchors, of: function (model) { return cabins.get(model) || null; } };
})();
