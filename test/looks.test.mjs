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

test('curated look tables are well-formed, cohesive and hazard-consistent', () => {
  for (const game of GAME_IDS) {
    for (const theme of THEME_IDS) {
      const def = getThemeDef(theme, game);
      const label = `${game}/${theme}`;
      // Corridor look
      const c = def.corridor;
      assert.ok(c, `${label}: corridor look missing`);
      for (const k of ['wall', 'floor', 'ceiling', 'trim']) {
        assert.equal(typeof c[k], 'string', `${label}: corridor.${k}`);
        assert.ok(c[k].length >= 1 && c[k].length <= 8, `${label}: corridor.${k} length`);
      }
      assert.ok(Array.isArray(c.light) && c.light.length === 2);
      assert.ok(c.light[0] >= 96 && c.light[1] <= 240 && c.light[0] <= c.light[1]);
      assert.ok(!isLiquidFlat(c.floor), `${label}: corridor floor is liquid`);
      // Doors / exit stay theme-wide
      assert.ok(typeof def.doorFace === 'string' && def.doorFace.length <= 8);
      assert.ok(typeof def.exitTex === 'string' && def.exitTex.length <= 8);
      assert.ok(def.corridorCeiling >= 96 && def.corridorCeiling <= 320);

      // Room looks: 3-4 curated looks.
      assert.ok(Array.isArray(def.rooms), `${label}: no room looks`);
      assert.ok(def.rooms.length >= 3 && def.rooms.length <= 4, `${label}: ${def.rooms.length} room looks`);
      const ids = new Set();
      const walls = new Set();
      let hazardLooks = 0;
      for (const look of def.rooms) {
        assert.equal(typeof look.id, 'string');
        assert.ok(look.id.length > 0 && !ids.has(look.id), `${label}: duplicate/empty look id ${look.id}`);
        ids.add(look.id);
        assert.equal(typeof look.name, 'string');
        for (const k of ['wall', 'floor', 'ceiling', 'trim']) {
          assert.equal(typeof look[k], 'string', `${label}/${look.id}: ${k}`);
          assert.ok(look[k].length >= 1 && look[k].length <= 8, `${label}/${look.id}: ${k} length`);
        }
        assert.ok(!walls.has(look.wall), `${label}: duplicate room wall ${look.wall}`);
        walls.add(look.wall);
        assert.notEqual(look.wall, c.wall, `${label}: room look duplicates corridor wall`);
        assert.ok(Array.isArray(look.light) && look.light.length === 2);
        assert.ok(look.light[0] >= 96 && look.light[1] <= 240 && look.light[0] <= look.light[1]);
        assert.ok(Array.isArray(look.ceil) && look.ceil.length === 2);
        assert.ok(look.ceil[0] >= 112 && look.ceil[1] <= 320 && look.ceil[0] <= look.ceil[1]);
        if (look.hazard) {
          hazardLooks++;
          assert.equal(isLiquidFlat(look.floor), true, `${label}/${look.id}: hazard look with non-liquid floor`);
          assert.equal(look.hazard.special, hazardSpecialForFlat(look.floor));
          assert.ok([5, 7].includes(look.hazard.special));
        } else {
          assert.equal(isLiquidFlat(look.floor), false, `${label}/${look.id}: liquid floor in safe look`);
        }
      }
      assert.ok(hazardLooks <= 1, `${label}: ${hazardLooks} hazard looks (max 1)`);
      if (theme === 'toxic') {
        assert.equal(hazardLooks, 1);
        assert.equal(def.rooms.find((l) => l.hazard).hazard.special, 7);
      }
      if (theme === 'hell') {
        assert.equal(hazardLooks, 1);
        assert.equal(def.rooms.find((l) => l.hazard).hazard.special, 5);
      }
      if (theme !== 'toxic' && theme !== 'hell') assert.equal(hazardLooks, 0);
    }
  }
});

