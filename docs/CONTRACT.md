# Build contract — Doom Map Gen

Static, no-build web app that procedurally generates a vanilla Doom II level (`MAP01`,
binary format, Doom II / Freedoom Phase 2 compatible) in the browser and downloads it
as a `.wad`. Deployed to GitHub Pages under a repository subpath.

## File ownership (do not cross lanes)

| Lane | Owns |
|---|---|
| Core (fixer) | `src/**`, `test/**`, `scripts/**`, `package.json` |
| UI (designer) | `index.html`, `ui/**`, `assets/**` |
| Orchestrator | `docs/**`, `README.md`, `LICENSE`, `.github/**`, `.nojekyll` |

`vendor/zdbsp-wasm/` is already populated (read-only for everyone):
`index.mjs`, `zdbsp-7KKGSFLP.mjs`, `zdbsp.wasm`, `COPYING` (GPL-2.0).
Import it as `../vendor/zdbsp-wasm/index.mjs` (it locates `zdbsp.wasm` via `import.meta.url`).

## Hard constraints

- Runtime is browser-native ES modules only: no bundler, no build step, no framework,
  no runtime npm dependencies. `package.json` exists only for `"type": "module"` and
  test scripts; tests use `node --test` on Node 22 with zero installed dependencies.
- Every URL/path is relative (`./ui/app.js`, `./vendor/...`) so the site works at
  `https://<user>.github.io/<repo>/`. Never use root-absolute `/...` paths.
- No backend, no network calls at runtime (except optional web fonts).
- No redistribution of Doom assets. Only texture/flat *names* and original code.
- Determinism: same params → byte-identical WAD and identical level model.
- Performance: `generateLevel` < ~50 ms; `compileWad` < ~2 s typical on desktop.

## Public API — `src/generator.js`

```js
export const THEMES = [{ id, name, blurb }, ...];      // ids: tech, toxic, brick, marble, hell
export const SIZES = [{ id, name }, ...];              // ids: small, medium, large
export const MONSTER_LEVELS = [{ id, name }, ...];     // ids: off, low, medium, high
export const GAMES = [{ id, name, iwad, blurb }, ...]; // ids in release order: doom1 (Doom / Ultimate Doom), doom2 (default doom2)
export const SLOTS = { doom1: [...], doom2: [...] }; // valid map slots per game
export const DEFAULT_PARAMS = { seed, game, slot, theme, size, monsters, keys }; // slot: "auto" default

export function normalizeParams(input) -> { seed, game, slot, theme, size, monsters, keys }
export function generateLevel(params) -> LevelModel           // synchronous, pure, no DOM
export async function compileWad(params) -> {
  wad: Uint8Array,          // final PWAD with ZDBSP-built nodes, ready to download
  filename: string,         // e.g. "doom2-map07-123456.wad", "doom1-e4m2-123456.wad"
  level: LevelModel,        // === generateLevel(normalizeParams(params))
  warnings: string[],
}
```

- `seed`: integer 0..4294967295 (accept numeric strings in `normalizeParams`, coerce/hash).
- `game`: target IWAD / game:
  - `doom2` — Doom II (and Freedoom Phase 2): map slots `MAP01`–`MAP32`, full Doom II bestiary/items.
  - `doom1` — Doom / Ultimate Doom (Episodes 1–4): map slots `E1M1`–`E4M9`, classic bestiary/items (no Doom II-only things). Doom and Ultimate Doom share the same texture/flat catalog (Ultimate Doom only adds E4 maps, `SKY4` and UI/demo lumps), so there is one Doom target; E1–E3 slots work with any Doom IWAD, E4 slots require the Ultimate Doom IWAD.
  `mapName` is the game's map slot (`MAP01`–`MAP32` for `doom2`, `E1M1`–`E4M9` for `doom1`).
  `slot` param: `"auto"` (default) → chosen deterministically from the seed within the
  game's slots; or an explicit valid map name for that game (e.g. `"MAP07"`, `"E2M4"`) →
  `mapName` is exactly that slot. `normalizeParams`: case-insensitive; `"auto"`/empty →
  `"auto"`; a slot not valid for the normalized game → `"auto"`. `SLOTS[gameId]` lists the
  valid slots in canonical order. `slot` must NOT affect layout/thing RNG (same
  seed/game/theme/size/monsters/keys → identical geometry whatever the slot; only
  `mapName`, WAD map marker and filename change). `game` participates in seed derivation so
  every target yields a valid map of its own.
