/* Real Car — missions: markers and triggers. One finish marker for now. */
window.RC = window.RC || {};
RC.missions = (function () {
  'use strict';

  var MARKER_T = 0.5; // opposite side of the oval from the start

  var group = null;
  var info = null; // { pos, normal, right }
  var prevSigned = null;
  var active = false;

  function init(scene) {
    var p = RC.world.pointAt(MARKER_T);
    group = new THREE.Group();

    var postGeo = new THREE.BoxGeometry(0.35, 4.4, 0.35);
    var postMat = new THREE.MeshLambertMaterial({ color: 0xf0f0f0 });
    var sides = [-1, 1];
    for (var i = 0; i < sides.length; i++) {
      var post = new THREE.Mesh(postGeo, postMat);
      post.position.set(sides[i] * (RC.world.halfWidth + 0.7), 2.2, 0);
      post.castShadow = true;
      group.add(post);
    }

    var banner = new THREE.Mesh(
      new THREE.BoxGeometry((RC.world.halfWidth + 0.7) * 2 + 0.35, 0.9, 0.25),
      new THREE.MeshLambertMaterial({ color: 0xc03028 })
    );
    banner.position.set(0, 4.6, 0);
    banner.castShadow = true;
    group.add(banner);

    var line = new THREE.Mesh(
      new THREE.BoxGeometry(RC.world.halfWidth * 2, 0.02, 0.6),
      new THREE.MeshBasicMaterial({ color: 0xf0f0f0 })
    );
    line.position.set(0, 0.08, 0);
    group.add(line);

    group.position.copy(p.pos);
    group.rotation.y = Math.atan2(p.tangent.x, p.tangent.z);
    group.visible = false;
    scene.add(group);

    info = { pos: p.pos.clone(), normal: p.tangent.clone(), right: p.right.clone() };
  }

  function startRound() {
    active = true;
    prevSigned = null;
    if (group) group.visible = true;
    if (RC.hud && RC.hud.setObjective) {
      RC.hud.setObjective('Cross the finish marker');
    }
  }

  function stopRound() {
    active = false;
    if (group) group.visible = false;
  }

  function update(dt, carState) {
    if (!active || !info) return;
    var dx = carState.pos.x - info.pos.x;
    var dz = carState.pos.z - info.pos.z;
    var signed = dx * info.normal.x + dz * info.normal.z;
    var lateral = Math.abs(dx * info.right.x + dz * info.right.z);
    if (
      prevSigned !== null &&
      prevSigned < 0 &&
      signed >= 0 &&
      lateral < RC.world.halfWidth + 1
    ) {
      active = false;
      RC.app.onRoundComplete();
    }
    prevSigned = signed;
  }

  return {
    init: init,
    startRound: startRound,
    stopRound: stopRound,
    update: update,
    isActive: function () {
      return active;
    }
  };
})();
