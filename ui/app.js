/* ════════════════════════════════════════════════════════════════════
   app.js — wires the generator (../src/generator.js) to the control
   deck, the tactical automap and the status bar.
   ════════════════════════════════════════════════════════════════════ */

import { MapView } from './mapview.js';

const $ = (id) => document.getElementById(id);

const els = {
  stage: $('map-stage'),
  canvas: $('map-canvas'),
  fallback: $('map-fallback'),
  captionName: $('caption-name'),
  captionBlurb: $('caption-blurb'),
  captionKicker: $('caption-kicker'),
  tagSlot: $('tag-slot'),
  tagSeed: $('tag-seed'),
  tagTheme: $('tag-theme'),
  tagSize: $('tag-size'),
  tagMonsters: $('tag-monsters'),
  ovDims: $('ov-dims'),
  scaleFill: $('scalebar-fill'),
  scaleLabel: $('scalebar-label'),
  coreState: $('core-state'),
  coreText: $('core-text'),
  brandSub: $('brand-sub'),
  gameGroup: $('game-group'),
  slotSelect: $('slot-select'),
  slotChip: $('slot-chip'),
  gameBlurb: $('game-blurb'),
  consoleSlot: $('console-slot'),
  sbSlot: $('sb-slot'),
  sbGame: $('sb-game'),
  seedRow: document.querySelector('.seed-row'),
  seedInput: $('seed-input'),
  rerollBtn: $('reroll-btn'),
  themeList: $('theme-list'),
  sizeGroup: $('size-group'),
  monsterGroup: $('monster-group'),
  keysInput: $('keys-input'),
  keysState: $('keys-state'),
  keysDetail: $('keys-detail'),
  form: $('controls'),
  downloadBtn: $('download-btn'),
  downloadLabel: $('download-label'),
  buildStatus: $('build-status'),
  statRooms: $('stat-rooms'),
  statSectors: $('stat-sectors'),
  statMonsters: $('stat-monsters'),
  statItems: $('stat-items'),
  statKeys: $('stat-keys'),
  statSecrets: $('stat-secrets'),
  statExit: $('stat-exit'),
  captionMarks: $('caption-marks'),
  pips: { blue: $('pip-blue'), yellow: $('pip-yellow'), red: $('pip-red') },
};

const MAX_SEED = 4294967295;

/* Fallback list, used only if the generator build predates the game selector */
const FALLBACK_GAMES = [
  { id: 'doom1', name: 'Doom', iwad: 'doom.wad', blurb: 'Doom / Ultimate Doom — Episodes 1–4 (E1M1–E4M9), classic bestiary.' },
  { id: 'doom2', name: 'Doom II', iwad: 'doom2.wad', blurb: 'Doom II and Freedoom Phase 2 — any map slot from MAP01 to MAP32.' },
];
/* Short support text shown under each target option */
const GAME_HINTS = { doom2: 'MAP01–32', doom1: 'E1–E4' };

/* Canonical map slots per game — used if the generator build lacks the SLOTS export */
const epsSlots = (episodes) => {
  const out = [];
  for (let e = 1; e <= episodes; e++) for (let m = 1; m <= 9; m++) out.push(`E${e}M${m}`);
  return out;
};
const FALLBACK_SLOTS = {
  doom1: epsSlots(4),
  doom2: Array.from({ length: 32 }, (_, i) => `MAP${String(i + 1).padStart(2, '0')}`),
};

/* `-warp` arguments for a slot: MAP07 → "07", E2M4 → "2 4" */
function warpArgs(slot) {
  const s = String(slot || 'MAP01').toUpperCase();
  const em = /^E(\d)M(\d)$/.exec(s);
  if (em) return `${Number(em[1])} ${Number(em[2])}`;
  const mm = /^MAP(\d+)$/.exec(s);
  if (mm) return mm[1].padStart(2, '0');
  return s;
}

