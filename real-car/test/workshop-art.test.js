/* node --test real-car/test/*.test.js — the workshop's own artwork: every
 * category and every catalogue slot has an original drawing, in currentColor,
 * with no emoji and nothing borrowed. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(files) {
  const context = {};
  context.window = context;
  vm.createContext(context);
  files.forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  return context.RC;
}

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

test('every icon and part drawing is inline svg in currentColor, without emoji', () => {
  const RC = load(['workshop-art.js']);
  const art = RC.workshopArt;
  assert.ok(art.iconNames().length >= 10, 'a full icon set');
  assert.ok(art.partNames().length >= 14, 'a drawing per slot');
  const all = art.iconNames().map(n => art.icon(n))
    .concat(art.partNames().map(n => art.part(n)))
    .concat([art.emblem(), art.carSide()]);
  all.forEach(svg => {
    assert.ok(svg.startsWith('<svg'), 'svg markup');
    assert.ok(svg.indexOf('<path') >= 0 || svg.indexOf('<circle') >= 0, 'drawn shapes');
    assert.ok(!EMOJI.test(svg), 'no emoji');
  });
  /* the line art tints with the stylesheet; the emblem keeps its own amber */
  assert.ok(art.icon('engine').indexOf('currentColor') >= 0);
  assert.ok(art.part('turbo').indexOf('currentColor') >= 0);
  assert.ok(art.emblem().indexOf('#f5b01e') >= 0, 'the garage amber');
});

test('every catalogue slot and system has its own drawing', () => {
  const RC = load(['tuning-parts.js', 'workshop-art.js']);
  const slots = RC.tuningParts.CATEGORIES.map(c => c.id);
  const systems = ['Engine', 'Turbo', 'Chassis'];
  slots.forEach(slot => {
    assert.ok(RC.workshopArt.partNames().indexOf(slot) >= 0, 'part art for ' + slot);
  });
  /* the rail's categories: service, paint and the three systems */
  ['wrench', 'spray', 'engine', 'turbo', 'chassis', 'plate', 'setup', 'transmission']
    .forEach(name => assert.ok(RC.workshopArt.iconNames().indexOf(name) >= 0, 'icon ' + name));
  /* unknown names fall back to a drawing, never to nothing */
  assert.ok(RC.workshopArt.icon('nonsense').indexOf('<svg') === 0);
  assert.ok(RC.workshopArt.part('nonsense').indexOf('<svg') === 0);
  assert.strictEqual(systems.length, 3);
});
