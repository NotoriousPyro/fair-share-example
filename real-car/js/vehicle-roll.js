/* Real Car — wheel lift and rollover of the vehicle he drives.
 *
 * The springs' lean is js/body-attitude.js. This is what happens beyond
 * it: the sideways pull unloads the inside wheels and, when its moment
 * about the outer tyres beats the weight's, the whole vehicle turns about
 * that edge. It depends on the vehicle's own width and height only:
 * a low saloon slides before it tips, a tall van does not. A kerb struck
 * sideways or a hit below the centre of mass can trip either.
 *
 * reset(dims) on a new vehicle or respawn; step(dt, input) each frame,
 * input.ay = the tyres' sideways acceleration (m/s², + = right),
 * input.latVel and input.hit its sideways speed and contact change (m/s),
 * input.lean the sprung body roll (rad), input.rise the kerb height met
 * by the leading wheels (m). pose(mesh, pos, heading) places the mesh.
 * state.angle: rad about the outer edge; state.side: that edge,
 * +1 right, -1 left; state.unload: 0..1 load off the inside wheels. */
window.RC = window.RC || {};
RC.vehicleRoll = (function () {
  'use strict';

  var G = 9.81, FLAT = Math.PI / 2;
  var half = 0.8, height = 0.55, tall = 1.45, rate = 0, pull = 0, still = 0, righting = false;
  var state = { offX: 0, offY: 0, angle: 0, side: 1, unload: 0, landed: 0, latKept: 1 };

  var posed = null;          /* the mesh last turned, to set down again */

  function setDown() {
    if (!posed) return;
    posed.rotation.z = 0;
    var shadow = posed.getObjectByName('contact-shadow');
    if (shadow && shadow.userData.base) {
      shadow.position.x = shadow.userData.base.x;
      if (shadow.userData.flat) shadow.quaternion.copy(shadow.userData.flat);
    }
    posed = null;
  }

  function reset(dims) {
    setDown();
    if (dims) {
      tall = dims.height;
      half = dims.halfTrack + 0.1;   /* the tyre's outer edge */
      /* centre of mass: tall bodies carry their load higher */
      height = dims.height * (dims.height > 2 ? 0.47 : 0.38);
    }
    rate = pull = still = 0;
    righting = false;
    state.angle = state.unload = state.landed = state.offX = state.offY = 0;
    state.side = 1;
    state.latKept = 1;
  }

  /* per kg, about the edge */
  function inertia() { return (half * half + height * height) * 1.3; }

  /* an angular blow towards one side; against a lift on the other it
     only brakes that */
  function kick(side, amount) {
    if (side !== state.side) {
      if (state.angle > 0.02) { rate -= amount; return; }
      state.side = side;
      rate = 0;
    }
    rate += amount;
  }

  function step(dt, o) {
    state.landed = 0;
    state.latKept = 1;
    if (!(dt > 0)) return state;
    /* the load moves through the springs and tyres, not at once */
    pull += (o.ay - pull) * (1 - Math.exp(-dt / 0.12));

    if (o.rise > 0.07 && Math.abs(o.latVel) > 3) {
      kick(o.latVel > 0 ? 1 : -1,
        Math.abs(o.latVel) * 0.8 * Math.max(0, height - o.rise) / inertia());
      state.latKept = 0.4;
    }
    var above = height - 0.55;        /* bumpers strike at 0.55 m */
    if (above > 0.05 && Math.abs(o.hit) > 1) {
      kick(o.hit > 0 ? -1 : 1, Math.abs(o.hit) * above / inertia());
    }

    if (righting) {
      state.angle = Math.max(0, state.angle - dt * 1.6);
      if (!state.angle) righting = false;
      return state;
    }

    /* the sprung body leans out and takes the weight with it */
    var arm = half - height * Math.min(0.1, Math.abs(o.lean));
    if (state.angle < 0.02 && rate <= 0 && Math.abs(pull) * height > G * arm) {
      state.side = pull > 0 ? -1 : 1;  /* a right turn loads the left */
    }
    state.unload = Math.min(1, Math.abs(pull) * height / (G * arm));

    var n = Math.ceil(dt * 120), h = dt / n;
    for (var i = 0; i < n; i++) {
      var a = state.angle, cos = Math.cos(a), sin = Math.sin(a);
      /* lying on its side the tyres no longer pull it over */
      var out = a < 0.8 ? -state.side * pull : 0;
      var turn = (out * (height * cos + arm * sin) - G * (arm * cos - height * sin)) / inertia();
      if (a <= 0 && rate <= 0 && turn <= 0) { rate = 0; state.angle = 0; break; }
      rate += (turn - rate * 0.4) * h;
      state.angle = a + rate * h;
      if (state.angle <= 0) {          /* the lifted wheels come down */
        state.angle = 0;
        state.landed = Math.max(state.landed, -rate);
        rate = rate < -0.8 ? -rate * 0.2 : 0;
      } else if (state.angle >= FLAT) {
        state.angle = FLAT;
        state.landed = Math.max(state.landed, rate);
        rate = rate > 1.5 ? -rate * 0.15 : 0;
      }
    }
    /* left on its side and at rest, it is rocked back onto its wheels */
    still = state.angle > FLAT - 0.05 && o.speed < 0.5 ? still + dt : 0;
    if (still > 4) { righting = true; still = 0; rate = 0; }
    state.rate = rate;
    return state;
  }

  /* Turn the whole mesh about its outer tyres; the shadow stays down.
     ground: the shadow's height where the caller sets it each frame and
     keeps it flat itself (his own car). */
  function pose(mesh, pos, heading, ground) {
    if (!state.angle && !posed) return;
    var z = -state.side * state.angle;
    var x = state.side * half * (1 - Math.cos(z));
    var y = -state.side * half * Math.sin(z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.set(0, heading, z);
    mesh.position.set(pos.x + Math.cos(heading) * x, (pos.y || 0) + y,
      pos.z - Math.sin(heading) * x);
    posed = mesh;
    state.offX = x;             /* how far the mesh's origin has moved, */
    state.offY = y;             /* to its right and up (the cockpit view) */
    var shadow = mesh.getObjectByName('contact-shadow');
    if (!shadow) return;
    var data = shadow.userData;
    if (!data.base) data.base = shadow.position.clone();
    /* it moves out under the body as that lies down */
    var dx = data.base.x + state.side * Math.sin(state.angle) * (half + tall / 2) - x, dy = (ground == null ? data.base.y : ground) - y;
    var c = Math.cos(z), s = Math.sin(z);
    shadow.position.x = c * dx + s * dy;
    shadow.position.y = c * dy - s * dx;
    if (ground == null) {
      if (!data.flat) data.flat = shadow.quaternion.clone();
      shadow.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -z).multiply(data.flat);
    }
  }

  return { reset: reset, step: step, pose: pose, state: state };
})();
