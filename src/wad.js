// WAD binary serialization/parsing (vanilla Doom format) + structural checks.
// Pure ESM, no Node built-ins (browser + Node safe).

export const CANONICAL_GEOMETRY_LUMPS = ['THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SECTORS'];
export const CANONICAL_COMPILED_LUMPS = [
  'THINGS',
  'LINEDEFS',
  'SIDEDEFS',
  'VERTEXES',
  'SEGS',
  'SSECTORS',
  'NODES',
  'SECTORS',
  'REJECT',
  'BLOCKMAP',
];

function writeName(view, offset, name) {
  const clean = String(name).slice(0, 8);
  for (let i = 0; i < 8; i++) {
    view.setUint8(offset + i, i < clean.length ? clean.charCodeAt(i) & 0xff : 0);
  }
}

function structSize(view, offset, bytes) {
  for (let i = 0; i < bytes.length; i++) view.setUint8(offset + i, bytes[i]);
}

/** Pack a list of { name, data: Uint8Array } into a PWAD. */
export function packWad(lumps, kind = 'PWAD') {
  let dataSize = 0;
  for (const l of lumps) dataSize += l.data.length;
  const dirOffset = 12 + dataSize;
  const total = dirOffset + lumps.length * 16;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  structSize(view, 0, [kind.charCodeAt(0), kind.charCodeAt(1), kind.charCodeAt(2), kind.charCodeAt(3)]);
  view.setInt32(4, lumps.length, true);
  view.setInt32(8, dirOffset, true);
  let pos = 12;
  const dirEntries = [];
  for (const l of lumps) {
    dirEntries.push({ offset: pos, size: l.data.length, name: l.name });
    out.set(l.data, pos);
    pos += l.data.length;
  }
  let d = dirOffset;
  for (const e of dirEntries) {
    view.setInt32(d, e.offset, true);
    view.setInt32(d + 4, e.size, true);
    writeName(view, d + 8, e.name);
    d += 16;
  }
  return out;
}

/** Parse a WAD directory. Throws on malformed input. */
export function parseWad(bytes) {
  if (!bytes || bytes.length < 12) throw new Error('WAD too small');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (kind !== 'PWAD' && kind !== 'IWAD') throw new Error(`Not a WAD: ${kind}`);
  const numLumps = view.getInt32(4, true);
  const dirOffset = view.getInt32(8, true);
  if (dirOffset < 12 || dirOffset + numLumps * 16 > bytes.length) {
    throw new Error('WAD directory out of range');
  }
  const lumps = [];
  for (let i = 0; i < numLumps; i++) {
    const o = dirOffset + i * 16;
    const offset = view.getInt32(o, true);
    const size = view.getInt32(o + 4, true);
    let name = '';
    for (let k = 0; k < 8; k++) {
      const c = bytes[o + 8 + k];
      if (c === 0) break;
      name += String.fromCharCode(c);
    }
    lumps.push({ name, offset, size });
  }
  return { kind, numLumps, dirOffset, lumps, bytes };
}

export function getLump(bytes, lump) {
  return bytes.subarray(lump.offset, lump.offset + lump.size);
}

function align4(view, offset) {
  return offset;
}

/** Serialize the 5 geometry lumps of a LevelModel as a temporary PWAD (MAP01). */
export function serializeLevel(level) {
  const map = level.mapName || 'MAP01';

  // THINGS (10 bytes)
  const things = new Uint8Array(level.things.length * 10);
  {
    const v = new DataView(things.buffer);
    level.things.forEach((t, i) => {
      const o = i * 10;
      v.setInt16(o, t.x, true);
      v.setInt16(o + 2, t.y, true);
      v.setInt16(o + 4, t.angle, true);
      v.setInt16(o + 6, t.type, true);
      v.setInt16(o + 8, t.flags, true);
    });
  }

  // LINEDEFS (14 bytes)
  const linedefs = new Uint8Array(level.linedefs.length * 14);
  {
    const v = new DataView(linedefs.buffer);
    level.linedefs.forEach((ld, i) => {
      const o = i * 14;
      v.setUint16(o, ld.v1, true);
      v.setUint16(o + 2, ld.v2, true);
      v.setUint16(o + 4, ld.flags, true);
      v.setUint16(o + 6, ld.special, true);
      v.setUint16(o + 8, ld.tag, true);
      v.setUint16(o + 10, ld.front, true);
      v.setUint16(o + 12, ld.back === -1 || ld.back === null || ld.back === undefined ? 0xffff : ld.back, true);
    });
  }

  // SIDEDEFS (30 bytes)
  const sidedefs = new Uint8Array(level.sidedefs.length * 30);
  {
    const v = new DataView(sidedefs.buffer);
    level.sidedefs.forEach((sd, i) => {
      const o = i * 30;
      v.setInt16(o, sd.xoff || 0, true);
      v.setInt16(o + 2, sd.yoff || 0, true);
      writeName(v, o + 4, sd.upper || '-');
      writeName(v, o + 12, sd.lower || '-');
      writeName(v, o + 20, sd.middle || '-');
      v.setUint16(o + 28, sd.sector, true);
    });
  }

  // VERTEXES (4 bytes)
  const vertexes = new Uint8Array(level.vertices.length * 4);
  {
    const v = new DataView(vertexes.buffer);
    level.vertices.forEach((pt, i) => {
      const o = i * 4;
      v.setInt16(o, pt.x, true);
      v.setInt16(o + 2, pt.y, true);
    });
  }

  // SECTORS (26 bytes)
  const sectors = new Uint8Array(level.sectors.length * 26);
  {
    const v = new DataView(sectors.buffer);
    level.sectors.forEach((s, i) => {
      const o = i * 26;
      v.setInt16(o, s.floor, true);
      v.setInt16(o + 2, s.ceiling, true);
      writeName(v, o + 4, s.floorFlat);
      writeName(v, o + 12, s.ceilingFlat);
      v.setInt16(o + 20, s.light, true);
      v.setInt16(o + 22, s.special, true);
      v.setInt16(o + 24, s.tag, true);
    });
  }

  return packWad(
    [
      { name: map, data: new Uint8Array(0) },
      { name: 'THINGS', data: things },
      { name: 'LINEDEFS', data: linedefs },
      { name: 'SIDEDEFS', data: sidedefs },
      { name: 'VERTEXES', data: vertexes },
      { name: 'SECTORS', data: sectors },
    ],
    'PWAD'
  );
}