/* Freedoom IWAD that pairs with the primary IWAD of a game target */
function freedoomFor(gameId, primary) {
  const stem = gameId === 'doom2' ? 'freedoom2.wad' : 'freedoom1.wad';
  return stem === primary ? null : stem;
}

/* Landmarks summary from rooms[].landmark (falls back to F_SKY1 rooms for older models) */
function landmarksSummary(level) {
  const rooms = Array.isArray(level.rooms) ? level.rooms : [];
  const secs = Array.isArray(level.sectors) ? level.sectors : [];
  let sky = 0;
  let pillars = 0;
  let pools = 0;
  let poolRooms = 0;
  for (const r of rooms) {
    if (r.landmark === 'courtyard') sky++;
    else if (r.landmark === 'pillars') pillars++;
    else if (r.landmark === 'pool') { pools++; poolRooms++; }
  }
  if (!sky) {
    for (const r of rooms) {
      const sec = secs[r.sectorId];
      if (sec && sec.ceilingFlat === 'F_SKY1' && r.landmark !== 'pillars' && r.landmark !== 'pool') sky++;
    }
  }
  const parts = [];
  if (sky) parts.push(sky > 1 ? `${sky} sky courtyards` : 'sky courtyard');
  if (pillars) parts.push(`${pillars} pillar room${pillars === 1 ? '' : 's'}`);
  if (pools) {
    const poolSecs = secs.filter((x) => x && x.kind === 'pool');
    const lava = poolSecs.some((x) => x.special === 5 || /^LAVA/i.test(String(x.floorFlat || '')));
    const nuk = poolSecs.some((x) => x.special === 7 || /^(NUKAGE|SLIME)/i.test(String(x.floorFlat || '')));
    const kind = lava && !nuk ? 'lava' : lava && nuk ? 'hazard' : 'nukage';
    parts.push(`${pools > 1 ? `${pools} ` : ''}${kind} pool${pools === 1 ? '' : 's'}`);
  }
  return { parts, sky, pillars, pools, poolRooms };
}

function showFallback(title, text) {
  if (!els.fallback) return;
  const box = document.createElement('div');
  box.className = 'map-fallback-inner';
  const h = document.createElement('p');
  h.className = 'map-fallback-title';
  h.textContent = title;
  const p = document.createElement('p');
  p.className = 'map-fallback-text';
  p.textContent = text;
  box.append(h, p);
  els.fallback.replaceChildren(box);
  els.fallback.hidden = false;
}

function hideFallback() {
  if (els.fallback) els.fallback.hidden = true;
}

function showLoadError(err) {
  const detail = err && err.message ? err.message : String(err);
  if (els.coreState) els.coreState.dataset.state = 'error';
  if (els.coreText) els.coreText.textContent = 'Forge cold';
  showFallback(
    'The forge is cold',
    `The generator module failed to load (${detail}). Serve this folder over HTTP, for example "python3 -m http.server", then reload.`
  );
  for (const el of [els.seedInput, els.rerollBtn, els.keysInput, els.downloadBtn]) {
    if (el) el.disabled = true;
  }
  if (els.buildStatus) {
    els.buildStatus.textContent = 'Generator module unavailable.';
    els.buildStatus.classList.add('is-error');
  }
}

let gen = null;
try {
  gen = await import('../src/generator.js');
  if (!gen || typeof gen.generateLevel !== 'function' || typeof gen.normalizeParams !== 'function') {
    throw new Error('Generator module is missing generateLevel / normalizeParams');
  }
} catch (err) {
  console.error('[level-forge] could not load generator', err);
  showLoadError(err);
}

if (gen) start(gen);

