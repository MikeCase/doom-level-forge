// Geometry builder: grid sectors -> welded vertices, linedefs, sidedefs, sectors.
// Winding rule: the FRONT sector is on the RIGHT of v1 -> v2.

import { CELL_SIZE, LOCK_TEXTURES } from './layout.js';
import { getTextureCatalog } from './texture-catalog.js';
import { xoffForTextures } from './alignment.js';

export const EXIT_SPECIAL = 11;
export const DOOR_TRACK_TEXTURE = 'DOORTRAK';

/**
 * Build vertices / linedefs / sidedefs / sectors from a planned layout.
 * Deterministic for a given layout + rng stream.
 */
export function buildGeometry(layout, themeDef, rng, catalog = getTextureCatalog('doom2')) {
  const corridorWallTexture = themeDef.corridor.wall;
  const textureWidths = new Map((catalog?.textures || []).map((t) => [t.name, t]));
  void rng; // geometry is fully deterministic from layouts + curated looks
  const { width: W, height: H, cells, sectorDefs, doorBySector, sectorWall, sectorTrim } = layout;
  const pillarCells = layout.pillarCells || new Set();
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

  /**
   * Decide whether this cell edge emits a linedef and with which orientation.
   * The emitting cell is always on the RIGHT of the emitted segment (front).
   * For door boundaries only the open side emits, so front = open sector and
   * back = door sector (vanilla EV_VerticalDoor needs the door on the back).
   */
  function emitBoundary(axis, fixed, s, t, dir, a, b) {
    if (t === s) return;
    if (t >= 0) {
      const sDoor = sectorDefs[s].kind === 'door';
      const tDoor = sectorDefs[t].kind === 'door';
      if (sDoor || tDoor) {
        if (sDoor) return; // door side never emits
        addGroup(axis, fixed, s, t, dir, a, b); // open -> door: front open, back door
        return;
      }
      if (s > t) return; // regular two-sided: emit once from lower sector id
    }
    addGroup(axis, fixed, s, t, dir, a, b);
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
      emitBoundary('v', x0, s, t, 1, y0, y1);
      // North edge (direction east: right side is south = this cell)
      t = gy < H - 1 ? cells[(gy + 1) * W + gx] : -1;
      emitBoundary('h', y1, s, t, 1, x0, x1);
      // East edge (direction south: right side is west = this cell)
      t = gx < W - 1 ? cells[gy * W + gx + 1] : -1;
      emitBoundary('v', x1, s, t, -1, y0, y1);
      // South edge (direction west: right side is north = this cell)
      t = gy > 0 ? cells[(gy - 1) * W + gx] : -1;
      emitBoundary('h', y0, s, t, -1, x0, x1);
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

  function addSide(sector, upper, lower, middle, startCoord) {
    const idx = sidedefs.length;
    const xoff = xoffForTextures(textureWidths, { upper, lower, middle }, startCoord ?? 0);
    sidedefs.push({ sector, upper, lower, middle, xoff, yoff: 0 });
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
      const v1Coord = g.axis === 'h' ? ax : ay;
      const v2Coord = g.axis === 'h' ? bx : by;
      let flags, special, tag, front, back, kind, lock;
      tag = 0;
      if (t < 0) {
        // One-sided walls: ML_BLOCKING; DOORTRAK jambs are also bottom-pegged
        // (ML_DONTPEGBOTTOM) so the track stays flush with the floor while the
        // door ceiling moves (verified in Chocolate Doom r_segs.c).
        special = 0;
        back = -1;
        kind = 'wall';
        lock = null;
        if (sdS.kind === 'door') {
          flags = 1 | 16; // ML_BLOCKING | ML_DONTPEGBOTTOM
          front = addSide(s, '-', '-', DOOR_TRACK_TEXTURE, v1Coord);
        } else {
          flags = 1; // ML_BLOCKING, top-pegged to the ceiling (default)
          front = addSide(s, '-', '-', sectorWall[s], v1Coord);
        }
      } else {
        flags = 4; // ML_TWOSIDED (upper/lower default pegging, flush at opening)
        const sdT = sectorDefs[t];
        if (sdT.kind === 'door') {
          // Open sector s is FRONT (right), door sector t is BACK (left).
          const door = doorBySector.get(t);
          if (door.secret) {
            // Disguised hidden door: special 1, corridor wall texture as the
            // front upper border (never a door face), back upper '-'.
            special = 1;
            kind = 'secret-door';
            lock = null;
            front = addSide(s, corridorWallTexture, '-', '-', v1Coord);
            back = addSide(t, '-', '-', '-', v2Coord);
          } else {
            special = door.special;
            kind = door.locked ? 'locked' : 'door';
            lock = door.color || null;
            const face = door.locked ? LOCK_TEXTURES[door.color] || door.faceTex : door.faceTex;
            front = addSide(s, face, '-', '-', v1Coord);
            back = addSide(t, '-', '-', '-', v2Coord);
          }
        } else if (sdS.kind === 'door') {
          throw new Error('door boundary emitted with door on front side');
        } else {
          special = 0;
          kind = 'portal';
          lock = null;
          // Trim from the adjoining look, deterministic and identical on both
          // sidedefs. Room present -> that room's trim; corridor/corridor ->
          // corridor trim; two rooms/pool boundary -> lower sector id (room).
          let trim;
          const sCorr = sdS.kind === 'corridor';
          const tCorr = sdT.kind === 'corridor';
          if (sCorr && tCorr) trim = themeDef.corridor.trim;
          else if (!sCorr && !tCorr) trim = sectorTrim[s < t ? s : t];
          else trim = sCorr ? sectorTrim[t] : sectorTrim[s];
          const upper =
            sdS.ceiling !== sdT.ceiling || sdS.ceilingFlat !== sdT.ceilingFlat ? trim : '-';
          const lower = sdS.floor !== sdT.floor || sdS.floorFlat !== sdT.floorFlat ? trim : '-';
          front = addSide(s, upper, lower, '-', v1Coord);
          back = addSide(t, upper, lower, '-', v2Coord);
        }
      }
      linedefs.push({ v1, v2, flags, special, tag, front, back, kind, lock });
    }
  }

  // --- Exit switch: longest one-sided room-boundary wall of the exit room
  // (never a pillar wall).
  const exitSector = layout.exitRoom;
  const cellIdxAt = (x, y) => {
    const gx = Math.floor((x - minX) / CELL_SIZE);
    const gy = Math.floor((y - minY) / CELL_SIZE);
    if (gx < 0 || gy < 0 || gx >= W || gy >= H) return -1;
    return gy * W + gx;
  };
  let exitIdx = -1;
  let exitLen = -1;
  for (let i = 0; i < linedefs.length; i++) {
    const ld = linedefs[i];
    if (ld.back !== -1 || ld.kind !== 'wall') continue;
    if (sidedefs[ld.front].sector !== exitSector) continue;
    const a = vertices[ld.v1];
    const b = vertices[ld.v2];
    const len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (len <= exitLen) continue;
    // Left side of front-facing edge = void side of a one-sided wall.
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    const ux = dx / l;
    const uy = dy / l;
    const px = a.x + dx * 0.37 - uy * 4;
    const py = a.y + dy * 0.37 + ux * 4;
    if (pillarCells.has(cellIdxAt(px, py))) continue;
    exitLen = len;
    exitIdx = i;
  }
  if (exitIdx < 0) {
    throw new Error('exit room has no wall');
  }
  {
    const ld = linedefs[exitIdx];
    ld.special = EXIT_SPECIAL;
    ld.kind = 'exit';
    const sd = sidedefs[ld.front];
    sd.middle = themeDef.exitTex;
    // Recompute alignment for the switch texture width (exit overrides wall).
    const ea0 = vertices[ld.v1];
    const eb0 = vertices[ld.v2];
    sd.xoff = xoffForTextures(textureWidths, sd, ea0.y === eb0.y ? ea0.x : ea0.y);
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
      landmark: layout.roomLandmarks ? layout.roomLandmarks[r.id] ?? null : null,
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
