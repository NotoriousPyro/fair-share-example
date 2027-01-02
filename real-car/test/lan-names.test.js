'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

/* a second define of one name replaces the first one's check, and both
   then hear each other's messages */
test('no two LAN modules give their messages the same name', () => {
  const dir = path.join(__dirname, '..', 'js/lan');
  const by = {};
  for (const file of fs.readdirSync(dir)) {
    for (const m of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/\b(?:lan|net)\.define\('([^']+)'/g)) {
      (by[m[1]] = by[m[1]] || []).push(file);
    }
  }
  assert.ok(by.blow, 'the names were found');
  assert.deepStrictEqual(Object.entries(by).filter(([, files]) => files.length > 1), []);
});
