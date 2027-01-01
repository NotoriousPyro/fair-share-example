/* Who may come into the city, and who may do what only a host may. Both are
 * the operator's to say, from the program's own window: nothing a browser
 * sends, neither its name nor its seat, makes it the owner. */
'use strict';
const crypto = require('node:crypto');

const WORD = 32;              /* characters of a password */
const TRIES = 5, WAIT = 60000; /* wrong ones from one computer, then a rest */

function create(password = '', now = Date.now) {
  let word = '';
  const wrong = new Map();    /* address -> { n, since } */
  const digest = text => crypto.createHash('sha256').update(String(text)).digest();

  const access = {
    get locked() { return word !== ''; },
    set(text) { word = String(text || '').slice(0, WORD); },
    /* null to come in, else what to tell them */
    refuse(given, address) {
      if (!word) return null;
      let w = wrong.get(address);
      if (w && now() - w.since > WAIT) { wrong.delete(address); w = null; }
      if (w && w.n >= TRIES) return 'Too many wrong passwords. Wait a minute.';
      if (crypto.timingSafeEqual(digest(word), digest(typeof given === 'string' ? given : ''))) {
        wrong.delete(address);
        return null;
      }
      if (!w) wrong.set(address, w = { n: 0, since: now() });
      w.n++;
      return 'Wrong password';
    }
  };
  access.set(password);
  return access;
}

module.exports = { create, WORD };
