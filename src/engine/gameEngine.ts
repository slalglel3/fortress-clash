import {
  buildProjectileSeeds,
  getMuzzleWorldPosition,
  ProjectileEntity,
  SIM_DT,
} from './physics.js';
import { ITEMS, MAPS, SLOT_COLORS, TANKS, TEAM_COLORS, TEAM_NAMES } from './tanks.js';
import { mulberry32, TerrainMask } from './terrain.js';
import type {
  CombatantConfig,
  CombatantState,
  HazardZone,
  ItemId,
  LiveProjectileView,
  MapId,
  MatchStateSnapshot,
  MatchStepEvent,
  ProjectileImpact,
  TeamMode,
  TurnLaunchPayload,
  TurnResolution,
  WeaponSlot,
} from './types.js';

export const DEFAULT_TURN_SECONDS = 25;
export const SUDDEN_DEATH_TURN = 24;

export function assignCombatantTeams(configs: CombatantConfig[], teamMode: TeamMode): CombatantConfig[] {
  const teamCount =
    teamMode === 'teams2' ? 2 : teamMode === 'teams3' ? 3 : teamMode === 'teams4' ? 4 : configs.length;
  return configs.map((cfg, idx) => {
    if (teamMode === 'ffa') {
      return {
        ...cfg,
        slotIndex: idx,
        team: idx,
        color: cfg.color || SLOT_COLORS[idx % SLOT_COLORS.length],
      };
    }
    const team = Math.max(0, Math.min(teamCount - 1, cfg.team % teamCount));
    return {
      ...cfg,
      slotIndex: idx,
      team,
      color: TEAM_COLORS[team % TEAM_COLORS.length],
    };
  });
}

export class FortressMatch {
  public readonly seed: number;
  public readonly mapId: MapId;
  public readonly teamMode: TeamMode;
  public readonly terrain: TerrainMask;
  public combatants: CombatantState[];
  public hazards: HazardZone[] = [];
  public turnNumber = 1;
  public wind: number;
  public suddenDeath = false;
  public activeSlotIndex: number | null = 0;
  public phase: 'aiming' | 'resolving' | 'gameover' = 'aiming';
  public turnTimeLeftSec = DEFAULT_TURN_SECONDS;
  public winnerTeam: number | null = null;
  public winnerLabel: string | null = null;
  public activeProjectiles: ProjectileEntity[] = [];
  private rng: () => number;
  private usedItemThisTurn = false;
  private nextEventId = 1;
  private simAccumulatorSec = 0;
  private resolvingState: {
    launch: TurnLaunchPayload;
    impacts: ProjectileImpact[];
    isPass: boolean;
    postImpactHoldSec: number;
    holdElapsedSec: number;
  } | null = null;

  public static fromSnapshot(snap: MatchStateSnapshot): FortressMatch {
    const m = Object.create(FortressMatch.prototype) as FortressMatch;
    Object.assign(m, {
      seed: snap.seed >>> 0,
      mapId: snap.mapId,
      teamMode: snap.teamMode,
      terrain: new TerrainMask(snap.mapId, snap.seed, snap.craters),
      combatants: snap.combatants.map((c) => ({ ...c, items: { ...c.items } })),
      hazards: snap.hazards.map((h) => ({ ...h })),
      turnNumber: snap.turnNumber,
      wind: snap.wind,
      suddenDeath: snap.suddenDeath,
      activeSlotIndex: snap.activeSlotIndex,
      phase: snap.phase,
      turnTimeLeftSec: snap.turnTimeLeftSec,
      winnerTeam: snap.winnerTeam,
      winnerLabel: snap.winnerLabel,
      activeProjectiles: [],
      rng: mulberry32((snap.seed >>> 0) ^ (snap.turnNumber * 0x9e3779b9)),
      usedItemThisTurn: false,
      nextEventId: 1,
      simAccumulatorSec: 0,
      resolvingState: null,
    });
    return m;
  }

