// Layout planning: rooms, 2-cell-wide L-shaped corridor bands, 128-wide door
// slices, locks, keys and start/exit.
// Pure grid logic on the contract's cell convention:
//   cell (gx, gy) -> index gy*width + gx, gy = 0 is the bottom (south) row.
//   minX = -(width*cellSize)/2, minY = -(height*cellSize)/2.
//
// Corridors are 2-cell-wide (128 unit) axis-aligned bands that join with a
// 2x2 overlap at bends. Each continuous corridor run is one sector. A door is
// a 1-cell-deep, 2-cell-wide slice across a straight run, converted into its
// own sector with ceiling === floor.

import { MONSTER_RULES } from './params.js';

export const CELL_SIZE = 64;
export const LOCK_COLORS = ['blue', 'yellow', 'red'];
export const LOCK_SPECIALS = { blue: 26, yellow: 27, red: 28 };
export const LOCK_TEXTURES = { blue: 'DOORBLU', yellow: 'DOORYEL', red: 'DOORRED' };
export const DOOR_SPECIAL = 1;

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

function tryPlaceRooms(rng, def) {
  const W = def.gridW;
  const H = def.gridH;
  const count = rng.int(def.rooms[0], def.rooms[1]);
  const margin = 2;
  const rooms = [];
  for (let i = 0; i < count; i++) {
    let placed = null;
    for (let tries = 0; tries < 260; tries++) {
      let gw, gh;
      if (tries < 120) {
        gw = rng.int(def.minDim, def.maxDim);
        gh = rng.int(def.minDim, def.maxDim);
      } else {
        gw = def.minDim;
        gh = def.minDim;
      }
      const gx = rng.int(margin, W - margin - gw);
      const gy = rng.int(margin, H - margin - gh);
      const candidate = { gx, gy, gw, gh };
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
 * Bands never overwrite room cells; they enter a room with their full 2-cell
 * width and overlap 2x2 at the bend.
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

  // Horizontal band (2 rows) from A's centre row to the corner columns, then
  // vertical band (2 cols) from the corner rows to B's centre row.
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

  // Vertical band (2 cols) from A's centre col to the corner rows, then
  // horizontal band (2 rows) from the corner columns to B's centre col.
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

  for (const ryOff of [0, -1]) {
    for (const cxOff of [0, -1]) addHV(ryOff, cxOff);
  }
  for (const cxOff of [0, -1]) {
    for (const ryOff of [0, -1]) addVH(cxOff, ryOff);
  }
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

/** Convert an array of cells to Set for blocking predicates. */
function cellSet(sliceList, from = 0) {
  const set = new Set();
  for (let i = from; i < sliceList.length; i++) {
    for (const c of sliceList[i].cells) set.add(c);
  }
  return set;
}

/** Slices are compatible if none of their cells touch (4-adjacency or shared). */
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

  // --- Room graph: valid 2-wide band routes between every pair.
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

  // Connectivity of the pair graph.
  const adj = rooms.map(() => []);
  for (const [a, b] of pairs) {
    adj[a].push(b);
    adj[b].push(a);
  }
  {
    const seen = new Uint8Array(rooms.length);
    const stack = [0];
    seen[0] = 1;
    let n = 0;
    while (stack.length) {
      const cur = stack.pop();
      n++;
      for (const nb of adj[cur]) {
        if (!seen[nb]) {
          seen[nb] = 1;
          stack.push(nb);
        }
      }
    }
    if (n !== rooms.length) return null;
  }

  // Randomised Prim spanning tree over the pair graph.
  const inTree = new Uint8Array(rooms.length);
  inTree[0] = 1;
  let treeCount = 1;
  const treeEdges = [];
  while (treeCount < rooms.length) {
    const frontier = [];
    for (const [a, b] of pairs) {
      if (inTree[a] !== inTree[b]) frontier.push([a, b]);
    }
    const edge = rng.pick(frontier);
    treeEdges.push(edge);
    const nextRoom = inTree[edge[0]] ? edge[1] : edge[0];
    inTree[nextRoom] = 1;
    treeCount++;
  }
  const treeKeys = new Set(treeEdges.map(([a, b]) => a * 1000 + b));
  const extraCandidates = pairs.filter(([a, b]) => !treeKeys.has(a * 1000 + b));
  const extraCount = Math.min(extraCandidates.length, Math.max(1, Math.floor(rooms.length / 4)));
  const extraEdges = rng.shuffle(extraCandidates).slice(0, extraCount);
  const allEdges = treeEdges.concat(extraEdges);

  // --- Carve corridor bands.
  const corridorCellSet = new Set();
  for (const [a, b] of allEdges) {
    const routes = pairRoutes.get(a * 1000 + b);
    // Prefer routes that add at least one new corridor cell.
    const withNew = routes.filter((rt) => rt.cells.some((c) => !corridorCellSet.has(c)));
    const pool = withNew.length ? withNew : routes;
    const route = rng.pick(pool);
    for (const c of route.cells) corridorCellSet.add(c);
  }
  if (corridorCellSet.size === 0) return null;

  // Every room<->corridor opening must be full band width (>= 2 cells). A band
  // grazing an unrelated room at a corner would create a 1-cell hole; reject
  // that layout and let the caller retry.
  function roomOpeningsWide() {
    for (const r of rooms) {
      const isCorridor = (x, y) => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const idx = y * W + x;
        return roomIdAt[idx] < 0 && corridorCellSet.has(idx);
      };
      const sides = [
        // north wall: cells at y = gy + gh, x = gx..gx+gw-1
        () => {
          const y = r.gy + r.gh;
          let run = 0;
          for (let x = r.gx; x < r.gx + r.gw; x++) {
            if (isCorridor(x, y)) run++;
            else {
              if (run === 1) return false;
              run = 0;
            }
          }
          return run !== 1;
        },
        () => {
          const y = r.gy - 1;
          let run = 0;
          for (let x = r.gx; x < r.gx + r.gw; x++) {
            if (isCorridor(x, y)) run++;
            else {
              if (run === 1) return false;
              run = 0;
            }
          }
          return run !== 1;
        },
        () => {
          const x = r.gx + r.gw;
          let run = 0;
          for (let y = r.gy; y < r.gy + r.gh; y++) {
            if (isCorridor(x, y)) run++;
            else {
              if (run === 1) return false;
              run = 0;
            }
          }
          return run !== 1;
        },
        () => {
          const x = r.gx - 1;
          let run = 0;
          for (let y = r.gy; y < r.gy + r.gh; y++) {
            if (isCorridor(x, y)) run++;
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
  if (!roomOpeningsWide()) return null;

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

  // --- Sector ids: rooms 0..R-1, corridor runs next, doors appended later.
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

  // Room cell lists for quick lookups.
  const roomCells = rooms.map(() => []);
  for (let i = 0; i < N; i++) {
    const rid = roomIdAt[i];
    if (rid >= 0) roomCells[rid].push(i);
  }

  // --- Start and exit rooms: farthest pair in cell graph (doors not yet cut).
  const centerIdx = rooms.map((r) => {
    const [cx, cy] = cellXY(r);
    return cy * W + cx;
  });
  const roomDist = rooms.map((_, i) => {
    const res = bfsCells(cells, W, H, centerIdx[i], null);
    return rooms.map((__, j) => res.dist[centerIdx[j]]);
  });
  let bestDist = -1;
  const bestPairs = [];
  for (let a = 0; a < rooms.length; a++) {
    for (let b = a + 1; b < rooms.length; b++) {
      const d = roomDist[a][b];
      if (d < 0) continue;
      if (d > bestDist) {
        bestDist = d;
        bestPairs.length = 0;
        bestPairs.push([a, b]);
      } else if (d === bestDist) {
        bestPairs.push([a, b]);
      }
    }
  }
  if (bestPairs.length === 0) return null;
  const chosenPair = rng.pick(bestPairs);
  const swap = rng.chance(0.5);
  const startRoom = swap ? chosenPair[1] : chosenPair[0];
  const exitRoom = swap ? chosenPair[0] : chosenPair[1];
  const startCell = centerIdx[startRoom];
  const exitCell = centerIdx[exitRoom];

  // --- Door slice candidates: 2 cells across a straight, isolated corridor
  // run, with 2 same-sector corridor neighbours on both sides.
  const slices = [];
  const seenSlice = new Set();
  function isVoid(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return true;
    return cells[y * W + x] < 0;
  }
  function addSlice(dir, x, y) {
    let a, b, negA, negB, posA, posB;
    if (dir === 'h') {
      // 1 col x 2 rows, walk east/west.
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
      // 2 cols x 1 row, walk north/south.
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
  if (slices.length === 0) return null;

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

  // --- Plan doors & keys.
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
        // Pick attemptK non-touching lock slices, ordered along the path.
        const shuffled = rng.shuffle(lockCandidates);
        const picked = [];
        for (const sl of shuffled) {
          if (picked.length >= attemptK) break;
          if (picked.every((p) => slicesCompatible(p, sl, W))) picked.push(sl);
        }
        if (picked.length < attemptK) continue;
        picked.sort((a, b) => a.pathPos - b.pathPos);
        const colors = colorPool.slice(0, attemptK);
        // Regions before each lock: block locks i..k-1.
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
        // BFS simulation with keys collected from rooms.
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
            // Locked door cells are only passable with the matching key.
            if (lockByCell.has(ni) && !haveKeys.has(lockByCell.get(ni))) continue;
            visited[ni] = 1;
            queue.push(ni);
          }
        }
        if (!reachedRooms.has(exitRoom)) continue;
        if (chosenRooms.some((rid) => !reachedRooms.has(rid))) continue;
        // Re-check each key room reachable before its own lock.
        for (let i = 0; i < attemptK; i++) {
          const blocked = cellSet(picked, i);
          const res = bfsCells(cells, W, H, startCell, (c) => blocked.has(c));
          if (!roomCells[chosenRooms[i]].some((c) => res.dist[c] >= 0)) ok = false;
        }
        if (!ok) continue;
        // Start room must be leaveable without keys.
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
        // Accept.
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

  // --- Assign door sectors (after corridor sectors so open < door ids).
  for (let i = 0; i < doorPlan.length; i++) {
    const d = doorPlan[i];
    d.sectorId = firstDoorSector + i;
    for (const c of d.cells) cells[c] = d.sectorId;
  }
  const doorBySector = new Map();
  for (const d of doorPlan) doorBySector.set(d.sectorId, d);

  // --- Sector definitions from curated theme looks.
  // Every corridor sector shares the single corridor look. Rooms cycle
  // through the curated room looks (good spread); start/exit rooms are
  // reassigned to a safe (non-pool) look if the cycle would give them a pool.
  const corridorLook = themeDef.corridor;
  const corridorFloorFlat = corridorLook.floor;
  const corridorCeilingFlat = corridorLook.ceiling;
  const corridorLightRaw = Math.round(rng.int(corridorLook.light[0], corridorLook.light[1]) / 8) * 8;
  const clampedCorridorLight = Math.max(96, Math.min(240, corridorLightRaw));

  const lookList = themeDef.rooms;
  const lookOrder = rng.shuffle(lookList.map((_, i) => i));
  const safeLookIdx = lookList.map((l, i) => (l.pool ? -1 : i)).filter((i) => i >= 0);
  const lookUseCount = new Array(lookList.length).fill(0);
  const roomLookIdx = new Array(rooms.length).fill(0);
  if (safeLookIdx.length === 0) return null;
  for (const r of rooms) {
    let li = lookOrder[r.id % lookList.length];
    if (lookList[li].pool && (r.id === startRoom || r.id === exitRoom)) {
      // Reassign deterministically to the least-used safe look.
      li = safeLookIdx.reduce((best, cur) => (lookUseCount[cur] < lookUseCount[best] ? cur : best), safeLookIdx[0]);
    }
    roomLookIdx[r.id] = li;
    lookUseCount[li]++;
  }

  // --- Sunken hazard pools: small rectangles strictly inside pool-look
  // rooms, leaving a >= 1-cell safe ring on every side.
  const poolRooms = [];
  let nextSectorId = firstDoorSector + doorPlan.length;
  for (const r of rooms) {
    const look = lookList[roomLookIdx[r.id]];
    if (!look.pool) continue;
    const iw = r.gw - 2; // interior cells after the 1-cell safe ring
    const ih = r.gh - 2;
    if (iw < 1 || ih < 1) return null;
    // Scaled to the room: 3-wide room (interior 1) gets 1x1; larger rooms
    // get 2..3 cells per side (clamped to the interior).
    const pw = iw <= 1 ? 1 : rng.int(Math.min(2, iw), Math.min(3, iw));
    const ph = ih <= 1 ? 1 : rng.int(Math.min(2, ih), Math.min(3, ih));
    const px = r.gx + 1 + rng.int(0, iw - pw);
    const py = r.gy + 1 + rng.int(0, ih - ph);
    const sectorId = nextSectorId++;
    const poolCells = [];
    for (let y = py; y < py + ph; y++) {
      for (let x = px; x < px + pw; x++) {
        const idx = y * W + x;
        cells[idx] = sectorId;
        poolCells.push(idx);
      }
    }
    poolRooms.push({
      roomId: r.id,
      sectorId,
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
  const totalSectors = nextSectorId;

  const sectorDefs = new Array(totalSectors);
  const sectorTrim = new Array(totalSectors).fill(themeDef.corridor.trim);
  const sectorWall = new Array(totalSectors).fill(themeDef.corridor.wall);

  for (const r of rooms) {
    const look = lookList[roomLookIdx[r.id]];
    const roll = rng.next();
    const floor = roll < 0.22 ? 16 : roll < 0.38 ? -16 : 0;
    const ceilMin = Math.max(112, look.ceil[0]);
    const ceilMax = Math.max(ceilMin, look.ceil[1]);
    let ceiling = Math.round(rng.int(ceilMin, ceilMax) / 8) * 8;
    ceiling = Math.min(320, Math.max(96, ceiling));
    if (ceiling < floor + 96) ceiling = floor + 96;
    const light = Math.round(rng.int(look.light[0], look.light[1]) / 8) * 8;
    sectorDefs[r.id] = {
      id: r.id,
      floor,
      ceiling,
      floorFlat: look.floor,
      ceilingFlat: look.ceiling,
      light: Math.max(96, Math.min(240, light)),
      special: 0,
      tag: 0,
      kind: r.id === exitRoom ? 'exit' : 'room',
    };
    sectorTrim[r.id] = look.trim;
    sectorWall[r.id] = look.wall;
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
      ceiling: themeDef.corridorCeiling,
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

  // Placement cells per room exclude sunken pool cells: keys, suits and all
  // things may only spawn on the safe room ring.
  for (const r of rooms) {
    roomCells[r.id] = roomCells[r.id].filter((c) => cells[c] === r.id);
  }

  // --- Start position & angle (facing exit).
  const minX = -(W * CELL_SIZE) / 2;
  const minY = -(H * CELL_SIZE) / 2;
  const [rsx, rsy] = cellXY(rooms[startRoom]);
  const [rex, rey] = cellXY(rooms[exitRoom]);
  const start = {
    x: minX + rsx * CELL_SIZE + CELL_SIZE / 2,
    y: minY + rsy * CELL_SIZE + CELL_SIZE / 2,
    angle: 0,
    roomId: startRoom,
  };
  const dx = minX + rex * CELL_SIZE + CELL_SIZE / 2 - start.x;
  const dy = minY + rey * CELL_SIZE + CELL_SIZE / 2 - start.y;
  let ang = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
  ang = ((ang % 360) + 360) % 360;
  start.angle = ang;

  // Monster/item count target (area based).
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
