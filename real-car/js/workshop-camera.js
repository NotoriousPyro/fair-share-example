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

  function px(id, side) {
    var node = document.getElementById(id);
    if (!node || !node.getBoundingClientRect || !node.getClientRects().length) return 0;
    var r = node.getBoundingClientRect();
    return side === 'left' ? r.right : side === 'right' ? window.innerWidth - r.left :
      side === 'top' ? r.bottom : window.innerHeight - r.top;
  }

  function release() {
    if (!saved) return;
    var c = saved.camera;
    c.position.copy(saved.position);
    c.quaternion.copy(saved.quaternion);
    c.fov = saved.fov;
    if (c.clearViewOffset) c.clearViewOffset();
    c.updateProjectionMatrix();
    saved = null;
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
    var open = Math.max(0.35, (w - left - right) / w);
    camera.position.copy(point(v));
    camera.up.set(0, 1, 0);
    camera.lookAt(v.atWorld || point(at));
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

  return { update: update, release: release };
})();
