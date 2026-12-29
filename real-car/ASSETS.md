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
the 0..1 range. Packed total: **5.70 MB** (base64 included; the packer's
soft warning triggers above 5 MB — the three child models added ~0.8 MB),
still a few MB so `file://` load stays fast.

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

Packed as base64 geometry plus colormaps in `js/assets/models.js`
(`RC.assets.models.<name>`, built at runtime with `RC.assets.buildModel`).
Regenerate with `python3 tools/pack-assets.py <source-folder>`; new models
can instead be merged into the existing `js/assets/models.js` without
rewriting it (`python3 tools/pack-assets.py <source-folder> --append`:
existing entries keep their exact lines, names that already exist are
skipped, textures/ and sounds/ are refused in that mode); the source
folder holds `models/` with the GLB files, their `Textures/colormap.png`
and a `bake.json` that lists, per GLB, the output names with an optional
baked animation pose, a uniform scale to meters, an optional triangle
decimation target and an optional colormap size and format. Character
geometry is simplified with gltfpack (edge-collapse, `-slb -vpf -vtf
-vnf`) before packing — vertex-clustering decimation in the packer is
available but destroys thin features (forearms, shins, faces) at game
viewing distances. Colormaps come in two formats: raw RGBA (recolorable
per instance via options.recolor — used for cars) and JPEG data URL
(sharper at 512px and smaller than raw 256px — used for characters, which
do not recolor; pre-loaded at script parse, materials built before load
are updated when the image arrives). Characters are static poses (CPU
skinning for rigged models, scene-root transforms for rigid node-animated
models); joints and animations are not shipped. All models face -Z with
their origin at the ground center. Embedded (bufferView) glTF images are
extracted for the colormap; URI-based images are resolved relative to the
GLB.

| Packed as | Source page | Author | Licence | Credit required |
|---|---|---|---|---|
| `sedan`, `van`, `ambulance`, `firetruck`, `police` (Kenney Car Kit 3.1: `sedan.glb`, `van.glb`, `ambulance.glb`, `firetruck.glb`, `police.glb` + shared `colormap.png`) | https://kenney.nl/assets/car-kit | Kenney (www.kenney.nl) | CC0 1.0 (checked on the source page and in `License.txt` inside the archive) | None required |
| `character-dad` (Mint `realistic-human`: standing adult male, white long-sleeve shirt, dark navy trousers, black shoes; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap) | https://mint.gg/free-3d-models/realistic-human | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page: https://creativecommons.org/publicdomain/zero/1.0/) | None required |
| `character-dad-seated` (Mint `man-sitting-on-chair`: seated adult male, green crew-neck sweater, faded blue jeans, brown shoes; no chair mesh; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap) | https://mint.gg/free-3d-models/man-sitting-on-chair | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-ped-m` (Mint `man-in-casual-clothes`: standing adult male in casual clothes; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap) | https://mint.gg/free-3d-models/man-in-casual-clothes | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-ped-f` (Mint `businesswoman-character`: standing adult female in business attire; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap) | https://mint.gg/free-3d-models/businesswoman-character | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-kid-a` (Mint `kid-soccer-player`: standing child in play clothes holding a soccer ball at his side; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap, baked to 1.30 m) | https://mint.gg/free-3d-models/kid-soccer-player | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-kid-b` (Mint `realistic-kid`: standing child in a t-shirt, trousers and sneakers; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap, baked to 1.41 m) | https://mint.gg/free-3d-models/realistic-kid | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-kid-c` (Mint `kid-basketball-player`: standing child in play clothes holding a basketball in front; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap, baked to 1.50 m) | https://mint.gg/free-3d-models/kid-basketball-player | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |

Note: Mint generates these models with AI (per reviewer note, T-219). The
CC0 dedication applies to the generated output.

Kenney download mechanics: the asset page carries `data-download-id` (hex of
`assets/<slug>`); `GET https://kenney.nl/download-link/<hex-id>` with a
`Referer` header for the asset page returns JSON `{"url": ...}` with a
short-lived signed download link. Mint download mechanics: `GET
https://mint.gg/free-3d-models/download/<slug>.glb` returns the GLB
directly (a 307 redirect to cdn.mint.gg — follow redirects; a browser
User-Agent and a `Referer` header for the model page may be required),
no account needed. CC0 1.0 deed:
https://creativecommons.org/publicdomain/zero/1.0/.
