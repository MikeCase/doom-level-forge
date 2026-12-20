// Shared test helpers (Node only; tests never ship to the browser).

import fs from 'node:fs';
import { generateLevel } from '../src/generator.js';
import { parseWad } from '../src/wad.js';

export const IWAD_FILES = {
  doom2: '/home/splaq/Documents/doomlevels/doom2.wad',
  freedoom2: '/tmp/doom-tools/freedoom-0.13.0/freedoom2.wad',
  doom: '/home/splaq/Documents/doomlevels/doom.wad',
  freedoom1: '/tmp/doom-tools/freedoom-0.13.0/freedoom1.wad',
};

/** Set of thing type ids placed in any map of an IWAD (null if file absent). */
export function iwadMapThingIds(path) {
  if (!fs.existsSync(path)) return null;
  const bytes = fs.readFileSync(path);
  const wad = parseWad(bytes);
  const out = new Set();
  for (let i = 1; i < wad.lumps.length; i++) {
    if (wad.lumps[i].name !== 'THINGS') continue;
    if (!/^(MAP\d\d|E\dM\d)$/.test(wad.lumps[i - 1].name)) continue;
    const l = wad.lumps[i];
    for (let o = l.offset; o + 10 <= l.offset + l.size; o += 10) {
      out.add(bytes.readInt16LE(o + 6));
    }
  }
  return out;
}

/** Set of map marker names in an IWAD (null if file absent). */
export function iwadMapNames(path) {
  if (!fs.existsSync(path)) return null;
  const bytes = fs.readFileSync(path);
  const wad = parseWad(bytes);
  return new Set(wad.lumps.map((l) => l.name).filter((n) => /^(MAP\d\d|E\dM\d)$/.test(n)));
}

/** True when an IWAD file exists locally. */
export function iwadPresent(path) {
  return fs.existsSync(path);
}

export const SEEDS = [1, 42, 1234, 98765, 4294967295];

/** Sample a representative matrix of params (small subset for heavy checks). */
export function sampleParams({ quick = false } = {}) {
  const themes = ['tech', 'toxic', 'brick', 'marble', 'hell'];
  const sizes = quick ? ['small'] : ['small', 'medium', 'large'];
  const seeds = quick ? [1] : [7, 1234];
  const out = [];
  for (const size of sizes) {
    for (const theme of themes) {
      for (const seed of seeds) {
        out.push({ seed, theme, size, monsters: 'medium', keys: false });
      }
    }
  }
  return out;
}

/** Map a world point to grid cell index, or -1 when outside the grid. */
export function cellAt(model, x, y) {
  const { width, height, cells } = model.grid;
  const cs = model.cellSize;
  const gx = Math.floor((x - model.bounds.minX) / cs);
  const gy = Math.floor((y - model.bounds.minY) / cs);
  if (gx < 0 || gy < 0 || gx >= width || gy >= height) return -1;
  return gy * width + gx;
}

/** Sector id at world point (-1 for void / outside). */
export function sectorAt(model, x, y) {
  const idx = cellAt(model, x, y);
  if (idx < 0) return -1;
  return model.grid.cells[idx];
}

/**
 * Sample both sides of a linedef at several points along its length.
 * Returns array of { right, left } sector ids (-1 = void) for each sample.
 * "right" is the side of v1 -> v2 (the front side by contract).
 */
export function sampleLinedefSides(model, ld, eps = 4) {
  const a = model.vertices[ld.v1];
  const b = model.vertices[ld.v2];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  // right normal of direction (ux, uy): (uy, -ux)
  const rx = uy;
  const ry = -ux;
  const samples = [];
  for (const t of [0.13, 0.37, 0.63, 0.87]) {
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    samples.push({
      right: sectorAt(model, px + rx * eps, py + ry * eps),
      left: sectorAt(model, px - rx * eps, py - ry * eps),
    });
  }
  return samples;
}

