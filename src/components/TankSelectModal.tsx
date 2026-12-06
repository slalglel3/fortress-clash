import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Crosshair,
  Flame,
  Shield,
  Sparkles,
  Swords,
  Wind,
  X,
} from 'lucide-react';
import { sound } from '../audio/soundSynth';
import { TANK_LIST, TANKS } from '../engine/tanks';
import type { TankDef, TankId, WeaponDef } from '../engine/types';

export interface TankSelectModalProps {
  initialTankId: TankId;
  title?: string;
  confirmLabel?: string;
  onSelect: (tankId: TankId) => void;
  onClose: () => void;
}

interface StatRow {
  key: 'atk' | 'def' | 'spd' | 'rng' | 'angle';
  label: string;
  enLabel: string;
  score: number;
  detail: string;
  fillGradient: string;
  borderColor: string;
  glowColor: string;
  icon: 'atk' | 'def' | 'spd' | 'rng' | 'angle';
}

function clampScore(v: number): number {
  return Math.max(30, Math.min(99, Math.round(v)));
}

export function computeTankStatBars(tank: TankDef): StatRow[] {
  const w1Total = tank.weapons[0].damage * tank.weapons[0].projectileCount;
  const w2Total = tank.weapons[1].damage * tank.weapons[1].projectileCount;
  const maxDmg = Math.max(w1Total, w2Total);
  const maxSpdMul = Math.max(tank.weapons[0].speedMultiplier, tank.weapons[1].speedMultiplier);

  const atkScore = clampScore(52 + ((maxDmg - 270) / 80) * 45);
  const defScore = clampScore(45 + ((tank.maxHp - 850) / 450) * 52);
  const spdScore = clampScore(
    38 + ((tank.moveSpeed - 65) / 55) * 42 + ((tank.fuelMax - 190) / 80) * 16,
  );
  const rngScore = clampScore(
    48 + ((maxSpdMul - 0.94) / 0.3) * 36 + ((1.02 - tank.windFactor) / 0.55) * 14,
  );
  const angleScore = clampScore(45 + ((tank.climbAngleDeg - 40) / 35) * 52);

  return [
    {
      key: 'atk',
      label: '공격력',
      enLabel: 'ATK',
      score: atkScore,
      detail: `최대 ${maxDmg}`,
      fillGradient: 'linear-gradient(180deg, #f87171 0%, #ef4444 48%, #b91c1c 100%)',
      borderColor: '#fca5a5',
      glowColor: 'rgba(239, 68, 68, 0.38)',
      icon: 'atk',
    },
    {
      key: 'def',
      label: '방어력',
      enLabel: 'DEF',
      score: defScore,
      detail: `HP ${tank.maxHp}`,
      fillGradient: 'linear-gradient(180deg, #60a5fa 0%, #0ea5e9 48%, #0369a1 100%)',
      borderColor: '#7dd3fc',
      glowColor: 'rgba(14, 165, 233, 0.38)',
      icon: 'def',
    },
    {
      key: 'spd',
      label: '이동력',
      enLabel: 'SPD',
      score: spdScore,
      detail: `속도 ${tank.moveSpeed}`,
      fillGradient: 'linear-gradient(180deg, #86efac 0%, #22c55e 48%, #15803d 100%)',
      borderColor: '#86efac',
      glowColor: 'rgba(34, 197, 94, 0.38)',
      icon: 'spd',
    },
    {
      key: 'rng',
      label: '사거리',
      enLabel: 'RNG',
      score: rngScore,
      detail: `탄속 ${Math.round(maxSpdMul * 100)}%`,
      fillGradient: 'linear-gradient(180deg, #d8b4fe 0%, #a855f7 48%, #6b21a8 100%)',
      borderColor: '#d8b4fe',
      glowColor: 'rgba(168, 85, 247, 0.38)',
      icon: 'rng',
    },
    {
      key: 'angle',
      label: '등반각',
      enLabel: 'ANGLE',
      score: angleScore,
      detail: `경사 ${tank.climbAngleDeg}°`,
      fillGradient: 'linear-gradient(180deg, #fdba74 0%, #f97316 48%, #c2410c 100%)',
      borderColor: '#fdba74',
      glowColor: 'rgba(249, 115, 22, 0.38)',
      icon: 'angle',
    },
  ];
}