function collectCohesion(m, themeDef) {
  const cLook = themeDef.corridor;
  const sectorKind = (id) => m.sectors[id].kind;
  const roomsBySector = new Map(m.rooms.map((r) => [r.sectorId, r]));

  // One-sided wall textures per sector (room/exit/corridor; doors use DOORTRAK).
  const wallTextures = new Map();
  for (const ld of m.linedefs) {
    if (ld.back !== -1) continue;
    if (ld.kind !== 'wall') continue; // exit switch wall is a separate override
    const sid = m.sidedefs[ld.front].sector;
    const kind = sectorKind(sid);
    if (kind === 'door') continue;
    if (!wallTextures.has(sid)) wallTextures.set(sid, new Set());
    wallTextures.get(sid).add(m.sidedefs[ld.front].middle);
  }

  // Match every room sector to exactly one curated look.
  const roomLook = new Map();
  for (const r of m.rooms) {
    const sid = r.sectorId;
    const sec = m.sectors[sid];
    const walls = wallTextures.get(sid);
    assert.ok(walls && walls.size > 0, `room ${r.id} has no one-sided walls`);
    assert.equal(walls.size, 1, `room ${r.id} has multiple wall textures: ${[...walls].join(',')}`);
    const [wall] = walls;
    const matches = themeDef.rooms.filter(
      (l) => l.wall === wall && l.floor === sec.floorFlat && l.ceiling === sec.ceilingFlat
    );
    assert.equal(matches.length, 1, `room ${r.id} (${wall}/${sec.floorFlat}/${sec.ceilingFlat}) matches ${matches.length} looks`);
    const look = matches[0];
    assert.equal(sec.special, look.hazard ? look.hazard.special : 0, `room ${r.id} special`);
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
  // Door sectors share corridor flats/light, floor==ceiling==0, safe.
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
    const fCorr = fs.kind === 'corridor';
    const bCorr = bs.kind === 'corridor';
    let trim;
    if (fCorr && bCorr) trim = cLook.trim;
    else if (!fCorr && !bCorr) trim = roomLook.get(fsd.sector < bsd.sector ? fsd.sector : bsd.sector).trim;
    else trim = fCorr ? roomLook.get(bsd.sector).trim : roomLook.get(fsd.sector).trim;
    const expUpper = fs.ceiling !== bs.ceiling ? trim : '-';
    const expLower = fs.floor !== bs.floor ? trim : '-';
    assert.equal(fsd.upper, expUpper, `portal ${ld.v1}->${ld.v2} front upper`);
    assert.equal(bsd.upper, expUpper, `portal ${ld.v1}->${ld.v2} back upper`);
    assert.equal(fsd.lower, expLower, `portal ${ld.v1}->${ld.v2} front lower`);
    assert.equal(bsd.lower, expLower, `portal ${ld.v1}->${ld.v2} back lower`);
    assert.equal(fsd.middle, '-');
    assert.equal(bsd.middle, '-');
  }

  return { roomLook, cLook };
}

