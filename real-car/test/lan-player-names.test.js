'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '../js/lan/names.js'), 'utf8');

/* a host and its guests, with the wire between them */
function game() {
  const seats = {};
  function seat(id, stored) {
    const on = {}, store = { 'realcar.name': stored };
    const peers = () => Object.keys(seats).map(Number).filter((o) => o !== id && (id === 1 || true));
    const lan = {
      role: id === 1 ? 'host' : 'guest', id, get peers() { return peers(); },
      define() {}, on(type, fn) { (on[type] = on[type] || []).push(fn); },
      send(type, data) {
        const to = id === 1 ? peers() : [1];
        to.forEach((other) => seats[other].fire(type, JSON.parse(JSON.stringify(data)), id));
      }
    };
    const window = {};
    vm.runInNewContext(code, { window, get RC() { return window.RC; },
      localStorage: { getItem: (k) => store[k] || null } });
    window.RC.lan = lan;
    window.RC.lanNames.init();
    seats[id] = { names: window.RC.lanNames, fire: (type, ...a) => (on[type] || []).forEach((fn) => fn(...a)) };
    return seats[id];
  }
  return {
    host: (name) => seat(1, name),
    join(id, name) {
      const guest = seat(id, name);
      seats[1].fire('join', id);
      guest.fire('welcome');
    },
    leave(id) {
      delete seats[id];
      Object.values(seats).forEach((s) => s.fire('leave', id));
    },
    seen: () => Object.values(seats).map((s) => [1, 2, 3, 4].map(s.names.of).join(', '))
  };
}

test('all four see the same four names, a second Ann numbered and no name its seat', () => {
  const g = game();
  g.host('Ann');
  g.join(2, 'ann');
  g.join(3, '  <i> ');
  g.join(4, 'Bo'.repeat(40));
  const want = 'Ann, ann 2, i, ' + 'Bo'.repeat(12);
  assert.deepStrictEqual(g.seen(), [want, want, want, want]);
});

test('a seat taken again does not carry the old name', () => {
  const g = game();
  g.host('');
  g.join(2, 'Ann');
  g.join(3, 'Cy');
  g.leave(2);
  assert.deepStrictEqual(g.seen(), Array(2).fill('Host, Player 2, Cy, Player 4'));
  g.join(2, '');
  assert.deepStrictEqual(g.seen(), Array(3).fill('Host, Player 2, Cy, Player 4'));
});
