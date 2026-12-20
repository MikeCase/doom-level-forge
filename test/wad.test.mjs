import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateLevel,
  compileWad,
  THEMES,
  MONSTER_LEVELS,
} from '../src/generator.js';
import { parseWad, serializeLevel, validateCompiledWad } from '../src/wad.js';

function lumpBytes(bytes, name) {
  const wad = parseWad(bytes);
  const lump = wad.lumps.find((l) => l.name === name);
  if (!lump) throw new Error(`missing lump ${name}`);
  return bytes.subarray(lump.offset, lump.offset + lump.size);
}

function readName(buf, offset) {
  let s = '';
  for (let k = 0; k < 8; k++) {
    const c = buf[offset + k];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

test('temporary geometry PWAD: header, lump order and sizes', () => {
  const m = generateLevel({ seed: 1234, theme: 'tech', size: 'medium', keys: true });
  const tmp = serializeLevel(m);
  const wad = parseWad(tmp);
  assert.equal(wad.kind, 'PWAD');
  assert.deepEqual(
    wad.lumps.map((l) => l.name),
    [m.mapName, 'THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SECTORS']
  );
  assert.equal(wad.lumps[0].size, 0);
  assert.equal(lumpBytes(tmp, 'THINGS').length, m.things.length * 10);
  assert.equal(lumpBytes(tmp, 'LINEDEFS').length, m.linedefs.length * 14);
  assert.equal(lumpBytes(tmp, 'SIDEDEFS').length, m.sidedefs.length * 30);
  assert.equal(lumpBytes(tmp, 'VERTEXES').length, m.vertices.length * 4);
  assert.equal(lumpBytes(tmp, 'SECTORS').length, m.sectors.length * 26);
  for (const l of wad.lumps) {
    assert.ok(l.offset >= 12 && l.offset + l.size <= tmp.length);
  }
});

test('binary round-trip of every lump matches the model', () => {
  const m = generateLevel({ seed: 777, theme: 'hell', size: 'small', monsters: 'high', keys: true });
  const tmp = serializeLevel(m);

  const things = lumpBytes(tmp, 'THINGS');
  {
    const v = new DataView(things.buffer, things.byteOffset, things.byteLength);
    m.things.forEach((t, i) => {
      const o = i * 10;
      assert.equal(v.getInt16(o, true), t.x);
      assert.equal(v.getInt16(o + 2, true), t.y);
      assert.equal(v.getInt16(o + 4, true), t.angle);
      assert.equal(v.getInt16(o + 6, true), t.type);
      assert.equal(v.getInt16(o + 8, true), t.flags);
    });
  }

  const linedefs = lumpBytes(tmp, 'LINEDEFS');
  {
    const v = new DataView(linedefs.buffer, linedefs.byteOffset, linedefs.byteLength);
    m.linedefs.forEach((ld, i) => {
      const o = i * 14;
      assert.equal(v.getUint16(o, true), ld.v1);
      assert.equal(v.getUint16(o + 2, true), ld.v2);
      assert.equal(v.getUint16(o + 4, true), ld.flags);
      assert.equal(v.getUint16(o + 6, true), ld.special);
      assert.equal(v.getUint16(o + 8, true), ld.tag);
      assert.equal(v.getUint16(o + 10, true), ld.front);
      assert.equal(v.getUint16(o + 12, true), ld.back === -1 ? 0xffff : ld.back);
    });
  }

  const sidedefs = lumpBytes(tmp, 'SIDEDEFS');
  {
    const v = new DataView(sidedefs.buffer, sidedefs.byteOffset, sidedefs.byteLength);
    m.sidedefs.forEach((sd, i) => {
      const o = i * 30;
      assert.equal(v.getInt16(o, true), sd.xoff);
      assert.equal(v.getInt16(o + 2, true), sd.yoff);
      assert.equal(readName(sidedefs, o + 4), sd.upper);
      assert.equal(readName(sidedefs, o + 12), sd.lower);
      assert.equal(readName(sidedefs, o + 20), sd.middle);
      assert.equal(v.getUint16(o + 28, true), sd.sector);
    });
  }

  const verts = lumpBytes(tmp, 'VERTEXES');
  {
    const v = new DataView(verts.buffer, verts.byteOffset, verts.byteLength);
    m.vertices.forEach((pt, i) => {
      assert.equal(v.getInt16(i * 4, true), pt.x);
      assert.equal(v.getInt16(i * 4 + 2, true), pt.y);
    });
  }

  const sectors = lumpBytes(tmp, 'SECTORS');
  {
    const v = new DataView(sectors.buffer, sectors.byteOffset, sectors.byteLength);
    m.sectors.forEach((s, i) => {
      const o = i * 26;
      assert.equal(v.getInt16(o, true), s.floor);
      assert.equal(v.getInt16(o + 2, true), s.ceiling);
      assert.equal(readName(sectors, o + 4), s.floorFlat);
      assert.equal(readName(sectors, o + 12), s.ceilingFlat);
      assert.equal(v.getInt16(o + 20, true), s.light);
      assert.equal(v.getInt16(o + 22, true), s.special);
      assert.equal(v.getInt16(o + 24, true), s.tag);
    });
  }
});

test('compileWad: 10 canonical lumps from ZDBSP, sane counts, no GL lumps', async () => {
  const params = { seed: 4321, theme: 'tech', size: 'medium', monsters: 'high', keys: true };
  const res = await compileWad(params);
  assert.equal(res.filename, `doom2-${res.level.mapName.toLowerCase()}-4321.wad`);
  assert.match(res.filename, /^doom2-map(0[1-9]|[12][0-9]|3[0-2])-4321\.wad$/);
  assert.ok(res.wad instanceof Uint8Array);
  assert.ok(Array.isArray(res.warnings));
  assert.equal(res.warnings.length, 0);
  const wad = parseWad(res.wad);
  assert.equal(wad.kind, 'PWAD');
  assert.equal(wad.lumps[0].name, res.level.mapName);
  const names = wad.lumps.slice(1).map((l) => l.name);
  assert.deepEqual(names, [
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
  ]);
  assert.ok(!wad.lumps.some((l) => /^GL_|^ZNODES/.test(l.name)), 'GL lumps present');
  const check = validateCompiledWad(res.wad, res.level);
  assert.deepEqual(check.errors, []);
  assert.ok(check.ok);
  assert.equal(check.counts.THINGS, res.level.things.length);
  assert.equal(check.counts.LINEDEFS, res.level.linedefs.length);
  assert.equal(check.counts.SIDEDEFS, res.level.sidedefs.length);
  assert.equal(check.counts.SECTORS, res.level.sectors.length);
  assert.ok(check.counts.VERTEXES >= res.level.vertices.length);
  assert.ok(check.counts.SEGS > 0);
  assert.ok(check.counts.SSECTORS > 0);
  assert.ok(check.counts.NODES > 0);
  assert.ok(check.counts.REJECT > 0);
  assert.ok(check.counts.BLOCKMAP > 0);
  // level equals generateLevel(normalizeParams(params))
  assert.deepEqual(res.level, generateLevel(params));
});

test('compiled geometry lumps match the model bytes', async () => {
  const params = { seed: 8686, theme: 'brick', size: 'small', monsters: 'medium', keys: true };
  const res = await compileWad(params);
  const tmp = serializeLevel(res.level);
  for (const name of ['THINGS', 'LINEDEFS', 'SIDEDEFS', 'SECTORS']) {
    const a = lumpBytes(tmp, name);
    const b = lumpBytes(res.wad, name);
    assert.equal(a.length, b.length, `${name} length`);
    assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0, `${name} bytes changed`);
  }
  // VERTEXES: model vertices are preserved as a prefix (ZDBSP may append)
  const mv = lumpBytes(tmp, 'VERTEXES');
  const cv = lumpBytes(res.wad, 'VERTEXES');
  assert.ok(cv.length >= mv.length);
  assert.equal(Buffer.compare(Buffer.from(mv), Buffer.from(cv.subarray(0, mv.length))), 0);
});

test('compileWad is deterministic (byte-identical) and differs by seed/params', async () => {
  const p = { seed: 20240607, theme: 'marble', size: 'small', monsters: 'low', keys: true };
  const a = await compileWad(p);
  const b = await compileWad(p);
  assert.equal(a.wad.length, b.wad.length);
  assert.equal(Buffer.compare(Buffer.from(a.wad), Buffer.from(b.wad)), 0);
  assert.deepEqual(a.level, b.level);
  const c = await compileWad({ ...p, seed: 20240608 });
  assert.notEqual(Buffer.compare(Buffer.from(a.wad), Buffer.from(c.wad)), 0);
  const d = await compileWad({ ...p, theme: 'toxic' });
  assert.notEqual(Buffer.compare(Buffer.from(a.wad), Buffer.from(d.wad)), 0);
});

test('compileWad works across every theme, size and monster level', async () => {
  let n = 0;
  for (const theme of THEMES.map((t) => t.id)) {
    for (const size of ['small', 'medium']) {
      for (const monsters of MONSTER_LEVELS.map((m) => m.id)) {
        if (size === 'medium' && monsters !== 'off' && monsters !== 'high') continue;
        const res = await compileWad({ seed: 100 + n, theme, size, monsters, keys: n % 2 === 0 });
        const check = validateCompiledWad(res.wad, res.level);
        assert.deepEqual(check.errors, [], `${theme}/${size}/${monsters}`);
        assert.equal(res.warnings.length, 0);
        n++;
      }
    }
  }
  assert.ok(n >= 15);
});

test('large maps compile within the performance budget', async () => {
  const t0 = performance.now();
  const res = await compileWad({ seed: 31337, theme: 'hell', size: 'large', monsters: 'high', keys: true });
  const ms = performance.now() - t0;
  assert.ok(res.wad.length > 10000);
  assert.ok(ms < 2000, `compileWad took ${ms.toFixed(1)}ms`);
});
