#!/usr/bin/env node
// Generate sample WADs across both game targets (doom2, doom1),
// all 5 themes, sizes, monster levels and key toggles, then validate each one in
// DSDA-Doom 0.30.2 headless against its matching IWAD pairs:
//   doom2             -> doom2.wad + freedoom2.wad
//   doom1             -> doom.wad  + freedoom1.wad
// Each timedemo is played on the WAD's generated map slot: the probe demo's
// header (episode/map bytes) is patched to the target slot, because vanilla
// demo playback loads the map from the demo header, not from -warp. A
// deliberately corrupt control PWAD confirms DSDA fails when the slot's PWAD
// map cannot be loaded.
// Exits 0 with a skip notice when DSDA or the IWADs are absent.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compileWad, THEMES, SIZES, MONSTER_LEVELS, GAMES } from '../src/generator.js';
import { parseWad, validateCompiledWad, packWad } from '../src/wad.js';

const APP_RUN = '/tmp/doom-tools/squashfs-root/AppRun';
const IWADS = [
  { id: 'doom2', path: '/home/splaq/Documents/doomlevels/doom2.wad', games: ['doom2'] },
  { id: 'freedoom2', path: '/tmp/doom-tools/freedoom-0.13.0/freedoom2.wad', games: ['doom2'] },
  { id: 'doom', path: '/home/splaq/Documents/doomlevels/doom.wad', games: ['doom1'] },
  { id: 'freedoom1', path: '/tmp/doom-tools/freedoom-0.13.0/freedoom1.wad', games: ['doom1'] },
];
const OUT_DIR = '/tmp/doom-map-gen-out';

const ENV = { ...process.env, SDL_VIDEODRIVER: 'dummy', SDL_AUDIODRIVER: 'dummy' };

function slotInfo(mapName) {
  let m = /^MAP(\d\d)$/.exec(mapName);
  if (m) return { episode: 1, map: Number(m[1]), warp: ['-warp', String(Number(m[1]))] };
  m = /^E(\d)M(\d)$/.exec(mapName);
  if (m) return { episode: Number(m[1]), map: Number(m[2]), warp: ['-warp', m[1], m[2]] };
  throw new Error(`bad mapName ${mapName}`);
}

function buildCases() {
  const themes = THEMES.map((t) => t.id);
  const sizes = SIZES.map((s) => s.id);
  const levels = MONSTER_LEVELS.map((m) => m.id);
  const seeds = [1234, 42, 987654321, 7, 101, 555, 2024, 31337, 8080, 9001, 77, 6006];
  const cases = [];
  let idx = 0;
  const explicitSlots = {
    doom1: ['E2M4', 'E3M9', 'E4M1', 'E4M9'],
    doom2: ['MAP07', 'MAP32'],
  };
  for (const game of GAMES.map((g) => g.id)) {
    // 12 auto-slot cases per game: covers all themes, all sizes, all monster
    // levels, both keys values and 12 distinct seeds per target.
    for (let j = 0; j < 12; j++) {
      const theme = themes[j % themes.length];
      const size = sizes[j % sizes.length];
      const monsters = levels[j % levels.length];
      const keys = j % 2 === 0;
      const seed = seeds[j];
      cases.push({
        name: `${game}-${String(j).padStart(2, '0')}-${theme}-${size}-${monsters}-${keys ? 'keys' : 'nokeys'}-s${seed}`,
        params: { seed, game, theme, size, monsters, keys },
      });
      idx++;
    }
    // Explicit-slot cases (mid + extreme slots per game).
    for (const slot of explicitSlots[game]) {
      const theme = themes[idx % themes.length];
      const size = sizes[idx % sizes.length];
      const monsters = levels[idx % levels.length];
      const keys = idx % 2 === 0;
      const seed = 4242 + idx;
      cases.push({
        name: `${game}-${slot}-${theme}-${size}-${monsters}-${keys ? 'keys' : 'nokeys'}-s${seed}`,
        params: { seed, game, slot, theme, size, monsters, keys },
      });
      idx++;
    }
  }
  return cases;
}

