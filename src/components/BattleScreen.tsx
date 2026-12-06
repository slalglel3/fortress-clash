import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Eye,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { type LoadedAssets } from '../assets/assetLoader';
import { sound } from '../audio/soundSynth';
import type { FortressMatch } from '../engine/gameEngine';
import { ITEMS, MAPS, TANKS } from '../engine/tanks';
import type {
  ItemId,
  MatchStateSnapshot,
  MatchStepEvent,
  WeaponSlot,
} from '../engine/types';
import { BattlefieldCanvas } from './BattlefieldCanvas';
import { BottomControlPanel } from './BottomControlPanel';

export interface BattleScreenProps {
  mode: 'local' | 'online';
  snapshot: MatchStateSnapshot;
  mySlotIndex: number | null; // null in local multi-human pass-n-play -> controls active human
  assets: LoadedAssets | null;
  liveMatchRef: RefObject<FortressMatch | null>;
  eventQueueRef: MutableRefObject<MatchStepEvent[]>;
  isHost?: boolean;
  onMove: (dir: -1 | 1, dtSec: number) => void;
  onAimChange: (
    slotIndex: number,
    updates: { facing?: 1 | -1; aimAngleDeg?: number; weaponSlot?: WeaponSlot },
  ) => void;
  onUseItem: (itemId: ItemId) => void;
  onFire: (params: { power: number; angleDeg: number; facing: 1 | -1; weaponSlot: WeaponSlot }) => void;
  onPassTurn: () => void;
  onRematch?: () => void;
  onExit: () => void;
}

export function BattleScreen({
  mode,
  snapshot,
  mySlotIndex,
  assets,
  liveMatchRef,
  eventQueueRef,
  isHost = true,
  onMove,
  onAimChange,
  onUseItem,
  onFire,
  onPassTurn,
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

  const isResolving = snapshot.phase === 'resolving';

  // Determine if the local user is allowed to control the active tank right now (move, items, fire, pass)
  const canControlActive = useMemo(() => {
    if (snapshot.phase !== 'aiming' || !activeTank || !activeTank.alive) {
      return false;
    }
    if (mode === 'local') {
      return activeTank.kind === 'human';
    }
    return activeTank.kind === 'human' && activeTank.slotIndex === mySlotIndex;
  }, [snapshot.phase, activeTank, mode, mySlotIndex]);

  // Allow angle adjustment, facing flip, and weapon selection on the player's own alive tank even during other tanks' turns or flight resolution
  const canPreAim = useMemo(() => {
    if (snapshot.phase === 'gameover' || !hudTank || !hudTank.alive) {
      return false;
    }
    if (mode === 'online') {
      return hudTank.kind === 'human' && hudTank.slotIndex === mySlotIndex;
    }
    return hudTank.kind === 'human';
  }, [snapshot.phase, hudTank, mode, mySlotIndex]);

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

  const victoryPlayedRef = useRef(false);
  useEffect(() => {
    if (snapshot.phase === 'gameover') {
      if (!victoryPlayedRef.current) {
        victoryPlayedRef.current = true;
        sound.playVictory();
      }
    } else {
      victoryPlayedRef.current = false;
    }
  }, [snapshot.phase]);

  // Continuous hold loops for Move (active turn only) & Angle (any alive pre-aimable turn)
  const holdMoveRef = useRef<-1 | 0 | 1>(0);
  const holdAngleRef = useRef<-1 | 0 | 1>(0);
  const activeTankRef = useRef(activeTank);
  activeTankRef.current = activeTank;
  const hudTankRef = useRef(hudTank);
  hudTankRef.current = hudTank;
  const canControlRef = useRef(canControlActive);
  canControlRef.current = canControlActive;
  const canPreAimRef = useRef(canPreAim);
  canPreAimRef.current = canPreAim;

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (canControlRef.current && activeTankRef.current && holdMoveRef.current !== 0) {
        onMove(holdMoveRef.current, 0.05);
      }
      if (canPreAimRef.current && hudTankRef.current && holdAngleRef.current !== 0) {
        const nextAng = Math.max(5, Math.min(85, hudTankRef.current.aimAngleDeg + holdAngleRef.current * 2));
        if (nextAng !== hudTankRef.current.aimAngleDeg) {
          onAimChange(hudTankRef.current.slotIndex, { aimAngleDeg: nextAng });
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
      if (canControlRef.current && activeTankRef.current) {
        if (e.key === 'ArrowLeft') holdMoveRef.current = -1;
        else if (e.key === 'ArrowRight') holdMoveRef.current = 1;
        else if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          setCharging(true);
        }
      }
      if (canPreAimRef.current && hudTankRef.current) {
        if (e.key === 'ArrowUp') holdAngleRef.current = 1;
        else if (e.key === 'ArrowDown') holdAngleRef.current = -1;
        else if (e.key === '1') onAimChange(hudTankRef.current.slotIndex, { weaponSlot: 1 });
        else if (e.key === '2') onAimChange(hudTankRef.current.slotIndex, { weaponSlot: 2 });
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
          canPreAim={canPreAim}
          cameraMode={cameraMode}
          snapToken={snapToken}
          aimPowerPreview={chargePower}
          assets={assets}
          liveMatchRef={liveMatchRef}
          eventQueueRef={eventQueueRef}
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
              {isResolving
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
      {snapshot.phase === 'aiming' && !canControlActive && !isResolving && activeTank && (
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

      {/* Steampunk Brass & Gunmetal Bottom Fortress Control Deck */}
      <BottomControlPanel
        hudTank={hudTank}
        hudDef={hudDef}
        canControlActive={canControlActive}
        canPreAim={canPreAim}
        isLandscape={isLandscape}
        charging={charging}
        chargePower={chargePower}
        prevPower={prevPower}
        onMoveHold={(dir) => {
          holdMoveRef.current = dir;
        }}
        onAngleHold={(dir) => {
          holdAngleRef.current = dir;
        }}
        onFlipFacing={() => {
          if (!canPreAim || !hudTank) return;
          onAimChange(hudTank.slotIndex, { facing: hudTank.facing === 1 ? -1 : 1 });
        }}
        onSelectWeapon={(slot) => {
          if (!canPreAim || !hudTank) return;
          onAimChange(hudTank.slotIndex, { weaponSlot: slot });
        }}
        onUseItem={onUseItem}
        onStartCharge={() => setCharging(true)}
        onReleaseFire={() => triggerFire()}
        onCancelCharge={() => setCharging(false)}
        onFirePrevPower={(pwr) => triggerFire(pwr)}
        onPassTurn={onPassTurn}
      />

      {/* Game Over Victory Modal (only reached after all impacts, falls, and post-impact settling finish) */}
      {snapshot.phase === 'gameover' && (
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
