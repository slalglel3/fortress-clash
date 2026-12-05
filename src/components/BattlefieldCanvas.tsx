import { useEffect, useRef } from 'react';
import { type LoadedAssets } from '../assets/assetLoader';
import { TANK_SPRITE_METRICS } from '../assets/tankSpriteManifest';
import { getMuzzleWorldPosition, simulateProjectileFlight } from '../engine/physics';
import { MAPS, TANKS } from '../engine/tanks';
import { TerrainMask } from '../engine/terrain';
import type {
  CombatantState,
  CraterEvent,
  HazardZone,
  MapId,
  MatchStateSnapshot,
  ProjectileImpact,
  ProjectilePathPoint,
  ProjectileSeed,
  TurnResolution,
  WeaponSlot,
} from '../engine/types';
import { sound } from '../audio/soundSynth';
import {
  drawCustomProjectile,
  drawLightningArcs,
  drawTankAmbientEffects,
  drawTankWheelMotion,
  spawnFlightTrailParticle,
  spawnSignatureExplosion,
  type VfxBeam,
  type VfxFireball,
  type VfxLightningArc,
  type VfxParticle,
  type VfxShockwave,
} from './vfxRenderer';

interface ActiveAnimProjectile {
  seed: ProjectileSeed;
  path: ProjectilePathPoint[];
  impact: ProjectileImpact;
  impacted: boolean;
}

type Particle = VfxParticle;
type FireballFlash = VfxFireball;
type Shockwave = VfxShockwave;
type BeamEffect = VfxBeam;

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface WindStreaks {
  x: number;
  y: number;
  len: number;
  speedMul: number;
  alpha: number;
}

