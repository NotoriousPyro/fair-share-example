/* node --test real-car/test/*.test.js — the menu stays smooth while shaders
 * are built only if handing one to the card does not wait for it. The three.js
 * here is changed so that a program's uniforms are read at its first drawing;
 * a fresh copy of the library would lose that. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

test('three.js does not wait for a shader when it is handed over', () => {
  const three = fs.readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8');
  assert.ok(three.includes('return i.currentProgram=h,i.uniformsList=null,h}'));
  assert.strictEqual(three.split('_.uniformsList||(_.uniformsList=').length - 1, 2);
});
