/* Block Golf app: boots engine, ui and game; owns the render loop; wires
 * BG.input -> BG.game.onShot; owns the menus and the mute persistence.
 * The only file that knows all modules. Classic script, window.BG.app.
 *
 * Load note: index.html loads js/stub.js then js/app.js only. This file
 * pulls in js/ui.js and js/builder.js itself when they are not loaded yet
 * (stub mode). At the join, index.html loads the real modules including
 * ui.js and builder.js, so BG.ui / BG.builder already exist and nothing is
 * injected twice. */
window.BG = window.BG || {};

(function () {
  'use strict';

  var MUTE_KEY = 'block-golf-muted';

  function loadScript(src, done) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = function () { done(); };
    s.onerror = function () { done(); };
    document.body.appendChild(s);
  }

  var app = {
    _env: null,
    _muted: false,
    _started: false,

    start: function () {
      if (this._started) return;
      var self = this;
      // stub mode: ui.js / builder.js are not loaded by index.html yet
      if (!BG.ui) {
        loadScript('js/ui.js', function () {
          if (!BG.builder) loadScript('js/builder.js', function () { self._boot(); });
          else self._boot();
        });
      } else if (!BG.builder) {
        loadScript('js/builder.js', function () { self._boot(); });
      } else {
        this._boot();
      }
    },

    _boot: function () {
      if (this._started) return;
      this._started = true;

      var sceneEl = document.getElementById('scene');
      var uiEl = document.getElementById('ui');

      this._env = null;
      if (BG.engine && BG.engine.init) {
        try { this._env = BG.engine.init(sceneEl); } catch (e) { this._env = null; }
      }
      if (BG.ui && BG.ui.init) BG.ui.init(uiEl);

      // mute persists across reloads; owned here so it survives the join
      try { this._muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { this._muted = false; }
      if (BG.sound && BG.sound.setMuted) BG.sound.setMuted(this._muted);
      if (BG.ui && BG.ui.setMuted) BG.ui.setMuted(this._muted);

      // render loop: the engine owns it when it provides one
      var self = this;
      var update = function (dt) {
        if (BG.game && BG.game.update) BG.game.update(dt);
      };
      if (BG.engine && BG.engine.startLoop) {
        BG.engine.startLoop(function (dt) {
          update(dt);
          if (BG.engine.render) BG.engine.render();
        });
      } else {
        var last = performance.now();
        var frame = function (now) {
          var dt = Math.min(0.05, (now - last) / 1000);
          last = now;
          update(dt);
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }

      // input -> game
      if (BG.input && BG.input.attach) {
        BG.input.attach(sceneEl);
        if (BG.input.onShot) {
          BG.input.onShot(function (shot) {
            if (BG.game && BG.game.onShot) BG.game.onShot(shot);
          });
        }
      }

      // game -> menus (+ a one-time how-to-shoot hint per game)
      var hinted = false;
      if (BG.game && BG.game.onStateChange) {
        BG.game.onStateChange(function (state) {
          if (state === 'menu') {
            hinted = false;
            self.showMenu();
          } else if ((state === 'aim' || state === 'custom') && !hinted) {
            hinted = true;
            if (BG.ui && BG.ui.toast) {
              BG.ui.toast('Drag back from the ball, then release to shoot');
            }
          }
        });
      }
      if (BG.builder) {
        BG.builder.onClose = function () {
          if (BG.game) BG.game.state = 'menu';
          self.showMenu();
        };
      }

      this.showMenu();
    },

    showMenu: function () {
      var self = this;
      if (!BG.ui || !BG.ui.showMenu) return;
      if (BG.input && BG.input.enabled) BG.input.enabled(false);
      BG.ui.showMenu(function (action) {
        if (action === 'play') {
          BG.ui.showSetup(function (names) {
            if (!names) { self.showMenu(); return; }
            if (BG.game && BG.game.start) BG.game.start(names);
          });
        } else if (action === 'builder') {
          if (BG.builder && BG.builder.open) BG.builder.open(self._env);
        } else if (action === 'sound') {
          self.setMuted(!self._muted);
          self.showMenu();
        }
      });
    },

    setMuted: function (b) {
      this._muted = !!b;
      try { localStorage.setItem(MUTE_KEY, this._muted ? '1' : '0'); } catch (e) {}
      if (BG.sound && BG.sound.setMuted) BG.sound.setMuted(this._muted);
      if (BG.ui && BG.ui.setMuted) BG.ui.setMuted(this._muted);
    }
  };

  BG.app = app;

  // index.html loads exactly js/stub.js then js/app.js, so the app starts itself.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { BG.app.start(); });
  } else {
    BG.app.start();
  }
})();
