import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { BookOpen, Bot, Globe, Shield, Swords, Volume2, VolumeX } from 'lucide-react';
import { loadAllGameAssets, type LoadedAssets } from './assets/assetLoader';
import { sound } from './audio/soundSynth';
import { BattleScreen } from './components/BattleScreen';
import { OnlineLobbyScreen } from './components/OnlineLobbyScreen';
import { SkirmishModal } from './components/SkirmishModal';
import { TankGuideModal } from './components/TankGuideModal';
import { TankSelectModal } from './components/TankSelectModal';
import { computeAiTurnPlan } from './engine/ai';
import { FortressMatch } from './engine/gameEngine';
import type { RoomState, RoomSummary } from './engine/protocol';
import { TANK_LIST, TANKS } from './engine/tanks';
import type {
  CombatantConfig,
  ItemId,
  MapId,
  MatchStateSnapshot,
  MatchStepEvent,
  TankId,
  TeamMode,
  TurnResolution,
  WeaponSlot,
} from './engine/types';
import { FortressWsClient } from './net/fortressClient';

type ScreenView = 'home' | 'online_lobby' | 'local_battle' | 'online_battle';
const SAVED_TANK_STORAGE_KEY = 'fortress_clash_selected_tank';

function getInitialSelectedTank(): TankId {
  try {
    const saved = localStorage.getItem(SAVED_TANK_STORAGE_KEY) as TankId | null;
    if (saved && saved in TANKS) return saved;
  } catch {
    // Ignore storage access failures
  }
  return 'titan';
}

