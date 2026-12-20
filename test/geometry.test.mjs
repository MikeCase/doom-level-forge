import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, normalizeParams } from '../src/generator.js';
import { checkModel } from '../src/validate.js';
import { sampleParams, sampleLinedefSides, cellAt, sectorAt } from './helpers.mjs';

const PARAMS = sampleParams();

test('model passes internal self-checks across themes and sizes', () => {
  for (const p of PARAMS) {
    const model = generateLevel(p);
    const errors = checkModel(model);
    assert.deepEqual(errors, [], `${p.theme}/${p.size}/${p.seed}: ${errors.join('; ')}`);
  }
});

test('grid dimensions, bounds, room counts and dimensions match size rules', () => {
  const rules = {
    small: { w: 32, h: 32, rooms: [5, 8], dim: [3, 7] },
    medium: { w: 48, h: 48, rooms: [8, 13], dim: [3, 9] },
    large: { w: 64, h: 64, rooms: [12, 20], dim: [4, 11] },
  };
  for (const p of PARAMS) {
    const m = generateLevel(p);
    const r = rules[p.size];
    assert.equal(m.grid.width, r.w);
    assert.equal(m.grid.height, r.h);
    assert.equal(m.grid.cells.length, r.w * r.h);
    assert.equal(m.cellSize, 64);
    assert.equal(m.bounds.minX, -(r.w * 64) / 2);
    assert.equal(m.bounds.minY, -(r.h * 64) / 2);
    assert.equal(m.bounds.maxX, -m.bounds.minX);
    assert.equal(m.bounds.maxY, -m.bounds.minY);
    assert.ok(m.rooms.length >= r.rooms[0] && m.rooms.length <= r.rooms[1], `rooms ${m.rooms.length}`);
    for (const room of m.rooms) {
      assert.ok(room.gw >= r.dim[0] && room.gw <= r.dim[1]);
      assert.ok(room.gh >= r.dim[0] && room.gh <= r.dim[1]);
      assert.ok(room.gx >= 0 && room.gx + room.gw <= r.w);
      assert.ok(room.gy >= 0 && room.gy + room.gh <= r.h);
      assert.equal(room.floor, m.sectors[room.sectorId].floor);
      assert.equal(room.ceiling, m.sectors[room.sectorId].ceiling);
      assert.equal(room.light, m.sectors[room.sectorId].light);
      assert.equal(room.centerX, m.bounds.minX + (room.gx + room.gw / 2) * 64);
      assert.equal(room.centerY, m.bounds.minY + (room.gy + room.gh / 2) * 64);
    }
    // rooms do not overlap and keep a >= 2 cell gap
    for (let i = 0; i < m.rooms.length; i++) {
      for (let j = i + 1; j < m.rooms.length; j++) {
        const a = m.rooms[i];
        const b = m.rooms[j];
        const gapX = Math.max(a.gx - (b.gx + b.gw), b.gx - (a.gx + a.gw));
        const gapY = Math.max(a.gy - (b.gy + b.gh), b.gy - (a.gy + a.gh));
        assert.ok(gapX >= 2 || gapY >= 2, `rooms ${i},${j} too close`);
      }
    }
  }
});

test('vertex welding: unique integer coordinates within i16 range', () => {
  for (const p of PARAMS) {
    const m = generateLevel(p);
    const seen = new Set();
    for (const v of m.vertices) {
      assert.ok(Number.isInteger(v.x) && Number.isInteger(v.y), 'non-integer vertex');
      assert.ok(v.x >= -32768 && v.x <= 32767 && v.y >= -32768 && v.y <= 32767);
      assert.ok(v.x >= m.bounds.minX && v.x <= m.bounds.maxX);
      assert.ok(v.y >= m.bounds.minY && v.y <= m.bounds.maxY);
      const key = `${v.x},${v.y}`;
      assert.ok(!seen.has(key), `duplicate welded vertex ${key}`);
      seen.add(key);
    }
    for (const s of m.sectors) {
      assert.ok(s.floor >= -32768 && s.floor <= 32767);
      assert.ok(s.ceiling >= -32768 && s.ceiling <= 32767);
    }
  }
});

