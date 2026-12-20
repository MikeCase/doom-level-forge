// Thing placement: player start, keys, weapons/ammo/health/armor, monsters.
// All placements live inside non-door room cells, >= 24 units from room walls,
// separated from each other, and away from the player start.

const PLAYER_THING = 1;

export const MONSTER_TYPES = {
  zombie: { type: 3004, label: 'Zombieman', tier: 0 },
  shotgunGuy: { type: 9, label: 'Shotgun guy', tier: 0 },
  imp: { type: 3001, label: 'Imp', tier: 0 },
  demon: { type: 3002, label: 'Demon', tier: 1 },
  spectre: { type: 58, label: 'Spectre', tier: 1 },
  cacodemon: { type: 3005, label: 'Cacodemon', tier: 1 },
  lostSoul: { type: 3006, label: 'Lost soul', tier: 1 },
  chaingunner: { type: 65, label: 'Chaingunner', tier: 1 },
  hellKnight: { type: 69, label: 'Hell knight', tier: 2 },
  revenant: { type: 66, label: 'Revenant', tier: 2 },
  mancubus: { type: 67, label: 'Mancubus', tier: 2 },
  arachnotron: { type: 68, label: 'Arachnotron', tier: 2 },
  baron: { type: 3003, label: 'Baron of Hell', tier: 2 },
  archvile: { type: 64, label: 'Arch-vile', tier: 2 },
  painElemental: { type: 71, label: 'Pain elemental', tier: 2 },
};

const MONSTER_TIERS_DOOM2 = [
  ['zombie', 'shotgunGuy', 'imp'],
  ['demon', 'spectre', 'cacodemon', 'lostSoul', 'chaingunner'],
  ['hellKnight', 'revenant', 'mancubus', 'arachnotron', 'baron', 'archvile', 'painElemental'],
];

// Classic roster: only things present in doom.wad / freedoom1.wad maps.
const MONSTER_TIERS_CLASSIC = [
  ['zombie', 'shotgunGuy', 'imp'],
  ['demon', 'spectre', 'cacodemon', 'lostSoul'],
  ['baron'],
];

const MONSTER_TIER_WEIGHTS_DOOM2 = {
  off: [0, 0, 0],
  low: [0.7, 0.28, 0.02],
  medium: [0.42, 0.38, 0.2],
  high: [0.24, 0.36, 0.4],
};

// Fewer heavy Barons per room on classic targets so high stays playable.
const MONSTER_TIER_WEIGHTS_CLASSIC = {
  off: [0, 0, 0],
  low: [0.62, 0.36, 0.02],
  medium: [0.4, 0.45, 0.15],
  high: [0.24, 0.46, 0.3],
};

export const KEY_THINGS = {
  blue: { type: 5, label: 'Blue keycard' },
  yellow: { type: 6, label: 'Yellow keycard' },
  red: { type: 13, label: 'Red keycard' },
};

const WEAPONS = {
  shotgun: { type: 2001, label: 'Shotgun', minTarget: 0 },
  chaingun: { type: 2002, label: 'Chaingun', minTarget: 10 },
  superShotgun: { type: 82, label: 'Super shotgun', minTarget: 16, doom2Only: true },
  rocketLauncher: { type: 2003, label: 'Rocket launcher', minTarget: 24 },
  plasmaRifle: { type: 2004, label: 'Plasma rifle', minTarget: 32 },
};

// Classic targets have no super shotgun; tune thresholds for the classic roster.
const WEAPONS_CLASSIC = {
  shotgun: { type: 2001, label: 'Shotgun', minTarget: 0 },
  chaingun: { type: 2002, label: 'Chaingun', minTarget: 10 },
  rocketLauncher: { type: 2003, label: 'Rocket launcher', minTarget: 18 },
  plasmaRifle: { type: 2004, label: 'Plasma rifle', minTarget: 26 },
};

const AMMO = {
  clip: { type: 2007, label: 'Clip', heavy: false },
  shells: { type: 2008, label: 'Shells', heavy: false },
  ammoBox: { type: 2048, label: 'Ammo box', heavy: true },
  shellsBox: { type: 2049, label: 'Box of shells', heavy: true },
  rockets: { type: 2010, label: 'Rockets', heavy: true },
  rocketsBox: { type: 2046, label: 'Box of rockets', heavy: true },
  cell: { type: 2047, label: 'Cell', heavy: true },
  cellPack: { type: 17, label: 'Cell pack', heavy: true },
};

