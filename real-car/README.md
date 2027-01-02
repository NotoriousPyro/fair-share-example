# Real Car

A browser car game that looks as realistic as you can get it, like a real car on a real road.

## Open it

Double-click **index.html** — it opens in any browser, on a phone or a computer. No login, no server, nothing to install. Your progress is saved in the browser on this device.

## Test it

    node --test real-car/test/*.test.js real-car/tests/*.cjs

Run it from the top of the repository, with Node 22 or newer. On a two-core machine add `--test-concurrency=2`, which takes about a third off. A test file takes `test` from `real-car/test/helpers/test.js`, which gives each test 20 seconds. The browser test needs Chrome or Chromium and is left out where there is none. GitHub runs all of it after a change to the game is merged.

(The game is being built on this branch; this README is its home.)
