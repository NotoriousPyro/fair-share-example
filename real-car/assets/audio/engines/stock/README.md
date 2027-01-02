# Stock engine loops

`loops.js` holds six short loops (22 kHz mono WAV), cut from two recordings,
both released into the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/):

- idle: [car, engine, start, Chevrolet Lacetti 1.4](https://freesound.org/people/AlexanderChe/sounds/362942/) by AlexanderChe
- low, mid, high under load and coastLow, coastHigh on overrun:
  [DynoJet Scion FR-S](https://freesound.org/people/dezoris/sounds/183654/) by dezoris

Both are four-cylinder engines. Each loop was cut from a steady stretch of
the recording, resampled so that its `hz` label is its true firing rate
(measured per window and taken as the median over the cut), trimmed to a
whole number of firing cycles, closed with an equal-power fold at the seam,
high-passed below 18 Hz and levelled to the same loudness. The labels walk
up in firing rate in both groups the bank crossfades (idle, low, mid, high
pulling; idle, low, coastLow, coastHigh on overrun), so a loop never plays
far from its own recorded rate:

- idle 27.5 Hz (the Lacetti idling near 825 rpm), low 82.5, mid 137,
  high 244 (the FR-S at the top of its dyno pull)
- coastLow 88 and coastHigh 205, from the FR-S's overrun decay

In the dyno loops the roller noise between the engine's harmonics is turned
down. Gap-fillers are transposed from the same car's own material, never
from another car's recording.
