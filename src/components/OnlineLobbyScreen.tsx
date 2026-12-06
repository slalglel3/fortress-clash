import { useEffect, useState } from 'react';
import { ArrowLeft, Bot, Check, ChevronDown, Crown, Play, Plus, RefreshCw, Send, Server, Trash2, User, Wifi } from 'lucide-react';
import { sound } from '../audio/soundSynth';
import { MAP_LIST, SLOT_COLORS, TANK_LIST, TANKS, TEAM_COLORS, TEAM_NAMES } from '../engine/tanks';
import type { MapId, TankId, TeamMode } from '../engine/types';
import type { RoomState, RoomSummary } from '../engine/protocol';
import {
  DEFAULT_PC_TAILSCALE_URL,
  FortressWsClient,
  getInitialServerUrl,
  getSavedNickname,
} from '../net/fortressClient';
import { TankSelectModal } from './TankSelectModal';

export interface OnlineLobbyScreenProps {
  client: FortressWsClient;
  room: RoomState | null;
  rooms: RoomSummary[];
  chatLog: Array<{ sender: string; color: string; text: string; ts: number }>;
  defaultTankId?: TankId;
  onDefaultTankChange?: (tankId: TankId) => void;
  onBack: () => void;
}

export function OnlineLobbyScreen({
  client,
  room,
  rooms,
  chatLog,
  defaultTankId = 'titan',
  onDefaultTankChange,
  onBack,
}: OnlineLobbyScreenProps) {
  const [serverUrl, setServerUrl] = useState(() => getInitialServerUrl());
  const [nickname, setNickname] = useState(() => getSavedNickname());
  const [connStatus, setConnStatus] = useState(client.status);
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [chatText, setChatText] = useState('');
  const [tankPickerTarget, setTankPickerTarget] = useState<{
    mode: 'me' | 'ai' | 'default';
    slotIndex: number;
    currentTankId: TankId;
    title: string;
  } | null>(null);

  useEffect(() => {
    return client.onStatus((st) => setConnStatus(st));
  }, [client]);

  const handleConnect = async (overrideUrl?: string) => {
    const target = overrideUrl ?? serverUrl;
    if (overrideUrl) setServerUrl(overrideUrl);
    setErrorMsg(null);
    setConnecting(true);
    try {
      await client.connect(target, nickname.trim() || '사령관');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '연결 실패');
    } finally {
      setConnecting(false);
    }
  };

  const isHost = room ? room.hostPlayerId === client.playerId : false;
  const mySlot = room?.slots.find((s) => s.playerId === client.playerId) ?? null;

  const teamLimit = room
    ? room.teamMode === 'teams2'
      ? 2
      : room.teamMode === 'teams3'
        ? 3
        : room.teamMode === 'teams4'
          ? 4
          : 8
    : 2;

  return (
    <div
      className="safe-container"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        background: 'radial-gradient(circle at top, #172554 0%, #090f1d 70%)',
        gap: '10px',
        overflow: 'hidden',
      }}
    >
      {/* Top Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'rgba(15, 23, 42, 0.85)',
          border: '1px solid #334155',
          borderRadius: '14px',
          padding: '8px 12px',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => {
              sound.playClick();
              if (room) {
                client.send({ type: 'leave_room' });
              } else {
                onBack();
              }
            }}
            aria-label="뒤로"
            style={{
              width: '38px',
              height: '38px',
              minWidth: '38px',
              minHeight: '38px',
              borderRadius: '10px',
              background: '#1e293b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ArrowLeft size={19} />
          </button>
          <div>
            <div style={{ fontSize: '16px', fontWeight: 900 }}>
              {room ? `대기방 [${room.roomId}] - ${room.name}` : 'PC 서버 온라인 대전'}
            </div>
            <div style={{ fontSize: '11px', color: connStatus === 'connected' ? '#4ade80' : '#94a3b8' }}>
              {connStatus === 'connected'
                ? `연결됨 (${client.rttMs ? `${client.rttMs}ms` : 'OK'}) · 사람 vs 사람 vs AI (최대 8인)`
                : 'PC 서버에 접속하세요'}
            </div>
          </div>
        </div>

        {connStatus === 'connected' && !room && (
          <button
            onClick={() => client.send({ type: 'list_rooms' })}
            style={{
              height: '36px',
              padding: '0 10px',
              borderRadius: '10px',
              background: '#1e293b',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <RefreshCw size={14} />
            <span>새로고침</span>
          </button>
        )}
      </div>

      {/* Main Content */}
      <div className="modal-body-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {errorMsg && (
          <div
            style={{
              background: 'rgba(127, 29, 29, 0.85)',
              border: '1px solid #f87171',
              borderRadius: '12px',
              padding: '10px 12px',
              fontSize: '12px',
              color: '#fecaca',
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Step 1: Connect to PC Server */}
        {connStatus !== 'connected' && (
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1px solid #334155',
              borderRadius: '16px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              maxWidth: '560px',
              width: '100%',
              margin: '0 auto',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#38bdf8', fontWeight: 800 }}>
              <Server size={20} />
              <span>이 PC 서버 접속 설정</span>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: '#cbd5e1' }}>
              <span>닉네임</span>
              <input
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                maxLength={16}
                style={{
                  height: '40px',
                  borderRadius: '10px',
                  border: '1px solid #475569',
                  background: '#020617',
                  color: '#fff',
                  padding: '0 12px',
                  fontSize: '14px',
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: '#cbd5e1' }}>
              <span>PC 서버 주소 (ws://IP:3847)</span>
              <input
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder={DEFAULT_PC_TAILSCALE_URL}
                style={{
                  height: '40px',
                  borderRadius: '10px',
                  border: '1px solid #475569',
                  background: '#020617',
                  color: '#fff',
                  padding: '0 12px',
                  fontSize: '14px',
                }}
              />
            </label>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                onClick={() => handleConnect(DEFAULT_PC_TAILSCALE_URL)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  background: '#1e293b',
                  border: '1px solid #38bdf8',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#7dd3fc',
                }}
              >
                Tailscale PC 기본값 (100.124.217.42:3847)
              </button>
              <button
                onClick={() => setServerUrl('ws://127.0.0.1:3847')}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  background: '#1e293b',
                  border: '1px solid #475569',
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                로컬 PC (127.0.0.1:3847)
              </button>
            </div>

            <button
              disabled={connecting}
              onClick={() => handleConnect()}
              style={{
                height: '46px',
                borderRadius: '12px',
                background: 'linear-gradient(180deg, #0284c7, #0369a1)',
                fontSize: '15px',
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <Wifi size={18} />
              <span>{connecting ? '연결 중...' : 'PC 서버에 연결'}</span>
            </button>

            <div style={{ fontSize: '11px', color: '#94a3b8', lineHeight: 1.5 }}>
              * PC 터미널에서 <code>./scripts/start-server.sh</code> (또는 <code>npm run server</code>)를 먼저 실행해 두면 스마트폰 APK 및 브라우저에서 모두 접속됩니다.
            </div>
          </div>
        )}

        {/* Step 2: Room Browser */}
        {connStatus === 'connected' && !room && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '720px', width: '100%', margin: '0 auto' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                onClick={() => {
                  sound.playClick();
                  setTankPickerTarget({
                    mode: 'default',
                    slotIndex: -1,
                    currentTankId: defaultTankId,
                    title: '내 출전 탱크 선택',
                  });
                }}
                style={{
                  height: '44px',
                  padding: '0 12px',
                  borderRadius: '12px',
                  background: 'rgba(15, 23, 42, 0.9)',
                  border: '1.5px solid #fbbf24',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12px',
                  fontWeight: 800,
                  color: '#fef08a',
                }}
              >
                <img
                  src={`/assets/tanks/${defaultTankId}_quarter.png`}
                  alt={TANKS[defaultTankId].name}
                  style={{ width: '32px', height: '26px', objectFit: 'contain' }}
                />
                <span>내 기체: {TANKS[defaultTankId].name}</span>
                <ChevronDown size={14} />
              </button>

              <button
                onClick={() => {
                  sound.playClick();
                  client.send({
                    type: 'create_room',
                    roomName: `${nickname}의 8인 전장`,
                    mapId: 'sky_citadel',
                    teamMode: 'teams2',
                    tankId: defaultTankId,
                  });
                }}
                style={{
                  flex: '1 1 180px',
                  height: '44px',
                  borderRadius: '12px',
                  background: 'linear-gradient(180deg, #22c55e, #15803d)',
                  fontWeight: 900,
                  fontSize: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <Plus size={18} />
                <span>새 방 만들기 (방장)</span>
              </button>

              <div style={{ display: 'flex', gap: '6px', flex: '1 1 200px' }}>
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="방 코드 4자리 (예: A4K9)"
                  maxLength={6}
                  style={{
                    flex: 1,
                    height: '44px',
                    borderRadius: '12px',
                    border: '1px solid #475569',
                    background: '#020617',
                    color: '#fff',
                    padding: '0 12px',
                    fontSize: '13px',
                    fontWeight: 800,
                    letterSpacing: '1px',
                  }}
                />
                <button
                  onClick={() => {
                    if (!joinCode.trim()) return;
                    sound.playClick();
                    client.send({ type: 'join_room', roomId: joinCode.trim() });
                  }}
                  style={{
                    height: '44px',
                    padding: '0 14px',
                    borderRadius: '12px',
                    background: '#0284c7',
                    fontWeight: 800,
                    fontSize: '13px',
                  }}
                >
                  입장
                </button>
              </div>
            </div>

            <div style={{ fontSize: '13px', fontWeight: 800, color: '#cbd5e1', marginTop: '4px' }}>
              열려있는 방 ({rooms.length})
            </div>

            {rooms.length === 0 ? (
              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.75)',
                  border: '1px dashed #334155',
                  borderRadius: '14px',
                  padding: '28px',
                  textAlign: 'center',
                  color: '#94a3b8',
                  fontSize: '13px',
                }}
              >
                현재 열린 방이 없습니다. <b>[새 방 만들기]</b>로 최대 8인(사람+AI) 대전을 열어보세요!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {rooms.map((r) => (
                  <div
                    key={r.roomId}
                    style={{
                      background: 'rgba(15, 23, 42, 0.88)',
                      border: '1px solid #334155',
                      borderRadius: '14px',
                      padding: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 900 }}>
                        [{r.roomId}] {r.name}
                      </div>
                      <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                        방장: {r.hostName} · 사람 {r.humanCount}명 / AI {r.aiCount}대 (총 {r.humanCount + r.aiCount}/8) ·{' '}
                        {r.phase === 'battle' ? '전투 중' : '대기 중'}
                      </div>
                    </div>
                    <button
                      disabled={r.phase !== 'lobby'}
                      onClick={() => {
                        sound.playClick();
                        client.send({ type: 'join_room', roomId: r.roomId, tankId: defaultTankId });
                      }}
                      style={{
                        height: '38px',
                        padding: '0 16px',
                        borderRadius: '10px',
                        background: r.phase === 'lobby' ? '#0284c7' : '#334155',
                        fontWeight: 800,
                        fontSize: '13px',
                      }}
                    >
                      {r.phase === 'lobby' ? '참가' : '진행 중'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Step 3: 8-Slot Multiplayer Room Lobby */}
        {connStatus === 'connected' && room && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '860px', width: '100%', margin: '0 auto' }}>
            {/* Map & Team Controls */}
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.88)',
                border: '1px solid #334155',
                borderRadius: '14px',
                padding: '10px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {MAP_LIST.map((m) => (
                  <button
                    key={m.id}
                    disabled={!isHost}
                    onClick={() => client.send({ type: 'update_room_settings', mapId: m.id as MapId })}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 800,
                      background: room.mapId === m.id ? '#0284c7' : '#1e293b',
                      border: `1px solid ${room.mapId === m.id ? '#7dd3fc' : '#334155'}`,
                    }}
                  >
                    {m.name}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {(['ffa', 'teams2', 'teams3', 'teams4'] as TeamMode[]).map((tm) => (
                  <button
                    key={tm}
                    disabled={!isHost}
                    onClick={() => client.send({ type: 'update_room_settings', teamMode: tm })}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '999px',
                      fontSize: '11px',
                      fontWeight: 800,
                      background: room.teamMode === tm ? '#7c3aed' : '#1e293b',
                    }}
                  >
                    {tm === 'ffa' ? '개인전' : tm === 'teams2' ? '2팀' : tm === 'teams3' ? '3팀' : '4팀'}
                  </button>
                ))}
              </div>
            </div>

            {/* 8 Slots Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '8px' }}>
              {room.slots.map((s) => {
                const isMe = s.playerId === client.playerId;
                const isSlotHost = s.playerId === room.hostPlayerId;
                const tankDef = TANK_LIST.find((t) => t.id === s.tankId) ?? TANK_LIST[0];
                const slotColor =
                  s.kind === 'open'
                    ? '#334155'
                    : room.teamMode === 'ffa'
                      ? SLOT_COLORS[s.slotIndex % SLOT_COLORS.length]
                      : TEAM_COLORS[(s.team % teamLimit) % TEAM_COLORS.length];

                return (
                  <div
                    key={s.slotIndex}
                    style={{
                      background: s.kind === 'open' ? 'rgba(15, 23, 42, 0.5)' : 'rgba(30, 41, 59, 0.88)',
                      border: `1.5px solid ${slotColor}`,
                      borderRadius: '12px',
                      padding: '8px 10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    {s.kind === 'open' ? (
                      <>
                        <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 700 }}>
                          슬롯 {s.slotIndex + 1} (참가 대기)
                        </span>
                        {isHost && (
                          <button
                            onClick={() =>
                              client.send({
                                type: 'set_slot_ai',
                                slotIndex: s.slotIndex,
                                action: 'add',
                                aiDifficulty: 'normal',
                                team: s.slotIndex % teamLimit,
                              })
                            }
                            style={{
                              padding: '5px 10px',
                              borderRadius: '8px',
                              background: '#0284c7',
                              fontSize: '11px',
                              fontWeight: 800,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Bot size={13} />
                            <span>+ AI 추가</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          disabled={!isMe && !(isHost && s.kind === 'ai')}
                          onClick={() => {
                            sound.playClick();
                            if (isMe) {
                              setTankPickerTarget({
                                mode: 'me',
                                slotIndex: s.slotIndex,
                                currentTankId: s.tankId,
                                title: '내 탱크 선택',
                              });
                            } else if (isHost && s.kind === 'ai') {
                              setTankPickerTarget({
                                mode: 'ai',
                                slotIndex: s.slotIndex,
                                currentTankId: s.tankId,
                                title: `${s.name} 기체 선택`,
                              });
                            }
                          }}
                          title={isMe ? '클릭하여 탱크 선택 및 능력치 보기' : isHost && s.kind === 'ai' ? 'AI 탱크 변경' : tankDef.name}
                          style={{
                            position: 'relative',
                            width: '56px',
                            height: '46px',
                            minWidth: '56px',
                            minHeight: '46px',
                            background: isMe
                              ? 'radial-gradient(circle, rgba(250,204,21,0.18), #0f172a)'
                              : '#0f172a',
                            border: isMe
                              ? '1.5px solid #fbbf24'
                              : isHost && s.kind === 'ai'
                                ? '1px solid #475569'
                                : '1px solid transparent',
                            borderRadius: '10px',
                            padding: '4px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: isMe || (isHost && s.kind === 'ai') ? 'pointer' : 'default',
                          }}
                        >
                          <img
                            src={`/assets/tanks/${s.tankId}_quarter.png`}
                            alt={tankDef.name}
                            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                          />
                          {(isMe || (isHost && s.kind === 'ai')) && (
                            <span
                              style={{
                                position: 'absolute',
                                bottom: '-4px',
                                right: '-4px',
                                background: isMe ? '#eab308' : '#334155',
                                color: isMe ? '#0f172a' : '#f8fafc',
                                fontSize: '8.5px',
                                fontWeight: 900,
                                padding: '0 4px',
                                borderRadius: '5px',
                                border: '1px solid #0f172a',
                              }}
                            >
                              변경
                            </span>
                          )}
                        </button>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            {isSlotHost && <Crown size={13} color="#fbbf24" />}
                            {s.kind === 'human' ? <User size={12} color="#38bdf8" /> : <Bot size={12} color="#94a3b8" />}
                            <span style={{ fontSize: '12px', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {s.name} {isMe ? '(나)' : ''}
                            </span>
                          </div>

                          <div style={{ display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '11px', color: '#cbd5e1' }}>{tankDef.name}</span>

                            {room.teamMode !== 'ffa' && (
                              <button
                                disabled={!isMe && !(isHost && s.kind === 'ai')}
                                onClick={() => {
                                  const nextTeam = (s.team + 1) % teamLimit;
                                  if (isMe) client.send({ type: 'update_my_slot', team: nextTeam });
                                  else if (isHost && s.kind === 'ai')
                                    client.send({ type: 'set_slot_ai', slotIndex: s.slotIndex, action: 'set_team', team: nextTeam });
                                }}
                                style={{
                                  padding: '1px 6px',
                                  borderRadius: '6px',
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  background: slotColor,
                                  color: '#0f172a',
                                }}
                              >
                                {TEAM_NAMES[(s.team % teamLimit) % TEAM_NAMES.length]}
                              </button>
                            )}

                            {s.kind === 'ai' && isHost && (
                              <button
                                onClick={() =>
                                  client.send({ type: 'set_slot_ai', slotIndex: s.slotIndex, action: 'cycle_diff' })
                                }
                                style={{
                                  padding: '1px 6px',
                                  borderRadius: '6px',
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  background:
                                    s.aiDifficulty === 'hard'
                                      ? '#dc2626'
                                      : s.aiDifficulty === 'normal'
                                        ? '#d97706'
                                        : '#16a34a',
                                }}
                              >
                                {s.aiDifficulty === 'easy' ? '쉬움' : s.aiDifficulty === 'normal' ? '보통' : '어려움'}
                              </button>
                            )}
                          </div>
                        </div>

                        {s.kind === 'ai' && isHost ? (
                          <button
                            onClick={() =>
                              client.send({ type: 'set_slot_ai', slotIndex: s.slotIndex, action: 'remove' })
                            }
                            aria-label="AI 제거"
                            style={{
                              width: '28px',
                              height: '28px',
                              minWidth: '28px',
                              minHeight: '28px',
                              borderRadius: '8px',
                              background: 'rgba(220, 38, 38, 0.25)',
                              color: '#fca5a5',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        ) : (
                          <span
                            style={{
                              fontSize: '10px',
                              fontWeight: 800,
                              padding: '2px 7px',
                              borderRadius: '999px',
                              background: s.ready ? '#166534' : '#334155',
                            }}
                          >
                            {s.ready ? '준비' : '대기'}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Chat Box */}
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid #334155',
                borderRadius: '12px',
                padding: '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ maxHeight: '76px', overflowY: 'auto', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {chatLog.length === 0 ? (
                  <span style={{ color: '#64748b' }}>채팅 메시지가 없습니다. 탱크 아이콘을 탭해 기체를 변경하세요!</span>
                ) : (
                  chatLog.slice(-12).map((c, idx) => (
                    <div key={idx}>
                      <b style={{ color: c.color }}>{c.sender}: </b>
                      <span>{c.text}</span>
                    </div>
                  ))
                )}
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && chatText.trim()) {
                      client.send({ type: 'chat', text: chatText });
                      setChatText('');
                    }
                  }}
                  placeholder="메시지 입력..."
                  style={{
                    flex: 1,
                    height: '36px',
                    borderRadius: '8px',
                    border: '1px solid #475569',
                    background: '#020617',
                    color: '#fff',
                    padding: '0 10px',
                    fontSize: '12px',
                  }}
                />
                <button
                  onClick={() => {
                    if (!chatText.trim()) return;
                    client.send({ type: 'chat', text: chatText });
                    setChatText('');
                  }}
                  style={{
                    width: '40px',
                    height: '36px',
                    borderRadius: '8px',
                    background: '#0284c7',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Send size={15} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Action Button in Room */}
      {connStatus === 'connected' && room && (
        <div style={{ maxWidth: '860px', width: '100%', margin: '0 auto', display: 'flex', gap: '8px' }}>
          {!isHost && mySlot && (
            <button
              onClick={() => {
                sound.playClick();
                client.send({ type: 'update_my_slot', ready: !mySlot.ready });
              }}
              style={{
                flex: 1,
                height: '46px',
                borderRadius: '12px',
                background: mySlot.ready ? '#475569' : 'linear-gradient(180deg, #0284c7, #0369a1)',
                fontSize: '15px',
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <Check size={18} />
              <span>{mySlot.ready ? '준비 취소' : '준비 완료'}</span>
            </button>
          )}
          {isHost && (
            <button
              onClick={() => {
                sound.playClick();
                client.send({ type: 'start_match' });
              }}
              style={{
                flex: 1,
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
              <span>
                전투 시작 ({room.slots.filter((s) => s.kind !== 'open').length}/8명)
              </span>
            </button>
          )}
        </div>
      )}

      {tankPickerTarget && (
        <TankSelectModal
          initialTankId={tankPickerTarget.currentTankId}
          title={tankPickerTarget.title}
          confirmLabel={tankPickerTarget.mode === 'me' ? '전투 준비' : '선택 확정'}
          onSelect={(tankId) => {
            if (tankPickerTarget.mode === 'me') {
              client.send({ type: 'update_my_slot', tankId });
              onDefaultTankChange?.(tankId);
            } else if (tankPickerTarget.mode === 'ai') {
              client.send({
                type: 'set_slot_ai',
                slotIndex: tankPickerTarget.slotIndex,
                action: 'set_tank',
                tankId,
              });
            } else {
              onDefaultTankChange?.(tankId);
            }
            setTankPickerTarget(null);
          }}
          onClose={() => setTankPickerTarget(null)}
        />
      )}
    </div>
  );
}
