import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../src/generator.js';
import { checkModel } from '../src/validate.js';
import { sampleParams, sampleLinedefSides, cellAt } from './helpers.mjs';
import { getThemeDef } from '../src/params.js';

const PARAMS = sampleParams();
const DIRS = [[0, 1], [1, 0], [-1, 0], [0, -1]];

const DOOR_FACE_BY_THEME = {
  tech: 'BIGDOOR1',
  toxic: 'BIGDOOR4',
  brick: 'BIGDOOR2',
  marble: 'BIGDOOR5',
  hell: 'BIGDOOR3',
};
const LOCK_FACE = { blue: 'DOORBLU', yellow: 'DOORYEL', red: 'DOORRED' };
const LOCK_SPECIAL = { blue: 26, yellow: 27, red: 28 };

function linedefLen(m, ld) {
  const a = m.vertices[ld.v1];
  const b = m.vertices[ld.v2];
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function openNeighbors(m, idx) {
  const { width: W, height: H, cells } = m.grid;
  const gx = idx % W;
  const gy = Math.floor(idx / W);
  const out = [];
  for (const [dx, dy] of DIRS) {
    const nx = gx + dx;
    const ny = gy + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const ni = ny * W + nx;
    if (cells[ni] >= 0) out.push({ idx: ni, dx, dy, sector: cells[ni] });
  }
  return out;
}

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
    const sectorKind = (id) => m.sectors[id].kind;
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
          if (t === s) continue;
          if (t < 0) {
            expectedEdges++;
          } else if (sectorKind(s) === 'door' || sectorKind(t) === 'door') {
            // one boundary edge is emitted per cell pair, from the open side
            if (sectorKind(s) !== 'door') expectedEdges++;
          } else if (s < t) {
            expectedEdges++;
          }
        }
      }
    }
    let linedefCells = 0;
    for (const ld of m.linedefs) {
      const len = linedefLen(m, ld);
      assert.equal(len % 64, 0, 'linedef not axis aligned on grid');
      linedefCells += len / 64;
    }
    assert.equal(linedefCells, expectedEdges, 'boundary coverage mismatch');
    for (const ld of m.linedefs) {
      if (ld.back === -1) continue;
      assert.notEqual(m.sidedefs[ld.front].sector, m.sidedefs[ld.back].sector);
    }
  }
});

