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

function episodeSlots(episodes) {
  const out = [];
  for (let e = 1; e <= episodes; e++) {
    for (let m = 1; m <= 9; m++) out.push(`E${e}M${m}`);
  }
  return out;
}

/** Valid map slots per game, canonical order. */
export const SLOTS = {
  doom1: episodeSlots(3),
  doom2: Array.from({ length: 32 }, (_, i) => `MAP${String(i + 1).padStart(2, '0')}`),
  ultimate: episodeSlots(4),
};

export const DEFAULT_PARAMS = {
  seed: 123456,
  game: 'doom2',
  slot: 'auto',
  theme: 'tech',
  size: 'medium',
  monsters: 'medium',
  keys: false,
};

/**
 * Internal theme definitions: curated "looks", not random texture pools.
 * Each theme has ONE corridor look and 3–4 room looks (wall, floor, ceiling,
 * trim, light range, ceiling-height band, optional hazard). Base tables are
 * valid in doom2.wad + freedoom2.wad; `classic` overrides are valid in
 * doom.wad + freedoom1.wad for doom1/ultimate.
 *
 * Hazard specials (vanilla): 5 = 10 hp/s (lava/hellslime), 7 = 5 hp/s
 * (nukage/slime). Only pool looks carry a `pool: { flat, special }`; the room
 * itself keeps a safe floor and the pool is carved as a sunken interior sector.
 */
