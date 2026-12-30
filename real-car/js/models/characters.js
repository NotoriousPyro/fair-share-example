/* Real Car — character models (asset file, see plan.md addenda 2/3/5).
 *
 * RC.models.characters = { dad(), dadSeated(), pedestrian(variant),
 * kid(variant), addLimbHinges(), limbWeights() }
 *
 * Models: when js/assets/models.js is loaded (RC.assets.buildModel), the
 * factories build the packed Mint CC0 realistic-human models (see
 * ASSETS.md; packed by tools/pack-assets.py, decimated to ~2500 triangles
 * each, already scaled to meters and facing -Z). Without models.js they
 * fall back to the primitive box figures below, so the game runs
 * identically until the index.html loads the packed scripts.
 * pedestrian(variant) cycles the packed pedestrian variants; the clothing
 * palettes of js/data/pedestrianPalettes.js are NOT applied yet (they were
 * pinned for the primitive flat-color materials — applying them to the
 * packed colormap models needs a recolor map, a decision for the module
 * that puts pedestrians on the sidewalks).
 *
 * kid(variant, height?) cycles the packed child models (character-kid-a/b/c —
 * real CC0 children, 1.30/1.41/1.50 m by variant slot, see ASSETS.md) as
 * source figures. The intro requests teen heights so the yard friends read
 * as the driver's peers; without models.js it falls back to
 * nature.friend(variant) and applies the same requested height. With no
 * height argument, the original child-sized figure is returned.
 *
 * Axes: meters, +Y up, north = -Z; a figure faces -Z at rotation.y = 0
 * (toes, knees and face toward -Z). dad() stands with its origin at ground
 * center between the feet, about 1.8 m tall.
 *
 * dadSeated() is built for the cockpit interior (js/models/cockpit.js,
 * assembled in js/car.js buildInterior and the intro card 3 vignette): his
 * geometry is pre-offset inside the group so that placing the group at the
 * same x,z as the cockpit parts with rotation.y = 0 puts him IN the
 * passenger seat. The driver seat group pre-offsets its geometry to the
 * left side of the cabin (-0.28) and car.js shifts a seat clone +0.56 in x,
 * so the passenger seat lands at +0.28; PASSENGER_SEAT_X matches that. The
 * driver looks -Z, driver eye local (-0.28, 1.2, 0), floor y = 0. At that
 * offset his feet rest on the floor, his back leans on the seat back and
 * his head sits just under the roof. The group origin is therefore the
 * interior origin, not the figure's own ground center — consumers place
 * him exactly like a cockpit part.
 *
 * userData.size = {x, z, height}: the figure's extents along X, Z and Y in
 * meters, measured from the built geometry with Box3, so the seat pre-offset
 * of dadSeated does not distort them. No userData.doorSide: figures have no
 * entrance. Materials and geometries are created per call (no module-level
 * caches), so tint/dispose stays per instance; packed-model textures are
 * cached per recolor key inside js/assets/models.js. Content: no wound,
 * blood or gore geometry (mission-texts.md intro card 3, "No wound detail").
 *
 * Classic script, self-registers on window.RC, touches THREE only inside
 * function bodies (script order never matters).
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.characters = (function () {
  'use strict';

  var PASSENGER_SEAT_X = 0.28; /* passenger seat local x: driver seat pre-offset -0.28 + car.js clone shift +0.56 */
  var SEATED_X = PASSENGER_SEAT_X; /* figure center: centered on the passenger cushion */
  var SEATED_FLOOR_Y = 0.04;   /* cockpit floor pan top (cockpit.js frame) */
  var SEATED_BACK_Z = 0.40;    /* backrest front face at seat height; the figure's back rests here */
  var SEATED_SCALE = 0.77;     /* the packed seated model is baked at standing proportions (1.8 m feet-to-head, seat contact 0.63 m above the feet); scaled to a seated adult so the feet reach the floor pan, the seat contact meets the cushion top (y 0.52) and the head clears the roof (underside y 1.525) */

  function packedAvailable() {
    return !!(RC.assets && typeof RC.assets.buildModel === 'function');
  }

  function standard(color, roughness) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: roughness });
  }

  function box(parent, w, h, d, material, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function ball(parent, radius, material, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function tube(parent, radius, height, material, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 8), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /* Top half-sphere hair cap, same shape as nature.friend. */
  function cap(parent, radius, material, x, y, z, name) {
    var mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      material
    );
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /* Names the group, measures its real extents and enables shadows. */
  function finish(group, name) {
    group.name = name;
    group.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(group);
    group.userData.size = {
      x: bounds.max.x - bounds.min.x,
      z: bounds.max.z - bounds.min.z,
      height: bounds.max.y - bounds.min.y
    };
    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  }

  function palette() {
    /* Family palette: pants and shoes match nature.friend. */
    return {
      skin: standard(0xe8b98a, 0.9),
      hair: standard(0x4a3a2a, 0.95),
      shirt: standard(0x5b6b7a, 0.85),
      pants: standard(0x38465a, 0.9),
      shoes: standard(0x25282a, 0.9)
    };
  }

  /* Standing adult, about 1.8 m, origin at ground center, faces -Z. */
  function primitiveDad() {
    var g = new THREE.Group();
    var c = palette();

    [-1, 1].forEach(function (side) {
      box(g, 0.18, 0.12, 0.30, c.shoes, side * 0.12, 0.06, -0.06, 'shoe_' + side);
      box(g, 0.17, 0.83, 0.20, c.pants, side * 0.12, 0.535, 0, 'leg_' + side);
      var arm = box(g, 0.13, 0.62, 0.15, c.shirt, side * 0.30, 1.21, -0.02, 'arm_' + side);
      arm.rotation.z = side * 0.10;
    });
    box(g, 0.46, 0.57, 0.26, c.shirt, 0, 1.235, 0, 'torso');
    tube(g, 0.075, 0.10, c.skin, 0, 1.56, 0, 'neck');
    ball(g, 0.13, c.skin, 0, 1.65, 0, 'head');
    cap(g, 0.135, c.hair, 0, 1.67, 0, 'hair');

    return finish(g, 'dad');
  }

  /* Dad seated in the passenger seat. Built at x = 0 and pre-offset by
     PASSENGER_SEAT_X so the group drops onto the cockpit interior origin
     (see header). Faces -Z like the driver; feet on the floor y = 0. */
  function primitiveDadSeated() {
    var g = new THREE.Group();
    var figure = new THREE.Group();
    figure.position.x = PASSENGER_SEAT_X;
    g.add(figure);
    var c = palette();

    /* Hips on the seat cushion (top y = 0.52), torso leaning on the back. */
    box(figure, 0.36, 0.18, 0.30, c.pants, 0, 0.61, 0.16, 'pelvis');
    var torso = box(figure, 0.38, 0.52, 0.24, c.shirt, 0, 0.98, 0.30, 'torso');
    torso.rotation.x = 0.16; /* same lean as the seat back */

    /* Head resting slightly back; posture only, no wound detail. */
    var head = new THREE.Group();
    head.position.set(0, 1.32, 0.36);
    head.rotation.x = -0.12;
    figure.add(head);
    tube(head, 0.07, 0.12, c.skin, 0, -0.10, -0.02, 'neck');
    ball(head, 0.13, c.skin, 0, 0, 0, 'head');
    cap(head, 0.135, c.hair, 0, 0.02, 0, 'hair');

    [-1, 1].forEach(function (side) {
      var upper = box(figure, 0.10, 0.32, 0.14, c.shirt, side * 0.20, 1.06, 0.28, 'upperarm_' + side);
      upper.rotation.z = -side * 0.15; /* shoulders out, elbows tucked in */
      upper.rotation.x = 0.16;
      box(figure, 0.10, 0.12, 0.36, c.shirt, side * 0.19, 0.80, 0.08, 'forearm_' + side);
      box(figure, 0.09, 0.10, 0.12, c.skin, side * 0.19, 0.79, -0.14, 'hand_' + side);
      box(figure, 0.16, 0.16, 0.42, c.pants, side * 0.11, 0.62, -0.05, 'thigh_' + side);
      box(figure, 0.14, 0.46, 0.16, c.pants, side * 0.11, 0.37, -0.28, 'shin_' + side);
      box(figure, 0.15, 0.10, 0.26, c.shoes, side * 0.11, 0.05, -0.36, 'foot_' + side);
    });

    return finish(g, 'dad-seated');
  }

  /* ---- packed models (js/assets/models.js) ---- */

  /* Ground-centers the figure, measures userData.size and enables
   * shadows. The packed models already face -Z with their feet at y = 0. */
  function packedFigure(modelName, outName) {
    var model = RC.assets.buildModel(modelName);
    var group = new THREE.Group();
    group.name = outName;
    group.add(model);
    group.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(group);
    var center = bounds.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= bounds.min.y;
    group.updateMatrixWorld(true);
    bounds.setFromObject(group);
    var size = bounds.getSize(new THREE.Vector3());
    group.userData.size = { x: size.x, z: size.z, height: size.y };
    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  }

  /* Optional presentation height, measured after scaling so callers and
   * contact shadows get the real extents. The default leaves the source
   * figure untouched. */
  function scaleToHeight(group, height) {
    if (!group || !(height > 0)) return group;
    var bounds = new THREE.Box3().setFromObject(group);
    var current = bounds.getSize(new THREE.Vector3()).y;
    if (!(current > 0)) return group;
    group.scale.multiplyScalar(height / current);
    group.updateMatrixWorld(true);
    bounds.setFromObject(group);
    var size = bounds.getSize(new THREE.Vector3());
    group.userData.size = { x: size.x, z: size.z, height: size.y };
    return group;
  }

  /* Append knee and elbow hinges without changing existing bone indices.
   * Packed figures put the knees near one quarter of their height and
   * the elbows 0.19 heights below the shoulders; the small local offsets
   * center each hinge inside its limb. A carried folder follows the right
   * forearm with its world transform preserved. */
  function addLimbHinges(parts, minY, H, hipY, shoulderY) {
    var kneeY = minY + 0.25 * H, elbowY = shoulderY - 0.19 * H;
    function hinge(parent, name, side, y) {
      var bone = new THREE.Bone();
      bone.name = name;
      bone.position.set(side * 0.02, y, 0.05);
      parent.add(bone);
      return bone;
    }
    var kneeL = hinge(parts.legL, 'knee-l', -1, kneeY - hipY);
    var kneeR = hinge(parts.legR, 'knee-r', 1, kneeY - hipY);
    var elbowL = hinge(parts.armL, 'elbow-l', -1, elbowY - shoulderY);
    var elbowR = hinge(parts.armR, 'elbow-r', 1, elbowY - shoulderY);
    if (parts.folder) {
      parts.armR.updateWorldMatrix(true, true);
      elbowR.attach(parts.folder);
    }
    return {
      kneeL: kneeL, kneeR: kneeR, elbowL: elbowL, elbowR: elbowR,
      list: [kneeL, kneeR, elbowL, elbowR], kneeY: kneeY, elbowY: elbowY
    };
  }

  /* Keep the old four logical influences when the new hinges are at
   * rest: a child at rest has the same skin matrix as its parent. Split
   * a selected influence only to articulate its joint, and merge the
   * smallest logical group if four hardware slots would be exceeded. */
  function limbWeights(w, lower, child) {
    var order = [0, 1, 2, 3, 4];
    order.sort(function (a, b) { return w[b] - w[a]; });
    var sum = w[order[0]] + w[order[1]] + w[order[2]] + w[order[3]];
    if (!(sum > 0)) { order = [0, 1, 2, 3]; w[0] = 1; sum = 1; }
    var groups = [], entries = [];
    function flatten() {
      entries = [];
      groups.forEach(function (group) {
        group.entries.forEach(function (entry) {
          if (entry.weight > 0) entries.push(entry);
        });
      });
    }
    for (var k = 0; k < 4; k++) {
      var bone = order[k], weight = w[bone] / sum;
      var group = {
        bone: bone, weight: weight, lower: lower[bone] || 0,
        child: child[bone], entries: []
      };
      var down = weight * group.lower;
      if (group.child >= 0 && down > 0) {
        if (weight - down > 0) {
          group.entries.push({ index: bone, weight: weight - down });
        }
        group.entries.push({ index: group.child, weight: down });
      } else if (weight > 0) {
        group.entries.push({ index: bone, weight: weight });
      }
      groups.push(group);
    }
    flatten();
    while (entries.length > 4) {
      var pick = -1;
      for (var g = 0; g < groups.length; g++) {
        if (groups[g].entries.length > 1 &&
            (pick < 0 || groups[g].weight < groups[pick].weight)) pick = g;
      }
      if (pick < 0) break;
      var group = groups[pick];
      var useChild = group.child >= 0 && group.lower > 0.5;
      group.entries = [{
        index: useChild ? group.child : group.bone, weight: group.weight
      }];
      flatten();
    }
    var si = [], sw = [];
    for (var i = 0; i < 4; i++) {
      si.push(entries[i] ? entries[i].index : 0);
      sw.push(entries[i] ? entries[i].weight : 0);
    }
    return { si: si, sw: sw };
  }

  /* No 'character-dad' here: the story has Dad seated in the passenger
   * seat, so the standing model never walks around as a random pedestrian. */
  var PED_MODELS = ['character-ped-m', 'character-ped-f'];

  /* Packed child models, one per yard-kid variant slot (1.30, 1.41 and
   * 1.50 m — the same slots the primitive friend variants fill). */
  var KID_MODELS = ['character-kid-a', 'character-kid-b', 'character-kid-c'];

  function dad() {
    return packedAvailable() ? packedFigure('character-dad', 'dad') : primitiveDad();
  }

  function dadSeated() {
    if (!packedAvailable()) return primitiveDadSeated();
    var model = RC.assets.buildModel('character-dad-seated');
    var group = new THREE.Group();
    group.name = 'dad-seated';
    /* Scale first (the packed figure is baked at standing proportions),
     * then measure and pre-offset it into the passenger seat: feet on the
     * floor pan, back against the backrest, centered on the cushion
     * (cockpit shared origin convention, see header). */
    model.scale.setScalar(SEATED_SCALE);
    model.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(model);
    var center = bounds.getCenter(new THREE.Vector3());
    var size = bounds.getSize(new THREE.Vector3());
    model.position.set(
      SEATED_X - center.x,
      SEATED_FLOOR_Y - bounds.min.y,
      SEATED_BACK_Z - bounds.max.z
    );
    group.add(model);
    group.userData.size = { x: size.x, z: size.z, height: size.y };
    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  }

  function pedestrian(variant) {
    if (packedAvailable()) {
      var i = Math.abs(Math.floor(variant || 0)) % PED_MODELS.length;
      return packedFigure(PED_MODELS[i], 'pedestrian-' + i);
    }
    return primitiveDad();
  }

  function kid(variant, height) {
    var i = Math.abs(Math.floor(variant || 0)) % KID_MODELS.length;
    var group = null;
    if (packedAvailable()) {
      group = packedFigure(KID_MODELS[i], 'kid-' + i);
    } else if (RC.models.nature && typeof RC.models.nature.friend === 'function') {
      group = RC.models.nature.friend(variant);
    }
    if (height > 0 && packedAvailable()) teenShape(group, TEEN_SHAPE[i]);
    return scaleToHeight(group, height);
  }

  /* A child is not a small adult: the head is large and the legs short.
   * neck and hip as parts of the height, head = size of the head,
   * legs = length of the legs. */
  var TEEN_SHAPE = [
    { neck: 0.80, hip: 0.44, head: 0.74, legs: 1.14 },
    { neck: 0.79, hip: 0.42, head: 0.72, legs: 1.18 },
    { neck: 0.84, hip: 0.46, head: 0.86, legs: 1.06 }
  ];
  function teenShape(group, shape) {
    group.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(group), h = box.max.y - box.min.y;
    var neck = box.min.y + shape.neck * h, hip = box.min.y + shape.hip * h;
    var v = new THREE.Vector3(), back = new THREE.Matrix4();
    var cx = 0, cz = 0, n = 0;
    function each(fn) {
      group.traverse(function (o) {
        if (!o.isMesh || !o.geometry.attributes.position) return;
        var p = o.geometry.attributes.position;
        for (var k = 0; k < p.count; k++) fn(o, p, k, v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld));
      });
    }
    group.traverse(function (o) { if (o.isMesh) o.geometry = o.geometry.clone(); });
    each(function (o, p, k, w) {
      if (Math.abs(w.y - neck) < 0.03 * h) { cx += w.x; cz += w.z; n++; }
    });
    if (n) { cx /= n; cz /= n; }
    each(function (o, p, k, w) {
      if (w.y > neck) {
        /* blend over the neck so no step shows */
        var t = Math.min(1, (w.y - neck) / (0.04 * h));
        var s = 1 + (shape.head - 1) * t * t * (3 - 2 * t);
        w.x = cx + (w.x - cx) * s; w.z = cz + (w.z - cz) * s;
        w.y = neck + (w.y - neck) * shape.head;
      } else if (w.y < hip) w.y = hip - (hip - w.y) * shape.legs;
      w.applyMatrix4(back.copy(o.matrixWorld).invert());
      p.setXYZ(k, w.x, w.y, w.z);
    });
    group.traverse(function (o) {
      if (o.isMesh) { o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere(); }
    });
    var low = new THREE.Box3().setFromObject(group).min.y - box.min.y;
    group.children.forEach(function (c) { c.position.y -= low; });
  }

  return {
    dad: dad, dadSeated: dadSeated, pedestrian: pedestrian, kid: kid,
    addLimbHinges: addLimbHinges, limbWeights: limbWeights
  };
})();
