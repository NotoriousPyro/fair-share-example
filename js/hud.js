/* Real Car — hud: speedometer, gear, wanted stars, objective, buttons and
   touch controls. All of its DOM is created here, from JS. */
window.RC = window.RC || {};
RC.hud = (function () {
  'use strict';

  var root = null;
  var speedEl = null;
  var gearEl = null;
  var starEls = [];
  var objectiveEl = null;
  var muteBtn = null;

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  function svgEl(tag, attrs) {
    var ns = 'http://www.w3.org/2000/svg';
    var e = document.createElementNS(ns, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function starSvg() {
    var svg = svgEl('svg', { viewBox: '0 0 24 24', 'class': 'star' });
    svg.appendChild(
      svgEl('polygon', {
        points: '12,2.5 14.9,8.6 21.5,9.3 16.6,13.8 18,20.5 12,17.2 6,20.5 7.4,13.8 2.5,9.3 9.1,8.6'
      })
    );
    return svg;
  }

  function triangleSvg(dir) {
    var svg = svgEl('svg', { viewBox: '0 0 24 24', 'class': 'tri' });
    svg.appendChild(
      svgEl('polygon', { points: dir < 0 ? '15,4 15,20 5,12' : '9,4 9,20 19,12' })
    );
    return svg;
  }

  function holdButton(id, content, onDown, onUp, className) {
    var b = el('button', 'ctrl ' + (className || ''));
    b.id = id;
    b.type = 'button';
    if (typeof content === 'string') b.textContent = content;
    else if (content) b.appendChild(content);
    var held = false;
    function down(e) {
      e.preventDefault();
      held = true;
      b.classList.add('held');
      if (b.setPointerCapture && typeof e.pointerId !== 'undefined') {
        try {
          b.setPointerCapture(e.pointerId);
        } catch (err) { /* ignore */ }
      }
      onDown();
    }
    function up() {
      if (!held) return;
      held = false;
      b.classList.remove('held');
      onUp();
    }
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('lostpointercapture', up);
    return b;
  }

  function init() {
    root = el('div', 'hud');
    root.id = 'hud';

    var dash = el('div', 'panel dash');
    var speedBox = el('div', 'speed-box');
    speedEl = el('span', 'speed', '0');
    speedBox.appendChild(speedEl);
    speedBox.appendChild(el('span', 'unit', 'km/h'));
    dash.appendChild(speedBox);
    var gearBox = el('div', 'gear-box');
    gearBox.appendChild(el('span', 'gear-label', 'Gear'));
    gearEl = el('span', 'gear', 'N');
    gearBox.appendChild(gearEl);
    dash.appendChild(gearBox);
    root.appendChild(dash);

    objectiveEl = el('div', 'panel objective', '');
    objectiveEl.id = 'objective';
    root.appendChild(objectiveEl);

    var topRight = el('div', 'top-right');
    var stars = el('div', 'panel stars');
    stars.appendChild(el('span', 'stars-label', 'Wanted'));
    for (var i = 0; i < 3; i++) {
      var s = starSvg();
      starEls.push(s);
      stars.appendChild(s);
    }
    topRight.appendChild(stars);

    var btns = el('div', 'hud-buttons');
    var camBtn = el('button', 'hud-btn', 'Camera');
    camBtn.id = 'btn-camera';
    camBtn.type = 'button';
    camBtn.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      if (RC.app && RC.app.toggleCamera) RC.app.toggleCamera();
    });
    muteBtn = el('button', 'hud-btn', 'Mute');
    muteBtn.id = 'btn-mute';
    muteBtn.type = 'button';
    muteBtn.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      if (RC.app && RC.app.toggleMute) RC.app.toggleMute();
    });
    btns.appendChild(camBtn);
    btns.appendChild(muteBtn);
    topRight.appendChild(btns);
    root.appendChild(topRight);

    var touch = el('div', 'touch');
    touch.id = 'touch-controls';
    var steer = el('div', 'ctrl-group');
    steer.appendChild(
      holdButton(
        'btn-left',
        triangleSvg(-1),
        function () { RC.core.input.touch.left = true; },
        function () { RC.core.input.touch.left = false; },
        'steer'
      )
    );
    steer.appendChild(
      holdButton(
        'btn-right',
        triangleSvg(1),
        function () { RC.core.input.touch.right = true; },
        function () { RC.core.input.touch.right = false; },
        'steer'
      )
    );
    var pedals = el('div', 'ctrl-group');
    pedals.appendChild(
      holdButton(
        'btn-brake',
        el('span', 'pedal-label', 'Brake'),
        function () { RC.core.input.touch.brake = true; },
        function () { RC.core.input.touch.brake = false; },
        'pedal brake'
      )
    );
    pedals.appendChild(
      holdButton(
        'btn-gas',
        el('span', 'pedal-label', 'Gas'),
        function () { RC.core.input.touch.gas = true; },
        function () { RC.core.input.touch.gas = false; },
        'pedal gas'
      )
    );
    touch.appendChild(steer);
    touch.appendChild(pedals);
    root.appendChild(touch);

    document.body.appendChild(root);
  }

  function update(carState) {
    if (!root) return;
    var kmh = Math.round(Math.abs(carState.speed) * 3.6);
    speedEl.textContent = String(kmh);
    var gear = 'N';
    if (carState.speed < -0.2) gear = 'R';
    else if (kmh > 1) gear = String(carState.gear);
    gearEl.textContent = gear;
    setStars(RC.police ? RC.police.state.wanted : 0);
  }

  function setStars(n) {
    for (var i = 0; i < starEls.length; i++) {
      starEls[i].setAttribute('class', i < n ? 'star on' : 'star');
    }
  }

  function setObjective(text) {
    if (objectiveEl) objectiveEl.textContent = text;
  }

  function show(v) {
    if (root) root.style.display = v ? 'block' : 'none';
  }

  function setMuted(m) {
    if (muteBtn) muteBtn.textContent = m ? 'Unmute' : 'Mute';
  }

  return {
    init: init,
    update: update,
    setStars: setStars,
    setObjective: setObjective,
    show: show,
    setMuted: setMuted
  };
})();