/**
 * Validate the 10 canonical lumps in ZDBSP output (must be in order, no GL
 * lumps, sane non-empty counts). Returns { ok, errors, lumps, counts }.
 */
export function validateCompiledWad(bytes, level) {
  const errors = [];
  let wad;
  try {
    wad = parseWad(bytes);
  } catch (e) {
    return { ok: false, errors: [`parse failed: ${e.message}`], lumps: [], counts: null };
  }
  if (wad.kind !== 'PWAD') errors.push(`kind is ${wad.kind}, expected PWAD`);
  // Map marker (e.g. MAP01, E2M4) must be present and match the model.
  const expectedMarker = level && level.mapName ? level.mapName : null;
  let start = 0;
  const first = wad.lumps.length ? wad.lumps[0].name : '';
  if (expectedMarker) {
    if (first !== expectedMarker) {
      errors.push(`map marker is ${first || '(none)'}, expected ${expectedMarker}`);
    } else {
      start = 1;
    }
  } else if (/^(MAP\d\d|E\dM\d)$/.test(first)) {
    start = 1;
  }
  const names = wad.lumps.slice(start).map((l) => l.name);
  for (const l of wad.lumps) {
    if (/^(MAP\d\d|E\dM\d)$/.test(l.name) && l.name !== expectedMarker) {
      errors.push(`unexpected extra map marker ${l.name}`);
    }
  }
  if (names.length !== CANONICAL_COMPILED_LUMPS.length) {
    errors.push(`expected ${CANONICAL_COMPILED_LUMPS.length} lumps, got ${names.length}: ${names.join(',')}`);
  }
  for (let i = 0; i < CANONICAL_COMPILED_LUMPS.length; i++) {
    if (names[i] !== CANONICAL_COMPILED_LUMPS[i]) {
      errors.push(`lump ${i}: expected ${CANONICAL_COMPILED_LUMPS[i]}, got ${names[i]}`);
    }
  }
  for (const n of names) {
    if (/^GL_/.test(n) || n === 'ZNODES' || n === 'LINEDEFS_GL') errors.push(`unexpected GL lump ${n}`);
  }
  const byName = {};
  for (const l of wad.lumps) if (byName[l.name] === undefined) byName[l.name] = l;
  const counts = {};
  const sizes = {
    THINGS: 10,
    LINEDEFS: 14,
    SIDEDEFS: 30,
    VERTEXES: 4,
    SEGS: 12,
    SSECTORS: 4,
    NODES: 28,
    SECTORS: 26,
    BLOCKMAP: null,
    REJECT: null,
  };
  for (const name of CANONICAL_COMPILED_LUMPS) {
    const l = byName[name];
    if (!l) continue;
    counts[name] = sizes[name] ? l.size / sizes[name] : l.size;
    if (sizes[name] && l.size % sizes[name] !== 0) {
      errors.push(`${name} size ${l.size} not divisible by ${sizes[name]}`);
    }
    if (l.size === 0) errors.push(`${name} is empty`);
  }
  if (level) {
    const exp = {
      THINGS: level.things.length,
      LINEDEFS: level.linedefs.length,
      SIDEDEFS: level.sidedefs.length,
      SECTORS: level.sectors.length,
    };
    for (const [name, want] of Object.entries(exp)) {
      if (counts[name] !== want) errors.push(`${name} count ${counts[name]} != model ${want}`);
    }
    // ZDBSP may append split vertices for BSP segs, so VERTEXES >= model.
    if (counts.VERTEXES !== undefined && counts.VERTEXES < level.vertices.length) {
      errors.push(`VERTEXES count ${counts.VERTEXES} < model ${level.vertices.length}`);
    }
  }
  if (counts.SEGS !== undefined && counts.SEGS <= 0) errors.push('no segs');
  if (counts.SSECTORS !== undefined && counts.SSECTORS <= 0) errors.push('no subsectors');
  if (counts.NODES !== undefined && counts.NODES <= 0) errors.push('no nodes');
  if (counts.REJECT !== undefined && counts.REJECT <= 0) errors.push('empty REJECT');
  if (counts.BLOCKMAP !== undefined && counts.BLOCKMAP <= 0) errors.push('empty BLOCKMAP');
  return { ok: errors.length === 0, errors, lumps: names, counts, wad };
}

export { align4 };
