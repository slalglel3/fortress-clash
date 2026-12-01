import { TANKS } from './tanks.js';
import type { TerrainMask } from './terrain.js';
import type {
  CombatantState,
  CraterEvent,
  HazardZone,
  ItemId,
  ProjectileImpact,
  ProjectilePathPoint,
  ProjectileSeed,
  WeaponSlot,
} from './types.js';

export const GRAVITY = 460;
export const WIND_ACCEL_PER_UNIT = 18;
export const MIN_LAUNCH_SPEED = 240;
export const MAX_LAUNCH_SPEED = 1040;
export const SIM_DT = 1 / 60;
export const MAX_FLIGHT_SEC = 10.0;
const DEG2RAD = Math.PI / 180;

export function getWorldAimRad(facing: 1 | -1, aimAngleDeg: number): number {
  const clamped = Math.max(5, Math.min(85, aimAngleDeg));
  if (facing === 1) {
    return -clamped * DEG2RAD;
  }
  return -(180 - clamped) * DEG2RAD;
}

export function getMuzzleWorldPosition(tank: Pick<CombatantState, 'x' | 'y' | 'facing' | 'aimAngleDeg' | 'tankId'>): {
  x: number;
  y: number;
  rad: number;
} {
  const def = TANKS[tank.tankId];
  const rad = getWorldAimRad(tank.facing, tank.aimAngleDeg);
  const pivotX = tank.x + tank.facing * def.barrelPivotOffset.x;
  const pivotY = tank.y + def.barrelPivotOffset.y;
  return {
    x: pivotX + Math.cos(rad) * (def.barrelLength + 4),
    y: pivotY + Math.sin(rad) * (def.barrelLength + 4),
    rad,
  };
}

export function buildProjectileSeeds(
  shooter: CombatantState,
  weaponSlot: WeaponSlot,
  power: number,
  angleDeg: number,
  facing: 1 | -1,
  usedItem: ItemId | null,
  turnNumber: number,
): ProjectileSeed[] {
  const tankDef = TANKS[shooter.tankId];
  const weapon = tankDef.weapons[weaponSlot - 1];
  const isPowerUp = usedItem === 'power';
  const isDouble = usedItem === 'double';
  const isTeleport = usedItem === 'teleport';
  const clampedPower = Math.max(5, Math.min(100, power));
  const dmgScale = isPowerUp ? 1.35 : 1.0;
  const radScale = isPowerUp ? 1.35 : 1.0;

  const bursts = isDouble && !isTeleport ? 2 : 1;
  const seeds: ProjectileSeed[] = [];

  for (let b = 0; b < bursts; b++) {
    const count = isTeleport ? 1 : weapon.projectileCount;
    for (let i = 0; i < count; i++) {
      const centerIdx = (count - 1) / 2;
      const spreadOffset = (i - centerIdx) * weapon.spreadAngleDeg;
      const effAngle = Math.max(3, Math.min(88, angleDeg + spreadOffset));
      const rad = getWorldAimRad(facing, effAngle);
      const speedMul =
        count > 1 && !weapon.sequentialBurst
          ? weapon.speedMultiplier * (1 + (i - centerIdx) * 0.03)
          : weapon.speedMultiplier;
      const speed = (MIN_LAUNCH_SPEED + (clampedPower / 100) * (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED)) * speedMul;

      const pivotX = shooter.x + facing * tankDef.barrelPivotOffset.x;
      const pivotY = shooter.y + tankDef.barrelPivotOffset.y;
      const spawnX = pivotX + Math.cos(rad) * (tankDef.barrelLength + 6);
      const spawnY = pivotY + Math.sin(rad) * (tankDef.barrelLength + 6);

      const seqDelay = weapon.sequentialBurst ? i * (count >= 4 ? 0.11 : 0.22) : 0;
      const burstDelay = b * 0.42;

      seeds.push({
        id: `t${turnNumber}_s${shooter.slotIndex}_b${b}_p${i}`,
        ownerSlotIndex: shooter.slotIndex,
        tankId: shooter.tankId,
        weaponSlot,
        x: spawnX,
        y: spawnY,
        vx: Math.cos(rad) * speed,
        vy: Math.sin(rad) * speed,
        windFactor: tankDef.windFactor * weapon.windMultiplier,
        damage: isTeleport ? 0 : Math.round(weapon.damage * dmgScale),
        explosionRadius: isTeleport ? 0 : Math.round(weapon.explosionRadius * radScale),
        special: isTeleport ? 'none' : weapon.special,
        projectileVisual: isTeleport ? 'teleport' : weapon.projectileVisual,
        isTeleport,
        color: isTeleport ? '#38bdf8' : weapon.color,
        trailColor: isTeleport ? 'rgba(56, 189, 248, 0.85)' : weapon.trailColor,
        launchDelaySec: burstDelay + seqDelay,
      });
    }
  }

  return seeds;
}

