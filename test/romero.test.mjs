import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, GAMES, THEMES, SLOTS, getTextureCatalog } from '../src/generator.js';
import {
  getThemeDef,
  isLiquidFlat,
  SIZE_DEFS,
  pickMapName,
} from '../src/params.js';
import { createRng } from '../src/rng.js';
import { simulateProgression } from './helpers.mjs';

const GAME_IDS = GAMES.map((g) => g.id);
const THEME_IDS = THEMES.map((t) => t.id);
const SIZES = ['small', 'medium', 'large'];
const DIRS = [[0, 1], [1, 0], [-1, 0], [0, -1]];
const SECRET_COUNT = { small: 2, medium: 3, large: 4 };
const UPGRADE_KINDS = new Set(['weapon', 'ammo', 'health', 'armor', 'item']);
const DOOM2_ONLY = new Set([82, 83, 64, 65, 66, 67, 68, 69, 71]);
const isUpgrade = (t) => UPGRADE_KINDS.has(t.kind) && t.type !== 2024;

function roomLookOf(m, themeDef, room) {
  const sec = m.sectors[room.sectorId];
  const walls = new Set();
  for (const ld of m.linedefs) {
    if (ld.back !== -1 || ld.kind !== 'wall') continue;
    if (m.sidedefs[ld.front].sector !== room.sectorId) continue;
    walls.add(m.sidedefs[ld.front].middle);
  }
  assert.ok(walls.size <= 1, `room ${room.id} mixed wall textures`);
  let matches;
  if (walls.size === 1) {
    const [wall] = walls;
    matches = themeDef.rooms.filter(
      (l) =>
        l.wall === wall &&
        l.floor === sec.floorFlat &&
        (room.landmark === 'courtyard' || l.ceiling === sec.ceilingFlat)
    );
  } else {
    matches = themeDef.rooms.filter((l) => l.floor === sec.floorFlat);
  }
  assert.equal(matches.length, 1, `room ${room.id} does not match exactly one look`);
  return { look: matches[0], walls };
}

