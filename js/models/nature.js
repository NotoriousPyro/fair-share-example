/* Real Car natural props.
 * Axes: meters, +Y up, north = -Z. Every origin is at ground center.
 * userData.size = {x, z, height}: extents along X, Z and Y in meters.
 * Fence and treeline length runs along Z at rotation.y = 0; rotate for X.
 * userData.doorSide is the local entrance side; rotate the group to meet
 * the driveway. Barn and silo use '-z'; symmetric props omit it.
 * Materials and geometries are per call, so tint/dispose stays per instance.
 * userData.overhang records geometry beyond the nominal footprint. Barn roof
 * adds 0.5 m on each X/Z side. Treeline size.x includes crowns and jitter;
 * its length is between end posts, with up to 2.1 m more at each Z end.
 * Variants normalize as abs(floor(Number(v))) % 3 and are echoed in userData.
 * fence(0) and treeline(0) select defaults 8 and 20, not empty geometry.
 * yardBall uses a canvas texture when document exists, else plain white.
 */
(function () {
  window.RC = window.RC || {};
  window.RC.models = window.RC.models || {};
  window.RC.models.nature = window.RC.models.nature || {};

  function standard(parameters) {
    return new THREE.MeshStandardMaterial(parameters);
  }

  function box(parent, width, height, depth, material, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function cylinder(parent, top, bottom, height, material, x, y, z, segments, name) {
    var mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(top, bottom, height, segments || 12),
      material
    );
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function blob(parent, radius, material, x, y, z, name, detail) {
    var mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, detail || 1), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function beam(parent, a, b, thickness, material, name) {
    var start = new THREE.Vector3(a[0], a[1], a[2]);
    var end = new THREE.Vector3(b[0], b[1], b[2]);
    var direction = new THREE.Vector3().subVectors(end, start);
    var mesh = new THREE.Mesh(
      new THREE.BoxGeometry(thickness, direction.length(), thickness),
      material
    );
    mesh.name = name;
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    parent.add(mesh);
    return mesh;
  }

  function triangle(parent, points, material, name) {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.computeVertexNormals();
    var mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function finish(group, name, size) {
    group.name = name;
    group.userData.size = { x: size.width, z: size.length, height: size.height };
    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  }

  function variantOf(variant) {
    return Math.abs(Math.floor(Number(variant) || 0)) % 3;
  }

  function barn() {
    var group = new THREE.Group();
    var red = standard({ color: 0x8f3f2c, roughness: 0.85 });
    var gable = standard({ color: 0x8f3f2c, roughness: 0.85, side: THREE.DoubleSide });
    var roof = standard({ color: 0x4b4642, roughness: 0.9 });
    var white = standard({ color: 0xf1eee4, roughness: 0.75 });
    var dark = standard({ color: 0x3b2723, roughness: 0.9 });

    box(group, 20, 5.5, 12, red, 0, 2.75, 0, 'barn_walls');
    triangle(group, [-10, 5.5, -6, 10, 5.5, -6, 0, 8, -6], gable, 'gable_front');
    triangle(group, [-10, 5.5, 6, 0, 8, 6, 10, 5.5, 6], gable, 'gable_rear');

    var angle = Math.atan2(2.5, 10.5);
    var slope = Math.sqrt(10.5 * 10.5 + 2.5 * 2.5);
    var leftRoof = box(group, slope, 0.18, 13, roof, -5.25, 6.75, 0, 'roof_left');
    leftRoof.rotation.z = angle;
    var rightRoof = box(group, slope, 0.18, 13, roof, 5.25, 6.75, 0, 'roof_right');
    rightRoof.rotation.z = -angle;
    box(group, 0.24, 0.16, 13.1, roof, 0, 8.0, 0, 'roof_ridge');

    [-1, 1].forEach(function (side) {
      box(group, 0.25, 5.5, 0.25, white, side * 9.85, 2.75, -5.85, 'trim_front_' + side);
      box(group, 0.25, 5.5, 0.25, white, side * 9.85, 2.75, 5.85, 'trim_rear_' + side);
    });
    box(group, 4.0, 4.0, 0.12, dark, 0, 2.0, -6.06, 'barn_door');
    box(group, 0.18, 4.2, 0.10, white, -2.1, 2.1, -6.14, 'door_frame_left');
    box(group, 0.18, 4.2, 0.10, white, 2.1, 2.1, -6.14, 'door_frame_right');
    box(group, 4.4, 0.18, 0.10, white, 0, 4.15, -6.14, 'door_frame_top');
    beam(group, [-1.9, 0.15, -6.16], [1.9, 3.85, -6.16], 0.12, white, 'door_brace_a');
    beam(group, [1.9, 0.15, -6.16], [-1.9, 3.85, -6.16], 0.12, white, 'door_brace_b');
    box(group, 1.4, 1.0, 0.10, dark, 0, 6.35, -6.08, 'loft_window');
    box(group, 0.10, 1.2, 0.08, white, -0.75, 6.35, -6.15, 'loft_frame_left');
    box(group, 0.10, 1.2, 0.08, white, 0.75, 6.35, -6.15, 'loft_frame_right');
    box(group, 1.6, 0.10, 0.08, white, 0, 5.80, -6.15, 'loft_frame_bottom');
    box(group, 1.6, 0.10, 0.08, white, 0, 6.90, -6.15, 'loft_frame_top');
    box(group, 0.08, 1.0, 0.08, white, 0, 6.35, -6.15, 'loft_frame_vertical');
    box(group, 1.4, 0.08, 0.08, white, 0, 6.35, -6.15, 'loft_frame_horizontal');

    group.userData.doorSide = '-z';
    group.userData.overhang = { x: 0.5, z: 0.5 };
    return finish(group, 'barn', { length: 12, width: 20, height: 8 });
  }

  function silo() {
    var group = new THREE.Group();
    var concrete = standard({ color: 0x7f878c, roughness: 0.9, metalness: 0.08, flatShading: true });
    var domeMaterial = standard({ color: 0x9aa3a8, roughness: 0.65, metalness: 0.25, flatShading: true });
    var dark = standard({ color: 0x555d61, roughness: 0.7, metalness: 0.35 });

    cylinder(group, 5, 5, 18, concrete, 0, 9, 0, 20, 'silo_body');
    var dome = new THREE.Mesh(
      new THREE.SphereGeometry(5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      domeMaterial
    );
    dome.name = 'silo_dome';
    dome.position.y = 18;
    group.add(dome);
    [3, 9, 15].forEach(function (y, index) {
      cylinder(group, 5.06, 5.06, 0.12, dark, 0, y, 0, 20, 'silo_band_' + index);
    });
    box(group, 1.4, 2.0, 0.12, dark, 0, 1.4, -5.03, 'silo_hatch');

    group.userData.doorSide = '-z';
    return finish(group, 'silo', { length: 10, width: 10, height: 23 });
  }

  function fence(length) {
    length = Math.max(1, Number(length) || 8);
    var group = new THREE.Group();
    var wood = standard({ color: 0x8b6545, roughness: 0.95 });
    var segments = Math.max(1, Math.ceil(length / 2));
    for (var i = 0; i <= segments; i += 1) {
      var z = -length / 2 + i * length / segments;
      box(group, 0.14, 1.2, 0.14, wood, 0, 0.6, z, 'fence_post_' + i);
    }
    box(group, 0.10, 0.10, length, wood, 0, 0.45, 0, 'fence_rail_low');
    box(group, 0.10, 0.10, length, wood, 0, 0.90, 0, 'fence_rail_high');
    return finish(group, 'fence', { length: length, width: 0.18, height: 1.2 });
  }

  function tree(variant) {
    var variantIndex = variantOf(variant);
    var group = new THREE.Group();
    var trunk = standard({ color: 0x72513a, roughness: 1 });
    var leafColors = [0x4f7f45, 0x356b4b, 0x6f9145];
    var leaves = standard({ color: leafColors[variantIndex], roughness: 0.95, flatShading: true });

    if (variantIndex === 1) {
      cylinder(group, 0.22, 0.28, 2.2, trunk, 0, 1.1, 0, 8, 'trunk');
      [[1.5, 2.4, 2.6], [1.15, 2.2, 3.8], [0.75, 1.8, 4.9]].forEach(function (part, index) {
        var cone = new THREE.Mesh(new THREE.ConeGeometry(part[0], part[1], 10), leaves);
        cone.name = 'conifer_crown_' + index;
        cone.position.y = part[2];
        group.add(cone);
      });
      group.userData.variant = variantIndex;
      return finish(group, 'tree_conifer', { length: 3.4, width: 3.4, height: 5.8 });
    }

    if (variantIndex === 2) {
      cylinder(group, 0.20, 0.26, 1.8, trunk, 0, 0.9, 0, 8, 'trunk');
      blob(group, 1.35, leaves, 0, 2.55, 0, 'crown_main', 1);
      blob(group, 0.85, leaves, -0.75, 2.35, 0.20, 'crown_left', 1);
      blob(group, 0.85, leaves, 0.75, 2.35, -0.20, 'crown_right', 1);
      var fruit = standard({ color: 0xc94b3c, roughness: 0.7 });
      for (var i = 0; i < 7; i += 1) {
        var angle = i * 2.4;
        blob(group, 0.10, fruit, Math.cos(angle) * 1.10, 2.35 + (i % 3) * 0.35,
          Math.sin(angle) * 1.10, 'fruit_' + i, 0);
      }
      group.userData.variant = variantIndex;
      return finish(group, 'tree_fruit', { length: 3.6, width: 3.6, height: 3.9 });
    }

    cylinder(group, 0.24, 0.30, 2.4, trunk, 0, 1.2, 0, 8, 'trunk');
    blob(group, 1.45, leaves, 0, 3.25, 0, 'crown_main', 1);
    blob(group, 1.0, leaves, -0.85, 2.85, 0.20, 'crown_left', 1);
    blob(group, 1.0, leaves, 0.85, 2.85, -0.20, 'crown_right', 1);
    group.userData.variant = variantIndex;
    return finish(group, 'tree_round', { length: 3.8, width: 3.8, height: 4.7 });
  }

  function treeline(length) {
    length = Math.max(1, Number(length) || 20);
    var group = new THREE.Group();
    var count = Math.max(2, Math.round(length / 4) + 1);
    for (var i = 0; i < count; i += 1) {
      var item = tree(i % 3);
      var scale = 0.85 + (i % 4) * 0.08;
      item.scale.setScalar(scale);
      item.position.set(((i * 37) % 5 - 2) * 0.35, 0, -length / 2 + i * length / (count - 1));
      group.add(item);
    }
    group.userData.overhang = { x: 0, z: 2.1 };
    return finish(group, 'treeline', { length: length, width: 5.6, height: 6.5 });
  }

  function pond() {
    var group = new THREE.Group();
    var waterMaterial = standard({
      color: 0x4f8fa8,
      roughness: 0.25,
      metalness: 0.10,
      transparent: true,
      opacity: 0.88
    });
    var bankMaterial = standard({ color: 0x6f7f5e, roughness: 1 });
    cylinder(group, 25.4, 25.4, 0.10, bankMaterial, 0, 0.05, 0, 40, 'pond_bank');
    var water = cylinder(group, 25, 25, 0.06, waterMaterial, 0, 0.10, 0, 40, 'pond_water');
    finish(group, 'pond', { length: 50.8, width: 50.8, height: 0.3 });
    water.castShadow = false;
    return group;
  }

  function yardBall() {
    var group = new THREE.Group();
    if (typeof document === 'undefined') {
      var fallbackMaterial = standard({ color: 0xf4f1e8, roughness: 0.65 });
      var fallbackBall = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), fallbackMaterial);
      fallbackBall.name = 'yard_ball_surface';
      fallbackBall.position.y = 0.22;
      group.add(fallbackBall);
      return finish(group, 'yard_ball', { length: 0.44, width: 0.44, height: 0.44 });
    }
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    var context = canvas.getContext('2d');
    context.fillStyle = '#f4f1e8';
    context.fillRect(0, 0, 256, 128);
    context.fillStyle = '#25282a';
    [[32, 32, 14], [96, 20, 12], [160, 40, 15], [224, 25, 12],
      [64, 88, 15], [128, 100, 13], [192, 82, 14], [240, 110, 12]].forEach(function (spot, index) {
      context.beginPath();
      context.arc(spot[0], spot[1], spot[2], 0, Math.PI * 2);
      context.fill();
      if (index % 2 === 0) {
        context.strokeStyle = '#777777';
        context.lineWidth = 2;
        context.stroke();
      }
    });
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    var material = standard({ map: texture, roughness: 0.65 });
    var ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), material);
    ball.name = 'yard_ball_surface';
    ball.position.y = 0.22;
    group.add(ball);
    return finish(group, 'yard_ball', { length: 0.44, width: 0.44, height: 0.44 });
  }

  function friend(variant) {
    var variantIndex = variantOf(variant);
    var scales = [0.92, 1.0, 1.06];
    var shirtColors = [0x4a90d9, 0xf2c14e, 0x6fbf5e];
    var skinColors = [0xf2c9a0, 0xc98e62, 0x8d5a3b];
    var hairColors = [0x3b2a1a, 0x6b4a2f, 0x1f1f1f];
    var scale = scales[variantIndex];
    var group = new THREE.Group();
    var shirt = standard({ color: shirtColors[variantIndex], roughness: 0.85 });
    var skin = standard({ color: skinColors[variantIndex], roughness: 0.9 });
    var hair = standard({ color: hairColors[variantIndex], roughness: 0.95 });
    var pants = standard({ color: 0x38465a, roughness: 0.9 });
    var shoes = standard({ color: 0x25282a, roughness: 0.9 });

    [-1, 1].forEach(function (side) {
      box(group, 0.16, 0.56, 0.18, pants, side * 0.11, 0.34, 0, 'leg_' + side);
      box(group, 0.17, 0.12, 0.28, shoes, side * 0.11, 0.06, -0.05, 'shoe_' + side);
      var arm = box(group, 0.12, 0.42, 0.14, shirt, side * 0.28, 0.84, -0.03, 'arm_' + side);
      arm.rotation.z = side * 0.12;
    });
    box(group, 0.42, 0.45, 0.24, shirt, 0, 0.825, 0, 'torso');
    cylinder(group, 0.07, 0.07, 0.12, skin, 0, 1.10, 0, 8, 'neck');
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), skin);
    head.name = 'head';
    head.position.y = 1.22;
    group.add(head);
    var hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.175, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      hair
    );
    hairCap.name = 'hair';
    hairCap.position.y = 1.24;
    group.add(hairCap);

    group.scale.setScalar(scale);
    finish(group, 'friend_' + variantIndex, {
      length: 0.38 * scale,
      width: 0.68 * scale,
      height: 1.42 * scale
    });
    group.userData.variant = variantIndex;
    return group;
  }

  window.RC.models.nature.barn = barn;
  window.RC.models.nature.silo = silo;
  window.RC.models.nature.fence = fence;
  window.RC.models.nature.tree = tree;
  window.RC.models.nature.treeline = treeline;
  window.RC.models.nature.pond = pond;
  window.RC.models.nature.yardBall = yardBall;
  window.RC.models.nature.friend = friend;
}());
