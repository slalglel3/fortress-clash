import { randomUUID } from 'node:crypto';
import { computeAiTurnPlan } from '../src/engine/ai.js';
import { DEFAULT_TURN_SECONDS, FortressMatch } from '../src/engine/gameEngine.js';
import { SIM_DT } from '../src/engine/physics.js';
import {
  MAX_ROOM_SLOTS,
  type ClientMessage,
  type LobbySlot,
  type RoomState,
  type RoomSummary,
  type ServerInfo,
  type ServerMessage,
} from '../src/engine/protocol.js';
import { SLOT_COLORS, TANK_LIST, TEAM_COLORS } from '../src/engine/tanks.js';
import type { AiDifficulty, CombatantConfig, MapId, TankId, TeamMode, TurnResolution } from '../src/engine/types.js';

export interface TransportClient {
  id: string;
  token: string;
  name: string;
  roomId: string | null;
  send: (msg: ServerMessage) => void;
}

interface InternalRoom {
  roomId: string;
  name: string;
  hostPlayerId: string;
  mapId: MapId;
  teamMode: TeamMode;
  phase: 'lobby' | 'battle';
  slots: LobbySlot[];
  match: FortressMatch | null;
  resolveUntilMs: number;
  aiActionTimer: NodeJS.Timeout | null;
  liveStepTimer: NodeJS.Timeout | null;
}

export interface RoomManagerOptions {
  serverInfo: ServerInfo;
  animationDelayScale?: number; // 1.0 in prod, 0.05 in tests
  tickIntervalMs?: number;
}

function makeRoomCode(existing: Set<string>): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    if (!existing.has(code)) return code;
  }
  return randomUUID().slice(0, 4).toUpperCase();
}

export class RoomManager {
  private clients = new Map<string, TransportClient>();
  private tokenToClientId = new Map<string, string>();
  private rooms = new Map<string, InternalRoom>();
  private serverInfo: ServerInfo;
  private animationDelayScale: number;
  private tickTimer: NodeJS.Timeout | null = null;

  constructor(options: RoomManagerOptions) {
    this.serverInfo = options.serverInfo;
    this.animationDelayScale = options.animationDelayScale ?? 1.0;
    const tickMs = options.tickIntervalMs ?? 1000;
    if (tickMs > 0) {
      this.tickTimer = setInterval(() => this.onSecondTick(), tickMs);
      this.tickTimer.unref?.();
    }
  }

  public destroy(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    for (const room of this.rooms.values()) {
      if (room.aiActionTimer) {
        clearTimeout(room.aiActionTimer);
        room.aiActionTimer = null;
      }
      if (room.liveStepTimer) {
        clearInterval(room.liveStepTimer);
        room.liveStepTimer = null;
      }
    }
  }

