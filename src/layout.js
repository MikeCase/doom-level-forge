// Layout planning: rooms, L-shaped corridors, doors, locks, keys, start/exit.
// Pure grid logic on the contract's cell convention:
//   cell (gx, gy) -> index gy*width + gx, gy = 0 is the bottom (south) row.
//   minX = -(width*cellSize)/2, minY = -(height*cellSize)/2.

import { SIZE_DEFS, MONSTER_RULES } from './params.js';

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
      var gw, gh;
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
 * Compute valid L routes between two rooms.
 * Returns array of { cells: [idx...], kind: 'hv'|'vh' } where cells are corridor
 * cells only (cells inside the two endpoint rooms are excluded).
 */
function lRoutesBetween(a, b, roomIdAt, W, H) {
  const [ax, ay] = cellXY(a);
  const [bx, by] = cellXY(b);
  const aId = a.id;
  const bId = b.id;
  const routes = [];

  function hThenV() {
    const pts = [];
    const sx = Math.sign(bx - ax);
    for (let x = ax; ; x += sx) {
      pts.push([x, ay]);
      if (x === bx) break;
    }
    const sy = Math.sign(by - ay);
    for (let y = ay + sy; sy !== 0 && y !== by + sy; y += sy) {
      pts.push([bx, y]);
    }
    return pts;
  }
  function vThenH() {
    const pts = [];
    const sy = Math.sign(by - ay);
    for (let y = ay; ; y += sy) {
      pts.push([ax, y]);
      if (y === by) break;
    }
    const sx = Math.sign(bx - ax);
    for (let x = ax + sx; sx !== 0 && x !== bx + sx; x += sx) {
      pts.push([x, by]);
    }
    return pts;
  }

  const variants = [
    ['hv', hThenV()],
    ['vh', vThenH()],
  ];
  const seen = new Set();
  for (const [kind, pts] of variants) {
    const cells = [];
    let valid = true;
    for (const [x, y] of pts) {
      if (x < 0 || y < 0 || x >= W || y >= H) {
        valid = false;
        break;
      }
      const idx = y * W + x;
      const rid = roomIdAt[idx];
      if (rid === aId || rid === bId) continue;
      if (rid >= 0) {
        valid = false;
        break;
      }
      cells.push(idx);
    }
    if (!valid) continue;
    const key = cells.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    routes.push({ cells, kind });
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

  // --- Room graph: all valid L routes between pairs.
  const pairRoutes = new Map(); // key "a-b" -> routes
  const pairs = [];
  for (let a = 0; a < rooms.length; a++) {
    for (let b = a + 1; b < rooms.length; b++) {
      const routes = lRoutesBetween(rooms[a], rooms[b], roomIdAt, W, H);
      if (routes.length > 0) {
        pairRoutes.set(a * 1000 + b, routes);
        pairs.push([a, b]);
      }
    }
  }
  if (pairs.length === 0) return null;

  // Check connectivity of the pair graph.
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

  // --- Carve corridors.
  const corridorCellSet = new Set();
  for (const [a, b] of allEdges) {
    const routes = pairRoutes.get(a * 1000 + b);
    // Prefer routes that add at least one new corridor cell.
    const withNew = routes.filter((rt) => rt.cells.some((c) => !corridorCellSet.has(c)));
    const pool = withNew.length ? withNew : routes;
    const route = rng.pick(pool);
    for (const c of route.cells) corridorCellSet.add(c);
  }
  const corridorCells = Array.from(corridorCellSet).sort((x, y) => x - y);
  if (corridorCells.length === 0) return null;

  // --- Assign sector ids. Rooms 0..R-1, corridor cells row-major after.
  const cells = new Int32Array(N).fill(-1);
  for (const r of rooms) {
    for (let y = r.gy; y < r.gy + r.gh; y++) {
      for (let x = r.gx; x < r.gx + r.gw; x++) {
        cells[y * W + x] = r.id;
      }
    }
  }
  const corridorSectorIds = new Map();
  let nextSector = rooms.length;
  for (const idx of corridorCells) {
    cells[idx] = nextSector;
    corridorSectorIds.set(idx, nextSector);
    nextSector++;
  }
  const sectorKind = new Array(nextSector).fill('corridor');
  for (const r of rooms) sectorKind[r.id] = 'room';

  // Room cell lists for quick lookups.
  const roomCells = rooms.map(() => []);
  for (let i = 0; i < N; i++) {
    const rid = roomIdAt[i];
    if (rid >= 0) roomCells[rid].push(i);
  }

  // --- Choose start and exit rooms: farthest pair in cell graph.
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

  // --- Candidate straight corridor cells.
  const straightCells = [];
  const straightNeighbors = new Map();
  for (const idx of corridorCells) {
    const cx = idx % W;
    const cy = (idx - cx) / W;
    const open = [];
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (cells[ni] >= 0) open.push({ idx: ni, dx, dy, rid: roomIdAt[ni] });
    }
    if (open.length !== 2) continue;
    if (open[0].dx !== -open[1].dx || open[0].dy !== -open[1].dy) continue;
    // Both neighbours must be corridor cells (not room cells, not doors yet).
    if (open[0].rid >= 0 || open[1].rid >= 0) continue;
    straightCells.push(idx);
    straightNeighbors.set(idx, [open[0].idx, open[1].idx]);
  }

  // --- Path start -> exit for lock placement.
  const path = shortestPath(cells, W, H, startCell, exitCell, null);
  if (!path) return null;
  const pathPos = new Map();
  path.forEach((c, i) => pathPos.set(c, i));

  // Locked door candidates: straight corridor cells on the path whose removal
  // disconnects start from exit.
  const lockCandidates = [];
  for (const idx of straightCells) {
    if (!pathPos.has(idx)) continue;
    // Must not be adjacent to a room cell (keeps door between corridor cells).
    const res = bfsCells(cells, W, H, startCell, (c) => c === idx);
    if (res.dist[exitCell] < 0) lockCandidates.push(idx);
  }

  // --- Plan doors & keys.
  const doorPlan = []; // {cell, locked, color, special, faceTex, neighbors}
  const usedDoorCells = new Set();
  const keysPlan = []; // {color, roomId}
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
        // Pick attemptK candidates with spacing (not adjacent cells).
        const shuffled = rng.shuffle(lockCandidates);
        const picked = [];
        for (const c of shuffled) {
          if (picked.length >= attemptK) break;
          if (picked.every((p) => Math.abs((p % W) - (c % W)) + Math.abs(Math.floor(p / W) - Math.floor(c / W)) > 1)) {
            picked.push(c);
          }
        }
        if (picked.length < attemptK) continue;
        picked.sort((a, b) => pathPos.get(a) - pathPos.get(b));
        const colors = colorPool.slice(0, attemptK);
        // Regions before each lock: block locks i..k-1.
        const chosenRooms = [];
        let ok = true;
        for (let i = 0; i < attemptK; i++) {
          const blockSet = new Set(picked.slice(i));
          const res = bfsCells(cells, W, H, startCell, (c) => blockSet.has(c));
          // Candidate rooms with at least one reachable cell, not yet used.
          const cand = [];
          for (const r of rooms) {
            if (chosenRooms.includes(r.id)) continue;
            if (r.id === exitRoom) continue;
            if (roomCells[r.id].some((c) => res.dist[c] >= 0)) cand.push(r.id);
          }
          // Prefer rooms that are not the start room.
          let nonStart = cand.filter((rid) => rid !== startRoom);
          const pool = nonStart.length ? nonStart : cand;
          if (pool.length === 0) {
            ok = false;
            break;
          }
          chosenRooms.push(rng.pick(pool));
        }
        if (!ok) continue;
        // Simulate keys & doors to verify reachability.
        const keyByRoom = new Map();
        chosenRooms.forEach((rid, i) => keyByRoom.set(rid, colors[i]));
        const lockByCell = new Map();
        picked.forEach((c, i) => lockByCell.set(c, colors[i]));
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
        // Verify each key becomes reachable before its own door from a static
        // key-free BFS condition: key room reachable with locks i..k-1 blocked.
        // (Constructed above, re-check quickly:)
        for (let i = 0; i < attemptK; i++) {
          const blockSet = new Set(picked.slice(i));
          const res = bfsCells(cells, W, H, startCell, (c) => blockSet.has(c));
          if (!roomCells[chosenRooms[i]].some((c) => res.dist[c] >= 0)) ok = false;
        }
        if (!ok) continue;
        // Verify start room can be left with no keys: at least one cell outside
        // the start room reachable without crossing any locked door.
        {
          const blockSet = new Set(picked);
          const res = bfsCells(cells, W, H, startCell, (c) => blockSet.has(c));
          let canLeave = false;
          for (let i = 0; i < N; i++) {
            if (res.dist[i] >= 0 && roomIdAt[i] !== startRoom && cells[i] >= 0) {
              // Must have reached a non-start-room cell (corridor counts).
              canLeave = true;
              break;
            }
          }
          if (!canLeave) continue;
        }
        // Accept.
        planned = true;
        picked.forEach((c, i) => {
          const color = colors[i];
          usedDoorCells.add(c);
          doorPlan.push({
            cell: c,
            sectorId: corridorSectorIds.get(c),
            locked: true,
            color,
            special: LOCK_SPECIALS[color],
            faceTex: LOCK_TEXTURES[color],
            neighbors: straightNeighbors.get(c),
          });
        });
        chosenRooms.forEach((rid, i) => {
          keysPlan.push({ color: colors[i], roomId: rid });
        });
      }
    }
    if (!planned) return null;
  }

  // Manual doors (special 1). One for small/medium, one or two for large.
  {
    const want = sizeDef.id === 'large' ? rng.int(1, 2) : 1;
    const cand = straightCells.filter((c) => {
      if (usedDoorCells.has(c)) return false;
      if (c === startCell || c === exitCell) return false;
      // Not adjacent to any existing door cell.
      const cx = c % W;
      const cy = (c - cx) / W;
      for (const d of doorPlan) {
        const dx = d.cell % W;
        const dy = (d.cell - dx) / W;
        if (Math.abs(cx - dx) + Math.abs(cy - dy) <= 1) return false;
      }
      return true;
    });
    const pickedManual = [];
    for (const c of rng.shuffle(cand)) {
      if (pickedManual.length >= want) break;
      const cx = c % W;
      const cy = (c - cx) / W;
      if (pickedManual.some((p) => Math.abs((p % W) - cx) + Math.abs(Math.floor(p / W) - cy) <= 1)) {
        continue;
      }
      pickedManual.push(c);
    }
    for (const c of pickedManual) {
      usedDoorCells.add(c);
      doorPlan.push({
        cell: c,
        sectorId: corridorSectorIds.get(c),
        locked: false,
        color: null,
        special: DOOR_SPECIAL,
        faceTex: themeDef.doorFace,
        neighbors: straightNeighbors.get(c),
      });
    }
  }

  // --- Sector definitions.
  const sectorDefs = new Array(nextSector);
  const corridorFloorFlat = themeDef.floorFlats[0];
  const corridorCeilingFlat = themeDef.ceilFlats[0];
  const corridorLight = Math.round(
    (themeDef.light[0] + Math.min(themeDef.light[1], themeDef.light[0] + 64)) / 16
  ) * 8;
  const clampedCorridorLight = Math.max(96, Math.min(240, corridorLight));

  for (const r of rooms) {
    const roll = rng.next();
    const floor = roll < 0.22 ? 16 : roll < 0.38 ? -16 : 0;
    const ceilMin = Math.max(112, themeDef.ceilMin || 112);
    const ceilMax = themeDef.ceilMax || 256;
    let ceiling = Math.round(rng.int(ceilMin, ceilMax) / 8) * 8;
    ceiling = Math.min(320, Math.max(96, ceiling));
    if (ceiling < floor + 96) ceiling = floor + 96;
    const light = Math.round(rng.int(themeDef.light[0], themeDef.light[1]) / 8) * 8;
    sectorDefs[r.id] = {
      id: r.id,
      floor,
      ceiling,
      floorFlat: rng.pick(themeDef.floorFlats),
      ceilingFlat: rng.pick(themeDef.ceilFlats),
      light: Math.max(96, Math.min(240, light)),
      special: 0,
      tag: 0,
      kind: r.id === exitRoom ? 'exit' : 'room',
    };
  }
  const doorBySector = new Map();
  for (const d of doorPlan) doorBySector.set(d.sectorId, d);
  for (const idx of corridorCells) {
    const sid = corridorSectorIds.get(idx);
    const door = doorBySector.get(sid);
    if (door) {
      sectorDefs[sid] = {
        id: sid,
        floor: 0,
        ceiling: 0,
        floorFlat: corridorFloorFlat,
        ceilingFlat: corridorCeilingFlat,
        light: clampedCorridorLight,
        special: 0,
        tag: 0,
        kind: 'door',
      };
    } else {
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
    }
  }
  // Update sectorKind for door cells.
  for (const d of doorPlan) sectorKind[d.sectorId] = 'door';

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
    sectorKind,
    doorBySector,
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
