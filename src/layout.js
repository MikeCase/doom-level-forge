// Layout planning: rooms, 2-cell-wide (128 unit) L-shaped corridor bands,
// 128-wide door slices, sunken pools, secret alcoves, landmarks (sky courtyard
// + pillar rooms), locks, keys and start/exit.
// Pure grid logic on the contract's cell convention:
//   cell (gx, gy) -> index gy*width + gx, gy = 0 is the bottom (south) row.
//   minX = -(width*cellSize)/2, minY = -(height*cellSize)/2.
//
// Romero rules enforced here:
//  1. Rooms are always +16 or -16; pools are room-16; corridors/doors 0.
//  4. Corridor light <=112 (dim reference); rooms >=144 and differ by >=32;
//     at least one bright room >=192; cramped + open rooms with area spread.
//  6. 2-wide hidden alcoves off straight corridor sides (2/3/4 per size).
//  7. Main room graph: connected, min degree >=2, cycle rank >= max(1, floor(R/3)).
//  8. >=1 sky courtyard + >=2 pillar rooms (plus pool landmark rooms).

import { MONSTER_RULES } from './params.js';

export const CELL_SIZE = 64;
export const LOCK_COLORS = ['blue', 'yellow', 'red'];
export const LOCK_SPECIALS = { blue: 26, yellow: 27, red: 28 };
export const LOCK_TEXTURES = { blue: 'DOORBLU', yellow: 'DOORYEL', red: 'DOORRED' };
export const DOOR_SPECIAL = 1;
export const SECRET_SPECIAL = 9;
export const SKY_FLAT = 'F_SKY1';

const DIRS = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
];

function gapOK(a, b) {
  const gapX = Math.max(a.gx - (b.gx + b.gw), b.gx - (a.gx + a.gw));
  const gapY = Math.max(a.gy - (b.gy + b.gh), b.gy - (a.gy + a.gh));
  return gapX >= 2 || gapY >= 2;
}

function cellXY(room) {
  return [room.gx + (room.gw >> 1), room.gy + (room.gh >> 1)];
}

/**
 * Room sizes include a forced cramped room and a forced open room so that
 * Romero rule 4 (cramped/open + area spread) always holds, plus area ratio.
 */
function roomDimPlan(rng, def) {
  const small = def.id === 'small';
  const crampedMax = small ? 3 : 4;
  const openMin = small ? 5 : 6;
  const ratio = small ? 1.6 : 2.0;
  const cw = rng.int(def.minDim, Math.min(def.maxDim, crampedMax));
  const ch = rng.int(def.minDim, Math.min(def.maxDim, crampedMax));
  let open = null;
  for (let tries = 0; tries < 200; tries++) {
    const w = rng.int(def.minDim, def.maxDim);
    const h = rng.int(def.minDim, def.maxDim);
    if (Math.max(w, h) < openMin) continue;
    if (w * h >= ratio * cw * ch) {
      open = { gw: w, gh: h };
      break;
    }
  }
  if (!open) return null;
  const count = rng.int(def.rooms[0], def.rooms[1]);
  const dims = [{ gw: cw, gh: ch }, open];
  for (let i = 2; i < count; i++) {
    dims.push({ gw: rng.int(def.minDim, def.maxDim), gh: rng.int(def.minDim, def.maxDim) });
  }
  return rng.shuffle(dims);
}

function tryPlaceRooms(rng, def) {
  const W = def.gridW;
  const H = def.gridH;
  const margin = 2;
  const dims = roomDimPlan(rng, def);
  if (!dims) return null;
  const rooms = [];
  for (const d of dims) {
    let placed = null;
    for (let tries = 0; tries < 420; tries++) {
      const gx = rng.int(margin, W - margin - d.gw);
      const gy = rng.int(margin, H - margin - d.gh);
      const candidate = { gx, gy, gw: d.gw, gh: d.gh };
      let ok = true;
      for (const other of rooms) {
        if (!gapOK(candidate, other)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        placed = candidate;
        break;
      }
    }
    if (!placed) return null;
    rooms.push(placed);
  }
  return rooms;
}

/**
 * Compute valid 2-cell-wide L corridor bands between two rooms.
 * Each route is { cells: [idx...] } containing only empty (non-room) cells.
 */
function bandRoutesBetween(a, b, roomIdAt, W, H) {
  const [ax, ay] = cellXY(a);
  const [bx, by] = cellXY(b);
  const aId = a.id;
  const bId = b.id;
  const routes = [];
  const seen = new Set();

  function tryCells(coordList) {
    const set = new Set();
    for (const [x, y] of coordList) {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const idx = y * W + x;
      const rid = roomIdAt[idx];
      if (rid === aId || rid === bId) continue;
      if (rid >= 0) return; // would carve through an unrelated room
      set.add(idx);
    }
    if (set.size === 0) return;
    const cells = Array.from(set).sort((p, q) => p - q);
    const key = cells.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    routes.push({ cells });
  }

  function addHV(ryOff, cxOff) {
    const ry = ay + ryOff;
    const cx = bx + cxOff;
    if (ry < 0 || ry + 1 >= H || cx < 0 || cx + 1 >= W) return;
    const coords = [];
    const x0 = Math.min(ax, cx);
    const x1 = Math.max(ax, cx + 1);
    for (let x = x0; x <= x1; x++) coords.push([x, ry], [x, ry + 1]);
    const y0 = Math.min(ry, by);
    const y1 = Math.max(ry + 1, by);
    for (let y = y0; y <= y1; y++) coords.push([cx, y], [cx + 1, y]);
    tryCells(coords);
  }
  function addVH(cxOff, ryOff) {
    const cx = ax + cxOff;
    const ry = by + ryOff;
    if (ry < 0 || ry + 1 >= H || cx < 0 || cx + 1 >= W) return;
    const coords = [];
    const y0 = Math.min(ay, ry);
    const y1 = Math.max(ay, ry + 1);
    for (let y = y0; y <= y1; y++) coords.push([cx, y], [cx + 1, y]);
    const x0 = Math.min(cx, bx);
    const x1 = Math.max(cx + 1, bx);
    for (let x = x0; x <= x1; x++) coords.push([x, ry], [x, ry + 1]);
    tryCells(coords);
  }
  for (const ryOff of [0, -1]) for (const cxOff of [0, -1]) addHV(ryOff, cxOff);
  for (const cxOff of [0, -1]) for (const ryOff of [0, -1]) addVH(cxOff, ryOff);
  return routes;
}

/** BFS over open cells (cells[idx] >= 0), optional blocked predicate. */
function bfsCells(cells, W, H, startIdx, blocked) {
  const dist = new Int32Array(cells.length).fill(-1);
  const order = new Int32Array(cells.length);
  let head = 0;
  let tail = 0;
  if (cells[startIdx] < 0 || (blocked && blocked(startIdx))) return { dist, order, count: 0 };
  dist[startIdx] = 0;
  order[tail++] = startIdx;
  while (head < tail) {
    const cur = order[head++];
    const cx = cur % W;
    const cy = (cur - cx) / W;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (cells[ni] < 0 || dist[ni] !== -1) continue;
      if (blocked && blocked(ni)) continue;
      dist[ni] = dist[cur] + 1;
      order[tail++] = ni;
    }
  }
  return { dist, order, count: tail };
}

