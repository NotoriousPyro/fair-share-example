/* Real Car — js/models/collapse-interiors.js: the furnished ground floor of a
 * home as it stands in a ruin, a copy less what has come down. The copy in
 * view stays, bent and holed as it is, while a newer one is made a mesh at a
 * time; the new one then takes its place in one step. js/building-damage.js
 * says which building, what is down and how long there is.
 *
 * RC.models.collapseInteriors.create(damage) -> { request, step, follow, release }
 * damage  what building-damage.js lends:
 *   carve(geo, matrix, boxes)  generator: { keep, took } or null
 *   bent(f, geo, matrix)       generator: the copy that hangs as the walls do
 *   hang(f, mesh, geo, bent)   shows it so
 *   drop(f, mesh)              lets that copy go
 *   publish(body, work)        works on the building in its true shape
 * request(f, boxes)  begins a copy of f.inside without what the boxes (in the
 *                    rooms' frame) hold; one not yet shown is given up
 * step(f, until)     one step at least of it, until performance.now() passes
 *                    `until`; f.cutting until it is shown, as f.real
 * follow(f, part)    swings the shown copy of a door or a piece along with it
 * release(f)         repair: nothing shown or pending is left */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.collapseInteriors = (function () {
  'use strict';

  function create(damage) {
    function scrap(group) {
      if (group.parent) group.parent.remove(group);
      group.children.forEach(function (m) { m.geometry.dispose(); });
    }

    function cancel(f) {
      var c = f.cutting;
      if (!c) return;
      if (c.job) c.job.return();
      scrap(c.group);
      f.cutting = null;
    }

    function request(f, boxes) {
      cancel(f);
      var group = new THREE.Group(), list = [];
      group.name = 'exposed-inside';
      group.position.copy(f.body.position);
      group.rotation.copy(f.body.rotation);
      f.inside.updateMatrixWorld(true);
      /* The ground floor and each upper group are children of the inside. */
      f.inside.children.forEach(function (floor) {
        var culled = (floor.fittings || []).map(function (e) { return e.item; });
        var valuables = (floor.userData.valuables || []).map(function (v) { return v.object; });
        floor.traverse(function (o) {
          if (!o.isMesh) return;
          /* a floor not ready yet, or a thing he has taken, stays out; what
             homes.js only hides from this viewpoint is still in the house */
          for (var p = o; p && p !== f.inside; p = p.parent) {
            if (!p.visible && (culled.indexOf(p) < 0 || valuables.indexOf(p) >= 0)) return;
          }
          list.push(o);
        });
      });
      f.cutting = { group: group, list: list, at: 0, boxes: boxes, made: [],
        back: new THREE.Matrix4().copy(f.inside.matrixWorld).invert() };
    }

    /* one mesh of the rooms, as built and not as bent, cut and hung */
    function* roomMesh(f, o, back, boxes) {
      var rec = f.kept.get(o), geo = rec ? rec.base : o.geometry;
      var cut = yield* damage.carve(geo, new THREE.Matrix4().multiplyMatrices(back, o.matrixWorld), boxes);
      if (cut) cut.took.dispose();
      var mesh = new THREE.Mesh(cut ? cut.keep : geo.clone(), o.material);
      mesh.userData.source = o;
      mesh.matrixAutoUpdate = false;
      mesh.matrix.multiplyMatrices(back, o.matrixWorld);
      var toBody = new THREE.Matrix4().copy(f.body.matrixWorld).invert().multiply(o.matrixWorld);
      return { mesh: mesh, bent: yield* damage.bent(f, mesh.geometry, toBody) };
    }

    function publish(f, c) {
      f.cutting = null;
      damage.publish(f.body, function () {
        discard(f);
        f.real = c.group;
        c.made.forEach(function (m) { damage.hang(f, m.mesh, m.mesh.geometry, m.bent); });
        f.body.parent.add(f.real);
        f.real.updateMatrixWorld(true);
        /* the live rooms step aside in this same frame, whichever of the two
           updates ran first, so no frame draws both or neither */
        if (f.inside) f.inside.visible = false;
      });
    }

    function step(f, until) {
      var c = f.cutting;
      while (c.at < c.list.length) {
        if (!c.job) c.job = roomMesh(f, c.list[c.at], c.back, c.boxes);
        var next = c.job.next();
        if (next.done) {
          c.job = null;
          c.at++;
          c.made.push(next.value);
          c.group.add(next.value.mesh);
        }
        if (performance.now() >= until) return;
      }
      publish(f, c);
    }

    function follow(f, part) {
      if (!f.real || !f.inside) return;
      var back = new THREE.Matrix4().copy(f.inside.matrixWorld).invert();
      f.real.children.forEach(function (mesh) {
        for (var o = mesh.userData.source; o; o = o.parent) {
          if (o !== part) continue;
          mesh.matrix.multiplyMatrices(back, mesh.userData.source.matrixWorld);
          mesh.matrixWorldNeedsUpdate = true;
          return;
        }
      });
    }

    function discard(f) {
      if (!f.real) return;
      f.real.traverse(function (o) { damage.drop(f, o); });
      scrap(f.real);
      f.real = null;
    }

    function release(f) {
      cancel(f);
      discard(f);
    }

    return { request: request, step: step, follow: follow, release: release };
  }

  return { create: create };
})();
