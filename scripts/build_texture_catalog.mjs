#!/usr/bin/env node
// Build the runtime texture/flat catalog from the stock IWADs (doom.wad and
// doom2.wad) and write:
//   - src/texture-catalog.js (generated, browser + Node ESM, no Node built-ins)
//   - docs/TEXTURES.md (generated human-readable catalog)
// Paths may be overridden with DOOM_WAD and DOOM2_WAD. Exits non-zero with a
// clear message when either IWAD is missing or malformed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');

export const DEFAULT_WAD_PATHS = {
  doom1: '/home/splaq/Documents/doomlevels/doom.wad',
  doom2: '/home/splaq/Documents/doomlevels/doom2.wad',
};

export const WAD_ENV_VARS = {
  doom1: 'DOOM_WAD',
  doom2: 'DOOM2_WAD',
};

export const OUT_PATHS = {
  catalog: path.join(ROOT, 'src', 'texture-catalog.js'),
  docs: path.join(ROOT, 'docs', 'TEXTURES.md'),
};

// --- Curated classification lists -----------------------------------------

// Stock door-face textures (128-wide and 8/16-wide door/lock faces).
export const DOOR_TEXTURES = new Set([
  'BIGDOOR1', 'BIGDOOR2', 'BIGDOOR3', 'BIGDOOR4', 'BIGDOOR5', 'BIGDOOR6', 'BIGDOOR7',
  'DOOR1', 'DOOR3',
  'DOORBLU', 'DOORBLU2', 'DOORRED', 'DOORRED2', 'DOORYEL', 'DOORYEL2',
  'EXITDOOR',
  'SPCDOOR1', 'SPCDOOR2', 'SPCDOOR3', 'SPCDOOR4',
  'ZDOORB1', 'ZDOORF1', 'ZELDOOR',
  // Classic Doom 1 door faces not in the Doom II set.
  'DOORHI', 'ICKDOOR1',
]);

export const DOOR_TRIM_TEXTURES = new Set(['DOORTRAK', 'DOORSTOP']);

// Non-environment / easter-egg / placeholder utility textures.
const SPECIAL_TEXTURE_RE = /^(AASHITTY|AASTINKY|ZZWOLF|ZZZFACE|SK_LEFT|SK_RIGHT|SP_DUDE|SP_FACE)/;

const LIQUID_PREFIXES = [
  { prefix: 'NUKAGE', liquid: 'nukage', hazardSpecial: 7 },
  { prefix: 'SLIME', liquid: 'slime', hazardSpecial: 7 },
  { prefix: 'LAVA', liquid: 'lava', hazardSpecial: 5 },
  { prefix: 'BLOOD', liquid: 'blood', hazardSpecial: null },
  { prefix: 'FWATER', liquid: 'water', hazardSpecial: null },
];

/** Classify a texture name into a catalog category. */
export function classifyTexture(name) {
  if (DOOR_TEXTURES.has(name)) return 'door';
  if (DOOR_TRIM_TEXTURES.has(name)) return 'door-trim';
  if (/^SW[12]/.test(name)) return 'switch';
  if (/^SKY/.test(name)) return 'sky';
  if (SPECIAL_TEXTURE_RE.test(name)) return 'special';
  return 'wall';
}

/** Classify a flat name into a flat catalog entry (without name). */
export function classifyFlat(name) {
  if (name === 'F_SKY1') return { category: 'sky' };
  for (const { prefix, liquid, hazardSpecial } of LIQUID_PREFIXES) {
    if (name.startsWith(prefix)) {
      return { category: 'liquid', liquid, hazardSpecial };
    }
  }
  return { category: 'floor' };
}

// --- WAD parsing -----------------------------------------------------------

function readName(bytes, offset, len = 8) {
  let name = '';
  for (let k = 0; k < len; k++) {
    const c = bytes[offset + k];
    if (c === 0) break;
    name += String.fromCharCode(c);
  }
  return name;
}