test('linedefs: non-zero length, valid indices, flag consistency, front/back side sampling', () => {
  for (const p of PARAMS) {
    const m = generateLevel(p);
    m.linedefs.forEach((ld, i) => {
      const a = m.vertices[ld.v1];
      const b = m.vertices[ld.v2];
      assert.ok(a && b, `linedef ${i} bad vertex`);
      assert.ok(!(a.x === b.x && a.y === b.y), `linedef ${i} zero length`);
      assert.ok(ld.front >= 0 && ld.front < m.sidedefs.length);
      assert.equal(m.sidedefs[ld.front].sector >= 0, true);
      if (ld.back === -1) {
        assert.equal(ld.flags & 1, 1, `one-sided linedef ${i} missing blocking flag`);
        assert.equal(ld.flags & 4, 0);
      } else {
        assert.ok(ld.back >= 0 && ld.back < m.sidedefs.length);
        assert.equal(ld.flags & 4, 4, `two-sided linedef ${i} missing two-sided flag`);
        assert.equal(ld.flags & 1, 0);
        assert.notEqual(m.sidedefs[ld.front].sector, m.sidedefs[ld.back].sector);
      }
      // Sampling both sides against the grid
      const samples = sampleLinedefSides(m, ld);
      const frontSector = m.sidedefs[ld.front].sector;
      const backSector = ld.back === -1 ? -1 : m.sidedefs[ld.back].sector;
      for (const s of samples) {
        assert.equal(
          s.right,
          frontSector,
          `linedef ${i} (kind ${ld.kind}) right side sector ${s.right} != front ${frontSector}`
        );
        assert.equal(
          s.left,
          backSector,
          `linedef ${i} (kind ${ld.kind}) left side sector ${s.left} != back ${backSector}`
        );
      }
    });
  }
});

test('no linedefs between cells of the same sector; every boundary edge is covered', () => {
  for (const p of PARAMS) {
    const m = generateLevel(p);
    const { width: W, height: H, cells } = m.grid;
    // Count expected boundary edges vs linedef length coverage: total linedef
    // length (in cells) equals number of cell edges on sector boundaries.
    let expectedEdges = 0;
    for (let gy = 0; gy < H; gy++) {
      for (let gx = 0; gx < W; gx++) {
        const s = cells[gy * W + gx];
        if (s < 0) continue;
        const ns = [
          gy + 1 < H ? cells[(gy + 1) * W + gx] : -1,
          gy > 0 ? cells[(gy - 1) * W + gx] : -1,
          gx + 1 < W ? cells[gy * W + gx + 1] : -1,
          gx > 0 ? cells[gy * W + gx - 1] : -1,
        ];
        for (const t of ns) {
          if (t !== s && (t < 0 || s < t)) expectedEdges++;
        }
      }
    }
    let linedefCells = 0;
    for (const ld of m.linedefs) {
      const a = m.vertices[ld.v1];
      const b = m.vertices[ld.v2];
      const len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      assert.equal(len % 64, 0, 'linedef not axis aligned on grid');
      linedefCells += len / 64;
    }
    assert.equal(linedefCells, expectedEdges, 'boundary coverage mismatch');
    // Every two-sided linedef borders two distinct sectors; no same-sector sides
    for (const ld of m.linedefs) {
      if (ld.back === -1) continue;
      assert.notEqual(m.sidedefs[ld.front].sector, m.sidedefs[ld.back].sector);
    }
  }
});

