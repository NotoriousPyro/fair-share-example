/* Real Car — js/models/warhead-collapse.js: a building the warhead leaves no
 * support starts down at once. The cut pieces of its real fall can take a
 * slow machine many seconds to make, so until they are up the standing shell
 * itself sinks, on the game's clock. Only what is drawn moves; the walls
 * stay where building-damage.js has them.
 *
 * The shell comes down in sections, not as one uniform squash: its direct
 * parts are grouped by height into storeys, and each storey drops and leans
 * on its own stagger of the same elapsed timeline, so the roof and the rooms
 * stay together through the fall and buckle into the footprint. When the real
 * cut pieces are ready, poses() gives their current offset and tilt so the
 * handoff needs no second fall or sudden replacement.
 *
 * RC.models.warheadCollapse = {
 *   sink(f, dt)   another dt seconds down
 *   stand(f)      back to its true shape, to be worked on
 *   end(f)        stand, and forget it; true if that is too late for a fall
 *   lay(g, x, z, floor)  a cut piece that comes too late to fall, flat on
 *                 the heap at x, z
 *   poses(f)      the current per-section pose for the collision follow-up:
 *                 [{ drop, tiltX, tiltZ, parts }] in the body's own frame,
 *                 or null when the shell is not sinking in sections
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
  var STAGGER = 0.18;    /* share of FALL between one section starting and the next */
  var TILT = 0.14;       /* rad a section leans as it drops, alternating ways */

  function shape(body, y) {
    body.scale.y = y;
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

  /* The body's direct parts grouped by height into sections, each with its
     members' original local transforms. Null when there is nothing to group
     (a bare mock without real children), and the caller falls back to one
     uniform scale. */
  function groupSections(f) {
    var body = f.body, kids = body.children;
    if (!kids || !kids.length) return null;
    var storey = f.storey || (body.userData && body.userData.size && body.userData.size.height) || 3;
    var parts = kids.map(function (o) {
      return { obj: o, y: o.position.y, py: o.position.y,
        rx: o.rotation.x, rz: o.rotation.z, px: o.position.x, pz: o.position.z };
    });
    var top = parts.reduce(function (m, p) { return Math.max(m, p.y); }, 0);
    var count = Math.max(1, Math.min(4, Math.ceil((top + storey * 0.5) / storey)));
    var sections = [];
    for (var i = 0; i < count; i++) sections.push({ parts: [], index: i });
    parts.forEach(function (p) {
      var i = Math.min(count - 1, Math.max(0, Math.floor(p.y / storey)));
      sections[i].parts.push(p);
    });
    return sections.filter(function (s) { return s.parts.length; });
  }

  function sink(f, dt) {
    var s = f.sinking || (f.sinking = { t: 0, y: f.body.scale.y, sections: undefined });
    s.t = Math.min(FALL, s.t + dt);
    if (!s.panes) s.panes = hideGlass(f.body);
    if (s.sections === undefined) s.sections = groupSections(f);
    if (s.sections && s.sections.length) {
      /* each section drops and leans on its own stagger of the timeline:
         the ground storey first, the roof last, so the shell buckles into
         its footprint instead of squashing as one block */
      var k = s.t / FALL, storey = f.storey || 3;
      s.sections.forEach(function (sec, i) {
        var start = i * STAGGER;
        var local = Math.max(0, Math.min(1, (k - start) / (1 - start)));
        var ease = local * local;
        var drop = (1 - LOW) * ease * storey * (i + 1);
        var lean = TILT * ease * (i % 2 ? 1 : -1);
        sec.parts.forEach(function (p) {
          p.obj.position.y = p.py - drop;
          p.obj.rotation.x = p.rx + lean;
          p.obj.rotation.z = p.rz + lean * 0.6;
        });
        sec.drop = drop;
        sec.tiltX = lean;
        sec.tiltZ = lean * 0.6;
      });
      f.body.updateMatrixWorld(true);
    } else {
      var k = s.t / FALL;
      shape(f.body, s.y * (1 - (1 - LOW) * k * k));     /* as things fall */
    }
  }

  function stand(f) {
    if (!f.sinking) return;
    if (f.sinking.sections && f.sinking.sections.length) {
      f.sinking.sections.forEach(function (sec) {
        sec.parts.forEach(function (p) {
          p.obj.position.y = p.py;
          p.obj.position.x = p.px;
          p.obj.position.z = p.pz;
          p.obj.rotation.x = p.rx;
          p.obj.rotation.z = p.rz;
        });
      });
      f.body.updateMatrixWorld(true);
    } else {
      shape(f.body, f.sinking.y);
    }
  }

  function end(f) {
    var late = !!f.sinking && f.sinking.t > LATE;
    stand(f);
    if (f.sinking) f.sinking.panes.forEach(function (o) { o.visible = true; });
    f.sinking = null;
    return late;
  }

  /* The current per-section pose, for the collision follow-up in
     js/building-damage.js: one entry per section, bottom first, with the
     section's drop in metres and lean in radians, and how many of the
     body's direct parts it carries. Null when the shell is not sinking
     in sections (a uniform-scale fallback or not sinking at all). */
  function poses(f) {
    if (!f.sinking || !f.sinking.sections || !f.sinking.sections.length) return null;
    return f.sinking.sections.map(function (sec) {
      return { drop: sec.drop || 0, tiltX: sec.tiltX || 0, tiltZ: sec.tiltZ || 0,
        parts: sec.parts.length };
    });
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
