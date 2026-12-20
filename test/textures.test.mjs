import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, THEMES, GAMES } from '../src/generator.js';
import {
  IWAD_PATHS,
  TARGET_IWADS,
  loadIwadTextures,
  checkNamesAgainstIwad,
  themeNames,
} from '../scripts/check_textures.mjs';

const iwadData = {};
for (const [id, p] of Object.entries(IWAD_PATHS)) {
  iwadData[id] = loadIwadTextures(p);
}
const anyIwadPresent = Object.values(iwadData).some((d) => d);

test('theme texture and flat names are <= 8 chars and well formed (all games)', () => {
  for (const game of GAMES.map((g) => g.id)) {
    const names = themeNames(game);
    assert.ok(names.textures.length >= 10, `${game}: too few textures`);
    assert.ok(names.flats.length >= 6, `${game}: too few flats`);
    for (const n of [...names.textures, ...names.flats]) {
      assert.equal(typeof n, 'string');
      assert.ok(n.length >= 1 && n.length <= 8, `name length: ${n}`);
      assert.match(n, /^[A-Z0-9_]+$/);
    }
  }
});

test('every texture/flat a game target can emit exists in both of its target IWADs', { skip: !anyIwadPresent }, () => {
  let checked = 0;
  for (const game of GAMES.map((g) => g.id)) {
    const names = themeNames(game);
    for (const p of TARGET_IWADS[game]) {
      const id = Object.keys(IWAD_PATHS).find((k) => IWAD_PATHS[k] === p);
      const data = iwadData[id];
      if (!data) continue; // skip absent IWAD
      const { missingTextures, missingFlats } = checkNamesAgainstIwad(names, data);
      assert.deepEqual(missingTextures, [], `${game} missing textures in ${p}`);
      assert.deepEqual(missingFlats, [], `${game} missing flats in ${p}`);
      checked++;
    }
  }
  assert.ok(checked > 0);
});

test('generated levels only emit textures/flats valid for their target game', { skip: !anyIwadPresent }, () => {
  for (const game of GAMES.map((g) => g.id)) {
    const targets = TARGET_IWADS[game]
      .map((p) => ({ p, data: iwadData[Object.keys(IWAD_PATHS).find((k) => IWAD_PATHS[k] === p)] }))
      .filter((x) => x.data);
    if (targets.length === 0) continue;
    for (const theme of THEMES.map((t) => t.id)) {
      for (const size of ['small', 'large']) {
        for (const keys of [false, true]) {
          // a couple of seeds to exercise all random pool picks
          for (const seed of [5150, 77, 9001]) {
            const m = generateLevel({ seed, game, theme, size, monsters: 'medium', keys });
            const textures = new Set();
            const flats = new Set();
            for (const sd of m.sidedefs) {
              for (const n of [sd.upper, sd.lower, sd.middle]) {
                if (n && n !== '-') textures.add(n);
              }
            }
            for (const s of m.sectors) {
              flats.add(s.floorFlat);
              flats.add(s.ceilingFlat);
            }
            assert.ok(textures.size > 0 && flats.size > 0);
            for (const { p, data } of targets) {
              const { missingTextures, missingFlats } = checkNamesAgainstIwad(
                { textures: [...textures], flats: [...flats] },
                data
              );
              assert.deepEqual(missingTextures, [], `${game}/${theme}/${size} missing textures in ${p}`);
              assert.deepEqual(missingFlats, [], `${game}/${theme}/${size} missing flats in ${p}`);
            }
          }
        }
      }
    }
  }
});

test('doom1/ultimate theme pools contain classic-safe replacements', () => {
  const d1 = themeNames('doom1');
  const ult = themeNames('ultimate');
  assert.deepEqual(d1, ult);
  // Doom II-only names must not appear in classic pools.
  const doom2Only = [
    'PIPEWAL1', 'PIPEWAL2', 'METAL2', 'BRICK1', 'BRICK7', 'BRICK10', 'BRICK11', 'BRICK12', 'BRICK8',
    'SW1BRIK', 'MARBGRAY', 'SW1MARB', 'ROCK1', 'ZIMMER1', 'SW1SKULL',
  ];
  for (const n of doom2Only) {
    assert.ok(!d1.textures.includes(n), `classic pools still use ${n}`);
    assert.ok(!ult.textures.includes(n), `ultimate pools still use ${n}`);
  }
  for (const n of ['SLIME01', 'SLIME03', 'RROCK05', 'RROCK09', 'RROCK19']) {
    assert.ok(!d1.flats.includes(n), `classic flats still use ${n}`);
  }
  // Doom II pools keep their richer names.
  const d2 = themeNames('doom2');
  for (const n of ['SW1BRIK', 'SW1MARB', 'SW1SKULL', 'MARBGRAY']) {
    assert.ok(d2.textures.includes(n));
  }
});