  public setServerInfo(info: ServerInfo): void {
    this.serverInfo = info;
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public getClientCount(): number {
    return this.clients.size;
  }

  public registerClient(send: (msg: ServerMessage) => void): TransportClient {
    const client: TransportClient = {
      id: randomUUID(),
      token: randomUUID(),
      name: `사령관_${Math.floor(100 + Math.random() * 900)}`,
      roomId: null,
      send,
    };
    this.clients.set(client.id, client);
    this.tokenToClientId.set(client.token, client.id);
    return client;
  }

  public handleDisconnect(clientId: string): void {
    const client = this.clients.get(clientId);
    if (!client) return;

    if (client.roomId) {
      const room = this.rooms.get(client.roomId);
      if (room) {
        const slot = room.slots.find((s) => s.playerId === client.id);
        if (slot) {
          if (room.phase === 'lobby') {
            this.resetSlotToOpen(slot);
            this.reassignHostIfNeeded(room);
            this.cleanupEmptyRoom(room);
            if (this.rooms.has(room.roomId)) {
              this.broadcastRoomState(room);
            }
          } else {
            slot.connected = false;
            this.broadcastRoomState(room);
          }
        }
      }
    }
    this.clients.delete(clientId);
  }

  public handleMessage(clientId: string, msg: ClientMessage): void {
    const client = this.clients.get(clientId);
    if (!client) return;

    switch (msg.type) {
      case 'ping':
        client.send({ type: 'pong', ts: msg.ts });
        return;

      case 'hello': {
        const cleanName = msg.playerName.trim().slice(0, 16) || client.name;
        client.name = cleanName;

        // Reconnect check if clientToken maps to an active battle slot
        if (msg.clientToken) {
          const oldId = this.tokenToClientId.get(msg.clientToken);
          if (oldId && oldId !== client.id) {
            for (const room of this.rooms.values()) {
              const slot = room.slots.find((s) => s.kind === 'human' && s.playerId === oldId);
              if (slot) {
                slot.playerId = client.id;
                slot.name = cleanName;
                slot.connected = true;
                if (room.hostPlayerId === oldId) {
                  room.hostPlayerId = client.id;
                }
                client.roomId = room.roomId;
                this.tokenToClientId.delete(msg.clientToken);
                this.tokenToClientId.set(client.token, client.id);
                client.send({
                  type: 'welcome',
                  playerId: client.id,
                  clientToken: client.token,
                  serverInfo: this.serverInfo,
                });
                client.send({
                  type: 'room_joined',
                  roomId: room.roomId,
                  myPlayerId: client.id,
                  mySlotIndex: slot.slotIndex,
                  state: this.serializeRoom(room),
                });
                this.broadcastRoomState(room);
                return;
              }
            }
          }
        }

        client.send({
          type: 'welcome',
          playerId: client.id,
          clientToken: client.token,
          serverInfo: this.serverInfo,
        });
        client.send({ type: 'room_list', rooms: this.listRooms() });
        return;
      }

      case 'list_rooms':
        client.send({ type: 'room_list', rooms: this.listRooms() });
        return;

      case 'create_room':
        this.createRoom(client, msg);
        return;

      case 'join_room':
        this.joinRoom(client, msg.roomId, msg.tankId);
        return;

      case 'leave_room':
        this.leaveRoom(client);
        return;

      case 'set_slot_ai':
        this.handleSetSlotAi(client, msg);
        return;

      case 'update_my_slot':
        this.handleUpdateMySlot(client, msg);
        return;

      case 'update_room_settings':
        this.handleUpdateRoomSettings(client, msg);
        return;

      case 'start_match':
        this.handleStartMatch(client);
        return;

      case 'return_to_lobby':
        this.handleReturnToLobby(client);
        return;

      case 'battle_move':
        this.handleBattleMove(client, msg.dir, msg.dtSec);
        return;

      case 'battle_aim':
        this.handleBattleAim(client, msg);
        return;

      case 'battle_item':
        this.handleBattleItem(client, msg.itemId);
        return;

      case 'battle_fire':
        this.handleBattleFire(client, msg);
        return;

      case 'battle_pass':
        this.handleBattlePass(client);
        return;

      case 'chat':
        this.handleChat(client, msg.text);
        return;
    }
  }

  public listRooms(): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      const hostSlot = room.slots.find((s) => s.playerId === room.hostPlayerId);
      out.push({
        roomId: room.roomId,
        name: room.name,
        hostName: hostSlot?.name ?? 'Host',
        mapId: room.mapId,
        teamMode: room.teamMode,
        phase: room.phase,
        humanCount: room.slots.filter((s) => s.kind === 'human').length,
        aiCount: room.slots.filter((s) => s.kind === 'ai').length,
        maxSlots: MAX_ROOM_SLOTS,
      });
    }
    return out;
  }

  private createRoom(
    client: TransportClient,
    msg: Extract<ClientMessage, { type: 'create_room' }>,
  ): void {
    if (client.roomId) {
      this.leaveRoom(client);
    }

    const roomId = makeRoomCode(new Set(this.rooms.keys()));
    const slots: LobbySlot[] = Array.from({ length: MAX_ROOM_SLOTS }, (_, idx) => ({
      slotIndex: idx,
      kind: 'open',
      name: `빈 슬롯 ${idx + 1}`,
      tankId: TANK_LIST[idx % TANK_LIST.length].id,
      team: idx % 2,
      aiDifficulty: 'normal',
      ready: false,
      connected: false,
    }));

    slots[0] = {
      slotIndex: 0,
      kind: 'human',
      playerId: client.id,
      name: client.name,
      tankId: msg.tankId ?? 'titan',
      team: 0,
      aiDifficulty: 'normal',
      ready: true,
      connected: true,
    };

    // Pre-populate slot 1 with an AI opponent so a solo user can test/start immediately or add up to 8
    slots[1] = {
      slotIndex: 1,
      kind: 'ai',
      name: 'AI 베놈',
      tankId: 'venom',
      team: 1,
      aiDifficulty: 'normal',
      ready: true,
      connected: true,
    };

    const room: InternalRoom = {
      roomId,
      name: msg.roomName?.trim().slice(0, 24) || `${client.name}의 전장`,
      hostPlayerId: client.id,
      mapId: msg.mapId ?? 'sky_citadel',
      teamMode: msg.teamMode ?? 'teams2',
      phase: 'lobby',
      slots,
      match: null,
      resolveUntilMs: 0,
      aiActionTimer: null,
      liveStepTimer: null,
    };

    this.rooms.set(roomId, room);
    client.roomId = roomId;

    client.send({
      type: 'room_joined',
      roomId,
      myPlayerId: client.id,
      mySlotIndex: 0,
      state: this.serializeRoom(room),
    });
    this.broadcastRoomList();
  }

  private joinRoom(client: TransportClient, roomIdInput: string, tankId?: TankId): void {
    const roomId = roomIdInput.trim().toUpperCase();
    const room = this.rooms.get(roomId);
    if (!room) {
      client.send({ type: 'error', code: 'ROOM_NOT_FOUND', message: `방 코드(${roomId})를 찾을 수 없습니다.` });
      return;
    }
    if (room.phase !== 'lobby') {
      client.send({ type: 'error', code: 'MATCH_IN_PROGRESS', message: '이미 전투가 진행 중인 방입니다.' });
      return;
    }

    if (client.roomId && client.roomId !== roomId) {
      this.leaveRoom(client);
    }

    let targetSlot = room.slots.find((s) => s.kind === 'open');
    if (!targetSlot) {
      // Allow replacing the last AI slot if room is full of bots so humans can always join up to 8 humans
      const aiSlots = room.slots.filter((s) => s.kind === 'ai');
      targetSlot = aiSlots[aiSlots.length - 1];
    }
    if (!targetSlot) {
      client.send({ type: 'error', code: 'ROOM_FULL', message: '방 정원(8명)이 가득 찼습니다.' });
      return;
    }

    targetSlot.kind = 'human';
    targetSlot.playerId = client.id;
    targetSlot.name = client.name;
    targetSlot.tankId = tankId ?? targetSlot.tankId;
    targetSlot.ready = false;
    targetSlot.connected = true;
    client.roomId = room.roomId;

    client.send({
      type: 'room_joined',
      roomId: room.roomId,
      myPlayerId: client.id,
      mySlotIndex: targetSlot.slotIndex,
      state: this.serializeRoom(room),
    });
    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  private leaveRoom(client: TransportClient): void {
    if (!client.roomId) return;
    const room = this.rooms.get(client.roomId);
    client.roomId = null;
    client.send({ type: 'room_left' });

    if (!room) return;
    const slot = room.slots.find((s) => s.playerId === client.id);
    if (slot) {
      if (room.phase === 'lobby') {
        this.resetSlotToOpen(slot);
      } else {
        slot.connected = false;
      }
      this.reassignHostIfNeeded(room);
      this.cleanupEmptyRoom(room);
      if (this.rooms.has(room.roomId)) {
        this.broadcastRoomState(room);
      }
    }
    this.broadcastRoomList();
  }

  private resetSlotToOpen(slot: LobbySlot): void {
    slot.kind = 'open';
    delete slot.playerId;
    slot.name = `빈 슬롯 ${slot.slotIndex + 1}`;
    slot.ready = false;
    slot.connected = false;
  }

  private reassignHostIfNeeded(room: InternalRoom): void {
    const hostStillPresent = room.slots.some(
      (s) => s.kind === 'human' && s.connected && s.playerId === room.hostPlayerId,
    );
    if (!hostStillPresent) {
      const nextHuman = room.slots.find((s) => s.kind === 'human' && s.connected && s.playerId);
      if (nextHuman?.playerId) {
        room.hostPlayerId = nextHuman.playerId;
        nextHuman.ready = true;
      }
    }
  }

  private cleanupEmptyRoom(room: InternalRoom): void {
    const hasConnectedHuman = room.slots.some((s) => s.kind === 'human' && s.connected);
    if (!hasConnectedHuman) {
      if (room.aiActionTimer) {
        clearTimeout(room.aiActionTimer);
        room.aiActionTimer = null;
      }
      if (room.liveStepTimer) {
        clearInterval(room.liveStepTimer);
        room.liveStepTimer = null;
      }
      this.rooms.delete(room.roomId);
    }
  }

  private getRoomAndHostCheck(client: TransportClient, requireHost = false): InternalRoom | null {
    if (!client.roomId) return null;
    const room = this.rooms.get(client.roomId);
    if (!room) return null;
    if (requireHost && room.hostPlayerId !== client.id) {
      client.send({ type: 'error', code: 'NOT_HOST', message: '방장만 변경할 수 있습니다.' });
      return null;
    }
    return room;
  }

  private handleSetSlotAi(
    client: TransportClient,
    msg: Extract<ClientMessage, { type: 'set_slot_ai' }>,
  ): void {
    const room = this.getRoomAndHostCheck(client, true);
    if (!room || room.phase !== 'lobby') return;
    const slot = room.slots[msg.slotIndex];
    if (!slot) return;

    const aiNames = ['알파', '브라보', '찰리', '델타', '에코', '폭스', '골프', '호텔'];
    const diffOrder: AiDifficulty[] = ['easy', 'normal', 'hard'];

    if (msg.action === 'add') {
      if (slot.kind === 'human') return;
      slot.kind = 'ai';
      delete slot.playerId;
      slot.name = `AI ${aiNames[slot.slotIndex % aiNames.length]}`;
      slot.aiDifficulty = msg.aiDifficulty ?? 'normal';
      slot.tankId = msg.tankId ?? TANK_LIST[slot.slotIndex % TANK_LIST.length].id;
      slot.team = msg.team ?? (slot.slotIndex % 2);
      slot.ready = true;
      slot.connected = true;
    } else if (msg.action === 'remove') {
      if (slot.kind !== 'ai') return;
      this.resetSlotToOpen(slot);
    } else if (msg.action === 'cycle_diff') {
      if (slot.kind !== 'ai') return;
      const curIdx = diffOrder.indexOf(slot.aiDifficulty);
      slot.aiDifficulty = diffOrder[(curIdx + 1) % diffOrder.length];
    } else if (msg.action === 'set_tank' && msg.tankId) {
      if (slot.kind !== 'ai') return;
      slot.tankId = msg.tankId;
    } else if (msg.action === 'set_team' && msg.team !== undefined) {
      if (slot.kind !== 'ai') return;
      slot.team = Math.max(0, Math.min(3, msg.team));
    }

    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  private handleUpdateMySlot(
    client: TransportClient,
    msg: Extract<ClientMessage, { type: 'update_my_slot' }>,
  ): void {
    const room = this.getRoomAndHostCheck(client, false);
    if (!room || room.phase !== 'lobby') return;
    const slot = room.slots.find((s) => s.playerId === client.id);
    if (!slot) return;

    if (msg.tankId) slot.tankId = msg.tankId;
    if (msg.team !== undefined) slot.team = Math.max(0, Math.min(3, msg.team));
    if (msg.ready !== undefined) slot.ready = msg.ready;
    if (msg.name !== undefined) {
      const clean = msg.name.trim().slice(0, 16);
      if (clean) {
        slot.name = clean;
        client.name = clean;
      }
    }
    this.broadcastRoomState(room);
  }

  private handleUpdateRoomSettings(
    client: TransportClient,
    msg: Extract<ClientMessage, { type: 'update_room_settings' }>,
  ): void {
    const room = this.getRoomAndHostCheck(client, true);
    if (!room || room.phase !== 'lobby') return;
    if (msg.mapId) room.mapId = msg.mapId;
    if (msg.teamMode) room.teamMode = msg.teamMode;
    if (msg.roomName) room.name = msg.roomName.trim().slice(0, 24) || room.name;
    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  private handleStartMatch(client: TransportClient): void {
    const room = this.getRoomAndHostCheck(client, true);
    if (!room || room.phase !== 'lobby') return;

    const occupied = room.slots.filter((s) => s.kind !== 'open');
    if (occupied.length < 2) {
      client.send({
        type: 'error',
        code: 'NEED_MORE_PLAYERS',
        message: '최소 2명(사람 또는 AI) 이상이어야 게임을 시작할 수 있습니다.',
      });
      return;
    }

    if (room.teamMode !== 'ffa') {
      const activeTeams = new Set(occupied.map((s) => s.team % this.teamLimit(room.teamMode)));
      if (activeTeams.size < 2) {
        client.send({
          type: 'error',
          code: 'NEED_TWO_TEAMS',
          message: '팀전에서는 최소 2개 팀 이상에 플레이어가 배치되어야 합니다.',
        });
        return;
      }
    }

    const configs: CombatantConfig[] = occupied.map((s, idx) => ({
      slotIndex: idx,
      id: s.playerId ?? `ai_${s.slotIndex}`,
      name: s.name,
      kind: s.kind === 'human' ? 'human' : 'ai',
      aiDifficulty: s.aiDifficulty,
      tankId: s.tankId,
      team: s.team,
      color:
        room.teamMode === 'ffa'
          ? SLOT_COLORS[idx % SLOT_COLORS.length]
          : TEAM_COLORS[(s.team % this.teamLimit(room.teamMode)) % TEAM_COLORS.length],
    }));

    const seed = Math.floor(Math.random() * 0x7fffffff) + 1;
    room.match = new FortressMatch({
      seed,
      mapId: room.mapId,
      teamMode: room.teamMode,
      combatants: configs,
    });
    room.phase = 'battle';
    room.resolveUntilMs = Date.now() + Math.round(800 * this.animationDelayScale);

    this.broadcastRoomState(room);
    this.broadcastRoomList();
    this.scheduleAiIfNeeded(room);
  }

  private teamLimit(mode: TeamMode): number {
    if (mode === 'teams2') return 2;
    if (mode === 'teams3') return 3;
    if (mode === 'teams4') return 4;
    return 8;
  }

  private handleReturnToLobby(client: TransportClient): void {
    const room = this.getRoomAndHostCheck(client, true);
    if (!room) return;
    if (room.aiActionTimer) {
      clearTimeout(room.aiActionTimer);
      room.aiActionTimer = null;
    }
    if (room.liveStepTimer) {
      clearInterval(room.liveStepTimer);
      room.liveStepTimer = null;
    }
    room.phase = 'lobby';
    room.match = null;
    for (const s of room.slots) {
      if (s.kind === 'human') {
        s.ready = s.playerId === room.hostPlayerId;
      }
    }
    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  private getActiveCombatantSlot(client: TransportClient, room: InternalRoom) {
    if (room.phase !== 'battle' || !room.match || room.match.phase !== 'aiming') return null;
    if (Date.now() < room.resolveUntilMs) return null;
    const active = room.match.getActiveCombatant();
    if (!active || active.kind !== 'human' || active.id !== client.id) return null;
    return active;
  }

  private handleBattleMove(client: TransportClient, dir: -1 | 1, dtSec: number): void {
    const room = this.getRoomAndHostCheck(client, false);
    if (!room || !room.match) return;
    const active = this.getActiveCombatantSlot(client, room);
    if (!active) return;

    const ok = room.match.moveActiveTank(active.slotIndex, dir, dtSec);
    if (!ok) return;

    this.broadcastToRoom(room, {
      type: 'tank_moved',
      slotIndex: active.slotIndex,
      x: active.x,
      y: active.y,
      facing: active.facing,
      fuel: active.fuel,
      slopeDeg: active.slopeDeg,
      alive: active.alive,
      deathReason: active.deathReason,
      winnerTeam: room.match.winnerTeam,
      winnerLabel: room.match.winnerLabel,
    });

    if (!active.alive || room.match.phase === 'gameover') {
      this.broadcastRoomState(room);
    }
  }

  private handleBattleAim(
    client: TransportClient,
    msg: Extract<ClientMessage, { type: 'battle_aim' }>,
  ): void {
    const room = this.getRoomAndHostCheck(client, false);
    if (!room || room.phase !== 'battle' || !room.match || room.match.phase === 'gameover') return;
    const myCombatant = room.match.combatants.find((c) => c.kind === 'human' && c.id === client.id);
    if (!myCombatant || !myCombatant.alive) return;

    const ok = room.match.setAim(myCombatant.slotIndex, {
      facing: msg.facing,
      aimAngleDeg: msg.aimAngleDeg,
      weaponSlot: msg.weaponSlot,
    });
    if (!ok) return;

    this.broadcastToRoom(room, {
      type: 'aim_updated',
      slotIndex: myCombatant.slotIndex,
      facing: myCombatant.facing,
      aimAngleDeg: myCombatant.aimAngleDeg,
      weaponSlot: myCombatant.selectedWeapon,
    });
  }

  private handleBattleItem(client: TransportClient, itemId: Parameters<FortressMatch['useItem']>[1]): void {
    const room = this.getRoomAndHostCheck(client, false);
    if (!room || !room.match) return;
    const active = this.getActiveCombatantSlot(client, room);
    if (!active) return;

    const res = room.match.useItem(active.slotIndex, itemId);
    if (!res.ok) return;

    this.broadcastToRoom(room, {
      type: 'item_used',
      slotIndex: active.slotIndex,
      itemId,
      hp: active.hp,
      delay: active.delay,
    });
    this.broadcastRoomState(room);
  }

  private handleBattleFire(
    client: TransportClient,
    msg: Extract<ClientMessage, { type: 'battle_fire' }>,
  ): void {
    const room = this.getRoomAndHostCheck(client, false);
    if (!room || !room.match) return;
    const active = this.getActiveCombatantSlot(client, room);
    if (!active) return;

    this.startLiveOrFastFire(room, active.slotIndex, {
      power: msg.power,
      angleDeg: msg.angleDeg,
      facing: msg.facing,
      weaponSlot: msg.weaponSlot,
    });
  }

  private handleBattlePass(client: TransportClient): void {
    const room = this.getRoomAndHostCheck(client, false);
    if (!room || !room.match) return;
    const active = this.getActiveCombatantSlot(client, room);
    if (!active) return;

    this.startLiveOrFastPass(room, active.slotIndex);
  }

  private startLiveOrFastFire(
    room: InternalRoom,
    slotIndex: number,
    params: { power: number; angleDeg: number; facing: 1 | -1; weaponSlot: 1 | 2 },
  ): void {
    if (!room.match) return;
    if (this.animationDelayScale <= 0.1) {
      const resolution = room.match.fireActiveTank(slotIndex, params);
      if (resolution) this.afterTurnResolution(room, resolution);
      return;
    }

    const started = room.match.beginFire(slotIndex, params);
    if (!started) return;

    this.broadcastToRoom(room, { type: 'turn_launched', ...started.launch });
    this.driveLiveMatchSimulation(room);
  }

  private startLiveOrFastPass(room: InternalRoom, slotIndex: number): void {
    if (!room.match) return;
    if (this.animationDelayScale <= 0.1) {
      const resolution = room.match.passTurn(slotIndex);
      if (resolution) this.afterTurnResolution(room, resolution);
      return;
    }

    const started = room.match.beginPassTurn(slotIndex);
    if (!started) return;

    this.broadcastToRoom(room, { type: 'turn_launched', ...started.launch });
    this.driveLiveMatchSimulation(room);
  }

  private driveLiveMatchSimulation(room: InternalRoom): void {
    if (room.liveStepTimer) {
      clearInterval(room.liveStepTimer);
      room.liveStepTimer = null;
    }
    room.resolveUntilMs = Date.now() + 20000;
    let lastTickMs = Date.now();

    room.liveStepTimer = setInterval(() => {
      if (!room.match || room.phase !== 'battle' || room.match.phase !== 'resolving') {
        if (room.liveStepTimer) {
          clearInterval(room.liveStepTimer);
          room.liveStepTimer = null;
        }
        return;
      }
      const now = Date.now();
      const dtSec = Math.min(0.05, Math.max(SIM_DT, (now - lastTickMs) / 1000));
      lastTickMs = now;
      const stepRes = room.match.stepSimulation(dtSec);
      if (stepRes.turnFinished && stepRes.resolution) {
        if (room.liveStepTimer) {
          clearInterval(room.liveStepTimer);
          room.liveStepTimer = null;
        }
        room.resolveUntilMs = Date.now() + 120;
        this.broadcastToRoom(room, {
          type: 'turn_resolved',
          resolution: stepRes.resolution,
          state: this.serializeRoom(room),
        });
        this.scheduleAiIfNeeded(room);
      }
    }, 16);
    room.liveStepTimer.unref?.();
  }

  private afterTurnResolution(room: InternalRoom, resolution: TurnResolution): void {
    room.resolveUntilMs = Date.now() + Math.round(150 * this.animationDelayScale);

    this.broadcastToRoom(room, {
      type: 'turn_resolved',
      resolution,
      state: this.serializeRoom(room),
    });

    this.scheduleAiIfNeeded(room);
  }

  private scheduleAiIfNeeded(room: InternalRoom): void {
    if (room.aiActionTimer) {
      clearTimeout(room.aiActionTimer);
      room.aiActionTimer = null;
    }
    if (room.phase !== 'battle' || !room.match || room.match.phase !== 'aiming') return;
    const active = room.match.getActiveCombatant();
    if (!active || active.kind !== 'ai') return;

    const waitMs = Math.max(
      80,
      room.resolveUntilMs - Date.now() + Math.round(650 * this.animationDelayScale),
    );
    room.aiActionTimer = setTimeout(() => {
      room.aiActionTimer = null;
      this.executeAiTurn(room);
    }, waitMs);
    room.aiActionTimer.unref?.();
  }

  private executeAiTurn(room: InternalRoom): void {
    if (room.phase !== 'battle' || !room.match || room.match.phase !== 'aiming') return;
    const active = room.match.getActiveCombatant();
    if (!active || active.kind !== 'ai') return;

    const plan = computeAiTurnPlan(room.match, active.slotIndex);
    if (plan.useItem) {
      room.match.useItem(active.slotIndex, plan.useItem);
    }
    if (plan.moveDir !== 0 && plan.moveSteps > 0) {
      for (let i = 0; i < plan.moveSteps; i++) {
        room.match.moveActiveTank(active.slotIndex, plan.moveDir, 0.05);
      }
    }
    if (room.match.checkWinner()) {
      this.broadcastRoomState(room);
      return;
    }

    this.startLiveOrFastFire(room, active.slotIndex, {
      power: plan.power,
      angleDeg: plan.angleDeg,
      facing: plan.facing,
      weaponSlot: plan.weaponSlot,
    });
  }

  private onSecondTick(): void {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.phase !== 'battle' || !room.match || room.match.phase !== 'aiming') continue;
      if (now < room.resolveUntilMs) continue;

      const active = room.match.getActiveCombatant();
      if (!active) continue;

      if (active.kind === 'human') {
        room.match.turnTimeLeftSec = Math.max(0, room.match.turnTimeLeftSec - 1);
        this.broadcastToRoom(room, {
          type: 'turn_timer',
          activeSlotIndex: active.slotIndex,
          timeLeftSec: room.match.turnTimeLeftSec,
        });
        if (room.match.turnTimeLeftSec <= 0) {
          room.match.turnTimeLeftSec = DEFAULT_TURN_SECONDS;
          this.startLiveOrFastPass(room, active.slotIndex);
        }
      }
    }
  }

  private handleChat(client: TransportClient, text: string): void {
    const room = this.getRoomAndHostCheck(client, false);
    if (!room) return;
    const clean = text.trim().slice(0, 120);
    if (!clean) return;
    const slot = room.slots.find((s) => s.playerId === client.id);
    const color = slot ? SLOT_COLORS[slot.slotIndex % SLOT_COLORS.length] : '#e2e8f0';
    this.broadcastToRoom(room, {
      type: 'chat_msg',
      sender: client.name,
      color,
      text: clean,
      ts: Date.now(),
    });
  }

  private serializeRoom(room: InternalRoom): RoomState {
    return {
      roomId: room.roomId,
      name: room.name,
      hostPlayerId: room.hostPlayerId,
      mapId: room.mapId,
      teamMode: room.teamMode,
      phase: room.phase,
      slots: room.slots.map((s) => ({ ...s })),
      match: room.match ? room.match.getSnapshot() : null,
    };
  }

  private broadcastToRoom(room: InternalRoom, msg: ServerMessage): void {
    for (const slot of room.slots) {
      if (slot.kind === 'human' && slot.playerId && slot.connected) {
        this.clients.get(slot.playerId)?.send(msg);
      }
    }
  }

  private broadcastRoomState(room: InternalRoom): void {
    this.broadcastToRoom(room, {
      type: 'room_state',
      state: this.serializeRoom(room),
    });
  }

  private broadcastRoomList(): void {
    const rooms = this.listRooms();
    for (const c of this.clients.values()) {
      if (!c.roomId) {
        c.send({ type: 'room_list', rooms });
      }
    }
  }
}