function shortestPath(cells, W, H, startIdx, goalIdx, blocked) {
  const len = cells.length;
  const prev = new Int32Array(len).fill(-1);
  const seen = new Uint8Array(len);
  const queue = new Int32Array(len);
  let head = 0;
  let tail = 0;
  seen[startIdx] = 1;
  queue[tail++] = startIdx;
  while (head < tail) {
    const cur = queue[head++];
    if (cur === goalIdx) break;
    const cx = cur % W;
    const cy = (cur - cx) / W;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (seen[ni] || cells[ni] < 0) continue;
      if (blocked && blocked(ni)) continue;
      seen[ni] = 1;
      prev[ni] = cur;
      queue[tail++] = ni;
    }
  }
  if (!seen[goalIdx]) return null;
  const path = [];
  for (let c = goalIdx; c !== -1; c = prev[c]) {
    path.push(c);
    if (c === startIdx) break;
  }
  path.reverse();
  return path;
}

function cellSet(sliceList, from = 0) {
  const set = new Set();
  for (let i = from; i < sliceList.length; i++) {
    for (const c of sliceList[i].cells) set.add(c);
  }
  return set;
}

function slicesCompatible(a, b, W) {
  for (const ca of a.cells) {
    const ax = ca % W;
    const ay = (ca - ax) / W;
    for (const cb of b.cells) {
      const bx = cb % W;
      const by = (cb - bx) / W;
      if (Math.abs(ax - bx) + Math.abs(ay - by) <= 1) return false;
    }
  }
  return true;
}

const pairKey = (a, b) => (a < b ? a * 1000 + b : b * 1000 + a);

/**
 * Romero rule 7: choose main room-graph edges (corridor connections) from the
 * valid room pairs so the graph is connected, every room has degree >= 2 and
 * the cyclomatic number E - V + 1 >= max(1, floor(V / 3)).
 */
function selectMainEdges(rng, pairs, roomCount) {
  if (pairs.length === 0) return null;
  const byRoom = Array.from({ length: roomCount }, () => []);
  for (const [a, b] of pairs) {
    byRoom[a].push(b);
    byRoom[b].push(a);
  }
  const selected = new Set();
  const deg = new Array(roomCount).fill(0);
  function addEdge(a, b) {
    const key = pairKey(a, b);
    if (selected.has(key)) return false;
    selected.add(key);
    deg[a]++;
    deg[b]++;
    return true;
  }

  // 1) Every room degree >= 2 (no dead-end rooms).
  const order = rng.shuffle(Array.from({ length: roomCount }, (_, i) => i));
  for (const r of order) {
    while (deg[r] < 2) {
      const cands = byRoom[r].filter((nb) => !selected.has(pairKey(r, nb)));
      if (cands.length === 0) return null;
      const low = cands.filter((nb) => deg[nb] < 2);
      const pick = rng.pick(low.length ? low : cands);
      addEdge(r, pick);
    }
  }

  // 2) Connected.
  function components() {
    const comp = new Array(roomCount).fill(-1);
    let count = 0;
    for (let start = 0; start < roomCount; start++) {
      if (comp[start] !== -1) continue;
      comp[start] = count;
      const stack = [start];
      while (stack.length) {
        const cur = stack.pop();
        for (const nb of byRoom[cur]) {
          if (selected.has(pairKey(cur, nb)) && comp[nb] === -1) {
            comp[nb] = count;
            stack.push(nb);
          }
        }
      }
      count++;
    }
    return { comp, count };
  }
  for (;;) {
    const c = components();
    if (c.count <= 1) break;
    const cross = pairs.filter(
      ([a, b]) => !selected.has(pairKey(a, b)) && c.comp[a] !== c.comp[b]
    );
    if (cross.length === 0) return null;
    const [a, b] = rng.pick(cross);
    addEdge(a, b);
  }

  // 3) Enough independent loops.
  const needCycles = Math.max(1, Math.floor(roomCount / 3));
  const targetEdges = roomCount - 1 + needCycles;
  while (selected.size < targetEdges) {
    const unused = pairs.filter(([a, b]) => !selected.has(pairKey(a, b)));
    if (unused.length === 0) return null;
    const [a, b] = rng.pick(unused);
    addEdge(a, b);
  }
  return pairs.filter(([a, b]) => selected.has(pairKey(a, b)));
}

/** Validate flow properties of the actual carved corridor graph. */
function actualFlowOK(corridorCellSet, roomIdAt, W, H, roomCount) {
  // Corridor cell components; each component connects all rooms it touches.
  const seen = new Set();
  const edgeSet = new Set();
  const deg = new Array(roomCount).fill(0);
  const adj = Array.from({ length: roomCount }, () => new Set());
  function edge(a, b) {
    if (a === b) return;
    const k = pairKey(a, b);
    if (edgeSet.has(k)) return;
    edgeSet.add(k);
    deg[a]++;
    deg[b]++;
    adj[a].add(b);
    adj[b].add(a);
  }
  for (const start of corridorCellSet) {
    if (seen.has(start)) continue;
    const roomsTouched = new Set();
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const cur = stack.pop();
      const cx = cur % W;
      const cy = (cur - cx) / W;
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        const rid = roomIdAt[ni];
        if (rid >= 0) roomsTouched.add(rid);
        else if (corridorCellSet.has(ni) && !seen.has(ni)) {
          seen.add(ni);
          stack.push(ni);
        }
      }
    }
    const arr = Array.from(roomsTouched);
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) edge(arr[i], arr[j]);
    }
  }
  // Connected + degrees.
  if (roomCount <= 1) return true;
  const vis = new Set([0]);
  const q = [0];
  while (q.length) {
    const cur = q.pop();
    for (const nb of adj[cur]) {
      if (!vis.has(nb)) {
        vis.add(nb);
        q.push(nb);
      }
    }
  }
  if (vis.size !== roomCount) return false;
  for (let i = 0; i < roomCount; i++) if (deg[i] < 2) return false;
  const cycles = edgeSet.size - roomCount + 1;
  return cycles >= Math.max(1, Math.floor(roomCount / 3));
}