  constructor(options: {
    seed: number;
    mapId: MapId;
    teamMode: TeamMode;
    combatants: CombatantConfig[];
  }) {
    this.seed = options.seed >>> 0;
    this.mapId = options.mapId;
    this.teamMode = options.teamMode;
    this.rng = mulberry32(this.seed ^ 0x51f29a13);
    this.terrain = new TerrainMask(options.mapId, this.seed);
    this.wind = this.rollWind(0);

    const normalized = assignCombatantTeams(options.combatants, options.teamMode);
    const spawns = this.terrain.findSpawnPositions(normalized.length);

    this.combatants = normalized.map((cfg, i) => {
      const def = TANKS[cfg.tankId];
      const spawn = spawns[i];
      const slopeDeg = this.terrain.computeSlopeDeg(spawn.x, spawn.y);
      return {
        ...cfg,
        x: spawn.x,
        y: spawn.y,
        vx: 0,
        vy: 0,
        facing: spawn.facing,
        aimAngleDeg: 40,
        hp: def.maxHp,
        maxHp: def.maxHp,
        alive: true,
        delay: def.baseDelay + i * 12,
        fuel: def.fuelMax,
        fuelMax: def.fuelMax,
        lastPower: null,
        items: {
          double: 1,
          power: 1,
          repair: 1,
          teleport: 1,
        },
        activeItem: null,
        selectedWeapon: 1,
        kills: 0,
        damageDealt: 0,
        slopeDeg,
      };
    });

    this.selectNextActiveCombatant();
  }

  private rollWind(prevWind: number): number {
    const delta = Math.round((this.rng() - 0.5) * 8);
    let next = prevWind + delta;
    if (this.turnNumber === 1) {
      next = Math.round((this.rng() - 0.5) * 14);
    }
    return Math.max(-12, Math.min(12, next));
  }

  public getActiveCombatant(): CombatantState | null {
    if (this.activeSlotIndex === null) return null;
    return this.combatants.find((c) => c.slotIndex === this.activeSlotIndex) ?? null;
  }

  public getTurnOrderPreview(limit = 6): CombatantState[] {
    return this.combatants
      .filter((c) => c.alive)
      .slice()
      .sort((a, b) => a.delay - b.delay || a.slotIndex - b.slotIndex)
      .slice(0, limit);
  }

  public moveActiveTank(slotIndex: number, dir: -1 | 1, dtSec: number): boolean {
    if (this.phase !== 'aiming' || this.activeSlotIndex !== slotIndex) return false;
    const tank = this.getActiveCombatant();
    if (!tank || !tank.alive) return false;

    tank.facing = dir;
    if (tank.fuel <= 0) return false;

    const def = TANKS[tank.tankId];
    const stepDx = dir * def.moveSpeed * Math.min(0.1, Math.max(0.01, dtSec));
    const stepRunPx = Math.abs(stepDx);
    const nextX = Math.max(24, Math.min(this.terrain.width - 24, tank.x + stepDx));

    // Check ground ahead respecting the tank's exact climb angle and rejecting 90+ deg walls/overhangs
    const maxClimbPx = stepRunPx * Math.tan((def.climbAngleDeg * Math.PI) / 180) + 4;
    const probe = this.terrain.findGroundedY(nextX, tank.y, maxClimbPx, def.climbAngleDeg, dir, stepRunPx);

    if (probe.grounded) {
      const movedDist = Math.hypot(nextX - tank.x, probe.y - tank.y);
      tank.x = nextX;
      tank.y = probe.y;
      tank.slopeDeg = probe.slopeDeg;
      tank.fuel = Math.max(0, tank.fuel - movedDist * 0.45);
      return true;
    }

    // Do not clip into tall walls or cave undersides when blocked uphill; allow stepping over small pebbles <= 12px
    if (
      this.terrain.isSolidWorld(nextX, Math.max(0, tank.y - 14)) ||
      this.terrain.isSolidWorld(nextX, Math.max(0, tank.y - 22))
    ) {
      return false;
    }

    // Check if there's an abyss/drop ahead (allow stepping off ledge & settling via gravity!)
    const dropSurface = this.terrain.findSurfaceBelow(nextX, Math.max(0, tank.y - 2));
    if (dropSurface === null || dropSurface > tank.y) {
      tank.x = nextX;
      tank.fuel = Math.max(0, tank.fuel - stepRunPx * 0.45);
      this.settleCombatant(tank, undefined);
      this.checkWinner();
      return true;
    }

    return false;
  }