test('sectors are closed, contiguous, referenced, and every non-door sector has sane heights', () => {
  for (const p of PARAMS) {
    const m = generateLevel(p);
    const { width: W, height: H, cells } = m.grid;
    const cellsBySector = new Map();
    for (let i = 0; i < cells.length; i++) {
      const s = cells[i];
      if (s < 0) continue;
      if (!cellsBySector.has(s)) cellsBySector.set(s, []);
      cellsBySector.get(s).push(i);
    }
    assert.equal(cellsBySector.size, m.sectors.length, 'orphan or missing sectors');
    // Each sector's cells form one 4-connected region
    for (const [sid, list] of cellsBySector) {
      const set = new Set(list);
      const seen = new Set([list[0]]);
      const q = [list[0]];
      while (q.length) {
        const cur = q.pop();
        const gx = cur % W;
        const gy = Math.floor(cur / W);
        for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (set.has(ni) && !seen.has(ni)) {
            seen.add(ni);
            q.push(ni);
          }
        }
      }
      assert.equal(seen.size, list.length, `sector ${sid} cells not contiguous`);
    }
    for (const s of m.sectors) {
      if (s.kind === 'door') {
        assert.equal(s.ceiling, s.floor);
      } else {
        assert.ok(s.floor < s.ceiling);
        assert.ok(s.ceiling >= 96 && s.ceiling <= 320, `ceiling ${s.ceiling}`);
        assert.ok(s.floor >= -16 && s.floor <= 16, `floor ${s.floor}`);
      }
      assert.ok(s.light >= 96 && s.light <= 240, `light ${s.light}`);
    }
    // Every non-void cell is reachable from the player start when doors are
    // treated as open (the whole map is one connected playable space).
    const startIdx = cellAt(m, m.progression.start.x, m.progression.start.y);
    const seen = new Set([startIdx]);
    const q = [startIdx];
    while (q.length) {
      const cur = q.pop();
      const gx = cur % W;
      const gy = Math.floor(cur / W);
      for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (cells[ni] >= 0 && !seen.has(ni)) {
          seen.add(ni);
          q.push(ni);
        }
      }
    }
    let nonVoid = 0;
    for (const c of cells) if (c >= 0) nonVoid++;
    assert.equal(seen.size, nonVoid, 'map has unreachable cells');
  }
});

