/* Real Car — character models (asset file, see plan.md addenda 2/3/5).
 *
 * RC.models.characters = { dad(), dadSeated(), pedestrian(variant),
 * kid(variant), driver(), officer(), skin(mesh, name) }
 *
 * Models: when js/assets/models.js is loaded (RC.assets.buildModel), the
 * factories build the packed Mint CC0 realistic-human models (see
 * ASSETS.md; packed by tools/pack-assets.py, decimated to ~2500 triangles
 * each, already scaled to meters and facing -Z). Without models.js they
 * fall back to the primitive box figures below, so the game runs
 * identically until the index.html loads the packed scripts.
 * pedestrian(variant) cycles the packed pedestrian variants; js/pedestrians.js
 * gives them their clothes. driver() is the player, officer() the police.
 * These four are prepared for close-ups (tools/prep-character.py): 9000 to
 * 13000 triangles, the whole face kept, eyes and lips painted sharp.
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
  /* The colormap holds many small patches side by side. In its smaller
   * versions they run into each other, and white specks show along the
   * seams of dark cloth a few metres away: so read a larger version. */
  function crispMap(shader) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
      THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, -2.0 )'));
  }

  function crisp(group) {
    group.traverse(function (object) {
      if (object.isMesh && object.material) object.material.onBeforeCompile = crispMap;
    });
    return group;
  }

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

  /* ---- walk rig ----
   * A packed figure is one mesh, so cutting it into limbs would tear it.
   * It is skinned instead: bones at the hips, knees, ankles, shoulders and elbows,
   * with weights that blend over a band around each joint. Where the arms
   * are is measured on the body itself: level slices through the mesh show
   * the gap between arm and trunk. All measures are cached per figure. */
  var SLICE = 0.02;
  var bodies = {};

  function smoothstep(a, b, x) {
    var t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  /* One side of the body: from the hand up to the armpit, where the arm
   * parts from the trunk (split) and the middle of the arm (x, z). */
  function measureArm(pos, ix, side, minY, H) {
    var levels = [], first = Math.round((minY + 0.28 * H) / SLICE);
    var last = Math.round((minY + 0.80 * H) / SLICE);
    for (var n = first; n <= last; n++) levels[n] = [];
    for (var t = 0; t < ix.length; t += 3) {
      var a = ix[t], b = ix[t + 1], c = ix[t + 2];
      var ya = pos.getY(a), yb = pos.getY(b), yc = pos.getY(c);
      var from = Math.max(first, Math.ceil(Math.min(ya, yb, yc) / SLICE));
      var to = Math.min(last, Math.floor(Math.max(ya, yb, yc) / SLICE));
      for (n = from; n <= to; n++) {
        var y = n * SLICE, cut = [];
        [[a, b], [b, c], [c, a]].forEach(function (e) {
          var y0 = pos.getY(e[0]), y1 = pos.getY(e[1]);
          if ((y0 - y) * (y1 - y) > 0 || y0 === y1) return;
          var k = (y - y0) / (y1 - y0);
          cut.push([(pos.getX(e[0]) + (pos.getX(e[1]) - pos.getX(e[0])) * k) * side,
            pos.getZ(e[0]) + (pos.getZ(e[1]) - pos.getZ(e[0])) * k]);
        });
        if (cut.length < 2) continue;
        var lo = Math.min(cut[0][0], cut[1][0]), hi = Math.max(cut[0][0], cut[1][0]);
        if (hi > 0.05) levels[n].push([lo, hi, (cut[0][1] + cut[1][1]) / 2]);
      }
    }
    var arm = [];
    for (n = first; n <= last; n++) {
      var spans = levels[n].sort(function (p, q) { return p[0] - q[0]; });
      var reach = -Infinity, start = 0, split = null;
      for (var i = 0; i < spans.length; i++) {
        if (i && spans[i][0] > reach + 0.002 && reach > 0.06) {
          split = (reach + spans[i][0]) / 2;
          start = i;
        }
        reach = Math.max(reach, spans[i][1]);
      }
      if (split === null || reach - spans[start][0] > 0.2) continue;
      var z = 0;
      for (i = start; i < spans.length; i++) z += spans[i][2] / (spans.length - start);
      arm.push({ y: n * SLICE, split: split, x: (spans[start][0] + reach) / 2, z: z });
    }
    return arm;
  }

  /* Marks the corners of an arm below the armpit by following the surface
   * down from there. False when it is grown together with the trunk. */
  function followArm(pos, ix, side, pitY, mark) {
    var root = [], same = {}, i;
    function top(a) {
      while (root[a] !== a) a = root[a] = root[root[a]];
      return a;
    }
    for (i = 0; i < pos.count; i++) {
      var key = pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4) + ',' + pos.getZ(i).toFixed(4);
      root[i] = same[key] === undefined ? (same[key] = i) : same[key];
    }
    for (var t = 0; t < ix.length; t += 3) {
      if (Math.max(pos.getY(ix[t]), pos.getY(ix[t + 1]), pos.getY(ix[t + 2])) > pitY) continue;
      root[top(ix[t + 1])] = top(ix[t]);
      root[top(ix[t + 2])] = top(ix[t]);
    }
    var outer = -1, inner = 1;
    for (i = 0; i < pos.count; i++) {
      if (pos.getY(i) < pitY && (outer < 0 || pos.getX(i) * side > pos.getX(outer) * side)) outer = i;
    }
    for (i = 0; i < pos.count; i++) {
      if (top(i) !== top(outer)) continue;
      mark[i] = 1;
      inner = Math.min(inner, pos.getX(i) * side);
    }
    return inner > 0.08;
  }

  function at(list, y, key) {
    if (y <= list[0].y) return list[0][key];
    for (var i = 1; i < list.length; i++) {
      if (y > list[i].y) continue;
      var a = list[i - 1], b = list[i];
      return a[key] + (b[key] - a[key]) * (y - a.y) / (b.y - a.y);
    }
    return list[list.length - 1][key];
  }

  function measure(geo) {
    geo.computeBoundingBox();
    var pos = geo.getAttribute('position'), ix = geo.getIndex().array;
    var minY = geo.boundingBox.min.y, H = geo.boundingBox.max.y - minY;
    var body = { minY: minY, H: H, hipY: minY + 0.47 * H, kneeY: minY + 0.25 * H,
      left: measureArm(pos, ix, -1, minY, H), right: measureArm(pos, ix, 1, minY, H) };
    if (body.left.length < 5 || body.right.length < 5) return null;
    body.onArm = new Uint8Array(pos.count);
    body.apart = [body.left, body.right].every(function (arm, i) {
      return followArm(pos, ix, i ? 1 : -1, arm[arm.length - 1].y - 0.01, body.onArm);
    });
    [body.left, body.right].forEach(function (arm) {
      var pit = arm[arm.length - 1];
      arm.shoulder = { x: pit.x, y: Math.max(pit.y + 0.05, minY + 0.80 * H), z: pit.z };
      arm.elbowY = arm.shoulder.y - 0.17 * H;
      arm.palmY = arm[0].y + 0.10;
    });
    body.feet = [measureFoot(pos, -1, minY, H), measureFoot(pos, 1, minY, H)];
    return body;
  }

  /* The ankle (x, y, z), and heel and ball of the sole seen from there. */
  function measureFoot(pos, side, minY, H) {
    var x = 0, z = 0, n = 0, toe = Infinity, heel = -Infinity;
    for (var i = 0; i < pos.count; i++) {
      var up = (pos.getY(i) - minY) / H;
      if (pos.getX(i) * side <= 0 || up > 0.075) continue;
      if (up > 0.045) { x += pos.getX(i); z += pos.getZ(i); n++; }
      if (up < 0.03) { toe = Math.min(toe, pos.getZ(i)); heel = Math.max(heel, pos.getZ(i)); }
    }
    x = n ? x / n : side * 0.1;
    z = n ? z / n : 0.03;
    if (!(heel > toe)) { toe = z - 0.16; heel = z + 0.06; }
    return { x: x, y: minY + 0.05 * H, z: z,
      sole: { height: 0.05 * H, heel: heel - z, ball: toe + 0.28 * (heel - toe) - z } };
  }

  /* How much of each corner the arm holds. */
  function armShares(pos, body) {
    var shares = new Float32Array(pos.count);
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), out = Math.abs(x);
      var arm = x < 0 ? body.left : body.right, pit = arm[arm.length - 1];
      var above = smoothstep(pit.y - 0.01, pit.y + 0.08, y);
      var edge = at(arm, y, 'split') + 0.012 * above, soft = 0.004 + 0.034 * above;
      var wArm = y < arm[0].y - 0.04 ? 0 : smoothstep(edge - soft, edge + soft, out);
      if (body.apart && y < pit.y - 0.01) wArm = body.onArm[i];
      shares[i] = wArm;
    }
    return shares;
  }

  /* Round the shoulder and under the arm neighbouring corners go wholly to
     the arm or wholly to the trunk, so a punching arm folded the uniform
     shirt into the flank. Even the shares out over the surface there,
     corners at the same place counting as one. */
  function easeShoulders(geo, body, shares, passes) {
    var pos = geo.getAttribute('position'), ix = geo.getIndex().array;
    var same = {}, weld = [], near = [], sum = [], n = [], value = [], i, t, k;
    for (i = 0; i < pos.count; i++) {
      var key = pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4) + ',' + pos.getZ(i).toFixed(4);
      if (same[key] === undefined) {
        same[key] = value.length;
        value.push(shares[i]);
        var arm = pos.getX(i) < 0 ? body.left : body.right, pit = arm[arm.length - 1];
        near.push(pos.getY(i) > pit.y - 0.14 && pos.getY(i) < arm.shoulder.y + 0.1 &&
          Math.abs(Math.abs(pos.getX(i)) - arm.shoulder.x) < 0.11);
      }
      weld.push(same[key]);
    }
    for (var pass = 0; pass < passes; pass++) {
      for (i = 0; i < value.length; i++) sum[i] = n[i] = 0;
      for (t = 0; t < ix.length; t += 3) {
        for (k = 0; k < 3; k++) {
          var a = weld[ix[t + k]], b = weld[ix[t + (k + 1) % 3]];
          sum[a] += value[b]; n[a]++;
          sum[b] += value[a]; n[b]++;
        }
      }
      for (i = 0; i < value.length; i++) if (near[i] && n[i]) value[i] = sum[i] / n[i];
    }
    for (i = 0; i < pos.count; i++) shares[i] = value[weld[i]];
  }

  /* The player's sleeves are cream on a red jacket: which corners are
     sleeve, read from the paint. Null while the paint is not there yet. */
  function sleeveCorners(pos, uv, material) {
    var image = material && material.map && material.map.image;
    if (!uv || !image || !image.width) return null;
    var canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    var context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    var paint = context.getImageData(0, 0, canvas.width, canvas.height).data;
    var sleeve = new Uint8Array(pos.count);
    for (var i = 0; i < pos.count; i++) {
      var u = uv.getX(i) - Math.floor(uv.getX(i)), v = uv.getY(i) - Math.floor(uv.getY(i));
      if (material.map.flipY) v = 1 - v;
      var k = 4 * (Math.floor(v * (canvas.height - 1)) * canvas.width + Math.floor(u * (canvas.width - 1)));
      if (!paint[k + 3]) return null;
      var r = paint[k], g = paint[k + 1], b = paint[k + 2];
      /* nearer the middle the same cream is shirt and pocket trim; 2 is
         cream on the jacket's side, which the sleeve used to hide */
      var x = Math.abs(pos.getX(i));
      var cream = r > 170 && g > 160 && b > 140 && r - b < 60;
      /* 2 also takes the shaded cream, anything that is not the red */
      sleeve[i] = cream && x > 0.2 ? 1 : x > 0.11 && g > 0.62 * r && r > 90 ? 2 : 0;
    }
    return sleeve;
  }

  /* A corner shared between upper arm and forearm is drawn in towards the
     elbow as that folds, to half its distance at a right angle and more: the
     sleeve flattens to a blade with ragged points. Push it out beforehand by
     what it will lose, front to back, the way the elbow turns. */
  function elbowFill(rest, body, held, side) {
    var arm = side ? body.right : body.left, ez = at(arm, arm.elbowY, 'z');
    var upper = 3 + side, fore = 7 + side, fill = new Float32Array(rest.count * 3);
    for (var i = 0; i < rest.count; i++) {
      var u = 0, f = 0;
      for (var k = 4 * i; k < 4 * i + 4; k++) {
        if (held.index[k] === upper) u += held.weight[k];
        if (held.index[k] === fore) f += held.weight[k];
      }
      if (u + f < 0.9) continue;
      var t = f / (u + f);
      /* cos 2.1, the fold on guard, is -0.5 */
      var left = Math.sqrt((1 - t) * (1 - t) + t * t - (1 - t) * t);
      fill[3 * i + 2] = (rest.getZ(i) - ez) * (Math.min(1.7, 1 / left) - 1);
    }
    return fill;
  }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  var AROUND = 20;      /* corners round a sleeve */

  /* The packed player's jacket and arms are one coarse surface: it cannot
     bend at the elbow or lift at the shoulder without folding through
     itself. So his sleeves are cut off it and made anew: a smooth tube down
     each arm, as thick as the one it replaces, rounded off inside the
     shoulder. The jacket stays on his trunk, the cuffs on his wrists. */
  function newSleeves(geo, body, sleeve) {
    var pos = geo.attributes.position, ix = geo.getIndex().array, i, k;
    var held = { index: Array.from(body.skinIndex), weight: Array.from(body.skinWeight) };
    var keep = [], pattern = -1, jacket = -1, red = [];
    function cuffY(arm) { return arm.palmY + WRIST + 0.035; }
    /* what stays on the arms is hand and cuff; the rest is jacket, which
       they let go of */
    var onArm = new Uint8Array(pos.count);
    for (i = 0; i < pos.count; i++) {
      var side = pos.getX(i) < 0 ? body.left : body.right, high = pos.getY(i);
      onArm[i] = high <= cuffY(side) && (body.onArm[i] ||
        (high > side[0].y - 0.04 && Math.abs(pos.getX(i)) > at(side, high, 'split'))) ? 1 : 0;
      if (onArm[i]) continue;
      for (k = 4 * i; k < 4 * i + 4; k++) {
        var b = held.index[k];
        if (b === 3 || b === 4 || b === 7 || b === 8) held.index[k] = 0;
      }
    }
    for (var t = 0; t < ix.length; t += 3) {
      var x = 0, y = 0, cream = 0, pale = 0, held3 = 0;
      for (k = 0; k < 3; k++) {
        x += pos.getX(ix[t + k]) / 3;
        y += pos.getY(ix[t + k]) / 3;
        cream += sleeve[ix[t + k]] === 1 ? 1 : 0;
        pale += sleeve[ix[t + k]] ? 1 : 0;
        held3 += onArm[ix[t + k]];
      }
      var arm = x < 0 ? body.left : body.right, pit = arm[arm.length - 1];
      /* the shoulder of the jacket stays; below the armpit the old sleeve
         goes, but not a triangle that reaches back to the trunk */
      var beyond = 0;
      for (k = 0; k < 3; k++) {
        if (Math.abs(pos.getX(ix[t + k])) > at(arm, pos.getY(ix[t + k]), 'split') + 0.008) beyond++;
      }
      var onSleeve = y > cuffY(arm) && y < pit.y && cream >= 2 && beyond >= 2;
      /* and nothing may join an arm to the jacket */
      if (!onSleeve && (held3 === 0 || held3 === 3)) {
        /* jacket with a corner in the old sleeve's cream: painted red */
        /* all of the jacket's sides and shoulders, whatever was painted
           there: no old sleeve cream is left hanging beside the new one */
        if (pale && !held3 && y > cuffY(arm) && y < arm.shoulder.y + 0.03 && Math.abs(x) > 0.1) red.push(keep.length);
        if (!held3 && y > cuffY(arm)) {
          /* trim the side of the jacket to a clean line */
          for (k = 0; k < 3; k++) {
            var v = ix[t + k], vy = pos.getY(v), vx = pos.getX(v);
            if (onArm[v] || vy <= cuffY(arm) || vy > arm.shoulder.y + 0.02) continue;
            var most = vy < pit.y ? at(arm, vy, 'split') - 0.022 : pit.x - 0.028;
            if (Math.abs(vx) > most) pos.setX(v, vx < 0 ? -most : most);
          }
        }
        keep.push(ix[t], ix[t + 1], ix[t + 2]);
      }
      if (!pale && jacket < 0 && Math.abs(x) > 0.1 && Math.abs(x) < 0.15 &&
          y < pit.y - 0.03 && y > pit.y - 0.15) jacket = ix[t];
      if (cream === 3 && pattern < 0 && y > cuffY(arm) + 0.05 && y < pit.y - 0.03) pattern = ix[t];
    }
    if (pattern < 0) return null;

    var added = [];                         /* x, y, z, normal, bone weights */
    var repainted = [];
    if (jacket >= 0) {
      red.forEach(function (at3) {
        for (var k = at3; k < at3 + 3; k++) {
          repainted.push(keep[k]);
          keep[k] = pos.count + repainted.length - 1;
        }
      });
    }
    [body.left, body.right].forEach(function (arm, s) {
      var dir = s ? 1 : -1, top = arm.shoulder.y - 0.045, end = cuffY(arm) - 0.02, rings = [];
      /* half the width and depth of the old sleeve at a height */
      function girth(y) {
        var x0 = 9, x1 = -9, z0 = 9, z1 = -9;
        for (var i = 0; i < pos.count; i++) {
          var x = pos.getX(i) * dir;
          if (Math.abs(pos.getY(i) - y) > 0.035 || x < at(arm, y, 'split') + 0.008) continue;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x);
          z0 = Math.min(z0, pos.getZ(i)); z1 = Math.max(z1, pos.getZ(i));
        }
        return { x: clamp((x1 - x0) / 2, 0.028, 0.055), z: clamp((z1 - z0) / 2, 0.028, 0.058) };
      }
      var full = girth(arm[arm.length - 1].y - 0.05), wrist = girth(end + 0.02);
      var pit = arm[arm.length - 1];
      var steps = Math.ceil((top - end) / 0.018);
      for (var n = 0; n <= steps; n++) {
        var y = top + (end - top) * n / steps;
        var down = smoothstep(arm.elbowY + 0.04, end, y);
        /* towards the shoulder it slopes in and slims under the jacket */
        var up = smoothstep(pit.y - 0.02, top, y);
        rings.push({ y: y, x: at(arm, y, 'x') - 0.048 * up, z: at(arm, y, 'z'),
          rx: (full.x + (wrist.x - full.x) * down) * (1 - 0.42 * up),
          rz: (full.z + (wrist.z - full.z) * down) * (1 - 0.25 * up) });
      }
      var head = rings[0];
      for (n = 1; n <= 5; n++) {
        var a = n / 5 * Math.PI / 2, c = Math.max(0.03, Math.cos(a));
        rings.unshift({ y: top + head.rx * 0.8 * Math.sin(a), x: head.x, z: head.z, rx: head.rx * c, rz: head.rz * c, lift: a });
        /* and on inward, into the jacket, which holds the end */
        rings[0].x = head.x - 0.08 * n / 5;
        rings[0].root = n / 5;
      }
      var first = pos.count + repainted.length + added.length;
      rings.forEach(function (r) {
        var fore = smoothstep(arm.elbowY + 0.08, arm.elbowY - 0.08, r.y);
        var root = r.root || 0;
        for (var j = 0; j < AROUND; j++) {
          var turn = j / AROUND * Math.PI * 2, cos = Math.cos(turn), sin = Math.sin(turn);
          var up = Math.sin(r.lift || 0), out = Math.cos(r.lift || 0);
          added.push({ p: [dir * (r.x + r.rx * cos), r.y, r.z + r.rz * sin],
            n: [dir * cos * out, up, sin * out], bones: [3 + s, 7 + s, 0],
            w: [(1 - fore) * (1 - root), fore * (1 - root), root] });
        }
      });
      for (n = 0; n + 1 < rings.length; n++) {
        for (var j = 0; j < AROUND; j++) {
          var p = first + n * AROUND + j, q = first + n * AROUND + (j + 1) % AROUND;
          if (s) keep.push(p, q, p + AROUND, q, q + AROUND, p + AROUND);
          else keep.push(p, p + AROUND, q, q, p + AROUND, q + AROUND);
        }
      }
    });

    function grown(name) {
      var from = geo.attributes[name], size = from.itemSize, old = from.count;
      var data = new from.array.constructor((old + repainted.length + added.length) * size);
      data.set(from.array.subarray(0, old * size));
      var full = name === 'normal' && from.normalized ? (from.array instanceof Int8Array ? 127 : 32767) : 1;
      var v, c, to = old * size;
      for (v = 0; v < repainted.length; v++) {
        var source = name === 'uv' ? jacket : repainted[v];
        for (c = 0; c < size; c++) data[to++] = from.array[source * size + c];
      }
      for (v = 0; v < added.length; v++) {
        for (c = 0; c < size; c++) {
          data[to++] = name === 'position' ? added[v].p[c] : name === 'normal' ? added[v].n[c] * full :
            from.array[pattern * size + c];
        }
      }
      return new THREE.BufferAttribute(data, size, from.normalized);
    }
    Object.keys(geo.attributes).forEach(function (name) { geo.setAttribute(name, grown(name)); });
    repainted.forEach(function (v) {
      for (var k = 4 * v; k < 4 * v + 4; k++) {
        held.index.push(held.index[k]);
        held.weight.push(held.weight[k]);
      }
    });
    added.forEach(function (v) {
      held.index.push(v.bones[0], v.bones[1], v.bones[2], 0);
      held.weight.push(v.w[0], v.w[1], v.w[2], 0);
    });
    geo.setIndex(keep);
    geo.boundingBox = geo.boundingSphere = null;
    return { index: new Uint16Array(held.index), weight: new Float32Array(held.weight) };
  }

  /* The skin of the figure: which bones hold each corner, and how much. */
  function weigh(geo, body, shares) {
    var pos = geo.getAttribute('position'), band = 0.05 * body.H, bend = body.bend || 0.06;
    var skinIndex = [], skinWeight = [], child = [-1, 5, 6, 7, 8];
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i);
      var arm = x < 0 ? body.left : body.right, wArm = shares[i];
      var wLeg = smoothstep(body.hipY + band, body.hipY - band, y) * (1 - wArm);
      var side = smoothstep(-0.04, 0.04, x);
      var knee = smoothstep(body.kneeY + band, body.kneeY - band, y);
      var elbow = smoothstep(arm.elbowY + bend, arm.elbowY - bend, y);
      var mapped = limbWeights([1 - wArm - wLeg, wLeg * (1 - side), wLeg * side,
        x < 0 ? wArm : 0, x >= 0 ? wArm : 0], [0, knee, knee, elbow, elbow], child);
      ankleWeights(mapped, smoothstep(body.feet[0].y + 0.02 * body.H, body.feet[0].y - 0.015 * body.H, y));
      for (var k = 0; k < 4; k++) {
        skinIndex.push(mapped.si[k]);
        skinWeight.push(mapped.sw[k]);
      }
    }
    body.skinIndex = new Uint16Array(skinIndex);
    body.skinWeight = new Float32Array(skinWeight);
  }

  /* What the shin holds goes over to the foot (bones 9 and 10) at the ankle. */
  function ankleWeights(mapped, foot) {
    if (!foot) return;
    for (var k = 0; k < 4; k++) {
      var w = mapped.sw[k], bone = mapped.si[k];
      if (!w || (bone !== 5 && bone !== 6)) continue;
      var free = foot < 1 ? mapped.sw.indexOf(0) : -1;
      if (free >= 0) {
        mapped.si[free] = bone + 4;
        mapped.sw[free] = w * foot;
        mapped.sw[k] = w * (1 - foot);
      } else if (foot > 0.5) mapped.si[k] = bone + 4;
    }
  }

  /* The jacket and sleeves share a strip of cloth down to the elbows.
     Bind the driver with this strip tucked into the armpit, but let it
     hang at its original length when the arm comes down. */
  function tuckSleeves(geo) {
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = Math.abs(pos.getX(i)), y = pos.getY(i), z = pos.getZ(i);
      if (y < 0.10 || y >= 0.48) continue;
      var tuck = smoothstep(0.065, 0.018, Math.abs(x - 0.20)) *
        smoothstep(0.10, 0.14, y) * smoothstep(0.145, 0.095, Math.abs(z - 0.02));
      pos.setY(i, y + (0.48 - y) * tuck * 0.96);
    }
  }

  var WRIST = 0.048;    /* m above the palm: the forearm is left as it is */
  var SCALE = 1.08;     /* of the closed hand on the figure */

  /* The outline of the forearm at the wrist, in the closed hand's own mm,
     one point for each side of the palm's rings: the hand starts on it, so
     the two meet in one even line. */
  function wristRing(geo, onArm, h, side) {
    var pos = geo.attributes.position, ix = geo.getIndex().array, y = h.y + WRIST, cut = [];
    for (var t = 0; t < ix.length; t += 3) {
      var a = ix[t], b = ix[t + 1], c = ix[t + 2];
      if (!onArm[a] || pos.getX(a) * side <= 0) continue;
      var hit = [];
      [[a, b], [b, c], [c, a]].forEach(function (e) {
        var y0 = pos.getY(e[0]), y1 = pos.getY(e[1]);
        if ((y0 - y) * (y1 - y) > 0 || y0 === y1) return;
        var k = (y - y0) / (y1 - y0);
        hit.push([(pos.getX(e[0]) + (pos.getX(e[1]) - pos.getX(e[0])) * k - h.x) * side * 1000 / SCALE,
          (pos.getZ(e[0]) + (pos.getZ(e[1]) - pos.getZ(e[0])) * k - h.z) * 1000 / SCALE]);
      });
      if (hit.length > 1) cut.push(hit);
    }
    if (cut.length < 3) return null;
    var cx = 0, cz = 0;
    cut.forEach(function (s) { cx += (s[0][0] + s[1][0]) / 2; cz += (s[0][1] + s[1][1]) / 2; });
    cx /= cut.length; cz /= cut.length;
    var ring = [], wide = [];
    for (var i = 0; i < 16; i++) {
      var angle = i * Math.PI / 8, dx = -Math.sin(angle), dz = Math.cos(angle), far = 0;
      cut.forEach(function (s) {
        var ex = s[1][0] - s[0][0], ez = s[1][1] - s[0][1], d = dx * ez - dz * ex;
        if (Math.abs(d) < 1e-9) return;
        var ox = s[0][0] - cx, oz = s[0][1] - cz;
        var out = (ox * ez - oz * ex) / d, along = (ox * dz - oz * dx) / d;
        if (along >= 0 && along <= 1 && out > far) far = out;
      });
      if (!far) return null;
      ring.push([cx + dx * far * 1.003, cz + dz * far * 1.003]);
      wide.push(far * SCALE / 1000);
    }
    /* where the forearm's middle is, from the palm, in the figure's m */
    ring.wide = wide;
    ring.middle = { x: cx * side * SCALE / 1000, z: cz * SCALE / 1000 };
    return ring;
  }

  /* One draw for a closed hand. Coordinates in mm from the palm, right
     hand hanging at rest. The thumb crosses the outside of the fingers.
     It is drawn as the figure's own skin is, with the patch of the colormap
     at uv, so that every person keeps his tone under every light. */
  function closedHand(figure, uv, ring) {
    var points = [], colors = [], uvs = [], triangles = [];

    /* Sweep a rounded, tapered section along each finger. Keep the folds
       darker than the backs of the knuckles in flat outdoor light. */
    function sweep(path, radii, across, shade) {
      var first = points.length / 3, sides = 16, FINE = 3;
      /* a curve through the points, so no joint shows as a corner */
      var curve = new THREE.CatmullRomCurve3(path), fine = [], wide = [];
      for (var f = 0, last = (path.length - 1) * FINE; f <= last; f++) {
        var n0 = Math.min(path.length - 2, Math.floor(f / FINE)), u = f / FINE - n0;
        var q = curve.getPoint(f / last);
        q.width = (path[n0].width || 1) * (1 - u) + (path[n0 + 1].width || 1) * u;
        fine.push(q);
        /* round the two ends off; elsewhere the radius just runs on */
        var a0 = radii[n0], a1 = radii[n0 + 1];
        wide.push(!a0 ? a1 * Math.sqrt(u * (2 - u)) : !a1 ? a0 * Math.sqrt(1 - u * u) : a0 + (a1 - a0) * u);
      }
      path = fine;
      radii = wide;
      path.forEach(function (p, j) {
        var a = path[j ? j - 1 : j], b = path[j + 1] || p;
        var tangent = new THREE.Vector3().subVectors(b, a).normalize();
        var normal = new THREE.Vector3().crossVectors(tangent, across).normalize();
        var span = new THREE.Vector3().crossVectors(normal, tangent);
        for (var i = 0; i < sides; i++) {
          var t = i * 2 * Math.PI / sides, c = Math.cos(t);
          var v = p.clone().addScaledVector(normal, radii[j] * Math.sin(t))
            .addScaledVector(span, radii[j] * (p.width || 1) * c);
          points.push(v.x / 1000, v.y / 1000, v.z / 1000);
          var k = shade * (1 - 0.25 * Math.pow(c, 6));
          colors.push(k, k, k);
          uvs.push(uv.x, uv.y);
          var n = first + j * sides + i, next = first + j * sides + (i + 1) % sides;
          if (j) triangles.push(n - sides, next - sides, n, n, next - sides, next);
        }
      });
    }
    function at(x, y, z, width) {
      var p = new THREE.Vector3(x, y, z);
      p.width = width;
      return p;
    }
    var across = at(0, 0, 1);
    var top = WRIST * 1000 / SCALE;
    sweep([at(0, top, 0), at(0, 34, 0, 1.08), at(1, 20, 0, 1.28),
      at(3, -8, 0, 1.4), at(4, -27, 1, 1.52), at(2, -34, 0)],
      [ring ? 25 : 0, 29, 33, 33, 28, 0], across, 1);
    /* the palm's first ring is the forearm's own, the next ones lead away */
    for (var r = 0; ring && r < 3; r++) {
      for (var n = 0; n < 16; n++) {
        var v = (r * 16 + n) * 3, keep = 1 - r / 3;
        points[v] += (ring[n][0] / 1000 - points[v]) * keep;
        points[v + 2] += (ring[n][1] / 1000 - points[v + 2]) * keep;
      }
    }
    for (var i = 0; i < 4; i++) {
      var z = (i - 1.5) * 18.5, y = [-35, -37, -35, -31][i], w = 1.22;
      /* side by side, broad enough to touch: a groove between, no gap */
      sweep([at(15, 5, z, w), at(17, -13, z, w), at(17, y + 7, z, w), at(12, y, z, w),
        at(0, y - 1, z, w), at(-12, y + 2, z, w), at(-18, y + 8, z, w),
        at(-18, y + 20, z, w), at(-15, y + 28, z, w), at(-10, y + 31, z, w)],
        [0, 11, 11.5, 11.5, 11, 11, 10.5, 9.5, 8, 0], across, 0.98);
    }
    sweep([at(-6, 32, -8), at(-16, 15, -23), at(-21, -3, -36),
      at(-31, -20, -30), at(-35, -25, -13), at(-34, -27, 2), at(-29, -25, 11)],
      [0, 17, 17, 15, 13, 11, 0], at(0, 1, 0), 1.05);
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(triangles);
    geo.computeVertexNormals();
    var material = figure.clone();
    material.onBeforeCompile = figure.onBeforeCompile;
    material.vertexColors = true;
    return new THREE.Mesh(geo, material);
  }

  /* The original skin supplies the wrist throughout. Fold the open hand
     into the replacement palm and restore it exactly when the pose ends.
     The pistol uses its own fingers and keeps its two original grip weights. */
  function handPoses(skinned, body, name, elbowL, elbowR) {
    var geo = skinned.geometry, pos = geo.attributes.position, hands = [], tips;
    var gripR = 0, gripL = 0, fistL = 0, fistR = 0;
    function init() {
      tips = [];
      [body.left, body.right].forEach(function (arm, j) {
        var side = j ? 1 : -1;
        hands.push({ x: side * at(arm, arm.palmY, 'x'), y: arm.palmY,
          z: at(arm, arm.palmY, 'z'), arm: arm, elbow: j ? elbowR : elbowL });
      });
      for (var i = 0; i < pos.count; i++) {
        if (!body.onArm[i]) continue;
        var x = pos.getX(i), y = pos.getY(i), h = hands[x > 0 ? 1 : 0];
        if (h.y - y > -0.055) tips.push({ i: i, x: x, y: y, z: pos.getZ(i), tip: h.y - y, hand: h });
      }
      hands.forEach(function (h, j) { h.ring = wristRing(geo, body.onArm, h, j ? 1 : -1); });
      /* the hand's own tone: from the corner nearest the middle of the palm */
      tips.forEach(function (p) {
        var h = p.hand, far = Math.hypot(p.x - h.x, p.tip, p.z - h.z);
        if (h.uv && far >= h.far) return;
        h.far = far;
        h.uv = new THREE.Vector2().fromBufferAttribute(geo.attributes.uv, p.i);
      });
    }
    function pose() {
      if (!tips) init();
      hands.forEach(function (h, j) {
        var k = j ? fistR : fistL, side = j ? 1 : -1;
        /* the player's at once: his materials are fitted for lamp light when he is made */
        if ((k || name === 'driver') && !h.mesh) {
          h.mesh = closedHand(skinned.material, h.uv, h.ring);
          h.mesh.name = j ? 'fist-r' : 'fist-l';
          h.mesh.position.set(h.x - side * h.arm.shoulder.x, h.y - h.arm.shoulder.y,
            h.z - h.arm.shoulder.z).sub(h.elbow.position);
          h.elbow.add(h.mesh);
        }
        if (h.mesh) {
          h.mesh.visible = k > 0;
          var size = k * SCALE;
          h.mesh.scale.set(side * size, size, size);
        }
      });
      tips.forEach(function (p) {
        var h = p.hand, k = p.x > 0 ? fistR : fistL;
        var fold = 0, x = p.x, y = p.y, z = p.z;
        if (p.x > 0) fold += gripR * smoothstep(-0.055, 0.005, p.tip);
        /* all below the wrist goes just inside the closed hand's mouth */
        if (k && h.ring && p.tip > -WRIST) {
          var mx = h.x + h.ring.middle.x, mz = h.z + h.ring.middle.z, dx = p.x - mx, dz = p.z - mz;
          var turn = Math.atan2(-dx * (p.x > 0 ? 1 : -1), dz) * 8 / Math.PI;
          var n = Math.floor(turn + 16) % 16, u = turn + 16 - Math.floor(turn + 16);
          var out = 0.995 * (h.ring.wide[n] * (1 - u) + h.ring.wide[(n + 1) % 16] * u) / (Math.hypot(dx, dz) || 1);
          x += (mx + dx * out - x) * k;
          y += (h.y + WRIST - 0.007 - y) * k;
          z += (mz + dz * out - z) * k;
        }
        var curl = p.x < 0 && !fistL ? Math.max(0, p.tip) * gripL : 0;
        pos.setXYZ(p.i, x + (h.x - x) * fold + curl * 0.28,
          y + (h.y - y) * fold + curl * 0.4, z + (h.z - z) * fold);
      });
      pos.needsUpdate = true;
    }
    if (name === 'driver') pose();
    return {
      fists: function (left, right) {
        if (gripR || gripL || (left === fistL && right === fistR)) return;
        fistL = left;
        fistR = right;
        pose();
      },
      grip: function (right, left) {
        if (right === gripR && left === gripL) return;
        gripR = right;
        gripL = left;
        fistR = 0;
        // Crew walkers cup the grip with the curled support hand.
        fistL = name === 'driver' ? 0 : left;
        pose();
      }
    };
  }

  /* Solve in spine space. The elbow hangs below and slightly outside
     the shoulder-to-palm line. Leave a little bend even at full reach. */
  function reachGrip(arm, elbow, palm, target, side, weight) {
    var upper = elbow.position, lower = palm.clone().sub(upper);
    var axis = target.clone().sub(arm.position);
    var a = upper.length(), b = lower.length();
    var d = Math.min(a + b - 0.015, Math.max(axis.length(), Math.abs(a - b) + 0.08));
    axis.normalize();
    var along = (a * a + d * d - b * b) / (2 * d);
    var bend = new THREE.Vector3(side * 0.36, -1, 0);
    bend.addScaledVector(axis, -bend.dot(axis)).normalize();
    var joint = bend.multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along)))
      .addScaledVector(axis, along);
    var fore = axis.multiplyScalar(d).sub(joint);
    var shoulder = new THREE.Quaternion().setFromUnitVectors(upper.clone().normalize(), joint.normalize());
    var forearm = new THREE.Quaternion().setFromUnitVectors(lower.normalize(), fore.normalize());
    arm.quaternion.slerp(shoulder, weight);
    elbow.quaternion.slerp(shoulder.invert().multiply(forearm), weight);
  }

  /* Skins a copy of a figure's mesh. Returns null for a body without free
   * arms, else { pivot, skinned, size, rig }: pivot takes the place of the
   * mesh, and rig holds the bones and palmR, the middle of the right palm
   * as seen from the right shoulder. */
  function skin(src, name) {
    var geo = src.geometry.clone();
    var key = name + ':' + geo.getAttribute('position').count;
    var body = bodies[key];
    if (!body) {
      body = measure(geo);
      if (!body) return null;
      if (name === 'driver') tuckSleeves(geo);
      var shares = armShares(geo.getAttribute('position'), body);
      if (name === 'pedestrian-officer') easeShoulders(geo, body, shares, 12);
      var sleeve = null;
      if (name === 'driver') {
        /* his jacket turns the elbow over a longer stretch than a shirt, or
           the cloth creases to a ragged point */
        body.bend = 0.12;
        /* which corners are sleeve, read from his paint */
        body.sleeve = sleeve = sleeveCorners(src.geometry.getAttribute('position'), geo.getAttribute('uv'),
          Array.isArray(src.material) ? src.material[0] : src.material);
        easeShoulders(geo, body, shares, 60);
      }
      weigh(geo, body, shares);
      /* measure him again next time if his paint was still loading */
      if (name !== 'driver' || sleeve) bodies[key] = body;
    } else if (name === 'driver') tuckSleeves(geo);
    var held = { index: body.skinIndex, weight: body.skinWeight };
    if (name === 'driver') {
      var rest = src.geometry.attributes.position, tucked = geo.attributes.position;
      var lifts = [new Float32Array(rest.count * 3), new Float32Array(rest.count * 3)];
      for (var i = 0; i < rest.count; i++) {
        lifts[rest.getX(i) < 0 ? 0 : 1][3 * i + 1] = tucked.getY(i) - rest.getY(i);
        tucked.setY(i, rest.getY(i));
      }
      var made = body.sleeve && newSleeves(geo, body, body.sleeve);
      if (made) {
        /* the armholes show the jacket's inside */
        (Array.isArray(src.material) ? src.material[0] : src.material).side = THREE.DoubleSide;
        held = made;
        /* with the arms off the jacket there is nothing to tuck away */
        lifts = lifts.map(function () { return new Float32Array(geo.attributes.position.count * 3); });
      }
      geo.morphTargetsRelative = true;
      /* and two that hold each elbow round as it folds */
      lifts.push(elbowFill(geo.attributes.position, body, held, 0), elbowFill(geo.attributes.position, body, held, 1));
      geo.morphAttributes.position = lifts.map(function (lift) {
        return new THREE.BufferAttribute(lift, 3);
      });
    }
    function bone(boneName, x, y, z, parent) {
      var b = new THREE.Bone();
      b.name = boneName;
      b.position.set(x, y, z);
      if (parent) parent.add(b);
      return b;
    }
    var spine = bone('spine', 0, body.hipY, 0);
    var legL = bone('leg-l', -0.09, body.hipY, 0), legR = bone('leg-r', 0.09, body.hipY, 0);
    function armBone(boneName, arm, side) {
      return bone(boneName, side * arm.shoulder.x, arm.shoulder.y - body.hipY, arm.shoulder.z, spine);
    }
    function elbow(boneName, arm, side, parent) {
      return bone(boneName, side * (at(arm, arm.elbowY, 'x') - arm.shoulder.x),
        arm.elbowY - arm.shoulder.y, at(arm, arm.elbowY, 'z') - arm.shoulder.z, parent);
    }
    var armL = armBone('arm-l', body.left, -1), armR = armBone('arm-r', body.right, 1);
    var kneeL = bone('knee-l', -0.02, body.kneeY - body.hipY, 0.03, legL);
    var kneeR = bone('knee-r', 0.02, body.kneeY - body.hipY, 0.03, legR);
    function footBone(boneName, foot, leg, knee) {
      var b = bone(boneName, foot.x - leg.position.x - knee.position.x, foot.y - body.kneeY,
        foot.z - knee.position.z, knee);
      b.userData.sole = foot.sole;
      return b;
    }
    var footL = footBone('foot-l', body.feet[0], legL, kneeL), footR = footBone('foot-r', body.feet[1], legR, kneeR);
    var elbowL = elbow('elbow-l', body.left, -1, armL), elbowR = elbow('elbow-r', body.right, 1, armR);
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(held.index, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(held.weight, 4));
    var skinned = new THREE.SkinnedMesh(geo, Array.isArray(src.material) ? src.material[0] : src.material);
    if (name === 'driver') {
      /* The shoulder's local down axis follows the upper arm. Measure
         its lift independently of torso lean, elbow bend and wrist pose. */
      function liftOf(arm) {
        var q = arm.quaternion;
        return smoothstep(0.03, 0.26, 2 * (q.x * q.x + q.z * q.z));
      }
      function foldOf(elbow) {
        var angle = 2 * Math.acos(Math.min(1, Math.abs(elbow.quaternion.w)));
        return smoothstep(0.6, 2.1, angle);
      }
      skinned.onBeforeRender = function () {
        skinned.morphTargetInfluences[2] = foldOf(elbowL);
        skinned.morphTargetInfluences[3] = foldOf(elbowR);
        skinned.morphTargetInfluences[0] = liftOf(armL);
        skinned.morphTargetInfluences[1] = liftOf(armR);
      };
    }
    var pivot = new THREE.Group();
    pivot.add(spine, legL, legR, skinned);
    pivot.updateMatrixWorld(true);
    skinned.bind(new THREE.Skeleton([spine, legL, legR, armL, armR, kneeL, kneeR, elbowL, elbowR, footL, footR]));
    var hands = handPoses(skinned, body, name, elbowL, elbowR);
    var right = body.right, box = geo.boundingBox || (geo.computeBoundingBox(), geo.boundingBox);
    return {
      pivot: pivot, skinned: skinned, minY: body.minY,
      size: { x: box.max.x - box.min.x, z: box.max.z - box.min.z, height: body.H },
      rig: { spine: spine, legL: legL, legR: legR, armL: armL, armR: armR,
        kneeL: kneeL, kneeR: kneeR, elbowL: elbowL, elbowR: elbowR, footL: footL, footR: footR, body: skinned,
        grip: hands.grip, fists: hands.fists,
        apart: body.apart, palmR: new THREE.Vector3(at(right, right.palmY, 'x') - right.shoulder.x,
          right.palmY - right.shoulder.y, at(right, right.palmY, 'z') - right.shoulder.z) }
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
      return crisp(packedFigure(PED_MODELS[i], 'pedestrian-' + i));
    }
    return primitiveDad();
  }

  /* The driver: a teenager in a college jacket. Null without the packed
   * models, and so is the officer in uniform. */
  function driver() {
    return packedAvailable() ? crisp(packedFigure('character-driver', 'driver')) : null;
  }

  function officer() {
    return packedAvailable() ? crisp(packedFigure('character-officer', 'pedestrian-officer')) : null;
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
    driver: driver, officer: officer, skin: skin, reachGrip: reachGrip, crispMap: crispMap
  };
})();
