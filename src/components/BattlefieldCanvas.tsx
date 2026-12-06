import { useEffect, useRef } from 'react';
import type { MutableRefObject, RefObject } from 'react';
import { type LoadedAssets } from '../assets/assetLoader';
import { TANK_SPRITE_METRICS } from '../assets/tankSpriteManifest';
import { sound } from '../audio/soundSynth';
import type { FortressMatch } from '../engine/gameEngine';
import { getMuzzleWorldPosition } from '../engine/physics';
import { MAPS, TANKS } from '../engine/tanks';
import { TerrainMask } from '../engine/terrain';
import type {
  CombatantState,
  CraterEvent,
  MapId,
  MatchStateSnapshot,
  MatchStepEvent,
  ProjectileImpact,
  ProjectileSeed,
} from '../engine/types';
import {
  drawCustomProjectile,
  drawLightningArcs,
  drawTankAmbientEffects,
  drawTankWheelMotion,
  spawnFlightTrailParticle,
  spawnSignatureExplosion,
  spawnSignatureMuzzleVfx,
  type VfxBeam,
  type VfxFireball,
  type VfxLightningArc,
  type VfxParticle,
  type VfxShockwave,
} from './vfxRenderer';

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
  canPreAim: boolean;
  cameraMode: 'follow' | 'overview';
  snapToken: number;
  aimPowerPreview: number;
  assets: LoadedAssets | null;
  liveMatchRef: RefObject<FortressMatch | null>;
  eventQueueRef: MutableRefObject<MatchStepEvent[]>;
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
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = def.charredColor;
    ctx.beginPath();
    ctx.arc(x, y, r + 3.5, 0, Math.PI * 2);
    ctx.fill();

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
  canPreAim,
  cameraMode,
  snapToken,
  aimPowerPreview,
  assets,
  liveMatchRef,
  eventQueueRef,
}: BattlefieldCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef({
    snapshot,
    mySlotIndex,
    canPreAim,
    cameraMode,
    aimPowerPreview,
    assets,
    liveMatchRef,
    eventQueueRef,
  });
  stateRef.current = {
    snapshot,
    mySlotIndex,
    canPreAim,
    cameraMode,
    aimPowerPreview,
    assets,
    liveMatchRef,
    eventQueueRef,
  };

  const worldRef = useRef<{
    mapKey: string;
    terrainCanvas: HTMLCanvasElement | null;
    syncedCraterCount: number;
    prevPos: Map<number, { x: number; y: number }>;
    particles: Particle[];
    fireballs: FireballFlash[];
    shockwaves: Shockwave[];
    beams: BeamEffect[];
    lightningArcs: VfxLightningArc[];
    floatingTexts: FloatingText[];
    hitFlashes: Map<number, number>;
    recoilUntilMs: Map<number, number>;
    tankMotion: Map<
      number,
      {
        wheelPhase: number;
        targetWheelPhase: number;
        moveActivity: number;
        joltAmp: number;
        joltPhase: number;
      }
    >;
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
    prevPos: new Map(),
    particles: [],
    fireballs: [],
    shockwaves: [],
    beams: [],
    lightningArcs: [],
    floatingTexts: [],
    hitFlashes: new Map(),
    recoilUntilMs: new Map(),
    tankMotion: new Map(),
    impactFocus: null,
    hitstopUntilMs: 0,
    shakeTrauma: 0,
    camX: 1100,
    camY: 560,
    camZoom: 1,
    manualPanUntilMs: 0,
    windStreaks: Array.from({ length: 34 }, (_, i) => ({
      x: (i * 197) % 2200,
      y: 40 + ((i * 131) % 720),
      len: 28 + (i % 5) * 14,
      speedMul: 0.7 + (i % 4) * 0.25,
      alpha: 0.14 + (i % 3) * 0.08,
    })),
  });

  // Reset / sync offscreen terrain & tank driving wheel motion when snapshot changes
  useEffect(() => {
    const w = worldRef.current;
    const key = `${snapshot.mapId}_${snapshot.seed}`;
    if (w.mapKey !== key) {
      w.mapKey = key;
      const mask = new TerrainMask(snapshot.mapId, snapshot.seed, snapshot.craters);
      w.terrainCanvas = buildOffscreenTerrain(mask);
      w.syncedCraterCount = snapshot.craters.length;
      w.prevPos.clear();
      for (const c of snapshot.combatants) {
        w.prevPos.set(c.slotIndex, { x: c.x, y: c.y });
      }
      w.particles = [];
      w.fireballs = [];
      w.shockwaves = [];
      w.beams = [];
      w.lightningArcs = [];
      w.floatingTexts = [];
      w.hitFlashes.clear();
      w.recoilUntilMs.clear();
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

    if (snapshot.phase !== 'resolving') {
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

      for (const c of snapshot.combatants) {
        const prev = w.prevPos.get(c.slotIndex);
        if (prev && c.alive) {
          const dx = c.x - prev.x;
          const dy = c.y - prev.y;
          if (Math.abs(dx) > 0.05) {
            const mot = w.tankMotion.get(c.slotIndex) ?? {
              wheelPhase: 0,
              targetWheelPhase: 0,
              moveActivity: 0,
              joltAmp: 0,
              joltPhase: 0,
            };
            mot.targetWheelPhase += dx / 4.5;
            mot.moveActivity = 1.0;
            if (Math.abs(dy) >= 1.5) {
              mot.joltAmp = Math.min(1.0, Math.max(mot.joltAmp, 0.35 + Math.min(0.65, Math.abs(dy) * 0.14)));
              for (let k = 0; k < 2; k++) {
                w.particles.push({
                  x: c.x - Math.sign(dx) * 14 + (Math.random() - 0.5) * 10,
                  y: c.y - 2,
                  vx: -Math.sign(dx) * (26 + Math.random() * 35),
                  vy: -24 - Math.random() * 32,
                  radius: 2.2 + Math.random() * 2,
                  color: snapshot.mapId === 'volcano' ? '#a8a29e' : '#d6d3d1',
                  alpha: 0.85,
                  life: 0.34,
                  maxLife: 0.34,
                  gravity: 140,
                  kind: 'spark',
                });
              }
            }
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
        w.prevPos.set(c.slotIndex, { x: c.x, y: c.y });
      }
    }
  }, [snapshot]);

  // Snap camera back to active/own tank on snapToken increment
  useEffect(() => {
    const w = worldRef.current;
    w.manualPanUntilMs = 0;
    const snap = stateRef.current.snapshot;
    const focus =
      snap.combatants.find((c) => c.slotIndex === stateRef.current.mySlotIndex && c.alive) ??
      snap.combatants.find((c) => c.slotIndex === snap.activeSlotIndex);
    if (focus) {
      w.camX = focus.x;
      w.camY = focus.y - 80;
    }
  }, [snapToken]);

  // Touch / Mouse camera pan only (aiming uses the bottom D-pad joystick exclusively to prevent pan misfires)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let pointerId: number | null = null;
    let panning = false;
    let lastClientX = 0;
    let lastClientY = 0;

    const getCanvasScale = () => {
      const w = worldRef.current;
      const rect = canvas.getBoundingClientRect();
      const mapDef = MAPS[stateRef.current.snapshot.mapId];
      return stateRef.current.cameraMode === 'overview'
        ? Math.min(rect.width / mapDef.width, rect.height / mapDef.height) * 0.96
        : Math.max(rect.width / 1180, rect.height / 660) * w.camZoom;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (pointerId !== null) return;
      pointerId = e.pointerId;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
      panning = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId || !panning) return;
      const dx = e.clientX - lastClientX;
      const dy = e.clientY - lastClientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      const w = worldRef.current;
      const baseScale = getCanvasScale();
      w.camX = Math.max(180, Math.min(2020, w.camX - dx / baseScale));
      w.camY = Math.max(140, Math.min(960, w.camY - dy / baseScale));
      w.manualPanUntilMs = Date.now() + 3500;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      panning = false;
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

  // Main 60fps render loop rendering live OO world objects
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const handleExplosionEvent = (
      imp: ProjectileImpact,
      seed: ProjectileSeed,
      liveCombatants: CombatantState[],
      nowMs: number,
    ) => {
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

      w.impactFocus = { x: imp.x, y: imp.y, untilMs: nowMs + 1650 };

      if (seed.isTeleport && imp.teleportedSlot) {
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
      sound.playExplosion(Math.max(0.8, blastR / 42), seed.tankId, seed.weaponSlot);
      w.shakeTrauma = Math.min(1, w.shakeTrauma + 0.58 + blastR / 95);

      spawnSignatureExplosion(w, imp, seed);

      if (imp.damageEvents.length > 0) {
        w.hitstopUntilMs = nowMs + 65;
      }

      for (const dmg of imp.damageEvents) {
        w.hitFlashes.set(dmg.targetSlotIndex, nowMs + 480);
        const target = liveCombatants.find((c) => c.slotIndex === dmg.targetSlotIndex);
        if (dmg.killed) {
          w.fireballs.push({
            x: target?.x ?? imp.x,
            y: (target?.y ?? imp.y) - 16,
            radius: 14,
            maxRadius: 72,
            color: '#ef4444',
            life: 0.55,
            maxLife: 0.55,
          });
          w.floatingTexts.push({
            x: target?.x ?? imp.x,
            y: (target?.y ?? imp.y) - 72,
            vy: -56,
            text: '격파!',
            color: '#fb7185',
            life: 1.6,
            maxLife: 1.6,
          });
        } else if (dmg.delayPenalty && dmg.delayPenalty > 0) {
          w.floatingTexts.push({
            x: target?.x ?? imp.x,
            y: (target?.y ?? imp.y) - 72,
            vy: -42,
            text: `EMP 지연 +${dmg.delayPenalty}`,
            color: '#67e8f9',
            life: 1.45,
            maxLife: 1.45,
          });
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
      const liveMatch = st.liveMatchRef.current;
      const mapDef = MAPS[snap.mapId];
      const w = worldRef.current;

      const combatantsToDraw = liveMatch ? liveMatch.combatants : snap.combatants;
      const hazardsToDraw = liveMatch ? liveMatch.hazards : snap.hazards;
      const cratersSource = liveMatch ? liveMatch.terrain.craters : snap.craters;
      const liveProjectiles = liveMatch ? liveMatch.getLiveProjectiles() : [];

      // Sync newly carved craters onto offscreen terrain canvas on the exact impact frame
      if (w.terrainCanvas && cratersSource.length > w.syncedCraterCount) {
        for (let i = w.syncedCraterCount; i < cratersSource.length; i++) {
          carveCraterOnCanvas(w.terrainCanvas, cratersSource[i], snap.mapId);
        }
        w.syncedCraterCount = cratersSource.length;
      }

      // Drain live OO simulation events (muzzle, impact, bungee, turn_pass)
      const queue = st.eventQueueRef.current;
      if (queue.length > 0) {
        const drained = queue.splice(0, queue.length);
        for (const ev of drained) {
          if (ev.kind === 'muzzle') {
            w.manualPanUntilMs = 0;
            w.recoilUntilMs.set(ev.seed.ownerSlotIndex, now + 240);
            sound.playFire(ev.seed.tankId, ev.seed.weaponSlot);
            spawnSignatureMuzzleVfx(w, ev.x, ev.y, ev.angleRad, ev.seed);
          } else if (ev.kind === 'impact') {
            handleExplosionEvent(ev.impact, ev.seed, combatantsToDraw, now);
          } else if (ev.kind === 'bungee') {
            sound.playExplosion(0.65);
            w.floatingTexts.push({
              x: ev.x,
              y: mapDef.height - 80,
              vy: -50,
              text: '번지 KO!',
              color: '#fb7185',
              life: 1.5,
              maxLife: 1.5,
            });
            for (let k = 0; k < 12; k++) {
              w.particles.push({
                x: ev.x + (Math.random() - 0.5) * 32,
                y: ev.y,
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
          } else if (ev.kind === 'turn_pass') {
            w.floatingTexts.push({
              x: ev.x,
              y: ev.y - 55,
              vy: -32,
              text: '턴 패스',
              color: '#cbd5e1',
              life: 1.0,
              maxLife: 1.0,
            });
          }
        }
      }

      // Live projectile camera focus + flight trails
      let focusX: number | null = null;
      let focusY: number | null = null;
      for (const p of liveProjectiles) {
        if (!p.launched || p.impacted) continue;
        focusX = p.x;
        focusY = p.y;
        spawnFlightTrailParticle(w.particles, p.seed, p.x, p.y);
      }

      let fallingFocus: { x: number; y: number } | null = null;
      for (const vc of combatantsToDraw) {
        if (!vc.alive) continue;
        const prev = w.prevPos.get(vc.slotIndex);
        if (prev && snap.phase === 'resolving') {
          if (Math.abs(vc.vy) > 25) {
            fallingFocus = { x: vc.x, y: vc.y };
          }
          w.prevPos.set(vc.slotIndex, { x: vc.x, y: vc.y });
        }
      }

      // Advance VFX particles, fireballs, shockwaves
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
        if (Math.abs(mot.targetWheelPhase - mot.wheelPhase) > 0.0005) {
          mot.wheelPhase += (mot.targetWheelPhase - mot.wheelPhase) * (1 - Math.exp(-26 * dt));
        } else {
          mot.wheelPhase = mot.targetWheelPhase;
        }
        if (mot.moveActivity > 0) {
          mot.moveActivity = Math.max(0, mot.moveActivity - dt * 3.8);
        }
        if (mot.joltAmp > 0) {
          mot.joltAmp = Math.max(0, mot.joltAmp - dt * 3.6);
          mot.joltPhase += dt * 32;
        }
      }

      for (let i = w.floatingTexts.length - 1; i >= 0; i--) {
        const ft = w.floatingTexts[i];
        ft.life -= dt;
        ft.y += ft.vy * dt;
        if (ft.life <= 0) w.floatingTexts.splice(i, 1);
      }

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
        const active = combatantsToDraw.find((c) => c.slotIndex === snap.activeSlotIndex);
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
        const parallaxX = ((w.camX - mapDef.width / 2) / mapDef.width) * -45;
        ctx.drawImage(bgImg, (rect.width - dw) / 2 + parallaxX, (rect.height - dh) / 2, dw, dh);
      } else {
        const grad = ctx.createLinearGradient(0, 0, 0, rect.height);
        grad.addColorStop(0, mapDef.skyTop);
        grad.addColorStop(1, mapDef.skyBottom);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, rect.width, rect.height);
      }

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

      // 2. Wind streaks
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

      // 3. Destructible Terrain
      if (w.terrainCanvas) {
        ctx.drawImage(w.terrainCanvas, 0, 0, mapDef.width, mapDef.height);
      }

      // 4. Abyss Mist
      const abyssGrad = ctx.createLinearGradient(0, mapDef.height - 65, 0, mapDef.height + 30);
      abyssGrad.addColorStop(0, 'rgba(0,0,0,0)');
      abyssGrad.addColorStop(1, mapDef.waterColor);
      ctx.fillStyle = abyssGrad;
      ctx.fillRect(-100, mapDef.height - 65, mapDef.width + 200, 120);

      // 5. Bio-Acid & Napalm Hazards
      for (const h of hazardsToDraw) {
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

      // 6. Combatants
      for (const c of combatantsToDraw) {
        if (!c.alive) continue;
        const def = TANKS[c.tankId];
        const m = TANK_SPRITE_METRICS[c.tankId];
        const tankSprites = st.assets?.tanks[c.tankId];
        const isActive = c.slotIndex === snap.activeSlotIndex && snap.phase !== 'gameover';
        const isMe = c.slotIndex === st.mySlotIndex;
        const flashUntil = w.hitFlashes.get(c.slotIndex) ?? 0;
        const isHitFlashing = now < flashUntil;
        const hitJitterX = isHitFlashing ? Math.sin(now * 0.09) * 4 : 0;

        ctx.save();
        ctx.translate(c.x + hitJitterX, c.y);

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

        ctx.fillStyle = 'rgba(0,0,0,0.34)';
        ctx.beginPath();
        ctx.ellipse(0, 1, 28, 6, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        const recoilUntil = w.recoilUntilMs.get(c.slotIndex) ?? 0;
        const recoil = now < recoilUntil ? ((recoilUntil - now) / 240) * 6 : 0;
        const mot = w.tankMotion.get(c.slotIndex);
        const moveActivity = mot?.moveActivity ?? 0;
        const wheelPhase = mot?.wheelPhase ?? 0;
        const joltAmp = mot?.joltAmp ?? 0;
        const joltPhase = mot?.joltPhase ?? 0;
        const isSpider = c.tankId === 'gecko';
        const joltY = joltAmp > 0.01 ? -Math.abs(Math.sin(joltPhase)) * 4.2 * joltAmp : 0;
        const joltPitch = joltAmp > 0.01 ? Math.sin(joltPhase * 1.15) * 0.095 * joltAmp : 0;
        const bounceY =
          (moveActivity > 0.01
            ? -Math.abs(Math.sin(wheelPhase * (isSpider ? 2.1 : 1.45))) * (isSpider ? 3.8 : 2.6) * moveActivity -
              (Math.sin(wheelPhase * 3.1) * 0.5 + 0.5) * 0.8 * moveActivity
            : 0) + joltY;
        const rockRad =
          (moveActivity > 0.01 ? Math.sin(wheelPhase * 1.15) * (isSpider ? 0.075 : 0.052) * moveActivity : 0) +
          joltPitch;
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
          ctx.fillStyle = def.accentColor;
          ctx.fillRect(-26, -24, 52, 22);
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 3;
          ctx.strokeRect(-26, -24, 52, 22);
        }
        ctx.restore();

        if (isHitFlashing) {
          ctx.save();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.beginPath();
          ctx.arc(0, -22, 34, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Aim protractor arc: show for active aiming tank AND for local player's own pre-aiming tank
        const showAimGuide =
          (isActive && snap.phase === 'aiming') || (isMe && st.canPreAim && snap.phase !== 'gameover');
        if (showAimGuide) {
          const muzzle = getMuzzleWorldPosition(c);
          const localMx = muzzle.x - c.x;
          const localMy = muzzle.y - c.y;

          ctx.save();
          ctx.globalAlpha = isActive && snap.phase === 'aiming' ? 1 : 0.55;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          const startAng = c.facing === 1 ? -Math.PI / 2 : -Math.PI;
          const endAng = c.facing === 1 ? 0 : -Math.PI / 2;
          ctx.arc(0, -18, 48, startAng, endAng);
          ctx.stroke();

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

      // 7. Live In-Flight Projectiles
      for (const p of liveProjectiles) {
        if (!p.launched || p.impacted) continue;
        const angle = Math.atan2(p.vy, p.vx);
        ctx.save();
        ctx.translate(p.x, p.y);
        drawCustomProjectile(ctx, p.seed, angle, now);
        ctx.restore();
      }

      // 8. Beams, Lightning, Fireballs, Shockwaves, Particles & Floating Texts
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
