// When a shared game ends under a guest, one notice says why and how to get back.
require('./helpers/script-limit.js');
const assert = require('assert');
global.window = global;
const on = {}, flashed = [];
function element() {
  return { style: {}, children: [], setAttribute() {}, addEventListener() {}, focus() {},
    append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); },
    replaceChildren(...c) { this.children = c; }, querySelector: () => null };
}
global.document = { createElement: element, body: element(), getElementById: () => null, querySelector: () => null };
let state = 'play';
const later = [];
global.setTimeout = fn => later.push(fn);
window.RC = {
  app: { getState: () => state },
  lan: { role: null, peers: [], id: 2, on: (type, fn) => { on[type] = fn; } },
  lanNames: { on() {}, of: id => 'Player ' + id },
  hud: { flash: (text, ms) => flashed.push([text, ms]) }
};
require('../js/lan/lobby.js');
RC.lanLobby.init();

on.end('That is not an invite code');
assert(!/join again/.test(flashed.pop()[0]), 'never got in: nothing to get back to');

on.welcome(); flashed.length = 0;
on.end('The host has left the game');
assert.strictEqual(flashed.length, 1);
assert(/^The host has left the game\. To join again: /.test(flashed[0][0]));
assert(flashed[0][1] >= 5000, 'long enough to read at the wheel');

on.welcome(); flashed.length = 0;
on.end('You left the game');
assert.strictEqual(flashed.length, 0, 'no warning for leaving on purpose');

on.welcome(); flashed.length = 0;
state = 'pause';
on.end('The host has left the game');
later.splice(0).forEach(fn => fn());
assert.strictEqual(flashed.length, 0, 'paused: the notice waits');
state = 'play';
later.splice(0).forEach(fn => fn());
assert.strictEqual(flashed.length, 1, 'shown once play goes on');
assert.strictEqual(later.length, 0);
console.log('lan end notice ok');
