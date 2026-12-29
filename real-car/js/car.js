/* Real Car — car: the player sedan (RC.models.sedan) and its driving
 * physics, tuned by RC.data.tuning.car (js/data/tuning.js).
 *
 * Interface (plan.md): RC.car = { init(scene), reset(pos, heading),
 * update(dt, input), state, mesh, maxSpeed } plus setCockpitView(bool)
 * used by the camera module. state = { pos: THREE.Vector3, heading,
 * speed (m/s, negative = reversing), rpm, gear (1..5) } plus steer and
 * throttle echoes of the last input. input = { steer (-1..1, +1 = right),
 * throttle (0/1), brake (0/1) } as RC.core.input.state() produces.
 *
 * HEADING CONVENTION (consumers must match): state.heading is the car
 * root's rotation.y. The models face -Z at rotation 0, so the forward
 * vector is (-sin h, -cos h) and heading 0 faces north (-Z) — the same
 * convention as RC.data.pois start.headingVector { x: 0, z: -1 }.
 * world.startPose() must return headings in this convention.
 *
 * Physics (numbers from RC.data.tuning.car; the defaults below mirror
 * that file so the module still runs if it is absent):
 * - Full throttle follows accelCurve (knots [speedMps, accelMps2],
 *   linear interpolation); speed is capped at maxSpeed. 0-50 km/h in
 *   about 6 s per the curve.
 * - Braking decelerates at brakeDecel (8.5 m/s^2): 50 km/h stops in
 *   about 11 m. Brake held at standstill reverses (module choice:
 *   40% of the curve's initial accel, capped at 6 m/s back).
 * - Coasting drag is module-owned: 0.4 m/s^2 rolling + 0.0009 v^2.
 * - Steering: yaw rate interpolates steerLowSpeed (1.8 rad/s) at 0 to
 *   steerHighSpeed (0.55 rad/s) at maxSpeed — visibly tighter at low
 *   speed. Module choice: a grip ramp min(1, |v| / 2.5) so the car
 *   cannot spin in place, and reverse steering inverts with the sign
 *   of speed.
 * - Automatic 5-speed gearbox: upshift at each gear's upAt (m/s),
 *   downshift 2 m/s below the lower gear's upAt (hysteresis).
 *   rpm = 700 + |v| * ratio * 140, clamped to 700..6500 (redline),
 *   exposed in state for the HUD and the engine audio.
 * - Body roll: up to bodyRoll degrees (4) towards the outside of a
 *   turn, scaling with lateral acceleration (v * yawRate), applied to
 *   the exterior model only.
 * - Off-road: when RC.world provides nearestRoad(pos) and halfWidth,
 *   driving beyond the road edge adds soft-ground drag that grows with
 *   speed (0.8 m/s^2 at rest plus 0.12 per m/s, module choice): grass
 *   caps full gas near 40 km/h and slows reversing to a crawl, but the
 *   constant part stays below reverse accel so the car is never stranded.
 *
 * Visuals: the exterior is RC.models.sedan() (wheels spin with speed
 * and the front wheels steer, via their userData). The cockpit
 * interior (RC.models.cockpit dashboard/wheel/seat/frame, pre-positioned
 * around the driver eye at tuning camera.cockpitEye) is a child of the
 * same root, hidden in chase view; setCockpitView(true) swaps them and
 * the steering wheel follows the input. userData.size is deliberately
 * not read here (shape pin: {x, z, height}; the model file converts
 * separately) — all dimensions come from tuning and the models'
 * own userData.
 *
 * Classic script, self-registers on window.RC, touches THREE only
 * inside function bodies. No external assets.
 */
