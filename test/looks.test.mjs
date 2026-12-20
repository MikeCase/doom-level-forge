import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, THEMES, GAMES } from '../src/generator.js';
import {
  getThemeDef,
  isLiquidFlat,
  hazardSpecialForFlat,
} from '../src/params.js';

const GAME_IDS = GAMES.map((g) => g.id);
const THEME_IDS = THEMES.map((t) => t.id);
const SIZES = ['small', 'medium', 'large'];

test('curated look tables: safe room floors, pool looks carry a liquid pool', () => {
  for (const game of GAME_IDS) {
    for (const theme of THEME_IDS) {
      const def = getThemeDef(theme, game);
      const label = `${game}/${theme}`;
      const c = def.corridor;
      assert.ok(c, `${label}: corridor look missing`);
      for (const k of ['wall', 'floor', 'ceiling', 'trim']) {
        assert.equal(typeof c[k], 'string', `${label}: corridor.${k}`);
        assert.ok(c[k].length >= 1 && c[k].length <= 8, `${label}: corridor.${k} length`);
      }
      assert.ok(Array.isArray(c.light) && c.light.length === 2);
      assert.ok(c.light[0] >= 96 && c.light[1] <= 240 && c.light[0] <= c.light[1]);
      assert.ok(!isLiquidFlat(c.floor), `${label}: corridor floor is liquid`);
      assert.ok(typeof def.doorFace === 'string' && def.doorFace.length <= 8);
      assert.ok(typeof def.exitTex === 'string' && def.exitTex.length <= 8);
      assert.ok(def.corridorCeiling >= 96 && def.corridorCeiling <= 320);
      assert.ok(c.light[1] <= 112, `${label}: corridor light must be <=112 dim reference`);

      assert.ok(Array.isArray(def.rooms), `${label}: no room looks`);
      assert.ok(def.rooms.length >= 3 && def.rooms.length <= 4, `${label}: ${def.rooms.length} room looks`);
      const ids = new Set();
      const walls = new Set();
      let poolLooks = 0;
      for (const look of def.rooms) {
        assert.equal(typeof look.id, 'string');
        assert.ok(look.id.length > 0 && !ids.has(look.id), `${label}: duplicate/empty look id ${look.id}`);
        ids.add(look.id);
        assert.equal(typeof look.name, 'string');
        for (const k of ['wall', 'floor', 'ceiling', 'trim']) {
          assert.equal(typeof look[k], 'string', `${label}/${look.id}: ${k}`);
          assert.ok(look[k].length >= 1 && look[k].length <= 8, `${label}/${look.id}: ${k} length`);
        }
        // Whole-room floors are never liquid; hazards are sunken pools only.
        assert.equal(isLiquidFlat(look.floor), false, `${label}/${look.id}: room floor is liquid`);
        assert.ok(!walls.has(look.wall), `${label}: duplicate room wall ${look.wall}`);
        walls.add(look.wall);
        assert.notEqual(look.wall, c.wall, `${label}: room look duplicates corridor wall`);
        assert.ok(Array.isArray(look.light) && look.light.length === 2);
        assert.ok(look.light[0] >= 144 && look.light[1] <= 240 && look.light[0] <= look.light[1]);
        assert.ok(look.light[1] >= 192, `${label}/${look.id}: room look must allow a bright room`);
        assert.ok(Array.isArray(look.ceil) && look.ceil.length === 2);
        assert.ok(look.ceil[0] >= 128 && look.ceil[1] <= 320 && look.ceil[0] <= look.ceil[1]);
        assert.equal(look.ceil[0] % 16, 0);
        assert.equal(look.ceil[1] % 16, 0);
        assert.equal(look.light[0] % 8, 0);
        assert.equal(look.light[1] % 8, 0);
        if (look.pool) {
          poolLooks++;
          assert.equal(typeof look.pool.flat, 'string');
          assert.ok(look.pool.flat.length >= 1 && look.pool.flat.length <= 8);
          assert.equal(isLiquidFlat(look.pool.flat), true, `${label}/${look.id}: pool flat must be liquid`);
          assert.equal(look.pool.special, hazardSpecialForFlat(look.pool.flat));
          assert.ok([5, 7].includes(look.pool.special));
        }
      }
      assert.ok(poolLooks <= 1, `${label}: ${poolLooks} pool looks (max 1)`);
      if (theme === 'toxic') {
        assert.equal(poolLooks, 1);
        const look = def.rooms.find((l) => l.pool);
        assert.equal(look.pool.flat, 'NUKAGE3');
        assert.equal(look.pool.special, 7);
        assert.equal(look.floor, 'FLOOR4_1');
      }
      if (theme === 'hell') {
        assert.equal(poolLooks, 1);
        const look = def.rooms.find((l) => l.pool);
        assert.equal(look.pool.flat, 'LAVA1');
        assert.equal(look.pool.special, 5);
        assert.notEqual(look.floor, 'LAVA1');
      }
      if (theme !== 'toxic' && theme !== 'hell') assert.equal(poolLooks, 0);
    }
  }
});

