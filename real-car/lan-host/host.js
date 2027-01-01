/* Real Car local host: run it on one computer, open the address it shows on
 * every computer or phone on the same network, and pick a game there.
 *
 * node host.js [--address 192.168.1.20] [--port 8750] [--name "Kitchen PC"]
 *              [--no-mdns] [--dedicated] [--capacity 32] [--password WORD]
 *
 * --dedicated: this program also runs a city of its own, with no browser here;
 * without it, a window someone can type in asks which to do, and d and Enter
 * starts one later. --capacity: players it holds. --password: asked of
 * players who join the city. */
'use strict';
const os = require('node:os');
const path = require('node:path');
const web = require('./server.js');
const mdns = require('./mdns.js');
const dedicated = require('./dedicated/index.js');
const ui = require('./dedicated/console.js');
const { CAPACITY, MOST } = require('./dedicated/session.js');

/* private IPv4 addresses of this computer, the likeliest home network first */
function addresses(interfaces = os.networkInterfaces()) {
  const rank = a => /^(docker|br-|veth|virbr|vmnet|vboxnet|tun|tap|wg|utun|zt|tailscale)|virtual|vpn|wsl|hyper-v/i.test(a.name) ? 3 :
    a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2;
  return Object.entries(interfaces)
    .flatMap(([name, list]) => (list || []).map(a => ({ name, address: a.address, family: a.family, internal: a.internal })))
    .filter(a => (a.family === 'IPv4' || a.family === 4) && !a.internal && web.local(a.address))
    .sort((a, b) => rank(a) - rank(b));
}

const PORTS = 'from 1 to 65535';

function options(argv) {
  const out = { port: 8750, mdns: true, dedicated: false, capacity: CAPACITY, name: os.hostname().split('.')[0] || 'Real Car' };
  for (let i = 0; i < argv.length; i++) {
    const option = argv[i];
    if (option === '--no-mdns') { out.mdns = false; continue; }
    if (option === '--dedicated') { out.dedicated = true; continue; }
    if (!['--address', '--port', '--name', '--capacity', '--password'].includes(option)) {
      throw new Error('Unknown option ' + option + '. Known: --address, --port, --name, --capacity, --password, --no-mdns, --dedicated.');
    }
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new Error(option + ' needs a value after it.');
    if (option === '--port') {
      out.port = Number(value);
      if (!/^\d+$/.test(value) || out.port < 1 || out.port > 65535) {
        throw new Error('--port needs a number ' + PORTS + ', not ' + value + '.');
      }
    } else if (option === '--capacity') {
      out.capacity = Number(value);
      if (!/^\d+$/.test(value) || out.capacity < 1 || out.capacity > MOST) {
        throw new Error('--capacity needs a number from 1 to ' + MOST + ', not ' + value + '.');
      }
    } else out[option.slice(2)] = value;
  }
  return out;
}

/* one plain line; on Windows a double-clicked window stays up to be read */
function fail(message) {
  console.error(message);
  process.exitCode = 1;
  if (process.platform === 'win32') setTimeout(() => {}, 30000);
}

async function main(read) {
  const argv = process.argv.slice(2);
  let opts = options(argv);
  let stop = () => process.exit();
  /* a window that closes its input, or a service, simply goes on */
  const typed = ui.lines(process.stdin);
  const found = addresses();
  if (process.stdin.isTTY && !opts.dedicated) {
    opts = await ui.setup(opts, { found, given: argv, say: line => console.log(line),
      ask: question => { process.stdout.write(question); return typed.next(); } });
  }
  const address = opts.address || (found[0] && found[0].address);
  if (opts.address && !web.local(address)) {
    throw new Error('--address needs a private address of this computer, such as 192.168.1.20, not ' + address + '.');
  }
  if (!address) {
    throw new Error('No local network found. Join your Wi-Fi first, or give --address with a private address.');
  }
  let port = opts.port, names = null;
  const hosts = () => {
    const list = [address + ':' + port];
    if (names && names.name) list.push(names.name.toLowerCase() + ':' + port);
    return list;
  };
  const where = () => 'http://' + address + ':' + port + '/';
  let city = null;
  const run = () => {
    if (city) return;
    city = dedicated.create({ read, name: opts.name, capacity: opts.capacity, password: opts.password,
      log: line => console.log(line) });
    const { capacity, locked } = city.info();
    console.log('\nDedicated city "' + opts.name + '" is running: 0 of ' + capacity + ' players.' +
      (locked ? ' Password needed to join.' : ''));
    console.log('Open ' + where() + ', then: Multiplayer > LAN > Join the city.\n');
    console.log(ui.HELP + '\n');
  };
  const server = web.create({ read, hosts, neighbours: () => names ? names.others() : [], city: () => city });
  server.on('error', error => {
    if (error.code === 'EADDRINUSE' && port < opts.port + 20) return server.listen(++port, address);
    fail('Cannot start: ' + error.message);
  });
  server.on('listening', () => {
    console.log('\nReal Car is ready. On each computer or phone on this network, open:\n');
    console.log('    http://' + address + ':' + port + '/\n');
    found.filter(a => a.address !== address).forEach(a =>
      console.log('(This computer also has ' + a.address + ' on ' + a.name + ': start with --address ' + a.address + ' to use it.)'));
    console.log('Then: Multiplayer > LAN, or Pause > Multiplayer > LAN. Keep this window open; Ctrl+C stops.\n');
    if (opts.dedicated) run();
    else if (process.stdin.isTTY) {
      console.log('Dedicated server: type d and press Enter to run a city in this window.\n');
    }
    typed.listen(line => {
      if (city) {
        const answer = ui.command(line, { city, where, stop });
        if (answer) console.log(answer);
      } else if (/^\s*d/i.test(line)) run();
      else if (/^\s*stop\s*$/i.test(line)) stop();
    });
    if (opts.mdns) {
      names = mdns.start({ address, port, title: opts.name, log: line => console.log(line),
        changed: name => console.log('Most devices can also use:  http://' + name + ':' + port + '/') });
    }
  });
  server.listen(port, address);
  stop = () => {
    if (city) city.stop();
    if (names) names.stop();
    setTimeout(() => process.exit(), 100);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return server;
}

function start(read) {
  main(read).catch(error => {
    fail(error.message);
    process.stdin.pause();
  });
}

module.exports = { start, addresses, options };
if (require.main === module) start(web.fromFolder(path.join(__dirname, '..')));
