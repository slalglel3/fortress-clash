import { useState } from 'react';
import { Flame, SkipForward } from 'lucide-react';
import { getItemPropUrl } from '../assets/assetLoader';
import { sound } from '../audio/soundSynth';
import { ITEMS } from '../engine/tanks';
import type {
  CombatantState,
  ItemId,
  TankDef,
  WeaponDef,
  WeaponSlot,
} from '../engine/types';

export interface BottomControlPanelProps {
  hudTank: CombatantState | null;
  hudDef: TankDef | null;
  canControlActive: boolean;
  canPreAim: boolean;
  isLandscape: boolean;
  charging: boolean;
  chargePower: number;
  prevPower: number | null;
  onMoveHold: (dir: -1 | 0 | 1) => void;
  onAngleHold: (dir: -1 | 0 | 1) => void;
  onFlipFacing: () => void;
  onSelectWeapon: (slot: WeaponSlot) => void;
  onUseItem: (itemId: ItemId) => void;
  onStartCharge: () => void;
  onReleaseFire: () => void;
  onCancelCharge: () => void;
  onFirePrevPower: (power: number) => void;
  onPassTurn: () => void;
}

const ITEM_ORDER: ItemId[] = ['double', 'power', 'repair', 'teleport'];
const ITEM_PANEL_LABELS: Record<ItemId, string> = {
  double: '더블 파이어',
  power: '공격력 업',
  repair: '긴급 수리',
  teleport: '텔레포트',
};
const ITEM_COMPACT_LABELS: Record<ItemId, string> = {
  double: '더블',
  power: '파워업',
  repair: '수리',
  teleport: '이동탄',
};

function WeaponIconSvg({ weapon, size = 24 }: { weapon: WeaponDef; size?: number }) {
  const c = weapon.color;
  if (weapon.special === 'orbital' || weapon.special === 'emp_chain') {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <circle cx="14" cy="14" r="10" fill={`${c}33`} stroke={c} strokeWidth="1.6" />
        <path
          d="M15.5 4L8.5 15h5l-1 9 7-11h-5l1-9z"
          fill={c}
          stroke="#fff7ed"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (weapon.special === 'gravity' || weapon.special === 'seismic') {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <circle cx="14" cy="14" r="10.5" fill={`${c}22`} stroke={c} strokeWidth="1.8" strokeDasharray="3 2" />
        <circle cx="14" cy="14" r="5.5" fill={c} stroke="#fef9c3" strokeWidth="1.2" />
      </svg>
    );
  }
  if (weapon.projectileCount > 1 || weapon.special === 'crossover' || weapon.special === 'gatling_rain') {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <g transform="rotate(-35 14 14)">
          <rect x="6" y="6" width="11" height="4.2" rx="2.1" fill={c} stroke="#0f172a" strokeWidth="0.9" />
          <rect x="9" y="12" width="13" height="4.5" rx="2.2" fill="#fde047" stroke="#0f172a" strokeWidth="0.9" />
          <rect x="6" y="18" width="11" height="4.2" rx="2.1" fill={c} stroke="#0f172a" strokeWidth="0.9" />
        </g>
      </svg>
    );
  }
  if (weapon.special === 'napalm' || weapon.special === 'hazard') {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <path
          d="M14 3c3 4 7 6.5 7 12a7 7 0 1 1-14 0c0-3.3 1.7-5.8 3.6-7.8.4 2.1 1.6 3.1 2.7 3.2C12.8 7.5 13.4 5 14 3z"
          fill={c}
          stroke="#fef08a"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  // Default heavy shell / missile
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <g transform="rotate(-35 14 14)">
        <path
          d="M5 11h11l5 3-5 3H5l2-3-2-3z"
          fill={c}
          stroke="#f8fafc"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <path d="M16 11l5 3-5 3z" fill="#ef4444" />
      </g>
    </svg>
  );
}