  public setAim(
    slotIndex: number,
    updates: { facing?: 1 | -1; aimAngleDeg?: number; weaponSlot?: WeaponSlot },
  ): boolean {
    if (this.phase === 'gameover') return false;
    const tank = this.combatants.find((c) => c.slotIndex === slotIndex);
    if (!tank || !tank.alive) return false;

    if (updates.facing !== undefined) tank.facing = updates.facing;
    if (updates.aimAngleDeg !== undefined) {
      tank.aimAngleDeg = Math.max(5, Math.min(85, Math.round(updates.aimAngleDeg)));
    }
    if (updates.weaponSlot !== undefined) {
      tank.selectedWeapon = updates.weaponSlot;
    }
    return true;
  }

  public useItem(slotIndex: number, itemId: ItemId): { ok: boolean; reason?: string } {
    if (this.phase !== 'aiming' || this.activeSlotIndex !== slotIndex) {
      return { ok: false, reason: 'not_active_turn' };
    }
    const tank = this.getActiveCombatant();
    if (!tank || !tank.alive) return { ok: false, reason: 'not_alive' };
    if (this.usedItemThisTurn) return { ok: false, reason: 'already_used_item' };
    if (tank.items[itemId] <= 0) return { ok: false, reason: 'no_charges' };

    tank.items[itemId] -= 1;
    this.usedItemThisTurn = true;
    tank.delay += ITEMS[itemId].delayCost;

    if (itemId === 'repair') {
      tank.hp = Math.min(tank.maxHp, tank.hp + 240);
      tank.activeItem = null;
    } else {
      tank.activeItem = itemId;
    }

    return { ok: true };
  }

  /**
   * Starts firing projectiles into the live simulation world without pre-calculating
   * any trajectory outcome, crater, HP change, or gameover state.
   */
  public beginFire(
    slotIndex: number,
    params: { power: number; angleDeg: number; facing: 1 | -1; weaponSlot: WeaponSlot },
  ): { launch: TurnLaunchPayload; events: MatchStepEvent[] } | null {
    if (this.phase !== 'aiming' || this.activeSlotIndex !== slotIndex) return null;
    const shooter = this.getActiveCombatant();
    if (!shooter || !shooter.alive) return null;

    this.phase = 'resolving';
    shooter.facing = params.facing;
    shooter.aimAngleDeg = Math.max(5, Math.min(85, Math.round(params.angleDeg)));
    shooter.selectedWeapon = params.weaponSlot;
    const clampedPower = Math.max(1, Math.min(100, Math.round(params.power)));
    shooter.lastPower = clampedPower;

    const usedItem = shooter.activeItem;
    shooter.activeItem = null;

    const projectiles = buildProjectileSeeds(
      shooter,
      params.weaponSlot,
      clampedPower,
      shooter.aimAngleDeg,
      shooter.facing,
      usedItem,
      this.turnNumber,
    );

    const launch: TurnLaunchPayload = {
      turnNumber: this.turnNumber,
      shooterSlotIndex: shooter.slotIndex,
      shooterPreX: shooter.x,
      shooterPreY: shooter.y,
      shooterPreSlopeDeg: shooter.slopeDeg,
      weaponSlot: params.weaponSlot,
      usedItem,
      power: clampedPower,
      angleDeg: shooter.aimAngleDeg,
      facing: shooter.facing,
      projectiles,
      windUsed: this.wind,
      suddenDeathActive: this.suddenDeath,
      shooterLastPower: clampedPower,
    };

    const events = this.initResolvingFromLaunch(launch, false);
    return { launch, events };
  }

