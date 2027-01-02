/* node --test real-car/test/*.test.js — the menu stays smooth while shaders
 * are built only if handing one to the card does not wait for it. The three.js
 * here is changed so that a program's uniforms are read at its first drawing;
 * a fresh copy of the library would lose that. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');

test('three.js does not wait for a shader when it is handed over', () => {
  const three = fs.readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8');
  assert.ok(three.includes('return i.currentProgram=h,i.uniformsList=null,h}'));
  assert.strictEqual(three.split('_.uniformsList||(_.uniformsList=').length - 1, 2);
});

test('a card opened while the town loads does not lie over the game', () => {
  const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
  const whenBuilt = app.match(/function whenBuilt\([\s\S]*?\n  }\n/)[0];
  const done = [];
  const card = (id) => ({ offsetParent: {}, click: () => done.push(id) });
  const document = { getElementById: card };
  const run = new Function('document', 'start', 'var waiting = null; var shadersBuilt = () => false;' +
    whenBuilt + 'whenBuilt({ textContent: "New game" }, start); waiting();');
  run(document, () => done.push('start'));
  assert.deepStrictEqual(done, ['btn-controls-back', 'btn-credits-back', 'start']);
});
