import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, compileWad, GAMES, DEFAULT_PARAMS } from '../src/generator.js';
import { pickMapName, isValidMapName, getGameDef } from '../src/params.js';

const ALL_SLOTS = {
  doom2: Array.from({ length: 32 }, (_, i) => `MAP${String(i + 1).padStart(2, '0')}`),
  doom1: (() => {
    const out = [];
    for (let e = 1; e <= 4; e++) for (let m = 1; m <= 9; m++) out.push(`E${e}M${m}`);
    return out;
  })(),
};

test('map slot names are valid and cover every slot for each game', () => {
  for (const game of Object.keys(ALL_SLOTS)) {
    const valid = new Set(ALL_SLOTS[game]);
    const seen = new Set();
    for (let seed = 0; seed < 600; seed++) {
      const name = pickMapName(seed, game);
      assert.ok(isValidMapName(name, game), `invalid ${name} for ${game}`);
      assert.ok(valid.has(name));
      seen.add(name);
      // deterministic
      assert.equal(pickMapName(seed, game), name);
    }
    assert.equal(seen.size, valid.size, `${game}: slots hit ${seen.size}/${valid.size}`);
  }
  // doom1 includes E4 slots; doom2 never emits E slots.
  let sawE4 = false;
  for (let seed = 0; seed < 600; seed++) {
    const d1 = pickMapName(seed, 'doom1');
    if (d1.startsWith('E4')) sawE4 = true;
    assert.ok(isValidMapName(d1, 'doom1'));
    assert.ok(!pickMapName(seed, 'doom2').startsWith('E'));
    assert.ok(isValidMapName(pickMapName(seed, 'doom2'), 'doom2'));
  }
  assert.ok(sawE4, 'doom1 should reach E4 slots');
});

test('LevelModel carries game info and a mapName valid for its game', () => {
  for (const game of ['doom2', 'doom1']) {
    const def = getGameDef(game);
    for (const seed of [0, 1, 42, 1234, 99999, 4294967295]) {
      for (const theme of ['tech', 'hell']) {
        const m = generateLevel({ seed, game, theme, size: 'small', monsters: 'off', keys: false });
        assert.equal(m.params.game, game);
        assert.deepEqual(m.game, { id: def.id, name: def.name, iwad: def.iwad });
        assert.equal(m.mapName, pickMapName(seed, game));
        assert.ok(ALL_SLOTS[game].includes(m.mapName), `bad mapName ${m.mapName} for ${game}`);
        assert.equal(m.seed, seed);
      }
    }
  }
});

test('game participates in seed derivation; same seed differs per game', () => {
  let differences = 0;
  for (const seed of [1, 1234, 55555, 987654321]) {
    const levels = ['doom2', 'doom1'].map((game) =>
      generateLevel({ seed, game, theme: 'tech', size: 'small', monsters: 'medium', keys: true })
    );
    const grids = new Set(levels.map((m) => m.grid.cells.join(',')));
    differences += grids.size > 1 ? 1 : 0;
    const thingSigs = new Set(levels.map((m) => m.things.map((t) => `${t.x},${t.y},${t.type}`).join(';')));
    // Game changes the derived RNG stream, so layouts/things should differ.
    assert.ok(thingSigs.size > 1, `seed ${seed}: all games produced identical things`);
  }
  assert.equal(differences, 4);
});

test('determinism per game: model deep-equal and WAD bytes identical', async () => {
  for (const game of ['doom1', 'doom2']) {
    const p = { seed: 24680, game, theme: 'marble', size: 'small', monsters: 'low', keys: true };
    const a = generateLevel(p);
    const b = generateLevel(p);
    assert.deepEqual(a, b);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    const wa = await compileWad(p);
    const wb = await compileWad(p);
    assert.equal(Buffer.compare(Buffer.from(wa.wad), Buffer.from(wb.wad)), 0, `${game} WAD not deterministic`);
    assert.deepEqual(wa.level, a);
  }
});

