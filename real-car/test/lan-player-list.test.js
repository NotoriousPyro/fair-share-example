/* node --test — the Players list follows who is really connected. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('Tab in play shows everyone, follows joining and leaving, and lets go', () => {
  const node = tag => ({ tag, children: [], textContent: '', scrollTop: 0,
    append(...c) { this.children.push(...c); }, appendChild(c) { this.append(c); },
    replaceChildren(...c) { this.children = c; }, get firstChild() { return this.children[0]; },
    remove() { body.children.splice(body.children.indexOf(this), 1); }, getClientRects: () => [1] });
  const body = node('body'), keys = {}, events = {};
  const text = n => [n.textContent, ...n.children.map(text)].filter(Boolean).join(' ');
  const lan = { role: 'host', id: 1, peers: [2], capacity: 4, dedicated: false, on: (t, fn) => { events[t] = fn; } };
  let state = 'play';
  const context = { window: null, document: { body, createElement: node },
    addEventListener: (t, fn) => { keys[t] = fn; } };
  context.window = context;
  context.RC = { lan, app: { getState: () => state }, lanNames: { of: id => ['', 'Ann', 'Bo', 'Bo 2'][id], on() {} } };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/lan/player-list.js'), 'utf8'), context);
  context.RC.lanPlayers.init();
  let kept = 0;
  const tab = target => keys.keydown({ code: 'Tab', target, preventDefault() { kept++; } });

  tab(node('button'));
  assert.deepStrictEqual([body.children.length, kept], [0, 0], 'a menu keeps its Tab');
  tab(body);
  assert.strictEqual(text(body), '2 of 4 players Ann you, host Bo');
  lan.peers = [2, 3];
  events.join(3);
  assert.match(text(body), /^3 of 4 players .* Bo 2$/);
  lan.peers = [];
  events.leave(2);
  assert.match(text(body), /1 of 4 players Ann you, host Nobody else/);
  keys.keyup({ code: 'Tab' });
  assert.strictEqual(body.children.length, 0);
  tab(body);
  keys.blur();
  assert.strictEqual(body.children.length, 0);
  state = 'pause';
  tab(body);
  assert.strictEqual(body.children.length, 0);

  /* in a city the server is nobody's seat */
  Object.assign(lan, { role: 'guest', dedicated: true, id: 3, peers: [2], capacity: 32 });
  state = 'play';
  tab(body);
  assert.strictEqual(text(body), '2 of 32 players Dedicated server: connected Bo Bo 2 you');
});

test('a mouse click on a HUD button lets go of the focus, so Tab shows the list', () => {
  const node = tag => ({ tag, children: [], textContent: '', scrollTop: 0, blurred: false,
    append(...c) { this.children.push(...c); }, appendChild(c) { this.append(c); },
    replaceChildren(...c) { this.children = c; }, get firstChild() { return this.children[0]; },
    remove() { body.children.splice(body.children.indexOf(this), 1); },
    getClientRects: () => [1],
    closest(sel) { return sel === 'button' && this.tag === 'button' ? this : null; },
    blur() { this.blurred = true; } });
  const body = node('body'), keys = {}, events = {};
  const lan = { role: 'guest', id: 2, peers: [3], capacity: 32, dedicated: true,
    on: (t, fn) => { events[t] = fn; } };
  let state = 'play';
  const context = { window: null, document: { body, createElement: node },
    addEventListener: (t, fn) => { keys[t] = fn; } };
  context.window = context;
  context.RC = { lan, app: { getState: () => state }, lanNames: { of: id => 'P' + id, on() {} } };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/lan/player-list.js'), 'utf8'), context);
  context.RC.lanPlayers.init();

  const hudBtn = node('button');
  /* a mouse click on a HUD button in play blurs it */
  keys.click({ detail: 1, target: hudBtn });
  assert.strictEqual(hudBtn.blurred, true, 'mouse click blurs the HUD button');

  /* a keyboard activation (detail 0) keeps its focus */
  const kbBtn = node('button');
  keys.click({ detail: 0, target: kbBtn });
  assert.strictEqual(kbBtn.blurred, false, 'keyboard activation keeps focus');

  /* in pause a click does not blur: menus keep their keyboard focus */
  state = 'pause';
  const menuBtn = node('button');
  keys.click({ detail: 1, target: menuBtn });
  assert.strictEqual(menuBtn.blurred, false, 'menus keep focus');

  /* after the blur, Tab on the body shows the list */
  state = 'play';
  let kept = 0;
  keys.keydown({ code: 'Tab', target: body, preventDefault() { kept++; } });
  assert.strictEqual(kept, 1, 'Tab is taken');
  assert.strictEqual(body.children.length, 1, 'the list is up');
});

test('his own row is scrolled into view when a full city list opens', () => {
  const node = tag => ({ tag, children: [], textContent: '', scrollTop: 0,
    offsetTop: 0, offsetHeight: 20, clientHeight: 100,
    append(...c) { this.children.push(...c); }, appendChild(c) { this.append(c); },
    replaceChildren(...c) { this.children = c; }, get firstChild() { return this.children[0]; },
    remove() { body.children.splice(body.children.indexOf(this), 1); }, getClientRects: () => [1] });
  const body = node('body'), keys = {}, events = {};
  /* 32 players, he is the last seat: his row lies below the fold */
  const peers = []; for (let i = 2; i <= 32; i++) peers.push(i);
  const lan = { role: 'guest', id: 32, peers: peers.slice(0, 31), capacity: 32, dedicated: true,
    on: (t, fn) => { events[t] = fn; } };
  const context = { window: null, document: { body, createElement: node },
    addEventListener: (t, fn) => { keys[t] = fn; } };
  context.window = context;
  context.RC = { lan, app: { getState: () => 'play' }, lanNames: { of: id => 'P' + id, on() {} } };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/lan/player-list.js'), 'utf8'), context);
  context.RC.lanPlayers.init();

  /* give each row a position: 20px tall, his own (seat 32) at the bottom */
  const origCreate = context.document.createElement;
  let rowIndex = 0;
  context.document.createElement = tag => {
    const el = origCreate(tag);
    if (tag === 'li') { el.offsetTop = rowIndex * 20; rowIndex++; }
    return el;
  };

  keys.keydown({ code: 'Tab', target: body, preventDefault() {} });
  const box = body.children[0].firstChild;
  /* 32 rows at 20px = 640px of list in a 100px window: scrollTop must move
     from 0 to show his row at 31*20=620..640 */
  assert.ok(box.scrollTop > 0, 'scrolled down to his row: ' + box.scrollTop);
});