  public beginPassTurn(slotIndex: number): { launch: TurnLaunchPayload; events: MatchStepEvent[] } | null {
    if (this.phase !== 'aiming' || this.activeSlotIndex !== slotIndex) return null;
    const shooter = this.getActiveCombatant();
    if (!shooter || !shooter.alive) return null;

    this.phase = 'resolving';
    shooter.activeItem = null;

    const launch: TurnLaunchPayload = {
      turnNumber: this.turnNumber,
      shooterSlotIndex: shooter.slotIndex,
      shooterPreX: shooter.x,
      shooterPreY: shooter.y,
      shooterPreSlopeDeg: shooter.slopeDeg,
      weaponSlot: shooter.selectedWeapon,
      usedItem: null,
      power: shooter.lastPower ?? 50,
      angleDeg: shooter.aimAngleDeg,
      facing: shooter.facing,
      projectiles: [],
      windUsed: this.wind,
      suddenDeathActive: this.suddenDeath,
      shooterLastPower: shooter.lastPower ?? 50,
    };

    this.activeProjectiles = [];
    this.simAccumulatorSec = 0;
    this.resolvingState = {
      launch,
      impacts: [],
      isPass: true,
      postImpactHoldSec: 0.45,
      holdElapsedSec: 0,
    };

    const events: MatchStepEvent[] = [
      {
        id: this.nextEventId++,
        kind: 'turn_pass',
        slotIndex: shooter.slotIndex,
        x: shooter.x,
        y: shooter.y,
      },
    ];
    return { launch, events };
  }

  public beginFromLaunch(launch: TurnLaunchPayload): MatchStepEvent[] {
    const shooter = this.combatants.find((c) => c.slotIndex === launch.shooterSlotIndex);
    if (shooter) {
      shooter.x = launch.shooterPreX;
      shooter.y = launch.shooterPreY;
      shooter.slopeDeg = launch.shooterPreSlopeDeg;
      shooter.facing = launch.facing;
      shooter.aimAngleDeg = launch.angleDeg;
      shooter.selectedWeapon = launch.weaponSlot;
      shooter.lastPower = launch.shooterLastPower;
      shooter.activeItem = null;
    }
    this.wind = launch.windUsed;
    this.suddenDeath = launch.suddenDeathActive;
    this.phase = 'resolving';
    return this.initResolvingFromLaunch(launch, launch.projectiles.length === 0);
  }

  private initResolvingFromLaunch(launch: TurnLaunchPayload, isPass: boolean): MatchStepEvent[] {
    this.activeProjectiles = launch.projectiles.map((seed) => new ProjectileEntity(seed));
    this.simAccumulatorSec = 0;
    this.resolvingState = {
      launch,
      impacts: [],
      isPass,
      postImpactHoldSec: isPass ? 0.45 : 1.15,
      holdElapsedSec: 0,
    };

    if (isPass) {
      return [
        {
          id: this.nextEventId++,
          kind: 'turn_pass',
          slotIndex: launch.shooterSlotIndex,
          x: launch.shooterPreX,
          y: launch.shooterPreY,
        },
      ];
    }

    // Immediate t=0 muzzle event for first projectile(s) with launchDelaySec === 0
    const events: MatchStepEvent[] = [];
    const shooter = this.combatants.find((c) => c.slotIndex === launch.shooterSlotIndex);
    const firstZero = launch.projectiles.find((p) => p.launchDelaySec <= 0.001);
    if (firstZero && shooter) {
      const muzzle = getMuzzleWorldPosition({
        ...shooter,
        facing: launch.facing,
        aimAngleDeg: launch.angleDeg,
      });
      events.push({
        id: this.nextEventId++,
        kind: 'muzzle',
        seed: firstZero,
        x: muzzle.x,
        y: muzzle.y,
        angleRad: muzzle.rad,
      });
    }
    return events;
  }

  public getLiveProjectiles(): LiveProjectileView[] {
    return this.activeProjectiles.map((p) => ({
      seed: p.seed,
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
      launched: p.launched,
      impacted: p.impacted,
    }));
  }