function cellSectorAt(m, x, y) {
  const gx = Math.floor((x - m.bounds.minX) / m.cellSize);
  const gy = Math.floor((y - m.bounds.minY) / m.cellSize);
  if (gx < 0 || gy < 0 || gx >= m.grid.width || gy >= m.grid.height) return -1;
  return m.grid.cells[gy * m.grid.width + gx];
}

function collectCohesion(m, themeDef) {
  const cLook = themeDef.corridor;
  const sectorKind = (id) => m.sectors[id].kind;
  const roomBySector = new Map(m.rooms.map((r) => [r.sectorId, r]));
  const poolBySector = new Map();
  for (const s of m.sectors.filter((x) => x.kind === 'pool')) poolBySector.set(s.id, s);

  // One-sided wall textures per sector (room/exit/corridor; doors DOORTRAK).
  const wallTextures = new Map();
  for (const ld of m.linedefs) {
    if (ld.back !== -1) continue;
    if (ld.kind !== 'wall') continue; // exit switch wall is a separate override
    const sid = m.sidedefs[ld.front].sector;
    const kind = sectorKind(sid);
    if (kind === 'door' || kind === 'pool') continue;
    if (!wallTextures.has(sid)) wallTextures.set(sid, new Set());
    wallTextures.get(sid).add(m.sidedefs[ld.front].middle);
  }

  // Match every room sector to exactly one curated look.
  const roomLook = new Map();
  for (const r of m.rooms) {
    const sid = r.sectorId;
    const sec = m.sectors[sid];
    const walls = wallTextures.get(sid) || new Set();
    assert.ok(walls.size <= 1, `room ${r.id} has multiple wall textures: ${[...walls].join(',')}`);
    const isCourtyard = r.landmark === 'courtyard';
    if (isCourtyard) {
      assert.equal(sec.ceilingFlat, 'F_SKY1', `courtyard room ${r.id} ceilingFlat`);
      assert.ok(sec.ceiling >= 160, `courtyard room ${r.id} ceiling >= 160`);
    }
    const matches = walls.size === 1
      ? themeDef.rooms.filter(
          (l) =>
            l.wall === [...walls][0] &&
            l.floor === sec.floorFlat &&
            (isCourtyard || l.ceiling === sec.ceilingFlat)
        )
      : themeDef.rooms.filter((l) => l.floor === sec.floorFlat);
    assert.equal(
      matches.length,
      1,
      `room ${r.id} (${[...walls].join(',')}/${sec.floorFlat}/${sec.ceilingFlat}) matches ${matches.length} looks`
    );
    const look = matches[0];
    assert.equal(sec.special, 0, `room ${r.id} must be safe`);
    assert.equal(isLiquidFlat(sec.floorFlat), false, `room ${r.id} floor is liquid`);
    if (!isCourtyard) assert.equal(sec.ceilingFlat, look.ceiling, `room ${r.id} ceilingFlat`);
    assert.ok(sec.light >= look.light[0] && sec.light <= look.light[1], `room ${r.id} light ${sec.light} not in look`);
    assert.ok(sec.ceiling >= look.ceil[0] && sec.ceiling <= look.ceil[1], `room ${r.id} ceiling ${sec.ceiling} not in look band`);
    roomLook.set(sid, look);
  }

  // Corridors: uniform corridor look everywhere, same light.
  const corridorLights = new Set();
  const corridorSectors = m.sectors.filter((s) => s.kind === 'corridor');
  assert.ok(corridorSectors.length > 0);
  for (const s of corridorSectors) {
    assert.equal(s.floorFlat, cLook.floor, `corridor ${s.id} floor`);
    assert.equal(s.ceilingFlat, cLook.ceiling, `corridor ${s.id} ceiling flat`);
    assert.equal(s.floor, 0);
    assert.equal(s.ceiling, themeDef.corridorCeiling);
    assert.equal(s.special, 0);
    corridorLights.add(s.light);
    const walls = wallTextures.get(s.id);
    if (walls) {
      assert.equal(walls.size, 1, `corridor ${s.id} mixed walls`);
      assert.equal([...walls][0], cLook.wall, `corridor ${s.id} wall`);
    }
  }
  assert.equal(corridorLights.size, 1, `corridors have ${corridorLights.size} different lights`);
  for (const s of m.sectors.filter((x) => x.kind === 'door')) {
    assert.equal(s.floorFlat, cLook.floor);
    assert.equal(s.ceilingFlat, cLook.ceiling);
    assert.equal(s.floor, 0);
    assert.equal(s.ceiling, 0);
    assert.equal(s.special, 0);
  }

  // Portal trims: deterministic from the adjoining look, identical both sides.
  for (const ld of m.linedefs) {
    if (ld.back === -1) continue;
    const fsd = m.sidedefs[ld.front];
    const bsd = m.sidedefs[ld.back];
    if (sectorKind(fsd.sector) === 'door' || sectorKind(bsd.sector) === 'door') continue;
    const fs = m.sectors[fsd.sector];
    const bs = m.sectors[bsd.sector];
    const isPool = fs.kind === 'pool' || bs.kind === 'pool';
    const fCorr = fs.kind === 'corridor';
    const bCorr = bs.kind === 'corridor';
    let trim;
    if (isPool) {
      // Pool <-> room boundary: room's look trim.
      const roomSector = fs.kind === 'pool' ? bsd.sector : fsd.sector;
      trim = roomLook.get(roomSector).trim;
    } else if (fCorr && bCorr) trim = cLook.trim;
    else if (!fCorr && !bCorr) trim = roomLook.get(fsd.sector < bsd.sector ? fsd.sector : bsd.sector).trim;
    else trim = fCorr ? roomLook.get(bsd.sector).trim : roomLook.get(fsd.sector).trim;
    const expUpper = fs.ceiling !== bs.ceiling || fs.ceilingFlat !== bs.ceilingFlat ? trim : '-';
    const expLower = fs.floor !== bs.floor || fs.floorFlat !== bs.floorFlat ? trim : '-';
    assert.equal(fsd.upper, expUpper, `portal ${ld.v1}->${ld.v2} front upper`);
    assert.equal(bsd.upper, expUpper, `portal ${ld.v1}->${ld.v2} back upper`);
    assert.equal(fsd.lower, expLower, `portal ${ld.v1}->${ld.v2} front lower`);
    assert.equal(bsd.lower, expLower, `portal ${ld.v1}->${ld.v2} back lower`);
    assert.equal(fsd.middle, '-');
    assert.equal(bsd.middle, '-');
  }

  return { roomLook, cLook, roomBySector, poolBySector };
}

