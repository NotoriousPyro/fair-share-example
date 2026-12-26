/* Toy Trains — the screens. Builds the DOM for the main menu, level select,
   the drive HUD, the win screen and the free-play list, and keeps them up to
   date. The app wires the buttons to the game. */
window.TT = window.TT || {};
TT.ui = (function () {
  'use strict';
  var refs = {};

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(id, label, cls) {
    var b = el('button', 'tt-btn ' + (cls || ''), label);
    b.id = id;
    b.type = 'button';
    return b;
  }
  function starSVG(filled) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '26');
    svg.setAttribute('height', '26');
    svg.setAttribute('class', 'tt-star' + (filled ? ' tt-star-on' : ''));
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M12 2.5l2.95 6.26 6.55.7-4.9 4.5 1.35 6.54L12 17.9l-5.95 3.6 1.35-6.54-4.9-4.5 6.55-.7z');
    svg.appendChild(path);
    return svg;
  }
  function starRow(n, total) {
    var row = el('span', 'tt-stars');
    for (var i = 0; i < (total || 3); i++) row.appendChild(starSVG(i < n));
    return row;
  }
  function fmtTime(seconds) {
    var s = Math.max(0, Math.round(seconds));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function init(root) {
    root.innerHTML = '';

    /* main menu */
    var menu = el('div', 'screen tt-menu');
    menu.id = 'screen-menu';
    menu.appendChild(el('h1', 'tt-title', 'Toy Trains'));
    var menuButtons = el('div', 'tt-menu-buttons');
    refs.btnPlay = button('btn-play', 'Play', 'tt-big-btn tt-play');
    refs.btnFree = button('btn-free', 'Free play', 'tt-big-btn tt-blue');
    refs.btnSound = button('btn-sound', 'Sound: on', 'tt-big-btn');
    menuButtons.appendChild(refs.btnPlay);
    menuButtons.appendChild(refs.btnFree);
    menuButtons.appendChild(refs.btnSound);
    menu.appendChild(menuButtons);
    root.appendChild(menu);
    refs.menu = menu;

    /* level select */
    var levels = el('div', 'screen');
    levels.id = 'screen-levels';
    levels.appendChild(el('h2', 'tt-h2', 'Choose a level'));
    refs.levelList = el('div', 'tt-list');
    refs.levelList.id = 'level-list';
    levels.appendChild(refs.levelList);
    refs.btnLevelsBack = button('btn-levels-back', 'Back', 'tt-big-btn');
    levels.appendChild(refs.btnLevelsBack);
    root.appendChild(levels);
    refs.levels = levels;

    /* free play */
    var free = el('div', 'screen');
    free.id = 'screen-free';
    free.appendChild(el('h2', 'tt-h2', 'Free play'));
    free.appendChild(el('p', 'tt-sub', 'Build any track you like, save it, and drive it whenever you want.'));
    refs.trackList = el('div', 'tt-list');
    refs.trackList.id = 'track-list';
    free.appendChild(refs.trackList);
    var freeButtons = el('div', 'tt-row');
    refs.btnNewTrack = button('btn-new-track', 'New track', 'tt-big-btn tt-green');
    refs.btnFreeBack = button('btn-free-back', 'Back', 'tt-big-btn');
    freeButtons.appendChild(refs.btnNewTrack);
    freeButtons.appendChild(refs.btnFreeBack);
    free.appendChild(freeButtons);
    root.appendChild(free);
    refs.free = free;

    /* the drive */
    var play = el('div', 'screen');
    play.id = 'screen-play';
    refs.stage = el('div', 'tt-stage');
    refs.stage.id = 'stage';
    play.appendChild(refs.stage);
    refs.hint = el('div', 'tt-hint tt-hidden');
    refs.hint.id = 'hint';
    play.appendChild(refs.hint);
    var hud = el('div', 'tt-hud');
    hud.id = 'hud';
    var hudInfo = el('div', 'tt-hud-info');
    refs.hudSpeed = el('span', 'tt-chip');
    refs.hudSpeed.id = 'hud-speed';
    refs.hudParcels = el('span', 'tt-chip');
    refs.hudParcels.id = 'hud-parcels';
    refs.hudServed = el('span', 'tt-chip');
    refs.hudServed.id = 'hud-served';
    refs.hudElapsed = el('span', 'tt-chip');
    refs.hudElapsed.id = 'hud-elapsed';
    hudInfo.appendChild(refs.hudSpeed);
    hudInfo.appendChild(refs.hudParcels);
    hudInfo.appendChild(refs.hudServed);
    hudInfo.appendChild(refs.hudElapsed);
    var hudTop = el('div', 'tt-row tt-hud-top');
    refs.btnMute = button('hud-mute', 'Sound', 'tt-small-btn');
    refs.btnMenu = button('hud-menu', 'Menu', 'tt-small-btn');
    hudTop.appendChild(hudInfo);
    hudTop.appendChild(refs.btnMute);
    hudTop.appendChild(refs.btnMenu);
    hud.appendChild(hudTop);
    /* the standing rule of driving, always visible while driving */
    refs.driveTip = el('div', 'tt-drive-tip tt-hidden',
      'Stop at the depot to load parcels - stop at each house to deliver');
    refs.driveTip.id = 'drive-tip';
    hud.appendChild(refs.driveTip);
    var hudButtons = el('div', 'tt-hud-buttons');
    refs.btnGo = button('hud-go', 'Go', 'tt-drive-btn tt-green');
    refs.btnStop = button('hud-stop', 'Stop', 'tt-drive-btn tt-red');
    refs.btnSlower = button('hud-slower', 'Slower', 'tt-drive-btn');
    refs.btnFaster = button('hud-faster', 'Faster', 'tt-drive-btn');
    refs.btnWhistle = button('hud-whistle', 'Whistle', 'tt-drive-btn tt-blue');
    refs.btnBuild = button('hud-build', 'Build', 'tt-drive-btn tt-wood');
    refs.btnSave = button('hud-save', 'Save', 'tt-drive-btn tt-green tt-hidden');
    [refs.btnGo, refs.btnStop, refs.btnSlower, refs.btnFaster, refs.btnWhistle, refs.btnBuild, refs.btnSave]
      .forEach(function (b) { hudButtons.appendChild(b); });
    hud.appendChild(hudButtons);
    play.appendChild(hud);
    root.appendChild(play);
    refs.play = play;

    /* win screen */
    var win = el('div', 'screen');
    win.id = 'screen-win';
    var card = el('div', 'tt-card');
    card.appendChild(el('h2', 'tt-h2', 'All parcels delivered!'));
    refs.winTime = el('p', 'tt-win-time');
    refs.winTime.id = 'win-time';
    card.appendChild(refs.winTime);
    refs.winStars = el('div', 'tt-win-stars');
    refs.winStars.id = 'win-stars';
    card.appendChild(refs.winStars);
    var winButtons = el('div', 'tt-row');
    refs.btnNext = button('btn-next', 'Next level', 'tt-big-btn tt-green');
    refs.btnReplay = button('btn-replay', 'Play again', 'tt-big-btn');
    refs.btnWinMenu = button('btn-win-menu', 'Levels', 'tt-big-btn');
    winButtons.appendChild(refs.btnNext);
    winButtons.appendChild(refs.btnReplay);
    winButtons.appendChild(refs.btnWinMenu);
    card.appendChild(winButtons);
    win.appendChild(card);
    root.appendChild(win);
    refs.win = win;

    /* save dialog */
    var modal = el('div', 'tt-modal tt-hidden');
    modal.id = 'save-modal';
    var saveCard = el('div', 'tt-card');
    saveCard.appendChild(el('h3', 'tt-h2', 'Save this track'));
    refs.saveName = el('input', 'tt-input');
    refs.saveName.id = 'save-name';
    refs.saveName.type = 'text';
    refs.saveName.maxLength = 40;
    refs.saveName.placeholder = 'Name your track';
    saveCard.appendChild(refs.saveName);
    var saveButtons = el('div', 'tt-row');
    refs.btnSaveConfirm = button('btn-save-confirm', 'Save', 'tt-big-btn tt-green');
    refs.btnSaveCancel = button('btn-save-cancel', 'Cancel', 'tt-big-btn');
    saveButtons.appendChild(refs.btnSaveConfirm);
    saveButtons.appendChild(refs.btnSaveCancel);
    saveCard.appendChild(saveButtons);
    modal.appendChild(saveCard);
    root.appendChild(modal);
    refs.modal = modal;

    refs.screens = {
      menu: menu, levels: levels, free: free, play: play, win: win
    };
  }

  function show(name) {
    Object.keys(refs.screens).forEach(function (k) {
      refs.screens[k].classList.toggle('tt-active', k === name);
    });
  }
  function on(id, fn) {
    var e = document.getElementById(id);
    if (e) e.addEventListener('click', fn);
  }
  function menu(muted, handlers) {
    refs.btnSound.textContent = muted ? 'Sound off' : 'Sound on';
    bind(refs.btnPlay, handlers.onPlay);
    bind(refs.btnFree, handlers.onFree);
    bind(refs.btnSound, handlers.onSound);
  }
  function bind(btn, fn) {
    // replace the handler: clone-free rebinding via a stored slot
    if (btn._ttHandler) btn.removeEventListener('click', btn._ttHandler);
    var wrapped = function () {
      if (TT.sound && TT.sound.click) TT.sound.click();
      fn();
    };
    btn._ttHandler = wrapped;
    btn.addEventListener('click', wrapped);
  }
  function levels(levelList, getStars, onPick, onBack) {
    refs.levelList.innerHTML = '';
    levelList.forEach(function (lv) {
      var row = el('button', 'tt-list-row');
      row.type = 'button';
      row.id = 'level-' + lv.id;
      row.appendChild(el('span', 'tt-list-name', lv.name));
      row.appendChild(starRow(getStars(lv)));
      row.addEventListener('click', function () {
        if (TT.sound && TT.sound.click) TT.sound.click();
        onPick(lv);
      });
      refs.levelList.appendChild(row);
    });
    bind(refs.btnLevelsBack, onBack);
  }
  function free(trackList, handlers) {
    refs.trackList.innerHTML = '';
    if (!trackList.length) {
      refs.trackList.appendChild(el('p', 'tt-sub', 'No saved tracks yet. Tap New track to build one.'));
    }
    trackList.forEach(function (t) {
      var row = el('div', 'tt-list-row tt-track-row');
      row.appendChild(el('span', 'tt-list-name', t.name));
      var drive = button('drive-' + t.id, 'Drive', 'tt-small-btn tt-green');
      var del = button('delete-' + t.id, 'Delete', 'tt-small-btn tt-red');
      bind(drive, function () { handlers.onDrive(t.id); });
      var delArmed = 0;
      bind(del, function () {
        // two-tap confirm: Delete, then Sure?
        var now = Date.now();
        if (now - delArmed < 3000) {
          delArmed = 0;
          handlers.onDelete(t.id);
        } else {
          delArmed = now;
          del.textContent = 'Sure?';
          setTimeout(function () {
            if (Date.now() - delArmed >= 3000) {
              delArmed = 0;
              del.textContent = 'Delete';
            }
          }, 3100);
        }
      });
      row.appendChild(drive);
      row.appendChild(del);
      refs.trackList.appendChild(row);
    });
    bind(refs.btnNewTrack, handlers.onNew);
    bind(refs.btnFreeBack, handlers.onBack);
  }
  function showHud(mode) {
    refs.btnSave.classList.toggle('tt-hidden', mode !== 'free');
    var pad = refs.btnGo.parentNode;
    if (pad) pad.classList.toggle('tt-free', mode === 'free');
  }
  var buildMode = false;
  function applyBuildMode() {
    // drive buttons are inert while building; Menu and sound stay active
    [refs.btnGo, refs.btnStop, refs.btnFaster, refs.btnSlower,
     refs.btnWhistle, refs.btnBuild, refs.btnSave].forEach(function (b) {
      if (!b) return;
      b.disabled = buildMode;
      b.classList.toggle('tt-disabled', buildMode);
    });
    // the driving rule line is for driving, not for building
    if (refs.driveTip) refs.driveTip.classList.toggle('tt-hidden', buildMode);
    // phone CSS hides the inert button grid entirely while building
    if (refs.play) refs.play.classList.toggle('tt-building', buildMode);
  }
  function setBuildMode(on) {
    buildMode = !!on;
    applyBuildMode();
  }
  function bindHud(h) {
    bind(refs.btnGo, h.onGo);
    bind(refs.btnStop, h.onStop);
    bind(refs.btnFaster, h.onFaster);
    bind(refs.btnSlower, h.onSlower);
    bind(refs.btnWhistle, h.onWhistle);
    bind(refs.btnBuild, h.onBuild);
    bind(refs.btnMute, h.onMute);
    bind(refs.btnMenu, h.onMenu);
    bind(refs.btnSave, h.onSave || function () {});
  }
  function updateHud(state, muted) {
    if (state && typeof state.building === 'boolean' && state.building !== buildMode) {
      buildMode = state.building;
      applyBuildMode();
    }
    /* at a standstill Slower would do nothing, and at the top notch Faster
       would: grey them out so the offered controls match what works */
    if (!buildMode) {
      refs.btnSlower.disabled = state.speed <= 0;
      refs.btnSlower.classList.toggle('tt-disabled', state.speed <= 0);
      refs.btnFaster.disabled = state.speed >= 3;
      refs.btnFaster.classList.toggle('tt-disabled', state.speed >= 3);
    }
    var names = ['Stopped', 'Slow', 'Medium', 'Fast'];
    refs.hudSpeed.textContent = 'Speed: ' + (names[state.speed] || 'Stopped');
    refs.hudParcels.textContent = 'Parcels: ' + state.aboard;
    refs.hudServed.textContent = 'Houses: ' + state.served + '/' + state.houses;
    refs.hudElapsed.textContent = 'Time: ' + fmtTime(state.elapsed);
    refs.btnMute.textContent = muted ? 'Sound off' : 'Sound on';
  }
  function hint(text) {
    refs.hint.textContent = text || '';
    refs.hint.classList.toggle('tt-hidden', !text);
  }
  function win(info, handlers) {
    refs.winTime.textContent = 'Time: ' + fmtTime(info.time);
    refs.winStars.innerHTML = '';
    refs.winStars.appendChild(starRow(info.stars));
    refs.btnNext.classList.toggle('tt-hidden', !info.hasNext);
    bind(refs.btnNext, handlers.onNext || function () {});
    bind(refs.btnReplay, handlers.onReplay);
    bind(refs.btnWinMenu, handlers.onMenu);
  }
  function saveDialog(defaultName, handlers) {
    refs.saveName.value = defaultName || '';
    refs.modal.classList.remove('tt-hidden');
    bind(refs.btnSaveConfirm, function () { handlers.onSave(refs.saveName.value); });
    bind(refs.btnSaveCancel, function () { handlers.onCancel(); });
    try { refs.saveName.focus(); } catch (e) {}
  }
  function hideSaveDialog() {
    refs.modal.classList.add('tt-hidden');
  }
  function stage() { return refs.stage; }

  return {
    init: init, show: show, on: on,
    menu: menu, levels: levels, free: free,
    showHud: showHud, bindHud: bindHud, updateHud: updateHud, hint: hint,
    setBuildMode: setBuildMode,
    win: win, saveDialog: saveDialog, hideSaveDialog: hideSaveDialog,
    stage: stage, fmtTime: fmtTime
  };
})();
