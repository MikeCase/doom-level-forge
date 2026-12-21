/* ════════════════════════════════════════════════════════════════════
   mapview.js — top-down tactical automap renderer for LevelModel
   Pure canvas 2D, no dependencies. Draws a cached static layer (terrain,
   walls, pickups) and blits it under a small animated overlay (exit,
   keycards, player start).
   ════════════════════════════════════════════════════════════════════ */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ── OKLCH → sRGB (so palettes can be designed by lightness/chroma/hue) ── */
function oklchToRgb(L, C, H) {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const enc = (v) => {
    const x = clamp(v, 0, 1);
    return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  };
  return [Math.round(enc(r) * 255), Math.round(enc(g) * 255), Math.round(enc(bl) * 255)];
}
function col(L, C, H, A = 1) {
  const [r, g, b] = oklchToRgb(L, C, H);
  return A >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${A})`;
}

/* ── Shared marker colors ─────────────────────────────────────────────── */
const INK = [0.07, 0.008, 28];
const EMBER_GLOW = [0.6, 0.18, 45];
const PLAYER = [0.95, 0.035, 86];
const MONSTER = [0.63, 0.23, 28];
const SUPPLY = [0.86, 0.15, 84];
const KEY_COLORS = {
  blue: [0.66, 0.16, 254],
  yellow: [0.87, 0.155, 94],
  red: [0.64, 0.225, 27],
};

/* ── Theme-aware map palettes (h/c/l in OKLCH) ────────────────────────── */
const PALETTES = {
  tech: {
    stageA: [0.2, 0.022, 245], stageB: [0.105, 0.01, 255],
    room: { h: 224, c: 0.042, l: 0.335 }, corr: { h: 228, c: 0.03, l: 0.25 },
    door: { h: 85, c: 0.05, l: 0.25 }, exit: { h: 30, c: 0.085, l: 0.31 },
    wall: [0.91, 0.02, 215], portal: [0.62, 0.03, 225], glow: [0.8, 0.1, 212],
    grid: [0.8, 0.05, 222], doorMark: [0.77, 0.17, 52], exitMark: [0.65, 0.225, 28],
  },
  toxic: {
    stageA: [0.19, 0.03, 170], stageB: [0.1, 0.016, 172],
    room: { h: 168, c: 0.05, l: 0.305 }, corr: { h: 172, c: 0.042, l: 0.225 },
    door: { h: 110, c: 0.05, l: 0.24 }, exit: { h: 34, c: 0.09, l: 0.3 },
    wall: [0.9, 0.07, 120], portal: [0.64, 0.06, 165], glow: [0.84, 0.19, 140],
    grid: [0.8, 0.09, 150], doorMark: [0.8, 0.17, 58], exitMark: [0.66, 0.225, 28],
  },
  brick: {
    stageA: [0.2, 0.026, 45], stageB: [0.11, 0.012, 40],
    room: { h: 38, c: 0.056, l: 0.315 }, corr: { h: 34, c: 0.048, l: 0.23 },
    door: { h: 62, c: 0.045, l: 0.25 }, exit: { h: 24, c: 0.1, l: 0.31 },
    wall: [0.9, 0.05, 80], portal: [0.64, 0.05, 45], glow: [0.8, 0.13, 70],
    grid: [0.82, 0.06, 72], doorMark: [0.78, 0.17, 55], exitMark: [0.66, 0.225, 28],
  },
  marble: {
    stageA: [0.19, 0.016, 175], stageB: [0.105, 0.011, 190],
    room: { h: 162, c: 0.018, l: 0.36 }, corr: { h: 168, c: 0.018, l: 0.265 },
    door: { h: 85, c: 0.035, l: 0.28 }, exit: { h: 22, c: 0.095, l: 0.32 },
    wall: [0.94, 0.018, 155], portal: [0.7, 0.02, 165], glow: [0.88, 0.055, 168],
    grid: [0.86, 0.03, 165], doorMark: [0.77, 0.17, 52], exitMark: [0.66, 0.225, 28],
  },
  hell: {
    stageA: [0.2, 0.036, 35], stageB: [0.105, 0.016, 25],
    room: { h: 14, c: 0.064, l: 0.295 }, corr: { h: 10, c: 0.05, l: 0.21 },
    door: { h: 45, c: 0.06, l: 0.235 }, exit: { h: 38, c: 0.115, l: 0.335 },
    wall: [0.88, 0.055, 58], portal: [0.62, 0.07, 22], glow: [0.72, 0.19, 42],
    grid: [0.78, 0.1, 35], doorMark: [0.82, 0.17, 60], exitMark: [0.68, 0.225, 33],
  },
};
const FALLBACK_PALETTE = PALETTES.tech;

/* Hazard pools (sector.kind === 'pool'): nukage / slime → toxic green (special 7),
   lava → ember red-orange (special 5). Deliberately theme-independent. */
function poolIsLava(sec) {
  const flat = typeof sec.floorFlat === 'string' ? sec.floorFlat.toUpperCase() : '';
  if (flat.startsWith('LAVA')) return true;
  if (flat.startsWith('NUKAGE') || flat.startsWith('SLIME')) return false;
  return sec.special === 5;
}
function poolLook(sec, i) {
  const lava = poolIsLava(sec);
  const base = lava ? { h: 33, c: 0.215, l: 0.585 } : { h: 148, c: 0.185, l: 0.56 };
  const ln = clamp(((sec.light ?? 160) - 112) / 120, 0, 1);
  const j = (Math.sin((i + 1) * 12.9898) * 43758.5453) % 1;
  const l = clamp(base.l + (ln - 0.5) * 0.08 + j * 0.015, 0.36, 0.76);
  return {
    lava,
    fill: col(l, base.c, base.h),
    core: col(Math.min(0.86, l + 0.12), base.c * 0.9, base.h + (lava ? 12 : 4)),
    rim: col(INK[0], INK[1], INK[2], 0.56),
  };
}

/* Secret chambers (sector.kind === 'secret'): hidden violet alcoves with a gold hatch */
function secretFill(sec, i) {
  const ln = clamp(((sec.light ?? 104) - 96) / 96, 0, 1);
  const j = (Math.sin((i + 1) * 12.9898) * 43758.5453) % 1;
  return col(clamp(0.33 + (ln - 0.5) * 0.07 + j * 0.012, 0.24, 0.46), 0.082, 296);
}
/* Hidden-door cells wear the corridor's cloth so the secret stays disguised */
function corridorFill(pal, sec, i) {
  const base = pal.corr;
  const ln = clamp(((sec.light ?? 160) - 112) / 120, 0, 1);
  const j = (Math.sin((i + 1) * 12.9898) * 43758.5453) % 1;
  return col(clamp(base.l + (ln - 0.5) * 0.1 + j * 0.012, 0.1, 0.75), base.c, base.h);
}

/* Landmark badges drawn in the overlay: sky courtyard = star, pillar room = column */
function drawLandmarkBadge(c, x, y, type, R, inkC) {
  c.save();
  c.beginPath();
  c.arc(x, y, R, 0, TAU);
  c.fillStyle = 'rgba(11,8,7,0.86)';
  c.fill();
  c.strokeStyle = type === 'courtyard' ? col(0.76, 0.05, 236, 0.92) : col(0.82, 0.055, 80, 0.88);
  c.lineWidth = 1.3;
  c.stroke();
  if (type === 'courtyard') {
    const r1 = R * 0.68;
    const r2 = R * 0.24;
    c.beginPath();
    for (let k = 0; k < 8; k++) {
      const ang = (Math.PI / 4) * k - Math.PI / 2;
      const rr = k % 2 === 0 ? r1 : r2;
      const px = x + Math.cos(ang) * rr;
      const py = y + Math.sin(ang) * rr;
      if (k === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    c.fillStyle = col(0.93, 0.045, 232);
    c.fill();
    c.strokeStyle = inkC;
    c.lineWidth = 1;
    c.lineJoin = 'miter';
    c.stroke();
  } else {
    const sw = R * 0.36;
    const sh = R * 0.98;
    const cw = R * 0.82;
    const ch = R * 0.24;
    c.fillStyle = col(0.9, 0.045, 86);
    c.strokeStyle = inkC;
    c.lineWidth = 0.9;
    const parts = [
      [x - sw / 2, y - sh / 2 + ch * 0.72, sw, sh - ch * 1.44],
      [x - cw / 2, y - sh / 2, cw, ch],
      [x - cw / 2, y + sh / 2 - ch, cw, ch],
    ];
    for (const [px, py, pw, ph] of parts) {
      c.fillRect(px, py, pw, ph);
      c.strokeRect(px, py, pw, ph);
    }
  }
  c.restore();
}

function sectorFill(pal, sec, i) {
  if (sec.kind === 'pool') return poolLook(sec, i).fill;
  const base = sec.kind === 'exit' ? pal.exit
    : sec.kind === 'corridor' ? pal.corr
    : sec.kind === 'door' ? pal.door
    : pal.room;
  const ln = clamp(((sec.light ?? 160) - 112) / 120, 0, 1);
  const fl = clamp((sec.floor || 0) / 32, -1, 1);
  const j = (Math.sin((i + 1) * 12.9898) * 43758.5453) % 1;
  const l = clamp(base.l + (ln - 0.5) * 0.1 + fl * 0.022 + j * 0.012, 0.1, 0.75);
  return col(l, base.c, base.h);
}

function rrect(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.arcTo(x + w, y, x + w, y + rr, rr);
  c.lineTo(x + w, y + h - rr);
  c.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  c.lineTo(x + rr, y + h);
  c.arcTo(x, y + h, x, y + h - rr, rr);
  c.lineTo(x, y + rr);
  c.arcTo(x, y, x + rr, y, rr);
  c.closePath();
}

export class MapView {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.stage = canvas.parentElement;
    this.layer = document.createElement('canvas');
    this.lctx = this.layer.getContext('2d');
    this.onLayout = typeof options.onLayout === 'function' ? options.onLayout : null;

    this.level = null;
    this.pal = FALLBACK_PALETTE;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
    this.cellPx = 8;
    this.topInset = 0;
    this.botInset = 0;
    this.lastT = -1;
    this.raf = 0;

    this.captionEl = this.stage.querySelector('.map-caption');
    this.footEl = this.stage.querySelector('.map-foot');
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.onMotion = () => {
      if (this.motion.matches) this.stop();
      else this.wake();
    };
    if (this.motion.addEventListener) this.motion.addEventListener('change', this.onMotion);

    this.loop = this.loop.bind(this);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.stage);
    this.resize();
  }

  /* ── sizing ─────────────────────────────────────────────────────────── */
  resize() {
    const rect = this.stage.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.layer.width = Math.round(w * dpr);
    this.layer.height = Math.round(h * dpr);
    this.fit();
    this.buildStatic();
    this.wake();
  }

  fit() {
    if (!this.level) return;
    const b = this.level.bounds;
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    const small = this.w < 560;
    // measure the caption in its default (top band) layout first
    this.stage.classList.remove('is-side');
    const capH = this.captionEl ? this.captionEl.offsetHeight : 0;
    const footH = this.footEl ? this.footEl.offsetHeight : 0;

    // candidate A: caption sits in a band above the map
    const padX = clamp(this.w * 0.06, 14, 64);
    const topA = 10 + capH + (small ? 8 : 12);
    const botA = 8 + footH + (small ? 2 : 8);
    const scaleA = Math.min(
      Math.max(40, this.w - padX * 2) / bw,
      Math.max(40, this.h - topA - botA) / bh
    );

    // candidate B: caption parked in the left gutter, map gets the full height
    const gutterMin = 178;
    const topB = 15;
    const botB = 8 + footH + 18;
    const scaleB = Math.min(
      Math.max(40, this.w - 2 * (gutterMin + 24)) / bw,
      Math.max(40, this.h - topB - botB) / bh
    );
    const mapSide = Math.min(bw, bh) * scaleB;
    const gutter = (this.w - mapSide) / 2;
    const useSide = !small && this.h >= 430 && gutter >= gutterMin && scaleB >= scaleA * 1.06;

    let scale;
    let top;
    let bottom;
    if (useSide) {
      scale = scaleB;
      top = topB;
      bottom = botB;
      this.stage.classList.add('is-side');
      this.stage.style.setProperty('--cap-w', `${Math.round(clamp(gutter - 24, gutterMin, 300))}px`);
    } else {
      scale = scaleA;
      top = topA;
      bottom = botA;
    }
    this.topInset = top;
    this.botInset = bottom;
    const availH = this.h - top - bottom;
    const midX = (b.minX + b.maxX) / 2;
    const midY = (b.minY + b.maxY) / 2;
    this.scale = scale;
    this.cellPx = this.level.cellSize * scale;
    this.ox = this.w / 2 - midX * scale;
    this.oy = top + availH / 2 + midY * scale;

    // scale bar: pick a round map-unit span that lands between 44 and 88 px
    let units = 1024;
    for (const u of [128, 256, 512, 1024]) {
      if (u * scale >= 44) { units = u; break; }
    }
    if (this.onLayout) {
      this.onLayout({
        scale,
        cellPx: this.cellPx,
        barPx: units * scale,
        barUnits: units,
        mapW: bw * scale,
        mapH: bh * scale,
      });
    }
  }

  /* ── public API ─────────────────────────────────────────────────────── */
  setLevel(level) {
    this.level = level;
    this.pal = (level && level.theme && PALETTES[level.theme.id]) || FALLBACK_PALETTE;
    if (!this.w) {
      this.resize();
      return;
    }
    this.fit();
    this.buildStatic();
    this.wake();
  }

  /* ── static layer: terrain, walls, supplies ─────────────────────────── */
  buildStatic() {
    const s = this.lctx;
    const { w, h, dpr, pal, level } = this;
    if (!w || !h) return;

    s.setTransform(1, 0, 0, 1, 0, 0);
    s.clearRect(0, 0, this.layer.width, this.layer.height);

    // backdrop: darkness lit from the centre, with a furnace glow rising from below
    const bg = s.createRadialGradient(w * 0.5, h * 0.44, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, col(pal.stageA[0], pal.stageA[1], pal.stageA[2]));
    bg.addColorStop(1, col(pal.stageB[0], pal.stageB[1], pal.stageB[2]));
    s.fillStyle = bg;
    s.fillRect(0, 0, w, h);
    const fg = s.createRadialGradient(w * 0.5, h * 1.04, 0, w * 0.5, h * 1.04, Math.max(w, h) * 0.6);
    fg.addColorStop(0, col(EMBER_GLOW[0], EMBER_GLOW[1], EMBER_GLOW[2], 0.22));
    fg.addColorStop(1, col(EMBER_GLOW[0], EMBER_GLOW[1], EMBER_GLOW[2], 0));
    s.fillStyle = fg;
    s.fillRect(0, 0, w, h);
    if (!level) return;

    s.setTransform(dpr, 0, 0, dpr, 0, 0);

    const b = level.bounds;
    const P = (x, y) => [this.ox + x * this.scale, this.oy - y * this.scale];
    const [bx0, byBottom] = P(b.minX, b.minY);
    const [bx1, byTop] = P(b.maxX, b.maxY);
    const bw = bx1 - bx0;
    const bh = byBottom - byTop;
    const cellPx = this.cellPx;
    const gridW = level.grid.width;
    const gridH = level.grid.height;
    const cells = level.grid.cells;
    const secs = level.sectors;
    const inkC = col(INK[0], INK[1], INK[2]);

    // seat plate
    s.fillStyle = col(pal.stageB[0], pal.stageB[1], pal.stageB[2], 0.62);
    s.fillRect(bx0, byTop, bw, bh);

    // secret chambers' hidden doors: those door sectors wear corridor cloth, never the amber door hatch
    const hiddenDoorSectors = new Set();
    for (const l of level.linedefs) {
      if (l.kind !== 'secret-door') continue;
      for (const si of [l.front, l.back]) {
        const side = si >= 0 ? level.sidedefs[si] : null;
        const sid = side ? side.sector : -1;
        if (sid >= 0 && secs[sid] && secs[sid].kind === 'door') hiddenDoorSectors.add(sid);
      }
    }

    // ── floor fills (one rect per non-void cell; -1 inside pillar rooms stays empty for columns) ──
    const fills = new Array(secs.length);
    const poolFills = new Array(secs.length);
    for (let i = 0; i < secs.length; i++) {
      const sec = secs[i];
      if (sec && sec.kind === 'pool') {
        const look = poolLook(sec, i);
        poolFills[i] = look;
        fills[i] = look.fill;
      } else if (sec && sec.kind === 'secret') {
        fills[i] = secretFill(sec, i);
      } else if (sec && sec.kind === 'door' && hiddenDoorSectors.has(i)) {
        fills[i] = corridorFill(pal, sec, i);
      } else {
        fills[i] = sectorFill(pal, sec, i);
      }
    }
    const doorCells = [];
    const poolCells = [];
    const secretCells = [];
    const secretBox = new Map(); // secret sector id → cell bounds
    for (let gy = 0; gy < gridH; gy++) {
      const top = byBottom - (gy + 1) * cellPx;
      for (let gx = 0; gx < gridW; gx++) {
        const sid = cells[gy * gridW + gx];
        if (sid === undefined || sid < 0) continue;
        const x = bx0 + gx * cellPx;
        s.fillStyle = fills[sid] || '#1a1d21';
        s.fillRect(x, top, cellPx + 0.6, cellPx + 0.6);
        const kind = secs[sid] ? secs[sid].kind : '';
        if (kind === 'door') {
          if (!hiddenDoorSectors.has(sid)) doorCells.push([x, top, sid]);
        } else if (kind === 'pool') {
          poolCells.push([x, top, sid]);
        } else if (kind === 'secret') {
          secretCells.push([x, top, sid]);
          const box = secretBox.get(sid);
          if (!box) {
            secretBox.set(sid, { gx0: gx, gy0: gy, gx1: gx, gy1: gy });
          } else {
            if (gx < box.gx0) box.gx0 = gx;
            if (gx > box.gx1) box.gx1 = gx;
            if (gy < box.gy0) box.gy0 = gy;
            if (gy > box.gy1) box.gy1 = gy;
          }
        }
      }
    }

    // landmark rooms: pillar holes and sky courtyards
    const pillarCells = [];
    const skyRooms = [];
    for (const r of level.rooms || []) {
      const sec = secs[r.sectorId];
      if (r.landmark === 'pillars') {
        const gx0 = Math.max(0, r.gx), gx1 = Math.min(gridW, r.gx + r.gw);
        const gy0 = Math.max(0, r.gy), gy1 = Math.min(gridH, r.gy + r.gh);
        for (let gy = gy0; gy < gy1; gy++) {
          for (let gx = gx0; gx < gx1; gx++) {
            if (cells[gy * gridW + gx] === -1) pillarCells.push([bx0 + gx * cellPx, byBottom - (gy + 1) * cellPx]);
          }
        }
      } else if (r.landmark === 'courtyard' || (sec && sec.ceilingFlat === 'F_SKY1')) {
        skyRooms.push(r);
      }
    }

    // ── room light pools (brighter center, darker rim) ──
    for (const r of level.rooms || []) {
      const [cx, cy] = P(r.centerX, r.centerY);
      const rw = r.gw * cellPx;
      const rh = r.gh * cellPx;
      const rad = Math.max(8, Math.hypot(rw, rh) / 2);
      const ln = clamp(((r.light ?? 160) - 96) / 144, 0, 1);
      const g = s.createRadialGradient(cx, cy, rad * 0.06, cx, cy, rad);
      g.addColorStop(0, `rgba(255,250,236,${(0.04 + ln * 0.09).toFixed(3)})`);
      g.addColorStop(0.55, 'rgba(255,250,236,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.36)');
      s.save();
      s.beginPath();
      s.rect(cx - rw / 2, cy - rh / 2, rw, rh);
      s.clip();
      s.fillStyle = g;
      s.fillRect(cx - rw / 2, cy - rh / 2, rw, rh);
      s.restore();
    }

    // ── hazard pools: glowing liquid core per cell + dark inner rim ──
    if (poolCells.length) {
      const rim = Math.max(1, Math.min(1.6, cellPx * 0.09));
      const rimOn = cellPx >= 5;
      for (const [x, top, sid] of poolCells) {
        const look = poolFills[sid] || poolLook(secs[sid] || {}, sid);
        const cx = x + cellPx / 2;
        const cy = top + cellPx / 2;
        const rad = Math.max(2.5, cellPx * 0.74);
        const g = s.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, look.core);
        g.addColorStop(1, look.fill);
        s.fillStyle = g;
        s.fillRect(x, top, cellPx + 0.4, cellPx + 0.4);
        if (rimOn) {
          s.strokeStyle = look.rim;
          s.lineWidth = rim;
          s.strokeRect(x + rim / 2, top + rim / 2, cellPx - rim, cellPx - rim);
        }
      }
    }

    // ── secret chambers: violet glint + fine gold hatch so they read as hidden rooms ──
    if (secretCells.length) {
      for (const box of secretBox.values()) {
        const x0 = bx0 + box.gx0 * cellPx;
        const x1 = bx0 + (box.gx1 + 1) * cellPx;
        const y0 = byBottom - (box.gy1 + 1) * cellPx;
        const y1 = byBottom - box.gy0 * cellPx;
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        const g = s.createRadialGradient(cx, cy, 0, cx, cy, Math.max(x1 - x0, y1 - y0) * 0.72);
        g.addColorStop(0, col(0.62, 0.14, 300, 0.3));
        g.addColorStop(1, col(0.62, 0.14, 300, 0));
        s.fillStyle = g;
        s.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      const ts = Math.max(5, Math.round(cellPx * 0.52));
      const tile = document.createElement('canvas');
      tile.width = ts;
      tile.height = ts;
      const tc = tile.getContext('2d');
      tc.strokeStyle = col(0.86, 0.12, 86, 0.42);
      tc.lineWidth = 1.1;
      tc.beginPath();
      tc.moveTo(-1, ts + 1);
      tc.lineTo(ts + 1, -1);
      tc.stroke();
      const hatch = s.createPattern(tile, 'repeat');
      if (hatch) {
        s.fillStyle = hatch;
        for (const [x, top] of secretCells) s.fillRect(x, top, cellPx + 0.4, cellPx + 0.4);
      }
    }

    // ── pillar rooms: solid dark columns with a lit cap; the wall pass rings them ──
    for (const [x, top] of pillarCells) {
      s.fillStyle = col(0.115, 0.012, 32);
      s.fillRect(x, top, cellPx + 0.5, cellPx + 0.5);
      s.fillStyle = col(0.27, 0.022, 34, 0.5);
      s.fillRect(x + 0.5, top + 0.5, cellPx - 0.5, Math.max(1, cellPx * 0.26));
    }

    // ── sky courtyards: cool skylight wash from above + a few star specks ──
    for (const r of skyRooms) {
      const x0 = bx0 + r.gx * cellPx;
      const y0 = byBottom - (r.gy + r.gh) * cellPx;
      const rw = r.gw * cellPx;
      const rh = r.gh * cellPx;
      const g = s.createLinearGradient(0, y0, 0, y0 + rh);
      g.addColorStop(0, col(0.72, 0.06, 238, 0.26));
      g.addColorStop(0.62, col(0.72, 0.06, 238, 0));
      s.fillStyle = g;
      s.fillRect(x0, y0, rw, rh);
      let seedN = ((r.id + 1) * 2654435761) >>> 0;
      const rnd = () => {
        seedN = (Math.imul(seedN, 1664525) + 1013904223) >>> 0;
        return seedN / 4294967296;
      };
      const count = clamp(Math.round((r.gw * r.gh) / 6), 4, 10);
      for (let k = 0; k < count; k++) {
        const sx = x0 + rw * (0.1 + rnd() * 0.8);
        const sy = y0 + rh * (0.12 + rnd() * 0.76);
        if (sx > x0 + rw - 24 && sy < y0 + 24) continue; // leave the badge corner clear
        const sr = 0.6 + rnd() * 0.75;
        s.fillStyle = col(0.95, 0.03, 230, 0.4 + rnd() * 0.45);
        s.beginPath();
        s.arc(sx, sy, sr, 0, TAU);
        s.fill();
      }
    }

    // ── door cells: hazard / lock-color hatching ──
    if (doorCells.length) {
      const lockBySector = new Map();
      for (const l of level.linedefs) {
        if (l.kind !== 'locked' || !l.lock) continue;
        for (const si of [l.front, l.back]) {
          const side = si >= 0 ? level.sidedefs[si] : null;
          if (side && secs[side.sector] && secs[side.sector].kind === 'door') lockBySector.set(side.sector, l.lock);
        }
      }
      const step = Math.max(3.4, cellPx * 0.42);
      for (const [x, top, sid] of doorCells) {
        const lk = lockBySector.get(sid);
        const c = lk && KEY_COLORS[lk] ? KEY_COLORS[lk] : pal.doorMark;
        s.save();
        s.beginPath();
        s.rect(x, top, cellPx + 0.4, cellPx + 0.4);
        s.clip();
        s.strokeStyle = col(c[0], c[1] * 0.95, c[2], lk ? 0.9 : 0.55);
        s.lineWidth = Math.max(1.2, cellPx * 0.16);
        s.lineCap = 'butt';
        s.beginPath();
        for (let d = -cellPx; d < cellPx * 2; d += step) {
          s.moveTo(x + d, top + cellPx);
          s.lineTo(x + d + cellPx, top);
        }
        s.stroke();
        s.restore();
      }
    }

    // ── cell grid over the field ──
    s.lineWidth = 1;
    if (cellPx >= 3.2) {
      for (let i = 0; i <= gridW; i++) {
        const x = Math.round(bx0 + i * cellPx) + 0.5;
        s.strokeStyle = col(pal.grid[0], pal.grid[1], pal.grid[2], i % 4 === 0 ? 0.2 : 0.07);
        s.beginPath();
        s.moveTo(x, byTop);
        s.lineTo(x, byBottom);
        s.stroke();
      }
      for (let j = 0; j <= gridH; j++) {
        const y = Math.round(byBottom - j * cellPx) + 0.5;
        s.strokeStyle = col(pal.grid[0], pal.grid[1], pal.grid[2], j % 4 === 0 ? 0.2 : 0.07);
        s.beginPath();
        s.moveTo(bx0, y);
        s.lineTo(bx1, y);
        s.stroke();
      }
    }

    // ── engraved corner brackets with a small diamond stud at each corner ──
    {
      const o = clamp(cellPx * 0.55, 4, 8);
      const len = clamp(cellPx * 1.4, 9, 18);
      s.strokeStyle = col(pal.grid[0], pal.grid[1], pal.grid[2], 0.58);
      s.lineWidth = 1.5;
      s.lineCap = 'square';
      s.beginPath();
      // top-left
      s.moveTo(bx0 - o, byTop - o + len); s.lineTo(bx0 - o, byTop - o); s.lineTo(bx0 - o + len, byTop - o);
      // top-right
      s.moveTo(bx1 + o - len, byTop - o); s.lineTo(bx1 + o, byTop - o); s.lineTo(bx1 + o, byTop - o + len);
      // bottom-right
      s.moveTo(bx1 + o, byBottom + o - len); s.lineTo(bx1 + o, byBottom + o); s.lineTo(bx1 + o - len, byBottom + o);
      // bottom-left
      s.moveTo(bx0 - o + len, byBottom + o); s.lineTo(bx0 - o, byBottom + o); s.lineTo(bx0 - o, byBottom + o - len);
      s.stroke();
      const q = clamp(cellPx * 0.3, 2.6, 4.2);
      const corners = [
        [bx0 - o, byTop - o], [bx1 + o, byTop - o],
        [bx1 + o, byBottom + o], [bx0 - o, byBottom + o],
      ];
      for (const [cx, cy] of corners) {
        s.save();
        s.translate(cx, cy);
        s.rotate(Math.PI / 4);
        s.fillStyle = inkC;
        s.fillRect(-q - 1.2, -q - 1.2, (q + 1.2) * 2, (q + 1.2) * 2);
        s.fillStyle = col(0.64, 0.21, 28);
        s.fillRect(-q, -q, q * 2, q * 2);
        s.restore();
      }
    }

    // ── linedefs ──
    const V = level.vertices;
    const LD = level.linedefs;
    const seg = (l) => {
      const a = P(V[l.v1].x, V[l.v1].y);
      const c = P(V[l.v2].x, V[l.v2].y);
      return [a[0], a[1], c[0], c[1]];
    };
    const wallW = clamp(cellPx * 0.2, 1.8, 2.8);

    // portals (two-sided seams between open sectors)
    {
      const path = new Path2D();
      for (const l of LD) {
        if (l.kind !== 'portal') continue;
        const [x1, y1, x2, y2] = seg(l);
        path.moveTo(x1, y1);
        path.lineTo(x2, y2);
      }
      s.strokeStyle = col(pal.portal[0], pal.portal[1], pal.portal[2], 0.85);
      s.lineWidth = clamp(cellPx * 0.09, 1, 1.6);
      s.lineCap = 'butt';
      s.stroke(path);
    }

    // exit switch wall (drawn before walls so jambs stay crisp)
    for (const l of LD) {
      if (l.kind !== 'exit') continue;
      const [x1, y1, x2, y2] = seg(l);
      const c = pal.exitMark;
      s.save();
      s.shadowColor = col(c[0], c[1], c[2], 0.95);
      s.shadowBlur = 12;
      s.strokeStyle = inkC;
      s.lineWidth = wallW * 2.6;
      s.lineCap = 'round';
      s.beginPath();
      s.moveTo(x1, y1);
      s.lineTo(x2, y2);
      s.stroke();
      s.strokeStyle = col(c[0], c[1], c[2]);
      s.lineWidth = wallW * 1.7;
      s.beginPath();
      s.moveTo(x1, y1);
      s.lineTo(x2, y2);
      s.stroke();
      s.restore();
    }

    // hidden secret doors: corridor wall (disguised) + fine gold dashed rune + mid diamond
    for (const l of LD) {
      if (l.kind !== 'secret-door') continue;
      const [x1, y1, x2, y2] = seg(l);
      s.save();
      s.lineCap = 'round';
      s.shadowColor = col(pal.glow[0], pal.glow[1], pal.glow[2], 0.7);
      s.shadowBlur = cellPx < 8 ? 5 : 8;
      s.strokeStyle = col(pal.glow[0], pal.glow[1], pal.glow[2], 0.3);
      s.lineWidth = wallW + 3;
      s.beginPath();
      s.moveTo(x1, y1);
      s.lineTo(x2, y2);
      s.stroke();
      s.restore();
      s.lineCap = 'round';
      s.strokeStyle = col(INK[0], INK[1], INK[2], 0.72);
      s.lineWidth = wallW + 2.2;
      s.beginPath();
      s.moveTo(x1, y1);
      s.lineTo(x2, y2);
      s.stroke();
      s.strokeStyle = col(pal.wall[0], pal.wall[1], pal.wall[2]);
      s.lineWidth = wallW;
      s.beginPath();
      s.moveTo(x1, y1);
      s.lineTo(x2, y2);
      s.stroke();
      s.save();
      const dash = Math.max(2.4, wallW * 1.7);
      s.setLineDash([dash, Math.max(2, wallW * 1.25)]);
      s.strokeStyle = col(0.88, 0.145, 86, 0.95);
      s.lineWidth = clamp(cellPx * 0.14, 1.2, 1.8);
      s.lineCap = 'butt';
      s.beginPath();
      s.moveTo(x1, y1);
      s.lineTo(x2, y2);
      s.stroke();
      s.restore();
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const q = clamp(cellPx * 0.18, 2.1, 3.2);
      s.save();
      s.translate(mx, my);
      s.rotate(Math.PI / 4);
      s.fillStyle = inkC;
      s.fillRect(-q - 1.2, -q - 1.2, (q + 1.2) * 2, (q + 1.2) * 2);
      s.fillStyle = col(0.88, 0.145, 86);
      s.fillRect(-q, -q, q * 2, q * 2);
      s.restore();
    }

    // doors and locked doors: body + jamb ticks (+ key-colored core for locks)
    for (const l of LD) {
      if (l.kind !== 'door' && l.kind !== 'locked') continue;
      const [x1, y1, x2, y2] = seg(l);
      const kc = l.lock && KEY_COLORS[l.lock] ? KEY_COLORS[l.lock] : null;
      const c = kc || pal.doorMark;
      const color = col(c[0], c[1], c[2]);
      const lw = wallW * 1.2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const t = Math.max(3.2, lw * 1.5);
      s.save();
      s.shadowColor = col(c[0], c[1], c[2], 0.85);
      s.shadowBlur = 7;
      // dark seat
      s.strokeStyle = inkC;
      s.lineWidth = lw + 2;
      s.lineCap = 'butt';
      s.beginPath();
      s.moveTo(x1, y1);
      s.lineTo(x2, y2);
      s.stroke();
      // body
      s.strokeStyle = color;
      s.lineWidth = lw;
      s.beginPath();
      s.moveTo(x1, y1);
      s.lineTo(x2, y2);
      s.stroke();
      // jamb ticks
      s.lineWidth = Math.max(1.4, lw * 0.62);
      s.beginPath();
      s.moveTo(x1 - nx * t, y1 - ny * t);
      s.lineTo(x1 + nx * t, y1 + ny * t);
      s.moveTo(x2 - nx * t, y2 - ny * t);
      s.lineTo(x2 + nx * t, y2 + ny * t);
      s.stroke();
      s.restore();
      if (kc) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const q = clamp(cellPx * 0.22, 2.4, 3.6);
        s.save();
        s.translate(mx, my);
        s.rotate(Math.PI / 4);
        s.fillStyle = inkC;
        s.fillRect(-q - 1.3, -q - 1.3, (q + 1.3) * 2, (q + 1.3) * 2);
        s.fillStyle = color;
        s.fillRect(-q, -q, q * 2, q * 2);
        s.restore();
      }
    }

    // one-sided walls: glow halo + dark seat + crisp bright core
    {
      const path = new Path2D();
      let any = false;
      for (const l of LD) {
        if (l.kind !== 'wall') continue;
        const [x1, y1, x2, y2] = seg(l);
        path.moveTo(x1, y1);
        path.lineTo(x2, y2);
        any = true;
      }
      if (any) {
        s.lineCap = 'round';
        s.lineJoin = 'round';
        // glow halo
        s.save();
        s.strokeStyle = col(pal.glow[0], pal.glow[1], pal.glow[2], 0.42);
        s.lineWidth = wallW + 3;
        s.shadowColor = col(pal.glow[0], pal.glow[1], pal.glow[2], 0.85);
        s.shadowBlur = cellPx < 8 ? 6 : 10;
        s.stroke(path);
        s.restore();
        // dark seat
        s.strokeStyle = col(INK[0], INK[1], INK[2], 0.72);
        s.lineWidth = wallW + 2.2;
        s.stroke(path);
        // bright core
        s.strokeStyle = col(pal.wall[0], pal.wall[1], pal.wall[2]);
        s.lineWidth = wallW;
        s.stroke(path);
      }
    }

    // ── static thing markers: decor, supplies, monsters ──
    const u = clamp(cellPx, 6, 22);
    const things = level.things || [];
    const pos = (t) => P(t.x, t.y);

    // decor (tiny dots)
    s.fillStyle = col(pal.wall[0], 0.03, pal.wall[2], 0.34);
    for (const t of things) {
      if (t.kind !== 'decor') continue;
      const [x, y] = pos(t);
      s.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
    }

    // supplies
    const supplyFill = col(SUPPLY[0], SUPPLY[1], SUPPLY[2]);
    const q = clamp(u * 0.32, 3.1, 4.8);
    for (const t of things) {
      const k = t.kind;
      if (k === 'weapon') {
        const [x, y] = pos(t);
        const h = q * 1.3;
        s.fillStyle = inkC;
        s.fillRect(x - h - 1.2, y - h - 1.2, (h + 1.2) * 2, (h + 1.2) * 2);
        s.fillStyle = supplyFill;
        s.fillRect(x - h, y - h, h * 2, h * 2);
        s.fillStyle = inkC;
        s.fillRect(x - h * 0.36, y - h * 0.36, h * 0.72, h * 0.72);
      } else if (k === 'health' || k === 'armor') {
        const [x, y] = pos(t);
        const h = q * 1.25;
        s.fillStyle = col(INK[0], INK[1], INK[2], 0.82);
        s.fillRect(x - h, y - h, h * 2, h * 2);
        s.strokeStyle = supplyFill;
        s.lineWidth = clamp(u * 0.13, 1.3, 2);
        s.strokeRect(x - h + s.lineWidth / 2, y - h + s.lineWidth / 2, h * 2 - s.lineWidth, h * 2 - s.lineWidth);
      } else if (k === 'item' || k === 'ammo') {
        const [x, y] = pos(t);
        s.fillStyle = inkC;
        s.fillRect(x - q - 1.1, y - q - 1.1, (q + 1.1) * 2, (q + 1.1) * 2);
        s.fillStyle = supplyFill;
        s.fillRect(x - q * 0.82, y - q * 0.82, q * 1.64, q * 1.64);
      }
    }

    // monsters (red diamonds)
    const monFill = col(MONSTER[0], MONSTER[1], MONSTER[2]);
    const mr = clamp(u * 0.42, 3.9, 6.4);
    for (const t of things) {
      if (t.kind !== 'monster') continue;
      const [x, y] = pos(t);
      s.beginPath();
      s.moveTo(x, y - mr);
      s.lineTo(x + mr, y);
      s.lineTo(x, y + mr);
      s.lineTo(x - mr, y);
      s.closePath();
      s.fillStyle = monFill;
      s.fill();
      s.strokeStyle = inkC;
      s.lineWidth = 1.25;
      s.lineJoin = 'miter';
      s.stroke();
    }
  }

  /* ── animated overlay: keycards, exit switch, player start ──────────── */
  paint(t) {
    const c = this.ctx;
    const { w, h, dpr, level, pal } = this;
    if (!w || !h) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.layer, 0, 0);
    if (!level) return;

    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const time = this.motion.matches ? 0 : t / 1000;
    const P = (x, y) => [this.ox + x * this.scale, this.oy - y * this.scale];
    const u = clamp(this.cellPx, 6, 22);
    const inkC = col(INK[0], INK[1], INK[2]);
    const boneC = col(0.94, 0.028, 92);

    const pulse = (x, y, R, rgb, phase, speed, alpha) => {
      const p = (((time * speed + phase) % 1) + 1) % 1;
      c.beginPath();
      c.arc(x, y, R * (1 + p * 0.9), 0, TAU);
      c.strokeStyle = col(rgb[0], rgb[1], rgb[2], alpha * (1 - p));
      c.lineWidth = clamp(u * 0.15, 1.2, 2);
      c.stroke();
    };

    const prog = level.progression || {};

    // landmark badges: sky courtyard (star) and pillar room (column) — tucked into a room corner
    if (Array.isArray(level.rooms) && level.rooms.length) {
      const inset = clamp(u * 1.05, 9, 13);
      const R = clamp(u * 0.95, 7.6, 10.5);
      const cs = level.cellSize || 64;
      for (const r of level.rooms) {
        const lm = r.landmark;
        if (lm !== 'courtyard' && lm !== 'pillars') continue;
        const [rx] = P(level.bounds.minX + (r.gx + r.gw) * cs, 0);
        const [, yTop] = P(0, level.bounds.minY + (r.gy + r.gh) * cs);
        const [, yBot] = P(0, level.bounds.minY + r.gy * cs);
        const nearExit = !!(prog.exit && prog.exit.roomId === r.id);
        drawLandmarkBadge(c, rx - inset, nearExit ? yBot - inset : yTop + inset, lm, R, inkC);
      }
    }

    // keycards
    for (const k of prog.keys || []) {
      const rgb = KEY_COLORS[k.color] || KEY_COLORS.blue;
      const [x, y] = P(k.x, k.y);
      const R = clamp(u * 0.9, 7.5, 11);
      pulse(x, y, R, rgb, 0, 0.45, 0.8);
      const kw = clamp(u * 0.98, 10.5, 13.5);
      const kh = kw * 0.7;
      c.save();
      c.shadowColor = col(rgb[0], rgb[1], rgb[2], 0.75);
      c.shadowBlur = 7;
      rrect(c, x - kw / 2 - 1.4, y - kh / 2 - 1.4, kw + 2.8, kh + 2.8, 2);
      c.fillStyle = inkC;
      c.fill();
      c.restore();
      rrect(c, x - kw / 2, y - kh / 2, kw, kh, 1.6);
      c.fillStyle = col(rgb[0], rgb[1], rgb[2]);
      c.fill();
      c.strokeStyle = inkC;
      c.lineWidth = 1.1;
      c.stroke();
      // card notch
      c.fillStyle = inkC;
      c.fillRect(x - kw * 0.3, y - kh * 0.11, kw * 0.22, kh * 0.22);
    }

    // exit switch marker
    if (prog.exit && Number.isFinite(prog.exit.x) && Number.isFinite(prog.exit.y)) {
      const e = pal.exitMark;
      const [x0, y0] = P(prog.exit.x, prog.exit.y);
      const x = clamp(x0, 16, w - 16);
      const y = clamp(y0, this.topInset - 6, h - 16);
      const R = clamp(u * 1.0, 8.5, 13.5);
      pulse(x, y, R, e, 0, 0.55, 0.9);
      pulse(x, y, R, e, 0.5, 0.55, 0.65);
      c.beginPath();
      c.arc(x, y, R * 0.68, 0, TAU);
      c.fillStyle = col(INK[0], INK[1], INK[2], 0.9);
      c.fill();
      c.strokeStyle = col(e[0], e[1], e[2]);
      c.lineWidth = clamp(u * 0.17, 1.6, 2.4);
      c.stroke();
      const d = R * 0.34;
      c.beginPath();
      c.moveTo(x, y - d);
      c.lineTo(x + d, y);
      c.lineTo(x, y + d);
      c.lineTo(x - d, y);
      c.closePath();
      c.fillStyle = col(e[0], e[1], e[2]);
      c.fill();

      // EXIT tag
      const fs = clamp(u * 0.8, 9.5, 11.5);
      c.font = `800 ${fs}px "Chivo Mono", ui-monospace, monospace`;
      const label = 'EXIT';
      const tw = c.measureText(label).width;
      const pw = tw + 13;
      const ph = fs + 8;
      const px = clamp(x, 6 + pw / 2, w - 6 - pw / 2);
      const above = y - R * 1.15 - ph / 2 - 5 > this.topInset - 10;
      let py = above ? y - R * 1.15 - ph / 2 - 4 : y + R * 1.15 + ph / 2 + 4;
      py = clamp(py, ph / 2 + 4, h - ph / 2 - 4);
      c.fillStyle = 'rgba(9,11,13,0.88)';
      c.fillRect(px - pw / 2, py - ph / 2, pw, ph);
      c.strokeStyle = col(e[0], e[1], e[2], 0.7);
      c.lineWidth = 1;
      c.strokeRect(px - pw / 2 + 0.5, py - ph / 2 + 0.5, pw - 1, ph - 1);
      c.fillStyle = boneC;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(label, px, py + 0.5);
    }

    // player start arrow
    if (prog.start && Number.isFinite(prog.start.x) && Number.isFinite(prog.start.y)) {
      const [x, y] = P(prog.start.x, prog.start.y);
      const A = clamp(u * 1.05, 9, 13.5);
      pulse(x, y, A * 0.95, PLAYER, 0.25, 0.6, 0.55);
      const ang = ((prog.start.angle || 0) * Math.PI) / 180;
      c.save();
      c.translate(x, y);
      c.rotate(-ang);
      c.beginPath();
      c.moveTo(A * 0.95, 0);
      c.lineTo(-A * 0.62, A * 0.64);
      c.lineTo(-A * 0.22, 0);
      c.lineTo(-A * 0.62, -A * 0.64);
      c.closePath();
      c.shadowColor = col(PLAYER[0], PLAYER[1], PLAYER[2], 0.9);
      c.shadowBlur = 8;
      c.fillStyle = col(PLAYER[0], PLAYER[1], PLAYER[2]);
      c.fill();
      c.shadowBlur = 0;
      c.strokeStyle = inkC;
      c.lineWidth = 1.6;
      c.lineJoin = 'miter';
      c.stroke();
      c.restore();
    }
  }

  /* ── animation loop (~30 fps cap) ───────────────────────────────────── */
  wake() {
    this.paint(this.motion.matches ? 0 : performance.now());
    if (this.motion.matches) return;
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.lastT = -1;
    this.paint(0);
  }

  loop(t) {
    this.raf = 0;
    if (this.motion.matches) return;
    if (this.lastT < 0 || t - this.lastT >= 32) {
      this.lastT = t;
      this.paint(t);
    }
    this.raf = requestAnimationFrame(this.loop);
  }
}
