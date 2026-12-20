import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../src/generator.js';
import { IWAD_FILES, iwadMapThingIds } from './helpers.mjs';

const THEMES = ['tech', 'toxic', 'brick', 'marble', 'hell'];
const SIZES = ['small', 'medium', 'large'];

const VALID_KINDS = ['player', 'monster', 'item', 'key', 'weapon', 'ammo', 'health', 'armor', 'decor'];
const MONSTER_IDS = new Set([3004, 9, 65, 3001, 3002, 58, 3006, 3005, 3003, 69, 66, 67, 68, 64, 71]);
const CLASSIC_MONSTER_IDS = new Set([3004, 9, 3001, 3002, 58, 3005, 3006, 3003]);
const DOOM2_ONLY_THING_IDS = new Set([64, 65, 66, 67, 68, 69, 71, 82, 83]);
const CLASSIC_ALLOWED_IDS = new Set([
  1, 5, 6, 13, 8, 9, 17, 58, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2010, 2011, 2012,
  2013, 2014, 2015, 2018, 2019, 2024, 2035, 2046, 2047, 2048, 2049, 3001, 3002, 3003, 3004, 3005, 3006,
]);
const KEY_IDS = { blue: 5, yellow: 6, red: 13 };

function roomAtPoint(m, x, y) {
  const gx = Math.floor((x - m.bounds.minX) / m.cellSize);
  const gy = Math.floor((y - m.bounds.minY) / m.cellSize);
  if (gx < 0 || gy < 0 || gx >= m.grid.width || gy >= m.grid.height) return null;
  return (
    m.rooms.find(
      (r) => gx >= r.gx && gx < r.gx + r.gw && gy >= r.gy && gy < r.gy + r.gh
    ) || null
  );
}

const UPGRADE_KINDS = new Set(['weapon', 'ammo', 'health', 'armor', 'item']);
const isUpgradePickup = (t) => UPGRADE_KINDS.has(t.kind) && t.type !== 2024;