function checkRomero(m, game, size) {
  const themeDef = getThemeDef(m.params.theme, game);
  const { width: W, height: H, cells } = m.grid;
  const cs = m.cellSize;
  const cellOf = (x, y) => {
    const gx = Math.floor((x - m.bounds.minX) / cs);
    const gy = Math.floor((y - m.bounds.minY) / cs);
    if (gx < 0 || gy < 0 || gx >= W || gy >= H) return -1;
    return gy * W + gx;
  };
  const cellZX = (i) => i % W;
  const cellZY = (i) => Math.floor(i / W);
  const corridorSectors = m.sectors.filter((s) => s.kind === 'corridor');
  assert.ok(corridorSectors.length > 0);
  const corridorLight = corridorSectors[0].light;

  // --- Rule 1 + heights: height tracks floor texture; rooms always +-16.
  for (const s of m.sectors) {
    assert.ok(s.floor % 16 === 0, `sector ${s.id} floor multiple 16`);
    assert.ok(s.ceiling % 16 === 0, `sector ${s.id} ceiling multiple 16`);
    if (s.kind === 'room' || s.kind === 'exit') {
      assert.ok(s.floor === 16 || s.floor === -16, `room sector ${s.id} floor ${s.floor} must be ±16`);
      assert.ok(s.ceiling >= 128 && s.ceiling !== 112, `room ceiling ${s.ceiling}`);
    } else if (s.kind === 'pool') {
      const room = m.rooms.find((r) => {
        const xs = [];
        const ys = [];
        for (let i = 0; i < cells.length; i++) {
          if (cells[i] !== s.id) continue;
          xs.push(cellZX(i));
          ys.push(cellZY(i));
        }
        return (
          Math.min(...xs) >= r.gx + 1 &&
          Math.max(...xs) <= r.gx + r.gw - 2 &&
          Math.min(...ys) >= r.gy + 1 &&
          Math.max(...ys) <= r.gy + r.gh - 2
        );
      });
      assert.ok(room, `pool sector ${s.id} has no containing room`);
      assert.equal(s.floor, m.sectors[room.sectorId].floor - 16);
    } else {
      assert.equal(s.floor, 0, `${s.kind} sector ${s.id} floor 0`);
    }
  }
  for (const ld of m.linedefs) {
    if (ld.back === -1) continue;
    const fs = m.sectors[m.sidedefs[ld.front].sector];
    const bs = m.sectors[m.sidedefs[ld.back].sector];
    if (fs.floorFlat !== bs.floorFlat) {
      assert.notEqual(fs.floor, bs.floor, `rule 1: linedef floorFlat differs but floor ${fs.floor} == ${bs.floor}`);
    }
  }

  // --- Rule 2: border trims on every flat/height change of portals.
  const roomTrim = new Map();
  const roomLookMap = new Map();
  for (const r of m.rooms) {
    const { look } = roomLookOf(m, themeDef, r);
    roomTrim.set(r.sectorId, look.trim);
    roomLookMap.set(r.sectorId, look);
  }
  for (const s of m.sectors) {
    if (s.kind === 'secret') {
      assert.equal(s.floorFlat, themeDef.corridor.floor);
      assert.equal(s.ceilingFlat, themeDef.corridor.ceiling);
      assert.equal(s.light, corridorLight);
    }
    if (s.kind === 'corridor') {
      assert.equal(s.light, corridorLight);
      assert.ok(s.light <= 112, `corridor light ${s.light} > 112`);
    }
  }
  for (const ld of m.linedefs) {
    if (ld.kind !== 'portal') continue;
    const fsd = m.sidedefs[ld.front];
    const bsd = m.sidedefs[ld.back];
    const fs = m.sectors[fsd.sector];
    const bs = m.sectors[bsd.sector];
    let trim;
    if (fs.kind === 'corridor' && bs.kind === 'corridor') trim = themeDef.corridor.trim;
    else if (fs.kind === 'corridor') trim = roomTrim.get(bs.id) ?? themeDef.corridor.trim;
    else if (bs.kind === 'corridor') trim = roomTrim.get(fs.id) ?? themeDef.corridor.trim;
    else trim = roomTrim.get(fs.id < bs.id ? fs.id : bs.id) ?? themeDef.corridor.trim;
    const floorDiff = fs.floor !== bs.floor || fs.floorFlat !== bs.floorFlat;
    const ceilDiff = fs.ceiling !== bs.ceiling || fs.ceilingFlat !== bs.ceilingFlat;
    const expLower = floorDiff ? trim : '-';
    const expUpper = ceilDiff ? trim : '-';
    assert.equal(fsd.lower, expLower, 'portal lower trim');
    assert.equal(bsd.lower, expLower, 'portal lower trim back');
    assert.equal(fsd.upper, expUpper, 'portal upper trim');
    assert.equal(bsd.upper, expUpper, 'portal upper trim back');
    // Room openings always show both a floor step and a ceiling change.
    if (fs.kind === 'corridor' || bs.kind === 'corridor') {
      const other = fs.kind === 'corridor' ? bs : fs;
      if (other.kind === 'room' || other.kind === 'exit') {
        assert.notEqual(fsd.lower, '-', 'room opening must show step lower trim');
        assert.notEqual(fsd.upper, '-', 'room opening must show ceiling upper trim');
      }
    }
  }

  // --- Rule 3: strict alignment, offsets, pegging flags.
  for (const v of m.vertices) {
    assert.ok((v.x - m.bounds.minX) % 64 === 0, 'vertex x not on 64 grid');
    assert.ok((v.y - m.bounds.minY) % 64 === 0, 'vertex y not on 64 grid');
  }
  for (const sd of m.sidedefs) {
    assert.equal(sd.yoff, 0);
    assert.ok(sd.xoff % 64 === 0);
  }
  for (const ld of m.linedefs) {
    if (ld.back === -1) {
      const mid = m.sidedefs[ld.front].middle;
      if (mid === 'DOORTRAK') assert.equal(ld.flags, 17, 'door-track jamb pegged bottom (1|16)');
      else assert.equal(ld.flags, 1, 'one-sided wall default top peg');
    } else {
      assert.equal(ld.flags, 4, 'two-sided default pegging (no bits 8/16)');
      const a = m.vertices[ld.v1];
      const b = m.vertices[ld.v2];
      const axisH = a.y === b.y;
      const v1c = axisH ? a.x : a.y;
      const v2c = axisH ? b.x : b.y;
      const fsd = m.sidedefs[ld.front];
      const bsd = m.sidedefs[ld.back];
      const catalog = getTextureCatalog(game);
      const byName = new Map(catalog.textures.map((t) => [t.name, t]));
      for (const [sideLabel, sd, coord] of [
        ['front', fsd, v1c],
        ['back', bsd, v2c],
      ]) {
        const primary = [sd.middle, sd.upper, sd.lower].find((n) => n && n !== '-');
        if (!primary) {
          assert.equal(sd.xoff, 0, `linedef ${ld.v1}->${ld.v2} ${sideLabel} xoff without texture`);
          continue;
        }
        const w = byName.get(primary).w;
        const grid = w >= 64 && w % 64 === 0 ? w : 64;
        assert.ok(
          (coord + sd.xoff) % grid === 0,
          `linedef ${ld.v1}->${ld.v2} ${sideLabel} ${primary} (w=${w}) not ${grid}-grid aligned`
        );
      }
    }
    // Door faces, step lowers, upper trims and portals never use peg bits.
    if (ld.back !== -1) {
      assert.equal(ld.flags & 24, 0, 'two-sided linedef must not set ML_DONTPEGTOP/BOTTOM');
    }
  }

  // --- Rule 4: contrast and size spread.
  for (const r of m.rooms) {
    const sec = m.sectors[r.sectorId];
    assert.ok(Math.abs(sec.light - corridorLight) >= 32, `room ${r.id} light contrast < 32`);
  }
  assert.ok(m.sectors.some((s) => s.light >= 192), 'no bright sector >= 192');
  assert.ok(m.sectors.some((s) => s.light <= 128), 'no dim sector <= 128');
  const areas = m.rooms.map((r) => r.gw * r.gh);
  const ratio = Math.max(...areas) / Math.min(...areas);
  assert.ok(ratio >= (size === 'small' ? 1.6 : 2), `area spread ${ratio}`);
  const crampedMax = size === 'small' ? 3 : 4;
  const openMin = size === 'small' ? 5 : 6;
  assert.ok(m.rooms.some((r) => Math.min(r.gw, r.gh) <= crampedMax), 'no cramped room');
  assert.ok(m.rooms.some((r) => Math.max(r.gw, r.gh) >= openMin), 'no open room');

  // --- Rule 5: see => reach. Every open sector/cell reachable from start with
  // full key progression (simulate keys; all cells open end-to-end).
  const simFull = simulateProgression(m);
  {
    const startIdx = cellOf(m.progression.start.x, m.progression.start.y);
    assert.ok(startIdx >= 0 && cells[startIdx] >= 0);
    const openCount = cells.filter((c) => c >= 0).length;
    assert.equal(simFull.reachedCells.size, openCount, `unreachable open cells: ${openCount - simFull.reachedCells.size}`);
    assert.ok(simFull.exitReached);
    assert.ok(simFull.leftStartRoom);
  }

  // --- Rule 6: secrets.
  {
    const secretSectors = m.sectors.filter((s) => s.kind === 'secret');
    assert.equal(secretSectors.length, SECRET_COUNT[size], `${size}: secret count`);
    assert.equal(m.stats.secrets, SECRET_COUNT[size], 'stats.secrets');
    const secretDoorSectors = new Set();
    for (const ld of m.linedefs) {
      if (ld.kind === 'secret-door') {
        assert.notEqual(ld.back, -1);
        const fsd = m.sidedefs[ld.front];
        const bsd = m.sidedefs[ld.back];
        const fs = m.sectors[fsd.sector];
        const bs = m.sectors[bsd.sector];
        assert.equal(bs.kind, 'door');
        assert.equal(ld.special, 1);
        assert.equal(ld.lock, null);
        assert.ok(fs.kind === 'corridor' || fs.kind === 'secret');
        assert.equal(fsd.upper, themeDef.corridor.wall, 'hidden door face = corridor wall');
        assert.equal(bsd.upper, '-');
        assert.equal(ld.flags, 4);
        const a = m.vertices[ld.v1];
        const b = m.vertices[ld.v2];
        assert.equal(Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 128);
        secretDoorSectors.add(bs.id);
      }
    }
    assert.equal(secretDoorSectors.size, SECRET_COUNT[size], 'secret door sector count');
    for (const dsid of secretDoorSectors) {
      const d = m.sectors[dsid];
      assert.equal(d.floor, 0);
      assert.equal(d.ceiling, 0);
      assert.equal(d.floorFlat, themeDef.corridor.floor);
      assert.equal(d.ceilingFlat, themeDef.corridor.ceiling);
      const dCells = [];
      for (let i = 0; i < cells.length; i++) if (cells[i] === dsid) dCells.push(i);
      assert.equal(dCells.length, 2);
      assert.equal(Math.abs(cellZX(dCells[0]) - cellZX(dCells[1])) + Math.abs(cellZY(dCells[0]) - cellZY(dCells[1])), 1);
      const jambs = m.linedefs.filter((ld) => ld.back === -1 && m.sidedefs[ld.front].sector === dsid);
      assert.equal(jambs.length, 2, 'secret door has 2 jambs');
      for (const j of jambs) {
        assert.equal(m.sidedefs[j.front].middle, 'DOORTRAK');
        assert.equal(j.flags, 17);
      }
      const touch = m.linedefs.filter(
        (ld) => ld.back !== -1 && (m.sidedefs[ld.front].sector === dsid || m.sidedefs[ld.back].sector === dsid)
      );
      assert.equal(touch.length, 2);
      const fronts = touch.map((ld) => m.sectors[m.sidedefs[ld.front].sector].kind).sort();
      assert.deepEqual(fronts, ['corridor', 'secret']);
    }
    for (const s of secretSectors) {
      assert.equal(s.special, 9);
      assert.equal(s.floor, 0);
      assert.equal(s.ceiling, 112);
      assert.equal(s.floorFlat, themeDef.corridor.floor);
      assert.equal(s.ceilingFlat, themeDef.corridor.ceiling);
      assert.equal(s.light, corridorLight);
      const scells = [];
      for (let i = 0; i < cells.length; i++) if (cells[i] === s.id) scells.push(i);
      const xs = scells.map(cellZX);
      const ys = scells.map(cellZY);
      const bw = Math.max(...xs) - Math.min(...xs) + 1;
      const bh = Math.max(...ys) - Math.min(...ys) + 1;
      assert.equal(scells.length, bw * bh, 'secret chamber rectangular');
      assert.ok((bw === 2 && bh >= 1 && bh <= 2) || (bh === 2 && bw >= 1 && bw <= 2), `secret dims ${bw}x${bh}`);
      // Only opening is via its secret door; other edges are one-sided walls.
      for (const ld of m.linedefs) {
        if (ld.back === -1) continue;
        const fs = m.sidedefs[ld.front].sector;
        const bs = m.sidedefs[ld.back].sector;
        if (fs === s.id || bs === s.id) {
          assert.equal(ld.kind, 'secret-door', 'secret chamber only opens via hidden door');
          const other = fs === s.id ? bs : fs;
          assert.equal(m.sectors[other].kind, 'door');
        }
      }
      // Exactly one reward pickup inside the chamber (upgrade table, classic-safe).
      const rewards = m.things.filter((t) => {
        const ci = cellOf(t.x, t.y);
        return ci >= 0 && cells[ci] === s.id;
      });
      assert.equal(rewards.length, 1, `secret ${s.id} reward count`);
      assert.ok(isUpgrade(rewards[0]), `secret reward ${rewards[0].label} not upgrade`);
      assert.notEqual(rewards[0].type, 2024);
      if (game !== 'doom2') assert.ok(!DOOM2_ONLY.has(rewards[0].type), 'classic secret reward Doom II-only');
      // keys / player / exit never inside secrets
      assert.ok(!['key', 'player', 'monster', 'decor'].includes(rewards[0].kind));
      assert.ok(scells.every((c) => c !== cellOf(m.progression.start.x, m.progression.start.y)));
      // Secret cells reachable through the secret door under full progression.
      assert.ok(scells.every((c) => simFull.reachedCells.has(c)), 'secret chamber cells reachable');
    }
  }

  // --- Rule 7: flow of the main room graph (rooms linked by corridors).
  {
    const corridorRooms = new Map();
    for (const ld of m.linedefs) {
      if (ld.back === -1 || ld.kind !== 'portal') continue;
      const fs = m.sectors[m.sidedefs[ld.front].sector];
      const bs = m.sectors[m.sidedefs[ld.back].sector];
      let corr = null;
      let roomSec = null;
      if (fs.kind === 'corridor' && (bs.kind === 'room' || bs.kind === 'exit')) {
        corr = fs;
        roomSec = bs;
      } else if (bs.kind === 'corridor' && (fs.kind === 'room' || fs.kind === 'exit')) {
        corr = bs;
        roomSec = fs;
      }
      if (!corr) continue;
      const rid = m.rooms.find((r) => r.sectorId === roomSec.id)?.id;
      if (rid === undefined) continue;
      if (!corridorRooms.has(corr.id)) corridorRooms.set(corr.id, new Set());
      corridorRooms.get(corr.id).add(rid);
    }
    const edges = new Set();
    const deg = new Array(m.rooms.length).fill(0);
    const adj = Array.from({ length: m.rooms.length }, () => new Set());
    const add = (a, b) => {
      if (a === b) return;
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      if (edges.has(k)) return;
      edges.add(k);
      deg[a]++;
      deg[b]++;
      adj[a].add(b);
      adj[b].add(a);
    };
    for (const rs of corridorRooms.values()) {
      const arr = [...rs];
      for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) add(arr[i], arr[j]);
    }
    const vis = new Set([0]);
    const q = [0];
    while (q.length) {
      const cur = q.pop();
      for (const nb of adj[cur]) if (!vis.has(nb)) { vis.add(nb); q.push(nb); }
    }
    assert.equal(vis.size, m.rooms.length, 'room graph connected');
    for (let i = 0; i < m.rooms.length; i++) assert.ok(deg[i] >= 2, `room ${i} dead-end (degree ${deg[i]})`);
    const cycles = edges.size - m.rooms.length + 1;
    assert.ok(cycles >= Math.max(1, Math.floor(m.rooms.length / 3)), `cycles ${cycles}`);
  }

  // --- Rule 8: landmarks.
  {
    const pillarCells = new Set();
    for (const r of m.rooms) {
      for (let y = r.gy; y < r.gy + r.gh; y++) {
        for (let x = r.gx; x < r.gx + r.gw; x++) {
          const idx = y * W + x;
          if (cells[idx] === -1) pillarCells.add(idx);
        }
      }
    }
    let courtyard = 0;
    let pillars = 0;
    let landmarks = 0;
    const poolSectors = new Set(m.sectors.filter((s) => s.kind === 'pool').map((s) => s.id));
    for (const r of m.rooms) {
      assert.ok([null, 'courtyard', 'pillars', 'pool'].includes(r.landmark), `bad landmark ${r.landmark}`);
      if (r.landmark !== null) landmarks++;
      const sec = m.sectors[r.sectorId];
      const { look } = roomLookOf(m, themeDef, r);
      assert.ok(sec.light >= look.light[0] && sec.light <= look.light[1]);
      assert.ok(sec.ceiling >= look.ceil[0] && sec.ceiling <= look.ceil[1]);
      // room rect cells: room sector, its pool, or pillar void
      const pcells = [];
      let hasPool = false;
      for (let y = r.gy; y < r.gy + r.gh; y++) {
        for (let x = r.gx; x < r.gx + r.gw; x++) {
          const idx = y * W + x;
          const cid = cells[idx];
          if (cid === r.sectorId) continue;
          if (cid === -1) {
            pcells.push(idx);
            assert.equal(r.landmark, 'pillars', `room ${r.id} void cell but landmark ${r.landmark}`);
            assert.ok(x > r.gx && x < r.gx + r.gw - 1 && y > r.gy && y < r.gy + r.gh - 1, 'pillar margin >= 1');
            continue;
          }
          if (poolSectors.has(cid)) {
            hasPool = true;
            continue;
          }
          assert.fail(`room ${r.id} foreign cell ${cid}`);
        }
      }
      if (hasPool) assert.equal(r.landmark, 'pool', `pool room ${r.id} landmark`);
      if (r.landmark === 'pool') assert.ok(hasPool, `pool landmark room ${r.id} has no pool`);
      if (r.landmark === 'courtyard') {
        courtyard++;
        assert.equal(sec.ceilingFlat, 'F_SKY1');
        assert.ok(sec.ceiling >= 160);
        assert.equal(sec.floorFlat, look.floor, 'courtyard keeps look floor');
      }
      if (r.landmark === 'pillars') {
        pillars++;
        assert.ok(pcells.length >= 1 && pcells.length <= 2, `pillar cells ${pcells.length}`);
        const xs = pcells.map(cellZX);
        const ys = pcells.map(cellZY);
        const bw = Math.max(...xs) - Math.min(...xs) + 1;
        const bh = Math.max(...ys) - Math.min(...ys) + 1;
        assert.equal(pcells.length, bw * bh, 'pillar solid');
        assert.ok((bw === 1 && bh <= 2) || (bh === 1 && bw <= 2), `pillar shape ${bw}x${bh}`);
        // Remaining room cells connected.
        const roomSet = new Set();
        for (let y = r.gy; y < r.gy + r.gh; y++) {
          for (let x = r.gx; x < r.gx + r.gw; x++) {
            if (cells[y * W + x] === r.sectorId) roomSet.add(y * W + x);
          }
        }
        const first = roomSet.values().next().value;
        const seen = new Set([first]);
        const q = [first];
        while (q.length) {
          const cur = q.pop();
          for (const [dx, dy] of DIRS) {
            const ni = (cellZY(cur) + dy) * W + (cellZX(cur) + dx);
            if (roomSet.has(ni) && !seen.has(ni)) { seen.add(ni); q.push(ni); }
          }
        }
        assert.equal(seen.size, roomSet.size, `pillar room ${r.id} remaining cells connected`);
        // Pillar walls are one-sided room walls with the room's wall look.
        for (const idx of pcells) {
          const x = cellZX(idx);
          const y = cellZY(idx);
          for (const [dx, dy] of DIRS) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            if (cells[ny * W + nx] !== r.sectorId) continue;
            let found = false;
            for (const ld of m.linedefs) {
              if (ld.back !== -1 || m.sidedefs[ld.front].sector !== r.sectorId) continue;
              const a = m.vertices[ld.v1];
              const b = m.vertices[ld.v2];
              if (dy === 0) {
                const X = m.bounds.minX + Math.max(x, nx) * cs;
                const y0 = m.bounds.minY + y * cs;
                if (a.x === b.x && a.x === X && Math.min(a.y, b.y) <= y0 && Math.max(a.y, b.y) >= y0 + cs) {
                  assert.equal(m.sidedefs[ld.front].middle, look.wall);
                  found = true;
                  break;
                }
              } else {
                const Y = m.bounds.minY + Math.max(y, ny) * cs;
                const x0 = m.bounds.minX + x * cs;
                if (a.y === b.y && a.y === Y && Math.min(a.x, b.x) <= x0 && Math.max(a.x, b.x) >= x0 + cs) {
                  assert.equal(m.sidedefs[ld.front].middle, look.wall);
                  found = true;
                  break;
                }
              }
            }
            assert.ok(found, `pillar room ${r.id} missing one-sided wall`);
          }
        }
      }
      // things never inside pillars
      for (const t of m.things) {
        const ci = cellOf(t.x, t.y);
        assert.ok(!pillarCells.has(ci), `thing ${t.label} on pillar cell`);
      }
    }
    assert.ok(landmarks >= 3, `landmark rooms ${landmarks} < 3`);
    assert.ok(courtyard >= 1, 'no sky courtyard');
    assert.ok(pillars >= 2, `pillar rooms ${pillars} < 2`);
    // Exit switch must stay on a room-boundary wall, never a pillar wall.
    const exitLd = m.linedefs.find((ld) => ld.kind === 'exit');
    assert.ok(exitLd);
    {
      const a = m.vertices[exitLd.v1];
      const b = m.vertices[exitLd.v2];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const side = cellOf(a.x + dx * 0.37 - (dy / len) * 4, a.y + dy * 0.37 + (dx / len) * 4);
      assert.ok(!pillarCells.has(side), 'exit switch on pillar wall');
    }
  }
}