export function App() {
  const [screen, setScreen] = useState<ScreenView>('home');
  const [showSkirmish, setShowSkirmish] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [homeTankPickerOpen, setHomeTankPickerOpen] = useState(false);
  const [selectedTankId, setSelectedTankId] = useState<TankId>(getInitialSelectedTank);
  const [soundOn, setSoundOn] = useState(() => sound.isEnabled());
  const [assets, setAssets] = useState<LoadedAssets | null>(null);

  const updateSelectedTankId = useCallback((tankId: TankId) => {
    setSelectedTankId(tankId);
    try {
      localStorage.setItem(SAVED_TANK_STORAGE_KEY, tankId);
    } catch {
      // Ignore storage access failures
    }
  }, []);

  // Local Match State
  const localMatchRef = useRef<FortressMatch | null>(null);
  const localEventsRef = useRef<MatchStepEvent[]>([]);
  const localConfigRef = useRef<{ mapId: MapId; teamMode: TeamMode; combatants: CombatantConfig[] } | null>(null);
  const [localSnapshot, setLocalSnapshot] = useState<MatchStateSnapshot | null>(null);

  // Online WebSocket Client State & Live Mirror Match
  const wsClient = useMemo(() => new FortressWsClient(), []);
  const onlineMirrorRef = useRef<FortressMatch | null>(null);
  const onlineEventsRef = useRef<MatchStepEvent[]>([]);
  const onlinePendingResolvedRef = useRef<{ resolution: TurnResolution; state: RoomState } | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [onlineRoom, setOnlineRoom] = useState<RoomState | null>(null);
  const [onlineSnapshot, setOnlineSnapshot] = useState<MatchStateSnapshot | null>(null);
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
        if (homeTankPickerOpen) {
          setHomeTankPickerOpen(false);
          return;
        }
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
          localEventsRef.current = [];
          setLocalSnapshot(null);
          setScreen('home');
          return;
        }
        if (screen === 'online_battle' || screen === 'online_lobby') {
          if (onlineRoom) {
            wsClient.send({ type: 'leave_room' });
            onlineMirrorRef.current = null;
            onlineEventsRef.current = [];
            onlinePendingResolvedRef.current = null;
            setOnlineRoom(null);
            setOnlineSnapshot(null);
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
  }, [screen, homeTankPickerOpen, showGuide, showSkirmish, onlineRoom, wsClient]);

  // Subscribe to WebSocket Server Events
  useEffect(() => {
    const syncOnlineFromState = (roomState: RoomState) => {
      setOnlineRoom(roomState);
      if (roomState.phase === 'battle' && roomState.match) {
        onlineMirrorRef.current = FortressMatch.fromSnapshot(roomState.match);
        setOnlineSnapshot(roomState.match);
      } else {
        onlineMirrorRef.current = null;
        setOnlineSnapshot(null);
      }
    };

    return wsClient.onMessage((msg) => {
      if (msg.type === 'room_list') {
        setRooms(msg.rooms);
      } else if (msg.type === 'room_joined') {
        setChatLog([]);
        syncOnlineFromState(msg.state);
        if (msg.state.phase === 'battle' && msg.state.match) {
          setScreen('online_battle');
        }
      } else if (msg.type === 'room_left') {
        onlineMirrorRef.current = null;
        onlineEventsRef.current = [];
        onlinePendingResolvedRef.current = null;
        setOnlineRoom(null);
        setOnlineSnapshot(null);
        if (screen === 'online_battle') setScreen('online_lobby');
      } else if (msg.type === 'room_state') {
        setOnlineRoom(msg.state);
        if (msg.state.phase === 'battle' && msg.state.match) {
          if (!onlineMirrorRef.current || onlineMirrorRef.current.phase !== 'resolving') {
            onlineMirrorRef.current = FortressMatch.fromSnapshot(msg.state.match);
            setOnlineSnapshot(msg.state.match);
          }
          setScreen('online_battle');
        } else if (msg.state.phase === 'lobby' && screen === 'online_battle') {
          onlineMirrorRef.current = null;
          onlinePendingResolvedRef.current = null;
          setOnlineSnapshot(null);
          setScreen('online_lobby');
        }
      } else if (msg.type === 'tank_moved') {
        if (onlineMirrorRef.current) {
          const t = onlineMirrorRef.current.combatants.find((c) => c.slotIndex === msg.slotIndex);
          if (t) {
            t.x = msg.x;
            t.y = msg.y;
            t.facing = msg.facing;
            t.fuel = msg.fuel;
            t.slopeDeg = msg.slopeDeg;
            t.alive = msg.alive;
            t.deathReason = msg.deathReason;
          }
          onlineMirrorRef.current.winnerTeam = msg.winnerTeam;
          onlineMirrorRef.current.winnerLabel = msg.winnerLabel;
        }
        setOnlineSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            winnerTeam: msg.winnerTeam,
            winnerLabel: msg.winnerLabel,
            combatants: prev.combatants.map((c) =>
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
          };
        });
      } else if (msg.type === 'aim_updated') {
        onlineMirrorRef.current?.setAim(msg.slotIndex, {
          facing: msg.facing,
          aimAngleDeg: msg.aimAngleDeg,
          weaponSlot: msg.weaponSlot,
        });
        setOnlineSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            combatants: prev.combatants.map((c) =>
              c.slotIndex === msg.slotIndex
                ? { ...c, facing: msg.facing, aimAngleDeg: msg.aimAngleDeg, selectedWeapon: msg.weaponSlot }
                : c,
            ),
          };
        });
      } else if (msg.type === 'turn_launched') {
        if (onlineMirrorRef.current) {
          onlinePendingResolvedRef.current = null;
          const evs = onlineMirrorRef.current.beginFromLaunch(msg);
          onlineEventsRef.current.push(...evs);
          setOnlineSnapshot(onlineMirrorRef.current.getSnapshot());
        }
      } else if (msg.type === 'turn_resolved') {
        const mirror = onlineMirrorRef.current;
        if (mirror && mirror.phase === 'resolving') {
          onlinePendingResolvedRef.current = { resolution: msg.resolution, state: msg.state };
        } else {
          onlinePendingResolvedRef.current = null;
          syncOnlineFromState(msg.state);
        }
      } else if (msg.type === 'turn_timer') {
        if (onlineMirrorRef.current) {
          onlineMirrorRef.current.turnTimeLeftSec = msg.timeLeftSec;
        }
        setOnlineSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            turnTimeLeftSec: msg.timeLeftSec,
          };
        });
      } else if (msg.type === 'chat_msg') {
        setChatLog((prev) => [...prev.slice(-30), { sender: msg.sender, color: msg.color, text: msg.text, ts: msg.ts }]);
      } else if (msg.type === 'error') {
        alert(msg.message);
      }
    });
  }, [wsClient, screen]);

  // Real-time 60fps OO Simulation Loop during 'resolving' phase (Local & Online mirror)
  const activeResolvingPhase =
    screen === 'local_battle'
      ? localSnapshot?.phase === 'resolving'
      : screen === 'online_battle'
        ? onlineSnapshot?.phase === 'resolving'
        : false;

  useEffect(() => {
    if (!activeResolvingPhase) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tickSim = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const isLocal = screen === 'local_battle';
      const match = isLocal ? localMatchRef.current : onlineMirrorRef.current;
      const evQueue = isLocal ? localEventsRef.current : onlineEventsRef.current;
      if (!match) return;

      const stepRes = match.stepSimulation(dt);
      if (stepRes.events.length > 0) {
        evQueue.push(...stepRes.events);
      }

      if (isLocal) {
        if (stepRes.stateChanged) {
          setLocalSnapshot(match.getSnapshot());
        }
        if (match.phase === 'resolving') {
          rafId = requestAnimationFrame(tickSim);
        }
      } else {
        if (stepRes.turnFinished) {
          const pending = onlinePendingResolvedRef.current;
          if (pending?.state.match) {
            onlinePendingResolvedRef.current = null;
            // Preserve local pre-aim overrides if user adjusted aim/weapon during flight
            const mySlot = wsClient.mySlotIndex;
            const localMe = mySlot !== null ? match.combatants.find((c) => c.slotIndex === mySlot) : null;
            const nextMatch = FortressMatch.fromSnapshot(pending.state.match);
            if (localMe && localMe.alive) {
              nextMatch.setAim(localMe.slotIndex, {
                facing: localMe.facing,
                aimAngleDeg: localMe.aimAngleDeg,
                weaponSlot: localMe.selectedWeapon,
              });
            }
            onlineMirrorRef.current = nextMatch;
            setOnlineRoom(pending.state);
            setOnlineSnapshot(nextMatch.getSnapshot());
          } else {
            // Keep mirror snapshot synced until authoritative turn_resolved arrives from server
            setOnlineSnapshot(match.getSnapshot());
          }
          return;
        }
        if (stepRes.stateChanged) {
          setOnlineSnapshot(match.getSnapshot());
        }
        if (match.phase === 'resolving') {
          rafId = requestAnimationFrame(tickSim);
        }
      }
    };

    rafId = requestAnimationFrame(tickSim);
    return () => cancelAnimationFrame(rafId);
  }, [activeResolvingPhase, screen, wsClient]);

  // Local AI & Turn Timer Loop
  useEffect(() => {
    if (screen !== 'local_battle' || !localMatchRef.current || !localSnapshot) return;
    if (localSnapshot.phase !== 'aiming') return;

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
        const started = m.beginFire(aiTank.slotIndex, {
          power: plan.power,
          angleDeg: plan.angleDeg,
          facing: plan.facing,
          weaponSlot: plan.weaponSlot,
        });
        if (started) {
          localEventsRef.current.push(...started.events);
          setLocalSnapshot(m.getSnapshot());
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
          const started = m.beginPassTurn(cur.slotIndex);
          if (started) {
            localEventsRef.current.push(...started.events);
            setLocalSnapshot(m.getSnapshot());
            return;
          }
        }
      }
      setLocalSnapshot(m.getSnapshot());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [screen, localSnapshot?.turnNumber, localSnapshot?.activeSlotIndex, localSnapshot?.phase]);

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
      localEventsRef.current = [];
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
    (slotIndex: number, updates: { facing?: 1 | -1; aimAngleDeg?: number; weaponSlot?: WeaponSlot }) => {
      const m = localMatchRef.current;
      if (!m) return;
      if (m.setAim(slotIndex, updates)) {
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
      const started = m.beginFire(active.slotIndex, params);
      if (started) {
        localEventsRef.current.push(...started.events);
        setLocalSnapshot(m.getSnapshot());
      }
    },
    [],
  );

  const handleLocalPass = useCallback(() => {
    const m = localMatchRef.current;
    if (!m) return;
    const active = m.getActiveCombatant();
    if (!active) return;
    const started = m.beginPassTurn(active.slotIndex);
    if (started) {
      localEventsRef.current.push(...started.events);
      setLocalSnapshot(m.getSnapshot());
    }
  }, []);

  if (screen === 'local_battle' && localSnapshot) {
    return (
      <BattleScreen
        mode="local"
        snapshot={localSnapshot}
        mySlotIndex={null}
        assets={assets}
        liveMatchRef={localMatchRef}
        eventQueueRef={localEventsRef}
        onMove={handleLocalMove}
        onAimChange={handleLocalAim}
        onUseItem={handleLocalItem}
        onFire={handleLocalFire}
        onPassTurn={handleLocalPass}
        onRematch={() => {
          if (localConfigRef.current) startLocalMatch(localConfigRef.current);
        }}
        onExit={() => {
          localMatchRef.current = null;
          localEventsRef.current = [];
          setLocalSnapshot(null);
          setScreen('home');
        }}
      />
    );
  }

  if (screen === 'online_battle' && onlineRoom && onlineSnapshot) {
    return (
      <BattleScreen
        mode="online"
        snapshot={onlineSnapshot}
        mySlotIndex={wsClient.mySlotIndex}
        assets={assets}
        liveMatchRef={onlineMirrorRef}
        eventQueueRef={onlineEventsRef}
        isHost={onlineRoom.hostPlayerId === wsClient.playerId}
        onMove={(dir, dtSec) => wsClient.send({ type: 'battle_move', dir, dtSec })}
        onAimChange={(slotIndex, updates) => {
          onlineMirrorRef.current?.setAim(slotIndex, updates);
          if (onlineMirrorRef.current) {
            setOnlineSnapshot(onlineMirrorRef.current.getSnapshot());
          }
          wsClient.send({ type: 'battle_aim', ...updates });
        }}
        onUseItem={(itemId) => wsClient.send({ type: 'battle_item', itemId })}
        onFire={(params) => wsClient.send({ type: 'battle_fire', ...params })}
        onPassTurn={() => wsClient.send({ type: 'battle_pass' })}
        onRematch={() => wsClient.send({ type: 'return_to_lobby' })}
        onExit={() => {
          wsClient.send({ type: 'leave_room' });
          onlineMirrorRef.current = null;
          onlineEventsRef.current = [];
          onlinePendingResolvedRef.current = null;
          setOnlineRoom(null);
          setOnlineSnapshot(null);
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
        defaultTankId={selectedTankId}
        onDefaultTankChange={updateSelectedTankId}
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

      {/* 12 Tanks Showcase Strip (Click to Open Tank Select & Stats Popup) */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          maxWidth: '640px',
          width: '100%',
          background: 'rgba(15, 23, 42, 0.68)',
          border: '1px solid rgba(148, 163, 184, 0.25)',
          borderRadius: '16px',
          padding: '10px 12px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: '12px', fontWeight: 800, color: '#cbd5e1' }}>
            출격 탱크 선택 ({TANK_LIST.length}종)
          </span>
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              setHomeTankPickerOpen(true);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '3px 10px',
              borderRadius: '999px',
              background: 'rgba(234, 179, 8, 0.16)',
              border: '1px solid #fbbf24',
              fontSize: '11.5px',
              fontWeight: 900,
              color: '#fef08a',
            }}
          >
            <span>내 탱크: {TANKS[selectedTankId].name}</span>
            <span style={{ color: '#fbbf24' }}>능력치·변경 ▸</span>
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(84px, 1fr))',
            gap: '6px',
          }}
        >
          {TANK_LIST.map((t) => {
            const isSelected = t.id === selectedTankId;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  sound.playClick();
                  updateSelectedTankId(t.id);
                  setHomeTankPickerOpen(true);
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '2px',
                  padding: '4px',
                  borderRadius: '10px',
                  background: isSelected ? 'rgba(250, 204, 21, 0.16)' : 'rgba(30, 41, 59, 0.45)',
                  border: isSelected ? '1.5px solid #fbbf24' : '1px solid rgba(148, 163, 184, 0.14)',
                }}
              >
                <div
                  style={{
                    width: '60px',
                    height: '42px',
                    minWidth: '60px',
                    minHeight: '42px',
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
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 800,
                    color: isSelected ? '#fef08a' : '#e2e8f0',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t.name}
                </span>
              </button>
            );
          })}
        </div>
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
            const pickAlt = (idx: number): TankId =>
              TANK_LIST[(TANK_LIST.findIndex((t) => t.id === selectedTankId) + idx) % TANK_LIST.length].id;
            const p1Tank = pickAlt(1);
            const p2Tank = pickAlt(2);
            const p3Tank = pickAlt(6);
            startLocalMatch({
              mapId: 'sky_citadel',
              teamMode: 'teams2',
              combatants: [
                {
                  slotIndex: 0,
                  id: 'p0',
                  name: `나 (${TANKS[selectedTankId].name})`,
                  kind: 'human',
                  aiDifficulty: 'normal',
                  tankId: selectedTankId,
                  team: 0,
                  color: '#38bdf8',
                },
                { slotIndex: 1, id: 'p1', name: `AI ${TANKS[p1Tank].name}`, kind: 'ai', aiDifficulty: 'normal', tankId: p1Tank, team: 1, color: '#fb7185' },
                { slotIndex: 2, id: 'p2', name: `AI ${TANKS[p2Tank].name}`, kind: 'ai', aiDifficulty: 'normal', tankId: p2Tank, team: 0, color: '#38bdf8' },
                { slotIndex: 3, id: 'p3', name: `AI ${TANKS[p3Tank].name}`, kind: 'ai', aiDifficulty: 'normal', tankId: p3Tank, team: 1, color: '#fb7185' },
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
          defaultTankId={selectedTankId}
          onDefaultTankChange={updateSelectedTankId}
          onClose={() => setShowSkirmish(false)}
          onStart={startLocalMatch}
        />
      )}

      {showGuide && <TankGuideModal onClose={() => setShowGuide(false)} />}

      {homeTankPickerOpen && (
        <TankSelectModal
          initialTankId={selectedTankId}
          title="내 탱크 선택"
          confirmLabel="출격 확정"
          onSelect={(tankId) => {
            updateSelectedTankId(tankId);
            setHomeTankPickerOpen(false);
          }}
          onClose={() => setHomeTankPickerOpen(false)}
        />
      )}
    </div>
  );
}
