/* node --test — the Players list follows who is really connected. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/lan/player-list.js'), 'utf8'), context);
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
