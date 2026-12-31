/* Real Car — core: renderer, scene, sun + shadows + fog, loop, input, resize. */
window.RC = window.RC || {};
RC.core = (function () {
  'use strict';

  var renderer = null;
  var scene = null;
  var sun = null;
  var resizeHandlers = [];
  var updateFn = null;
  var last = 0;

  var input = {
    keys: {},
    touch: { left: false, right: false, gas: false, brake: false, stick: null },
    state: function () {
      var k = input.keys;
      var t = input.touch;
      /* Bindings come from the input map (js/data/inputMap.js) so one
         remap reaches every consumer; the literal codes are the
         fallback while the data file is not loaded. */
      var im = (RC.data && RC.data.inputMap && RC.data.inputMap.keys) || {};
      function down(list, a, b) {
        if (!list) return !!(k[a] || k[b]);
        for (var i = 0; i < list.length; i++) if (k[list[i]]) return true;
        return false;
      }
      var steer = 0;
      if (down(im.steerLeft, 'ArrowLeft', 'KeyA')) steer -= 1;
      if (down(im.steerRight, 'ArrowRight', 'KeyD')) steer += 1;
      if (t.left) steer -= 1;
      if (t.right) steer += 1;
      if (steer < -1) steer = -1;
      if (steer > 1) steer = 1;
      var throttle = (down(im.accelerate, 'ArrowUp', 'KeyW') || t.gas) ? 1 : 0;
      var brake = (down(im.brake, 'ArrowDown', 'KeyS') || t.brake) ? 1 : 0;
      return { steer: steer, throttle: throttle, brake: brake };
    }
  };

  function qualityOverride() {
    return /[?&#]quality=(low|high)\b/.exec((window.location.search || '') +
      (window.location.hash || ''));
  }

  function gpuName() {
    try {
      var canvas = document.createElement('canvas');
      var gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) return '';
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      var name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) :
        gl.getParameter(gl.RENDERER));
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return name;
    } catch (e) {
      return '';
    }
  }

  function softwareRenderer(name) {
    return /software|llvmpipe|swiftshader|basic render/i.test(name);
  }

  /* Keep the low preset for software drivers and older or unidentified
     Intel parts. Iris Xe and Arc can use the normal automatic path.
     Explicit URL presets take precedence even on software drivers. */
  function weakQuality(name, q) {
    if (q === undefined) q = qualityOverride();
    if (q) return q[1] === 'low';
    if (name === undefined) name = gpuName();
    return softwareRenderer(name) || (/intel/i.test(name) &&
      !/\biris(?:\(r\)|®)?\s+xe\b|\barc\b/i.test(name));
  }

  /* Only high-confidence desktop cards keep the full sun shadow pass.
     Phones, integrated GPUs and unknown renderers skip it; strong
     discrete gaming laptops keep it too (GeForce RTX "Laptop GPU" and
     Radeon RX M parts are decent devices). Apple stays out: Safari
     reports Apple phones and Macs under the same GPU name, so the list
     cannot tell them apart. An explicit quality=high remains a
     full-quality override for every renderer. */
  function fullShadowQuality(name, q) {
    if (q === undefined) q = qualityOverride();
    if (q) return q[1] === 'high';
    name = name === undefined ? gpuName() : name;
    /* Strong discrete mobile parts: "GeForce RTX 3060 Laptop GPU",
       "Radeon RX 6800M" (also "Radeon(TM) RX ..."). Weaker mobile parts
       (GTX laptops, old M-suffix cards) and phones stay out. */
    if (/geforce\s+rtx\s*\d{2,4}\b[^)]*laptop|radeon(?:\s*\(tm\))?\s+rx\s*\d{3,4}m\b/i.test(name)) return true;
    return /geforce\s+(gtx|rtx)\s*\d|quadro\s+rtx\s*\d|rtx\s+a\d{2,}|radeon\s+rx\s*\d|radeon\s+pro\s+w\s*\d|firepro\s+w\s*\d/i.test(name) &&
      !/laptop|mobile|tegra|shield|\d{3,4}m\b/i.test(name);
  }

  /* Keep small screens at the existing weak-mode scale. On larger
     displays aim for 405 pixels on the short side (720x405 at 16:9),
     without dropping below half resolution. The HUD stays at CSS size. */
  function weakPixelRatio() {
    var shortSide = Math.min(window.innerWidth, window.innerHeight);
    return Math.min(window.devicePixelRatio || 1, 0.75, Math.max(0.5, 405 / shortSide));
  }

  /* Said in plain page elements when there is no 3D to draw with. */
  function noGraphics(container) {
    function add(parent, tag, text, style) {
      var e = document.createElement(tag);
      if (text) e.textContent = text;
      e.style.cssText = style || '';
      parent.appendChild(e);
      return e;
    }
    var page = add(container, 'div', '', 'position:fixed;inset:0;z-index:1000;overflow:auto;' +
      'display:flex;padding:20px;box-sizing:border-box;background:#17202a;color:#f2f2f2;' +
      'font:16px/1.5 system-ui,sans-serif;user-select:text');
    page.id = 'no-graphics';
    var box = add(page, 'div', '', 'max-width:32em;margin:auto');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-labelledby', 'no-graphics-title');
    box.setAttribute('aria-describedby', 'no-graphics-help');
    add(box, 'h1', 'Real Car could not start 3D graphics', 'font-size:24px;margin:0 0 12px')
      .id = 'no-graphics-title';
    var help = add(box, 'div');
    help.id = 'no-graphics-help';
    add(help, 'p', 'The game draws with WebGL, and this browser would not start it. Things to try:');
    var list = add(help, 'ul', '', 'padding-left:1.2em');
    ['Close other tabs and apps that use graphics, then try again.',
      'Turn on graphics (hardware) acceleration in the browser settings and restart the browser.',
      'Update the browser, or open the game in another browser or on another device.'
    ].forEach(function (text) { add(list, 'li', text); });
    var retry = add(box, 'button', 'Try again', 'margin-top:20px;font:inherit;font-weight:600;min-height:44px;' +
      'padding:8px 24px;border:0;border-radius:8px;background:#ffd23f;color:#17202a;cursor:pointer');
    retry.type = 'button';
    retry.addEventListener('click', function () { window.location.reload(); });
    retry.focus();
  }

  var weak = false;
  /* False when the browser gives no 3D: the message is up, start nothing. */
  function init(container) {
    var q = qualityOverride();
    var name = q ? null : gpuName();
    weak = weakQuality(name, q);
    var fullShadows = !weak && fullShadowQuality(name, q);
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !weak });
    } catch (e) {
      console.warn('No 3D graphics: ' + e.message);
      noGraphics(container);
      return false;
    }
    renderer.setPixelRatio(weak ? weakPixelRatio() :
      Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = !weak;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.SRGBColorSpace && 'outputColorSpace' in renderer) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9ec4e4);
    scene.fog = new THREE.Fog(0x9ec4e4, 90, 420);

    sun = new THREE.DirectionalLight(0xfff1de, 2.2);
    sun.position.set(70, 110, 45);
    sun.castShadow = fullShadows;
    sun.shadow.mapSize.set(4096, 4096); /* 0.063 m/texel over +/-130 m: fine enough that normalBias 0.10 (data/atmosphere.js) clears glass acne without detaching trunk shadows */
    sun.shadow.camera.left = -130;
    sun.shadow.camera.right = 130;
    sun.shadow.camera.top = 130;
    sun.shadow.camera.bottom = -130;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 320;
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    scene.add(sun.target);

    var hemi = new THREE.HemisphereLight(0xcfe4ff, 0x4a7c3a, 0.9);
    scene.add(hemi);

    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', function (e) {
      input.keys[e.code] = true;
      if (e.code.indexOf('Arrow') === 0 || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', function (e) {
      input.keys[e.code] = false;
    });
    window.addEventListener('blur', function () {
      input.keys = {};
      input.touch.left = false;
      input.touch.right = false;
      input.touch.gas = false;
      input.touch.brake = false;
      input.touch.stick = null;
    });
    document.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });

    api.renderer = renderer;
    api.weak = weak;
    api.quality = q ? q[1] + ' (URL override)' :
      (weak ? 'low' : fullShadows ? 'high' : 'normal') + ' (automatic)';
    api.scene = scene;
    api.sun = sun;
  }

  function onResize() {
    if (!renderer) return;
    if (weak) {
      var ratio = weakPixelRatio();
      if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    }
    renderer.setSize(window.innerWidth, window.innerHeight);
    for (var i = 0; i < resizeHandlers.length; i++) resizeHandlers[i]();
  }

  function addResizeHandler(fn) {
    resizeHandlers.push(fn);
  }

  function start(fn) {
    updateFn = fn;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  function frame(now) {
    var dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    var draw = updateFn ? updateFn(dt) : true;
    if (draw !== false && renderer && scene && RC.camera && RC.camera.camera) {
      renderer.render(scene, RC.camera.camera);
    }
    requestAnimationFrame(frame);
  }

  var api = {
    init: init,
    softwareRenderer: softwareRenderer,
    start: start,
    onResize: addResizeHandler,
    input: input,
    renderer: null,
    scene: null,
    sun: null
  };
  return api;
})();
