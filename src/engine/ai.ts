import { buildProjectileSeeds, simulateProjectileFlight } from './physics.js';
import { TANKS } from './tanks.js';
import type { FortressMatch } from './gameEngine.js';
import type { AiDifficulty, CombatantState, ItemId, WeaponSlot } from './types.js';

export interface AiTurnPlan {
  moveDir: -1 | 0 | 1;
  moveSteps: number;
  useItem: ItemId | null;
  weaponSlot: WeaponSlot;
  facing: 1 | -1;
  angleDeg: number;
  power: number;
}

function dispersionForDifficulty(diff: AiDifficulty): { angleJitter: number; powerJitter: number } {
  if (diff === 'easy') return { angleJitter: 7, powerJitter: 12 };
  if (diff === 'normal') return { angleJitter: 2.5, powerJitter: 4.5 };
  return { angleJitter: 0.7, powerJitter: 1.2 };
}

export function computeAiTurnPlan(match: FortressMatch, slotIndex: number): AiTurnPlan {
  const ai = match.combatants.find((c) => c.slotIndex === slotIndex);
  if (!ai || !ai.alive) {
    return {
      moveDir: 0,
      moveSteps: 0,
      useItem: null,
      weaponSlot: 1,
      facing: 1,
      angleDeg: 45,
      power: 50,
    };
  }

  const enemies = match.combatants.filter((c) => c.alive && c.team !== ai.team);
  if (enemies.length === 0) {
    return {
      moveDir: 0,
      moveSteps: 0,
      useItem: null,
      weaponSlot: 1,
      facing: ai.facing,
      angleDeg: 45,
      power: 50,
    };
  }

  // Decide whether AI needs to move away from hazard zone or slightly reposition
  let moveDir: -1 | 0 | 1 = 0;
  let moveSteps = 0;
  const standingInHazard = match.hazards.some(
    (h) => Math.hypot(ai.x - h.x, ai.y - 14 - h.y) <= h.radius + 14,
  );
  if (standingInHazard && ai.fuel > 20) {
    moveDir = ai.x < match.terrain.width / 2 ? 1 : -1;
    moveSteps = 8;
  }

  // Pick primary target weighted by distance & low HP
  let target: CombatantState = enemies[0];
  let bestTargetScore = -Infinity;
  for (const e of enemies) {
    const dist = Math.hypot(e.x - ai.x, e.y - ai.y);
    const hpScore = (1 - e.hp / e.maxHp) * 450;
    const distScore = -dist * 0.35;
    const score = hpScore + distScore;
    if (score > bestTargetScore) {
      bestTargetScore = score;
      target = e;
    }
  }

  const facing: 1 | -1 = target.x >= ai.x ? 1 : -1;
  const tankDef = TANKS[ai.tankId];
  const weaponChoices: WeaponSlot[] = ai.aiDifficulty === 'easy' ? [1] : [1, 2];

  let bestScore = -Infinity;
  let bestAngle = 45;
  let bestPower = 55;
  let bestWeapon: WeaponSlot = 1;
  let bestDirectDist = Infinity;

  const evalShot = (weaponSlot: WeaponSlot, angle: number, power: number) => {
    const tempShooter: CombatantState = {
      ...ai,
      facing,
      aimAngleDeg: angle,
    };
    const seeds = buildProjectileSeeds(tempShooter, weaponSlot, power, angle, facing, null, match.turnNumber);
    const repSeed = seeds[Math.floor(seeds.length / 2)];
    const { impact } = simulateProjectileFlight(repSeed, match.terrain, match.combatants, match.wind, match.suddenDeath);

    if (impact.outOfBounds) return { score: -9999, distToTarget: 9999 };

    // Estimate multi-projectile coverage: spread weapons hit fewer than 100% of shells at long range
    const hitFactor =
      seeds.length <= 1
        ? 1
        : repSeed.special === 'crossover' || repSeed.special === 'gatling_rain'
          ? 1 + (seeds.length - 1) * 0.46
          : 1 + (seeds.length - 1) * 0.62;

    // Avoid self-damage unless desperate
    const selfDamage =
      impact.damageEvents.filter((d) => d.targetSlotIndex === ai.slotIndex).reduce((s, d) => s + d.damage, 0) *
      hitFactor;
    const allyDamage =
      impact.damageEvents
        .filter((d) => {
          const c = match.combatants.find((m) => m.slotIndex === d.targetSlotIndex);
          return c && c.team === ai.team && c.slotIndex !== ai.slotIndex;
        })
        .reduce((s, d) => s + d.damage, 0) * hitFactor;

    let enemyDamage = 0;
    let tacticalBonus = 0;
    for (const d of impact.damageEvents) {
      const c = match.combatants.find((m) => m.slotIndex === d.targetSlotIndex);
      if (!c || c.team === ai.team) continue;
      enemyDamage += d.damage * hitFactor * (d.killed ? 1.5 : 1);
      if (d.delayPenalty) {
        tacticalBonus += d.delayPenalty * 0.45;
      }
      if (repSeed.special === 'seismic' || repSeed.special === 'gravity') {
        tacticalBonus += 38;
      }
    }
    if (impact.hazardCreated && enemyDamage > 0) {
      tacticalBonus += impact.hazardCreated.damagePerTurn * 1.4;
    }

    const distToTarget = Math.hypot(impact.x - target.x, impact.y - (target.y - 14));
    const score = enemyDamage * 3.0 + tacticalBonus - selfDamage * 4.0 - allyDamage * 3.5 - distToTarget * 0.9;
    return { score, distToTarget };
  };

  // Coarse grid sweep over angle & power (including ultra-close shots)
  const angles = [22, 32, 42, 52, 64, 74];
  const powers = [6, 14, 24, 36, 48, 60, 74, 88];

  for (const wSlot of weaponChoices) {
    for (const ang of angles) {
      for (const pwr of powers) {
        const res = evalShot(wSlot, ang, pwr);
        if (res.score > bestScore) {
          bestScore = res.score;
          bestAngle = ang;
          bestPower = pwr;
          bestWeapon = wSlot;
          bestDirectDist = res.distToTarget;
        }
      }
    }
  }

  // Local refinement around best candidate
  for (let da = -6; da <= 6; da += 2) {
    for (let dp = -8; dp <= 8; dp += 2) {
      const ang = Math.max(8, Math.min(84, bestAngle + da));
      const pwr = Math.max(1, Math.min(100, bestPower + dp));
      const res = evalShot(bestWeapon, ang, pwr);
      if (res.score > bestScore) {
        bestScore = res.score;
        bestAngle = ang;
        bestPower = pwr;
        bestDirectDist = res.distToTarget;
      }
    }
  }

  // Decide tactical item usage
  let useItem: ItemId | null = null;
  if (ai.hp < tankDef.maxHp * 0.45 && ai.items.repair > 0) {
    useItem = 'repair';
  } else if (ai.aiDifficulty !== 'easy' && bestDirectDist < 34) {
    if (ai.items.double > 0 && (match.turnNumber + slotIndex) % 2 === 0) {
      useItem = 'double';
    } else if (ai.items.power > 0) {
      useItem = 'power';
    }
  }

  // Apply difficulty dispersion
  const { angleJitter, powerJitter } = dispersionForDifficulty(ai.aiDifficulty);
  const randA = ((Math.sin(match.turnNumber * 12.9898 + slotIndex * 78.233) * 43758.5453) % 1) * 2 - 1;
  const randP = ((Math.cos(match.turnNumber * 39.346 + slotIndex * 11.135) * 24634.6345) % 1) * 2 - 1;
  const finalAngle = Math.max(8, Math.min(84, Math.round(bestAngle + randA * angleJitter)));
  const finalPower = Math.max(1, Math.min(100, Math.round(bestPower + randP * powerJitter)));

  return {
    moveDir,
    moveSteps,
    useItem,
    weaponSlot: bestWeapon,
    facing,
    angleDeg: finalAngle,
    power: finalPower,
  };
}