/** Parse a WAD directory from raw bytes. */
export function parseWadDirectory(bytes, label = 'WAD') {
  if (!bytes || bytes.length < 12) throw new Error(`${label}: file too small to be a WAD`);
  const kind = bytes.toString('latin1', 0, 4);
  if (kind !== 'IWAD' && kind !== 'PWAD') {
    throw new Error(`${label}: invalid WAD magic ${JSON.stringify(kind)}`);
  }
  const numLumps = bytes.readInt32LE(4);
  const dirOffset = bytes.readInt32LE(8);
  if (numLumps < 0 || dirOffset < 12 || dirOffset + numLumps * 16 > bytes.length) {
    throw new Error(`${label}: WAD directory out of range`);
  }
  const lumps = [];
  for (let i = 0; i < numLumps; i++) {
    const o = dirOffset + i * 16;
    const offset = bytes.readInt32LE(o);
    const size = bytes.readInt32LE(o + 4);
    if (offset < 0 || size < 0 || offset + size > bytes.length) {
      throw new Error(`${label}: lump ${i} out of range`);
    }
    const name = readName(bytes, o + 8, 8);
    lumps.push({ name, offset, size });
  }
  return { kind, numLumps, dirOffset, lumps };
}

/**
 * Parse TEXTURE1/TEXTURE2 definitions with dimensions.
 * Struct layout (after the 8-byte name): masked int32, width int16, height
 * int16, columndirectory int32, patchcount int16, patches[10 bytes each].
 */
export function parseTextureLumps(bytes, lumps, label = 'WAD') {
  const textures = [];
  const seen = new Set();
  for (const lumpName of ['TEXTURE1', 'TEXTURE2']) {
    const matches = lumps.filter((l) => l.name === lumpName);
    if (matches.length === 0) continue;
    if (matches.length > 1) throw new Error(`${label}: duplicate ${lumpName} lump`);
    const lump = matches[0];
    if (lump.size < 4) throw new Error(`${label}: ${lumpName} too small`);
    const count = bytes.readInt32LE(lump.offset);
    if (count < 0) throw new Error(`${label}: ${lumpName} negative texture count`);
    const headerSize = 4 + count * 4;
    if (headerSize > lump.size) throw new Error(`${label}: ${lumpName} offset table out of range`);
    const offsets = [];
    for (let i = 0; i < count; i++) {
      const off = bytes.readInt32LE(lump.offset + 4 + i * 4);
      if (off < headerSize || off + 22 > lump.size) {
        throw new Error(`${label}: ${lumpName} texture ${i} offset ${off} out of range`);
      }
      if (i > 0 && off < offsets[i - 1]) {
        throw new Error(`${label}: ${lumpName} texture offsets are not sorted`);
      }
      offsets.push(off);
    }
    for (let i = 0; i < count; i++) {
      const off = offsets[i];
      const base = lump.offset + off;
      const name = readName(bytes, base, 8);
      if (!name) throw new Error(`${label}: ${lumpName} texture ${i} has empty name`);
      const w = bytes.readUInt16LE(base + 12);
      const h = bytes.readUInt16LE(base + 14);
      if (w <= 0 || h <= 0) throw new Error(`${label}: ${lumpName} texture ${name} has zero dimension`);
      const patchCount = bytes.readInt16LE(base + 20);
      if (patchCount < 0) throw new Error(`${label}: ${lumpName} texture ${name} has negative patch count`);
      const structEnd = off + 22 + patchCount * 10;
      const limit = i + 1 < count ? offsets[i + 1] : lump.size;
      if (structEnd > limit) {
        throw new Error(`${label}: ${lumpName} texture ${name} patch list overruns next record`);
      }
      if (seen.has(name)) throw new Error(`${label}: duplicate texture ${name}`);
      seen.add(name);
      textures.push({ name, w, h });
    }
  }
  return textures;
}

const FLAT_MARKER_RE = /^F[F0-9]?_(START|END)$/;