- `keys`: boolean — locked keycard doors + matching keys, or none.
- Unknown/invalid values are clamped to valid defaults (never throw for bad params).

### LevelModel (all coordinates: integer map units, +x east, +y north)

```js
{
  params: { seed, game, slot, theme, size, monsters, keys },
  mapName: "MAP01",                  // or "E1M1".."E4M9" per target game
  game: { id, name, iwad },          // e.g. { id:"doom2", name:"Doom II", iwad:"doom2.wad" }
  theme: { id, name, blurb },
  seed: number,
  cellSize: 64,
  grid: {
    width, height,              // cells
    cells: number[],            // row-major, length width*height; sector id, or -1 for void
  },
  // Cell (gx, gy): gy = 0 is the BOTTOM row (south). Occupies
  //   x in [minX + gx*cellSize, minX + (gx+1)*cellSize]
  //   y in [minY + gy*cellSize, minY + (gy+1)*cellSize]
  // Grid is centered on the origin: minX = -(width*cellSize)/2, minY = -(height*cellSize)/2.
  bounds: { minX, minY, maxX, maxY },
  vertices: [{ x, y }],
  linedefs: [{
    v1, v2,                 // vertex indices; FRONT sector is on the RIGHT of v1->v2
    flags, special, tag,    // raw Doom values
    front, back,            // sidedef indices; back = -1 for one-sided
    kind,                   // "wall" | "portal" | "door" | "locked" | "secret-door" | "exit"
    lock,                   // null | "blue" | "yellow" | "red" (kind === "locked")
  }],
  sidedefs: [{ sector, upper, lower, middle, xoff, yoff }],  // texture names, "-" = none; offsets as written to WAD
  sectors: [{
    id, floor, ceiling, floorFlat, ceilingFlat, light, special, tag,
    kind,                   // "room" | "pool" | "corridor" | "door" | "exit" | "secret"
  }],
  things: [{
    x, y, angle, type, flags,
    kind,                   // "player" | "monster" | "item" | "key" | "weapon" | "ammo" | "health" | "armor" | "decor"
    label,                  // short human label, e.g. "Imp", "Medikit", "Red keycard", "Player 1 start"
    keyColor,               // null | "blue" | "yellow" | "red" (kind === "key")
  }],
  rooms: [{
    id, sectorId,
    gx, gy, gw, gh,         // bottom-left cell + size in cells
    centerX, centerY,       // map units
    floor, ceiling, light,
    landmark,               // null | "courtyard" | "pillars" | "pool"
  }],
  progression: {
    start: { x, y, angle, roomId },
    exit:  { sectorId, roomId, x, y, linedef },   // exit switch wall (kind "exit")
    keys:  [{ color, x, y, roomId }],             // [] when keys === false
  },
  stats: { rooms, sectors, linedefs, vertices, things, monsters, items, keys, secrets, width, height, cellSize },
}
```

Anything the UI needs must be in the model above; the UI does not read internals.

## Level generation requirements (core)

- **Target**: vanilla-binary Doom PWAD via ZDBSP, limit-removing safe, loads in
  DSDA-Doom 0.30.2, GZDoom, Crispy/Woof/PrBoom+. Two selectable game targets:
  - `doom2` (Doom II / Freedoom Phase 2): `MAP01`–`MAP32`; full Doom II things.
  - `doom1` (Doom / Ultimate Doom, Episodes 1–4 / Freedoom Phase 1): `E1M1`–`E4M9`;
    classic things only.
  All textures/flats used must exist in the matching IWAD(s): `doom2` → `doom2.wad` and
  `freedoom2.wad`; `doom1` → `doom.wad` and `freedoom1.wad`. Theme texture/flat
  pools must be filtered/curated per target so every game gets complete valid sets.
  `doom1` must never emit Doom II-only things (SSG 82, Megasphere 83, Arch-vile
  64, Chaingunner 65, Revenant 66, Mancubus 67, Arachnotron 68, Hell Knight 69, Pain
  Elemental 71; no other Doom II-exclusive thing ids). All placed thing ids must exist in
  the target IWAD's maps as well.
