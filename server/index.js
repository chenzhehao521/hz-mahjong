'use strict';
/**
 * 杭州麻将 · 单房间联机服务器
 * - 同时提供静态网页 + WebSocket
 * - 全服只有 1 个房间，最多 4 人，空位开局后由房主人机补位
 * - 房主浏览器跑牌局逻辑，服务器只做房间与消息转发
 */
const path = require('path');
const http = require('http');
const os = require('os');
const express = require('express');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, '..');

const app = express();
app.use((req, res, next) => {
  const p = req.path || '';
  if (p.includes('node_modules') || p.startsWith('/server') || p.startsWith('/.git')) {
    return res.status(404).end();
  }
  next();
});
app.use(express.static(ROOT));
app.get('/', (_req, res) => res.redirect('/hangzhou-mahjong.html?online=1'));
function shareLinks() {
  const links = [];
  const ifs = os.networkInterfaces();
  for (const list of Object.values(ifs)) {
    for (const item of list || []) {
      const v4 = item.family === 'IPv4' || item.family === 4;
      if (v4 && !item.internal) {
        links.push(`http://${item.address}:${PORT}/hangzhou-mahjong.html?online=1`);
      }
    }
  }
  return links;
}
app.get('/health', (_req, res) => res.json({ ok: true, room: snapshot() }));
app.get('/api/share', (req, res) => {
  const ext = (process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
  const host = req.get('host') || '';
  const localish = !host || /^(127\.|localhost|192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host);
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const publicUrl = ext
    ? `${ext}/hangzhou-mahjong.html?online=1`
    : (!localish ? `${proto}://${host}/hangzhou-mahjong.html?online=1` : null);
  res.json({
    local: `http://127.0.0.1:${PORT}/hangzhou-mahjong.html?online=1`,
    lan: shareLinks(),
    public: publicUrl
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

let seq = 1;
/** @type {{id:string,name:string,seat:number,isHost:boolean,ws:import('ws').WebSocket}[]} */
const players = [];
let started = false;

function snapshot() {
  return {
    started,
    players: players.map(p => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      isHost: p.isHost
    })),
    emptySeats: [0, 1, 2, 3].filter(s => !players.some(p => p.seat === s))
  };
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(msg, exceptId) {
  const raw = JSON.stringify(msg);
  for (const p of players) {
    if (exceptId && p.id === exceptId) continue;
    if (p.ws.readyState === 1) p.ws.send(raw);
  }
}

function broadcastRoom() {
  broadcast({ type: 'room', room: snapshot() });
}

function assignSeat() {
  for (let s = 0; s < 4; s++) {
    if (!players.some(p => p.seat === s)) return s;
  }
  return -1;
}

function removePlayer(id) {
  const idx = players.findIndex(p => p.id === id);
  if (idx < 0) return;
  const [gone] = players.splice(idx, 1);
  try { gone.ws.close(); } catch (_) {}

  if (!players.length) {
    started = false;
    return;
  }
  if (gone.isHost || gone.seat === 0) {
    // 房主离开：整桌回大厅，避免座位 0 引擎无人主持
    started = false;
    for (const p of players) {
      send(p.ws, { type: 'toast', text: '房主离开，房间已重置，请重新加入' });
    }
    // 清场，让大家重连更干净
    const left = players.splice(0, players.length);
    for (const p of left) try { p.ws.close(); } catch (_) {}
    return;
  }
  // 开局后有人掉线：该座位后续当人机（由房主客户端处理）
  if (started) {
    broadcast({ type: 'peer-left', seat: gone.seat });
  }
  broadcastRoom();
  broadcast({ type: 'toast', text: `${gone.name} 离开了 · 该座位改为人机` });
}

wss.on('connection', ws => {
  let me = null;

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }

    if (msg.type === 'join') {
      if (me) return;
      if (players.length >= 4) {
        send(ws, { type: 'error', text: '房间已满（最多4人）' });
        return;
      }
      if (started) {
        send(ws, { type: 'error', text: '牌局已开始，请等本副结束后再进' });
        return;
      }
      // 房主固定座位 0（牌局引擎以 0 为本地玩家）；其余人坐 1/2/3
      const finalSeat = players.length === 0
        ? 0
        : [1, 2, 3].find(s => !players.some(p => p.seat === s));
      if (finalSeat === undefined) {
        send(ws, { type: 'error', text: '房间已满' });
        return;
      }
      const name = String(msg.name || '').trim().slice(0, 8) || `玩家${seq}`;
      me = {
        id: 'p' + seq++,
        name,
        seat: finalSeat,
        isHost: players.length === 0,
        ws
      };
      players.push(me);
      send(ws, { type: 'you', id: me.id, seat: me.seat, isHost: me.isHost });
      broadcastRoom();
      broadcast({ type: 'toast', text: `${me.name} 加入 · 座位${me.seat + 1}` });
      return;
    }

    if (!me) {
      send(ws, { type: 'error', text: '请先加入房间' });
      return;
    }

    if (msg.type === 'start') {
      if (!me.isHost) {
        send(ws, { type: 'error', text: '只有房主可以开始' });
        return;
      }
      if (players.length < 1) return;
      started = true;
      const humanSeats = players.map(p => p.seat).sort((a, b) => a - b);
      broadcast({
        type: 'start',
        room: snapshot(),
        humanSeats,
        hostId: players.find(p => p.isHost)?.id
      });
      return;
    }

    if (msg.type === 'reset') {
      if (!me.isHost) return;
      started = false;
      broadcastRoom();
      broadcast({ type: 'toast', text: '房主已重置房间，可重新开始' });
      return;
    }

    // 房主同步状态 → 转给其他人
    if (msg.type === 'state') {
      if (!me.isHost) return;
      broadcast({ type: 'state', view: msg.view }, me.id);
      return;
    }

    // 客人操作 → 转给房主
    if (msg.type === 'action') {
      const host = players.find(p => p.isHost);
      if (!host) return;
      send(host.ws, {
        type: 'action',
        fromId: me.id,
        seat: me.seat,
        action: msg.action
      });
      return;
    }

    if (msg.type === 'ping') {
      send(ws, { type: 'pong' });
    }
  });

  ws.on('close', () => {
    if (me) removePlayer(me.id);
  });
});

server.listen(PORT, () => {
  console.log(`杭州麻将联机已启动`);
  console.log(`本机打开: http://127.0.0.1:${PORT}/hangzhou-mahjong.html`);
  console.log(`WebSocket: ws://127.0.0.1:${PORT}/ws`);
});
