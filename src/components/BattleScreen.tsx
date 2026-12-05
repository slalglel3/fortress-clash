import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Eye,
  Flame,
  RotateCcw,
  SkipForward,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { getItemPropUrl, type LoadedAssets } from '../assets/assetLoader';
import { sound } from '../audio/soundSynth';
import { ITEMS, MAPS, TANKS } from '../engine/tanks';
import type {
  ItemId,
  MatchStateSnapshot,
  TurnResolution,
  WeaponSlot,
} from '../engine/types';
import { BattlefieldCanvas } from './BattlefieldCanvas';

export interface BattleScreenProps {
  mode: 'local' | 'online';
  snapshot: MatchStateSnapshot;
  mySlotIndex: number | null; // null in local multi-human pass-n-play -> controls active human
  pendingResolution: TurnResolution | null;
  assets: LoadedAssets | null;
  isHost?: boolean;
  onMove: (dir: -1 | 1, dtSec: number) => void;
  onAimChange: (updates: { facing?: 1 | -1; aimAngleDeg?: number; weaponSlot?: WeaponSlot }) => void;
  onUseItem: (itemId: ItemId) => void;
  onFire: (params: { power: number; angleDeg: number; facing: 1 | -1; weaponSlot: WeaponSlot }) => void;
  onPassTurn: () => void;
  onAnimationComplete: () => void;
  onRematch?: () => void;
  onExit: () => void;
}

