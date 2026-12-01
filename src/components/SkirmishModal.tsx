import { useState } from 'react';
import { Bot, Play, Plus, Trash2, User, X } from 'lucide-react';
import { sound } from '../audio/soundSynth';
import { MAP_LIST, SLOT_COLORS, TANK_LIST, TEAM_COLORS, TEAM_NAMES } from '../engine/tanks';
import type { AiDifficulty, CombatantConfig, MapId, TeamMode } from '../engine/types';

export interface SkirmishModalProps {
  onClose: () => void;
  onStart: (options: { mapId: MapId; teamMode: TeamMode; combatants: CombatantConfig[] }) => void;
}

const DEFAULT_SLOTS: CombatantConfig[] = [
  {
    slotIndex: 0,
    id: 'local_0',
    name: '나 (1P)',
    kind: 'human',
    aiDifficulty: 'normal',
    tankId: 'titan',
    team: 0,
    color: TEAM_COLORS[0],
  },
  {
    slotIndex: 1,
    id: 'local_1',
    name: 'AI 베놈',
    kind: 'ai',
    aiDifficulty: 'normal',
    tankId: 'venom',
    team: 1,
    color: TEAM_COLORS[1],
  },
  {
    slotIndex: 2,
    id: 'local_2',
    name: 'AI 스펙터',
    kind: 'ai',
    aiDifficulty: 'normal',
    tankId: 'spectre',
    team: 0,
    color: TEAM_COLORS[0],
  },
  {
    slotIndex: 3,
    id: 'local_3',
    name: 'AI 가우스',
    kind: 'ai',
    aiDifficulty: 'normal',
    tankId: 'gauss',
    team: 1,
    color: TEAM_COLORS[1],
  },
];

