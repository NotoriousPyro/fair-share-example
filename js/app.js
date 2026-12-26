/* Toy Trains — the app. Owns the screen flow: main menu, level select, the
   build-and-drive loop for a level, the win screen, and free play with saved
   tracks. Level depots and houses are marked fixed so that clearing the grid
   while building keeps them. */
window.TT = window.TT || {};
TT.app = (function () {
  'use strict';
  var levels = [];
  var current = null; // { mode, level, track, name, game, builder, builderCb, pollTimer }
  var app = { boot: boot, current: null };
  var FREE_TOOLS = ['straight', 'curve', 'junction', 'depot', 'house', 'erase'];
  var LEVEL_TOOLS = ['straight', 'curve', 'junction', 'erase'];

  function setCurrent(c) {
    current = c;
    app.current = c;
  }
  function clearStage() {
    // screens clear the scene on entry and stop their loop on exit
    if (TT.engine.stopLoop) TT.engine.stopLoop();
    if (TT.engine.clearScene) TT.engine.clearScene();
  }
  function stopPolling() {
    if (current && current.pollTimer) {
      clearInterval(current.pollTimer);
      current.pollTimer = null;
    }
  }
  function exitCurrent() {
    stopPolling();
    if (current) {
      if (current.builderCb) current.builderCb.onExit = null; // tearing down, not closing
      if (current.game) current.game.destroy();
      if (current.builder) current.builder.destroy();
    }
    setCurrent(null);
    TT.ui.hint(null);
    TT.ui.hideSaveDialog();
  }

  /* ----- menu ----- */
  function showMenu() {
    exitCurrent();
    clearStage();
    TT.ui.show('menu');
    TT.ui.menu(TT.sound.muted(), menuHandlers());
  }
  function menuHandlers() {
    return {
      onPlay: showLevels,
      onFree: showFree,
      onSound: function () {
        TT.sound.setMuted(!TT.sound.muted());
        TT.ui.menu(TT.sound.muted(), menuHandlers());
      }
    };
  }

  /* ----- level select ----- */
  function showLevels() {
    exitCurrent();
    clearStage();
    TT.ui.show('levels');
    TT.ui.levels(levels, function (lv) { return TT.store.getStars(lv.id); }, startLevel, showMenu);
  }

  /* ----- a level: build first, then drive ----- */
  function startLevel(level) {
    exitCurrent();
    var track = TT.track.create(level.cols, level.rows);
    level.fixed.forEach(function (p) {
      TT.track.set(track, JSON.parse(JSON.stringify(p)));
    });
    track.depot = level.depot
      ? { x: level.depot.x, z: level.depot.z, fixed: true }
      : null;
    track.houses = level.houses.map(function (h) {
      return { x: h.x, z: h.z, color: h.color, wants: h.wants || 1, fixed: true };
    });
    setCurrent({ mode: 'level', level: level, track: track });
    TT.ui.show('play');
    TT.ui.showHud('level');
    TT.ui.bindHud(hudHandlers());
    TT.ui.setBuildMode(true);
    resetHud();
    openBuilder(LEVEL_TOOLS, function () { startDrive(); });
  }
  function resetHud() {
    if (!current) return;
    TT.ui.updateHud(
      { speed: 0, aboard: 0, served: 0, houses: current.track.houses.length, elapsed: 0 },
      TT.sound.muted()
    );
  }
  function openBuilder(tools, onDone) {
    var buildCb = {
      onChange: function () {},
      onExit: function () {
        // the builder closed itself (Done -> destroy -> onExit)
        if (!current) return;
        current.builder = null;
        current.builderCb = null;
        onDone();
      }
    };
    var b = TT.builder.open(TT.ui.stage(), current.track, { tools: tools, allowFixedEdits: false }, buildCb);
    if (current) {
      current.builder = b;
      current.builderCb = buildCb;
    }
  }

  function startDrive() {
    if (!current) return;
    TT.ui.hint(null);
    var track = current.track;
    var isLevel = current.mode === 'level';
    var spec = {
      track: track,
      depot: track.depot,
      houses: track.houses,
      par: isLevel ? current.level.par : 0,
      levelId: isLevel ? current.level.id : null
    };
    var game = TT.game.start(TT.ui.stage(), spec, {
      onWin: function (res) { onWin(res); },
      onExit: function () { stopPolling(); },
      onHint: function (text) { TT.ui.hint(text); }
    });
    current.game = game;
    TT.ui.setBuildMode(false);
    TT.ui.updateHud(game.state(), TT.sound.muted());
    stopPolling();
    current.pollTimer = setInterval(function () {
      if (current && current.game) TT.ui.updateHud(current.game.state(), TT.sound.muted());
    }, 200);
  }
  function hudHandlers() {
    return {
      onGo: function () { if (current && current.game) current.game.go(); },
      onStop: function () { if (current && current.game) current.game.stop(); },
      onFaster: function () { if (current && current.game) current.game.faster(); },
      onSlower: function () { if (current && current.game) current.game.slower(); },
      onWhistle: function () { if (current && current.game) current.game.whistle(); },
      onBuild: function () { if (current && current.game) current.game.build(); },
      onMute: function () {
        TT.sound.setMuted(!TT.sound.muted());
        if (current && current.game) TT.ui.updateHud(current.game.state(), TT.sound.muted());
      },
      onMenu: function () {
        // while building, Menu returns to the main menu (builds are not saved)
        var building = !current || !current.game ||
          (current.game.state && current.game.state().building);
        if (building) { showMenu(); return; }
        if (current && current.mode === 'free') showFree();
        else showLevels();
      },
      onSave: function () { saveCurrentTrack(); }
    };
  }

  /* ----- winning ----- */
  function onWin(res) {
    if (!current || current.mode !== 'level') return;
    var level = current.level;
    TT.store.setStars(level.id, res.stars);
    stopPolling();
    clearStage();
    var idx = levels.indexOf(level);
    var next = idx >= 0 && idx + 1 < levels.length ? levels[idx + 1] : null;
    TT.ui.show('win');
    TT.ui.win(
      { time: res.time, stars: res.stars, hasNext: !!next },
      {
        onNext: function () { if (next) startLevel(next); },
        onReplay: function () { startLevel(level); },
        onMenu: showLevels
      }
    );
  }

  /* ----- free play ----- */
  function showFree() {
    exitCurrent();
    clearStage();
    TT.ui.show('free');
    TT.ui.free(TT.store.tracks(), {
      onNew: newFreeTrack,
      onDrive: driveSavedTrack,
      onDelete: function (id) {
        TT.store.deleteTrack(id);
        showFree();
      },
      onBack: showMenu
    });
  }
  function newFreeTrack() {
    exitCurrent();
    setCurrent({ mode: 'free', track: TT.track.create(12, 12), name: '' });
    TT.ui.show('play');
    TT.ui.showHud('free');
    TT.ui.bindHud(hudHandlers());
    TT.ui.setBuildMode(true);
    resetHud();
    openBuilder(FREE_TOOLS, function () { saveDialogThenDrive(''); });
  }
  function driveSavedTrack(id) {
    var track = TT.store.loadTrack(id);
    if (!track) return;
    var meta = null;
    TT.store.tracks().forEach(function (t) { if (t.id === id) meta = t; });
    exitCurrent();
    setCurrent({ mode: 'free', track: track, name: meta ? meta.name : '' });
    TT.ui.show('play');
    TT.ui.showHud('free');
    TT.ui.bindHud(hudHandlers());
    resetHud();
    startDrive();
  }
  function saveDialogThenDrive(defaultName) {
    TT.ui.saveDialog(defaultName, {
      onSave: function (name) {
        var clean = String(name || '').trim();
        if (!clean) return; // wait for a real name
        TT.ui.hideSaveDialog();
        if (current) {
          current.name = clean;
          TT.store.saveTrack(clean, current.track);
        }
        startDrive();
      },
      onCancel: function () {
        TT.ui.hideSaveDialog();
        startDrive();
      }
    });
  }
  function saveCurrentTrack() {
    if (!current || current.mode !== 'free') return;
    if (current.game) current.game.stop(); // pause the drive while the dialog is up
    TT.ui.saveDialog(current.name || '', {
      onSave: function (name) {
        var clean = String(name || '').trim();
        if (!clean) return;
        TT.ui.hideSaveDialog();
        current.name = clean;
        TT.store.saveTrack(clean, current.track);
      },
      onCancel: function () { TT.ui.hideSaveDialog(); }
    });
  }

  /* ----- boot ----- */
  var booted = false;
  function boot() {
    TT.store.load();
    TT.sound.syncFromStore();
    if (!booted) {
      /* the DOM and the engine are built exactly once: ui.init would wipe
       * the stage (and the canvas in it), and the engine is a singleton.
       * A re-boot only re-reads the store and returns to the menu; a real
       * page reload rebuilds everything from scratch. */
      TT.ui.init(document.getElementById('app'));
      if (TT.engine.init) TT.engine.init(TT.ui.stage()); // once, for the app's lifetime
      booted = true;
    }
    levels = TT.levels.list();
    app.current = null;
    showMenu();
  }

  return app;
})();

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', TT.app.boot);
  } else {
    TT.app.boot();
  }
}
