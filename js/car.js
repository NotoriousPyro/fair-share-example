/* Real Car — car: the player car model and its driving physics. */
window.RC = window.RC || {};
RC.car = (function () {
  'use strict';

  var MAX_SPEED = 28;    // m/s, about 100 km/h
  var MAX_REVERSE = 8;   // m/s
  var ACCEL = 9;         // m/s^2
  var BRAKE = 18;        // m/s^2
  var ROLL = 1.4;        // rolling resistance, m/s^2
  var DRAG = 0.028;      // quadratic drag

  var group = null;
  var wheels = [];

  var state = {
    pos: new THREE.Vector3(),
    heading: 0,
    speed: 0,             // m/s, negative when reversing
    rpm: 800,
    gear: 1
  };

  function buildMesh() {
    var g = new THREE.Group();

    var body = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.55, 4.2),
      new THREE.MeshLambertMaterial({ color: 0xb03030 })
    );
    body.position.y = 0.62;
    body.castShadow = true;
    g.add(body);

    var cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.5, 2.1),
      new THREE.MeshLambertMaterial({ color: 0x2a3a4a })
    );
    cabin.position.set(0, 1.12, -0.35);
    cabin.castShadow = true;
    g.add(cabin);

    var wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.26, 18);
    wheelGeo.rotateZ(Math.PI / 2);
    var wheelMat = new THREE.MeshLambertMaterial({ color: 0x151515 });
    var spots = [[-0.86, 1.32], [0.86, 1.32], [-0.86, -1.32], [0.86, -1.32]];
    for (var i = 0; i < spots.length; i++) {
      var wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(spots[i][0], 0.33, spots[i][1]);
      wheel.castShadow = true;
      g.add(wheel);
      wheels.push(wheel);
    }

    return g;
  }

  function init(scene) {
    group = buildMesh();
    scene.add(group);
    api.mesh = group;
  }

  function sync() {
    if (!group) return;
    group.position.copy(state.pos);
    group.rotation.y = state.heading;
  }

  function reset(pos, heading) {
    state.pos.copy(pos);
    state.heading = heading;
    state.speed = 0;
    state.rpm = 800;
    state.gear = 1;
    sync();
  }

  function update(dt, input) {
    var speed = state.speed;

    if (input.throttle) {
      speed += ACCEL * dt * (1 - (Math.max(0, speed) / MAX_SPEED) * 0.55);
    }
    if (input.brake) {
      if (speed > 0.2) speed -= BRAKE * dt;
      else speed -= ACCEL * 0.45 * dt;
    }

    var resist = ROLL + DRAG * speed * speed;
    if (!input.throttle && !input.brake) resist += 1.2;
    if (speed > 0) speed = Math.max(0, speed - resist * dt);
    else if (speed < 0) speed = Math.min(0, speed + resist * dt);

    var near = RC.world.nearestRoad(state.pos);
    if (near.dist > RC.world.halfWidth + 0.6) {
      speed *= Math.max(0, 1 - 1.8 * dt);
    }

    if (speed > MAX_SPEED) speed = MAX_SPEED;
    if (speed < -MAX_REVERSE) speed = -MAX_REVERSE;

    var absSpeed = Math.abs(speed);
    var grip = Math.min(1, absSpeed / 5);
    var turnRate = 1.7 * (1 - 0.5 * Math.min(1, absSpeed / MAX_SPEED));
    var direction = speed < -0.1 ? -1 : 1;
    /* steer +1 = right: heading decreases (forward (sin h, cos h) turns to -x) */
    state.heading -= input.steer * turnRate * grip * direction * dt;

    state.pos.x += Math.sin(state.heading) * speed * dt;
    state.pos.z += Math.cos(state.heading) * speed * dt;

    state.speed = speed;

    var kmh = absSpeed * 3.6;
    state.gear = kmh < 15 ? 1 : kmh < 32 ? 2 : kmh < 55 ? 3 : kmh < 80 ? 4 : 5;
    state.rpm = 800 + Math.min(1, absSpeed / MAX_SPEED) * 5200;

    sync();

    var spin = (speed * dt) / 0.33;
    for (var i = 0; i < wheels.length; i++) wheels[i].rotation.x += spin;
  }

  var api = {
    init: init,
    reset: reset,
    update: update,
    state: state,
    mesh: null,
    maxSpeed: MAX_SPEED
  };
  return api;
})();
