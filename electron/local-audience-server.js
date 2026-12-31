/**
 * ProPresenter AI Studio - Local HTTP + SSE Audience Server
 * Serves audience.html and static assets for OBS / Spout / Resolume Arena Mixed Mode
 * using only Node.js built-in modules (no external npm dependencies).
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { fileURLToPath } = require('url');
const { LocalMdnsResponder, normalizeMdnsHostname, DEFAULT_MDNS_HOSTNAME } = require('./mdns-responder');
const { RemoteControlManager } = require('./remote-control');
const { validateAppSettings } = require('./contracts/runtime-schemas');

const DEFAULT_APP_SETTINGS = {
  AudienceServer: {
    Host: '0.0.0.0',
    Port: 3456,
    LocalDomain: DEFAULT_MDNS_HOSTNAME,
    EnableMdns: true
  },
  resolume: {
    enabled: false,
    host: '127.0.0.1',
    port: 8080
  }
};

function isWildcardHost(host) {
  const normalized = String(host || '').trim().toLowerCase();
  return normalized === '' || normalized === '0.0.0.0' || normalized === '::' || normalized === '*';
}

function isLoopbackAddress(addr) {
  const normalized = String(addr || '').trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === 'localhost' || normalized === '::1' || normalized === '127.0.0.1') return true;
  if (normalized.startsWith('127.')) return true;
  if (normalized.startsWith('::ffff:127.')) return true;
  return false;
}

function getLanIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [ifaceName, entries] of Object.entries(interfaces || {})) {
    if (!Array.isArray(entries)) continue;
    const lowerName = ifaceName.toLowerCase();
    const isVirtual = /vethernet|wsl|virtualbox|vmware|docker|hyper-v|vbox|loopback|tailscale|zerotier/.test(lowerName);

    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      const isIPv4 = entry.family === 'IPv4' || entry.family === 4;
      if (!isIPv4 || !entry.address) continue;
      const ip = entry.address;
      if (isLoopbackAddress(ip)) continue;

      let priority = 50;
      if (ip.startsWith('192.168.')) priority = 10;
      else if (ip.startsWith('10.')) priority = 20;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) priority = 30;
      else if (ip.startsWith('169.254.')) priority = 90;

      if (isVirtual) priority += 40;
      candidates.push({ ip, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority || a.ip.localeCompare(b.ip));
  const unique = [];
  for (const c of candidates) {
    if (!unique.includes(c.ip)) unique.push(c.ip);
  }
  return unique;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav'
};

const OPEN_ENDED_VIDEO_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB por chunk para arranque rápido en LAN
const MEDIA_STREAM_HIGH_WATER_MARK = 256 * 1024; // 256 KB por lectura de disco

function loadAppSettings(baseDir, extraPaths = []) {
  const candidates = Array.from(
    new Set(
      [
        baseDir ? path.join(baseDir, 'appsettings.json') : null,
        ...(Array.isArray(extraPaths) ? extraPaths : []),
        path.join(process.cwd(), 'appsettings.json')
      ].filter(Boolean)
    )
  );

  let parsed = {};
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8');
        const data = JSON.parse(raw);
        if (data && typeof data === 'object') {
          parsed = data;
          break;
        }
      }
    } catch (err) {
      console.warn(`[AudienceServer] No se pudo leer ${candidate}:`, err.message);
    }
  }

  const localOverrides = Array.from(
    new Set(
      [
        baseDir ? path.join(baseDir, 'appsettings.local.json') : null,
        path.join(process.cwd(), 'appsettings.local.json')
      ].filter(Boolean)
    )
  );

  for (const overridePath of localOverrides) {
    try {
      if (fs.existsSync(overridePath)) {
        const raw = fs.readFileSync(overridePath, 'utf8');
        const overrideData = JSON.parse(raw);
        if (overrideData && typeof overrideData === 'object') {
          parsed = {
            ...parsed,
            ...overrideData,
            AudienceServer: {
              ...(parsed.AudienceServer || {}),
              ...(overrideData.AudienceServer || {})
            },
            resolume: {
              ...(parsed.resolume || {}),
              ...(overrideData.resolume || {})
            }
          };
          break;
        }
      }
    } catch (err) {
      console.warn(`[AudienceServer] No se pudo leer ${overridePath}:`, err.message);
    }
  }

  const merged = {
    ...parsed,
    AudienceServer: {
      ...DEFAULT_APP_SETTINGS.AudienceServer,
      ...(parsed.AudienceServer || {})
    },
    resolume: {
      ...DEFAULT_APP_SETTINGS.resolume,
      ...(parsed.resolume || {})
    }
  };

  const validated = validateAppSettings(merged);
  if (!validated.success) {
    console.warn('[AudienceServer] appsettings.json contiene valores fuera de contrato; aplicando valores seguros por defecto.');
    return {
      ...parsed,
      AudienceServer: { ...DEFAULT_APP_SETTINGS.AudienceServer },
      resolume: { ...DEFAULT_APP_SETTINGS.resolume }
    };
  }
  return validated.data;
}

function getMimeType(filePath) {
  const ext = path.extname(filePath || '').toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function fileUrlToLocalPath(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  if (/^[a-zA-Z]:[\\/]/.test(rawUrl)) {
    return path.normalize(rawUrl);
  }
  if (!rawUrl.startsWith('file:')) return null;
  // main.js y app.js construyen `file:///C:/ruta/archivo #1.mp4` sin codificar `#`, `?` o `%`.
  // Si hay `#` o `?` sin codificar, fileURLToPath truncaría el nombre como fragmento/query.
  if (/[#?]/.test(rawUrl)) {
    try {
      let stripped = rawUrl.replace(/^file:\/{2,3}/i, '');
      try { stripped = decodeURIComponent(stripped); } catch { /* conservar literal si tiene % suelto */ }
      if (/^\/[a-zA-Z]:\//.test(stripped)) stripped = stripped.slice(1);
      const normalized = path.normalize(stripped);
      if (fs.existsSync(normalized)) return normalized;
    } catch { /* seguir con fileURLToPath */ }
  }
  try {
    return fileURLToPath(rawUrl);
  } catch {
    try {
      let decoded = rawUrl.replace(/^file:\/{2,3}/i, '');
      try { decoded = decodeURIComponent(decoded); } catch { /* conservar literal */ }
      if (/^\/[a-zA-Z]:\//.test(decoded)) {
        decoded = decoded.slice(1);
      } else if (process.platform === 'win32' && !/^[a-zA-Z]:/.test(decoded) && !decoded.startsWith('/')) {
        decoded = '/' + decoded;
      }
      return path.normalize(decoded);
    } catch {
      return null;
    }
  }
}