/** Parse flat names inside F_/FF_/F# flat ranges (markers and zero-size skipped). */
export function parseFlatNames(bytes, lumps) {
  void bytes;
  const flats = [];
  const seen = new Set();
  let depth = 0;
  for (const l of lumps) {
    const marker = FLAT_MARKER_RE.exec(l.name);
    if (marker) {
      if (marker[1] === 'START') depth++;
      else if (depth > 0) depth--;
      continue;
    }
    if (depth <= 0) continue;
    if (l.size <= 0) continue;
    if (!seen.has(l.name)) {
      seen.add(l.name);
      flats.push(l.name);
    }
  }
  return flats;
}

/** Parse a stock IWAD into raw texture definitions and flat names. */
export function parseStockWad(filePath) {
  const bytes = fs.readFileSync(filePath);
  const { lumps } = parseWadDirectory(bytes, filePath);
  return {
    textures: parseTextureLumps(bytes, lumps, filePath),
    flats: parseFlatNames(bytes, lumps),
  };
}

// --- Catalog construction --------------------------------------------------

function buildGameEntry(label, iwad, raw) {
  const textures = raw.textures.map((t) => ({
    name: t.name,
    w: t.w,
    h: t.h,
    category: classifyTexture(t.name),
  }));
  const flats = raw.flats.map((name) => {
    const c = classifyFlat(name);
    return { name, ...c };
  });
  return { label, iwad, textures, flats };
}

export function buildCatalogData(wadPaths = defaultWadPaths()) {
  for (const key of ['doom1', 'doom2']) {
    const p = wadPaths[key];
    if (!p) throw new Error(`missing WAD path for ${key}`);
    if (!fs.existsSync(p)) {
      const envVar = WAD_ENV_VARS[key];
      throw new Error(
        `missing ${key} IWAD: ${p} (expected at ${envVar} override or default path; set ${envVar} to the WAD file)`
      );
    }
  }
  const doom1Raw = parseStockWad(wadPaths.doom1);
  const doom2Raw = parseStockWad(wadPaths.doom2);
  return {
    doom1: buildGameEntry('Doom / Ultimate Doom', 'doom.wad', doom1Raw),
    doom2: buildGameEntry('Doom II', 'doom2.wad', doom2Raw),
  };
}

export function defaultWadPaths(env = process.env) {
  return {
    doom1: env[WAD_ENV_VARS.doom1] || DEFAULT_WAD_PATHS.doom1,
    doom2: env[WAD_ENV_VARS.doom2] || DEFAULT_WAD_PATHS.doom2,
  };
}

// --- Code generation -------------------------------------------------------

function emitCategorySummary(entry) {
  const byTex = {};
  for (const t of entry.textures) byTex[t.category] = (byTex[t.category] || 0) + 1;
  const byFlat = {};
  for (const f of entry.flats) byFlat[f.category] = (byFlat[f.category] || 0) + 1;
  const liquids = {};
  for (const f of entry.flats) {
    if (f.category !== 'liquid') continue;
    liquids[f.liquid] = liquids[f.liquid] || [];
    liquids[f.liquid].push(f);
  }
  return { byTex, byFlat, liquids };
}

