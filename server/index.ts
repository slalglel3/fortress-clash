import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { DEFAULT_SERVER_PORT, type ClientMessage, type ServerInfo } from '../src/engine/protocol.js';
import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function detectServerInfo(port: number): ServerInfo {
  const ifaces = os.networkInterfaces();
  const tailscaleIps: string[] = [];
  const lanIps: string[] = [];

  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (name.startsWith('tailscale') || addr.address.startsWith('100.')) {
        tailscaleIps.push(addr.address);
      } else {
        lanIps.push(addr.address);
      }
    }
  }

  const allIps = [...tailscaleIps, ...lanIps];
  const wsUrls = allIps.map((ip) => `ws://${ip}:${port}`);
  return { port, tailscaleIps, lanIps, wsUrls };
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

export function createFortressServer(options?: {
  port?: number;
  animationDelayScale?: number;
  tickIntervalMs?: number;
}) {
  const port = options?.port ?? Number(process.env.PORT || DEFAULT_SERVER_PORT);
  const serverInfo = detectServerInfo(port);
  const roomManager = new RoomManager({
    serverInfo,
    animationDelayScale: options?.animationDelayScale,
    tickIntervalMs: options?.tickIntervalMs,
  });

  // Resolve dist/ directory whether run from server/ (tsx) or dist-server/server/ (compiled)
  const candidates = [
    path.resolve(__dirname, '..', 'dist'),
    path.resolve(__dirname, '..', '..', 'dist'),
  ];
  const distDir = candidates.find((d) => fs.existsSync(path.join(d, 'index.html'))) ?? null;

  const httpServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (reqUrl.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: roomManager.getRoomCount(),
          clients: roomManager.getClientCount(),
        }),
      );
      return;
    }

    if (reqUrl.pathname === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(serverInfo));
      return;
    }

    if (distDir) {
      let relPath = decodeURIComponent(reqUrl.pathname);
      if (relPath === '/') relPath = '/index.html';
      const fullPath = path.normalize(path.join(distDir, relPath));
      if (fullPath.startsWith(distDir) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
        fs.createReadStream(fullPath).pipe(res);
        return;
      }
      // SPA fallback
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(indexHtml).pipe(res);
        return;
      }
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ name: 'Fortress Clash PC Server', status: 'running', ...serverInfo }));
  });

  const wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', (ws: WebSocket) => {
    const client = roomManager.registerClient((msg) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    });

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as ClientMessage;
        roomManager.handleMessage(client.id, parsed);
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(client.id);
    });
  });

  return {
    httpServer,
    wss,
    roomManager,
    serverInfo,
    start: () =>
      new Promise<number>((resolve) => {
        httpServer.listen(port, '0.0.0.0', () => {
          const addr = httpServer.address();
          const actualPort = typeof addr === 'object' && addr ? addr.port : port;
          const updated = detectServerInfo(actualPort);
          Object.assign(serverInfo, updated);
          roomManager.setServerInfo(updated);
          resolve(actualPort);
        });
      }),
    close: () =>
      new Promise<void>((resolve) => {
        roomManager.destroy();
        for (const wsClient of wss.clients) {
          wsClient.terminate();
        }
        wss.close(() => {
          httpServer.closeAllConnections?.();
          httpServer.close(() => resolve());
        });
      }),
  };
}

// Run directly when executed as entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  const srv = createFortressServer();
  srv.start().then((actualPort) => {
    const info = detectServerInfo(actualPort);
    console.log('======================================================');
    console.log('  Fortress Clash PC Multiplayer Server Running!');
    console.log(`  Port: ${actualPort}`);
    if (info.tailscaleIps.length > 0) {
      console.log(`  Tailscale WS  (Mobile APK): ws://${info.tailscaleIps[0]}:${actualPort}`);
      console.log(`  Tailscale Web (Browser)   : http://${info.tailscaleIps[0]}:${actualPort}`);
    }
    for (const ip of info.lanIps) {
      console.log(`  Local/LAN WS              : ws://${ip}:${actualPort}`);
    }
    console.log('======================================================');
  });
}