export function BattleScreen({
  mode,
  snapshot,
  mySlotIndex,
  pendingResolution,
  assets,
  isHost = true,
  onMove,
  onAimChange,
  onUseItem,
  onFire,
  onPassTurn,
  onAnimationComplete,
  onRematch,
  onExit,
}: BattleScreenProps) {
  const [cameraMode, setCameraMode] = useState<'follow' | 'overview'>('follow');
  const [snapToken, setSnapToken] = useState(0);
  const [soundOn, setSoundOn] = useState(() => sound.isEnabled());
  const [charging, setCharging] = useState(false);
  const [chargePower, setChargePower] = useState(45);
  const [confirmExit, setConfirmExit] = useState(false);
  const [isLandscape, setIsLandscape] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= window.innerHeight : true,
  );

  const activeTank = useMemo(
    () => snapshot.combatants.find((c) => c.slotIndex === snapshot.activeSlotIndex) ?? null,
    [snapshot],
  );

  // Track last active human slot in multi-human local mode so AI turns keep showing player's HUD
  const stickyHumanSlotRef = useRef<number | null>(null);
  if (mode === 'local' && activeTank?.kind === 'human') {
    stickyHumanSlotRef.current = activeTank.slotIndex;
  }

  // Persistent HUD tank: always show the local player's own tank (never swap bottom deck to AI / other players)
  const hudTank = useMemo(() => {
    if (mode === 'online' && mySlotIndex !== null) {
      return snapshot.combatants.find((c) => c.slotIndex === mySlotIndex) ?? activeTank;
    }
    const humans = snapshot.combatants.filter((c) => c.kind === 'human');
    if (humans.length === 1) {
      return humans[0];
    }
    if (humans.length > 1) {
      if (activeTank?.kind === 'human') return activeTank;
      if (stickyHumanSlotRef.current !== null) {
        return humans.find((h) => h.slotIndex === stickyHumanSlotRef.current) ?? humans[0];
      }
      return humans[0];
    }
    return activeTank;
  }, [mode, mySlotIndex, snapshot.combatants, activeTank]);

  // Determine if the local user is allowed to control the active tank right now
  const canControlActive = useMemo(() => {
    if (snapshot.phase !== 'aiming' || pendingResolution !== null || !activeTank || !activeTank.alive) {
      return false;
    }
    if (mode === 'local') {
      return activeTank.kind === 'human';
    }
    return activeTank.kind === 'human' && activeTank.slotIndex === mySlotIndex;
  }, [snapshot.phase, pendingResolution, activeTank, mode, mySlotIndex]);

  const effectiveMySlot = hudTank?.slotIndex ?? null;

  // Turn queue sorted by delay
  const turnQueue = useMemo(() => {
    return snapshot.combatants
      .filter((c) => c.alive)
      .slice()
      .sort((a, b) => a.delay - b.delay || a.slotIndex - b.slotIndex)
      .slice(0, 5);
  }, [snapshot.combatants]);

  // Keep viewport orientation responsive across WebView initial layout, rotation, and visualViewport changes
  useEffect(() => {
    const syncOrientation = () => {
      const vw = window.visualViewport?.width ?? window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      setIsLandscape(vw >= vh);
    };
    syncOrientation();
    const raf1 = requestAnimationFrame(syncOrientation);
    const timer = window.setTimeout(syncOrientation, 120);
    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);
    window.visualViewport?.addEventListener('resize', syncOrientation);
    return () => {
      cancelAnimationFrame(raf1);
      window.clearTimeout(timer);
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
      window.visualViewport?.removeEventListener('resize', syncOrientation);
    };
  }, []);

  // Reset charge preview to player's previous power only when it becomes their controllable turn
  const prevTurnKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${snapshot.turnNumber}_${snapshot.activeSlotIndex}`;
    if (key !== prevTurnKeyRef.current) {
      prevTurnKeyRef.current = key;
      setCharging(false);
      if (canControlActive && hudTank) {
        setChargePower(hudTank.lastPower ?? 45);
        sound.playTurnChime(true);
      } else if (prevTurnKeyRef.current === key && hudTank && snapshot.turnNumber === 1) {
        setChargePower(hudTank.lastPower ?? 45);
      }
    }
  }, [snapshot.turnNumber, snapshot.activeSlotIndex, hudTank, canControlActive]);

  useEffect(() => {
    if (snapshot.phase === 'gameover') {
      sound.playVictory();
    }
  }, [snapshot.phase]);

  // Continuous hold loops for Move & Angle
  const holdMoveRef = useRef<-1 | 0 | 1>(0);
  const holdAngleRef = useRef<-1 | 0 | 1>(0);
  const activeTankRef = useRef(activeTank);
  activeTankRef.current = activeTank;
  const canControlRef = useRef(canControlActive);
  canControlRef.current = canControlActive;

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!canControlRef.current || !activeTankRef.current) return;
      if (holdMoveRef.current !== 0) {
        onMove(holdMoveRef.current, 0.05);
      }
      if (holdAngleRef.current !== 0) {
        const nextAng = Math.max(5, Math.min(85, activeTankRef.current.aimAngleDeg + holdAngleRef.current * 2));
        if (nextAng !== activeTankRef.current.aimAngleDeg) {
          onAimChange({ aimAngleDeg: nextAng });
        }
      }
    }, 50);
    return () => window.clearInterval(interval);
  }, [onMove, onAimChange]);

  // Hold-to-charge FIRE oscillation loop
  const chargeValRef = useRef(chargePower);
  chargeValRef.current = chargePower;
  const chargeDirRef = useRef<1 | -1>(1);

  useEffect(() => {
    if (!charging) return;
    let raf = 0;
    let last = performance.now();
    chargeDirRef.current = 1;
    let current = 1;
    setChargePower(1);

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // Nonlinear variable-rate acceleration: gentle low-end tap control (~0.1s -> ~2%) scaling up at higher power
      const rate = 8 + 0.68 * current;
      current += chargeDirRef.current * dt * rate;
      if (current >= 100) {
        current = 100;
        chargeDirRef.current = -1;
      } else if (current <= 1) {
        current = 1;
        chargeDirRef.current = 1;
      }
      setChargePower(Math.max(1, Math.round(current)));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [charging]);

  const triggerFire = useCallback(
    (overridePower?: number) => {
      if (!canControlRef.current || !activeTankRef.current) return;
      const t = activeTankRef.current;
      const pwr = Math.max(1, Math.min(100, Math.round(overridePower ?? chargeValRef.current)));
      setCharging(false);
      onFire({
        power: pwr,
        angleDeg: t.aimAngleDeg,
        facing: t.facing,
        weaponSlot: t.selectedWeapon,
      });
    },
    [onFire],
  );

  // Keyboard support for PC browser testing & play
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!canControlRef.current || !activeTankRef.current) return;
      if (e.key === 'ArrowLeft') holdMoveRef.current = -1;
      else if (e.key === 'ArrowRight') holdMoveRef.current = 1;
      else if (e.key === 'ArrowUp') holdAngleRef.current = 1;
      else if (e.key === 'ArrowDown') holdAngleRef.current = -1;
      else if (e.key === '1') onAimChange({ weaponSlot: 1 });
      else if (e.key === '2') onAimChange({ weaponSlot: 2 });
      else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setCharging(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') holdMoveRef.current = 0;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') holdAngleRef.current = 0;
      if (e.code === 'Space' && charging) {
        e.preventDefault();
        triggerFire();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [charging, onAimChange, triggerFire]);

  const btnSz = isLandscape ? '38px' : '44px';
  const hudDef = hudTank ? TANKS[hudTank.tankId] : null;
  const mapDef = MAPS[snapshot.mapId];
  const prevPower = hudTank?.lastPower ?? null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        background: '#090f1d',
        overflow: 'hidden',
      }}
    >
      {/* 100% Fullscreen Battlefield Canvas */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          zIndex: 0,
        }}
      >
        <BattlefieldCanvas
          snapshot={snapshot}
          mySlotIndex={effectiveMySlot}
          canControlActive={canControlActive}
          cameraMode={cameraMode}
          snapToken={snapToken}
          aimPowerPreview={chargePower}
          pendingResolution={pendingResolution}
          assets={assets}
          onAnimationComplete={onAnimationComplete}
          onDirectAim={(facing, aimAngleDeg) => onAimChange({ facing, aimAngleDeg })}
        />
      </div>

      {/* Embedded Translucent Top HUD Overlay */}
      <div
        style={{
          position: 'absolute',
          top: 'max(env(safe-area-inset-top, 0px), 6px)',
          left: 'max(env(safe-area-inset-left, 0px), 8px)',
          right: 'max(env(safe-area-inset-right, 0px), 8px)',
          zIndex: 20,
          pointerEvents: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          flexWrap: isLandscape ? 'nowrap' : 'wrap',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'rgba(9, 15, 29, 0.56)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid rgba(255, 255, 255, 0.18)',
            borderRadius: '12px',
            padding: '4px 10px 4px 4px',
            pointerEvents: 'auto',
          }}
        >
          <button
            onClick={() => {
              sound.playClick();
              setConfirmExit(true);
            }}
            aria-label="나가기"
            style={{
              width: '34px',
              height: '34px',
              minWidth: '34px',
              minHeight: '34px',
              borderRadius: '9px',
              background: 'rgba(51, 65, 85, 0.72)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ArrowLeft size={17} />
          </button>

          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>{mapDef.name}</span>
              <span style={{ color: '#cbd5e1' }}>T{snapshot.turnNumber}</span>
              {snapshot.suddenDeath && (
                <span
                  style={{
                    fontSize: '10px',
                    background: '#dc2626',
                    color: '#fff',
                    padding: '1px 5px',
                    borderRadius: '6px',
                  }}
                >
                  서든데스 1.5x
                </span>
              )}
            </div>
            <div style={{ fontSize: '11px', color: activeTank?.color ?? '#cbd5e1', fontWeight: 800 }}>
              {pendingResolution
                ? '포탄 착탄 / 연출 중...'
                : activeTank
                  ? `${activeTank.name} 턴 (${snapshot.turnTimeLeftSec}s)`
                  : '종료'}
            </div>
          </div>
        </div>

        {/* Wind Gauge Pill */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            background: 'rgba(9, 15, 29, 0.56)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid rgba(56, 189, 248, 0.38)',
            borderRadius: '11px',
            padding: '6px 10px',
            pointerEvents: 'auto',
          }}
        >
          <div style={{ width: '16px', height: '16px', minWidth: '16px', minHeight: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Wind size={15} color="#38bdf8" />
          </div>
          <span style={{ fontSize: '12px', fontWeight: 800, color: '#e0f2fe', minWidth: '58px', textAlign: 'center' }}>
            {snapshot.wind === 0
              ? '무풍 0'
              : snapshot.wind > 0
                ? `바람 → ${snapshot.wind}`
                : `← ${Math.abs(snapshot.wind)} 바람`}
          </span>
        </div>

        {/* Turn Order Queue Pill */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            overflow: 'hidden',
            background: 'rgba(9, 15, 29, 0.52)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: '11px',
            padding: '4px 6px',
            pointerEvents: 'auto',
          }}
        >
          {turnQueue.map((c, idx) => (
            <div
              key={c.slotIndex}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '3px 7px',
                borderRadius: '8px',
                background: idx === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(30,41,59,0.55)',
                border: `1.5px solid ${idx === 0 ? c.color : 'rgba(148,163,184,0.22)'}`,
                fontSize: '11px',
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: c.color }} />
              <span style={{ maxWidth: '54px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {c.name}
              </span>
            </div>
          ))}
        </div>

        {/* Camera & Sound Buttons */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            background: 'rgba(9, 15, 29, 0.56)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: '11px',
            padding: '4px',
            pointerEvents: 'auto',
          }}
        >
          <button
            onClick={() => {
              sound.playClick();
              setCameraMode((m) => (m === 'follow' ? 'overview' : 'follow'));
            }}
            style={{
              height: '32px',
              padding: '0 9px',
              borderRadius: '8px',
              background: cameraMode === 'overview' ? '#0284c7' : 'rgba(51, 65, 85, 0.72)',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <Eye size={14} />
            <span>{cameraMode === 'overview' ? '추적' : '전체맵'}</span>
          </button>

          <button
            onClick={() => {
              sound.playClick();
              setCameraMode('follow');
              setSnapToken((n) => n + 1);
            }}
            aria-label="내 탱크로"
            style={{
              width: '32px',
              height: '32px',
              minWidth: '32px',
              minHeight: '32px',
              borderRadius: '8px',
              background: 'rgba(51, 65, 85, 0.72)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Crosshair size={16} />
          </button>

          <button
            onClick={() => setSoundOn(sound.toggle())}
            aria-label="소리 전환"
            style={{
              width: '32px',
              height: '32px',
              minWidth: '32px',
              minHeight: '32px',
              borderRadius: '8px',
              background: 'rgba(51, 65, 85, 0.72)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} color="#94a3b8" />}
          </button>
        </div>
      </div>

      {/* Turn Status Banner when waiting for AI or another Human */}
      {snapshot.phase === 'aiming' && !canControlActive && !pendingResolution && activeTank && (
        <div
          style={{
            position: 'absolute',
            top: isLandscape ? '56px' : '92px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(9, 15, 29, 0.72)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)',
            border: `1.5px solid ${activeTank.color}`,
            borderRadius: '999px',
            padding: '4px 14px',
            fontSize: '12px',
            fontWeight: 700,
            color: '#f8fafc',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            zIndex: 15,
          }}
        >
          {activeTank.kind === 'ai'
            ? `[AI] ${activeTank.name} 조준 계산 중...`
            : `${activeTank.name}의 턴을 기다리는 중...`}
        </div>
      )}

      {/* Active Item Pill */}
      {activeTank?.activeItem && (
        <div
          style={{
            position: 'absolute',
            top: isLandscape ? '56px' : '92px',
            right: 'max(env(safe-area-inset-right, 0px), 10px)',
            background: 'rgba(234, 179, 8, 0.92)',
            color: '#0f172a',
            borderRadius: '999px',
            padding: '4px 12px',
            fontSize: '12px',
            fontWeight: 900,
            pointerEvents: 'none',
            zIndex: 15,
          }}
        >
          아이템 적용: {ITEMS[activeTank.activeItem].name}
        </div>
      )}

      {/* Embedded Translucent Bottom Fortress Control Deck (Pinned at Bottom Safe Area) */}
      <div
        style={{
          position: 'absolute',
          left: 'max(env(safe-area-inset-left, 0px), 8px)',
          right: 'max(env(safe-area-inset-right, 0px), 8px)',
          bottom: 'max(env(safe-area-inset-bottom, 0px), 8px)',
          zIndex: 20,
          background: 'rgba(9, 15, 29, 0.62)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          borderRadius: '14px',
          padding: isLandscape ? '6px 8px' : '8px 10px',
          display: 'flex',
          flexDirection: isLandscape ? 'row' : 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: isLandscape ? '6px' : '8px',
          opacity: canControlActive ? 1 : 0.72,
          boxShadow: '0 8px 28px rgba(0, 0, 0, 0.45)',
        }}
      >
        {/* Left: Move + Angle + Stats */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: isLandscape ? 'nowrap' : 'wrap', justifyContent: 'center' }}>
          {/* Move Left / Right */}
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              disabled={!canControlActive}
              onPointerDown={() => {
                holdMoveRef.current = -1;
              }}
              onPointerUp={() => {
                holdMoveRef.current = 0;
              }}
              onPointerCancel={() => {
                holdMoveRef.current = 0;
              }}
              onPointerLeave={() => {
                holdMoveRef.current = 0;
              }}
              aria-label="왼쪽 이동"
              style={{
                width: btnSz,
                height: btnSz,
                minWidth: btnSz,
                minHeight: btnSz,
                borderRadius: '10px',
                background: 'linear-gradient(180deg, #334155, #1e293b)',
                border: '1px solid #475569',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              disabled={!canControlActive}
              onPointerDown={() => {
                holdMoveRef.current = 1;
              }}
              onPointerUp={() => {
                holdMoveRef.current = 0;
              }}
              onPointerCancel={() => {
                holdMoveRef.current = 0;
              }}
              onPointerLeave={() => {
                holdMoveRef.current = 0;
              }}
              aria-label="오른쪽 이동"
              style={{
                width: btnSz,
                height: btnSz,
                minWidth: btnSz,
                minHeight: btnSz,
                borderRadius: '10px',
                background: 'linear-gradient(180deg, #334155, #1e293b)',
                border: '1px solid #475569',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronRight size={20} />
            </button>
          </div>

          {/* Angle Up / Down + Readout */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <button
              disabled={!canControlActive}
              onPointerDown={() => {
                holdAngleRef.current = 1;
              }}
              onPointerUp={() => {
                holdAngleRef.current = 0;
              }}
              onPointerCancel={() => {
                holdAngleRef.current = 0;
              }}
              onPointerLeave={() => {
                holdAngleRef.current = 0;
              }}
              aria-label="포각 올리기"
              style={{
                width: btnSz,
                height: btnSz,
                minWidth: btnSz,
                minHeight: btnSz,
                borderRadius: '10px',
                background: 'linear-gradient(180deg, #334155, #1e293b)',
                border: '1px solid #475569',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronUp size={20} />
            </button>

            <div
              style={{
                minWidth: isLandscape ? '54px' : '64px',
                textAlign: 'center',
                background: '#0f172a',
                borderRadius: '10px',
                padding: '3px 5px',
                border: '1px solid #334155',
              }}
            >
              <div style={{ fontSize: isLandscape ? '14px' : '16px', fontWeight: 900, color: '#38bdf8' }}>
                {hudTank?.aimAngleDeg ?? 45}°
              </div>
              <div style={{ fontSize: '9px', color: '#94a3b8' }}>
                연료 {Math.round(hudTank?.fuel ?? 0)}
              </div>
            </div>

            <button
              disabled={!canControlActive}
              onPointerDown={() => {
                holdAngleRef.current = -1;
              }}
              onPointerUp={() => {
                holdAngleRef.current = 0;
              }}
              onPointerCancel={() => {
                holdAngleRef.current = 0;
              }}
              onPointerLeave={() => {
                holdAngleRef.current = 0;
              }}
              aria-label="포각 내리기"
              style={{
                width: btnSz,
                height: btnSz,
                minWidth: btnSz,
                minHeight: btnSz,
                borderRadius: '10px',
                background: 'linear-gradient(180deg, #334155, #1e293b)',
                border: '1px solid #475569',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronDown size={20} />
            </button>
          </div>
        </div>

        {/* Center: Weapons 1 & 2 + 4 Items (always locked to player's own tank) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: isLandscape ? 'nowrap' : 'wrap', justifyContent: 'center' }}>
          {hudDef &&
            hudDef.weapons.map((w) => {
              const selected = hudTank?.selectedWeapon === w.slot;
              return (
                <button
                  key={w.slot}
                  disabled={!canControlActive}
                  onClick={() => {
                    sound.playClick();
                    onAimChange({ weaponSlot: w.slot });
                  }}
                  style={{
                    height: btnSz,
                    padding: isLandscape ? '0 7px' : '0 10px',
                    borderRadius: '10px',
                    background: selected ? 'linear-gradient(180deg, #0284c7, #0369a1)' : '#1e293b',
                    border: `1.5px solid ${selected ? '#7dd3fc' : '#334155'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    alignItems: 'flex-start',
                    minWidth: isLandscape ? '60px' : '72px',
                  }}
                >
                  <span style={{ fontSize: '11px', fontWeight: 800, color: '#fff', whiteSpace: 'nowrap' }}>
                    {w.slot}.{w.shortName}
                  </span>
                  <span style={{ fontSize: '9px', color: '#cbd5e1', whiteSpace: 'nowrap' }}>
                    DMG {w.damage}
                    {w.projectileCount > 1 ? `×${w.projectileCount}` : ''}
                  </span>
                </button>
              );
            })}

          {/* 4 Items */}
          {(['double', 'power', 'repair', 'teleport'] as ItemId[]).map((itemId) => {
            const count = hudTank?.items[itemId] ?? 0;
            const isApplied = hudTank?.activeItem === itemId;
            return (
              <button
                key={itemId}
                disabled={!canControlActive || count <= 0}
                onClick={() => {
                  sound.playClick();
                  onUseItem(itemId);
                }}
                title={ITEMS[itemId].description}
                style={{
                  width: btnSz,
                  height: btnSz,
                  minWidth: btnSz,
                  minHeight: btnSz,
                  borderRadius: '10px',
                  background: isApplied ? '#eab308' : '#1e293b',
                  border: `1.5px solid ${isApplied ? '#fef08a' : count > 0 ? '#475569' : '#1e293b'}`,
                  opacity: count > 0 || isApplied ? 1 : 0.35,
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '4px',
                }}
              >
                <img
                  src={getItemPropUrl(itemId)}
                  alt={ITEMS[itemId].name}
                  style={{ width: isLandscape ? '24px' : '28px', height: isLandscape ? '24px' : '28px', objectFit: 'contain', pointerEvents: 'none' }}
                />
                <span
                  style={{
                    position: 'absolute',
                    bottom: '-2px',
                    right: '-2px',
                    background: '#0f172a',
                    color: '#f8fafc',
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: '0 4px',
                    borderRadius: '6px',
                    border: '1px solid #475569',
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right: Power Bar (with Prev marker) + Hold FIRE + Pass */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: isLandscape ? '6px' : '8px',
            flex: isLandscape ? '1 1 190px' : '0 0 auto',
            width: isLandscape ? 'auto' : '100%',
            maxWidth: '420px',
          }}
        >
          {/* Power Gauge */}
          <div style={{ flex: 1, minWidth: '84px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '3px' }}>
              <span style={{ fontWeight: 800, color: '#fbbf24' }}>파워 {chargePower}%</span>
              {prevPower !== null && (
                <button
                  disabled={!canControlActive}
                  onClick={() => triggerFire(prevPower)}
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    color: '#38bdf8',
                    textDecoration: 'underline',
                  }}
                >
                  직전 {prevPower}% 발사
                </button>
              )}
            </div>
            <div
              style={{
                height: '18px',
                background: '#020617',
                borderRadius: '999px',
                border: '1px solid #475569',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${chargePower}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #22c55e 0%, #eab308 55%, #ef4444 100%)',
                  transition: charging ? 'none' : 'width 0.1s ease',
                }}
              />
              {prevPower !== null && (
                <div
                  title={`직전 파워 ${prevPower}%`}
                  style={{
                    position: 'absolute',
                    left: `${prevPower}%`,
                    top: 0,
                    bottom: 0,
                    width: '3px',
                    background: '#ffffff',
                    boxShadow: '0 0 6px #38bdf8',
                  }}
                />
              )}
            </div>
          </div>

          {/* Big Hold-to-Fire Button */}
          <button
            disabled={!canControlActive}
            onPointerDown={() => {
              if (!canControlActive) return;
              setCharging(true);
            }}
            onPointerUp={() => {
              if (charging) triggerFire();
            }}
            onPointerCancel={() => {
              if (charging) setCharging(false);
            }}
            style={{
              height: isLandscape ? '38px' : '46px',
              padding: isLandscape ? '0 11px' : '0 18px',
              borderRadius: '10px',
              background: charging
                ? 'linear-gradient(180deg, #f97316, #dc2626)'
                : 'linear-gradient(180deg, #ef4444, #b91c1c)',
              border: '2px solid #fca5a5',
              fontSize: isLandscape ? '13px' : '14px',
              fontWeight: 900,
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              boxShadow: charging ? '0 0 18px rgba(249, 115, 22, 0.7)' : '0 4px 12px rgba(0,0,0,0.4)',
              whiteSpace: 'nowrap',
            }}
          >
            <Flame size={16} />
            <span>{charging ? '떼면 발사!' : isLandscape ? '발사 (홀드)' : '꾹 눌러 발사'}</span>
          </button>

          <button
            disabled={!canControlActive}
            onClick={() => {
              sound.playClick();
              onPassTurn();
            }}
            title="턴 넘기기"
            style={{
              width: btnSz,
              height: btnSz,
              minWidth: btnSz,
              minHeight: btnSz,
              borderRadius: '10px',
              background: '#1e293b',
              border: '1px solid #475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <SkipForward size={18} />
          </button>
        </div>
      </div>

      {/* Game Over Victory Modal (wait until projectile impact / tank collapse animation finishes) */}
      {snapshot.phase === 'gameover' && !pendingResolution && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 50,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '560px',
              maxHeight: '88vh',
              background: '#0f172a',
              border: '2px solid #eab308',
              borderRadius: '18px',
              padding: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
              <div style={{ width: '32px', height: '32px', minWidth: '32px', minHeight: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Trophy size={28} color="#fbbf24" />
              </div>
              <h2 style={{ fontSize: '22px', fontWeight: 900, color: '#fef08a' }}>
                {snapshot.winnerLabel ?? '전투 종료!'}
              </h2>
            </div>

            <div className="modal-body-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {snapshot.combatants
                .slice()
                .sort((a, b) => Number(b.alive) - Number(a.alive) || b.damageDealt - a.damageDealt)
                .map((c) => (
                  <div
                    key={c.slotIndex}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: '10px',
                      background: 'rgba(30, 41, 59, 0.8)',
                      border: `1px solid ${c.alive ? c.color : 'rgba(148,163,184,0.2)'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <img
                        src={`/assets/tanks/${c.tankId}_quarter.png`}
                        alt={c.tankId}
                        style={{ width: '36px', height: '28px', minWidth: '36px', objectFit: 'contain' }}
                      />
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: c.color }}>
                          {c.name} {c.kind === 'ai' ? '(AI)' : ''}
                        </div>
                        <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                          {TANKS[c.tankId].name} · 피해량 {c.damageDealt} · 격파 {c.kills}
                        </div>
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: '999px',
                        background: c.alive ? '#166534' : '#7f1d1d',
                        color: '#fff',
                      }}
                    >
                      {c.alive ? `생존 (${c.hp} HP)` : c.deathReason === 'bungee' ? '번지 KO' : '파괴됨'}
                    </span>
                  </div>
                ))}
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              {onRematch && isHost && (
                <button
                  onClick={() => {
                    sound.playClick();
                    onRematch();
                  }}
                  style={{
                    flex: 1,
                    height: '44px',
                    borderRadius: '12px',
                    background: 'linear-gradient(180deg, #0284c7, #0369a1)',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <RotateCcw size={17} />
                  <span>{mode === 'online' ? '로비로 돌아가기' : '다시 한 판'}</span>
                </button>
              )}
              <button
                onClick={() => {
                  sound.playClick();
                  onExit();
                }}
                style={{
                  flex: 1,
                  height: '44px',
                  borderRadius: '12px',
                  background: '#334155',
                  fontWeight: 800,
                }}
              >
                홈으로
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Exit Modal */}
      {confirmExit && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 60,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '340px',
              background: '#0f172a',
              border: '1px solid #475569',
              borderRadius: '16px',
              padding: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              textAlign: 'center',
            }}
          >
            <h3 style={{ fontSize: '17px', fontWeight: 800 }}>전투에서 나가시겠습니까?</h3>
            <p style={{ fontSize: '13px', color: '#94a3b8' }}>진행 중인 전투에서 퇴장합니다.</p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                onClick={() => setConfirmExit(false)}
                style={{ flex: 1, height: '42px', borderRadius: '10px', background: '#334155', fontWeight: 700 }}
              >
                계속 플레이
              </button>
              <button
                onClick={onExit}
                style={{ flex: 1, height: '42px', borderRadius: '10px', background: '#dc2626', fontWeight: 700 }}
              >
                나가기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
