import {
  DEFAULT_SERVER_PORT,
  type ClientMessage,
  type RoomState,
  type RoomSummary,
  type ServerInfo,
  type ServerMessage,
} from '../engine/protocol';

export const DEFAULT_PC_TAILSCALE_URL = `ws://100.124.217.42:${DEFAULT_SERVER_PORT}`;

const STORAGE_SERVER_KEY = 'fortress_clash_server_url';
const STORAGE_NICK_KEY = 'fortress_clash_nickname';
const STORAGE_TOKEN_KEY = 'fortress_clash_client_token';

export function getInitialServerUrl(): string {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem(STORAGE_SERVER_KEY);
    if (saved) return saved;
    // If opened directly in browser served from PC server (http://<host>:3847), connect to same host!
    const proto = window.location.protocol;
    const host = window.location.hostname;
    if ((proto === 'http:' || proto === 'https:') && host && host !== 'localhost' && !window.location.port.startsWith('517')) {
      const wsProto = proto === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${window.location.host}`;
    }
  }
  return DEFAULT_PC_TAILSCALE_URL;
}

export function normalizeWsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_PC_TAILSCALE_URL;
  if (trimmed.startsWith('ws://') || trimmed.startsWith('wss://')) return trimmed;
  if (trimmed.startsWith('http://')) return `ws://${trimmed.slice(7)}`;
  if (trimmed.startsWith('https://')) return `wss://${trimmed.slice(8)}`;
  if (trimmed.includes(':')) return `ws://${trimmed}`;
  return `ws://${trimmed}:${DEFAULT_SERVER_PORT}`;
}

export function getSavedNickname(): string {
  if (typeof window === 'undefined') return '사령관';
  return localStorage.getItem(STORAGE_NICK_KEY) || `사령관_${Math.floor(100 + Math.random() * 899)}`;
}

export function saveNickname(name: string): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_NICK_KEY, name);
  }
}

export function saveServerUrl(url: string): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_SERVER_KEY, url);
  }
}

export type ClientEventListener = (msg: ServerMessage) => void;

export class FortressWsClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<ClientEventListener>();
  private statusListeners = new Set<(status: 'disconnected' | 'connecting' | 'connected') => void>();
  public status: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  public playerId: string | null = null;
  public serverInfo: ServerInfo | null = null;
  public rooms: RoomSummary[] = [];
  public currentRoom: RoomState | null = null;
  public mySlotIndex: number | null = null;
  private pingTimer: number | null = null;
  public rttMs: number | null = null;

  public onMessage(fn: ClientEventListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public onStatus(fn: (status: 'disconnected' | 'connecting' | 'connected') => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private setStatus(next: 'disconnected' | 'connecting' | 'connected'): void {
    this.status = next;
    for (const fn of this.statusListeners) fn(next);
  }

  public connect(rawUrl: string, playerName: string): Promise<void> {
    this.disconnect();
    const url = normalizeWsUrl(rawUrl);
    saveServerUrl(url);
    saveNickname(playerName);
    this.setStatus('connecting');

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          this.setStatus('disconnected');
          reject(new Error('서버 응답 시간이 초과되었습니다. PC 서버 실행 및 주소를 확인하세요.'));
        }
      }, 6000);

      ws.onopen = () => {
        const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY) ?? undefined;
        this.send({ type: 'hello', playerName, clientToken: savedToken });
        this.startPing();
      };

      ws.onmessage = (evt) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(evt.data)) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'welcome') {
          this.playerId = msg.playerId;
          this.serverInfo = msg.serverInfo;
          localStorage.setItem(STORAGE_TOKEN_KEY, msg.clientToken);
          this.setStatus('connected');
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            resolve();
          }
        } else if (msg.type === 'pong') {
          this.rttMs = Math.max(1, Date.now() - msg.ts);
        } else if (msg.type === 'room_list') {
          this.rooms = msg.rooms;
        } else if (msg.type === 'room_joined') {
          this.currentRoom = msg.state;
          this.mySlotIndex = msg.mySlotIndex;
        } else if (msg.type === 'room_left') {
          this.currentRoom = null;
          this.mySlotIndex = null;
        } else if (msg.type === 'room_state') {
          this.currentRoom = msg.state;
          const mySlot = msg.state.slots.find((s) => s.playerId === this.playerId);
          this.mySlotIndex = mySlot ? mySlot.slotIndex : this.mySlotIndex;
        } else if (msg.type === 'turn_resolved') {
          this.currentRoom = msg.state;
        }

        for (const fn of this.listeners) fn(msg);
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          this.setStatus('disconnected');
          reject(new Error('PC 서버에 연결할 수 없습니다. 방화벽/Tailscale/주소를 확인하세요.'));
        }
      };

      ws.onclose = () => {
        this.stopPing();
        if (this.ws === ws) {
          this.ws = null;
          this.setStatus('disconnected');
        }
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error('서버와의 연결이 종료되었습니다.'));
        }
      };
    });
  }

  public disconnect(): void {
    this.stopPing();
    if (this.ws) {
      const target = this.ws;
      this.ws = null;
      target.close();
    }
    this.currentRoom = null;
    this.mySlotIndex = null;
    this.playerId = null;
    this.setStatus('disconnected');
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', ts: Date.now() });
    }, 5000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
