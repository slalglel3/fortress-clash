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
  TankDef,
  WeaponSlot,
} from './types.js';

export const GRAVITY = 460;
export const WIND_ACCEL_PER_UNIT = 18;
export const MIN_LAUNCH_SPEED = 78;
export const MAX_LAUNCH_SPEED = 1040;
export const SIM_DT = 1 / 60;
export const MAX_FLIGHT_SEC = 10.0;
export const HOMING_ACQUIRE_RADIUS = 250;
export const HOMING_DROP_RADIUS = 295;
const DEG2RAD = Math.PI / 180;

function isPointHittingTank(x: number, y: number, c: CombatantState, def: TankDef): boolean {
  const dx = x - c.x;
  const dy = y - (c.y - 15);
  const rx = def.bodyRadius + 3;
  const ry = Math.max(14, def.bodyRadius * 0.85);
  return (dx / rx) * (dx / rx) + (dy / ry) * (dy / ry) <= 1;
}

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
  const clampedPower = Math.max(1, Math.min(100, power));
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
        weapon.special === 'gatling_rain'
          ? weapon.speedMultiplier * (1 + (i % 2 === 0 ? 1 : -1) * 0.035 + (i - centerIdx) * 0.015)
          : count > 1 && !weapon.sequentialBurst && weapon.special !== 'crossover'
            ? weapon.speedMultiplier * (1 + (i - centerIdx) * 0.03)
            : weapon.speedMultiplier;
      const speed = (MIN_LAUNCH_SPEED + (clampedPower / 100) * (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED)) * speedMul;
      const crossSign: -1 | 0 | 1 | undefined =
        weapon.special === 'crossover' ? (i < centerIdx ? -1 : i > centerIdx ? 1 : 0) : undefined;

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
        crossSign,
        launchSpeed: speed,
      });
    }
  }

  return seeds;
}

export interface SimulatedFlight {
  path: ProjectilePathPoint[];
  impact: ProjectileImpact;
}

export interface ProjectileStepResult {
  launchedNow: boolean;
  impactedNow: boolean;
  impact: ProjectileImpact | null;
}

/**
 * Stateful real-time Projectile object: only knows its own kinematics and senses
 * wind, terrain, and live tank objects frame-by-frame without pre-computing match outcomes.
 */
export class ProjectileEntity {
  public readonly seed: ProjectileSeed;
  public x: number;
  public y: number;
  public vx: number;
  public vy: number;
  public ageSec = 0;
  public flightTimeSec = 0;
  public launched = false;
  public impacted = false;
  public impact: ProjectileImpact | null = null;

  private readonly initFacing: 1 | -1;
  private lockedTargetSlot: number | null = null;
  private apPenetrating = false;
  private apPenetratedPx = 0;
  private apWallCleared = false;

  constructor(seed: ProjectileSeed) {
    this.seed = seed;
    this.x = seed.x;
    this.y = seed.y;
    this.vx = seed.vx;
    this.vy = seed.vy;
    this.initFacing = seed.vx >= 0 ? 1 : -1;
  }

  private checkPointCollision(
    px: number,
    py: number,
    stepLength: number,
    elapsedSec: number,
    terrain: TerrainMask,
    combatants: CombatantState[],
  ): { hit: boolean; outOfBounds: boolean } {
    if (px < -40 || px > terrain.width + 40 || py > terrain.height + 24) {
      return { hit: true, outOfBounds: true };
    }

    const solidHere = py >= 0 && terrain.isSolidWorld(px, py);
    if (solidHere) {
      if (this.seed.special === 'ap' && !this.apWallCleared) {
        this.apPenetrating = true;
        this.apPenetratedPx += stepLength;
        if (this.apPenetratedPx >= 18) {
          return { hit: true, outOfBounds: false };
        }
      } else {
        return { hit: true, outOfBounds: false };
      }
    } else if (this.apPenetrating) {
      this.apPenetrating = false;
      this.apWallCleared = true;
    }

    for (const c of combatants) {
      if (!c.alive) continue;
      if (c.slotIndex === this.seed.ownerSlotIndex && elapsedSec < 0.09) continue;
      const def = TANKS[c.tankId];
      if (isPointHittingTank(px, py, c, def)) {
        return { hit: true, outOfBounds: false };
      }
    }

    return { hit: false, outOfBounds: false };
  }

