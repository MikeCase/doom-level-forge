// Geometry builder: grid sectors -> welded vertices, linedefs, sidedefs, sectors.
// Winding rule: the FRONT sector is on the RIGHT of v1 -> v2.

import { CELL_SIZE, LOCK_TEXTURES } from './layout.js';

export const EXIT_SPECIAL = 11;
export const DOOR_TRACK_TEXTURE = 'DOORTRAK';

/**
 * Build vertices / linedefs / sidedefs / sectors from a planned layout.
 * Deterministic for a given layout + rng stream.
 */
export function buildGeometry(layout, themeDef, rng) {
  const { width: W, height: H, cells, sectorDefs, doorBySector } = layout;
  const minX = -(W * CELL_SIZE) / 2;
  const minY = -(H * CELL_SIZE) / 2;

  // Collect raw boundary edges grouped so collinear contiguous edges merge.
  // key: axis|fixed|sector|neighbour|dir
  const groups = new Map();
  function addGroup(axis, fixed, s, t, dir, a, b) {
    const key = `${axis}|${fixed}|${s}|${t}|${dir}`;
    let g = groups.get(key);
    if (!g) {
      g = { axis, fixed, s, t, dir, intervals: [] };
      groups.set(key, g);
    }
    g.intervals.push([a, b]);
  }

  for (let gy = 0; gy < H; gy++) {
    for (let gx = 0; gx < W; gx++) {
      const s = cells[gy * W + gx];
      if (s < 0) continue;
      const x0 = minX + gx * CELL_SIZE;
      const x1 = x0 + CELL_SIZE;
      const y0 = minY + gy * CELL_SIZE;
      const y1 = y0 + CELL_SIZE;

      // West edge (direction north: right side is east = this cell)
      let t = gx > 0 ? cells[gy * W + gx - 1] : -1;
      if (t !== s && !(t >= 0 && s > t)) addGroup('v', x0, s, t, 1, y0, y1);
      // North edge (direction east: right side is south = this cell)
      t = gy < H - 1 ? cells[(gy + 1) * W + gx] : -1;
      if (t !== s && !(t >= 0 && s > t)) addGroup('h', y1, s, t, 1, x0, x1);
      // East edge (direction south: right side is west = this cell)
      t = gx < W - 1 ? cells[gy * W + gx + 1] : -1;
      if (t !== s && !(t >= 0 && s > t)) addGroup('v', x1, s, t, -1, y0, y1);
      // South edge (direction west: right side is north = this cell)
      t = gy > 0 ? cells[(gy - 1) * W + gx] : -1;
      if (t !== s && !(t >= 0 && s > t)) addGroup('h', y0, s, t, -1, x0, x1);
    }
  }

  // Merge intervals inside each group and sort deterministically.
  const groupList = Array.from(groups.values()).sort((a, b) => {
    if (a.s !== b.s) return a.s - b.s;
    if (a.t !== b.t) return a.t - b.t;
    if (a.axis !== b.axis) return a.axis < b.axis ? -1 : 1;
    if (a.fixed !== b.fixed) return a.fixed - b.fixed;
    return a.dir - b.dir;
  });

  const vertexMap = new Map();
  const vertices = [];
  function vertex(x, y) {
    const key = `${x},${y}`;
    const found = vertexMap.get(key);
    if (found !== undefined) return found;
    const idx = vertices.length;
    vertices.push({ x, y });
    vertexMap.set(key, idx);
    return idx;
  }

  const linedefs = [];
  const sidedefs = [];

  function addSide(sector, upper, lower, middle) {
    const idx = sidedefs.length;
    sidedefs.push({ sector, upper, lower, middle });
    return idx;
  }

  for (const g of groupList) {
    g.intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [];
    for (const iv of g.intervals) {
      const last = merged[merged.length - 1];
      if (last && iv[0] <= last[1]) {
        if (iv[1] > last[1]) last[1] = iv[1];
      } else {
        merged.push([iv[0], iv[1]]);
      }
    }
    for (const [a, b] of merged) {
      if (b <= a) continue; // no zero-length
      let ax, ay, bx, by;
      if (g.axis === 'v') {
        if (g.dir === 1) {
          ax = g.fixed;
          ay = a;
          bx = g.fixed;
          by = b;
        } else {
          ax = g.fixed;
          ay = b;
          bx = g.fixed;
          by = a;
        }
      } else {
        if (g.dir === 1) {
          ax = a;
          ay = g.fixed;
          bx = b;
          by = g.fixed;
        } else {
          ax = b;
          ay = g.fixed;
          bx = a;
          by = g.fixed;
        }
      }
      const v1 = vertex(ax, ay);
      const v2 = vertex(bx, by);
      const s = g.s;
      const t = g.t;
      const sdS = sectorDefs[s];
      let flags, special, tag, front, back, kind, lock;
      tag = 0;
      if (t < 0) {
        flags = 1; // ML_BLOCKING one-sided wall
        special = 0;
        back = -1;
        kind = 'wall';
        lock = null;
        const middle = sdS.kind === 'door' ? DOOR_TRACK_TEXTURE : rng.pick(themeDef.walls);
        front = addSide(s, '-', '-', middle);
      } else {
        flags = 4; // ML_TWOSIDED
        const sdT = sectorDefs[t];
        if (sdS.kind === 'door' || sdT.kind === 'door') {
          const doorSector = sdS.kind === 'door' ? s : t;
          const door = doorBySector.get(doorSector);
          special = door.special;
          kind = door.locked ? 'locked' : 'door';
          lock = door.color || null;
          const face = door.locked ? LOCK_TEXTURES[door.color] || door.faceTex : door.faceTex;
          front = addSide(s, face, '-', '-');
          back = addSide(t, face, '-', '-');
        } else {
          special = 0;
          kind = 'portal';
          lock = null;
          const upper = sdS.ceiling !== sdT.ceiling ? rng.pick(themeDef.upper) : '-';
          const lower = sdS.floor !== sdT.floor ? rng.pick(themeDef.supports) : '-';
          front = addSide(s, upper, lower, '-');
          back = addSide(t, upper, lower, '-');
        }
      }
      linedefs.push({ v1, v2, flags, special, tag, front, back, kind, lock });
    }
  }

  // --- Exit switch: longest one-sided wall of the exit room.
  const exitSector = layout.exitRoom;
  let exitIdx = -1;
  let exitLen = -1;
  for (let i = 0; i < linedefs.length; i++) {
    const ld = linedefs[i];
    if (ld.back !== -1 || ld.kind !== 'wall') continue;
    if (sidedefs[ld.front].sector !== exitSector) continue;
    const a = vertices[ld.v1];
    const b = vertices[ld.v2];
    const len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (len > exitLen) {
      exitLen = len;
      exitIdx = i;
    }
  }
  if (exitIdx < 0) {
    throw new Error('exit room has no wall');
  }
  {
    const ld = linedefs[exitIdx];
    ld.special = EXIT_SPECIAL;
    ld.kind = 'exit';
    sidedefs[ld.front].middle = themeDef.exitTex;
  }
  const ea = vertices[linedefs[exitIdx].v1];
  const eb = vertices[linedefs[exitIdx].v2];
  const exit = {
    sectorId: exitSector,
    roomId: layout.exitRoom,
    x: Math.round((ea.x + eb.x) / 2),
    y: Math.round((ea.y + eb.y) / 2),
    linedef: exitIdx,
  };

  // --- Sectors and rooms in public shape.
  const sectors = sectorDefs.map((sd) => ({
    id: sd.id,
    floor: sd.floor,
    ceiling: sd.ceiling,
    floorFlat: sd.floorFlat,
    ceilingFlat: sd.ceilingFlat,
    light: sd.light,
    special: sd.special,
    tag: sd.tag,
    kind: sd.kind,
  }));

  const rooms = layout.rooms.map((r) => {
    const sd = sectorDefs[r.id];
    return {
      id: r.id,
      sectorId: r.id,
      gx: r.gx,
      gy: r.gy,
      gw: r.gw,
      gh: r.gh,
      centerX: minX + (r.gx + r.gw / 2) * CELL_SIZE,
      centerY: minY + (r.gy + r.gh / 2) * CELL_SIZE,
      floor: sd.floor,
      ceiling: sd.ceiling,
      light: sd.light,
    };
  });

  return {
    bounds: { minX, minY, maxX: -minX, maxY: -minY },
    vertices,
    linedefs,
    sidedefs,
    sectors,
    rooms,
    exit,
  };
}
