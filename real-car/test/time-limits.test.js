'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('every test file has its time limit', () => {
  const free = [['test', /\.test\.js$/], ['tests', /\.cjs$/]].flatMap(([folder, kind]) =>
    fs.readdirSync(path.join(__dirname, '..', folder)).filter(f => kind.test(f))
      .map(f => path.join(folder, f))
      .filter(f => !/helpers\/(script-limit|test)\.js/.test(
        fs.readFileSync(path.join(__dirname, '..', f), 'utf8'))));
  assert.deepStrictEqual(free, []);
});
