#!/usr/bin/env node
// Parse TEXTURE1/TEXTURE2 and flat ranges from the local IWADs and verify that
// every texture/flat name a game target can emit exists in the matching IWADs:
//   doom2             -> doom2.wad + freedoom2.wad
//   doom1 / ultimate  -> doom.wad  + freedoom1.wad
// Exits 0 with a skip notice when the local IWAD paths are absent.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { THEME_DEFS, GAMES, getThemeDef } from '../src/params.js';

export const IWAD_PATHS = {
  doom2: '/home/splaq/Documents/doomlevels/doom2.wad',
  freedoom2: '/tmp/doom-tools/freedoom-0.13.0/freedoom2.wad',
  doom: '/home/splaq/Documents/doomlevels/doom.wad',
  freedoom1: '/tmp/doom-tools/freedoom-0.13.0/freedoom1.wad',
};

/** IWADs that each game target must be valid in. */
export const TARGET_IWADS = {
  doom2: [IWAD_PATHS.doom2, IWAD_PATHS.freedoom2],
  doom1: [IWAD_PATHS.doom, IWAD_PATHS.freedoom1],
  ultimate: [IWAD_PATHS.doom, IWAD_PATHS.freedoom1],
};

export const DEFAULT_IWADS = Object.values(IWAD_PATHS);

export function parseWadDir(bytes) {
  const numLumps = bytes.readInt32LE(4);
  const dirOffset = bytes.readInt32LE(8);
  const lumps = [];
  for (let i = 0; i < numLumps; i++) {
    const o = dirOffset + i * 16;
    const offset = bytes.readInt32LE(o);
    const size = bytes.readInt32LE(o + 4);
    let name = '';
    for (let k = 0; k < 8; k++) {
      const c = bytes[o + 8 + k];
      if (c === 0) break;
      name += String.fromCharCode(c);
    }
    lumps.push({ name, offset, size });
  }
  return { kind: bytes.toString('latin1', 0, 4), lumps };
}

export function loadIwadTextures(path) {
  if (!fs.existsSync(path)) return null;
  const bytes = fs.readFileSync(path);
  const { lumps } = parseWadDir(bytes);
  const textures = new Set();
  for (const ln of ['TEXTURE1', 'TEXTURE2']) {
    const lump = lumps.find((l) => l.name === ln);
    if (!lump) continue;
    let p = lump.offset;
    const count = bytes.readInt32LE(p);
    p += 4;
    const offsets = [];
    for (let k = 0; k < count; k++) {
      offsets.push(bytes.readInt32LE(p));
      p += 4;
    }
    for (const o of offsets) {
      const base = lump.offset + o;
      let name = '';
      for (let k = 0; k < 8; k++) {
        const c = bytes[base + k];
        if (c === 0) break;
        name += String.fromCharCode(c);
      }
      if (name) textures.add(name);
    }
  }
  const flats = new Set();
  const isMarker = (n) => /^F[F0-9]?_?(START|END)$/.test(n);
  let inFlats = false;
  for (const l of lumps) {
    if (l.name === 'F_START' || l.name === 'FF_START') {
      inFlats = true;
      continue;
    }
    if (l.name === 'F_END' || l.name === 'FF_END') {
      inFlats = false;
      continue;
    }
    if (inFlats && !isMarker(l.name) && l.size > 0) flats.add(l.name);
  }
  return { textures, flats, lumpCount: lumps.length };
}

/**
 * Collect all texture/flat names a game target can emit from the theme pools,
 * plus the fixed engine textures used for doors/keys.
 */
export function themeNames(game = 'doom2') {
  const textures = new Set();
  const flats = new Set();
  for (const t of THEME_DEFS) {
    const def = getThemeDef(t.id, game);
    const looks = [def.corridor, ...def.rooms];
    for (const look of looks) {
      textures.add(look.wall);
      textures.add(look.trim);
      flats.add(look.floor);
      flats.add(look.ceiling);
      if (look.pool) flats.add(look.pool.flat);
    }
    textures.add(def.doorFace);
    textures.add(def.exitTex);
  }
  // Fixed engine textures/flats used by the generator for all targets.
  flats.add('F_SKY1');
  textures.add('DOORTRAK');
  textures.add('DOORBLU');
  textures.add('DOORYEL');
  textures.add('DOORRED');
  return { textures: Array.from(textures).sort(), flats: Array.from(flats).sort() };
}

/** Validate a set of texture/flat names against an IWAD's tables. */
export function checkNamesAgainstIwad(names, iwadData) {
  const missingTextures = [];
  const missingFlats = [];
  for (const n of names.textures || []) {
    if (!iwadData.textures.has(n)) missingTextures.push(n);
  }
  for (const n of names.flats || []) {
    if (!iwadData.flats.has(n)) missingFlats.push(n);
  }
  return { missingTextures, missingFlats };
}

/** Check every game target against its target IWADs (present ones only). */
export function checkThemesAgainstIwads() {
  const games = GAMES.map((g) => g.id);
  const byGame = {};
  for (const game of games) {
    const names = themeNames(game);
    const results = [];
    for (const p of TARGET_IWADS[game]) {
      const data = loadIwadTextures(p);
      if (!data) {
        results.push({ path: p, present: false });
        continue;
      }
      const { missingTextures, missingFlats } = checkNamesAgainstIwad(names, data);
      results.push({
        path: p,
        present: true,
        textureCount: data.textures.size,
        flatCount: data.flats.size,
        missingTextures,
        missingFlats,
        ok: missingTextures.length === 0 && missingFlats.length === 0,
      });
    }
    byGame[game] = { names, results };
  }
  return byGame;
}

function main() {
  const byGame = checkThemesAgainstIwads();
  const anyPresent = Object.values(byGame).some((g) => g.results.some((r) => r.present));
  if (!anyPresent) {
    console.log('SKIP: no local IWADs found at the known paths; theme texture check skipped.');
    process.exit(0);
  }
  let failed = false;
  for (const g of GAMES) {
    const { names, results } = byGame[g.id];
    console.log(
      `[${g.id}] ${g.name} (${g.iwad}): ${names.textures.length} textures, ${names.flats.length} flats across themes`
    );
    for (const r of results) {
      if (!r.present) {
        console.log(`  SKIP: ${r.path} not found`);
        continue;
      }
      if (r.ok) {
        console.log(`  OK: ${r.path} (${r.textureCount} textures, ${r.flatCount} flats)`);
      } else {
        failed = true;
        console.log(`  FAIL: ${r.path}`);
        if (r.missingTextures.length) console.log(`    missing textures: ${r.missingTextures.join(', ')}`);
        if (r.missingFlats.length) console.log(`    missing flats: ${r.missingFlats.join(', ')}`);
      }
    }
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
