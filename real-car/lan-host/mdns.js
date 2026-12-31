/* Multicast DNS, as much of it as this needs: answer for <name>.local, step
 * aside when another computer already has that name, announce this host as
 * _realcar._tcp and keep a list of the others. Nothing leaves the local link. */
'use strict';
const dgram = require('node:dgram');

const GROUP = '224.0.0.251', PORT = 5353;
const SERVICE = '_realcar._tcp.local';
const A = 1, PTR = 12, TXT = 16, SRV = 33, ANY = 255;
const LIFE = 120;             /* s others may remember us */
const FORGET = 16000;         /* ms without an answer and a neighbour is gone */

function writeName(name) {
  const parts = name.split('.').map(part => {
    const bytes = Buffer.from(part).subarray(0, 63);
    return Buffer.concat([Buffer.from([bytes.length]), bytes]);
  });
  return Buffer.concat([...parts, Buffer.from([0])]);
}

function readName(packet, at) {
  const parts = [];
  let end = 0, hops = 0;
  for (;;) {
    const size = packet[at];
    if (size === undefined || ++hops > 64) throw new Error('bad name');
    if (!size) return [parts.join('.'), end || at + 1];
    if ((size & 0xc0) === 0xc0) {
      end = end || at + 2;
      at = (size & 0x3f) << 8 | packet[at + 1];
    } else {
      parts.push(packet.toString('utf8', at + 1, at + 1 + size));
      at += size + 1;
    }
  }
}

function record(name, type, ttl, data) {
  const head = Buffer.alloc(10);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(type === PTR ? 1 : 0x8001, 2);
  head.writeUInt32BE(ttl, 4);
  head.writeUInt16BE(data.length, 8);
  return Buffer.concat([writeName(name), head, data]);
}

function packet(flags, questions, answers, id = 0) {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(id, 0);
  head.writeUInt16BE(flags, 2);
  head.writeUInt16BE(questions.length, 4);
  head.writeUInt16BE(answers.length, 6);
  const asked = questions.map(q => {
    const tail = Buffer.alloc(4);
    tail.writeUInt16BE(q.type, 0);
    tail.writeUInt16BE(1, 2);
    return Buffer.concat([writeName(q.name), tail]);
  });
  return Buffer.concat([head, ...asked, ...answers]);
}

/* { id, response, questions: [{name,type}], records: [{name,type,ttl,...}] } */
function parse(data) {
  const out = { id: data.readUInt16BE(0), response: !!(data[2] & 0x80), questions: [], records: [] };
  const count = data.readUInt16BE(4);
  const records = data.readUInt16BE(6) + data.readUInt16BE(8) + data.readUInt16BE(10);
  let at = 12, name;
  for (let i = 0; i < count; i++) {
    [name, at] = readName(data, at);
    out.questions.push({ name: name.toLowerCase(), type: data.readUInt16BE(at) });
    at += 4;
  }
  for (let i = 0; i < records; i++) {
    [name, at] = readName(data, at);
    const r = { name, type: data.readUInt16BE(at), ttl: data.readUInt32BE(at + 4) };
    const size = data.readUInt16BE(at + 8), from = at + 10;
    at = from + size;
    if (at > data.length) throw new Error('short record');
    if (r.type === A && size === 4) r.address = [...data.subarray(from, at)].join('.');
    else if (r.type === PTR) r.target = readName(data, from)[0];
    else if (r.type === SRV) { r.port = data.readUInt16BE(from + 4); r.target = readName(data, from + 6)[0]; }
    out.records.push(r);
  }
  return out;
}

/* One label of a name, so the dots of the title and the address must go. */
function instanceName(title, address, port) {
  return title.replace(/\./g, ' ').slice(0, 38) + ' (' + address.replace(/\./g, '-') + ':' + port + ').' + SERVICE;
}
const titleOf = name => name.split('.')[0].replace(/ \([\d:-]+\)$/, '');

/* base: the name wanted; address, port: where the game is served;
   title: what others see in their list; changed(name) when the name is ours */