test('Romero rules 1-8 across all games, themes, sizes and keys', () => {
  for (const game of GAME_IDS) {
    for (const theme of THEME_IDS) {
      for (const size of SIZES) {
        for (const seed of [7, 881]) {
          for (const keys of [false, true]) {
            const p = { seed, game, theme, size, monsters: 'medium', keys };
            const m = generateLevel(p);
            try {
              checkRomero(m, game, size);
            } catch (e) {
              e.message = `${game}/${theme}/${size}/seed${seed}/keys${keys}: ${e.message}`;
              throw e;
            }
          }
        }
      }
    }
  }
});

test('Romero rule 8: courtyard sky flat + pillar rooms across seeds; F_SKY1 exists in IWADs via texture checks', () => {
  for (const game of GAME_IDS) {
    for (const size of ['small', 'large']) {
      const m = generateLevel({ seed: 4242, game, theme: 'marble', size, monsters: 'off', keys: false });
      const courtyards = m.rooms.filter((r) => r.landmark === 'courtyard');
      const pillarRooms = m.rooms.filter((r) => r.landmark === 'pillars');
      assert.ok(courtyards.length >= 1);
      assert.ok(pillarRooms.length >= 2);
      assert.ok(courtyards.every((r) => m.sectors[r.sectorId].ceilingFlat === 'F_SKY1'));
      assert.ok(courtyards.every((r) => m.sectors[r.sectorId].ceiling >= 160));
    }
  }
});

