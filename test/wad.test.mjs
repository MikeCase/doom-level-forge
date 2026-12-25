import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateLevel,
  compileWad,
  THEMES,
  MONSTER_LEVELS,
} from '../src/generator.js';
import {
  parseWad,
  serializeLevel,
  validateCompiledWad,
  packWad,
  buildGameConf,
  GAMECONF_GAMES,
} from '../src/wad.js';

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

test('compileWad: GAMECONF + map marker + 10 canonical lumps from ZDBSP, sane counts, no GL lumps', async () => {
  const params = { seed: 4321, theme: 'tech', size: 'medium', monsters: 'high', keys: true };
  const res = await compileWad(params);
  assert.equal(res.filename, `doom2-${res.level.mapName.toLowerCase()}-4321.wad`);
  assert.match(res.filename, /^doom2-map(0[1-9]|[12][0-9]|3[0-2])-4321\.wad$/);
  assert.ok(res.wad instanceof Uint8Array);
  assert.ok(Array.isArray(res.warnings));
  assert.equal(res.warnings.length, 0);
  const wad = parseWad(res.wad);
  assert.equal(wad.kind, 'PWAD');
  assert.equal(wad.lumps.length, 12);
  assert.equal(wad.lumps[0].name, 'GAMECONF');
  assert.equal(wad.lumps[1].name, res.level.mapName);
  const names = wad.lumps.slice(2).map((l) => l.name);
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

function rawNameField(bytes, lumpIndex) {
  const wad = parseWad(bytes);
  const o = wad.dirOffset + lumpIndex * 16 + 8;
  return Array.from(bytes.subarray(o, o + 8));
}

function wadLumps(bytes) {
  const wad = parseWad(bytes);
  return wad.lumps.map((l) => ({ name: l.name, data: bytes.subarray(l.offset, l.offset + l.size) }));
}

test('GAMECONF: entry 0 schema/iWAD/mode per game, UTF-8 JSON, exact name bytes', async () => {
  const cases = [
    { game: 'doom2', slot: 'MAP08', seed: 42, iwad: 'doom2.wad', mode: 'commercial', title: 'Level Forge - Doom II MAP08 (seed 42)' },
    { game: 'doom1', slot: 'E4M2', seed: 42, iwad: 'doom.wad', mode: 'retail', title: 'Level Forge - Doom E4M2 (seed 42)' },
    { game: 'doom1', slot: 'E1M1', seed: 9, iwad: 'doom.wad', mode: 'retail', title: 'Level Forge - Doom E1M1 (seed 9)' },
  ];
  for (const c of cases) {
    const params = { seed: c.seed, game: c.game, slot: c.slot, theme: 'tech', size: 'small', monsters: 'low', keys: true };
    const res = await compileWad(params);
    const wad = parseWad(res.wad);
    assert.equal(wad.kind, 'PWAD');
    assert.equal(wad.lumps.length, 12, `${c.game}/${c.slot}: 12 directory entries`);
    assert.equal(wad.lumps[0].name, 'GAMECONF', `${c.game}/${c.slot}: GAMECONF first`);
    assert.equal(wad.lumps[1].name, c.slot, `${c.game}/${c.slot}: map marker second`);
    // Raw directory name field for GAMECONF is exactly "GAMECONF" (8 bytes, no padding).
    assert.deepEqual(
      rawNameField(res.wad, 0),
      Array.from(new TextEncoder().encode('GAMECONF')),
      `${c.game}/${c.slot}: GAMECONF name field`
    );
    // Map marker name is NUL-padded to 8 bytes.
    const markerBytes = rawNameField(res.wad, 1);
    const markerExpected = [...c.slot].map((ch) => ch.charCodeAt(0));
    while (markerExpected.length < 8) markerExpected.push(0);
    assert.deepEqual(markerBytes, markerExpected, `${c.game}/${c.slot}: marker name padding`);

    const gcBytes = lumpBytes(res.wad, 'GAMECONF');
    assert.ok(gcBytes.length > 0);
    assert.equal(gcBytes[0], 0x7b, 'GAMECONF starts with "{"');
    assert.ok(!(gcBytes[0] === 0xef && gcBytes[1] === 0xbb && gcBytes[2] === 0xbf), 'no UTF-8 BOM');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(gcBytes);
    assert.equal(text, buildGameConf(c.game, c.slot, c.seed));
    assert.deepEqual(JSON.parse(text), JSON.parse(buildGameConf(c.game, c.slot, c.seed)));
    const conf = JSON.parse(text);
    assert.equal(conf.type, 'gameconf');
    assert.equal(conf.version, '1.0.0');
    assert.deepEqual(conf.metadata, {});
    assert.ok(conf.metadata && typeof conf.metadata === 'object' && !Array.isArray(conf.metadata));
    assert.equal(conf.data.title, c.title);
    assert.equal(conf.data.author, 'Level Forge');
    assert.equal(typeof conf.data.description, 'string');
    assert.ok(conf.data.description.length > 0);
    assert.equal(conf.data.version, '1.0');
    assert.equal(conf.data.iwad, c.iwad);
    assert.equal(conf.data.mode, c.mode);
    assert.equal(conf.data.executable, 'limitremoving');
    assert.equal(conf.data.pwadfiles, null);
    assert.equal(conf.data.dehfiles, null);
    assert.equal(conf.data.options, null);
    assert.deepEqual(conf, JSON.parse(buildGameConf(c.game, c.slot, c.seed)));
    // Lumps after marker are still the 10 canonical map lumps.
    assert.deepEqual(wad.lumps.slice(2).map((l) => l.name), [
      'THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SEGS', 'SSECTORS', 'NODES', 'SECTORS', 'REJECT', 'BLOCKMAP',
    ]);
    const check = validateCompiledWad(res.wad, res.level);
    assert.deepEqual(check.errors, [], `${c.game}/${c.slot}: ${check.errors.join('; ')}`);
    assert.ok(check.gameConf);
    assert.equal(check.gameConf.data.iwad, c.iwad);
    assert.equal(check.gameConf.data.mode, c.mode);
    // Deterministic from params (byte-identical, GAMECONF included).
    const again = await compileWad(params);
    assert.equal(Buffer.compare(Buffer.from(res.wad), Buffer.from(again.wad)), 0, `${c.game}/${c.slot}: deterministic`);
  }
  // Table sanity.
  assert.equal(GAMECONF_GAMES.doom2.iwad, 'doom2.wad');
  assert.equal(GAMECONF_GAMES.doom2.mode, 'commercial');
  assert.equal(GAMECONF_GAMES.doom1.iwad, 'doom.wad');
  assert.equal(GAMECONF_GAMES.doom1.mode, 'retail');
});

test('validateCompiledWad rejects missing/wrong/duplicate/misplaced/broken GAMECONF', async () => {
  const base = await compileWad({ seed: 4321, game: 'doom2', slot: 'MAP08', theme: 'tech', size: 'small', monsters: 'low', keys: true });
  const level = base.level;
  const baseLumps = wadLumps(base.wad);
  const gcIndex = baseLumps.findIndex((l) => l.name === 'GAMECONF');
  assert.equal(gcIndex, 0);
  const gcText = new TextDecoder().decode(baseLumps[0].data);
  const gcObj = JSON.parse(gcText);
  const enc = new TextEncoder();
  const rebuild = (lumps) => packWad(lumps);
  const replaceGc = (text) => rebuild(baseLumps.map((l, i) => (i === 0 ? { name: 'GAMECONF', data: enc.encode(text) } : l)));
  const expectReject = (bytes, pattern, label) => {
    const check = validateCompiledWad(bytes, level);
    assert.equal(check.ok, false, `${label}: should be rejected`);
    assert.ok(
      check.errors.some((e) => pattern.test(e)),
      `${label}: expected error matching ${pattern}, got: ${check.errors.join(' | ')}`
    );
  };

  // Baseline control is accepted.
  assert.deepEqual(validateCompiledWad(base.wad, level).errors, []);

  // Missing GAMECONF.
  expectReject(rebuild(baseLumps.slice(1)), /missing GAMECONF/i, 'missing');

  // Misplaced: marker first, GAMECONF second.
  expectReject(rebuild([baseLumps[1], baseLumps[0], ...baseLumps.slice(2)]), /GAMECONF is at entry 1, expected entry 0/i, 'misplaced');

  // Duplicate GAMECONF (both at entry 0 and later).
  expectReject(rebuild([baseLumps[0], ...baseLumps]), /duplicate GAMECONF/i, 'duplicate at start');
  expectReject(rebuild([...baseLumps, { name: 'GAMECONF', data: baseLumps[0].data }]), /duplicate GAMECONF/i, 'duplicate at end');

  // Empty / invalid JSON / non-object JSON / BOM.
  expectReject(replaceGc(''), /GAMECONF.*empty/i, 'empty');
  expectReject(replaceGc('{"type":'), /not valid JSON/i, 'invalid json');
  expectReject(replaceGc('[]'), /root is not a JSON object/i, 'array root');
  expectReject(
    rebuild(baseLumps.map((l, i) => (i === 0 ? { name: 'GAMECONF', data: new Uint8Array([0xef, 0xbb, 0xbf, ...baseLumps[0].data]) } : l))),
    /BOM/i,
    'BOM'
  );
  // Invalid UTF-8.
  expectReject(
    rebuild(baseLumps.map((l, i) => (i === 0 ? { name: 'GAMECONF', data: new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]) } : l))),
    /valid UTF-8/i,
    'invalid utf-8'
  );

  // Wrong iwad for the game (doom1 config in a doom2 WAD).
  const wrongIwad = { ...gcObj, data: { ...gcObj.data, iwad: 'doom.wad' } };
  expectReject(replaceGc(JSON.stringify(wrongIwad)), /iwad.*doom2\.wad/i, 'wrong iwad');
  // Wrong mode for the game.
  const wrongMode = { ...gcObj, data: { ...gcObj.data, mode: 'retail' } };
  expectReject(replaceGc(JSON.stringify(wrongMode)), /mode.*commercial/i, 'wrong mode');
  // Wrong executable.
  const wrongExe = { ...gcObj, data: { ...gcObj.data, executable: 'vanilla' } };
  expectReject(replaceGc(JSON.stringify(wrongExe)), /executable.*limitremoving/i, 'wrong executable');
  // Wrong type/version/metadata shape.
  expectReject(replaceGc(JSON.stringify({ ...gcObj, type: 'other' })), /type.*gameconf/i, 'wrong type');
  expectReject(replaceGc(JSON.stringify({ ...gcObj, version: '2.0.0' })), /version.*1\.0\.0/i, 'wrong version');
  expectReject(replaceGc(JSON.stringify({ ...gcObj, metadata: [] })), /metadata.*not an object/i, 'metadata array');
  expectReject(replaceGc(JSON.stringify({ ...gcObj, metadata: { x: 1 } })), /metadata.*\{\}/i, 'metadata non-empty');
  expectReject(replaceGc(JSON.stringify({ ...gcObj, metadata: null })), /metadata.*not an object/i, 'metadata null');
  // Non-null options/pwadfiles/dehfiles.
  expectReject(replaceGc(JSON.stringify({ ...gcObj, data: { ...gcObj.data, options: {} } })), /options.*null/i, 'options non-null');
  expectReject(replaceGc(JSON.stringify({ ...gcObj, data: { ...gcObj.data, pwadfiles: ['x'] } })), /pwadfiles.*null/i, 'pwadfiles non-null');
  expectReject(replaceGc(JSON.stringify({ ...gcObj, data: { ...gcObj.data, dehfiles: ['x'] } })), /dehfiles.*null/i, 'dehfiles non-null');

  // Doom 1 / E4 slot: accepts doom.wad/retail, rejects doom2.wad/commercial.
  const d1 = await compileWad({ seed: 77, game: 'doom1', slot: 'E4M2', theme: 'tech', size: 'small', monsters: 'low', keys: true });
  assert.deepEqual(validateCompiledWad(d1.wad, d1.level).errors, []);
  const d1Lumps = wadLumps(d1.wad);
  const d1Conf = JSON.parse(new TextDecoder().decode(d1Lumps[0].data));
  const d1Wrong = { ...d1Conf, data: { ...d1Conf.data, iwad: 'doom2.wad', mode: 'commercial' } };
  const d1Bad = packWad(d1Lumps.map((l, i) => (i === 0 ? { name: 'GAMECONF', data: enc.encode(JSON.stringify(d1Wrong)) } : l)));
  const d1Check = validateCompiledWad(d1Bad, d1.level);
  assert.equal(d1Check.ok, false);
  assert.ok(d1Check.errors.some((e) => /iwad.*doom\.wad/i.test(e)), d1Check.errors.join(' | '));
  assert.ok(d1Check.errors.some((e) => /mode.*retail/i.test(e)), d1Check.errors.join(' | '));

  // A doom1 GAMECONF inside a doom2 WAD is rejected too.
  const cross = packWad(baseLumps.map((l, i) => (i === 0 ? { name: 'GAMECONF', data: enc.encode(buildGameConf('doom1', 'MAP08', 4321)) } : l)));
  const crossCheck = validateCompiledWad(cross, level);
  assert.equal(crossCheck.ok, false);
  assert.ok(crossCheck.errors.some((e) => /iwad.*doom2\.wad/i.test(e)));

  // Extra stray map marker and unexpected lump are still rejected.
  expectReject(rebuild([...baseLumps, { name: 'MAP09', data: new Uint8Array(0) }]), /extra map marker MAP09/i, 'extra marker');
  expectReject(rebuild([...baseLumps, { name: 'GL_VERT', data: new Uint8Array(0) }]), /GL/i, 'GL lump');
});
