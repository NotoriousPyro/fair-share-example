/* Real Car — the workshop's view: the front of the car at an angle, at
 * headlamp height, in the middle of what the panels leave open. It takes the
 * camera over from js/camera.js while the workshop is open, and hands it back
 * as it was. */
window.RC = window.RC || {};
RC.workshopCamera = (function () {
  'use strict';

  var VIEW = { forward: 3.9, side: 2.0, up: 1.1, at: { forward: 0.9, side: -0.3, up: 0.6 } };
  var REACH = 12;          /* m: a car further from the bay is left alone */
  var saved = null;
  var handoff = null;      /* what update() showed of the driven car, for release() */

  /* the driving view release() puts the car back into */
  function inCockpit() {
    return !!(RC.camera && typeof RC.camera.getMode === 'function' &&
      RC.camera.getMode() === 'cockpit');
  }

  function px(id, side) {
    var node = document.getElementById(id);
    if (!node || !node.getBoundingClientRect || !node.getClientRects().length) return 0;
    var r = node.getBoundingClientRect();
    return side === 'left' ? r.right : side === 'right' ? window.innerWidth - r.left :
      side === 'top' ? r.bottom : window.innerHeight - r.top;
  }

  function release() {
    if (saved) {
      var c = saved.camera;
      c.position.copy(saved.position);
      c.quaternion.copy(saved.quaternion);
      c.fov = saved.fov;
      if (c.clearViewOffset) c.clearViewOffset();
      c.updateProjectionMatrix();
      saved = null;
    }
    if (handoff) {
      /* back to exactly the chosen driving view, whose mode this never
         touches: cockpit hides the bodywork again, chase shows it, and a
         taken car swaps with his own mesh as player.js enforces driving */
      var cockpit = inCockpit();
      if (handoff.own) {
        if (RC.car && typeof RC.car.setCockpitView === 'function') {
          RC.car.setCockpitView(cockpit);
        }
      } else {
        handoff.mesh.visible = !cockpit;
        if (handoff.car) handoff.car.visible = cockpit;
      }
      handoff = null;
    }
  }

  /* The workshop looks at the car from outside, but the driving views hide
     parts of it: cockpit view hides the bodywork (RC.car.setCockpitView)
     and a taken car hides its own mesh for his (player.js enforces that
     every frame). While the workshop is open the driven vehicle is shown
     whole - body, wheels, glass, plate, upgrades and existing damage all
     hang off these nodes - and no unrelated car stands in for it. Called
     every frame, so a mode switch mid-session cannot hide it again. */
  function showWhole(mesh) {
    var car = RC.car || null, own = car && car.mesh;
    var isOwn = !!(own && mesh === own);
    if (!handoff || handoff.mesh !== mesh || handoff.own !== isOwn) {
      handoff = { mesh: mesh, own: isOwn, car: own };
    }
    if (isOwn) {
      if (typeof car.setCockpitView === 'function') car.setCockpitView(false);
    } else {
      mesh.visible = true;
      if (own) own.visible = false;
    }
  }

  /* every frame the workshop is open; building is the garage's middle */
  function update(mesh, building, view) {
    var camera = RC.camera && RC.camera.camera;
    if (!camera) return;
    if (!mesh || Math.hypot(mesh.position.x - building.x, mesh.position.z - building.z) > REACH) {
      release();
      return;
    }
    if (!saved) {
      saved = { camera: camera, position: camera.position.clone(),
        quaternion: camera.quaternion.clone(), fov: camera.fov };
    }
    showWhole(mesh);
    var v = view || VIEW, at = v.at || VIEW.at, h = mesh.rotation.y;
    var fx = -Math.sin(h), fz = -Math.cos(h), sx = -fz, sz = fx;
    /* stand by the office wall and look across the floor: the other bay, its
       lift and the car on it are behind */
    if (sx * (building.x - mesh.position.x) + sz * (building.z - mesh.position.z) > 0) {
      sx = -sx;
      sz = -sz;
    }
    function point(p) {
      return new THREE.Vector3(mesh.position.x + fx * p.forward + sx * p.side,
        mesh.position.y + p.up, mesh.position.z + fz * p.forward + sz * p.side);
    }
    var w = window.innerWidth, ht = window.innerHeight;
    var upright = w <= 700 && ht > w;
    var left = upright ? 0 : px('workshop-rail', 'left'), right = upright ? 0 : px('workshop-pane', 'right');
    var top = px(upright ? 'workshop-rail' : 'workshop-head', 'top'), bottom = px('workshop-tray', 'bottom');
    /* narrow: the comparison opens over the choices, and the car goes above it */
    if (w <= 700) bottom = Math.max(bottom, px('workshop-pane', 'bottom'));
    var open = Math.max(0.35, (w - left - right) / w);
    camera.position.copy(point(v));
    camera.up.set(0, 1, 0);
    camera.lookAt(point(at));
    var tall = Math.max(0.35, (ht - top - bottom) / ht);
    /* wide enough for the car across the open width, and for its height */
    camera.fov = v.fov || Math.max(46, Math.min(92,
      2 * Math.atan(Math.max(0.56 / (open * camera.aspect), 0.31 / tall)) * 180 / Math.PI));
    /* the middle of the picture goes to the middle of the open window */
    if (camera.setViewOffset) {
      camera.setViewOffset(w, ht, (right - left) / 2, (bottom - top) / 2, w, ht);
    }
    camera.updateProjectionMatrix();
  }

  /* outside: it has the camera, whatever view he drives with */
  return { update: update, release: release, outside: function () { return !!saved; } };
})();
