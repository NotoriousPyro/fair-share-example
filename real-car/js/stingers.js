/* Real Car — tyre strips in a chase. At three stars, once he has been
 * driving from them for a few seconds, a cruiser waits on the verge far up
 * his road and its officer lays a strip across his lane. The other lane
 * stays open. They take it in as soon as he is past, or the chase ends.
 *
 * RC.stingers = { update(dt, chase), busy(), reset(), deployment }
 * police.js calls update once a frame after the vehicles have moved, with
 * chase = { wanted, driving, speed, pos, place(want, least), block(mesh,
 * x, z, fx, fz), unblock(entry) }. */
window.RC = window.RC || {};
RC.stingers = (function () {
  'use strict';

  var STARS = 3;
  var SUSTAIN = 6;        /* s of flight before the first one */
  var MOVING = 7;         /* m/s: slower is no flight */
  var AHEAD = 210, LEAST = 170;   /* m up the road: in the haze, time to see it */
  var AGAIN = 30;         /* s from one gone to the next */
  var LANE_OUT = 3.9;     /* m from the middle of the road the strip starts */
  var run = 0, wait = 0, look = 0, now = null, due = false;

  /* is there room for a car or a man there */
  function free(x, z, r) { return !RC.car.solidsNear(x, z, r).length; }

  function deploy(chase) {
    var spot = chase.place(AHEAD, LEAST);
    if (!spot || !RC.models.stinger || !RC.models.vehicles) return false;
    var f = { x: spot.fx, z: spot.fz }, r = { x: -spot.fz, z: spot.fx };
    var half = ((RC.roads && RC.roads.widths && RC.roads.widths[spot.cls]) || 12) / 2;
    var kerb = Math.min(half, LANE_OUT);
    function at(out, on) {
      return { x: spot.x + r.x * out + f.x * on, z: spot.z + r.z * out + f.z * on };
    }
    var park = at(half + 1.3, 9), stand = at(kerb + 0.8, 0), from = at(half + 0.6, 6);
    if (!free(park.x, park.z, 1.4) || !free(stand.x, stand.z, 0.4)) return false;
    var scene = RC.core.scene;
    var mesh = RC.models.vehicles.cruiser();
    mesh.position.set(park.x, 0, park.z);
    mesh.rotation.y = spot.ang;
    mesh.userData.roadblock = true;
    mesh.userData.sirenActive = true;
    scene.add(mesh);
    var kerbEnd = at(kerb, 0);
    var strip = RC.models.stinger.create(scene, { x: kerbEnd.x, z: kerbEnd.z,
      dx: -r.x, dz: -r.z, length: kerb - 0.3, from: from });
    strip.deploy();
    now = { x: spot.x, z: spot.z, f: f, r: r, kerb: kerb, strip: strip,
      contacts: RC.stingerContact.create(strip), age: 0, punctures: 0,
      car: chase.block(mesh, park.x, park.z, f.x, f.z) };
    return true;
  }

  /* the others brake for it and wait until it is in */
  function hold(on) {
    var list = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      var ahead = (now.x - v.x) * now.f.x + (now.z - v.z) * now.f.z;
      var out = (v.x - now.x) * now.r.x + (v.z - now.z) * now.r.z;
      var mine = on && !v.dead && v.fx * now.f.x + v.fz * now.f.z > 0.7 &&
        ahead > 0 && ahead < 45 && out > -0.5 && out < now.kerb + 1;
      if (mine) {
        v.passCap = Math.sqrt(2 * 5 * Math.max(0, ahead - 6));
        v.stingerHeld = true;
      } else if (v.stingerHeld) {
        v.passCap = null;
        v.stingerHeld = false;
      }
    }
  }

  function remove(chase) {
    hold(false);
    now.strip.dispose();
    if (chase) chase.unblock(now.car);
    now = null;
    wait = AGAIN;
  }

  function update(dt, chase) {
    var wanted = chase.wanted >= STARS;
    due = false;
    if (!now) {
      if (!wanted) { run = 0; wait = 0; return; }
      wait = Math.max(0, wait - dt);
      var fleeing = chase.driving && chase.speed > MOVING;
      run = fleeing ? run + dt : Math.max(0, run - dt);
      due = fleeing && !wait;
      look -= dt;
      if (run < SUSTAIN || wait || !fleeing || look > 0) return;
      look = 0.5;
      deploy(chase);
      return;
    }
    var p = chase.pos;
    var past = (p.x - now.x) * now.f.x + (p.z - now.z) * now.f.z;
    var far = Math.hypot(p.x - now.x, p.z - now.z);
    now.age += dt;
    now.strip.update(dt);
    now.punctures += now.contacts.update();
    var phase = now.strip.state;
    /* over it, turned away from it, given up or off the hook */
    if (!wanted || !chase.driving && far > 40 || past > 4 || far > AHEAD + 120 || now.age > 40) {
      now.strip.retrieve();
    }
    var laid = !!now.strip.line();
    hold(laid || phase === 'walking' || phase === 'laying');
    /* gone once nobody can see it go */
    var behind = past > 90;
    if ((phase === 'recovered' && (behind || far > 260)) || far > 450) {
      run = 0;
      remove(chase);
    }
  }

  return {
    update: update,
    /* road blocks wait while a strip is out or on its way */
    busy: function () { return !!now || due; },
    reset: function (chase) {
      run = wait = look = 0;
      due = false;
      if (now) remove(chase);
      wait = 0;
    },
    get deployment() { return now; }
  };
})();