function checkThings(m, label) {
  const playerThings = m.things.filter((t) => t.type === 1);
  assert.equal(playerThings.length, 1, `player start count ${label}`);
  assert.equal(playerThings[0].kind, 'player');
  assert.equal(playerThings[0].label, 'Player 1 start');
  assert.equal(playerThings[0].x, m.progression.start.x);
  assert.equal(playerThings[0].y, m.progression.start.y);
  assert.equal(playerThings[0].angle, m.progression.start.angle);
  assert.equal(playerThings[0].keyColor, null);
  assert.ok(m.progression.start.angle >= 0 && m.progression.start.angle < 360);

  // every thing on valid floor inside a room, >= 24 from walls, integer coords
  for (const t of m.things) {
    assert.ok(VALID_KINDS.includes(t.kind), `bad kind ${t.kind}`);
    assert.equal(typeof t.label, 'string');
    assert.ok(t.label.length > 0 && t.label.length <= 24, `label ${t.label}`);
    assert.ok(Number.isInteger(t.x) && Number.isInteger(t.y), `non-integer thing ${t.label}`);
    assert.ok(Number.isInteger(t.angle));
    assert.ok(t.x >= m.bounds.minX && t.x <= m.bounds.maxX);
    assert.ok(t.y >= m.bounds.minY && t.y <= m.bounds.maxY);
    const cgx = Math.floor((t.x - m.bounds.minX) / m.cellSize);
    const cgy = Math.floor((t.y - m.bounds.minY) / m.cellSize);
    const cellSec = m.grid.cells[cgy * m.grid.width + cgx];
    assert.ok(cellSec >= 0, `thing ${t.label} on void/pillar cell`);
    const cellKind = m.sectors[cellSec].kind;
    const room = roomAtPoint(m, t.x, t.y);
    if (cellKind === 'pool' || cellKind === 'secret') {
      // Upgrade pickups may sit in sunken pools and secret chambers; never
      // suit/keys/player/monsters/decor.
      assert.ok(isUpgradePickup(t), `thing ${t.label} (${t.kind}/${t.type}) on ${cellKind} cell`);
    } else {
      assert.ok(cellKind === 'room' || cellKind === 'exit', `thing ${t.label} on ${cellKind} cell`);
      assert.ok(room, `thing ${t.label} not inside a room (${t.x},${t.y})`);
      assert.equal(m.sectors[room.sectorId].kind === 'room' || m.sectors[room.sectorId].kind === 'exit', true);
      const minX = m.bounds.minX + room.gx * m.cellSize;
      const maxX = minX + room.gw * m.cellSize;
      const minY = m.bounds.minY + room.gy * m.cellSize;
      const maxY = minY + room.gh * m.cellSize;
      assert.ok(t.x - minX >= 24 && maxX - t.x >= 24, `thing ${t.label} too close to room wall X`);
      assert.ok(t.y - minY >= 24 && maxY - t.y >= 24, `thing ${t.label} too close to room wall Y`);
    }
    // player start only needs >= 16 clearance; placement uses room center cell (>= 32)
    if (t.type !== 1) {
      const dx = t.x - m.progression.start.x;
      const dy = t.y - m.progression.start.y;
      const dist = Math.hypot(dx, dy);
      if (t.kind === 'monster') {
        assert.ok(dist >= 256, `monster ${t.label} only ${dist.toFixed(1)} from start`);
      } else {
        assert.ok(dist >= 64, `thing ${t.label} only ${dist.toFixed(1)} from start`);
      }
    }
  }
  // no overlaps: pairwise distance >= 40 units
  for (let i = 0; i < m.things.length; i++) {
    for (let j = i + 1; j < m.things.length; j++) {
      const a = m.things[i];
      const b = m.things[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(d >= 40, `things overlap (${a.label} / ${b.label}) dist ${d.toFixed(1)} ${label}`);
    }
  }
  // type / kind / label / keyColor consistency
  for (const t of m.things) {
    if (t.kind === 'monster') {
      assert.ok(MONSTER_IDS.has(t.type), `unexpected monster type ${t.type}`);
      assert.equal(t.keyColor, null);
    } else if (t.kind === 'key') {
      assert.ok(['blue', 'yellow', 'red'].includes(t.keyColor));
      assert.equal(t.type, KEY_IDS[t.keyColor]);
    } else {
      assert.equal(t.keyColor, null, `keyColor on non-key ${t.label}`);
    }
  }
  // Every pool holds at least one upgrade reward; only upgrade pickups (and
  // not the suit) occupy pool cells.
  const poolIds = new Set(m.sectors.filter((s) => s.kind === 'pool').map((s) => s.id));
  const secretIds = new Set(m.sectors.filter((s) => s.kind === 'secret').map((s) => s.id));
  const rewardByPool = new Map();
  const rewardBySecret = new Map();
  for (const t of m.things) {
    const gx = Math.floor((t.x - m.bounds.minX) / m.cellSize);
    const gy = Math.floor((t.y - m.bounds.minY) / m.cellSize);
    const cellSec = m.grid.cells[gy * m.grid.width + gx];
    if (poolIds.has(cellSec)) {
      assert.ok(isUpgradePickup(t), `pool thing ${t.label} is not an upgrade pickup`);
      rewardByPool.set(cellSec, (rewardByPool.get(cellSec) || 0) + 1);
    } else if (secretIds.has(cellSec)) {
      assert.ok(isUpgradePickup(t), `secret thing ${t.label} is not an upgrade pickup`);
      rewardBySecret.set(cellSec, (rewardBySecret.get(cellSec) || 0) + 1);
    }
  }
  for (const sid of poolIds) {
    assert.ok((rewardByPool.get(sid) || 0) >= 1, `pool sector ${sid} has no reward pickup`);
  }
  for (const sid of secretIds) {
    assert.equal(rewardBySecret.get(sid) || 0, 1, `secret sector ${sid} reward count`);
  }
  // Secrets: one reward per chamber, keys/player/monsters never inside.
  assert.equal(
    m.stats.secrets,
    secretIds.size,
    `stats.secrets ${m.stats.secrets} != ${secretIds.size}`
  );
}

test('thing placement invariants across themes, sizes, seeds, keys and monster levels', () => {
  for (const theme of THEMES) {
    for (const seed of [2, 555]) {
      for (const keys of [false, true]) {
        const m = generateLevel({ seed, theme, size: 'medium', monsters: 'medium', keys });
        checkThings(m, `${theme}/${seed}/${keys}`);
      }
    }
  }
  for (const size of SIZES) {
    for (const monsters of ['off', 'low', 'medium', 'high']) {
      const m = generateLevel({ seed: 8080, theme: 'tech', size, monsters, keys: true });
      checkThings(m, `${size}/${monsters}`);
    }
  }
});

test('monster levels: off has none, scaling is sane, heavier tiers on high', () => {
  for (const size of SIZES) {
    const off = generateLevel({ seed: 42, theme: 'brick', size, monsters: 'off', keys: false });
    assert.equal(off.stats.monsters, 0);
    assert.equal(off.things.filter((t) => t.kind === 'monster').length, 0);

    const counts = {};
    for (const level of ['low', 'medium', 'high']) {
      const m = generateLevel({ seed: 42, theme: 'brick', size, monsters: level, keys: false });
      counts[level] = m.stats.monsters;
      assert.ok(m.stats.monsters > 0, `${size}/${level} no monsters`);
      assert.equal(m.stats.monsters, m.things.filter((t) => t.kind === 'monster').length);
      // players still get weapons/ammo/health with monsters on
      assert.ok(m.things.some((t) => t.kind === 'weapon'));
      assert.ok(m.things.some((t) => t.kind === 'ammo'));
      assert.ok(m.things.some((t) => t.kind === 'health'));
    }
    assert.ok(counts.low < counts.medium, `${size}: low ${counts.low} !< medium ${counts.medium}`);
    assert.ok(counts.medium < counts.high, `${size}: medium ${counts.medium} !< high ${counts.high}`);
  }
  // Heavy tier monster (Hell Knight / Baron / etc.) present on high, absent on low (usually)
  const heavyIds = new Set([69, 66, 67, 68, 3003, 64, 71]);
  let highHeavy = 0;
  let lowHeavy = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const hi = generateLevel({ seed, theme: 'hell', size: 'large', monsters: 'high', keys: false });
    const lo = generateLevel({ seed, theme: 'hell', size: 'large', monsters: 'low', keys: false });
    highHeavy += hi.things.filter((t) => t.kind === 'monster' && heavyIds.has(t.type)).length;
    lowHeavy += lo.things.filter((t) => t.kind === 'monster' && heavyIds.has(t.type)).length;
  }
  assert.ok(highHeavy > 0, 'high should include heavy-tier monsters');
  assert.ok(highHeavy > lowHeavy, 'high should have more heavy-tier monsters than low');
});