function renderStatIcon(icon: StatRow['icon']) {
  switch (icon) {
    case 'atk':
      return <Swords size={14} color="#f87171" />;
    case 'def':
      return <Shield size={14} color="#38bdf8" />;
    case 'spd':
      return <Wind size={14} color="#4ade80" />;
    case 'rng':
      return <Crosshair size={14} color="#c084fc" />;
    case 'angle':
      return <Compass size={14} color="#fb923c" />;
  }
}

function WeaponBadgeIcon({ weapon }: { weapon: WeaponDef }) {
  const isSpecial = weapon.slot === 2;
  return (
    <div
      style={{
        width: '32px',
        height: '32px',
        minWidth: '32px',
        minHeight: '32px',
        borderRadius: '50%',
        background: `radial-gradient(circle at 35% 30%, ${weapon.color}, #7c2d12 75%, #1c1917 100%)`,
        border: `2px solid ${isSpecial ? '#fbbf24' : '#fdba74'}`,
        boxShadow: `0 0 10px ${weapon.color}66, inset 0 2px 4px rgba(255,255,255,0.4)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {isSpecial ? (
        <Sparkles size={15} color="#fef08a" />
      ) : (
        <Flame size={15} color="#fff7ed" />
      )}
    </div>
  );
}

function CornerRivets() {
  const corners: Array<{ top?: string; bottom?: string; left?: string; right?: string }> = [
    { top: '6px', left: '6px' },
    { top: '6px', right: '6px' },
    { bottom: '6px', left: '6px' },
    { bottom: '6px', right: '6px' },
  ];
  return (
    <>
      {corners.map((pos, idx) => (
        <span
          key={idx}
          aria-hidden="true"
          style={{
            position: 'absolute',
            ...pos,
            width: '7px',
            height: '7px',
            borderRadius: '50%',
            background: 'radial-gradient(circle at 35% 30%, #e7e5e4, #78716c 65%, #292524 100%)',
            border: '1px solid #1c1917',
            boxShadow: '0 1px 2px rgba(0,0,0,0.6)',
            pointerEvents: 'none',
          }}
        />
      ))}
    </>
  );
}

export function TankSelectModal({
  initialTankId,
  title = '탱크 선택',
  confirmLabel = '전투 준비',
  onSelect,
  onClose,
}: TankSelectModalProps) {
  const [selectedId, setSelectedId] = useState<TankId>(initialTankId);
  const [focusedWeaponSlot, setFocusedWeaponSlot] = useState<1 | 2>(1);
  const [vp, setVp] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1024,
    h: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));

  useEffect(() => {
    const sync = () =>
      setVp({
        w: window.visualViewport?.width ?? window.innerWidth,
        h: window.visualViewport?.height ?? window.innerHeight,
      });
    sync();
    window.addEventListener('resize', sync);
    window.visualViewport?.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.visualViewport?.removeEventListener('resize', sync);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const selectedTank = TANKS[selectedId];
  const statRows = useMemo(() => computeTankStatBars(selectedTank), [selectedTank]);
  const activeWeapon = selectedTank.weapons[focusedWeaponSlot - 1];

  const isSideBySide = vp.w >= 680;
  const isNarrow = vp.w < 680;
  const isCompactH = vp.h < 500;
  const compactCard = isCompactH || isNarrow;
  const gridCols = 'repeat(4, minmax(0, 1fr))';

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.86)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isCompactH ? '6px 10px' : '12px',
        zIndex: 80,
      }}
    >
      {/* Steampunk Workshop Modal Outer Frame */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '940px',
          maxHeight: isCompactH ? '96dvh' : '90dvh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '18px',
          background:
            'linear-gradient(180deg, #2b2725 0%, #1c1a19 45%, #141211 100%)',
          border: '3px solid #6b635b',
          boxShadow:
            '0 22px 60px rgba(0, 0, 0, 0.82), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 0 0 2px #1c1917',
          overflow: 'hidden',
        }}
      >
        {/* Top Steampunk Header Banner */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: isCompactH ? '6px 46px' : '10px 56px',
            background:
              'linear-gradient(180deg, #3f3a36 0%, #262321 70%, #1a1817 100%)',
            borderBottom: '2px solid #57534e',
            boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
            flexShrink: 0,
          }}
        >
          {/* Decorative Gears flanking Title */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <svg width={isCompactH ? 24 : 30} height={isCompactH ? 24 : 30} viewBox="0 0 40 40" aria-hidden="true">
              <path
                d="M17 2h6l1.3 4.3a14 14 0 0 1 3.7 1.5l3.9-2.2 4.2 4.2-2.2 3.9a14 14 0 0 1 1.5 3.7L39 19v6l-4.3 1.3a14 14 0 0 1-1.5 3.7l2.2 3.9-4.2 4.2-3.9-2.2a14 14 0 0 1-3.7 1.5L23 39h-6l-1.3-4.3a14 14 0 0 1-3.7-1.5l-3.9 2.2-4.2-4.2 2.2-3.9a14 14 0 0 1-1.5-3.7L1 25v-6l4.3-1.3a14 14 0 0 1 1.5-3.7L4.6 10.1l4.2-4.2 3.9 2.2a14 14 0 0 1 3.7-1.5L17 2z"
                fill="#78716c"
                stroke="#1c1917"
                strokeWidth="2"
              />
              <circle cx="20" cy="20" r="7" fill="#292524" stroke="#a8a29e" strokeWidth="1.5" />
            </svg>

            <div style={{ textAlign: 'center', lineHeight: 1.05 }}>
              <div
                style={{
                  fontSize: isCompactH ? '17px' : isNarrow ? '18px' : '24px',
                  fontWeight: 950,
                  letterSpacing: '0.5px',
                  background: 'linear-gradient(180deg, #fef08a 0%, #f59e0b 65%, #b45309 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.85))',
                  whiteSpace: 'nowrap',
                }}
              >
                {title}
              </div>
              <div
                style={{
                  fontSize: isCompactH ? '9px' : '11px',
                  fontWeight: 900,
                  letterSpacing: '2.5px',
                  color: '#d6d3d1',
                }}
              >
                TANK SELECT
              </div>
            </div>

            <svg width={isCompactH ? 24 : 30} height={isCompactH ? 24 : 30} viewBox="0 0 40 40" aria-hidden="true">
              <path
                d="M17 2h6l1.3 4.3a14 14 0 0 1 3.7 1.5l3.9-2.2 4.2 4.2-2.2 3.9a14 14 0 0 1 1.5 3.7L39 19v6l-4.3 1.3a14 14 0 0 1-1.5 3.7l2.2 3.9-4.2 4.2-3.9-2.2a14 14 0 0 1-3.7 1.5L23 39h-6l-1.3-4.3a14 14 0 0 1-3.7-1.5l-3.9 2.2-4.2-4.2 2.2-3.9a14 14 0 0 1-1.5-3.7L1 25v-6l4.3-1.3a14 14 0 0 1 1.5-3.7L4.6 10.1l4.2-4.2 3.9 2.2a14 14 0 0 1 3.7-1.5L17 2z"
                fill="#78716c"
                stroke="#1c1917"
                strokeWidth="2"
              />
              <circle cx="20" cy="20" r="7" fill="#292524" stroke="#a8a29e" strokeWidth="1.5" />
            </svg>
          </div>

          {/* Red Beveled Close Button */}
          <button
            onClick={() => {
              sound.playClick();
              onClose();
            }}
            aria-label="닫기"
            style={{
              position: 'absolute',
              right: isCompactH ? '8px' : '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: isCompactH ? '32px' : '38px',
              height: isCompactH ? '32px' : '38px',
              minWidth: isCompactH ? '32px' : '38px',
              minHeight: isCompactH ? '32px' : '38px',
              borderRadius: '9px',
              background: 'linear-gradient(180deg, #f87171 0%, #dc2626 55%, #991b1b 100%)',
              border: '2px solid #fca5a5',
              boxShadow: '0 3px 8px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
            }}
          >
            <X size={isCompactH ? 18 : 21} strokeWidth={3} />
          </button>
        </div>

        {/* Main 2-Pane Split Body */}
        <div
          className="modal-body-scroll"
          style={{
            display: 'grid',
            gridTemplateColumns: isSideBySide ? '1.18fr 0.92fr' : '1fr',
            gap: compactCard ? '8px' : '12px',
            padding: compactCard ? '8px 10px' : '12px 14px',
            overflowY: 'auto',
            overflowX: 'hidden',
          }}
        >
          {/* LEFT PANE: Riveted Tank Grid */}
          <div
            style={{
              position: 'relative',
              minWidth: 0,
              background: 'linear-gradient(180deg, #272320 0%, #171412 100%)',
              border: '2px solid #57534e',
              borderRadius: '14px',
              padding: compactCard ? '8px' : '12px',
              boxShadow: 'inset 0 3px 12px rgba(0,0,0,0.65)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: compactCard ? '6px' : '10px',
            }}
          >
            <CornerRivets />

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: gridCols,
                gap: compactCard ? '5px' : '8px',
              }}
            >
              {TANK_LIST.map((tank) => {
                const isSelected = tank.id === selectedId;
                return (
                  <button
                    key={tank.id}
                    type="button"
                    data-testid={`tank-card-${tank.id}`}
                    onClick={() => {
                      sound.playClick();
                      setSelectedId(tank.id);
                    }}
                    onDoubleClick={() => {
                      sound.playClick();
                      onSelect(tank.id);
                    }}
                    style={{
                      position: 'relative',
                      borderRadius: '11px',
                      padding: compactCard ? '4px 3px 3px' : '8px 6px 6px',
                      background: isSelected
                        ? 'radial-gradient(circle at 50% 42%, rgba(250, 204, 21, 0.32) 0%, #3a2d13 62%, #1c1917 100%)'
                        : 'linear-gradient(180deg, #292524 0%, #171717 100%)',
                      border: isSelected ? '2px solid #fde047' : '1.5px solid #44403c',
                      boxShadow: isSelected
                        ? '0 0 16px rgba(250, 204, 21, 0.45), inset 0 1px 0 rgba(254, 240, 138, 0.5)'
                        : 'inset 0 1px 0 rgba(255,255,255,0.08), 0 2px 5px rgba(0,0,0,0.45)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '2px',
                      minHeight: compactCard ? '60px' : '92px',
                      minWidth: 0,
                      transition: 'border-color 0.14s ease, box-shadow 0.14s ease',
                    }}
                  >
                    {/* Checkmark badge when selected */}
                    {isSelected && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '4px',
                          right: '4px',
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          background: 'linear-gradient(180deg, #4ade80, #16a34a)',
                          border: '1.5px solid #dcfce7',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 2px 5px rgba(0,0,0,0.55)',
                        }}
                      >
                        <Check size={11} color="#fff" strokeWidth={3.5} />
                      </span>
                    )}

                    {/* Mini HP / Accent Indicator */}
                    <span
                      style={{
                        position: 'absolute',
                        top: '5px',
                        left: '6px',
                        width: '7px',
                        height: '7px',
                        borderRadius: '50%',
                        background: tank.accentColor,
                        boxShadow: `0 0 6px ${tank.accentColor}`,
                      }}
                    />

                    <div
                      style={{
                        width: '100%',
                        height: compactCard ? '34px' : '54px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '2px',
                      }}
                    >
                      <img
                        src={`/assets/tanks/${tank.id}_quarter.png`}
                        alt={tank.name}
                        style={{
                          maxWidth: '100%',
                          maxHeight: '100%',
                          objectFit: 'contain',
                          filter: isSelected
                            ? 'drop-shadow(0 3px 6px rgba(250,204,21,0.35))'
                            : 'drop-shadow(0 2px 4px rgba(0,0,0,0.6))',
                        }}
                      />
                    </div>

                    <div
                      style={{
                        fontSize: isCompactH ? '10.5px' : '11.5px',
                        fontWeight: 900,
                        color: isSelected ? '#fef08a' : '#e7e5e4',
                        textShadow: '0 1px 2px rgba(0,0,0,0.9)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: '100%',
                      }}
                    >
                      {tank.name}
                    </div>

                    {isSelected && (
                      <div
                        style={{
                          position: 'absolute',
                          bottom: '-7px',
                          left: '50%',
                          transform: 'translateX(-50%)',
                          background: '#eab308',
                          color: '#1c1917',
                          fontSize: '8px',
                          fontWeight: 950,
                          padding: '1px 6px',
                          borderRadius: '999px',
                          letterSpacing: '0.6px',
                          border: '1px solid #fef08a',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        SELECTED
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '4px',
                fontSize: isNarrow ? '10px' : '11px',
                color: '#a8a29e',
                paddingTop: '2px',
                borderTop: '1px solid rgba(87, 83, 78, 0.45)',
              }}
            >
              <span>전체 {TANK_LIST.length}종 기체 보유</span>
              <span>탭: 상세 보기 · 더블탭: 즉시 확정</span>
            </div>
          </div>

          {/* RIGHT PANE: Selected Tank Showcase + 5 Stat Bars + Weapons + Confirm */}
          <div
            style={{
              position: 'relative',
              minWidth: 0,
              background: 'linear-gradient(180deg, #272320 0%, #171412 100%)',
              border: '2px solid #57534e',
              borderRadius: '14px',
              padding: compactCard ? '8px 10px' : '12px 14px',
              boxShadow: 'inset 0 3px 12px rgba(0,0,0,0.65)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: compactCard ? '6px' : '9px',
            }}
          >
            <CornerRivets />

            {/* Tank Name + Hero Preview */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                background:
                  'radial-gradient(circle at 75% 50%, rgba(250, 204, 21, 0.14) 0%, rgba(12, 10, 9, 0.45) 75%)',
                border: '1px solid rgba(120, 113, 108, 0.35)',
                borderRadius: '11px',
                padding: isCompactH ? '6px 10px' : '10px 12px',
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: isCompactH ? '16px' : '21px',
                    fontWeight: 950,
                    color: '#f5f5f4',
                    letterSpacing: '0.4px',
                    lineHeight: 1.1,
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: '6px',
                    flexWrap: 'wrap',
                  }}
                >
                  <span>{selectedTank.name}</span>
                  <span
                    style={{
                      fontSize: isCompactH ? '11px' : '12px',
                      fontWeight: 800,
                      color: selectedTank.accentColor,
                      textTransform: 'uppercase',
                      letterSpacing: '1px',
                    }}
                  >
                    {selectedTank.id}
                  </span>
                </div>
                <div style={{ fontSize: isCompactH ? '11px' : '12px', color: '#d6d3d1', fontWeight: 700, marginTop: '2px' }}>
                  {selectedTank.title}
                </div>
                <div style={{ fontSize: '10px', color: '#a8a29e', marginTop: '3px' }}>
                  연료 {selectedTank.fuelMax} · 기본 딜레이 {selectedTank.baseDelay} · 바람영향 {Math.round(selectedTank.windFactor * 100)}%
                </div>
              </div>

              <div
                style={{
                  width: compactCard ? '80px' : '120px',
                  height: compactCard ? '60px' : '90px',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <img
                  src={`/assets/tanks/${selectedTank.id}_quarter.png`}
                  alt={selectedTank.name}
                  style={{
                    maxWidth: '100%',
                    maxHeight: '100%',
                    objectFit: 'contain',
                    filter: `drop-shadow(0 6px 12px ${selectedTank.accentColor}44)`,
                  }}
                />
              </div>
            </div>

            {/* 5 Segmented Stat Bars */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: compactCard ? '4px' : '6px' }}>
              {statRows.map((row) => (
                <div
                  key={row.key}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isNarrow
                      ? '78px minmax(0, 1fr) 48px'
                      : '108px minmax(0, 1fr) 56px',
                    alignItems: 'center',
                    gap: isNarrow ? '5px' : '7px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: compactCard ? '10.5px' : '12px',
                      fontWeight: 800,
                      color: '#f5f5f4',
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                    }}
                  >
                    {renderStatIcon(row.icon)}
                    <span>
                      {row.label}{' '}
                      {!isNarrow && (
                        <span style={{ color: '#a8a29e', fontSize: '10px' }}>({row.enLabel})</span>
                      )}
                    </span>
                  </div>

                  {/* Segmented Bar Track */}
                  <div
                    style={{
                      position: 'relative',
                      minWidth: 0,
                      height: compactCard ? '15px' : '19px',
                      borderRadius: '6px',
                      background: '#0c0a09',
                      border: '1.5px solid #57534e',
                      boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.85)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Colored Fill */}
                    <div
                      style={{
                        width: `${row.score}%`,
                        height: '100%',
                        background: row.fillGradient,
                        boxShadow: `0 0 10px ${row.glowColor}`,
                        transition: 'width 0.22s ease-out',
                      }}
                    />
                    {/* Vertical 10-Block Segment Dividers */}
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        backgroundImage:
                          'repeating-linear-gradient(90deg, transparent 0, transparent calc(10% - 1.5px), rgba(12, 10, 9, 0.72) calc(10% - 1.5px), rgba(12, 10, 9, 0.72) 10%)',
                        pointerEvents: 'none',
                      }}
                    />
                    {/* Centered Score Text */}
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: isCompactH ? '10px' : '11px',
                        fontWeight: 950,
                        color: '#ffffff',
                        textShadow: '0 1px 2px #000, 0 0 4px #000',
                        letterSpacing: '0.4px',
                      }}
                    >
                      {row.score}/100
                    </div>
                  </div>

                  {/* Real Engine Value Label */}
                  <div
                    style={{
                      fontSize: isNarrow ? '9.5px' : '10.5px',
                      fontWeight: 800,
                      color: '#d6d3d1',
                      textAlign: 'right',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {row.detail}
                  </div>
                </div>
              ))}
            </div>

            {/* Bottom Row: Weapons Info + Ready / Confirm Button */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                borderTop: '1px solid rgba(87, 83, 78, 0.5)',
                paddingTop: isCompactH ? '5px' : '8px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: isNarrow ? 'column' : 'row',
                  alignItems: 'stretch',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                {/* Weapon 1 & 2 Toggle Badges */}
                <div style={{ display: 'flex', flex: 1, gap: '6px', minWidth: 0 }}>
                  {selectedTank.weapons.map((w) => {
                    const isActive = focusedWeaponSlot === w.slot;
                    return (
                      <button
                        key={w.slot}
                        type="button"
                        onClick={() => {
                          sound.playClick();
                          setFocusedWeaponSlot(w.slot);
                        }}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: isCompactH ? '4px 6px' : '6px 8px',
                          borderRadius: '10px',
                          background: isActive
                            ? 'rgba(250, 204, 21, 0.14)'
                            : 'rgba(12, 10, 9, 0.55)',
                          border: isActive
                            ? '1.5px solid #fbbf24'
                            : '1.5px solid #44403c',
                          textAlign: 'left',
                        }}
                      >
                        <WeaponBadgeIcon weapon={w} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 900,
                              color: isActive ? '#fef08a' : '#e7e5e4',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {w.slot}. {w.shortName}
                          </div>
                          <div style={{ fontSize: '9.5px', color: '#a8a29e', fontWeight: 700 }}>
                            DMG {w.damage}
                            {w.projectileCount > 1 ? `×${w.projectileCount}` : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Ready / Confirm Action Button */}
                <button
                  type="button"
                  data-testid="tank-select-confirm"
                  onClick={() => {
                    sound.playClick();
                    onSelect(selectedId);
                  }}
                  style={{
                    minWidth: isCompactH ? '104px' : '124px',
                    width: isNarrow ? '100%' : 'auto',
                    padding: isCompactH ? '5px 12px' : '7px 14px',
                    borderRadius: '11px',
                    background:
                      'linear-gradient(180deg, #fef08a 0%, #eab308 38%, #a16207 100%)',
                    border: '2px solid #fef9c3',
                    boxShadow:
                      '0 4px 14px rgba(234, 179, 8, 0.42), inset 0 1px 0 rgba(255,255,255,0.75)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 1.1,
                    flexShrink: 0,
                  }}
                >
                  <span
                    style={{
                      fontSize: '9px',
                      fontWeight: 900,
                      color: '#422006',
                      letterSpacing: '0.5px',
                    }}
                  >
                    선택 완료
                  </span>
                  <span
                    style={{
                      fontSize: isCompactH ? '13px' : '15px',
                      fontWeight: 950,
                      color: '#1c1917',
                    }}
                  >
                    {confirmLabel}
                  </span>
                </button>
              </div>

              {/* Active Weapon Brief Description */}
              <div
                style={{
                  fontSize: '10.5px',
                  color: '#d6d3d1',
                  background: 'rgba(12, 10, 9, 0.55)',
                  border: '1px solid rgba(87, 83, 78, 0.45)',
                  borderRadius: '8px',
                  padding: '4px 8px',
                  lineHeight: 1.35,
                }}
              >
                <b style={{ color: activeWeapon.color }}>
                  [{activeWeapon.slot}번 {activeWeapon.name}]
                </b>{' '}
                {activeWeapon.description}{' '}
                <span style={{ color: '#a8a29e' }}>
                  (반경 {activeWeapon.explosionRadius} · 딜레이 {activeWeapon.delayCost})
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
