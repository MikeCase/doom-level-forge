// Parameters, public option lists and theme texture/flat sets.
// Texture/flat pools are curated per game target:
//   doom2              -> verified in doom2.wad + freedoom2.wad
//   doom1 / ultimate   -> verified in doom.wad + freedoom1.wad (classic pools)
// scripts/check_textures.mjs and test/textures.test.mjs enforce this.

import { hashString, UINT32_MAX } from './rng.js';

export const GAMES = [
  {
    id: 'doom1',
    name: 'Doom',
    iwad: 'doom.wad',
    blurb: 'Doom (1993) Episodes 1–3 — E1M1–E3M9, classic bestiary.',
  },
  {
    id: 'doom2',
    name: 'Doom II',
    iwad: 'doom2.wad',
    blurb: 'Doom II / Freedoom Phase 2 — MAP01–MAP32, full Doom II bestiary.',
  },
  {
    id: 'ultimate',
    name: 'Ultimate Doom',
    iwad: 'doom.wad',
    blurb: 'Ultimate Doom Episodes 1–4 — E1M1–E4M9, classic bestiary.',
  },
];

export const SIZES = [
  { id: 'small', name: 'Small' },
  { id: 'medium', name: 'Medium' },
  { id: 'large', name: 'Large' },
];

export const MONSTER_LEVELS = [
  { id: 'off', name: 'Off' },
  { id: 'low', name: 'Low' },
  { id: 'medium', name: 'Medium' },
  { id: 'high', name: 'High' },
];

export const DEFAULT_PARAMS = {
  seed: 123456,
  game: 'doom2',
  theme: 'tech',
  size: 'medium',
  monsters: 'medium',
  keys: false,
};

/**
 * Internal theme definitions. Base fields are the Doom II pools; `classic`
 * overrides are used for doom1 / ultimate (textures/flats that exist in both
 * doom.wad and freedoom1.wad).
 */
