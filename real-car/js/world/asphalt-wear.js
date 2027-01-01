/* Real Car — js/world/asphalt-wear.js: what years do to a road. Cracks, tar
 * seals and repaired utility cuts, laid over the asphalt by world position,
 * so that they run on across its 8 m tiles and do not come round with them.
 *
 * RC.asphaltWear.apply(material)  adds the wear to a road's standard material
 * RC.asphaltWear.texture()        the shared picture: r cracks, g tar seals,
 *                                 b the height of the embedded stones
 * Same seed, same picture. Loads before the world is built. */
window.RC = window.RC || {};
RC.asphaltWear = (function () {
  'use strict';

  var made = null;

  function source(seed) {
    var state = seed >>> 0;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  /* strokes on black, wrapped over the edges */
  function layer(size, draw) {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    var g = canvas.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, size, size);
    g.lineCap = g.lineJoin = 'round';
    draw(function (points, width, grey) {
      g.strokeStyle = 'rgb(' + grey + ',' + grey + ',' + grey + ')';
      g.lineWidth = width;
      for (var ox = -1; ox <= 1; ox++) {
        for (var oy = -1; oy <= 1; oy++) {
          g.beginPath();
          points.forEach(function (p, i) {
            g[i ? 'lineTo' : 'moveTo'](p[0] + ox * size, p[1] + oy * size);
          });
          g.stroke();
        }
      }
    });
    return g.getImageData(0, 0, size, size).data;
  }

  /* a ragged line from (x, y), heading a, n steps */
  function wander(random, x, y, a, n, step, bend) {
    var points = [[x, y]], turn = a;
    for (var i = 0; i < n; i++) {
      turn += (random() - 0.5) * bend + (a - turn) * 0.25;
      x += Math.cos(turn) * step;
      y += Math.sin(turn) * step;
      points.push([x, y]);
    }
    return points;
  }

  function texture() {
    if (made) return made;
    var size = RC.core && RC.core.weak ? 512 : 1024, k = size / 1024;
    var random = source(1307);
    var cracks = layer(size, function (stroke) {
      for (var i = 0; i < 38; i++) {
        var line = wander(random, random() * size, random() * size, random() * 6.283,
          8 + Math.floor(random() * 16), 11 * k, 1.5);
        stroke(line, Math.max(1, 2.2 * k), 255);
        for (var j = 3; j < line.length - 2; j += 3 + Math.floor(random() * 4)) {
          var from = line[j], next = line[j + 1];
          var a = Math.atan2(next[1] - from[1], next[0] - from[0]) + (random() < 0.5 ? -1 : 1) * (0.7 + random() * 0.7);
          stroke(wander(random, from[0], from[1], a, 3 + Math.floor(random() * 7), 8 * k, 1.6),
            Math.max(1, 1.3 * k), 190);
        }
      }
    });
    /* long seals poured into old joints: wider, smoother, fewer */
    var seals = layer(size, function (stroke) {
      for (var i = 0; i < 14; i++) {
        var a = (i % 3 ? 0 : Math.PI / 2) + (random() - 0.5) * 0.3;
        stroke(wander(random, random() * size, random() * size, a, 10 + Math.floor(random() * 24), 17 * k, 0.8),
          (3.5 + random() * 3) * k, 255);
      }
    });
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    var g = canvas.getContext('2d'), image = g.createImageData(size, size), data = image.data;
    for (var i = 0; i < data.length; i += 4) {
      data[i] = cracks[i];
      data[i + 1] = seals[i];
      data[i + 3] = 255;
    }
    g.putImageData(image, 0, 0);
    /* the stones in the surface, small domes of one or two centimetres */
    g.globalCompositeOperation = 'lighter';
    for (var n = 0; n < size * size / 55; n++) {
      g.fillStyle = 'rgb(0,0,' + Math.floor(60 + random() * 190) + ')';
      g.beginPath();
      g.arc(random() * size, random() * size, (1 + random() * 2) * k, 0, 6.283);
      g.fill();
    }
    made = new THREE.CanvasTexture(canvas);
    made.name = 'asphalt-wear';
    made.wrapS = made.wrapT = THREE.RepeatWrapping;
    var caps = RC.core && RC.core.renderer && RC.core.renderer.capabilities;
    if (caps && caps.getMaxAnisotropy) made.anisotropy = caps.getMaxAnisotropy();
    return made;
  }

  var VERTEX = 'varying vec2 vWearAt;\n';

  /* Metres on the ground throughout. Every patch lies inside a cell of its
     own, so none is cut off; the age of a stretch changes over some 60 m. */
  var HEAD = [
    'varying vec2 vWearAt;',
    'uniform sampler2D wearMap;',
    'float wearHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }',
    'float wearNoise(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(wearHash(i), wearHash(i + vec2(1.0, 0.0)), f.x),',
    '    mix(wearHash(i + vec2(0.0, 1.0)), wearHash(i + vec2(1.0, 1.0)), f.x), f.y);',
    '}',
    ''
  ].join('\n');

  var COLOUR = [
    '#include <map_fragment>',
    'vec2 wearP = vWearAt;',
    'float wearAge = smoothstep(0.34, 0.66, wearNoise(wearP / 57.0) * 0.75 + wearNoise(wearP / 19.0 + 7.0) * 0.25);',
    'float wearCrack = texture2D(wearMap, wearP / 23.0).r',
    '  * smoothstep(0.2, 0.75, wearNoise(wearP / 9.0 + 3.0) + wearAge * 0.45) * wearAge;',
    'float wearSeal = smoothstep(0.25, 0.75, texture2D(wearMap, wearP.yx / 37.0 + 0.37).g)',
    '  * smoothstep(0.3, 0.5, wearNoise(wearP / 13.0 + 11.0)) * wearAge;',
    'float wearStone = texture2D(wearMap, wearP / 5.3).b;',
    /* a cut for pipes or cable: a long narrow trench, or a squarer patch */
    'vec2 wearCell = floor(wearP / 13.0), wearIn = wearP - wearCell * 13.0;',
    'float wearPick = wearHash(wearCell + 17.0), wearEdge = 9.0;',
    'if (wearPick < 0.14 + wearAge * 0.3) {',
    '  float turn = step(0.5, wearHash(wearCell + 5.0)), trench = step(wearHash(wearCell + 9.0), 0.55);',
    '  vec2 half_ = mix(vec2(0.8 + wearHash(wearCell + 2.0) * 1.3, 0.6 + wearHash(wearCell + 3.0) * 0.9),',
    '    vec2(2.5 + wearHash(wearCell + 2.0) * 3.0, 0.28 + wearHash(wearCell + 3.0) * 0.2), trench);',
    '  half_ = mix(half_, half_.yx, turn);',
    '  vec2 room = vec2(13.0) - 2.0 * half_ - 0.6;',
    '  vec2 off = wearIn - (half_ + 0.3 + room * vec2(wearHash(wearCell + 21.0), wearHash(wearCell + 31.0)));',
    '  vec2 q = abs(off) - half_;',
    '  wearEdge = max(q.x, q.y) + (wearNoise(wearP * 5.0) - 0.5) * 0.09 + (wearNoise(wearP * 17.0) - 0.5) * 0.04;',
    '}',
    /* lines thinner than a pixel go over to their average, not to a shimmer */
    'float wearSoft = max(fwidth(wearEdge), 0.012);',
    'float wearFar = 1.0 - smoothstep(0.02, 0.12, length(fwidth(wearP)));',
    'float wearPatch = wearEdge < 8.0 ? 1.0 - smoothstep(-wearSoft, wearSoft, wearEdge) : 0.0;',
    'float wearJoin = wearEdge < 8.0 ? (1.0 - smoothstep(0.025, 0.025 + wearSoft * 2.0, abs(wearEdge))) * min(1.0, 0.05 / wearSoft) : 0.0;',
    'wearCrack *= 1.0 - wearPatch;',
    'wearSeal *= 1.0 - wearPatch;',
    /* new surface is dark-even and smooth; old has faded, its stones bare */
    'diffuseColor.rgb *= mix(1.1, 0.96, wearAge) * (1.0 + (wearStone - 0.22) * mix(0.18, 0.7, wearAge) * wearFar * (1.0 - wearPatch));',
    'diffuseColor.rgb *= 1.0 + (wearNoise(wearP / 2.7) - 0.5) * 0.16 * wearAge;',
    'float wearTone = wearHash(wearCell + 41.0) < 0.7 ? 0.68 : 1.2;',
    'diffuseColor.rgb *= mix(1.0, wearTone * (1.0 + (texture2D(wearMap, wearP / 3.1 + 0.5).b - 0.22) * 0.55 * wearFar), wearPatch);',
    'diffuseColor.rgb *= 1.0 - 0.72 * wearCrack;',
    'diffuseColor.rgb *= 1.0 - 0.68 * max(wearSeal, wearJoin);',
    /* the height of it all, in metres */
    'float wearHigh = wearStone * 0.004 * wearFar - wearCrack * 0.008 + wearSeal * 0.003 + wearJoin * 0.003 - wearPatch * 0.004;',
    ''
  ].join('\n');

  var ROUGH = '#include <roughnessmap_fragment>\nroughnessFactor -= 0.3 * max(wearSeal, wearJoin);';

  var NORMAL = [
    '#include <normal_fragment_maps>',
    '{',
    '  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);',
    '  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);',
    '  float det = dot(sx, r1);',
    '  vec3 slope = sign(det) * (dFdx(wearHigh) * r1 + dFdy(wearHigh) * r2);',
    '  normal = normalize(abs(det) * normal - slope * wearFar);',
    '}'
  ].join('\n');

  function apply(material) {
    var map = texture();
    material.onBeforeCompile = function (shader) {
      shader.uniforms.wearMap = { value: map };
      shader.vertexShader = VERTEX + shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nvWearAt = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = HEAD + shader.fragmentShader
        .replace('#include <map_fragment>', COLOUR)
        .replace('#include <roughnessmap_fragment>', ROUGH)
        .replace('#include <normal_fragment_maps>', NORMAL);
    };
    material.customProgramCacheKey = function () { return 'asphalt-wear'; };
    return material;
  }

  return { apply: apply, texture: texture };
})();
