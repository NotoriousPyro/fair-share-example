/* Shared glass impact decal. A dark fracture edge beside a bright glint
 * keeps the cracks visible across both tint and sky reflections. */
window.RC = window.RC || {};
RC.glassCrack = (function () {
  'use strict';
  var map = null;

  function texture() {
    if (map) return map;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    var ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.translate(128, 128);
    ctx.lineCap = 'round';
    var seed = 1701;

    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    function fracture(points, width) {
      for (var pass = 0; pass < 2; pass++) {
        var offset = pass ? 0.4 : -0.4;
        ctx.strokeStyle = pass ? 'rgba(232,249,255,0.96)' : 'rgba(9,24,33,0.82)';
        for (var n = 1; n < points.length; n++) {
          var start = points[n - 1], end = points[n];
          ctx.beginPath();
          ctx.moveTo(start.x + offset, start.y + offset);
          ctx.lineTo(end.x + offset, end.y + offset);
          ctx.lineWidth = width * (1.3 - n / points.length);
          ctx.stroke();
        }
      }
    }

    function step(p, angle, length) {
      return { x: p.x + length * Math.cos(angle), y: p.y + length * Math.sin(angle) };
    }

    var rays = [];
    for (var i = 0; i < 14; i++) {
      var angle = (i + random() * 0.7) * Math.PI / 7;
      var ray = [{ x: 0, y: 0 }];
      var length = 43 + random() * 69;
      for (var j = 1; j <= 12; j++) {
        var p = step(ray[j - 1], angle + (random() - 0.5) * 0.95, length * j / 78);
        ray.push(p);
        if (j >= 5 && j <= 10 && random() < 0.45) {
          var fork = angle + (random() < 0.5 ? -1 : 1) * (0.4 + random() * 0.5);
          var bend = step(p, fork, 5 + random() * 9);
          fracture([p, bend, step(bend, fork + random() - 0.5, 5 + random() * 14)], 0.75);
        }
      }
      fracture(ray, 1 + random() * 0.7);
      rays.push(ray);
    }

    /* Broken arcs between neighbouring fractures and crushed glass at the hit. */
    rays.forEach(function (ray, index) {
      var next = rays[(index + 1) % rays.length];
      for (var k = 3; k <= 8; k += 2) {
        if (k > 3 && random() < 0.48) continue;
        var a = ray[k], b = next[k];
        var mid = step({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, random() * Math.PI * 2, k * 0.7);
        fracture([a, mid, b], 1);
      }
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ray[3].x, ray[3].y);
      ctx.lineTo(next[3].x, next[3].y);
      ctx.fillStyle = 'rgba(209,235,242,' + (0.3 + random() * 0.65) + ')';
      ctx.fill();
    });

    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  return { texture: texture };
})();
