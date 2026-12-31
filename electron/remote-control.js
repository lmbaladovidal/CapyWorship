/**
 * CapyWorship - Local Remote Control Manager (Auth PIN + Rate Limiter + RFC 6455 WebSocket)
 *
 * Implementación 100% nativa en Node.js (sin dependencias externas):
 * - PIN de 4 dígitos generado aleatoriamente al iniciar (o configurable desde la cabina).
 * - Tokens efímeros en memoria (nunca persistidos en disco).
 * - Rate-limiting por IP en POST /api/remote/auth (máx. 5 intentos por minuto).
 * - Servidor WebSocket RFC 6455 liviano con heartbeat ping/pong y desconexión inmediata desde cabina.
 */
const crypto = require('crypto');
const { validateRemoteIncomingMessage } = require('./contracts/runtime-schemas');

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const DEFAULT_MAX_AUTH_ATTEMPTS = 5;
const DEFAULT_RATE_WINDOW_MS = 60 * 1000;
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;

const ALLOWED_COMMANDS = new Set([
  'nextSlide',
  'prevSlide',
  'clearText',
  'blackout',
  'selectDeck'
]);

function generateRandomPin() {
  return String(crypto.randomInt(0, 10000)).padStart(4, '0');
}

function normalizePin(raw) {
  const cleaned = String(raw || '').replace(/\D/g, '');
  if (cleaned.length !== 4) return null;
  return cleaned;
}

function normalizeClientIp(addr) {
  const raw = String(addr || '').trim();
  if (!raw) return 'unknown';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

function encodeWsFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload || ''), 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  return Buffer.concat([header, data]);
}

function encodeWsCloseFrame(code = 1000, reason = '') {
  const reasonBuf = Buffer.from(String(reason || ''), 'utf8').subarray(0, 120);
  const body = Buffer.alloc(2 + reasonBuf.length);
  body.writeUInt16BE(code, 0);
  reasonBuf.copy(body, 2);
  return encodeWsFrame(body, 0x8);
}

class RemoteControlManager {
  constructor({
    initialPin = null,
    maxAuthAttempts = DEFAULT_MAX_AUTH_ATTEMPTS,
    rateWindowMs = DEFAULT_RATE_WINDOW_MS,
    onCommand = () => {},
    onClientsChanged = () => {}
  } = {}) {
    this.pin = normalizePin(initialPin) || generateRandomPin();
    this.maxAuthAttempts = maxAuthAttempts;
    this.rateWindowMs = rateWindowMs;
    this.onCommand = onCommand;
    this.onClientsChanged = onClientsChanged;
    this.stats = { invalidMessagesDropped: 0 };

    // Tokens efímeros en memoria (Map<token, { ip, createdAt }>)
    this.tokens = new Map();
    // Intentos de auth por IP (Map<ip, number[]>)
    this.authAttemptsByIp = new Map();
    // Clientes WebSocket autenticados (Set<{ socket, token, ip, buffer }>)
    this.clients = new Set();

    this.lastState = null;
    this.catalog = { sessionName: '', items: [], activeDeckId: null };
  }

  getPin() {
    return this.pin;
  }

  getClientCount() {
    return this.clients.size;
  }

  setPin(newPin) {
    const normalized = normalizePin(newPin);
    if (!normalized) {
      throw new Error('El PIN debe tener exactamente 4 dígitos numéricos.');
    }
    this.pin = normalized;
    this.disconnectAll(4001, 'PIN actualizado por la cabina');
    return this.pin;
  }

  regeneratePin() {
    let next = generateRandomPin();
    if (next === this.pin) {
      next = generateRandomPin();
    }
    this.pin = next;
    this.disconnectAll(4001, 'PIN regenerado por la cabina');
    return this.pin;
  }

  disconnectAll(closeCode = 4001, reason = 'Desconectado por la cabina') {
    this.tokens.clear();
    const hadClients = this.clients.size > 0;
    const closeFrame = encodeWsCloseFrame(closeCode, reason);
    for (const client of Array.from(this.clients)) {
      try {
        if (!client.socket.destroyed) {
          client.socket.write(closeFrame);
          client.socket.end();
        }
      } catch (_) {
        try { client.socket.destroy(); } catch (_) {}
      }
    }
    this.clients.clear();
    if (hadClients) {
      this._emitClientsChanged();
    } else {
      // Notificar igualmente si cambió el PIN para refrescar UI de cabina
      this._emitClientsChanged();
    }
  }

  _emitClientsChanged() {
    try {
      this.onClientsChanged({
        pin: this.pin,
        clientCount: this.clients.size
      });
    } catch (_) {}
  }

  _pruneAttempts(ip, now) {
    const list = this.authAttemptsByIp.get(ip);
    if (!list) return [];
    const fresh = list.filter((ts) => now - ts < this.rateWindowMs);
    if (fresh.length === 0) {
      this.authAttemptsByIp.delete(ip);
    } else {
      this.authAttemptsByIp.set(ip, fresh);
    }
    return fresh;
  }

