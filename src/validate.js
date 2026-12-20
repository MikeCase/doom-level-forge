// Cheap structural self-checks for a LevelModel. Returns an array of errors.

import {
  GAMES,
  SLOTS,
  isValidMapName,
  pickMapName,
  getThemeDef,
  isLiquidFlat,
  hazardSpecialForFlat,
} from './params.js';

const I16_MIN = -32768;
const I16_MAX = 32767;

export function checkModel(model) {
  const errors = [];
  const err = (m) => {
    if (errors.length < 40) errors.push(m);
  };
  if (!model || typeof model !== 'object') return ['model missing'];
  const { grid, vertices, linedefs, sidedefs, sectors, things, rooms, progression, bounds } = model;

  // game + map slot
  const gameDef = GAMES.find((g) => g.id === model.params?.game);
  if (!gameDef) err(`unknown game ${model.params?.game}`);
  else {
    if (!model.game || model.game.id !== gameDef.id || model.game.name !== gameDef.name || model.game.iwad !== gameDef.iwad) {
      err('model.game mismatch');
    }
    const slot = model.params?.slot;
    if (slot !== 'auto' && !(SLOTS[gameDef.id] && SLOTS[gameDef.id].includes(slot))) {
      err(`invalid params.slot ${slot} for ${gameDef.id}`);
    }
    const expectedMap = slot && slot !== 'auto' ? slot : pickMapName(model.seed, gameDef.id);
    if (!isValidMapName(model.mapName, gameDef.id)) err(`invalid mapName ${model.mapName} for ${gameDef.id}`);
    if (model.mapName !== expectedMap) err(`mapName ${model.mapName} != expected ${expectedMap}`);
  }

  const w = grid.width;
  const h = grid.height;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) err('bad grid dims');
  if (grid.cells.length !== w * h) err('grid cells length mismatch');

  // bounds invariant
  if (bounds.minX !== -(w * model.cellSize) / 2) err('bounds.minX invariant');
  if (bounds.minY !== -(h * model.cellSize) / 2) err('bounds.minY invariant');
  if (bounds.maxX !== -bounds.minX || bounds.maxY !== -bounds.minY) err('bounds not centered');
  for (const k of ['minX', 'minY', 'maxX', 'maxY']) {
    if (bounds[k] < I16_MIN || bounds[k] > I16_MAX) err(`bounds.${k} out of i16`);
  }

  // vertices: unique integer coordinates in i16 range
  const vset = new Set();
  vertices.forEach((v, i) => {
    if (!Number.isInteger(v.x) || !Number.isInteger(v.y)) err(`vertex ${i} not integer`);
    if (v.x < I16_MIN || v.x > I16_MAX || v.y < I16_MIN || v.y > I16_MAX) err(`vertex ${i} out of i16`);
    const key = `${v.x},${v.y}`;
    if (vset.has(key)) err(`duplicate vertex ${key}`);
    vset.add(key);
  });

  // sectors referenced
  const sectorUsed = new Set();
  const cellSectors = new Set();
  for (let i = 0; i < grid.cells.length; i++) {
    const s = grid.cells[i];
    if (s < 0) continue;
    if (s >= sectors.length) err(`cell ${i} sector ${s} out of range`);
    cellSectors.add(s);
  }
  const KNOWN_KINDS = new Set(['room', 'pool', 'corridor', 'door', 'exit']);
  sectors.forEach((s, i) => {
    if (s.id !== i) err(`sector ${i} id mismatch`);
    if (!KNOWN_KINDS.has(s.kind)) err(`sector ${i} unknown kind ${s.kind}`);
    if (!(s.floor < s.ceiling) && s.kind !== 'door') err(`sector ${i} floor >= ceiling`);
    if (s.kind === 'door' && s.ceiling !== s.floor) err(`door sector ${i} not closed`);
    if (s.ceiling < -16 || s.ceiling > 320) err(`sector ${i} ceiling ${s.ceiling} out of range`);
    if (s.kind === 'pool') {
      if (s.floor < -32 || s.floor > 0) err(`pool sector ${i} floor ${s.floor} out of range`);
    } else if (s.floor < -16 || s.floor > 16) {
      err(`sector ${i} floor ${s.floor} out of range`);
    }
    if (s.kind !== 'door' && s.ceiling < 96) err(`sector ${i} ceiling below 96`);
    if (s.light < 96 || s.light > 240) err(`sector ${i} light ${s.light} out of 96..240`);

    // Hazards: only specials 0/5/7. Liquid floor flats only on pool sectors
    // with the matching damage special; everything else is safe.
    if (![0, 5, 7].includes(s.special)) err(`sector ${i} unknown special ${s.special}`);
    const liquid = isLiquidFlat(s.floorFlat);
    if (s.kind === 'pool') {
      if (!liquid) err(`pool sector ${i} floor ${s.floorFlat} is not a liquid flat`);
      const wantFlat = hazardSpecialForFlat(s.floorFlat);
      if (s.special !== wantFlat) {
        err(`pool sector ${i} liquid ${s.floorFlat} needs special ${wantFlat}, got ${s.special}`);
      }
    } else {
      if (liquid) err(`non-pool sector ${i} (${s.kind}) has liquid floor ${s.floorFlat}`);
      if (s.special !== 0) err(`non-pool sector ${i} (${s.kind}) has special ${s.special}`);
    }
  });

  // linedefs
  linedefs.forEach((ld, i) => {
    if (!(ld.v1 >= 0 && ld.v1 < vertices.length)) err(`linedef ${i} v1 invalid`);
    if (!(ld.v2 >= 0 && ld.v2 < vertices.length)) err(`linedef ${i} v2 invalid`);
    if (ld.v1 === ld.v2) err(`linedef ${i} zero length`);
    if (ld.front < 0 || ld.front >= sidedefs.length) err(`linedef ${i} front invalid`);
    if (ld.back !== -1 && (ld.back < 0 || ld.back >= sidedefs.length)) err(`linedef ${i} back invalid`);
    if (ld.back === -1 && !(ld.flags & 1)) err(`linedef ${i} one-sided missing blocking flag`);
    if (ld.back !== -1 && !(ld.flags & 4)) err(`linedef ${i} two-sided missing flag 4`);
    if (ld.front !== -1) {
      const sd = sidedefs[ld.front];
      if (!sd || sd.sector < 0 || sd.sector >= sectors.length) err(`linedef ${i} front sector invalid`);
      else sectorUsed.add(sd.sector);
    }
    if (ld.back !== -1) {
      const sd = sidedefs[ld.back];
      if (!sd || sd.sector < 0 || sd.sector >= sectors.length) err(`linedef ${i} back sector invalid`);
      else sectorUsed.add(sd.sector);
      if (sidedefs[ld.front] && sidedefs[ld.back].sector === sidedefs[ld.front].sector) {
        err(`linedef ${i} both sides same sector`);
      }
    }
    if (ld.front === ld.back && ld.front !== -1) err(`linedef ${i} front === back`);
  });
  sectors.forEach((s, i) => {
    if (!cellSectors.has(i)) err(`sector ${i} has no grid cells`);
    if (!sectorUsed.has(i)) err(`sector ${i} not referenced by any linedef`);
  });

  // exit
  const exits = linedefs.filter((ld) => ld.kind === 'exit' || ld.special === 11);
  if (exits.length !== 1) err(`expected exactly 1 exit linedef, got ${exits.length}`);
  if (exits.length === 1) {
    const ex = exits[0];
    if (ex.special !== 11) err('exit special != 11');
    if (ex.back !== -1) err('exit must be one-sided');
    if (!progression || !progression.exit || progression.exit.linedef !== linedefs.indexOf(ex)) {
      err('progression.exit mismatch');
    }
  }

  // doors + locks
  const DOOR_SPECIALS = new Set([1, 26, 27, 28]);
  const LOCK_SPECIAL = { blue: 26, yellow: 27, red: 28 };
  linedefs.forEach((ld, i) => {
    if (ld.kind === 'door' || ld.kind === 'locked') {
      if (ld.back === -1) {
        err(`door linedef ${i} is one-sided`);
        return;
      }
      const fsd = sidedefs[ld.front];
      const bsd = sidedefs[ld.back];
      const fs = fsd.sector;
      const bs = bsd.sector;
      if (sectors[bs].kind !== 'door') err(`door linedef ${i}: back sector not a door`);
      if (sectors[fs].kind === 'door') err(`door linedef ${i}: front sector is the door`);
      if (sectors[bs].ceiling !== sectors[bs].floor) err(`door linedef ${i}: back door not closed`);
      if (ld.kind === 'door') {
        if (ld.special !== 1) err(`door linedef ${i}: manual door special ${ld.special}`);
        if (ld.lock !== null) err(`door linedef ${i}: manual door has lock`);
      } else {
        const lk = ld.lock;
        if (!LOCK_SPECIAL[lk] || ld.special !== LOCK_SPECIAL[lk]) {
          err(`locked linedef ${i}: lock ${lk} / special ${ld.special} mismatch`);
        }
      }
      if (!fsd.upper || fsd.upper === '-') err(`door linedef ${i}: front upper missing door face`);
      if (bsd.upper !== '-') err(`door linedef ${i}: back upper must be '-' (got ${bsd.upper})`);
      if (fsd.lower !== '-' || fsd.middle !== '-') err(`door linedef ${i}: front lower/middle must be '-'`);
      if (bsd.lower !== '-' || bsd.middle !== '-') err(`door linedef ${i}: back lower/middle must be '-'`);
      const va = vertices[ld.v1];
      const vb = vertices[ld.v2];
      if (va && vb) {
        const len = Math.abs(va.x - vb.x) + Math.abs(va.y - vb.y);
        if (len !== 128) err(`door linedef ${i}: width ${len} != 128`);
      }
    } else if (DOOR_SPECIALS.has(ld.special)) {
      err(`linedef ${i}: door special ${ld.special} on kind ${ld.kind}`);
    }
  });
  const doors = sectors.filter((s) => s.kind === 'door');
  for (const d of doors) {
    const boundary = [];
    const jambs = [];
    linedefs.forEach((ld, i) => {
      if (ld.back === -1) {
        if (sidedefs[ld.front].sector === d.id) jambs.push(i);
        return;
      }
      const fs = sidedefs[ld.front].sector;
      const bs = sidedefs[ld.back].sector;
      if (fs === d.id || bs === d.id) boundary.push(i);
    });
    if (boundary.length !== 2) err(`door sector ${d.id} has ${boundary.length} boundary linedefs`);
    for (const li of boundary) {
      const ld = linedefs[li];
      if (ld.kind !== 'door' && ld.kind !== 'locked') err(`door boundary linedef ${li} kind ${ld.kind}`);
      if (sidedefs[ld.back].sector !== d.id) err(`door boundary linedef ${li}: door not on back`);
    }
    if (jambs.length !== 2) err(`door sector ${d.id} has ${jambs.length} DOORTRAK side walls`);
    for (const li of jambs) {
      if (sidedefs[linedefs[li].front].middle !== 'DOORTRAK') {
        err(`door side wall linedef ${li} middle is not DOORTRAK`);
      }
    }
    let cellCount = 0;
    let firstCell = -1;
    for (let i = 0; i < grid.cells.length; i++) {
      if (grid.cells[i] === d.id) {
        cellCount++;
        if (firstCell < 0) firstCell = i;
      }
    }
    if (cellCount !== 2) err(`door sector ${d.id} has ${cellCount} cells (expected 2)`);
    if (firstCell >= 0) {
      const gx = firstCell % w;
      const gy = Math.floor(firstCell / w);
      const n = [];
      if (gx > 0 && grid.cells[firstCell - 1] === d.id) n.push(firstCell - 1);
      if (gx + 1 < w && grid.cells[firstCell + 1] === d.id) n.push(firstCell + 1);
      if (gy > 0 && grid.cells[firstCell - w] === d.id) n.push(firstCell - w);
      if (gy + 1 < h && grid.cells[firstCell + w] === d.id) n.push(firstCell + w);
      if (n.length !== 1) err(`door sector ${d.id} cells not a contiguous 2-cell slice`);
    }
    if (d.floor !== 0) err(`door sector ${d.id} floor ${d.floor} != 0`);
  }
  if (!progression) err('progression missing');
  else {
    if (progression.keys.length > 0 && !model.params.keys) err('keys present while keys=false');
    if (model.params.keys && progression.keys.length === 0) err('keys=true but no keys');
    if (progression.keys.length > 3) err('more than 3 keys');
  }

  // things
  const playerStarts = things.filter((t) => t.type === 1);
  if (playerStarts.length !== 1) err(`expected 1 player start, got ${playerStarts.length}`);
  if (playerStarts.length === 1 && progression && progression.start) {
    if (playerStarts[0].x !== progression.start.x || playerStarts[0].y !== progression.start.y) {
      err('player start thing and progression.start differ');
    }
  }
  for (const t of things) {
    if (!Number.isInteger(t.x) || !Number.isInteger(t.y)) err(`thing (${t.label}) non-integer coords`);
    if (t.x < I16_MIN || t.x > I16_MAX || t.y < I16_MIN || t.y > I16_MAX) err(`thing ${t.label} out of i16`);
  }
  if (rooms.length === 0) err('no rooms');

  const cs = model.cellSize;
  const cellOf = (x, y) => {
    const gx = Math.floor((x - bounds.minX) / cs);
    const gy = Math.floor((y - bounds.minY) / cs);
    if (gx < 0 || gy < 0 || gx >= w || gy >= h) return -1;
    return gy * w + gx;
  };

  // --- Pools: rectangular, strictly inside one room, sunken by 16, liquid.
  const roomPool = new Map(); // roomId -> pool sector id
  for (const s of sectors.filter((x) => x.kind === 'pool')) {
    let count = 0;
    let gx0 = Infinity;
    let gy0 = Infinity;
    let gx1 = -1;
    let gy1 = -1;
    for (let i = 0; i < grid.cells.length; i++) {
      if (grid.cells[i] !== s.id) continue;
      count++;
      const gx = i % w;
      const gy = Math.floor(i / w);
      if (gx < gx0) gx0 = gx;
      if (gx > gx1) gx1 = gx;
      if (gy < gy0) gy0 = gy;
      if (gy > gy1) gy1 = gy;
    }
    if (count === 0) continue;
    if (count !== (gx1 - gx0 + 1) * (gy1 - gy0 + 1)) {
      err(`pool sector ${s.id} is not a full rectangle`);
    }
    const containing = rooms.filter(
      (r) => gx0 >= r.gx + 1 && gx1 <= r.gx + r.gw - 2 && gy0 >= r.gy + 1 && gy1 <= r.gy + r.gh - 2
    );
    if (containing.length !== 1) {
      err(`pool sector ${s.id} not strictly inside exactly one room`);
      continue;
    }
    const r = containing[0];
    if (roomPool.has(r.id)) err(`room ${r.id} has more than one pool`);
    roomPool.set(r.id, s.id);
    const roomSec = sectors[r.sectorId];
    if (!roomSec) {
      err(`pool room ${r.id} sector missing`);
      continue;
    }
    if (s.floor !== roomSec.floor - 16) {
      err(`pool sector ${s.id}: floor ${s.floor} != room floor ${roomSec.floor} - 16`);
    }
    if (s.ceiling !== roomSec.ceiling) err(`pool sector ${s.id}: ceiling differs from room`);
    if (s.ceilingFlat !== roomSec.ceilingFlat) err(`pool sector ${s.id}: ceilingFlat differs from room`);
    if (s.light !== roomSec.light) err(`pool sector ${s.id}: light differs from room`);
    if (s.tag !== 0) err(`pool sector ${s.id}: tag != 0`);
    const oneSided = linedefs.some(
      (ld) => ld.back === -1 && sidedefs[ld.front].sector === s.id
    );
    if (oneSided) err(`pool sector ${s.id} has one-sided walls`);
  }

  // --- Room look cohesion, pool-look consistency, start/exit safety, suits.
  const themeDef = getThemeDef(model.params?.theme, model.params?.game);
  const wallTexBySector = new Map();
  for (const ld of linedefs) {
    if (ld.back !== -1 || ld.kind !== 'wall') continue;
    const sid = sidedefs[ld.front].sector;
    if (!wallTexBySector.has(sid)) wallTexBySector.set(sid, new Set());
    wallTexBySector.get(sid).add(sidedefs[ld.front].middle);
  }
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  for (const r of rooms) {
    const sec = sectors[r.sectorId];
    if (!sec) continue;
    if (isLiquidFlat(sec.floorFlat) || sec.special !== 0) {
      err(`room ${r.id} floor sector must be safe (special ${sec.special}, ${sec.floorFlat})`);
    }
    const walls = wallTexBySector.get(r.sectorId) || new Set();
    if (walls.size > 1) {
      err(`room ${r.id} has mixed one-sided wall textures: ${[...walls].join(',')}`);
      continue;
    }
    let look;
    if (walls.size === 1) {
      const [wall] = walls;
      look = themeDef.rooms.find(
        (l) => l.wall === wall && l.floor === sec.floorFlat && l.ceiling === sec.ceilingFlat
      );
      if (!look) {
        err(`room ${r.id} (${wall}/${sec.floorFlat}/${sec.ceilingFlat}) does not match a curated look`);
        continue;
      }
    } else {
      // A room fully surrounded by portals may have no void walls; match on
      // its (unique) floor/ceiling flat pair.
      const cands = themeDef.rooms.filter(
        (l) => l.floor === sec.floorFlat && l.ceiling === sec.ceilingFlat
      );
      if (cands.length !== 1) {
        err(`room ${r.id} (${sec.floorFlat}/${sec.ceilingFlat}) matches ${cands.length} curated looks`);
        continue;
      }
      look = cands[0];
    }
    const poolId = roomPool.get(r.id);
    if (look.pool) {
      if (poolId === undefined) {
        err(`pool-look room ${r.id} (${look.id}) has no pool sector`);
      } else {
        const ps = sectors[poolId];
        if (ps.floorFlat !== look.pool.flat) err(`pool ${poolId}: floorFlat != look pool flat ${look.pool.flat}`);
        if (ps.special !== look.pool.special) err(`pool ${poolId}: special != look pool special ${look.pool.special}`);
      }
    } else if (poolId !== undefined) {
      err(`safe-look room ${r.id} (${look.id}) has a pool`);
    }
  }

  if (progression && progression.start && progression.exit) {
    const startRoom = roomById.get(progression.start.roomId);
    const exitRoom = roomById.get(progression.exit.roomId);
    for (const [label, room] of [['start', startRoom], ['exit', exitRoom]]) {
      if (!room) {
        err(`${label} room missing`);
        continue;
      }
      if (roomPool.has(room.id)) err(`${label} room ${room.id} has a pool`);
      const sec = sectors[room.sectorId];
      if (!sec || isLiquidFlat(sec.floorFlat) || sec.special !== 0) {
        err(`${label} room ${room.id} is not safe`);
      }
      // No pool cells inside the start/exit room rectangle.
      for (let y = room.gy; y < room.gy + room.gh; y++) {
        for (let x = room.gx; x < room.gx + room.gw; x++) {
          if (grid.cells[y * w + x] !== room.sectorId) {
            err(`${label} room ${room.id} contains non-room cells`);
          }
        }
      }
    }
  }

  // Upgrade pickups are the only things allowed on pool cells (the suit on
  // the safe ring makes looting them safe).
  const UPGRADE_KINDS = new Set(['weapon', 'ammo', 'health', 'armor', 'item']);
  const isUpgradePickup = (t) => UPGRADE_KINDS.has(t.kind) && t.type !== 2024;

  // Things: always on room/exit floor or an upgrade pickup on a pool cell;
  // every pool holds >= 1 reward; every pool room gets exactly one radiation
  // suit on its safe ring, and no suit elsewhere.
  const poolRewardCount = new Map();
  for (const t of things) {
    const ci = cellOf(t.x, t.y);
    if (ci < 0) {
      err(`thing ${t.label} outside grid`);
      continue;
    }
    const secId = grid.cells[ci];
    if (secId < 0) {
      err(`thing ${t.label} on void cell`);
      continue;
    }
    const kind = sectors[secId].kind;
    if (kind === 'pool') {
      if (!isUpgradePickup(t)) {
        err(`thing ${t.label} (${t.kind}/${t.type}) on a pool cell is not an upgrade pickup`);
      } else {
        poolRewardCount.set(secId, (poolRewardCount.get(secId) || 0) + 1);
      }
    } else if (kind !== 'room' && kind !== 'exit') {
      err(`thing ${t.label} not on room floor (${kind})`);
    }
    if (t.type === 2024) {
      const gx = ci % w;
      const gy = Math.floor(ci / w);
      const r = rooms.find((rm) => gx >= rm.gx && gx < rm.gx + rm.gw && gy >= rm.gy && gy < rm.gy + rm.gh);
      if (!r || !roomPool.has(r.id)) err(`radiation suit outside a pool room`);
      else if (secId !== r.sectorId) err(`radiation suit not on pool room safe ring`);
    }
  }
  for (const s of sectors.filter((x) => x.kind === 'pool')) {
    if ((poolRewardCount.get(s.id) || 0) < 1) {
      err(`pool sector ${s.id} has no upgrade reward pickup inside its pool cells`);
    }
  }
  for (const [roomId] of roomPool) {
    const r = roomById.get(roomId);
    if (!r) continue;
    const x0 = bounds.minX + r.gx * cs;
    const x1 = x0 + r.gw * cs;
    const y0 = bounds.minY + r.gy * cs;
    const y1 = y0 + r.gh * cs;
    const suits = things.filter((t) => {
      if (t.type !== 2024 || t.x < x0 || t.x >= x1 || t.y < y0 || t.y >= y1) return false;
      const ci = cellOf(t.x, t.y);
      return ci >= 0 && grid.cells[ci] === r.sectorId;
    });
    if (suits.length !== 1) err(`pool room ${r.id} has ${suits.length} radiation suits on its safe ring`);
  }

  return errors;
}
