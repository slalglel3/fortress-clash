import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { BookOpen, Bot, Globe, Shield, Swords, Volume2, VolumeX } from 'lucide-react';
import { loadAllGameAssets, type LoadedAssets } from './assets/assetLoader';
import { sound } from './audio/soundSynth';
import { BattleScreen } from './components/BattleScreen';
import { OnlineLobbyScreen } from './components/OnlineLobbyScreen';
import { SkirmishModal } from './components/SkirmishModal';
import { TankGuideModal } from './components/TankGuideModal';
import { computeAiTurnPlan } from './engine/ai';
import { FortressMatch } from './engine/gameEngine';
import type { RoomState, RoomSummary } from './engine/protocol';
import { TANK_LIST } from './engine/tanks';
import type {
  CombatantConfig,
  ItemId,
  MapId,
  MatchStateSnapshot,
  TeamMode,
  TurnResolution,
  WeaponSlot,
} from './engine/types';
import { FortressWsClient } from './net/fortressClient';

type ScreenView = 'home' | 'online_lobby' | 'local_battle' | 'online_battle';

export function App() {
  const [screen, setScreen] = useState<ScreenView>('home');
  const [showSkirmish, setShowSkirmish] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [soundOn, setSoundOn] = useState(() => sound.isEnabled());
  const [assets, setAssets] = useState<LoadedAssets | null>(null);

  // Local Match State
  const localMatchRef = useRef<FortressMatch | null>(null);
  const localConfigRef = useRef<{ mapId: MapId; teamMode: TeamMode; combatants: CombatantConfig[] } | null>(null);
  const [localSnapshot, setLocalSnapshot] = useState<MatchStateSnapshot | null>(null);
  const [localPendingRes, setLocalPendingRes] = useState<TurnResolution | null>(null);

  // Online WebSocket Client State
  const wsClient = useMemo(() => new FortressWsClient(), []);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [onlineRoom, setOnlineRoom] = useState<RoomState | null>(null);
  const [onlinePendingRes, setOnlinePendingRes] = useState<TurnResolution | null>(null);
  const [chatLog, setChatLog] = useState<Array<{ sender: string; color: string; text: string; ts: number }>>([]);

  // Preload extracted tank, prop & background assets
  useEffect(() => {
    loadAllGameAssets().then(setAssets).catch(() => {});
  }, []);

  // Android Hardware Back Button Handling (per apk-development standard)
  useEffect(() => {
    let handler: { remove: () => Promise<void> } | null = null;
    try {
      CapApp.addListener('backButton', () => {
        if (showGuide) {
          setShowGuide(false);
          return;
        }
        if (showSkirmish) {
          setShowSkirmish(false);
          return;
        }
        if (screen === 'local_battle') {
          localMatchRef.current = null;
          setLocalSnapshot(null);
          setLocalPendingRes(null);
          setScreen('home');
          return;
        }
        if (screen === 'online_battle' || screen === 'online_lobby') {
          if (onlineRoom) {
            wsClient.send({ type: 'leave_room' });
            setOnlineRoom(null);
            setOnlinePendingRes(null);
            setScreen('online_lobby');
          } else {
            wsClient.disconnect();
            setScreen('home');
          }
          return;
        }
      })
        .then((h) => {
          handler = h;
        })
        .catch(() => {});
    } catch {
      // Browser environment without Capacitor bridge
    }
    return () => {
      if (handler && typeof handler.remove === 'function') {
        handler.remove().catch(() => {});
      }
    };
  }, [screen, showGuide, showSkirmish, onlineRoom, wsClient]);

  // Subscribe to WebSocket Server Events
  useEffect(() => {
    return wsClient.onMessage((msg) => {
      if (msg.type === 'room_list') {
        setRooms(msg.rooms);
      } else if (msg.type === 'room_joined') {
        setOnlineRoom(msg.state);
        setChatLog([]);
        if (msg.state.phase === 'battle' && msg.state.match) {
          setScreen('online_battle');
        }
      } else if (msg.type === 'room_left') {
        setOnlineRoom(null);
        setOnlinePendingRes(null);
        if (screen === 'online_battle') setScreen('online_lobby');
      } else if (msg.type === 'room_state') {
        setOnlineRoom(msg.state);
        if (msg.state.phase === 'battle' && msg.state.match) {
          setScreen('online_battle');
        } else if (msg.state.phase === 'lobby' && screen === 'online_battle') {
          setOnlinePendingRes(null);
          setScreen('online_lobby');
        }
      } else if (msg.type === 'tank_moved') {
        setOnlineRoom((prev) => {
          if (!prev?.match) return prev;
          return {
            ...prev,
            match: {
              ...prev.match,
              winnerTeam: msg.winnerTeam,
              winnerLabel: msg.winnerLabel,
              combatants: prev.match.combatants.map((c) =>
                c.slotIndex === msg.slotIndex
                  ? {
                      ...c,
                      x: msg.x,
                      y: msg.y,
                      facing: msg.facing,
                      fuel: msg.fuel,
                      slopeDeg: msg.slopeDeg,
                      alive: msg.alive,
                      deathReason: msg.deathReason,
                    }
                  : c,
              ),
            },
          };
        });
      } else if (msg.type === 'aim_updated') {
        setOnlineRoom((prev) => {
          if (!prev?.match) return prev;
          return {
            ...prev,
            match: {
              ...prev.match,
              combatants: prev.match.combatants.map((c) =>
                c.slotIndex === msg.slotIndex
                  ? { ...c, facing: msg.facing, aimAngleDeg: msg.aimAngleDeg, selectedWeapon: msg.weaponSlot }
                  : c,
              ),
            },
          };
        });
      } else if (msg.type === 'turn_resolved') {
        setOnlineRoom(msg.state);
        setOnlinePendingRes(msg.resolution);
      } else if (msg.type === 'turn_timer') {
        setOnlineRoom((prev) => {
          if (!prev?.match) return prev;
          return {
            ...prev,
            match: {
              ...prev.match,
              turnTimeLeftSec: msg.timeLeftSec,
            },
          };
        });
      } else if (msg.type === 'chat_msg') {
        setChatLog((prev) => [...prev.slice(-30), { sender: msg.sender, color: msg.color, text: msg.text, ts: msg.ts }]);
      } else if (msg.type === 'error') {
        alert(msg.message);
      }
    });
  }, [wsClient, screen]);

  // Local AI & Turn Timer Loop
  useEffect(() => {
    if (screen !== 'local_battle' || !localMatchRef.current || !localSnapshot) return;
    if (localSnapshot.phase !== 'aiming' || localPendingRes !== null) return;

    const match = localMatchRef.current;
    const active = match.getActiveCombatant();
    if (!active) return;

    if (active.kind === 'ai') {
      const timer = window.setTimeout(() => {
        const m = localMatchRef.current;
        if (!m || m.phase !== 'aiming') return;
        const aiTank = m.getActiveCombatant();
        if (!aiTank || aiTank.kind !== 'ai') return;

        const plan = computeAiTurnPlan(m, aiTank.slotIndex);
        if (plan.useItem) {
          m.useItem(aiTank.slotIndex, plan.useItem);
        }
        if (plan.moveDir !== 0 && plan.moveSteps > 0) {
          for (let i = 0; i < plan.moveSteps; i++) {
            m.moveActiveTank(aiTank.slotIndex, plan.moveDir, 0.05);
          }
        }
        if (m.checkWinner()) {
          setLocalSnapshot(m.getSnapshot());
          return;
        }
        const res = m.fireActiveTank(aiTank.slotIndex, {
          power: plan.power,
          angleDeg: plan.angleDeg,
          facing: plan.facing,
          weaponSlot: plan.weaponSlot,
        });
        if (res) {
          setLocalSnapshot(m.getSnapshot());
          setLocalPendingRes(res);
        }
      }, 750);
      return () => window.clearTimeout(timer);
    }

    // Human local turn timer countdown
    const interval = window.setInterval(() => {
      const m = localMatchRef.current;
      if (!m || m.phase !== 'aiming') return;
      m.turnTimeLeftSec = Math.max(0, m.turnTimeLeftSec - 1);
      if (m.turnTimeLeftSec <= 0) {
        const cur = m.getActiveCombatant();
        if (cur) {
          const res = m.passTurn(cur.slotIndex);
          if (res) {
            setLocalSnapshot(m.getSnapshot());
            setLocalPendingRes(res);
            return;
          }
        }
      }
      setLocalSnapshot(m.getSnapshot());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [screen, localSnapshot?.turnNumber, localSnapshot?.activeSlotIndex, localSnapshot?.phase, localPendingRes]);

  const startLocalMatch = useCallback(
    (opts: { mapId: MapId; teamMode: TeamMode; combatants: CombatantConfig[] }) => {
      localConfigRef.current = opts;
      const seed = Math.floor(Math.random() * 0x7fffffff) + 1;
      const match = new FortressMatch({
        seed,
        mapId: opts.mapId,
        teamMode: opts.teamMode,
        combatants: opts.combatants,
      });
      localMatchRef.current = match;
      setLocalPendingRes(null);
      setLocalSnapshot(match.getSnapshot());
      setShowSkirmish(false);
      setScreen('local_battle');
    },
    [],
  );

  // Local Battle Handlers
  const handleLocalMove = useCallback((dir: -1 | 1, dtSec: number) => {
    const m = localMatchRef.current;
    if (!m) return;
    const active = m.getActiveCombatant();
    if (!active) return;
    if (m.moveActiveTank(active.slotIndex, dir, dtSec)) {
      setLocalSnapshot(m.getSnapshot());
    }
  }, []);

  const handleLocalAim = useCallback(
    (updates: { facing?: 1 | -1; aimAngleDeg?: number; weaponSlot?: WeaponSlot }) => {
      const m = localMatchRef.current;
      if (!m) return;
      const active = m.getActiveCombatant();
      if (!active) return;
      if (m.setAim(active.slotIndex, updates)) {
        setLocalSnapshot(m.getSnapshot());
      }
    },
    [],
  );

  const handleLocalItem = useCallback((itemId: ItemId) => {
    const m = localMatchRef.current;
    if (!m) return;
    const active = m.getActiveCombatant();
    if (!active) return;
    if (m.useItem(active.slotIndex, itemId).ok) {
      setLocalSnapshot(m.getSnapshot());
    }
  }, []);

  const handleLocalFire = useCallback(
    (params: { power: number; angleDeg: number; facing: 1 | -1; weaponSlot: WeaponSlot }) => {
      const m = localMatchRef.current;
      if (!m) return;
      const active = m.getActiveCombatant();
      if (!active) return;
      const res = m.fireActiveTank(active.slotIndex, params);
      if (res) {
        setLocalSnapshot(m.getSnapshot());
        setLocalPendingRes(res);
      }
    },
    [],
  );

  const handleLocalPass = useCallback(() => {
    const m = localMatchRef.current;
    if (!m) return;
    const active = m.getActiveCombatant();
    if (!active) return;
    const res = m.passTurn(active.slotIndex);
    if (res) {
      setLocalSnapshot(m.getSnapshot());
      setLocalPendingRes(res);
    }
  }, []);

  if (screen === 'local_battle' && localSnapshot) {
    return (
      <BattleScreen
        mode="local"
        snapshot={localSnapshot}
        mySlotIndex={null}
        pendingResolution={localPendingRes}
        assets={assets}
        onMove={handleLocalMove}
        onAimChange={handleLocalAim}
        onUseItem={handleLocalItem}
        onFire={handleLocalFire}
        onPassTurn={handleLocalPass}
        onAnimationComplete={() => setLocalPendingRes(null)}
        onRematch={() => {
          if (localConfigRef.current) startLocalMatch(localConfigRef.current);
        }}
        onExit={() => {
          localMatchRef.current = null;
          setLocalSnapshot(null);
          setLocalPendingRes(null);
          setScreen('home');
        }}
      />
    );
  }

  if (screen === 'online_battle' && onlineRoom?.match) {
    return (
      <BattleScreen
        mode="online"
        snapshot={onlineRoom.match}
        mySlotIndex={wsClient.mySlotIndex}
        pendingResolution={onlinePendingRes}
        assets={assets}
        isHost={onlineRoom.hostPlayerId === wsClient.playerId}
        onMove={(dir, dtSec) => wsClient.send({ type: 'battle_move', dir, dtSec })}
        onAimChange={(updates) => wsClient.send({ type: 'battle_aim', ...updates })}
        onUseItem={(itemId) => wsClient.send({ type: 'battle_item', itemId })}
        onFire={(params) => wsClient.send({ type: 'battle_fire', ...params })}
        onPassTurn={() => wsClient.send({ type: 'battle_pass' })}
        onAnimationComplete={() => setOnlinePendingRes(null)}
        onRematch={() => wsClient.send({ type: 'return_to_lobby' })}
        onExit={() => {
          wsClient.send({ type: 'leave_room' });
          setOnlineRoom(null);
          setOnlinePendingRes(null);
          setScreen('online_lobby');
        }}
      />
    );
  }

  if (screen === 'online_lobby') {
    return (
      <OnlineLobbyScreen
        client={wsClient}
        room={onlineRoom}
        rooms={rooms}
        chatLog={chatLog}
        onBack={() => {
          wsClient.disconnect();
          setScreen('home');
        }}
      />
    );
  }

  return (
    <div
      className="safe-container"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'radial-gradient(circle at 50% 20%, #1d4ed8 0%, #0f172a 55%, #020617 100%)',
        position: 'relative',
        overflowY: 'auto',
        overflowX: 'hidden',
        gap: '12px',
      }}
    >
      {/* Top Right Audio Button */}
      <button
        onClick={() => setSoundOn(sound.toggle())}
        aria-label="효과음"
        style={{
          position: 'absolute',
          top: 'max(env(safe-area-inset-top, 0px), 14px)',
          right: 'max(env(safe-area-inset-right, 0px), 14px)',
          width: '42px',
          height: '42px',
          minWidth: '42px',
          minHeight: '42px',
          borderRadius: '12px',
          background: 'rgba(15, 23, 42, 0.75)',
          border: '1px solid rgba(148, 163, 184, 0.3)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {soundOn ? <Volume2 size={20} /> : <VolumeX size={20} color="#94a3b8" />}
      </button>

      {/* Hero Header */}
      <div style={{ textAlign: 'center', maxWidth: '640px', width: '100%' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 12px',
            borderRadius: '999px',
            background: 'rgba(56, 189, 248, 0.16)',
            border: '1px solid rgba(56, 189, 248, 0.4)',
            fontSize: '11px',
            fontWeight: 800,
            color: '#7dd3fc',
            marginBottom: '8px',
          }}
        >
          <Shield size={13} />
          <span>최대 8인 · 실시간 지형 파괴 포격 대전</span>
        </div>

        <h1
          style={{
            fontSize: 'clamp(28px, 6vw, 44px)',
            fontWeight: 950,
            letterSpacing: '-0.5px',
            background: 'linear-gradient(180deg, #ffffff 10%, #fde047 95%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            textShadow: '0 4px 20px rgba(0,0,0,0.45)',
          }}
        >
          포트리스 클래시
        </h1>
        <p style={{ fontSize: '13px', color: '#cbd5e1', marginTop: '4px' }}>
          FORTRESS CLASH · 사람 vs 사람 vs AI 통합 8인 아틸러리 배틀
        </p>
      </div>

      {/* 12 Tanks Showcase Strip (Quarter-View Selection Art) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(88px, 1fr))',
          gap: '8px',
          maxWidth: '620px',
          width: '100%',
          background: 'rgba(15, 23, 42, 0.58)',
          border: '1px solid rgba(148, 163, 184, 0.22)',
          borderRadius: '16px',
          padding: '10px 12px',
        }}
      >
        {TANK_LIST.map((t) => (
          <div
            key={t.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '2px',
            }}
          >
            <div
              style={{
                width: '64px',
                height: '44px',
                minWidth: '64px',
                minHeight: '44px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <img
                src={`/assets/tanks/${t.id}_quarter.png`}
                alt={t.name}
                style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
              />
            </div>
            <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#e2e8f0', whiteSpace: 'nowrap' }}>{t.name}</span>
          </div>
        ))}
      </div>

      {/* Main Action Buttons */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
          gap: '8px',
          width: '100%',
          maxWidth: '680px',
        }}
      >
        <button
          onClick={() => {
            sound.playClick();
            startLocalMatch({
              mapId: 'sky_citadel',
              teamMode: 'teams2',
              combatants: [
                { slotIndex: 0, id: 'p0', name: '나 (타이탄)', kind: 'human', aiDifficulty: 'normal', tankId: 'titan', team: 0, color: '#38bdf8' },
                { slotIndex: 1, id: 'p1', name: 'AI 베놈', kind: 'ai', aiDifficulty: 'normal', tankId: 'venom', team: 1, color: '#fb7185' },
                { slotIndex: 2, id: 'p2', name: 'AI 볼트', kind: 'ai', aiDifficulty: 'normal', tankId: 'bolt', team: 0, color: '#38bdf8' },
                { slotIndex: 3, id: 'p3', name: 'AI 피닉스IX', kind: 'ai', aiDifficulty: 'normal', tankId: 'phoenix', team: 1, color: '#fb7185' },
              ],
            });
          }}
          style={{
            height: '52px',
            borderRadius: '14px',
            background: 'linear-gradient(180deg, #f97316, #ea580c)',
            border: '1.5px solid #fed7aa',
            fontSize: '16px',
            fontWeight: 900,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            boxShadow: '0 6px 20px rgba(234, 88, 12, 0.4)',
          }}
        >
          <Swords size={20} />
          <span>빠른 AI 대결 (2:2 즉시 시작)</span>
        </button>

        <button
          onClick={() => {
            sound.playClick();
            setShowSkirmish(true);
          }}
          style={{
            height: '48px',
            borderRadius: '14px',
            background: 'linear-gradient(180deg, #0284c7, #0369a1)',
            border: '1px solid #7dd3fc',
            fontSize: '15px',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <Bot size={19} />
          <span>커스텀 8인 AI / 로컬 대전</span>
        </button>

        <button
          onClick={() => {
            sound.playClick();
            setScreen('online_lobby');
          }}
          style={{
            height: '48px',
            borderRadius: '14px',
            background: 'linear-gradient(180deg, #16a34a, #15803d)',
            border: '1px solid #86efac',
            fontSize: '15px',
            fontWeight: 900,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <Globe size={19} />
          <span>PC 서버 온라인 대전 (사람 vs AI)</span>
        </button>

        <button
          onClick={() => {
            sound.playClick();
            setShowGuide(true);
          }}
          style={{
            height: '44px',
            borderRadius: '12px',
            background: 'rgba(30, 41, 59, 0.85)',
            border: '1px solid #475569',
            fontSize: '14px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <BookOpen size={17} />
          <span>탱크 도감 &amp; 조작법</span>
        </button>
      </div>

      {showSkirmish && (
        <SkirmishModal
          onClose={() => setShowSkirmish(false)}
          onStart={startLocalMatch}
        />
      )}

      {showGuide && <TankGuideModal onClose={() => setShowGuide(false)} />}
    </div>
  );
}
