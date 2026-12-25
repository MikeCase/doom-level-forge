import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateLevel,
  compileWad,
  normalizeParams,
  SLOTS,
  GAMES,
  DEFAULT_PARAMS,
} from '../src/generator.js';
import { SLOTS as PARAM_SLOTS, pickMapName } from '../src/params.js';
import { parseWad, validateCompiledWad } from '../src/wad.js';

const GAME_IDS = GAMES.map((g) => g.id);

test('SLOTS lists valid map slots in canonical order for every game', () => {
  assert.deepEqual(SLOTS, PARAM_SLOTS);
  assert.deepEqual(Object.keys(SLOTS), ['doom1', 'doom2']);
  assert.deepEqual(Object.keys(SLOTS), GAME_IDS);
  const expectedDoom1 = [];
  for (let e = 1; e <= 4; e++) for (let m = 1; m <= 9; m++) expectedDoom1.push(`E${e}M${m}`);
  assert.deepEqual(SLOTS.doom1, expectedDoom1);
  assert.equal(SLOTS.doom1.length, 36);
  assert.equal(SLOTS.doom1[0], 'E1M1');
  assert.equal(SLOTS.doom1[27], 'E4M1');
  assert.equal(SLOTS.doom1[35], 'E4M9');
  assert.deepEqual(
    SLOTS.doom2,
    Array.from({ length: 32 }, (_, i) => `MAP${String(i + 1).padStart(2, '0')}`)
  );
  assert.equal(DEFAULT_PARAMS.slot, 'auto');
});

test('normalizeParams slot: case-insensitive, valid per game, else auto', () => {
  const n = (game, slot) => normalizeParams({ game, slot }).slot;
  // valid slots for the game
  assert.equal(n('doom2', 'MAP07'), 'MAP07');
  assert.equal(n('doom2', 'map32'), 'MAP32');
  assert.equal(n('doom2', '  map01  '), 'MAP01');
  assert.equal(n('doom1', 'e2m4'), 'E2M4');
  assert.equal(n('doom1', ' E3M9 '), 'E3M9');
  assert.equal(n('doom1', 'e4m9'), 'E4M9');
  assert.equal(n('doom1', 'E4M1'), 'E4M1');
  // auto / empty / missing
  for (const v of ['auto', 'AUTO', ' Auto ', '', '   ', undefined, null, 42]) {
    assert.equal(n('doom2', v), 'auto', `slot ${JSON.stringify(v)}`);
  }
  assert.equal(normalizeParams({}).slot, 'auto');
  // mismatched / invalid slots fall back to auto
  assert.equal(n('doom2', 'E1M1'), 'auto');
  assert.equal(n('doom2', 'MAP33'), 'auto');
  assert.equal(n('doom2', 'MAP00'), 'auto');
  assert.equal(n('doom1', 'E5M1'), 'auto');
  assert.equal(n('doom1', 'E4M10'), 'auto');
  assert.equal(n('doom1', 'MAP01'), 'auto');
  assert.equal(n('doom1', 'E1M10'), 'auto');
  assert.equal(n('doom2', 'bogus'), 'auto');
  // slot validity is evaluated against the normalized game
  assert.equal(normalizeParams({ game: 'nope', slot: 'E2M4' }).game, 'doom2');
  assert.equal(normalizeParams({ game: 'nope', slot: 'E2M4' }).slot, 'auto');
  // 'ultimate' normalizes to doom2, so its old E4 slots are invalid -> auto.
  const dropped = normalizeParams({ game: 'ultimate', slot: 'E4M4' });
  assert.equal(dropped.game, DEFAULT_PARAMS.game);
  assert.equal(dropped.slot, 'auto');
  assert.equal(normalizeParams({ slot: 'MAP05' }).slot, 'MAP05');
});

test('explicit slot is honored per game (extremes + mid slots)', () => {
  const choices = {
    doom1: ['E1M1', 'E2M4', 'E3M9', 'E4M1', 'E4M9'],
    doom2: ['MAP01', 'MAP07', 'MAP32'],
  };
  for (const game of GAME_IDS) {
    for (const slot of choices[game]) {
      const p = { seed: 1234, game, slot, theme: 'tech', size: 'small', monsters: 'low', keys: false };
      const m = generateLevel(p);
      assert.equal(m.mapName, slot);
      assert.equal(m.params.slot, slot, `${game}/${slot}: params.slot`);
      assert.ok(SLOTS[game].includes(m.mapName));
      // case-insensitive input normalizes to canonical slot
      const lower = generateLevel({ ...p, slot: slot.toLowerCase() });
      assert.equal(lower.mapName, slot);
      assert.equal(lower.params.slot, slot);
    }
    // invalid or wrong-game slot falls back to auto
    for (const bad of ['E1M1', 'MAP01', 'MAP99', 'E4M9', 'nonsense', '']) {
      if (SLOTS[game].includes(bad.toUpperCase())) continue;
      const m = generateLevel({ seed: 1234, game, slot: bad, theme: 'tech', size: 'small' });
      assert.equal(m.params.slot, 'auto');
      assert.equal(m.mapName, pickMapName(1234, game));
    }
  }
});