const HEALTH = {
  stimpack: { type: 2011, label: 'Stimpack' },
  medikit: { type: 2012, label: 'Medikit' },
  healthBonus: { type: 2014, label: 'Health bonus' },
  soulsphere: { type: 2013, label: 'Soulsphere' },
  megasphere: { type: 83, label: 'Megasphere' },
};

const ARMOR = {
  armorBonus: { type: 2015, label: 'Armor bonus' },
  greenArmor: { type: 2018, label: 'Green armor' },
  blueArmor: { type: 2019, label: 'Blue armor' },
};

const OTHER = {
  backpack: { type: 8, label: 'Backpack' },
  barrel: { type: 2035, label: 'Explosive barrel' },
  radSuit: { type: 2024, label: 'Radiation suit' },
};

// Upgrade pickups eligible for sunken pools (the radiation suit makes
// looting them safe). Every pool holds at least one deliberate reward.
const REWARDS = {
  greenArmor: { type: 2018, label: 'Green armor', kind: 'armor' },
  blueArmor: { type: 2019, label: 'Blue armor', kind: 'armor' },
  soulsphere: { type: 2013, label: 'Soulsphere', kind: 'health' },
  megasphere: { type: 83, label: 'Megasphere', kind: 'health', doom2Only: true },
  backpack: { type: 8, label: 'Backpack', kind: 'item' },
  chaingun: { type: 2002, label: 'Chaingun', kind: 'weapon' },
  rocketLauncher: { type: 2003, label: 'Rocket launcher', kind: 'weapon' },
  plasmaRifle: { type: 2004, label: 'Plasma rifle', kind: 'weapon' },
  superShotgun: { type: 82, label: 'Super shotgun', kind: 'weapon', doom2Only: true },
  ammoBox: { type: 2048, label: 'Ammo box', kind: 'ammo' },
  shellsBox: { type: 2049, label: 'Box of shells', kind: 'ammo' },
  rockets: { type: 2010, label: 'Rockets', kind: 'ammo' },
  rocketsBox: { type: 2046, label: 'Box of rockets', kind: 'ammo' },
  cellPack: { type: 17, label: 'Cell pack', kind: 'ammo' },
};

const POOL_REWARDS_BASIC = [
  REWARDS.greenArmor,
  REWARDS.ammoBox,
  REWARDS.shellsBox,
  REWARDS.rockets,
  REWARDS.backpack,
];
const POOL_REWARDS_MID = [
  REWARDS.blueArmor,
  REWARDS.soulsphere,
  REWARDS.chaingun,
  REWARDS.rocketLauncher,
  REWARDS.rocketsBox,
  REWARDS.cellPack,
  REWARDS.backpack,
];
const POOL_REWARDS_HIGH = [
  REWARDS.blueArmor,
  REWARDS.soulsphere,
  REWARDS.megasphere,
  REWARDS.superShotgun,
  REWARDS.plasmaRifle,
  REWARDS.rocketLauncher,
  REWARDS.cellPack,
];

function weightedPick(rng, weights) {
  const r = rng.next();
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i];
    if (r < acc) return i;
  }
  return weights.length - 1;
}

/**
 * Place things. Returns array of thing objects (in contract shape) plus
 * the key placements for progression.
 */
