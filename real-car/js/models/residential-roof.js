/* Real Car — js/models/residential-roof.js: binds the drawn pitched roof of a
 * house to the rafter sections of models/residential-rafters.js. Reads the
 * authored slope off the drawn roof once, gives the notch that cuts a
 * released section out of it, and builds that section's debris with the
 * authored tilt, thickness and colour, so a roof comes apart in the pieces
 * it stands in and never as a second whole roof.
 *
 * RC.models.residentialRoof.sampler(body, eaves) -> (x, z) -> height or null
 * .slope(body, heightAt, eaves) -> { ridge, eaves,
 *   rise, high, heightAt } or null when the roof is flat or absent
 * .box(section, slope) -> [x0, x1, y0, y1, z0, z1] cutting the section out
 * .debris(section, slope, colour) -> BufferGeometry of the section's rafters,
 *   ridge and boarding, tilted as drawn, coloured by vertex */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.residentialRoof = (function () {
  'use strict';

  var TIMBER = '#d9b184';

  /* The drawn roof, read once: (x, z) -> its highest surface above the
     eaves, in the building's frame, or null. Reads triangles whichever way
     they are wound, so any authored roof answers. */
  function sampler(body, eaves) {
    body.updateWorldMatrix(true, true);
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert(), m = new THREE.Matrix4();
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), faces = [];
    body.traverse(function (o) {
      if (!o.isMesh || o.userData.ruin || !o.geometry.attributes.position) return;
      var pos = o.geometry.attributes.position, index = o.geometry.index;
      var count = index ? index.count : pos.count;
      m.multiplyMatrices(toBody, o.matrixWorld);
      for (var i = 0; i + 2 < count; i += 3) {
        [a, b, c].forEach(function (v, k) {
          v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(m);
        });
        if (Math.max(a.y, b.y, c.y) > eaves + 0.2) {
          faces.push([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z]);
        }
      }
    });
    return function (x, z) {
      var high = null;
      for (var i = 0; i < faces.length; i++) {
        var f = faces[i];   /* [ax, ay, az, bx, by, bz, cx, cy, cz] */
        var den = (f[5] - f[8]) * (f[0] - f[6]) + (f[6] - f[3]) * (f[2] - f[8]);
        if (Math.abs(den) < 1e-9) continue;               /* a vertical face */
        var u = ((f[5] - f[8]) * (x - f[6]) + (f[6] - f[3]) * (z - f[8])) / den;
        var v = ((f[8] - f[2]) * (x - f[6]) + (f[0] - f[6]) * (z - f[8])) / den;
        var w = 1 - u - v;
        if (u < -0.001 || v < -0.001 || w < -0.001) continue;
        var y = u * f[1] + v * f[4] + w * f[7];
        if (high === null || y > high) high = y;
      }
      return high;
    };
  }

  function slope(body, heightAt, eaves) {
    var size = body.userData.size;
    var X = size.x / 2 - 0.3, Z = size.z / 2 - 0.3;
    var high = -Infinity, low = Infinity, pts = [];
    for (var x = -X; x <= X; x += 0.5) {
      for (var z = -Z; z <= Z; z += 0.5) {
        var y = heightAt(x, z);
        if (y === null || y === undefined) continue;
        if (y > high) high = y;
        if (y < low) low = y;
        pts.push([x, z, y]);
      }
    }
    var foot = eaves;
    if (!pts.length || high - foot < 0.3) return null;   /* flat, or no roof read */
    var top = pts.filter(function (p) { return p[2] > high - 0.15; });
    var spread = function (k) {
      var v = top.map(function (p) { return p[k]; });
      return Math.max.apply(null, v) - Math.min.apply(null, v);
    };
    return { ridge: spread(0) >= spread(1) ? 'x' : 'z', eaves: foot,
      rise: high - foot, high: high, heightAt: heightAt };
  }

  /* The notch that cuts a released section out of the drawn roof: its
     footprint, from just under the eaves to just over the ridge. */
  function box(section, slope) {
    var b = section.box;
    return [b[0], b[1], slope.eaves - 0.05, slope.high + 0.25, b[2], b[3]];
  }

  /* One box, tilted about the ridge axis and set at its place, appended to
     the growing geometry with a flat colour. */
  function append(pos, nor, col, css, w, h, d, x, y, z, tilt, axis) {
    var geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    if (tilt) {
      var q = new THREE.Quaternion().setFromAxisAngle(
        axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1), tilt);
      geo.applyQuaternion(q);
    }
    geo.translate(x, y, z);
    var p = geo.attributes.position.array, n = geo.attributes.normal.array;
    var c = new THREE.Color(css);
    for (var i = 0; i < p.length; i += 3) {
      pos.push(p[i], p[i + 1], p[i + 2]);
      nor.push(n[i], n[i + 1], n[i + 2]);
      col.push(c.r, c.g, c.b);
    }
    geo.dispose();
  }

  function debris(section, slope, colour) {
    var pos = [], nor = [], col = [];
    section.parts.forEach(function (p) {
      var b = p.box;
      var x = (b[0] + b[1]) / 2, y = (b[2] + b[3]) / 2, z = (b[4] + b[5]) / 2;
      if (p.kind === 'board') {
        /* the boarding as a slab lying on the slope, its own thickness */
        append(pos, nor, col, colour, b[1] - b[0], p.thick || 0.14, b[5] - b[4],
          x, y, z, p.tilt, p.axis);
      } else if (p.kind === 'rafter') {
        /* the rafter at its true slope length, not its bounding box */
        var across = p.axis === 'x' ? b[5] - b[4] : b[1] - b[0];
        var rise = b[3] - b[2];
        var len = Math.hypot(across, rise);
        if (p.axis === 'x') {
          append(pos, nor, col, TIMBER, b[1] - b[0], 0.15, len, x, y, z, p.tilt, p.axis);
        } else {
          append(pos, nor, col, TIMBER, len, 0.15, b[5] - b[4], x, y, z, p.tilt, p.axis);
        }
      } else {
        append(pos, nor, col, TIMBER, b[1] - b[0], b[3] - b[2], b[5] - b[4],
          x, y, z, 0, p.axis);
      }
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }

  return { slope: slope, sampler: sampler, box: box, debris: debris };
})();
