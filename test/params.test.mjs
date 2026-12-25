import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THEMES,
  SIZES,
  MONSTER_LEVELS,
  GAMES,
  DEFAULT_PARAMS,
  normalizeParams,
  generateLevel,
} from '../src/generator.js';

test('public option lists match the contract ids', () => {
  assert.deepEqual(
    THEMES.map((t) => t.id),
    ['tech', 'toxic', 'brick', 'marble', 'hell']
  );
  for (const t of THEMES) {
    assert.equal(typeof t.id, 'string');
    assert.equal(typeof t.name, 'string');
    assert.equal(typeof t.blurb, 'string');
    assert.ok(t.name.length > 0 && t.blurb.length > 0);
  }
  assert.deepEqual(SIZES.map((s) => s.id), ['small', 'medium', 'large']);
  assert.deepEqual(MONSTER_LEVELS.map((m) => m.id), ['off', 'low', 'medium', 'high']);
  assert.deepEqual(
    GAMES.map((g) => g.id),
    ['doom1', 'doom2']
  );
  assert.deepEqual(
    GAMES.map((g) => g.name),
    ['Doom', 'Doom II']
  );
  assert.deepEqual(
    GAMES.map((g) => g.iwad),
    ['doom.wad', 'doom2.wad']
  );
  // Ultimate Doom is folded into doom1, not exported as its own target.
  assert.ok(!GAMES.some((g) => g.id === 'ultimate'));
  assert.match(GAMES[0].blurb, /Doom \/ Ultimate Doom/);
  assert.match(GAMES[0].blurb, /E1M1–E4M9/);
  for (const g of GAMES) {
    assert.equal(typeof g.id, 'string');
    assert.equal(typeof g.name, 'string');
    assert.equal(typeof g.iwad, 'string');
    assert.ok(typeof g.blurb === 'string' && g.blurb.length > 0);
  }
  assert.deepEqual(Object.keys(DEFAULT_PARAMS).sort(), ['game', 'keys', 'monsters', 'seed', 'size', 'slot', 'theme']);
  assert.equal(DEFAULT_PARAMS.game, 'doom2');
  assert.equal(DEFAULT_PARAMS.slot, 'auto');
  assert.ok(Number.isInteger(DEFAULT_PARAMS.seed));
  assert.equal(typeof DEFAULT_PARAMS.keys, 'boolean');
});

test('normalizeParams fills defaults for bad input', () => {
  for (const input of [undefined, null, 42, 'nope', [], {}, { theme: 'nope', size: 'huge', monsters: 'max' }]) {
    const p = normalizeParams(input);
    assert.equal(typeof p.seed, 'number');
    assert.ok(p.seed >= 0 && p.seed <= 4294967295);
    assert.ok(['doom2', 'doom1'].includes(p.game));
    assert.ok(['tech', 'toxic', 'brick', 'marble', 'hell'].includes(p.theme));
    assert.ok(['small', 'medium', 'large'].includes(p.size));
    assert.ok(['off', 'low', 'medium', 'high'].includes(p.monsters));
    assert.equal(typeof p.keys, 'boolean');
  }
  assert.deepEqual(normalizeParams(undefined), DEFAULT_PARAMS);
  assert.deepEqual(normalizeParams({}), DEFAULT_PARAMS);
  assert.deepEqual(normalizeParams({ seed: 'bad-theme', theme: 'zzz' }).theme, DEFAULT_PARAMS.theme);
});

test('seed normalization: numeric strings, clamping, hashing', () => {
  assert.equal(normalizeParams({ seed: '123456' }).seed, 123456);
  assert.equal(normalizeParams({ seed: ' 42 ' }).seed, 42);
  assert.equal(normalizeParams({ seed: 3.9 }).seed, 3);
  assert.equal(normalizeParams({ seed: -5 }).seed, 0);
  assert.equal(normalizeParams({ seed: '-5' }).seed, 0);
  assert.equal(normalizeParams({ seed: 9999999999999 }).seed, 4294967295);
  assert.equal(normalizeParams({ seed: '9999999999999' }).seed, 4294967295);
  const h1 = normalizeParams({ seed: 'hello-world' }).seed;
  const h2 = normalizeParams({ seed: 'hello-world' }).seed;
  assert.equal(h1, h2);
  assert.ok(Number.isInteger(h1) && h1 >= 0 && h1 <= 4294967295);
  assert.notEqual(h1, normalizeParams({ seed: 'hello-world!' }).seed);
  assert.equal(normalizeParams({ seed: '' }).seed, DEFAULT_PARAMS.seed);
  assert.equal(normalizeParams({ seed: null }).seed, DEFAULT_PARAMS.seed);
});

test('enum and boolean coercion', () => {
  assert.equal(normalizeParams({ game: 'DOOM1' }).game, 'doom1');
  // 'ultimate' was dropped as a target; it normalizes to the doom2 default.
  assert.equal(normalizeParams({ game: 'ultimate' }).game, DEFAULT_PARAMS.game);
  assert.equal(normalizeParams({ game: 'ultimate' }).game, 'doom2');
  assert.equal(normalizeParams({ game: 'doom64' }).game, DEFAULT_PARAMS.game);
  assert.equal(normalizeParams({ game: 'doom' }).game, DEFAULT_PARAMS.game);
  assert.equal(normalizeParams({ game: 'freedoom' }).game, DEFAULT_PARAMS.game);
  assert.equal(normalizeParams({ game: 2 }).game, DEFAULT_PARAMS.game);
  assert.equal(normalizeParams({ theme: 'TOXIC' }).theme, 'toxic');
  assert.equal(normalizeParams({ size: 'Large' }).size, 'large');
  assert.equal(normalizeParams({ monsters: 'off' }).monsters, 'off');
  assert.equal(normalizeParams({ keys: 'true' }).keys, true);
  assert.equal(normalizeParams({ keys: '0' }).keys, false);
  assert.equal(normalizeParams({ keys: 1 }).keys, true);
  assert.equal(normalizeParams({ keys: 0 }).keys, false);
  assert.equal(normalizeParams({ keys: 'banana' }).keys, DEFAULT_PARAMS.keys);
  assert.equal(normalizeParams({ keys: null }).keys, DEFAULT_PARAMS.keys);
});

test('generateLevel never throws for bad params and echoes normalized params', () => {
  const lvl = generateLevel({ seed: '123', game: 'bogus', theme: 'bogus', size: 'bogus', monsters: 'bogus', keys: 'maybe' });
  assert.deepEqual(lvl.params, {
    seed: 123,
    game: DEFAULT_PARAMS.game,
    slot: 'auto',
    theme: DEFAULT_PARAMS.theme,
    size: DEFAULT_PARAMS.size,
    monsters: DEFAULT_PARAMS.monsters,
    keys: DEFAULT_PARAMS.keys,
  });
  assert.equal(lvl.seed, 123);
  assert.equal(lvl.game.id, 'doom2');
  assert.equal(lvl.game.name, 'Doom II');
  assert.equal(lvl.game.iwad, 'doom2.wad');
  assert.match(lvl.mapName, /^MAP(0[1-9]|[12][0-9]|3[0-2])$/);
});