test('Romero fuzz: 600 mixed auto/explicit-slot levels pass all rules', () => {
  const rng = createRng(0x80A3F00D);
  const monsters = ['off', 'low', 'medium', 'high'];
  for (let i = 0; i < 600; i++) {
    const game = GAME_IDS[i % GAME_IDS.length];
    const theme = THEME_IDS[(i * 3) % THEME_IDS.length];
    const size = SIZES[(i * 7) % SIZES.length];
    const slotMode = i % 4;
    let slot = 'auto';
    if (slotMode !== 0) {
      const list = SLOTS[game];
      slot = list[(i * 11) % list.length];
      if (i % 9 === 0) slot = slot.toLowerCase();
    }
    const p = {
      seed: (((i * 2654435761) >>> 0) ^ (i < 300 ? 0 : 0x5a5a5a5a)) >>> 0,
      game,
      slot,
      theme,
      size,
      monsters: monsters[i % monsters.length],
      keys: rng.chance(0.5),
    };
    let m;
    try {
      m = generateLevel(p);
      assert.equal(m.mapName, slot === 'auto' ? pickMapName(p.seed, game) : slot.toUpperCase());
      checkRomero(m, game, size);
    } catch (e) {
      e.message = `fuzz #${i} ${JSON.stringify(p)}: ${e.message}`;
      throw e;
    }
  }
});
