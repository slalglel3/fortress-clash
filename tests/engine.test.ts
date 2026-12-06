import { describe, expect, it } from 'vitest';
import { computeAiTurnPlan } from '../src/engine/ai.js';
import { FortressMatch } from '../src/engine/gameEngine.js';
import { buildProjectileSeeds, SIM_DT, simulateProjectileFlight } from '../src/engine/physics.js';
import { SLOT_COLORS, TANK_LIST, TANKS } from '../src/engine/tanks.js';
import { TerrainMask } from '../src/engine/terrain.js';
import type { CombatantConfig, MapId } from '../src/engine/types.js';

function makeCombatants(count: number, aiCount = count - 1): CombatantConfig[] {
  return Array.from({ length: count }, (_, i) => ({
    slotIndex: i,
    id: `p_${i}`,
    name: i < count - aiCount ? `Player ${i + 1}` : `Bot ${i + 1}`,
    kind: i < count - aiCount ? 'human' : 'ai',
    aiDifficulty: 'normal',
    tankId: TANK_LIST[i % TANK_LIST.length].id,
    team: i % 2,
    color: SLOT_COLORS[i % SLOT_COLORS.length],
  }));
}

describe('TerrainMask & 8-player Spawns', () => {
  it.each(['sky_citadel', 'volcano', 'sunset_canyon'] as MapId[])(
    'spawns 8 distinct grounded tanks on %s',
    (mapId) => {
      const terrain = new TerrainMask(mapId, 424242);
      const spawns = terrain.findSpawnPositions(8);
      expect(spawns).toHaveLength(8);

      for (let i = 0; i < spawns.length; i++) {
        const s = spawns[i];
        expect(s.x).toBeGreaterThan(80);
        expect(s.x).toBeLessThan(terrain.width - 80);
        expect(terrain.isSolidWorld(s.x, s.y + 8)).toBe(true);
        for (let j = i + 1; j < spawns.length; j++) {
          expect(Math.abs(s.x - spawns[j].x)).toBeGreaterThan(40);
        }
      }
    },
  );

  it('carves craters and triggers bungee fall when ground beneath tank disappears', () => {
    const match = new FortressMatch({
      seed: 10101,
      mapId: 'sky_citadel',
      teamMode: 'ffa',
      combatants: makeCombatants(4, 3),
    });

    const target = match.combatants[1];
    // Carve deep column beneath target tank down to abyss
    for (let y = target.y - 10; y < match.terrain.height + 20; y += 28) {
      match.terrain.carveCrater({ x: target.x, y, radius: 52, shape: 'circle' });
    }
    expect(match.terrain.findSurfaceBelow(target.x, target.y - 4)).toBeNull();

    // Active tank fires harmlessly away; settling phase checks all tanks and bungees target
    const active = match.getActiveCombatant()!;
    const res = match.fireActiveTank(active.slotIndex, {
      power: 15,
      angleDeg: 85,
      facing: active.facing,
      weaponSlot: 1,
    });
    expect(res).not.toBeNull();
    expect(target.alive).toBe(false);
    expect(target.deathReason).toBe('bungee');
  });
});