export function SkirmishModal({ onClose, onStart }: SkirmishModalProps) {
  const [mapId, setMapId] = useState<MapId>('sky_citadel');
  const [teamMode, setTeamMode] = useState<TeamMode>('teams2');
  const [slots, setSlots] = useState<CombatantConfig[]>(DEFAULT_SLOTS);

  const teamLimit = teamMode === 'teams2' ? 2 : teamMode === 'teams3' ? 3 : teamMode === 'teams4' ? 4 : 8;

  const addSlot = () => {
    if (slots.length >= 8) return;
    sound.playClick();
    const idx = slots.length;
    const names = ['알파', '브라보', '찰리', '델타', '에코', '폭스', '골프', '호텔'];
    setSlots((prev) => [
      ...prev,
      {
        slotIndex: idx,
        id: `local_${idx}`,
        name: `AI ${names[idx]}`,
        kind: 'ai',
        aiDifficulty: 'normal',
        tankId: TANK_LIST[idx % TANK_LIST.length].id,
        team: idx % teamLimit,
        color: SLOT_COLORS[idx % SLOT_COLORS.length],
      },
    ]);
  };

  const removeSlot = (idx: number) => {
    if (slots.length <= 2) return;
    sound.playClick();
    setSlots((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, slotIndex: i })));
  };

  const updateSlot = (idx: number, patch: Partial<CombatantConfig>) => {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const cycleTank = (idx: number) => {
    sound.playClick();
    const cur = slots[idx].tankId;
    const curIdx = TANK_LIST.findIndex((t) => t.id === cur);
    const next = TANK_LIST[(curIdx + 1) % TANK_LIST.length].id;
    updateSlot(idx, { tankId: next });
  };

  const cycleDiff = (idx: number) => {
    sound.playClick();
    const order: AiDifficulty[] = ['easy', 'normal', 'hard'];
    const next = order[(order.indexOf(slots[idx].aiDifficulty) + 1) % order.length];
    updateSlot(idx, { aiDifficulty: next });
  };

  const handleStart = () => {
    if (teamMode !== 'ffa') {
      const teams = new Set(slots.map((s) => s.team % teamLimit));
      if (teams.size < 2) {
        alert('팀전에서는 최소 2개 팀 이상으로 나누어 배치해 주세요.');
        return;
      }
    }
    sound.playClick();
    onStart({
      mapId,
      teamMode,
      combatants: slots.map((s, idx) => ({
        ...s,
        slotIndex: idx,
        color: teamMode === 'ffa' ? SLOT_COLORS[idx % SLOT_COLORS.length] : TEAM_COLORS[(s.team % teamLimit) % TEAM_COLORS.length],
      })),
    });
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.85)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px',
        zIndex: 55,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          background: '#0f172a',
          border: '1px solid #334155',
          borderRadius: '18px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ fontSize: '18px', fontWeight: 900 }}>AI 대결 / 로컬 전장 (최대 8인)</h2>
            <p style={{ fontSize: '12px', color: '#94a3b8' }}>오프라인으로 AI 또는 친구(번갈아 플레이)와 대결합니다.</p>
          </div>
          <button
            onClick={onClose}
            aria-label="닫기"
            style={{
              width: '36px',
              height: '36px',
              minWidth: '36px',
              minHeight: '36px',
              borderRadius: '10px',
              background: '#1e293b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Map Selection */}
          <div>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#94a3b8', marginBottom: '6px' }}>전장 선택</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              {MAP_LIST.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    sound.playClick();
                    setMapId(m.id);
                  }}
                  style={{
                    borderRadius: '12px',
                    overflow: 'hidden',
                    border: `2px solid ${mapId === m.id ? '#38bdf8' : '#334155'}`,
                    background: '#1e293b',
                    textAlign: 'left',
                  }}
                >
                  <img
                    src={m.bgAsset}
                    alt={m.name}
                    style={{ width: '100%', height: '56px', objectFit: 'cover', display: 'block' }}
                  />
                  <div style={{ padding: '6px 8px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: '#f8fafc' }}>{m.name}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Team Mode + Slot Count */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'ffa', label: '개인전 (FFA)' },
                  { id: 'teams2', label: '2팀전' },
                  { id: 'teams3', label: '3팀전' },
                  { id: 'teams4', label: '4팀전' },
                ] as const
              ).map((tm) => (
                <button
                  key={tm.id}
                  onClick={() => {
                    sound.playClick();
                    setTeamMode(tm.id);
                  }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '999px',
                    fontSize: '12px',
                    fontWeight: 800,
                    background: teamMode === tm.id ? '#0284c7' : '#1e293b',
                    border: `1px solid ${teamMode === tm.id ? '#7dd3fc' : '#334155'}`,
                  }}
                >
                  {tm.label}
                </button>
              ))}
            </div>

            <button
              disabled={slots.length >= 8}
              onClick={addSlot}
              style={{
                padding: '6px 12px',
                borderRadius: '10px',
                fontSize: '12px',
                fontWeight: 800,
                background: slots.length >= 8 ? '#1e293b' : '#16a34a',
                opacity: slots.length >= 8 ? 0.45 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <Plus size={15} />
              <span>참가자 추가 ({slots.length}/8)</span>
            </button>
          </div>

          {/* 2..8 Combatants List */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '8px' }}>
            {slots.map((s, idx) => {
              const tankDef = TANK_LIST.find((t) => t.id === s.tankId) ?? TANK_LIST[0];
              const badgeColor =
                teamMode === 'ffa'
                  ? SLOT_COLORS[idx % SLOT_COLORS.length]
                  : TEAM_COLORS[(s.team % teamLimit) % TEAM_COLORS.length];

              return (
                <div
                  key={idx}
                  style={{
                    background: 'rgba(30, 41, 59, 0.85)',
                    border: `1.5px solid ${badgeColor}`,
                    borderRadius: '12px',
                    padding: '8px 10px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <button
                    onClick={() => cycleTank(idx)}
                    title="탱크 변경"
                    style={{
                      width: '54px',
                      height: '44px',
                      minWidth: '54px',
                      minHeight: '44px',
                      background: '#0f172a',
                      borderRadius: '8px',
                      padding: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <img
                      src={`/assets/tanks/${s.tankId}_quarter.png`}
                      alt={tankDef.name}
                      style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                    />
                  </button>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 800, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.name}
                      </span>
                      <span style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 700 }}>({tankDef.name})</span>
                    </div>

                    <div style={{ display: 'flex', gap: '5px', marginTop: '4px', flexWrap: 'wrap' }}>
                      <button
                        onClick={() => {
                          sound.playClick();
                          const nextKind = s.kind === 'human' ? 'ai' : 'human';
                          updateSlot(idx, {
                            kind: nextKind,
                            name: nextKind === 'human' ? `플레이어 ${idx + 1}` : `AI ${idx + 1}`,
                          });
                        }}
                        style={{
                          padding: '2px 7px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 700,
                          background: s.kind === 'human' ? '#0284c7' : '#475569',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '3px',
                        }}
                      >
                        {s.kind === 'human' ? <User size={11} /> : <Bot size={11} />}
                        <span>{s.kind === 'human' ? '사람' : 'AI'}</span>
                      </button>

                      {s.kind === 'ai' && (
                        <button
                          onClick={() => cycleDiff(idx)}
                          style={{
                            padding: '2px 7px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 700,
                            background: s.aiDifficulty === 'hard' ? '#dc2626' : s.aiDifficulty === 'normal' ? '#d97706' : '#16a34a',
                          }}
                        >
                          {s.aiDifficulty === 'easy' ? '쉬움' : s.aiDifficulty === 'normal' ? '보통' : '어려움'}
                        </button>
                      )}

                      {teamMode !== 'ffa' && (
                        <button
                          onClick={() => {
                            sound.playClick();
                            updateSlot(idx, { team: (s.team + 1) % teamLimit });
                          }}
                          style={{
                            padding: '2px 7px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 800,
                            background: badgeColor,
                            color: '#0f172a',
                          }}
                        >
                          {TEAM_NAMES[(s.team % teamLimit) % TEAM_NAMES.length]}
                        </button>
                      )}
                    </div>
                  </div>

                  {slots.length > 2 && (
                    <button
                      onClick={() => removeSlot(idx)}
                      aria-label="슬롯 삭제"
                      style={{
                        width: '30px',
                        height: '30px',
                        minWidth: '30px',
                        minHeight: '30px',
                        borderRadius: '8px',
                        background: 'rgba(220, 38, 38, 0.25)',
                        color: '#fca5a5',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <button
          onClick={handleStart}
          style={{
            height: '46px',
            borderRadius: '12px',
            background: 'linear-gradient(180deg, #22c55e, #15803d)',
            fontSize: '16px',
            fontWeight: 900,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <Play size={18} />
          <span>{slots.length}인 전투 시작!</span>
        </button>
      </div>
    </div>
  );
}