export interface SimulatedFlight {
  path: ProjectilePathPoint[];
  impact: ProjectileImpact;
}

export function simulateProjectileFlight(
  seed: ProjectileSeed,
  terrain: TerrainMask,
  combatants: CombatantState[],
  wind: number,
  suddenDeath: boolean,
): SimulatedFlight {
  let x = seed.x;
  let y = seed.y;
  let vx = seed.vx;
  let vy = seed.vy;
  const path: ProjectilePathPoint[] = [{ t: 0, x, y, active: true }];

  const maxSteps = Math.floor(MAX_FLIGHT_SEC / SIM_DT);
  let hitX = x;
  let hitY = y;
  let outOfBounds = false;
  let hit = false;

  for (let step = 1; step <= maxSteps; step++) {
    const t = step * SIM_DT;

    // Homing guidance activates gently after apex (vy > 10)
    if (seed.special === 'homing' && vy > 10) {
      let bestTarget: CombatantState | null = null;
      let bestDist = 520;
      for (const c of combatants) {
        if (!c.alive || c.slotIndex === seed.ownerSlotIndex) continue;
        const owner = combatants.find((o) => o.slotIndex === seed.ownerSlotIndex);
        if (owner && owner.team === c.team) continue;
        const d = Math.hypot(c.x - x, c.y - 18 - y);
        if (d < bestDist) {
          bestDist = d;
          bestTarget = c;
        }
      }
      if (bestTarget) {
        const desiredAngle = Math.atan2(bestTarget.y - 18 - y, bestTarget.x - x);
        const curAngle = Math.atan2(vy, vx);
        let diff = desiredAngle - curAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = 1.75 * SIM_DT;
        const newAngle = curAngle + Math.max(-maxTurn, Math.min(maxTurn, diff));
        const speed = Math.hypot(vx, vy);
        vx = Math.cos(newAngle) * speed;
        vy = Math.sin(newAngle) * speed;
      }
    }

    vx += wind * WIND_ACCEL_PER_UNIT * seed.windFactor * SIM_DT;
    vy += GRAVITY * SIM_DT;

    // Sub-step 2x for fast AP shells so thin arches are never skipped
    for (let sub = 0; sub < 2; sub++) {
      x += vx * (SIM_DT * 0.5);
      y += vy * (SIM_DT * 0.5);

      if (x < -40 || x > terrain.width + 40 || y > terrain.height + 24) {
        outOfBounds = true;
        hitX = x;
        hitY = y;
        hit = true;
        break;
      }

      if (y >= 0 && terrain.isSolidWorld(x, y)) {
        hitX = x;
        hitY = y;
        hit = true;
        break;
      }

      // Check direct hit against alive tank bodies (skip shooter during first 0.08s)
      for (const c of combatants) {
        if (!c.alive) continue;
        if (c.slotIndex === seed.ownerSlotIndex && t < 0.09) continue;
        const def = TANKS[c.tankId];
        const cx = c.x;
        const cy = c.y - 16;
        if (Math.hypot(x - cx, y - cy) <= def.bodyRadius + 2) {
          hitX = x;
          hitY = y;
          hit = true;
          break;
        }
      }
      if (hit) break;
    }

    path.push({ t, x, y, active: !hit });
    if (hit) break;
  }

  if (!hit) {
    outOfBounds = true;
    hitX = x;
    hitY = y;
  }

  const impact = computeImpactResult(seed, hitX, hitY, outOfBounds, terrain, combatants, suddenDeath);
  return { path, impact };
}

