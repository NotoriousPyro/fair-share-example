# Road, wind, rain and gear-shift sounds

`loops.js` holds seven trimmed sounds (22050 Hz mono WAV, base64) for
`js/sounds/road-audio.js`, all cut from freesound.org recordings released
into the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/),
licence checked on each source page on 2027-01-01:

- tarmac: [Inside Car Noise While Driving](https://freesound.org/s/439311/) by jackthemurray — road noise while driving inside a car; cut at 45 s, high-passed at 120 Hz so the engine bank keeps the engine.
- tarmacFast: [Tire noise on the highway](https://freesound.org/s/817389/) by ViveleVent — tyre noise on the highway heard from inside the car; cut at 1 s, high-passed at 120 Hz.
- gravel: [Tires on Gravel Road 2](https://freesound.org/s/251662/) by OBXJohn — trailer tyres rolling over a gravel path; cut at 9 s, high-passed at 60 Hz.
- wind: [Car Strong Wind Noise](https://freesound.org/s/439242/) by FunWithSound — wind through the car window at high speed, described by the author as loop-friendly; cut at 14 s, high-passed at 100 Hz, low-passed at 8 kHz.
- rain: [Rain Storm - Light Rain Inside a Car](https://freesound.org/s/875621/) by justamudkip — light rain heard inside a car; cut at 136 s, high-passed at 400 Hz; as loud as the rain that is falling.
- shiftUp: [gear select.wav](https://freesound.org/s/629324/) by greatsoundstube — changing gear from inside the car, engine off; the clunk at 0.28 s.
- shiftDown: [Shifting Lotus Elise 6-1 Interior](https://freesound.org/s/697837/) by conicity — going down through the gears recorded from the interior; the downshift clunk at 3.65 s.

Processing (tools: miniaudio + numpy, script kept with the task notes): each
loop is an equal-power crossfade loop (the tail folded into the head, so the
wrap is seamless), FFT high/low-pass filtered as listed, RMS-normalised and
soft-limited below 0.7 peak; the one-shots are fade-in/fade-out windowed and
peak-normalised to 0.5. `kmh` is the road speed each loop was cut at; the
player shifts pitch and level from it. Decoded from the freesound hq mp3
previews; no other processing. Source mp3s are not committed.

Grass has no recording: `js/sounds/road-audio.js` makes its own rustle.