describe('FortressMatch Combat, Weapons & Items', () => {
  it('supports 8 combatants in team battle and advances delay turn queue', () => {
    const match = new FortressMatch({
      seed: 7777,
      mapId: 'volcano',
      teamMode: 'teams2',
      combatants: makeCombatants(8, 6),
    });

    expect(match.combatants).toHaveLength(8);
    expect(match.phase).toBe('aiming');
    const first = match.getActiveCombatant()!;
    expect(first.alive).toBe(true);

    // Move active tank slightly
    const moved = match.moveActiveTank(first.slotIndex, 1, 0.08);
    expect(moved).toBe(true);
    expect(first.fuel).toBeLessThan(first.fuelMax);

    // Use repair after taking damage
    first.hp -= 300;
    const prevHp = first.hp;
    expect(match.useItem(first.slotIndex, 'repair').ok).toBe(true);
    expect(first.hp).toBe(prevHp + 240);

    // Second item on same turn blocked
    expect(match.useItem(first.slotIndex, 'power').ok).toBe(false);

    // Fire weapon
    const res = match.fireActiveTank(first.slotIndex, {
      power: 62,
      angleDeg: 48,
      facing: first.facing,
      weaponSlot: 1,
    });
    expect(res).not.toBeNull();
    expect(res!.projectiles.length).toBeGreaterThanOrEqual(1);
    expect(match.turnNumber).toBe(2);
    expect(match.getActiveCombatant()).not.toBeNull();
  });

  it('handles double fire and teleport item properly', () => {
    const match = new FortressMatch({
      seed: 9999,
      mapId: 'sunset_canyon',
      teamMode: 'ffa',
      combatants: makeCombatants(2, 1),
    });

    const shooter = match.getActiveCombatant()!;
    expect(match.useItem(shooter.slotIndex, 'double').ok).toBe(true);
    const resDouble = match.fireActiveTank(shooter.slotIndex, {
      power: 45,
      angleDeg: 55,
      facing: shooter.facing,
      weaponSlot: 1,
    });
    expect(resDouble!.projectiles.length).toBeGreaterThanOrEqual(2);

    const next = match.getActiveCombatant()!;
    const oldX = next.x;
    expect(match.useItem(next.slotIndex, 'teleport').ok).toBe(true);
    const resTp = match.fireActiveTank(next.slotIndex, {
      power: 40,
      angleDeg: 55,
      facing: next.facing,
      weaponSlot: 1,
    });
    expect(resTp!.impacts[0].teleportedSlot).toBeDefined();
    expect(next.x).not.toBe(oldX);
  });

  it('simulates trajectory deterministically between identical runs', () => {
    const matchA = new FortressMatch({
      seed: 54321,
      mapId: 'sky_citadel',
      teamMode: 'ffa',
      combatants: makeCombatants(4, 3),
    });
    const matchB = new FortressMatch({
      seed: 54321,
      mapId: 'sky_citadel',
      teamMode: 'ffa',
      combatants: makeCombatants(4, 3),
    });

    const shooterA = matchA.getActiveCombatant()!;
    const resA = matchA.fireActiveTank(shooterA.slotIndex, {
      power: 55,
      angleDeg: 45,
      facing: 1,
      weaponSlot: 2,
    })!;
    const shooterB = matchB.getActiveCombatant()!;
    const resB = matchB.fireActiveTank(shooterB.slotIndex, {
      power: 55,
      angleDeg: 45,
      facing: 1,
      weaponSlot: 2,
    })!;

    expect(resA.impacts).toEqual(resB.impacts);
    expect(matchA.getSnapshot().combatants).toEqual(matchB.getSnapshot().combatants);
  });

  it('runs an 8-AI match with AI solver to completion without deadlocks', () => {
    const match = new FortressMatch({
      seed: 123456,
      mapId: 'volcano',
      teamMode: 'teams2',
      combatants: makeCombatants(8, 8).map((c) => ({ ...c, aiDifficulty: 'hard' })),
    });

    let safety = 0;
    while (match.phase !== 'gameover' && safety < 140) {
      const active = match.getActiveCombatant()!;
      const plan = computeAiTurnPlan(match, active.slotIndex);
      if (plan.useItem) {
        match.useItem(active.slotIndex, plan.useItem);
      }
      if (plan.moveDir !== 0 && plan.moveSteps > 0) {
        for (let i = 0; i < plan.moveSteps; i++) {
          match.moveActiveTank(active.slotIndex, plan.moveDir, 0.05);
        }
      }
      if (match.phase === 'gameover') break;
      match.fireActiveTank(active.slotIndex, {
        power: plan.power,
        angleDeg: plan.angleDeg,
        facing: plan.facing,
        weaponSlot: plan.weaponSlot,
      });
      safety++;
    }

    expect(match.phase).toBe('gameover');
    expect(match.winnerLabel).toBeTruthy();
    expect(simulateProjectileFlight).toBeTypeOf('function');
  });

  it('registers all 12 custom tanks including 스펙터 and distinct specials', () => {
    expect(TANK_LIST).toHaveLength(12);
    expect(TANKS.spectre.name).toBe('스펙터');
    expect(TANKS.cyclone.weapons[1].projectileCount).toBe(5);
    expect(TANKS.cyclone.weapons[1].special).toBe('gatling_rain');
    expect(TANKS.bolt.weapons[1].special).toBe('emp_chain');
    expect(TANKS.phoenix.weapons[1].special).toBe('napalm');
    expect(TANKS.hammer.weapons[1].special).toBe('seismic');
    expect(TANKS.hammer.weapons[1].explosionRadius).toBeGreaterThanOrEqual(70);
    for (const tank of TANK_LIST) {
      expect(tank.weapons).toHaveLength(2);
      expect(tank.weapons[0].projectileVisual).toBeTruthy();
      expect(tank.weapons[1].projectileVisual).toBeTruthy();
    }
  });

  it('supports close-range 1% power fire hitting adjacent distances cleanly', () => {
    const match = new FortressMatch({
      seed: 31415,
      mapId: 'sky_citadel',
      teamMode: 'ffa',
      combatants: makeCombatants(2, 1),
    });
    const shooter = match.getActiveCombatant()!;
    const resLow = match.fireActiveTank(shooter.slotIndex, {
      power: 1,
      angleDeg: 45,
      facing: shooter.facing,
      weaponSlot: 1,
    })!;
    expect(resLow.power).toBe(1);
    const travel = Math.hypot(resLow.impacts[0].x - shooter.x, resLow.impacts[0].y - shooter.y);
    expect(travel).toBeLessThan(90);
  });

  it('ensures tactical tradeoffs between weapon 1 and 2 across all 12 tanks', () => {
    for (const tank of TANK_LIST) {
      const [w1, w2] = tank.weapons;
      expect(w2.special).not.toBe('none');
      const total1 = w1.damage * w1.projectileCount;
      const total2 = w2.damage * w2.projectileCount;
      if (w2.special === 'crossover' || w2.special === 'gatling_rain') {
        expect(total2).toBeGreaterThan(total1);
        expect(w2.explosionRadius).toBeLessThan(w1.explosionRadius);
        expect(w2.spreadAngleDeg).toBeGreaterThanOrEqual(4.8);
      } else {
        expect(total1).toBeGreaterThan(total2);
      }
    }
  });

  it('executes crossover flight, emp chain spark, and non-stacking hazard ticks', () => {
    const match = new FortressMatch({
      seed: 2026,
      mapId: 'volcano',
      teamMode: 'ffa',
      combatants: [
        { slotIndex: 0, id: 'g', name: 'Grizzly', kind: 'human', aiDifficulty: 'normal', tankId: 'grizzly', team: 0, color: '#f97316' },
        { slotIndex: 1, id: 'b', name: 'Bolt', kind: 'ai', aiDifficulty: 'normal', tankId: 'bolt', team: 1, color: '#eab308' },
        { slotIndex: 2, id: 's', name: 'Spectre', kind: 'ai', aiDifficulty: 'normal', tankId: 'spectre', team: 2, color: '#94a3b8' },
      ],
    });

    // 1) Grizzly crossover generates 3 shells with [-1, 0, 1] crossSigns whose paths cross mid-flight
    const grizzly = match.combatants[0];
    grizzly.x = 500;
    grizzly.y = 280;
    const seeds = buildProjectileSeeds(grizzly, 2, 70, 50, 1, null, 1);
    expect(seeds).toHaveLength(3);
    expect(seeds.map((s) => s.crossSign)).toEqual([-1, 0, 1]);
    expect(TANKS.grizzly.weapons[1].special).toBe('crossover');
    const paths = seeds.map((s) => simulateProjectileFlight(s, match.terrain, match.combatants, 0, false).path);
    const minLen = Math.min(paths[0].length, paths[2].length);
    expect(minLen).toBeGreaterThan(60);
    // At t = 0.25s (step 15) shell 0 & 2 diverge; after crossover (~0.75s = step 45 -> step 60 = 1.0s) their Y-order flips!
    const earlyDiff = paths[0][15].y - paths[2][15].y;
    const laterDiff = paths[0][58].y - paths[2][58].y;
    expect(earlyDiff * laterDiff).toBeLessThan(0);

    // 2) EMP chain sparks from primary victim to nearby enemy within 220px
    const bolt = match.combatants[1];
    const victimA = match.combatants[0];
    const victimB = match.combatants[2];
    victimA.x = 900;
    victimA.y = match.terrain.findSurfaceBelow(900, 120) ?? 500;
    victimB.x = 1040;
    victimB.y = match.terrain.findSurfaceBelow(1040, 120) ?? 500;
    const empSeed = buildProjectileSeeds(bolt, 2, 10, 45, 1, null, 2)[0];
    empSeed.x = victimA.x;
    empSeed.y = victimA.y - 16;
    empSeed.vx = 10;
    empSeed.vy = 0;
    const empFlight = simulateProjectileFlight(empSeed, match.terrain, match.combatants, 0, false);
    expect(empFlight.impact.damageEvents.length).toBeGreaterThanOrEqual(2);
    const chainedEvent = empFlight.impact.damageEvents.find((e) => e.targetSlotIndex === victimB.slotIndex);
    expect(chainedEvent).toBeDefined();
    expect(chainedEvent!.delayPenalty).toBe(115);

    // 3) Overlapping hazards apply only the single strongest tick per tank per turn
    const hpBefore = victimA.hp;
    match.hazards.push(
      { id: 'h1', x: victimA.x, y: victimA.y - 14, radius: 50, damagePerTurn: 55, turnsRemaining: 2, ownerSlotIndex: 1, color: '#22c55e' },
      { id: 'h2', x: victimA.x + 4, y: victimA.y - 14, radius: 50, damagePerTurn: 55, turnsRemaining: 2, ownerSlotIndex: 1, color: '#22c55e' },
    );
    match.activeSlotIndex = victimB.slotIndex;
    match.phase = 'aiming';
    match.passTurn(victimB.slotIndex);
    expect(hpBefore - victimA.hp).toBe(55);
  });

  it('enforces tank climbAngleDeg and blocks 90+ degree walls and overhangs', () => {
    const match = new FortressMatch({
      seed: 1212,
      mapId: 'sky_citadel',
      teamMode: 'ffa',
      combatants: [
        { slotIndex: 0, id: 'h', name: 'Hammer', kind: 'human', aiDifficulty: 'normal', tankId: 'hammer', team: 0, color: '#38bdf8' },
        { slotIndex: 1, id: 'k', name: 'Gecko', kind: 'human', aiDifficulty: 'normal', tankId: 'gecko', team: 1, color: '#65a30d' },
      ],
    });

    // Clear test arena cells and carve controlled slopes: flat floor at y=600, 58deg ramp (x=420..460), 90deg vertical cliff at x=600
    const t = match.terrain;
    t.cells.fill(0);
    for (let cx = 0; cx < t.cols; cx++) {
      const wx = cx * t.cellSize;
      let surfaceY = 600;
      if (wx >= 420 && wx <= 460) {
        surfaceY = 600 - Math.round((wx - 420) * Math.tan((58 * Math.PI) / 180));
      } else if (wx > 460 && wx < 600) {
        surfaceY = 600 - Math.round(40 * Math.tan((58 * Math.PI) / 180));
      } else if (wx >= 600) {
        surfaceY = 440; // 90-degree vertical wall!
      }
      const topCy = Math.max(0, Math.floor(surfaceY / t.cellSize));
      for (let cy = topCy; cy < t.rows; cy++) {
        t.cells[cy * t.cols + cx] = 1;
      }
    }

    // 1) 58deg slope: Hammer (climbAngleDeg=44) must be blocked; Gecko (climbAngleDeg=72) must climb cleanly
    const hammer = match.combatants[0];
    hammer.x = 414;
    hammer.y = 600;
    hammer.fuel = hammer.fuelMax;
    match.activeSlotIndex = hammer.slotIndex;
    match.phase = 'aiming';
    for (let i = 0; i < 12; i++) {
      match.moveActiveTank(hammer.slotIndex, 1, 0.05);
    }
    expect(hammer.x).toBeLessThan(430);

    const gecko = match.combatants[1];
    gecko.x = 414;
    gecko.y = 600;
    gecko.fuel = gecko.fuelMax;
    match.activeSlotIndex = gecko.slotIndex;
    for (let i = 0; i < 20; i++) {
      match.moveActiveTank(gecko.slotIndex, 1, 0.05);
    }
    expect(gecko.x).toBeGreaterThan(460);
    expect(gecko.y).toBeLessThan(550);

    // 2) 90-degree vertical wall at x=600: even Gecko (72deg) must be stopped dead before x=600
    gecko.x = 592;
    gecko.y = 600 - Math.round(40 * Math.tan((58 * Math.PI) / 180));
    gecko.fuel = gecko.fuelMax;
    for (let i = 0; i < 15; i++) {
      match.moveActiveTank(gecko.slotIndex, 1, 0.05);
    }
    expect(gecko.x).toBeLessThan(600);
  });

  it('rolls smoothly over small pebbles <= 12px despite steep local cell edges', () => {
    const match = new FortressMatch({
      seed: 3030,
      mapId: 'sky_citadel',
      teamMode: 'ffa',
      combatants: [
        { slotIndex: 0, id: 'h', name: 'Hammer', kind: 'human', aiDifficulty: 'normal', tankId: 'hammer', team: 0, color: '#38bdf8' },
        { slotIndex: 1, id: 'v', name: 'Venom', kind: 'ai', aiDifficulty: 'normal', tankId: 'venom', team: 1, color: '#84cc16' },
      ],
    });

    const t = match.terrain;
    t.cells.fill(0);
    for (let cx = 0; cx < t.cols; cx++) {
      const wx = cx * t.cellSize;
      // Flat floor at y=600 with a sharp 90deg 10px tall, 12px wide pebble at x=450..462
      const surfaceY = wx >= 450 && wx <= 462 ? 590 : 600;
      const topCy = Math.floor(surfaceY / t.cellSize);
      for (let cy = topCy; cy < t.rows; cy++) {
        t.cells[cy * t.cols + cx] = 1;
      }
    }

    const hammer = match.combatants[0]; // lowest climbAngleDeg = 44
    hammer.x = 434;
    hammer.y = 600;
    hammer.fuel = hammer.fuelMax;
    match.activeSlotIndex = hammer.slotIndex;
    match.phase = 'aiming';

    let climbedBump = false;
    for (let i = 0; i < 20; i++) {
      match.moveActiveTank(hammer.slotIndex, 1, 0.05);
      if (hammer.y <= 590) climbedBump = true;
    }
    expect(climbedBump).toBe(true);
    expect(hammer.x).toBeGreaterThan(470);
    expect(hammer.y).toBe(600);
  });

  it('guides homing missiles consistently on close passes without curving from far outside seeker range', () => {
    const match = new FortressMatch({
      seed: 4040,
      mapId: 'sky_citadel',
      teamMode: 'ffa',
      combatants: [
        { slotIndex: 0, id: 's', name: 'Spectre', kind: 'human', aiDifficulty: 'normal', tankId: 'spectre', team: 0, color: '#94a3b8' },
        { slotIndex: 1, id: 't', name: 'Titan', kind: 'ai', aiDifficulty: 'normal', tankId: 'titan', team: 1, color: '#3b82f6' },
      ],
    });

    const t = match.terrain;
    t.cells.fill(0);
    for (let cx = 0; cx < t.cols; cx++) {
      for (let cy = Math.floor(700 / t.cellSize); cy < t.rows; cy++) {
        t.cells[cy * t.cols + cx] = 1;
      }
    }

    const shooter = match.combatants[0];
    const target = match.combatants[1];
    shooter.x = 400;
    shooter.y = 700;

    // 1) Find ballistic landing point of a medium-high shot, then place target slightly off-path (90px short/above)
    const testSeed = buildProjectileSeeds(shooter, 2, 58, 52, 1, null, 1)[0];
    const farTargetOff = { ...target, x: 1850, y: 700 };
    const ballisticFlight = simulateProjectileFlight(testSeed, t, [shooter, farTargetOff], 0, false);

    // Target 95px before ballistic landing point -> well inside 250px seeker envelope, even at high speed
    const nearTarget = { ...target, x: ballisticFlight.impact.x - 95, y: 700 };
    const homingHitFlight = simulateProjectileFlight(testSeed, t, [shooter, nearTarget], 0, false);
    expect(homingHitFlight.impact.damageEvents.some((d) => d.targetSlotIndex === nearTarget.slotIndex)).toBe(true);
    expect(Math.abs(homingHitFlight.impact.x - nearTarget.x)).toBeLessThan(36);

    // 2) Ultra-close flyby: place enemy just 45px past/above high-speed low arc -> still hooks cleanly instead of overshooting
    const fastLowSeed = buildProjectileSeeds(shooter, 2, 74, 24, 1, null, 2)[0];
    const farAway = { ...target, x: 1950, y: 700 };
    const fastBallistic = simulateProjectileFlight(fastLowSeed, t, [shooter, farAway], 0, false);
    const flybyPoint = fastBallistic.path[Math.floor(fastBallistic.path.length * 0.65)];
    const closeFlybyTarget = { ...target, x: flybyPoint.x, y: flybyPoint.y + 62 };
    const flybyFlight = simulateProjectileFlight(fastLowSeed, t, [shooter, closeFlybyTarget], 0, false);
    expect(flybyFlight.impact.damageEvents.some((d) => d.targetSlotIndex === closeFlybyTarget.slotIndex)).toBe(true);

    // 3) Target well outside 250px seeker envelope (340px away from entire path) -> stays pure ballistic
    const distantTarget = { ...target, x: ballisticFlight.impact.x + 340, y: 700 };
    const unbentFlight = simulateProjectileFlight(testSeed, t, [shooter, distantTarget], 0, false);
    expect(Math.abs(unbentFlight.impact.x - ballisticFlight.impact.x)).toBeLessThan(1.0);
  });

  it('prevents high-speed shell tunneling through ultra-thin 4px terrain walls and wall-pressed barrels', () => {
    const match = new FortressMatch({
      seed: 5050,
      mapId: 'sky_citadel',
      teamMode: 'ffa',
      combatants: [
        { slotIndex: 0, id: 'g', name: 'Gauss', kind: 'human', aiDifficulty: 'normal', tankId: 'gauss', team: 0, color: '#a855f7' },
        { slotIndex: 1, id: 't', name: 'Titan', kind: 'ai', aiDifficulty: 'normal', tankId: 'titan', team: 1, color: '#3b82f6' },
      ],
    });

    const t = match.terrain;
    t.cells.fill(0);
    for (let cx = 0; cx < t.cols; cx++) {
      const wx = cx * t.cellSize;
      // Flat floor at y=700, plus an ultra-thin 4px (2-cell) wall at x=760..763 rising up to y=300
      const topY = wx >= 760 && wx <= 762 ? 300 : 700;
      for (let cy = Math.floor(topY / t.cellSize); cy < t.rows; cy++) {
        t.cells[cy * t.cols + cx] = 1;
      }
    }

    // 1) Fire max-power (100%) fastest projectile (Gauss 1.22x speed) horizontally at the 4px thin wall
    const gauss = match.combatants[0];
    gauss.x = 500;
    gauss.y = 700;
    const maxSpeedSeed = buildProjectileSeeds(gauss, 1, 100, 12, 1, null, 1)[0];
    const flight = simulateProjectileFlight(maxSpeedSeed, t, match.combatants, 0, false);
    expect(flight.impact.outOfBounds).toBe(false);
    expect(flight.impact.x).toBeGreaterThanOrEqual(758);
    expect(flight.impact.x).toBeLessThanOrEqual(766);

    // 2) Tank pressed directly against a 12px thin wall so its barrel tip extends past it -> must detonate on the wall
    for (let cx = Math.floor(520 / t.cellSize); cx <= Math.floor(530 / t.cellSize); cx++) {
      for (let cy = Math.floor(620 / t.cellSize); cy < t.rows; cy++) {
        t.cells[cy * t.cols + cx] = 1;
      }
    }
    gauss.x = 508;
    gauss.y = 700;
    gauss.facing = 1;
    const pressedSeed = buildProjectileSeeds(gauss, 1, 80, 5, 1, null, 2)[0];
    expect(pressedSeed.x).toBeGreaterThan(530); // muzzle tip is physically past the wall!
    const barrelHit = simulateProjectileFlight(pressedSeed, t, match.combatants, 0, false);
    expect(barrelHit.impact.x).toBeGreaterThanOrEqual(518);
    expect(barrelHit.impact.x).toBeLessThanOrEqual(534);
  });

  it('defers HP reduction, craters, and gameover strictly until live projectile collision & post-impact settling', () => {
    const match = new FortressMatch({
      mapId: 'sky_citadel',
      combatants: makeCombatants(2, 1),
      seed: 101,
    });
    const shooter = match.combatants[match.activeSlotIndex];
    const target = match.combatants.find((c) => c.slotIndex !== shooter.slotIndex)!;

    // Flatten a clean bridge between shooter and target at moderate distance (~380px)
    const t = match.terrain;
    const flatY = 660;
    for (let cx = 0; cx < t.cols; cx++) {
      for (let cy = 0; cy < t.rows; cy++) {
        t.cells[cy * t.cols + cx] = cy * t.cellSize >= flatY ? 1 : 0;
      }
    }
    shooter.x = 500;
    shooter.y = flatY;
    shooter.facing = 1;
    shooter.aimAngleDeg = 45;
    target.x = 880;
    target.y = flatY;
    target.hp = 80; // low enough to die on hit
    match.wind = 0;

    // Aim cleanly onto target using a direct shot probe or physics flight, then launch live
    const seedProbe = buildProjectileSeeds(shooter, 1, 56, 45, 1, null, 1)[0];
    const preview = simulateProjectileFlight(seedProbe, t, match.combatants, 0, false);
    // Re-position target cleanly on the impact X so it's a guaranteed lethal direct hit
    target.x = preview.impact.x;
    target.y = flatY;

    const launch = match.beginFire(shooter.slotIndex, {
      power: 56,
      angleDeg: 45,
      facing: 1,
      weaponSlot: 1,
    });
    expect(launch).not.toBeNull();
    expect(match.phase).toBe('resolving');

    // Immediately upon firing: zero pre-calculated HP drop, craters, or gameover!
    expect(target.hp).toBe(80);
    expect(target.alive).toBe(true);
    expect(match.terrain.craters.length).toBe(0);
    expect((match.phase as string)).not.toBe('gameover');

    // Mid-flight step (after 5 ticks, still in the air): HP and terrain remain untouched
    let impacted = false;
    let settled = false;
    for (let i = 0; i < 6; i++) {
      const step = match.stepSimulation(SIM_DT);
      if (step.events.some((e) => e.kind === 'impact')) impacted = true;
      if (step.turnFinished) settled = true;
    }
    expect(impacted).toBe(false);
    expect(settled).toBe(false);
    expect(target.hp).toBe(80);
    expect(target.alive).toBe(true);
    expect(match.terrain.craters.length).toBe(0);
    expect(match.getLiveProjectiles().length).toBe(1);

    // Step until actual impact occurs
    let impactTickEvents = 0;
    for (let guard = 0; guard < 360 && !impacted; guard++) {
      const step = match.stepSimulation(SIM_DT);
      for (const ev of step.events) {
        if (ev.kind === 'impact') {
          impacted = true;
          impactTickEvents += 1;
        }
      }
    }
    expect(impacted).toBe(true);
    expect(impactTickEvents).toBe(1);
    expect(target.hp).toBe(0);
    expect(target.alive).toBe(false);
    expect(match.terrain.craters.length).toBe(1);
    // Victory modal / gameover must wait for post-impact hold rather than triggering prematurely
    expect(match.phase).toBe('resolving');

    // Step through post-impact settling until turn finishes -> only now transitions to gameover
    for (let guard = 0; guard < 240 && !settled; guard++) {
      const step = match.stepSimulation(SIM_DT);
      if (step.turnFinished) settled = true;
    }
    expect(settled).toBe(true);
    expect(match.phase).toBe('gameover');
    expect(match.winnerTeam).toBe(shooter.team);
  });

  it('allows waiting players to pre-aim angle/facing/weapon out of turn while blocking move and items', () => {
    const match = new FortressMatch({
      mapId: 'sky_citadel',
      combatants: makeCombatants(2, 1),
      seed: 202,
    });
    const activeSlot = match.activeSlotIndex;
    const waitingSlot = match.combatants.find((c) => c.slotIndex !== activeSlot)!.slotIndex;
    const waiting = match.combatants[waitingSlot];
    const startX = waiting.x;

    // Out-of-turn pre-aim must succeed without altering the active tank
    const activeBefore = { ...match.combatants[activeSlot] };
    expect(match.setAim(waitingSlot, { aimAngleDeg: 67, facing: -1, weaponSlot: 2 })).toBe(true);
    expect(waiting.aimAngleDeg).toBe(67);
    expect(waiting.facing).toBe(-1);
    expect(waiting.selectedWeapon).toBe(2);
    expect(match.combatants[activeSlot].aimAngleDeg).toBe(activeBefore.aimAngleDeg);
    expect(match.combatants[activeSlot].selectedWeapon).toBe(activeBefore.selectedWeapon);

    // Out-of-turn movement and consumable items remain strictly rejected
    expect(match.moveActiveTank(waitingSlot, 1, 0.1)).toBe(false);
    expect(waiting.x).toBe(startX);
    expect(match.useItem(waitingSlot, 'power').ok).toBe(false);

    // Pre-aiming also stays unlocked while shells are resolving
    match.beginFire(activeSlot, { power: 50, angleDeg: 45, facing: 1, weaponSlot: 1 });
    expect(match.phase).toBe('resolving');
    expect(match.setAim(waitingSlot, { aimAngleDeg: 72, weaponSlot: 1 })).toBe(true);
    expect(waiting.aimAngleDeg).toBe(72);
    expect(waiting.selectedWeapon).toBe(1);
  });
});
