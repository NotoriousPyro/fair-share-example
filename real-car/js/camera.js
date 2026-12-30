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
 * Chase: the camera sits exactly chaseDistance behind and chaseHeight
 * above the car (car-local +Z is behind, the models face -Z). The
 * distance is fixed from tuning and never eased, so it cannot pump
 * while turning; only the orbit angle around the car is smoothed. A ray
 * from the car toward the camera pulls the distance in only when a real
 * obstacle blocks the view, and eases back out when the way is clear.
 * The camera looks at the car with a small forward lead. The lead follows
 * the orbit angle (not the car heading), so dragging orbits the view
 * around the vehicle's middle and the car stays centred. The look point
 * is eased as an offset from the car rather than in world space, so the
 * aim cannot trail behind at speed — the pitch holds at any speed.
 * Look-around: dragging on the canvas (mouse or touch) orbits the
 * camera around the car — drag right looks right — up to
 * lookAroundLimit radians per side and +/-0.55 rad pitch; when the drag
 * ends the offset returns to zero at recenterSpeed rad/s.
 * Cockpit: the eye sits at tuning camera.cockpitEye in car-local space
 * (currently (-0.28, 1.2, 0): the driver sits left of the interior
 * origin, which is the floor pan at y = 0), rigid to the car; dragging
 * turns the head (yaw + pitch) with the same recenter.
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
  var POS_EASE = 4.5;       /* chase orbit-angle easing rate (was position) */
  var LOOK_EASE = 6;        /* chase look-offset easing rate (car-relative) */
  var MIN_DIST = 2.6;       /* m, never pull the camera inside the car body */
  var PULL_MARGIN = 0.35;   /* m kept in front of a hit obstacle */
  var PULL_IN_EASE = 14;    /* pull in quickly on a real obstacle hit */
  var PULL_OUT_EASE = 2.5;  /* ease back out slowly when the way is clear */
  var CANDIDATE_RADIUS = 20;   /* m, obstacle-ray pre-filter around the car */
  var CANDIDATE_INTERVAL = 0.5; /* s between candidate-list rebuilds */

  var tuning = DEFAULTS;
  var camera = null;
  var mode = 'chase';
  var lookYaw = 0;
  var lookPitch = 0;
  var dragging = false;
  var lastX = 0;
  var lastY = 0;
  var look = null;
  var lookOff = null;       /* chase look point as an offset from the car:
                               easing the offset (not the world point) keeps
                               the aim from trailing behind at speed */
  var camAngle = null;      /* smoothed chase orbit angle, world radians */
  var curDist = 0;          /* smoothed horizontal chase distance (pull-in) */
  var raycaster = null;
  var rayCandidates = null;
  var candidateTimer = 0;
  var vehicleRay = null;
  var vehicleInverse = null;
  var vehicleBox = null;
  var vehicleHit = null;

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function init() {
    look = new THREE.Vector3();
    lookOff = new THREE.Vector3();
    raycaster = new THREE.Raycaster();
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

  function angleDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  }

  /* Meshes near the car that the obstacle ray may hit, rebuilt now and
     then: the world has thousands of meshes, so the per-frame ray only
     tests this pre-filtered list. The player car itself is excluded. */
  function refreshCandidates(carPos, dt) {
    candidateTimer -= dt;
    if (rayCandidates && candidateTimer > 0) return;
    candidateTimer = CANDIDATE_INTERVAL;
    rayCandidates = [];
    var scene = RC.core && RC.core.scene;
    if (!scene) return;
    var carMesh = RC.car && RC.car.mesh;
    /* The driven vehicle can have its own mesh outside RC.car.mesh. */
    var ps = RC.player && RC.player.state;
    var ridden = ps && ps.mode === 'driving' && ps.car && ps.car.mesh;
    var r2 = CANDIDATE_RADIUS * CANDIDATE_RADIUS;
    /* Taken parked cars leave a hidden static copy at the curb. */
    scene.traverseVisible(function (o) {
      if (!o.isMesh) return;
      /* House batches sit at the origin while their instances are
         spread over the map, so the position pre-filter below would
         drop them; keep them and let the ray test the instances.
         Other batches fall through to the pre-filter as before. */
      if (o.isInstancedMesh && o.name.indexOf('houseBatch-') === 0) {
        rayCandidates.push(o);
        return;
      }
      var e = o.matrixWorld.elements;
      var dx = e[12] - carPos.x, dz = e[14] - carPos.z;
      if (dx * dx + dz * dz > r2) return;
      for (var p = o; p; p = p.parent) {
        if (p === carMesh || p === ridden) return;
      }
      rayCandidates.push(o);
    });
  }

  /* Nearest hit along the obstacle ray against a traffic vehicle's own
     oriented bounds. Packed body triangles can sit below their measured
     roof line, so a mesh-only ray can pass over a vehicle whose roof still
     fills the chase view. */
  function vehicleRayDistance(carPos, maxDistance) {
    if (!RC.traffic || !RC.traffic.vehicles) return Infinity;
    if (!vehicleRay) {
      vehicleRay = new THREE.Ray();
      vehicleInverse = new THREE.Matrix4();
      vehicleBox = new THREE.Box3();
      vehicleHit = new THREE.Vector3();
    }
    var nearest = Infinity;
    var vehicles = RC.traffic.vehicles;
    for (var i = 0; i < vehicles.length; i++) {
      var v = vehicles[i];
      if (v.dead || !v.mesh || !v.mesh.visible || !v.mesh.userData) continue;
      var size = v.mesh.userData.size;
      if (!size || !(size.x > 0) || !(size.z > 0) || !(size.height > 0)) continue;
      var e = v.mesh.matrixWorld.elements;
      var dx = e[12] - carPos.x, dz = e[14] - carPos.z;
      var reach = maxDistance + Math.max(size.x, size.z);
      if (dx * dx + dz * dz > reach * reach) continue;
      vehicleInverse.copy(v.mesh.matrixWorld).invert();
      vehicleRay.copy(raycaster.ray).applyMatrix4(vehicleInverse);
      vehicleBox.min.set(-size.x / 2, 0, -size.z / 2);
      /* The centre ray can clear a tall roof while the lower view is
         still blocked. Keep ordinary traffic at its measured height. */
      var roofMargin = size.height > 2 ? 0.4 : 0;
      vehicleBox.max.set(size.x / 2, size.height + roofMargin, size.z / 2);
      var hit = vehicleRay.intersectBox(vehicleBox, vehicleHit);
      if (!hit) continue;
      hit.applyMatrix4(v.mesh.matrixWorld);
      var distance = hit.distanceTo(raycaster.ray.origin);
      if (distance <= maxDistance && distance < nearest) nearest = distance;
    }
    return nearest;
  }

  /* Horizontal distance the camera may keep this frame: the full tuning
     distance, shortened only when the view ray from the car hits a real
     obstacle or a vehicle's bounds first. Returns the target distance
     (easing happens in the caller). */
  function obstacleLimitedDistance(carState, camAngleNow) {
    var d = tuning.chaseDistance;
    if (!raycaster || !rayCandidates || !rayCandidates.length) return d;
    var eyeY = carState.pos.y + 1.0;
    var dy = tuning.chaseHeight - 1.0;
    var fullLen = Math.sqrt(d * d + dy * dy);
    raycaster.set(
      new THREE.Vector3(carState.pos.x, eyeY, carState.pos.z),
      new THREE.Vector3(Math.sin(camAngleNow) * d, dy, Math.cos(camAngleNow) * d).normalize()
    );
    raycaster.near = 0;
    raycaster.far = fullLen + 0.3;
    var hits = raycaster.intersectObjects(rayCandidates, false);
    var hitDistance = hits.length ? hits[0].distance : Infinity;
    var vehicleDistance = vehicleRayDistance(carState.pos, fullLen + 0.3);
    if (vehicleDistance < hitDistance) hitDistance = vehicleDistance;
    if (hitDistance >= fullLen) return d;
    /* hit at ray distance r sits at horizontal distance r * d / fullLen */
    return Math.max(MIN_DIST, hitDistance * d / fullLen - PULL_MARGIN);
  }

  function chaseLookTarget(carState, outLook) {
    /* Lead along the ORBIT angle, not the car heading: the look point then
       stays on the camera-to-car ray, so dragging orbits the view around
       the vehicle's middle instead of swinging the car off centre. */
    var a = camAngle === null ? carState.heading : camAngle;
    var lead = LEAD * Math.max(0, Math.cos(lookYaw));
    outLook.set(
      carState.pos.x - Math.sin(a) * lead,
      carState.pos.y + 1.0 + lookPitch * 6,
      carState.pos.z - Math.cos(a) * lead
    );
  }

  /* Chase position: exact tuning distance from the car (minus an
     obstacle pull-in), at the smoothed orbit angle. lookYaw > 0 (look
     right) swings the camera to the car's left-rear so the view
     direction turns right; only the angle is eased, never the distance,
     so turning cannot pump the camera forward and backward. */
  function chasePosition(carState, dt, outPos) {
    var target = carState.heading - lookYaw;
    if (camAngle === null) {
      camAngle = target;
      curDist = tuning.chaseDistance;
    }
    camAngle += angleDiff(target, camAngle) * (1 - Math.exp(-dt * POS_EASE));
    refreshCandidates(carState.pos, dt);
    var want = obstacleLimitedDistance(carState, camAngle);
    var ease = want < curDist ? PULL_IN_EASE : PULL_OUT_EASE;
    curDist += (want - curDist) * (1 - Math.exp(-dt * ease));
    placeChase(carState, outPos);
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

  function placeChase(carState, outPos) {
    outPos.set(
      carState.pos.x + Math.sin(camAngle) * curDist,
      carState.pos.y + tuning.chaseHeight,
      carState.pos.z + Math.cos(camAngle) * curDist
    );
  }

  function snap(carState) {
    if (!camera || !carState || !carState.pos) return;
    lookYaw = 0;
    lookPitch = 0;
    var p = new THREE.Vector3();
    var l = new THREE.Vector3();
    if (mode === 'cockpit') {
      cockpitTarget(carState, p, l);
    } else {
      camAngle = carState.heading;
      refreshCandidates(carState.pos, CANDIDATE_INTERVAL);
      curDist = obstacleLimitedDistance(carState, camAngle);
      placeChase(carState, p);
      chaseLookTarget(carState, l);
    }
    camera.position.copy(p);
    look.copy(l);
    lookOff.set(l.x - carState.pos.x, l.y - carState.pos.y, l.z - carState.pos.z);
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
      chasePosition(carState, dt, p);
      camera.position.copy(p);   /* absolute pose: fixed distance, smoothed angle */
      chaseLookTarget(carState, l);
      /* Ease the look OFFSET from the car, not the world-space point: a
         world-space ease trails a moving target by speed/LOOK_EASE metres,
         which aimed the camera lower the faster you drove. The offset has
         no speed term, so the aim holds at any speed and still smooths
         turns. */
      var k2 = 1 - Math.exp(-dt * LOOK_EASE);
      lookOff.x += ((l.x - carState.pos.x) - lookOff.x) * k2;
      lookOff.y += ((l.y - carState.pos.y) - lookOff.y) * k2;
      lookOff.z += ((l.z - carState.pos.z) - lookOff.z) * k2;
      look.set(carState.pos.x + lookOff.x,
               carState.pos.y + lookOff.y,
               carState.pos.z + lookOff.z);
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