test('slot never affects layout/things RNG: only mapName + params.slot differ', () => {
  const base = { seed: 98765, game: 'doom2', theme: 'hell', size: 'medium', monsters: 'high', keys: true };
  const auto = generateLevel({ ...base, slot: 'auto' });
  assert.equal(auto.mapName, pickMapName(base.seed, base.game));
  for (const slot of ['MAP01', 'MAP07', 'MAP32']) {
    const m = generateLevel({ ...base, slot });
    assert.equal(m.mapName, slot);
    assert.equal(m.params.slot, slot);
    const strip = (lvl) => ({
      grid: lvl.grid,
      bounds: lvl.bounds,
      vertices: lvl.vertices,
      linedefs: lvl.linedefs,
      sidedefs: lvl.sidedefs,
      sectors: lvl.sectors,
      things: lvl.things,
      rooms: lvl.rooms,
      progression: lvl.progression,
      stats: lvl.stats,
      theme: lvl.theme,
      game: lvl.game,
      seed: lvl.seed,
    });
    assert.deepEqual(strip(m), strip(auto), `layout differs for slot ${slot}`);
    const { slot: _a, ...pa } = auto.params;
    const { slot: _b, ...pb } = m.params;
    assert.deepEqual(pa, pb);
  }
  // Same check across games with explicit slots.
  for (const [game, slot] of [['doom1', 'E3M9'], ['doom1', 'E4M9']]) {
    const b = { seed: 4321, game, theme: 'toxic', size: 'small', monsters: 'medium', keys: true };
    const a1 = generateLevel({ ...b, slot: 'auto' });
    const a2 = generateLevel({ ...b, slot });
    assert.equal(a1.mapName, pickMapName(b.seed, game));
    assert.equal(a2.mapName, slot);
    assert.deepEqual(a1.grid, a2.grid);
    assert.deepEqual(a1.linedefs, a2.linedefs);
    assert.deepEqual(a1.things, a2.things);
    assert.deepEqual(a1.sectors, a2.sectors);
  }
});

test('auto mapName is still deterministic and unchanged by default slot', () => {
  for (const game of GAME_IDS) {
    for (const seed of [0, 1, 42, 1234, 4294967295]) {
      assert.equal(pickMapName(seed, game), pickMapName(seed, game));
      const a = generateLevel({ seed, game, slot: 'auto', theme: 'tech', size: 'small' });
      const b = generateLevel({ seed, game, theme: 'tech', size: 'small' });
      const c = generateLevel({ seed, game, slot: '', theme: 'tech', size: 'small' });
      assert.equal(a.mapName, pickMapName(seed, game));
      assert.equal(b.mapName, a.mapName);
      assert.equal(c.mapName, a.mapName);
    }
  }
});

test('compileWad with explicit slots: filename, map marker, lumps and unchanged geometry', async () => {
  const cases = [
    ['doom1', 'E1M1'],
    ['doom1', 'E3M9'],
    ['doom2', 'MAP01'],
    ['doom2', 'MAP32'],
    ['doom1', 'E4M1'],
    ['doom1', 'E4M9'],
  ];
  for (const [game, slot] of cases) {
    const p = { seed: 24680, game, slot, theme: 'marble', size: 'small', monsters: 'low', keys: true };
    const res = await compileWad(p);
    assert.equal(res.level.mapName, slot);
    assert.equal(res.level.params.slot, slot);
    assert.equal(res.filename, `${game}-${slot.toLowerCase()}-24680.wad`);
    const wad = parseWad(res.wad);
    assert.equal(wad.kind, 'PWAD');
    assert.equal(wad.lumps.length, 12, `${game}/${slot}: 12 directory entries`);
    assert.equal(wad.lumps[0].name, 'GAMECONF', `${game}/${slot}: GAMECONF first`);
    assert.equal(wad.lumps[1].name, slot, `${game}/${slot}: WAD map marker`);
    assert.equal(wad.lumps[1].size, 0);
    assert.deepEqual(
      wad.lumps.slice(2).map((l) => l.name),
      ['THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SEGS', 'SSECTORS', 'NODES', 'SECTORS', 'REJECT', 'BLOCKMAP']
    );
    const check = validateCompiledWad(res.wad, res.level);
    assert.deepEqual(check.errors, [], `${game}/${slot}: ${check.errors.join('; ')}`);
    // GAMECONF picks doom.wad/retail for doom1 (including E4 slots), doom2.wad/commercial for doom2.
    assert.equal(check.gameConf.data.iwad, game === 'doom1' ? 'doom.wad' : 'doom2.wad');
    assert.equal(check.gameConf.data.mode, game === 'doom1' ? 'retail' : 'commercial');
    assert.equal(check.gameConf.data.executable, 'limitremoving');
    assert.ok(check.gameConf.data.title.includes(slot), `${game}/${slot}: title names slot`);
    assert.ok(check.counts.SEGS > 0 && check.counts.NODES > 0);
    assert.equal(res.warnings.length, 0);
    // Deterministic.
    const again = await compileWad(p);
    assert.equal(Buffer.compare(Buffer.from(res.wad), Buffer.from(again.wad)), 0);
  }
  // Geometry is identical across slots: compiled lumps match the auto-slot
  // compile apart from the map marker / filename.
  const base = { seed: 13579, game: 'doom1', theme: 'brick', size: 'small', monsters: 'medium', keys: true };
  const auto = await compileWad({ ...base, slot: 'auto' });
  const explicit = await compileWad({ ...base, slot: 'E4M9' });
  assert.match(explicit.filename, /^doom1-e4m9-13579\.wad$/);
  const getLumpBytes = (wadBytes, name) => {
    const w = parseWad(wadBytes);
    const l = w.lumps.find((x) => x.name === name);
    return wadBytes.subarray(l.offset, l.offset + l.size);
  };
  for (const name of ['THINGS', 'LINEDEFS', 'SIDEDEFS', 'SECTORS']) {
    const a = getLumpBytes(auto.wad, name);
    const b = getLumpBytes(explicit.wad, name);
    assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0, `${name} changed with slot`);
  }
  assert.deepEqual(auto.level.grid, explicit.level.grid);
  assert.deepEqual(auto.level.vertices, explicit.level.vertices);
  assert.deepEqual(auto.level.things, explicit.level.things);
  assert.notEqual(auto.level.mapName, explicit.level.mapName);
});