function GearDPad({
  size,
  aimAngleDeg,
  facing,
  canMove,
  canPreAim,
  onMoveHold,
  onAngleHold,
  onFlipFacing,
}: {
  size: number;
  aimAngleDeg: number;
  facing: 1 | -1;
  canMove: boolean;
  canPreAim: boolean;
  onMoveHold: (dir: -1 | 0 | 1) => void;
  onAngleHold: (dir: -1 | 0 | 1) => void;
  onFlipFacing: () => void;
}) {
  const [pressedDir, setPressedDir] = useState<'left' | 'right' | 'up' | 'down' | null>(null);

  // Build 18-tooth steel cogwheel path around center (50, 50)
  const teethCount = 18;
  const gearPath = (() => {
    const pts: string[] = [];
    const rOuter = 48.5;
    const rInner = 42.5;
    for (let i = 0; i < teethCount; i++) {
      const a0 = (i / teethCount) * Math.PI * 2;
      const a1 = ((i + 0.24) / teethCount) * Math.PI * 2;
      const a2 = ((i + 0.52) / teethCount) * Math.PI * 2;
      const a3 = ((i + 0.76) / teethCount) * Math.PI * 2;
      const p0 = `${(50 + Math.cos(a0) * rInner).toFixed(2)},${(50 + Math.sin(a0) * rInner).toFixed(2)}`;
      const p1 = `${(50 + Math.cos(a1) * rOuter).toFixed(2)},${(50 + Math.sin(a1) * rOuter).toFixed(2)}`;
      const p2 = `${(50 + Math.cos(a2) * rOuter).toFixed(2)},${(50 + Math.sin(a2) * rOuter).toFixed(2)}`;
      const p3 = `${(50 + Math.cos(a3) * rInner).toFixed(2)},${(50 + Math.sin(a3) * rInner).toFixed(2)}`;
      pts.push(i === 0 ? `M${p0}` : `L${p0}`, `L${p1}`, `L${p2}`, `L${p3}`);
    }
    return `${pts.join(' ')} Z`;
  })();

  const releaseAll = () => {
    setPressedDir(null);
    onMoveHold(0);
    onAngleHold(0);
  };

  return (
    <div
      style={{
        position: 'relative',
        width: `${size}px`,
        height: `${size}px`,
        minWidth: `${size}px`,
        minHeight: `${size}px`,
        flexShrink: 0,
        userSelect: 'none',
        touchAction: 'none',
      }}
    >
      {/* Cogwheel Chassis SVG */}
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        style={{
          display: 'block',
          filter: 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.7))',
          pointerEvents: 'none',
        }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="gearSteelGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8b8378" />
            <stop offset="45%" stopColor="#524d47" />
            <stop offset="100%" stopColor="#262320" />
          </linearGradient>
          <radialGradient id="dpadWellGrad" cx="50%" cy="40%" r="60%">
            <stop offset="0%" stopColor="#3b3631" />
            <stop offset="70%" stopColor="#1e1b18" />
            <stop offset="100%" stopColor="#110f0d" />
          </radialGradient>
        </defs>
        <path d={gearPath} fill="url(#gearSteelGrad)" stroke="#0f0e0d" strokeWidth="2.2" />
        <circle cx="50" cy="50" r="37.5" fill="url(#dpadWellGrad)" stroke="#8c7a5b" strokeWidth="2.4" />
        <circle cx="50" cy="50" r="34" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
        {/* Diagonal cross dividers */}
        <line x1="26" y1="26" x2="74" y2="74" stroke="#0c0a09" strokeWidth="1.6" />
        <line x1="74" y1="26" x2="26" y2="74" stroke="#0c0a09" strokeWidth="1.6" />
      </svg>

      {/* Up: Aim Angle + */}
      <button
        type="button"
        disabled={!canPreAim}
        aria-label="포각 올리기"
        onPointerDown={(e) => {
          e.preventDefault();
          if (!canPreAim) return;
          setPressedDir('up');
          onAngleHold(1);
        }}
        onPointerUp={releaseAll}
        onPointerCancel={releaseAll}
        onPointerLeave={releaseAll}
        style={{
          position: 'absolute',
          top: '11%',
          left: '31%',
          width: '38%',
          height: '25%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          touchAction: 'none',
          opacity: canPreAim ? 1 : 0.4,
          filter: pressedDir === 'up' ? 'drop-shadow(0 0 8px #fde047)' : 'none',
        }}
      >
        <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
          <path
            d="M8 1L15 11H1L8 1Z"
            fill={!canPreAim ? '#64748b' : pressedDir === 'up' ? '#fef08a' : '#fbbf24'}
            stroke="#451a03"
            strokeWidth="1.2"
          />
        </svg>
      </button>

      {/* Down: Aim Angle - */}
      <button
        type="button"
        disabled={!canPreAim}
        aria-label="포각 내리기"
        onPointerDown={(e) => {
          e.preventDefault();
          if (!canPreAim) return;
          setPressedDir('down');
          onAngleHold(-1);
        }}
        onPointerUp={releaseAll}
        onPointerCancel={releaseAll}
        onPointerLeave={releaseAll}
        style={{
          position: 'absolute',
          bottom: '11%',
          left: '31%',
          width: '38%',
          height: '25%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          touchAction: 'none',
          opacity: canPreAim ? 1 : 0.4,
          filter: pressedDir === 'down' ? 'drop-shadow(0 0 8px #fde047)' : 'none',
        }}
      >
        <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
          <path
            d="M8 11L15 1H1L8 11Z"
            fill={!canPreAim ? '#64748b' : pressedDir === 'down' ? '#fef08a' : '#fbbf24'}
            stroke="#451a03"
            strokeWidth="1.2"
          />
        </svg>
      </button>

      {/* Left: Move Left */}
      <button
        type="button"
        disabled={!canMove}
        aria-label="왼쪽 이동"
        onPointerDown={(e) => {
          e.preventDefault();
          if (!canMove) return;
          setPressedDir('left');
          onMoveHold(-1);
        }}
        onPointerUp={releaseAll}
        onPointerCancel={releaseAll}
        onPointerLeave={releaseAll}
        style={{
          position: 'absolute',
          left: '11%',
          top: '31%',
          width: '25%',
          height: '38%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          touchAction: 'none',
          opacity: canMove ? 1 : 0.34,
          filter: pressedDir === 'left' ? 'drop-shadow(0 0 8px #fde047)' : 'none',
        }}
      >
        <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true">
          <path
            d="M1 8L11 1V15L1 8Z"
            fill={!canMove ? '#64748b' : pressedDir === 'left' ? '#fef08a' : '#fbbf24'}
            stroke="#451a03"
            strokeWidth="1.2"
          />
        </svg>
      </button>

      {/* Right: Move Right */}
      <button
        type="button"
        disabled={!canMove}
        aria-label="오른쪽 이동"
        onPointerDown={(e) => {
          e.preventDefault();
          if (!canMove) return;
          setPressedDir('right');
          onMoveHold(1);
        }}
        onPointerUp={releaseAll}
        onPointerCancel={releaseAll}
        onPointerLeave={releaseAll}
        style={{
          position: 'absolute',
          right: '11%',
          top: '31%',
          width: '25%',
          height: '38%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          touchAction: 'none',
          opacity: canMove ? 1 : 0.34,
          filter: pressedDir === 'right' ? 'drop-shadow(0 0 8px #fde047)' : 'none',
        }}
      >
        <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true">
          <path
            d="M11 8L1 1V15L11 8Z"
            fill={!canMove ? '#64748b' : pressedDir === 'right' ? '#fef08a' : '#fbbf24'}
            stroke="#451a03"
            strokeWidth="1.2"
          />
        </svg>
      </button>

      {/* Center Circular Hub: Live Aim Angle & Flip Facing */}
      <button
        type="button"
        disabled={!canPreAim}
        aria-label="방향 전환"
        title={`포각 ${aimAngleDeg}° (탭하여 포신 좌우 반전)`}
        onClick={() => {
          if (!canPreAim) return;
          sound.playClick();
          onFlipFacing();
        }}
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: '36%',
          height: '36%',
          borderRadius: '50%',
          background: 'radial-gradient(circle at 38% 30%, #57534e, #292524 70%, #1c1917 100%)',
          border: canPreAim ? '2px solid #d6b67d' : '2px solid #57534e',
          boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.28), 0 2px 5px rgba(0,0,0,0.85)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          lineHeight: 1,
          opacity: canPreAim ? 1 : 0.5,
        }}
      >
        <span style={{ fontSize: size >= 92 ? '12px' : '10px', fontWeight: 950, color: '#fef08a' }}>
          {aimAngleDeg}°
        </span>
        <span style={{ fontSize: '8.5px', fontWeight: 800, color: '#7dd3fc', marginTop: '1px' }}>
          {facing === 1 ? '▶' : '◀'}
        </span>
      </button>
    </div>
  );
}

