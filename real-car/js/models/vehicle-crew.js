/* Real Car — js/models/vehicle-crew.js: the people on the seats of traffic
 * and service vehicles: the street's own characters, dressed for the job and
 * posed sitting.
 *
 * RC.models.vehicleCrew = {
 *   seat(role, variant, driving)  a place, origin on its cushion, facing -Z;
 *                          role 'firefighter', 'officer', 'paramedic',
 *                          'courier' or 'civilian'
 *   show(seat, on)         who is on it is made the first time he shows
 *   figure(seat)           a rigged copy of him, sitting: { figure, rig },
 *                          figure at the seat's origin. Null without assets
 *   release(seat)          takes him out for good: figure(seat) placed in the
 *                          world where he sat, and the seat stays empty
 *   vacate(seat)           gone for good, with nobody to put anywhere
 * }
 * Seats of one role and variant share one posed mesh, which is not drawn
 * from further than FAR metres. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.vehicleCrew = (function () {
  'use strict';

  var FAR = 60;
  var LOOKS = {
    paramedic: { coat: 0xd9e021, trousers: 0x1d2a44 },
    courier: { coat: 0x4a6072, trousers: 0x252a33 }
  };
  var posed = {};

  function dress(figure, role, variant) {
    var look = role === 'firefighter' ? RC.models.firefighter.LOOK : LOOKS[role];
    var palettes = RC.data && RC.data.pedestrianPalettes;
    if (role === 'civilian' && palettes && palettes.length) look = palettes[variant % palettes.length];
    if (look) RC.pedestrians.dress(figure, look);
  }

  /* somebody rigged and sitting at the origin, or null */
  function person(role, variant, driving) {
    var characters = RC.models.characters;
    var figure = characters && (role === 'officer' ? characters.officer() : characters.pedestrian(variant));
    if (!figure) return null;
    var src = null;
    figure.traverse(function (o) { if (o.isMesh && !src) src = o; });
    if (!src || !src.geometry.getIndex()) return null;
    var made = characters.skin(src, figure.name);
    if (!made) return null;
    made.skinned.name = 'cabin-crew';
    made.pivot.position.copy(src.position);
    made.pivot.quaternion.copy(src.quaternion);
    made.pivot.scale.copy(src.scale);
    src.parent.add(made.pivot);
    src.parent.remove(src);
    src.geometry.dispose();
    dress(figure, role, variant);
    if (role === 'firefighter') RC.models.firefighter.wear(figure, made);
    figure.rotation.order = 'YXZ';
    RC.models.driveByArm.sit(figure, made.rig, new THREE.Object3D(), new THREE.Vector3(), driving ? 0 : null);
    return { figure: figure, rig: made.rig };
  }

  /* the sitting figure as plain meshes: no bones to move, cheap to draw */
  function bake(figure) {
    var out = new THREE.Group(), v = new THREE.Vector3(), meshes = [];
    figure.updateMatrixWorld(true);
    figure.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    meshes.forEach(function (o) {
      var geometry = o.geometry.clone();
      var from = o.geometry.getAttribute('position'), to = geometry.getAttribute('position');
      if (o.isSkinnedMesh) {
        o.skeleton.update();
        for (var i = 0; i < from.count; i++) {
          o.applyBoneTransform(i, v.fromBufferAttribute(from, i));
          to.setXYZ(i, v.x, v.y, v.z);
        }
        geometry.deleteAttribute('skinIndex');
        geometry.deleteAttribute('skinWeight');
        geometry.morphAttributes = {};
        geometry.computeVertexNormals();
      }
      geometry.applyMatrix4(o.matrixWorld);
      var mesh = new THREE.Mesh(geometry, o.material);
      mesh.name = 'cabin-crew';      /* a parked car leaves these out */
      mesh.receiveShadow = true;
      out.add(mesh);
    });
    return out;
  }

  function seat(role, variant, driving) {
    var place = new THREE.Group();
    place.name = 'cabin-seat';
    place.visible = false;
    place.userData = { role: role, variant: variant, driving: !!driving, gone: false };
    return place;
  }

  function fill(place) {
    var who = place.userData;
    if (place.children.length) return;
    var key = [who.role, who.variant, who.driving].join();
    if (!posed[key]) {
      var made = person(who.role, who.variant, who.driving);
      if (!made) return;
      posed[key] = bake(made.figure);
    }
    var lod = new THREE.LOD();
    lod.addLevel(posed[key].clone(), 0);     /* shares geometry and material */
    lod.addLevel(new THREE.Object3D(), FAR);
    place.add(lod);
  }

  function show(place, on) {
    on = on && !place.userData.gone;
    if (on) fill(place);
    place.visible = on;
  }

  function vacate(place) {
    place.userData.gone = true;
    place.visible = false;
  }

  function figure(place) {
    var who = place.userData;
    return person(who.role, who.variant, who.driving);
  }

  function release(place) {
    if (place.userData.gone || !place.visible) return null;
    var out = figure(place);
    if (out) {
      place.updateWorldMatrix(true, false);
      var at = out.figure.position.clone().applyMatrix4(place.matrixWorld);
      out.figure.quaternion.premultiply(place.getWorldQuaternion(new THREE.Quaternion()));
      out.figure.position.copy(at);
    }
    vacate(place);
    return out;
  }

  return { seat: seat, show: show, figure: figure, release: release, vacate: vacate };
})();