test('compileWad filename shape and map marker per game', async () => {
  const samples = [
    { game: 'doom2', seed: 123456 },
    { game: 'doom1', seed: 123456 },
  ];
  for (const s of samples) {
    const res = await compileWad({ seed: s.seed, game: s.game, theme: 'tech', size: 'small', monsters: 'off', keys: false });
    const expected = `${s.game}-${res.level.mapName.toLowerCase()}-${s.seed}.wad`;
    assert.equal(res.filename, expected);
    assert.match(res.filename, /^(doom2-map\d\d|doom1-e[1-4]m[1-9])-\d+\.wad$/);
    assert.equal(res.wad[0], 0x50); // P
    assert.equal(res.wad[1], 0x57); // W
    assert.ok(res.level.mapName === pickMapName(s.seed, s.game));
    const { parseWad, validateCompiledWad } = await import('../src/wad.js');
    const wad = parseWad(res.wad);
    assert.equal(wad.lumps[0].name, 'GAMECONF');
    assert.equal(wad.lumps[1].name, res.level.mapName);
    assert.equal(wad.lumps[1].size, 0);
    assert.deepEqual(validateCompiledWad(res.wad, res.level).errors, []);
  }
});

test('ZDBSP compiles varied MAP## slots and E#M# slots including episode 4', async () => {
  // Find seeds that hit a spread of slots for each game.
  const want = {
    doom2: ['MAP01', 'MAP07', 'MAP15', 'MAP31', 'MAP32'],
    doom1: ['E1M1', 'E2M4', 'E3M9', 'E4M1', 'E4M2', 'E4M9'],
  };
  let compiled = 0;
  for (const game of ['doom2', 'doom1']) {
    const targets = want[game];
    const seedsFor = new Map();
    for (let seed = 0; seed < 5000 && seedsFor.size < targets.length; seed++) {
      const name = pickMapName(seed, game);
      if (targets.includes(name) && !seedsFor.has(name)) seedsFor.set(name, seed);
    }
    assert.equal(seedsFor.size, targets.length, `${game} did not cover ${targets.join(',')}`);
    for (const [slot, seed] of seedsFor) {
      const res = await compileWad({ seed, game, theme: 'toxic', size: 'small', monsters: 'low', keys: true });
      assert.equal(res.level.mapName, slot);
      assert.equal(res.filename, `${game}-${slot.toLowerCase()}-${seed}.wad`);
      const { parseWad, validateCompiledWad } = await import('../src/wad.js');
      const wad = parseWad(res.wad);
      assert.equal(wad.lumps.length, 12, `${game} ${slot}: 12 directory entries`);
      assert.equal(wad.lumps[0].name, 'GAMECONF', `${game} ${slot}: GAMECONF first`);
      assert.equal(wad.lumps[1].name, slot, `${game} ${slot} marker`);
      assert.deepEqual(
        wad.lumps.slice(2).map((l) => l.name),
        ['THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SEGS', 'SSECTORS', 'NODES', 'SECTORS', 'REJECT', 'BLOCKMAP']
      );
      const check = validateCompiledWad(res.wad, res.level);
      assert.deepEqual(check.errors, [], `${game} ${slot}: ${check.errors.join('; ')}`);
      assert.equal(check.gameConf.data.iwad, game === 'doom1' ? 'doom.wad' : 'doom2.wad', `${game} ${slot}: gameconf iwad`);
      assert.equal(check.gameConf.data.mode, game === 'doom1' ? 'retail' : 'commercial', `${game} ${slot}: gameconf mode`);
      assert.equal(check.gameConf.data.executable, 'limitremoving');
      assert.ok(check.counts.SEGS > 0 && check.counts.NODES > 0);
      compiled++;
    }
  }
  assert.ok(compiled >= 11);
});

test('invalid game clamps to doom2 default (including dropped ultimate)', () => {
  for (const game of ['nope', 'ultimate']) {
    const m = generateLevel({ seed: 1, game });
    assert.equal(m.params.game, DEFAULT_PARAMS.game);
    assert.equal(m.params.game, 'doom2');
    assert.equal(m.game.id, 'doom2');
    assert.ok(m.mapName.startsWith('MAP'));
  }
});
