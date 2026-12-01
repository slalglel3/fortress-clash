import { useEffect, useRef } from 'react';
import { getProjectilePropKey, type LoadedAssets } from '../assets/assetLoader';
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

interface ActiveAnimProjectile {
  seed: ProjectileSeed;
  path: ProjectilePathPoint[];
  impact: ProjectileImpact;
  impacted: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

interface BeamEffect {
  x: number;
  y: number;
  width: number;
  color: string;
  life: number;
  maxLife: number;
}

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
    visualCombatants: CombatantState[];
    visualHazards: HazardZone[];
    animResolutionId: string | null;
    animTimeSec: number;
    animProjectiles: ActiveAnimProjectile[];
    particles: Particle[];
    shockwaves: Shockwave[];
    beams: BeamEffect[];
    floatingTexts: FloatingText[];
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
    visualCombatants: [],
    visualHazards: [],
    animResolutionId: null,
    animTimeSec: 0,
    animProjectiles: [],
    particles: [],
    shockwaves: [],
    beams: [],
    floatingTexts: [],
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
      w.visualCombatants = snapshot.combatants.map((c) => ({ ...c }));
      w.visualHazards = snapshot.hazards.map((h) => ({ ...h }));
      w.animResolutionId = null;
      w.animProjectiles = [];
      w.particles = [];
      w.shockwaves = [];
      w.beams = [];
      w.floatingTexts = [];
      const active = snapshot.combatants.find((c) => c.slotIndex === snapshot.activeSlotIndex);
      if (active) {
        w.camX = active.x;
        w.camY = active.y - 80;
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
      w.visualCombatants = snapshot.combatants.map((c) => ({ ...c }));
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
    w.animTimeSec = 0;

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

    // Launch muzzle sound + puff for first burst immediately
    const tankId = pendingResolution.projectiles[0].tankId;
    sound.playFire(tankId === 'ion' ? 'laser' : tankId === 'carrot' || tankId === 'missile' ? 'rocket' : 'cannon');
    const shooter = w.visualCombatants.find((c) => c.slotIndex === pendingResolution.shooterSlotIndex);
    if (shooter) {
      const muzzle = getMuzzleWorldPosition({
        ...shooter,
        facing: pendingResolution.facing,
        aimAngleDeg: pendingResolution.angleDeg,
      });
      for (let i = 0; i < 12; i++) {
        const ang = muzzle.rad + (Math.random() - 0.5) * 0.85;
        const spd = 70 + Math.random() * 140;
        w.particles.push({
          x: muzzle.x,
          y: muzzle.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          radius: 4 + Math.random() * 6,
          color: i % 2 === 0 ? '#fde047' : '#fb923c',
          alpha: 1,
          life: 0.35 + Math.random() * 0.2,
          maxLife: 0.55,
          gravity: -20,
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
    let completionScheduled = false;

    const spawnExplosionVfx = (imp: ProjectileImpact, seed: ProjectileSeed) => {
      const w = worldRef.current;
      if (imp.outOfBounds) return;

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
          maxRadius: 72,
          color: '#38bdf8',
          life: 0.45,
          maxLife: 0.45,
        });
        w.floatingTexts.push({
          x: imp.x,
          y: imp.y - 45,
          vy: -36,
          text: '텔레포트!',
          color: '#38bdf8',
          life: 1.2,
          maxLife: 1.2,
        });
        sound.playTurnChime(true);
        return;
      }

      sound.playExplosion(Math.max(0.7, seed.explosionRadius / 44));
      w.shakeTrauma = Math.min(1, w.shakeTrauma + 0.45 + seed.explosionRadius / 120);

      if (w.terrainCanvas) {
        for (const c of imp.craters) {
          carveCraterOnCanvas(w.terrainCanvas, c, stateRef.current.snapshot.mapId);
        }
      }

      if (seed.special === 'orbital') {
        w.beams.push({
          x: imp.x,
          y: imp.y,
          width: seed.explosionRadius * 1.15,
          color: '#c084fc',
          life: 0.65,
          maxLife: 0.65,
        });
      }

      w.shockwaves.push({
        x: imp.x,
        y: imp.y,
        radius: 10,
        maxRadius: Math.max(40, seed.explosionRadius * 1.45),
        color: seed.special === 'gravity' ? '#f43f5e' : seed.color,
        life: 0.42,
        maxLife: 0.42,
      });

      const count = 24;
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.35;
        const spd = 60 + Math.random() * 210;
        w.particles.push({
          x: imp.x,
          y: imp.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 60,
          radius: 3 + Math.random() * 6,
          color: i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? seed.color : '#ef4444',
          alpha: 1,
          life: 0.45 + Math.random() * 0.35,
          maxLife: 0.8,
          gravity: 340,
        });
      }

      for (const dmg of imp.damageEvents) {
        const target = w.visualCombatants.find((c) => c.slotIndex === dmg.targetSlotIndex);
        if (target) {
          target.hp = Math.max(0, target.hp - dmg.damage);
          if (target.hp <= 0) target.alive = false;
        }
        w.floatingTexts.push({
          x: (target?.x ?? imp.x) + (Math.random() - 0.5) * 20,
          y: (target?.y ?? imp.y) - 42,
          vy: -48,
          text: `-${dmg.damage}`,
          color: '#fde047',
          life: 1.3,
          maxLife: 1.3,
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

      if (w.animResolutionId && w.animProjectiles.length > 0) {
        w.animTimeSec += dt;
        let allImpacted = true;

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
              spawnExplosionVfx(ap.impact, ap.seed);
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

            if (Math.random() < 0.7) {
              w.particles.push({
                x: px,
                y: py,
                vx: (Math.random() - 0.5) * 18,
                vy: (Math.random() - 0.5) * 18,
                radius: 3.5 + Math.random() * 2.5,
                color: ap.seed.trailColor,
                alpha: 0.8,
                life: 0.32,
                maxLife: 0.32,
                gravity: -15,
              });
            }
          }
        }

        if (allImpacted && !completionScheduled) {
          completionScheduled = true;
          // Sync bungee / final tank positions smoothly
          for (const realC of snap.combatants) {
            const vc = w.visualCombatants.find((v) => v.slotIndex === realC.slotIndex);
            if (vc && vc.alive && !realC.alive && realC.deathReason === 'bungee') {
              w.floatingTexts.push({
                x: vc.x,
                y: mapDef.height - 80,
                vy: -50,
                text: '번지 KO!',
                color: '#fb7185',
                life: 1.5,
                maxLife: 1.5,
              });
            }
          }
          w.visualCombatants = snap.combatants.map((c) => ({ ...c }));
          w.visualHazards = snap.hazards.map((h) => ({ ...h }));
          window.setTimeout(() => {
            completionScheduled = false;
            w.animResolutionId = null;
            w.animProjectiles = [];
            stateRef.current.onAnimationComplete();
          }, 650);
        }
      } else {
        completionScheduled = false;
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

      // Camera target
      let targetCamX = w.camX;
      let targetCamY = w.camY;
      if (st.cameraMode === 'overview') {
        targetCamX = mapDef.width / 2;
        targetCamY = mapDef.height / 2;
      } else if (focusX !== null && focusY !== null) {
        targetCamX = focusX;
        targetCamY = Math.max(180, Math.min(820, focusY));
      } else if (now > w.manualPanUntilMs) {
        const active = w.visualCombatants.find((c) => c.slotIndex === snap.activeSlotIndex);
        if (active) {
          targetCamX = active.x;
          targetCamY = Math.max(220, Math.min(780, active.y - 75));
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

      // 5. Bio-Flame Hazard Zones
      for (const h of w.visualHazards) {
        ctx.save();
        const pulse = 0.72 + Math.sin(now * 0.008) * 0.18;
        const hGrad = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, h.radius);
        hGrad.addColorStop(0, `rgba(74, 222, 128, ${0.42 * pulse})`);
        hGrad.addColorStop(0.7, `rgba(22, 163, 74, ${0.24 * pulse})`);
        hGrad.addColorStop(1, 'rgba(22, 163, 74, 0)');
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
        const isActive = c.slotIndex === snap.activeSlotIndex && snap.phase !== 'gameover';
        const isMe = c.slotIndex === st.mySlotIndex;

        ctx.save();
        ctx.translate(c.x, c.y);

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

        // Slope tilt + facing mirror
        ctx.save();
        ctx.rotate((c.slopeDeg * 0.55 * Math.PI) / 180);
        ctx.scale(c.facing, 1);

        if (tankSprites && tankSprites.hull.complete && tankSprites.barrel.complete) {
          const drawScale = 76 / m.origW;
          const ox = -m.origW * 0.5 * drawScale;
          const oy = -m.origH * drawScale;

          // Hull
          ctx.drawImage(
            tankSprites.hull,
            ox + m.hullOffsetX * drawScale,
            oy + m.hullOffsetY * drawScale,
            m.hullW * drawScale,
            m.hullH * drawScale,
          );

          // Articulated Barrel rotated around turret mantle pivot
          ctx.save();
          ctx.translate(ox + m.pivotX * drawScale, oy + m.pivotY * drawScale);
          const rotRad = -((c.aimAngleDeg - m.nativeAngleDeg) * Math.PI) / 180;
          ctx.rotate(rotRad);
          ctx.drawImage(
            tankSprites.barrel,
            (m.barrelOffsetX - m.pivotX) * drawScale,
            (m.barrelOffsetY - m.pivotY) * drawScale,
            m.barrelW * drawScale,
            m.barrelH * drawScale,
          );
          ctx.restore();
        } else {
          // Vector fallback while images load
          ctx.fillStyle = def.accentColor;
          ctx.fillRect(-26, -24, 52, 22);
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 3;
          ctx.strokeRect(-26, -24, 52, 22);
        }
        ctx.restore();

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
          const guideLen = 36 + (st.aimPowerPreview / 100) * 52;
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
          ctx.rotate(angle);
          const propKey = ap.seed.isTeleport ? 'item_teleport' : getProjectilePropKey(ap.seed.tankId);
          const propImg = st.assets?.props[propKey];
          if (propImg && propImg.complete && propImg.naturalWidth > 0) {
            const size = 22;
            const aspect = propImg.naturalWidth / propImg.naturalHeight;
            ctx.drawImage(propImg, (-size * aspect) / 2, -size / 2, size * aspect, size);
          } else {
            ctx.fillStyle = ap.seed.color;
            ctx.beginPath();
            ctx.arc(0, 0, 7, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 8. Orbital Beams, Shockwaves, Particles & Floating Texts
      for (const b of w.beams) {
        const a = Math.max(0, b.life / b.maxLife);
        ctx.save();
        ctx.globalAlpha = a;
        const grad = ctx.createLinearGradient(b.x - b.width / 2, 0, b.x + b.width / 2, 0);
        grad.addColorStop(0, 'rgba(192, 132, 252, 0)');
        grad.addColorStop(0.5, '#f0abfc');
        grad.addColorStop(1, 'rgba(192, 132, 252, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(b.x - b.width / 2, 0, b.width, b.y + 20);
        ctx.restore();
      }

      for (const s of w.shockwaves) {
        const a = Math.max(0, s.life / s.maxLife);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 4 * a + 1;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (const p of w.particles) {
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      for (const ft of w.floatingTexts) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, ft.life / ft.maxLife));
        ctx.font = '900 20px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#0f172a';
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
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