/**
 * Plan secret alcoves (Romero rule 6): 2-wide hidden alcoves off straight
 * 2-wide corridor sides. Returns list of placements or null when `want` cannot
 * be placed (layout retries).
 */
function planSecretAlcoves(rng, want, cells, roomIdAt, corridorCellSet, normalDoorCells, corridorSectorMax, W, H) {
  const inBounds = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const empty = (x, y) => {
    if (!inBounds(x, y)) return false;
    const idx = y * W + x;
    return cells[idx] < 0 && roomIdAt[idx] < 0;
  };
  const candidates = [];
  const seenKey = new Set();

  function makeCandidate(out, along, side1, side2, s, depth, ownCells, doorCells, chamberCells) {
    const key = ownCells.join(',');
    if (seenKey.has(key)) return;
    seenKey.add(key);
    candidates.push({
      dir: out[0] === 0 ? 'h' : 'v',
      out,
      along,
      sideCells: [side1, side2],
      doorCells: doorCells.slice(),
      chamberCells: chamberCells.slice(),
      ownCells: ownCells.slice(),
      depth,
    });
  }

  function tryPosition(out, along, x, y) {
    const [odx, ody] = out;
    const [adx, ady] = along;
    const s1 = [x, y];
    const s2 = [x + adx, y + ady];
    const i1 = [x - odx, y - ody];
    const i2 = [x + adx - odx, y + ady - ody];
    for (const p of [s1, s2, i1, i2]) if (!inBounds(p[0], p[1])) return;
    const idxS1 = s1[1] * W + s1[0];
    const idxS2 = s2[1] * W + s2[0];
    const idxI1 = i1[1] * W + i1[0];
    const idxI2 = i2[1] * W + i2[0];
    const sid = cells[idxS1];
    if (sid < 0 || sid >= corridorSectorMax) return; // must be a corridor sector
    if (cells[idxS2] !== sid || cells[idxI1] !== sid || cells[idxI2] !== sid) return;
    if (!corridorCellSet.has(idxS1) || !corridorCellSet.has(idxS2)) return;
    if (normalDoorCells.has(idxS1) || normalDoorCells.has(idxS2)) return;
    // Door layer cells (adjacent outward) + chamber layers.
    const door1 = s1[0] + odx;
    const door1y = s1[1] + ody;
    const door2 = s2[0] + odx;
    const door2y = s2[1] + ody;
    if (!empty(door1, door1y) || !empty(door2, door2y)) return;
    for (const depth of [1, 2]) {
      const layer1 = [
        [door1 + odx, door1y + ody],
        [door2 + odx, door2y + ody],
      ];
      if (!empty(layer1[0][0], layer1[0][1]) || !empty(layer1[1][0], layer1[1][1])) break;
      const chamberCoords = layer1.slice();
      if (depth === 2) {
        const layer2 = [
          [door1 + 2 * odx, door1y + 2 * ody],
          [door2 + 2 * odx, door2y + 2 * ody],
        ];
        if (!empty(layer2[0][0], layer2[0][1]) || !empty(layer2[1][0], layer2[1][1])) break;
        chamberCoords.push(...layer2);
      }
      const ownCoord = [[door1, door1y], [door2, door2y], ...chamberCoords];
      const own = new Set(ownCoord.map(([cx, cy]) => cy * W + cx));
      const allowedCorridor = new Set([idxS1, idxS2]);
      const chamberSet = new Set(chamberCoords.map(([cx, cy]) => cy * W + cx));
      let valid = true;
      for (const [cx, cy] of ownCoord) {
        const idx = cy * W + cx;
        for (const [dx, dy] of DIRS) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (!inBounds(nx, ny)) continue;
          const ni = ny * W + nx;
          if (own.has(ni)) continue;
          if (allowedCorridor.has(ni)) {
            // Only hidden-door cells may touch the corridor side cells; a
            // chamber cell touching the corridor would open a second hole.
            if (chamberSet.has(idx)) {
              valid = false;
              break;
            }
            continue;
          }
          if (!empty(nx, ny)) {
            valid = false;
            break;
          }
        }
        if (!valid) break;
      }
      if (!valid) continue;
      const doorCells = [door1y * W + door1, door2y * W + door2];
      const chamberCells = chamberCoords.map(([cx, cy]) => cy * W + cx);
      makeCandidate(out, along, idxS1, idxS2, sid, depth, Array.from(own), doorCells, chamberCells);
    }
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      if (!corridorCellSet.has(idx)) continue;
      // Horizontal corridor -> north/south sides; vertical -> east/west.
      tryPosition([0, 1], [1, 0], x, y);
      tryPosition([0, -1], [1, 0], x, y);
      tryPosition([1, 0], [0, 1], x, y);
      tryPosition([-1, 0], [0, 1], x, y);
    }
  }
  if (candidates.length < want) return null;

  const chosen = [];
  const reserved = new Set();
  for (const cand of rng.shuffle(candidates)) {
    if (chosen.length >= want) break;
    let ok = true;
    for (const c of cand.ownCells) {
      if (reserved.has(c)) {
        ok = false;
        break;
      }
      const cx = c % W;
      const cy = Math.floor(c / W);
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (reserved.has(ny * W + nx)) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
    }
    if (!ok) continue;
    chosen.push(cand);
    for (const c of cand.ownCells) reserved.add(c);
  }
  if (chosen.length < want) return null;
  return chosen;
}