export function placeThings(layout, geom, themeDef, params, rng) {
  const { rooms, roomCells, start, startRoom, keysPlan, monsterTarget, poolRooms, secretChambers } = layout;
  const poolCellsByRoom = new Map();
  for (const pr of poolRooms || []) poolCellsByRoom.set(pr.roomId, pr.cells);
  const { bounds } = geom;
  const cellSize = layout.cellSize;

  // Room rects in map units.
  const rects = rooms.map((r) => ({
    minX: bounds.minX + r.gx * cellSize,
    maxX: bounds.minX + (r.gx + r.gw) * cellSize,
    minY: bounds.minY + r.gy * cellSize,
    maxY: bounds.minY + (r.gy + r.gh) * cellSize,
  }));

  const things = [];
  function addThing(x, y, angle, type, kind, label, keyColor = null) {
    things.push({ x, y, angle, type, flags: 7, kind, label, keyColor });
  }
  addThing(start.x, start.y, start.angle, PLAYER_THING, 'player', 'Player 1 start', null);
  const playerThing = things[0];

  const MIN_SEP = 48;
  const JITTER = [-8, 0, 8];

  function positionOK(rid, x, y, minStartDist, minSep) {
    const rect = rects[rid];
    // >= 24 units from every room wall (pool cells are >= 1 cell inside)
    if (x - rect.minX < 24 || rect.maxX - x < 24) return false;
    if (y - rect.minY < 24 || rect.maxY - y < 24) return false;
    // start clearance
    if (Math.hypot(x - playerThing.x, y - playerThing.y) < minStartDist) return false;
    // separation from existing things
    for (let i = 1; i < things.length; i++) {
      const t = things[i];
      if (Math.hypot(x - t.x, y - t.y) < minSep) return false;
    }
    return true;
  }

  function tryPlace(opts) {
    const {
      roomIds,
      minStartDist = 64,
      minSep = MIN_SEP,
      attempts = 120,
      avoidRooms = [],
      allowPool = false,
    } = opts;
    const pool = (roomIds || rooms.map((r) => r.id)).filter((rid) => !avoidRooms.includes(rid));
    const allowed = pool.length ? pool : rooms.map((r) => r.id);
    for (let a = 0; a < attempts; a++) {
      const rid = rng.pick(allowed);
      if (!rects[rid]) continue;
      const safeCells = roomCells[rid];
      if (!safeCells || safeCells.length === 0) continue;
      const cellsOfRoom = allowPool && poolCellsByRoom.has(rid)
        ? safeCells.concat(poolCellsByRoom.get(rid))
        : safeCells;
      const cellIdx = rng.pick(cellsOfRoom);
      const cx = cellIdx % layout.width;
      const cy = Math.floor(cellIdx / layout.width);
      const jx = rng.pick(JITTER);
      const jy = rng.pick(JITTER);
      const x = bounds.minX + cx * cellSize + cellSize / 2 + jx;
      const y = bounds.minY + cy * cellSize + cellSize / 2 + jy;
      if (!positionOK(rid, x, y, minStartDist, minSep)) continue;
      return { x, y, roomId: rid };
    }
    return null;
  }

  // --- Keys (must be placed).
  const keys = [];
  for (const kp of keysPlan) {
    const def = KEY_THINGS[kp.color];
    let pos = tryPlace({ roomIds: [kp.roomId], minStartDist: 64, attempts: 200 });
    if (!pos) {
      // Fallback: room center cell center.
      const room = rooms[kp.roomId];
      const cx = room.gx + (room.gw >> 1);
      const cy = room.gy + (room.gh >> 1);
      pos = {
        x: bounds.minX + cx * cellSize + cellSize / 2,
        y: bounds.minY + cy * cellSize + cellSize / 2,
        roomId: kp.roomId,
      };
    }
    addThing(pos.x, pos.y, 0, def.type, 'key', def.label, kp.color);
    keys.push({ color: kp.color, x: pos.x, y: pos.y, roomId: kp.roomId });
  }

  // Fallback: scan every room cell centre with no jitter for a free spot.
  function fallbackInRoom(rid, minStartDist, minSep) {
    const rect = rects[rid];
    for (const cellIdx of roomCells[rid] || []) {
      const cx = cellIdx % layout.width;
      const cy = Math.floor(cellIdx / layout.width);
      const x = bounds.minX + cx * cellSize + cellSize / 2;
      const y = bounds.minY + cy * cellSize + cellSize / 2;
      if (x - rect.minX < 24 || rect.maxX - x < 24) continue;
      if (y - rect.minY < 24 || rect.maxY - y < 24) continue;
      if (Math.hypot(x - playerThing.x, y - playerThing.y) < minStartDist) continue;
      let ok = true;
      for (let i = 1; i < things.length; i++) {
        if (Math.hypot(x - things[i].x, y - things[i].y) < minSep) {
          ok = false;
          break;
        }
      }
      if (ok) return { x, y, roomId: rid };
    }
    const room = rooms[rid];
    const cx = room.gx + (room.gw >> 1);
    const cy = room.gy + (room.gh >> 1);
    return {
      x: bounds.minX + cx * cellSize + cellSize / 2,
      y: bounds.minY + cy * cellSize + cellSize / 2,
      roomId: rid,
    };
  }

  // --- Radiation shielding suits: one per pool room, on its safe ring
  // (roomCells exclude pool cells, so placement never lands in the liquid).
  const poolSuits = [];
  for (const pr of poolRooms || []) {
    let pos = tryPlace({ roomIds: [pr.roomId], minStartDist: 64, attempts: 220 });
    if (!pos) pos = fallbackInRoom(pr.roomId, 64, 40);
    addThing(pos.x, pos.y, 0, OTHER.radSuit.type, 'item', OTHER.radSuit.label, null);
    poolSuits.push({ roomId: pr.roomId, x: pos.x, y: pos.y });
  }

  // --- Pool rewards: every pool room gets 1-2 deliberate upgrade pickups
  // inside its pool cells (1 per pool cell at most, deterministic choice by
  // monster level and pool size). The suit on the safe ring makes looting safe.
  const classic = params.game !== 'doom2';
  const poolRewardSummary = [];
  for (const pr of poolRooms || []) {
    const cellsShuffled = rng.shuffle(pr.cells.slice());
    const want = pr.cells.length >= 3 && rng.chance(0.5) ? 2 : 1;
    let placed = 0;
    // Choose tier: high for dangerous/large pools, mid for medium, basic else.
    const useHigh = monsterTarget >= 22 || pr.cells.length >= 5;
    const useMid = !useHigh && (monsterTarget >= 10 || pr.cells.length >= 3);
    let rewardPool = useHigh ? POOL_REWARDS_HIGH : useMid ? POOL_REWARDS_MID : POOL_REWARDS_BASIC;
    if (classic) rewardPool = rewardPool.filter((r) => !r.doom2Only);
    for (const cellIdx of cellsShuffled) {
      if (placed >= want) break;
      const cx = cellIdx % layout.width;
      const cy = Math.floor(cellIdx / layout.width);
      const jx = rng.pick(JITTER);
      const jy = rng.pick(JITTER);
      const x = bounds.minX + cx * cellSize + cellSize / 2 + jx;
      const y = bounds.minY + cy * cellSize + cellSize / 2 + jy;
      if (!positionOK(pr.roomId, x, y, 64, MIN_SEP)) continue;
      const reward = rng.pick(rewardPool);
      addThing(x, y, 0, reward.type, reward.kind, reward.label, null);
      poolRewardSummary.push({ roomId: pr.roomId, sectorId: pr.sectorId, type: reward.type, label: reward.label, x, y });
      placed++;
    }
    // Guarantee: if jitter/spacing rejected every cell (only possible in a
    // crowded 1x1 pool), place one reward at the first pool cell centre.
    if (placed === 0 && pr.cells.length > 0) {
      const cellIdx = pr.cells[0];
      const cx = cellIdx % layout.width;
      const cy = Math.floor(cellIdx / layout.width);
      const x = bounds.minX + cx * cellSize + cellSize / 2;
      const y = bounds.minY + cy * cellSize + cellSize / 2;
      const reward = rng.pick(rewardPool);
      addThing(x, y, 0, reward.type, reward.kind, reward.label, null);
      poolRewardSummary.push({ roomId: pr.roomId, sectorId: pr.sectorId, type: reward.type, label: reward.label, x, y });
    }
  }

  // --- Secret chamber rewards: every hidden chamber holds one upgrade
  // pickup on a chamber cell (classic targets excluded from Doom II things).
  const secretRewards = [];
  for (const ch of secretChambers || []) {
    let rewardPool =
      monsterTarget >= 22
        ? POOL_REWARDS_HIGH
        : monsterTarget >= 10
          ? POOL_REWARDS_MID
          : POOL_REWARDS_BASIC;
    if (classic) rewardPool = rewardPool.filter((r) => !r.doom2Only);
    const cellIdx = rng.pick(ch.cells);
    const cx = cellIdx % layout.width;
    const cy = Math.floor(cellIdx / layout.width);
    const x = bounds.minX + cx * cellSize + cellSize / 2;
    const y = bounds.minY + cy * cellSize + cellSize / 2;
    const reward = rng.pick(rewardPool);
    addThing(x, y, 0, reward.type, reward.kind, reward.label, null);
    secretRewards.push({ chamberSectorId: ch.chamberSectorId, type: reward.type, label: reward.label, x, y });
  }

  // --- Weapons.
  const weaponPlan = [];
  const weaponTable = classic ? WEAPONS_CLASSIC : WEAPONS;
  for (const key of Object.keys(weaponTable)) {
    const w = weaponTable[key];
    if (monsterTarget >= w.minTarget) weaponPlan.push(w);
  }
  if (weaponPlan.length === 0) weaponPlan.push(weaponTable.shotgun);
  for (const w of weaponPlan) {
    const pos = tryPlace({ minStartDist: 96, attempts: 80, allowPool: true });
    if (pos) addThing(pos.x, pos.y, 0, w.type, 'weapon', w.label, null);
  }

  // --- Ammo.
  const ammoCount = Math.max(2, Math.round(monsterTarget * 0.4));
  const ammoPool = Object.values(AMMO);
  const lightAmmo = ammoPool.filter((a) => !a.heavy);
  const heavyAmmo = ammoPool.filter((a) => a.heavy);
  for (let i = 0; i < ammoCount; i++) {
    const useHeavy = monsterTarget >= 8 && rng.chance(i % 2 === 1 ? 0.7 : 0.3);
    const def = rng.pick(useHeavy ? heavyAmmo : lightAmmo);
    const pos = tryPlace({ minStartDist: 64, attempts: 80, allowPool: true });
    if (pos) addThing(pos.x, pos.y, 0, def.type, 'ammo', def.label, null);
  }

  // --- Health.
  const healthPlan = [];
  if (monsterTarget > 0) {
    const n = Math.max(2, Math.round(monsterTarget * 0.25));
    const pool = [HEALTH.stimpack, HEALTH.medikit, HEALTH.healthBonus];
    for (let i = 0; i < n; i++) healthPlan.push(rng.pick(pool));
    if (monsterTarget >= 14) healthPlan.push(HEALTH.soulsphere);
    if (monsterTarget >= 30) {
      if (classic) healthPlan.push(HEALTH.soulsphere);
      else healthPlan.push(HEALTH.megasphere);
    }
  } else {
    healthPlan.push(HEALTH.stimpack, HEALTH.healthBonus);
  }
  for (const def of healthPlan) {
    const pos = tryPlace({ minStartDist: 64, attempts: 80, allowPool: true });
    if (pos) addThing(pos.x, pos.y, 0, def.type, 'health', def.label, null);
  }

  // --- Armor.
  const armorPlan = [];
  {
    const n = Math.max(1, Math.round(monsterTarget * 0.12));
    const pool = [ARMOR.armorBonus, ARMOR.greenArmor];
    for (let i = 0; i < n; i++) armorPlan.push(rng.pick(pool));
    if (monsterTarget >= 18) armorPlan.push(ARMOR.blueArmor);
  }
  for (const def of armorPlan) {
    const pos = tryPlace({ minStartDist: 64, attempts: 80, allowPool: true });
    if (pos) addThing(pos.x, pos.y, 0, def.type, 'armor', def.label, null);
  }

  // --- Item: backpack when monsters are on.
  if (monsterTarget >= 12) {
    const pos = tryPlace({ minStartDist: 96, attempts: 60, allowPool: true });
    if (pos) addThing(pos.x, pos.y, 0, OTHER.backpack.type, 'item', OTHER.backpack.label, null);
  }

  // --- Decor: a couple of explosive barrels.
  {
    const n = rng.int(2, 4);
    for (let i = 0; i < n; i++) {
      const pos = tryPlace({ minStartDist: 160, attempts: 60 });
      if (pos) addThing(pos.x, pos.y, 0, OTHER.barrel.type, 'decor', OTHER.barrel.label, null);
    }
  }

  // --- Monsters.
  const tierWeights = classic ? MONSTER_TIER_WEIGHTS_CLASSIC : MONSTER_TIER_WEIGHTS_DOOM2;
  const weights = tierWeights[params.monsters] || tierWeights.medium;
  const tiers = classic ? MONSTER_TIERS_CLASSIC : MONSTER_TIERS_DOOM2;
  for (let i = 0; i < monsterTarget; i++) {
    const tier = weightedPick(rng, weights);
    const key = rng.pick(tiers[tier]);
    const def = MONSTER_TYPES[key];
    // Monsters must be >= 256 units from the player start.
    let pos = tryPlace({ minStartDist: 256, attempts: 150 });
    if (!pos) {
      // Relax separation slightly but keep the 256 start clearance.
      pos = tryPlace({ minStartDist: 256, attempts: 150, minSep: 40 });
    }
    if (!pos) continue;
    const angle = rng.int(0, 7) * 45;
    addThing(pos.x, pos.y, angle, def.type, 'monster', def.label, null);
  }

  const monsters = things.filter((t) => t.kind === 'monster').length;
  const itemCount = things.filter(
    (t) => !['player', 'monster', 'key'].includes(t.kind)
  ).length;

  return {
    things,
    progression: {
      start: { x: start.x, y: start.y, angle: start.angle, roomId: startRoom },
      exit: geom.exit,
      keys,
    },
    stats: {
      monsters,
      items: itemCount,
      keys: keys.length,
    },
  };
}