export const THEME_DEFS = [
  {
    id: 'tech',
    name: 'Tech Base',
    blurb: 'UAC corridors, panelled steel, humming lights.',
    doorFace: 'BIGDOOR1',
    exitTex: 'SW1EXIT',
    corridorCeiling: 112,
    corridor: { wall: 'STARTAN2', floor: 'FLOOR4_8', ceiling: 'CEIL3_5', trim: 'SUPPORT2', light: [96, 112] },
    rooms: [
      { id: 'startan', name: 'Startan Annex', wall: 'STARTAN3', floor: 'FLOOR4_8', ceiling: 'CEIL3_5', trim: 'SUPPORT2', light: [160, 240], ceil: [128, 176] },
      { id: 'tek', name: 'Tek Wall', wall: 'TEKWALL1', floor: 'FLOOR4_6', ceiling: 'TLITE6_4', trim: 'SUPPORT3', light: [144, 208], ceil: [128, 208] },
      { id: 'stargr', name: 'Green Tech', wall: 'STARGR1', floor: 'FLOOR4_5', ceiling: 'CEIL3_5', trim: 'SUPPORT2', light: [144, 192], ceil: [128, 176] },
      { id: 'comp', name: 'Computer Core', wall: 'COMPSTA1', floor: 'FLOOR0_3', ceiling: 'CEIL5_1', trim: 'SUPPORT3', light: [160, 224], ceil: [128, 192] },
    ],
  },
  {
    id: 'toxic',
    name: 'Toxic Refinery',
    blurb: 'Slime vats, rusting pipework and a bad smell.',
    doorFace: 'BIGDOOR4',
    exitTex: 'SW1HOT',
    corridorCeiling: 112,
    corridor: { wall: 'METAL1', floor: 'FLOOR4_1', ceiling: 'CEIL3_1', trim: 'SUPPORT3', light: [96, 112] },
    rooms: [
      { id: 'nukage', name: 'Nukage Vat', wall: 'NUKEDGE1', floor: 'FLOOR4_1', ceiling: 'CEIL3_1', trim: 'NUKEDGE1', light: [144, 192], ceil: [128, 160], pool: { flat: 'NUKAGE3', special: 7 } },
      { id: 'pipes', name: 'Pipe Gallery', wall: 'PIPEWAL1', floor: 'FLOOR4_1', ceiling: 'CEIL5_2', trim: 'METAL1', light: [144, 192], ceil: [128, 176] },
      { id: 'refinery', name: 'Refinery Floor', wall: 'NUKE24', floor: 'FLOOR4_8', ceiling: 'CEIL3_1', trim: 'SUPPORT3', light: [144, 192], ceil: [128, 160] },
      { id: 'tank', name: 'Storage Tank', wall: 'BRNSMAL1', floor: 'FLOOR4_6', ceiling: 'FLAT14', trim: 'SUPPORT3', light: [144, 192], ceil: [128, 192] },
    ],
    classic: {
      corridor: { wall: 'METAL1', floor: 'FLOOR4_1', ceiling: 'CEIL3_1', trim: 'SUPPORT3', light: [96, 112] },
      rooms: [
        { id: 'nukage', name: 'Nukage Vat', wall: 'NUKEDGE1', floor: 'FLOOR4_1', ceiling: 'CEIL3_1', trim: 'NUKEDGE1', light: [144, 192], ceil: [128, 160], pool: { flat: 'NUKAGE3', special: 7 } },
        { id: 'pipes', name: 'Pipe Gallery', wall: 'PIPE1', floor: 'FLOOR4_1', ceiling: 'CEIL5_2', trim: 'METAL1', light: [144, 192], ceil: [128, 176] },
        { id: 'refinery', name: 'Refinery Floor', wall: 'NUKE24', floor: 'FLOOR4_8', ceiling: 'CEIL3_1', trim: 'SUPPORT3', light: [144, 192], ceil: [128, 160] },
        { id: 'tank', name: 'Storage Tank', wall: 'BRNSMAL1', floor: 'FLOOR4_6', ceiling: 'FLAT14', trim: 'SUPPORT3', light: [144, 192], ceil: [128, 192] },
      ],
    },
  },
  {
    id: 'brick',
    name: 'Brick Fortress',
    blurb: 'Old stone halls, heavy timber and warm lamps.',
    doorFace: 'BIGDOOR2',
    exitTex: 'SW1BRIK',
    corridorCeiling: 112,
    corridor: { wall: 'BRICK7', floor: 'FLOOR7_1', ceiling: 'CEIL3_5', trim: 'SUPPORT2', light: [96, 112] },
    rooms: [
      { id: 'brick', name: 'Brick Hall', wall: 'BRICK1', floor: 'FLOOR7_2', ceiling: 'CEIL3_5', trim: 'SUPPORT2', light: [144, 208], ceil: [128, 176] },
      { id: 'timber', name: 'Timber Room', wall: 'WOOD1', floor: 'FLOOR1_6', ceiling: 'FLAT20', trim: 'WOOD4', light: [144, 192], ceil: [128, 176] },
      { id: 'brown', name: 'Brownstone', wall: 'BRICK10', floor: 'FLOOR1_7', ceiling: 'CEIL3_2', trim: 'SUPPORT2', light: [144, 192], ceil: [128, 160] },
      { id: 'keep', name: 'Old Keep', wall: 'BRICK11', floor: 'FLAT5_4', ceiling: 'FLAT20', trim: 'WOOD1', light: [144, 192], ceil: [128, 192] },
    ],
    classic: {
      exitTex: 'SW1STONE',
      corridor: { wall: 'STONE2', floor: 'FLOOR7_1', ceiling: 'CEIL3_5', trim: 'SUPPORT2', light: [96, 112] },
      rooms: [
        { id: 'brick', name: 'Brick Hall', wall: 'STONE3', floor: 'FLOOR7_2', ceiling: 'CEIL3_5', trim: 'SUPPORT2', light: [144, 208], ceil: [128, 176] },
        { id: 'timber', name: 'Timber Room', wall: 'WOOD1', floor: 'FLOOR1_6', ceiling: 'FLAT20', trim: 'WOOD4', light: [144, 192], ceil: [128, 176] },
        { id: 'brown', name: 'Brownstone', wall: 'BROWN1', floor: 'FLOOR1_7', ceiling: 'CEIL3_2', trim: 'SUPPORT2', light: [144, 192], ceil: [128, 160] },
        { id: 'keep', name: 'Old Keep', wall: 'BROWN96', floor: 'FLAT5_4', ceiling: 'FLAT20', trim: 'WOOD1', light: [144, 192], ceil: [128, 192] },
      ],
    },
  },
  {
    id: 'marble',
    name: 'Marble Sanctum',
    blurb: 'Carved stone, gargoyles and cold tall ceilings.',
    doorFace: 'BIGDOOR5',
    exitTex: 'SW1MARB',
    corridorCeiling: 112,
    corridor: { wall: 'MARBLE3', floor: 'FLAT5_2', ceiling: 'CEIL5_2', trim: 'GSTONE1', light: [96, 112] },
    rooms: [
      { id: 'marble', name: 'Marble Hall', wall: 'MARBLE1', floor: 'FLOOR6_1', ceiling: 'CEIL5_2', trim: 'GSTONE1', light: [160, 224], ceil: [160, 240] },
      { id: 'gargoyle', name: 'Gargoyle Nave', wall: 'MARBFACE', floor: 'FLOOR4_6', ceiling: 'FLAT22', trim: 'GSTONE2', light: [144, 208], ceil: [176, 256] },
      { id: 'greymarble', name: 'Grey Marble', wall: 'MARBGRAY', floor: 'FLAT1_1', ceiling: 'CEIL3_6', trim: 'SUPPORT3', light: [144, 208], ceil: [160, 224] },
      { id: 'gothic', name: 'Gothic Stones', wall: 'GSTONE2', floor: 'FLOOR4_1', ceiling: 'CEIL5_2', trim: 'MARBLE1', light: [144, 192], ceil: [160, 224] },
    ],
    classic: {
      exitTex: 'SW1GSTON',
      rooms: [
        { id: 'marble', name: 'Marble Hall', wall: 'MARBLE1', floor: 'FLOOR6_1', ceiling: 'CEIL5_2', trim: 'GSTONE1', light: [160, 224], ceil: [160, 240] },
        { id: 'gargoyle', name: 'Gargoyle Nave', wall: 'MARBFACE', floor: 'FLOOR4_6', ceiling: 'FLAT22', trim: 'GSTONE2', light: [144, 208], ceil: [176, 256] },
        { id: 'greymarble', name: 'Grey Marble', wall: 'MARBLE2', floor: 'FLAT1_1', ceiling: 'CEIL3_6', trim: 'SUPPORT3', light: [144, 208], ceil: [160, 224] },
        { id: 'gothic', name: 'Gothic Stones', wall: 'GSTONE2', floor: 'FLOOR4_1', ceiling: 'CEIL5_2', trim: 'MARBLE1', light: [144, 192], ceil: [160, 224] },
      ],
    },
  },
  {
    id: 'hell',
    name: 'Infernal Pit',
    blurb: 'Skin walls, spilling blood and lava underfoot.',
    doorFace: 'BIGDOOR3',
    exitTex: 'SW1SKULL',
    corridorCeiling: 112,
    corridor: { wall: 'SLADWALL', floor: 'FLAT5_4', ceiling: 'CEIL4_1', trim: 'SKINEDGE', light: [96, 112] },
    rooms: [
      { id: 'lava', name: 'Lava Pit', wall: 'SP_HOT1', floor: 'FLOOR5_1', ceiling: 'CEIL4_1', trim: 'SKINEDGE', light: [144, 192], ceil: [128, 160], pool: { flat: 'LAVA1', special: 5 } },
      { id: 'skin', name: 'Skin Chamber', wall: 'SKIN2', floor: 'FLAT5_4', ceiling: 'FLAT23', trim: 'SKINEDGE', light: [144, 192], ceil: [128, 176] },
      { id: 'slad', name: 'Slad Hall', wall: 'SLADPOIS', floor: 'FLAT10', ceiling: 'CEIL3_3', trim: 'SKINEDGE', light: [144, 192], ceil: [128, 160] },
      { id: 'bloodrock', name: 'Blood Rock', wall: 'ROCK1', floor: 'BLOOD1', ceiling: 'RROCK05', trim: 'ROCK1', light: [144, 192], ceil: [128, 176] },
    ],
    classic: {
      exitTex: 'SW1SKIN',
      rooms: [
        { id: 'lava', name: 'Lava Pit', wall: 'SP_HOT1', floor: 'FLOOR5_1', ceiling: 'CEIL4_1', trim: 'SKINEDGE', light: [144, 192], ceil: [128, 160], pool: { flat: 'LAVA1', special: 5 } },
        { id: 'skin', name: 'Skin Chamber', wall: 'SKIN2', floor: 'FLAT5_4', ceiling: 'FLAT23', trim: 'SKINEDGE', light: [144, 192], ceil: [128, 176] },
        { id: 'slad', name: 'Slad Hall', wall: 'SLADRIP1', floor: 'FLAT10', ceiling: 'CEIL3_3', trim: 'SKINEDGE', light: [144, 192], ceil: [128, 160] },
        { id: 'bloodrock', name: 'Blood Rock', wall: 'ROCKRED1', floor: 'BLOOD1', ceiling: 'FLAT23', trim: 'ROCKRED1', light: [144, 192], ceil: [128, 176] },
      ],
    },
  },
];