function connectedComponentCount(W, H, list) {
  const set = new Set(list);
  const seen = new Set();
  let comps = 0;
  for (const start of list) {
    if (seen.has(start)) continue;
    comps++;
    const q = [start];
    seen.add(start);
    while (q.length) {
      const cur = q.pop();
      const gx = cur % W;
      const gy = Math.floor(cur / W);
      for (const [dx, dy] of DIRS) {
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
  }
  return comps;
}

test('sectors are closed, referenced, sane; non-corridor sectors are contiguous', () => {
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

    // Doors adjacent to each corridor sector (for the corridor split bound).
    const doorsTouching = new Map();
    m.linedefs.forEach((ld) => {
      if (ld.back === -1) return;
      const fs = m.sidedefs[ld.front].sector;
      const bs = m.sidedefs[ld.back].sector;
      if (m.sectors[fs].kind === 'corridor' && m.sectors[bs].kind === 'door') {
        if (!doorsTouching.has(fs)) doorsTouching.set(fs, new Set());
        doorsTouching.get(fs).add(bs);
      }
    });

    for (const [sid, list] of cellsBySector) {
      const comps = connectedComponentCount(W, H, list);
      if (m.sectors[sid].kind === 'corridor') {
        // A corridor run may be split into at most 1 + (# adjacent doors)
        // pieces when door slices are cut out of it.
        const allowed = 1 + (doorsTouching.get(sid) ? doorsTouching.get(sid).size : 0);
        assert.ok(
          comps <= allowed,
          `corridor sector ${sid} split into ${comps} pieces (allowed ${allowed})`
        );
      } else {
        assert.equal(comps, 1, `sector ${sid} (${m.sectors[sid].kind}) cells not contiguous`);
      }
    }
    for (const s of m.sectors) {
      if (s.kind === 'door') {
        assert.equal(s.ceiling, s.floor);
      } else {
        assert.ok(s.floor < s.ceiling);
        assert.ok(s.ceiling >= 96 && s.ceiling <= 320, `ceiling ${s.ceiling}`);
        if (s.kind === 'pool') {
          assert.ok(s.floor >= -32 && s.floor <= 0, `pool floor ${s.floor}`);
        } else {
          assert.ok(s.floor >= -16 && s.floor <= 16, `floor ${s.floor}`);
        }
      }
      assert.ok(s.light >= 96 && s.light <= 240, `light ${s.light}`);
    }
    // Every non-void cell is reachable when doors are open.
    const startIdx = cellAt(m, m.progression.start.x, m.progression.start.y);
    const seen = new Set([startIdx]);
    const q = [startIdx];
    while (q.length) {
      const cur = q.pop();
      const gx = cur % W;
      const gy = Math.floor(cur / W);
      for (const [dx, dy] of DIRS) {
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

test('corridors are 2 cells wide: no 1-cell bottlenecks, full-width room openings', () => {
  for (const p of PARAMS) {
    const m = generateLevel(p);
    const { width: W, height: H, cells } = m.grid;

    // Every open cell has at least 2 open 4-neighbours.
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] < 0) continue;
      const ns = openNeighbors(m, i);
      assert.ok(ns.length >= 2, `cell ${i % W},${Math.floor(i / W)} has only ${ns.length} open neighbours`);
    }

    // No articulation cell: removing any single open cell leaves the whole
    // open-cell graph connected (no 1-cell-wide bottleneck anywhere).
    // Tarjan articulation-point search on the open-cell graph.
    {
      const N = W * H;
      const disc = new Int32Array(N).fill(-1);
      const low = new Int32Array(N);
      const parent = new Int32Array(N).fill(-1);
      let timer = 0;
      let cut = -1;
      const stack = [];
      function dfs(u) {
        disc[u] = low[u] = timer++;
        let children = 0;
        const ux = u % W;
        const uy = Math.floor(u / W);
        for (const [dx, dy] of DIRS) {
          const nx = ux + dx;
          const ny = uy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const v = ny * W + nx;
          if (cells[v] < 0) continue;
          if (disc[v] === -1) {
            parent[v] = u;
            children++;
            stack.push(v);
            dfs(v);
            low[u] = Math.min(low[u], low[v]);
            if (parent[u] === -1 && children > 1) cut = u;
            if (parent[u] !== -1 && low[v] >= disc[u]) cut = u;
          } else if (v !== parent[u]) {
            low[u] = Math.min(low[u], disc[v]);
          }
        }
      }
      for (let i = 0; i < N; i++) {
        if (cells[i] >= 0 && disc[i] === -1) dfs(i);
      }
      assert.equal(cut, -1, `cell ${cut % W},${Math.floor(cut / W)} is a 1-cell bottleneck`);
    }

    // Every room<->corridor boundary opening is >= 2 contiguous cells wide,
    // and every room has at least one opening.
    const openingRuns = new Map();
    const roomOpenings = new Map();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const s = cells[y * W + x];
        if (s < 0) continue;
        const kind = m.sectors[s].kind;
        if (kind !== 'room' && kind !== 'exit') continue;
        for (const [dx, dy] of DIRS) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const t = cells[ny * W + nx];
          if (t < 0 || m.sectors[t].kind !== 'corridor') continue;
          const axis = dx === 0 ? 'h' : 'v';
          const fixed = axis === 'h' ? Math.min(y, ny) : Math.min(x, nx);
          const pos = axis === 'h' ? x : y;
          const key = `${axis}|${fixed}|${s}|${t}`;
          if (!openingRuns.has(key)) openingRuns.set(key, []);
          openingRuns.get(key).push(pos);
          roomOpenings.set(s, (roomOpenings.get(s) || 0) + 1);
        }
      }
    }
    for (const [key, arr] of openingRuns) {
      arr.sort((a, b) => a - b);
      let run = 1;
      for (let i = 1; i <= arr.length; i++) {
        if (i < arr.length && arr[i] === arr[i - 1] + 1) {
          run++;
          continue;
        }
        assert.ok(run >= 2, `room opening ${key} is only ${run} cell(s) wide`);
        run = 1;
      }
    }
    for (const r of m.rooms) {
      assert.ok((roomOpenings.get(r.sectorId) || 0) >= 2, `room ${r.id} has no full-width opening`);
    }
  }
});

