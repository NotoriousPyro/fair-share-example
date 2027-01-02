# Engine families

Each folder holds six short loops (22 kHz mono WAV) in the same shape as
`../stock/loops.js` — cut from a steady stretch, resampled so the `hz` label
is the loop's true firing rate, trimmed to whole firing cycles, closed with
an equal-power fold, high-passed below 18 Hz and levelled — fetched only
when such a vehicle is first driven. All are cut from recordings released
into the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/):

- light: [1976 Mini Cooper](https://freesound.org/s/686742/) by Dokuta_Gerovv,
  a four-cylinder. The recording never revved high, so mid, high and the
  coast loops are transposed up to 2.6x from its own material; the idle is
  transposed down to the 800 rpm idle the game holds every car at.
  Labels: pull 27.5, 43.5, 68.5, 123.5; coast 54.5, 78.5.
- muscle: [Chevrolet Caprice](https://freesound.org/s/391671/) by romanholtwick.
  Its measured idle of 33.5 firings a second fits a V6 near 670 rpm (a V8
  would idle near 500, too slow), so it is treated as a six-cylinder; the
  idle is transposed up to the game's 800 rpm idle. Labels: pull 40, 50,
  98.5, 197; coast 63, 83.
- sports: [Import car revs on chassis dyno with turbo](https://freesound.org/s/496171/) by editboy23,
  a four-cylinder, with a clean pull to 241 Hz and a steady cruise to build
  the low and coast loops from. Labels: pull 27, 64.5, 143, 241; coast
  90.5, 119.5.
- heavy: [Diesel start, idle, revs](https://freesound.org/s/443319/) by DAVESTALKER,
  now the only source (a second diesel recording was dropped: two unrelated
  engines with different cadences cannot share one set). Its idle of 39.5
  firings a second fits a six-cylinder near 790 rpm (a four-cylinder would
  need 1185, too fast for a diesel idle), so it is treated as a
  six-cylinder. The recording's rev range is narrow, so mid, high and
  coastHigh are transposed up to 2.7x from its own rev blips. Labels: pull
  39.5, 49.5, 77, 133.5; coast 57, 92.5.

Where a recording has no material for a part of the rev range, the gap is
filled by transposing that same car's own loops, never by switching in
another car's recording.
