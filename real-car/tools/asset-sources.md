# Asset sources — vetted model packs and backup textures

Candidate external packs for the packed-asset pipeline (models, plus backup
textures), vetted on 2026-12-27. Every licence below was checked on the
source page itself, and for the chosen packs again inside the downloaded
archive (License.txt). Source archives were downloaded to a local folder
and are NOT committed; only this list ships. Direct-download URLs from
Kenney are signed and expire — re-resolve them through the download-link
endpoint pattern noted below instead of bookmarking the signed URL.

Download mechanics that were verified working:

- Kenney: the asset page carries `data-download-id` (hex of `assets/<slug>`);
  `GET https://kenney.nl/download-link/<hex-id>` returns JSON `{"url": ...}`
  with a short-lived signed `https://kenney.nl/download/...` link.
- ambientCG: `https://ambientcg.com/get?file=<AssetId>_1K-JPG.zip`.
- Poly Haven: direct files under `https://dl.polyhaven.org/file/ph-assets/...`,
  listed by `https://api.polyhaven.com/files/<asset-id>`.

## Car pack — Kenney Car Kit 3.1 (chosen)

| Field | Value |
|---|---|
| Source page | https://kenney.nl/assets/car-kit (states "CC0 License", 45 assets, released July 24, 2022) |
| Author | Kenney (www.kenney.nl) |
| Licence | CC0 1.0 — checked on the source page and in `License.txt` inside the archive ("License: (Creative Commons Zero, CC0)"; crediting Kenney is optional) |
| Downloaded | `kenney-car-kit.zip`, 4,814,237 bytes, 268 entries, to the local source folder |
| Formats | GLB and FBX under `Models/`; textures as PNG |
| Download endpoint | `https://kenney.nl/download-link/6173736574732f6361722d6b6974` |

Model mapping (GLB sizes as downloaded; base64 inflates ~33%):

| Need | Model | Size |
|---|---|---|
| Player sedan | `sedan.glb` (alt `sedan-sports.glb`) | 172,216 B (177,676 B) |
| Traffic van | `van.glb` | 175,664 B |
| Traffic ambulance | `ambulance.glb` | 233,612 B |
| Traffic fire truck | `firetruck.glb` | 232,448 B |
| Traffic police cruiser | `police.glb` (alt `tractor-police.glb` 196,308 B) | 195,336 B |
| Extra traffic variants | `truck.glb` 176,360 B, `suv.glb` 207,572 B, `taxi.glb` 175,608 B | — |
| Wheels (separate) | `wheel-default.glb` etc. | 26,820–36,644 B |

## Character packs (evaluated; Mint chosen 2026-12-29, see below)

### Kenney Mini Characters 2.0 — evaluated, not packed

| Field | Value |
|---|---|
| Source page | https://kenney.nl/assets/mini-characters (states "CC0 License") |
| Author | Kenney (www.kenney.nl) |
| Licence | CC0 1.0 — source page and `License.txt` inside the archive |
| Downloaded | `kenney-mini-characters.zip`, 4,024,187 bytes, 233 entries |
| Formats | GLB and FBX under `Models/`; 43 GLB files |
| Download endpoint | `https://kenney.nl/download-link/6173736574732f6d696e692d63686172616374657273` |

Mapping: `character-male-a.glb` (245,232 B) and the other
`character-male/female-a..d.glb` variants (~238,000–273,000 B each) cover
the on-foot player and pedestrian variants. The pack also contains
`weapon-shooter.glb` (14,064 B), a small pistol-shaped prop usable for the
weapon view model.

### Kenney Animated Characters Protagonists 1.2 — walk/run/idle animations

| Field | Value |
|---|---|
| Source page | https://kenney.nl/assets/animated-characters-1 (page title "Animated Characters Protagonists", states "CC0 License") |
| Author | Kenney (www.kenney.nl) |
| Licence | CC0 1.0 — source page and `License.txt` inside the archive |
| Downloaded | `kenney-animated-protagonists.zip`, 2,237,783 bytes, 51 entries |
| Formats | GLB and FBX under `Models/` and `Animations/`; PNG skins |
| Download endpoint | `https://kenney.nl/download-link/6173736574732f616e696d617465642d636861726163746572732d70726f7461676f6e69737473` |

Mapping: `Animations/GLB format/walk.glb` (167,232 B), `run.glb` (154,316 B),
`idle.glb` (161,200 B), `shoot.glb` (162,536 B) drive the on-foot and
pedestrian motion; `Models/GLB format/character-medium.glb` (91,612 B) and the
other three body types (~89,000–99,000 B each) are lighter character
alternatives to the Mini Characters models.