class LocalAudienceServer {
  constructor({
    host = '0.0.0.0',
    port = 3456,
    rootDir = process.cwd(),
    fallbackRootDir = null,
    heartbeatIntervalMs = 25000,
    mdnsHostname = DEFAULT_MDNS_HOSTNAME,
    enableMdns = true,
    remotePin = null,
    onRemoteCommand = () => {},
    onRemoteClientsChanged = () => {}
  } = {}) {
    const parsedPort = Number(port);
    this.host = host || '0.0.0.0';
    this.port = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 3456;
    this.actualPort = this.port;
    this.rootDir = path.resolve(rootDir);
    this.fallbackRootDir = fallbackRootDir ? path.resolve(fallbackRootDir) : null;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.mdnsHostname = normalizeMdnsHostname(mdnsHostname);
    this.enableMdns = enableMdns !== false;
    this.mdnsResponder = null;

    this.remoteControl = new RemoteControlManager({
      initialPin: remotePin,
      onCommand: onRemoteCommand,
      onClientsChanged: onRemoteClientsChanged
    });

    this.sseClients = new Set();
    this.lastBroadcastState = null;
    this.localMediaPathToToken = new Map();
    this.localMediaTokenToPath = new Map();
    this.heartbeatTimer = null;
    this.server = null;
    this.isListening = false;
  }

  registerLocalMediaUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.startsWith('file:')) {
      return rawUrl;
    }
    const localPath = fileUrlToLocalPath(rawUrl);
    if (!localPath) return rawUrl;

    let token = this.localMediaPathToToken.get(localPath);
    if (!token) {
      token = crypto.createHash('sha1').update(localPath).digest('hex').slice(0, 16);
      this.localMediaPathToToken.set(localPath, token);
      this.localMediaTokenToPath.set(token, localPath);
    }

    const fileName = encodeURIComponent(path.basename(localPath) || 'media');
    return `/local-media/${token}/${fileName}`;
  }

  prepareSseState(state) {
    if (!state || typeof state !== 'object') return state;

    const { mediaLibrary, mediaFolders, physicalMediaFolders, ...lightState } = state;

    if (typeof lightState.activeVideoUrl === 'string' && lightState.activeVideoUrl.startsWith('file:')) {
      lightState.activeVideoUrl = this.registerLocalMediaUrl(lightState.activeVideoUrl);
    }
    if (typeof lightState.liveSlideImage === 'string' && lightState.liveSlideImage.startsWith('file:')) {
      lightState.liveSlideImage = this.registerLocalMediaUrl(lightState.liveSlideImage);
    }
    if (typeof lightState.nextSlideImage === 'string' && lightState.nextSlideImage.startsWith('file:')) {
      lightState.nextSlideImage = this.registerLocalMediaUrl(lightState.nextSlideImage);
    }
    if (lightState.activeTemplate && typeof lightState.activeTemplate === 'object') {
      lightState.activeTemplate = { ...lightState.activeTemplate };
      if (typeof lightState.activeTemplate.bgImageUrl === 'string' && lightState.activeTemplate.bgImageUrl.startsWith('file:')) {
        lightState.activeTemplate.bgImageUrl = this.registerLocalMediaUrl(lightState.activeTemplate.bgImageUrl);
      }
    }
    if (Array.isArray(lightState.mediaQueue)) {
      lightState.mediaQueue = lightState.mediaQueue.map(entry => {
        if (!entry || typeof entry !== 'object') return entry;
        const { thumbnail, ...restEntry } = entry;
        if (typeof restEntry.url === 'string' && restEntry.url.startsWith('file:')) {
          restEntry.url = this.registerLocalMediaUrl(restEntry.url);
        }
        return restEntry;
      });
    }
    if (lightState.stageMedia && typeof lightState.stageMedia === 'object') {
      lightState.stageMedia = { ...lightState.stageMedia };
      if (lightState.stageMedia.mainVideo && typeof lightState.stageMedia.mainVideo === 'object') {
        lightState.stageMedia.mainVideo = { ...lightState.stageMedia.mainVideo };
        if (typeof lightState.stageMedia.mainVideo.src === 'string' && lightState.stageMedia.mainVideo.src.startsWith('file:')) {
          lightState.stageMedia.mainVideo.src = this.registerLocalMediaUrl(lightState.stageMedia.mainVideo.src);
        }
      }
      if (lightState.stageMedia.secondaryVideo && typeof lightState.stageMedia.secondaryVideo === 'object') {
        lightState.stageMedia.secondaryVideo = { ...lightState.stageMedia.secondaryVideo };
        if (typeof lightState.stageMedia.secondaryVideo.src === 'string' && lightState.stageMedia.secondaryVideo.src.startsWith('file:')) {
          lightState.stageMedia.secondaryVideo.src = this.registerLocalMediaUrl(lightState.stageMedia.secondaryVideo.src);
        }
      }
    }

    return lightState;
  }

  broadcastState(state) {
    const sseState = this.prepareSseState(state);
    this.lastBroadcastState = sseState;
    this.remoteControl.updateBroadcastState(sseState);

    if (this.sseClients.size === 0) return;

    const payload = `data: ${JSON.stringify(sseState)}\n\n`;
    for (const res of Array.from(this.sseClients)) {
      try {
        if (res.destroyed || res.writableEnded) {
          this.sseClients.delete(res);
          continue;
        }
        res.write(payload);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  handleSseRequest(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    this.sseClients.add(res);

    const cleanup = () => {
      this.sseClients.delete(res);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);

    if (this.lastBroadcastState !== null) {
      try {
        res.write(`data: ${JSON.stringify(this.lastBroadcastState)}\n\n`);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  async handleLocalMediaRequest(req, res, pathname) {
    const match = pathname.match(/^\/local-media\/([a-f0-9]{16})(?:\/[^/]+)?$/i);
    if (!match) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const token = match[1];
    const filePath = this.localMediaTokenToPath.get(token);
    if (!filePath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    let stat;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const contentType = getMimeType(filePath);
    const totalSize = stat.size;
    const etag = `W/"${totalSize.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const lastModified = stat.mtime.toUTCString();
    const commonHeaders = {
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600',
      'ETag': etag,
      'Last-Modified': lastModified,
      'Access-Control-Allow-Origin': '*'
    };
    const rangeHeader = req.headers.range;

    const pipeFileStream = (stream) => {
      const destroyStream = () => {
        if (!stream.destroyed) {
          stream.destroy();
        }
      };
      req.on('close', destroyStream);
      res.on('close', destroyStream);
      res.on('error', destroyStream);
      stream.on('error', () => {
        destroyStream();
        if (!res.headersSent) res.writeHead(500);
        try { res.end(); } catch {}
      });
      stream.pipe(res);
    };

    if (rangeHeader && /^bytes=/.test(rangeHeader)) {
      const rangeSpec = rangeHeader.replace(/^bytes=/, '').split(',')[0].trim();
      const [startStr, endStr] = rangeSpec.split('-');
      let start;
      let end;

      if (startStr === '') {
        const suffixLength = Number.parseInt(endStr, 10);
        if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
          res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
          res.end();
          return;
        }
        start = Math.max(0, totalSize - suffixLength);
        end = totalSize - 1;
      } else {
        start = Number.parseInt(startStr, 10);
        if (endStr) {
          end = Number.parseInt(endStr, 10);
        } else if (contentType.startsWith('video/') && totalSize - start > OPEN_ENDED_VIDEO_CHUNK_BYTES) {
          // Limitar chunks abiertos (`bytes=0-`) para que navegadores remotos en LAN encuentren el átomo moov
          // y comiencen la reproducción rápido sin descargar todo el archivo en una sola respuesta.
          end = start + OPEN_ENDED_VIDEO_CHUNK_BYTES - 1;
        } else {
          end = totalSize - 1;
        }
      }

      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalSize) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
        res.end();
        return;
      }

      end = Math.min(end, totalSize - 1);
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        ...commonHeaders,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Content-Length': chunkSize
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath, {
        start,
        end,
        highWaterMark: MEDIA_STREAM_HIGH_WATER_MARK
      });
      pipeFileStream(stream);
      return;
    }

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, commonHeaders);
      res.end();
      return;
    }

    res.writeHead(200, {
      ...commonHeaders,
      'Content-Length': totalSize
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath, { highWaterMark: MEDIA_STREAM_HIGH_WATER_MARK });
    pipeFileStream(stream);
  }

  async resolveStaticFile(relFromUrl) {
    const roots = [this.rootDir, this.fallbackRootDir].filter(Boolean);
    for (const root of roots) {
      const candidate = path.resolve(root, relFromUrl);
      const rel = path.relative(root, candidate);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
        continue;
      }
      try {
        const stat = await fs.promises.stat(candidate);
        if (stat.isFile()) {
          return { filePath: candidate, stat };
        }
      } catch {
        // Try fallbackRootDir if present
      }
    }
    return null;
  }

  async handleStaticRequest(req, res, pathname) {
    let targetPath = pathname === '/' ? '/audience.html' : pathname;
    const relFromUrl = targetPath.replace(/^\/+/, '');
    if (!relFromUrl || relFromUrl.split(/[\\/]/).includes('..')) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    const resolved = await this.resolveStaticFile(relFromUrl);
    if (!resolved) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const { filePath, stat } = resolved;
    const contentType = getMimeType(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Access-Control-Allow-Origin': '*'
    };
    if (ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css') {
      headers['Cache-Control'] = 'no-cache';
    }

    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
  }

  broadcastRemoteCatalog(catalog) {
    this.remoteControl.updateCatalog(catalog);
  }

  async handleRemoteAuthRequest(req, res) {
    const chunks = [];
    let totalBytes = 0;
    const MAX_BODY = 4096;

    await new Promise((resolve) => {
      req.on('data', (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes <= MAX_BODY) {
          chunks.push(chunk);
        }
      });
      req.on('end', resolve);
      req.on('error', resolve);
    });

    if (totalBytes > MAX_BODY) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Payload demasiado grande' }));
      return;
    }

    let pin = '';
    try {
      const parsedBody = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      pin = parsedBody?.pin ?? '';
    } catch (_) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'JSON inválido' }));
      return;
    }

    const result = this.remoteControl.authenticate(pin, req.socket?.remoteAddress);
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    };
    if (result.statusCode === 429 && result.retryAfterSec) {
      headers['Retry-After'] = String(result.retryAfterSec);
    }
    res.writeHead(result.statusCode, headers);
    const { statusCode: _sc, ...jsonBody } = result;
    res.end(JSON.stringify(jsonBody));
  }

  async handleRequest(req, res) {
    const rawUrl = req.url || '/';
    const rawPathPart = rawUrl.split('?')[0];

    if (req.method === 'POST' && rawPathPart === '/api/remote/auth') {
      await this.handleRemoteAuthRequest(req, res);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let decodedRawPath;
    try {
      decodedRawPath = decodeURIComponent(rawPathPart);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    if (decodedRawPath.split(/[\\/]/).includes('..')) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    let parsed;
    let pathname;
    try {
      parsed = new URL(rawUrl, 'http://127.0.0.1');
      pathname = decodeURIComponent(parsed.pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    // Ruta limpia /remote -> sirve remote.html
    const lowerPath = pathname.toLowerCase();
    if (lowerPath === '/remote' || lowerPath === '/remote/') {
      pathname = '/remote.html';
    }

    // Clientes externos de la red local (no loopback): exponer únicamente Audiencia normal y /remote
    const isRemoteClient = !isLoopbackAddress(req.socket?.remoteAddress);
    if (isRemoteClient) {
      const normalizedLower = pathname.toLowerCase();
      if (normalizedLower === '/' || normalizedLower === '/audience.html') {
        if (parsed.searchParams.has('transparent') || parsed.searchParams.has('mode')) {
          res.writeHead(302, { Location: '/audience.html' });
          res.end();
          return;
        }
      } else if (normalizedLower === '/remote.html') {
        // Permitido: Control Remoto móvil protegido por PIN + WebSocket
      } else if (normalizedLower.endsWith('.html')) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }
    }

    if (pathname === '/events') {
      this.handleSseRequest(req, res);
      return;
    }

    if (pathname === '/api/network-info') {
      if (isRemoteClient) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }
      const body = JSON.stringify(this.getInfo());
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(req.method === 'HEAD' ? '' : body);
      return;
    }

    if (pathname.startsWith('/local-media/')) {
      await this.handleLocalMediaRequest(req, res, pathname);
      return;
    }

    await this.handleStaticRequest(req, res, pathname);
  }

  startHeartbeat() {
    this.stopHeartbeat();
    if (!this.heartbeatIntervalMs || this.heartbeatIntervalMs <= 0) return;

    this.heartbeatTimer = setInterval(() => {
      this.remoteControl.pingAll();
      if (this.sseClients.size === 0) return;
      for (const res of Array.from(this.sseClients)) {
        try {
          if (res.destroyed || res.writableEnded) {
            this.sseClients.delete(res);
            continue;
          }
          res.write(': keep-alive\n\n');
        } catch {
          this.sseClients.delete(res);
        }
      }
    }, this.heartbeatIntervalMs);

    if (typeof this.heartbeatTimer.unref === 'function') {
      this.heartbeatTimer.unref();
    }
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  start() {
    if (this.server && this.isListening) {
      return Promise.resolve({ listening: true, host: this.host, port: this.actualPort });
    }

    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        Promise.resolve(this.handleRequest(req, res)).catch((err) => {
          console.warn('[AudienceServer] Error procesando solicitud:', err?.message || err);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          }
          try { res.end('Internal Server Error'); } catch {}
        });
      });

      this.server = server;
      server.keepAliveTimeout = 65000;
      server.headersTimeout = 66000;
      let settled = false;

      server.on('upgrade', (req, socket, head) => {
        let pathname = '';
        try {
          pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
        } catch (_) {}
        if (pathname === '/ws/remote') {
          this.remoteControl.handleUpgrade(req, socket, head);
        } else {
          socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
          socket.destroy();
        }
      });

      server.on('error', (err) => {
        if (err && err.code === 'EADDRINUSE') {
          console.warn(`[AudienceServer] Puerto ${this.host}:${this.port} ya está en uso (EADDRINUSE). El servidor HTTP/SSE externo no se iniciará.`);
        } else {
          console.warn('[AudienceServer] Error en servidor HTTP:', err?.message || err);
        }
        this.isListening = false;
        if (!settled) {
          settled = true;
          try { server.close(); } catch {}
          this.server = null;
          resolve({ listening: false, host: this.host, port: this.port, error: err?.message || String(err), code: err?.code });
        }
      });

      server.listen(this.port, this.host, async () => {
        const addr = server.address();
        this.actualPort = addr && typeof addr === 'object' ? addr.port : this.port;
        this.isListening = true;
        this.startHeartbeat();

        const lanExposed = isWildcardHost(this.host) || !isLoopbackAddress(this.host);
        if (this.enableMdns && lanExposed) {
          this.mdnsResponder = new LocalMdnsResponder({
            hostname: this.mdnsHostname,
            getAddresses: () => (isWildcardHost(this.host) ? getLanIPv4Addresses() : [this.host])
          });
          await this.mdnsResponder.start().catch(() => {});
        }

        const info = this.getInfo();
        console.log(`[AudienceServer] Escuchando en ${info.url}`);
        if (info.mdnsUrl) {
          console.log(`[AudienceServer] Dominio local fijo (mDNS): ${info.mdnsUrl}`);
        }
        if (info.lanUrl) {
          console.log(`[AudienceServer] Audiencia normal en red local (LAN): ${info.lanUrl}`);
        }
        if (!settled) {
          settled = true;
          resolve({ listening: true, host: this.host, port: this.actualPort });
        }
      });
    });
  }

  stop() {
    this.stopHeartbeat();
    this.isListening = false;

    const mdnsStopPromise = this.mdnsResponder
      ? this.mdnsResponder.stop().catch(() => {})
      : Promise.resolve();
    this.mdnsResponder = null;

    for (const res of Array.from(this.sseClients)) {
      try {
        res.end();
      } catch {}
    }
    this.sseClients.clear();
    this.remoteControl.disconnectAll(1001, 'Servidor detenido');

    if (!this.server) {
      return mdnsStopPromise;
    }

    const server = this.server;
    this.server = null;

    return Promise.all([
      mdnsStopPromise,
      new Promise((resolve) => {
        if (typeof server.closeAllConnections === 'function') {
          try { server.closeAllConnections(); } catch {}
        }
        try {
          server.close(() => resolve());
        } catch {
          resolve();
        }
      })
    ]).then(() => {});
  }

  getInfo() {
    const port = this.actualPort || this.port;
    const localHost = isWildcardHost(this.host) ? '127.0.0.1' : this.host;
    const lanExposed = isWildcardHost(this.host) || !isLoopbackAddress(this.host);
    const lanAddresses = lanExposed
      ? (isWildcardHost(this.host) ? getLanIPv4Addresses() : [this.host])
      : [];
    const lanUrls = lanAddresses.map((ip) => `http://${ip}:${port}/audience.html`);
    const mdnsActive = Boolean(this.mdnsResponder && this.mdnsResponder.isActive);
    const mdnsUrl = lanExposed && mdnsActive && lanAddresses.length > 0
      ? `http://${this.mdnsHostname}:${port}/audience.html`
      : null;
    const remoteMdnsUrl = lanExposed && mdnsActive && lanAddresses.length > 0
      ? `http://${this.mdnsHostname}:${port}/remote`
      : null;
    const remoteLanUrl = lanAddresses.length > 0
      ? `http://${lanAddresses[0]}:${port}/remote`
      : null;
    const remoteLocalUrl = `http://${localHost}:${port}/remote`;
    return {
      running: this.isListening,
      host: this.host,
      localHost,
      port,
      url: `http://${localHost}:${port}/audience.html?transparent=1`,
      forceUrl: `http://${localHost}:${port}/audience.html?transparent=force`,
      normalLocalUrl: `http://${localHost}:${port}/audience.html`,
      lanExposed,
      lanAddresses,
      lanUrl: lanUrls[0] || null,
      lanUrls,
      mdnsHostname: this.mdnsHostname,
      mdnsActive,
      mdnsUrl,
      remote: {
        pin: this.remoteControl.getPin(),
        clientCount: this.remoteControl.getClientCount(),
        remoteLocalUrl,
        remoteLanUrl,
        remoteMdnsUrl
      }
    };
  }
}

function createLocalAudienceServer(options) {
  return new LocalAudienceServer(options);
}

module.exports = {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  LocalAudienceServer,
  createLocalAudienceServer,
  getMimeType,
  fileUrlToLocalPath,
  getLanIPv4Addresses,
  isLoopbackAddress,
  isWildcardHost
};
