import type {
  AiDifficulty,
  ItemId,
  MapId,
  MatchStateSnapshot,
  TankId,
  TeamMode,
  TurnLaunchPayload,
  TurnResolution,
  WeaponSlot,
} from './types.js';

export const DEFAULT_SERVER_PORT = 3847;
export const MAX_ROOM_SLOTS = 8;

export interface LobbySlot {
  slotIndex: number;
  kind: 'open' | 'human' | 'ai';
  playerId?: string;
  name: string;
  tankId: TankId;
  team: number;
  aiDifficulty: AiDifficulty;
  ready: boolean;
  connected: boolean;
}

export interface RoomSummary {
  roomId: string;
  name: string;
  hostName: string;
  mapId: MapId;
  teamMode: TeamMode;
  phase: 'lobby' | 'battle';
  humanCount: number;
  aiCount: number;
  maxSlots: number;
}

export interface RoomState {
  roomId: string;
  name: string;
  hostPlayerId: string;
  mapId: MapId;
  teamMode: TeamMode;
  phase: 'lobby' | 'battle';
  slots: LobbySlot[];
  match: MatchStateSnapshot | null;
}

export interface ServerInfo {
  port: number;
  tailscaleIps: string[];
  lanIps: string[];
  wsUrls: string[];
}

export type ClientMessage =
  | { type: 'hello'; playerName: string; clientToken?: string }
  | { type: 'list_rooms' }
  | { type: 'create_room'; roomName?: string; mapId?: MapId; teamMode?: TeamMode; tankId?: TankId }
  | { type: 'join_room'; roomId: string; tankId?: TankId }
  | { type: 'leave_room' }
  | {
      type: 'set_slot_ai';
      slotIndex: number;
      action: 'add' | 'remove' | 'cycle_diff' | 'set_tank' | 'set_team';
      aiDifficulty?: AiDifficulty;
      tankId?: TankId;
      team?: number;
    }
  | { type: 'update_my_slot'; tankId?: TankId; team?: number; ready?: boolean; name?: string }
  | { type: 'update_room_settings'; mapId?: MapId; teamMode?: TeamMode; roomName?: string }
  | { type: 'start_match' }
  | { type: 'return_to_lobby' }
  | { type: 'battle_move'; dir: -1 | 1; dtSec: number }
  | { type: 'battle_aim'; facing?: 1 | -1; aimAngleDeg?: number; weaponSlot?: WeaponSlot }
  | { type: 'battle_item'; itemId: ItemId }
  | { type: 'battle_fire'; power: number; angleDeg: number; facing: 1 | -1; weaponSlot: WeaponSlot }
  | { type: 'battle_pass' }
  | { type: 'chat'; text: string }
  | { type: 'ping'; ts: number };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; clientToken: string; serverInfo: ServerInfo }
  | { type: 'room_list'; rooms: RoomSummary[] }
  | { type: 'room_joined'; roomId: string; myPlayerId: string; mySlotIndex: number; state: RoomState }
  | { type: 'room_left' }
  | { type: 'room_state'; state: RoomState }
  | {
      type: 'tank_moved';
      slotIndex: number;
      x: number;
      y: number;
      facing: 1 | -1;
      fuel: number;
      slopeDeg: number;
      alive: boolean;
      deathReason?: 'hp' | 'bungee';
      winnerTeam: number | null;
      winnerLabel: string | null;
    }
  | { type: 'aim_updated'; slotIndex: number; facing: 1 | -1; aimAngleDeg: number; weaponSlot: WeaponSlot }
  | { type: 'item_used'; slotIndex: number; itemId: ItemId; hp: number; delay: number }
  | ({ type: 'turn_launched' } & TurnLaunchPayload)
  | { type: 'turn_resolved'; resolution: TurnResolution; state: RoomState }
  | { type: 'turn_timer'; activeSlotIndex: number | null; timeLeftSec: number }
  | { type: 'chat_msg'; sender: string; color: string; text: string; ts: number }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; ts: number };
