import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../src/generator.js';
import { simulateProgression, cellAt } from './helpers.mjs';

const THEMES = ['tech', 'toxic', 'brick', 'marble', 'hell'];
const SIZES = ['small', 'medium', 'large'];
const SEEDS = [3, 17, 256, 4096, 77777, 123456789, 4294967295];

test('exit is reachable and all keys reachable before their doors (keys=true)', () => {
  let count = 0;
  for (const theme of THEMES) {
    for (const size of SIZES) {
      for (const seed of SEEDS) {
        const m = generateLevel({ seed, theme, size, monsters: 'low', keys: true });
        const sim = simulateProgression(m);
        const label = `${theme}/${size}/${seed}`;
        assert.ok(m.progression.keys.length >= 1 && m.progression.keys.length <= 3, label);
        assert.ok(sim.exitReached, `exit unreachable ${label}`);
        for (const k of sim.keysReached) {
          assert.ok(k.reached, `key ${k.color} unreachable ${label}`);
        }
        assert.ok(sim.leftStartRoom, `start room locked in ${label}`);
        // Every key thing matches progression.keys and a locked door color.
        const lockColors = new Set(
          m.linedefs.filter((ld) => ld.kind === 'locked').map((ld) => ld.lock)
        );
        const keyColors = new Set(m.progression.keys.map((k) => k.color));
        assert.equal(keyColors.size, m.progression.keys.length, 'duplicate key colors');
        assert.deepEqual([...keyColors].sort(), [...lockColors].sort(), `key/door color mismatch ${label}`);
        // Key things positioned exactly where progression says
        for (const k of m.progression.keys) {
          const thing = m.things.find((t) => t.kind === 'key' && t.keyColor === k.color);
          assert.ok(thing, `missing key thing ${k.color}`);
          assert.equal(thing.x, k.x);
          assert.equal(thing.y, k.y);
          const room = m.rooms.find((r) => r.id === k.roomId);
          assert.ok(room);
          // key lies inside its room's cell rectangle
          const gx = Math.floor((k.x - m.bounds.minX) / m.cellSize);
          const gy = Math.floor((k.y - m.bounds.minY) / m.cellSize);
          assert.ok(gx >= room.gx && gx < room.gx + room.gw);
          assert.ok(gy >= room.gy && gy < room.gy + room.gh);
        }
        count++;
      }
    }
  }
  assert.equal(count, THEMES.length * SIZES.length * SEEDS.length);
});

test('keys=false: no locked doors, exit reachable, both manual and no-key layouts work', () => {
  for (const theme of THEMES) {
    for (const size of SIZES) {
      for (const seed of [5, 999, 31337]) {
        const m = generateLevel({ seed, theme, size, monsters: 'low', keys: false });
        const label = `${theme}/${size}/${seed}`;
        assert.equal(m.progression.keys.length, 0, label);
        assert.equal(m.linedefs.filter((ld) => ld.kind === 'locked').length, 0, label);
        const sim = simulateProgression(m);
        assert.ok(sim.exitReached, `exit unreachable ${label}`);
        assert.ok(sim.leftStartRoom, label);
      }
    }
  }
});

test('locked doors are meaningful: each separates start from exit when closed', () => {
  for (const theme of ['tech', 'hell']) {
    for (const size of ['small', 'medium', 'large']) {
      for (const seed of [11, 22, 333]) {
        const m = generateLevel({ seed, theme, size, monsters: 'off', keys: true });
        const { width: W, height: H, cells } = m.grid;
        const startIdx = cellAt(m, m.progression.start.x, m.progression.start.y);
        const exitRoom = m.rooms.find((r) => r.id === m.progression.exit.roomId);
        const exitIdx = (exitRoom.gy + Math.floor(exitRoom.gh / 2)) * W + exitRoom.gx + Math.floor(exitRoom.gw / 2);
        const lockSectors = new Set();
        for (const ld of m.linedefs) {
          if (ld.kind !== 'locked') continue;
          // back sidedef sector is the door sector (front is open)
          lockSectors.add(m.sidedefs[ld.back].sector);
        }
        assert.equal(lockSectors.size, m.progression.keys.length);
        for (const lockSector of lockSectors) {
          // Block every cell of this door slice; exit must become unreachable.
          const blocked = new Set();
          cells.forEach((c, i) => {
            if (c === lockSector) blocked.add(i);
          });
          assert.ok(blocked.size >= 2, `locked door ${lockSector} slice too small`);
          const seen = new Uint8Array(W * H);
          const q = [startIdx];
          seen[startIdx] = 1;
          for (let h = 0; h < q.length; h++) {
            const cur = q[h];
            const cx = cur % W;
            const cy = Math.floor(cur / W);
            for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
              const ni = ny * W + nx;
              if (blocked.has(ni) || seen[ni] || cells[ni] < 0) continue;
              seen[ni] = 1;
              q.push(ni);
            }
          }
          assert.ok(!seen[exitIdx], `locked door ${lockSector} does not gate the exit`);
        }
      }
    }
  }
});

test('start room is reachable without keys and exit room is the graph-farthest room', () => {
  for (const theme of THEMES) {
    for (const size of ['small', 'medium']) {
      const m = generateLevel({ seed: 2024, theme, size, keys: false });
      // BFS distance from the start cell to each room's nearest floor cell
      // (doors open; pillars are void, pools are open).
      const { width: W, height: H, cells } = m.grid;
      const startIdx = cellAt(m, m.progression.start.x, m.progression.start.y);
      const dist = new Int32Array(W * H).fill(-1);
      dist[startIdx] = 0;
      const q = [startIdx];
      for (let h = 0; h < q.length; h++) {
        const cur = q[h];
        const cx = cur % W;
        const cy = Math.floor(cur / W);
        for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (dist[ni] !== -1 || cells[ni] < 0) continue;
          dist[ni] = dist[cur] + 1;
          q.push(ni);
        }
      }
      const roomDist = (r) => {
        let best = Infinity;
        for (let y = r.gy; y < r.gy + r.gh; y++) {
          for (let x = r.gx; x < r.gx + r.gw; x++) {
            const d = dist[y * W + x];
            if (d >= 0 && d < best) best = d;
          }
        }
        return best;
      };
      const exitRoom = m.rooms.find((r) => r.id === m.progression.exit.roomId);
      const dExit = roomDist(exitRoom);
      assert.ok(dExit > 0);
      for (const r of m.rooms) {
        const d = roomDist(r);
        assert.ok(d <= dExit, `room ${r.id} (dist ${d}) is farther than the exit room (${dExit})`);
      }
      // start room is not the exit room
      assert.notEqual(m.progression.start.roomId, m.progression.exit.roomId);
    }
  }
});