  /**
   * Advances real-time projectile flight, collision impacts, and tank gravity in fixed SIM_DT steps.
   * Damage, craters, bungees, and gameover happen strictly when objects actually collide.
   */
  public stepSimulation(dtSec: number): {
    events: MatchStepEvent[];
    stateChanged: boolean;
    turnFinished: boolean;
    resolution: TurnResolution | null;
  } {
    const events: MatchStepEvent[] = [];
    if (this.phase !== 'resolving' || !this.resolvingState) {
      return { events, stateChanged: false, turnFinished: false, resolution: null };
    }

    this.simAccumulatorSec += Math.min(0.05, Math.max(0, dtSec));
    let stateChanged = false;
    let turnFinished = false;
    let finalResolution: TurnResolution | null = null;

    while (this.simAccumulatorSec >= SIM_DT - 1e-7 && this.phase === 'resolving' && this.resolvingState) {
      this.simAccumulatorSec -= SIM_DT;
      const rs = this.resolvingState;

      // 1. Step every active Projectile object against wind, Terrain, and Tank objects
      for (const proj of this.activeProjectiles) {
        if (proj.impacted) continue;
        const stepRes = proj.step(
          SIM_DT,
          this.terrain,
          this.combatants,
          rs.launch.windUsed,
          rs.launch.suddenDeathActive,
        );
        if (stepRes.launchedNow && proj.seed.launchDelaySec > 0.001) {
          events.push({
            id: this.nextEventId++,
            kind: 'muzzle',
            seed: proj.seed,
            x: proj.seed.x,
            y: proj.seed.y,
            angleRad: Math.atan2(proj.seed.vy, proj.seed.vx),
          });
        }
        if (stepRes.impactedNow && stepRes.impact) {
          this.applyImpact(proj.seed.ownerSlotIndex, stepRes.impact);
          rs.impacts.push(stepRes.impact);
          events.push({
            id: this.nextEventId++,
            kind: 'impact',
            seed: proj.seed,
            impact: stepRes.impact,
          });
          stateChanged = true;
        }
      }

      // 2. Step gravity & ground settling for all alive Tank objects
      let anyFalling = false;
      for (const c of this.combatants) {
        if (!c.alive) continue;
        const surface = this.terrain.findSurfaceBelow(c.x, Math.max(0, c.y - 6));
        const targetY = surface !== null ? surface : this.terrain.height + 32;

        if (c.y < targetY - 1.5 || c.vy < 0) {
          anyFalling = true;
          c.vy = Math.min(920, c.vy + 640 * SIM_DT);
          c.y += c.vy * SIM_DT;
          c.slopeDeg *= Math.max(0, 1 - SIM_DT * 5);

          if (c.y >= targetY) {
            c.y = targetY;
            c.vy = 0;
            if (targetY >= this.terrain.height - 8) {
              c.y = this.terrain.height + 30;
              c.hp = 0;
              c.alive = false;
              c.deathReason = 'bungee';
              if (rs.launch.shooterSlotIndex !== c.slotIndex) {
                const shooter = this.combatants.find((o) => o.slotIndex === rs.launch.shooterSlotIndex);
                if (shooter && shooter.team !== c.team) {
                  shooter.kills += 1;
                }
              }
              events.push({
                id: this.nextEventId++,
                kind: 'bungee',
                slotIndex: c.slotIndex,
                x: c.x,
                y: this.terrain.height - 16,
              });
              stateChanged = true;
            } else {
              c.slopeDeg = this.terrain.computeSlopeDeg(c.x, c.y);
            }
          }
        }
      }

      // 3. Check if all shells collided and all tanks settled
      const allImpacted = this.activeProjectiles.every((p) => p.impacted);
      if (allImpacted && !anyFalling) {
        rs.holdElapsedSec += SIM_DT;
        if (rs.holdElapsedSec >= rs.postImpactHoldSec) {
          finalResolution = this.finishResolvingTurn();
          turnFinished = true;
          stateChanged = true;
          break;
        }
      }
    }

    return { events, stateChanged, turnFinished, resolution: finalResolution };
  }

