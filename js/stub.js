/* Stub of the WHOLE Block Golf contract (plan.md "Contract"), so the shell
 * (index.html + css + js/ui.js + js/builder.js + js/app.js) runs alone before
 * the real parts exist. Temporary: the final task replaces this file with the
 * real modules (see the JOIN comment in index.html).
 *
 * What the stub fakes, in memory:
 * - BG.engine: a 2D "green" div stands in for the 3D scene. World units are
 *   the 16x16 builder grid (x,z in 0..16); the green maps them to pixels.
 *   _greenEl / _toScreen are stub-internal helpers (not contract).
 * - BG.input: real drag-back-and-release shooting (pointer events, mouse +
 *   touch) on the green, with an aim line and BG.ui.setPower.
 * - BG.physics / BG.ball: a fake ball that rolls with friction, bounces off
 *   wall boxes, splashes in water zones and drops in the hole cup.
 * - BG.course / BG.holes: one fake hole ("Stub Green", par 2) plus custom()
 *   for builder holes.
 * - BG.score: real little scorekeeping (players, strokes, totals, winner).
 * - BG.game: the hot-seat flow for the fake 1-hole course (and custom holes):
 *   aim -> rolling -> holed -> next player -> scorecard -> winner.
 * - BG.sound: tiny WebAudio blips, muted flag.
 * - BG.powerups: type list only; no pickups on the stub green.
 */
window.BG = window.BG || {};