test('items scale with monsters and stats match the model', () => {
  for (const monsters of ['off', 'low', 'medium', 'high']) {
    const m = generateLevel({ seed: 77, theme: 'tech', size: 'medium', monsters, keys: true });
    const st = m.stats;
    assert.equal(st.rooms, m.rooms.length);
    assert.equal(st.sectors, m.sectors.length);
    assert.equal(st.linedefs, m.linedefs.length);
    assert.equal(st.vertices, m.vertices.length);
    assert.equal(st.things, m.things.length);
    assert.equal(st.monsters, m.things.filter((t) => t.kind === 'monster').length);
    assert.equal(st.keys, m.progression.keys.length);
    assert.equal(st.keys, m.things.filter((t) => t.kind === 'key').length);
    assert.equal(st.width, m.grid.width);
    assert.equal(st.height, m.grid.height);
    assert.equal(st.cellSize, 64);
    assert.equal(
      st.items,
      m.things.filter((t) => !['player', 'monster', 'key'].includes(t.kind)).length
    );
  }
  const off = generateLevel({ seed: 77, theme: 'tech', size: 'medium', monsters: 'off', keys: false });
  const high = generateLevel({ seed: 77, theme: 'tech', size: 'medium', monsters: 'high', keys: false });
  assert.ok(high.stats.items > off.stats.items, 'items should scale up with monsters');
  // keys=false -> exact zero keys everywhere
  assert.equal(off.stats.keys, 0);
});