- **Grid layout**: cell size 64. Sizes:
  - small: 32×32 cells, 5–8 rooms, room dims 3–7 cells
  - medium: 48×48 cells, 8–13 rooms, room dims 3–9 cells
  - large: 64×64 cells, 12–20 rooms, room dims 4–11 cells
  Rooms are axis-aligned rectangles, placed without overlap (≥2-cell gap), carved as
  separate sectors. Corridors: **2 cells wide (128 units)**, axis-aligned bands forming
  L-shapes between rooms on empty cells, joined without gaps at bends, forming a connected
  graph (spanning tree + a few loop edges). Each corridor connection (or continuous corridor
  run) is its own sector so cross-sections stay one sector. Openings from corridor to room
  are the full 128-unit width.
- **Geometry**: one-sided walls around every sector/void boundary; two-sided linedefs between
  adjacent sectors of different sector ids (omit edges between cells of the same sector).
  Vertices welded by exact integer coordinates. Closed, non-overlapping, no zero-length lines.
  Front sector on the right of v1→v2.
- **Heights / visuals**: base floor 0; rooms may be raised/lowered by ±16 (stepable; no
  door on a height change). Ceilings 96–320, door sectors have `ceiling === floor`. Light
  96–240 (theme range). Theme-driven walls/upper/lower/middle textures, floor/ceiling flats,
  supports, steps, door faces, exit switch (`SW1EXIT`/theme equivalent, middle texture,
  special 11 S1 Exit level, one-sided), door track `DOORTRAK` on door-cell side walls.
  Texture/flat names must exist in both `doom2.wad` and `freedoom2.wad`.
- **Texture cohesion (curated looks, not random pools)**: a theme is a designed texturing
  scheme, not a bag of textures picked per wall. Each theme defines **one corridor look**
  (all corridor sectors share the same wall / floor / ceiling / trim) and **3–4 curated room
  looks** — each look is a known-good Doom combination: wall texture (single primary),
  floor flat, ceiling flat, trim/step texture, light range, and an optional hazard **pool**
  (see Hazards). Every wall of a room sector uses that room's single look (never a random
  texture per wall segment); floor/ceiling flats and light come from the look too. Two-sided
  portal upper/lower textures use the adjoining look's trim deterministically and identically
  on both sidedefs (no per-line random pick). Door faces, lock faces, exit switch and
  `DOORTRAK` stay theme-wide. Classic (`doom1`) overrides keep the same look
  concepts using classic-valid texture/flat names.
- **Hazards (Doom lore) — sunken pools, never whole rooms**: no room, corridor, door or exit
  is a liquid floor. At most one room look per theme (toxic: nukage, hell: lava) carries a
  `pool`: a small rectangular **sunken pool** carved strictly inside the room interior,
  leaving a ≥1-cell safe ring of the room's normal floor on every side (pool cells must not
  touch the room boundary; pool dims fit the room, e.g. 1–3 cells per side). Pool cells form
  their own sector `kind: "pool"` (same room, floor = room floor − 16 step, same ceiling/flat
  light as room, floorFlat = liquid flat). Any sector whose floor flat is a damaging liquid
  (`NUKAGE*`, `SLIME*`, `LAVA*`) MUST be a pool sector with a damaging special — only
  vanilla values: `7` = 5 hp/s (nukage/slime), `5` = 10 hp/s (lava) — never `0`; rooms
  (including their safe ring), corridors, doors and exits get special `0` and non-liquid
  floors; no unknown specials. Start and exit rooms are never pool-look rooms; player
  start, exit, keys, monsters and the radiation suit are never placed on pool cells.
  **Pool rewards**: upgrade pickups (kinds `weapon`, `ammo`, `health`, `armor`, or
  non-suit `item`) MAY be placed on pool cells — the suit makes looting them safe — and
  every pool room must contain at least one such reward pickup inside its pool cells
  (deterministic choice, e.g. from armor/health/weapon/ammo tiers appropriate to its
  size). Each pool room gets one radiation shielding suit pickup (thing 2024, verified in
  target IWAD) on its safe ring, so the pool is always optional/avoidable, and the suit
  (`pw_ironfeet`, 60 s) fully protects against both special 7 (nukage) and special 5
  (lava) while active. A thing on a pool cell is valid iff it is a weapon/ammo/health/
  armor/reward-item pickup (never player, monster, key, radiation suit 2024, decor).