function emitCatalogJs(catalog) {
  const lines = [];
  lines.push('// generated by scripts/build_texture_catalog.mjs — do not edit');
  lines.push('// Runtime texture/flat catalog parsed from stock doom.wad and doom2.wad.');
  lines.push('// Browser + Node ESM, no Node built-ins.');
  lines.push('');
  lines.push('export const TEXTURE_CATALOG = {');
  for (const key of ['doom1', 'doom2']) {
    const entry = catalog[key];
    lines.push(`  ${key}: {`);
    lines.push(`    label: ${JSON.stringify(entry.label)},`);
    lines.push(`    iwad: ${JSON.stringify(entry.iwad)},`);
    lines.push('    textures: [');
    for (const t of entry.textures) {
      lines.push(
        `      { name: ${JSON.stringify(t.name)}, w: ${t.w}, h: ${t.h}, category: ${JSON.stringify(t.category)} },`
      );
    }
    lines.push('    ],');
    lines.push('    flats: [');
    for (const f of entry.flats) {
      let obj = `{ name: ${JSON.stringify(f.name)}, category: ${JSON.stringify(f.category)}`;
      if (f.category === 'liquid') {
        obj += `, liquid: ${JSON.stringify(f.liquid)}, hazardSpecial: ${
          f.hazardSpecial === null ? 'null' : f.hazardSpecial
        }`;
      }
      obj += ' }';
      lines.push(`      ${obj},`);
    }
    lines.push('    ],');
    lines.push('  },');
  }
  lines.push('};');
  lines.push('');
  lines.push('const GAME_ENTRY = { doom1: "doom1", ultimate: "doom1", doom2: "doom2" };');
  lines.push('');
  lines.push('export function getTextureCatalog(game) {');
  lines.push('  return TEXTURE_CATALOG[GAME_ENTRY[game] || "doom2"];');
  lines.push('}');
  lines.push('');
  lines.push('export function texturesFor(game, category) {');
  lines.push('  const entry = getTextureCatalog(game);');
  lines.push('  return entry.textures');
  lines.push('    .filter((t) => !category || t.category === category)');
  lines.push('    .map((t) => t.name);');
  lines.push('}');
  lines.push('');
  lines.push('export function flatsFor(game, category) {');
  lines.push('  const entry = getTextureCatalog(game);');
  lines.push('  return entry.flats');
  lines.push('    .filter((f) => !category || f.category === category)');
  lines.push('    .map((f) => f.name);');
  lines.push('}');
  lines.push('');
  return lines.join('\n');
}

