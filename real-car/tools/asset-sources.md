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

## Car pack — Mint (chosen 2026-12-30; replaces the Kenney Car Kit)

Only `sedan`, the player's car, is still packed. The other vehicles are
built in code now (`js/models/road-cars.js`): leave their GLBs out of the
source folder when packing.

The Kenney Car Kit 3.1 (CC0, https://kenney.nl/assets/car-kit, download
endpoint `https://kenney.nl/download-link/6173736574732f6361722d6b6974`)
was packed first, but its cars read as toys — short bodies, oversized
wheels outside the body. Replaced with mint.gg photogrammetry scans,
vetted the same way as the character pack below: every model page carries
`"license":"https://creativecommons.org/publicdomain/zero/1.0/"` in its
JSON-LD structured data; the vetting evidence was filed with
the asset-replacement task. 36 candidate vehicle GLBs
were downloaded and component-analyzed for separable wheels before
choosing; no fire truck in the catalog has separable wheels, so the
firetruck keeps static wheels as a documented stopgap.

| Packed as | Mint slug | Source page | Source tris | GLB size | Wheels |
|---|---|---|---|---|---|
| `sedan` | `1990s-family-sedan` | https://mint.gg/free-3d-models/1990s-family-sedan | 19,938 | 1,791,052 B | separable |
| `van` | `blue-minivan` | https://mint.gg/free-3d-models/blue-minivan | 19,180 | 2,100,488 B | separable |
| `ambulance` | `white-ambulance` | https://mint.gg/free-3d-models/white-ambulance | 19,396 | 1,796,604 B | separable |
| `police` | `black-and-white-police-car` | https://mint.gg/free-3d-models/black-and-white-police-car | 19,778 | 1,727,360 B | separable |
| `firetruck` | `aerial-ladder-fire-truck` | https://mint.gg/free-3d-models/aerial-ladder-fire-truck | 19,480 | 3,174,284 B | welded (stopgap) |

Prep: `tools/prep-mint-car.py` splits the welded scan into body /
body-paint / wheel-* / taillight-* nodes, re-origins the wheels to their
centers, classifies paint vs trim vs taillight triangles by sampling the
diffuse, neutralizes paint texels to gray luminance (per-instance paint
goes through `material.color`), and decimates per component BEFORE the
split (body 7000 tris, wheels 700; firetruck body 9000) so the split
primitives keep identical boundary vertices. Bake scales to real meters:
sedan 2.37 (4.48 m), van 2.30 (4.36 m), ambulance 2.26 (4.28 m), police
2.45 (4.63 m), firetruck 3.20 (6.09 m); colormaps 512px JPEG.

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
  against that clause, so the packs were not chosen. Re-verified 2026-12-29:
  the QAL v1.0 page and its Section 3a restriction are still live.
  Section 7 grandfathers assets obtained under an earlier licence, but
  downloading today means QAL v1.0 applies.

## Character pack — Mint (chosen 2026-12-29)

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
| `character-ped-f` | `woman-in-casual-clothes` | https://mint.gg/free-3d-models/woman-in-casual-clothes | 12,500 / 18,646 | 1,565,460 B |
| `character-driver` | `man-in-varsity-jacket` | https://mint.gg/free-3d-models/man-in-varsity-jacket | 13,245 / 18,928 | 1,469,480 B |
| `character-officer` | `police-officer` | https://mint.gg/free-3d-models/police-officer | 14,762 / 18,860 | 1,341,560 B |

All of them face +Z in glTF convention (toes and face toward +Z), so the pack
pipeline's standard 180° Y flip emits them facing -Z. The sitting model
contains no chair mesh — the page description confirms "No chair is
visible"; it is a seated-pose figure only. Source models are ~1.9 units
tall centered at Y=0; packed at scale 0.95 (~1.8 m) with vertex-clustering
decimation to ~2500 triangles and 128px colormaps to stay within the size
budget.

The driver, the officer and the two walkers are seen from arm's length, so
they keep more: `tools/prep-character.py` repairs mouth and eyes and paints
them, `tools/simplify-character.mjs` (meshoptimizer) then reduces the mesh and
leaves the face alone. Pack the results with `tools/pack-assets.py --append
--replace`.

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

The packed total is ~8.5 MB (see ASSETS.md) against the packer's ~5 MB
soft warning — the warning was already exceeded before the car
replacement (6.0 MB with the toy kit); the realistic scans add ~1.0 MB
net. Trimming levers if the budget ever matters: lower the prep
decimation targets (body_tris/wheel_tris in tools/prep-mint-car.py), drop
the car colormaps from 512px to 256px JPEG, or re-encode sounds.
