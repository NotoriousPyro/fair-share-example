# ASSETS.md — external asset licences

Every external file shipped in this repository is listed here with its source,
author and licence, as required by the project plan (addendum 7, section A).
All packed assets are **CC0 1.0** (public domain dedication), so no credit text
is legally required; authors are listed anyway as courtesy.

## Pipeline

External files are **not** committed as binary assets. They are packed as
base64 into classic scripts under `js/assets/` that self-register on
`window.RC`, so the game still opens from `file://` with a double-click —
nothing is fetched at runtime:

- `js/assets/textures.js` — `RC.assets.textures.<name>` is a `data:` URL,
  usable directly as `Image.src` / texture source.
- `js/assets/sounds.js` — `RC.assets.sounds.<name>` is base64 audio and
  `RC.assets.soundTypes.<name>` its MIME type; decode with
  `atob` → `Uint8Array` → `AudioContext.decodeAudioData`.

Regenerate the packed scripts from a local source folder (not committed):

    python3 tools/pack-assets.py path/to/source-folder

The source folder holds `textures/` (jpg/png) and `sounds/` (ogg/mp3/wav/m4a).
Images are downscaled to 512 px and re-encoded as JPEG (quality 82) when
Pillow is installed; sounds are packed unchanged. Packed total: **2.58 MB**
(base64 included), within the few-MB budget so `file://` load stays fast.

## Textures (ambientCG — all CC0 1.0)

ambientCG publishes all assets under CC0 1.0 (https://ambientcg.com/license).
Author: ambientCG (Lennart Demes). Packed from the 1K-JPG Color map of each
material, downscaled to 512×512 JPEG.

| Packed as | Source page | Downloaded file | Author | Licence | Credit required |
|---|---|---|---|---|---|
| `RC.assets.textures.asphalt` | https://ambientcg.com/view?id=Road013A | Road013A_1K-JPG.zip (Color map) | ambientCG (Lennart Demes) | CC0 1.0 | None required |
| `RC.assets.textures.concrete` | https://ambientcg.com/view?id=Concrete049 | Concrete049_1K-JPG.zip (Color map) | ambientCG (Lennart Demes) | CC0 1.0 | None required |
| `RC.assets.textures.grass` | https://ambientcg.com/view?id=Grass004 | Grass004_1K-JPG.zip (Color map) | ambientCG (Lennart Demes) | CC0 1.0 | None required |
| `RC.assets.textures.facade` | https://ambientcg.com/view?id=Facade025A | Facade025A_1K-JPG.zip (Color map) | ambientCG (Lennart Demes) | CC0 1.0 | None required |

Direct download pattern: `https://ambientcg.com/get?file=<AssetId>_1K-JPG.zip`.

## Sounds (OpenGameArt — all CC0 1.0)

| Packed as | Source page | Downloaded file | Author | Licence | Credit required |
|---|---|---|---|---|---|
| `RC.assets.sounds.engine` | https://opengameart.org/content/racing-car-engine-sound-loops | loop_0.wav | domasx2 | CC0 1.0 | None required |
| `RC.assets.sounds.siren` | https://opengameart.org/content/storm-siren | storm_3_siren.ogg | tinyworlds | CC0 1.0 | None required |
| `RC.assets.sounds.crash` | https://opengameart.org/content/crash-collision | qubodup-crash.ogg | qubodup | CC0 1.0 | None required |
| `RC.assets.sounds.gunshot` | https://opengameart.org/content/gunshot-sound-effect | gunshot.mp3 (AAC/M4A content, packed as audio/mp4) | hingydunyas | CC0 1.0 | None required |
| `RC.assets.sounds.ambience` | https://opengameart.org/content/high-traffic-road-sounds | gatve Varniu_2.ogg | ignasd | CC0 1.0 | None required |

Direct file URLs follow the pattern
`https://opengameart.org/sites/default/files/<file>` (URL-encoded spaces).
CC0 1.0 deed: https://creativecommons.org/publicdomain/zero/1.0/.
