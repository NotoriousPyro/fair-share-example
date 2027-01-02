/* Real Car — js/world/static-transforms.js: most of the town never moves, so
 * its matrices are not worked out again every frame.
 *
 * RC.staticTransforms = { adopt(root) }
 * adopt  from now on an object under root works out its matrices only when it
 *        has been moved, turned, scaled or put somewhere else. Nothing has to
 *        be told: a door swung or a wall knocked down is seen by itself, and
 *        what is added later is taken in at the next frame.
 *
 * The engine visits every object as before; only the sums are left out. */
window.RC = window.RC || {};
RC.staticTransforms = (function () {
  'use strict';

  var compose = THREE.Object3D.prototype.updateMatrix;

  /* Put under another parent (or back): where it stood last says nothing. */
  function forget() { this.poseKnown.fill(NaN); }

  function updateMatrix() {
    var p = this.position, q = this.quaternion, s = this.scale, was = this.poseKnown;
    if (p.x !== was[0] || p.y !== was[1] || p.z !== was[2] || q.x !== was[3] || q.y !== was[4] ||
        q.z !== was[5] || q.w !== was[6] || s.x !== was[7] || s.y !== was[8] || s.z !== was[9]) {
      was[0] = p.x; was[1] = p.y; was[2] = p.z; was[3] = q.x; was[4] = q.y;
      was[5] = q.z; was[6] = q.w; was[7] = s.x; was[8] = s.y; was[9] = s.z;
      compose.call(this);      /* which has the world matrix worked out too */
    }
    /* the engine comes to the children next */
    var children = this.children;
    for (var i = 0; i < children.length; i++) {
      if (children[i].poseKnown === undefined) adopt(children[i]);
    }
  }

  function adopt(object) {
    /* taken in already: it may only have changed its parent */
    if (object.poseKnown !== undefined) return;
    /* one with sums of its own (the cockpit's hands) keeps them */
    object.poseKnown = null;
    if (object.updateMatrix === compose) {
      object.poseKnown = new Float64Array(10).fill(NaN);
      object.updateMatrix = updateMatrix;
      object.addEventListener('added', forget);
    }
    object.children.forEach(adopt);
  }

  return { adopt: adopt };
})();