function runApp(args, timeoutMs) {
  const res = spawnSync(APP_RUN, args, {
    cwd: OUT_DIR,
    env: ENV,
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  return {
    status: res.status,
    signal: res.signal,
    timedOut: !!(res.error && res.error.code === 'ETIMEDOUT'),
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error ? res.error.message : null,
  };
}

function recordProbe(iwad, mapFile, slot, probeName) {
  const lmp = path.join(OUT_DIR, `${probeName}.lmp`);
  if (fs.existsSync(lmp)) fs.unlinkSync(lmp);
  const r = spawnSync(
    APP_RUN,
    [
      '-complevel', '2',
      '-iwad', iwad.path,
      '-file', mapFile,
      ...slot.warp,
      '-skill', '1',
      '-nosound',
      '-nomouse',
      '-record', probeName,
    ],
    { cwd: OUT_DIR, env: ENV, encoding: 'utf8', timeout: 3000 }
  );
  // Recording is expected to be cut short by the 3s timeout; success = demo written.
  const ok = fs.existsSync(lmp) && fs.statSync(lmp).size > 0;
  return {
    ok,
    exit: r.status,
    size: ok ? fs.statSync(lmp).size : 0,
    headerSlot: ok ? [fs.readFileSync(lmp)[2], fs.readFileSync(lmp)[3]] : null,
  };
}

/** Copy a recorded probe and patch its vanilla demo header to the target slot. */
function patchProbe(srcProbe, dstProbe, slot) {
  const bytes = Buffer.from(fs.readFileSync(path.join(OUT_DIR, `${srcProbe}.lmp`)));
  bytes[2] = slot.episode; // episode (1 for Doom II maps)
  bytes[3] = slot.map; // map number
  fs.writeFileSync(path.join(OUT_DIR, `${dstProbe}.lmp`), bytes);
  return [bytes[2], bytes[3]];
}

function timedemo(iwad, mapFile, slot, probeName) {
  const r = runApp(
    [
      '-complevel', '2',
      '-iwad', iwad.path,
      '-file', mapFile,
      ...slot.warp,
      '-skill', '1',
      '-nosound',
      '-nomouse',
      '-timedemo', probeName,
    ],
    30000
  );
  const combined = `${r.stdout || ''}\n${r.stderr || ''}`;
  const timed = /Timed (\d+) gametics/.exec(combined);
  const errorLine = combined
    .split('\n')
    .map((l) => l.trim())
    .find((l) => /incomplete|error|failed|unable/i.test(l));
  return {
    ok: r.status === 0 && !r.timedOut && !!timed && !errorLine,
    exit: r.status,
    timedOut: !!r.timedOut,
    gametics: timed ? Number(timed[1]) : null,
    errorLine: errorLine || null,
  };
}

function writeControlBadWad(mapName) {
  // Map marker with a player start but no geometry lumps content -> DSDA fails
  // to set up the level if this PWAD map is actually loaded.
  const th = Buffer.alloc(10);
  th.writeInt16LE(0, 0);
  th.writeInt16LE(0, 2);
  th.writeInt16LE(90, 4);
  th.writeInt16LE(1, 6);
  th.writeInt16LE(7, 8);
  const wad = packWad([
    { name: mapName, data: new Uint8Array(0) },
    { name: 'THINGS', data: new Uint8Array(th) },
    { name: 'LINEDEFS', data: new Uint8Array(0) },
    { name: 'SIDEDEFS', data: new Uint8Array(0) },
    { name: 'VERTEXES', data: new Uint8Array(0) },
    { name: 'SECTORS', data: new Uint8Array(0) },
  ]);
  const file = path.join(OUT_DIR, `control-bad-${mapName}.wad`);
  fs.writeFileSync(file, wad);
  return file;
}

async function main() {
  if (!fs.existsSync(APP_RUN)) {
    console.log(`SKIP: DSDA-Doom not found at ${APP_RUN}; verify_wad skipped.`);
    process.exit(0);
  }
  const iwads = IWADS.filter((w) => fs.existsSync(w.path));
  for (const w of IWADS) {
    if (!iwads.includes(w)) console.log(`SKIP: IWAD not found at ${w.path}`);
  }
  if (iwads.length === 0) {
    console.log('SKIP: no IWADs present; verify_wad skipped.');
    process.exit(0);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const cases = buildCases();
  console.log(`Generating ${cases.length} sample WADs into ${OUT_DIR} ...`);

  const maps = [];
  for (const c of cases) {
    const t0 = performance.now();
    const res = await compileWad(c.params);
    const ms = performance.now() - t0;
    const mapName = res.level.mapName;
    const slot = slotInfo(mapName);
    const file = path.join(OUT_DIR, `${c.name}-${mapName.toLowerCase()}.wad`);
    fs.writeFileSync(file, res.wad);
    const check = validateCompiledWad(res.wad, res.level);
    const wad = parseWad(res.wad);
    const gcOk = !!(wad.lumps[0] && wad.lumps[0].name === 'GAMECONF');
    const markerOk = !!(wad.lumps[1] && wad.lumps[1].name === mapName);
    const lumpsOk = check.ok && gcOk && markerOk;
    const lumpErrors = [
      ...check.errors,
      ...(gcOk ? [] : ['directory entry 0 is not GAMECONF']),
      ...(markerOk ? [] : [`directory entry 1 is not map marker ${mapName}`]),
    ];
    const entry = {
      name: c.name,
      file,
      params: c.params,
      mapName,
      game: c.params.game,
      filename: res.filename,
      bytes: res.wad.length,
      compileMs: Math.round(ms * 10) / 10,
      stats: res.level.stats,
      lumpsOk,
      lumpErrors,
      results: {},
    };
    maps.push(entry);
    if (!entry.lumpsOk) {
      console.log(`FAIL ${c.name}: lump validation: ${lumpErrors.join('; ')}`);
    } else {
      console.log(
        `built ${c.name} -> ${res.filename} [${mapName}] (${res.wad.length} B, ${Math.round(ms)} ms, rooms ${res.level.stats.rooms}, monsters ${res.level.stats.monsters}, keys ${res.level.stats.keys})`
      );
    }
  }

  // Record one probe per IWAD using the first generated map compatible with it.
  const probes = {};
  for (const iwad of iwads) {
    const host = maps.find((m) => iwad.games.includes(m.game) && m.lumpsOk);
    if (!host) {
      probes[iwad.id] = { ok: false };
      console.log(`probe ${iwad.id}: FAILED (no compatible map)`);
      continue;
    }
    const probeName = `probe_${iwad.id}`;
    const slot = slotInfo(host.mapName);
    const rec = recordProbe(iwad, host.file, slot, probeName);
    probes[iwad.id] = { probeName, hostMap: host.mapName, ...rec };
    console.log(
      `probe ${iwad.id}: ${rec.ok ? `recorded ${rec.size} B on ${host.mapName} (header ${rec.headerSlot})` : 'FAILED'}`
    );
  }

  // Negative controls: corrupt PWAD at the probe slot must fail -> proves the
  // timedemo harness actually loads the PWAD map for that slot.
  const controls = {};
  for (const iwad of iwads) {
    const probe = probes[iwad.id];
    if (!probe || !probe.ok) continue;
    const slot = slotInfo(probe.hostMap);
    const badFile = writeControlBadWad(probe.hostMap);
    const runProbeName = `run_${iwad.id}_control`;
    patchProbe(probe.probeName, runProbeName, slot);
    const r = timedemo(iwad, badFile, slot, runProbeName);
    const controlOk = !r.ok && !!r.errorLine;
    controls[iwad.id] = { mapName: probe.hostMap, failedAsExpected: controlOk, exit: r.exit, errorLine: r.errorLine };
    console.log(
      `control ${iwad.id}: corrupt ${probe.hostMap} map ${controlOk ? 'rejected as expected' : 'UNEXPECTEDLY PASSED'} (exit ${r.exit}${r.errorLine ? `: ${r.errorLine}` : ''})`
    );
  }

  let failures = 0;
  for (const m of maps) {
    const slot = slotInfo(m.mapName);
    for (const iwad of iwads) {
      if (!iwad.games.includes(m.game)) continue;
      const probe = probes[iwad.id];
      if (!probe || !probe.ok) {
        m.results[iwad.id] = { ok: false, error: 'no probe demo' };
        failures++;
        continue;
      }
      const runProbeName = `run_${iwad.id}_${m.game}_${m.name}`;
      const header = patchProbe(probe.probeName, runProbeName, slot);
      const r = timedemo(iwad, m.file, slot, runProbeName);
      r.probeHeader = header;
      m.results[iwad.id] = r;
      if (!r.ok) failures++;
      console.log(
        `  ${r.ok ? 'PASS' : 'FAIL'} ${iwad.id} ${m.game} ${m.mapName} ${m.name} exit=${r.exit}${r.gametics !== null ? ` gametics=${r.gametics}` : ''}${r.timedOut ? ' TIMEOUT' : ''}${r.errorLine ? ` [${r.errorLine}]` : ''}`
      );
      try {
        fs.unlinkSync(path.join(OUT_DIR, `${runProbeName}.lmp`));
      } catch (e) {
        /* ignore */
      }
    }
  }

  const lumpFails = maps.filter((m) => !m.lumpsOk).length;
  const controlFails = Object.values(controls).filter((c) => !c.failedAsExpected).length;
  const probeFails = iwads.filter((w) => !probes[w.id] || !probes[w.id].ok).length;
  let total = 0;
  let passed = 0;
  const perGame = {};
  for (const m of maps) {
    perGame[m.game] = perGame[m.game] || { passed: 0, total: 0 };
    for (const iwad of iwads) {
      if (!iwad.games.includes(m.game)) continue;
      total++;
      perGame[m.game].total++;
      if (m.results[iwad.id] && m.results[iwad.id].ok) {
        passed++;
        perGame[m.game].passed++;
      }
    }
  }
  console.log('');
  for (const g of Object.keys(perGame)) {
    console.log(`  ${g}: ${perGame[g].passed}/${perGame[g].total} DSDA timedemo passed`);
  }
  console.log(
    `Summary: ${maps.length} WADs, DSDA timedemo ${passed}/${total} passed, lump checks ${maps.length - lumpFails}/${maps.length} ok, probes failed ${probeFails}, controls failed ${controlFails}`
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'verify_summary.json'),
    JSON.stringify({ generated: new Date().toISOString(), probes, controls, perGame, maps }, null, 2)
  );
  if (failures > 0 || lumpFails > 0 || controlFails > 0 || probeFails > 0) {
    console.log('RESULT: FAIL');
    process.exit(1);
  }
  console.log('RESULT: PASS');
  process.exit(0);
}

main().catch((e) => {
  console.error('verify_wad error:', e);
  process.exit(1);
});
