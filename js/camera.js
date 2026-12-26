/* Real Car — camera: chase camera and cockpit camera. */
window.RC = window.RC || {};
RC.camera = (function () {
  'use strict';

  var camera = null;
  var mode = 'chase';
  var look = new THREE.Vector3();

  function init() {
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
    api.camera = camera;
  }

  function setMode(m) {
    mode = m === 'cockpit' ? 'cockpit' : 'chase';
  }

  function getMode() {
    return mode;
  }

  function placeChase(carState) {
    var fx = Math.sin(carState.heading);
    var fz = Math.cos(carState.heading);
    camera.position.set(
      carState.pos.x - fx * 8.5,
      carState.pos.y + 3.6,
      carState.pos.z - fz * 8.5
    );
    look.set(
      carState.pos.x + fx * 2.5,
      carState.pos.y + 1.0,
      carState.pos.z + fz * 2.5
    );
    camera.lookAt(look);
  }

  function placeCockpit(carState) {
    var fx = Math.sin(carState.heading);
    var fz = Math.cos(carState.heading);
    /* at the windshield top: the hood stays a short strip at the bottom */
    camera.position.set(
      carState.pos.x + fx * 0.8,
      carState.pos.y + 1.3,
      carState.pos.z + fz * 0.8
    );
    look.set(
      carState.pos.x + fx * 15,
      carState.pos.y + 1.0,
      carState.pos.z + fz * 15
    );
    camera.lookAt(look);
  }

  function snap(carState) {
    if (!camera) return;
    if (mode === 'cockpit') placeCockpit(carState);
    else placeChase(carState);
  }

  function update(dt, carState) {
    if (!camera) return;
    if (mode === 'cockpit') {
      placeCockpit(carState);
      return;
    }
    var fx = Math.sin(carState.heading);
    var fz = Math.cos(carState.heading);
    var k = 1 - Math.exp(-dt * 4.5);
    camera.position.x += (carState.pos.x - fx * 8.5 - camera.position.x) * k;
    camera.position.y += (carState.pos.y + 3.6 - camera.position.y) * k;
    camera.position.z += (carState.pos.z - fz * 8.5 - camera.position.z) * k;
    var k2 = 1 - Math.exp(-dt * 6);
    look.x += (carState.pos.x + fx * 2.5 - look.x) * k2;
    look.y += (carState.pos.y + 1.0 - look.y) * k2;
    look.z += (carState.pos.z + fz * 2.5 - look.z) * k2;
    camera.lookAt(look);
  }

  var api = {
    init: init,
    update: update,
    snap: snap,
    setMode: setMode,
    getMode: getMode,
    camera: null
  };
  return api;
})();
