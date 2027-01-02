/* Real Car — taxi fares: a ride the city holds for him.
 *
 * A fare runs when a dedicated city holds one for him
 * (lan-host/dedicated/missions.js): the passenger is aboard and he
 * drives them to their place. There they get out, pay once and walk
 * on. In free roam nobody calls out for a ride: side work is taken up
 * at a giver's card (js/missions.js), and no beacon, notice or route
 * points at it.
 *
 * The fare grows with the distance by road. Hard braking, fast bends and
 * above all crashes make it smaller, down to half; a smooth ride earns a tip.
 * When it gets too bad, or the police join in, the passenger wants out and
 * does not pay. The interact key ends the ride early at a standstill.
 *
 * Self-registers with RC.jobs; RC.taxi.state is there to look at. */
window.RC = window.RC || {};
RC.taxi = (function () {
  'use strict';

  var CLOSE = 60;                       /* m from the goal, where he only needs to stop better */
  var STOPPED = 5 / 3.6;                 /* m/s */
  var ARRIVE = 14;                       /* m from the end of the road */
  var GENTLE = 6.5;                      /* m/s^2 a passenger does not mind */

  /* phase: 'none', 'riding', 'leaving' */
  var state = { phase: 'none', person: null, name: '', place: null, fare: 0, comfort: 1 };
  var trips = 0, look = null, t = 0;
  var carMesh = null, health = 0, last = null, warned = 0, empty = 0, standing = 0;
  var stood = null;                      /* where the passenger waits in an empty car */
  var arrived = false;                   /* there, and the city has yet to pay */
  var door = null, moved = false, api;

  function sound(name) {
    try { if (RC.synth && RC.synth[name]) RC.synth[name](); } catch (e) { /* never blocks */ }
  }

  function mesh() { return RC.player.state.car && RC.player.state.car.mesh; }
  function driving() { return RC.player.state.mode === 'driving'; }
  function pace() { return Math.max(Math.abs(RC.car.state.speed), RC.car.state.groundSpeed || 0); }

  function carFits() {
    var car = RC.player.state.car, m = mesh();
    if (!m) return false;
    var model = car.entry && car.entry.model || '';
    return RC.missionRules.taxiFits(m.name) && RC.missionRules.taxiFits(model) &&
      RC.car.health.state(m) === 'ok';
  }

  /* beside the front door on the right, or another spot by the car */
  function beside(right, ahead) {
    var c = stood || RC.car.state, at = c.pos, s = Math.sin(c.heading), k = Math.cos(c.heading);
    return { x: at.x + k * right - s * ahead, z: at.z - s * right - k * ahead };
  }

  function halfSize() {
    var m = carMesh || mesh(), size = m && m.userData.size;
    return { x: (size ? size.x : 1.85) / 2, z: (size ? size.z : 4.5) / 2 };
  }

  /* where a right front door is, one step out */
  function atDoor() { return beside(halfSize().x + 0.55, 0.25); }

  /* The own car's door swings; other cars are one piece. */
  function swingDoor(open) {
    if (open) {
      var d = carMesh === RC.car.mesh && RC.car.mesh.getObjectByName('doorRight');
      door = d && d.visible && Math.abs(d.rotation.y) < 0.01 ? { pivot: d, at: 0, to: 0.95 } : null;
      sound('doorOpen');
    } else {
      if (door) door.to = 0;
      sound('doorClose');
    }
  }

  function moveDoor(dt) {
    if (!door) return;
    var step = 2.4 * dt;
    door.at += Math.max(-step, Math.min(step, door.to - door.at));
    door.pivot.rotation.y = door.at;
    if (!door.to && door.at < 0.001) { door.pivot.rotation.y = 0; door = null; }
  }

  /* ---- the ride ---- */

  function payout() { return RC.missionRules.taxiPay(state.fare, state.comfort); }

  function start() {
    RC.jobs.start(api, {
      objective: function () {
        return state.phase === 'riding' ? 'Take ' + state.name + ' to ' + state.place.name + ' \u00b7 fare $' +
          Math.round(state.fare * (0.5 + 0.5 * state.comfort)) : '';
      },
      target: function () { return state.phase === 'riding' ? state.place : null; }
    });
  }

  /* the passenger is aboard */
  function aboard() {
    state.phase = 'riding';
    arrived = false;
    health = RC.car.health.of(carMesh);
    last = stood = null;
    feel(0);
    empty = standing = 0;
    moved = false;
  }

  /* No ride any more. The passenger inside gets out. */
  function over(text, finished) {
    var ride = state.phase === 'riding';
    if (!finished) RC.lanMissions.claim(['drop']);
    if (ride) {
      var c = stood || RC.car.state, spot = atDoor();
      swingDoor(true);
      state.person = RC.pedestrians.alight(look, spot.x, spot.z, c.heading - Math.PI / 2);
      t = 0;
      state.phase = 'leaving';
    } else {
      if (state.person) RC.pedestrians.release(state.person);
      if (door) swingDoor(false);
      state.person = null;
      state.phase = 'none';
    }
    stood = null;
    arrived = false;
    RC.jobs.finish(api);
    if (text) RC.jobs.say(text);
  }

  function arrive() {
    if (RC.lanMissions.shared()) {      /* the city pays, and then says so */
      arrived = true;
      return;
    }
    var sum = payout();
    RC.save.addWallet(sum);
    thank(sum);
  }

  function thank(pay) {
    var tip = state.comfort > RC.missionRules.SMOOTH;
    var name = state.name;
    over('', true);
    RC.jobs.say('+$' + pay + (tip ? ', with a tip. ' : '. ') + (tip ? name + ' liked the ride' :
      state.comfort > 0.5 ? name + ' has had smoother rides' : name + ' is glad to be out of here'));
  }

  function feel(dt) {
    var c = RC.car.state, v = Math.abs(c.speed), now = RC.car.health.of(carMesh);
    var loss = Math.max(0, health - now) * 0.02;
    health = now;
    if (last && dt > 0) {
      var turn = Math.atan2(Math.sin(c.heading - last.heading), Math.cos(c.heading - last.heading));
      var force = Math.hypot((v - last.v) / dt, v * turn / dt);
      /* a crash counts through the damage */
      if (!loss) loss = Math.max(0, Math.min(force, 14) - GENTLE) * 0.012 * dt;
    }
    last = { v: v, heading: c.heading, pos: { x: c.pos.x, z: c.pos.z } };
    if (RC.police.state.wanted > 0) loss += 0.03 * dt;
    state.comfort = Math.max(0, state.comfort - loss);
    var level = state.comfort < 0.35 ? 2 : state.comfort < 0.7 ? 1 : 0;
    if (level > warned) {
      warned = level;
      RC.jobs.say(state.name + (level === 1 ? ': \u201cEasy, please!\u201d' : ': \u201cYou\u2019ll get us killed!\u201d'));
    }
  }

  function ride(dt) {
    if (RC.car.health.state(carMesh) !== 'ok') return over(state.name + ' runs from the burning car');
    if (!driving() || mesh() !== carMesh) {
      if (!empty) {
        stood = { pos: last.pos, heading: last.heading };
        RC.jobs.say(state.name + ': \u201cAre you coming back?\u201d');
      }
      empty += dt;
      if (empty > RC.missionRules.WAITS || (driving() && mesh() !== carMesh)) over(state.name + ' did not want to wait');
      return;
    }
    empty = 0;
    stood = null;
    if (arrived) return;
    feel(dt);
    var stopped = pace() < STOPPED;
    if (!stopped) moved = true;
    standing = stopped ? standing + dt : 0;
    if (standing < 0.4) return;
    var c = RC.car.state.pos;
    if (Math.hypot(c.x - state.place.x, c.z - state.place.z) < ARRIVE) arrive();
    else if (!state.comfort) over(state.name + ' got out without paying');
  }

  /* ---- for RC.jobs ---- */

  api = {
    name: 'taxi',
    state: state,
    errand: function () {
      var riding = state.phase === 'riding';
      return { comfort: state.comfort, working: arrived,
        level: arrived ? 2 : riding ? 1 : 0 };
    },
    restore: function (job) {
      /* who was still on the pavement has walked on */
      if (!job.phase) { RC.lanMissions.claim(['drop']); return false; }
      if (!driving() || !carFits()) return false;
      carMesh = mesh();
      state.name = job.name;
      state.place = { x: job.goal.x, z: job.goal.z, name: job.place };
      state.fare = job.fare;
      state.comfort = job.comfort;
      look = trips++;
      warned = 0;
      start();
      aboard();
      return true;
    },
    paid: thank,
    update: function (dt, free) {
      t += dt;
      moveDoor(dt);
      if (state.phase === 'riding') ride(dt);
      else if (state.phase === 'leaving' && t > 0.9) {   /* out: shut the door, walk on */
        if (door) swingDoor(false); else sound('doorClose');
        if (state.person) RC.pedestrians.release(state.person);
        state.person = null;
        state.phase = 'none';
      }
    },
    prompt: function () {
      if (state.phase === 'riding' && driving() && moved && standing > 2 && state.comfort > 0) {
        var c = RC.car.state.pos;
        if (Math.hypot(c.x - state.place.x, c.z - state.place.z) < CLOSE) return { text: 'Stop at the green light' };
        return { button: 'End ride', text: 'end the ride without pay', quiet: true };
      }
      if (state.phase === 'riding' && !state.comfort) return { text: state.name + ': \u201cStop! Let me out!\u201d' };
      return null;
    },
    press: function () {
      if (state.phase === 'riding') over('Ride ended. ' + state.name + ' walks');
    },
    end: function (why) {
      if (why === 'reset') {        /* a new round: the street is new as well */
        if (door) { door.pivot.rotation.y = 0; door = null; }
        state.phase = 'none';
        state.person = null;
        arrived = false;
        RC.jobs.finish(api);
      } else if (state.phase !== 'none' && state.phase !== 'leaving') {
        over(state.phase === 'riding' ? state.name + ' got out' : '');
      }
    }
  };
  RC.jobs.add(api);
  return api;
})();
