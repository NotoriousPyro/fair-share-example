/* The police helicopter of a four or five star search.
 *
 * RC.airPursuit = { update(dt), units(), reset(), quiet(), craft, sees() }
 *
 * It flies the search (air-search-flight.js) round where the police last saw
 * him. What it sees, police-sight.js decides with the same rays as for any
 * officer, so a roof or a wall hides him. Its blades strike what they meet,
 * and without lift it comes down. */
window.RC = window.RC || {};
RC.airPursuit = (function () {
  'use strict';

  var FROM = 170;        /* m off it comes into the search */
  var GONE = 220;        /* m off a called-off one is taken away */
  var REPLACE = 60;      /* s after a crash before the next one */

  var mesh = null, unit = null, pose = null, clock = 0, wait = 0, fall = 0, heard = null;

  function ground(x, z) { return RC.car.groundHeight(x, z); }

  function come(at) {
    if (!mesh) {
      mesh = RC.models.helicopter.create({ police: true });
      mesh.rotation.order = 'YXZ';
    }
    if (mesh.userData.resetRotors) mesh.userData.resetRotors();
    var x = at.x + FROM * (at.x > 0 ? -1 : 1), z = at.z;
    pose = { x: x, y: ground(x, z) + 45, z: z, heading: Math.atan2(x - at.x, 0) };
    mesh.position.set(pose.x, pose.y, pose.z);
    mesh.rotation.set(0, pose.heading, 0);
    RC.core.scene.add(mesh);
    unit = { air: true, mesh: mesh, aim: new THREE.Vector3(at.x, 0, at.z) };
    fall = 0;
  }

  function leave() {
    if (!unit) return;
    mesh.userData.stopSound();
    RC.core.scene.remove(mesh);
    unit = null;
  }

  /* the searchlight: on him while it sees him, else feeling round the spot */
  function light(dt, at, seen) {
    var a = clock * 0.7, r = seen ? 0 : 9 + 6 * Math.sin(clock * 0.31);
    var x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r, k = 1 - Math.exp(-dt * 4);
    unit.aim.x += (x - unit.aim.x) * k;
    unit.aim.z += (z - unit.aim.z) * k;
    unit.aim.y = ground(unit.aim.x, unit.aim.z);
  }

  function sees() {
    return !!unit && !fall && RC.policeSight.detected(unit);
  }

  function crash() {
    var p = mesh.position;
    leave();
    wait = REPLACE;
    RC.blast.detonate({ x: p.x, y: p.y + 1, z: p.z }, { kind: 'rocket' });
  }

  function animate(dt, aim) {
    mesh.userData.update(dt, {
      power: 1, aim: aim, night: RC.daycycle.isNight(),
      ground: ground(mesh.position.x, mesh.position.z), listener: RC.camera.camera.position
    });
  }

  function update(dt) {
    if (dt <= 0 || (RC.lanPopulation && RC.lanPopulation.guest())) return;
    clock += dt;
    wait = Math.max(0, wait - dt);
    var response = RC.police.response();
    /* its own pilot's flying says nothing about a friend on the run */
    var aloft = RC.flight.active() && !(response.seat > 1);
    var at = aloft ? RC.player.state.pos : response.lastSeen;
    if (response.air && !unit && !wait) come(at);
    if (!unit) return;

    var damage = mesh.userData.rotorDamage;
    if (fall || (damage && damage.failed)) {
      fall += 9.81 * dt;
      mesh.position.y -= fall * dt;
      mesh.rotation.y += 3 * dt;
      animate(dt, null);
      if (mesh.position.y <= ground(mesh.position.x, mesh.position.z)) crash();
      return;
    }

    if (response.air) {
      heard = { x: at.x, z: at.z };
      light(dt, at, aloft || sees());
    } else {
      /* called off: away to the side it is on */
      var p = RC.player.state.pos, dx = mesh.position.x - p.x, dz = mesh.position.z - p.z;
      var far = Math.hypot(dx, dz);
      if (far > GONE || !heard) return leave();
      heard = { x: p.x + dx / (far || 1) * 600, z: p.z + dz / (far || 1) * 600 };
    }
    pose = RC.airSearchFlight.step(heard, pose, clock);
    mesh.position.set(pose.x, pose.y, pose.z);
    mesh.rotation.set(pose.pitch, pose.heading, pose.roll);
    animate(dt, response.air ? unit.aim : null);
  }

  function reset() {
    leave();
    wait = fall = 0;
    heard = null;
  }

  return {
    update: update, reset: reset, sees: sees,
    units: function () { return unit && !fall && RC.police.response().air ? [unit] : []; },
    quiet: function () { if (unit) mesh.userData.stopSound(); },
    get craft() { return unit && mesh; }
  };
})();
