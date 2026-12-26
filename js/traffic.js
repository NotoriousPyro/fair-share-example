/* Real Car — traffic: AI vehicles on the road graph. One slow car for now. */
window.RC = window.RC || {};
RC.traffic = (function () {
  'use strict';

  var vehicles = [];

  function buildCar(color) {
    var g = new THREE.Group();

    var body = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.7, 4.4),
      new THREE.MeshLambertMaterial({ color: color })
    );
    body.position.y = 0.7;
    body.castShadow = true;
    g.add(body);

    var cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.55, 2.2),
      new THREE.MeshLambertMaterial({ color: 0x333c48 })
    );
    cabin.position.set(0, 1.3, -0.3);
    cabin.castShadow = true;
    g.add(cabin);

    var wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.28, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    var wheelMat = new THREE.MeshLambertMaterial({ color: 0x151515 });
    var spots = [[-0.9, 1.4], [0.9, 1.4], [-0.9, -1.4], [0.9, -1.4]];
    for (var i = 0; i < spots.length; i++) {
      var wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(spots[i][0], 0.34, spots[i][1]);
      g.add(wheel);
    }

    return g;
  }

  function init(scene) {
    var mesh = buildCar(0x3a6ea8);
    scene.add(mesh);
    vehicles.push({ mesh: mesh, t: 0.3, speed: 7, lane: RC.world.laneOffset });
  }

  function reset() {
    if (vehicles.length) vehicles[0].t = 0.3;
  }

  function update(dt) {
    for (var i = 0; i < vehicles.length; i++) {
      var v = vehicles[i];
      v.t = (v.t + (v.speed * dt) / RC.world.length) % 1;
      var p = RC.world.pointAt(v.t);
      v.mesh.position.set(
        p.pos.x + p.right.x * v.lane,
        0,
        p.pos.z + p.right.z * v.lane
      );
      v.mesh.rotation.y = Math.atan2(p.tangent.x, p.tangent.z);
    }
  }

  return { init: init, update: update, reset: reset, vehicles: vehicles };
})();
