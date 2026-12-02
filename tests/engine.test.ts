import { describe, expect, it } from 'vitest';
import { computeAiTurnPlan } from '../src/engine/ai.js';
import { FortressMatch } from '../src/engine/gameEngine.js';
import { simulateProjectileFlight } from '../src/engine/physics.js';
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
});
