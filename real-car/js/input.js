/* Real Car — js/input.js: which controls are on screen. The occasional
   commands wait behind one More button, and the touch controls step aside
   while he plays with the keyboard. Where they stand is in css/style.css
   (body.touch-ui, body.more-open, body.keys-play). */
(function () {
  'use strict';
  var KEYS = /^(Arrow|Key[WASDFR]$|Space$|Shift)/;
  var body = document.body, more = null, menu = null;

  function open(on) {
    body.classList.toggle('more-open', on);
    more.setAttribute('aria-expanded', String(on));
  }

  /* the same rule the touch controls themselves follow (player.js) */
  function touchUi() {
    body.classList.toggle('touch-ui', window.innerWidth < 761 ||
      (navigator.maxTouchPoints || 0) > 0 || window.matchMedia('(pointer: coarse)').matches);
  }

  /* the HUD is built after the page has loaded its scripts */
  function mount() {
    menu = document.querySelector('.hud-buttons');
    var horn = document.getElementById('btn-horn');
    var reload = document.getElementById('btn-reload');
    if (!menu || !horn || !reload) return void requestAnimationFrame(mount);
    menu.id = 'more-menu';
    menu.appendChild(horn);
    /* driving, Reload waits behind More; on foot the same button is Kick or
       Reload among the combat buttons, where it came from */
    var strip = reload.parentNode, after = reload.nextSibling;
    (function share() {
      var p = window.RC && RC.player && RC.player.state;
      if (p && p.mode === 'foot') {
        if (reload.parentNode === menu) strip.insertBefore(reload, after);
      } else if (reload.parentNode !== menu) menu.appendChild(reload);
      requestAnimationFrame(share);
    })();
    more = document.createElement('button');
    more.id = 'btn-more';
    more.type = 'button';
    more.textContent = 'More';
    more.setAttribute('aria-controls', 'more-menu');
    menu.parentNode.insertBefore(more, menu);
    open(false);
    more.addEventListener('click', function () {
      more.blur();
      open(!body.classList.contains('more-open'));
    });
    /* a tap anywhere else puts it away; horn and reload stay for another */
    document.addEventListener('pointerdown', function (e) {
      if (e.target !== more && !menu.contains(e.target)) open(false);
    }, true);
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b && b !== horn && b !== reload) open(false);
    });
  }

  window.addEventListener('keydown', function (e) {
    if (e.code === 'Escape' && more) open(false);
    if (KEYS.test(e.code) && !/INPUT|TEXTAREA/.test(e.target.tagName)) body.classList.add('keys-play');
  });
  window.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch') body.classList.remove('keys-play');
  }, true);
  window.addEventListener('resize', touchUi);
  touchUi();
  mount();
})();
