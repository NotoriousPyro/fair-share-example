/* Real Car — js/models/jet-wreck.js: debris when a fighter jet comes apart.
 *
 * RC.models.jetWreck = { burst(at, speed, yaw), shear(jet), mend(), update(dt),
 *                        clear(), active() }
 *
 * A jet striking a building sheds fragments along its path: skin panels,
 * structure and glass, thrown out at the impact and settled by gravity.
 * The wreck itself is posed by js/jet-wreck.js; this module only adds the
 * loose debris around it, bounded so a crash costs the same on a phone as
 * on a desktop.
 *
 * burst(at, speed, yaw)  spray fragments from world point `at`; `speed` is
 *                        the impact speed (m/s), `yaw` the aircraft heading
 * update(dt)             advance the fragments; called every frame
 * clear()                remove all fragments (round reset)
 * active()               true while any fragment is still flying
 *
 * Fragments are simple boxes with the jet's own grey and dark materials,
 * pooled and capped at MAX. Each lives FRAG_LIFE seconds at most, then is
 * recycled. No fragment casts shadows: they are small and brief.
 *
 * Classic script, self-registers on window.RC.models. THREE is needed only
 * inside function bodies.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.jetWreck = (function () {
  'use strict';

  var MAX = 24;               /* fragments alive at once, bound on phones */
  var FRAG_LIFE = 4;          /* s each fragment lives */
  var G = 9.81;

  var pool = [];              /* { mesh, vel, spin, life, active } */
  var live = 0;
  var group = null;
  var grey = null, dark = null;

  function materials() {
    if (grey) return;
    grey = new THREE.MeshStandardMaterial({ color: 0x77838f, roughness: 0.6, metalness: 0.3 });
    dark = new THREE.MeshStandardMaterial({ color: 0x3d464f, roughness: 0.7, metalness: 0.2 });
  }

  function ensureGroup() {
    if (group) return;
    group = new THREE.Group();
    group.name = 'jet-wreck-debris';
    var scene = RC.core && RC.core.scene;
    if (scene) scene.add(group);
  }

  function fragment() {
    for (var i = 0; i < pool.length; i++) {
      if (!pool[i].active) return pool[i];
    }
    if (pool.length >= MAX) return null;
    var size = 0.15 + Math.random() * 0.35;
    var geo = new THREE.BoxGeometry(size, size * 0.4, size * (0.6 + Math.random() * 0.8));
    var mesh = new THREE.Mesh(geo, Math.random() < 0.6 ? grey : dark);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    var frag = { mesh: mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(),
      life: 0, active: false };
    pool.push(frag);
    return frag;
  }

  /* Spray fragments from the impact point. `speed` scales the spread. */
  function burst(at, speed, yaw) {
    materials();
    ensureGroup();
    if (!group.parent && RC.core && RC.core.scene) RC.core.scene.add(group);
    var n = Math.min(MAX - live, Math.round(6 + speed * 0.4));
    var c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
    for (var i = 0; i < n; i++) {
      var frag = fragment();
      if (!frag) break;
      frag.active = true;
      frag.life = FRAG_LIFE * (0.6 + Math.random() * 0.4);
      live++;
      /* spray mostly forward and out from the impact, some upward */
      var forward = 2 + Math.random() * speed * 0.3;
      var side = (Math.random() - 0.5) * speed * 0.4;
      var up = 1 + Math.random() * speed * 0.15;
      frag.vel.set(
        -s * forward + c * side,
        up,
        -c * forward - s * side
      );
      frag.spin.set(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12
      );
      frag.mesh.position.copy(at);
      frag.mesh.position.x += (Math.random() - 0.5) * 2;
      frag.mesh.position.y += (Math.random() - 0.5) * 1.5;
      frag.mesh.position.z += (Math.random() - 0.5) * 2;
      frag.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      frag.mesh.visible = true;
      if (!frag.mesh.parent) group.add(frag.mesh);
    }
  }

  function update(dt) {
    var step = Math.min(dt, 0.05);
    fall(step);
    if (!live) return;
    for (var i = 0; i < pool.length; i++) {
      var f = pool[i];
      if (!f.active) continue;
      f.life -= step;
      if (f.life <= 0) {
        f.active = false;
        f.mesh.visible = false;
        live--;
        continue;
      }
      f.vel.y -= G * step;
      f.mesh.position.x += f.vel.x * step;
      f.mesh.position.y += f.vel.y * step;
      f.mesh.position.z += f.vel.z * step;
      f.mesh.rotation.x += f.spin.x * step;
      f.mesh.rotation.y += f.spin.y * step;
      f.mesh.rotation.z += f.spin.z * step;
      /* settle on the ground */
      var ground = RC.car && RC.car.groundHeight
        ? RC.car.groundHeight(f.mesh.position.x, f.mesh.position.z) : 0;
      if (f.mesh.position.y < ground + 0.05) {
        f.mesh.position.y = ground + 0.05;
        f.vel.y = Math.abs(f.vel.y) * 0.2;
        f.vel.x *= 0.7;
        f.vel.z *= 0.7;
        f.spin.multiplyScalar(0.7);
        if (Math.abs(f.vel.y) < 0.5 && Math.hypot(f.vel.x, f.vel.z) < 0.3) {
          f.vel.set(0, 0, 0);
          f.spin.set(0, 0, 0);
        }
      }
      /* fade out in the last half-second */
      if (f.life < 0.5) {
        var k = f.life / 0.5;
        f.mesh.scale.setScalar(Math.max(0.01, k));
      }
    }
  }

  /* The wings do not go through the hole: what of the jet lies further out
     than WING from its middle comes off and falls. Cut out of its own meshes,
     in the material they have now (charred), and put back by mend(). */
  var WING = 1.3;
  var shed = [], pieces = [];   /* { mesh, was }, { mesh, vel, spin, down } */

  function cut(geo, keep) {
    var out = new THREE.BufferGeometry(), names = Object.keys(geo.attributes);
    names.forEach(function (name) {
      var a = geo.attributes[name], list = [];
      keep.forEach(function (i) {
        for (var k = 0; k < a.itemSize; k++) list.push(a.array[i * a.itemSize + k]);
      });
      out.setAttribute(name, new THREE.BufferAttribute(new a.array.constructor(list), a.itemSize, a.normalized));
    });
    return out;
  }

  function shear(jet) {
    mend();
    materials();
    ensureGroup();
    jet.updateMatrixWorld(true);
    var parts = jet.children.filter(function (o) { return o.isMesh && !o.geometry.index; });
    [-1, 1].forEach(function (side) {
      parts.forEach(function (mesh) {
        var pos = mesh.geometry.attributes.position, off = [], kept = [];
        for (var i = 0; i + 2 < pos.count; i += 3) {
          var x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3 + mesh.position.x;
          (x * side > WING ? off : kept).push(i, i + 1, i + 2);
        }
        if (!off.length) return;
        var geo = cut(mesh.geometry, off);
        geo.computeBoundingBox();
        var middle = geo.boundingBox.getCenter(new THREE.Vector3());
        geo.translate(-middle.x, -middle.y, -middle.z);
        var piece = new THREE.Mesh(geo, mesh.material);
        piece.position.copy(mesh.localToWorld(middle));
        piece.quaternion.copy(mesh.getWorldQuaternion(new THREE.Quaternion()));
        group.add(piece);
        var out = new THREE.Vector3(side, 0, 0).applyQuaternion(piece.quaternion);
        pieces.push({ mesh: piece, vel: out.multiplyScalar(2.5), spin: side * 1.4, down: false });
        var before = shed.filter(function (s) { return s.mesh === mesh; })[0];
        if (!before) shed.push({ mesh: mesh, was: mesh.geometry });
        var rest = cut(mesh.geometry, kept);
        if (before) mesh.geometry.dispose();
        mesh.geometry = rest;
      });
    });
  }

  function mend() {
    shed.forEach(function (s) {
      s.mesh.geometry.dispose();
      s.mesh.geometry = s.was;
    });
    pieces.forEach(function (p) {
      p.mesh.geometry.dispose();
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
    });
    shed = [];
    pieces = [];
  }

  /* the wings fall and lie, as long as the wreck does */
  function fall(step) {
    pieces.forEach(function (p) {
      if (p.down) return;
      var at = p.mesh.position;
      p.vel.y -= G * step;
      at.addScaledVector(p.vel, step);
      p.mesh.rotateZ(p.spin * step);
      var ground = RC.car && RC.car.groundHeight ? RC.car.groundHeight(at.x, at.z) : 0;
      if (at.y > ground + 0.15) return;
      at.y = ground + 0.15;
      var turn = new THREE.Euler().setFromQuaternion(p.mesh.quaternion, 'YXZ');
      p.mesh.rotation.set(0, turn.y, 0, 'YXZ');
      p.down = true;
    });
  }

  function clear() {
    mend();
    for (var i = 0; i < pool.length; i++) {
      pool[i].active = false;
      pool[i].mesh.visible = false;
      pool[i].mesh.scale.setScalar(1);
    }
    live = 0;
  }

  return {
    burst: burst,
    shear: shear,
    mend: mend,
    update: update,
    clear: clear,
    active: function () { return live > 0; }
  };
})();
