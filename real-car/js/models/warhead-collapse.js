/* Real Car — js/models/warhead-collapse.js: a building the warhead leaves no
 * support starts down at once. The cut pieces of its real fall can take a
 * slow machine many seconds to make, so until they are up the standing shell
 * itself sinks, on the game's clock. Only what is drawn moves; the walls
 * stay where building-damage.js has them.
 *
 * A real house merges its walls, floors and roof into one mesh per LOD
 * level, so the shell cannot be moved a storey at a time: there are no
 * separate floor or roof groups to offset, and splitting the merged
 * triangles opens visible gaps at every seam. The shell therefore comes
 * down as one piece — shrinking vertically while it spreads out and leans,
 * so it buckles into its footprint rather than sinking as a rigid block.
 * The real sectioned fall is the carved collapse in js/building-damage.js;
 * this is the cheap stand-in that plays while those pieces are made.
 *
 * poses() exposes the shell's current vertical scale, spread and lean for
 * the collision follow-up, so the handoff to finished debris can match the
 * drawn shape without a second fall or sudden replacement.
 *
 * RC.models.warheadCollapse = {
 *   sink(f, dt)   another dt seconds down
 *   stand(f)      back to its true shape, to be worked on
 *   end(f)        stand, and forget it; true if that is too late for a fall
 *   lay(g, x, z, floor)  a cut piece that comes too late to fall, flat on
 *                 the heap at x, z
 *   poses(f)      the shell's current pose for the collision follow-up:
 *                 [{ drop, tiltX, tiltZ, parts, scaleY, spread }] — one
 *                 entry for the whole shell, or null when not sinking
 * } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.warheadCollapse = (function () {
  'use strict';

  var FALL = 4;          /* s from standing to heaped */
  /* s: pieces ready sooner still fall, from the top, as the shell only
     buckles so far; later ones would stand the heap up again */
  var LATE = 3;
  var LOW = 0.3;         /* the share of its height a heaped shell keeps */
  var SPREAD = 0.35;     /* how much the footprint grows as the shell drops */
  var TILT = 0.12;       /* rad the whole shell leans as it comes down */

  function shape(body, y, spread, lean) {
    body.scale.y = y;
    if (spread !== undefined) {
      body.scale.x = spread;
      body.scale.z = spread;
    }
    if (lean !== undefined) {
      body.rotation.x = lean;
      body.rotation.z = lean * 0.6;
    }
    body.updateMatrix();
    body.updateMatrixWorld(true);
  }

  /* no window stays a whole sheet in a wall that is on its way down */
  function hideGlass(body) {
    var hidden = [];
    body.traverse(function (o) {
      if (o.name !== 'window-glass' || !o.visible) return;
      o.visible = false;
      hidden.push(o);
    });
    return hidden;
  }

  function sink(f, dt) {
    var s = f.sinking || (f.sinking = { t: 0, y: f.body.scale.y,
      x: f.body.scale.x, z: f.body.scale.z,
      rx: f.body.rotation.x, rz: f.body.rotation.z });
    s.t = Math.min(FALL, s.t + dt);
    if (!s.panes) s.panes = hideGlass(f.body);
    var k = s.t / FALL;
    var ease = k * k;                  /* as things fall: slow, then all at once */
    var y = s.y * (1 - (1 - LOW) * ease);
    /* the footprint spreads as the shell drops, so it buckles out into its
       lot instead of sinking straight down as a rigid block */
    var spread = s.x * (1 + SPREAD * ease);
    var lean = TILT * ease;
    shape(f.body, y, spread, lean);
    s.scaleY = y;
    s.spread = spread;
    s.tiltX = lean;
    s.tiltZ = lean * 0.6;
    s.drop = (s.y - y) * (f.storey || 3);
  }

  function stand(f) {
    if (!f.sinking) return;
    var s = f.sinking;
    shape(f.body, s.y, s.x, 0);
    f.body.scale.z = s.z;
    f.body.rotation.x = s.rx;
    f.body.rotation.z = s.rz;
    f.body.updateMatrix();
    f.body.updateMatrixWorld(true);
  }

  function end(f) {
    var late = !!f.sinking && f.sinking.t > LATE;
    stand(f);
    if (f.sinking) f.sinking.panes.forEach(function (o) { o.visible = true; });
    f.sinking = null;
    return late;
  }

  /* The shell's current pose, for the collision follow-up in
     js/building-damage.js: the vertical scale and footprint spread, the
     lean in radians, and the drop in metres at the eaves. One entry for
     the whole shell — the merged geometry has no separate storeys to report
     — or null when the shell is not sinking. */
  function poses(f) {
    if (!f.sinking) return null;
    var s = f.sinking;
    return [{ drop: s.drop || 0, tiltX: s.tiltX || 0, tiltZ: s.tiltZ || 0,
      parts: 1, scaleY: s.scaleY || s.y, spread: s.spread || s.x }];
  }

  /* its thinnest side turned to the sky, as a wall or a slab comes to lie */
  function lay(g, x, z, floor) {
    var box = new THREE.Box3(), part = new THREE.Box3();
    g.children.forEach(function (m) {
      m.geometry.computeBoundingBox();
      box.union(part.copy(m.geometry.boundingBox).applyMatrix4(m.matrix));
    });
    var size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
    var thin = size.x <= size.y && size.x <= size.z ? 'x' : size.y <= size.z ? 'y' : 'z';
    var face = new THREE.Vector3();
    face[thin] = 1;
    face.applyQuaternion(g.quaternion);
    if (face.y < 0) face.negate();
    g.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(face, new THREE.Vector3(0, 1, 0)));
    middle.applyQuaternion(g.quaternion);
    g.position.set(x - middle.x, floor + size[thin] / 2 - middle.y, z - middle.z);
    g.updateMatrixWorld(true);
  }

  return { sink: sink, stand: stand, end: end, lay: lay, poses: poses };
})();
