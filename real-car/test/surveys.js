'use strict';
/* The homes round a spot, measured as the dedicated server's town does it. */
const web = require('../lan-host/server.js');
const populations = require('../lan-host/dedicated/population.js');
const path = require('node:path');

const read = web.fromFolder(path.join(__dirname, '..'));
const seen = new Map();

function surveys(id, x, z) {
  if (!seen.has(id)) {
    seen.set(id, new Promise((resolve, reject) => {
      const walkers = new Map([[2, { x, y: 0, z, h: 0, pose: 1, m: 1 }]]);
      /* the town is driven forward, not waited for: ten steps a tick */
      const timer = setInterval(() => { town.tick(); town.hurry(10); }, 50);
      const late = setTimeout(() => end(reject, new Error('No survey of ' + id)), 60000);
      const town = populations.create({ read, walkers, send() {}, log: m => end(reject, new Error(m)),
        built(list) { surveys.outbuildings = list; },
        surveyed(home) { if (home.id === id) end(resolve, home); } });
      function end(done, value) {
        clearInterval(timer);
        clearTimeout(late);
        town.stop();
        done(value);
      }
    }));
  }
  return seen.get(id);
}

module.exports = surveys;