export const THEME_DEFS = [
  {
    id: 'tech',
    name: 'Tech Base',
    blurb: 'UAC corridors, panelled steel, humming lights.',
    walls: ['STARTAN2', 'STARTAN3', 'STARGR1', 'COMPSTA1', 'COMPSTA2', 'TEKWALL1', 'TEKWALL4', 'COMPBLUE'],
    supports: ['SUPPORT2', 'SUPPORT3'],
    upper: ['SUPPORT2', 'TEKWALL1', 'COMPSTA1'],
    floorFlats: ['FLOOR0_1', 'FLOOR0_3', 'FLAT5_1', 'FLOOR4_1'],
    ceilFlats: ['CEIL3_5', 'CEIL5_1', 'FLAT1'],
    doorFace: 'BIGDOOR1',
    exitTex: 'SW1EXIT',
    light: [144, 240],
    corridorCeiling: 112,
    ceilMin: 112,
    ceilMax: 208,
    // Classic pool (all names present in doom.wad + freedoom1.wad).
    classic: {
      walls: ['STARTAN2', 'STARTAN3', 'STARGR1', 'COMPSTA1', 'COMPSTA2', 'TEKWALL1', 'TEKWALL4', 'COMPBLUE'],
      supports: ['SUPPORT2', 'SUPPORT3'],
      upper: ['SUPPORT2', 'TEKWALL1', 'COMPSTA1'],
      floorFlats: ['FLOOR0_1', 'FLOOR0_3', 'FLAT5_1', 'FLOOR4_1'],
      ceilFlats: ['CEIL3_5', 'CEIL5_1', 'FLAT1'],
      doorFace: 'BIGDOOR1',
      exitTex: 'SW1EXIT',
    },
  },
  {
    id: 'toxic',
    name: 'Toxic Refinery',
    blurb: 'Slime vats, rusting pipework and a bad smell.',
    walls: ['NUKE24', 'NUKEDGE1', 'PIPEWAL1', 'PIPEWAL2', 'BRNSMAL1', 'METAL1', 'METAL2', 'BROWNGRN'],
    supports: ['SUPPORT3', 'METAL1'],
    upper: ['SUPPORT3', 'METAL2', 'PIPEWAL1'],
    floorFlats: ['NUKAGE1', 'NUKAGE2', 'SLIME01', 'SLIME03', 'FLOOR4_1'],
    ceilFlats: ['CEIL3_1', 'CEIL5_2', 'FLAT14'],
    doorFace: 'BIGDOOR4',
    exitTex: 'SW1HOT',
    light: [112, 208],
    corridorCeiling: 112,
    ceilMin: 112,
    ceilMax: 192,
    classic: {
      walls: ['NUKE24', 'NUKEDGE1', 'PIPE1', 'PIPE2', 'PIPE4', 'METAL1', 'BRNSMAL1', 'BROWNGRN'],
      supports: ['SUPPORT3', 'METAL1'],
      upper: ['SUPPORT3', 'PIPE1', 'NUKESLAD'],
      floorFlats: ['NUKAGE1', 'NUKAGE2', 'NUKAGE3', 'FWATER1', 'FLOOR4_1'],
      ceilFlats: ['CEIL3_1', 'CEIL5_2', 'FLAT14'],
      doorFace: 'BIGDOOR4',
      exitTex: 'SW1HOT',
    },
  },
  {
    id: 'brick',
    name: 'Brick Fortress',
    blurb: 'Old stone halls, heavy timber and warm lamps.',
    walls: ['BRICK1', 'BRICK7', 'BRICK10', 'BRICK11', 'BRICK12', 'BRICK8', 'STONE2', 'STONE3'],
    supports: ['SUPPORT2', 'WOOD1', 'WOOD4'],
    upper: ['SUPPORT2', 'STONE2', 'WOOD4'],
    floorFlats: ['FLOOR7_1', 'FLOOR7_2', 'FLOOR1_6', 'FLAT5_4'],
    ceilFlats: ['CEIL3_2', 'CEIL3_5', 'FLAT20'],
    doorFace: 'BIGDOOR2',
    exitTex: 'SW1BRIK',
    light: [128, 224],
    corridorCeiling: 112,
    ceilMin: 120,
    ceilMax: 224,
    classic: {
      walls: ['STONE2', 'STONE3', 'STONE', 'STONGARG', 'STONPOIS', 'BROWN1', 'BROWN96', 'BROWN144', 'BROWNGRN'],
      supports: ['SUPPORT2', 'WOOD1', 'WOOD4'],
      upper: ['SUPPORT2', 'STONE2', 'WOOD4'],
      floorFlats: ['FLOOR7_1', 'FLOOR7_2', 'FLOOR1_6', 'FLAT5_4'],
      ceilFlats: ['CEIL3_2', 'CEIL3_5', 'FLAT20'],
      doorFace: 'BIGDOOR2',
      exitTex: 'SW1STONE',
    },
  },
  {
    id: 'marble',
    name: 'Marble Sanctum',
    blurb: 'Carved stone, gargoyles and cold tall ceilings.',
    walls: ['MARBLE1', 'MARBLE2', 'MARBLE3', 'MARBFACE', 'MARBGRAY', 'MARBLOD1', 'GSTONE1', 'GSTONE2', 'GSTLION'],
    supports: ['GSTONE1', 'GSTONE2', 'SUPPORT3'],
    upper: ['GSTONE2', 'MARBGRAY', 'SUPPORT3'],
    floorFlats: ['FLOOR4_1', 'FLOOR4_6', 'FLAT5_2', 'FLAT1_1', 'FLOOR6_1'],
    ceilFlats: ['CEIL5_2', 'CEIL3_6', 'FLAT22'],
    doorFace: 'BIGDOOR5',
    exitTex: 'SW1MARB',
    light: [128, 224],
    corridorCeiling: 112,
    ceilMin: 160,
    ceilMax: 288,
    classic: {
      walls: ['MARBLE1', 'MARBLE2', 'MARBLE3', 'MARBFACE', 'MARBFAC2', 'MARBLOD1', 'GSTONE1', 'GSTONE2', 'GSTLION', 'GSTSATYR'],
      supports: ['GSTONE1', 'GSTONE2', 'SUPPORT3'],
      upper: ['GSTONE2', 'MARBLE3', 'SUPPORT3'],
      floorFlats: ['FLOOR4_1', 'FLOOR4_6', 'FLAT5_2', 'FLAT1_1', 'FLOOR6_1'],
      ceilFlats: ['CEIL5_2', 'CEIL3_6', 'FLAT22'],
      doorFace: 'BIGDOOR5',
      exitTex: 'SW1GSTON',
    },
  },
  {
    id: 'hell',
    name: 'Infernal Pit',
    blurb: 'Skin walls, spilling blood and lava underfoot.',
    walls: ['SKIN2', 'SKINFACE', 'SKINEDGE', 'SLADWALL', 'SP_HOT1', 'FIREBLU1', 'ROCK1', 'ZIMMER1'],
    supports: ['ROCK1', 'ZIMMER1', 'SKINEDGE'],
    upper: ['SKINEDGE', 'ZIMMER1', 'ROCK1'],
    floorFlats: ['FLAT5_4', 'BLOOD1', 'RROCK05', 'RROCK09', 'LAVA1'],
    ceilFlats: ['CEIL4_1', 'FLAT23', 'RROCK19'],
    doorFace: 'BIGDOOR3',
    exitTex: 'SW1SKULL',
    light: [96, 192],
    corridorCeiling: 112,
    ceilMin: 128,
    ceilMax: 256,
    classic: {
      walls: ['SKIN2', 'SKINFACE', 'SKINEDGE', 'SKINSCAB', 'SLADWALL', 'SLADRIP1', 'SP_HOT1', 'FIREBLU1'],
      supports: ['SKINEDGE', 'SLADWALL', 'ROCKRED1'],
      upper: ['SKINEDGE', 'SLADRIP1', 'ROCKRED1'],
      floorFlats: ['FLAT5_4', 'BLOOD1', 'BLOOD3', 'FLAT10', 'LAVA1'],
      ceilFlats: ['CEIL4_1', 'FLAT23', 'CEIL3_3'],
      doorFace: 'BIGDOOR3',
      exitTex: 'SW1SKIN',
    },
  },
];

