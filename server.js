const express = require('express');
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const PORT = process.env.PORT || 3000;
const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const SAVE_FILE = path.join(__dirname, 'data', 'boards.json');
const rooms = new Map();

function ensureDataDir() {
  fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
}

function loadRooms() {
  ensureDataDir();
  if (!fs.existsSync(SAVE_FILE)) {
    fs.writeFileSync(SAVE_FILE, JSON.stringify({}), 'utf8');
    return;
  }

  try {
    const raw = fs.readFileSync(SAVE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    Object.entries(parsed).forEach(([roomId, roomState]) => {
      rooms.set(roomId, {
        users: new Set(),
        strokes: Array.isArray(roomState.strokes) ? roomState.strokes : [],
        pdf: roomState.pdf || null
      });
    });
  } catch (err) {
    console.error('Failed to load board data:', err);
  }
}

function saveRooms() {
  const persisted = {};
  rooms.forEach((room, roomId) => {
    persisted[roomId] = {
      strokes: room.strokes,
      pdf: room.pdf
    };
  });

  fs.writeFile(SAVE_FILE, JSON.stringify(persisted, null, 2), (err) => {
    if (err) {
      console.error('Failed to save board data:', err);
    }
  });
}

function getOrCreateRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      users: new Set(),
      strokes: [],
      pdf: null
    });
  }
  return rooms.get(roomId);
}

function broadcastToRoom(roomId, payload, exceptSocket = null) {
  const room = rooms.get(roomId);
  if (!room) return;
  const message = JSON.stringify(payload);
  room.users.forEach((client) => {
    if (client !== exceptSocket && client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

loadRooms();

app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, 'public')));

wss.on('connection', (ws) => {
  ws.roomId = null;
  ws.userName = null;

  ws.on('message', (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (message.type === 'join') {
      const roomId = (message.roomId || 'main').trim().toLowerCase();
      const userName = (message.userName || 'Guest').trim().slice(0, 20);
      const room = getOrCreateRoom(roomId);

      if (room.users.size >= 3) {
        ws.send(JSON.stringify({
          type: 'error',
          message: 'Room is full (max 3 users).'
        }));
        ws.close();
        return;
      }

      ws.roomId = roomId;
      ws.userName = userName;
      room.users.add(ws);

      ws.send(JSON.stringify({
        type: 'init',
        roomId,
        strokes: room.strokes,
        pdf: room.pdf,
        users: Array.from(room.users).map((user) => user.userName).filter(Boolean)
      }));

      broadcastToRoom(roomId, {
        type: 'presence',
        users: Array.from(room.users).map((user) => user.userName).filter(Boolean)
      });

      return;
    }

    if (!ws.roomId) return;

    const room = rooms.get(ws.roomId);
    if (!room) return;

    if (message.type === 'stroke:add') {
      const stroke = {
        id: message.stroke.id,
        color: message.stroke.color,
        size: message.stroke.size,
        points: message.stroke.points,
        author: ws.userName,
        timestamp: Date.now()
      };
      room.strokes.push(stroke);
      if (room.strokes.length > 5000) room.strokes.shift();
      saveRooms();
      broadcastToRoom(ws.roomId, { type: 'stroke:add', stroke }, ws);
    }

    if (message.type === 'stroke:preview') {
      broadcastToRoom(ws.roomId, {
        type: 'stroke:preview',
        stroke: message.stroke,
        author: ws.userName
      }, ws);
    }

    if (message.type === 'board:clear') {
      room.strokes = [];
      saveRooms();
      broadcastToRoom(ws.roomId, { type: 'board:clear' });
      ws.send(JSON.stringify({ type: 'board:clear' }));
    }

    if (message.type === 'pdf:update') {
      room.pdf = message.pdf || null;
      saveRooms();
      broadcastToRoom(ws.roomId, { type: 'pdf:update', pdf: room.pdf });
      ws.send(JSON.stringify({ type: 'pdf:update', pdf: room.pdf }));
    }
  });

  ws.on('close', () => {
    if (!ws.roomId) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;
    room.users.delete(ws);

    broadcastToRoom(ws.roomId, {
      type: 'presence',
      users: Array.from(room.users).map((user) => user.userName).filter(Boolean)
    });
  });
});

server.listen(PORT, () => {
  console.log(`Whiteboard server running at http://localhost:${PORT}`);
});
