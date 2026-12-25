# Level Forge — procedural Doom maps in the browser

> **Beta** — this is an early public build. Fixes and updates are coming soon; expect rough
> edges, and bug reports are welcome.

A static, no-build web app that forges a playable vanilla Doom level from a seed and
downloads it as a `.wad`. Everything — layout, sectors, doors, keys, things, binary WAD
assembly and BSP node building — runs client-side in your browser. No backend, no build step,
no tracking.

**Live site:** https://mikecase.github.io/doom-level-forge/

**Targets:** Doom / Ultimate Doom (E1–E4) and Doom II (MAP01–MAP32). Freedoom Phase 1 /
Phase 2 work as drop-in IWADs. (Doom and Ultimate Doom share one texture catalog — Ultimate
Doom only adds the E4 maps and `SKY4` — so they are one target; E1–E3 slots work with any
Doom IWAD, E4 slots need the Ultimate Doom `doom.wad`.)

## Using it

Open the page, pick a **target game**, **map slot** (Auto or an explicit `E#M#`/`MAP##`),
**seed**, **theme**, **size**, **monster level** and whether keycard locks are on. The
preview redraws live; **Download .WAD** builds the nodes with ZDBSP (WebAssembly) and saves
the finished PWAD.

Load the download in any limit-removing Doom port with the matching IWAD, on the slot the
page tells you it replaces:

```bash
# Doom II (e.g. the page says "Replaces MAP07")
dsda-doom -iwad doom2.wad -file doom2-map07-123456.wad -warp 7

# Doom / Ultimate Doom (e.g. "Replaces E4M2")
dsda-doom -iwad doom.wad -file doom1-e4m2-123456.wad -warp 4 2

# Freedoom works the same way
gzdoom -iwad freedoom2.wad -file doom2-map07-123456.wad -warp 7
```

### Steam DOOM + DOOM II (2024)

Every generated WAD carries a `GAMECONF` lump (entry 0) so the KEX mod loader picks the right
base game — `doom2.wad` / `commercial` for Doom II, `doom.wad` / `retail` for Doom (including
Ultimate Doom). Drop the `.wad` in the mods folder (**Mods → Play → Open Mods Directory**),
select it under **Mods → Play**, then start the slot it replaces (e.g. `MAP08`) in that game.
Without `GAMECONF`, KEX falls back to DOOM 1 — older WADs downloaded before this was added
will boot into Doom.

The generator only writes texture and flat *names* — the pixels come from your own IWAD, so
only the map geometry, things, and nodes ship in the `.wad`. Maps use the binary Doom format
(not UDMF), so they load in vanilla-style ports (Chocolate/Crispy Doom, DSDA-Doom, Woof!,
PrBoom+, GZDoom, and friends).

## What it generates

- **Layout** — grid-placed rooms joined by 2-cell (128-unit) corridors forming a looped graph
  with no dead ends; 128-wide doors, keycard locks, a hidden-door secret alcove or two (2/3/4
  by map size), a sky courtyard and pillar-hall landmarks, and deliberately varied light and
  room sizes.
- **Themes** — Tech Base, Toxic Refinery, Brick Fortress, Marble Sanctum, Infernal Pit.
  Each theme is a set of curated looks (one look per room — wall, floor, ceiling, trim,
  light) plus one corridor look, validated per target so Doom 1 / Ultimate Doom never
  reference Doom II-only assets. Toxic and Hell include small sunken nukage/lava pools with
  Doom-lore damage, rewards and a radiation suit on the safe ring.
- **Romero's 8 rules** — height-changes track floor textures, trim borders on every opening,
  grid-aligned textures with engine-correct pegging, light/size contrast, full
  see-it-reach-it connectivity, several secrets per level, looped flow, and landmarks.
  Enforced in the validator and tests.
- **Progression** — player start, an exit-switch wall in the farthest room, and optional
  keycard locks (1–3 colour-coded doors; each key is guaranteed reachable before its door,
  and the exit stays reachable). Verified by a key-aware flood fill at generation time.
