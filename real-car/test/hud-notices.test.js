/* node --test real-car/test/hud-notices.test.js — one quiet, current prompt. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  let now = 0, state = 'play';
  const elements = [], overlays = [];
  function node(tag) {
    const classes = new Set(), attrs = {};
    const e = {
      tagName: (tag || 'div').toUpperCase(), id: '', style: {}, textContent: '', hidden: false,
      isConnected: true, children: [], parentNode: null,
      classList: {
        add(...names) { names.forEach(name => classes.add(name)); },
        remove(...names) { names.forEach(name => classes.delete(name)); },
        contains(name) { return classes.has(name); },
        toggle(name, force) {
          const on = force === undefined ? !classes.has(name) : !!force;
          if (on) classes.add(name); else classes.delete(name);
          return on;
        }
      },
      setAttribute(name, value) { attrs[name] = String(value); },
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
      removeAttribute(name) { delete attrs[name]; },
      appendChild(child) { child.parentNode = e; e.children.push(child); return child; },
      querySelector(selector) {
        return e.children.find(child => selector.split(',').some(part =>
          child.tagName === part.trim().toUpperCase())) || null;
      }
    };
    Object.defineProperty(e, 'className', {
      get() { return Array.from(classes).join(' '); },
      set(value) { classes.clear(); String(value).split(/\s+/).filter(Boolean).forEach(name => classes.add(name)); }
    });
    return e;
  }
  const body = node('body');
  const document = {
    body,
    createElement: node,
    getElementById(id) { return elements.find(e => e.id === id) || overlays.find(e => e.id === id) || null; },
    querySelectorAll(selector) {
      if (selector === '.overlay') return overlays;
      if (selector.indexOf('.shop-msg') === -1) return [];
      return elements.filter(e => e.classList.contains('shop-msg') ||
        ['car-fire-warning', 'warhead-line', 'fly-edge'].includes(e.id));
    }
  };
  const context = {
    document, console, innerWidth: 1280, innerHeight: 720,
    performance: { now: () => now },
    getComputedStyle(e) {
      return { display: e.style.display || 'block', visibility: e.style.visibility || 'visible',
        opacity: e.style.opacity === undefined || e.style.opacity === '' ? '1' : String(e.style.opacity) };
    },
    RC: {
      app: { getState: () => state },
      player: { state: { mode: 'driving', pos: { x: 0, z: 0 } }, touch: () => false },
      car: { state: { pos: { x: 0, z: 0 } } },
      data: { pois: {} }
    }
  };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(`${__dirname}/../js/hud-notices.js`, 'utf8'), context);
  function add(className, id, text) {
    const e = node('div');
    e.className = className || '';
    e.id = id || '';
    e.textContent = text || '';
    elements.push(e);
    body.appendChild(e);
    return e;
  }
  return {
    RC: context.RC, add, body, elements, overlays, node,
    now(value) { now = value; }, state(value) { state = value; },
    overlay(id) { const e = node('div'); e.id = id; e.className = 'overlay'; overlays.push(e); body.appendChild(e); return e; }
  };
}

test('repeat flashes do not restart their timer and a burst shares one line area', () => {
  const g = game(), el = g.add('shop-msg', '', ''), notices = g.RC.hudNotices;
  notices.flash('Ammo full', 1000, el);
  notices.flash('Ammo full', 5000, el);
  notices.flash('Reserve full', 1000, el);
  notices.update();
  assert.strictEqual(el.textContent, 'Ammo full\nReserve full');
  assert.strictEqual(el.style.display, '');
  g.now(1001);
  notices.update();
  assert.strictEqual(el.style.display, 'none', 'the duplicate did not extend the first message');
  notices.flash('Ammo full', 1000, el);
  notices.update();
  assert.strictEqual(el.style.display, 'none', 'an immediate repeat stays quiet');
  g.now(7000);
  notices.flash('Ammo full', 1000, el);
  notices.update();
  assert.strictEqual(el.style.display, '');
  assert.strictEqual(el.textContent, 'Ammo full');
});

test('the nearest actionable prompt wins and the choice follows the player', () => {
  const g = game();
  const garage = g.add('shop-msg', '', 'Garage - press E to open');
  const dealer = g.add('shop-msg dealership-msg', '', 'Sedan $100 - press E to buy');
  g.RC.data.pois.garage = { x: 10, z: 0 };
  g.RC.garage = { hint: () => ({ name: 'Garage' }) };
  g.RC.dealership = { hint: () => ({ index: 0, name: 'Sedan' }), stock: [{ x: 20, z: 0 }] };
  g.RC.hudNotices.update();
  assert.ok(!garage.classList.contains('hud-notice-standby'));
  assert.ok(dealer.classList.contains('hud-notice-standby'));
  assert.strictEqual(dealer.getAttribute('aria-hidden'), 'true');
  g.RC.car.state.pos.x = 18;
  g.RC.hudNotices.update();
  assert.ok(garage.classList.contains('hud-notice-standby'));
  assert.ok(!dealer.classList.contains('hud-notice-standby'));
  assert.strictEqual(garage.getAttribute('aria-hidden'), 'true');
  assert.strictEqual(dealer.getAttribute('aria-hidden'), null);
});

test('danger wins without taking over an interactive combat prompt', () => {
  const g = game();
  const routine = g.add('shop-msg', '', 'Press E to open');
  const danger = g.add('shop-msg', 'tank-warning', 'Tank taking aim! Get out of the red ring');
  danger.setAttribute('role', 'alert');
  const struggle = g.add('shop-msg', 'tank-struggle', 'Pull together');
  struggle.appendChild(g.node('button'));
  g.RC.hudNotices.update();
  assert.ok(!danger.classList.contains('hud-notice-standby'));
  assert.ok(routine.classList.contains('hud-notice-standby'));
  assert.ok(!struggle.classList.contains('hud-notice'));
  assert.ok(!struggle.classList.contains('hud-notice-standby'));
  assert.strictEqual(struggle.getAttribute('aria-hidden'), null);
});

test('tutorials are first-use only and visible routine state is not narrated', () => {
  const g = game(), notices = g.RC.hudNotices;
  const launcher = g.add('shop-msg burglary-msg', 'launcher-line',
    'Rocket launcher beside you: press F and walk onto it');
  g.RC.weapons = { stand: () => ({ x: 1, z: 0 }) };
  notices.update();
  assert.ok(!launcher.classList.contains('hud-notice-standby'));
  notices.update();
  assert.ok(!launcher.classList.contains('hud-notice-standby'), 'the first showing lasts its normal lifetime');
  launcher.style.display = 'none';
  notices.update();
  launcher.style.display = '';
  notices.update();
  assert.ok(launcher.classList.contains('hud-notice-standby'), 'the same tutorial does not nag again');
  launcher.textContent = 'Launcher collected: press 3, or hold Q to choose it';
  notices.update();
  assert.ok(!launcher.classList.contains('hud-notice-standby'), 'the next first-use step is still explained');
  const warhead = g.add('', 'warhead-line', 'Stolen warhead with you');
  warhead.setAttribute('role', 'alert');
  notices.update();
  assert.ok(warhead.classList.contains('hud-notice-standby'));
  warhead.textContent = 'WARHEAD ARMED: 30 s. GET FAR AWAY';
  notices.update();
  assert.ok(!warhead.classList.contains('hud-notice-standby'));
  assert.strictEqual(warhead.getAttribute('role'), 'alert');
});

test('a flashed tutorial also lasts until its own expiry, not one frame', () => {
  const g = game(), el = g.add('shop-msg', '', ''), notices = g.RC.hudNotices;
  notices.flash('Press H twice for the siren', 1000, el);
  notices.update();
  notices.update();
  assert.strictEqual(el.style.display, '');
  assert.ok(!el.classList.contains('hud-notice-standby'));
  notices.flash('Press H twice for the siren', 5000, el);
  g.now(1001);
  notices.update();
  assert.strictEqual(el.style.display, 'none', 'a later repeat neither revives nor extends it');
});

test('stale messages and modal menus stay hidden; selected status remains accessible', () => {
  const g = game(), el = g.add('shop-msg', '', 'Press E to open'), notices = g.RC.hudNotices;
  el.style.display = 'none';
  notices.update();
  assert.strictEqual(el.getAttribute('aria-hidden'), null);
  el.style.display = '';
  g.state('pause');
  notices.update();
  assert.ok(el.classList.contains('hud-notice-standby'));
  assert.strictEqual(el.getAttribute('aria-hidden'), 'true');
  g.state('play');
  notices.update();
  assert.ok(!el.classList.contains('hud-notice-standby'));
  assert.strictEqual(el.getAttribute('aria-hidden'), null);
  assert.strictEqual(el.getAttribute('role'), 'status');
  const modal = g.overlay('quest-card');
  notices.update();
  assert.ok(el.classList.contains('hud-notice-standby'));
  modal.style.display = 'none';
  notices.update();
  assert.ok(!el.classList.contains('hud-notice-standby'));
});

test('separate warning and toast mounts join the same one-prompt coordinator', () => {
  const g = game();
  const toast = g.add('', 'garage-toast', 'Repaired');
  toast.style.opacity = '1';
  const fire = g.add('', 'car-fire-warning', 'CAR ON FIRE · GET OUT (F)');
  fire.setAttribute('role', 'alert');
  const flight = g.add('', 'fly-edge', 'Leaving the flight area · turn back: 3 s');
  flight.setAttribute('role', 'alert');
  g.RC.hudNotices.update();
  for (const el of [fire, flight]) assert.ok(el.classList.contains('hud-notice'), el.id);
  const shown = [fire, flight].filter(el => !el.classList.contains('hud-notice-standby'));
  assert.strictEqual(shown.length, 1);
  assert.ok(shown[0] === fire || shown[0] === flight);
  assert.ok(!toast.classList.contains('hud-notice'), "the garage's own toast answers beside its panel");
});

test('the real page loads the coordinator before the HUD', () => {
  const html = fs.readFileSync(`${__dirname}/../index.html`, 'utf8');
  const notice = html.indexOf('js/hud-notices.js'), hud = html.indexOf('js/hud.js');
  assert.ok(notice >= 0 && hud > notice);
});

test("the dealer's line stays up beside its panel; other routine lines wait", () => {
  const g = game();
  g.add('', 'dealership-choice', 'Choose a car');
  const other = g.add('shop-msg', 'job-line', 'Parcel waiting');
  const dealer = g.add('shop-msg dealership-msg', '', 'Need $320 \u2014 wallet $200');
  g.RC.hudNotices.update();
  assert.ok(!dealer.classList.contains('hud-notice-standby'), 'the refusal shows');
  assert.ok(dealer.classList.contains('hud-notice-aside'), 'and not under the panel');
  assert.ok(other.classList.contains('hud-notice-standby'));
});

test("the fence's line stays up beside its panel; other routine lines wait", () => {
  const g = game();
  const panel = g.add('', 'fence-shop', 'Cash & carry');
  const other = g.add('shop-msg', 'job-line', 'Parcel waiting');
  const fence = g.add('shop-msg dealership-msg', '', 'Cash & carry - nothing to sell');
  g.RC.fenceShop = { hint: () => ({ name: 'Cash & carry', reason: 'nothing to sell', count: 0 }) };
  g.RC.hudNotices.update();
  assert.ok(!fence.classList.contains('hud-notice-standby'), 'the line shows');
  assert.ok(fence.classList.contains('hud-notice-aside'), 'and not over the sell button');
  assert.ok(other.classList.contains('hud-notice-standby'));
  panel.style.display = 'none';
  g.RC.hudNotices.update();
  assert.ok(!fence.classList.contains('hud-notice-aside'), 'with the panel gone the line returns');
  assert.ok(!fence.classList.contains('hud-notice-standby'));
});

test('the drive-by hint is a first-use tutorial in both wordings', () => {
  const g = game(), notices = g.RC.hudNotices;
  const el = g.add('shop-msg', '', '');
  notices.flash('Hold right mouse to aim from the car, left click to fire', 1600, el);
  notices.update();
  assert.strictEqual(el.style.display, '');
  assert.strictEqual(el.textContent, 'Hold right mouse to aim from the car, left click to fire');
  g.now(5000);
  notices.update();
  assert.strictEqual(el.style.display, 'none', 'its lifetime is over');
  notices.flash('Hold right mouse to aim from the car, left click to fire', 1600, el);
  notices.update();
  assert.strictEqual(el.style.display, 'none', 'the same tutorial does not nag again');
  const phone = g.add('shop-msg', '', '');
  notices.flash('Hold Aim to lean out, Fire to shoot, tap Aim to switch gun', 1600, phone);
  notices.update();
  assert.strictEqual(phone.style.display, '', 'the phone wording is its own tutorial');
  g.now(9000);
  notices.update();
  notices.flash('Hold Aim to lean out, Fire to shoot, tap Aim to switch gun', 1600, phone);
  notices.update();
  assert.strictEqual(phone.style.display, 'none', 'the phone hint is first-use too');
});