function start(g) {
  const THEMES = Array.isArray(g.THEMES) ? g.THEMES : [];
  const SIZES = Array.isArray(g.SIZES) ? g.SIZES : [];
  const MONSTER_LEVELS = Array.isArray(g.MONSTER_LEVELS) ? g.MONSTER_LEVELS : [];
  const GAMES = Array.isArray(g.GAMES) && g.GAMES.length ? g.GAMES : FALLBACK_GAMES;
  const SLOTS = g.SLOTS && typeof g.SLOTS === 'object' ? g.SLOTS : FALLBACK_SLOTS;
  const DEFAULTS = g.DEFAULT_PARAMS || {};
  const normalizeParams = g.normalizeParams;
  const generateLevel = g.generateLevel;
  const compileWad = g.compileWad;

  /* ── state ────────────────────────────────────────────────────────── */
  let params = normalizeParams({ ...DEFAULTS, ...readQuery() });
  params.slot = coerceSlot(params.slot, params.game);
  let level = null;
  let busy = false;
  let seedTimer = 0;
  let statusKind = 'idle';
  const compiledNames = new Map(); // params signature → filename returned by compileWad

  /* ── map view ─────────────────────────────────────────────────────── */
  const view = new MapView(els.canvas, { onLayout: applyLayout });

  function applyLayout(info) {
    els.scaleFill.style.setProperty('--sb', `${info.barPx.toFixed(1)}px`);
    els.scaleLabel.textContent = `${info.barUnits} u`;
  }

  /* ── map slot helpers ─────────────────────────────────────────────── */
  function slotsFor(gameId) {
    const list = SLOTS[gameId];
    return Array.isArray(list) && list.length ? list : (FALLBACK_SLOTS[gameId] || []);
  }

  // "auto", empty, or a slot that is not valid for this game → 'auto'; otherwise the canonical slot name
  function coerceSlot(value, gameId) {
    if (typeof value !== 'string') return 'auto';
    const raw = value.trim().toLowerCase();
    if (!raw || raw === 'auto') return 'auto';
    const hit = slotsFor(gameId).find((sl) => String(sl).toLowerCase() === raw);
    return hit || 'auto';
  }

  // Fill the picker for a game: "Auto (seeded)" first, then SLOTS[game] in canonical order
  function fillSlotOptions(gameId) {
    const sel = els.slotSelect;
    if (!sel) return;
    const list = slotsFor(gameId);
    const frag = document.createDocumentFragment();
    const auto = document.createElement('option');
    auto.value = 'auto';
    auto.textContent = 'Auto (seeded)';
    frag.append(auto);
    const episodic = list.some((sl) => /^E\dM\d$/i.test(sl));
    if (episodic) {
      // Sort by episode then map so the picker always groups Episodes 1..N in order
      const ordered = [...list].sort((a, b) => {
        const ma = /^E(\d)M(\d)$/i.exec(a);
        const mb = /^E(\d)M(\d)$/i.exec(b);
        const ea = ma ? Number(ma[1]) : 0;
        const eb = mb ? Number(mb[1]) : 0;
        return ea - eb || (ma ? Number(ma[2]) : 0) - (mb ? Number(mb[2]) : 0);
      });
      let group = null;
      let episode = -1;
      for (const sl of ordered) {
        const m = /^E(\d)M(\d)$/i.exec(sl);
        const ep = m ? Number(m[1]) : 0;
        if (!group || ep !== episode) {
          group = document.createElement('optgroup');
          group.label = `Episode ${ep}`;
          frag.append(group);
          episode = ep;
        }
        const opt = document.createElement('option');
        opt.value = sl;
        opt.textContent = sl;
        group.append(opt);
      }
    } else {
      for (const sl of list) {
        const opt = document.createElement('option');
        opt.value = sl;
        opt.textContent = sl;
        frag.append(opt);
      }
    }
    sel.replaceChildren(frag);
    sel.dataset.game = gameId;
  }

  /* ── build controls from the generator's own option lists ─────────── */
  function buildGameList(games) {
    const frag = document.createDocumentFragment();
    for (const gm of games) {
      const label = document.createElement('label');
      label.className = 'target-opt';
      label.dataset.game = gm.id;
      if (gm.blurb) label.title = gm.blurb;

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'game';
      input.value = gm.id;
      input.className = 'sr-only';

      const face = document.createElement('span');
      face.className = 'game-face';
      const name = document.createElement('span');
      name.className = 'game-name';
      name.textContent = gm.name || gm.id;
      const sub = document.createElement('span');
      sub.className = 'game-sub';
      sub.textContent = GAME_HINTS[gm.id] || '';
      face.append(name, sub);

      label.append(input, face);
      frag.append(label);
    }
    els.gameGroup.replaceChildren(frag);
  }

  function buildThemeList(themes) {
    const frag = document.createDocumentFragment();
    for (const t of themes) {
      const label = document.createElement('label');
      label.className = 'theme-opt';
      label.dataset.theme = t.id;
      if (t.blurb) label.title = t.blurb;

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'theme';
      input.value = t.id;
      input.className = 'sr-only';

      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.setAttribute('aria-hidden', 'true');

      const copy = document.createElement('span');
      copy.className = 'theme-copy';
      const name = document.createElement('span');
      name.className = 'theme-name';
      name.textContent = t.name || t.id;
      const blurb = document.createElement('span');
      blurb.className = 'theme-blurb';
      blurb.textContent = t.blurb || '';
      copy.append(name, blurb);

      const check = document.createElement('span');
      check.className = 'theme-check';
      check.setAttribute('aria-hidden', 'true');

      label.append(input, swatch, copy, check);
      frag.append(label);
    }
    els.themeList.replaceChildren(frag);
  }

  function buildSegments(container, name, items) {
    const frag = document.createDocumentFragment();
    for (const it of items) {
      const label = document.createElement('label');
      label.className = 'seg-opt';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.value = it.id;
      input.className = 'sr-only';
      const text = document.createElement('span');
      text.textContent = it.name || it.id;
      label.append(input, text);
      frag.append(label);
    }
    container.replaceChildren(frag);
  }

  buildGameList(GAMES);
  buildThemeList(THEMES);
  buildSegments(els.sizeGroup, 'size', SIZES);
  buildSegments(els.monsterGroup, 'monsters', MONSTER_LEVELS);

  /* ── URL <-> params ───────────────────────────────────────────────── */
  function readQuery() {
    const out = {};
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.has('seed')) out.seed = q.get('seed');
      if (q.has('game')) {
        // Legacy links: "ultimate" is now folded into the single Doom target
        const game = (q.get('game') || '').trim().toLowerCase();
        out.game = game === 'ultimate' ? 'doom1' : game;
      }
      if (q.has('slot')) out.slot = q.get('slot');
      if (q.has('theme')) out.theme = q.get('theme');
      if (q.has('size')) out.size = q.get('size');
      if (q.has('monsters')) out.monsters = q.get('monsters');
      if (q.has('keys')) {
        const v = (q.get('keys') || '').toLowerCase();
        out.keys = !(v === '0' || v === 'false' || v === 'off' || v === 'no');
      }
    } catch (_) { /* ignore */ }
    return out;
  }

  function syncUrl() {
    try {
      const q = new URLSearchParams();
      q.set('seed', String(params.seed));
      q.set('game', params.game || 'doom2');
      if ((params.slot || 'auto') !== 'auto') q.set('slot', String(params.slot).toLowerCase());
      q.set('theme', params.theme);
      q.set('size', params.size);
      q.set('monsters', params.monsters);
      q.set('keys', params.keys ? '1' : '0');
      const url = new URL(window.location.href);
      url.search = q.toString();
      window.history.replaceState(null, '', url);
    } catch (_) { /* file:// or sandboxed — fine */ }
  }

  const sameParams = (a, b) =>
    a.seed === b.seed && (a.game || 'doom2') === (b.game || 'doom2') && (a.slot || 'auto') === (b.slot || 'auto') &&
    a.theme === b.theme && a.size === b.size && a.monsters === b.monsters && a.keys === b.keys;

  /* ── build status line + "load it" hint ───────────────────────────── */
  function setStatus(text, kind) {
    statusKind = kind;
    els.buildStatus.textContent = text;
    els.buildStatus.classList.toggle('is-ok', kind === 'ok');
    els.buildStatus.classList.toggle('is-error', kind === 'error');
  }

  function resetBuildStatus() {
    if (busy) return;
    statusKind = 'idle';
    els.buildStatus.classList.remove('is-ok', 'is-error');
    els.buildStatus.removeAttribute('title');
    els.downloadBtn.classList.remove('is-done');
  }

  function sigOf(p) {
    return [p.seed, p.game || 'doom2', p.slot || 'auto', p.theme, p.size, p.monsters, p.keys ? 1 : 0].join('|');
  }

  // Idle line: which IWAD the .WAD is built for, plus a concrete launch hint for this slot
  function howtoLine() {
    if (!level) return '';
    const gameId = params.game || 'doom2';
    const slot = level.mapName || 'MAP01';
    const game = level.game || GAMES.find((x) => x.id === gameId) || FALLBACK_GAMES[0];
    const primary = game.iwad || (gameId === 'doom2' ? 'doom2.wad' : 'doom.wad');
    const alt = freedoomFor(gameId, primary);
    const file = compiledNames.get(sigOf(params)) || `${gameId}-${String(slot).toLowerCase()}-${params.seed}.wad`;
    return `Load with ${alt ? `${primary} or ${alt}` : primary}: -file ${file} -warp ${warpArgs(slot)}`;
  }

  /* ── scroll cue: fade above the export block while more controls hide below ── */
  const consoleEl = els.form.closest('.console');
  const consoleBody = els.form.querySelector('.console-body');
  let cueQueued = false;
  function updateScrollCue() {
    cueQueued = false;
    if (!consoleEl || !consoleBody) return;
    const overflow = consoleBody.scrollHeight - consoleBody.clientHeight;
    const below = overflow - consoleBody.scrollTop;
    consoleEl.classList.toggle('can-scroll', overflow > 2 && below > 2);
  }
  function queueCue() {
    if (cueQueued) return;
    cueQueued = true;
    window.requestAnimationFrame(updateScrollCue);
  }
  if (consoleBody) {
    consoleBody.addEventListener('scroll', queueCue, { passive: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(queueCue).observe(consoleBody);
  }
  window.addEventListener('resize', queueCue);

  /* ── regenerate (pure, synchronous) ───────────────────────────────── */
  function regenerate() {
    try {
      level = generateLevel(params);
      params = normalizeParams(level.params || params);
      params.slot = coerceSlot(params.slot, params.game);
      hideFallback();
      render();
    } catch (err) {
      console.error('[level-forge] generation failed', err);
      const detail = err && err.message ? err.message : String(err);
      showFallback('The forge sputtered', `${detail}. Try another seed, theme or size.`);
      els.coreState.dataset.state = 'error';
      els.coreText.textContent = 'Forge cold';
    }
  }

  function apply(patch) {
    const next = normalizeParams({ ...params, ...patch });
    next.slot = coerceSlot(next.slot, next.game);
    if (sameParams(next, params)) {
      syncControls();
      return;
    }
    params = next;
    resetBuildStatus();
    regenerate();
  }

  /* ── stats helpers ────────────────────────────────────────────────── */
  function setStat(el, value) {
    const text = String(value ?? '—');
    if (el.textContent === text) return;
    el.textContent = text;
    el.classList.remove('is-fresh');
    void el.offsetWidth;
    el.classList.add('is-fresh');
  }

  function syncControls() {
    if (document.activeElement !== els.seedInput) els.seedInput.value = String(params.seed);
    els.seedInput.removeAttribute('aria-invalid');
    for (const r of els.gameGroup.querySelectorAll('input[name="game"]')) r.checked = r.value === (params.game || 'doom2');
    if (els.slotSelect) {
      const gameId = params.game || 'doom2';
      if (els.slotSelect.dataset.game !== gameId) fillSlotOptions(gameId);
      els.slotSelect.value = params.slot || 'auto';
      if (els.slotSelect.value !== (params.slot || 'auto')) els.slotSelect.value = 'auto';
    }
    for (const r of els.form.querySelectorAll('input[name="theme"]')) r.checked = r.value === params.theme;
    for (const r of els.form.querySelectorAll('input[name="size"]')) r.checked = r.value === params.size;
    for (const r of els.form.querySelectorAll('input[name="monsters"]')) r.checked = r.value === params.monsters;
    els.keysInput.checked = !!params.keys;
  }

  /* ── render everything for the current level ──────────────────────── */
  function render() {
    const theme = level.theme || { name: params.theme, blurb: '' };
    const st = level.stats || {};
    const prog = level.progression || {};
    const grid = level.grid || { width: 0, height: 0 };
    const keyList = Array.isArray(prog.keys) ? prog.keys : [];
    const placed = new Set(keyList.map((k) => k.color));
    const monsterOpt = MONSTER_LEVELS.find((m) => m.id === params.monsters);
    const cellSize = level.cellSize || st.cellSize || 64;
    const mapW = grid.width * cellSize;
    const mapH = grid.height * cellSize;
    const gameId = params.game || 'doom2';
    const gameDef = GAMES.find((x) => x.id === gameId) || FALLBACK_GAMES[0];
    const game = level.game || { id: gameDef.id, name: gameDef.name, iwad: gameDef.iwad };
    const slot = level.mapName || 'MAP01';
    const slotWord = /^E\dM\d$/i.test(slot) ? 'Episode map' : 'Map';
    const secrets = Number.isFinite(st.secrets) ? st.secrets : (Array.isArray(level.sectors) ? level.sectors.filter((x) => x && x.kind === 'secret').length : 0);
    const marks = landmarksSummary(level);
    els.gameGroup.dataset.selected = gameId;

    // captions and slot readouts first — the map fit reserves room for them
    els.captionKicker.textContent = `Replaces ${slot}`;
    els.captionName.textContent = theme.name || params.theme;
    els.captionBlurb.textContent = theme.blurb || '';
    if (els.captionMarks) {
      if (marks.parts.length) {
        const k = document.createElement('span');
        k.className = 'marks-k';
        k.textContent = 'Landmarks';
        const v = document.createElement('span');
        v.className = 'marks-v';
        v.textContent = marks.parts.join(' · ');
        els.captionMarks.replaceChildren(k, v);
        els.captionMarks.hidden = false;
      } else {
        els.captionMarks.replaceChildren();
        els.captionMarks.hidden = true;
      }
    }
    els.brandSub.textContent = `${game.name} · ${slot}`;
    els.tagSlot.textContent = slot;
    els.tagSeed.textContent = String(params.seed);
    els.tagTheme.textContent = theme.name || params.theme;
    els.tagSize.textContent = `${grid.width}×${grid.height}`;
    els.tagMonsters.textContent = monsterOpt ? monsterOpt.name : params.monsters;
    els.consoleSlot.textContent = slot;
    const slotMode = params.slot && params.slot !== 'auto' ? 'fixed' : 'auto';
    if (els.slotChip) {
      els.slotChip.textContent = slot;
      els.slotChip.dataset.mode = slotMode;
      els.slotChip.title = slotMode === 'fixed'
        ? `Replaces ${slot} exactly`
        : `Auto: seed ${params.seed} picks ${slot} for ${game.name}`;
    }
    els.sbSlot.textContent = slot;
    els.sbGame.textContent = game.name;
    els.ovDims.textContent = `${slot} · ${grid.width} × ${grid.height} cells · ${mapW} × ${mapH} u`;
    const blurb = gameDef.blurb || game.blurb || '';
    els.gameBlurb.textContent = blurb;
    els.gameBlurb.title = blurb;
    document.title = `${slot} · ${theme.name || params.theme} — Level Forge`;
    els.canvas.setAttribute(
      'aria-label',
      `Top-down map of ${slot} (${slotWord} slot, ${game.name}) in ${theme.name || params.theme} style: ${st.rooms ?? '?'} rooms, ${secrets} secret area${secrets === 1 ? '' : 's'}, ${st.monsters ?? 0} monsters, ${keyList.length} keycard${keyList.length === 1 ? '' : 's'}.` +
      (marks.parts.length ? ` Landmarks: ${marks.parts.join(', ')}.` : '') +
      ' Player start, exit switch, hazard pools, secret areas and pickups are marked.'
    );

    // map
    view.setLevel(level);

    // status bar metrics
    setStat(els.statRooms, st.rooms);
    setStat(els.statSectors, st.sectors);
    setStat(els.statMonsters, st.monsters);
    setStat(els.statItems, st.items);
    setStat(els.statKeys, st.keys ?? keyList.length);
    if (els.statSecrets) setStat(els.statSecrets, secrets);

    for (const color of ['blue', 'yellow', 'red']) {
      const pip = els.pips[color];
      if (!pip) continue;
      const on = placed.has(color);
      pip.classList.toggle('is-on', on);
      pip.title = `${color[0].toUpperCase() + color.slice(1)} keycard: ${on ? 'placed' : 'not in this level'}`;
    }
    if (keyList.length) {
      els.statExit.textContent = `${keyList.length} key${keyList.length === 1 ? '' : 's'}`;
      els.statExit.classList.add('is-locked');
      els.statExit.title = 'The exit route needs every keycard placed on this map';
    } else {
      els.statExit.textContent = 'Open';
      els.statExit.classList.remove('is-locked');
      els.statExit.title = 'No keycards needed — the exit is reachable from the start';
    }

    // control deck readouts
    els.keysState.textContent = params.keys ? 'On' : 'Off';
    if (!params.keys) {
      els.keysDetail.textContent = 'Off — every door opens by hand.';
    } else if (keyList.length) {
      const names = keyList.map((k) => String(k.color || '').toUpperCase()).filter(Boolean).join(' · ');
      els.keysDetail.textContent = `${keyList.length} keycard${keyList.length === 1 ? '' : 's'} placed${names ? `: ${names}` : ''}`;
    } else {
      els.keysDetail.textContent = 'Armed — no keycards were needed for this seed.';
    }

    syncControls();
    syncUrl();
    if (!busy && statusKind === 'idle') els.buildStatus.textContent = howtoLine();
    els.coreState.dataset.state = 'ready';
    els.coreText.textContent = 'Forge lit';
    updateScrollCue();
  }

  /* ── events: control deck ─────────────────────────────────────────── */
  els.form.addEventListener('submit', (e) => e.preventDefault());

  els.gameGroup.addEventListener('change', (e) => {
    const t = e.target;
    if (t && t.name === 'game' && t.checked) apply({ game: t.value });
  });

  els.slotSelect.addEventListener('change', () => apply({ slot: els.slotSelect.value }));

  els.form.addEventListener('change', (e) => {
    const t = e.target;
    if (!t || !t.name) return;
    if (t.name === 'theme') apply({ theme: t.value });
    else if (t.name === 'size') apply({ size: t.value });
    else if (t.name === 'monsters') apply({ monsters: t.value });
    else if (t === els.keysInput) apply({ keys: t.checked });
  });

  els.seedInput.addEventListener('input', () => {
    const raw = els.seedInput.value;
    const digits = raw.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').slice(0, 10);
    if (digits !== raw) els.seedInput.value = digits;
    window.clearTimeout(seedTimer);
    if (digits === '') {
      els.seedInput.setAttribute('aria-invalid', 'true');
      return;
    }
    els.seedInput.removeAttribute('aria-invalid');
    seedTimer = window.setTimeout(() => {
      apply({ seed: Math.min(MAX_SEED, Number(digits)) });
    }, 160);
  });

  els.seedInput.addEventListener('blur', () => {
    window.clearTimeout(seedTimer);
    const raw = els.seedInput.value;
    if (raw !== '') {
      const n = Math.min(MAX_SEED, Number(raw));
      if (n !== params.seed) apply({ seed: n });
    } else if (els.seedInput.value === '') {
      // restore the last good seed if the field was left empty
      const restored = generateLevel(params).params.seed;
      els.seedInput.value = String(restored);
    }
    els.seedInput.value = String(params.seed);
    els.seedInput.removeAttribute('aria-invalid');
  });

  els.seedInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      els.seedInput.blur();
      return;
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    window.clearTimeout(seedTimer);
    const current = els.seedInput.value === '' ? params.seed : Math.min(MAX_SEED, Number(els.seedInput.value));
    const step = e.key === 'ArrowUp' ? 1 : -1;
    const next = (current + step + (MAX_SEED + 1)) % (MAX_SEED + 1);
    els.seedInput.value = String(next);
    els.seedInput.removeAttribute('aria-invalid');
    apply({ seed: next });
  });

  els.rerollBtn.addEventListener('click', () => {
    window.clearTimeout(seedTimer);
    let next;
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      next = buf[0];
    } else {
      next = Math.floor(Math.random() * (MAX_SEED + 1));
    }
    els.seedRow.classList.remove('is-rolling');
    void els.seedRow.offsetWidth;
    els.seedRow.classList.add('is-rolling');
    els.seedInput.value = String(next);
    apply({ seed: next });
  });

  /* ── events: download ─────────────────────────────────────────────── */
  async function downloadWad() {
    if (busy) return;
    if (typeof compileWad !== 'function') {
      setStatus('This build has no WAD compiler attached.', 'error');
      return;
    }
    busy = true;
    const snap = { ...params };
    els.downloadBtn.disabled = true;
    els.downloadBtn.classList.add('is-busy');
    els.downloadBtn.classList.remove('is-done');
    els.downloadBtn.setAttribute('aria-busy', 'true');
    els.downloadLabel.textContent = 'Forging…';
    setStatus(`Heating the forge — packing ${(level && level.mapName) || 'the level'} and building nodes in your browser…`, 'busy');

    // let the busy state reach the screen before the (synchronous-ish) wasm work starts
    await new Promise((resolve) => window.setTimeout(resolve, 40));

    try {
      const result = await compileWad(snap);
      if (!result || !result.wad) throw new Error('compileWad returned no WAD data');
      const bytes = result.wad instanceof Uint8Array || result.wad instanceof ArrayBuffer
        ? result.wad
        : new Uint8Array(result.wad);
      const rawName = String(result.filename || `doom-${snap.theme}-${snap.seed}.wad`).trim() || `doom-${snap.theme}-${snap.seed}.wad`;
      const filename = /\.wad$/i.test(rawName) ? rawName : `${rawName}.wad`;
      compiledNames.set(sigOf(snap), filename);
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);

      const kb = blob.size / 1024;
      const sizeText = kb >= 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${kb.toFixed(1)} KB`;
      const warnings = Array.isArray(result.warnings) ? result.warnings.length : 0;
      setStatus(
        `Saved ${filename} · ${sizeText}${warnings ? ` · ${warnings} warning${warnings === 1 ? '' : 's'}` : ''}`,
        'ok'
      );
      els.downloadBtn.classList.add('is-done');
      if (Array.isArray(result.warnings) && warnings) {
        els.buildStatus.title = result.warnings.join('\n');
      } else {
        els.buildStatus.removeAttribute('title');
      }
    } catch (err) {
      console.error('[level-forge] WAD compilation failed', err);
      const detail = err && err.message ? err.message : String(err);
      setStatus(`Forging failed: ${detail} — the preview is unaffected, try again.`, 'error');
      els.buildStatus.removeAttribute('title');
    } finally {
      busy = false;
      els.downloadBtn.disabled = false;
      els.downloadBtn.classList.remove('is-busy');
      els.downloadBtn.removeAttribute('aria-busy');
      els.downloadLabel.textContent = 'Download .WAD';
    }
  }

  els.downloadBtn.addEventListener('click', downloadWad);

  /* ── boot ─────────────────────────────────────────────────────────── */
  regenerate();
}