  private sweepBarrelLaunch(terrain: TerrainMask, combatants: CombatantState[], suddenDeath: boolean): boolean {
    const owner = combatants.find((c) => c.slotIndex === this.seed.ownerSlotIndex);
    if (!owner || !owner.alive) return false;
    const ownerDef = TANKS[owner.tankId];
    const pivotX = owner.x + owner.facing * ownerDef.barrelPivotOffset.x;
    const pivotY = owner.y + ownerDef.barrelPivotOffset.y;
    const barrelDist = Math.hypot(this.seed.x - pivotX, this.seed.y - pivotY);
    if (barrelDist > ownerDef.barrelLength + 18) return false;

    const barrelSteps = Math.max(2, Math.ceil(barrelDist / 1.25));
    const stepLen = barrelDist / barrelSteps;
    for (let i = 1; i <= barrelSteps; i++) {
      const frac = i / barrelSteps;
      const bx = pivotX + (this.seed.x - pivotX) * frac;
      const by = pivotY + (this.seed.y - pivotY) * frac;
      const res = this.checkPointCollision(bx, by, stepLen, 0, terrain, combatants);
      if (res.hit) {
        this.x = bx;
        this.y = by;
        this.impacted = true;
        this.impact = computeImpactResult(
          this.seed,
          bx,
          by,
          res.outOfBounds,
          terrain,
          combatants,
          suddenDeath,
        );
        return true;
      }
    }
    return false;
  }

  private applyHomingGuidance(dt: number, combatants: CombatantState[]): number {
    const t = this.flightTimeSec;
    if (this.seed.special !== 'homing' || t < 0.24 || (this.vy <= -85 && t < 0.42)) {
      return 1;
    }

    const owner = combatants.find((c) => c.slotIndex === this.seed.ownerSlotIndex);
    const preSpeed = Math.hypot(this.vx, this.vy);
    let activeTarget: CombatantState | null = null;

    if (this.lockedTargetSlot !== null) {
      const candidate = combatants.find((c) => c.slotIndex === this.lockedTargetSlot);
      if (candidate && candidate.alive) {
        const tx = candidate.x;
        const ty = candidate.y - 16;
        const dist = Math.hypot(tx - this.x, ty - this.y);
        const dot =
          preSpeed > 1 && dist > 1
            ? ((tx - this.x) * this.vx + (ty - this.y) * this.vy) / (dist * preSpeed)
            : 1;
        if (dist <= HOMING_DROP_RADIUS && (dot >= -0.5 || dist <= 85)) {
          activeTarget = candidate;
        } else {
          this.lockedTargetSlot = null;
        }
      } else {
        this.lockedTargetSlot = null;
      }
    }

    if (!activeTarget) {
      let bestDist = HOMING_ACQUIRE_RADIUS;
      for (const c of combatants) {
        if (!c.alive || c.slotIndex === this.seed.ownerSlotIndex) continue;
        if (owner && owner.team === c.team) continue;
        const tx = c.x;
        const ty = c.y - 16;
        const d = Math.hypot(tx - this.x, ty - this.y);
        if (d > bestDist) continue;
        const dot =
          preSpeed > 1 && d > 1
            ? ((tx - this.x) * this.vx + (ty - this.y) * this.vy) / (d * preSpeed)
            : 1;
        if (dot < -0.25 && d > 75) continue;
        bestDist = d;
        activeTarget = c;
      }
      if (activeTarget) {
        this.lockedTargetSlot = activeTarget.slotIndex;
      }
    }

    if (!activeTarget) return 1;

    const tx = activeTarget.x;
    const ty = activeTarget.y - 16;
    const dist = Math.hypot(tx - this.x, ty - this.y);
    const speed = Math.hypot(this.vx, this.vy);
    if (dist <= 1 || speed <= 1) return 1;

    const desiredAngle = Math.atan2(ty - this.y, tx - this.x);
    const curAngle = Math.atan2(this.vy, this.vx);
    let diff = desiredAngle - curAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const proximity = Math.max(
      0,
      Math.min(1, (HOMING_ACQUIRE_RADIUS - dist) / (HOMING_ACQUIRE_RADIUS - 40)),
    );
    const baseTurnRate = 2.1 + 4.4 * proximity;
    const terminalTurnRate =
      dist <= 135 ? Math.min(14.0, speed / Math.max(16, dist * 0.52)) : 0;
    const maxTurn = Math.max(baseTurnRate, terminalTurnRate) * dt;
    const newAngle = curAngle + Math.max(-maxTurn, Math.min(maxTurn, diff));

    let gravScale = 1;
    const terminalFactor = dist <= 150 ? Math.min(1, (150 - dist) / 110) : 0;
    if (terminalFactor > 0) {
      gravScale = 1 - (0.45 + 0.45 * terminalFactor);
    }
    const nextSpeed =
      dist <= 150 && speed > 640 ? Math.max(640, speed - 420 * dt) : speed;

    this.vx = Math.cos(newAngle) * nextSpeed;
    this.vy = Math.sin(newAngle) * nextSpeed;
    return gravScale;
  }

