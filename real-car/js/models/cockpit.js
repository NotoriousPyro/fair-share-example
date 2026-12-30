/* Real Car — cockpit interior model (asset file, see plan.md addendum 2).
 *
 * RC.models.cockpit = { dashboard(), wheel(), seat(), frame() }
 *
 * All parts are built in interior coordinates, in meters, +Y up, and the
 * driver looks towards -Z (north). The driver sits on the LEFT side of the
 * cabin: every driver-side part pre-offsets its geometry by DRIVER_X
 * inside its group, so the group origin stays the shared interior origin
 * (consumers place all parts at one point, and car.js shifts a seat clone
 * +0.56 to make the passenger seat, which lands at +0.28). The driver-eye
 * camera sits at about (DRIVER_X, 1.2, 0) looking -Z (tuning
 * camera.cockpitEye); the interior origin is y = 0 and the floor pan
 * top built into frame() (y = 0.04) is the visual floor the seat rails
 * rest on. Add the four returned groups
 * to one root placed at the car's interior origin and the interior lands
 * around that camera.
 *
 * Conventions: classic script, self-registers on window.RC, touches THREE
 * only inside function bodies (script order never matters), no external
 * images or audio. userData.size = {x, z, height} in meters (extents
 * along X, Z and Y). userData.doorSide is N/A (no entrance). frame()
 * also closes the cabin: door cards with armrests below the side
 * windows (sill caps, roof rails, B-pillars and vent fillers frame the
 * open window band, as in a real car) and a rear parcel shelf, bulkhead,
 * C-pillars and header behind the seats. The cabin floor pan is a dark
 * carpet slab at y 0..0.04, x +/-0.86, z -1.25..0.96, spanning the
 * footwell under both seats so the seat rails rest on it; frame() keeps
 * its nominal ring size in userData.size and records the measured
 * excess per axis (Box3 span minus size) in userData.overhang.
 * Materials are created per call
 * (the lambert/glow helpers inside the factories), so tint/dispose
 * stays per instance.
 * wheel() exposes the spinning part as userData.wheel (rotate its
 * .rotation.z to steer).
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.cockpit = (function () {
  'use strict';

  /* Driver-side x offset: the left seat of the cabin (cab half width is
     0.85, seat width 0.53, so -0.28 leaves room for the passenger seat
     at +0.28 and both door sills). Driver-side parts pre-offset their
     geometry by this inside their group so the group origin stays the
     shared interior origin. */
  var DRIVER_X = -0.28;
  var DIAL_R = 0.066;

  function lambert(color, emissive, emissiveIntensity) {
    var m = new THREE.MeshLambertMaterial({ color: color });
    if (emissive) {
      m.emissive = new THREE.Color(emissive);
      m.emissiveIntensity = emissiveIntensity || 1;
    }
    return m;
  }

  function box(w, h, d, material, x, y, z) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x || 0, y || 0, z || 0);
    return mesh;
  }

  function disc(radius, material, x, y, z) {
    var mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), material);
    mesh.position.set(x || 0, y || 0, z || 0);
    return mesh;
  }

  /* Canvas-generated texture helpers (no external images - file:// rule),
     same idiom as js/models/street.js. */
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

  /* Printed dial face: marks and numbers on the same sweep the needle
     uses (2.3 rad at 0, clockwise to -2.3 at max). */
  function dialFace(radius, max, step, sub, unit, redFrom) {
    var tex = makeCanvas(256, 256, function (ctx) {
      ctx.fillStyle = '#05070a';
      ctx.fillRect(0, 0, 256, 256);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var n = Math.round(max / step) * sub;
      for (var i = 0; i <= n; i++) {
        var v = i * step / sub, a = 2.3 - v / max * 4.6;
        if (v > max) break;
        var x = -Math.sin(a), y = -Math.cos(a), big = i % sub === 0;
        ctx.strokeStyle = redFrom !== undefined && v >= redFrom ? '#ff4a3c' : '#e8eef4';
        ctx.lineWidth = big ? 5 : 2.5;
        ctx.beginPath();
        ctx.moveTo(128 + x * 116, 128 + y * 116);
        ctx.lineTo(128 + x * (big ? 98 : 106), 128 + y * (big ? 98 : 106));
        ctx.stroke();
        if (big) {
          ctx.fillStyle = '#e8eef4';
          ctx.font = 'bold 24px sans-serif';
          ctx.fillText(String(v), 128 + x * 77, 128 + y * 77);
        }
      }
      ctx.fillStyle = '#9fb0c0';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(unit, 128, 196);
    });
    if (!tex) return lambert(0x05070a);
    var t = texFrom(tex);
    return new THREE.MeshLambertMaterial({
      map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.6
    });
  }

  /* One round gauge facing +Z (towards the driver): dark face, emissive
     ring, emissive needle on a pivot, center dot. */
  function gauge(radius, needleAngle, ringColor, face) {
    var g = new THREE.Group();
    g.add(disc(radius, face, 0, 0, 0));
    var ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, radius * 0.03, 8, 40),
      lambert(0x0a0d12, ringColor, 0.9)
    );
    ring.position.z = 0.002;
    g.add(ring);
    var pivot = new THREE.Group();
    pivot.add(
      box(radius * 0.07, radius * 0.8, 0.004, lambert(0x1a0d05, 0xff7a3c, 1.0), 0, radius * 0.36, 0.004)
    );
    pivot.rotation.z = needleAngle;
    g.add(pivot);
    g.add(disc(radius * 0.1, lambert(0x111111, 0xcccccc, 0.7), 0, 0, 0.005));
    g.userData.needle = pivot;   /* car.js drives it via updateGauges */
    return g;
  }

  /* Dashboard: full-width dash with a top pad, an instrument binnacle with
     two live emissive gauges (speedo, tach - needles driven every frame
     via userData.updateGauges) and a parking-brake telltale, plus a live canvas
     odometer between the dials (pre-offset to the driver side,
     DRIVER_X, so the cluster sits in front of the driver seat), a center
     stack with an emissive screen, air vents and a passenger airbag
     seam. The driver faces -Z, so the dash body sits at negative z and
     its faces look back towards +Z. Driver-facing surface at z = -0.68,
     about 0.68 m from the eye. */
  function dashboard() {
    var g = new THREE.Group();
    g.name = 'cockpit-dashboard';

    var body = lambert(0x2a2d33);
    var lower = lambert(0x232629);
    var pad = lambert(0x212429);

    /* upper dash: y 0.76..0.98, driver-facing surface at z = -0.68 */
    g.add(box(1.72, 0.22, 0.58, body, 0, 0.87, -0.97));
    /* top pad */
    g.add(box(1.72, 0.035, 0.52, pad, 0, 0.997, -0.98));
    /* trim line across the face */
    g.add(box(1.72, 0.012, 0.012, lambert(0x3a3d44), 0, 0.8, -0.676));
    /* lower panel, set back to leave footwell room: y 0.30..0.76 */
    g.add(box(1.72, 0.46, 0.27, lower, 0, 0.53, -1.095));

    /* instrument binnacle hood over the cluster, in front of the driver */
    var cluster = new THREE.Group();
    cluster.position.x = DRIVER_X;
    g.add(cluster);
    cluster.add(box(0.42, 0.05, 0.13, pad, 0, 1.051, -0.745));
    /* cluster face panel, slightly proud of the dash face */
    cluster.add(box(0.38, 0.15, 0.045, lambert(0x0b0d11), 0, 0.951, -0.6975));

    /* At least 220 km/h: with both engine tiers the car tops out near
       209 (tuning maxSpeed x1.16), and the cluster is built before any
       purchase, so the derived value alone would pin the needle at top
       speed. */
    var maxKmh = 220;
    if (RC.data && RC.data.tuning && RC.data.tuning.car &&
        RC.data.tuning.car.maxSpeed) {
      maxKmh = Math.max(220,
        Math.ceil(RC.data.tuning.car.maxSpeed * 3.6 / 20) * 20);
    }
    var speedo = gauge(DIAL_R, 2.3, 0x3fa9ff,
      dialFace(DIAL_R, maxKmh, maxKmh > 160 ? 40 : 20, 2, 'km/h'));
    speedo.position.set(-0.097, 0.95, -0.674);
    cluster.add(speedo);
    var tach = gauge(DIAL_R, 1.84, 0x3fa9ff,
      dialFace(DIAL_R, 7, 1, 2, 'x1000', 6));
    tach.position.set(0.097, 0.95, -0.674);
    cluster.add(tach);

    /* Parking brake: a circled P between two brake shoes. */
    var brakeFace = makeCanvas(128, 128, function (ctx) {
      ctx.lineWidth = 8;
      ctx.strokeStyle = ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(64, 64, 40, 0, Math.PI * 2);
      ctx.stroke();
      for (var side = 0; side < 2; side++) {
        ctx.beginPath();
        ctx.arc(64, 64, 57, side * Math.PI - 0.75, side * Math.PI + 0.75);
        ctx.stroke();
      }
      ctx.font = 'bold 70px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('P', 64, 89);
    });
    var brakeLamp;
    if (brakeFace) {
      brakeLamp = new THREE.MeshBasicMaterial({
        map: texFrom(brakeFace), transparent: true, color: 0x34383c
      });
      var symbol = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.036), brakeLamp);
      symbol.position.set(0, 0.948, -0.673);
      cluster.add(symbol);
    }

    /* odometer between the dials, above the brake lamp, where neither the
       hub nor the spokes reach: canvas digits on a dark backlit face, redrawn by updateGauges as the distance count changes */
    var odoCanvas = makeCanvas(224, 72, function () {});
    var odoCtx = odoCanvas ? odoCanvas.getContext('2d') : null;
    var odoTex = odoCanvas ? texFrom(odoCanvas) : null;
    var lastOdoInt = -1;
    function drawOdo(kmInt) {
      if (!odoCtx) return;
      odoCtx.fillStyle = '#05070a';
      odoCtx.fillRect(0, 0, 224, 72);
      odoCtx.fillStyle = '#ffb340';
      odoCtx.font = 'bold 58px monospace';
      odoCtx.textAlign = 'center';
      odoCtx.textBaseline = 'middle';
      odoCtx.fillText(('000000' + kmInt).slice(-6), 112, 25);
      odoCtx.font = 'bold 24px monospace';
      odoCtx.fillText('km', 112, 61);
      odoTex.needsUpdate = true;
    }
    drawOdo(0);
    lastOdoInt = 0;
    if (odoTex) {
      var odo = new THREE.Mesh(
        new THREE.PlaneGeometry(0.078, 0.025),
        new THREE.MeshLambertMaterial({
          map: odoTex,
          emissive: 0xffffff,
          emissiveMap: odoTex,
          emissiveIntensity: 0.55
        })
      );
      odo.position.set(0, 1.0, -0.674);
      cluster.add(odo);
    }

    /* Live instruments, called every frame from car.js update/reset
       (same idiom as the sedan's userData.updateLights): the needles
       track speed and rpm, the odometer tracks distance driven.
       Angles: rest positions are the build-time angles (speedo 2.3,
       tach 0.9 = idle); full scale sweeps clockwise to -2.3.
       RPM bounds mirror car.js IDLE_RPM/REDLINE_RPM (not exported). */
    var speedoNeedle = speedo.userData.needle;
    var tachNeedle = tach.userData.needle;
    g.userData.updateGauges = function (speedMps, rpm, odometerM) {
      if (brakeLamp) {
        var engaged = RC.car && RC.car.state && RC.car.state.handbrake;
        brakeLamp.color.setHex(engaged ? 0xff392e : 0x34383c);
      }
      updateMirror();
      var kmh = Math.abs(speedMps) * 3.6;
      speedoNeedle.rotation.z = 2.3 - Math.min(1, kmh / maxKmh) * 4.6;
      tachNeedle.rotation.z = 2.3 - Math.min(1, Math.max(0, rpm / 7000)) * 4.6;
      var kmInt = Math.floor(odometerM / 1000);
      if (kmInt !== lastOdoInt) {
        lastOdoInt = kmInt;
        drawOdo(kmInt);
      }
    };

    /* infotainment screen on the dash face, right of the wheel */
    g.add(box(0.36, 0.18, 0.02, lambert(0x0b0d11), 0.44, 0.87, -0.69));
    g.add(box(0.32, 0.14, 0.006, lambert(0x0a1420, 0x1f4f7a, 0.7), 0.44, 0.87, -0.678));

    /* air vents: two in the center dash between cluster and screen, one
       on the passenger side with its airbag seam, plus demister strips
       on the top pad below the windshield */
    var ventDark = lambert(0x0b0d11);
    var slatMat = lambert(0x3a3d44);
    function vent(x) {
      g.add(box(0.11, 0.065, 0.012, ventDark, x, 0.90, -0.675));
      g.add(box(0.095, 0.010, 0.014, slatMat, x, 0.885, -0.6735));
      g.add(box(0.095, 0.010, 0.014, slatMat, x, 0.915, -0.6735));
    }
    vent(0.05);
    vent(0.19);
    vent(0.72);
    g.add(box(0.26, 0.005, 0.005, slatMat, 0.72, 0.845, -0.6765));
    g.add(box(0.34, 0.006, 0.05, ventDark, -0.45, 1.016, -1.12));
    g.add(box(0.34, 0.006, 0.05, ventDark, 0.45, 1.016, -1.12));

    g.userData.size = { x: 1.72, z: 0.62, height: 0.79 };
    return g;
  }

  /* Steering wheel: rim, hub and three spokes on a spin group exposed as
     userData.wheel (rotate .rotation.z to steer), on a tilted column with
     a stalk towards the dash. Pre-offset to the driver side (DRIVER_X) so
     it sits in front of the driver seat, not the cabin center. Center at
     (DRIVER_X, 0.905, -0.52), low enough that the driver looks through the
     upper half of the rim at the whole cluster; spokes at 9, 3 and 6
     o'clock, below the dials. */
  function wheel() {
    var g = new THREE.Group();
    g.name = 'cockpit-wheel';

    var side = new THREE.Group();
    side.position.x = DRIVER_X;
    g.add(side);

    var column = new THREE.Group();
    column.position.set(0, 0.905, -0.52);
    column.rotation.x = -0.35;
    side.add(column);

    var spin = new THREE.Group();
    column.add(spin);

    var rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.19, 0.018, 12, 48),
      lambert(0x17181c)
    );
    spin.add(rim);

    var hubGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16);
    hubGeo.rotateX(Math.PI / 2);
    var hub = new THREE.Mesh(hubGeo, lambert(0x24262b));
    spin.add(hub);

    var spokeMat = lambert(0x9aa0a8);
    [-1, 1].forEach(function (s) {
      spin.add(box(0.15, 0.028, 0.018, spokeMat, s * 0.11, -0.008, 0.004));
    });
    spin.add(box(0.028, 0.15, 0.018, spokeMat, 0, -0.11, 0.004));

    spin.add(disc(0.03, lambert(0x1c1e22), 0, 0, 0.017));

    /* column stalk from the dash to the wheel */
    var stalkGeo = new THREE.CylinderGeometry(0.024, 0.03, 0.17, 12);
    var stalk = new THREE.Mesh(stalkGeo, lambert(0x1d1f24));
    stalk.position.set(0, 0.87, -0.6);
    stalk.rotation.x = 1.05;
    side.add(stalk);

    g.userData.wheel = spin;
    g.userData.size = { x: 0.42, z: 0.24, height: 0.4 };
    return g;
  }

  /* One seat, pre-offset to the driver side (DRIVER_X) with its origin on
     the floor: cushion, bolsters, reclined backrest with bolsters,
     headrest, rails. The group origin stays the shared interior origin, so
     car.js shifts a clone +0.56 in x to place the passenger seat (landing
     at +0.28). */
  function seat() {
    var g = new THREE.Group();
    g.name = 'cockpit-seat';

    var side = new THREE.Group();
    side.position.x = DRIVER_X;
    g.add(side);

    var fabric = lambert(0x26282e);
    var bolster = lambert(0x1e2025);

    side.add(box(0.5, 0.11, 0.5, fabric, 0, 0.465, 0.18));
    side.add(box(0.06, 0.13, 0.48, bolster, -0.235, 0.48, 0.18));
    side.add(box(0.06, 0.13, 0.48, bolster, 0.235, 0.48, 0.18));

    var back = new THREE.Group();
    back.position.set(0, 0.5, 0.43);
    back.rotation.x = 0.16;
    side.add(back);
    back.add(box(0.5, 0.6, 0.1, fabric, 0, 0.3, 0.02));
    back.add(box(0.06, 0.58, 0.11, bolster, -0.235, 0.3, 0.02));
    back.add(box(0.06, 0.58, 0.11, bolster, 0.235, 0.3, 0.02));
    back.add(box(0.26, 0.16, 0.09, fabric, 0, 0.7, 0.03));

    var railMat = lambert(0x3a3d44);
    side.add(box(0.04, 0.04, 0.55, railMat, -0.18, 0.06, 0.18));
    side.add(box(0.04, 0.04, 0.55, railMat, 0.18, 0.06, 0.18));

    g.userData.size = { x: 0.53, z: 0.85, height: 1.3 };
    return g;
  }

  /* Rear-view mirror. The glass starts with a painted road behind the
     car. On a real graphics card the view out of the rear window replaces
     it: a tiny picture, drawn only while the glass is on screen and at
     most MIRROR_HZ times a second. Software renderers keep the painting,
     a second pass would cost them too much. */
  var MIRROR_W = 256, MIRROR_H = 72, MIRROR_HZ = 15;
  var mirrorSeen = null;      /* glass drawn since the last update */
  var mirrorCam = null, mirrorTex = null, mirrorMat = null, mirrorAt = 0;

  function mirrorGlass(cabin) {
    var painted = makeCanvas(MIRROR_W, MIRROR_H, function (ctx, w, h) {
      var sky = ctx.createLinearGradient(0, 0, 0, h * 0.5);
      sky.addColorStop(0, '#7f9db6');
      sky.addColorStop(1, '#b4c4cf');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#5d7350';
      ctx.fillRect(0, h * 0.5, w, h * 0.5);
      function strip(color, x0, x1) {      /* x at the bottom edge */
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(w / 2, h * 0.48);
        ctx.lineTo(w / 2 + x0, h);
        ctx.lineTo(w / 2 + x1, h);
        ctx.fill();
      }
      strip('#8d9092', -118, 118);
      strip('#53575b', -96, 96);
      strip('#c9ccca', -3, 3);
    });
    var glass = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.07),
      painted ? new THREE.MeshLambertMaterial({ map: texFrom(painted) }) :
        lambert(0x35404c));
    glass.position.z = 0.0155;
    glass.userData.cabin = cabin;
    glass.onBeforeRender = function () { mirrorSeen = glass; };
    return glass;
  }

  /* Draws into a corner of the canvas and copies it from there, just
     before the frame itself is drawn over it: a render target would need
     a second build of every shader in view. */
  function updateMirror() {
    var glass = mirrorSeen;
    var r = RC.core && RC.core.renderer, scene = RC.core && RC.core.scene;
    if (!glass || !r || !scene || RC.core.weak !== false) return;
    var now = performance.now();
    if (now - mirrorAt < 1000 / MIRROR_HZ) return;
    mirrorAt = now;
    mirrorSeen = null;
    if (!mirrorCam) {
      mirrorCam = new THREE.PerspectiveCamera(11, MIRROR_W / MIRROR_H, 0.3, 260);
      mirrorTex = new THREE.FramebufferTexture(
        MIRROR_W, MIRROR_H, THREE.RGBAFormat);
      mirrorTex.minFilter = mirrorTex.magFilter = THREE.LinearFilter;
      /* the copy holds finished screen colors: show them as they are,
         left and right swapped */
      mirrorMat = new THREE.ShaderMaterial({
        uniforms: { view: { value: mirrorTex } },
        vertexShader: 'varying vec2 vUv; void main() {' +
          ' vUv = vec2(1.0 - uv.x, uv.y);' +
          ' gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform sampler2D view; varying vec2 vUv; void main() {' +
          /* the dark edge of the rear window, wider at the top */
          ' vec2 p = abs(vec2((vUv.x - 0.5) * (2.0 + 0.18 * vUv.y), (vUv.y - 0.47) * 2.0));' +
          ' vec2 q = max(p - vec2(0.84, 0.56), 0.0) * vec2(3.5, 1.0);' +
          ' float edge = smoothstep(0.27, 0.31, length(q));' +
          ' gl_FragColor = vec4(mix(texture2D(view, vUv).rgb * 0.88, vec3(0.03), edge), 1.0); }'
      });
    }
    /* from the rear window, looking back */
    mirrorCam.position.set(0, 1.35, 1.05);
    glass.userData.cabin.localToWorld(mirrorCam.position);
    glass.userData.cabin.getWorldQuaternion(mirrorCam.quaternion);
    mirrorCam.rotateY(Math.PI);

    var px = r.getPixelRatio(), shadows = r.shadowMap;
    var view = r.getViewport(new THREE.Vector4());
    var cut = r.getScissor(new THREE.Vector4()), cutOn = r.getScissorTest();
    var auto = shadows.autoUpdate, due = shadows.needsUpdate;
    var matrices = scene.matrixWorldAutoUpdate;
    shadows.autoUpdate = shadows.needsUpdate = false;
    scene.matrixWorldAutoUpdate = false;
    r.setViewport(0, 0, MIRROR_W / px, MIRROR_H / px);
    r.setScissor(0, 0, MIRROR_W / px, MIRROR_H / px);
    r.setScissorTest(true);
    r.render(scene, mirrorCam);
    r.copyFramebufferToTexture(new THREE.Vector2(0, 0), mirrorTex);
    r.setScissorTest(cutOn);
    r.setScissor(cut);
    r.setViewport(view);
    scene.matrixWorldAutoUpdate = matrices;
    shadows.autoUpdate = auto;
    shadows.needsUpdate = due;
    if (glass.material !== mirrorMat) {
      if (glass.material.map) glass.material.map.dispose();
      glass.material.dispose();
      glass.material = mirrorMat;
    }
  }

  /* Windshield and pillar frame: a raked ring (sill, header, two
     A-pillars) with a faint glass pane, a roof panel with header filler,
     a rear-view mirror, door cards with armrests and handles closing the
     sides below the window line (sill caps, roof rails, B-pillars and
     vent fillers framing the open window band), a rear parcel shelf,
     bulkhead, C-pillars and header closing the back, and the cabin floor
     pan under both seats. Windshield base at z = -1.38, about 1.4 m from
     the eye. */
  function frame() {
    var g = new THREE.Group();
    g.name = 'cockpit-frame';

    var trim = lambert(0x1a1c20);

    /* windshield ring, raked back 40 degrees from vertical */
    var ws = new THREE.Group();
    ws.position.set(0, 1.02, -1.38);
    ws.rotation.x = 0.7;
    g.add(ws);
    ws.add(box(1.74, 0.06, 0.07, trim, 0, 0.01, 0));
    ws.add(box(1.74, 0.07, 0.07, trim, 0, 0.615, 0));
    ws.add(box(0.07, 0.62, 0.07, trim, -0.835, 0.31, 0));
    ws.add(box(0.07, 0.62, 0.07, trim, 0.835, 0.31, 0));

    var glass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.58, 0.56),
      new THREE.MeshLambertMaterial({
        color: 0x9fc4e8,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    glass.position.set(0, 0.31, 0);
    ws.add(glass);

    /* roof panel and the filler between header and roof; the panel runs
       back to the rear header so no sky shows through a roof gap */
    g.add(box(1.72, 0.05, 1.71, lambert(0x17181c), 0, 1.55, 0.13));
    g.add(box(1.72, 0.06, 0.3, trim, 0, 1.52, -0.86));

    /* rear-view mirror hanging from the header */
    var stalkGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.09, 8);
    var stalk = new THREE.Mesh(stalkGeo, trim);
    stalk.position.set(0, 1.465, -0.8);
    g.add(stalk);
    var mirror = new THREE.Group();
    mirror.position.set(0, 1.4, -0.785);
    mirror.rotation.y = -0.18;            /* turned to the driver */
    g.add(mirror);
    mirror.add(box(0.27, 0.085, 0.03, lambert(0x2a2d33)));
    mirror.add(mirrorGlass(g));

    /* door cards close the cabin sides below the window line: inner face
       at x +/-0.795, from the floor pan top (y 0.04) to the sill
       (y 1.00), running from the windshield base (z -1.38) to behind
       the seats (z 0.66), each with an armrest and a pull handle. The
       sill cap forms the window ledge along the card top, the roof rail
       the window top, and the B-pillar the window's rear edge; the vent
       filler closes the triangle between the sill front and the
       A-pillar. Above the sill the side window stays open, as in a real
       car. */
    var cardMat = lambert(0x22252b);
    var armMat = lambert(0x2a2d33);
    var handleMat = lambert(0x9aa0a8);
    [-1, 1].forEach(function (s) {
      g.add(box(0.06, 0.96, 2.04, cardMat, s * 0.825, 0.52, -0.36));
      g.add(box(0.12, 0.07, 0.45, armMat, s * 0.74, 0.70, 0.12));
      g.add(box(0.025, 0.035, 0.14, handleMat, s * 0.785, 0.88, -0.25));
      g.add(box(0.10, 0.05, 2.04, trim, s * 0.825, 1.02, -0.36));
      g.add(box(0.06, 0.05, 1.84, trim, s * 0.83, 1.505, 0.04));
      g.add(box(0.06, 0.53, 0.10, trim, s * 0.83, 1.27, 0.61));
      g.add(box(0.06, 0.20, 0.18, trim, s * 0.83, 1.10, -1.29));
    });

    /* cabin floor pan: dark carpet from under the dash (z -1.25) to
       behind the rear bulkhead (z 0.96), full cabin width (x +/-0.86),
       top at y 0.04 so the seat rails (bottom y 0.04) rest on it
       instead of floating above bare ground */
    g.add(box(1.72, 0.04, 2.21, lambert(0x241f1a), 0, 0.02, -0.145));

    /* rear closure: parcel shelf behind the seats, a bulkhead below it,
       and C-pillars with a header framing the rear window, so the cabin
       reads enclosed from the driver seat; the window opening between
       them stays open, as in a real car */
    var carpet = lambert(0x241f1a);
    g.add(box(1.72, 0.04, 0.32, carpet, 0, 0.98, 0.80));
    g.add(box(1.72, 0.94, 0.06, carpet, 0, 0.50, 0.93));
    g.add(box(1.72, 0.13, 0.08, trim, 0, 1.465, 0.92));
    [-1, 1].forEach(function (s) {
      g.add(box(0.06, 0.53, 0.08, trim, s * 0.83, 1.26, 0.92));
    });

    /* nominal ring size kept; overhang records the measured excess per
       axis (Box3 span minus size): x span 1.75 (sill caps), y span
       1.575 (floor to roof top), z span 2.365 (windshield base to roof
       rear) against the nominal ring */
    g.userData.size = { x: 1.74, z: 1.91, height: 0.56 };
    g.userData.overhang = { x: 0.01, y: 1.015, z: 0.455 };
    return g;
  }

  return {
    dashboard: dashboard,
    wheel: wheel,
    seat: seat,
    frame: frame
  };
})();
