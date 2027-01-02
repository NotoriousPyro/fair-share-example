/* Packs each built host program with its guides into the zip the play
 * together page offers for that computer.
 *
 * node package-downloads.js [linux-x64 linux-arm64 win-x64 darwin-arm64 darwin-x64]
 *
 * With no names, every program in dist/ is packed. The zips go to dist/zips/,
 * so the workflow's upload of the bare programs is unchanged. Each zip holds,
 * at its root where the guides and their links expect them: the program with
 * its mode, QUICKSTART.md, README.md (the dedicated server guide), ASSETS.md
 * and NODE-LICENSE.txt — the licence of the very Node the program embeds,
 * out of the Node package package.js already downloaded and checked, or
 * fetched from the Node repository at the same tag when no package is
 * cached. Every file is read from this checkout, so the documents match the
 * revision the programs were built from.
 *
 * A zip is only offered once it has been read back and checked: the program
 * and both guides byte for byte against this checkout, the program's mode
 * kept, and every local link in the guides resolving to a file inside the
 * zip. A missing guide, a README without its Dedicated server heading, or a
 * broken link fails the build rather than offering a broken download.
 * Quick Start itself needs no link to any other file.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { TARGETS } = require('./package.js');

const here = __dirname;
const game = path.join(here, '..');
const dist = path.join(here, 'dist');

/* the guides every download carries, from this same checkout */
function guides(root = here, gameRoot = game) {
  const files = [
    ['QUICKSTART.md', path.join(root, 'QUICKSTART.md')],
    ['README.md', path.join(root, 'README.md')],
    ['ASSETS.md', path.join(gameRoot, 'ASSETS.md')]
  ];
  return files.map(([name, file]) => {
    if (!fs.existsSync(file)) throw new Error('Missing guide: ' + file);
    const data = fs.readFileSync(file);
    const stat = fs.statSync(file);
    if (name === 'README.md' && !/^## Dedicated server\s*$/m.test(data.toString('utf8'))) {
      throw new Error('README.md has no Dedicated server heading: ' + file);
    }
    return { name, data, mode: stat.mode & 0xFFFF, mtime: stat.mtime };
  });
}

/* local (relative) links in a markdown document; outside links and pure
 * anchors are not files to find in the zip */
function localLinks(markdown) {
  const links = [];
  for (const found of markdown.matchAll(/\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)) {
    const target = found[1].split('#')[0];
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    links.push(target);
  }
  return links;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

/* a zip of the entries [{ name, data, mode, mtime }], deflated, modes kept;
 * nothing outside Node, so it runs the same on every build machine */
function zipBuffer(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const stamp = dosDateTime(entry.mtime || new Date());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034B50, 0);
    local.writeUInt16LE(20, 4);              /* version needed */
    local.writeUInt16LE(0x0800, 6);          /* UTF-8 names */
    local.writeUInt16LE(8, 8);               /* deflate */
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, packed);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014B50, 0);
    record.writeUInt16LE(0x0314, 4);         /* made by Unix, version 2.0 */
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0x0800, 8);
    record.writeUInt16LE(8, 10);
    record.writeUInt16LE(stamp.time, 12);
    record.writeUInt16LE(stamp.date, 14);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(packed.length, 20);
    record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE(((entry.mode & 0xFFFF) * 0x10000) >>> 0, 38);
    record.writeUInt32LE(offset, 42);
    central.push(record, name);
    offset += 30 + name.length + packed.length;
  }
  const start = offset;
  const size = central.reduce((n, part) => n + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(start, 16);
  return Buffer.concat([...parts, ...central, end]);
}

/* read a zip back: name -> { data, mode } — the check that a download
 * extracts to what was packed */
function readZip(buffer) {
  let eocd = -1;
  for (let at = buffer.length - 22; at >= 0; at--) {
    if (buffer.readUInt32LE(at) === 0x06054B50) { eocd = at; break; }
  }
  if (eocd < 0) throw new Error('Not a zip: no end record');
  const count = buffer.readUInt16LE(eocd + 10);
  let at = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(at) !== 0x02014B50) throw new Error('Bad central record');
    const method = buffer.readUInt16LE(at + 10);
    const crc = buffer.readUInt32LE(at + 16);
    const packed = buffer.readUInt32LE(at + 20);
    const size = buffer.readUInt32LE(at + 24);
    const nameLen = buffer.readUInt16LE(at + 28);
    const extraLen = buffer.readUInt16LE(at + 30);
    const commentLen = buffer.readUInt16LE(at + 32);
    const mode = buffer.readUInt32LE(at + 38) >>> 16;
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLen);
    at += 46 + nameLen + extraLen + commentLen;
    if (buffer.readUInt32LE(local) !== 0x04034B50) throw new Error('Bad local record for ' + name);
    const dataAt = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(dataAt, dataAt + packed);
    const data = method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body);
    if (data.length !== size || crc32(data) !== crc) throw new Error('Corrupt entry: ' + name);
    entries.set(name, { data, mode });
  }
  return entries;
}