function wrapNames(names, width = 96) {
  const lines = [];
  let cur = '';
  for (const n of names) {
    const piece = cur ? `, ${n}` : n;
    if (cur && cur.length + piece.length > width) {
      lines.push(cur + ',');
      cur = n;
    } else {
      cur += piece;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines.join('\n') : '(none)';
}

function emitDocs(catalog) {
  const lines = [];
  const title = (level, text) => lines.push(`${'#'.repeat(level)} ${text}`, '');
  const codeBlock = (text) => {
    lines.push('```', text, '```', '');
  };

  lines.push('# Texture catalog', '');
  lines.push(
    'Generated by `scripts/build_texture_catalog.mjs` from the stock IWADs — do not edit by hand.',
    ''
  );

  for (const key of ['doom1', 'doom2']) {
    const entry = catalog[key];
    const { byTex, byFlat, liquids } = emitCategorySummary(entry);
    title(2, `${entry.label} (${entry.iwad})`);
    lines.push('| Kind | Category | Count |', '| --- | --- | ---: |');
    for (const cat of ['wall', 'door', 'door-trim', 'switch', 'sky', 'special']) {
      lines.push(`| texture | ${cat} | ${byTex[cat] || 0} |`);
    }
    for (const cat of ['floor', 'liquid', 'sky']) {
      lines.push(`| flat | ${cat} | ${byFlat[cat] || 0} |`);
    }
    lines.push(`| texture | **total** | **${entry.textures.length}** |`);
    lines.push(`| flat | **total** | **${entry.flats.length}** |`, '');

    const texCat = (cat) => entry.textures.filter((t) => t.category === cat).map((t) => t.name);
    const flatCat = (cat) => entry.flats.filter((f) => f.category === cat).map((f) => f.name);

    title(3, `Walls (${texCat('wall').length})`);
    codeBlock(wrapNames(texCat('wall')));
    title(3, `Doors (${texCat('door').length})`);
    codeBlock(wrapNames(texCat('door')));
    title(3, `Door trim (${texCat('door-trim').length})`);
    codeBlock(wrapNames(texCat('door-trim')));
    title(3, `Switches (${texCat('switch').length})`);
    codeBlock(wrapNames(texCat('switch')));
    title(3, `Sky textures (${texCat('sky').length})`);
    codeBlock(wrapNames(texCat('sky')));
    title(3, `Special / garbage / easter-egg textures (${texCat('special').length})`);
    codeBlock(wrapNames(texCat('special')));

    title(3, `Floor flats (${flatCat('floor').length})`);
    codeBlock(wrapNames(flatCat('floor')));
    title(3, `Sky flat (${flatCat('sky').length})`);
    codeBlock(wrapNames(flatCat('sky')));
    const liquidCount = flatCat('liquid').length;
    title(3, `Liquid flats (${liquidCount})`);
    for (const liquid of ['nukage', 'slime', 'lava', 'blood', 'water']) {
      const group = liquids[liquid] || [];
      if (group.length === 0) continue;
      const hazard = group[0].hazardSpecial;
      lines.push(
        `- **${liquid}** — hazard special ${hazard === null ? 'none' : hazard} (${group.length}): ${group
          .map((f) => `\`${f.name}\``)
          .join(', ')}`
      );
    }
    lines.push('');
  }

  // Doom II-only additions.
  const d1Tex = new Set(catalog.doom1.textures.map((t) => t.name));
  const d2Tex = new Set(catalog.doom2.textures.map((t) => t.name));
  const d1Flats = new Set(catalog.doom1.flats.map((f) => f.name));
  const d2Flats = new Set(catalog.doom2.flats.map((f) => f.name));
  const texAdds = catalog.doom2.textures.filter((t) => !d1Tex.has(t.name)).map((t) => t.name);
  const flatAdds = catalog.doom2.flats.filter((f) => !d1Flats.has(f.name)).map((f) => f.name);
  const texRemoved = catalog.doom1.textures.filter((t) => !d2Tex.has(t.name)).map((t) => t.name);
  const flatRemoved = catalog.doom1.flats.filter((f) => !d2Flats.has(f.name)).map((f) => f.name);

  title(2, 'Doom II-only additions');
  lines.push(
    `${texAdds.length} textures and ${flatAdds.length} flats exist in Doom II but not in Doom / Ultimate Doom.`,
    ''
  );
  title(3, `Doom II-only textures (${texAdds.length})`);
  codeBlock(wrapNames(texAdds));
  title(3, `Doom II-only flats (${flatAdds.length})`);
  codeBlock(wrapNames(flatAdds));
  if (texRemoved.length || flatRemoved.length) {
    title(3, `Doom 1-only textures (${texRemoved.length}) and flats (${flatRemoved.length})`);
    codeBlock(wrapNames(texRemoved));
    codeBlock(wrapNames(flatRemoved));
  }
  return lines.join('\n');
}

// --- Main ------------------------------------------------------------------

function main() {
  const wadPaths = defaultWadPaths();
  const missing = [];
  for (const key of ['doom1', 'doom2']) {
    if (!fs.existsSync(wadPaths[key])) {
      missing.push(`${key}: ${wadPaths[key]} (override with ${WAD_ENV_VARS[key]})`);
    }
  }
  if (missing.length) {
    console.error('build_texture_catalog: missing IWAD(s):');
    for (const m of missing) console.error(`  - ${m}`);
    process.exit(1);
  }
  let catalog;
  try {
    catalog = buildCatalogData(wadPaths);
  } catch (e) {
    console.error(`build_texture_catalog: ${e.message}`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(OUT_PATHS.catalog), { recursive: true });
  fs.mkdirSync(path.dirname(OUT_PATHS.docs), { recursive: true });
  fs.writeFileSync(OUT_PATHS.catalog, emitCatalogJs(catalog));
  fs.writeFileSync(OUT_PATHS.docs, emitDocs(catalog));

  for (const key of ['doom1', 'doom2']) {
    const entry = catalog[key];
    const { byTex, byFlat } = emitCategorySummary(entry);
    console.log(
      `${key}: ${entry.textures.length} textures (wall ${byTex.wall || 0}, door ${byTex.door || 0}, door-trim ${
        byTex['door-trim'] || 0
      }, switch ${byTex.switch || 0}, sky ${byTex.sky || 0}, special ${byTex.special || 0}); ` +
        `${entry.flats.length} flats (floor ${byFlat.floor || 0}, liquid ${byFlat.liquid || 0}, sky ${
          byFlat.sky || 0
        })`
    );
  }
  console.log(`wrote ${path.relative(ROOT, OUT_PATHS.catalog)}`);
  console.log(`wrote ${path.relative(ROOT, OUT_PATHS.docs)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