(function () {
  'use strict';

  var WORLD = 16; // the green is 16x16 world units (the builder grid)

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }

  /* ---------------- BG.engine (fake: a 2D green) ---------------- */

  var engine = {
    _greenEl: null,
    _container: null,
    _loopId: null,

    init: function (container) {
      this._container = container;
      container.innerHTML = '';
      var green = document.createElement('div');
      green.className = 'bg-green';
      green.id = 'bg-green';
      container.appendChild(green);
      this._greenEl = green;
      var self = this;
      this._onResize = function () { self.render(); };
      window.addEventListener('resize', this._onResize);
      return {
        renderer: { domElement: green },
        scene: { isStubScene: true },
        camera: { isStubCamera: true }
      };
    },

    follow: function () { /* the whole green fits on screen: nothing to track */ },
    render: function () {},

    startLoop: function (updateFn) {
      var last = performance.now();
      var self = this;
      function frame(now) {
        var dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        updateFn(dt);
        self._loopId = requestAnimationFrame(frame);
      }
      this._loopId = requestAnimationFrame(frame);
    },

    stopLoop: function () {
      if (this._loopId) cancelAnimationFrame(this._loopId);
      this._loopId = null;
    },

    onResize: function (cb) { window.addEventListener('resize', cb); },

    /* client coords -> world {x, z} on the green (0..16), or null outside */
    raycastGround: function (clientX, clientY) {
      var g = this._greenEl;
      if (!g) return null;
      var r = g.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      var x = (clientX - r.left) / r.width * WORLD;
      var z = (clientY - r.top) / r.height * WORLD;
      if (x < 0 || z < 0 || x > WORLD || z > WORLD) return null;
      return { x: x, z: z };
    },

    blobShadow: function () { /* the stub ball carries its own shadow dot */ },

    /* stub-internal: world -> pixel position inside the green */
    _toScreen: function (x, z) {
      var g = this._greenEl;
      if (!g) return { left: 0, top: 0 };
      var r = g.getBoundingClientRect();
      return { left: x / WORLD * r.width, top: z / WORLD * r.height };
    }
  };
  BG.engine = engine;

  /* ---------------- BG.blocks (fake factories) ---------------- */

  function fakeMesh(kind, args) {
    return { isStubMesh: true, kind: kind, args: args };
  }

  BG.blocks = {
    grass: function (w, d) {
      return { mesh: fakeMesh('grass', [w, d]), colliders: [
        { shape: 'box', tag: 'ground', pos: { x: 0, y: 0, z: 0 }, size: { w: w, h: 0.2, d: d }, restitution: 0 }
      ], zones: [] };
    },
    wall: function (w, h, d) {
      return { mesh: fakeMesh('wall', [w, h, d]), colliders: [
        { shape: 'box', tag: 'wall', pos: { x: 0, y: h / 2, z: 0 }, size: { w: w, h: h, d: d }, restitution: 0.45 }
      ], zones: [] };
    },
    water: function (w, d) {
      return { mesh: fakeMesh('water', [w, d]), colliders: [
        { shape: 'box', tag: 'water', pos: { x: 0, y: 0, z: 0 }, size: { w: w, h: 0.1, d: d }, restitution: 0 }
      ], zones: [{ type: 'water', pos: { x: 0, z: 0 }, size: { w: w, d: d } }] };
    },
    ramp: function (w, d, h, rotY) {
      return { mesh: fakeMesh('ramp', [w, d, h, rotY]), colliders: [
        { shape: 'ramp', tag: 'ground', pos: { x: 0, y: 0, z: 0 }, size: { w: w, h: h, d: d }, rotY: rotY || 0, restitution: 0 }
      ], zones: [] };
    },
    bridge: function (w, d, h) {
      return { mesh: fakeMesh('bridge', [w, d, h]), colliders: [
        { shape: 'box', tag: 'ground', pos: { x: 0, y: h, z: 0 }, size: { w: w, h: 0.2, d: d }, restitution: 0 }
      ], zones: [] };
    },
    windmill: function (radius, speed) {
      return { mesh: fakeMesh('windmill', [radius, speed]), colliders: [
        { shape: 'moving', tag: 'mover', pos: { x: 0, y: 0, z: 0 }, radius: radius, restitution: 0.5,
          update: function () {} }
      ], zones: [] };
    },
    mover: function (w, h, d, path, speed) {
      return { mesh: fakeMesh('mover', [w, h, d, path, speed]), colliders: [
        { shape: 'moving', tag: 'mover', pos: { x: 0, y: h / 2, z: 0 }, size: { w: w, h: h, d: d }, restitution: 0.4,
          update: function () {} }
      ], zones: [] };
    },
    holeCup: function (radius) {
      return { mesh: fakeMesh('holeCup', [radius]), colliders: [], zones: [
        { type: 'hole', pos: { x: 0, z: 0 }, radius: radius }
      ] };
    },
    teeMarker: function () {
      return { mesh: fakeMesh('teeMarker', []), colliders: [], zones: [] };
    },
    studMaterial: function (color) {
      return { isStubMaterial: true, color: color };
    }
  };

  /* ---------------- BG.sound (tiny WebAudio blips) ---------------- */

  var audioCtx = null;
  function blip(freq, dur, type, gain) {
    if (BG.sound.muted) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var o = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      o.type = type || 'sine';
      o.frequency.value = freq;
      g.gain.value = gain == null ? 0.08 : gain;
      o.connect(g); g.connect(audioCtx.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      o.stop(audioCtx.currentTime + dur);
    } catch (e) { /* no audio available: silent */ }
  }

  BG.sound = {
    muted: false,
    hit: function (power) { blip(220 + 380 * (power || 0), 0.08, 'triangle', 0.1); },
    bounce: function (strength) { blip(140 + 120 * (strength || 0.5), 0.06, 'square', 0.05); },
    wall: function () { blip(90, 0.09, 'sawtooth', 0.06); },
    water: function () { blip(300, 0.25, 'sine', 0.05); },
    hole: function () { blip(660, 0.12, 'sine', 0.1); setTimeout(function () { blip(880, 0.18, 'sine', 0.1); }, 110); },
    party: function () { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { blip(f, 0.16, 'triangle', 0.09); }, i * 110); }); },
    click: function () { blip(500, 0.04, 'square', 0.04); },
    setMuted: function (b) { this.muted = !!b; }
  };

  /* ---------------- BG.physics (fake ball on the flat green) ---------------- */

  var FRICTION = 1.6;      // rolling friction (1/s)
  var WALL_BOUNCE = 0.45;  // restitution off walls

  BG.physics = {
    createBall: function (opts) {
      return {
        pos: { x: opts.x, y: 0.35, z: opts.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 0.35,
        resting: true,
        inWater: false,
        holed: false,
        ghostWalls: 0
      };
    },

    step: function (ball, colliders, zones, dt) {
      if (ball.holed) return;
      colliders = colliders || [];
      zones = zones || [];
      // integrate
      ball.pos.x += ball.vel.x * dt;
      ball.pos.z += ball.vel.z * dt;
      // rolling friction
      var damp = Math.exp(-FRICTION * dt);
      ball.vel.x *= damp;
      ball.vel.z *= damp;
      var speed = Math.hypot(ball.vel.x, ball.vel.z);
      if (speed < 0.08) { ball.vel.x = 0; ball.vel.z = 0; ball.resting = true; }
      else ball.resting = false;
      // walls: simple AABB bounce in x/z
      for (var i = 0; i < colliders.length; i++) {
        var c = colliders[i];
        if (c.tag !== 'wall' || c.shape !== 'box' || !c.size) continue;
        var hx = c.size.w / 2 + ball.radius;
        var hz = c.size.d / 2 + ball.radius;
        var dx = ball.pos.x - c.pos.x;
        var dz = ball.pos.z - c.pos.z;
        if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
          if (ball.ghostWalls > 0) { ball.ghostWalls--; continue; }
          // push out along the smallest penetration and reflect
          var px = hx - Math.abs(dx);
          var pz = hz - Math.abs(dz);
          if (px < pz) {
            ball.pos.x = c.pos.x + (dx < 0 ? -hx : hx);
            ball.vel.x = -ball.vel.x * (c.restitution || WALL_BOUNCE);
          } else {
            ball.pos.z = c.pos.z + (dz < 0 ? -hz : hz);
            ball.vel.z = -ball.vel.z * (c.restitution || WALL_BOUNCE);
          }
          if (BG.sound && BG.sound.wall) BG.sound.wall();
        }
      }
      // zones: water and hole
      ball.inWater = false;
      for (var j = 0; j < zones.length; j++) {
        var z = zones[j];
        if (z.type === 'water' && z.size) {
          if (Math.abs(ball.pos.x - z.pos.x) < z.size.w / 2 &&
              Math.abs(ball.pos.z - z.pos.z) < z.size.d / 2) {
            ball.inWater = true;
          }
        } else if (z.type === 'hole') {
          var dist = Math.hypot(ball.pos.x - z.pos.x, ball.pos.z - z.pos.z);
          var sp = Math.hypot(ball.vel.x, ball.vel.z);
          if (dist < (z.radius || 0.6) && sp < 6) {
            ball.holed = true;
            ball.vel.x = 0; ball.vel.z = 0;
            ball.pos.x = z.pos.x; ball.pos.z = z.pos.z;
          }
        }
      }
      // out of bounds counts as water (the game applies the penalty)
      if (ball.pos.x < 0 || ball.pos.z < 0 || ball.pos.x > WORLD || ball.pos.z > WORLD) {
        ball.inWater = true;
      }
    },

    reset: function (ball, opts) {
      ball.pos.x = opts.x;
      ball.pos.z = opts.z;
      ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
      ball.resting = true;
      ball.inWater = false;
      ball.holed = false;
    }
  };

  /* ---------------- BG.ball (fake: physics ball + a DOM dot) ---------------- */

  BG.ball = {
    _ball: null,
    _dot: null,

    _ensureDot: function () {
      if (this._dot) return;
      var g = BG.engine._greenEl;
      if (!g) return;
      var dot = document.createElement('div');
      dot.className = 'bg-ball';
      g.appendChild(dot);
      this._dot = dot;
    },

    _place: function () {
      if (!this._dot || !this._ball) return;
      var p = BG.engine._toScreen(this._ball.pos.x, this._ball.pos.z);
      var g = BG.engine._greenEl.getBoundingClientRect();
      this._dot.style.left = (p.left / g.width * 100) + '%';
      this._dot.style.top = (p.top / g.height * 100) + '%';
    },

    spawn: function (tee) {
      this._ball = BG.physics.createBall({ x: tee.x, z: tee.z });
      this._ensureDot();
      this.show();
      this._place();
      return this._ball;
    },

    shoot: function (shot) {
      if (!this._ball) return;
      var speed = 6 + 14 * clamp(shot.power, 0, 1);
      this._ball.vel.x = shot.dir.x * speed;
      this._ball.vel.z = shot.dir.z * speed;
      this._ball.resting = false;
    },

    update: function (dt, colliders, zones) {
      if (!this._ball) return;
      BG.physics.step(this._ball, colliders, zones, dt);
      this._place();
      BG.engine.follow(this._ball.pos);
    },

    isMoving: function () {
      return !!(this._ball && !this._ball.resting && !this._ball.holed);
    },

    hide: function () { if (this._dot) this._dot.style.display = 'none'; },
    show: function () { if (this._dot) this._dot.style.display = ''; },

    _state: function () { return this._ball; }
  };

  /* ---------------- BG.course / BG.holes (one fake hole + custom) ---------------- */

  function stubHoleDef() {
    return {
      id: 'stub-1',
      name: 'Stub Green',
      par: 2,
      difficulty: 1,
      build: function () {
        // wall boxes around the green edge, a water pond, the cup
        var t = 0.5; // wall thickness
        var colliders = [
          { shape: 'box', tag: 'wall', pos: { x: WORLD / 2, y: 0.5, z: -t / 2 }, size: { w: WORLD + 2 * t, h: 1, d: t }, restitution: 0.45 },
          { shape: 'box', tag: 'wall', pos: { x: WORLD / 2, y: 0.5, z: WORLD + t / 2 }, size: { w: WORLD + 2 * t, h: 1, d: t }, restitution: 0.45 },
          { shape: 'box', tag: 'wall', pos: { x: -t / 2, y: 0.5, z: WORLD / 2 }, size: { w: t, h: 1, d: WORLD + 2 * t }, restitution: 0.45 },
          { shape: 'box', tag: 'wall', pos: { x: WORLD + t / 2, y: 0.5, z: WORLD / 2 }, size: { w: t, h: 1, d: WORLD + 2 * t }, restitution: 0.45 }
        ];
        var zones = [
          { type: 'water', pos: { x: 9, z: 3.5 }, size: { w: 4, d: 2.5 } },
          { type: 'hole', pos: { x: 13, z: 8 }, radius: 0.6 }
        ];
        return {
          group: null,
          colliders: colliders,
          zones: zones,
          tee: { x: 5, z: 8 },
          hole: { x: 13, z: 8, radius: 0.6 },
          powerupSpots: [],
          update: null
        };
      }
    };
  }

  function renderRuntimeVisuals(rt) {
    // draw colliders/zones/tee/hole of a runtime onto the stub green
    var g = BG.engine._greenEl;
    if (!g) return;
    g.querySelectorAll('.bg-wall,.bg-water,.bg-hole,.bg-tee,.bg-block').forEach(function (n) { n.remove(); });
    function box(el, x, z, w, d) {
      el.style.left = (x - w / 2) / WORLD * 100 + '%';
      el.style.top = (z - d / 2) / WORLD * 100 + '%';
      el.style.width = w / WORLD * 100 + '%';
      el.style.height = d / WORLD * 100 + '%';
    }
    (rt.colliders || []).forEach(function (c) {
      if (!c.size) return;
      var el = null;
      if (c.tag === 'wall') {
        el = document.createElement('div');
        el.className = 'bg-wall';
      } else if (c.shape === 'ramp') {
        el = document.createElement('div');
        el.className = 'bg-block bg-block-ramp';
      } else if (c.tag === 'ground' && c.size.h <= 0.25) {
        el = document.createElement('div');
        el.className = 'bg-block bg-block-grass';
      }
      if (!el) return;
      var w = c.size.w, d = c.size.d;
      if (c.rotY && Math.abs(c.rotY) % 180 === 90) { var t = w; w = d; d = t; }
      box(el, c.pos.x, c.pos.z, w, d);
      g.appendChild(el);
    });
    (rt.zones || []).forEach(function (z) {
      var el = document.createElement('div');
      if (z.type === 'water' && z.size) {
        el.className = 'bg-water';
        box(el, z.pos.x, z.pos.z, z.size.w, z.size.d);
      } else if (z.type === 'hole') {
        el.className = 'bg-hole';
        var r = z.radius || 0.6;
        box(el, z.pos.x, z.pos.z, r * 2, r * 2);
      } else return;
      g.appendChild(el);
    });
    if (rt.tee) {
      var t = document.createElement('div');
      t.className = 'bg-tee';
      box(t, rt.tee.x, rt.tee.z, 0.55, 0.55); // smaller than the ball: hidden under it at spawn
      g.appendChild(t);
    }
  }

  function makeRuntime(def) {
    var built = def.build(BG);
    var rt = {
      def: def,
      group: built.group || null,
      colliders: built.colliders || [],
      zones: built.zones || [],
      tee: built.tee || { x: 2, z: 2 },
      hole: built.hole || { x: 12, z: 12, radius: 0.6 },
      par: def.par || 3,
      name: def.name || 'Hole',
      powerupSpots: built.powerupSpots || [],
      update: built.update || function () {},
      dispose: function () {
        var g = BG.engine._greenEl;
        if (g) g.querySelectorAll('.bg-wall,.bg-water,.bg-hole,.bg-tee,.bg-block').forEach(function (n) { n.remove(); });
      }
    };
    renderRuntimeVisuals(rt);
    return rt;
  }

  BG.holes = [stubHoleDef()];

  BG.course = {
    count: function () { return BG.holes.length; },
    load: function (index) {
      var def = BG.holes[clamp(index, 0, BG.holes.length - 1)];
      return makeRuntime(def);
    },
    custom: function (holeDef) {
      return makeRuntime(holeDef);
    }
  };

  /* ---------------- BG.powerups (types only; no pickups on the stub) ---------------- */

  BG.powerups = {
    types: [
      { id: 'magnet', name: 'Magnet', color: '#e91e63' },
      { id: 'ghost', name: 'Ghost', color: '#9c27b0' },
      { id: 'secondTry', name: 'Second try', color: '#2196f3' }
    ],
    spawn: function () { return []; },
    update: function () {},
    activeEffect: function () { return null; }
  };

  /* ---------------- BG.score (real little scorekeeping) ---------------- */

  var PLAYER_COLORS = ['#e91e63', '#2196f3', '#43a047', '#ff9800'];

  BG.score = {
    _game: null,

    newGame: function (playerNames, pars) {
      var players = (playerNames || []).slice(0, 4).map(function (name, i) {
        return { name: name, color: PLAYER_COLORS[i % PLAYER_COLORS.length], strokes: {}, total: 0 };
      });
      this._game = { players: players, pars: pars || [], holes: [] };
      return copy(players);
    },

    _hole: function (holeId, name, par) {
      var g = this._game;
      if (!g) return;
      if (!g.holes.some(function (h) { return h.id === holeId; })) {
        g.holes.push({ id: holeId, name: name || holeId, par: par || 3 });
      }
    },

    recordStroke: function (playerIdx, holeId, n) {
      var g = this._game;
      if (!g || !g.players[playerIdx]) return;
      var p = g.players[playerIdx];
      var prev = p.strokes[holeId] || 0;
      p.total += (n - prev);
      p.strokes[holeId] = n;
    },

    strokesFor: function (playerIdx, holeId) {
      var g = this._game;
      if (!g || !g.players[playerIdx]) return 0;
      return g.players[playerIdx].strokes[holeId] || 0;
    },

    totals: function () {
      var g = this._game;
      if (!g) return [];
      var parSum = g.holes.reduce(function (a, h) { return a + h.par; }, 0);
      return g.players.map(function (p) {
        return { name: p.name, color: p.color, total: p.total, toPar: p.total - parSum };
      });
    },

    winner: function () {
      var t = this.totals();
      if (!t.length) return null;
      var best = 0;
      for (var i = 1; i < t.length; i++) if (t[i].total < t[best].total) best = i;
      // several players sharing the best total is a tie: no single winner.
      // Return null so the UI announces it (same convention as the real
      // score.js, which returns null on ties).
      for (var j = 0; j < t.length; j++) {
        if (j !== best && t[j].total === t[best].total) return null;
      }
      return best;
    },

    scorecardData: function () {
      var g = this._game;
      if (!g) return { title: 'Scorecard', holes: [], rows: [] };
      return {
        title: 'Scorecard',
        holes: copy(g.holes),
        rows: g.players.map(function (p) {
          var parSum = g.holes.reduce(function (a, h) { return a + h.par; }, 0);
          return {
            name: p.name,
            color: p.color,
            cells: g.holes.map(function (h) { return p.strokes[h.id] != null ? p.strokes[h.id] : null; }),
            total: p.total,
            toPar: p.total - parSum
          };
        })
      };
    }
  };

  /* ---------------- BG.game (fake hot-seat flow on the stub course) ---------------- */

  var game = {
    state: 'menu',
    _players: [],
    _turn: 0,
    _holeIndex: 0,
    _runtime: null,
    _strokes: 0,
    _custom: false,
    _lastDry: { x: 3, z: 8 },
    _timers: [],
    _cbs: { state: [], holeEnd: [], gameOver: [] },

    _emit: function (kind, arg) {
      this._cbs[kind].forEach(function (cb) { try { cb(arg); } catch (e) {} });
    },

    _setState: function (s) {
      this.state = s;
      this._emit('state', s);
    },

    _later: function (fn, ms) {
      var id = setTimeout(fn, ms);
      this._timers.push(id);
      return id;
    },

    _clearTimers: function () {
      this._timers.forEach(clearTimeout);
      this._timers = [];
    },

    _hud: function () {
      if (!BG.ui || !BG.ui.showHUD) return;
      var p = this._players[this._turn];
      BG.ui.showHUD({
        holeName: this._runtime ? this._runtime.name : '',
        par: this._runtime ? this._runtime.par : 0,
        player: p ? p.name : '',
        strokes: this._strokes,
        powerup: (BG.powerups.activeEffect && BG.powerups.activeEffect()) || null
      });
    },

    _loadHole: function () {
      if (this._runtime && this._runtime.dispose) this._runtime.dispose();
      this._runtime = this._custom
        ? BG.course.custom(this._customDef)
        : BG.course.load(this._holeIndex);
      BG.score._hole(this._runtime.def.id, this._runtime.name, this._runtime.par);
      this._strokes = 0;
      this._lastDry = { x: this._runtime.tee.x, z: this._runtime.tee.z };
      BG.ball.spawn(this._runtime.tee);
      if (BG.input && BG.input.enabled) BG.input.enabled(true);
      this._setState(this._custom ? 'custom' : 'aim');
      this._hud();
    },

    start: function (playerNames) {
      this._clearTimers();
      this._custom = false;
      this._customDef = null;
      this._players = BG.score.newGame(playerNames, null);
      this._turn = 0;
      this._holeIndex = 0;
      this._loadHole();
    },

    startCustom: function (holeDef, playerNames) {
      this._clearTimers();
      this._custom = true;
      this._customDef = holeDef;
      this._players = BG.score.newGame(playerNames && playerNames.length ? playerNames : ['Player 1'], null);
      this._turn = 0;
      this._holeIndex = 0;
      this._loadHole();
    },

    currentPlayer: function () {
      return this._players[this._turn] || null;
    },

    currentHole: function () {
      return this._runtime ? this._runtime.def : null;
    },

    strokes: function () { return this._strokes; },

    onShot: function (shot) {
      if (this.state !== 'aim' && this.state !== 'custom') return;
      if (!shot || !shot.dir) return;
      var len = Math.hypot(shot.dir.x, shot.dir.z) || 1;
      this._strokes += 1;
      BG.score.recordStroke(this._turn, this._runtime.def.id, this._strokes);
      if (BG.sound && BG.sound.hit) BG.sound.hit(shot.power);
      BG.ball.shoot({ dir: { x: shot.dir.x / len, z: shot.dir.z / len }, power: shot.power });
      if (BG.input && BG.input.enabled) BG.input.enabled(false);
      this._setState('rolling');
      this._hud();
    },

    update: function (dt) {
      if (this.state !== 'rolling') return;
      var rt = this._runtime;
      if (!rt) return;
      if (rt.update) rt.update(performance.now() / 1000, dt);
      BG.ball.update(dt, rt.colliders, rt.zones);
      var b = BG.ball._state();
      if (!b) return;
      if (!b.inWater && !b.holed && b.pos.x >= 0 && b.pos.z >= 0 && b.pos.x <= WORLD && b.pos.z <= WORLD) {
        this._lastDry = { x: b.pos.x, z: b.pos.z };
      }
      if (b.holed) {
        this._onHoled(false);
      } else if (b.inWater) {
        this._strokes += 1;
        BG.score.recordStroke(this._turn, rt.def.id, this._strokes);
        if (BG.sound && BG.sound.water) BG.sound.water();
        if (BG.ui && BG.ui.toast) BG.ui.toast('Water! +1 stroke');
        BG.physics.reset(b, this._lastDry);
        BG.ball._place();
        this._afterShot();
      } else if (b.resting) {
        this._afterShot();
      }
    },

    _afterShot: function () {
      if (this._strokes >= 10) {
        this._onHoled(true); // stroke cap: auto pick-up, recorded as 10
        return;
      }
      if (BG.input && BG.input.enabled) BG.input.enabled(true);
      this._setState(this._custom ? 'custom' : 'aim');
      this._hud();
    },

    _onHoled: function (pickedUp) {
      var rt = this._runtime;
      if (BG.input && BG.input.enabled) BG.input.enabled(false);
      this._setState('holed');
      if (!pickedUp) {
        if (BG.sound && BG.sound.hole) BG.sound.hole();
        if (BG.ui && BG.ui.party) BG.ui.party();
        if (BG.ui && BG.ui.toast) BG.ui.toast('Holed in ' + this._strokes + '!');
      } else if (BG.ui && BG.ui.toast) {
        BG.ui.toast('Stroke cap — picked up at 10');
      }
      var self = this;
      this._later(function () { self._holeEnd(); }, 1100);
    },

    _holeEnd: function () {
      this._setState('holeEnd');
      this._emit('holeEnd', { hole: this.currentHole(), player: this.currentPlayer(), strokes: this._strokes });
      var lastPlayer = this._turn >= this._players.length - 1;
      var lastHole = this._custom || this._holeIndex >= BG.course.count() - 1;
      var self = this;
      if (!lastPlayer) {
        this._turn += 1;
        this._later(function () { self._loadHole(); }, 400);
        return;
      }
      // all players done with this hole
      if (!lastHole) {
        this._setState('scorecard');
        var self2 = this;
        BG.ui.showScorecard(BG.score.scorecardData(), function () {
          self2._holeIndex += 1;
          self2._turn = 0;
          self2._loadHole();
        });
        return;
      }
      this._gameOver();
    },

    _gameOver: function () {
      this._setState('gameOver');
      var totals = BG.score.totals();
      var wi = BG.score.winner();
      var winner = wi == null ? null : totals[wi];
      if (BG.sound && BG.sound.party) BG.sound.party();
      var self = this;
      BG.ui.showWinner({
        name: winner ? winner.name : null,
        winner: winner, // null on a tie: the UI announces it from the rows
        total: winner ? winner.total : null,
        toPar: winner ? winner.toPar : null,
        rows: totals
      }, function () {
        self._setState('menu');
      });
      this._emit('gameOver', { winner: winner, totals: totals });
    },

    onStateChange: function (cb) { this._cbs.state.push(cb); },
    onHoleEnd: function (cb) { this._cbs.holeEnd.push(cb); },
    onGameOver: function (cb) { this._cbs.gameOver.push(cb); }
  };
  BG.game = game;

  /* ---------------- BG.input (real drag-back shooting on the green) ---------------- */

  var input = {
    _el: null,
    _cb: null,
    _enabled: true,
    _drag: null,
    _aimEl: null,

    attach: function (domElement) {
      this.detach();
      this._el = domElement;
      var self = this;
      this._onDown = function (ev) { self._down(ev); };
      this._onMove = function (ev) { self._move(ev); };
      this._onUp = function (ev) { self._up(ev); };
      domElement.addEventListener('pointerdown', this._onDown);
      window.addEventListener('pointermove', this._onMove);
      window.addEventListener('pointerup', this._onUp);
      window.addEventListener('pointercancel', this._onUp);
    },

    detach: function () {
      if (!this._el) return;
      this._el.removeEventListener('pointerdown', this._onDown);
      window.removeEventListener('pointermove', this._onMove);
      window.removeEventListener('pointerup', this._onUp);
      window.removeEventListener('pointercancel', this._onUp);
      this._el = null;
      this._clearAim();
    },

    enabled: function (b) {
      this._enabled = !!b;
      if (!this._enabled) { this._drag = null; this._clearAim(); if (BG.ui && BG.ui.setPower) BG.ui.setPower(0); }
    },

    onShot: function (cb) { this._cb = cb; },

    _clearAim: function () {
      if (this._aimEl) { this._aimEl.remove(); this._aimEl = null; }
    },

    _down: function (ev) {
      if (!this._enabled || !this._cb) return;
      if (BG.game && BG.game.state !== 'aim' && BG.game.state !== 'custom') return;
      var ball = BG.ball._state && BG.ball._state();
      if (!ball) return;
      var g = BG.engine._greenEl;
      if (!g) return;
      var r = g.getBoundingClientRect();
      var bp = BG.engine._toScreen(ball.pos.x, ball.pos.z);
      var bx = r.left + bp.left, by = r.top + bp.top;
      // grab anywhere on the green; the slingshot runs from the press point
      // (so a ball near a screen edge still has drag room), the aim line
      // is drawn from the ball
      this._drag = { startX: ev.clientX, startY: ev.clientY, ballX: bx, ballY: by, id: ev.pointerId };
      if (ev.target.setPointerCapture) { try { ev.target.setPointerCapture(ev.pointerId); } catch (e) {} }
      ev.preventDefault();
    },

    _move: function (ev) {
      if (!this._drag || ev.pointerId !== this._drag.id) return;
      var dx = ev.clientX - this._drag.startX;
      var dy = ev.clientY - this._drag.startY;
      var dist = Math.hypot(dx, dy);
      var power = clamp(dist / 140, 0, 1);
      if (BG.ui && BG.ui.setPower) BG.ui.setPower(power);
      // aim line from the ball, opposite the drag (slingshot)
      if (dist > 6) {
        if (!this._aimEl) {
          this._aimEl = document.createElement('div');
          this._aimEl.className = 'bg-aim';
          BG.engine._greenEl.appendChild(this._aimEl);
        }
        var len = Math.min(dist, 140);
        var ux = -dx / dist, uy = -dy / dist;
        var g = BG.engine._greenEl.getBoundingClientRect();
        var bx = this._drag.ballX - g.left, by = this._drag.ballY - g.top;
        var ang = Math.atan2(uy, ux);
        this._aimEl.style.left = bx + 'px';
        this._aimEl.style.top = by + 'px';
        this._aimEl.style.width = len + 'px';
        this._aimEl.style.transform = 'rotate(' + ang + 'rad)';
      }
      ev.preventDefault();
    },

    _up: function (ev) {
      if (!this._drag || ev.pointerId !== this._drag.id) return;
      var dx = ev.clientX - this._drag.startX;
      var dy = ev.clientY - this._drag.startY;
      var dist = Math.hypot(dx, dy);
      var power = clamp(dist / 140, 0, 1);
      this._drag = null;
      this._clearAim();
      if (BG.ui && BG.ui.setPower) BG.ui.setPower(0);
      if (dist > 8 && this._cb) {
        var len = dist || 1;
        this._cb({ dir: { x: -dx / len, z: -dy / len }, power: power });
      }
      ev.preventDefault();
    }
  };
  BG.input = input;
})();
