/* Real Car — js/world/indoor-visibility.js: from inside a building, with no
 * window, door or hole of it in view, the town is not drawn.
 *
 * RC.indoorVisibility = { render(renderer, scene, camera) }
 * render  draw the frame; what is left out is back right after, so the game,
 *         its rays and its sounds never miss it.
 *
 * Buildings that can tell are asked by shelter(eye): RC.farm,
 * RC.hospitalFloors, RC.hospital (reception), RC.models.bank, RC.armyBunker
 * and RC.homes. It gives null, or { building, keep: [objects of it],
 * openings: [THREE.Box3 in the world], shade }. shade: what stands within
 * so many metres of it is drawn too, for the shadows it throws in. A damaged building is drawn with
 * everything round it. */
window.RC = window.RC || {};
RC.indoorVisibility = (function () {
  'use strict';

  var FLAT = 0.3;   /* m above a building's foot */
  var BENT = 0.5;   /* m, how far a dented wall may have carried a hole's edge */
  var lit = new WeakMap();       /* object -> has a light in it */
  var boxes = new WeakMap();     /* object -> where it is */

  function shelterAt(eye) {
    var spot = RC.farm && RC.farm.shelter(eye) ||
      RC.hospitalFloors && RC.hospitalFloors.shelter(eye) ||
      RC.hospital && RC.hospital.shelter(eye) ||
      RC.models && RC.models.bank && RC.models.bank.shelter(eye) ||
      RC.armyBunker && RC.armyBunker.shelter(eye) ||
      RC.homes && RC.homes.shelter(eye);
    if (!spot) return null;
    var building = spot.building;
    if (!(RC.buildingDamage && RC.buildingDamage.harmed(building) ||
        RC.vehicleBreach && RC.vehicleBreach.breached(building))) return spot;
    /* damaged: every hole is one more opening, asked anew each frame */
    var holes = RC.buildingDamage && RC.buildingDamage.sightHoles(building);
    if (!holes) return null;
    building.updateWorldMatrix(true, false);
    return { building: building, keep: spot.keep, shade: spot.shade,
      openings: spot.openings.concat(holes.map(function (h) {
        return new THREE.Box3(new THREE.Vector3(h[0], h[2], h[4]), new THREE.Vector3(h[1], h[3], h[5]))
          .applyMatrix4(building.matrixWorld).expandByScalar(BENT);
      })) };
  }

  function seen(openings, camera) {
    camera.updateMatrixWorld();
    var frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return openings.some(function (box) { return frustum.intersectsBox(box); });
  }

  /* A light that goes dark would have every shader built again. */
  function hasLight(object) {
    var known = lit.get(object);
    if (known === undefined) {
      known = !!object.isLight || object.children.some(hasLight);
      lit.set(object, known);
    }
    return known;
  }

  function hide(object, hidden) {
    if (!object.visible || object.isLight) return;
    if (hasLight(object)) {
      if (object.isMesh) return;
      object.children.forEach(function (child) { hide(child, hidden); });
      return;
    }
    object.visible = false;
    hidden.push(object);
  }

  /* The town is static, so each thing is measured once. */
  function boxOf(object) {
    var box = boxes.get(object);
    if (!box) boxes.set(object, box = new THREE.Box3().setFromObject(object));
    return box;
  }

  /* Lawn, drive and yard under the building are cheap, and show in the
     crack at the foot of a wall; a neighbour close by shades the floor. */
  function stays(object, footprint, around) {
    var box = boxOf(object);
    return box.max.y < footprint.min.y + FLAT && box.intersectsBox(footprint) ||
      !!around && box.intersectsBox(around);
  }

  /* the static town, and the vehicles that stand outside */
  function outdoors(scene, spot, camera) {
    var hidden = [], at = new THREE.Vector3();
    var footprint = new THREE.Box3().setFromObject(spot.building);
    var around = spot.shade && footprint.clone().expandByScalar(spot.shade);
    scene.children.forEach(function (object) {
      if (object.name === 'world') {
        object.children.forEach(function (child) {
          if (child !== spot.building && spot.keep.indexOf(child) < 0 && !stays(child, footprint, around)) hide(child, hidden);
        });
      } else if (/-batch$/.test(object.name) ||
          object.userData.size && !footprint.containsPoint(object.getWorldPosition(at).setY(camera.position.y))) {
        hide(object, hidden);
      }
    });
    return hidden;
  }

  function render(renderer, scene, camera) {
    var spot = shelterAt(camera.position);
    var hidden = spot && !seen(spot.openings, camera) ? outdoors(scene, spot, camera) : [];
    renderer.render(scene, camera);
    hidden.forEach(function (object) { object.visible = true; });
  }

  return { render: render };
})();