function StraightPowerGauge({
  chargePower,
  prevPower,
  charging,
  canControlActive,
  compact,
  onFirePrevPower,
}: {
  chargePower: number;
  prevPower: number | null;
  charging: boolean;
  canControlActive: boolean;
  compact?: boolean;
  onFirePrevPower: (power: number) => void;
}) {
  const clampedPower = Math.max(0, Math.min(100, chargePower));

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0px' }}>
      {/* Brass Scale Header Plate: 0% / Live Power / 50% / 100% + Prev Power Quick Fire */}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          minHeight: compact ? '21px' : '22px',
          padding: '0 6px',
        }}
      >
        {/* Centered Chamfered Brass 0% / 50% / 100% Plaque with Live Current Power Display */}
        <div
          data-testid="power-scale-plaque"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: compact ? '7px' : '12px',
            padding: compact ? '2px 10px' : '2px 14px',
            background: 'linear-gradient(180deg, #9a7b4c 0%, #6d5430 62%, #4e3b20 100%)',
            border: '1.5px solid #d6b67d',
            borderBottom: 'none',
            borderRadius: '9px 9px 0 0',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.25), 0 -2px 6px rgba(0,0,0,0.4)',
            fontSize: compact ? '9px' : '9.5px',
            fontWeight: 950,
            color: '#fef3c7',
            textShadow: '0 1px 1px rgba(0,0,0,0.85)',
          }}
        >
          <span>0%</span>
          <span
            data-testid="current-power-readout"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '0 7px',
              borderRadius: '5px',
              background: 'rgba(12, 10, 9, 0.72)',
              border: `1px solid ${charging ? '#fb923c' : '#d6b67d'}`,
              color: charging ? '#fb923c' : '#fde047',
              fontSize: compact ? '10px' : '10.5px',
              fontWeight: 950,
              letterSpacing: '0.02em',
              boxShadow: charging ? '0 0 8px rgba(251, 146, 60, 0.55)' : 'none',
            }}
          >
            현재 {clampedPower}%
          </span>
          <span>50%</span>
          <span>100%</span>
        </div>

        {/* Right Quick Repeat Fire Pill */}
        {prevPower !== null && (
          <button
            type="button"
            disabled={!canControlActive}
            onClick={() => onFirePrevPower(prevPower)}
            style={{
              position: 'absolute',
              right: '4px',
              bottom: '2px',
              fontSize: compact ? '9px' : '9.5px',
              fontWeight: 900,
              color: '#86efac',
              background: 'rgba(20, 83, 45, 0.84)',
              border: '1px solid #4ade80',
              borderRadius: '6px',
              padding: '1px 6px',
              whiteSpace: 'nowrap',
              opacity: canControlActive ? 1 : 0.42,
              boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
            }}
          >
            직전 {prevPower}% 발사
          </button>
        )}
      </div>

      {/* Straight Riveted Brass-Framed Horizontal Power Track */}
      <div
        data-testid="straight-power-gauge"
        style={{
          position: 'relative',
          height: compact ? '20px' : '24px',
          width: '100%',
          borderRadius: '999px',
          background: 'linear-gradient(180deg, #8c7046 0%, #574325 50%, #3d2e18 100%)',
          border: '2px solid #1c1917',
          boxShadow:
            'inset 0 1px 0 rgba(254, 240, 138, 0.35), 0 3px 8px rgba(0, 0, 0, 0.65)',
          padding: '3px 10px',
          display: 'flex',
          alignItems: 'center',
        }}
      >
        {/* Left & Right Housing Rivets */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '4px',
            width: '4px',
            height: '4px',
            borderRadius: '50%',
            background: '#d6d3d1',
            border: '1px solid #1c1917',
          }}
        />
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            right: '4px',
            width: '4px',
            height: '4px',
            borderRadius: '50%',
            background: '#d6d3d1',
            border: '1px solid #1c1917',
          }}
        />

        {/* Straight Inner Color Bar + Tick Ruler + Dual Needles */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            borderRadius: '999px',
            background: 'linear-gradient(90deg, #16a34a 0%, #65a30d 32%, #eab308 55%, #ea580c 78%, #dc2626 100%)',
            border: '1.5px solid #0c0a09',
            boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.65)',
            overflow: 'visible',
          }}
        >
          {/* Dimmed Unfilled Tail */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              right: 0,
              left: `${clampedPower}%`,
              background: 'rgba(9, 9, 11, 0.64)',
              borderRadius: '0 999px 999px 0',
              transition: charging ? 'none' : 'left 0.1s ease-out',
            }}
          />

          {/* Top Glossy Specular Highlight */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: '1px',
              left: '4px',
              right: '4px',
              height: '35%',
              borderRadius: '999px',
              background: 'linear-gradient(180deg, rgba(255,255,255,0.34), transparent)',
              pointerEvents: 'none',
            }}
          />

          {/* Straight Ruler Tick Marks (every 10%) */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              padding: '0 1px',
            }}
          >
            {Array.from({ length: 11 }).map((_, idx) => (
              <span
                key={idx}
                style={{
                  width: idx === 5 ? '2px' : '1px',
                  height: idx === 5 ? '90%' : idx % 2 === 0 ? '55%' : '35%',
                  background: 'rgba(12, 10, 9, 0.72)',
                }}
              />
            ))}
          </div>

          {/* Previous Power Marker (Green Triangle Pointer) */}
          {prevPower !== null && (
            <div
              data-testid="prev-power-marker"
              title={`직전 파워 ${prevPower}%`}
              style={{
                position: 'absolute',
                left: `${Math.max(0, Math.min(100, prevPower))}%`,
                top: '-3px',
                bottom: '-6px',
                transform: 'translateX(-50%)',
                width: '2px',
                background: '#86efac',
                boxShadow: '0 0 6px #22c55e',
                pointerEvents: 'none',
                zIndex: 2,
              }}
            >
              <svg
                width="10"
                height="8"
                viewBox="0 0 10 8"
                style={{
                  position: 'absolute',
                  bottom: '-4px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                }}
              >
                <path d="M5 0L10 8H0L5 0Z" fill="#4ade80" stroke="#052e16" strokeWidth="1" />
              </svg>
            </div>
          )}

          {/* Current Power Needle (Orange-Red Pointer Pin) */}
          <div
            data-testid="current-power-needle"
            style={{
              position: 'absolute',
              left: `${clampedPower}%`,
              top: '-4px',
              bottom: '-6px',
              transform: 'translateX(-50%)',
              width: '3px',
              borderRadius: '2px',
              background: 'linear-gradient(180deg, #fef08a, #f97316)',
              border: '0.75px solid #1c1917',
              boxShadow: charging ? '0 0 8px #fb923c' : '0 1px 3px rgba(0,0,0,0.8)',
              transition: charging ? 'none' : 'left 0.1s ease-out',
              pointerEvents: 'none',
              zIndex: 3,
            }}
          >
            <svg
              width="12"
              height="9"
              viewBox="0 0 12 9"
              style={{
                position: 'absolute',
                bottom: '-5px',
                left: '50%',
                transform: 'translateX(-50%)',
              }}
            >
              <path d="M6 0L12 9H0L6 0Z" fill="#fb923c" stroke="#1c1917" strokeWidth="1" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

function HealthLiquidOrb({
  hp,
  maxHp,
  fuel,
  fuelMax,
  size,
}: {
  hp: number;
  maxHp: number;
  fuel: number;
  fuelMax: number;
  size: number;
}) {
  const pct = maxHp > 0 ? Math.max(0, Math.min(100, (hp / maxHp) * 100)) : 0;
  const fuelPct = fuelMax > 0 ? Math.max(0, Math.min(100, (fuel / fuelMax) * 100)) : 0;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        flexShrink: 0,
      }}
    >
      {/* Brass-Rimmed Liquid Glass Sphere */}
      <div
        data-testid="hp-liquid-orb"
        title={`체력 ${hp} / ${maxHp}`}
        style={{
          position: 'relative',
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '50%',
          padding: '5px',
          background: 'conic-gradient(from 180deg, #a6894b, #fde68a, #927138, #453517, #a6894b)',
          border: '2px solid #1c1917',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255,255,255,0.45)',
        }}
      >
        {/* 4 Corner Brass Bolts */}
        {[
          { top: '2px', left: '50%', transform: 'translateX(-50%)' },
          { bottom: '2px', left: '50%', transform: 'translateX(-50%)' },
          { left: '2px', top: '50%', transform: 'translateY(-50%)' },
          { right: '2px', top: '50%', transform: 'translateY(-50%)' },
        ].map((pos, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            style={{
              position: 'absolute',
              ...pos,
              width: '5px',
              height: '5px',
              borderRadius: '50%',
              background: '#fef08a',
              border: '1px solid #451a03',
              zIndex: 4,
              pointerEvents: 'none',
            }}
          />
        ))}

        {/* Glass Chamber */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            background: 'radial-gradient(circle at 45% 35%, #374151 0%, #111827 72%, #030712 100%)',
            border: '1.5px solid #1c1917',
            overflow: 'hidden',
            boxShadow: 'inset 0 4px 10px rgba(0,0,0,0.88)',
          }}
        >
          {/* Rising Crimson Liquid */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: `${pct}%`,
              background: 'linear-gradient(180deg, #f87171 0%, #dc2626 35%, #7f1d1d 100%)',
              boxShadow: '0 -2px 10px rgba(239, 68, 68, 0.65)',
              transition: 'height 0.35s ease-out',
            }}
          >
            {/* Sloshing Wave Crest */}
            <svg
              className="hp-orb-wave"
              viewBox="0 0 120 12"
              preserveAspectRatio="none"
              style={{
                position: 'absolute',
                top: '-6px',
                left: 0,
                width: '200%',
                height: '8px',
                pointerEvents: 'none',
              }}
              aria-hidden="true"
            >
              <path
                d="M0 6 Q 15 0 30 6 T 60 6 T 90 6 T 120 6 L 120 12 L 0 12 Z"
                fill="#fca5a5"
                opacity="0.55"
              />
            </svg>

            {/* Bubbles */}
            <span
              className="hp-orb-bubble-1"
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '28%',
                bottom: '6px',
                width: '4px',
                height: '4px',
                borderRadius: '50%',
                background: 'rgba(254, 226, 226, 0.7)',
              }}
            />
            <span
              className="hp-orb-bubble-2"
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '62%',
                bottom: '10px',
                width: '5px',
                height: '5px',
                borderRadius: '50%',
                background: 'rgba(254, 202, 202, 0.6)',
              }}
            />
            <span
              className="hp-orb-bubble-3"
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '46%',
                bottom: '4px',
                width: '3px',
                height: '3px',
                borderRadius: '50%',
                background: 'rgba(255, 255, 255, 0.65)',
              }}
            />
          </div>

          {/* Glass Gloss Specular Crescent */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: '7%',
              left: '14%',
              width: '42%',
              height: '28%',
              borderRadius: '50%',
              background: 'linear-gradient(180deg, rgba(255,255,255,0.58), rgba(255,255,255,0.06))',
              transform: 'rotate(-24deg)',
              pointerEvents: 'none',
              zIndex: 3,
            }}
          />

          {/* Centered Numeric HP Readout */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 4,
              lineHeight: 1,
              textShadow: '0 1px 3px #000, 0 0 6px #000',
              pointerEvents: 'none',
            }}
          >
            <span style={{ fontSize: size >= 70 ? '14px' : '11.5px', fontWeight: 950, color: '#ffffff' }}>
              {hp}
            </span>
            <span style={{ fontSize: '8px', fontWeight: 800, color: '#fecaca', marginTop: '1px' }}>
              HP
            </span>
          </div>
        </div>
      </div>

      {/* Brass Collar Fuel Gauge directly beneath HP Orb */}
      <div
        title={`남은 이동 연료 ${Math.round(fuel)} / ${fuelMax}`}
        style={{
          marginTop: '-4px',
          zIndex: 5,
          width: `${Math.max(size - 2, 56)}px`,
          background: 'linear-gradient(180deg, #44403c, #1c1917)',
          border: '1.5px solid #8c7046',
          borderRadius: '6px',
          padding: '2px 4px',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.5px',
          boxShadow: '0 2px 5px rgba(0,0,0,0.7)',
        }}
      >
        <div
          style={{
            height: '4px',
            width: '100%',
            borderRadius: '999px',
            background: '#09090b',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${fuelPct}%`,
              height: '100%',
              background: 'linear-gradient(90deg, #0284c7, #38bdf8)',
            }}
          />
        </div>
        <div
          style={{
            fontSize: '8.5px',
            fontWeight: 900,
            color: '#bae6fd',
            textAlign: 'center',
            lineHeight: 1,
            whiteSpace: 'nowrap',
          }}
        >
          연료 {Math.round(fuel)}
        </div>
      </div>
    </div>
  );
}

export function BottomControlPanel({
  hudTank,
  hudDef,
  canControlActive,
  canPreAim,
  isLandscape,
  charging,
  chargePower,
  prevPower,
  onMoveHold,
  onAngleHold,
  onFlipFacing,
  onSelectWeapon,
  onUseItem,
  onStartCharge,
  onReleaseFire,
  onCancelCharge,
  onFirePrevPower,
  onPassTurn,
}: BottomControlPanelProps) {
  // Sculpted proportions matching control_panel.png: Left Gear and Right HP Orb stand noticeably taller than the center bridge
  const dpadSize = isLandscape ? 104 : 78;
  const orbSize = isLandscape ? 92 : 58;
  const itemSlotSize = isLandscape ? 42 : 35;

  const renderWeaponSwitcher = (compact?: boolean) => {
    const selectedSlot = hudTank?.selectedWeapon ?? 1;
    const w1 = hudDef?.weapons.find((w) => w.slot === 1);
    const w2 = hudDef?.weapons.find((w) => w.slot === 2);
    const ordered = [w1, w2].filter((w): w is WeaponDef => Boolean(w));

    return (
      <div
        data-testid="weapon-switcher"
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          background: 'linear-gradient(180deg, #1b1917 0%, #0e0d0c 100%)',
          border: '1.5px solid #9a7b4c',
          borderRadius: '10px',
          padding: '2px',
          boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.85), 0 1px 0 rgba(254, 240, 138, 0.2)',
          flexShrink: 0,
          gap: '2px',
          width: compact ? '100%' : 'auto',
          opacity: canPreAim ? 1 : 0.45,
        }}
      >
        {!compact && (
          <div
            aria-hidden="true"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 4px',
              alignSelf: 'stretch',
              borderRadius: '6px 2px 2px 6px',
              background: 'linear-gradient(180deg, #5c4628, #2b2113)',
              borderRight: '1px solid #78716c',
              fontSize: '7.5px',
              fontWeight: 950,
              color: '#fef08a',
              lineHeight: 1.05,
              letterSpacing: '0.02em',
            }}
          >
            <span>무</span>
            <span>기</span>
          </div>
        )}

        {ordered.map((w, idx) => {
          const selected = selectedSlot === w.slot;
          return (
            <div key={`weapon-wrap-${w.slot}`} style={{ display: 'contents' }}>
              {idx === 1 && (
                <div
                  aria-hidden="true"
                  title="무기 전환 (1 ⇄ 2)"
                  style={{
                    width: compact ? '16px' : '14px',
                    height: compact ? '22px' : '28px',
                    borderRadius: '4px',
                    background: 'linear-gradient(180deg, #786446, #3b2d18)',
                    border: '1px solid #d6b67d',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '8px',
                    fontWeight: 950,
                    color: '#fef08a',
                    flexShrink: 0,
                    pointerEvents: 'none',
                  }}
                >
                  ⇄
                </div>
              )}
              <button
                key={`weapon-${w.slot}`}
                type="button"
                disabled={!canPreAim}
                data-weapon-slot={w.slot}
                aria-pressed={selected}
                title={`무기 전환 [${w.slot}] ${w.name} (DMG ${w.damage}${w.projectileCount > 1 ? `×${w.projectileCount}` : ''})`}
                onClick={() => {
                  if (!canPreAim) return;
                  sound.playClick();
                  onSelectWeapon(w.slot);
                }}
                style={{
                  position: 'relative',
                  flex: compact ? 1 : '0 0 auto',
                  width: compact ? undefined : '70px',
                  height: compact ? '31px' : `${itemSlotSize}px`,
                  borderRadius: idx === 0 ? '6px 3px 3px 6px' : '3px 6px 6px 3px',
                  background: selected
                    ? 'linear-gradient(180deg, #92661a 0%, #5c3d0c 58%, #342107 100%)'
                    : 'linear-gradient(180deg, #272421 0%, #171513 100%)',
                  border: selected ? '1.5px solid #fde047' : '1px solid #44403c',
                  boxShadow: selected
                    ? '0 0 10px rgba(250, 204, 21, 0.45), inset 0 1px 0 rgba(255,255,255,0.4)'
                    : 'inset 0 2px 4px rgba(0,0,0,0.65)',
                  display: 'flex',
                  flexDirection: compact ? 'row' : 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: compact ? '4px' : '1px',
                  padding: compact ? '0 4px' : '3px 3px 2px',
                  overflow: 'hidden',
                  transition: 'all 0.14s ease',
                }}
              >
                {/* Active Bottom LED Latch Indicator */}
                {selected && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      bottom: 0,
                      left: '12%',
                      right: '12%',
                      height: '2.5px',
                      borderRadius: '999px',
                      background: '#38bdf8',
                      boxShadow: '0 0 6px #38bdf8',
                    }}
                  />
                )}
                <span
                  style={{
                    position: compact ? 'static' : 'absolute',
                    top: '2px',
                    left: '3px',
                    fontSize: '8px',
                    fontWeight: 950,
                    color: selected ? '#fef08a' : '#78716c',
                    lineHeight: 1,
                  }}
                >
                  {w.slot}
                </span>
                {!compact && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '2px',
                      right: '3px',
                      fontSize: '7.5px',
                      fontWeight: 900,
                      color: selected ? '#fdba74' : '#78716c',
                      lineHeight: 1,
                    }}
                  >
                    {w.damage}
                    {w.projectileCount > 1 ? `×${w.projectileCount}` : ''}
                  </span>
                )}
                <div style={{ marginTop: compact ? 0 : '3px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <WeaponIconSvg weapon={w} size={compact ? 16 : 19} />
                </div>
                <span
                  style={{
                    fontSize: compact ? '8px' : '8px',
                    fontWeight: 900,
                    color: selected ? '#fef9c3' : '#a8a29e',
                    textShadow: '0 1px 1px #000',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    maxWidth: '100%',
                    lineHeight: 1,
                  }}
                >
                  {w.shortName}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  const renderItemBay = (compact?: boolean) => (
    <div
      data-testid="item-slots-bay"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, minmax(34px, 1fr))',
        gap: compact ? '3px' : '5px',
        padding: compact ? '2px 3px' : '3px 5px',
        borderRadius: '9px',
        background: 'linear-gradient(180deg, #1b1917 0%, #100e0d 100%)',
        border: '1.5px solid #57534e',
        boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.8)',
        flex: 1,
        minWidth: 0,
      }}
    >
      {ITEM_ORDER.map((itemId) => {
        const count = hudTank?.items[itemId] ?? 0;
        const isApplied = hudTank?.activeItem === itemId;
        const usable = canControlActive && count > 0;
        return (
          <button
            key={itemId}
            type="button"
            disabled={!usable}
            title={!canControlActive ? `${ITEMS[itemId].name} (내 턴에 사용 가능)` : ITEMS[itemId].description}
            onClick={() => {
              if (!usable) return;
              sound.playClick();
              onUseItem(itemId);
            }}
            style={{
              position: 'relative',
              height: compact ? '34px' : `${itemSlotSize}px`,
              minWidth: compact ? '34px' : `${itemSlotSize}px`,
              borderRadius: '7px',
              background: isApplied
                ? 'radial-gradient(circle at 50% 40%, rgba(250, 204, 21, 0.45), #713f12 80%)'
                : 'linear-gradient(180deg, #332f2c 0%, #1d1a18 100%)',
              border: isApplied
                ? '2px solid #fef08a'
                : usable
                  ? '1.5px solid #78716c'
                  : '1.5px solid #292524',
              boxShadow: isApplied
                ? '0 0 12px rgba(250, 204, 21, 0.5)'
                : 'inset 0 1px 0 rgba(255,255,255,0.1)',
              opacity: isApplied ? 1 : usable ? 1 : !canControlActive ? 0.34 : 0.3,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: compact ? '1px 1px 2px' : '2px 2px 3px',
              overflow: 'hidden',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '1px',
                right: '3px',
                fontSize: '7.5px',
                fontWeight: 950,
                color: '#fef08a',
                textShadow: '0 1px 1px #000',
              }}
            >
              {count}
            </span>

            <img
              src={getItemPropUrl(itemId)}
              alt={ITEMS[itemId].name}
              style={{
                width: compact ? '17px' : '21px',
                height: compact ? '17px' : '21px',
                objectFit: 'contain',
                marginTop: '2px',
                pointerEvents: 'none',
              }}
            />

            <span
              style={{
                fontSize: compact ? '7px' : '7.5px',
                fontWeight: 900,
                color: isApplied ? '#fef9c3' : '#e7e5e4',
                textShadow: '0 1px 1px #000',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: '100%',
                lineHeight: 1,
              }}
            >
              {compact ? ITEM_COMPACT_LABELS[itemId] : ITEM_PANEL_LABELS[itemId]}
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderLowerDeck = () => {
    if (!isLandscape) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            width: '100%',
            paddingTop: '4px',
          }}
        >
          {renderWeaponSwitcher(true)}
          {renderItemBay(true)}
        </div>
      );
    }
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '7px',
          width: '100%',
          padding: '4px 6px 2px',
          background: 'linear-gradient(180deg, #272320 0%, #171412 100%)',
          border: '1.5px solid #6c5939',
          borderRadius: '11px',
          boxShadow: 'inset 0 1px 0 rgba(254,240,138,0.16), 0 4px 12px rgba(0,0,0,0.65)',
        }}
      >
        {renderWeaponSwitcher(false)}
        {/* Vertical Riveted Brass Bulkhead Divider between Weapon Switcher and Items */}
        <div
          aria-hidden="true"
          style={{
            width: '4px',
            alignSelf: 'stretch',
            margin: '2px 0',
            borderRadius: '2px',
            background: 'linear-gradient(180deg, #9a7b4c, #4e3b20, #9a7b4c)',
            borderLeft: '1px solid #1c1917',
            borderRight: '1px solid #1c1917',
            flexShrink: 0,
          }}
        />
        {renderItemBay(false)}
      </div>
    );
  };

  const renderFireAndPass = (compact?: boolean) => (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        gap: '4px',
        flexShrink: 0,
        padding: compact ? '4px' : '5px 6px',
        borderRadius: '12px',
        background: 'linear-gradient(180deg, #322d2a 0%, #1a1715 100%)',
        border: '1.5px solid #7c6744',
        boxShadow: '0 6px 14px rgba(0,0,0,0.65), inset 0 1px 0 rgba(254,240,138,0.18)',
        opacity: canControlActive ? 1 : 0.62,
      }}
    >
      <button
        type="button"
        disabled={!canControlActive}
        onPointerDown={(e) => {
          e.preventDefault();
          if (!canControlActive) return;
          onStartCharge();
        }}
        onPointerUp={(e) => {
          e.preventDefault();
          if (charging) onReleaseFire();
        }}
        onPointerCancel={() => {
          if (charging) onCancelCharge();
        }}
        style={{
          height: compact ? '38px' : '42px',
          minWidth: compact ? '54px' : '80px',
          padding: compact ? '0 5px' : '0 10px',
          borderRadius: '9px',
          background: charging
            ? 'linear-gradient(180deg, #fbbf24 0%, #f97316 45%, #dc2626 100%)'
            : 'linear-gradient(180deg, #f87171 0%, #dc2626 52%, #7f1d1d 100%)',
          border: '2px solid #fca5a5',
          boxShadow: charging
            ? '0 0 18px rgba(251, 146, 60, 0.85), inset 0 1px 0 rgba(255,255,255,0.6)'
            : '0 4px 10px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.35)',
          fontSize: compact ? '11px' : '12.5px',
          fontWeight: 950,
          color: '#fff',
          textShadow: '0 1px 2px rgba(0,0,0,0.8)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '3px',
          whiteSpace: 'nowrap',
          touchAction: 'none',
        }}
      >
        <Flame size={compact ? 13 : 15} />
        <span>{charging ? '떼면 발사!' : '발사'}</span>
      </button>

      <button
        type="button"
        disabled={!canControlActive}
        onClick={() => {
          if (!canControlActive) return;
          sound.playClick();
          onPassTurn();
        }}
        title="턴 넘기기"
        aria-label="턴 넘기기"
        style={{
          height: compact ? '23px' : '25px',
          width: '100%',
          padding: '0 6px',
          borderRadius: '7px',
          background: 'linear-gradient(180deg, #44403c, #292524)',
          border: '1.5px solid #78716c',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '3px',
          fontSize: compact ? '9px' : '9.5px',
          fontWeight: 800,
          color: '#e7e5e4',
        }}
      >
        <SkipForward size={11} />
        <span>턴 넘김</span>
      </button>
    </div>
  );

  return (
    <div
      data-testid="bottom-control-panel"
      style={{
        position: 'absolute',
        left: 'max(env(safe-area-inset-left, 0px), 6px)',
        right: 'max(env(safe-area-inset-right, 0px), 6px)',
        bottom: 'max(env(safe-area-inset-bottom, 0px), 4px)',
        margin: '0 auto',
        maxWidth: '980px',
        zIndex: 20,
        pointerEvents: 'none',
      }}
    >
      {/* Portrait Top Floating Straight Power Gauge (open background on both sides) */}
      {!isLandscape && (
        <div
          style={{
            marginBottom: '4px',
            padding: '0 4px',
            pointerEvents: 'auto',
          }}
        >
          <StraightPowerGauge
            chargePower={chargePower}
            prevPower={prevPower}
            charging={charging}
            canControlActive={canControlActive}
            compact
            onFirePrevPower={onFirePrevPower}
          />
        </div>
      )}

      {/* Sculpted Asymmetric Steampunk Silhouette (Tall Left Gear + Recessed Tapered Center Bridge + Tall Right HP Orb + Stepped Fire Console) */}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          pointerEvents: 'none',
        }}
      >
        {/* Bottom-Left Gear D-Pad Towering Over Lower Corner Skirt Plate */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            pointerEvents: 'auto',
            zIndex: 3,
            flexShrink: 0,
            padding: '0 2px',
          }}
        >
          {/* Lower Corner Riveted Pedestal Skirt cradling bottom half only (open cogwheel teeth above) */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '-2px',
              right: '-2px',
              bottom: '-2px',
              height: '56%',
              borderRadius: '10px 14px 12px 14px',
              background: 'linear-gradient(180deg, #3c3631 0%, #1c1917 100%)',
              border: '2px solid #8c7046',
              boxShadow: '0 8px 20px rgba(0, 0, 0, 0.75), inset 0 1px 0 rgba(254, 240, 138, 0.25)',
              pointerEvents: 'none',
            }}
          />
          <div style={{ position: 'relative', zIndex: 2 }}>
            <GearDPad
              size={dpadSize}
              aimAngleDeg={hudTank?.aimAngleDeg ?? 45}
              facing={hudTank?.facing ?? 1}
              canMove={canControlActive}
              canPreAim={canPreAim}
              onMoveHold={onMoveHold}
              onAngleHold={onAngleHold}
              onFlipFacing={onFlipFacing}
            />
          </div>
        </div>

        {/* Left Riveted Tapered Wing Strut (connecting Gear D-Pad to recessed Center Bridge) */}
        {isLandscape && (
          <div
            aria-hidden="true"
            style={{
              width: '18px',
              height: '58px',
              marginLeft: '-8px',
              marginRight: '-4px',
              marginBottom: '6px',
              background: 'linear-gradient(180deg, #574e44 0%, #2c2723 55%, #1c1917 100%)',
              borderTop: '2px solid #9a7b4c',
              borderBottom: '2px solid #4e3b20',
              clipPath: 'polygon(0 8%, 100% 22%, 100% 88%, 0 100%)',
              zIndex: 1,
              flexShrink: 0,
            }}
          />
        )}

        {/* Recessed Center Control Bridge (Open Battlefield Sky Above, Distinct Weapon Switcher & Item Bay Below) */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: isLandscape ? '4px' : '2px',
            padding: isLandscape ? '0 4px 4px' : '0 4px 2px',
            pointerEvents: 'auto',
            zIndex: 2,
          }}
        >
          {isLandscape && (
            <StraightPowerGauge
              chargePower={chargePower}
              prevPower={prevPower}
              charging={charging}
              canControlActive={canControlActive}
              onFirePrevPower={onFirePrevPower}
            />
          )}
          {renderLowerDeck()}
        </div>

        {/* Right Riveted Tapered Wing Strut (connecting recessed Center Bridge to tall Right HP Orb) */}
        {isLandscape && (
          <div
            aria-hidden="true"
            style={{
              width: '18px',
              height: '58px',
              marginLeft: '-4px',
              marginRight: '-8px',
              marginBottom: '6px',
              background: 'linear-gradient(180deg, #574e44 0%, #2c2723 55%, #1c1917 100%)',
              borderTop: '2px solid #9a7b4c',
              borderBottom: '2px solid #4e3b20',
              clipPath: 'polygon(0 22%, 100% 8%, 100% 100%, 0 88%)',
              zIndex: 1,
              flexShrink: 0,
            }}
          />
        )}

        {/* Right Tower: Tall Crimson Liquid Glass HP Orb Pedestal + Outer Stepped Ignition Wing */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: isLandscape ? '5px' : '3px',
            flexShrink: 0,
            pointerEvents: 'auto',
            zIndex: 3,
          }}
        >
          <div
            style={{
              position: 'relative',
              padding: '0 2px',
            }}
          >
            {/* Lower Corner Riveted Pedestal Skirt cradling bottom half only (golden orb ring clean above) */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '-2px',
                right: '-2px',
                bottom: '-2px',
                height: '58%',
                borderRadius: '14px 10px 14px 12px',
                background: 'linear-gradient(180deg, #3c3631 0%, #1c1917 100%)',
                border: '2px solid #8c7046',
                boxShadow: '0 8px 20px rgba(0, 0, 0, 0.75), inset 0 1px 0 rgba(254, 240, 138, 0.25)',
                pointerEvents: 'none',
              }}
            />
            <div style={{ position: 'relative', zIndex: 2 }}>
              <HealthLiquidOrb
                hp={hudTank?.hp ?? 0}
                maxHp={hudTank?.maxHp ?? 1000}
                fuel={hudTank?.fuel ?? 0}
                fuelMax={hudTank?.fuelMax ?? 240}
                size={orbSize}
              />
            </div>
          </div>

          {renderFireAndPass(!isLandscape)}
        </div>
      </div>
    </div>
  );
}
