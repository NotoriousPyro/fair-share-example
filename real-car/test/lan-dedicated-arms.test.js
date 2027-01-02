'use strict';
/* Guns in a city the host program runs (lan-host/dedicated/arms.js): what a
 * player holds, fires and throws reaches the others over real sockets. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const path = require('node:path');
const web = require('../lan-host/server.js');
const dedicated = require('../lan-host/dedicated/index.js');

const read = web.fromFolder(path.join(__dirname, '..'));
const pause = ms => new Promise(done => setTimeout(done, ms));
async function until(check) {
  for (let i = 0; i < 200; i++) { if (check()) return; await pause(10); }
  assert.fail('waited in vain for ' + check);
}

test('a player above four is seen aiming, firing and throwing, by the others alone', async t => {
  const city = dedicated.create({ read, name: 'Test town', capacity: 8, town: false });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => city });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { city.stop(); server.close(); server.closeAllConnections(); });

  async function join() {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/city', { headers: { origin: 'http://127.0.0.1:' + port } });
    const heard = [];
    let id;
    socket.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') id = m.id;
      else if (['arms', 'lean', 'shot', 'throw'].includes(m.t)) heard.push([m.t, m.id, m.d]);
    };
    await new Promise(done => { socket.onopen = done; });
    socket.send(JSON.stringify({ t: 'hello' }));
    await until(() => id);
    return { id, heard, send: (t, d) => socket.send(JSON.stringify({ t, d })) };
  }

  const all = [];
  for (let i = 0; i < 5; i++) all.push(await join());
  const shooter = all[4], watcher = all[0];
  assert.strictEqual(shooter.id, 6);
  const me = city.snapshot.walkers.get(shooter.id);
  const x = Math.round(me.x * 100), z = Math.round(me.z * 100);
  const shot = [0, x, 140, z, x, 140, z - 500, 1], thrown = [1, x, 140, z, 0, 300, -900];
  const lean = [0, 900, 0, 100, -80, 100, 20];
  /* everything said before this word has been dealt with when it arrives */
  const said = async () => {
    watcher.heard.length = 0;
    shooter.send('arms', [-1, 0, 0, 0]);
    await until(() => watcher.heard.some(m => m[0] === 'arms' && m[2][0] === -1));
    return watcher.heard.slice(0, -1);
  };

  shooter.send('arms', [0, 1, 100, 0]);
  shooter.send('shot', shot);
  shooter.send('throw', thrown);
  assert.deepStrictEqual(await said(), [['arms', 6, [0, 1, 100, 0]], ['shot', 6, shot], ['throw', 6, thrown]]);
  assert.ok(!shooter.heard.length, 'no echo');

  /* not from across the town, not from a seat they are not in, not off their feet */
  shooter.send('shot', [0, x + 5000, 140, z, x, 140, z, 1]);
  shooter.send('lean', lean);
  me.pose = 32;
  shooter.send('shot', shot);
  assert.deepStrictEqual(await said(), []);
  me.pose = 1;

  shooter.send('car', [1, 0, x, 0, z, 0, 1, 7, x, z, 0, 0, 0]);
  await until(() => city.vehicles.driving(shooter.id));
  shooter.send('lean', lean);
  shooter.send('shot', shot);
  shooter.send('arms', [0, 1, 100, 0]);
  shooter.send('throw', thrown);
  assert.deepStrictEqual(await said(), [['lean', 6, lean], ['shot', 6, shot]]);

  for (let i = 0; i < 60; i++) shooter.send('shot', shot);
  assert.ok((await said()).length <= 20, 'no faster than a gun fires');
});
