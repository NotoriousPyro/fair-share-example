/* Real Car — optional jobs in free roam: what taxi fares and other jobs share.
 *
 * RC.jobs = {
 *   add(kind)      a kind of job joins, once, when its script loads:
 *     { name,                in a dedicated city, which holds the job:
 *       errand(),            { working, level, comfort }: somebody is getting
 *                            in or out; how many of the two are done
 *       restore(job),        build the job the city holds; false: not yet
 *       paid(sum),           the city has paid for it
 *       update(dt, free),   every frame of play. free = a new job may be
 *                           offered now: he drives, nobody chases him and no
 *                           story mission, card or other job is on
 *       prompt(),           null, or { text, button, quiet }: what the interact key
 *                           does now, and the word on the phone's button. With
 *                           no button it is only a line to read; quiet: on
 *                           a phone the button alone says it
 *       press(),            the interact key, while a prompt with a button shows
 *       end(why) }          the job is over: 'mission', 'arrest' or 'reset'
 *   start(kind, job)   a job begins: { objective(), target() } give the
 *                  mission text and { x, z } for the arrow, the map and the
 *                  green marker; either may answer null
 *   finish(kind)   it is over, however it ended
 *   active         the kind whose job is on, or null
 *   prompt()       the prompt that shows, for the HUD's action button
 *   objective(), target()   for the missions module, which shows them when
 *                  no story mission has something to show
 *   say(text)      a line in the middle of the screen for a few seconds
 *   update(dt), end(why)    for the shell
 * }
 *
 * One job at a time, and a story mission always goes first: starting one
 * ends the job.
 *
 * In a dedicated city the job is the city's (js/lan/mission-state.js): it
 * hears what happens, and only it pays. */