export interface BattlefieldCanvasProps {
  snapshot: MatchStateSnapshot;
  mySlotIndex: number | null;
  canControlActive: boolean;
  cameraMode: 'follow' | 'overview';
  snapToken: number;
  aimPowerPreview: number;
  pendingResolution: TurnResolution | null;
  assets: LoadedAssets | null;
  onAnimationComplete: () => void;
  onDirectAim?: (facing: 1 | -1, angleDeg: number, weaponSlot?: WeaponSlot) => void;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function buildOffscreenTerrain(mask: TerrainMask): HTMLCanvasElement {
  const def = MAPS[mask.mapId];
  const off = document.createElement('canvas');
  off.width = mask.cols;
  off.height = mask.rows;
  const ctx = off.getContext('2d')!;
  const imgData = ctx.createImageData(mask.cols, mask.rows);
  const data = imgData.data;

  const [topR, topG, topB] = hexToRgb(def.groundFillTop);
  const [midR, midG, midB] = hexToRgb(def.groundFillMid);
  const [botR, botG, botB] = hexToRgb(def.groundFillBottom);
  const [crustR, crustG, crustB] = hexToRgb(def.crustColor);
  const [hiR, hiG, hiB] = hexToRgb(def.crustHighlight);

  for (let cy = 0; cy < mask.rows; cy++) {
    const depthFrac = cy / mask.rows;
    for (let cx = 0; cx < mask.cols; cx++) {
      const idx = cy * mask.cols + cx;
      if (mask.cells[idx] !== 1) continue;

      // Check distance below exposed top surface
      let isTopHighlight = false;
      let isCrust = false;
      if (cy === 0 || mask.cells[(cy - 1) * mask.cols + cx] === 0) {
        isTopHighlight = true;
      } else if (cy < 4 || mask.cells[(cy - 4) * mask.cols + cx] === 0) {
        isCrust = true;
      }

      const px = idx * 4;
      if (isTopHighlight) {
        data[px] = hiR;
        data[px + 1] = hiG;
        data[px + 2] = hiB;
        data[px + 3] = 255;
      } else if (isCrust) {
        data[px] = crustR;
        data[px + 1] = crustG;
        data[px + 2] = crustB;
        data[px + 3] = 255;
      } else {
        // Textured rock strata noise
        const grain = (((cx * 73 + cy * 179) ^ (cx * cy)) & 15) - 7;
        const t = Math.min(1, Math.max(0, (depthFrac - 0.35) / 0.6));
        const r = t < 0.45 ? topR + (midR - topR) * (t / 0.45) : midR + (botR - midR) * ((t - 0.45) / 0.55);
        const g = t < 0.45 ? topG + (midG - topG) * (t / 0.45) : midG + (botG - midG) * ((t - 0.45) / 0.55);
        const b = t < 0.45 ? topB + (midB - topB) * (t / 0.45) : midB + (botB - midB) * ((t - 0.45) / 0.55);
        data[px] = Math.max(0, Math.min(255, r + grain));
        data[px + 1] = Math.max(0, Math.min(255, g + grain));
        data[px + 2] = Math.max(0, Math.min(255, b + grain));
        data[px + 3] = 255;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return off;
}

function carveCraterOnCanvas(off: HTMLCanvasElement, crater: CraterEvent, mapId: MapId): void {
  const ctx = off.getContext('2d');
  if (!ctx) return;
  const def = MAPS[mapId];
  const scale = 1 / def.cellSize;
  const x = crater.x * scale;
  const y = crater.y * scale;
  const r = crater.radius * scale;

  ctx.save();
  if (crater.shape === 'vertical_beam') {
    const halfW = r * 0.62;
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = def.charredColor;
    ctx.fillRect(x - halfW - 3, 0, (halfW + 3) * 2, y + r * 1.15 + 3);

    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    ctx.fillRect(x - halfW, 0, halfW * 2, y);
    ctx.beginPath();
    ctx.ellipse(x, y, halfW, r * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Scorched rim ring first inside existing solid terrain
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = def.charredColor;
    ctx.beginPath();
    ctx.arc(x, y, r + 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Carve transparent crater
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function BattlefieldCanvas({
  snapshot,
  mySlotIndex,
  canControlActive,
  cameraMode,
  snapToken,
  aimPowerPreview,
  pendingResolution,
  assets,
  onAnimationComplete,
  onDirectAim,
}: BattlefieldCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef({
    snapshot,
    mySlotIndex,
    canControlActive,
    cameraMode,
    aimPowerPreview,
    assets,
    onAnimationComplete,
    onDirectAim,
  });
  stateRef.current = {
    snapshot,
    mySlotIndex,
    canControlActive,
    cameraMode,
    aimPowerPreview,
    assets,
    onAnimationComplete,
    onDirectAim,
  };

  // Persistent visual world refs across re-renders
  const worldRef = useRef<{
    mapKey: string;
    terrainCanvas: HTMLCanvasElement | null;
    syncedCraterCount: number;
    preAnimMask: TerrainMask | null;
    animMask: TerrainMask | null;
    visualCombatants: CombatantState[];
    visualHazards: HazardZone[];
    animResolutionId: string | null;
    animTimeSec: number;
    impactClearAtMs: number;
    animShooterSlotIndex: number | null;
    animProjectiles: ActiveAnimProjectile[];
    particles: Particle[];
    fireballs: FireballFlash[];
    shockwaves: Shockwave[];
    beams: BeamEffect[];
    lightningArcs: VfxLightningArc[];
    floatingTexts: FloatingText[];
    hitFlashes: Map<number, number>;
    tankMotion: Map<number, { wheelPhase: number; moveActivity: number }>;
    impactFocus: { x: number; y: number; untilMs: number } | null;
    hitstopUntilMs: number;
    shakeTrauma: number;
    camX: number;
    camY: number;
    camZoom: number;
    manualPanUntilMs: number;
    windStreaks: WindStreaks[];
  }>({
    mapKey: '',
    terrainCanvas: null,
    syncedCraterCount: 0,
    preAnimMask: null,
    animMask: null,
    visualCombatants: [],
    visualHazards: [],
    animResolutionId: null,
    animTimeSec: 0,
    impactClearAtMs: 0,
    animShooterSlotIndex: null,
    animProjectiles: [],
    particles: [],
    fireballs: [],
    shockwaves: [],
    beams: [],
    lightningArcs: [],
    floatingTexts: [],
    hitFlashes: new Map(),
    tankMotion: new Map(),
    impactFocus: null,
    hitstopUntilMs: 0,
    shakeTrauma: 0,
    camX: 1100,
    camY: 560,
    camZoom: 1,
    manualPanUntilMs: 0,
    windStreaks: Array.from({ length: 34 }, (_, i) => ({
      x: ((i * 197) % 2200),
      y: 40 + ((i * 131) % 720),
      len: 28 + (i % 5) * 14,
      speedMul: 0.7 + (i % 4) * 0.25,
      alpha: 0.14 + (i % 3) * 0.08,
    })),
  });

  // Sync terrain mask & craters when snapshot updates (outside active animation)
  useEffect(() => {
    const w = worldRef.current;
    const key = `${snapshot.mapId}_${snapshot.seed}`;
    if (w.mapKey !== key) {
      w.mapKey = key;
      const mask = new TerrainMask(snapshot.mapId, snapshot.seed, snapshot.craters);
      w.terrainCanvas = buildOffscreenTerrain(mask);
      w.syncedCraterCount = snapshot.craters.length;
      w.preAnimMask = mask.clone();
      w.animMask = null;
      w.visualCombatants = snapshot.combatants.map((c) => ({ ...c }));
      w.visualHazards = snapshot.hazards.map((h) => ({ ...h }));
      w.animResolutionId = null;
      w.animShooterSlotIndex = null;
      w.impactClearAtMs = 0;
      w.animProjectiles = [];
      w.particles = [];
      w.fireballs = [];
      w.shockwaves = [];
      w.beams = [];
      w.lightningArcs = [];
      w.floatingTexts = [];
      w.hitFlashes.clear();
      w.tankMotion.clear();
      w.impactFocus = null;
      w.hitstopUntilMs = 0;
      const active = snapshot.combatants.find((c) => c.slotIndex === snapshot.activeSlotIndex);
      if (active) {
        w.camX = active.x;
        w.camY = active.y - 35;
      }
      return;
    }

    // If no animation is running, sync immediately
    if (!pendingResolution) {
      if (w.terrainCanvas && snapshot.craters.length > w.syncedCraterCount) {
        for (let i = w.syncedCraterCount; i < snapshot.craters.length; i++) {
          carveCraterOnCanvas(w.terrainCanvas, snapshot.craters[i], snapshot.mapId);
        }
        w.syncedCraterCount = snapshot.craters.length;
      } else if (snapshot.craters.length < w.syncedCraterCount) {
        const mask = new TerrainMask(snapshot.mapId, snapshot.seed, snapshot.craters);
        w.terrainCanvas = buildOffscreenTerrain(mask);
        w.syncedCraterCount = snapshot.craters.length;
      }
      w.preAnimMask = new TerrainMask(snapshot.mapId, snapshot.seed, snapshot.craters);
      for (const c of snapshot.combatants) {
        const prev = w.visualCombatants.find((v) => v.slotIndex === c.slotIndex);
        if (prev && c.alive) {
          const dx = c.x - prev.x;
          if (Math.abs(dx) > 0.05) {
            const mot = w.tankMotion.get(c.slotIndex) ?? { wheelPhase: 0, moveActivity: 0 };
            mot.wheelPhase += dx * 0.25;
            mot.moveActivity = 1.0;
            w.tankMotion.set(c.slotIndex, mot);

            if (Math.random() < 0.72) {
              w.particles.push({
                x: c.x - Math.sign(dx) * 20 + (Math.random() - 0.5) * 8,
                y: c.y - 2,
                vx: -Math.sign(dx) * (18 + Math.random() * 26),
                vy: -12 - Math.random() * 22,
                radius: 3.5 + Math.random() * 3.5,
                color: snapshot.mapId === 'volcano' ? '#78716c' : 'rgba(203, 213, 225, 0.75)',
                alpha: 0.65,
                life: 0.42,
                maxLife: 0.42,
                gravity: 28,
                kind: 'smoke',
              });
            }
          }
        }
      }
      const mapHeight = MAPS[snapshot.mapId].height;
      w.visualCombatants = snapshot.combatants.map((c) => {
        const prev = w.visualCombatants.find((v) => v.slotIndex === c.slotIndex);
        if (!prev) return { ...c };
        const isDropping = c.y - prev.y > 6;
        const isBungeeFalling = prev.alive && !c.alive && c.deathReason === 'bungee' && prev.y < mapHeight - 6;
        if (isDropping || isBungeeFalling) {
          return {
            ...c,
            y: prev.y,
            vy: prev.vy,
            alive: isBungeeFalling ? true : c.alive,
          };
        }
        return { ...c };
      });
      w.visualHazards = snapshot.hazards.map((h) => ({ ...h }));
    }
  }, [snapshot, pendingResolution]);

  // Start projectile flight playback when pendingResolution arrives
  useEffect(() => {
    if (!pendingResolution) return;
    const w = worldRef.current;
    const resKey = `turn_${pendingResolution.turnNumber}_${pendingResolution.shooterSlotIndex}`;
    if (w.animResolutionId === resKey) return;

    w.animResolutionId = resKey;
    w.animShooterSlotIndex = pendingResolution.shooterSlotIndex;
    w.animTimeSec = 0;
    w.impactClearAtMs = 0;
    w.impactFocus = null;
    w.animMask = (w.preAnimMask ?? new TerrainMask(snapshot.mapId, snapshot.seed)).clone();

    if (pendingResolution.projectiles.length === 0) {
      w.animProjectiles = [];
      w.floatingTexts.push({
        x: w.visualCombatants.find((c) => c.slotIndex === pendingResolution.shooterSlotIndex)?.x ?? 1100,
        y: (w.visualCombatants.find((c) => c.slotIndex === pendingResolution.shooterSlotIndex)?.y ?? 500) - 55,
        vy: -32,
        text: '턴 패스',
        color: '#cbd5e1',
        life: 1.0,
        maxLife: 1.0,
      });
      window.setTimeout(() => stateRef.current.onAnimationComplete(), 450);
      return;
    }

    // Use pre-turn terrain mask so projectile hits the exact uncarved surface
    const simMask = w.preAnimMask ?? new TerrainMask(snapshot.mapId, snapshot.seed);
    const prevCombatants = w.visualCombatants.length > 0 ? w.visualCombatants : snapshot.combatants;
    const preWind = pendingResolution.windUsed;

    const animList: ActiveAnimProjectile[] = pendingResolution.projectiles.map((seed, idx) => {
      const serverImpact = pendingResolution.impacts[idx];
      const flight = simulateProjectileFlight(
        seed,
        simMask,
        prevCombatants,
        preWind,
        pendingResolution.suddenDeathActive,
      );

      // Keep exact server impact coordinates/damage so visual impact is 100% synced
      const path = flight.path.slice();
      if (serverImpact && path.length > 1) {
        const last = path[path.length - 1];
        const dx = serverImpact.x - last.x;
        const dy = serverImpact.y - last.y;
        const n = path.length;
        for (let k = 0; k < n; k++) {
          const frac = k / (n - 1);
          path[k] = {
            ...path[k],
            x: path[k].x + dx * frac * frac,
            y: path[k].y + dy * frac * frac,
          };
        }
      }

      return {
        seed,
        path,
        impact: serverImpact ?? flight.impact,
        impacted: false,
      };
    });

    w.animProjectiles = animList;
    w.manualPanUntilMs = 0;

    // Launch muzzle sound + signature puff for first burst immediately
    const firstProj = pendingResolution.projectiles[0];
    const tankId = firstProj.tankId;
    const soundStyle =
      tankId === 'bolt' || tankId === 'gauss' || tankId === 'spectre'
        ? 'laser'
        : tankId === 'venom' || tankId === 'stinger' || tankId === 'gecko'
          ? 'rocket'
          : 'cannon';
    sound.playFire(soundStyle);
    const shooter = w.visualCombatants.find((c) => c.slotIndex === pendingResolution.shooterSlotIndex);
    if (shooter) {
      const muzzle = getMuzzleWorldPosition({
        ...shooter,
        facing: pendingResolution.facing,
        aimAngleDeg: pendingResolution.angleDeg,
      });
      for (let i = 0; i < 14; i++) {
        const ang = muzzle.rad + (Math.random() - 0.5) * 0.9;
        const spd = 75 + Math.random() * 145;
        w.particles.push({
          x: muzzle.x,
          y: muzzle.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          radius: 4 + Math.random() * 6,
          color: i % 2 === 0 ? '#fef08a' : firstProj.color,
          alpha: 1,
          life: 0.35 + Math.random() * 0.2,
          maxLife: 0.55,
          gravity: -20,
          kind: 'spark',
        });
      }
    }
  }, [pendingResolution, snapshot]);

  // Snap camera back to active tank on snapToken increment
  useEffect(() => {
    const w = worldRef.current;
    w.manualPanUntilMs = 0;
    const active = stateRef.current.snapshot.combatants.find(
      (c) => c.slotIndex === stateRef.current.snapshot.activeSlotIndex,
    );
    if (active) {
      w.camX = active.x;
      w.camY = active.y - 80;
    }
  }, [snapToken]);

  // Touch / Mouse pan + direct aiming on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let pointerId: number | null = null;
    let mode: 'none' | 'pan' | 'aim' = 'none';
    let lastClientX = 0;
    let lastClientY = 0;

    const getCanvasTransform = () => {
      const w = worldRef.current;
      const rect = canvas.getBoundingClientRect();
      const mapDef = MAPS[stateRef.current.snapshot.mapId];
      const baseScale =
        stateRef.current.cameraMode === 'overview'
          ? Math.min(rect.width / mapDef.width, rect.height / mapDef.height) * 0.96
          : Math.max(rect.width / 1180, rect.height / 660) * w.camZoom;
      return { rect, baseScale, camX: w.camX, camY: w.camY };
    };

    const screenToWorld = (cx: number, cy: number) => {
      const { rect, baseScale, camX, camY } = getCanvasTransform();
      const sx = cx - rect.left;
      const sy = cy - rect.top;
      return {
        wx: (sx - rect.width / 2) / baseScale + camX,
        wy: (sy - rect.height / 2) / baseScale + camY,
      };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (pointerId !== null) return;
      pointerId = e.pointerId;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      canvas.setPointerCapture(e.pointerId);

      const st = stateRef.current;
      const active = st.snapshot.combatants.find((c) => c.slotIndex === st.snapshot.activeSlotIndex);
      if (st.canControlActive && active && st.cameraMode === 'follow' && st.onDirectAim) {
        const { wx, wy } = screenToWorld(e.clientX, e.clientY);
        if (Math.hypot(wx - active.x, wy - (active.y - 20)) < 95) {
          mode = 'aim';
          return;
        }
      }
      mode = 'pan';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - lastClientX;
      const dy = e.clientY - lastClientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      const w = worldRef.current;
      const { baseScale } = getCanvasTransform();

      if (mode === 'aim') {
        const st = stateRef.current;
        const active = st.snapshot.combatants.find((c) => c.slotIndex === st.snapshot.activeSlotIndex);
        if (active && st.onDirectAim) {
          const { wx, wy } = screenToWorld(e.clientX, e.clientY);
          const vx = wx - active.x;
          const vy = (active.y - 18) - wy;
          if (Math.hypot(vx, vy) > 12) {
            const facing: 1 | -1 = vx >= 0 ? 1 : -1;
            const rawDeg = (Math.atan2(Math.max(4, vy), Math.abs(vx)) * 180) / Math.PI;
            const clamped = Math.max(5, Math.min(85, Math.round(rawDeg)));
            st.onDirectAim(facing, clamped);
          }
        }
      } else if (mode === 'pan') {
        w.camX = Math.max(180, Math.min(2020, w.camX - dx / baseScale));
        w.camY = Math.max(140, Math.min(960, w.camY - dy / baseScale));
        w.manualPanUntilMs = Date.now() + 3500;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      mode = 'none';
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  // Main 60fps render & animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const spawnExplosionVfx = (imp: ProjectileImpact, seed: ProjectileSeed, nowMs: number) => {
      const w = worldRef.current;
      if (imp.outOfBounds) {
        w.impactFocus = {
          x: Math.max(120, Math.min(2080, imp.x)),
          y: Math.max(180, Math.min(920, imp.y)),
          untilMs: nowMs + 850,
        };
        w.floatingTexts.push({
          x: Math.max(120, Math.min(2080, imp.x)),
          y: Math.max(140, Math.min(880, imp.y - 30)),
          vy: -30,
          text: '장외!',
          color: '#94a3b8',
          life: 1.0,
          maxLife: 1.0,
        });
        return;
      }

      w.impactFocus = { x: imp.x, y: imp.y, untilMs: nowMs + 2200 };

      if (seed.isTeleport && imp.teleportedSlot) {
        const target = w.visualCombatants.find((c) => c.slotIndex === imp.teleportedSlot!.slotIndex);
        if (target) {
          target.x = imp.teleportedSlot.x;
          target.y = imp.teleportedSlot.y;
        }
        w.shockwaves.push({
          x: imp.x,
          y: imp.y,
          radius: 8,
          maxRadius: 84,
          color: '#38bdf8',
          life: 0.55,
          maxLife: 0.55,
        });
        w.fireballs.push({
          x: imp.x,
          y: imp.y,
          radius: 10,
          maxRadius: 60,
          color: '#7dd3fc',
          life: 0.45,
          maxLife: 0.45,
        });
        w.floatingTexts.push({
          x: imp.x,
          y: imp.y - 45,
          vy: -36,
          text: '텔레포트!',
          color: '#38bdf8',
          life: 1.4,
          maxLife: 1.4,
        });
        sound.playTurnChime(true);
        return;
      }

      const blastR = Math.max(36, seed.explosionRadius);
      sound.playExplosion(Math.max(0.8, blastR / 42));
      w.shakeTrauma = Math.min(1, w.shakeTrauma + 0.58 + blastR / 95);

      if (w.terrainCanvas) {
        for (const c of imp.craters) {
          carveCraterOnCanvas(w.terrainCanvas, c, stateRef.current.snapshot.mapId);
          w.animMask?.carveCrater(c);
        }
      }

      // Trigger tank-signature fireball, shockwaves, lightning bolts, orbital beam, embers & acid splashes
      spawnSignatureExplosion(w, imp, seed);

      if (imp.damageEvents.length > 0) {
        w.hitstopUntilMs = nowMs + 65;
      }

      for (const dmg of imp.damageEvents) {
        w.hitFlashes.set(dmg.targetSlotIndex, nowMs + 480);
        const target = w.visualCombatants.find((c) => c.slotIndex === dmg.targetSlotIndex);
        if (target) {
          target.hp = Math.max(0, target.hp - dmg.damage);
          if (target.hp <= 0) {
            target.alive = false;
            // Secondary tank destruction explosion
            w.fireballs.push({
              x: target.x,
              y: target.y - 16,
              radius: 14,
              maxRadius: 72,
              color: '#ef4444',
              life: 0.55,
              maxLife: 0.55,
            });
            w.floatingTexts.push({
              x: target.x,
              y: target.y - 72,
              vy: -56,
              text: '격파!',
              color: '#fb7185',
              life: 1.6,
              maxLife: 1.6,
            });
          } else {
            const nx = Math.max(20, Math.min(MAPS[stateRef.current.snapshot.mapId].width - 20, target.x + dmg.knockbackX));
            if (!w.animMask || !w.animMask.isSolidWorld(nx, target.y - 16)) {
              target.x = nx;
            }
            if (dmg.knockbackY < 0) {
              target.vy = Math.min(target.vy || 0, dmg.knockbackY * 14);
            }
            if (dmg.delayPenalty && dmg.delayPenalty > 0) {
              w.floatingTexts.push({
                x: target.x,
                y: target.y - 72,
                vy: -42,
                text: `EMP 지연 +${dmg.delayPenalty}`,
                color: '#67e8f9',
                life: 1.45,
                maxLife: 1.45,
              });
            }
          }
        }
        w.floatingTexts.push({
          x: (target?.x ?? imp.x) + (Math.random() - 0.5) * 18,
          y: (target?.y ?? imp.y) - 46,
          vy: -52,
          text: dmg.damage >= 260 ? `치명타 -${dmg.damage}!` : `-${dmg.damage}`,
          color: dmg.damage >= 260 ? '#ffedd5' : '#fde047',
          life: 1.55,
          maxLife: 1.55,
        });
      }

      if (imp.hazardCreated) {
        w.visualHazards.push(imp.hazardCreated);
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const canvas = canvasRef.current;
      if (!canvas) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const st = stateRef.current;
      const snap = st.snapshot;
      const mapDef = MAPS[snap.mapId];
      const w = worldRef.current;

      // Advance active projectile animation
      let focusX: number | null = null;
      let focusY: number | null = null;
      let allImpacted = false;

      if (w.animResolutionId && w.animProjectiles.length > 0) {
        if (now >= w.hitstopUntilMs) {
          w.animTimeSec += dt;
        }
        allImpacted = true;

        for (const ap of w.animProjectiles) {
          const localT = w.animTimeSec - ap.seed.launchDelaySec;
          if (localT < 0) {
            allImpacted = false;
            continue;
          }
          const lastT = ap.path[ap.path.length - 1]?.t ?? 0;
          if (localT >= lastT) {
            if (!ap.impacted) {
              ap.impacted = true;
              spawnExplosionVfx(ap.impact, ap.seed, now);
              focusX = ap.impact.x;
              focusY = ap.impact.y;
            }
          } else {
            allImpacted = false;
            const idx = Math.min(ap.path.length - 2, Math.floor(localT * 60));
            const p0 = ap.path[idx];
            const p1 = ap.path[idx + 1];
            const frac = localT * 60 - idx;
            const px = p0.x + (p1.x - p0.x) * frac;
            const py = p0.y + (p1.y - p0.y) * frac;
            focusX = px;
            focusY = py;

            spawnFlightTrailParticle(w.particles, ap.seed, px, py);
          }
        }
      }

      // Real-time gravity fall for tanks whose ground collapsed or who stepped off cliffs
      const activeMask = w.animResolutionId ? w.animMask : w.preAnimMask;
      let anyFalling = false;
      let fallingFocus: { x: number; y: number } | null = null;

      for (const vc of w.visualCombatants) {
        if (!vc.alive) continue;
        const realC = snap.combatants.find((r) => r.slotIndex === vc.slotIndex);
        let targetY: number | null = null;
        if (w.animResolutionId && activeMask) {
          const surface = activeMask.findSurfaceBelow(vc.x, Math.max(0, vc.y - 6));
          targetY = surface !== null ? surface : mapDef.height + 32;
        } else if (realC) {
          targetY = realC.alive ? realC.y : realC.deathReason === 'bungee' ? mapDef.height + 32 : null;
        }

        if (targetY !== null && (vc.y < targetY - 1.5 || (vc.vy ?? 0) < 0)) {
          anyFalling = true;
          fallingFocus = { x: vc.x, y: vc.y };
          vc.vy = Math.min(920, (vc.vy || 0) + 640 * dt);
          vc.y += vc.vy * dt;
          vc.slopeDeg *= Math.max(0, 1 - dt * 5);

          if (vc.y >= targetY) {
            const impactSpeed = vc.vy;
            vc.y = targetY;
            vc.vy = 0;
            if (targetY >= mapDef.height - 8) {
              vc.alive = false;
              sound.playExplosion(0.65);
              w.floatingTexts.push({
                x: vc.x,
                y: mapDef.height - 80,
                vy: -50,
                text: '번지 KO!',
                color: '#fb7185',
                life: 1.5,
                maxLife: 1.5,
              });
              for (let k = 0; k < 12; k++) {
                w.particles.push({
                  x: vc.x + (Math.random() - 0.5) * 32,
                  y: mapDef.height - 16,
                  vx: (Math.random() - 0.5) * 140,
                  vy: -90 - Math.random() * 160,
                  radius: 4 + Math.random() * 4,
                  color: '#7dd3fc',
                  alpha: 0.9,
                  life: 0.55,
                  maxLife: 0.55,
                  gravity: 340,
                  kind: 'spark',
                });
              }
            } else {
              if (activeMask) {
                vc.slopeDeg = activeMask.computeSlopeDeg(vc.x, vc.y);
              }
              if (impactSpeed > 130) {
                w.shakeTrauma = Math.min(1, w.shakeTrauma + 0.16);
                const mot = w.tankMotion.get(vc.slotIndex) ?? { wheelPhase: 0, moveActivity: 0 };
                mot.moveActivity = 1.0;
                w.tankMotion.set(vc.slotIndex, mot);
                for (let k = 0; k < 8; k++) {
                  w.particles.push({
                    x: vc.x + (Math.random() - 0.5) * 34,
                    y: vc.y - 2,
                    vx: (Math.random() - 0.5) * 110,
                    vy: -25 - Math.random() * 55,
                    radius: 3.5 + Math.random() * 3.5,
                    color: mapDef.id === 'volcano' ? '#78716c' : 'rgba(203, 213, 225, 0.8)',
                    alpha: 0.7,
                    life: 0.45,
                    maxLife: 0.45,
                    gravity: 80,
                    kind: 'smoke',
                  });
                }
              }
            }
          }
        }
      }

      if (w.animResolutionId && w.animProjectiles.length > 0 && allImpacted) {
        if (w.impactClearAtMs === 0) {
          w.impactClearAtMs = now + 1300;
        }
        if (anyFalling) {
          w.impactClearAtMs = Math.max(w.impactClearAtMs, now + 550);
        }
        if (!anyFalling && now >= w.impactClearAtMs) {
          w.visualCombatants = stateRef.current.snapshot.combatants.map((c) => ({ ...c }));
          w.visualHazards = stateRef.current.snapshot.hazards.map((h) => ({ ...h }));
          w.syncedCraterCount = stateRef.current.snapshot.craters.length;
          w.animResolutionId = null;
          w.animShooterSlotIndex = null;
          w.animProjectiles = [];
          w.animMask = null;
          w.impactClearAtMs = 0;
          w.impactFocus = null;
          stateRef.current.onAnimationComplete();
        }
      }

      // Update VFX particles, fireballs, shockwaves
      for (let i = w.fireballs.length - 1; i >= 0; i--) {
        const fb = w.fireballs[i];
        fb.life -= dt;
        if (fb.life <= 0) {
          w.fireballs.splice(i, 1);
          continue;
        }
        const prog = 1 - fb.life / fb.maxLife;
        fb.radius = fb.maxRadius * Math.sin(prog * Math.PI * 0.5);
      }

      // Update VFX particles
      for (let i = w.particles.length - 1; i >= 0; i--) {
        const p = w.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          w.particles.splice(i, 1);
          continue;
        }
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.alpha = Math.max(0, p.life / p.maxLife);
      }

      for (let i = w.shockwaves.length - 1; i >= 0; i--) {
        const s = w.shockwaves[i];
        s.life -= dt;
        if (s.life <= 0) {
          w.shockwaves.splice(i, 1);
          continue;
        }
        const prog = 1 - s.life / s.maxLife;
        s.radius = s.maxRadius * prog;
      }

      for (let i = w.beams.length - 1; i >= 0; i--) {
        w.beams[i].life -= dt;
        if (w.beams[i].life <= 0) w.beams.splice(i, 1);
      }

      for (let i = w.lightningArcs.length - 1; i >= 0; i--) {
        w.lightningArcs[i].life -= dt;
        if (w.lightningArcs[i].life <= 0) w.lightningArcs.splice(i, 1);
      }

      for (const mot of w.tankMotion.values()) {
        if (mot.moveActivity > 0) {
          mot.moveActivity = Math.max(0, mot.moveActivity - dt * 4.5);
        }
      }

      for (let i = w.floatingTexts.length - 1; i >= 0; i--) {
        const ft = w.floatingTexts[i];
        ft.life -= dt;
        ft.y += ft.vy * dt;
        if (ft.life <= 0) w.floatingTexts.splice(i, 1);
      }

      // Wind streaks drift
      for (const ws of w.windStreaks) {
        ws.x += snap.wind * 26 * ws.speedMul * dt;
        if (ws.x > mapDef.width + 60) ws.x = -60;
        if (ws.x < -60) ws.x = mapDef.width + 60;
      }

      w.shakeTrauma = Math.max(0, w.shakeTrauma - dt * 1.9);

      // Camera target (hold on impactFocus during explosion showcase!)
      let targetCamX = w.camX;
      let targetCamY = w.camY;
      if (st.cameraMode === 'overview') {
        targetCamX = mapDef.width / 2;
        targetCamY = mapDef.height / 2 + 45;
      } else if (focusX !== null && focusY !== null) {
        targetCamX = focusX;
        targetCamY = Math.max(180, Math.min(820, focusY));
      } else if (fallingFocus !== null) {
        targetCamX = fallingFocus.x;
        targetCamY = Math.max(180, Math.min(860, fallingFocus.y));
      } else if (w.impactFocus && now < w.impactFocus.untilMs) {
        targetCamX = w.impactFocus.x;
        targetCamY = Math.max(180, Math.min(820, w.impactFocus.y + 20));
      } else if (now > w.manualPanUntilMs) {
        const active = w.visualCombatants.find((c) => c.slotIndex === snap.activeSlotIndex);
        if (active) {
          targetCamX = active.x;
          targetCamY = Math.max(210, Math.min(820, active.y - 30));
        }
      }

      const lerp = 1 - Math.exp(-6.5 * dt);
      w.camX += (targetCamX - w.camX) * lerp;
      w.camY += (targetCamY - w.camY) * lerp;

      // Render Frame
      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Sky Background
      const bgImg = st.assets?.backgrounds[snap.mapId];
      if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
        const bgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
        const viewAspect = rect.width / rect.height;
        let dw = rect.width;
        let dh = rect.height;
        if (viewAspect > bgAspect) {
          dh = rect.width / bgAspect;
        } else {
          dw = rect.height * bgAspect;
        }
        // Subtle parallax shift based on camera X
        const parallaxX = ((w.camX - mapDef.width / 2) / mapDef.width) * -45;
        ctx.drawImage(bgImg, (rect.width - dw) / 2 + parallaxX, (rect.height - dh) / 2, dw, dh);
      } else {
        const grad = ctx.createLinearGradient(0, 0, 0, rect.height);
        grad.addColorStop(0, mapDef.skyTop);
        grad.addColorStop(1, mapDef.skyBottom);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, rect.width, rect.height);
      }

      // Compute world transform
      const viewScale =
        st.cameraMode === 'overview'
          ? Math.min(rect.width / mapDef.width, rect.height / mapDef.height) * 0.96
          : Math.max(rect.width / 1180, rect.height / 660) * w.camZoom;

      const shakePx = w.shakeTrauma * w.shakeTrauma * 14;
      const sx = (Math.random() - 0.5) * shakePx;
      const sy = (Math.random() - 0.5) * shakePx;

      ctx.translate(rect.width / 2 + sx, rect.height / 2 + sy);
      ctx.scale(viewScale, viewScale);
      ctx.translate(-w.camX, -w.camY);

      // 2. Wind particles in sky
      if (Math.abs(snap.wind) > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        for (const ws of w.windStreaks) {
          ctx.globalAlpha = ws.alpha * (Math.abs(snap.wind) / 12 + 0.25);
          ctx.beginPath();
          ctx.moveTo(ws.x, ws.y);
          ctx.lineTo(ws.x + Math.sign(snap.wind) * ws.len, ws.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3. Destructible Terrain Offscreen Canvas
      if (w.terrainCanvas) {
        ctx.drawImage(w.terrainCanvas, 0, 0, mapDef.width, mapDef.height);
      }

      // 4. Abyss / Void Hazard Mist at bottom
      const abyssGrad = ctx.createLinearGradient(0, mapDef.height - 65, 0, mapDef.height + 30);
      abyssGrad.addColorStop(0, 'rgba(0,0,0,0)');
      abyssGrad.addColorStop(1, mapDef.waterColor);
      ctx.fillStyle = abyssGrad;
      ctx.fillRect(-100, mapDef.height - 65, mapDef.width + 200, 120);

      // 5. Bio-Acid & Napalm Hazard Zones
      for (const h of w.visualHazards) {
        ctx.save();
        const pulse = 0.72 + Math.sin(now * 0.008) * 0.18;
        const [hr, hg, hb] = hexToRgb(h.color || '#22c55e');
        const hGrad = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, h.radius);
        hGrad.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, ${0.46 * pulse})`);
        hGrad.addColorStop(0.7, `rgba(${hr}, ${hg}, ${hb}, ${0.22 * pulse})`);
        hGrad.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
        ctx.fillStyle = hGrad;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 6. Combatants (Tank Hulls + Articulated Rotating Barrels + UI Plates)
      for (const c of w.visualCombatants) {
        if (!c.alive) continue;
        const def = TANKS[c.tankId];
        const m = TANK_SPRITE_METRICS[c.tankId];
        const tankSprites = st.assets?.tanks[c.tankId];
        const isActive =
          w.animResolutionId
            ? c.slotIndex === w.animShooterSlotIndex
            : c.slotIndex === snap.activeSlotIndex && snap.phase !== 'gameover';
        const isMe = c.slotIndex === st.mySlotIndex;
        const flashUntil = w.hitFlashes.get(c.slotIndex) ?? 0;
        const isHitFlashing = now < flashUntil;
        const hitJitterX = isHitFlashing ? Math.sin(now * 0.09) * 4 : 0;

        ctx.save();
        ctx.translate(c.x + hitJitterX, c.y);

        // Active tank pulsing spotlight ring
        if (isActive) {
          const pulse = 0.65 + Math.sin(now * 0.007) * 0.25;
          ctx.save();
          ctx.strokeStyle = c.color;
          ctx.lineWidth = 3;
          ctx.globalAlpha = pulse;
          ctx.beginPath();
          ctx.ellipse(0, -2, 34, 9, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Ground shadow
        ctx.fillStyle = 'rgba(0,0,0,0.34)';
        ctx.beginPath();
        ctx.ellipse(0, 1, 28, 6, 0, 0, Math.PI * 2);
        ctx.fill();

        // Slope tilt + facing mirror + suspension bounce/pitch when driving + firing recoil kick
        ctx.save();
        const isShootingNow = w.animShooterSlotIndex === c.slotIndex && w.animTimeSec < 0.25;
        const recoil = isShootingNow ? Math.max(0, 1 - w.animTimeSec / 0.25) * 6 : 0;
        const mot = w.tankMotion.get(c.slotIndex);
        const moveActivity = mot?.moveActivity ?? 0;
        const wheelPhase = mot?.wheelPhase ?? 0;
        const isSpider = c.tankId === 'gecko';
        const bounceY =
          moveActivity > 0.01
            ? -Math.abs(Math.sin(wheelPhase * (isSpider ? 2.1 : 1.45))) * (isSpider ? 3.8 : 2.6) * moveActivity -
              (Math.sin(wheelPhase * 3.1) * 0.5 + 0.5) * 0.8 * moveActivity
            : 0;
        const rockRad =
          moveActivity > 0.01 ? Math.sin(wheelPhase * 1.15) * (isSpider ? 0.075 : 0.052) * moveActivity : 0;
        const squashY =
          moveActivity > 0.01 ? 1 - Math.sin(wheelPhase * 2.9) * 0.025 * moveActivity : 1;

        ctx.translate(0, bounceY);
        ctx.rotate((c.slopeDeg * 0.55 * Math.PI) / 180 + rockRad);
        ctx.scale(c.facing, squashY);

        const sideImg = tankSprites?.side;
        if (sideImg && sideImg.complete && sideImg.naturalWidth > 0) {
          ctx.drawImage(sideImg, -m.drawW / 2 - recoil, -m.drawH + 2, m.drawW, m.drawH);
          drawTankWheelMotion(ctx, c.tankId, m.drawW, m.drawH, wheelPhase * c.facing, moveActivity);
          drawTankAmbientEffects(ctx, c.tankId, c.slotIndex, m.drawW, m.drawH, recoil, now, isActive);
        } else {
          // Vector fallback while images load
          ctx.fillStyle = def.accentColor;
          ctx.fillRect(-26, -24, 52, 22);
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 3;
          ctx.strokeRect(-26, -24, 52, 22);
        }
        ctx.restore();

        // Tank hit flash highlight aura
        if (isHitFlashing) {
          ctx.save();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.beginPath();
          ctx.arc(0, -22, 34, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Aim protractor arc on active tank
        if (isActive && !w.animResolutionId) {
          const muzzle = getMuzzleWorldPosition(c);
          const localMx = muzzle.x - c.x;
          const localMy = muzzle.y - c.y;

          ctx.save();
          // Protractor sector
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          const startAng = c.facing === 1 ? -Math.PI / 2 : -Math.PI;
          const endAng = c.facing === 1 ? 0 : -Math.PI / 2;
          ctx.arc(0, -18, 48, startAng, endAng);
          ctx.stroke();

          // Short dotted aim guide line
          ctx.strokeStyle = c.color;
          ctx.lineWidth = 2.5;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.moveTo(localMx, localMy);
          const guideLen = 18 + (st.aimPowerPreview / 100) * 70;
          ctx.lineTo(localMx + Math.cos(muzzle.rad) * guideLen, localMy + Math.sin(muzzle.rad) * guideLen);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // Overhead Nameplate + HP Bar
        const barW = 58;
        const barH = 7;
        const hpRatio = Math.max(0, Math.min(1, c.hp / c.maxHp));
        const plateY = -66;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.beginPath();
        ctx.roundRect(-barW / 2 - 2, plateY - 2, barW + 4, barH + 4, 4);
        ctx.fill();

        ctx.fillStyle = hpRatio > 0.45 ? '#22c55e' : hpRatio > 0.22 ? '#f59e0b' : '#ef4444';
        ctx.fillRect(-barW / 2, plateY, barW * hpRatio, barH);

        // Active indicator bounce arrow
        if (isActive) {
          const bob = Math.sin(now * 0.008) * 4;
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.moveTo(0, plateY - 18 + bob);
          ctx.lineTo(-7, plateY - 27 + bob);
          ctx.lineTo(7, plateY - 27 + bob);
          ctx.closePath();
          ctx.fill();
        }

        ctx.font = '700 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        const tag = isMe
          ? `★ ${c.name}`
          : c.kind === 'ai'
            ? c.name.startsWith('AI')
              ? c.name
              : `[AI] ${c.name}`
            : c.name;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
        ctx.strokeText(tag, 0, plateY - 6);
        ctx.fillStyle = c.color;
        ctx.fillText(tag, 0, plateY - 6);

        ctx.restore();
      }

      // 7. Flying Projectiles
      if (w.animResolutionId) {
        for (const ap of w.animProjectiles) {
          const localT = w.animTimeSec - ap.seed.launchDelaySec;
          if (localT < 0 || ap.impacted) continue;
          const idx = Math.min(ap.path.length - 2, Math.floor(localT * 60));
          const p0 = ap.path[Math.max(0, idx)];
          const p1 = ap.path[Math.min(ap.path.length - 1, idx + 1)];
          if (!p0 || !p1) continue;
          const frac = Math.max(0, Math.min(1, localT * 60 - Math.max(0, idx)));
          const px = p0.x + (p1.x - p0.x) * frac;
          const py = p0.y + (p1.y - p0.y) * frac;
          const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);

          ctx.save();
          ctx.translate(px, py);
          drawCustomProjectile(ctx, ap.seed, angle, now);
          ctx.restore();
        }
      }

      // 8. Orbital Beams, Fireballs, Shockwaves, Lightning, Particles & Floating Texts
      for (const b of w.beams) {
        const a = Math.max(0, b.life / b.maxLife);
        ctx.save();
        ctx.globalAlpha = a;
        const grad = ctx.createLinearGradient(b.x - b.width / 2, 0, b.x + b.width / 2, 0);
        grad.addColorStop(0, 'rgba(253, 224, 71, 0)');
        grad.addColorStop(0.35, b.color);
        grad.addColorStop(0.5, '#ffffff');
        grad.addColorStop(0.65, b.color);
        grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(b.x - b.width / 2, 0, b.width, b.y + 20);
        ctx.restore();
      }

      drawLightningArcs(ctx, w.lightningArcs);

      for (const fb of w.fireballs) {
        const a = Math.max(0, fb.life / fb.maxLife);
        ctx.save();
        ctx.globalAlpha = a;
        const fGrad = ctx.createRadialGradient(fb.x, fb.y, 2, fb.x, fb.y, Math.max(4, fb.radius));
        fGrad.addColorStop(0, '#ffffff');
        fGrad.addColorStop(0.32, '#fef08a');
        fGrad.addColorStop(0.68, fb.color);
        fGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.arc(fb.x, fb.y, fb.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      for (const s of w.shockwaves) {
        const a = Math.max(0, s.life / s.maxLife);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 5 * a + 1.5;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (const p of w.particles) {
        ctx.save();
        ctx.globalAlpha = p.kind === 'smoke' ? p.alpha * 0.55 : p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      for (const ft of w.floatingTexts) {
        const a = Math.max(0, Math.min(1, ft.life / ft.maxLife));
        const popScale = Math.min(1.25, 0.9 + (1 - a) * 0.45);
        ctx.save();
        ctx.translate(ft.x, ft.y);
        ctx.scale(popScale, popScale);
        ctx.globalAlpha = a;
        ctx.font = '900 23px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#0f172a';
        ctx.strokeText(ft.text, 0, 0);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, 0, 0);
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    const canvasEl = canvasRef.current;
    const ro =
      canvasEl && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!canvasRef.current) return;
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const r = canvasRef.current.getBoundingClientRect();
            const nw = Math.max(1, Math.round(r.width * dpr));
            const nh = Math.max(1, Math.round(r.height * dpr));
            if (canvasRef.current.width !== nw || canvasRef.current.height !== nh) {
              canvasRef.current.width = nw;
              canvasRef.current.height = nh;
            }
          })
        : null;
    if (ro && canvasEl) ro.observe(canvasEl);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        touchAction: 'none',
        cursor: 'grab',
      }}
    />
  );
}
