/* The same limit for a check that is a plain script, one to a file. */
'use strict';
const LIMIT = 20000;          /* ms */
const start = Date.now();
setTimeout(() => { console.error('took more than ' + LIMIT + ' ms'); process.exit(1); }, LIMIT).unref();
process.on('exit', () => {
  if (Date.now() - start <= LIMIT) return;
  console.error('took more than ' + LIMIT + ' ms');
  process.exitCode = 1;
});