/** Public theme list (exact contract shape). */
export const THEMES = THEME_DEFS.map((t) => ({ id: t.id, name: t.name, blurb: t.blurb }));

export function isClassicGame(game) {
  return game === 'doom1' || game === 'ultimate';
}

/** Resolve a theme definition (curated looks) for a game target. */
export function getThemeDef(id, game = 'doom2') {
  const base = THEME_DEFS.find((t) => t.id === id) || THEME_DEFS[0];
  const c = isClassicGame(game) && base.classic ? base.classic : null;
  return {
    id: base.id,
    name: base.name,
    blurb: base.blurb,
    doorFace: (c && c.doorFace) || base.doorFace,
    exitTex: (c && c.exitTex) || base.exitTex,
    corridorCeiling: (c && c.corridorCeiling) || base.corridorCeiling,
    corridor: (c && c.corridor) || base.corridor,
    rooms: (c && c.rooms) || base.rooms,
  };
}

/** True when a floor flat is a damaging liquid (contract hazard list). */
export function isLiquidFlat(flat) {
  return /^(NUKAGE|SLIME|LAVA)/.test(flat || '');
}

/** Expected vanilla sector special for a damaging liquid floor flat. */
export function hazardSpecialForFlat(flat) {
  if (/^LAVA/.test(flat || '')) return 5;
  if (/^(NUKAGE|SLIME)/.test(flat || '')) return 7;
  return 0;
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
    secretCount: 2,
  },
  medium: {
    id: 'medium',
    gridW: 48,
    gridH: 48,
    rooms: [8, 13],
    minDim: 3,
    maxDim: 9,
    secretCount: 3,
  },
  large: {
    id: 'large',
    gridW: 64,
    gridH: 64,
    rooms: [12, 20],
    minDim: 4,
    maxDim: 11,
    secretCount: 4,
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

function normalizeSlot(value, game) {
  if (typeof value !== 'string') return 'auto';
  const v = value.trim().toUpperCase();
  if (v === '' || v === 'AUTO') return 'auto';
  return SLOTS[game] && SLOTS[game].includes(v) ? v : 'auto';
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
  const game = normalizeEnum(src.game, GAMES, DEFAULT_PARAMS.game);
  return {
    seed: hasSeed ? normalizeSeed(src.seed) : DEFAULT_PARAMS.seed,
    game,
    slot: normalizeSlot(src.slot, game),
    theme: normalizeEnum(src.theme, THEMES, DEFAULT_PARAMS.theme),
    size: normalizeEnum(src.size, SIZES, DEFAULT_PARAMS.size),
    monsters: normalizeEnum(src.monsters, MONSTER_LEVELS, DEFAULT_PARAMS.monsters),
    keys: normalizeBool(src.keys, DEFAULT_PARAMS.keys),
  };
}