test('generated levels are cohesive: one wall/look per room, uniform corridors, look trims, fair hazards + suits', () => {
  let hazardRoomTotal = 0;
  let suitTotal = 0;
  let levelsWithHazard = 0;
  for (const game of GAME_IDS) {
    for (const theme of THEME_IDS) {
      const themeDef = getThemeDef(theme, game);
      const lookCount = themeDef.rooms.length;
      const hazardLook = themeDef.rooms.find((l) => l.hazard) || null;
      for (const size of SIZES) {
        for (const seed of [7, 1234]) {
          for (const keys of [false, true]) {
            const m = generateLevel({ seed, game, theme, size, monsters: 'medium', keys });
            const label = `${game}/${theme}/${size}/${seed}/${keys}`;
            const { roomLook } = collectCohesion(m, themeDef);

            // Spread: every safe look appears when there are enough rooms.
            const usedIds = new Set([...roomLook.values()].map((l) => l.id));
            if (m.rooms.length >= lookCount) {
              for (const look of themeDef.rooms) {
                if (!look.hazard) assert.ok(usedIds.has(look.id), `${label}: safe look ${look.id} unused`);
              }
            }
            const minDistinct = Math.min(m.rooms.length, lookCount) - (hazardLook ? 1 : 0);
            assert.ok(usedIds.size >= Math.max(1, minDistinct), `${label}: only ${usedIds.size} looks used (${[...usedIds]})`);

            // Start and exit rooms are safe.
            for (const [role, roomId] of [
              ['start', m.progression.start.roomId],
              ['exit', m.progression.exit.roomId],
            ]) {
              const room = m.rooms.find((r) => r.id === roomId);
              const sec = m.sectors[room.sectorId];
              assert.equal(sec.special, 0, `${label}: ${role} room has special ${sec.special}`);
              assert.equal(isLiquidFlat(sec.floorFlat), false, `${label}: ${role} room floor is liquid`);
              assert.equal(roomLook.get(room.sectorId).hazard, undefined, `${label}: ${role} room hazard look`);
            }

            // Hazard invariants for every sector.
            for (const s of m.sectors) {
              assert.ok([0, 5, 7].includes(s.special), `${label}: sector ${s.id} special ${s.special}`);
              const liquid = isLiquidFlat(s.floorFlat);
              if (liquid) {
                assert.equal(s.special, hazardSpecialForFlat(s.floorFlat), `${label}: sector ${s.id} liquid special`);
                assert.equal(s.kind, 'room', `${label}: liquid in ${s.kind} sector`);
              } else {
                assert.equal(s.special, 0, `${label}: non-liquid sector ${s.id} special ${s.special}`);
              }
              if (s.kind === 'corridor' || s.kind === 'door') {
                assert.equal(s.special, 0);
                assert.equal(liquid, false);
              }
            }

            // Hazard rooms have exactly one radiation suit (2024) inside; no
            // suits leak into safe rooms.
            const cellSize = m.cellSize;
            let hazardRoomsHere = 0;
            const hazardRoomIds = new Set();
            for (const r of m.rooms) {
              const sec = m.sectors[r.sectorId];
              if (sec.special === 5 || sec.special === 7) {
                hazardRoomsHere++;
                hazardRoomIds.add(r.id);
                assert.equal(isLiquidFlat(sec.floorFlat), true);
                const look = roomLook.get(r.sectorId);
                assert.ok(look.hazard, `${label}: hazard sector in safe look`);
                assert.equal(look.hazard.special, sec.special);
                const x0 = m.bounds.minX + r.gx * cellSize;
                const x1 = x0 + r.gw * cellSize;
                const y0 = m.bounds.minY + r.gy * cellSize;
                const y1 = y0 + r.gh * cellSize;
                const suits = m.things.filter(
                  (t) => t.type === 2024 && t.x >= x0 && t.x < x1 && t.y >= y0 && t.y < y1
                );
                assert.equal(suits.length, 1, `${label}: hazard room ${r.id} suits ${suits.length}`);
                assert.equal(suits[0].kind, 'item');
                assert.equal(suits[0].label, 'Radiation suit');
                // suit sits on a valid room cell >= 24 from walls
                assert.ok(suits[0].x - x0 >= 24 && x1 - suits[0].x >= 24);
                assert.ok(suits[0].y - y0 >= 24 && y1 - suits[0].y >= 24);
              }
            }
            const allSuits = m.things.filter((t) => t.type === 2024);
            assert.equal(allSuits.length, hazardRoomsHere, `${label}: total suits != hazard rooms`);
            suitTotal += allSuits.length;
            hazardRoomTotal += hazardRoomsHere;
            if (hazardRoomsHere > 0) levelsWithHazard++;

            // Suits count in stats.items (non player/monster/key things).
            assert.equal(
              m.stats.items,
              m.things.filter((t) => !['player', 'monster', 'key'].includes(t.kind)).length
            );
          }
        }
      }
    }
  }
  assert.ok(levelsWithHazard >= 40, `only ${levelsWithHazard} levels had hazards`);
  assert.ok(hazardRoomTotal === suitTotal && hazardRoomTotal > 0);
});
