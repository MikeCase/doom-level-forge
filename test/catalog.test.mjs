import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  TEXTURE_CATALOG,
  getTextureCatalog,
  texturesFor,
  flatsFor,
  generateLevel,
  GAMES,
  THEMES,
} from '../src/generator.js';
import { getThemeDef } from '../src/params.js';
import { checkModel } from '../src/validate.js';
import { alignXoff } from '../src/alignment.js';

const STOCK_WADS = {
  doom1: '/home/splaq/Documents/doomlevels/doom.wad',
  doom2: '/home/splaq/Documents/doomlevels/doom2.wad',
};
const GAME_IDS = GAMES.map((g) => g.id);
const THEME_IDS = THEMES.map((t) => t.id);

// Independent minimal stock WAD parser (test-only) to verify the generated catalog.
function readName(buf, off) {
  let s = '';
  for (let i = 0; i < 8; i++) {
    const c = buf[off + i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}
function parseStockWadForTest(file) {
  const buf = fs.readFileSync(file);
  const numLumps = buf.readInt32LE(4);
  const dirOffset = buf.readInt32LE(8);
  const lumps = [];
  for (let i = 0; i < numLumps; i++) {
    const o = dirOffset + i * 16;
    lumps.push({ name: readName(buf, o + 8), offset: buf.readInt32LE(o), size: buf.readInt32LE(o + 4) });
  }
  const textures = [];
  const texturesSeen = new Set();
  for (const lumpName of ['TEXTURE1', 'TEXTURE2']) {
    const lump = lumps.find((l) => l.name === lumpName);
    if (!lump) continue;
    const count = buf.readInt32LE(lump.offset);
    assert.equal(4 + count * 4, buf.readInt32LE(lump.offset + 4), `${file}: first texture offset`);
    for (let i = 0; i < count; i++) {
      const off = buf.readInt32LE(lump.offset + 4 + i * 4);
      const base = lump.offset + off;
      const name = readName(buf, base);
      const w = buf.readUInt16LE(base + 12);
      const h = buf.readUInt16LE(base + 14);
      const patchCount = buf.readInt16LE(base + 20);
      assert.ok(patchCount >= 0);
      assert.ok(off + 22 + patchCount * 10 <= lump.size, `${file}: ${name} patch list`);
      assert.ok(!texturesSeen.has(name), `${file}: duplicate texture ${name}`);
      texturesSeen.add(name);
      textures.push({ name, w, h });
    }
  }
  const flats = [];
  let depth = 0;
  for (const l of lumps) {
    const m = /^F[F0-9]?_(START|END)$/.exec(l.name);
    if (m) {
      if (m[1] === 'START') depth++;
      else if (depth > 0) depth--;
      continue;
    }
    if (depth > 0 && l.size > 0 && !flats.includes(l.name)) flats.push(l.name);
  }
  return { textures, flats };
}

const anyStockPresent = Object.values(STOCK_WADS).some((p) => fs.existsSync(p));

test('catalog completeness against local stock IWADs when present', { skip: !anyStockPresent }, () => {
  for (const key of ['doom1', 'doom2']) {
    const file = STOCK_WADS[key];
    if (!fs.existsSync(file)) continue;
    const raw = parseStockWadForTest(file);
    const entry = TEXTURE_CATALOG[key];
    assert.equal(entry.textures.length, raw.textures.length, `${key}: texture count`);
    assert.equal(entry.flats.length, raw.flats.length, `${key}: flat count`);
    const byName = new Map(entry.textures.map((t) => [t.name, t]));
    for (const t of raw.textures) {
      const got = byName.get(t.name);
      assert.ok(got, `${key}: missing texture ${t.name}`);
      assert.equal(got.w, t.w, `${key}: ${t.name} width`);
      assert.equal(got.h, t.h, `${key}: ${t.name} height`);
    }
    const flatBy = new Map(entry.flats.map((f) => [f.name, f]));
    for (const f of raw.flats) assert.ok(flatBy.has(f), `${key}: missing flat ${f}`);
    for (const f of entry.flats) assert.ok(raw.flats.includes(f.name), `${key}: extra flat ${f.name}`);
  }
});

test('catalog has no duplicate names and every entry is well formed', () => {
  for (const key of ['doom1', 'doom2']) {
    const entry = TEXTURE_CATALOG[key];
    const texNames = new Set();
    for (const t of entry.textures) {
      assert.equal(typeof t.name, 'string');
      assert.ok(t.name.length >= 1 && t.name.length <= 8, `bad texture name ${t.name}`);
      assert.ok(!texNames.has(t.name), `${key}: duplicate texture ${t.name}`);
      texNames.add(t.name);
      assert.ok(Number.isInteger(t.w) && t.w > 0);
      assert.ok(Number.isInteger(t.h) && t.h > 0);
      assert.ok(['wall', 'door', 'door-trim', 'switch', 'sky', 'special'].includes(t.category));
    }
    const flatNames = new Set();
    for (const f of entry.flats) {
      assert.equal(typeof f.name, 'string');
      assert.ok(f.name.length >= 1 && f.name.length <= 8, `bad flat name ${f.name}`);
      assert.ok(!flatNames.has(f.name), `${key}: duplicate flat ${f.name}`);
      flatNames.add(f.name);
      assert.ok(['floor', 'liquid', 'sky'].includes(f.category));
      if (f.category === 'liquid') {
        assert.ok(['nukage', 'slime', 'lava', 'blood', 'water'].includes(f.liquid));
        assert.ok(f.hazardSpecial === 7 || f.hazardSpecial === 5 || f.hazardSpecial === null);
      }
    }
  }
});

test('category sanity: counts, roles, no door/sky/switch/garbage in wall', () => {
  const expectCounts = {
    doom1: {
      tex: { wall: 197, door: 18, 'door-trim': 2, switch: 58, sky: 4, special: 8 },
      flats: { floor: 92, liquid: 14, sky: 1 },
    },
    doom2: {
      tex: { wall: 288, door: 23, 'door-trim': 2, switch: 80, sky: 3, special: 32 },
      flats: { floor: 119, liquid: 30, sky: 1 },
    },
  };
  const countBy = (arr, key) => arr.reduce((m, x) => ((m[x[key]] = (m[x[key]] || 0) + 1), m), {});
  for (const key of ['doom1', 'doom2']) {
    const entry = TEXTURE_CATALOG[key];
    assert.equal(entry.textures.length, key === 'doom1' ? 287 : 428);
    assert.equal(entry.flats.length, key === 'doom1' ? 107 : 150);
    assert.deepEqual(countBy(entry.textures, 'category'), expectCounts[key].tex, `${key}: texture counts`);
    assert.deepEqual(countBy(entry.flats, 'category'), expectCounts[key].flats, `${key}: flat counts`);
    // Role prefixes/categories agree; walls contain no door/switch/sky/garbage.
    for (const t of entry.textures) {
      if (t.category === 'wall') {
        assert.ok(!/^(BIGDOOR|DOOR|SPCDOOR|ZDOOR|ZELDOOR|EXITDOOR|SW1|SW2|SKY)/.test(t.name), `${key}: wall has ${t.name}`);
        assert.ok(!/^(AASHITTY|AASTINKY|ZZWOLF|ZZZFACE|SK_LEFT|SK_RIGHT|SP_DUDE|SP_FACE)/.test(t.name), `${key}: wall has ${t.name}`);
      } else if (t.category === 'door') {
        assert.ok(/^(BIGDOOR[1-7]|DOOR1|DOOR3|DOORBLU2?|DOORRED2?|DOORYEL2?|EXITDOOR|SPCDOOR[1-4]|ZDOORB1|ZDOORF1|ZELDOOR|DOORHI|ICKDOOR1)$/.test(t.name), `${key}: bad door ${t.name}`);
      } else if (t.category === 'door-trim') {
        assert.ok(t.name === 'DOORTRAK' || t.name === 'DOORSTOP');
      } else if (t.category === 'switch') {
        assert.match(t.name, /^SW[12]/);
      } else if (t.category === 'sky') {
        assert.match(t.name, /^SKY\d$/);
      } else if (t.category === 'special') {
        assert.match(t.name, /^(AASHITTY|AASTINKY|ZZWOLF|ZZZFACE|SK_LEFT|SK_RIGHT|SP_DUDE|SP_FACE)/);
      }
    }
    // Doom 1 skies include SKY4; Doom II has SKY1-3.
    assert.deepEqual(texturesFor(key, 'sky').sort(), key === 'doom1' ? ['SKY1', 'SKY2', 'SKY3', 'SKY4'] : ['SKY1', 'SKY2', 'SKY3']);
  }

  // Liquid flat tags + hazard specials.
  const liquidBy = (key, liquid) => TEXTURE_CATALOG[key].flats.filter((f) => f.liquid === liquid);
  for (const key of ['doom1', 'doom2']) {
    for (const liquid of ['nukage', 'lava', 'blood', 'water']) {
      const group = liquidBy(key, liquid);
      assert.ok(group.length > 0, `${key}: no ${liquid} flats`);
    }
    for (const f of liquidBy(key, 'nukage')) {
      assert.equal(f.category, 'liquid');
      assert.equal(f.hazardSpecial, 7);
    }
    for (const f of liquidBy(key, 'lava')) {
      assert.equal(f.category, 'liquid');
      assert.equal(f.hazardSpecial, 5);
    }
    for (const f of [...liquidBy(key, 'blood'), ...liquidBy(key, 'water')]) {
      assert.equal(f.category, 'liquid');
      assert.equal(f.hazardSpecial, null);
    }
    if (key === 'doom2') {
      assert.equal(liquidBy(key, 'slime').length, 16);
      for (const f of liquidBy(key, 'slime')) assert.equal(f.hazardSpecial, 7);
    } else {
      assert.equal(liquidBy(key, 'slime').length, 0);
    }
    assert.equal(liquidBy(key, 'nukage').length, 3);
    assert.equal(liquidBy(key, 'lava').length, 4);
    assert.equal(liquidBy(key, 'blood').length, 3);
    assert.equal(liquidBy(key, 'water').length, 4);
    assert.deepEqual(flatsFor(key, 'sky'), ['F_SKY1']);
    assert.equal(getTextureCatalog(key).flats.find((f) => f.name === 'F_SKY1').category, 'sky');
    // F_RSKY* are in the stock flat range; per contract only F_SKY1 is sky.
    if (key === 'doom2') {
      for (const n of ['F_RSKY1', 'F_RSKY2', 'F_RSKY3']) {
        assert.equal(getTextureCatalog(key).flats.find((f) => f.name === n).category, 'floor');
      }
    }
  }
});

test('Doom II-only additions are non-empty and classified correctly', () => {
  const d1 = TEXTURE_CATALOG.doom1;
  const d2 = TEXTURE_CATALOG.doom2;
  const names1 = new Set(d1.textures.map((t) => t.name));
  const names2 = new Set(d2.textures.map((t) => t.name));
  const texAdds = d2.textures.filter((t) => !names1.has(t.name));
  const flats1 = new Set(d1.flats.map((f) => f.name));
  const flatAdds = d2.flats.filter((f) => !flats1.has(f.name));
  assert.equal(texAdds.length, 196);
  assert.equal(flatAdds.length, 43);
  assert.deepEqual(d1.textures.filter((t) => !names2.has(t.name)).map((t) => t.name).includes('SKY4'), true);
  const texCat = new Map(d2.textures.map((t) => [t.name, t.category]));
  for (const [name, category] of [
    ['PIPEWAL1', 'wall'],
    ['BRICK1', 'wall'],
    ['METAL2', 'wall'],
    ['SPCDOOR1', 'door'],
    ['ZDOORB1', 'door'],
    ['ZELDOOR', 'door'],
    ['SW1BRIK', 'switch'],
    ['SK_LEFT', 'special'],
    ['SK_RIGHT', 'special'],
    ['AASHITTY', 'special'],
    ['SP_DUDE7', 'special'],
    ['ZZWOLF13', 'special'],
  ]) {
    assert.equal(texCat.get(name), category, `${name} category`);
  }
  const flatCat = new Map(d2.flats.map((f) => [f.name, f]));
  for (const name of ['SLIME01', 'SLIME16', 'RROCK05', 'F_RSKY1', 'GRASS1']) {
    assert.ok(flatCat.has(name), `doom2-only flat ${name}`);
  }
  assert.equal(flatCat.get('SLIME01').liquid, 'slime');
  assert.equal(flatCat.get('SLIME01').hazardSpecial, 7);
  assert.equal(flatCat.get('RROCK05').category, 'floor');
  // Doom 1-only textures include SKY4, door faces and the alpha placeholder.
  for (const name of ['SKY4', 'DOORHI', 'ICKDOOR1', 'AASTINKY']) {
    assert.ok(names1.has(name) && !names2.has(name), `${name} should be doom1-only`);
  }
});

test('catalog helper functions work for both game ids', () => {
  assert.equal(getTextureCatalog('doom1'), TEXTURE_CATALOG.doom1);
  assert.equal(getTextureCatalog('doom2'), TEXTURE_CATALOG.doom2);
  // Dropped 'ultimate' id is unmapped like any unknown id -> doom2 fallback.
  assert.equal(getTextureCatalog('ultimate'), TEXTURE_CATALOG.doom2);
  assert.equal(getTextureCatalog('unknown'), TEXTURE_CATALOG.doom2);
  for (const game of ['doom1', 'doom2']) {
    const entry = getTextureCatalog(game);
    assert.ok(texturesFor(game).length === entry.textures.length);
    assert.ok(flatsFor(game).length === entry.flats.length);
    assert.ok(texturesFor(game, 'wall').length > 0);
    assert.ok(texturesFor(game, 'door').includes('BIGDOOR1'));
    assert.ok(texturesFor(game, 'door-trim').includes('DOORTRAK'));
    assert.ok(texturesFor(game, 'switch').includes('SW1EXIT'));
    assert.ok(texturesFor(game, 'sky').includes('SKY1'));
    assert.ok(texturesFor(game, 'special').length > 0);
    assert.ok(flatsFor(game, 'floor').length > 0);
    assert.ok(flatsFor(game, 'liquid').includes('NUKAGE3'));
    assert.ok(flatsFor(game, 'sky').includes('F_SKY1'));
    assert.deepEqual(texturesFor(game, 'nonexistent'), []);
    assert.deepEqual(flatsFor(game, 'nonexistent'), []);
  }
});

test('every theme look name per game is a catalog member with a compatible role', () => {
  const issues = [];
  const require = (game, where, name, kind, pred) => {
    const entry = getTextureCatalog(game);
    if (kind === 'texture') {
      const t = entry.textures.find((x) => x.name === name);
      if (!t) issues.push(`${game}/${where}: texture ${name} missing from catalog`);
      else if (pred && !pred(t)) issues.push(`${game}/${where}: texture ${name} has incompatible category ${t.category}`);
    } else {
      const f = entry.flats.find((x) => x.name === name);
      if (!f) issues.push(`${game}/${where}: flat ${name} missing from catalog`);
      else if (pred && !pred(f)) issues.push(`${game}/${where}: flat ${name} has incompatible role ${JSON.stringify(f)}`);
    }
  };
  for (const game of GAME_IDS) {
    for (const theme of THEME_IDS) {
      const def = getThemeDef(theme, game);
      const looks = [['corridor', def.corridor], ...def.rooms.map((l) => [l.id, l])];
      for (const [id, look] of looks) {
        require(game, `${theme}/${id} wall`, look.wall, 'texture', (t) => t.category === 'wall');
        require(game, `${theme}/${id} trim`, look.trim, 'texture', (t) => t.category === 'wall');
        require(game, `${theme}/${id} floor`, look.floor, 'flat', (f) => f.hazardSpecial === null || f.hazardSpecial === undefined);
        require(game, `${theme}/${id} ceiling`, look.ceiling, 'flat', null);
        if (look.pool) {
          require(game, `${theme}/${id} pool`, look.pool.flat, 'flat', (f) =>
            f.category === 'liquid' && f.hazardSpecial === look.pool.special && [5, 7].includes(look.pool.special)
          );
        }
      }
      require(game, `${theme} doorFace`, def.doorFace, 'texture', (t) => t.category === 'door');
      require(game, `${theme} exitTex`, def.exitTex, 'texture', (t) => t.category === 'switch');
    }
    require(game, 'fixed DOORTRAK', 'DOORTRAK', 'texture', (t) => t.category === 'door-trim');
    for (const lock of ['DOORBLU', 'DOORYEL', 'DOORRED']) {
      require(game, `fixed lock ${lock}`, lock, 'texture', (t) => t.category === 'door');
    }
    require(game, 'fixed sky', 'F_SKY1', 'flat', (f) => f.category === 'sky');
  }
  assert.deepEqual(issues, [], issues.join('\n'));
});

test('generated levels emit only catalog textures/flats with valid roles and hazard specials', () => {
  for (const game of GAME_IDS) {
    const entry = getTextureCatalog(game);
    const tex = new Map(entry.textures.map((t) => [t.name, t]));
    const flat = new Map(entry.flats.map((f) => [f.name, f]));
    for (const theme of THEME_IDS) {
      for (const size of ['small', 'large']) {
        for (const keys of [false, true]) {
          for (const seed of [7, 4242]) {
            const m = generateLevel({ seed, game, theme, size, monsters: 'medium', keys });
            assert.deepEqual(checkModel(m), [], `${game}/${theme}/${size}/${seed}/${keys}`);
            for (const sd of m.sidedefs) {
              for (const n of [sd.upper, sd.lower, sd.middle]) {
                if (n === '-') continue;
                assert.ok(tex.has(n), `${game}: emitted texture ${n} not in catalog`);
              }
            }
            for (const s of m.sectors) {
              assert.ok(flat.has(s.floorFlat), `${game}: floor flat ${s.floorFlat} not in catalog`);
              assert.ok(flat.has(s.ceilingFlat), `${game}: ceiling flat ${s.ceilingFlat} not in catalog`);
              if (s.kind === 'pool') {
                const f = flat.get(s.floorFlat);
                assert.equal(f.category, 'liquid');
                assert.equal(f.hazardSpecial, s.special);
                assert.ok([5, 7].includes(s.special));
              }
            }
          }
        }
      }
    }
  }
});

test('runtime catalog validation rejects unknown names, wrong roles and bad hazard liquids', () => {
  const clone = (m) => JSON.parse(JSON.stringify(m));
  const findWall = (m) => m.linedefs.findIndex((ld) => ld.back === -1 && ld.kind === 'wall');
  const base = generateLevel({ seed: 777, game: 'doom2', theme: 'tech', size: 'small', monsters: 'off', keys: true });

  // Wrong role: special/garbage texture used as a wall.
  {
    const m = clone(base);
    const li = findWall(m);
    const sd = m.sidedefs[m.linedefs[li].front];
    sd.middle = 'AASHITTY';
    const errs = checkModel(m);
    assert.ok(errs.some((e) => /AASHITTY is special, expected wall/.test(e)), errs.join('; '));
  }
  // Unknown texture name.
  {
    const m = clone(base);
    const li = findWall(m);
    m.sidedefs[m.linedefs[li].front].middle = 'ZZNOPE';
    const errs = checkModel(m);
    assert.ok(errs.some((e) => /ZZNOPE missing from doom2 catalog/.test(e)), errs.join('; '));
  }
  // Door face must be a door-category texture.
  {
    const m = clone(base);
    const ld = m.linedefs.find((x) => x.kind === 'door');
    m.sidedefs[ld.front].upper = 'STARTAN2';
    const errs = checkModel(m);
    assert.ok(errs.some((e) => /STARTAN2 is wall, expected door/.test(e)), errs.join('; '));
  }
  // Missing floor/ceiling flats.
  {
    const m = clone(base);
    const sid = m.sectors.findIndex((s) => s.kind === 'room');
    m.sectors[sid].floorFlat = 'ZZFLATX';
    m.sectors[sid].ceilingFlat = 'ZZCEILX';
    const errs = checkModel(m);
    assert.ok(errs.some((e) => /floor flat ZZFLATX missing from doom2 catalog/.test(e)), errs.join('; '));
    assert.ok(errs.some((e) => /ceiling flat ZZCEILX missing from doom2 catalog/.test(e)), errs.join('; '));
  }
  // Damaging liquid on a non-pool sector.
  {
    const m = clone(base);
    const sid = m.sectors.findIndex((s) => s.kind === 'room');
    m.sectors[sid].floorFlat = 'NUKAGE3';
    const errs = checkModel(m);
    assert.ok(errs.some((e) => /non-pool sector .* has liquid floor NUKAGE3/.test(e)), errs.join('; '));
  }
  // Pool hazard mismatch: lava flat with nukage special; blood/water never hazards.
  {
    const toxic = generateLevel({ seed: 7, game: 'doom2', theme: 'toxic', size: 'small', monsters: 'off', keys: false });
    const m = clone(toxic);
    const pool = m.sectors.find((s) => s.kind === 'pool');
    assert.ok(pool, 'expected a toxic pool');
    pool.floorFlat = 'LAVA1';
    let errs = checkModel(m);
    assert.ok(errs.some((e) => /needs catalog hazardSpecial 5, got special 7/.test(e)), errs.join('; '));
    pool.floorFlat = 'BLOOD1';
    errs = checkModel(m);
    assert.ok(errs.some((e) => /is not a catalog hazard liquid/.test(e)), errs.join('; '));
  }
});

test('xoff alignment derives from catalog texture widths (door outcomes preserved)', () => {
  // Pure alignment helper rules.
  assert.equal(alignXoff(0, 128), 0);
  assert.equal(alignXoff(64, 128), 64);
  assert.equal(alignXoff(-64, 128), 64);
  assert.equal(alignXoff(-128, 128), 0);
  assert.equal(alignXoff(0, 64), 0);
  assert.equal(alignXoff(64, 64), 0);
  assert.equal(alignXoff(64, 256), 192);
  assert.equal(alignXoff(192, 256), 64);
  assert.equal(alignXoff(-64, 256), 64);
  assert.equal(alignXoff(0, 8), 0);
  assert.equal(alignXoff(0, 72), 0);
  assert.equal(alignXoff(0, 32), 0);

  let saw128Door = 0;
  let saw128DoorOffset64 = 0;
  let saw64Wall = 0;
  let saw256Trim = 0;
  let saw256TrimNonZero = 0;
  for (const game of GAME_IDS) {
    const entry = getTextureCatalog(game);
    const byName = new Map(entry.textures.map((t) => [t.name, t]));
    for (const theme of ['tech', 'marble', 'hell']) {
      for (const seed of [7, 881]) {
        const m = generateLevel({ seed, game, theme, size: 'medium', monsters: 'off', keys: true });
        for (const ld of m.linedefs) {
          const a = m.vertices[ld.v1];
          const b = m.vertices[ld.v2];
          const axisH = a.y === b.y;
          const v1Coord = axisH ? a.x : a.y;
          const v2Coord = axisH ? b.x : b.y;
          const sides = [[m.sidedefs[ld.front], v1Coord, false]];
          if (ld.back !== -1) sides.push([m.sidedefs[ld.back], v2Coord, true]);
          for (const [sd, coord, isBack] of sides) {
            const primary = [sd.middle, sd.upper, sd.lower].find((n) => n && n !== '-');
            if (!primary) {
              assert.equal(sd.xoff, 0, 'no-texture side must have xoff 0');
              continue;
            }
            const tex = byName.get(primary);
            assert.ok(tex, `missing catalog texture ${primary}`);
            const expected = alignXoff(coord, tex.w);
            assert.equal(sd.xoff, expected, `${game}/${theme}/${seed}: ${primary} width ${tex.w} xoff`);
            if (tex.w === 64) saw64Wall++;
            if (tex.w === 256) {
              saw256Trim++;
              if (sd.xoff !== 0) saw256TrimNonZero++;
            }
            if (!isBack && (ld.kind === 'door' || ld.kind === 'locked' || ld.kind === 'secret-door') && tex.w === 128) {
              saw128Door++;
              const prevOutcome = ((coord % 128) + 128) % 128 === 64 ? 64 : 0;
              assert.equal(sd.xoff, prevOutcome, '128-wide door face preserves previous 0/64 outcome');
              if (sd.xoff === 64) saw128DoorOffset64++;
            }
            if (!isBack && (ld.kind === 'door' || ld.kind === 'locked') && (tex.w === 8 || tex.w === 16)) {
              assert.equal(sd.xoff, 0, 'narrow lock face aligns on 64-grid (xoff 0)');
            }
          }
        }
      }
    }
  }
  assert.ok(saw128Door > 0, 'expected 128-wide door faces in samples');
  assert.ok(saw128DoorOffset64 > 0, 'expected some 128-wide door faces at offset 64');
  assert.ok(saw64Wall > 0, 'expected 64-wide wall textures');
  assert.ok(saw256Trim > 0, 'expected 256-wide trim textures (marble GSTONE)');
  assert.ok(saw256TrimNonZero > 0, 'expected non-zero width-256 alignment offsets');
});