## Evaluated and not chosen

- **Quaternius (https://quaternius.com)** — character packs such as Ultimate
  Modular Men (https://quaternius.com/packs/ultimatemodularcharacters.html)
  and Background Posed Humans
  (https://quaternius.com/packs/backgroundposedhumans.html) still display
  "License CC0" on their pack pages, but the site licence page
  (https://quaternius.com/license.html) now serves the "Quaternius Asset
  License (QAL) v1.0" (updated 2026-08-28), which permits game use but
  forbids redistributing the assets standalone or as an asset pack
  (Section 3a). Packing models as base64 into a public repository sits
  against that clause, so the packs were not chosen. Re-verified 2026-12-29
  (T-219): the QAL v1.0 page and its Section 3a restriction are still live.
  Section 7 grandfathers assets obtained under an earlier licence, but
  downloading today means QAL v1.0 applies.

## Character pack — Mint (chosen for T-219, 2026-12-29)

Realistic-proportioned CC0 human models in GLB format, replacing the Kenney
Blocky Characters. Every model page states "CC0" and links the license URL
https://creativecommons.org/publicdomain/zero/1.0/ in its JSON-LD structured
data. Direct download: `GET https://mint.gg/free-3d-models/download/<slug>.glb`
— no account, no sign-up. All models are static single-mesh GLBs with three
embedded JPEG textures (diffuse / ORM / normal); the pack pipeline extracts
the diffuse (first image) as the colormap and decimates the geometry.

| Packed as | Mint slug | Source page | Verts / tris (source) | GLB size |
|---|---|---|---|---|
| `character-dad` | `realistic-human` | https://mint.gg/free-3d-models/realistic-human | 13,488 / 19,602 | 1,327,104 B |
| `character-dad-seated` | `man-sitting-on-chair` | https://mint.gg/free-3d-models/man-sitting-on-chair | 13,769 / 19,926 | 1,644,208 B |
| `character-ped-m` | `man-in-casual-clothes` | https://mint.gg/free-3d-models/man-in-casual-clothes | 12,787 / 19,330 | 1,556,244 B |
| `character-ped-f` | `businesswoman-character` | https://mint.gg/free-3d-models/businesswoman-character | 14,112 / 19,368 | 1,361,328 B |

All four face +Z in glTF convention (toes and face toward +Z), so the pack
pipeline's standard 180° Y flip emits them facing -Z. The sitting model
contains no chair mesh — the page description confirms "No chair is
visible"; it is a seated-pose figure only. Source models are ~1.9 units
tall centered at Y=0; packed at scale 0.95 (~1.8 m) with vertex-clustering
decimation to ~2500 triangles and 128px colormaps to stay within the size
budget.

## Backup texture candidates (all CC0, licences checked on source pages)

| Candidate | Source page | Author | Direct download (verified) | Size |
|---|---|---|---|---|
| Poly Haven `asphalt_02` | https://polyhaven.com/a/asphalt_02 | Rob Tuytel | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_diff_1k.jpg | 731,707 B |
| Poly Haven `concrete_wall_008` | https://polyhaven.com/a/concrete_wall_008 | Dario Barresi, Charlotte Baglioni | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_wall_008/concrete_wall_008_diff_1k.jpg | 623,051 B |
| ambientCG `Concrete034` | https://ambientcg.com/view?id=Concrete034 | ambientCG (Lennart Demes) | https://ambientcg.com/get?file=Concrete034_1K-JPG.zip | 1K-JPG zip |
| ambientCG `Facade008` | https://ambientcg.com/view?id=Facade008 | ambientCG (Lennart Demes) | https://ambientcg.com/get?file=Facade008_1K-JPG.zip | 1K-JPG zip |

Poly Haven states on https://polyhaven.com/license that all its assets are
CC0; ambientCG states CC0 1.0 on https://ambientcg.com/license (the same
licence the already-packed textures use). All four candidate URLs answered
HTTP 200 on 2026-12-27.

## Size budget note

The already-packed textures and sounds total 2.58 MB (see ASSETS.md) against
a ~5 MB packed budget. A lean model selection — player sedan, van, ambulance
and police GLBs, three protagonist body models, walk + idle animations and
the shooter prop — is about 1.4 MB raw, roughly 1.9 MB packed, bringing the
total to ~4.5 MB. Packing every model listed above (~2.6 MB raw, ~3.5 MB
packed) would exceed the budget, so the packing step must select a subset or
downscale; the per-model sizes above are the input for that choice.