- **Bestiary & supplies** — monster density from Off to High, with weapons/ammo/health/armor
  scaled to match. Doom 1 / Ultimate Doom use the classic roster; Doom II adds the full
  bestiary and Super Shotgun.
- **Deterministic** — same parameters produce a byte-identical WAD, including the compiled
  nodes; the map slot only changes the name/marker, not the layout.
- **Preview** — a top-down automap canvas built straight from the generated geometry: rooms,
  corridors, doors, locks, hazard pools, secret areas, landmarks, exit and things.

## Running locally

Any static file server works; ES modules and the WASM node builder need HTTP(S), not `file://`.

```bash
python3 -m http.server 8080
# open http://localhost:8080/
```

## Project layout

```
index.html            single-page UI
ui/                   UI logic (app.js), canvas automap renderer (mapview.js), styles.css
assets/               fonts (OFL, licenses alongside) + favicon
src/                  generator core (pure ESM, browser + Node 22)
  generator.js          public API: THEMES, SIZES, MONSTER_LEVELS, GAMES, SLOTS,
                        DEFAULT_PARAMS, normalizeParams(), generateLevel(), compileWad()
  params.js rng.js      parameters, themes, deterministic RNG
  layout.js             rooms, corridors, doors, locks, progression planning
  geometry.js           sectors, linedefs, sidedefs, textures, heights, lights
  things.js             player start, monsters, weapons, ammo, health, keys
  wad.js                binary PWAD serialisation / parsing / validation
  zdbsp.js validate.js  node-builder wrapper, model self-checks
vendor/zdbsp-wasm/    ZDBSP compiled to WebAssembly (GPL-2.0, see licences below)
test/                 node --test suite (69 tests incl. Romero-rule + catalog checks)
scripts/              texture validator + DSDA-Doom headless verification
docs/CONTRACT.md      API + LevelModel contract used while building the UI/core
.github/workflows/    GitHub Pages deploy workflow
```

## Tests & verification

```bash
npm test                       # 69 unit/integration tests, zero dependencies (Node 22)
node scripts/check_textures.mjs   # theme names vs. doom.wad / doom2.wad / Freedoom
node scripts/verify_wad.mjs       # generate + load sample WADs headlessly in DSDA-Doom
```

`check_textures.mjs` and `verify_wad.mjs` expect IWAD paths and a DSDA-Doom binary at the
top of the scripts; they skip with a notice when those files are absent. The verification
suite covers 30 WADs across both target games (all themes, sizes, monster levels, lock
toggles, plus explicit slots including E4) and loads each in two IWADs with DSDA-Doom 0.30.2 —
Doom II WADs in `doom2.wad` and `freedoom2.wad`, Doom WADs in `doom.wad` and `freedoom1.wad`
— 60/60 timedemo passes. (The `doom.wad` available during development was
Ultimate Doom; Doom maps are restricted to long-standing classic texture names, and E4
slots require the Ultimate Doom `doom.wad`.)

## GitHub Pages

Live at **https://mikecase.github.io/doom-level-forge/** (repo `MikeCase/doom-level-forge`).
The repo includes `.github/workflows/pages.yml` (test job, then deploy the repo root as a
static Pages artifact); **Pages → Build and deployment → Source: GitHub Actions** is enabled.
Pushes to `main` publish automatically. All paths are relative, so it also works under any
other `https://<user>.github.io/<repo>/` prefix.

## Licences & credits

- App code: MIT (see `LICENSE`).
- `vendor/zdbsp-wasm/`: [ZDBSP](https://github.com/ZDoom/zdbsp) (Randy Heit et al.) compiled
  to WebAssembly, from the `zdbsp-wasm` npm package v0.1.0 — **GPL-2.0**; the license text
  is in `vendor/zdbsp-wasm/COPYING`. Source: upstream ZDBSP plus the package's wrapper.
- Fonts: Pirata One, Sometype Mono — SIL Open Font License 1.1
  (`assets/fonts/licenses/`).
- Doom is a trademark of id Software / ZeniMax. This is a fan tool; it ships no Doom assets.
  You supply your own IWAD (or Freedoom).