function computeImpactResult(
  seed: ProjectileSeed,
  hitX: number,
  hitY: number,
  outOfBounds: boolean,
  terrain: TerrainMask,
  combatants: CombatantState[],
  suddenDeath: boolean,
): ProjectileImpact {
  if (outOfBounds) {
    return {
      projectileId: seed.id,
      x: hitX,
      y: hitY,
      outOfBounds: true,
      craters: [],
      damageEvents: [],
    };
  }

  if (seed.isTeleport) {
    const safeX = Math.max(36, Math.min(terrain.width - 36, hitX));
    const safeY = Math.max(40, Math.min(terrain.height - 20, hitY - 4));
    return {
      projectileId: seed.id,
      x: safeX,
      y: safeY,
      outOfBounds: false,
      craters: [],
      damageEvents: [],
      teleportedSlot: {
        slotIndex: seed.ownerSlotIndex,
        x: safeX,
        y: safeY,
      },
    };
  }

  const craters: CraterEvent[] = [];
  if (seed.special === 'orbital') {
    craters.push({ x: hitX, y: hitY, radius: seed.explosionRadius, shape: 'vertical_beam' });
  } else if (seed.explosionRadius > 0) {
    craters.push({ x: hitX, y: hitY, radius: seed.explosionRadius, shape: 'circle' });
  }

  const damageMultiplier = suddenDeath ? 1.5 : 1.0;
  const damageEvents: ProjectileImpact['damageEvents'] = [];

  for (const target of combatants) {
    if (!target.alive) continue;
    const def = TANKS[target.tankId];
    const tx = target.x;
    const ty = target.y - 16;

    const effRadius =
      seed.explosionRadius +
      def.bodyRadius +
      (seed.special === 'gravity' ? 56 : seed.special === 'emp_chain' ? 22 : seed.special === 'seismic' ? 14 : 6);
    let dist = Math.hypot(tx - hitX, ty - hitY);

    // Orbital laser also hits anyone in the vertical column above impact
    if (seed.special === 'orbital' && ty <= hitY && Math.abs(tx - hitX) <= seed.explosionRadius * 0.72 + def.bodyRadius) {
      dist = Math.min(dist, Math.abs(tx - hitX));
    }

    if (dist > effRadius) continue;

    const ratio = dist <= 12 ? 1.0 : Math.max(0.22, 1 - (dist - 12) / Math.max(1, effRadius - 12));
    const dmg = Math.max(12, Math.round(seed.damage * ratio * damageMultiplier));

    let knockbackX = 0;
    let knockbackY = 0;
    if (seed.special === 'gravity') {
      const dx = hitX - tx;
      const pull = Math.min(48, Math.abs(dx) * 0.65 + 16);
      knockbackX = Math.sign(dx) * pull;
      knockbackY = -12;
    } else if (seed.special === 'seismic') {
      const dx = tx - hitX;
      const dir = dx === 0 ? (target.slotIndex % 2 === 0 ? 1 : -1) : Math.sign(dx);
      knockbackX = dir * Math.round(32 * ratio);
      knockbackY = -Math.round(16 * ratio);
    } else {
      const dx = tx - hitX;
      const dir = dx === 0 ? (target.slotIndex % 2 === 0 ? 1 : -1) : Math.sign(dx);
      knockbackX = dir * Math.round(14 * ratio);
      knockbackY = -Math.round(8 * ratio);
    }

    const delayPenalty = seed.special === 'emp_chain' ? Math.round(135 * ratio) : undefined;
    const willDie = target.hp - dmg <= 0;
    damageEvents.push({
      targetSlotIndex: target.slotIndex,
      damage: dmg,
      knockbackX,
      knockbackY,
      delayPenalty,
      killed: willDie,
      deathReason: willDie ? 'hp' : undefined,
    });
  }

  let hazardCreated: HazardZone | undefined;
  if (seed.special === 'hazard' || seed.special === 'napalm') {
    hazardCreated = {
      id: `haz_${seed.id}`,
      x: hitX,
      y: hitY,
      radius: Math.round(seed.explosionRadius * 1.15),
      damagePerTurn: Math.round((seed.special === 'napalm' ? 82 : 75) * damageMultiplier),
      turnsRemaining: 3,
      ownerSlotIndex: seed.ownerSlotIndex,
      color: seed.special === 'napalm' ? '#f97316' : '#22c55e',
    };
  }

  return {
    projectileId: seed.id,
    x: hitX,
    y: hitY,
    outOfBounds: false,
    craters,
    damageEvents,
    hazardCreated,
  };
}
