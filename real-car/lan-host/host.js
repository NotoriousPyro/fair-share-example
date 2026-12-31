/* Real Car local host: run it on one computer, open the address it shows on
 * every computer or phone on the same network, and pick a game there.
 *
 * node host.js [--address 192.168.1.20] [--port 8750] [--name "Kitchen PC"]
 *              [--no-mdns] */
'use strict';
const os = require('node:os');
const path = require('node:path');
const web = require('./server.js');
const mdns = require('./mdns.js');

/* private IPv4 addresses of this computer, the likeliest home network first */
function addresses(interfaces = os.networkInterfaces()) {
  const rank = a => /^(docker|br-|veth|virbr|vmnet|vboxnet|tun|tap|wg|utun|zt|tailscale)|virtual|vpn|wsl|hyper-v/i.test(a.name) ? 3 :
    a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2;
  return Object.entries(interfaces)
    .flatMap(([name, list]) => (list || []).map(a => ({ name, address: a.address, family: a.family, internal: a.internal })))
    .filter(a => (a.family === 'IPv4' || a.family === 4) && !a.internal && web.local(a.address))
    .sort((a, b) => rank(a) - rank(b));
}

function options(argv) {
  const out = { port: 8750, mdns: true, name: os.hostname().split('.')[0] || 'Real Car' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--no-mdns') out.mdns = false;
    else if (argv[i] === '--address') out.address = argv[++i];
    else if (argv[i] === '--port') out.port = Number(argv[++i]);
    else if (argv[i] === '--name') out.name = argv[++i];
    else throw new Error('Unknown option ' + argv[i]);
  }
  return out;
}

function main(read) {
  const opts = options(process.argv.slice(2));
  const found = addresses();
  const address = opts.address || (found[0] && found[0].address);
  if (!address || !web.local(address)) {
    throw new Error('No local network found. Join your Wi-Fi first, or give --address with a private address.');
  }
  let port = opts.port, names = null;
  const hosts = () => {
    const list = [address + ':' + port];
    if (names && names.name) list.push(names.name.toLowerCase() + ':' + port);
    return list;
  };
  const server = web.create({ read, hosts, neighbours: () => names ? names.others() : [] });
  server.on('error', error => {
    if (error.code === 'EADDRINUSE' && port < opts.port + 20) return server.listen(++port, address);
    console.error('Cannot start: ' + error.message);
    process.exitCode = 1;
  });
  server.on('listening', () => {
    console.log('\nReal Car is ready. On each computer or phone on this network, open:\n');
    console.log('    http://' + address + ':' + port + '/\n');
    found.filter(a => a.address !== address).forEach(a =>
      console.log('(This computer also has ' + a.address + ' on ' + a.name + ': start with --address ' + a.address + ' to use it.)'));
    console.log('Then: Join a friend, or Pause > Play with friends. Keep this window open; Ctrl+C stops.\n');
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

module.exports = { main, addresses, options };
if (require.main === module) main(web.fromFolder(path.join(__dirname, '..')));