  public step(
    dt: number,
    terrain: TerrainMask,
    combatants: CombatantState[],
    wind: number,
    suddenDeath: boolean,
    ignoreLaunchDelay = false,
  ): ProjectileStepResult {
    if (this.impacted) {
      return { launchedNow: false, impactedNow: false, impact: null };
    }

    if (!ignoreLaunchDelay && !this.launched) {
      if (this.ageSec + 1e-6 < this.seed.launchDelaySec) {
        this.ageSec += dt;
        return { launchedNow: false, impactedNow: false, impact: null };
      }
    }
    this.ageSec += dt;

    let launchedNow = false;
    if (!this.launched) {
      this.launched = true;
      launchedNow = true;
      if (this.sweepBarrelLaunch(terrain, combatants, suddenDeath)) {
        return { launchedNow: true, impactedNow: true, impact: this.impact };
      }
    }

    this.flightTimeSec += dt;
    const t = this.flightTimeSec;

    if (this.seed.special === 'crossover' && this.seed.crossSign && this.seed.launchSpeed) {
      const curSpd = Math.hypot(this.vx, this.vy);
      if (curSpd > 1) {
        const omega = 4.2;
        const ampAccel =
          this.initFacing * this.seed.crossSign * this.seed.launchSpeed * 0.1305 * omega * Math.sin(omega * t);
        const nx = -this.vy / curSpd;
        const ny = this.vx / curSpd;
        this.vx += nx * ampAccel * dt;
        this.vy += ny * ampAccel * dt;
      }
    }

    this.vx += wind * WIND_ACCEL_PER_UNIT * this.seed.windFactor * dt;
    const gravScale = this.applyHomingGuidance(dt, combatants);
    this.vy += GRAVITY * gravScale * dt;

    const frameDist = Math.hypot(this.vx * dt, this.vy * dt);
    const subSteps = Math.max(2, Math.ceil(frameDist / 1.25));
    const subDt = dt / subSteps;
    const subDist = frameDist / subSteps;

    for (let sub = 0; sub < subSteps; sub++) {
      this.x += this.vx * subDt;
      this.y += this.vy * subDt;
      const res = this.checkPointCollision(this.x, this.y, subDist, t, terrain, combatants);
      if (res.hit) {
        this.impacted = true;
        this.impact = computeImpactResult(
          this.seed,
          this.x,
          this.y,
          res.outOfBounds,
          terrain,
          combatants,
          suddenDeath,
        );
        return { launchedNow, impactedNow: true, impact: this.impact };
      }
    }

    if (this.flightTimeSec >= MAX_FLIGHT_SEC) {
      this.impacted = true;
      this.impact = computeImpactResult(
        this.seed,
        this.x,
        this.y,
        true,
        terrain,
        combatants,
        suddenDeath,
      );
      return { launchedNow, impactedNow: true, impact: this.impact };
    }

    return { launchedNow, impactedNow: false, impact: null };
  }
}