/** Public theme list (exact contract shape). */
export const THEMES = THEME_DEFS.map((t) => ({ id: t.id, name: t.name, blurb: t.blurb }));

export function isClassicGame(game) {
  return game === 'doom1' || game === 'ultimate';
}

/** Resolve a theme definition for a game target (classic pools for doom1/ultimate). */
export function getThemeDef(id, game = 'doom2') {
  const base = THEME_DEFS.find((t) => t.id === id) || THEME_DEFS[0];
  if (isClassicGame(game) && base.classic) {
    return { ...base, ...base.classic };
  }
  return base;
}

export function getGameDef(id) {
  return GAMES.find((g) => g.id === id) || GAMES.find((g) => g.id === DEFAULT_PARAMS.game) || GAMES[0];
}

/** Size layout rules from the contract. */
export const SIZE_DEFS = {
  small: {
    id: 'small',
    gridW: 32,
    gridH: 32,
    rooms: [5, 8],
    minDim: 3,
    maxDim: 7,
  },
  medium: {
    id: 'medium',
    gridW: 48,
    gridH: 48,
    rooms: [8, 13],
    minDim: 3,
    maxDim: 9,
  },
  large: {
    id: 'large',
    gridW: 64,
    gridH: 64,
    rooms: [12, 20],
    minDim: 4,
    maxDim: 11,
  },
};

/** Map slot rules per game. */
export const GAME_SLOTS = {
  doom2: { kind: 'map', count: 32 },
  doom1: { kind: 'episode', episodes: 3, mapsPerEpisode: 9 },
  ultimate: { kind: 'episode', episodes: 4, mapsPerEpisode: 9 },
};

/** Deterministically pick a valid map slot name for seed + game. */
export function pickMapName(seed, game) {
  const slots = GAME_SLOTS[game] || GAME_SLOTS.doom2;
  const h = hashString(`slot|${seed}|${game}`);
  if (slots.kind === 'map') {
    const idx = h % slots.count;
    return `MAP${String(idx + 1).padStart(2, '0')}`;
  }
  const idx = h % (slots.episodes * slots.mapsPerEpisode);
  const ep = Math.floor(idx / slots.mapsPerEpisode) + 1;
  const map = (idx % slots.mapsPerEpisode) + 1;
  return `E${ep}M${map}`;
}

/** True when mapName is a valid slot for the given game id. */
export function isValidMapName(mapName, game) {
  if (typeof mapName !== 'string') return false;
  if (game === 'doom2') return /^MAP(0[1-9]|[12][0-9]|3[0-2])$/.test(mapName);
  if (game === 'doom1') return /^E[1-3]M[1-9]$/.test(mapName);
  if (game === 'ultimate') return /^E[1-4]M[1-9]$/.test(mapName);
  return false;
}

/** Monster count rules (rooms scale by total room cell area). */
export const MONSTER_RULES = {
  off: { perRoomCell: 0, min: 0, max: 0 },
  low: { perRoomCell: 0.035, min: 4, max: 14 },
  medium: { perRoomCell: 0.06, min: 10, max: 28 },
  high: { perRoomCell: 0.09, min: 18, max: 44 },
};

function normalizeSeed(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const n = Math.floor(value);
    if (n < 0) return 0;
    if (n > UINT32_MAX) return UINT32_MAX;
    return n;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return DEFAULT_PARAMS.seed;
    if (/^[+-]?\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n)) {
        if (n < 0) return 0;
        if (n > UINT32_MAX) return UINT32_MAX;
        return Math.floor(n);
      }
    }
    return hashString(trimmed);
  }
  if (typeof value === 'bigint') {
    if (value < 0n) return 0;
    if (value > BigInt(UINT32_MAX)) return UINT32_MAX;
    return Number(value);
  }
  return DEFAULT_PARAMS.seed;
}

function normalizeEnum(value, list, fallback) {
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (list.some((entry) => entry.id === v)) return v;
  }
  return fallback;
}

function normalizeBool(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true' || v === '1' || v === 'yes' || v === 'on') return true;
    if (v === 'false' || v === '0' || v === 'no' || v === 'off' || v === '') return false;
  }
  return fallback;
}

/** Normalize arbitrary input into a valid params object. Never throws. */
export function normalizeParams(input) {
  const src = input && typeof input === 'object' ? input : {};
  const hasSeed = src.seed !== undefined && src.seed !== null;
  return {
    seed: hasSeed ? normalizeSeed(src.seed) : DEFAULT_PARAMS.seed,
    game: normalizeEnum(src.game, GAMES, DEFAULT_PARAMS.game),
    theme: normalizeEnum(src.theme, THEMES, DEFAULT_PARAMS.theme),
    size: normalizeEnum(src.size, SIZES, DEFAULT_PARAMS.size),
    monsters: normalizeEnum(src.monsters, MONSTER_LEVELS, DEFAULT_PARAMS.monsters),
    keys: normalizeBool(src.keys, DEFAULT_PARAMS.keys),
  };
}
