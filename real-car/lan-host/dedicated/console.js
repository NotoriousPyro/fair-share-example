/* The operator's side of the program, all of it in its own window: what to
 * run when it is opened, and the commands for a city that runs. Nothing here
 * can be reached over the network. */
'use strict';
const readline = require('node:readline');
const { MOST } = require('./session.js');
const { WORD } = require('./permissions.js');

const HELP = `Commands (type one and press Enter):
  players              who is in the city
  kick NAME|NUMBER     disconnect a player
  password WORD|off    ask newcomers for a password, or stop asking
  owner NAME|NUMBER    let that player use cheats and spawning (yourself, say)
  owner off            take that away again
  stop                 end the city and close the program`;

const called = p => p.name || 'Player ' + p.id;

/* lines of input, one at a time for questions, then all to one listener */
function lines(input, closed = () => {}) {
  const queue = [];
  let take = null, ended = false;
  const reader = readline.createInterface({ input, terminal: false });
  const give = line => {
    if (!take) return queue.push(line);
    const now = take;
    take = null;
    now(line);
  };
  reader.on('line', give);
  reader.on('close', () => { ended = true; if (take) give(''); closed(); });
  input.on('error', () => reader.close());
  return {
    next: () => new Promise(done => {
      if (queue.length) done(queue.shift());
      else if (ended) done('');
      else take = done;
    }),
    async listen(fn) {
      while (queue.length || !ended) {
        const line = await this.next();
        if (line !== '' || !ended) fn(line);
      }
    }
  };
}

/* asks what an opened program should do; Enter keeps what is in brackets.
   given: the options that were typed, which are not asked again */
async function setup(opts, { found, given, ask, say }) {
  say('What should this computer do?\n' +
    '  1  Play together: one player hosts from their browser, up to 4 players\n' +
    '  2  Dedicated Server: this program runs the city itself, for a crowd\n');
  const out = { ...opts };
  let choice;
  for (;;) {
    choice = (await ask('Choose 1 or 2 [1]: ')).trim();
    if (choice === '' || choice === '1' || choice === '2') break;
    say('Type 1 or 2.');
  }
  if (choice !== '2') return out;
  out.dedicated = true;
  if (!given.includes('--name')) {
    out.name = (await ask('Room name [' + out.name + ']: ')).trim().slice(0, 24) || out.name;
  }
  while (!given.includes('--capacity')) {
    const text = (await ask('Player limit, 1 to ' + MOST + ' [' + out.capacity + ']: ')).trim();
    if (!text) break;
    const n = Number(text);
    if (/^\d+$/.test(text) && n >= 1 && n <= MOST) { out.capacity = n; break; }
    say('Give a number from 1 to ' + MOST + '.');
  }
  if (!given.includes('--address') && found.length > 1) {
    say('This computer has several network addresses:');
    found.forEach((a, i) => say('  ' + (i + 1) + '  ' + a.address + ' (' + a.name + ')'));
    const picked = found[Number((await ask('LAN address [1]: ')).trim()) - 1];
    if (picked) out.address = picked.address;
  }
  if (!given.includes('--password')) {
    out.password = (await ask('Password to join (Enter for none): ')).trim().slice(0, WORD);
  }
  return out;
}

/* one typed line for a city that runs; returns what to show */
function command(line, { city, where, stop }) {
  const [, verb = '', rest = ''] = /^\s*(\S*)\s*(.*?)\s*$/.exec(line);
  const session = city.session, all = [...session.players.values()];
  const find = () => all.find(p => String(p.id) === rest) ||
    all.find(p => called(p).toLowerCase() === rest.toLowerCase());
  const nobody = () => 'Nobody here is "' + rest + '". Type players to see who is.';
  switch (verb.toLowerCase()) {
    case '': return '';
    case 'players': {
      const { name, players, capacity, locked } = city.info();
      return [where(), '"' + name + '": ' + players + ' of ' + capacity + ' players' +
        (locked ? ', password needed' : '')]
        .concat(all.sort((a, b) => a.id - b.id)
          .map(p => '  ' + p.id + '  ' + called(p) + (p.owner ? '  (owner)' : ''))).join('\n');
    }
    case 'kick': {
      const p = find();
      if (!p) return nobody();
      session.kick(p);
      return called(p) + ' was disconnected.' + (city.info().locked ? '' :
        ' They can join again: set a password to stop that.');
    }
    case 'password':
      if (!rest) return 'Type password followed by the word, or password off.';
      session.access.set(rest.toLowerCase() === 'off' ? '' : rest);
      return session.access.locked ? 'Newcomers now need the password. Those here stay.' : 'No password needed.';
    case 'owner': {
      if (rest.toLowerCase() === 'off') {
        all.filter(p => p.owner).forEach(p => session.own(p, false));
        return 'No player is an owner.';
      }
      const p = find();
      if (!p) return nobody();
      session.own(p, true);
      return called(p) + ' may now use cheats and spawning, until they leave.';
    }
    case 'stop': stop(); return 'Stopping.';
    default: return HELP;
  }
}

module.exports = { lines, setup, command, HELP };