  private finishResolvingTurn(): TurnResolution {
    const rs = this.resolvingState!;
    this.resolvingState = null;
    this.activeProjectiles = [];
    this.simAccumulatorSec = 0;

    this.tickHazards();

    const shooter = this.combatants.find((c) => c.slotIndex === rs.launch.shooterSlotIndex);
    if (shooter) {
      if (rs.isPass) {
        shooter.delay += 200;
      } else {
        const weapon = TANKS[shooter.tankId].weapons[rs.launch.weaponSlot - 1];
        shooter.delay += weapon.delayCost;
      }
    }

    const nextWind = this.rollWind(this.wind);
    this.wind = nextWind;
    this.turnNumber += 1;
    if (this.turnNumber >= SUDDEN_DEATH_TURN) {
      this.suddenDeath = true;
    }

    const resolution: TurnResolution = {
      turnNumber: rs.launch.turnNumber,
      shooterSlotIndex: rs.launch.shooterSlotIndex,
      shooterPreX: rs.launch.shooterPreX,
      shooterPreY: rs.launch.shooterPreY,
      shooterPreSlopeDeg: rs.launch.shooterPreSlopeDeg,
      weaponSlot: rs.launch.weaponSlot,
      usedItem: rs.launch.usedItem,
      power: rs.launch.power,
      angleDeg: rs.launch.angleDeg,
      facing: rs.launch.facing,
      projectiles: rs.launch.projectiles,
      impacts: rs.impacts,
      windUsed: rs.launch.windUsed,
      nextWind,
      suddenDeathActive: this.suddenDeath,
    };

    this.advanceAfterTurnResolution();
    return resolution;
  }

  public fireActiveTank(
    slotIndex: number,
    params: { power: number; angleDeg: number; facing: 1 | -1; weaponSlot: WeaponSlot },
  ): TurnResolution | null {
    const started = this.beginFire(slotIndex, params);
    if (!started) return null;

    for (let guard = 0; guard < 1200; guard++) {
      const res = this.stepSimulation(SIM_DT);
      if (res.turnFinished && res.resolution) {
        return res.resolution;
      }
    }
    return this.resolvingState ? this.finishResolvingTurn() : null;
  }

  public passTurn(slotIndex: number): TurnResolution | null {
    const started = this.beginPassTurn(slotIndex);
    if (!started) return null;

    for (let guard = 0; guard < 200; guard++) {
      const res = this.stepSimulation(SIM_DT);
      if (res.turnFinished && res.resolution) {
        return res.resolution;
      }
    }
    return this.resolvingState ? this.finishResolvingTurn() : null;
  }

  private applyImpact(ownerSlotIndex: number, impact: ProjectileImpact): void {
    for (const c of impact.craters) {
      this.terrain.carveCrater(c);
    }

    if (impact.teleportedSlot) {
      const c = this.combatants.find((t) => t.slotIndex === impact.teleportedSlot!.slotIndex);
      if (c && c.alive) {
        c.x = impact.teleportedSlot.x;
        c.y = impact.teleportedSlot.y;
      }
    }

    const shooter = this.combatants.find((c) => c.slotIndex === ownerSlotIndex);
    for (const dmg of impact.damageEvents) {
      const target = this.combatants.find((c) => c.slotIndex === dmg.targetSlotIndex);
      if (!target || !target.alive) continue;

      const actualDmg = Math.min(target.hp, dmg.damage);
      target.hp = Math.max(0, target.hp - dmg.damage);
      if (dmg.delayPenalty && target.hp > 0) {
        target.delay += dmg.delayPenalty;
      }
      if (shooter && target.team !== shooter.team) {
        shooter.damageDealt += actualDmg;
      }

      // Apply horizontal & upward knockback impulse (live gravity settles vertical impulse cleanly)
      const nx = Math.max(20, Math.min(this.terrain.width - 20, target.x + dmg.knockbackX));
      if (!this.terrain.isSolidWorld(nx, target.y - 16)) {
        target.x = nx;
      }
      if (dmg.knockbackY < 0) {
        target.vy = Math.min(target.vy, dmg.knockbackY * 14);
      }

      if (target.hp <= 0) {
        target.alive = false;
        target.deathReason = 'hp';
        if (shooter && target.team !== shooter.team) {
          shooter.kills += 1;
        }
      }
    }

    if (impact.hazardCreated) {
      this.hazards.push(impact.hazardCreated);
    }
  }

  private settleCombatant(tank: CombatantState, creditShooterSlot?: number): void {
    const surface = this.terrain.findSurfaceBelow(tank.x, Math.max(0, tank.y - 6));
    if (surface === null || surface >= this.terrain.height - 12) {
      tank.y = this.terrain.height + 30;
      tank.hp = 0;
      tank.alive = false;
      tank.deathReason = 'bungee';
      if (creditShooterSlot !== undefined && creditShooterSlot !== tank.slotIndex) {
        const shooter = this.combatants.find((c) => c.slotIndex === creditShooterSlot);
        if (shooter && shooter.team !== tank.team) {
          shooter.kills += 1;
        }
      }
      return;
    }

    tank.y = surface;
    tank.slopeDeg = this.terrain.computeSlopeDeg(tank.x, tank.y);
  }

