/* Real Car — js/models/buildings.js: the building meshes.
 * Classic script; defines window.RC.models.buildings. Needs
 * js/vendor/three.min.js (window.THREE); works standalone — no other RC
 * file is needed to build the meshes.
 *
 * Conventions (projects/real-car/plan.md addenda 2-3): units are meters,
 * +Y up, north = -Z. Every factory returns a NEW object whose origin
 * is at the ground center of the footprint. userData.size = {x, z, height}
 * in meters (footprint along X/Z, wall height along Y), userData.doorSide
 * the side the entrance faces. Orientation rule (plan addendum 3): each
 * POI building authors its entrance/canopy facing
 * its canonical road at rotation.y = 0, per map-layout.md sec.7-9, so the
 * world places POI buildings at the map coordinates with no rotation;
 * generic house(variant) keeps the +Z default and the world rotates it
 * via userData.doorSide; vehicles face -Z. Overhangs beyond userData.size
 * are listed in userData.overhang / userData.canopy / userData.strip.
 * MATERIALS ARE CREATED PER CALL — no module-level material caches, so a
 * per-instance tint or dispose must never leak into
 * other instances; geometries may be shared but are per call here too).
 * THREE is only touched inside function bodies, never at top level, so
 * script order never matters. All textures are canvas-generated in this
 * file — no external images (file:// rule). Factories also work with
 * global.THREE set and no document (textures fall back to plain colors).
 *
 * Distance LOD (leader ruling M-1819, plan addendum 17 — binding; bands
 * pinned across the LOD tasks, same 60/150 m as T-154 nature/backdrop
 * and T-152 world): every factory returns a THREE.LOD with three levels
 * — full detail under 60 m, mid 60-150 m, far beyond 150 m, measured
 * from the placed origin (the same reference T-154 uses) — which the
 * renderer switches automatically by camera distance, so world and
 * intro placement (position/rotation/userData on the returned object)
 * works exactly as with a plain group. userData is copied from the full
 * level onto the LOD. What each band changes:
 *   full (<60 m):  today's geometry and materials; the wall box face
 *                  groups are merged per material in every band (same
 *                  triangles, same materials, same pixels — fewer draw
 *                  calls only), and each house level's static part meshes
 *                  are merged per material the same way.
 *   mid (60-150 m): the hospital helipad disc is dropped (it faces up from
 *                  the 24.5 m roof and no ground or intro camera ever sees
 *                  it). Everything else is identical, Standard materials.
 *   far (>150 m):  mid's merging plus the cheaper Lambert material for
 *                  every surface (same colors and canvas maps; leader
 *                  ruling: simplified materials faraway), the hospital
 *                  helipad disc (up-facing, never seen from the ground),
 *                  and the hangar's painted strip dashes and threshold
 *                  stripes (grazing-angle ground paint, sub-pixel height
 *                  at 150 m). Everything else stays: doors, window
 *                  panes, chimneys, canopies, columns, signs, door ribs
 *                  and the windsock all measured as VISIBLE pops when
 *                  dropped at the 150 m switch (fixed-camera
 *                  auto-vs-forced readPixels diffs at 1280x720: dropped
 *                  door/panes reached max 149-204 of 255 over hundreds
 *                  of pixels; a dropped chimney changes the roofline,
 *                  which ruling M-2032 forbids). Silhouettes (walls,
 *                  roofs, canopies, signs, corner trims, chimneys) stay
 *                  identical in every band.
 * Doors sit on the ground line in every band (plan addendum 41): the
 * doorstep is a low threshold plate in front of the door slab, not a
 * deep plinth — the old 1 m deep step hid the door's bottom 0.2 m and
 * read as a floating door.
 * Measured (frozen-loop fixed-camera forced-level readPixels diffs at
 * 1280x720 with the game fog/fov, synchronous grabs so nothing moves
 * between them; renderer.info state probes at 390x844): the 60 m switch
 * is pixel-identical (0 differing pixels on house and hospital — the
 * merged groups render the same triangles with the same materials and
 * the helipad is never visible from the ground). The 150 m switch is
 * the Lambert material step inside distance fog: max 14-21 of 255 on
 * house, shop, clinic, blueHouse, station and hospital facades, and
 * max 53 on the hangar's dropped strip paint (faint grazing-angle
 * lines; everything else there stays under 21). Dropping doors, window
 * panes or chimneys instead measured max 149-204 over hundreds of
 * pixels — visible — so they stay in every band. Performance, dense
 * city center at 390x844 (renderer.info render.calls, buildings only):
 * 62 -> 47 calls at C33 north, 76 -> 58 at C33 south, 129 -> 98 at
 * C43 north, 21 -> 15 at C23 north (24-29% fewer, LOD active versus
 * every building forced to full detail); total scene calls 397 -> 382
 * at C33 north. The frame counter reads 59-60 fps both ways on the
 * real-GPU machine — vsync-capped, so the cap, not the LOD, sets the
 * frame rate there; at street level frustum culling already hides most
 * buildings, and the remaining scene cost belongs to world.js (T-152:
 * draw distance, occlusion culling). Re-measured with the day cycle
 * active (T-153): clear day is the worst case (max 19 on the hospital);
 * evening measures max 12 and night 0 (dimmer sun, denser fog).
 *
 *   hospital()      60 x 50, walls 24 — city hospital, light walls with
 *                   window bands, red roof "H" on a dark helipad circle.
 *                   ER canopy, EMERGENCY sign, doors and driveway apron
 *                   on the +Z face = the Main St side (map-layout.md
 *                   sec.7/9; doorSide '+z'). Canopy overhang in
 *                   userData.canopy.
 *   shop()          12 x 10, walls 5 — corner shop, warm walls, flat roof
 *                   with parapet; shopfront (display window, door,
 *                   striped awning, CORNER SHOP sign face) on -X = the
 *                   2nd Ave side where the Q1 marker sits (map-layout.md
 *                   sec.7/9; doorSide '-x'), plus a second SHOP sign on
 *                   +Z for the South St frontage. Awning overhang in
 *                   userData.overhang.
 *   blueHouse()     14 x 12, walls 6 + gable roof — clearly BLUE walls,
 *                   white corner trim and window frames, front gable,
 *                   door, windows and porch step on -Z = the North St
 *                   side (map-layout.md sec.7/9; doorSide '-z'), chimney
 *                   at the back. Porch overhang in userData.overhang.
 *   station()       28 x 22, walls 9 — cream station with roof parapet
 *                   and center block; raised platform deck + canopy on
 *                   +X (faces 1st Ave) with STATION sign and clock above
 *                   it; door on +X under the canopy, opening onto the
 *                   platform deck (map-layout.md sec.7/9; doorSide
 *                   '+x'). Canopy in userData.canopy.
 *   airportHangar() 25 x 18, walls 7 — grey hangar with a curved
 *                   half-cylinder roof and a big ribbed door on +Z = the
 *                   apron/runway side (map-layout.md sec.8 puts the
 *                   runway south of the hangar; doorSide '+z'), plus a
 *                   small strip marker in front on +Z (asphalt strip,
 *                   dashed centerline, threshold stripes, windsock);
 *                   strip geometry in userData.strip, outside the
 *                   hangar footprint.
 *   clinic()        18 x 14, walls 7 — white clinic, red cross sign,
 *                   door with small canopy and step on +X = the x=100
 *                   road side (map-layout.md sec.8/9; doorSide '+x').
 *                   Canopy overhang in userData.overhang.
 *   house(variant, heightM?) 10-14 x 8-12, walls 5-7 (or the given
 *                   heightM) + gable roof — generic city house; variant (any value, default 0) deterministically
 *                   picks wall color, roof color, size, ridge direction
 *                   and chimney. Window grids on all four walls, with the
 *                   door and step on +Z (default; the world rotates the
 *                   house via userData.doorSide).
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  /* Distance LOD bands, pinned across the LOD tasks (leader ruling
   * M-1819 / plan addendum 17): full detail under 60 m, mid 60-150 m,
   * far beyond 150 m, measured from the placed origin. */
  var LOD_MID = 60;
  var LOD_FAR = 150;

  /* Band of the level currently being built. buildingLOD sets it around
   * each level build so the material helpers below pick the right
   * material class without threading a parameter through every call;
   * building is synchronous, so the variable never leaks across calls. */
  var buildingBand = 'full';

  /* Every factory returns a THREE.LOD: three levels at the pinned
   * distances, switched automatically by the renderer from the camera
   * distance to the placed origin. userData is copied from the full
   * level, so placement code sees the same metadata as before. */
  function buildingLOD(name, buildLevel) {
    var lod = new THREE.LOD();
    lod.name = name;
    var full = null;
    [['full', 0], ['mid', LOD_MID], ['far', LOD_FAR]].forEach(function (level) {
      buildingBand = level[0];
      var g = buildLevel(level[0]);
      if (level[0] === 'full') full = g;
      lod.addLevel(g, level[1]);
    });
    buildingBand = 'full';
    for (var key in full.userData) {
      lod.userData[key] = full.userData[key];
    }
    return lod;
  }

  /* ---- shared helpers; THREE is only touched inside these bodies ---- */

  /* Materials are created PER CALL — no module-level
   * material caches, so a per-instance tint or dispose must never leak
   * into other instances. The far band takes the cheaper Lambert
   * material (leader ruling: simplified materials faraway), same color. */
  /* Night wall tint: one shared uniform patched into every building
   * material's fragment shader, so walls follow the day cycle's night
   * weight without per-material bookkeeping. Materials stay per-call —
   * the tint is global environment state like the sun and hemisphere
   * light, not a per-instance color, and daycycle.js drives setNight
   * with the continuous night weight. At weight 0 the multiply is
   * exactly 1.0, so daylight pixels are unchanged; emissive (the lit
   * windows) is added after diffuse and is not touched. The insert
   * sits after <color_fragment>, which follows <map_fragment>, so the
   * tint covers the facade texture and merged vertex colors alike. */
  var NIGHT_WALL = 0.55;
  var nightUniform = { value: 0 };
  function tintWalls(shader, scale) {
    shader.uniforms.nightMix = nightUniform;
    shader.fragmentShader = 'uniform float nightMix;\n' +
      shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n\tdiffuseColor.rgb *= mix(1.0, ' +
        scale.toFixed(2) + ', nightMix);');
  }
  function nightShader(shader) {
    tintWalls(shader, NIGHT_WALL);
  }

  /* The pale clinic and terminal need a deeper night tint to match the
     houses. Use a distinct compile hook so Three caches the two shaders
     separately, including for the clinic's far Lambert materials. */
  function paleWallShader(shader) {
    tintWalls(shader, 0.29);
  }

  function tintPaleBuilding(group) {
    group.traverse(function (o) {
      if (!o.isMesh) return;
      var materials = Array.isArray(o.material) ? o.material : [o.material];
      materials.forEach(function (m) { m.onBeforeCompile = paleWallShader; });
    });
    return group;
  }

  function setNight(k) {
    if (k === nightUniform.value) return;
    nightUniform.value = k;
  }

  function mat(css, roughness) {
    var m;
    if (buildingBand === 'far') {
      m = new THREE.MeshLambertMaterial({ color: css });
    } else {
      m = new THREE.MeshStandardMaterial({
        color: css,
        roughness: roughness === undefined ? 0.55 : roughness,
        metalness: 0.02
      });
    }
    m.onBeforeCompile = nightShader;
    return m;
  }

  function prep(m) {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /* Box whose BOTTOM sits at yBase. */
  function box(w, h, d, material, x, yBase, z) {
    var m = prep(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  function cyl(r, h, material, x, yBase, z, seg) {
    var m = prep(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 10), material));
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  /* Flat plane facing +Y (ground decals: aprons, runway strips). */
  function groundPlane(w, d, material, x, y, z) {
    var m = prep(new THREE.Mesh(new THREE.PlaneGeometry(w, d), material));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x || 0, y === undefined ? 0.02 : y, z || 0);
    return m;
  }

  /* Vertical plane; faces +Z unless the caller rotates the mesh. */
  function facePlane(w, h, material, x, y, z) {
    var m = prep(new THREE.Mesh(new THREE.PlaneGeometry(w, h), material));
    m.position.set(x || 0, y || 0, z || 0);
    return m;
  }

  function makeCanvas(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }

  function texFrom(canvas) {
    var t = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* Wall material with a tiling window grid. One texture cell is one
   * window bay of ~bay meters; the repeat count follows the face size.
   * Falls back to a plain wall color when there is no document. The far
   * band keeps the same map on the cheaper Lambert material. */
  function facadeMat(faceW, faceH, wallCss, opts) {
    opts = opts || {};
    var bay = opts.bay || 3.5;
    var glass = opts.glassCss || '#3a4a5a';
    var frame = opts.frameCss || 'rgba(255,255,255,0.5)';
    /* 2x2 window cells per texture so panes vary slightly instead of
       repeating identically; each cell still covers one bay. Every pane
       carries a sky band across its top and a wider bright frame, so
       windows still read as glass when the texture minifies at distance
       instead of collapsing into one dark grid tone. */
    var cv = makeCanvas(128, 128, function (g, w, h) {
      var cell = 64;
      for (var cy = 0; cy < 2; cy++) {
        for (var cx = 0; cx < 2; cx++) {
          var ox = cx * cell, oy = cy * cell;
          var shade = ((cx + cy * 2) % 3) * 0.03;
          g.fillStyle = wallCss;
          g.fillRect(ox, oy, cell, cell);
          g.fillStyle = 'rgba(0,0,0,' + (0.08 + shade).toFixed(2) + ')';
          g.fillRect(ox, oy + cell - 4, cell, 4);
          g.fillStyle = frame;
          g.fillRect(ox + 11, oy + 7, 42, 46);
          g.fillStyle = glass;
          g.fillRect(ox + 16, oy + 12, 32, 36);
          g.fillStyle = 'rgba(255,255,255,0.16)';
          g.fillRect(ox + 16, oy + 12, 32, 18);
          g.fillStyle = 'rgba(255,255,255,0.30)';
          g.fillRect(ox + 16, oy + 12, 32, 6);
          if (shade > 0) {
            g.fillStyle = 'rgba(255,255,255,' + (shade * 1.5).toFixed(2) + ')';
            g.fillRect(ox + 16, oy + 12, 32, 36);
          }
        }
      }
    });
    if (!cv) return mat(wallCss, 0.8);
    var t = texFrom(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    /* half a pattern is one whole window, so the count per wall stays */
    t.repeat.set(Math.max(1, Math.round(faceW / bay)) / 2, Math.max(1, Math.round(faceH / bay)) / 2);
    if (buildingBand === 'far') {
      var mf = new THREE.MeshLambertMaterial({ map: t });
      mf.onBeforeCompile = nightShader;
      return mf;
    }
    var ms = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, metalness: 0.02 });
    ms.onBeforeCompile = nightShader;
    return ms;
  }

  /* A BoxGeometry draws one call per face group (6). Runs of adjacent
   * faces that share one material object are merged into a single group
   * in every band: same triangles, same materials, same pixels (a convex
   * box only depth-tests against itself), fewer draw calls.
   * materialIndex points at the run's first face, whose array
   * entry is the shared material. */
  function mergeBoxGroups(geo, materials) {
    geo.clearGroups();
    var start = 0;
    for (var face = 1; face <= 6; face += 1) {
      if (face === 6 || materials[face] !== materials[start]) {
        geo.addGroup(start * 6, (face - start) * 6, start);
        start = face;
      }
    }
  }

  /* Merge geometries into one, each transformed by its matrix (positions
   * and normals; uvs when every geometry has them). An item may carry a
   * color, baked into a vertex-color attribute so differently colored
   * parts can share one draw. Returns null when a geometry has no
   * position attribute. */
  function mergeGeometries(items) {
    var positions = [], normals = [], uvs = [], colors = [], roughness = [], indices = [];
    var vTotal = 0;
    var vec = new THREE.Vector3();
    var hasColor = false;
    for (var t = 0; t < items.length; t++) {
      if (items[t].color) hasColor = true;
    }
    for (var t = 0; t < items.length; t++) {
      var geo = items[t].geo, matrix = items[t].matrix;
      var col = items[t].color;
      var pos = geo.attributes.position;
      if (!pos) return null;
      var nor = geo.attributes.normal, uv = geo.attributes.uv;
      var nm = new THREE.Matrix3().getNormalMatrix(matrix);
      for (var i = 0; i < pos.count; i++) {
        vec.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        positions.push(vec.x, vec.y, vec.z);
        if (nor) {
          vec.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
          normals.push(vec.x, vec.y, vec.z);
        }
        if (uv) uvs.push(uv.getX(i), uv.getY(i));
        if (items[t].roughness !== undefined) roughness.push(items[t].roughness);
        if (hasColor) {
          colors.push(col ? col.r : 1, col ? col.g : 1, col ? col.b : 1);
        }
      }
      var idx = geo.index;
      var count = idx ? idx.count : pos.count;
      for (var k = 0; k < count; k++) {
        indices.push((idx ? idx.getX(k) : k) + vTotal);
      }
      vTotal += pos.count;
    }
    if (!positions.length) return null;
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (normals.length === positions.length) {
      out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    }
    if (uvs.length === positions.length / 3 * 2) {
      out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    }
    if (hasColor && colors.length === positions.length) {
      out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    }
    if (roughness.length) {
      out.setAttribute('partRoughness', new THREE.Float32BufferAttribute(roughness, 1));
    }
    out.setIndex(indices);
    return out;
  }

  /* Each triangle belongs to one part. Carry its original roughness
   * alongside vertex color so the roof, door, frames and plain walls
   * share one Standard draw without changing their highlights. */
  function houseGloss(shader) {
    shader.vertexShader = 'attribute float partRoughness; varying float vPartRoughness;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vPartRoughness = partRoughness;');
    shader.fragmentShader = 'varying float vPartRoughness;\n' +
      shader.fragmentShader.replace('#include <roughnessmap_fragment>',
        'float roughnessFactor = vPartRoughness;');
  }

  /* Plain parts share a material per type, metalness and side.
   * Textured and transparent parts retain their material settings. */
  function mergeStaticParts(g) {
    g.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    var groups = {};
    g.traverse(function (o) {
      if (!o.isMesh || Array.isArray(o.material)) return;
      var m = o.material;
      var rough = m.roughness === undefined ? '-' : m.roughness;
      var metal = m.metalness === undefined ? '-' : m.metalness;
      var key, vc = false;
      if (m.map || m.transparent) {
        key = m.type + '|' + (m.color ? m.color.getHexString() : '-') + '|' + rough + '|' +
          metal + '|' + (m.map ? m.map.uuid : 'nomap') + '|' +
          (m.transparent ? 'T' + m.opacity : 'O') + '|' + m.side;
      } else {
        vc = true;
        key = 'vc|' + m.type + '|' + metal + '|' + m.side;
      }
      if (!groups[key]) groups[key] = { mat: m, meshes: [], vc: vc };
      groups[key].meshes.push(o);
    });
    Object.keys(groups).forEach(function (key) {
      var grp = groups[key];
      if (grp.meshes.length < 2) return;
      var items = grp.meshes.map(function (o) {
        var item = {
          geo: o.geometry,
          matrix: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)
        };
        if (grp.vc) {
          item.color = o.material.color;
          item.roughness = o.material.roughness;
        }
        return item;
      });
      var geo = mergeGeometries(items);
      if (!geo) return;
      var mat = grp.mat;
      if (grp.vc) {
        if (buildingBand === 'far') {
          mat = new THREE.MeshLambertMaterial({
            vertexColors: true,
            side: grp.mat.side
          });
          mat.onBeforeCompile = nightShader;
        } else {
          mat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            metalness: grp.mat.metalness === undefined ? 0.02 : grp.mat.metalness,
            side: grp.mat.side
          });
          mat.onBeforeCompile = function (shader) {
            houseGloss(shader);
            nightShader(shader);
          };
        }
      }
      g.add(prep(new THREE.Mesh(geo, mat)));
      grp.meshes.forEach(function (o) {
        if (o.parent) o.parent.remove(o);
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      });
    });
  }

  /* Building box: the four walls get the window facade, top and bottom
   * stay plain (the roof covers the top). Material order is
   * +x, -x, +y, -y, +z, -z; the x faces are d wide, the z faces w wide.
   * opts.plainFaces lists faces ('+x','-x','+z','-z') that carry explicit
   * door/window features: those stay plain wall so the tiling facade
   * windows do not double up behind the featured panes. */
  function buildingBox(w, h, d, wallCss, opts) {
    opts = opts || {};
    var plainFaces = opts.plainFaces || {};
    var sideX = facadeMat(d, h, wallCss, opts);
    var sideZ = facadeMat(w, h, wallCss, opts);
    var plain = mat(wallCss, 0.8);
    var materials = [
      plainFaces['+x'] ? plain : sideX,
      plainFaces['-x'] ? plain : sideX,
      plain,
      plain,
      plainFaces['+z'] ? plain : sideZ,
      plainFaces['-z'] ? plain : sideZ
    ];
    var geo = new THREE.BoxGeometry(w, h, d);
    mergeBoxGroups(geo, materials);
    var m = prep(new THREE.Mesh(geo, materials));
    m.position.y = h / 2;
    return m;
  }

  /* Sign board material: canvas text on a colored board. The far band
   * keeps the same map on the cheaper Lambert material. */
  function signMat(text, bgCss, fgCss) {
    var cv = makeCanvas(256, 64, function (g, w, h) {
      g.fillStyle = bgCss;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = fgCss;
      g.lineWidth = 4;
      g.strokeRect(2, 2, w - 4, h - 4);
      g.fillStyle = fgCss;
      g.font = 'bold ' + Math.floor(h * 0.52) + 'px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + h * 0.04);
    });
    if (!cv) return mat(bgCss, 0.6);
    if (buildingBand === 'far') {
      return new THREE.MeshLambertMaterial({ map: texFrom(cv) });
    }
    return new THREE.MeshStandardMaterial({ map: texFrom(cv), roughness: 0.6, metalness: 0.02 });
  }

  /* Gable roof: triangular prism with a slight overhang. Ridge runs
   * along Z, or along X when alongX is set. Caller sets position.y. */
  function gableRoof(w, d, rise, material, alongX) {
    var span = alongX ? d : w;
    var len = alongX ? w : d;
    var shape = new THREE.Shape();
    shape.moveTo(-span / 2 - 0.3, 0);
    shape.lineTo(span / 2 + 0.3, 0);
    shape.lineTo(0, rise);
    shape.lineTo(-span / 2 - 0.3, 0);
    var geo = new THREE.ExtrudeGeometry(shape, { depth: len + 0.6, bevelEnabled: false });
    geo.translate(0, 0, -(len + 0.6) / 2);
    var m = prep(new THREE.Mesh(geo, material));
    if (alongX) m.rotation.y = Math.PI / 2;
    return m;
  }

  /* Door slab on a face. side is '+z', '-z', '+x' or '-x'; faceW/faceD
   * are the building footprint, off shifts the door along the face. */
  function door(w, h, css, side, faceW, faceD, off) {
    var t = 0.12;
    off = off || 0;
    if (side === '+z' || side === '-z') {
      return box(w, h, t, mat(css, 0.5), off, 0, (side === '+z' ? 1 : -1) * (faceD / 2 + t / 2));
    }
    return box(t, h, w, mat(css, 0.5), (side === '+x' ? 1 : -1) * (faceW / 2 + t / 2), 0, off);
  }

  /* Framed window on a face: light frame slab with a dark pane in front. */
  function windowPane(w, h, side, faceW, faceD, off, yBase, frameCss) {
    var g = new THREE.Group();
    var t1 = 0.08;
    var t2 = 0.14;
    function slab(ww, hh, tt, css, out) {
      if (side === '+z' || side === '-z') {
        return box(ww, hh, tt, mat(css, 0.4), off || 0, yBase, (side === '+z' ? 1 : -1) * (faceD / 2 + out));
      }
      return box(tt, hh, ww, mat(css, 0.4), (side === '+x' ? 1 : -1) * (faceW / 2 + out), yBase, off || 0);
    }
    g.add(slab(w + 0.24, h + 0.24, t1, frameCss || '#f0ece0', t1 / 2));
    g.add(slab(w, h, t2, '#3a4a5a', t1 + t2 / 2 - 0.02));
    return g;
  }

  /* ---- the factories ---- */

  function hospital() {
    return buildingLOD('hospital', hospitalLevel);
  }

  function hospitalLevel(band) {
    var g = new THREE.Group();
    g.name = 'hospital';
    var W = 60, D = 50, H = 24;
    g.add(buildingBox(W, H, D, '#e8e4da', { bay: 4 }));
    g.add(box(W + 0.16, 0.48, D + 0.16, mat('#ada99f', 0.85), 0, 0, 0));
    g.add(box(W + 0.6, 0.5, D + 0.6, mat('#b8b4a8', 0.8), 0, H, 0));
    /* red roof H on a dark helipad circle — full band only: the disc
     * faces up from the 24.5 m roof and no ground or intro camera (all
     * below roof height) ever sees it, so dropping it past 60 m cannot
     * pop. */
    if (band === 'full') {
      var hCv = makeCanvas(256, 256, function (c, w, h) {
        c.fillStyle = '#3a3a3a';
        c.beginPath();
        c.arc(w / 2, h / 2, w * 0.48, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#d94f3d';
        c.fillRect(w * 0.28, h * 0.18, w * 0.14, h * 0.64);
        c.fillRect(w * 0.58, h * 0.18, w * 0.14, h * 0.64);
        c.fillRect(w * 0.28, h * 0.43, w * 0.44, h * 0.14);
      });
      if (hCv) {
        var hm = new THREE.MeshStandardMaterial({
          map: texFrom(hCv), roughness: 0.7, metalness: 0.02, transparent: true
        });
        var hp = facePlane(18, 18, hm, 0, H + 0.56, 0);
        hp.rotation.x = -Math.PI / 2;
        g.add(hp);
      }
    }
    /* ER canopy, sign, doors and driveway apron on the +Z face (Main St side) */
    var cd = 9;
    g.add(box(26, 0.5, cd, mat('#c8c4b8', 0.7), 0, 5.5, D / 2 + cd / 2));
    [[-11, D / 2 + cd - 1], [11, D / 2 + cd - 1], [-11, D / 2 + 1], [11, D / 2 + 1]].forEach(function (p) {
      g.add(cyl(0.35, 5.5, mat('#9a968c', 0.6), p[0], 0, p[1], 8));
    });
    g.add(facePlane(12, 2.2, signMat('EMERGENCY', '#d94f3d', '#ffffff'), 0, 7.4, D / 2 + 0.07));
    g.add(door(6, 3.2, '#5a6a7a', '+z', W, D, 0));
    g.add(groundPlane(26, cd + 8, mat('#4a4a4e', 0.95), 0, 0.02, D / 2 + (cd + 8) / 2));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.canopy = { side: '+z', depth: cd };
    return g;
  }

  function shop() {
    return buildingLOD('shop', shopLevel);
  }

  function shopLevel(band) {
    var g = new THREE.Group();
    g.name = 'shop';
    var W = 12, D = 10, H = 5;
    g.add(buildingBox(W, H, D, '#d9b48a', { bay: 3, plainFaces: { '-x': true } }));
    g.add(box(W + 0.4, 0.6, D + 0.4, mat('#b89a72', 0.8), 0, H, 0));
    /* shopfront on -X (2nd Ave side, where the Q1 marker sits) */
    g.add(windowPane(5, 2.2, '-x', W, D, -2.4, 1.0, '#f0ece0'));
    g.add(door(1.6, 2.6, '#4a3a2a', '-x', W, D, 2.8));
    var aw = box(2, 0.12, 7.5, mat('#c94f4f', 0.6), -W / 2 - 0.9, 3.1, -1.6);
    aw.rotation.z = 0.3;
    g.add(aw);
    var s1 = facePlane(9, 1.6, signMat('CORNER SHOP', '#2f5d3a', '#f5f0e0'), -W / 2 - 0.07, 4.1, 0);
    s1.rotation.y = -Math.PI / 2;
    g.add(s1);
    /* second sign on +Z for the South St frontage */
    g.add(facePlane(6, 1.4, signMat('SHOP', '#2f5d3a', '#f5f0e0'), 0, 3.6, D / 2 + 0.07));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '-x';
    g.userData.overhang = { awning: 1.9 };
    return g;
  }

  function blueHouse() {
    return buildingLOD('blueHouse', blueHouseLevel);
  }

  function blueHouseLevel(band) {
    var g = new THREE.Group();
    g.name = 'blueHouse';
    var W = 14, D = 12, H = 6;
    var BLUE = '#2f6fd0';
    g.add(buildingBox(W, H, D, BLUE, { bay: 3.2, frameCss: '#ffffff', plainFaces: { '-z': true } }));
    [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2]].forEach(function (p) {
      g.add(box(0.3, H, 0.3, mat('#ffffff', 0.5), p[0], 0, p[1]));
    });
    var roof = gableRoof(W, D, 3, mat('#5a5a62', 0.7), false);
    roof.position.y = H;
    g.add(roof);
    g.add(door(1.4, 2.4, '#e8e4da', '-z', W, D, 0));
    g.add(windowPane(1.6, 1.4, '-z', W, D, -4, 1.6, '#ffffff'));
    g.add(windowPane(1.6, 1.4, '-z', W, D, 4, 1.6, '#ffffff'));
    g.add(box(1, 2.2, 1, mat('#8a5a4a', 0.8), 3.5, H + 1.4, 2));
    /* threshold plate in front of the door slab (which ends at
       D/2+0.12): low and shallow so the door reads on the ground
       line — the old 1.2 m deep porch slab hid the door's bottom
       0.25 m and read as a floating door (plan addendum 41). */
    g.add(box(1.8, 0.06, 0.5, mat('#b8b4a8', 0.8), 0, 0, -(D / 2 + 0.37)));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '-z';
    g.userData.overhang = { porch: 0.62, roof: 0.3 };
    return g;
  }

  function station() {
    return buildingLOD('station', stationLevel);
  }

  function stationLevel(band) {
    var g = new THREE.Group();
    g.name = 'station';
    var W = 28, D = 22, H = 9;
    g.add(buildingBox(W, H, D, '#d8c8a8', { bay: 3.5 }));
    g.add(box(W + 0.6, 0.5, D + 0.6, mat('#8a7a5a', 0.8), 0, H, 0));
    g.add(box(10, 2.5, 8, mat('#d8c8a8', 0.8), 0, H + 0.5, 0));
    g.add(box(10.2, 0.4, 8.2, mat('#8a7a5a', 0.8), 0, H + 3, 0));
    /* platform deck + canopy on +X (faces the road) */
    var cw = 5;
    g.add(box(cw, 0.3, D - 4, mat('#c8c4b8', 0.8), W / 2 + cw / 2, 0, 0));
    g.add(box(cw, 0.4, D - 4, mat('#7a6a4a', 0.7), W / 2 + cw / 2, 4.5, 0));
    [-1, 0, 1].forEach(function (i) {
      g.add(cyl(0.35, 4.2, mat('#5a4a3a', 0.6), W / 2 + cw - 0.5, 0.3, i * (D / 2 - 3), 8));
    });
    var sm = facePlane(8, 1.4, signMat('STATION', '#2f3a5a', '#f5f0e0'), W / 2 + 0.07, 5.7, 0);
    sm.rotation.y = Math.PI / 2;
    g.add(sm);
    /* clock above the canopy */
    var cCv = makeCanvas(128, 128, function (c, w, h) {
      c.fillStyle = '#f5f0e0';
      c.beginPath();
      c.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#2a2a2a';
      c.lineWidth = 6;
      c.stroke();
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(w / 2, h / 2);
      c.lineTo(w / 2, h * 0.22);
      c.stroke();
      c.beginPath();
      c.moveTo(w / 2, h / 2);
      c.lineTo(w * 0.72, h * 0.6);
      c.stroke();
    });
    if (cCv) {
      var cm;
      if (buildingBand === 'far') {
        cm = new THREE.MeshLambertMaterial({ map: texFrom(cCv), transparent: true });
      } else {
        cm = new THREE.MeshStandardMaterial({
          map: texFrom(cCv), roughness: 0.6, metalness: 0.02, transparent: true
        });
      }
      var cp = facePlane(2.2, 2.2, cm, W / 2 + 0.07, 7.7, 0);
      cp.rotation.y = Math.PI / 2;
      g.add(cp);
    }
    /* door on +X under the canopy, opening onto the platform deck */
    g.add(door(2.2, 3, '#4a3a2a', '+x', W, D, 0));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+x';
    g.userData.canopy = { side: '+x', width: cw };
    /* Plain parts (roof boxes, deck, canopy, columns, door) merge into
       one vertex-colored draw with each part's roughness baked in, the
       same pattern as the houses; the facade box (array material),
       sign and clock keep their own materials. 14 draws become 6. */
    mergeStaticParts(g);
    return g;
  }

  function airportHangar() {
    return buildingLOD('airportHangar', airportHangarLevel);
  }

  function airportHangarLevel(band) {
    var g = new THREE.Group();
    g.name = 'airportHangar';
    var W = 25, D = 18, H = 7;
    g.add(buildingBox(W, H, D, '#b8bcc0', { bay: 4, glassCss: '#4a5a6a' }));
    /* curved roof: half cylinder, axis along Z, top half only */
    var R = W / 2 + 0.4;
    var roofGeo = new THREE.CylinderGeometry(R, R, D + 0.8, 20, 1, true, Math.PI / 2, Math.PI);
    var roof = prep(new THREE.Mesh(roofGeo, mat('#8a9098', 0.6)));
    roof.rotation.x = Math.PI / 2;
    roof.position.y = H;
    g.add(roof);
    /* half-disc caps at both ends of the barrel */
    var capMat = new THREE.MeshStandardMaterial({
      color: '#8a9098', roughness: 0.6, metalness: 0.02, side: THREE.DoubleSide
    });
    if (buildingBand === 'far') {
      capMat = new THREE.MeshLambertMaterial({ color: '#8a9098', side: THREE.DoubleSide });
    }
    [-1, 1].forEach(function (s) {
      var cap = prep(new THREE.Mesh(new THREE.CircleGeometry(R, 20, 0, Math.PI), capMat));
      cap.position.set(0, H, s * (D + 0.8) / 2);
      if (s < 0) cap.rotation.y = Math.PI;
      g.add(cap);
    });
    /* big ribbed door on +Z; the ribs stay in every band (dropping them
     * measured as a visible pop at 150 m) */
    g.add(box(16, 5.5, 0.2, mat('#5a6068', 0.5), 0, 0, D / 2 + 0.1));
    for (var i = -3; i <= 3; i++) {
      g.add(box(0.25, 5.5, 0.1, mat('#3a4048', 0.5), i * 2.2, 0, D / 2 + 0.22));
    }
    g.add(facePlane(8, 1.4, signMat('HANGAR', '#2f3a5a', '#f5f0e0'), 0, 6.2, D / 2 + 0.07));
    /* small strip marker in front on +Z (outside the footprint), close
     * enough to read as the runway at the hangar opening; only the
     * painted dashes and threshold stripes are dropped in the far band
     * (grazing-angle ground paint, sub-pixel height at 150 m) — the
     * windsock and pole stay (dropping them measured as a visible pop) */
    var sz = D / 2 + 6.5;
    g.add(groundPlane(44, 9, mat('#3a3a3e', 0.95), 0, 0.02, sz));
    if (band !== 'far') {
      for (var k = -4; k <= 4; k++) {
        g.add(groundPlane(2.2, 0.35, mat('#f0f0e8', 0.6), k * 4.6, 0.03, sz));
      }
      [-1, 1].forEach(function (s) {
        for (var j = -2; j <= 2; j++) {
          g.add(groundPlane(1.2, 0.5, mat('#f0f0e8', 0.6), s * 20, 0.03, sz + j * 1.4));
        }
      });
    }
    g.add(cyl(0.08, 4, mat('#888888', 0.5), -20, 0, sz - 6, 6));
    var sock = prep(new THREE.Mesh(
      new THREE.ConeGeometry(0.5, 1.6, 8, 1, true), mat('#e08a2e', 0.6)
    ));
    sock.rotation.z = -Math.PI / 2;
    sock.position.set(-19.2, 3.8, sz - 6);
    g.add(sock);
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.strip = { x: 44, z: 9, offsetZ: sz };
    return g;
  }

  function clinic() {
    return tintPaleBuilding(buildingLOD('clinic', clinicLevel));
  }

  function clinicLevel(band) {
    var g = new THREE.Group();
    g.name = 'clinic';
    var W = 18, D = 14, H = 7;
    g.add(buildingBox(W, H, D, '#f0eee6', { bay: 3.2 }));
    g.add(box(W + 0.4, 0.5, D + 0.4, mat('#c8c4b8', 0.8), 0, H, 0));
    /* red cross sign on +X (the x=100 road side) above the door */
    var xCv = makeCanvas(128, 128, function (c, w, h) {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#d93a3a';
      c.fillRect(w * 0.40, h * 0.15, w * 0.20, h * 0.70);
      c.fillRect(w * 0.15, h * 0.40, w * 0.70, h * 0.20);
    });
    if (xCv) {
      var xm;
      if (buildingBand === 'far') {
        xm = new THREE.MeshLambertMaterial({ map: texFrom(xCv) });
      } else {
        xm = new THREE.MeshStandardMaterial({ map: texFrom(xCv), roughness: 0.6, metalness: 0.02 });
      }
      var cross = facePlane(3.4, 3.4, xm, W / 2 + 0.07, 5.2, 0);
      cross.rotation.y = Math.PI / 2;
      g.add(cross);
    }
    g.add(door(2.4, 2.8, '#4a6a8a', '+x', W, D, 0));
    g.add(box(2.2, 0.3, 5, mat('#d8d4c8', 0.7), W / 2 + 1.1, 3.4, 0));
    [[W / 2 + 2, -2], [W / 2 + 2, 2]].forEach(function (p) {
      g.add(cyl(0.12, 3.4, mat('#9a968c', 0.6), p[0], 0, p[1], 6));
    });
    /* threshold plate in front of the door slab (which ends at
       W/2+0.12): low and shallow so the door reads on the ground line
       (plan addendum 41) */
    g.add(box(0.5, 0.06, 3, mat('#b8b4a8', 0.8), W / 2 + 0.37, 0, 0));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+x';
    g.userData.overhang = { doorCanopy: 2.2 };
    return g;
  }

  var HOUSE_WALLS = ['#e8d8b8', '#c8d8e8', '#d8e8c8', '#e8c8c8', '#d8d0c0', '#c8c8d8'];
  var HOUSE_ROOFS = ['#8a4a3a', '#5a5a62', '#6a4a2a', '#3a5a3a', '#7a3a3a'];

  function hashVariant(v) {
    var s = String(v === undefined ? 0 : v);
    var hsh = 0;
    for (var i = 0; i < s.length; i++) {
      hsh = (hsh * 31 + s.charCodeAt(i)) >>> 0;
    }
    return hsh;
  }

  function house(variant, heightM) {
    var lod = buildingLOD('house', function (band) {
      return houseLevel(variant, heightM, band);
    });
    var renderer = RC.core && RC.core.renderer;
    if (renderer && renderer.shadowMap.enabled) lightWindows(lod, variant);
    return lod;
  }

  /* One emission mask per house, shared by all detail levels. Match the
     glass inside each 64 px facade bay at half resolution. */
  function lightWindows(lod, variant) {
    var seed = hashVariant(variant);
    var canvas = makeCanvas(128, 128, function (ctx) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 128, 128);
      for (var i = 0; i < 16; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        if (seed % 5 >= 2) continue;
        ctx.fillStyle = seed % 2 ? '#ffd69a' : '#e8aa66';
        ctx.fillRect((i % 4) * 32 + 8, Math.floor(i / 4) * 32 + 6, 16, 18);
      }
    });
    if (!canvas) return;
    var mask = texFrom(canvas);
    mask.wrapS = mask.wrapT = THREE.RepeatWrapping;
    lod.traverse(function (mesh) {
      if (!mesh.isMesh || !mesh.material.map) return;
      var m = mesh.material;
      mask.repeat.copy(m.map.repeat).multiplyScalar(m.map.image.width / 256);
      m.emissiveMap = mask;
      m.emissive.setHex(0xffffff);
      m.emissiveIntensity = 0;
      mesh.onBeforeRender = function () {
        var phase = RC.daycycle && RC.daycycle.phase;
        if (!phase) return;
        m.emissiveIntensity = phase.from === 'night' ? 1 - phase.blend :
          phase.to === 'night' ? phase.blend : 0;
      };
    });
  }

  /* BoxGeometry orders faces +X, -X, +Y, -Y, +Z, -Z. All four walls
   * share one window tile. Bake their horizontal bay counts into UVs
   * and leave the common vertical repeat on the texture. The plain top
   * and bottom can then join the other plain parts in mergeStaticParts. */
  function addHouseWalls(g, w, h, d, wall, base) {
    var bay = 3;
    var facade = facadeMat(bay, h, wall, { bay: bay });
    var geo = new THREE.BoxGeometry(w, h - base, d);
    geo.clearGroups();
    var plain = geo.clone();
    var indices = geo.index.array;
    plain.setIndex(new THREE.BufferAttribute(indices.slice(12, 24), 1));
    geo.setIndex(Array.from(indices.slice(0, 12)).concat(Array.from(indices.slice(24))));
    var uv = geo.attributes.uv;
    for (var i = 0; i < uv.count; i++) {
      var width = i < 8 ? d : w;
      uv.setX(i, uv.getX(i) * Math.max(1, Math.round(width / bay)));
    }
    geo.translate(0, (h + base) / 2, 0);
    plain.translate(0, (h + base) / 2, 0);
    g.add(prep(new THREE.Mesh(geo, facade)));
    g.add(prep(new THREE.Mesh(plain, mat(wall, 0.8))));
  }

  function houseLevel(variant, heightM, band) {
    var hsh = hashVariant(variant);
    var W = 10 + (hsh % 3) * 2;
    var D = 8 + ((hsh >> 3) % 3) * 2;
    /* Optional explicit wall height (placement data uses it for the
       sec.7 start-area override, low houses 6-10 m); default keeps the
       deterministic 5-7 m range. */
    var H = heightM || 5 + ((hsh >> 6) % 3);
    var wall = HOUSE_WALLS[(hsh >> 9) % HOUSE_WALLS.length];
    var roofC = HOUSE_ROOFS[(hsh >> 12) % HOUSE_ROOFS.length];
    var alongX = ((hsh >> 15) % 2) === 0;
    var g = new THREE.Group();
    g.name = 'house';
    /* A low masonry plinth brings the ground-floor sills clear of the
       lawn without raising the threshold or changing the roof height. */
    var base = 0.28;
    g.add(box(W + 0.1, base, D + 0.1, mat('#ada99f', 0.85), 0, 0, 0));
    addHouseWalls(g, W, H, D, wall, base);
    var rise = 2.2 + ((hsh >> 17) % 2) * 0.8;
    var roof = gableRoof(W, D, rise, mat(roofC, 0.7), alongX);
    /* Wall-coloured gable ends leave a narrow fascia under the tiles. */
    var half = (alongX ? D : W) / 2;
    var end = (alongX ? W : D) / 2 + 0.315;
    var ends = new THREE.BufferGeometry();
    ends.setAttribute('position', new THREE.Float32BufferAttribute([
      -half, 0, end, half, 0, end, 0, rise - 0.18, end,
      half, 0, -end, -half, 0, -end, 0, rise - 0.18, -end
    ], 3));
    ends.computeVertexNormals();
    var siding = prep(new THREE.Mesh(ends, mat(wall, 0.8)));
    siding.rotation.y = roof.rotation.y;
    siding.position.y = H;
    g.add(siding);
    roof.position.y = H;
    g.add(roof);
    /* odd bay count: the door stands in the middle window's bay */
    var bays = Math.max(1, Math.round(W / 3));
    if (bays % 2) {
      var floorH = (H - base) / Math.max(1, Math.round(H / 3));
      g.add(box(W / bays * 0.66, floorH * 0.88, 0.04, mat(wall, 0.8), 0, base + floorH * 0.07, D / 2 + 0.01));
    }
    g.add(door(1.2, 2.2, '#5a4a3a', '+z', W, D, 0));
    if ((hsh >> 19) % 2 === 0) {
      g.add(box(0.8, 1.8, 0.8, mat('#8a5a4a', 0.8), W / 4, H + 1, -D / 4));
      g.add(box(1, 0.14, 1, mat('#69635f', 0.8), W / 4, H + 2.8, -D / 4));
    }
    /* threshold plate in front of the door slab (which ends at
       D/2+0.12): low and shallow so the door reads on the ground
       line — the old 1 m deep step hid the door's bottom 0.2 m and
       read as a floating door (plan addendum 41) */
    g.add(box(1.6, 0.06, 0.5, mat('#b8b4a8', 0.8), 0, 0, D / 2 + 0.37));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.variant = variant;
    mergeStaticParts(g);
    return g;
  }

  models.buildings = {
    hospital: hospital,
    shop: shop,
    blueHouse: blueHouse,
    station: station,
    airportHangar: airportHangar,
    clinic: clinic,
    house: house,
    tintPaleBuilding: tintPaleBuilding,
    setNight: setNight
  };
})();