/* the built programs in a dist folder, as target names */
function executables(distDir = dist) {
  if (!fs.existsSync(distDir)) return [];
  return fs.readdirSync(distDir).filter(name => {
    return /^real-car-host-[a-z]+-(x64|arm64)(\.exe)?$/.test(name) &&
      fs.statSync(path.join(distDir, name)).isFile();
  }).map(name => name.replace(/^real-car-host-/, '').replace(/\.exe$/, ''));
}

/* the Node version package.js embeds, read from it so the licence always
 * matches the program */
function nodeVersion() {
  const source = fs.readFileSync(path.join(here, 'package.js'), 'utf8');
  const found = /const NODE = '([^']+)'/.exec(source);
  if (!found) throw new Error('package.js no longer names its Node version');
  return found[1];
}

/* the LICENSE file inside a Node binary tarball (512-byte headers) */
function licenceFromTarball(file) {
  const buf = fs.readFileSync(file);
  for (let at = 0; at + 512 <= buf.length;) {
    const name = buf.toString('utf8', at, at + 100).replace(/\0[\s\S]*$/, '');
    const size = parseInt(buf.toString('utf8', at + 124, at + 136).replace(/\0[\s\S]*$/, '').trim(), 8) || 0;
    if (name && /(^|\/)LICENSE$/.test(name)) return buf.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return null;
}

/* the licence of the Node the programs embed: out of the Node package
 * package.js already downloaded and checksum-checked, as the publishing
 * script has always taken it; failing that, the same licence at the same
 * Node tag from the Node repository. Cached beside the Node packages. */
async function nodeLicence(version) {
  const cache = path.join(dist, 'node-' + version);
  const saved = path.join(cache, 'NODE-LICENSE.txt');
  if (fs.existsSync(saved)) return fs.readFileSync(saved);
  if (fs.existsSync(cache)) {
    for (const name of fs.readdirSync(cache).filter(n => n.endsWith('.tar.gz'))) {
      const licence = licenceFromTarball(path.join(cache, name));
      if (licence) {
        fs.writeFileSync(saved, licence);
        return licence;
      }
    }
  }
  const url = `https://raw.githubusercontent.com/nodejs/node/${version}/LICENSE`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.status + ' for ' + url);
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.subarray(0, 64).toString('utf8').includes('Node.js')) {
    throw new Error('That is not the Node licence: ' + url);
  }
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(saved, data);
  return data;
}

/* check a written zip against what went into it: every entry present, byte
 * for byte and mode for mode, and every local link in the guides resolving
 * to a file inside the zip */
function verifyZip(file, entries) {
  const found = readZip(fs.readFileSync(file));
  for (const entry of entries) {
    const got = found.get(entry.name);
    if (!got) throw new Error(file + ': no ' + entry.name);
    if (!got.data.equals(entry.data)) throw new Error(file + ': ' + entry.name + ' does not match this checkout');
    if (got.mode !== (entry.mode & 0xFFFF)) {
      throw new Error(file + ': ' + entry.name + ' lost its mode');
    }
  }
  for (const doc of ['QUICKSTART.md', 'README.md']) {
    const text = found.get(doc).data.toString('utf8');
    for (const link of localLinks(text)) {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(doc), link));
      if (resolved.startsWith('../') || !found.has(resolved)) {
        throw new Error(file + ': ' + doc + ' links to ' + link + ', which is not in the zip');
      }
    }
  }
  return found;
}

/* one target: program + guides + licence into dist/zips/real-car-host-<target>.zip */
function pack(target, options = {}) {
  const distDir = options.dist || dist;
  const outDir = options.zips || path.join(distDir, 'zips');
  const exeName = 'real-car-host-' + target + (target.startsWith('win') ? '.exe' : '');
  const exeFile = path.join(distDir, exeName);
  if (!fs.existsSync(exeFile)) {
    throw new Error('No built program ' + exeFile + ' — run package.js ' + target + ' first');
  }
  if (!options.licence) throw new Error('No Node licence given for ' + target);
  const stat = fs.statSync(exeFile);
  const entries = [
    { name: exeName, data: fs.readFileSync(exeFile), mode: stat.mode & 0xFFFF, mtime: stat.mtime },
    ...(options.docs || guides()),
    { name: 'NODE-LICENSE.txt', data: options.licence, mode: 0o100644, mtime: new Date() }
  ];
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, 'real-car-host-' + target + '.zip');
  fs.writeFileSync(file, zipBuffer(entries));
  verifyZip(file, entries);
  return file;
}

async function main(targets) {
  for (const target of targets) {
    if (!TARGETS.includes(target)) throw new Error('Unknown target ' + target + ': ' + TARGETS.join(' '));
  }
  const list = targets.length ? targets : executables();
  if (!list.length) throw new Error('No built programs in ' + dist + ' — run package.js first');
  const licence = await nodeLicence(nodeVersion());
  for (const target of list) console.log('Packed ' + pack(target, { licence }));
}

module.exports = { guides, localLinks, crc32, zipBuffer, readZip, executables, nodeVersion,
  licenceFromTarball, nodeLicence, verifyZip, pack };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