test('generated levels: safe rooms + sunken interior pools, fair suits, no things on pools', () => {
  let poolRoomTotal = 0;
  let suitTotal = 0;
  let levelsWithPool = 0;
  for (const game of GAME_IDS) {
    for (const theme of THEME_IDS) {
      const themeDef = getThemeDef(theme, game);
      const lookCount = themeDef.rooms.length;
      const poolLook = themeDef.rooms.find((l) => l.pool) || null;
      for (const size of SIZES) {
        for (const seed of [7, 1234]) {
          for (const keys of [false, true]) {
            const m = generateLevel({ seed, game, theme, size, monsters: 'medium', keys });
            const label = `${game}/${theme}/${size}/${seed}/${keys}`;
            const { roomLook, roomBySector, poolBySector } = collectCohesion(m, themeDef);

            // Spread: every safe look appears when there are enough rooms.
            const usedIds = new Set([...roomLook.values()].map((l) => l.id));
            if (m.rooms.length >= lookCount) {
              for (const look of themeDef.rooms) {
                if (!look.pool) assert.ok(usedIds.has(look.id), `${label}: safe look ${look.id} unused`);
              }
            }
            const minDistinct = Math.min(m.rooms.length, lookCount) - (poolLook ? 1 : 0);
            assert.ok(usedIds.size >= Math.max(1, minDistinct), `${label}: only ${usedIds.size} looks used (${[...usedIds]})`);

            // Per-room pool geometry.
            const roomPool = new Map(); // roomId -> pool sector id
            for (const s of m.sectors.filter((x) => x.kind === 'pool')) {
              const cells = [];
              m.grid.cells.forEach((c, i) => {
                if (c === s.id) cells.push([i % m.grid.width, Math.floor(i / m.grid.width)]);
              });
              assert.ok(cells.length >= 1 && cells.length <= 9, `${label}: pool ${s.id} size ${cells.length}`);
              const xs = cells.map((c) => c[0]);
              const ys = cells.map((c) => c[1]);
              const x0 = Math.min(...xs);
              const x1 = Math.max(...xs);
              const y0 = Math.min(...ys);
              const y1 = Math.max(...ys);
              assert.equal(cells.length, (x1 - x0 + 1) * (y1 - y0 + 1), `${label}: pool not a full rectangle`);
              assert.ok(x1 - x0 + 1 <= 3 && y1 - y0 + 1 <= 3, `${label}: pool bigger than 3x3`);
              const owners = m.rooms.filter(
                (r) => x0 >= r.gx + 1 && x1 <= r.gx + r.gw - 2 && y0 >= r.gy + 1 && y1 <= r.gy + r.gh - 2
              );
              assert.equal(owners.length, 1, `${label}: pool ${s.id} not strictly inside one room (safe ring)`);
              const room = owners[0];
              assert.ok(!roomPool.has(room.id), `${label}: two pools in room ${room.id}`);
              roomPool.set(room.id, s.id);
              const roomSec = m.sectors[room.sectorId];
              const look = roomLook.get(room.sectorId);
              assert.ok(look.pool, `${label}: pool in non-pool look room`);
              assert.equal(s.floor, roomSec.floor - 16, `${label}: pool floor != room floor - 16`);
              assert.equal(s.ceiling, roomSec.ceiling);
              assert.equal(s.ceilingFlat, roomSec.ceilingFlat);
              assert.equal(s.light, roomSec.light);
              assert.equal(s.tag, 0);
              assert.equal(s.floorFlat, look.pool.flat);
              assert.equal(s.special, look.pool.special);
              assert.equal(hazardSpecialForFlat(s.floorFlat), s.special);
              // Scaled pool: a 3-wide/-tall room forces a 1-cell pool side.
              if (room.gw === 3) assert.equal(x1 - x0 + 1, 1, `${label}: 3-wide room pool width`);
              if (room.gh === 3) assert.equal(y1 - y0 + 1, 1, `${label}: 3-tall room pool height`);
              // Pool has no one-sided walls; 4 merged portal sides sit on the
              // room's look trim (lower) with no upper (same ceiling).
              const touching = m.linedefs.filter((ld) => {
                if (ld.back === -1) return false;
                const fs = m.sidedefs[ld.front].sector;
                const bs = m.sidedefs[ld.back].sector;
                return fs === s.id || bs === s.id;
              });
              for (const ld of m.linedefs) {
                if (ld.back === -1 && m.sidedefs[ld.front].sector === s.id) {
                  assert.fail(`${label}: pool ${s.id} has a one-sided wall`);
                }
              }
              assert.equal(touching.length, 4, `${label}: pool ${s.id} boundary linedefs ${touching.length} (expected 4 sides)`);
              const lengths = touching.map((ld) => {
                const a = m.vertices[ld.v1];
                const b = m.vertices[ld.v2];
                return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
              }).sort((a, b) => a - b);
              const w = (x1 - x0 + 1) * 64;
              const hgt = (y1 - y0 + 1) * 64;
              assert.deepEqual(lengths, [w, w, hgt, hgt].sort((a, b) => a - b), `${label}: pool side lengths`);
              for (const ld of touching) {
                assert.equal(ld.kind, 'portal');
                for (const side of [m.sidedefs[ld.front], m.sidedefs[ld.back]]) {
                  assert.equal(side.upper, '-');
                  assert.equal(side.lower, look.trim);
                  assert.equal(side.middle, '-');
                }
              }
              // Every non-pool, non-pillar cell in the room rect is the room sector.
              for (let y = room.gy; y < room.gy + room.gh; y++) {
                for (let x = room.gx; x < room.gx + room.gw; x++) {
                  const cid = m.grid.cells[y * m.grid.width + x];
                  const inPool = x >= x0 && x <= x1 && y >= y0 && y <= y1;
                  if (!inPool && cid === -1 && room.landmark === 'pillars') continue;
                  assert.equal(cid, inPool ? s.id : room.sectorId, `${label}: room ${room.id} cell ${x},${y}`);
                }
              }
            }
            // Every pool-look room has exactly one pool, and no other room does.
            for (const r of m.rooms) {
              const look = roomLook.get(r.sectorId);
              if (look.pool) assert.ok(roomPool.has(r.id), `${label}: pool-look room ${r.id} has no pool`);
              else assert.ok(!roomPool.has(r.id), `${label}: safe-look room ${r.id} has a pool`);
            }

            const poolIds = new Set(m.sectors.filter((x) => x.kind === 'pool').map((x) => x.id));
            const secretIds = new Set(m.sectors.filter((x) => x.kind === 'secret').map((x) => x.id));
            // Start and exit rooms are safe and pool-free (pillar voids allowed).
            for (const [role, roomId] of [
              ['start', m.progression.start.roomId],
              ['exit', m.progression.exit.roomId],
            ]) {
              const room = m.rooms.find((r) => r.id === roomId);
              const sec = m.sectors[room.sectorId];
              assert.equal(sec.special, 0, `${label}: ${role} room special`);
              assert.equal(isLiquidFlat(sec.floorFlat), false, `${label}: ${role} room floor liquid`);
              assert.equal(roomLook.get(room.sectorId).pool, undefined, `${label}: ${role} room pool look`);
              for (let y = room.gy; y < room.gy + room.gh; y++) {
                for (let x = room.gx; x < room.gx + room.gw; x++) {
                  const cid = m.grid.cells[y * m.grid.width + x];
                  assert.ok(
                    cid === room.sectorId || (cid === -1 && room.landmark === 'pillars'),
                    `${label}: ${role} room has non-room cell (${cid})`
                  );
                  assert.ok(!poolIds.has(cid), `${label}: ${role} room has pool cell`);
                }
              }
            }

            // Sector special/flat invariants.
            for (const s of m.sectors) {
              assert.ok([0, 5, 7, 9].includes(s.special), `${label}: sector ${s.id} special ${s.special}`);
              const liquid = isLiquidFlat(s.floorFlat);
              if (s.kind === 'pool') {
                assert.equal(liquid, true);
                assert.equal(s.special, hazardSpecialForFlat(s.floorFlat));
              } else if (s.kind === 'secret') {
                assert.equal(s.special, 9, `${label}: secret special`);
                assert.equal(liquid, false);
              } else {
                assert.equal(liquid, false, `${label}: non-pool sector ${s.id} liquid`);
                assert.equal(s.special, 0, `${label}: non-pool sector ${s.id} special ${s.special}`);
              }
            }

            // Pool/secret cells hold upgrade pickups only; every pool has >= 1
            // reward and each secret has exactly 1; everything else on room floor.
            const UPGRADE_KINDS = new Set(['weapon', 'ammo', 'health', 'armor', 'item']);
            const isUpgrade = (t) => UPGRADE_KINDS.has(t.kind) && t.type !== 2024;
            const DOOM2_ONLY = new Set([82, 83, 64, 65, 66, 67, 68, 69, 71]);
            const rewardByPool = new Map();
            const rewardBySecret = new Map();
            let poolCellThingCount = 0;
            for (const t of m.things) {
              const secId = cellSectorAt(m, t.x, t.y);
              assert.ok(secId >= 0, `${label}: thing ${t.label} outside grid`);
              if (m.sectors[secId].kind === 'pool' || m.sectors[secId].kind === 'secret') {
                const sk = m.sectors[secId].kind;
                assert.ok(isUpgrade(t), `${label}: non-upgrade thing ${t.label} (${t.kind}/${t.type}) on ${sk} cell`);
                assert.ok(!['key', 'player', 'monster', 'decor'].includes(t.kind));
                if (game !== 'doom2') {
                  assert.ok(!DOOM2_ONLY.has(t.type), `${label}: Doom II-only thing ${t.type} in classic ${sk}`);
                }
                if (sk === 'pool') {
                  rewardByPool.set(secId, (rewardByPool.get(secId) || 0) + 1);
                  poolCellThingCount++;
                } else {
                  rewardBySecret.set(secId, (rewardBySecret.get(secId) || 0) + 1);
                }
              } else {
                assert.ok(
                  m.sectors[secId].kind === 'room' || m.sectors[secId].kind === 'exit',
                  `${label}: thing ${t.label} on ${m.sectors[secId].kind} cell`
                );
              }
            }
            for (const sid of poolIds) {
              const got = rewardByPool.get(sid) || 0;
              assert.ok(got >= 1, `${label}: pool sector ${sid} has no reward pickup`);
              const psec = poolBySector.get(sid);
              const poolCellCount = psec ? m.grid.cells.filter((c) => c === sid).length : 0;
              assert.ok(got <= poolCellCount, `${label}: pool ${sid} has ${got} things in ${poolCellCount} cells`);
            }
            for (const sid of secretIds) {
              assert.equal(rewardBySecret.get(sid) || 0, 1, `${label}: secret sector ${sid} reward count`);
            }
            assert.ok(poolCellThingCount >= roomPool.size, `${label}: pool rewards missing`);

            // One suit (2024) per pool room, on that room's safe ring; none elsewhere.
            let poolRoomsHere = 0;
            for (const [roomId, poolSid] of roomPool) {
              poolRoomsHere++;
              const r = m.rooms.find((x) => x.id === roomId);
              const x0 = m.bounds.minX + r.gx * m.cellSize;
              const x1 = x0 + r.gw * m.cellSize;
              const y0 = m.bounds.minY + r.gy * m.cellSize;
              const y1 = y0 + r.gh * m.cellSize;
              const suits = m.things.filter((t) => {
                if (t.type !== 2024) return false;
                if (t.x < x0 || t.x >= x1 || t.y < y0 || t.y >= y1) return false;
                return cellSectorAt(m, t.x, t.y) === r.sectorId;
              });
              assert.equal(suits.length, 1, `${label}: pool room ${r.id} suits on safe ring ${suits.length}`);
              assert.equal(suits[0].kind, 'item');
              assert.equal(suits[0].label, 'Radiation suit');
              assert.ok(suits[0].x - x0 >= 24 && x1 - suits[0].x >= 24);
              assert.ok(suits[0].y - y0 >= 24 && y1 - suits[0].y >= 24);
              assert.equal(cellSectorAt(m, suits[0].x, suits[0].y), r.sectorId);
              assert.notEqual(cellSectorAt(m, suits[0].x, suits[0].y), poolSid);
            }
            const allSuits = m.things.filter((t) => t.type === 2024);
            assert.equal(allSuits.length, poolRoomsHere, `${label}: total suits != pool rooms`);
            suitTotal += allSuits.length;
            poolRoomTotal += poolRoomsHere;
            if (poolRoomsHere > 0) levelsWithPool++;

            // Suits count in stats.items.
            assert.equal(
              m.stats.items,
              m.things.filter((t) => !['player', 'monster', 'key'].includes(t.kind)).length
            );
          }
        }
      }
    }
  }
  assert.ok(levelsWithPool >= 40, `only ${levelsWithPool} levels had pools`);
  assert.ok(poolRoomTotal > 0 && poolRoomTotal === suitTotal);
});