- **Doors**: a door is a **1-cell-deep slice across the full 2-cell corridor width (128
  units × 64 deep)**, all slice cells in one door sector with `ceiling === floor`; the
  corridor cells on both sides of the slice belong to the same open corridor sector. Door
  boundary linedefs carry the door special and the door face as upper texture on the
  **open-sector (front)** side only. **Vanilla door convention (critical)**: every door
  linedef must have the *open* sector on the RIGHT/front and the *door* sector on the
  LEFT/back — vanilla's `EV_VerticalDoor` uses the back sidedef's sector as the door, so a
  door linedef with the door on the front side silently fails from that side. Back sidedef
  upper is `-`. Collinear boundary segments on each side of the slice should merge into one
  128-unit-wide linedef where the neighboring open sector is one sector, so 128-wide door
  textures (`BIGDOOR*`, `DOORBLU`/`DOORYEL`/`DOORRED`) are drawn whole, not clipped.
  Side walls of the door slice use middle `DOORTRAK`. Manual doors: special 1. Locked
  doors: special 26 = blue, 27 = yellow, 28 = red; key textures
  `DOORBLU`/`DOORYEL`/`DOORRED`. Every door/locked linedef (`kind` `"door"`/`"locked"`)
  must satisfy: back sidedef sector is the door sector (`ceiling === floor`), front sidedef
  sector is open, `special` is the door special on all such linedefs, front upper is the
  door face, back upper is `-`.
- **Corridor spacing**: corridor bands must not create unintended openings into unrelated
  rooms except where they genuinely join (joining is fine, but every join is a normal
  full-width opening/portal). Never carve corridor cells through another room's interior.
- **Romero's 8 level-design rules** (original 2003 GameSpy list, enforced mechanically in the
  generator and tests — these are cross-cutting requirements on top of the above):
  1. *Change floor height whenever floor texture changes*: on every two-sided linedef whose
     sectors have different `floorFlat`, the `floor` heights MUST also differ. Corridor/door
     floors stay 0 with the corridor flat; room floors are always raised or lowered exactly
     +16 or −16 (never 0); pools are room floor − 16. Test every two-sided linedef.
  2. *Special border textures between wall segments and doorways*: every two-sided portal
     with a floor height/texture change carries the trim texture as `lower` on both sidedefs;
     every portal with a ceiling height change carries trim as `upper` on both sidedefs (room
     ceilings always differ from the corridor's 112 ceiling, so room openings always show
     both). Doorways keep face texture + `DOORTRAK` jambs. No texture change without a
     border/trim line.
  3. *Strict texture alignment*: all floor/ceiling heights multiples of 16. Sidedefs carry
     explicit `xoff`/`yoff` (model + WAD): upper/middle/lower textures aligned to a
     consistent world grid (64-unit grid; 128-wide door faces/borders aligned to a 128-unit
     grid via xoff). Apply correct vertical peg/offset conventions per line role through the
     linedef flags: door faces, door-track jambs, step lowers and upper trims each use the
     right pegged/unpegged flags so trim/step/door textures sit flush against the opening
     and do not slide while a door opens (verify flag semantics against the real engine —
     Chocolate Doom `r_segs.c` / DoomWiki linedef flags — and encode the conventions in
     tests).
  4. *Conscious contrast (light/dark, cramped/open)*: corridor light is the dim reference;
     every room opening onto a corridor differs from that corridor's light level by ≥ 32,
     and the map has both bright (≥ 192) and dim (≤ 128) sectors. Size spread: largest room
     area ≥ 2× smallest (small maps ≥ 1.6×) plus cramped and open rooms present (e.g. min
     room dimension ≤ 4 cells and max dimension ≥ 6 cells for medium/large; tune to layout
     dims and test).
  5. *If a player can see outside, they can get there*: every open sector (rooms, pools,
     corridors, doors, secret chambers) must be reachable from the player start under full
     key progression — no unreachable visible sectors. Test with BFS; maps are fully enclosed
     so there are no unreachable sky/void views.
  6. *Several secret areas on every level*: carve secret alcoves off straight 2-wide corridor
     sides into empty grid space. Layer 1 = hidden door cells (2 cells wide × 1 deep, one
     door sector, `ceiling === floor === 0`, corridor flats); layer 2 = the secret chamber
     (2 cells wide × 1–2 deep, new sector(s) `kind: "secret"`, **special 9**, same
     floor/ceiling/look as corridor). Hidden-door boundary linedefs are
     `kind: "secret-door"`, special 1, corridor open sector on the FRONT and door sector on
     the BACK (vanilla door convention), front upper = the corridor WALL texture (disguised
     — not a door face), back upper `-`, `DOORTRAK` jambs; the door↔chamber boundary uses
     the same convention with the chamber as the open front. The chamber never reveals an
     opening to other sectors. Every secret chamber holds one reward pickup (upgrade table,
     classic-safe) on a chamber cell. Counts: **small 2, medium 3, large 4** secret
     chambers. Secrets are optional: keys, start and exit are never inside; locked-door
     gating never relies on a secret. Specials allowed: 0, 5, 7, 9 (9 only on
     `kind: "secret"`). Layout retries until all required secrets fit. `stats.secrets` =
     chamber count. Tests: count per size, hidden face = corridor wall, special 9, reward
     present, reachable through the secret door.
  7. *Flow so areas are revisited*: the main room graph (rooms linked by corridors, ignoring
     secrets and locked state) is connected, has **no dead-end room** (degree ≥ 2 for every
     room) and at least `max(1, floor(rooms / 3))` independent loops (cyclomatic number
     E − V + 1 ≥ that). Corridor routing adds extra loop connections beyond the spanning
     tree as needed.
  8. *Recognizable landmarks*: every map has ≥ 3 distinct landmark rooms — at least **1 sky
     courtyard** (room `ceilingFlat === "F_SKY1"`, ceiling ≥ 160) and at least **2 pillar
     rooms** (1–2 void pillar cells, `grid.cells` = -1, strictly inside the room with a
     ≥1-cell margin and clear of pool cells; each pillar is a 1×1 or 1×2 cell hole with
     one-sided room-wall walls; remaining room cells stay 4-connected; things never placed
     on pillars; room keeps its single wall look; exit switch must stay on a room-boundary
     wall, not a pillar). Pool rooms also count as landmarks. `rooms[].landmark` is
     `null | "courtyard" | "pillars" | "pool"` (pool rooms `"pool"`; courtyard/pillars on
     rooms with space, deterministic and spread out; start/exit allowed). Tests: courtyard
     ≥ 1 and pillar rooms ≥ 2 per map, pillar geometry/connectivity, exit switch not on a
     pillar, courtyard flat valid in both target IWADs.