function start({ base = 'realcar', address, port, title, changed = () => {}, log = () => {} }) {
  const others = new Map();
  let suffix = 1, claimed = false, probes = 0, timer = null, stopped = false;
  const host = () => base + (suffix > 1 ? '-' + suffix : '') + '.local';
  const instance = () => instanceName(title, address, port);
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

  const send = (data, to = GROUP, at = PORT) => { if (!stopped) socket.send(data, at, to, () => {}); };
  const ip = () => Buffer.from(address.split('.').map(Number));
  function mine(ttl) {
    const srv = Buffer.alloc(6);
    srv.writeUInt16BE(port, 4);
    return [record(SERVICE, PTR, ttl, writeName(instance())),
      record(instance(), SRV, ttl, Buffer.concat([srv, writeName(host())])),
      record(instance(), TXT, ttl, Buffer.from([0])),
      record(host(), A, ttl, ip())];
  }

  function take() {
    claimed = true;
    send(packet(0x8400, [], mine(LIFE)));
    changed(host());
  }
  function probe() {
    clearTimeout(timer);
    if (probes++ < 3) {
      send(packet(0, [{ name: host(), type: ANY }], []));
      timer = setTimeout(probe, 300);
    } else take();
  }
  /* someone else answers to our name: the lower address keeps it */
  function clash(other) {
    if (claimed && lower(address, other)) return send(packet(0x8400, [], mine(LIFE)));
    log('Another computer is already called ' + host());
    suffix++;
    claimed = false;
    probes = 0;
    probe();
  }
  const lower = (a, b) => a.split('.').map(n => n.padStart(3, '0')).join() < b.split('.').map(n => n.padStart(3, '0')).join();

  function hear(data, from) {
    let message;
    try { message = parse(data); } catch { return; }
    const own = host().toLowerCase();
    if (message.response) {
      const addresses = new Map();
      for (const r of message.records) {
        if (r.type !== A) continue;
        addresses.set(r.name.toLowerCase(), r.address);
        if (r.ttl && r.name.toLowerCase() === own && r.address !== address) clash(r.address);
      }
      for (const r of message.records) {
        if (r.type !== SRV || !r.name.toLowerCase().endsWith(SERVICE)) continue;
        const at = addresses.get(r.target.toLowerCase()) || from.address;
        if (at === address && r.port === port) continue;
        const key = at + ':' + r.port;
        if (!r.ttl) others.delete(key);
        else others.set(key, { name: titleOf(r.name), url: 'http://' + key + '/', seen: Date.now() });
      }
      return;
    }
    if (!claimed) return;
    const wanted = message.questions.some(q => q.name === own && (q.type === A || q.type === ANY) ||
      q.name === SERVICE && (q.type === PTR || q.type === ANY));
    if (!wanted) return;
    /* a plain resolver asks from another port and wants its question back */
    if (from.port !== PORT) send(packet(0x8400, message.questions, mine(10), message.id), from.address, from.port);
    else send(packet(0x8400, [], mine(LIFE)));
  }

  let ask = null;
  socket.on('message', hear);
  socket.on('error', error => {
    log('No ' + base + '.local name on this computer (' + error.code + '); use the number address.');
    stop();
  });
  socket.bind(PORT, () => {
    try {
      socket.addMembership(GROUP, address);
      socket.setMulticastInterface(address);
      socket.setMulticastTTL(255);
    } catch (error) {
      log('No ' + base + '.local name on this network (' + error.code + '); use the number address.');
      return stop();
    }
    probe();
    const look = () => send(packet(0, [{ name: SERVICE, type: PTR }], []));
    look();
    ask = setInterval(look, 5000);
  });

  function stop() {
    if (stopped) return;
    if (claimed) send(packet(0x8400, [], mine(0)));
    stopped = true;
    clearTimeout(timer);
    clearInterval(ask);
    setTimeout(() => { try { socket.close(); } catch { /* never opened */ } }, 50);
  }

  return {
    stop,
    get name() { return claimed ? host() : null; },
    others() {
      for (const [key, o] of others) if (Date.now() - o.seen > FORGET) others.delete(key);
      return [...others.values()].map(o => ({ name: o.name, url: o.url }));
    }
  };
}

module.exports = { start, parse, packet, record, writeName, instanceName, titleOf };