/**
 * Plan the full level layout. Returns null if the layout attempt failed
 * (caller retries with the same rng stream).
 */
export function planLayout(rng, params, sizeDef, themeDef) {
  const W = sizeDef.gridW;
  const H = sizeDef.gridH;
  const N = W * H;
  const roomsRaw = tryPlaceRooms(rng, sizeDef);
  if (!roomsRaw) return null;
  const rooms = roomsRaw.map((r, i) => ({ id: i, ...r }));
  const roomIdAt = new Int32Array(N).fill(-1);
  for (const r of rooms) {
    for (let y = r.gy; y < r.gy + r.gh; y++) {
      for (let x = r.gx; x < r.gx + r.gw; x++) {
        roomIdAt[y * W + x] = r.id;
      }
    }
  }

  // --- Room pairs with valid 2-wide band routes.
  const pairRoutes = new Map();
  const pairs = [];
  for (let a = 0; a < rooms.length; a++) {
    for (let b = a + 1; b < rooms.length; b++) {
      const routes = bandRoutesBetween(rooms[a], rooms[b], roomIdAt, W, H);
      if (routes.length > 0) {
        pairRoutes.set(a * 1000 + b, routes);
        pairs.push([a, b]);
      }
    }
  }
  if (pairs.length === 0) return null;

  // Main room graph edges (Romero 7: connected, degree>=2, enough loops).
  const allEdges = selectMainEdges(rng, pairs, rooms.length);
  if (!allEdges) return null;

  // Every room<->corridor opening must be full band width (>= 2 cells).
  function roomOpeningsWide(cset) {
    for (const r of rooms) {
      const isCorridor = (x, y) => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const idx = y * W + x;
        return roomIdAt[idx] < 0 && cset.has(idx);
      };
      const sides = [
        () => {
          const y0 = r.gy + r.gh;
          let run = 0;
          for (let x = r.gx; x < r.gx + r.gw; x++) {
            if (isCorridor(x, y0)) run++;
            else {
              if (run === 1) return false;
              run = 0;
            }
          }
          return run !== 1;
        },
        () => {
          const y0 = r.gy - 1;
          let run = 0;
          for (let x = r.gx; x < r.gx + r.gw; x++) {
            if (isCorridor(x, y0)) run++;
            else {
              if (run === 1) return false;
              run = 0;
            }
          }
          return run !== 1;
        },
        () => {
          const x0 = r.gx + r.gw;
          let run = 0;
          for (let y = r.gy; y < r.gy + r.gh; y++) {
            if (isCorridor(x0, y)) run++;
            else {
              if (run === 1) return false;
              run = 0;
            }
          }
          return run !== 1;
        },
        () => {
          const x0 = r.gx - 1;
          let run = 0;
          for (let y = r.gy; y < r.gy + r.gh; y++) {
            if (isCorridor(x0, y)) run++;
            else {
              if (run === 1) return false;
              run = 0;
            }
          }
          return run !== 1;
        },
      ];
      for (const side of sides) if (!side()) return false;
    }
    return true;
  }

  // --- Carve corridor bands, rejecting any route that would create a narrow
  // (1-cell) unintended room opening along a corridor side.
  const corridorCellSet = new Set();
  const origRoomWide = roomOpeningsWide;
  for (const [a, b] of allEdges) {
    const routes = pairRoutes.get(a * 1000 + b);
    const withNew = routes.filter((rt) => rt.cells.some((c) => !corridorCellSet.has(c)));
    const order = rng.shuffle((withNew.length ? withNew : routes).slice());
    let chosen = null;
    for (const rt of order) {
      const test = new Set(corridorCellSet);
      for (const c of rt.cells) test.add(c);
      if (origRoomWide(test)) {
        chosen = rt;
        break;
      }
    }
    if (!chosen) return null;
    for (const c of chosen.cells) corridorCellSet.add(c);
  }
  if (corridorCellSet.size === 0) return null;
  if (!roomOpeningsWide(corridorCellSet)) return null;
  if (!actualFlowOK(corridorCellSet, roomIdAt, W, H, rooms.length)) return null;

  // --- Continuous corridor runs (4-connected components) -> sectors.
  const corridorCellsSorted = Array.from(corridorCellSet).sort((x, y) => x - y);
  const compOf = new Map();
  const comps = [];
  for (const start of corridorCellsSorted) {
    if (compOf.has(start)) continue;
    const comp = [];
    const compIdx = comps.length;
    const stack = [start];
    compOf.set(start, compIdx);
    while (stack.length) {
      const cur = stack.pop();
      comp.push(cur);
      const cx = cur % W;
      const cy = (cur - cx) / W;
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (!corridorCellSet.has(ni) || compOf.has(ni)) continue;
        compOf.set(ni, compIdx);
        stack.push(ni);
      }
    }
    comp.sort((p, q) => p - q);
    comps.push(comp);
  }

  // --- Sector ids: rooms 0..R-1, corridor runs next, doors/pools/secrets after.
  const cells = new Int32Array(N).fill(-1);
  for (const r of rooms) {
    for (let y = r.gy; y < r.gy + r.gh; y++) {
      for (let x = r.gx; x < r.gx + r.gw; x++) {
        cells[y * W + x] = r.id;
      }
    }
  }
  const compSectorIds = comps.map((_, i) => rooms.length + i);
  for (let ci = 0; ci < comps.length; ci++) {
    const sid = compSectorIds[ci];
    for (const idx of comps[ci]) cells[idx] = sid;
  }
  const firstDoorSector = rooms.length + comps.length;

  // Initial room cell lists.
  const roomCells = rooms.map(() => []);
  for (let i = 0; i < N; i++) {
    const rid = roomIdAt[i];
    if (rid >= 0) roomCells[rid].push(i);
  }

  // --- Curated corridor look + dim corridor light (<=112).
  const corridorLook = themeDef.corridor;
  const corridorFloorFlat = corridorLook.floor;
  const corridorCeilingFlat = corridorLook.ceiling;
  const corridorLightRaw = Math.round(rng.int(corridorLook.light[0], corridorLook.light[1]) / 8) * 8;
  const clampedCorridorLight = Math.max(96, Math.min(112, corridorLightRaw));

  // --- Room looks: cycle through curated looks; start/exit never pool looks.
  const lookList = themeDef.rooms;
  const lookOrder = rng.shuffle(lookList.map((_, i) => i));
  const safeLookIdx = lookList.map((l, i) => (l.pool ? -1 : i)).filter((i) => i >= 0);
  const lookUseCount = new Array(lookList.length).fill(0);
  const roomLookIdx = new Array(rooms.length).fill(0);
  if (safeLookIdx.length === 0 || lookList.length === 0) return null;
  for (const r of rooms) {
    const li = lookOrder[r.id % lookList.length];
    roomLookIdx[r.id] = li;
    lookUseCount[li]++;
  }

  // --- Sunken hazard pools strictly inside pool-look rooms (safe ring >=1).
  const poolRooms = [];
  for (const r of rooms) {
    const look = lookList[roomLookIdx[r.id]];
    if (!look.pool) continue;
    const iw = r.gw - 2;
    const ih = r.gh - 2;
    if (iw < 1 || ih < 1) return null;
    const pw = iw <= 1 ? 1 : rng.int(Math.min(2, iw), Math.min(3, iw));
    const ph = ih <= 1 ? 1 : rng.int(Math.min(2, ih), Math.min(3, ih));
    const px = r.gx + 1 + rng.int(0, iw - pw);
    const py = r.gy + 1 + rng.int(0, ih - ph);
    const poolCells = [];
    for (let y = py; y < py + ph; y++) {
      for (let x = px; x < px + pw; x++) {
        poolCells.push(y * W + x);
      }
    }
    poolRooms.push({
      roomId: r.id,
      sectorId: -1,
      flat: look.pool.flat,
      special: look.pool.special,
      gx: px,
      gy: py,
      gw: pw,
      gh: ph,
      cells: poolCells,
      lookId: look.id,
    });
  }

  // --- Landmarks (Romero 8): 1 sky courtyard + 2 pillar rooms among non-pool
  // rooms (pool rooms get landmark "pool"). Start/exit are allowed.
  const roomLandmarks = rooms.map((r) => (lookList[roomLookIdx[r.id]].pool ? 'pool' : null));
  const poolRoomSet = new Set(poolRooms.map((p) => p.roomId));
  const eligibleLandmarkRooms = rooms.filter((r) => !poolRoomSet.has(r.id)).map((r) => r.id);
  if (eligibleLandmarkRooms.length < 3) return null;
  const landmarkOrder = rng.shuffle(eligibleLandmarkRooms);
  const courtyardRoom = landmarkOrder[0];
  const pillarRooms = [landmarkOrder[1], landmarkOrder[2]];
  roomLandmarks[courtyardRoom] = 'courtyard';
  const pillarCells = new Set();
  const pillarSetByRoom = new Map();
  for (const rid of pillarRooms) {
    roomLandmarks[rid] = 'pillars';
    const r = rooms[rid];
    const iw = r.gw - 2;
    const ih = r.gh - 2;
    if (iw < 1 || ih < 1) return null;
    let pw = 1;
    let ph = 1;
    if (rng.chance(0.5) && (iw >= 2 || ih >= 2)) {
      if (ih >= 2 && (iw < 2 || rng.chance(0.5))) {
        pw = 1;
        ph = 2;
      } else if (iw >= 2) {
        pw = 2;
        ph = 1;
      }
    }
    if (pw > iw || ph > ih) {
      pw = 1;
      ph = ih >= 2 ? 2 : 1;
    }
    const px = r.gx + 1 + rng.int(0, iw - pw);
    const py = r.gy + 1 + rng.int(0, ih - ph);
    const pcells = [];
    for (let y = py; y < py + ph; y++) {
      for (let x = px; x < px + pw; x++) {
        const idx = y * W + x;
        cells[idx] = -1; // void pillar hole inside the room
        pillarCells.add(idx);
        pcells.push(idx);
      }
    }
    pillarSetByRoom.set(rid, pcells);
  }

  // --- Start/exit rooms: farthest pair in the actual carved cell graph
  // (pools open, pillar cells void), measured between nearest safe cells.
  for (const r of rooms) roomCells[r.id] = roomCells[r.id].filter((c) => cells[c] >= 0);
  const poolRoomSet2 = new Set(poolRooms.map((p) => p.roomId));
  function nearestCell(rid) {
    const r = rooms[rid];
    const [rcx, rcy] = cellXY(r);
    let best = roomCells[rid][0];
    if (best === undefined) return -1;
    let bestD = Infinity;
    for (const idx of roomCells[rid]) {
      const gx = idx % W;
      const gy = Math.floor(idx / W);
      const d = Math.abs(gx - rcx) + Math.abs(gy - rcy);
      if (d < bestD || (d === bestD && idx < best)) {
        bestD = d;
        best = idx;
      }
    }
    return best;
  }
  let startRoom = -1;
  let exitRoom = -1;
  let startCell = -1;
  let exitCell = -1;
  {
    let bestVal = -1;
    const bestCands = [];
    for (let a = 0; a < rooms.length; a++) {
      const sIdx = nearestCell(a);
      if (sIdx < 0) return null;
      const res = bfsCells(cells, W, H, sIdx, null);
      const distRoom = new Array(rooms.length).fill(Infinity);
      for (let i = 0; i < N; i++) {
        const rid = roomIdAt[i];
        if (rid < 0 || cells[i] < 0) continue;
        const d = res.dist[i];
        if (d >= 0 && d < distRoom[rid]) distRoom[rid] = d;
      }
      let farRoom = -1;
      let farD = -1;
      for (let b = 0; b < rooms.length; b++) {
        if (b === a || distRoom[b] === Infinity) continue;
        if (distRoom[b] > farD) {
          farD = distRoom[b];
          farRoom = b;
        }
      }
      if (farRoom < 0 || farD <= 0) continue;
      if (farD > bestVal) {
        bestVal = farD;
        bestCands.length = 0;
        bestCands.push([a, farRoom, sIdx]);
      } else if (farD === bestVal) {
        bestCands.push([a, farRoom, sIdx]);
      }
    }
    if (bestCands.length === 0) return null;
    const pick = rng.pick(bestCands);
    startRoom = pick[0];
    exitRoom = pick[1];
    startCell = pick[2];
    exitCell = nearestCell(exitRoom);
  }

  // Start/exit rooms must be safe (never pool-look rooms): remove any pool
  // from the chosen rooms and reassign them to a safe look.
  for (const rid of [startRoom, exitRoom]) {
    if (!poolRoomSet2.has(rid)) continue;
    const pi = poolRooms.findIndex((p) => p.roomId === rid);
    if (pi >= 0) poolRooms.splice(pi, 1);
    poolRoomSet2.delete(rid);
    const oldLi = roomLookIdx[rid];
    let li = safeLookIdx.reduce(
      (best, cur) => (lookUseCount[cur] < lookUseCount[best] ? cur : best),
      safeLookIdx[0]
    );
    lookUseCount[oldLi] = Math.max(0, lookUseCount[oldLi] - 1);
    roomLookIdx[rid] = li;
    lookUseCount[li]++;
    roomLandmarks[rid] = null;
  }
  if (!rooms[startRoom] || !rooms[exitRoom]) return null;

  // --- Door slice candidates (2 cells across a straight corridor run).
  const slices = [];
  const seenSlice = new Set();
  function isVoid(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return true;
    return cells[y * W + x] < 0;
  }
  function addSlice(dir, x, y) {
    let a, b, negA, negB, posA, posB;
    if (dir === 'h') {
      if (x < 1 || x >= W - 1 || y < 0 || y + 1 >= H) return;
      if (!isVoid(x, y - 1) || !isVoid(x, y + 2)) return;
      const c1 = y * W + x;
      const c2 = (y + 1) * W + x;
      const s = cells[c1];
      if (s < rooms.length || cells[c2] !== s) return;
      negA = y * W + (x - 1);
      negB = (y + 1) * W + (x - 1);
      posA = y * W + (x + 1);
      posB = (y + 1) * W + (x + 1);
      if (cells[negA] !== s || cells[negB] !== s || cells[posA] !== s || cells[posB] !== s) return;
      a = c1;
      b = c2;
    } else {
      if (y < 1 || y >= H - 1 || x < 0 || x + 1 >= W) return;
      if (!isVoid(x - 1, y) || !isVoid(x + 2, y)) return;
      const c1 = y * W + x;
      const c2 = y * W + (x + 1);
      const s = cells[c1];
      if (s < rooms.length || cells[c2] !== s) return;
      negA = (y - 1) * W + x;
      negB = (y - 1) * W + (x + 1);
      posA = (y + 1) * W + x;
      posB = (y + 1) * W + (x + 1);
      if (cells[negA] !== s || cells[negB] !== s || cells[posA] !== s || cells[posB] !== s) return;
      a = c1;
      b = c2;
    }
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (seenSlice.has(key)) return;
    seenSlice.add(key);
    slices.push({
      dir,
      cells: [a, b],
      sector: cells[a],
      neg: [negA, negB],
      pos: [posA, posB],
      pathPos: Infinity,
    });
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y * W + x] < rooms.length) continue;
      addSlice('h', x, y);
      addSlice('v', x, y);
    }
  }

  // --- Path start -> exit, for lock ordering.
  const path = shortestPath(cells, W, H, startCell, exitCell, null);
  if (!path) return null;
  const pathPos = new Map();
  path.forEach((c, i) => pathPos.set(c, i));
  for (const sl of slices) {
    let best = Infinity;
    for (const c of sl.cells) {
      if (pathPos.has(c)) best = Math.min(best, pathPos.get(c));
    }
    sl.pathPos = best;
  }

  // --- Locked door candidates: slices whose two cells disconnect start/exit.
  const lockCandidates = [];
  for (const sl of slices) {
    if (sl.pathPos === Infinity) continue;
    const blocked = new Set(sl.cells);
    const res = bfsCells(cells, W, H, startCell, (c) => blocked.has(c));
    if (res.dist[exitCell] < 0) lockCandidates.push(sl);
  }

  // --- Plan normal doors & keys.
  const doorPlan = [];
  const keysPlan = [];
  const colorPool = rng.shuffle(LOCK_COLORS);

  if (params.keys) {
    if (lockCandidates.length === 0) return null;
    const desired = Math.min(
      rng.int(1, 3),
      Math.max(1, Math.floor(rooms.length / 3)),
      lockCandidates.length
    );
    let planned = false;
    for (let attemptK = desired; attemptK >= 1 && !planned; attemptK--) {
      for (let tryN = 0; tryN < 60 && !planned; tryN++) {
        const shuffled = rng.shuffle(lockCandidates);
        const picked = [];
        for (const sl of shuffled) {
          if (picked.length >= attemptK) break;
          if (picked.every((p) => slicesCompatible(p, sl, W))) picked.push(sl);
        }
        if (picked.length < attemptK) continue;
        picked.sort((a, b) => a.pathPos - b.pathPos);
        const colors = colorPool.slice(0, attemptK);
        const chosenRooms = [];
        let ok = true;
        for (let i = 0; i < attemptK; i++) {
          const blocked = cellSet(picked, i);
          const res = bfsCells(cells, W, H, startCell, (c) => blocked.has(c));
          const cand = [];
          for (const r of rooms) {
            if (chosenRooms.includes(r.id)) continue;
            if (r.id === exitRoom) continue;
            if (roomCells[r.id].some((c) => res.dist[c] >= 0)) cand.push(r.id);
          }
          const nonStart = cand.filter((rid) => rid !== startRoom);
          const pool = nonStart.length ? nonStart : cand;
          if (pool.length === 0) {
            ok = false;
            break;
          }
          chosenRooms.push(rng.pick(pool));
        }
        if (!ok) continue;
        const keyByRoom = new Map();
        chosenRooms.forEach((rid, i) => keyByRoom.set(rid, colors[i]));
        const lockByCell = new Map();
        picked.forEach((sl, i) => {
          for (const c of sl.cells) lockByCell.set(c, colors[i]);
        });
        const reachedRooms = new Set();
        const haveKeys = new Set();
        const visited = new Uint8Array(N);
        const queue = [startCell];
        visited[startCell] = 1;
        while (queue.length) {
          const cur = queue.pop();
          const rid = roomIdAt[cur];
          if (rid >= 0) {
            reachedRooms.add(rid);
            const kc = keyByRoom.get(rid);
            if (kc) haveKeys.add(kc);
          }
          const cx = cur % W;
          const cy = (cur - cx) / W;
          for (const [dx, dy] of DIRS) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const ni = ny * W + nx;
            if (visited[ni] || cells[ni] < 0) continue;
            if (lockByCell.has(ni) && !haveKeys.has(lockByCell.get(ni))) continue;
            visited[ni] = 1;
            queue.push(ni);
          }
        }
        if (!reachedRooms.has(exitRoom)) continue;
        if (chosenRooms.some((rid) => !reachedRooms.has(rid))) continue;
        for (let i = 0; i < attemptK; i++) {
          const blocked = cellSet(picked, i);
          const res = bfsCells(cells, W, H, startCell, (c) => blocked.has(c));
          if (!roomCells[chosenRooms[i]].some((c) => res.dist[c] >= 0)) ok = false;
        }
        if (!ok) continue;
        {
          const blocked = cellSet(picked, 0);
          const res = bfsCells(cells, W, H, startCell, (c) => blocked.has(c));
          let canLeave = false;
          for (let i = 0; i < N; i++) {
            if (res.dist[i] >= 0 && roomIdAt[i] !== startRoom && cells[i] >= 0) {
              canLeave = true;
              break;
            }
          }
          if (!canLeave) continue;
        }
        planned = true;
        picked.forEach((sl, i) => {
          const color = colors[i];
          doorPlan.push({
            cells: sl.cells.slice(),
            locked: true,
            color,
            special: LOCK_SPECIALS[color],
            faceTex: LOCK_TEXTURES[color],
            dir: sl.dir,
            sectorId: -1,
          });
        });
        chosenRooms.forEach((rid, i) => {
          keysPlan.push({ color: colors[i], roomId: rid });
        });
      }
    }
    if (!planned) return null;
  }

  // --- Manual doors (special 1). One for small/medium, one or two for large.
  {
    const want = sizeDef.id === 'large' ? rng.int(1, 2) : 1;
    const cand = slices.filter((sl) => {
      if (sl.cells.includes(startCell) || sl.cells.includes(exitCell)) return false;
      return doorPlan.every((d) => {
        const other = { cells: d.cells };
        return slicesCompatible(other, sl, W);
      });
    });
    const pickedManual = [];
    for (const sl of rng.shuffle(cand)) {
      if (pickedManual.length >= want) break;
      if (pickedManual.every((p) => slicesCompatible(p, sl, W))) pickedManual.push(sl);
    }
    for (const sl of pickedManual) {
      doorPlan.push({
        cells: sl.cells.slice(),
        locked: false,
        color: null,
        special: DOOR_SPECIAL,
        faceTex: themeDef.doorFace,
        dir: sl.dir,
        sectorId: -1,
      });
    }
  }

  // Assign normal door sectors now (needed for occupancy during secret plan).
  for (let i = 0; i < doorPlan.length; i++) {
    const d = doorPlan[i];
    d.sectorId = firstDoorSector + i;
    for (const c of d.cells) cells[c] = d.sectorId;
  }
  const normalDoorCells = new Set();
  for (const d of doorPlan) for (const c of d.cells) normalDoorCells.add(c);
  let nextSectorId = firstDoorSector + doorPlan.length;

  // Assign pool sectors now (final pool rooms after start/exit pool removal).
  for (const pr of poolRooms) {
    pr.sectorId = nextSectorId++;
    for (const c of pr.cells) cells[c] = pr.sectorId;
  }

  // --- Secrets (Romero 6): hidden 2-wide alcoves off straight corridor sides.
  const wantSecrets = sizeDef.secretCount || 0;
  let secretPlans = [];
  if (wantSecrets > 0) {
    const corridorSectorMax = firstDoorSector; // corridor sector ids < firstDoorSector
    const plans = planSecretAlcoves(
      rng,
      wantSecrets,
      cells,
      roomIdAt,
      corridorCellSet,
      normalDoorCells,
      corridorSectorMax,
      W,
      H
    );
    if (!plans) return null;
    secretPlans = plans;
    for (const pl of plans) {
      pl.doorSectorId = nextSectorId++;
      pl.chamberSectorId = nextSectorId++;
      for (const c of pl.doorCells) cells[c] = pl.doorSectorId;
      for (const c of pl.chamberCells) cells[c] = pl.chamberSectorId;
    }
  }
  const totalSectors = nextSectorId;

  // --- Door registry (normal + secret hidden doors).
  const doorBySector = new Map();
  for (const d of doorPlan) {
    d.secret = false;
    doorBySector.set(d.sectorId, d);
  }
  for (const pl of secretPlans) {
    doorPlan.push({
      cells: pl.doorCells.slice(),
      locked: false,
      color: null,
      special: 1,
      faceTex: corridorLook.wall,
      dir: pl.dir,
      sectorId: pl.doorSectorId,
      secret: true,
    });
    doorBySector.set(pl.doorSectorId, {
      cells: pl.doorCells,
      locked: false,
      color: null,
      special: 1,
      faceTex: corridorLook.wall,
      dir: pl.dir,
      sectorId: pl.doorSectorId,
      secret: true,
    });
  }

  // --- Sector definitions.
  const sectorDefs = new Array(totalSectors);
  const sectorTrim = new Array(totalSectors).fill(themeDef.corridor.trim);
  const sectorWall = new Array(totalSectors).fill(themeDef.corridor.wall);

  for (const r of rooms) {
    const look = lookList[roomLookIdx[r.id]];
    const landmark = roomLandmarks[r.id];
    const floor = rng.chance(0.5) ? 16 : -16; // rooms are always +16 or -16
    const ceilLo = Math.max(8, Math.ceil(look.ceil[0] / 16));
    const ceilHi = Math.max(ceilLo, Math.floor(look.ceil[1] / 16));
    let ceiling = rng.int(ceilLo, ceilHi) * 16;
    if (ceiling < 128) ceiling = 128;
    if (ceiling > 320) ceiling = 320;
    if (ceiling < floor + 96) ceiling = floor + 96;
    let ceilingFlat = look.ceiling;
    if (landmark === 'courtyard') {
      ceilingFlat = SKY_FLAT;
      if (ceiling < 160) ceiling = 160;
    }
    const light = Math.round(rng.int(look.light[0], look.light[1]) / 8) * 8;
    sectorDefs[r.id] = {
      id: r.id,
      floor,
      ceiling,
      floorFlat: look.floor,
      ceilingFlat,
      light: Math.max(96, Math.min(240, light)),
      special: 0,
      tag: 0,
      kind: r.id === exitRoom ? 'exit' : 'room',
    };
    sectorTrim[r.id] = look.trim;
    sectorWall[r.id] = look.wall;
  }
  // Ensure at least one bright sector (>=192); corridors are the dim end.
  {
    let bright = false;
    for (const r of rooms) {
      if (sectorDefs[r.id].light >= 192) {
        bright = true;
        break;
      }
    }
    if (!bright) {
      const r = rooms[0];
      const look = lookList[roomLookIdx[r.id]];
      const target = Math.min(240, Math.max(192, Math.ceil(look.light[1] / 8) * 8));
      sectorDefs[r.id].light = Math.max(96, Math.min(240, target));
      // keep within look light range
      if (sectorDefs[r.id].light > look.light[1]) {
        sectorDefs[r.id].light = Math.floor(look.light[1] / 8) * 8;
      }
      if (sectorDefs[r.id].light < 192) return null;
    }
  }

  for (const pr of poolRooms) {
    const roomSec = sectorDefs[pr.roomId];
    sectorDefs[pr.sectorId] = {
      id: pr.sectorId,
      floor: roomSec.floor - 16,
      ceiling: roomSec.ceiling,
      floorFlat: pr.flat,
      ceilingFlat: roomSec.ceilingFlat,
      light: roomSec.light,
      special: pr.special,
      tag: 0,
      kind: 'pool',
    };
    sectorTrim[pr.sectorId] = sectorTrim[pr.roomId];
    sectorWall[pr.sectorId] = sectorWall[pr.roomId];
  }
  for (let ci = 0; ci < comps.length; ci++) {
    const sid = compSectorIds[ci];
    sectorDefs[sid] = {
      id: sid,
      floor: 0,
      ceiling: 112,
      floorFlat: corridorFloorFlat,
      ceilingFlat: corridorCeilingFlat,
      light: clampedCorridorLight,
      special: 0,
      tag: 0,
      kind: 'corridor',
    };
    sectorTrim[sid] = corridorLook.trim;
    sectorWall[sid] = corridorLook.wall;
  }
  for (const d of doorPlan) {
    sectorDefs[d.sectorId] = {
      id: d.sectorId,
      floor: 0,
      ceiling: 0,
      floorFlat: corridorFloorFlat,
      ceilingFlat: corridorCeilingFlat,
      light: clampedCorridorLight,
      special: 0,
      tag: 0,
      kind: 'door',
    };
    sectorTrim[d.sectorId] = corridorLook.trim;
    sectorWall[d.sectorId] = corridorLook.wall;
  }
  const secretChambers = [];
  for (const pl of secretPlans) {
    sectorDefs[pl.doorSectorId].floor = 0;
    sectorDefs[pl.doorSectorId].ceiling = 0;
    sectorDefs[pl.chamberSectorId] = {
      id: pl.chamberSectorId,
      floor: 0,
      ceiling: themeDef.corridorCeiling,
      floorFlat: corridorFloorFlat,
      ceilingFlat: corridorCeilingFlat,
      light: clampedCorridorLight,
      special: SECRET_SPECIAL,
      tag: 0,
      kind: 'secret',
    };
    sectorTrim[pl.chamberSectorId] = corridorLook.trim;
    sectorWall[pl.chamberSectorId] = corridorLook.wall;
    secretChambers.push({
      doorSectorId: pl.doorSectorId,
      chamberSectorId: pl.chamberSectorId,
      doorCells: pl.doorCells.slice(),
      chamberCells: pl.chamberCells.slice(),
      cells: pl.chamberCells.slice(),
      depth: pl.depth,
      dir: pl.dir,
      gx: Math.min(...pl.chamberCells.map((c) => c % W)),
      gy: Math.min(...pl.chamberCells.map((c) => Math.floor(c / W))),
    });
  }

  // Placement cells per room exclude pools, pillars and any other carve.
  for (const r of rooms) {
    roomCells[r.id] = roomCells[r.id].filter((c) => cells[c] === r.id);
    if (roomCells[r.id].length === 0) return null;
  }

  // --- Start position & angle (facing exit): choose a safe room cell closest
  // to the room centre (pillar rooms may have a void centre).
  const minX = -(W * CELL_SIZE) / 2;
  const minY = -(H * CELL_SIZE) / 2;
  const start = {
    x: minX + (startCell % W) * CELL_SIZE + CELL_SIZE / 2,
    y: minY + Math.floor(startCell / W) * CELL_SIZE + CELL_SIZE / 2,
    angle: 0,
    roomId: startRoom,
  };
  const targetX = minX + (exitCell % W) * CELL_SIZE + CELL_SIZE / 2;
  const targetY = minY + Math.floor(exitCell / W) * CELL_SIZE + CELL_SIZE / 2;
  const dx = targetX - start.x;
  const dy = targetY - start.y;
  let ang = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
  ang = ((ang % 360) + 360) % 360;
  start.angle = ang;

  // Monster/item count target (area based, on safe room cells).
  const totalRoomCells = roomCells.reduce((s, arr) => s + arr.length, 0);
  const mRule = MONSTER_RULES[params.monsters] || MONSTER_RULES.medium;
  let monsterTarget = 0;
  if (params.monsters !== 'off') {
    monsterTarget = Math.round(totalRoomCells * mRule.perRoomCell);
    monsterTarget = Math.max(mRule.min, Math.min(mRule.max, monsterTarget));
  }

  return {
    width: W,
    height: H,
    cellSize: CELL_SIZE,
    cells: Array.from(cells),
    roomIdAt,
    rooms,
    roomCells,
    sectorDefs,
    sectorTrim,
    sectorWall,
    roomLookIdx,
    poolRooms,
    secretChambers,
    pillarCells,
    roomLandmarks,
    doorBySector,
    doors: doorPlan,
    keysPlan,
    startRoom,
    exitRoom,
    exitCell,
    startCell,
    start,
    monsterTarget,
    totalRoomCells,
    gridBounds: { minX, minY, maxX: -minX, maxY: -minY },
  };
}