- **Progression**: player start (thing type 1) in a room far from exit. Exit is a wall in
  the graph-farthest room. When `keys` is true, place 1–3 locked doors + matching keycards
  (thing types 5 blue, 6 yellow, 13 red) such that every key is reachable before its door
  and the exit stays reachable. Start room never requires a key to leave. Must be verified
  by BFS over cells that respects locks and collects keys.
- **Things**: monsters per `monsters` level (off = none; low/medium/high scaling with room
  area, heavier tiers on high), placed inside non-door room cells ≥24 units from walls,
  ≥256 units from the player start. Weapons/ammo/health/armor scale with monsters so the map
  is plausibly playable. All placements on valid floor inside rooms (not in corridors/doors/
  on top of each other). Item/key types correct Doom II thing ids.
- **WAD build**: `THINGS` (10 B), `LINEDEFS` (14 B), `SIDEDEFS` (30 B), `VERTEXES` (4 B),
  `SECTORS` (26 B) → temporary PWAD whose map marker is `mapName` → `buildNodesVanilla(bytes)`
  from `vendor/zdbsp-wasm/index.mjs` → validate result (`success`, 10 canonical lumps in
  order after the map marker: THINGS, LINEDEFS, SIDEDEFS, VERTEXES, SEGS, SSECTORS, NODES,
  SECTORS, REJECT, BLOCKMAP). Return final bytes. Note: do not pass the explicit map name
  argument (the wasm build no-ops); rely on auto-detect of the single map.