/** BFS cell simulation that respects locked doors and collects keys. */
export function simulateProgression(model) {
  const { width, height, cells } = model.grid;
  const startIdx = cellAt(model, model.progression.start.x, model.progression.start.y);
  const cs = model.cellSize;
  const roomAt = (idx) => {
    for (const r of model.rooms) {
      const gx = idx % width;
      const gy = Math.floor(idx / width);
      if (gx >= r.gx && gx < r.gx + r.gw && gy >= r.gy && gy < r.gy + r.gh) return r;
    }
    return null;
  };
  const doorBySector = new Map();
  for (const s of model.sectors) {
    if (s.kind === 'door') doorBySector.set(s.id, null);
  }
  // Locked doors: find via linedefs (kind 'locked').
  const lockForSector = new Map();
  for (const ld of model.linedefs) {
    if (ld.kind === 'locked') {
      const fs = model.sidedefs[ld.front].sector;
      const bs = model.sidedefs[ld.back].sector;
      const doorSector = model.sectors[fs].kind === 'door' ? fs : bs;
      lockForSector.set(doorSector, ld.lock);
    }
  }
  const keyPositions = new Map(); // color -> cell idx
  for (const k of model.progression.keys) {
    keyPositions.set(k.color, cellAt(model, k.x, k.y));
  }
  const keyCellToColor = new Map();
  for (const [color, idx] of keyPositions) {
    if (!keyCellToColor.has(idx)) keyCellToColor.set(idx, []);
    keyCellToColor.get(idx).push(color);
  }

  const haveKeys = new Set();
  const visited = new Uint8Array(width * height);
  const reachedRooms = new Set();
  const reachedCells = new Set();
  const queue = [];
  function runBfs() {
    let changed = true;
    while (changed) {
      changed = false;
      // (Re)run BFS from start with current keys; simple O(n^2) is fine.
      visited.fill(0);
      queue.length = 0;
      if (cells[startIdx] < 0) return;
      visited[startIdx] = 1;
      queue.push(startIdx);
      for (let head = 0; head < queue.length; head++) {
        const cur = queue[head];
        reachedCells.add(cur);
        const r = roomAt(cur);
        if (r) reachedRooms.add(r.id);
        if (keyCellToColor.has(cur)) {
          for (const c of keyCellToColor.get(cur)) {
            if (!haveKeys.has(c)) {
              haveKeys.add(c);
              changed = true;
            }
          }
        }
        const cx = cur % width;
        const cy = Math.floor(cur / width);
        for (const [ddx, ddy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
          const nx = cx + ddx;
          const ny = cy + ddy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (visited[ni] || cells[ni] < 0) continue;
          const sec = cells[ni];
          if (lockForSector.has(sec)) {
            const color = lockForSector.get(sec);
            if (!haveKeys.has(color)) continue;
          }
          visited[ni] = 1;
          queue.push(ni);
        }
      }
    }
  }
  runBfs();

  // Also compute key-free reachability from start (for "start room never
  // requires a key to leave").
  const keyFree = new Set();
  {
    const vis = new Uint8Array(width * height);
    const q = [startIdx];
    vis[startIdx] = 1;
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      keyFree.add(cur);
      const cx = cur % width;
      const cy = Math.floor(cur / width);
      for (const [ddx, ddy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
        const nx = cx + ddx;
        const ny = cy + ddy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (vis[ni] || cells[ni] < 0) continue;
        if (lockForSector.has(cells[ni])) continue;
        vis[ni] = 1;
        q.push(ni);
      }
    }
  }

  const exitSector = model.progression.exit.sectorId;
  const exitReached = Array.from(reachedCells).some((c) => cells[c] === exitSector);
  const keysReached = Array.from(keyPositions.entries()).map(([color, idx]) => ({
    color,
    reached: reachedCells.has(idx),
  }));
  const startRoom = roomAt(startIdx);
  const leftStartRoom = Array.from(keyFree).some((c) => {
    const r = roomAt(c);
    return !r || r.id !== startRoom.id;
  });
  return {
    haveKeys,
    reachedRooms,
    reachedCells,
    exitReached,
    keysReached,
    leftStartRoom,
    startRoom,
    doorBySector,
    lockForSector,
    keyPositions,
    cellSize: cs,
  };
}

export function levelFor(seed, theme, size, monsters = 'medium', keys = false) {
  return generateLevel({ seed, theme, size, monsters, keys });
}
