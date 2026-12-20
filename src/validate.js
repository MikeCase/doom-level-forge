// Cheap structural self-checks for a LevelModel. Returns an array of errors.

import { GAMES, isValidMapName, pickMapName, isLiquidFlat, hazardSpecialForFlat } from './params.js';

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
    if (!isValidMapName(model.mapName, gameDef.id)) err(`invalid mapName ${model.mapName} for ${gameDef.id}`);
    if (model.mapName !== pickMapName(model.seed, gameDef.id)) err('mapName not deterministic for seed/game');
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
  sectors.forEach((s, i) => {
    if (s.id !== i) err(`sector ${i} id mismatch`);
    if (!(s.floor < s.ceiling) && s.kind !== 'door') err(`sector ${i} floor >= ceiling`);
    if (s.kind === 'door' && s.ceiling !== s.floor) err(`door sector ${i} not closed`);
    if (s.ceiling < -16 || s.ceiling > 320) err(`sector ${i} ceiling ${s.ceiling} out of range`);
    if (s.floor < -16 || s.floor > 16) err(`sector ${i} floor ${s.floor} out of range`);
    if (s.kind !== 'door' && s.ceiling < 96) err(`sector ${i} ceiling below 96`);
    if (s.light < 96 || s.light > 240) err(`sector ${i} light ${s.light} out of 96..240`);
    if (s.light < 0 || s.light > 255) err(`sector ${i} light invalid`);
    // Hazards: liquid floors must carry the matching vanilla special; only
    // 0 / 5 / 7 (or 9 secret) are allowed; corridors/doors/exit stay safe.
    const liquid = isLiquidFlat(s.floorFlat);
    if (![0, 5, 7, 9].includes(s.special)) err(`sector ${i} unknown special ${s.special}`);
    if (liquid) {
      const want = hazardSpecialForFlat(s.floorFlat);
      if (s.special !== want) {
        err(`sector ${i} liquid floor ${s.floorFlat} needs special ${want}, got ${s.special}`);
      }
      if (s.kind !== 'room') err(`sector ${i} liquid floor in ${s.kind} sector`);
    } else if (s.special === 5 || s.special === 7) {
      err(`sector ${i} non-liquid floor ${s.floorFlat} has damage special ${s.special}`);
    }
    if ((s.kind === 'corridor' || s.kind === 'door') && s.special !== 0) {
      err(`sector ${i} ${s.kind} must be safe (special ${s.special})`);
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
    if (d.floor !== 0) err(`door sector ${d.id} floor ${d.floor} != 0 (height change)`);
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

  // Start/exit rooms safe; each hazard room has exactly one radiation suit.
  if (progression && progression.start && Array.isArray(rooms)) {
    const startRoom = rooms.find((r) => r.id === progression.start.roomId);
    const exitRoom = rooms.find((r) => r.id === progression.exit.roomId);
    for (const [label, room] of [['start', startRoom], ['exit', exitRoom]]) {
      if (!room) {
        err(`${label} room missing`);
        continue;
      }
      const sec = sectors[room.sectorId];
      if (!sec || isLiquidFlat(sec.floorFlat) || sec.special !== 0) {
        err(`${label} room ${room.id} is not safe`);
      }
    }
    for (const r of rooms) {
      const sec = sectors[r.sectorId];
      if (!sec || !isLiquidFlat(sec.floorFlat)) continue;
      const cs = model.cellSize;
      const x0 = bounds.minX + r.gx * cs;
      const x1 = x0 + r.gw * cs;
      const y0 = bounds.minY + r.gy * cs;
      const y1 = y0 + r.gh * cs;
      const suits = things.filter(
        (t) => t.type === 2024 && t.x >= x0 && t.x < x1 && t.y >= y0 && t.y < y1
      );
      if (suits.length !== 1) err(`hazard room ${r.id} has ${suits.length} radiation suits`);
    }
  }

  return errors;
}