- **KEX `GAMECONF` lump (Steam DOOM + DOOM II)**: every compiled WAD carries a UTF-8
  JSON `GAMECONF` lump as directory entry 0, before the map marker, so the 2024 KEX mod
  loader picks the right base game (it reads `GAMECONF`, not the filename/map name; without
  it a Doom II map boots into Doom 1). Deterministic from params; other ports ignore it.
  Shape (ID24 spec / official KEX WADs):
  `{"type":"gameconf","version":"1.0.0","metadata":{},"data":{"title":"Level Forge - <game> <mapName> (seed <seed>)","author":"Level Forge","description":"Procedurally generated by Level Forge (beta).","version":"1.0","iwad":"<doom2.wad|doom.wad>","pwadfiles":null,"dehfiles":null,"executable":"limitremoving","mode":"<commercial|retail>","options":null}}`
  — `doom2` → `iwad:"doom2.wad"`, `mode:"commercial"`; `doom1` → `iwad:"doom.wad"`,
  `mode:"retail"` (Episodes 1–4); both `executable:"limitremoving"`. Final directory:
  `GAMECONF`, map marker, 10 canonical map lumps (12 entries). `validateCompiledWad`
  requires exactly this and validates the GAMECONF JSON/mode/iwad per game.
  `scripts/verify_wad.mjs` lump checks expect 12 entries (DSDA ignores GAMECONF).
- **Self-checks inside the generator** (skip in production only if cheap): every sector is
  referenced; floor/ceiling sane; linedefs stay in `i16` range; exit exists.
- **Game slot**: `filename` = `<game>-<mapname lowercased>-<seed>.wad`; `mapName` and
  `game` appear in `LevelModel`.

## Texture catalog (runtime texture data)

Goal: the generator knows which textures and flats each target game actually has, with
dimensions and categories, without needing IWAD files at runtime.

- `scripts/build_texture_catalog.mjs` parses the stock IWADs (`doom.wad`, `doom2.wad`):
  TEXTURE1/TEXTURE2 definitions (name + width + height) and the flat ranges
  (F_START/F_END etc.) and writes:
  - `src/texture-catalog.js` (generated, checked in; browser + Node ESM, no Node built-ins)
  - `docs/TEXTURES.md` (generated human-readable lists: counts, walls, doors, switches,
    sky/special textures, floor flats, liquid flats with hazard, Doom II additions)
  - `npm run build:catalog` runs it; paths may be overridden by env vars; exits with a
    clear message if IWADs are missing.
- `src/texture-catalog.js` exports:
  ```js
  export const TEXTURE_CATALOG = {
    doom1: { label, iwad, textures: [...], flats: [...] },   // Doom / Ultimate Doom (doom.wad)
    doom2: { label, iwad, textures: [...], flats: [...] },   // Doom II (doom2.wad)
  };
  // textures[]: { name, w, h, category }
  //   category: "wall" | "door" | "door-trim" | "switch" | "sky" | "special"
  // flats[]: { name, category, liquid?, hazardSpecial? }
  //   category: "floor" | "liquid" | "sky"; liquid: "nukage"|"slime"|"lava"|"blood"|"water";
  //   hazardSpecial: 7 (nukage/slime), 5 (lava), null/absent (blood/water)
  export function getTextureCatalog(game) // doom1 -> doom1 entry; doom2 -> doom2
  export function texturesFor(game, category?) // array of texture names
  export function flatsFor(game, category?)   // array of flat names
  ```
  Categories are curated by the build script (explicit door / door-trim / special lists,
  SW1/SW2 switches, SKY* skies, everything else wall; flats: NUKAGE/SLIME/LAVA/BLOOD/FWATER
  liquids with hazardSpecial 7/7/5/null/null, F_SKY1 sky, rest floor) and covered by tests
  so no door/sky/garbage texture leaks into `wall`, no non-door leaks into `door`, etc.
- Generator usage: `src/generator.js` also exports `TEXTURE_CATALOG`, `getTextureCatalog`,
  `texturesFor`, `flatsFor`. Runtime validation (`validate.js`) asserts every emitted
  texture/flat exists in the target game's catalog with a compatible role (walls/trims are
  wall textures; door faces are `door`; lock faces are `door`; exit switch is a `switch`
  texture; liquid flats carry the matching `hazardSpecial`). Sidedef `xoff` alignment uses
  the actual catalog texture width (keep the previous outcome for 128-wide door faces; tests
  validate against widths from the catalog). Theme look construction/validation uses the
  catalog as the source of truth for which game may use which names (tests must prove all
  theme names per game exist in the catalog and in the target IWADs).
