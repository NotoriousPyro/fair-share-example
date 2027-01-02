/* The game's own rules, run on the server: the same files the browsers load,
 * so a walking step means the same on both sides. read(name) as server.js's.
 * The two walking speeds are repeated here, as their files need a browser; a
 * test holds them to the game's. */
'use strict';
const vm = require('node:vm');

const FILES = ['js/data/pois.js', 'js/lan/motion.js', 'js/lan/collapse-state.js', 'js/lan/state.js', 'js/ammo-caches.js',
  'js/mission-rules.js', 'js/data/missions.js', 'js/data/ambulance-calls.js',
  /* where things stand, in the game's loading order */
  'js/warhead-effects.js', 'js/warhead-wave.js',
  'js/data/map-graph.js', 'js/data/tuning.js', 'js/data/placements.js', 'js/models/buildings.js',
  'js/world/city-lots.js', 'js/world/garden-boundaries.js', 'js/world/outer-suburb.js',
  'js/world/residential-infill.js', 'js/world/building-registry.js'];
const SPEED = { run: 6.5, crouch: 1.4 };

function load(read) {
  const window = { RC: {} };
  window.window = window;
  const context = vm.createContext(Object.assign(window, { performance }));
  for (const name of FILES) {
    const code = read(name);
    if (!code) throw new Error('The game is missing ' + name);
    vm.runInContext(String(code), context, { filename: name });
  }
  return window.RC;
}

module.exports = { load, SPEED };