  authenticate(rawPin, remoteAddress) {
    const ip = normalizeClientIp(remoteAddress);
    const now = Date.now();
    const attempts = this._pruneAttempts(ip, now);

    if (attempts.length >= this.maxAuthAttempts) {
      const oldest = attempts[0];
      const retryAfterSec = Math.max(1, Math.ceil((this.rateWindowMs - (now - oldest)) / 1000));
      return {
        statusCode: 429,
        ok: false,
        error: `Demasiados intentos. Espera ${retryAfterSec}s para reintentar.`,
        retryAfterSec
      };
    }

    const candidate = normalizePin(rawPin);
    if (!candidate || candidate !== this.pin) {
      attempts.push(now);
      this.authAttemptsByIp.set(ip, attempts);
      const remaining = Math.max(0, this.maxAuthAttempts - attempts.length);
      return {
        statusCode: 401,
        ok: false,
        error: remaining > 0
          ? `PIN incorrecto (${remaining} ${remaining === 1 ? 'intento restante' : 'intentos restantes'}).`
          : 'PIN incorrecto. Límite de intentos alcanzado.',
        remainingAttempts: remaining
      };
    }

    // PIN correcto: limpiar intentos de esta IP y emitir token efímero en memoria
    this.authAttemptsByIp.delete(ip);
    const token = crypto.randomBytes(24).toString('hex');
    this.tokens.set(token, { ip, createdAt: now });
    return {
      statusCode: 200,
      ok: true,
      token
    };
  }

  isValidToken(token) {
    return typeof token === 'string' && token.length > 0 && this.tokens.has(token);
  }

  buildSnapshotPayload() {
    const st = this.lastState || {};
    const sanitizeRemoteImg = (val) => {
      if (typeof val !== 'string' || !val) return '';
      // Solo URLs HTTP/relativas ligeras (ej. /local-media/<token>), nunca file:// ni Base64 gigantes
      if (val.startsWith('/local-media/') || val.startsWith('http://') || val.startsWith('https://')) {
        return val.length <= 2048 ? val : '';
      }
      return '';
    };
    return {
      type: 'state',
      serverTime: Date.now(),
      payload: {
        liveText: typeof st.liveText === 'string' ? st.liveText : '',
        nextText: typeof st.nextText === 'string' ? st.nextText : '',
        liveSlideImage: sanitizeRemoteImg(st.liveSlideImage),
        nextSlideImage: sanitizeRemoteImg(st.nextSlideImage),
        liveDeckId: st.liveDeckId || this.catalog.activeDeckId || null,
        liveGroupIndex: st.liveGroupIndex ?? null,
        liveSlideIndex: st.liveSlideIndex ?? null,
        isTextCleared: Boolean(st.isTextCleared),
        isMediaCleared: Boolean(st.isMediaCleared),
        isBlackout: Boolean(st.isTextCleared && st.isMediaCleared),
        timerValue: typeof st.timerValue === 'number' ? st.timerValue : 600,
        timerRunning: Boolean(st.timerRunning),
        timerEndsAt: st.timerEndsAt || null,
        stageMessage: typeof st.stageMessage === 'string' ? st.stageMessage : '',
        sessionName: this.catalog.sessionName || '',
        activeDeckId: this.catalog.activeDeckId || st.liveDeckId || null,
        items: Array.isArray(this.catalog.items) ? this.catalog.items : []
      }
    };
  }

  updateBroadcastState(state) {
    this.lastState = state && typeof state === 'object' ? state : null;
    this.broadcastSnapshot();
  }

  updateCatalog(catalog) {
    if (!catalog || typeof catalog !== 'object') return;
    this.catalog = {
      sessionName: typeof catalog.sessionName === 'string' ? catalog.sessionName : '',
      activeDeckId: catalog.activeDeckId || null,
      items: Array.isArray(catalog.items)
        ? catalog.items
            .filter((it) => it && typeof it.id === 'string')
            .slice(0, 200)
            .map((it) => ({
              id: it.id,
              title: String(it.title || 'Sin título'),
              category: String(it.category || it.type || 'Show'),
              type: String(it.type || 'show'),
              slideCount: Number(it.slideCount) || 0
            }))
        : []
    };
    this.broadcastSnapshot();
  }

  broadcastSnapshot() {
    if (this.clients.size === 0) return;
    const frame = encodeWsFrame(JSON.stringify(this.buildSnapshotPayload()), 0x1);
    for (const client of Array.from(this.clients)) {
      try {
        if (client.socket.destroyed || !client.socket.writable) {
          this._removeClient(client);
          continue;
        }
        client.socket.write(frame);
      } catch (_) {
        this._removeClient(client);
      }
    }
  }