window.RC = window.RC || {};
RC.car = (function () {
  'use strict';

  var DEFAULTS = {
    maxSpeed: 50,
    accelCurve: [
      [0, 2.75], [5, 2.47], [10, 2.19], [13.89, 1.9],
      [20, 1.52], [30, 1.05], [40, 0.9], [50, 0.5]
    ],
    brakeDecel: 8.5,
    steerLowSpeed: 1.8,
    steerHighSpeed: 0.55,
    gears: [
      { upAt: 5.6, ratio: 3.2 },
      { upAt: 11.1, ratio: 2.0 },
      { upAt: 18.1, ratio: 1.4 },
      { upAt: 26.4, ratio: 1.0 },
      { upAt: 50, ratio: 0.78 }
    ],
    bodyRoll: 4
  };

  var REVERSE_ACCEL_FACTOR = 0.4;   /* of curve(0) */
  var MAX_REVERSE = 6;              /* m/s */
  var ROLL_RESIST = 0.4;            /* m/s^2 coasting */
  var DRAG_QUAD = 0.0009;           /* coasting quadratic drag */
  var OFFROAD_DRAG_BASE = 0.8;     /* m/s^2 soft-ground drag at rest */
  var OFFROAD_DRAG_SLOPE = 0.12;   /* extra m/s^2 per m/s on soft ground */
  var GRIP_RAMP = 2.5;              /* m/s to full low-speed grip */
  var IDLE_RPM = 700;
  var REDLINE_RPM = 6500;
  var STEER_VIS_MAX = 0.5;          /* rad, front wheel visual angle */
  var WHEEL_VIS_MAX = 1.5;          /* rad, cockpit steering wheel */

  var tuning = DEFAULTS;
  var root = null;
  var exterior = null;
  var interior = null;
  var wheelSpin = null;
  var wheels = [];
  var updateLights = null;
  var cockpit = false;

  var state = {
    pos: null,
    heading: 0,
    speed: 0,
    rpm: IDLE_RPM,
    gear: 1,
    steer: 0,
    throttle: 0
  };

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function curveAccel(v) {
    var c = tuning.accelCurve;
    if (v <= c[0][0]) return c[0][1];
    for (var i = 1; i < c.length; i++) {
      if (v <= c[i][0]) {
        var t = (v - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
        return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t;
      }
    }
    return c[c.length - 1][1];
  }

  function turnRate(v) {
    var t = clamp(Math.abs(v) / tuning.maxSpeed, 0, 1);
    return tuning.steerLowSpeed + (tuning.steerHighSpeed - tuning.steerLowSpeed) * t;
  }

  function buildInterior() {
    var g = new THREE.Group();
    g.name = 'car-interior';
    if (!RC.models || !RC.models.cockpit) return g;
    var c = RC.models.cockpit;
    g.add(c.dashboard());
    var wheelGroup = c.wheel();
    wheelSpin = wheelGroup.userData.wheel || null;
    g.add(wheelGroup);
    g.add(c.seat());
    var passenger = c.seat();
    passenger.position.x = 0.56;
    g.add(passenger);
    g.add(c.frame());
    g.visible = false;
    return g;
  }

  function init(scene) {
    if (RC.data && RC.data.tuning && RC.data.tuning.car) {
      tuning = RC.data.tuning.car;
      api.maxSpeed = tuning.maxSpeed;
    }
    state.pos = new THREE.Vector3();

    root = new THREE.Group();
    root.name = 'player-car';

    exterior = new THREE.Group();
    exterior.name = 'car-exterior';
    if (RC.models && RC.models.sedan) {
      var sedan = RC.models.sedan({});
      exterior.add(sedan);
      wheels = sedan.userData.wheels || [];
      updateLights = sedan.userData.updateLights || null;
      if (updateLights) updateLights();
    } else if (window.console) {
      console.error('RC.car: RC.models.sedan is not loaded');
    }
    root.add(exterior);

    interior = buildInterior();
    root.add(interior);

    scene.add(root);
    api.mesh = root;
    sync();
  }

  function sync() {
    if (!root) return;
    root.position.copy(state.pos);
    root.rotation.y = state.heading;
  }

  function reset(pos, heading) {
    state.pos.copy(pos);
    state.heading = heading || 0;
    state.speed = 0;
    state.rpm = IDLE_RPM;
    state.gear = 1;
    state.steer = 0;
    state.throttle = 0;
    if (exterior) exterior.rotation.z = 0;
    for (var i = 0; i < wheels.length; i++) {
      wheels[i].rotation.y = 0;
      if (wheels[i].userData.spin) wheels[i].userData.spin.rotation.x = 0;
    }
    if (wheelSpin) wheelSpin.rotation.z = 0;
    if (updateLights) updateLights();
    sync();
  }

  function setCockpitView(on) {
    cockpit = !!on;
    if (exterior) exterior.visible = !cockpit;
    if (interior) interior.visible = cockpit;
  }

  function update(dt, input) {
    if (!root || !state.pos) return;
    var steer = clamp(input.steer || 0, -1, 1);
    var throttle = input.throttle ? 1 : 0;
    var brake = input.brake ? 1 : 0;
    state.steer = steer;
    state.throttle = throttle;

    var v = state.speed;

    /* longitudinal */
    if (throttle) {
      v += curveAccel(Math.max(0, v)) * dt;
    } else if (brake) {
      if (v > 0.2) v -= tuning.brakeDecel * dt;
      else v -= curveAccel(0) * REVERSE_ACCEL_FACTOR * dt;
    } else {
      var drag = ROLL_RESIST + DRAG_QUAD * v * v;
      if (v > 0) v = Math.max(0, v - drag * dt);
      else if (v < 0) v = Math.min(0, v + drag * dt);
    }
    if (brake && throttle) v -= tuning.brakeDecel * dt;   /* both pedals: brake wins */

    /* off-road drag when the world exposes the road query: soft ground
       resists more the faster the car goes, and the constant part stays
       below reverse accel, so grass slows the car noticeably without
       ever trapping it - full gas still drives and reverse always moves */
    if (RC.world && RC.world.nearestRoad && typeof RC.world.halfWidth === 'number') {
      var near = RC.world.nearestRoad(state.pos);
      if (near && near.dist > RC.world.halfWidth + 0.6) {
        var offDrag = OFFROAD_DRAG_BASE + OFFROAD_DRAG_SLOPE * Math.abs(v);
        if (v > 0) v = Math.max(0, v - offDrag * dt);
        else if (v < 0) v = Math.min(0, v + offDrag * dt);
      }
    }

    v = clamp(v, -MAX_REVERSE, tuning.maxSpeed);

    /* steering: yaw rate from the tuning curve, grip ramp at low speed,
       inverted in reverse; +1 steer = right = heading decreases */
    var absV = Math.abs(v);
    var grip = Math.min(1, absV / GRIP_RAMP);
    var direction = v < -0.1 ? -1 : 1;
    var yaw = -steer * turnRate(v) * grip * direction * dt;
    state.heading += yaw;

    /* integrate along the model's forward vector (-sin h, -cos h) */
    state.pos.x += -Math.sin(state.heading) * v * dt;
    state.pos.z += -Math.cos(state.heading) * v * dt;
    state.speed = v;

    /* automatic gearbox with hysteresis */
    var gears = tuning.gears;
    var gear = state.gear;
    while (gear < gears.length && absV > gears[gear - 1].upAt) gear++;
    while (gear > 1 && absV < gears[gear - 2].upAt - 2) gear--;
    state.gear = gear;

    var ratio = gears[gear - 1].ratio;
    state.rpm = clamp(IDLE_RPM + absV * ratio * 140, IDLE_RPM, REDLINE_RPM);

    sync();

    /* visuals */
    var latAccel = absV * turnRate(v) * Math.abs(steer) * grip;
    var rollMax = tuning.maxSpeed * tuning.steerHighSpeed;
    var rollDeg = tuning.bodyRoll * clamp(latAccel / rollMax, 0, 1);
    if (exterior) exterior.rotation.z = steer * rollDeg * Math.PI / 180;

    var steerVis = steer * STEER_VIS_MAX * (1 - 0.6 * clamp(absV / tuning.maxSpeed, 0, 1));
    var spin = (v * dt);
    for (var i = 0; i < wheels.length; i++) {
      var w = wheels[i];
      if (w.userData.steerable) w.rotation.y = -steerVis;
      if (w.userData.spin) {
        var r = w.userData.radius || 0.33;
        w.userData.spin.rotation.x += spin / r;
      }
    }
    if (wheelSpin) wheelSpin.rotation.z = steer * WHEEL_VIS_MAX;
    if (updateLights) updateLights();
  }

  var api = {
    init: init,
    reset: reset,
    update: update,
    setCockpitView: setCockpitView,
    state: state,
    mesh: null,
    maxSpeed: DEFAULTS.maxSpeed
  };
  return api;
})();
