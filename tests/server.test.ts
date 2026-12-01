import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createFortressServer } from '../server/index.js';
import type { ClientMessage, ServerMessage } from '../src/engine/protocol.js';

function connectClient(url: string): Promise<{
  ws: WebSocket;
  queue: ServerMessage[];
  send: (msg: ClientMessage) => void;
  nextOfType: <T extends ServerMessage['type']>(
    type: T,
    timeoutMs?: number,
  ) => Promise<Extract<ServerMessage, { type: T }>>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue: ServerMessage[] = [];
    const waiters: Array<{
      type: ServerMessage['type'];
      resolve: (m: ServerMessage) => void;
    }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerMessage;
      const idx = waiters.findIndex((w) => w.type === msg.type);
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        queue,
        send: (msg: ClientMessage) => ws.send(JSON.stringify(msg)),
        nextOfType: <T extends ServerMessage['type']>(type: T, timeoutMs = 4000) => {
          const existingIdx = queue.findIndex((m) => m.type === type);
          if (existingIdx >= 0) {
            const [m] = queue.splice(existingIdx, 1);
            return Promise.resolve(m as Extract<ServerMessage, { type: T }>);
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error(`Timeout waiting for ${type}`)), timeoutMs);
            waiters.push({
              type,
              resolve: (m) => {
                clearTimeout(timer);
                res(m as Extract<ServerMessage, { type: T }>);
              },
            });
          });
        },
      });
    });
    ws.on('error', reject);
  });
}

describe('PC Multiplayer WebSocket Server (Human vs Human vs AI, up to 8 slots)', () => {
  let activeServer: ReturnType<typeof createFortressServer> | null = null;

  afterEach(async () => {
    if (activeServer) {
      await activeServer.close();
      activeServer = null;
    }
  });

  it('hosts an 8-slot Human + Human + AI room and executes live turns + AI turns', async () => {
    activeServer = createFortressServer({
      port: 0,
      animationDelayScale: 0.01,
      tickIntervalMs: 250,
    });
    const port = await activeServer.start();
    const url = `ws://127.0.0.1:${port}`;

    const c1 = await connectClient(url);
    const c2 = await connectClient(url);

    c1.send({ type: 'hello', playerName: 'HostOne' });
    const w1 = await c1.nextOfType('welcome');
    expect(w1.serverInfo.port).toBe(port);

    c2.send({ type: 'hello', playerName: 'PhoneTwo' });
    const w2 = await c2.nextOfType('welcome');

    c1.send({ type: 'create_room', roomName: '8인 전장', mapId: 'sky_citadel', teamMode: 'teams2', tankId: 'gauss' });
    const joined1 = await c1.nextOfType('room_joined');
    expect(joined1.state.slots[0].kind).toBe('human');
    expect(joined1.state.slots[1].kind).toBe('ai');

    // Join second human into room
    c2.send({ type: 'join_room', roomId: joined1.roomId, tankId: 'venom' });
    const joined2 = await c2.nextOfType('room_joined');
    expect(joined2.mySlotIndex).toBe(2);

    // Host fills remaining 5 slots with AI so total = 2 Humans + 6 AI = 8 combatants
    for (let s = 3; s < 8; s++) {
      c1.send({
        type: 'set_slot_ai',
        slotIndex: s,
        action: 'add',
        aiDifficulty: 'hard',
        team: s % 2,
      });
    }

    // Wait for room_state reflecting all 8 occupied slots
    let latestState = joined2.state;
    for (let i = 0; i < 6; i++) {
      const rs = await c1.nextOfType('room_state');
      latestState = rs.state;
      if (latestState.slots.every((s) => s.kind !== 'open')) break;
    }
    expect(latestState.slots.filter((s) => s.kind === 'human')).toHaveLength(2);
    expect(latestState.slots.filter((s) => s.kind === 'ai')).toHaveLength(6);

    // Start 8-player match
    c1.send({ type: 'start_match' });
    let battleState = (await c1.nextOfType('room_state')).state;
    while (battleState.phase !== 'battle') {
      battleState = (await c1.nextOfType('room_state')).state;
    }
    expect(battleState.match).not.toBeNull();
    expect(battleState.match!.combatants).toHaveLength(8);

    // Whoever's turn it is first: if human, fire! If AI, wait for AI turn_resolved automatically!
    const firstActive = battleState.match!.combatants.find(
      (c) => c.slotIndex === battleState.match!.activeSlotIndex,
    )!;
    if (firstActive.kind === 'human') {
      const shooterClient = firstActive.id === w1.playerId ? c1 : c2;
      shooterClient.send({
        type: 'battle_fire',
        power: 58,
        angleDeg: 45,
        facing: firstActive.facing,
        weaponSlot: 1,
      });
    }

    const turnResolved = await c2.nextOfType('turn_resolved', 5000);
    expect(turnResolved.resolution.turnNumber).toBe(1);
    expect(turnResolved.state.match!.turnNumber).toBe(2);

    // Test reconnect by clientToken for c2
    c2.ws.close();
    const c2Re = await connectClient(url);
    c2Re.send({ type: 'hello', playerName: 'PhoneTwo', clientToken: w2.clientToken });
    const reJoined = await c2Re.nextOfType('room_joined', 4000);
    expect(reJoined.roomId).toBe(joined1.roomId);
    expect(reJoined.mySlotIndex).toBe(2);

    c1.ws.close();
    c2Re.ws.close();
  });
});
