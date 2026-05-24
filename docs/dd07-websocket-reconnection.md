### Deep Dive 7: WebSocket Reconnection with Socket.io

The WebSocket connection is the lifeline between the operator's browser and the live data. Naive reconnection causes either thundering herds (all clients reconnect simultaneously after server restart) or long stale periods (aggressive backoff).

**Socket.io configuration:**

```ts
// Server: server.ts (custom Next.js server)
import { Server } from 'socket.io';

const io = new Server(httpServer, {
  cors: { origin: process.env.FRONTEND_URL },
  // Ping every 25s, timeout after 20s of no response
  pingInterval: 25000,
  pingTimeout: 20000,
});

io.use(async (socket, next) => {
  // Authenticate on connection using the session cookie or token
  const token = socket.handshake.auth.token;
  const session = await validateSession(token);
  if (!session) return next(new Error('Unauthorized'));
  socket.data.user = session.user;
  next();
});

io.on('connection', (socket) => {
  socket.on('subscribe', async (displayId: string) => {
    socket.join(`display:${displayId}`);

    // Immediately send current values for all tags on this display
    const currentValues = await getCurrentDisplayValues(displayId);
    socket.emit('batch_update', currentValues);
  });

  socket.on('unsubscribe', (displayId: string) => {
    socket.leave(`display:${displayId}`);
  });

  socket.on('open_detail', async (tagId: string) => {
    socket.join(`detail:${tagId}`);
    const params = await getCurrentParamValues(tagId);
    socket.emit('param_batch', { tagId, params });
  });

  socket.on('close_detail', (tagId: string) => {
    socket.leave(`detail:${tagId}`);
    cleanupDetailSubscriptions(tagId, socket);
  });
});

// Broadcasting: use Socket.io rooms for efficient fan-out
function broadcastTagUpdate(tagId: string, displayId: string, data: TagUpdate) {
  io.to(`display:${displayId}`).emit('tag_update', { tagId, ...data });
}
```

```ts
// Client: hooks/useSocket.ts
import { io } from 'socket.io-client';

const socket = io(process.env.NEXT_PUBLIC_WS_URL, {
  // Reconnection with exponential backoff
  reconnection: true,
  reconnectionDelay: 1000,        // Start at 1 second
  reconnectionDelayMax: 5000,     // Cap at 5 seconds
  randomizationFactor: 0.3,       // 30% jitter to prevent thundering herd
  reconnectionAttempts: Infinity,  // Never stop trying

  // Auth
  auth: { token: getSessionToken() },

  // Transport: start with WebSocket, fall back to polling if blocked
  transports: ['websocket', 'polling'],
});

// On reconnect, re-subscribe to the current display
socket.on('connect', () => {
  const currentDisplayId = getCurrentDisplayId();
  if (currentDisplayId) {
    socket.emit('subscribe', currentDisplayId);
  }
  // Re-open detail panel if one was open
  const currentDetailTagId = getCurrentDetailTagId();
  if (currentDetailTagId) {
    socket.emit('open_detail', currentDetailTagId);
  }
});
```

**Connection status indicator in the UI:**

```tsx
function ConnectionStatus() {
  const { isConnected, isReconnecting } = useSocket();

  // ISA-101: no green/red for normal/abnormal (colorblind accessibility).
  // Blue = active/normal, muted yellow = warning, gray = disconnected.
  if (isConnected) return <div className="w-2 h-2 rounded-full bg-blue-500" title="Connected" />;
  if (isReconnecting) return <div className="w-2 h-2 rounded-full bg-yellow-600 animate-pulse" title="Reconnecting..." />;
  return <div className="w-2 h-2 rounded-full bg-gray-500" title="Disconnected" />;
}
```

This goes in the display header bar — small, always visible, never intrusive.