  private tickHazards(): void {
    // Apply at most one (the strongest) overlapping hazard per tank per turn so multi-pod hits cover area instead of stacking bursts
    for (const c of this.combatants) {
      if (!c.alive) continue;
      let strongestHazard: HazardZone | null = null;
      for (const h of this.hazards) {
        if (Math.hypot(c.x - h.x, c.y - 14 - h.y) <= h.radius + 14) {
          if (!strongestHazard || h.damagePerTurn > strongestHazard.damagePerTurn) {
            strongestHazard = h;
          }
        }
      }
      if (!strongestHazard) continue;

      const dmg = Math.min(c.hp, strongestHazard.damagePerTurn);
      c.hp = Math.max(0, c.hp - strongestHazard.damagePerTurn);
      const owner = this.combatants.find((o) => o.slotIndex === strongestHazard!.ownerSlotIndex);
      if (owner && owner.team !== c.team) {
        owner.damageDealt += dmg;
      }
      if (c.hp <= 0) {
        c.alive = false;
        c.deathReason = 'hp';
        if (owner && owner.team !== c.team) {
          owner.kills += 1;
        }
      }
    }

    const remaining: HazardZone[] = [];
    for (const h of this.hazards) {
      if (h.turnsRemaining > 1) {
        remaining.push({ ...h, turnsRemaining: h.turnsRemaining - 1 });
      }
    }
    this.hazards = remaining;
  }

  private advanceAfterTurnResolution(): void {
    if (this.checkWinner()) {
      return;
    }
    this.selectNextActiveCombatant();
    this.phase = 'aiming';
  }

  private selectNextActiveCombatant(): void {
    const alive = this.combatants.filter((c) => c.alive);
    if (alive.length === 0) {
      this.activeSlotIndex = null;
      return;
    }
    alive.sort((a, b) => a.delay - b.delay || a.slotIndex - b.slotIndex);
    const next = alive[0];
    const minDelay = next.delay;
    for (const c of alive) {
      c.delay -= minDelay;
    }
    this.activeSlotIndex = next.slotIndex;
    next.fuel = next.fuelMax;
    next.activeItem = null;
    this.usedItemThisTurn = false;
    this.turnTimeLeftSec = DEFAULT_TURN_SECONDS;
  }

  public checkWinner(): boolean {
    const alive = this.combatants.filter((c) => c.alive);
    const aliveTeams = new Set(alive.map((c) => c.team));

    if (alive.length === 0) {
      this.phase = 'gameover';
      this.activeSlotIndex = null;
      this.winnerTeam = null;
      this.winnerLabel = '무승부 (전원 탈락)';
      return true;
    }

    if (aliveTeams.size <= 1) {
      const winTeam = alive[0].team;
      this.phase = 'gameover';
      this.activeSlotIndex = null;
      this.winnerTeam = winTeam;
      if (this.teamMode === 'ffa') {
        this.winnerLabel = `${alive[0].name} 승리!`;
      } else {
        this.winnerLabel = `${TEAM_NAMES[winTeam % TEAM_NAMES.length]} 승리!`;
      }
      return true;
    }
    return false;
  }

  public getSnapshot(): MatchStateSnapshot {
    const mapDef = MAPS[this.mapId];
    void mapDef;
    return {
      seed: this.seed,
      mapId: this.mapId,
      teamMode: this.teamMode,
      turnNumber: this.turnNumber,
      wind: this.wind,
      suddenDeath: this.suddenDeath,
      activeSlotIndex: this.activeSlotIndex,
      phase: this.phase,
      turnTimeLeftSec: this.turnTimeLeftSec,
      combatants: this.combatants.map((c) => ({ ...c, items: { ...c.items } })),
      hazards: this.hazards.map((h) => ({ ...h })),
      craters: this.terrain.craters.map((c) => ({ ...c })),
      winnerTeam: this.winnerTeam,
      winnerLabel: this.winnerLabel,
    };
  }
}
