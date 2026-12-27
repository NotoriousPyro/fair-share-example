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
- `js/assets/models.js` — `RC.assets.models.<name>` holds packed model
  geometry (base64 typed arrays) and `RC.assets.modelTextures.<name>` the
  raw RGBA colormaps; `RC.assets.buildModel(name, options)` builds a
  `THREE.Group` (options.tint / options.recolor recolor the colormap per
  instance). The model files under `js/models/` build these when the script
  is loaded and fall back to their primitive builders until index.html
  includes it.

Regenerate the packed scripts from a local source folder (not committed):

    python3 tools/pack-assets.py path/to/source-folder

The source folder holds `textures/` (jpg/png), `sounds/` (ogg/mp3/wav/m4a)
and `models/` (GLB + colormaps + `bake.json`, see the Models section).
Images are downscaled to 512 px and re-encoded as JPEG (quality 82) when
Pillow is installed; sounds are packed unchanged; model colormaps are
resized to 256 px raw RGBA, with repeat wrapping for atlases whose UVs leave
the 0..1 range. Packed total: **4.76 MB** (base64 included), within the
few-MB budget so `file://` load stays fast.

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

## Models (Kenney — all CC0 1.0)

Packed as base64 geometry plus raw RGBA colormaps in `js/assets/models.js`
(`RC.assets.models.<name>`, built at runtime with `RC.assets.buildModel`).
Regenerate with `python3 tools/pack-assets.py <source-folder>`; the source
folder holds `models/` with the GLB files, their `Textures/colormap.png`
and a `bake.json` that lists, per GLB, the output names with an optional
baked animation pose and a uniform scale to meters. Characters are baked to
a static pose (CPU skinning for rigged models, scene-root transforms for
rigid node-animated models); joints and animations are not shipped. All
models face -Z with their origin at the ground center.

| Packed as | Source page | Author | Licence | Credit required |
|---|---|---|---|---|
| `sedan`, `van`, `ambulance`, `firetruck`, `police` (Kenney Car Kit 3.1: `sedan.glb`, `van.glb`, `ambulance.glb`, `firetruck.glb`, `police.glb` + shared `colormap.png`) | https://kenney.nl/assets/car-kit | Kenney (www.kenney.nl) | CC0 1.0 (checked on the source page and in `License.txt` inside the archive) | None required |
| `character-dad`, `character-dad-seated`, `character-ped-m`, `character-ped-f` (Kenney Blocky Characters 2.0: `character-a.glb` baked in `idle` and `sit`, `character-b.glb` and `character-e.glb` baked in `idle`, with their matching `texture-a.png`, `texture-b.png` and `texture-e.png`) | https://kenney.nl/assets/blocky-characters | Kenney (www.kenney.nl) | CC0 1.0 (checked on the source page and in `License.txt` inside the archive) | None required |

Kenney download mechanics: the asset page carries `data-download-id` (hex of
`assets/<slug>`); `GET https://kenney.nl/download-link/<hex-id>` with a
`Referer` header for the asset page returns JSON `{"url": ...}` with a
short-lived signed download link. CC0 1.0 deed:
https://creativecommons.org/publicdomain/zero/1.0/.
