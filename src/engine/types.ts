export type TankId =
  | 'venom'
  | 'titan'
  | 'bolt'
  | 'aquila'
  | 'grizzly'
  | 'spectre'
  | 'phoenix'
  | 'cyclone'
  | 'stinger'
  | 'gauss'
  | 'gecko'
  | 'hammer';

export type WeaponSlot = 1 | 2;

export type ItemId = 'double' | 'power' | 'repair' | 'teleport';

export type MapId = 'sky_citadel' | 'volcano' | 'sunset_canyon';

export type AiDifficulty = 'easy' | 'normal' | 'hard';

export type TeamMode = 'ffa' | 'teams2' | 'teams3' | 'teams4';

export type WeaponSpecial =
  | 'none'
  | 'ap'
  | 'crossover'
  | 'homing'
  | 'hazard'
  | 'orbital'
  | 'gravity'
  | 'emp_chain'
  | 'napalm'
  | 'gatling_rain'
  | 'seismic';

export type ProjectileVisual =
  | 'venom_acid'
  | 'titan_heavy'
  | 'titan_ap'
  | 'bolt_arc'
  | 'bolt_emp'
  | 'aquila_shell'
  | 'aquila_beacon'
  | 'grizzly_he'
  | 'grizzly_cluster'
  | 'spectre_stealth'
  | 'spectre_homing'
  | 'phoenix_fire'
  | 'phoenix_napalm'
  | 'cyclone_bullet'
  | 'cyclone_storm'
  | 'stinger_rocket'
  | 'stinger_homing'
  | 'gauss_plasma'
  | 'gauss_vortex'
  | 'gecko_mortar'
  | 'gecko_acid'
  | 'hammer_siege'
  | 'hammer_quake'
  | 'teleport';

export interface WeaponDef {
  slot: WeaponSlot;
  name: string;
  shortName: string;
  description: string;
  damage: number;
  explosionRadius: number;
  speedMultiplier: number;
  windMultiplier: number;
  delayCost: number;
  projectileCount: number;
  spreadAngleDeg: number;
  sequentialBurst: boolean;
  special: WeaponSpecial;
  projectileVisual: ProjectileVisual;
  color: string;
  trailColor: string;
}

export interface TankDef {
  id: TankId;
  name: string;
  title: string;
  accentColor: string;
  maxHp: number;
  moveSpeed: number;
  fuelMax: number;
  climbAngleDeg: number;
  baseDelay: number;
  windFactor: number;
  barrelPivotOffset: { x: number; y: number };
  barrelLength: number;
  bodyRadius: number;
  weapons: [WeaponDef, WeaponDef];
}

export interface MapDef {
  id: MapId;
  name: string;
  subtitle: string;
  width: number;
  height: number;
  cellSize: number;
  skyTop: string;
  skyBottom: string;
  groundFillTop: string;
  groundFillMid: string;
  groundFillBottom: string;
  crustColor: string;
  crustHighlight: string;
  charredColor: string;
  waterColor: string;
  bgAsset: string;
}

export interface HazardZone {
  id: string;
  x: number;
  y: number;
  radius: number;
  damagePerTurn: number;
  turnsRemaining: number;
  ownerSlotIndex: number;
  color: string;
}

export interface CraterEvent {
  x: number;
  y: number;
  radius: number;
  shape?: 'circle' | 'vertical_beam';
}

export interface CombatantConfig {
  slotIndex: number;
  id: string;
  name: string;
  kind: 'human' | 'ai';
  aiDifficulty: AiDifficulty;
  tankId: TankId;
  team: number; // 0..7 in FFA, 0..3 in Team modes
  color: string;
}

export interface CombatantState extends CombatantConfig {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  aimAngleDeg: number; // 5..85 relative above horizontal in facing direction
  hp: number;
  maxHp: number;
  alive: boolean;
  deathReason?: 'hp' | 'bungee';
  delay: number;
  fuel: number;
  fuelMax: number;
  lastPower: number | null;
  items: Record<ItemId, number>;
  activeItem: ItemId | null;
  selectedWeapon: WeaponSlot;
  kills: number;
  damageDealt: number;
  slopeDeg: number;
}

export interface ProjectileSeed {
  id: string;
  ownerSlotIndex: number;
  tankId: TankId;
  weaponSlot: WeaponSlot;
  x: number;
  y: number;
  vx: number;
  vy: number;
  windFactor: number;
  damage: number;
  explosionRadius: number;
  special: WeaponSpecial;
  projectileVisual: ProjectileVisual;
  isTeleport: boolean;
  color: string;
  trailColor: string;
  launchDelaySec: number;
  crossSign?: -1 | 0 | 1;
  launchSpeed?: number;
}

export interface ProjectileImpact {
  projectileId: string;
  x: number;
  y: number;
  outOfBounds: boolean;
  craters: CraterEvent[];
  damageEvents: Array<{
    targetSlotIndex: number;
    damage: number;
    knockbackX: number;
    knockbackY: number;
    delayPenalty?: number;
    killed: boolean;
    deathReason?: 'hp' | 'bungee';
  }>;
  hazardCreated?: HazardZone;
  teleportedSlot?: { slotIndex: number; x: number; y: number };
}

export interface ProjectilePathPoint {
  t: number;
  x: number;
  y: number;
  active: boolean;
}

export interface TurnLaunchPayload {
  turnNumber: number;
  shooterSlotIndex: number;
  shooterPreX: number;
  shooterPreY: number;
  shooterPreSlopeDeg: number;
  weaponSlot: WeaponSlot;
  usedItem: ItemId | null;
  power: number;
  angleDeg: number;
  facing: 1 | -1;
  projectiles: ProjectileSeed[];
  windUsed: number;
  suddenDeathActive: boolean;
  shooterLastPower: number;
}

export interface LiveProjectileView {
  seed: ProjectileSeed;
  x: number;
  y: number;
  vx: number;
  vy: number;
  launched: boolean;
  impacted: boolean;
}

export type MatchStepEvent =
  | { id: number; kind: 'muzzle'; seed: ProjectileSeed; x: number; y: number; angleRad: number }
  | { id: number; kind: 'impact'; seed: ProjectileSeed; impact: ProjectileImpact }
  | { id: number; kind: 'bungee'; slotIndex: number; x: number; y: number }
  | { id: number; kind: 'turn_pass'; slotIndex: number; x: number; y: number };

export interface TurnResolution {
  turnNumber: number;
  shooterSlotIndex: number;
  shooterPreX?: number;
  shooterPreY?: number;
  shooterPreSlopeDeg?: number;
  weaponSlot: WeaponSlot;
  usedItem: ItemId | null;
  power: number;
  angleDeg: number;
  facing: 1 | -1;
  projectiles: ProjectileSeed[];
  impacts: ProjectileImpact[];
  windUsed: number;
  nextWind: number;
  suddenDeathActive: boolean;
}

export interface MatchStateSnapshot {
  seed: number;
  mapId: MapId;
  teamMode: TeamMode;
  turnNumber: number;
  wind: number; // -12 .. +12
  suddenDeath: boolean;
  activeSlotIndex: number | null;
  phase: 'aiming' | 'resolving' | 'gameover';
  turnTimeLeftSec: number;
  combatants: CombatantState[];
  hazards: HazardZone[];
  craters: CraterEvent[];
  winnerTeam: number | null;
  winnerLabel: string | null;
}
