/* Real Car local host: run it on one computer, open the address it shows on
 * every computer or phone on the same network, and pick a game there.
 *
 * node host.js [--address 192.168.1.20] [--port 8750] [--name "Kitchen PC"]
 *              [--no-mdns] [--dedicated] [--capacity 32]
 *
 * --dedicated: this program also runs a city of its own, with no browser here;
 * without it, type d and Enter to start one. --capacity: players it holds. */
'use strict';
const os = require('node:os');
const path = require('node:path');
const web = require('./server.js');
const mdns = require('./mdns.js');
const dedicated = require('./dedicated/index.js');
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
    if (!['--address', '--port', '--name', '--capacity'].includes(option)) {
      throw new Error('Unknown option ' + option + '. Known: --address, --port, --name, --capacity, --no-mdns, --dedicated.');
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

function main(read) {
  const opts = options(process.argv.slice(2));
  const found = addresses();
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
  let city = null;
  const run = () => {
    if (city) return;
    city = dedicated.create({ read, name: opts.name, capacity: opts.capacity, log: line => console.log(line) });
    const { capacity } = city.info();
    console.log('\nDedicated city "' + opts.name + '" is running: 0 of ' + capacity + ' players.');
    console.log('Open the address above, then: Multiplayer > LAN > Join the city.\n');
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
      process.stdin.on('data', line => { if (/^\s*d/i.test(String(line))) run(); });
    }
    if (opts.mdns) {
      names = mdns.start({ address, port, title: opts.name, log: line => console.log(line),
        changed: name => console.log('Most devices can also use:  http://' + name + ':' + port + '/') });
    }
  });
  server.listen(port, address);
  const end = () => {
    if (names) names.stop();
    setTimeout(() => process.exit(), 100);
  };
  process.on('SIGINT', end);
  process.on('SIGTERM', end);
  return server;
}

function start(read) {
  try { main(read); }
  catch (error) { fail(error.message); }
}

module.exports = { start, addresses, options };
if (require.main === module) start(web.fromFolder(path.join(__dirname, '..')));