- Tests: catalog completeness vs local IWADs when present (every TEXTURE1/2 entry incl.
  dimensions; every flat; counts), categories, Doom II-only differences, generator
  runtime catalog checks on the level matrix, alignment offsets computed from widths.
  `scripts/verify_wad.mjs` / IWAD validation keep working unchanged.

## Verification available locally

- IWADs: `/home/splaq/Documents/doomlevels/doom2.wad`,
  `/home/splaq/Documents/doomlevels/doom.wad` (Ultimate Doom, E1–E4),
  `/tmp/doom-tools/freedoom-0.13.0/freedoom2.wad`,
  `/tmp/doom-tools/freedoom-0.13.0/freedoom1.wad`
- Headless validator: `/tmp/doom-tools/squashfs-root/AppRun` (DSDA-Doom 0.30.2) with
  `SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy`; record a short probe demo once
  (`-complevel 2 -iwad <iwad> -warp <slot> -skill 1 -nosound -nomouse -record probe`,
  `timeout 3`), then `-timedemo probe.lmp` must exit 0. Warp to the generated map slot
  (Doom 1: episode + map args or `E#M#`; Doom II: number). Avoid `-nodraw` (segfaults in
  this build).
- `scripts/` should hold: texture-name validator (parses `TEXTURE1`/`TEXTURE2` + flat ranges
  from all four IWADs, checks themes per game target) and `scripts/verify_wad.mjs` (runs
  DSDA headless on sample seeds × all 5 themes × all 3 games, validating `doom2` WADs in
  `doom2.wad` + `freedoom2.wad`, and `doom1` WADs in `doom.wad` +
  `freedoom1.wad`). These scripts may exit 0 with a skip notice when local IWAD paths are
  absent.

## UI requirements (designer)

- Aesthetic: **Doom hell-inspired, original** — infernal/gothic, demonic mood: blackened iron
  or charred stone surfaces, blood-red/ember-orange/brimstone accents, bone/flesh highlights,
  marble/brimstone/hell-episode framing (gothic panels, sigil/rune dividers, embers) rather
  than sci-fi UAC/industrial console. **Not** the Dirt Town warm-paper survey look. No Doom logo,
  ripped sprites/textures/fonts, or copyrighted art; CSS/SVG only, no emoji-as-icons, no
  external image assets needed. Avoid generic fonts (Inter/Arial/system default look).
- Page: single screen workspace with the canvas preview dominant (maps are the star) +
  control panel: Seed field + reroll button, **Game** selector (3 targets from `GAMES`,
  default Doom II — show the target map slot e.g. "Replaces E2M4"), **Map slot** picker
  (options = `Auto (seeded)` + `SLOTS[game]` in canonical order; selecting a slot sets
  `params.slot` so the map replaces exactly that level; switching game when the chosen slot
  is invalid for the new game resets the picker to Auto), Theme (5), Size (3), Monsters (4),
  Locked doors toggle, Download .WAD button (uses `compileWad`, shows busy/error states,
  downloads blob as `filename`). Live regeneration on change
  (debug-friendly, no reload). Stats readouts (target/map slot, rooms, sectors, monsters,
  items, keys) and a compact legend for preview markers (include liquid/hazard pool in the
  legend; tint `kind:"pool"` sectors clearly by hazard: green for special 7, ember/red for
  special 5). Seed + game + slot + other params are reflected in the URL query and restored
  on load (`slot` omitted or `auto` = Auto). Also show a short "how to play"
  compatibility line: which IWAD the downloaded PWAD is built for (from `level.game` /
  `GAMES`), e.g. load with `doom2.wad` or `freedoom2.wad -file <name>.wad -warp <slot>`.
  Preview: top-down automap/canvas from LevelModel (grid cells/sector fills + lights + walls
  via linedefs + doors/locks + exit + things), theme-aware colors per theme id, HiDPI-aware,
  responsive, legible at 360 px wide.
- Vanilla ES modules, relative paths, no build. Must render and download via real
  `src/generator.js`; if the core isn't ready while styling, use a throwaway mock outside the
  repo and keep imports pointed at `../src/generator.js`.
- Accessibility: real labels, keyboard focus states, sufficient contrast, buttons ≥44 px.

## Orchestrator follow-up

README + license notes, GitHub Pages workflow, local static server smoke test, browser check,
DSDA headless validation of sample outputs, git commit/push.