export function simulateProjectileFlight(
  seed: ProjectileSeed,
  terrain: TerrainMask,
  combatants: CombatantState[],
  wind: number,
  suddenDeath: boolean,
): SimulatedFlight {
  const proj = new ProjectileEntity(seed);
  const path: ProjectilePathPoint[] = [{ t: 0, x: proj.x, y: proj.y, active: true }];
  const maxSteps = Math.floor(MAX_FLIGHT_SEC / SIM_DT);

  for (let step = 1; step <= maxSteps && !proj.impacted; step++) {
    const res = proj.step(SIM_DT, terrain, combatants, wind, suddenDeath, true);
    if (step === 1 && res.impactedNow && proj.flightTimeSec === 0) {
      path[0] = { t: 0, x: proj.x, y: proj.y, active: false };
      break;
    }
    path.push({ t: proj.flightTimeSec, x: proj.x, y: proj.y, active: !proj.impacted });
    if (proj.impacted) break;
  }

  if (!proj.impact) {
    proj.impact = computeImpactResult(seed, proj.x, proj.y, true, terrain, combatants, suddenDeath);
  }
  return { path, impact: proj.impact };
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
      (seed.special === 'gravity'
        ? 38
        : seed.special === 'emp_chain'
          ? 24
          : seed.special === 'seismic'
            ? 16
            : seed.special === 'ap'
              ? 10
              : 6);
    let dist = Math.hypot(tx - hitX, ty - hitY);

    // Orbital laser pierces targets along the vertical beam column above or below impact
    if (
      seed.special === 'orbital' &&
      ty <= hitY + 220 &&
      Math.abs(tx - hitX) <= seed.explosionRadius * 0.72 + def.bodyRadius
    ) {
      dist = Math.min(dist, Math.abs(tx - hitX));
    }

    if (dist > effRadius) continue;

    const minRatio = seed.special === 'ap' ? 0.5 : 0.22;
    const ratio = dist <= 12 ? 1.0 : Math.max(minRatio, 1 - (dist - 12) / Math.max(1, effRadius - 12));
    const dmg = Math.max(12, Math.round(seed.damage * ratio * damageMultiplier));

    let knockbackX = 0;
    let knockbackY = 0;
    if (seed.special === 'gravity') {
      const dx = hitX - tx;
      const pull = Math.min(68, Math.abs(dx) * 0.78 + 20);
      knockbackX = Math.sign(dx) * pull;
      knockbackY = -14;
    } else if (seed.special === 'seismic') {
      const dx = tx - hitX;
      const dir = dx === 0 ? (target.slotIndex % 2 === 0 ? 1 : -1) : Math.sign(dx);
      knockbackX = dir * Math.round(42 * ratio);
      knockbackY = -Math.round(20 * ratio);
    } else {
      const dx = tx - hitX;
      const dir = dx === 0 ? (target.slotIndex % 2 === 0 ? 1 : -1) : Math.sign(dx);
      knockbackX = dir * Math.round(14 * ratio);
      knockbackY = -Math.round(8 * ratio);
    }

    const delayPenalty = seed.special === 'emp_chain' ? Math.round(205 * ratio) : undefined;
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

  // EMP chain spark arcs to the nearest unhit enemy within 220px of the primary victim
  if (seed.special === 'emp_chain' && damageEvents.length > 0) {
    const owner = combatants.find((c) => c.slotIndex === seed.ownerSlotIndex);
    const primaryTarget = combatants.find((c) => c.slotIndex === damageEvents[0].targetSlotIndex);
    const hitSlots = new Set(damageEvents.map((d) => d.targetSlotIndex));
    if (primaryTarget) {
      let bestChain: CombatantState | null = null;
      let bestChainDist = 220;
      for (const c of combatants) {
        if (!c.alive || hitSlots.has(c.slotIndex)) continue;
        if (owner && c.team === owner.team && c.slotIndex !== owner.slotIndex) continue;
        if (c.slotIndex === seed.ownerSlotIndex) continue;
        const d = Math.hypot(c.x - primaryTarget.x, c.y - primaryTarget.y);
        if (d < bestChainDist) {
          bestChainDist = d;
          bestChain = c;
        }
      }
      if (bestChain) {
        const chainDmg = Math.round(55 * damageMultiplier);
        const chainWillDie = bestChain.hp - chainDmg <= 0;
        damageEvents.push({
          targetSlotIndex: bestChain.slotIndex,
          damage: chainDmg,
          knockbackX: 0,
          knockbackY: -4,
          delayPenalty: 115,
          killed: chainWillDie,
          deathReason: chainWillDie ? 'hp' : undefined,
        });
      }
    }
  }

  let hazardCreated: HazardZone | undefined;
  if (seed.special === 'hazard' || seed.special === 'napalm') {
    const isNapalm = seed.special === 'napalm';
    hazardCreated = {
      id: `haz_${seed.id}`,
      x: hitX,
      y: hitY,
      radius: Math.round(seed.explosionRadius * (isNapalm ? 1.24 : 1.2)),
      damagePerTurn: Math.round((isNapalm ? 85 : 55) * damageMultiplier),
      turnsRemaining: 3,
      ownerSlotIndex: seed.ownerSlotIndex,
      color: isNapalm ? '#f97316' : '#22c55e',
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
