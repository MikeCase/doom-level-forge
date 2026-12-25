// Public API for the Doom Map Gen core.
// Pure ESM modules, no DOM, browser + Node 22 compatible.

import {
  THEMES,
  SIZES,
  MONSTER_LEVELS,
  GAMES,
  SLOTS,
  DEFAULT_PARAMS,
  normalizeParams,
  getThemeDef,
  getGameDef,
  pickMapName,
  SIZE_DEFS,
} from './params.js';
import { createRng, hashString } from './rng.js';
import { planLayout, CELL_SIZE } from './layout.js';
import { buildGeometry } from './geometry.js';
import { placeThings } from './things.js';
import { serializeLevel } from './wad.js';
import { buildGameConf, attachGameConf, validateCompiledWad } from './wad.js';
import { buildNodes } from './zdbsp.js';
import { checkModel } from './validate.js';
import { getTextureCatalog } from './texture-catalog.js';
import { TEXTURE_CATALOG, texturesFor, flatsFor } from './texture-catalog.js';

export {
  THEMES,
  SIZES,
  MONSTER_LEVELS,
  GAMES,
  SLOTS,
  DEFAULT_PARAMS,
  normalizeParams,
  TEXTURE_CATALOG,
  getTextureCatalog,
  texturesFor,
  flatsFor,
  buildGameConf,
};

function deriveSeed(p) {
  return hashString(
    `doom-map-gen|${p.seed}|${p.game}|${p.theme}|${p.size}|${p.monsters}|${p.keys ? 'k1' : 'k0'}`
  );
}

function buildModel(p) {
  const themeDef = getThemeDef(p.theme, p.game);
  const gameDef = getGameDef(p.game);
  const catalog = getTextureCatalog(p.game);
  const sizeDef = SIZE_DEFS[p.size] || SIZE_DEFS.medium;
  const rng = createRng(deriveSeed(p));

  let layout = null;
  let geom = null;
  let placed = null;
  for (let attempt = 0; attempt < 80; attempt++) {
    const candidate = planLayout(rng, p, sizeDef, themeDef);
    if (!candidate) continue;
    let g = null;
    try {
      g = buildGeometry(candidate, themeDef, rng, catalog);
    } catch (e) {
      g = null;
    }
    if (!g) continue;
    layout = candidate;
    geom = g;
    placed = placeThings(layout, geom, themeDef, p, rng);
    break;
  }
  if (!layout || !geom || !placed) {
    throw new Error('generateLevel: could not plan a valid layout for these params');
  }

  const theme = { id: themeDef.id, name: themeDef.name, blurb: themeDef.blurb };
  const model = {
    params: p,
    mapName: p.slot !== 'auto' ? p.slot : pickMapName(p.seed, p.game),
    game: { id: gameDef.id, name: gameDef.name, iwad: gameDef.iwad },
    theme,
    seed: p.seed,
    cellSize: CELL_SIZE,
    grid: {
      width: layout.width,
      height: layout.height,
      cells: layout.cells.slice(),
    },
    bounds: geom.bounds,
    vertices: geom.vertices,
    linedefs: geom.linedefs,
    sidedefs: geom.sidedefs,
    sectors: geom.sectors,
    things: placed.things,
    rooms: geom.rooms,
    progression: placed.progression,
    stats: {
      rooms: geom.rooms.length,
      sectors: geom.sectors.length,
      linedefs: geom.linedefs.length,
      vertices: geom.vertices.length,
      things: placed.things.length,
      monsters: placed.stats.monsters,
      items: placed.stats.items,
      keys: placed.stats.keys,
      secrets: layout.secretChambers ? layout.secretChambers.length : 0,
      width: layout.width,
      height: layout.height,
      cellSize: CELL_SIZE,
    },
  };
  return model;
}

/** Generate a LevelModel. Synchronous, pure, deterministic; never throws for bad params. */
export function generateLevel(params) {
  const p = normalizeParams(params);
  const model = buildModel(p);
  const errors = checkModel(model);
  if (errors.length > 0) {
    throw new Error(`generateLevel self-check failed: ${errors.slice(0, 5).join('; ')}`);
  }
  return model;
}

/**
 * Generate + compile a finished vanilla PWAD (GAMECONF entry 0, map marker =
 * mapName, ZDBSP nodes). Never throws for bad params; rejects only if
 * WASM/node building or final validation fails.
 */
export async function compileWad(params) {
  const p = normalizeParams(params);
  const level = generateLevel(p);
  const temp = serializeLevel(level);
  const { wad: nodeWad, warnings } = await buildNodes(temp, level.mapName, level);
  // ZDBSP drops/ignores unknown lumps, so attach GAMECONF after node building
  // (prepended as directory entry 0, with offsets/directory rebuilt).
  const wad = attachGameConf(nodeWad, p.game, level.mapName, level.seed);
  const check = validateCompiledWad(wad, level);
  if (!check.ok) {
    throw new Error(`compiled WAD validation failed: ${check.errors.slice(0, 5).join('; ')}`);
  }
  return {
    wad,
    filename: `${p.game}-${level.mapName.toLowerCase()}-${p.seed}.wad`,
    level,
    warnings,
  };
}