  pingAll() {
    if (this.clients.size === 0) return;
    const pingFrame = encodeWsFrame(Buffer.alloc(0), 0x9);
    for (const client of Array.from(this.clients)) {
      try {
        if (client.socket.destroyed || !client.socket.writable) {
          this._removeClient(client);
          continue;
        }
        client.socket.write(pingFrame);
      } catch (_) {
        this._removeClient(client);
      }
    }
  }

  _removeClient(client) {
    if (this.clients.delete(client)) {
      try {
        if (!client.socket.destroyed) client.socket.destroy();
      } catch (_) {}
      this._emitClientsChanged();
    }
  }

  handleUpgrade(req, socket, head) {
    let parsed;
    try {
      parsed = new URL(req.url || '/', 'http://127.0.0.1');
    } catch (_) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const token = parsed.searchParams.get('token') || '';
    const wsKey = req.headers['sec-websocket-key'];
    const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();

    if (upgradeHeader !== 'websocket' || !wsKey) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    if (!this.isValidToken(token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain\r\n\r\nUnauthorized');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(wsKey + WS_MAGIC_GUID)
      .digest('base64');

    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n'
    ].join('\r\n');

    socket.write(responseHeaders);
    if (typeof socket.setNoDelay === 'function') socket.setNoDelay(true);

    const client = {
      socket,
      token,
      ip: normalizeClientIp(req.socket?.remoteAddress),
      buffer: head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0)
    };
    this.clients.add(client);
    this._emitClientsChanged();

    // Enviar estado inicial inmediatamente tras el handshake
    try {
      socket.write(encodeWsFrame(JSON.stringify(this.buildSnapshotPayload()), 0x1));
    } catch (_) {
      this._removeClient(client);
      return;
    }

    const processBuffer = () => {
      while (client.buffer.length >= 2) {
        const b0 = client.buffer[0];
        const b1 = client.buffer[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (client.buffer.length < 4) return;
          payloadLen = client.buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (client.buffer.length < 10) return;
          const hi = client.buffer.readUInt32BE(2);
          const lo = client.buffer.readUInt32BE(6);
          payloadLen = hi * 4294967296 + lo;
          offset = 10;
        }

        if (payloadLen > MAX_WS_PAYLOAD_BYTES) {
          socket.write(encodeWsCloseFrame(1009, 'Mensaje demasiado grande'));
          this._removeClient(client);
          return;
        }

        const maskSize = masked ? 4 : 0;
        const totalLen = offset + maskSize + payloadLen;
        if (client.buffer.length < totalLen) return;

        let payload = client.buffer.subarray(offset + maskSize, totalLen);
        if (masked) {
          const maskKey = client.buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.alloc(payloadLen);
          for (let i = 0; i < payloadLen; i++) {
            unmasked[i] = payload[i] ^ maskKey[i % 4];
          }
          payload = unmasked;
        }
        client.buffer = client.buffer.subarray(totalLen);

        if (opcode === 0x8) {
          // Close frame
          try { socket.write(encodeWsCloseFrame(1000, '')); } catch (_) {}
          this._removeClient(client);
          return;
        } else if (opcode === 0x9) {
          // Ping -> Pong
          try { socket.write(encodeWsFrame(payload, 0xa)); } catch (_) {}
        } else if (opcode === 0x1) {
          // Text frame
          this._handleClientMessage(client, payload.toString('utf8'));
        }
      }
    };

    if (client.buffer.length > 0) {
      processBuffer();
    }

    socket.on('data', (chunk) => {
      client.buffer = Buffer.concat([client.buffer, chunk]);
      processBuffer();
    });

    socket.on('close', () => this._removeClient(client));
    socket.on('error', () => this._removeClient(client));
  }

  _handleClientMessage(client, rawText) {
    let rawMsg;
    try {
      rawMsg = JSON.parse(rawText);
    } catch (_) {
      this.stats.invalidMessagesDropped += 1;
      return;
    }
    const parsed = validateRemoteIncomingMessage(rawMsg);
    if (!parsed.success) {
      this.stats.invalidMessagesDropped += 1;
      return;
    }
    const msg = parsed.data;
    if (msg.type === 'ping') {
      try {
        client.socket.write(encodeWsFrame(JSON.stringify({ type: 'pong', serverTime: Date.now() }), 0x1));
      } catch (_) {}
      return;
    }
    if (msg.type === 'command' && ALLOWED_COMMANDS.has(msg.action)) {
      try {
        this.onCommand({
          action: msg.action,
          deckId: typeof msg.deckId === 'string' ? msg.deckId : undefined,
          clientIp: client.ip
        });
      } catch (err) {
        console.warn('[RemoteControl] Error ejecutando comando remoto:', err?.message || err);
      }
    }
  }
}

module.exports = {
  RemoteControlManager,
  generateRandomPin,
  normalizePin,
  encodeWsFrame,
  encodeWsCloseFrame,
  ALLOWED_COMMANDS
};