test('doors: 128-wide slices, vanilla front/back convention, matching specials and faces', () => {
  for (const keys of [false, true]) {
    for (const p of sampleParams({ quick: true })) {
      const m = generateLevel({ ...p, keys, seed: keys ? 99 : p.seed });
      const doorSectors = m.sectors.filter((s) => s.kind === 'door');
      assert.ok(doorSectors.length >= 1, 'expected at least one door sector');

      // Every door/locked linedef obeys the vanilla convention.
      const doorLinedefs = m.linedefs.filter((ld) => ld.kind === 'door' || ld.kind === 'locked');
      assert.ok(doorLinedefs.length >= 2);
      for (const ld of doorLinedefs) {
        const i = m.linedefs.indexOf(ld);
        assert.notEqual(ld.back, -1, `door linedef ${i} one-sided`);
        assert.equal(ld.flags & 4, 4);
        assert.equal(ld.flags & 1, 0);
        const fsd = m.sidedefs[ld.front];
        const bsd = m.sidedefs[ld.back];
        const fs = m.sectors[fsd.sector];
        const bs = m.sectors[bsd.sector];
        // back sector is the door sector (closed door), front is the open sector
        assert.equal(bs.kind, 'door', `door linedef ${i}: back sector is not a door`);
        assert.equal(bs.ceiling, bs.floor, `door linedef ${i}: back door not closed`);
        assert.notEqual(fs.kind, 'door', `door linedef ${i}: front sector must be open`);
        assert.equal(fsd.upper !== '-' && !!fsd.upper, true, `door linedef ${i}: front upper missing`);
        assert.equal(bsd.upper, '-', `door linedef ${i}: back upper must be '-'`);
        assert.equal(fsd.lower, '-');
        assert.equal(fsd.middle, '-');
        assert.equal(bsd.lower, '-');
        assert.equal(bsd.middle, '-');
        // 128 units wide so 128-wide door textures are not clipped
        assert.equal(linedefLen(m, ld), 128, `door linedef ${i}: width != 128`);
        if (ld.kind === 'locked') {
          assert.ok(['blue', 'yellow', 'red'].includes(ld.lock));
          assert.equal(ld.special, LOCK_SPECIAL[ld.lock]);
          assert.equal(fsd.upper, LOCK_FACE[ld.lock]);
        } else {
          assert.equal(ld.special, 1);
          assert.equal(ld.lock, null);
          assert.equal(fsd.upper, DOOR_FACE_BY_THEME[p.theme]);
        }
      }

      // Per door sector: 2 cells, 2 boundary linedefs on opposite sides
      // (128 wide), 2 DOORTRAK jamb walls, same-sector neighbours on both sides.
      for (const d of doorSectors) {
        assert.equal(d.ceiling, d.floor, 'door sector ceiling != floor');
        assert.equal(d.floor, 0, 'door on a height change');
        const dCells = [];
        for (let i = 0; i < m.grid.cells.length; i++) if (m.grid.cells[i] === d.id) dCells.push(i);
        assert.equal(dCells.length, 2, `door sector ${d.id} cell count`);
        const [c1, c2] = dCells;
        const x1 = c1 % m.grid.width;
        const y1 = Math.floor(c1 / m.grid.width);
        const x2 = c2 % m.grid.width;
        const y2 = Math.floor(c2 / m.grid.width);
        const manhattan = Math.abs(x1 - x2) + Math.abs(y1 - y2);
        assert.equal(manhattan, 1, `door sector ${d.id} cells not adjacent`);
        const horizontalSlice = y1 === y2; // two cols in one row; corridor runs vertically
        const secret = m.linedefs.some(
          (ld) => ld.kind === 'secret-door' && ld.back !== -1 && m.sidedefs[ld.back].sector === d.id
        );
        // Neighbours along the corridor on both sides must be the same open
        // corridor sector (normal doors) or corridor + secret chamber (hidden
        // secret doors).
        let negSector = null;
        let posSector = null;
        const sideKinds = new Set();
        for (const c of dCells) {
          const cx = c % m.grid.width;
          const cy = Math.floor(c / m.grid.width);
          const along = horizontalSlice ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
          const across = horizontalSlice ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
          const ns = openNeighbors(m, c);
          for (const n of ns) {
            const isAlong = along.some(([dx, dy]) => dx === n.dx && dy === n.dy);
            const isAcross = across.some(([dx, dy]) => dx === n.dx && dy === n.dy);
            assert.ok(isAlong || isAcross, `door cell ${cx},${cy} has diagonal/side open neighbour`);
            if (isAcross) {
              assert.equal(n.idx, c === c1 ? c2 : c1, 'door slice cells must touch across');
            } else {
              const s = m.sectors[n.sector];
              sideKinds.add(s.kind);
              if (!secret) {
                assert.equal(s.kind, 'corridor', `door neighbour ${n.sector} is not corridor`);
              } else {
                assert.ok(s.kind === 'corridor' || s.kind === 'secret', `secret door neighbour ${s.kind}`);
              }
              const isNeg = (n.dx < 0 || n.dy < 0);
              if (isNeg) {
                if (negSector === null) negSector = n.sector;
                else assert.equal(negSector, n.sector, `door ${d.id}: negative side split sectors`);
              } else {
                if (posSector === null) posSector = n.sector;
                else assert.equal(posSector, n.sector, `door ${d.id}: positive side split sectors`);
              }
            }
          }
        }
        assert.notEqual(negSector, null);
        assert.notEqual(posSector, null);
        if (secret) {
          assert.deepEqual([...sideKinds].sort(), ['corridor', 'secret'], 'secret door joins corridor + chamber');
        }

        const bounds = [];
        const jambs = [];
        m.linedefs.forEach((ld) => {
          if (ld.back === -1) {
            if (m.sidedefs[ld.front].sector === d.id) jambs.push(ld);
          } else {
            const fs = m.sidedefs[ld.front].sector;
            const bs = m.sidedefs[ld.back].sector;
            if (fs === d.id || bs === d.id) bounds.push(ld);
          }
        });
        assert.equal(bounds.length, 2, `door sector ${d.id} boundary count`);
        assert.equal(jambs.length, 2, `door sector ${d.id} DOORTRAK jamb count`);
        const corridorWall = getThemeDef(p.theme, p.game).corridor.wall;
        for (const ld of bounds) {
          assert.equal(m.sidedefs[ld.back].sector, d.id, 'door must be on back');
          assert.equal(linedefLen(m, ld), 128);
          if (secret) {
            assert.equal(ld.kind, 'secret-door');
            assert.equal(ld.special, 1);
            assert.equal(ld.lock, null);
            assert.equal(m.sidedefs[ld.front].upper, corridorWall, 'hidden door face = corridor wall');
            assert.equal(m.sidedefs[ld.back].upper, '-');
            assert.ok(['corridor', 'secret'].includes(m.sectors[m.sidedefs[ld.front].sector].kind));
          } else {
            assert.ok(ld.kind === 'door' || ld.kind === 'locked');
            assert.ok([1, 26, 27, 28].includes(ld.special));
          }
        }
        const b0 = m.vertices[bounds[0].v1];
        const b1 = m.vertices[bounds[1].v1];
        if (horizontalSlice) {
          // boundary lines are horizontal, separated by one cell in y
          assert.equal(Math.abs(b0.y - b1.y), 64, 'door slice depth must be one cell');
        } else {
          assert.equal(Math.abs(b0.x - b1.x), 64, 'door slice depth must be one cell');
        }
        for (const ld of jambs) {
          assert.equal(m.sidedefs[ld.front].middle, 'DOORTRAK');
          assert.equal(linedefLen(m, ld), 64, 'door jamb wall should be one cell deep');
          assert.ok(ld.special === 0);
          assert.equal(ld.flags, 17, 'DOORTRAK jamb: ML_BLOCKING | ML_DONTPEGBOTTOM');
        }
      }

      // Locked / key wiring.
      const lockedLinedefs = m.linedefs.filter((ld) => ld.kind === 'locked');
      if (!keys) {
        assert.equal(lockedLinedefs.length, 0);
        assert.equal(m.progression.keys.length, 0);
      } else {
        assert.ok(m.progression.keys.length >= 1 && m.progression.keys.length <= 3);
        const lockColors = new Set(lockedLinedefs.map((ld) => ld.lock));
        const keyColors = new Set(m.progression.keys.map((k) => k.color));
        assert.deepEqual([...lockColors].sort(), [...keyColors].sort());
        for (const color of keyColors) {
          // every locked door colour has two 128-wide boundary linedefs
          const n = lockedLinedefs.filter((ld) => ld.lock === color).length;
          assert.equal(n, 2, `lock ${color} boundary linedefs`);
        }
      }

      // Exit switch wall.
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
      for (const smp of sampleLinedefSides(m, ex)) {
        assert.equal(smp.right, exitRoom.sectorId);
        assert.equal(smp.left, -1);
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
