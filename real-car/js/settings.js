/* Real Car — attach settings after the app has built the pause menu. */
window.addEventListener('DOMContentLoaded', function () {
  'use strict';

  var pause = document.getElementById('pause-menu');
  var menu = pause.querySelector('.menu-box');
  var panel = document.createElement('div');
  panel.className = 'menu-box';
  panel.style.display = 'none';
  var title = document.createElement('h1');
  title.className = 'title';
  title.textContent = 'Settings';
  panel.appendChild(title);
  pause.appendChild(panel);
  panel.id = 'settings-panel';

  function button(id, label, action) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'big-btn secondary';
    b.id = id;
    b.textContent = label;
    b.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      action();
    });
    return b;
  }

  var open = button('btn-settings', 'Settings', function () {
    menu.style.display = 'none';
    panel.style.display = 'flex';
    toggle.focus();
  });
  menu.classList.add('controls-box');
  document.getElementById('btn-resume').after(open);

  function back() {
    panel.style.display = 'none';
    menu.style.display = '';
    open.focus();
  }

  /* Escape returns one level before the HUD can resume driving. */
  window.addEventListener('keydown', function (event) {
    if (event.code !== 'Escape' || panel.style.display === 'none') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    back();
  }, true);

  var save = RC.save.load();
  var toggle = button('btn-show-fps', 'Show FPS', function () {
    save.showFPS = !save.showFPS;
    RC.save.save();
    sync();
  });
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-label', 'Show FPS');
  var status = document.createElement('span');
  status.style.cssText = 'float:right;text-align:center;min-width:3em;font-size:14px;line-height:22px;border-radius:12px';
  toggle.style.textAlign = 'left';
  toggle.appendChild(status);
  panel.appendChild(toggle);
  var close = button('btn-settings-back', 'Back', back);
  close.className = 'big-btn';
  panel.appendChild(close);

  var counter = document.createElement('span');
  counter.id = 'fps-counter';
  counter.style.cssText = 'font:bold 12px monospace;padding-right:6px;border-right:1px solid #667581';
  document.querySelector('#hud .stars').prepend(counter);
  /* On an upright phone the line would run under the buttons on the
     right: break it, so the stars stay in the picture. */
  var narrow = document.createElement('style');
  narrow.textContent = '@media (max-width: 480px) { #fps-counter:not([hidden]) ' +
    '{ display: inline-block; vertical-align: middle; max-width: 20ch; line-height: 1.2 } }';
  document.head.appendChild(narrow);
  var request, start, frames;

  /* the version rides along so it is readable at a glance in play,
     with or without the FPS part (leader report: both were only
     findable by digging through Settings) */
  function versionTag() {
    return (RC.version || 'unknown') + ' · build ' + (RC.build || 'dev');
  }

  function measure(now) {
    if (RC.app.getState() !== 'play' || document.hidden) {
      start = null;
      counter.hidden = true;
    } else if (start === null) {
      start = now;
      frames = 0;
    } else {
      frames++;
      if (now - start >= 500) {
        counter.textContent = versionTag() + ' · ' + Math.round(frames * 1000 / (now - start)) + ' FPS';
        counter.hidden = false;
        start = now;
        frames = 0;
      }
    }
    request = requestAnimationFrame(measure);
  }

  function sync() {
    var enabled = save.showFPS === true;
    toggle.setAttribute('aria-checked', String(enabled));
    status.textContent = enabled ? 'On' : 'Off';
    status.style.background = enabled ? '#2364bd' : '#101c28';
    if (enabled) {
      counter.hidden = true;   /* measure() reveals it on the next play tick */
      start = null;
      request = requestAnimationFrame(measure);
    } else {
      if (request !== undefined) cancelAnimationFrame(request);
      counter.textContent = versionTag();   /* version stays readable */
      counter.hidden = false;
    }
  }
  sync();
});