window.RC = window.RC || {};
RC.jobs = (function () {
  'use strict';

  var SAY = 3.5;             /* s */
  var UNHEARD = 3;           /* s for a dedicated city to answer */

  var kinds = [], job = null, shown = null;
  var line = null, said = '', saidFor = 0;
  var marker = null;
  var held = false, pressed = false;
  var apart = 0, mine = false;   /* s the city and he have differed; its job */
  var api = { active: null };

  function shared() { return !!(RC.lanMissions && RC.lanMissions.shared()); }

  /* among friends in a browser's game there are no jobs */
  function frozen() { return !!(RC.lan && RC.lan.role) && !shared(); }

  function cityJob() { return shared() ? RC.lanMissions.state().job : null; }

  function named(name) {
    return kinds.filter(function (k) { return k.name === name; })[0];
  }

  /* what the city holds and what he sees are kept the same */
  function agree(dt) {
    if (!shared()) {
      if (mine) api.end('reset');     /* he left: it stayed in the city */
      return;
    }
    var said = cityJob(), kind = api.active;
    if (kind) {
      mine = true;
      if (said && said.kind === kind.name) {
        apart = 0;
        var now = kind.errand();
        if (now.working && !said.working) RC.lanMissions.claim(['work']);
        else if (now.level > said.phase) {
          RC.lanMissions.claim(said.working ? ['done', now.comfort] : ['work']);
        } else if (now.comfort < said.comfort) RC.lanMissions.claim(['comfort', now.comfort]);
      } else if ((apart += dt) > UNHEARD) api.end('lost');
    } else if (!said) apart = 0;
    else if (mine) {                  /* over here, still held there */
      if ((apart += dt) > UNHEARD) RC.lanMissions.claim(['drop']);
    } else if (named(said.kind).restore(said)) mine = true;
  }

  /* the city's countdown, shown while it runs */
  function countdown(said) {
    var full = said.kind === 'taxi' ? RC.missionRules.WAITS : RC.missionRules.AWAY;
    return said.left < full ? said.left + ' s left' : '';
  }

  function playing() { return !!RC.app && RC.app.getState() === 'play'; }

  function interactCode() {
    var keys = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
    return (keys && keys.interact && keys.interact[0]) || 'KeyE';
  }

  function driving() { return RC.player.state.mode === 'driving'; }

  /* The interact key already does something else at this place. */
  function keyTaken() {
    var shop = RC.data.pois.shop, ps = RC.player.state;
    var at = driving() ? RC.car.state.pos : ps.pos;
    return !at || Math.hypot(shop.x - at.x, shop.z - at.z) <= (shop.radius || 10) ||
      [RC.dealership, RC.garage, RC.fenceShop, RC.burglary, RC.bankRobbery, RC.gardenBoundaries].some(function (m) {
        return m && m.hint && m.hint();
      });
  }

  function currentPrompt() {
    if (frozen()) return null;
    if (!playing() || RC.arrest.active || RC.missions.busy()) return null;
    var found = null;
    kinds.some(function (k) {
      if (api.active && api.active !== k) return false;
      found = k.prompt();
      if (found) found.kind = k;
      return !!found;
    });
    return found && found.button && keyTaken() ? null : found;
  }

  function showLine() {
    var text = !playing() ? '' : saidFor > 0 ? said : '';
    /* a touch screen played with the keyboard shows no buttons (keys-play) */
    var buttons = RC.player.touch() && !document.body.classList.contains('keys-play');
    if (shown && !(shown.quiet && buttons)) {
      /* on a phone the button beside it already names the action */
      text = !shown.button ? shown.text :
        buttons ? shown.text.charAt(0).toUpperCase() + shown.text.slice(1) : 'Press E: ' + shown.text;
    }
    if (!line) {
      if (!text) return;
      line = document.createElement('div');
      line.className = 'shop-msg burglary-msg';
      line.id = 'job-line';
      line.setAttribute('role', 'status');
      document.body.appendChild(line);
    }
    if (line.textContent !== text) line.textContent = text;
    line.style.display = text ? '' : 'none';
  }

  function showMarker() {
    var at = api.target();
    if (!at && !marker) return;
    if (!marker) {
      marker = RC.missions.makeMarker(0x7ddf7d);
      marker.name = 'job-marker';
      RC.core.scene.add(marker);
    }
    marker.visible = !!at;
    if (at) marker.position.set(at.x, 0, at.z);
  }

  api.add = function (kind) { kinds.push(kind); };
  api.start = function (kind, what) { api.active = kind; job = what; apart = 0; };
  api.finish = function (kind) {
    if (api.active !== kind) return;
    api.active = job = null;
  };
  api.prompt = function () { return shown; };
  api.objective = function () {
    var said = cityJob(), time = said ? countdown(said) : '';
    var text = (job && job.objective()) || (time && (said.kind === 'taxi' ?
      'Get back behind the wheel for ' + said.name : 'Get back into an ambulance for your call'));
    return (text || '') + (text && time ? ' \u00b7 ' + time : '');
  };
  api.paid = function (name, sum) {
    var kind = named(name);
    if (!kind) return;
    mine = false;
    RC.save.addWallet(sum);
    kind.paid(sum);
  };
  api.target = function () { return (job && job.target()) || null; };
  /* where a job on offer waits to be picked up, if its kind says so */
  api.pickup = function () {
    for (var i = 0; !api.active && i < kinds.length; i++) {
      var at = kinds[i].pickup && kinds[i].pickup();
      if (at) return at;
    }
    return null;
  };
  api.say = function (text) { said = text; saidFor = SAY; };

  api.end = function (why) {
    kinds.forEach(function (k) { k.end(why); });
    api.active = job = shown = null;
    if (why === 'reset') { saidFor = apart = 0; mine = false; }
    showMarker();
    showLine();
  };

  api.update = function (dt) {
    if (frozen()) {
      /* solo jobs freeze in a shared game, with no line, button or marker */
      shown = null;
      if (line) line.style.display = 'none';
      if (marker) marker.visible = false;
      return;
    }
    var down = !!RC.core.input.keys[interactCode()];
    var edge = pressed || (down && !held);
    held = down;
    pressed = false;
    saidFor -= dt;
    if (RC.arrest.active || RC.player.down) {
      if (api.active) api.end('arrest');
    } else if (api.active && RC.missions.active()) api.end('mission');
    if (edge && shown && shown.button) shown.kind.press();
    var free = !api.active && driving() && !RC.missions.busy() && !RC.arrest.active &&
      !RC.player.down && !(RC.police.state.wanted > 0);
    agree(dt);
    kinds.forEach(function (k) { k.update(dt, free && !api.active && !cityJob()); });
    shown = currentPrompt();
    showMarker();
    showLine();
  };

  window.addEventListener('keydown', function (e) {
    /* a tap between two frames counts; a key held in a menu does not */
    if (e.repeat || e.code !== interactCode()) return;
    if (playing()) pressed = true;
    else held = true;
  });

  return api;
})();
