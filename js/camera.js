/* Real Car — camera: smooth chase camera with drag look-around that
 * recenters, and a cockpit view inside the car interior. Numbers from
 * RC.data.tuning.camera (js/data/tuning.js); defaults below mirror it.
 *
 * Interface (plan.md): RC.camera = { init(), update(dt, carState),
 * snap(carState), setMode(mode), getMode(), camera } plus look() for
 * diagnostics. mode is 'chase' or 'cockpit'; app.js switches with the
 * C key and the HUD camera button and calls snap() after switching.
 * core.js renders the scene through RC.camera.camera.
 *
 * Chase: the camera sits chaseDistance behind and chaseHeight above the
 * car (car-local +Z is behind, the models face -Z), eases toward that
 * pose every frame, and looks at the car with a small forward lead.
 * Look-around: dragging on the canvas (mouse or touch) orbits the
 * camera around the car — drag right looks right — up to
 * lookAroundLimit radians per side and +/-0.55 rad pitch; when the drag
 * ends the offset returns to zero at recenterSpeed rad/s.
 * Cockpit: the eye sits at tuning camera.cockpitEye in car-local space
 * (the interior model is built around (0, 1.2, 0) looking -Z), rigid to
 * the car; dragging turns the head (yaw + pitch) with the same recenter.
 * setMode also swaps the car's exterior/interior visibility via
 * RC.car.setCockpitView when present.
 *
 * Heading convention matches RC.car: forward = (-sin h, -cos h).
 *
 * Classic script, self-registers on window.RC, touches THREE only
 * inside function bodies.
 */
window.RC = window.RC || {};
RC.camera = (function () {
  'use strict';

  var DEFAULTS = {
    chaseDistance: 8,
    chaseHeight: 3.2,
    lookAroundLimit: 2.6,
    recenterSpeed: 4,
    cockpitEye: { x: 0, y: 1.2, z: 0 }
  };
  var PITCH_LIMIT = 0.55;
  var YAW_SENS = 0.006;     /* rad per pixel dragged */
  var PITCH_SENS = 0.004;
  var LEAD = 2.5;           /* m forward lead of the chase look target */
  var POS_EASE = 4.5;       /* chase position easing rate */
  var LOOK_EASE = 6;        /* chase look-target easing rate */

  var tuning = DEFAULTS;
  var camera = null;
  var mode = 'chase';
  var lookYaw = 0;
  var lookPitch = 0;
  var dragging = false;
  var lastX = 0;
  var lastY = 0;
  var look = null;

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function init() {
    look = new THREE.Vector3();
    if (RC.data && RC.data.tuning && RC.data.tuning.camera) {
      tuning = RC.data.tuning.camera;
    }
    camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.1,
      700
    );
    RC.core.onResize(function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
    });

    var canvas = RC.core.renderer ? RC.core.renderer.domElement : null;
    if (canvas) {
      canvas.style.touchAction = 'none';
      canvas.addEventListener('pointerdown', function (e) {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        if (e.preventDefault) e.preventDefault();
      });
    }
    window.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dx = e.clientX - lastX;
      var dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      lookYaw = clamp(lookYaw + dx * YAW_SENS, -tuning.lookAroundLimit, tuning.lookAroundLimit);
      lookPitch = clamp(lookPitch - dy * PITCH_SENS, -PITCH_LIMIT, PITCH_LIMIT);
    });
    window.addEventListener('pointerup', function () { dragging = false; });
    window.addEventListener('pointercancel', function () { dragging = false; });

    api.camera = camera;
  }

  function setMode(m) {
    mode = m === 'cockpit' ? 'cockpit' : 'chase';
    if (RC.car && RC.car.setCockpitView) RC.car.setCockpitView(mode === 'cockpit');
  }

  function getMode() { return mode; }

  function recenter(dt) {
    if (dragging) return;
    var step = tuning.recenterSpeed * dt;
    if (Math.abs(lookYaw) <= step) lookYaw = 0;
    else lookYaw -= (lookYaw > 0 ? 1 : -1) * step;
    if (Math.abs(lookPitch) <= step) lookPitch = 0;
    else lookPitch -= (lookPitch > 0 ? 1 : -1) * step;
  }

  /* world-space offset of a car-local point (x, y, z) at heading h */
  function localToWorld(px, py, pz, h, out) {
    out.x = px * Math.cos(h) + pz * Math.sin(h);
    out.y = py;
    out.z = -px * Math.sin(h) + pz * Math.cos(h);
    return out;
  }

  var tmp = { x: 0, y: 0, z: 0 };

  function chaseTarget(carState, outPos, outLook) {
    var h = carState.heading;
    var d = tuning.chaseDistance;
    /* orbit: lookYaw > 0 (look right) swings the camera to the car's
       left-rear so the view direction turns right */
    localToWorld(-Math.sin(lookYaw) * d, tuning.chaseHeight, Math.cos(lookYaw) * d, h, tmp);
    outPos.set(carState.pos.x + tmp.x, carState.pos.y + tmp.y, carState.pos.z + tmp.z);
    var lead = LEAD * Math.max(0, Math.cos(lookYaw));
    outLook.set(
      carState.pos.x - Math.sin(h) * lead,
      carState.pos.y + 1.0 + lookPitch * 6,
      carState.pos.z - Math.cos(h) * lead
    );
  }

  function cockpitTarget(carState, outPos, outLook) {
    var h = carState.heading;
    var eye = tuning.cockpitEye;
    localToWorld(eye.x, eye.y, eye.z, h, tmp);
    outPos.set(carState.pos.x + tmp.x, carState.pos.y + tmp.y, carState.pos.z + tmp.z);
    var yaw = h - lookYaw;                 /* look right = heading decreases */
    var cp = Math.cos(lookPitch);
    outLook.set(
      outPos.x - Math.sin(yaw) * cp * 10,
      outPos.y + Math.sin(lookPitch) * 10,
      outPos.z - Math.cos(yaw) * cp * 10
    );
  }

  function snap(carState) {
    if (!camera || !carState || !carState.pos) return;
    lookYaw = 0;
    lookPitch = 0;
    var p = new THREE.Vector3();
    var l = new THREE.Vector3();
    if (mode === 'cockpit') cockpitTarget(carState, p, l);
    else chaseTarget(carState, p, l);
    camera.position.copy(p);
    look.copy(l);
    camera.lookAt(look);
  }

  function update(dt, carState) {
    if (!camera || !carState || !carState.pos) return;
    recenter(dt);
    var p = new THREE.Vector3();
    var l = new THREE.Vector3();
    if (mode === 'cockpit') {
      cockpitTarget(carState, p, l);
      camera.position.copy(p);            /* rigid to the car */
      look.copy(l);
    } else {
      chaseTarget(carState, p, l);
      var k = 1 - Math.exp(-dt * POS_EASE);
      camera.position.x += (p.x - camera.position.x) * k;
      camera.position.y += (p.y - camera.position.y) * k;
      camera.position.z += (p.z - camera.position.z) * k;
      var k2 = 1 - Math.exp(-dt * LOOK_EASE);
      look.x += (l.x - look.x) * k2;
      look.y += (l.y - look.y) * k2;
      look.z += (l.z - look.z) * k2;
    }
    camera.lookAt(look);
  }

  function look_() {
    return { yaw: lookYaw, pitch: lookPitch, dragging: dragging, mode: mode };
  }

  var api = {
    init: init,
    update: update,
    snap: snap,
    setMode: setMode,
    getMode: getMode,
    look: look_,
    camera: null
  };
  return api;
})();
