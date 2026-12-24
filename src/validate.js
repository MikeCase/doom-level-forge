// Structural self-checks for a LevelModel, enforcing the contract including
// Romero's 8 level-design rules. Returns an array of errors.

import {
  GAMES,
  SLOTS,
  SIZE_DEFS,
  isValidMapName,
  pickMapName,
  getThemeDef,
} from './params.js';
import { getTextureCatalog } from './texture-catalog.js';
import { alignmentGrid, primaryTexture } from './alignment.js';

const I16_MIN = -32768;
const I16_MAX = 32767;
const SKY_FLAT = 'F_SKY1';
const SECRET_SPECIAL = 9;
const LOCK_FACE = { blue: 'DOORBLU', yellow: 'DOORYEL', red: 'DOORRED' };
const LOCK_SPECIAL = { blue: 26, yellow: 27, red: 28 };
const UPGRADE_KINDS = new Set(['weapon', 'ammo', 'health', 'armor', 'item']);
const DIRS = [[0, 1], [1, 0], [-1, 0], [0, -1]];

export function checkModel(model) {
  const errors = [];
  const err = (m) => {
    if (errors.length < 60) errors.push(m);
  };
  if (!model || typeof model !== 'object') return ['model missing'];
  const { grid, vertices, linedefs, sidedefs, sectors, things, rooms, progression, bounds } = model;

  // Runtime texture/flat catalog for the target game.
  const gameId = GAMES.some((g) => g.id === model.params?.game) ? model.params.game : 'doom2';
  const catalog = getTextureCatalog(gameId);
  const textureByName = new Map(catalog.textures.map((t) => [t.name, t]));
  const flatByName = new Map(catalog.flats.map((f) => [f.name, f]));
  const isDamagingFlat = (name) => {
    const f = flatByName.get(name);
    return !!(f && f.hazardSpecial !== null && f.hazardSpecial !== undefined);
  };

  // --- game + map slot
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
  if (bounds.minX !== -(w * model.cellSize) / 2) err('bounds.minX invariant');
  if (bounds.minY !== -(h * model.cellSize) / 2) err('bounds.minY invariant');
  if (bounds.maxX !== -bounds.minX || bounds.maxY !== -bounds.minY) err('bounds not centered');
  for (const k of ['minX', 'minY', 'maxX', 'maxY']) {
    if (bounds[k] < I16_MIN || bounds[k] > I16_MAX) err(`bounds.${k} out of i16`);
  }

  // --- vertices
  const vset = new Set();
  vertices.forEach((v, i) => {
    if (!Number.isInteger(v.x) || !Number.isInteger(v.y)) err(`vertex ${i} not integer`);
    if (v.x < I16_MIN || v.x > I16_MAX || v.y < I16_MIN || v.y > I16_MAX) err(`vertex ${i} out of i16`);
    const key = `${v.x},${v.y}`;
    if (vset.has(key)) err(`duplicate vertex ${key}`);
    vset.add(key);
  });

  const cellOf = (x, y) => {
    const gx = Math.floor((x - bounds.minX) / model.cellSize);
    const gy = Math.floor((y - bounds.minY) / model.cellSize);
    if (gx < 0 || gy < 0 || gx >= w || gy >= h) return -1;
    return gy * w + gx;
  };
  const cellZX = (idx) => idx % w;
  const cellZY = (idx) => Math.floor(idx / w);

  const themeDef = getThemeDef(model.params?.theme, model.params?.game);
  const sizeDef = SIZE_DEFS[model.params?.size] || SIZE_DEFS.medium;

  // --- grid sector references
  const KNOWN_KINDS = new Set(['room', 'pool', 'corridor', 'door', 'exit', 'secret']);
  const cellSectors = new Set();
  for (let i = 0; i < grid.cells.length; i++) {
    const s = grid.cells[i];
    if (s < 0) continue;
    if (s >= sectors.length) err(`cell ${i} sector ${s} out of range`);
    else cellSectors.add(s);
  }

  // Pillar cells: void cells inside a room rectangle.
  const pillarCells = new Set();
  const roomCellOwner = new Map(); // cell idx -> room id
  for (const r of rooms) {
    for (let y = r.gy; y < r.gy + r.gh; y++) {
      for (let x = r.gx; x < r.gx + r.gw; x++) {
        const idx = y * w + x;
        if (grid.cells[idx] === -1) pillarCells.add(idx);
        roomCellOwner.set(idx, r.id);
      }
    }
  }

  // --- sectors
  const corridorSectors = sectors.filter((s) => s.kind === 'corridor');
  const corridorLight = corridorSectors.length ? corridorSectors[0].light : null;
  sectors.forEach((s, i) => {
    if (s.id !== i) err(`sector ${i} id mismatch`);
    if (!KNOWN_KINDS.has(s.kind)) err(`sector ${i} unknown kind ${s.kind}`);
    if (s.floor % 16 !== 0) err(`sector ${i} floor ${s.floor} not a multiple of 16`);
    if (s.ceiling % 16 !== 0) err(`sector ${i} ceiling ${s.ceiling} not a multiple of 16`);
    if (!(s.floor < s.ceiling) && s.kind !== 'door') err(`sector ${i} floor >= ceiling`);
    if (s.ceiling < -16 || s.ceiling > 320) err(`sector ${i} ceiling ${s.ceiling} out of range`);
    if (s.light < 96 || s.light > 240) err(`sector ${i} light ${s.light} out of 96..240`);
    if (s.tag !== 0) err(`sector ${i} tag ${s.tag} != 0`);

    // Specials: 0, 5, 7 (pool liquids), 9 (secret) only.
    if (![0, 5, 7, 9].includes(s.special)) err(`sector ${i} unknown special ${s.special}`);
    const floorFlat = flatByName.get(s.floorFlat);
    const ceilingFlat = flatByName.get(s.ceilingFlat);
    if (!floorFlat) err(`sector ${i} floor flat ${s.floorFlat} missing from ${gameId} catalog`);
    if (!ceilingFlat) err(`sector ${i} ceiling flat ${s.ceilingFlat} missing from ${gameId} catalog`);
    const liquid = isDamagingFlat(s.floorFlat);
    if (s.kind === 'pool') {
      if (!floorFlat || floorFlat.category !== 'liquid' || floorFlat.hazardSpecial === null || floorFlat.hazardSpecial === undefined) {
        err(`pool sector ${i} floor ${s.floorFlat} is not a catalog hazard liquid`);
      } else if (s.special !== floorFlat.hazardSpecial || ![5, 7].includes(s.special)) {
        err(
          `pool sector ${i} liquid ${s.floorFlat} (${floorFlat.liquid}) needs catalog hazardSpecial ` +
            `${floorFlat.hazardSpecial}, got special ${s.special}`
        );
      }
    } else if (s.kind === 'secret') {
      if (s.special !== SECRET_SPECIAL) err(`secret sector ${i} special ${s.special} != 9`);
      if (liquid) err(`secret sector ${i} has liquid floor`);
    } else {
      if (liquid) err(`non-pool sector ${i} (${s.kind}) has liquid floor ${s.floorFlat}`);
      if (s.special !== 0) err(`sector ${i} (${s.kind}) special ${s.special} must be 0`);
    }

    if (s.kind === 'room' || s.kind === 'exit') {
      if (s.floor !== 16 && s.floor !== -16) err(`room sector ${i} floor ${s.floor} must be +16 or -16`);
      if (s.ceiling < 128) err(`room sector ${i} ceiling ${s.ceiling} < 128 (must differ from corridor 112)`);
      if (s.ceiling > 320) err(`room sector ${i} ceiling ${s.ceiling} > 320`);
      if (corridorLight !== null && Math.abs(s.light - corridorLight) < 32) {
        err(`room sector ${i} light ${s.light} contrasts <32 with corridor ${corridorLight}`);
      }
    } else if (s.kind === 'corridor' || s.kind === 'secret') {
      if (s.floor !== 0) err(`sector ${i} (${s.kind}) floor ${s.floor} != 0`);
      if (s.ceiling !== 112) err(`sector ${i} (${s.kind}) ceiling ${s.ceiling} != 112`);
    } else if (s.kind === 'door') {
      if (s.floor !== 0 || s.ceiling !== 0) err(`door sector ${i} floor/ceiling ${s.floor}/${s.ceiling} != 0/0`);
    } else if (s.kind === 'pool') {
      if (s.floor < -32 || s.floor > 0) err(`pool sector ${i} floor ${s.floor} out of range`);
    }
  });
  if (corridorSectors.length === 0) err('no corridor sectors');
  if (corridorLight !== null) {
    if (corridorLight > 112) err(`corridor light ${corridorLight} > 112 (must be dim reference)`);
    for (const s of corridorSectors) {
      if (s.light !== corridorLight) err(`corridor sector ${s.id} light ${s.light} != ${corridorLight}`);
      if (s.floorFlat !== themeDef.corridor.floor) err(`corridor ${s.id} floorFlat`);
      if (s.ceilingFlat !== themeDef.corridor.ceiling) err(`corridor ${s.id} ceilingFlat`);
    }
  }
  let bright = false;
  let dim = false;
  for (const s of sectors) {
    if (s.light >= 192) bright = true;
    if (s.light <= 128) dim = true;
  }
  if (!bright) err('map has no bright sector (light >= 192)');
  if (!dim) err('map has no dim sector (light <= 128)');

  // --- linedefs / sidedefs (structure, winding-independent checks)
  const sectorUsed = new Set();
  linedefs.forEach((ld, i) => {
    if (!(ld.v1 >= 0 && ld.v1 < vertices.length)) err(`linedef ${i} v1 invalid`);
    if (!(ld.v2 >= 0 && ld.v2 < vertices.length)) err(`linedef ${i} v2 invalid`);
    if (ld.v1 === ld.v2) err(`linedef ${i} zero length`);
    if (ld.tag !== 0) err(`linedef ${i} tag ${ld.tag} != 0`);
    if (ld.front < 0 || ld.front >= sidedefs.length) err(`linedef ${i} front invalid`);
    if (ld.back !== -1 && (ld.back < 0 || ld.back >= sidedefs.length)) err(`linedef ${i} back invalid`);
    if (ld.back === -1) {
      const mid = sidedefs[ld.front]?.middle;
      const isJamb = mid === 'DOORTRAK' && ld.back === -1 && ld.kind === 'wall';
      const wantFlags = isJamb ? 1 | 16 : 1;
      if (ld.flags !== wantFlags) {
        err(`one-sided linedef ${i} flags ${ld.flags} != ${wantFlags} (${isJamb ? 'bottom-pegged jamb' : 'top-pegged wall'})`);
      }
    } else {
      if (ld.flags !== 4) err(`two-sided linedef ${i} flags ${ld.flags} != 4 (no peg bits)`);
      if (sidedefs[ld.front] && sidedefs[ld.back].sector === sidedefs[ld.front].sector) {
        err(`linedef ${i} both sides same sector`);
      }
    }
    if (ld.front === ld.back && ld.front !== -1) err(`linedef ${i} front === back`);
    if (ld.front !== -1) {
      const sd = sidedefs[ld.front];
      if (!sd || sd.sector < 0 || sd.sector >= sectors.length) err(`linedef ${i} front sector invalid`);
      else sectorUsed.add(sd.sector);
    }
    if (ld.back !== -1) {
      const sd = sidedefs[ld.back];
      if (!sd || sd.sector < 0 || sd.sector >= sectors.length) err(`linedef ${i} back sector invalid`);
      else sectorUsed.add(sd.sector);
    }
  });
  sectors.forEach((s, i) => {
    if (!cellSectors.has(i)) err(`sector ${i} has no grid cells`);
    if (!sectorUsed.has(i)) err(`sector ${i} not referenced by any linedef`);
  });

  // Rule 1: the height tracks the floor texture on every two-sided linedef.
  for (const ld of linedefs) {
    if (ld.back === -1) continue;
    const fs = sectors[sidedefs[ld.front].sector];
    const bs = sectors[sidedefs[ld.back].sector];
    if (fs.floorFlat !== bs.floorFlat && fs.floor === bs.floor) {
      err(`two-sided linedef floorFlat differs (${fs.floorFlat}/${bs.floorFlat}) but floor ${fs.floor} == ${bs.floor}`);
    }
  }

  // Rule 3: sidedef offsets (xoff/yoff), catalog texture/role checks and
  // texture-width alignment (128-wide faces on 128-grid, 64/irregular on 64).
  sidedefs.forEach((sd, i) => {
    if (!Number.isInteger(sd.xoff) || !Number.isInteger(sd.yoff)) {
      err(`sidedef ${i} xoff/yoff not integers`);
      return;
    }
    if (sd.yoff !== 0) err(`sidedef ${i} yoff ${sd.yoff} != 0`);
    if (sd.xoff % 64 !== 0) err(`sidedef ${i} xoff ${sd.xoff} not multiple of 64`);
    for (const k of ['upper', 'lower', 'middle']) {
      if (typeof sd[k] !== 'string') err(`sidedef ${i} ${k} missing`);
      else if (sd[k].length > 8) err(`sidedef ${i} ${k} name too long`);
    }
  });

  // Every emitted texture must exist in the target game's catalog with a role
  // compatible with how the sidedef is used.
  linedefs.forEach((ld, i) => {
    const sides = [{ label: 'front', sd: sidedefs[ld.front], isBack: false }];
    if (ld.back !== -1) sides.push({ label: 'back', sd: sidedefs[ld.back], isBack: true });
    for (const { label, sd, isBack } of sides) {
      if (!sd) continue;
      const sideSector = sectors[sd.sector];
      for (const slot of ['upper', 'lower', 'middle']) {
        const name = sd[slot];
        if (!name || name === '-') continue;
        const tex = textureByName.get(name);
        if (!tex) {
          err(`linedef ${i} ${label} ${slot} texture ${name} missing from ${gameId} catalog`);
          continue;
        }
        let allowed;
        if (ld.back === -1) {
          if (slot !== 'middle') allowed = [];
          else if (ld.kind === 'exit' || ld.special === 11) allowed = ['switch'];
          else if (sideSector && sideSector.kind === 'door') allowed = ['door-trim'];
          else allowed = ['wall'];
        } else if (ld.kind === 'door' || ld.kind === 'locked') {
          allowed = slot === 'upper' && !isBack ? ['door'] : [];
        } else if (ld.kind === 'secret-door') {
          allowed = slot === 'upper' && !isBack ? ['wall'] : [];
        } else if (ld.kind === 'portal') {
          allowed = slot === 'middle' ? [] : ['wall'];
        } else {
          allowed = slot === 'middle' ? [] : ['wall'];
        }
        if (!allowed.includes(tex.category)) {
          err(
            `linedef ${i} ${label} ${slot} texture ${name} is ${tex.category}, expected ${
              allowed.join('/') || 'none'
            }`
          );
        }
      }
    }
  });

  const checkSideAlignment = (i, sideLabel, sd, startCoord) => {
    const name = primaryTexture(sd);
    if (!name) {
      if (sd.xoff !== 0) err(`linedef ${i} ${sideLabel} xoff ${sd.xoff} != 0 (no texture)`);
      return;
    }
    const tex = textureByName.get(name);
    if (!tex) return; // missing texture already reported
    const grid = alignmentGrid(tex.w);
    if ((startCoord + sd.xoff) % grid !== 0) {
      err(
        `linedef ${i} ${sideLabel} texture ${name} (w=${tex.w}) not on ${grid}-grid ` +
          `(start ${startCoord}, xoff ${sd.xoff})`
      );
    }
  };
  linedefs.forEach((ld, i) => {
    const a = vertices[ld.v1];
    const b = vertices[ld.v2];
    const axisIsH = a.y === b.y;
    const v1Coord = axisIsH ? a.x : a.y;
    const v2Coord = axisIsH ? b.x : b.y;
    const fsd = sidedefs[ld.front];
    const isDoorBoundary = ld.kind === 'door' || ld.kind === 'locked' || ld.kind === 'secret-door';
    if (isDoorBoundary && v1Coord % 64 !== 0) err(`door linedef ${i} not on 64 grid`);
    if (fsd) checkSideAlignment(i, 'front', fsd, v1Coord);
    if (ld.back !== -1) {
      const bsd = sidedefs[ld.back];
      if (bsd) checkSideAlignment(i, 'back', bsd, v2Coord);
    }
  });

  // --- exit
  const exits = linedefs.filter((ld) => ld.kind === 'exit' || ld.special === 11);
  if (exits.length !== 1) err(`expected exactly 1 exit linedef, got ${exits.length}`);
  if (exits.length === 1) {
    const ex = exits[0];
    if (ex.special !== 11) err('exit special != 11');
    if (ex.back !== -1) err('exit must be one-sided');
    if (!progression || !progression.exit || progression.exit.linedef !== linedefs.indexOf(ex)) {
      err('progression.exit mismatch');
    }
    const exSector = sectors[sidedefs[ex.front].sector];
    if (exSector.kind !== 'exit') err('exit switch not on an exit room');
    // Exit switch must stay on a room-boundary wall, never a pillar wall.
    const a = vertices[ex.v1];
    const b = vertices[ex.v2];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    const px = a.x + dx * 0.37 - (dy / l) * 4;
    const py = a.y + dy * 0.37 + (dx / l) * 4;
    const sideCell = cellOf(px, py);
    if (sideCell >= 0 && pillarCells.has(sideCell)) err('exit switch is on a pillar wall');
  }

  // --- doors (normal + hidden secret doors)
  const DOOR_SPECIALS = new Set([1, 26, 27, 28]);
  linedefs.forEach((ld, i) => {
    if (ld.kind === 'door' || ld.kind === 'locked' || ld.kind === 'secret-door') {
      if (ld.back === -1) {
        err(`door linedef ${i} is one-sided`);
        return;
      }
      const fsd = sidedefs[ld.front];
      const bsd = sidedefs[ld.back];
      const fs = sectors[fsd.sector];
      const bs = sectors[bsd.sector];
      if (bs.kind !== 'door') err(`door linedef ${i}: back sector not a door`);
      if (fs.kind === 'door') err(`door linedef ${i}: front sector is the door`);
      if (bs.ceiling !== bs.floor) err(`door linedef ${i}: back door not closed`);
      const va = vertices[ld.v1];
      const vb = vertices[ld.v2];
      const len = va && vb ? Math.abs(va.x - vb.x) + Math.abs(va.y - vb.y) : 0;
      if (len !== 128) err(`door linedef ${i}: width ${len} != 128`);
      if (ld.kind === 'secret-door') {
        if (ld.special !== 1) err(`secret-door linedef ${i}: special ${ld.special} != 1`);
        if (ld.lock !== null) err(`secret-door linedef ${i}: lock != null`);
        if (fs.kind !== 'corridor' && fs.kind !== 'secret') err(`secret-door linedef ${i}: front kind ${fs.kind}`);
        if (fsd.upper !== themeDef.corridor.wall) {
          err(`secret-door linedef ${i}: front upper ${fsd.upper} != corridor wall ${themeDef.corridor.wall}`);
        }
        if (bsd.upper !== '-') err(`secret-door linedef ${i}: back upper must be '-'`);
        if (fsd.lower !== '-' || fsd.middle !== '-') err(`secret-door linedef ${i}: front lower/middle must be '-'`);
        if (bsd.lower !== '-' || bsd.middle !== '-') err(`secret-door linedef ${i}: back lower/middle must be '-'`);
      } else if (ld.kind === 'door') {
        if (ld.special !== 1) err(`door linedef ${i}: manual door special ${ld.special}`);
        if (ld.lock !== null) err(`door linedef ${i}: manual door has lock`);
        if (fs.kind !== 'corridor') err(`door linedef ${i}: front kind ${fs.kind} not corridor`);
        if (fsd.upper !== themeDef.doorFace) err(`door linedef ${i}: front upper ${fsd.upper} != ${themeDef.doorFace}`);
        if (bsd.upper !== '-') err(`door linedef ${i}: back upper must be '-'`);
        if (fsd.lower !== '-' || fsd.middle !== '-') err(`door linedef ${i}: front lower/middle must be '-'`);
        if (bsd.lower !== '-' || bsd.middle !== '-') err(`door linedef ${i}: back lower/middle must be '-'`);
      } else {
        const lk = ld.lock;
        if (!LOCK_SPECIAL[lk] || ld.special !== LOCK_SPECIAL[lk]) {
          err(`locked linedef ${i}: lock ${lk} / special ${ld.special} mismatch`);
        }
        if (fs.kind !== 'corridor') err(`locked linedef ${i}: front kind ${fs.kind} not corridor`);
        if (fsd.upper !== LOCK_FACE[lk]) err(`locked linedef ${i}: front upper ${fsd.upper} != ${LOCK_FACE[lk]}`);
        if (bsd.upper !== '-') err(`locked linedef ${i}: back upper must be '-'`);
        if (fsd.lower !== '-' || fsd.middle !== '-') err(`locked linedef ${i}: front lower/middle must be '-'`);
        if (bsd.lower !== '-' || bsd.middle !== '-') err(`locked linedef ${i}: back lower/middle must be '-'`);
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
    const secretDoor = boundary.some((li) => linedefs[li].kind === 'secret-door');
    const frontKinds = new Set();
    for (const li of boundary) {
      const ld = linedefs[li];
      if (sidedefs[ld.back].sector !== d.id) err(`door boundary linedef ${li}: door not on back`);
      if (secretDoor) {
        if (ld.kind !== 'secret-door') err(`secret door ${d.id}: mixed boundary kind ${ld.kind}`);
        frontKinds.add(sectors[sidedefs[ld.front].sector].kind);
      } else if (ld.kind !== 'door' && ld.kind !== 'locked') {
        err(`door boundary linedef ${li} kind ${ld.kind}`);
      }
    }
    if (secretDoor) {
      if (!frontKinds.has('corridor') || !frontKinds.has('secret')) {
        err(`secret door ${d.id}: boundaries must join corridor and secret (${[...frontKinds].join(',')})`);
      }
    }
    if (jambs.length !== 2) err(`door sector ${d.id} has ${jambs.length} DOORTRAK jambs`);
    for (const li of jambs) {
      const ld = linedefs[li];
      if (sidedefs[ld.front].middle !== 'DOORTRAK') err(`door side wall linedef ${li} middle is not DOORTRAK`);
      if (ld.flags !== (1 | 16)) err(`door jamb linedef ${li} flags ${ld.flags} != 17`);
    }
    const dCells = [];
    for (let i = 0; i < grid.cells.length; i++) if (grid.cells[i] === d.id) dCells.push(i);
    if (dCells.length !== 2) err(`door sector ${d.id} has ${dCells.length} cells (expected 2)`);
    else {
      const [c1, c2] = dCells;
      const man = Math.abs(cellZX(c1) - cellZX(c2)) + Math.abs(cellZY(c1) - cellZY(c2));
      if (man !== 1) err(`door sector ${d.id} cells not contiguous`);
    }
    if (d.floorFlat !== themeDef.corridor.floor || d.ceilingFlat !== themeDef.corridor.ceiling) {
      err(`door sector ${d.id} flats must be corridor flats`);
    }
    if (corridorLight !== null && d.light !== corridorLight) err(`door sector ${d.id} light != corridor light`);
  }

  // --- pools geometry + reward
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
      const gx = cellZX(i);
      const gy = cellZY(i);
      if (gx < gx0) gx0 = gx;
      if (gx > gx1) gx1 = gx;
      if (gy < gy0) gy0 = gy;
      if (gy > gy1) gy1 = gy;
    }
    if (count === 0) continue;
    if (count !== (gx1 - gx0 + 1) * (gy1 - gy0 + 1)) err(`pool sector ${s.id} is not a full rectangle`);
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
    if (s.floor !== roomSec.floor - 16) err(`pool ${s.id}: floor != room floor - 16`);
    if (s.ceiling !== roomSec.ceiling) err(`pool ${s.id}: ceiling != room ceiling`);
    if (s.ceilingFlat !== roomSec.ceilingFlat) err(`pool ${s.id}: ceilingFlat != room ceilingFlat`);
    if (s.light !== roomSec.light) err(`pool ${s.id}: light != room light`);
    if (linedefs.some((ld) => ld.back === -1 && sidedefs[ld.front].sector === s.id)) {
      err(`pool ${s.id}: has one-sided walls (must be interior)`);
    }
  }

  // --- room cells, looks, landmarks, pillar rooms, courtyard
  const wallTexBySector = new Map();
  for (const ld of linedefs) {
    if (ld.back !== -1 || ld.kind !== 'wall') continue;
    const sid = sidedefs[ld.front].sector;
    if (!wallTexBySector.has(sid)) wallTexBySector.set(sid, new Set());
    wallTexBySector.get(sid).add(sidedefs[ld.front].middle);
  }
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const roomTrimBySector = new Map();
  let courtyardCount = 0;
  let pillarRoomCount = 0;
  let landmarkCount = 0;

  for (const r of rooms) {
    const sec = sectors[r.sectorId];
    if (!sec) {
      err(`room ${r.id} sector missing`);
      continue;
    }
    if (!('landmark' in r)) err(`room ${r.id} missing landmark field`);
    const lm = r.landmark;
    if (![null, 'courtyard', 'pillars', 'pool'].includes(lm)) err(`room ${r.id} bad landmark ${lm}`);
    if (lm !== null) landmarkCount++;
    if (isDamagingFlat(sec.floorFlat) || sec.special !== 0) {
      err(`room ${r.id} floor sector must be safe (special ${sec.special})`);
    }
    // Room rectangle cells: room sector, its pool cells, or pillar void (-1).
    let pillarThisRoom = 0;
    for (let y = r.gy; y < r.gy + r.gh; y++) {
      for (let x = r.gx; x < r.gx + r.gw; x++) {
        const idx = y * w + x;
        const cid = grid.cells[idx];
        if (cid === r.sectorId) continue;
        if (cid === -1) {
          pillarThisRoom++;
          if (lm !== 'pillars') err(`room ${r.id} has void pillar cell but landmark ${lm}`);
          if (x <= r.gx || x >= r.gx + r.gw - 1 || y <= r.gy || y >= r.gy + r.gh - 1) {
            err(`pillar cell ${x},${y} touches room ${r.id} boundary`);
          }
          continue;
        }
        if (sectors[cid] && sectors[cid].kind === 'pool' && roomPool.get(r.id) === cid) continue;
        err(`room ${r.id} rect contains foreign cell ${x},${y} (sector ${cid})`);
      }
    }
    const poolId = roomPool.get(r.id);
    if (lm === 'pool') {
      if (poolId === undefined) err(`room ${r.id} landmark pool but no pool sector`);
    } else if (poolId !== undefined) {
      err(`pool room ${r.id} landmark must be "pool" (got ${lm})`);
    }
    if (lm === 'pillars') {
      pillarRoomCount++;
      if (pillarThisRoom < 1 || pillarThisRoom > 2) {
        err(`pillar room ${r.id} has ${pillarThisRoom} pillar cells (expected 1-2)`);
      }
      // Pillar shape must be 1x1 or 1x2 rectangle.
      const pcells = [];
      for (let y = r.gy; y < r.gy + r.gh; y++) {
        for (let x = r.gx; x < r.gx + r.gw; x++) {
          if (pillarCells.has(y * w + x)) pcells.push([x, y]);
        }
      }
      if (pcells.length > 0) {
        const xs = pcells.map((c) => c[0]);
        const ys = pcells.map((c) => c[1]);
        const bw = Math.max(...xs) - Math.min(...xs) + 1;
        const bh = Math.max(...ys) - Math.min(...ys) + 1;
        if (pcells.length !== bw * bh) err(`pillar room ${r.id}: pillar cells not a solid rectangle`);
        if (!((bw === 1 && bh <= 2) || (bh === 1 && bw <= 2))) {
          err(`pillar room ${r.id}: pillar shape ${bw}x${bh} not 1x1/1x2`);
        }
        // Remaining room cells 4-connected.
        const roomCellsSet = new Set();
        for (let y = r.gy; y < r.gy + r.gh; y++) {
          for (let x = r.gx; x < r.gx + r.gw; x++) {
            const idx = y * w + x;
            if (grid.cells[idx] === r.sectorId) roomCellsSet.add(idx);
          }
        }
        const first = roomCellsSet.values().next().value;
        const seen = new Set([first]);
        const q = [first];
        while (q.length) {
          const cur = q.pop();
          const cx = cellZX(cur);
          const cy = cellZY(cur);
          for (const [dx, dy] of DIRS) {
            const ni = (cy + dy) * w + (cx + dx);
            if (roomCellsSet.has(ni) && !seen.has(ni)) {
              seen.add(ni);
              q.push(ni);
            }
          }
        }
        if (seen.size !== roomCellsSet.size) err(`pillar room ${r.id}: remaining room cells not connected`);
        // Pillar boundary: one-sided room walls for every room-cell edge.
        for (const idx of pcells.map((c) => c[1] * w + c[0])) {
          const x = cellZX(idx);
          const y = cellZY(idx);
          for (const [dx, dy] of DIRS) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const ni = ny * w + nx;
            if (grid.cells[ni] !== r.sectorId) continue;
            const cs = model.cellSize;
            const boundary = linedefs.some((ld) => {
              if (ld.back !== -1) return false;
              if (sidedefs[ld.front].sector !== r.sectorId) return false;
              const a = vertices[ld.v1];
              const b = vertices[ld.v2];
              if (dy === 0) {
                // Vertical edge at x = max(x,nx) boundary, y..y+1.
                const X = bounds.minX + Math.max(x, nx) * cs;
                const y0 = bounds.minY + y * cs;
                const y1 = y0 + cs;
                return (
                  a.x === b.x &&
                  a.x === X &&
                  Math.min(a.y, b.y) <= y0 &&
                  Math.max(a.y, b.y) >= y1
                );
              }
              // Horizontal edge at y = max(y,ny) boundary, x..x+1.
              const Y = bounds.minY + Math.max(y, ny) * cs;
              const x0 = bounds.minX + x * cs;
              const x1 = x0 + cs;
              return (
                a.y === b.y &&
                a.y === Y &&
                Math.min(a.x, b.x) <= x0 &&
                Math.max(a.x, b.x) >= x1
              );
            });
            if (!boundary) err(`pillar room ${r.id}: missing one-sided wall at pillar edge ${x},${y}`);
          }
        }
      }
      // Pillars clear of pool cells (room must not be a pool room).
      if (poolId !== undefined) err(`pillar room ${r.id} contains a pool`);
    }
    if (lm === 'courtyard') {
      courtyardCount++;
      if (r.id === undefined) err('courtyard');
      if (sec.ceilingFlat !== SKY_FLAT) err(`courtyard room ${r.id}: ceilingFlat ${sec.ceilingFlat} != ${SKY_FLAT}`);
      if (sec.ceiling < 160) err(`courtyard room ${r.id}: ceiling ${sec.ceiling} < 160`);
    }

    // Curated look matching (courtyard overrides its ceiling flat with sky).
    const walls = wallTexBySector.get(r.sectorId) || new Set();
    if (walls.size > 1) {
      err(`room ${r.id} has mixed one-sided wall textures: ${[...walls].join(',')}`);
      continue;
    }
    let look;
    if (walls.size === 1) {
      const [wall] = walls;
      look = themeDef.rooms.find((l) => {
        if (l.wall !== wall || l.floor !== sec.floorFlat) return false;
        if (lm === 'courtyard') return true;
        return l.ceiling === sec.ceilingFlat;
      });
    } else {
      const cands = themeDef.rooms.filter((l) => l.floor === sec.floorFlat);
      if (cands.length === 1) look = cands[0];
    }
    if (!look) {
      err(`room ${r.id} does not match a curated look`);
      continue;
    }
    if (lm !== 'courtyard' && sec.ceilingFlat !== look.ceiling) {
      err(`room ${r.id} ceilingFlat ${sec.ceilingFlat} != look ${look.ceiling}`);
    }
    if (sec.light < look.light[0] || sec.light > look.light[1]) {
      err(`room ${r.id} light ${sec.light} outside look range ${look.light.join('..')}`);
    }
    if (sec.ceiling < look.ceil[0] || sec.ceiling > look.ceil[1]) {
      err(`room ${r.id} ceiling ${sec.ceiling} outside look band ${look.ceil.join('..')}`);
    }
    roomTrimBySector.set(r.sectorId, look.trim);
    if (look.pool) {
      if (poolId === undefined) err(`pool-look room ${r.id} (${look.id}) has no pool`);
      else {
        const ps = sectors[poolId];
        if (ps.floorFlat !== look.pool.flat) err(`pool ${poolId}: floorFlat != look pool flat`);
        if (ps.special !== look.pool.special) err(`pool ${poolId}: special != look pool special`);
      }
    } else if (poolId !== undefined) {
      err(`safe-look room ${r.id} (${look.id}) has a pool`);
    }
  }
  // Landmark counts
  if (landmarkCount < 3) err(`only ${landmarkCount} landmark rooms (need >= 3)`);
  if (courtyardCount < 1) err('no sky courtyard landmark');
  if (pillarRoomCount < 2) err(`only ${pillarRoomCount} pillar rooms (need >= 2)`);

  // Rule 2: portal border trims (floor or ceiling flat/height change).
  const trimForPortal = (fs, bs) => {
    if (fs.kind === 'corridor' && bs.kind === 'corridor') return themeDef.corridor.trim;
    if (fs.kind === 'corridor') return roomTrimBySector.get(bs.id) ?? themeDef.corridor.trim;
    if (bs.kind === 'corridor') return roomTrimBySector.get(fs.id) ?? themeDef.corridor.trim;
    return roomTrimBySector.get(fs.id < bs.id ? fs.id : bs.id) ?? themeDef.corridor.trim;
  };
  for (const ld of linedefs) {
    if (ld.kind !== 'portal') continue;
    const fsd = sidedefs[ld.front];
    const bsd = sidedefs[ld.back];
    const fs = sectors[fsd.sector];
    const bs = sectors[bsd.sector];
    const trim = trimForPortal(fs, bs);
    const floorDiff = fs.floor !== bs.floor || fs.floorFlat !== bs.floorFlat;
    const ceilDiff = fs.ceiling !== bs.ceiling || fs.ceilingFlat !== bs.ceilingFlat;
    const expUpper = ceilDiff ? trim : '-';
    const expLower = floorDiff ? trim : '-';
    if (fsd.upper !== expUpper || bsd.upper !== expUpper) {
      err(`portal ${ld.v1}->${ld.v2}: upper ${fsd.upper}/${bsd.upper} expected ${expUpper}`);
    }
    if (fsd.lower !== expLower || bsd.lower !== expLower) {
      err(`portal ${ld.v1}->${ld.v2}: lower ${fsd.lower}/${bsd.lower} expected ${expLower}`);
    }
    if (fsd.middle !== '-' || bsd.middle !== '-') err(`portal ${ld.v1}->${ld.v2}: middle must be '-'`);
  }

  // Rule 6: secret chambers.
  const secretSectors = sectors.filter((s) => s.kind === 'secret');
  const wantSecrets = sizeDef.secretCount || 0;
  if (secretSectors.length !== wantSecrets) {
    err(`secret chamber count ${secretSectors.length} != ${wantSecrets} for size ${model.params?.size}`);
  }
  for (const s of secretSectors) {
    if (s.special !== SECRET_SPECIAL) err(`secret sector ${s.id} special != 9`);
    if (s.floor !== 0 || s.ceiling !== 112) err(`secret sector ${s.id} heights != 0/112`);
    if (s.floorFlat !== themeDef.corridor.floor) err(`secret sector ${s.id} floorFlat != corridor floor`);
    if (s.ceilingFlat !== themeDef.corridor.ceiling) err(`secret sector ${s.id} ceilingFlat != corridor ceiling`);
    if (corridorLight !== null && s.light !== corridorLight) err(`secret sector ${s.id} light != corridor light`);
    const scells = [];
    for (let i = 0; i < grid.cells.length; i++) if (grid.cells[i] === s.id) scells.push(i);
    if (scells.length === 0) continue;
    const xs = scells.map(cellZX);
    const ys = scells.map(cellZY);
    const bw = Math.max(...xs) - Math.min(...xs) + 1;
    const bh = Math.max(...ys) - Math.min(...ys) + 1;
    if (scells.length !== bw * bh) err(`secret sector ${s.id} not a full rectangle`);
    if (!((bw === 2 && bh >= 1 && bh <= 2) || (bh === 2 && bw >= 1 && bw <= 2))) {
      err(`secret sector ${s.id} shape ${bw}x${bh} not 2 wide x 1-2 deep`);
    }
    // Secret chamber only connects through its secret door.
    for (const ld of linedefs) {
      if (ld.back === -1) continue;
      const fs = sidedefs[ld.front].sector;
      const bs = sidedefs[ld.back].sector;
      if (fs === s.id || bs === s.id) {
        if (ld.kind !== 'secret-door') err(`secret sector ${s.id} has non-secret-door opening (${ld.kind})`);
        const other = fs === s.id ? bs : fs;
        if (sectors[other].kind !== 'door') err(`secret sector ${s.id} opens to ${sectors[other].kind}`);
      }
    }
    // Chamber cells must not touch any foreign open sector except its door.
    for (const c of scells) {
      const cx = cellZX(c);
      const cy = cellZY(c);
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const cid = grid.cells[ny * w + nx];
        if (cid === s.id || cid === -1) continue;
        if (sectors[cid] && sectors[cid].kind === 'door') continue;
        err(`secret sector ${s.id} cell adjacent to foreign sector ${cid} (${sectors[cid]?.kind})`);
      }
    }
  }

  // --- progression keys
  if (!progression) err('progression missing');
  else {
    if (progression.keys.length > 0 && !model.params.keys) err('keys present while keys=false');
    if (model.params.keys && progression.keys.length === 0) err('keys=true but no keys');
    if (progression.keys.length > 3) err('more than 3 keys');
  }

  // --- start/exit safety, pool-free, landmark safety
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
      if (!sec || isDamagingFlat(sec.floorFlat) || sec.special !== 0) {
        err(`${label} room ${room.id} is not safe`);
      }
      for (let y = room.gy; y < room.gy + room.gh; y++) {
        for (let x = room.gx; x < room.gx + room.gw; x++) {
          const cid = grid.cells[y * w + x];
          // Pillar voids (-1) are allowed (never pools, never other rooms).
          if (cid !== room.sectorId && cid !== -1) {
            err(`${label} room ${room.id} contains non-room cell (sector ${cid})`);
          }
        }
      }
    }
  }

  // --- things: cells, upgrade pickups in pool/secret, suits on pool rings.
  const isUpgradePickup = (t) => UPGRADE_KINDS.has(t.kind) && t.type !== 2024;
  const poolRewardCount = new Map();
  const secretRewardCount = new Map();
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
    const ci = cellOf(t.x, t.y);
    if (ci < 0) {
      err(`thing ${t.label} outside grid`);
      continue;
    }
    if (pillarCells.has(ci)) {
      err(`thing ${t.label} placed on a pillar cell`);
      continue;
    }
    const secId = grid.cells[ci];
    if (secId < 0) {
      err(`thing ${t.label} on void cell`);
      continue;
    }
    const kind = sectors[secId].kind;
    if (kind === 'pool') {
      if (!isUpgradePickup(t)) err(`thing ${t.label} (${t.kind}/${t.type}) on pool cell is not an upgrade pickup`);
      else poolRewardCount.set(secId, (poolRewardCount.get(secId) || 0) + 1);
    } else if (kind === 'secret') {
      if (!isUpgradePickup(t)) err(`thing ${t.label} (${t.kind}/${t.type}) in secret is not an upgrade pickup`);
      else secretRewardCount.set(secId, (secretRewardCount.get(secId) || 0) + 1);
    } else if (kind !== 'room' && kind !== 'exit') {
      err(`thing ${t.label} not on room floor (${kind})`);
    }
    if (t.type === 2024) {
      const r = roomById.get(roomCellOwner.get(ci));
      if (!r || !roomPool.has(r.id)) err('radiation suit outside a pool room');
      else if (secId !== r.sectorId) err('radiation suit not on pool room safe ring');
    }
  }
  for (const s of sectors.filter((x) => x.kind === 'pool')) {
    if ((poolRewardCount.get(s.id) || 0) < 1) err(`pool sector ${s.id} has no reward pickup`);
  }
  for (const s of secretSectors) {
    if ((secretRewardCount.get(s.id) || 0) !== 1) {
      err(`secret sector ${s.id} has ${secretRewardCount.get(s.id) || 0} reward pickups (expected 1)`);
    }
  }
  for (const [roomId] of roomPool) {
    const r = roomById.get(roomId);
    if (!r) continue;
    const x0 = bounds.minX + r.gx * model.cellSize;
    const x1 = x0 + r.gw * model.cellSize;
    const y0 = bounds.minY + r.gy * model.cellSize;
    const y1 = y0 + r.gh * model.cellSize;
    const suits = things.filter((t) => {
      if (t.type !== 2024 || t.x < x0 || t.x >= x1 || t.y < y0 || t.y >= y1) return false;
      const ci = cellOf(t.x, t.y);
      return ci >= 0 && grid.cells[ci] === r.sectorId;
    });
    if (suits.length !== 1) err(`pool room ${r.id} has ${suits.length} radiation suits on its safe ring`);
  }

  // --- Rule 5: every open cell is reachable from start (doors open / full keys).
  if (rooms.length === 0) err('no rooms');
  if (progression && progression.start) {
    const startIdx = cellOf(progression.start.x, progression.start.y);
    if (startIdx < 0 || grid.cells[startIdx] < 0) err('player start on void cell');
    else {
      const vis = new Uint8Array(grid.cells.length);
      const q = [startIdx];
      vis[startIdx] = 1;
      for (let head = 0; head < q.length; head++) {
        const cur = q[head];
        const cx = cellZX(cur);
        const cy = cellZY(cur);
        for (const [dx, dy] of DIRS) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (vis[ni] || grid.cells[ni] < 0) continue;
          vis[ni] = 1;
          q.push(ni);
        }
      }
      let open = 0;
      for (let i = 0; i < grid.cells.length; i++) {
        if (grid.cells[i] < 0) continue;
        open++;
        if (!vis[i]) err(`open cell ${cellZX(i)},${cellZY(i)} unreachable from start`);
      }
      if (q.length !== open) err(`reachability ${q.length}/${open}`);
    }
  }

  // --- Rule 7: main room graph from corridors: connected, deg>=2, loops.
  {
    const corridorRooms = new Map();
    for (const ld of linedefs) {
      if (ld.back === -1 || ld.kind !== 'portal') continue;
      const fs = sectors[sidedefs[ld.front].sector];
      const bs = sectors[sidedefs[ld.back].sector];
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
      const rid = rooms.find((r) => r.sectorId === roomSec.id)?.id;
      if (rid === undefined) continue;
      if (!corridorRooms.has(corr.id)) corridorRooms.set(corr.id, new Set());
      corridorRooms.get(corr.id).add(rid);
    }
    const edgeSet = new Set();
    const deg = new Array(rooms.length).fill(0);
    const adj = Array.from({ length: rooms.length }, () => new Set());
    const addEdge = (a, b) => {
      if (a === b) return;
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      if (edgeSet.has(k)) return;
      edgeSet.add(k);
      deg[a]++;
      deg[b]++;
      adj[a].add(b);
      adj[b].add(a);
    };
    for (const roomSet of corridorRooms.values()) {
      const arr = Array.from(roomSet);
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) addEdge(arr[i], arr[j]);
      }
    }
    if (rooms.length > 0) {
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
      if (vis.size !== rooms.length) err(`main room graph disconnected (${vis.size}/${rooms.length})`);
      for (let i = 0; i < rooms.length; i++) {
        if (deg[i] < 2) err(`room ${i} is a dead end (degree ${deg[i]})`);
      }
      const cycles = edgeSet.size - rooms.length + 1;
      const need = Math.max(1, Math.floor(rooms.length / 3));
      if (cycles < need) err(`main room graph cycles ${cycles} < ${need}`);
    }
  }

  // --- Rule 4: size spread / cramped + open rooms.
  if (rooms.length >= 2) {
    const areas = rooms.map((r) => r.gw * r.gh);
    const minA = Math.min(...areas);
    const maxA = Math.max(...areas);
    const needRatio = model.params?.size === 'small' ? 1.6 : 2.0;
    if (maxA < minA * needRatio) {
      err(`room area spread ${maxA}/${minA} < ${needRatio} (need largest >= ${needRatio}x smallest)`);
    }
    const crampedMax = model.params?.size === 'small' ? 3 : 4;
    const openMin = model.params?.size === 'small' ? 5 : 6;
    if (!rooms.some((r) => Math.min(r.gw, r.gh) <= crampedMax)) err('no cramped room');
    if (!rooms.some((r) => Math.max(r.gw, r.gh) >= openMin)) err('no open room');
  }

  return errors;
}