test('door, lock and exit wiring', () => {
  for (const keys of [false, true]) {
    for (const p of sampleParams({ quick: true })) {
      const m = generateLevel({ ...p, keys, seed: keys ? 99 : p.seed });
      const doorSectors = m.sectors.filter((s) => s.kind === 'door');
      assert.ok(doorSectors.length >= 1, 'expected at least one door sector');
      const doorBoundaries = new Map(); // door sector -> linedefs
      for (const s of doorSectors) doorBoundaries.set(s.id, []);
      for (const ld of m.linedefs) {
        if (ld.back === -1) continue;
        const fs = m.sidedefs[ld.front].sector;
        const bs = m.sidedefs[ld.back].sector;
        const doorId = [fs, bs].find((id) => m.sectors[id].kind === 'door');
        if (doorId !== undefined) doorBoundaries.get(doorId).push(ld);
      }
      for (const s of doorSectors) {
        assert.equal(s.ceiling, s.floor, 'door sector ceiling != floor');
        const bounds = doorBoundaries.get(s.id);
        assert.equal(bounds.length, 2, `door sector ${s.id} boundary count`);
        // door cell has exactly two open (non-void) neighbours
        const cellIdx = m.grid.cells.findIndex((c) => c === s.id);
        const gx = cellIdx % m.grid.width;
        const gy = Math.floor(cellIdx / m.grid.width);
        let openNeighbours = 0;
        for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= m.grid.width || ny >= m.grid.height) continue;
          const nb = m.grid.cells[ny * m.grid.width + nx];
          if (nb >= 0) {
            openNeighbours++;
            assert.notEqual(m.sectors[nb].kind, 'door');
          }
        }
        assert.equal(openNeighbours, 2, 'door must sit in a straight corridor cell');
        for (const ld of bounds) {
          const lock = s.kind === 'door' && [1, 26, 27, 28].includes(ld.special);
          assert.ok(lock, `door boundary special ${ld.special}`);
          assert.ok(ld.kind === 'door' || ld.kind === 'locked');
          const fs = m.sidedefs[ld.front].sector;
          const bs = m.sidedefs[ld.back].sector;
          // open (non-door) sidedef is the opposite of the door side
          const openSd = m.sectors[fs].kind === 'door' ? m.sidedefs[ld.back] : m.sidedefs[ld.front];
          assert.ok(openSd.upper && openSd.upper !== '-', 'door face upper texture missing');
          if (ld.kind === 'locked') {
            assert.ok(['blue', 'yellow', 'red'].includes(ld.lock));
            const expected = { blue: 26, yellow: 27, red: 28 }[ld.lock];
            assert.equal(ld.special, expected);
            const expectedTex = { blue: 'DOORBLU', yellow: 'DOORYEL', red: 'DOORRED' }[ld.lock];
            assert.equal(openSd.upper, expectedTex);
          } else {
            assert.equal(ld.special, 1);
            assert.equal(ld.lock, null);
            assert.notEqual(openSd.upper, '-');
            assert.notEqual(openSd.upper, 'DOORBLU');
          }
        }
        // door cell side walls carry DOORTRAK
        let sideWalls = 0;
        m.linedefs.forEach((ld) => {
          if (ld.back !== -1) return;
          if (m.sidedefs[ld.front].sector !== s.id) return;
          sideWalls++;
          assert.equal(m.sidedefs[ld.front].middle, 'DOORTRAK');
        });
        assert.equal(sideWalls, 2, 'door cell should have two DOORTRAK side walls');
      }
      // exit
      const exitLinedefs = m.linedefs.filter((ld) => ld.kind === 'exit');
      assert.equal(exitLinedefs.length, 1);
      const ex = exitLinedefs[0];
      assert.equal(ex.special, 11);
      assert.equal(ex.back, -1);
      assert.equal(ex.flags & 1, 1);
      const exitRoom = m.rooms.find((r) => r.id === m.progression.exit.roomId);
      assert.ok(exitRoom);
      assert.equal(m.progression.exit.sectorId, exitRoom.sectorId);
      assert.equal(m.sectors[exitRoom.sectorId].kind, 'exit');
      assert.equal(m.sidedefs[ex.front].sector, exitRoom.sectorId);
      assert.ok(m.sidedefs[ex.front].middle.startsWith('SW1'), 'exit switch texture');
      const a = m.vertices[ex.v1];
      const b = m.vertices[ex.v2];
      assert.equal(m.progression.exit.x, Math.round((a.x + b.x) / 2));
      assert.equal(m.progression.exit.y, Math.round((a.y + b.y) / 2));
      // exit wall must be drawn: sample inside the exit room on the right side
      for (const smp of sampleLinedefSides(m, ex)) {
        assert.equal(smp.right, exitRoom.sectorId);
        assert.equal(smp.left, -1);
      }
      if (!keys) {
        assert.equal(m.linedefs.filter((ld) => ld.kind === 'locked').length, 0);
        assert.equal(m.progression.keys.length, 0);
      } else {
        assert.ok(m.progression.keys.length >= 1 && m.progression.keys.length <= 3);
      }
    }
  }
});


test('geometry invariants hold for classic targets (doom1/ultimate) too', () => {
  for (const game of ['doom1', 'ultimate']) {
    for (const theme of ['tech', 'toxic', 'brick', 'marble', 'hell']) {
      for (const size of ['small', 'medium', 'large']) {
        const m = generateLevel({ seed: 7, game, theme, size, monsters: 'medium', keys: true });
        const errors = checkModel(m);
        assert.deepEqual(errors, [], `${game}/${theme}/${size}: ${errors.join('; ')}`);
        for (const ld of m.linedefs) {
          const frontSector = m.sidedefs[ld.front].sector;
          const backSector = ld.back === -1 ? -1 : m.sidedefs[ld.back].sector;
          for (const smp of sampleLinedefSides(m, ld)) {
            assert.equal(smp.right, frontSector);
            assert.equal(smp.left, backSector);
          }
        }
      }
    }
  }
});