test('classic targets (doom1/ultimate) never emit Doom II-only things', () => {
  for (const game of ['doom1', 'ultimate']) {
    for (const theme of THEMES) {
      for (const size of SIZES) {
        for (const monsters of ['off', 'low', 'medium', 'high']) {
          for (const keys of [false, true]) {
            const m = generateLevel({ seed: 31415, game, theme, size, monsters, keys });
            for (const t of m.things) {
              assert.ok(!DOOM2_ONLY_THING_IDS.has(t.type), `${game}: emitted Doom II-only thing ${t.type} (${t.label})`);
              assert.ok(CLASSIC_ALLOWED_IDS.has(t.type), `${game}: unexpected thing id ${t.type} (${t.label})`);
              if (t.kind === 'monster') {
                assert.ok(CLASSIC_MONSTER_IDS.has(t.type), `${game}: non-classic monster ${t.type} (${t.label})`);
              }
              assert.notEqual(t.label, 'Super shotgun');
              assert.notEqual(t.label, 'Megasphere');
            }
          }
        }
      }
    }
  }
});

test('doom2 keeps the full roster including SSG, Megasphere and Doom II monsters', () => {
  let sawSSG = false;
  let sawMegasphere = false;
  const sawMonster = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const m = generateLevel({ seed, game: 'doom2', theme: 'hell', size: 'large', monsters: 'high', keys: false });
    for (const t of m.things) {
      if (t.type === 82) sawSSG = true;
      if (t.type === 83) sawMegasphere = true;
      if (t.kind === 'monster') sawMonster.add(t.type);
    }
  }
  assert.ok(sawSSG, 'doom2 should include the super shotgun');
  assert.ok(sawMegasphere, 'doom2 should include the megasphere');
  const doom2Monsters = [65, 66, 67, 68, 69, 64, 71];
  const found = doom2Monsters.filter((id) => sawMonster.has(id));
  assert.ok(found.length >= 5, `doom2 heavy roster under-represented: ${found.join(',')}`);
});

test('classic targets keep core weapons/health/armor and scale items', () => {
  for (const game of ['doom1', 'ultimate']) {
    for (const monsters of ['off', 'low', 'medium', 'high']) {
      const m = generateLevel({ seed: 2718, game, theme: 'tech', size: 'medium', monsters, keys: true });
      checkThings(m, `${game}/${monsters}`);
      assert.ok(m.things.some((t) => t.kind === 'weapon'));
      assert.ok(m.things.some((t) => t.kind === 'ammo'));
      assert.ok(m.things.some((t) => t.kind === 'health'));
      assert.ok(m.things.some((t) => t.kind === 'armor'));
      assert.equal(m.things.filter((t) => t.type === 82).length, 0);
      assert.equal(m.things.filter((t) => t.type === 83).length, 0);
    }
  }
});

// Verify every placed thing id actually exists in the target IWAD maps
// (doom2.wad / freedoom2.wad for doom2; doom.wad / freedoom1.wad for classic).
for (const [game, iwadKeys] of [
  ['doom2', ['doom2', 'freedoom2']],
  ['doom1', ['doom', 'freedoom1']],
  ['ultimate', ['doom', 'freedoom1']],
]) {
  for (const key of iwadKeys) {
    const path = IWAD_FILES[key];
    test(`all placed thing ids for ${game} exist in ${key}.wad maps`, { skip: !iwadMapThingIds(path) }, () => {
      const ids = iwadMapThingIds(path);
      const placed = new Set();
      for (const theme of THEMES) {
        for (const size of SIZES) {
          for (const monsters of ['off', 'low', 'medium', 'high']) {
            for (const seeds of [1, 1234, 98765]) {
              const m = generateLevel({ seed: seeds, game, theme, size, monsters, keys: seeds % 2 === 0 });
              for (const t of m.things) {
                placed.add(t.type);
                assert.ok(ids.has(t.type), `${game}: thing id ${t.type} (${t.label}) not in ${key}.wad maps`);
              }
            }
          }
        }
      }
      assert.ok(placed.has(1), 'player start not placed');
      assert.ok(placed.has(3001), 'imp not placed');
    });
  }
}
