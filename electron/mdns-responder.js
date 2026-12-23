/**
 * CapyWorship - Respondedor mDNS / Bonjour ligero (RFC 6762)
 * Resuelve un dominio local fijo (ej. `capyworship.local`) hacia la IP LAN actual
 * sin dependencias externas (solo módulo nativo `dgram` de Node.js).
 */
const dgram = require('dgram');

const MDNS_MULTICAST_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;
const DNS_TYPE_A = 1;
const DNS_TYPE_ANY = 255;
const DNS_CLASS_IN = 1;
const DNS_CLASS_CACHE_FLUSH = 0x8000;
const DEFAULT_MDNS_HOSTNAME = 'capyworship.local';

function normalizeMdnsHostname(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return DEFAULT_MDNS_HOSTNAME;
  let cleaned = raw.trim().toLowerCase();
  cleaned = cleaned.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  cleaned = cleaned.replace(/\.+$/, '');
  if (cleaned.endsWith('.local')) {
    cleaned = cleaned.slice(0, -6);
  }
  const label = cleaned
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
  return label ? `${label}.local` : DEFAULT_MDNS_HOSTNAME;
}

function encodeDnsName(name) {
  const clean = String(name || '').replace(/\.+$/, '');
  if (!clean) return Buffer.from([0]);
  const labels = clean.split('.').filter(Boolean);
  const parts = [];
  for (const label of labels) {
    const labelBuf = Buffer.from(label, 'utf8');
    if (labelBuf.length === 0 || labelBuf.length > 63) continue;
    parts.push(Buffer.from([labelBuf.length]), labelBuf);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

function decodeDnsName(buf, startOffset) {
  if (!Buffer.isBuffer(buf) || startOffset < 0 || startOffset >= buf.length) {
    return null;
  }
  const labels = [];
  let offset = startOffset;
  let endOffset = -1;
  let jumped = false;
  let hops = 0;

  while (offset < buf.length && hops < 64) {
    const len = buf[offset];
    if (len === 0) {
      if (!jumped) endOffset = offset + 1;
      break;
    }
    // Puntero de compresión DNS (dos bits altos = 11)
    if ((len & 0xc0) === 0xc0) {
      if (offset + 1 >= buf.length) return null;
      const pointer = ((len & 0x3f) << 8) | buf[offset + 1];
      if (!jumped) endOffset = offset + 2;
      offset = pointer;
      jumped = true;
      hops += 1;
      continue;
    }
    if (len > 63 || offset + 1 + len > buf.length) return null;
    labels.push(buf.toString('utf8', offset + 1, offset + 1 + len));
    offset += 1 + len;
    hops += 1;
  }

  if (endOffset === -1) return null;
  return {
    name: labels.join('.').toLowerCase(),
    nextOffset: endOffset
  };
}

function parseMdnsQuery(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  const txId = buf.readUInt16BE(0);
  const flags = buf.readUInt16BE(2);
  const isResponse = (flags & 0x8000) !== 0;
  if (isResponse) return null;

  const qdCount = buf.readUInt16BE(4);
  if (qdCount === 0 || qdCount > 64) return null;

  const questions = [];
  let offset = 12;
  for (let i = 0; i < qdCount; i++) {
    const decoded = decodeDnsName(buf, offset);
    if (!decoded || decoded.nextOffset + 4 > buf.length) break;
    const type = buf.readUInt16BE(decoded.nextOffset);
    const rawClass = buf.readUInt16BE(decoded.nextOffset + 2);
    questions.push({
      name: decoded.name,
      type,
      qclass: rawClass & 0x7fff,
      unicastResponse: (rawClass & 0x8000) !== 0
    });
    offset = decoded.nextOffset + 4;
  }

  return { txId, questions };
}

function parseIPv4Octets(ip) {
  if (typeof ip !== 'string') return null;
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  const octets = parts.map((p) => Number(p));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return octets;
}

function buildMdnsAResponse({ hostname, ip, ttl = 120, txId = 0, cacheFlush = true, includeQuestion = false }) {
  const octets = parseIPv4Octets(ip);
  if (!octets) return null;

  const header = Buffer.alloc(12);
  header.writeUInt16BE(txId & 0xffff, 0);
  header.writeUInt16BE(0x8400, 2); // QR=1 (Response), AA=1 (Authoritative)
  header.writeUInt16BE(includeQuestion ? 1 : 0, 4); // QDCOUNT (RFC 6762 §6.7 para legacy unicast)
  header.writeUInt16BE(1, 6); // ANCOUNT
  header.writeUInt16BE(0, 8); // NSCOUNT
  header.writeUInt16BE(0, 10); // ARCOUNT

  const nameBuf = encodeDnsName(hostname);
  const parts = [header];

  if (includeQuestion) {
    const qMeta = Buffer.alloc(4);
    qMeta.writeUInt16BE(DNS_TYPE_A, 0);
    qMeta.writeUInt16BE(DNS_CLASS_IN, 2);
    parts.push(nameBuf, qMeta);
  }

  const meta = Buffer.alloc(10);
  meta.writeUInt16BE(DNS_TYPE_A, 0);
  meta.writeUInt16BE(cacheFlush ? (DNS_CLASS_IN | DNS_CLASS_CACHE_FLUSH) : DNS_CLASS_IN, 2);
  meta.writeUInt32BE(Math.max(0, Number(ttl) || 0), 4);
  meta.writeUInt16BE(4, 8); // RDLENGTH

  const rdata = Buffer.from(octets);
  parts.push(nameBuf, meta, rdata);
  return Buffer.concat(parts);
}

function pickBestIpForSender(addresses, senderIp) {
  if (!Array.isArray(addresses) || addresses.length === 0) return null;
  if (typeof senderIp === 'string' && senderIp.includes('.')) {
    const senderPrefix = senderIp.split('.').slice(0, 3).join('.');
    const sameSubnet = addresses.find((ip) => ip.startsWith(`${senderPrefix}.`));
    if (sameSubnet) return sameSubnet;
  }
  return addresses[0];
}

class LocalMdnsResponder {
  constructor({ hostname = DEFAULT_MDNS_HOSTNAME, getAddresses = () => [] } = {}) {
    this.hostname = normalizeMdnsHostname(hostname);
    this.getAddresses = typeof getAddresses === 'function' ? getAddresses : () => [];
    this.socket = null;
    this.isActive = false;
    this.announceTimer = null;
    this.periodicAnnounceInterval = null;
  }

  start() {
    if (this.socket && this.isActive) {
      return Promise.resolve({ active: true, hostname: this.hostname });
    }

    return new Promise((resolve) => {
      let settled = false;
      const done = (result) => {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      };

      let socket;
      try {
        socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      } catch (err) {
        console.warn('[mDNS] No se pudo crear socket UDP:', err?.message || err);
        done({ active: false, hostname: this.hostname, error: err?.message || String(err) });
        return;
      }

      this.socket = socket;

      socket.on('error', (err) => {
        console.warn('[mDNS] Error en socket mDNS:', err?.message || err);
        this.isActive = false;
        if (!settled) {
          try { socket.close(); } catch {}
          if (this.socket === socket) this.socket = null;
          done({ active: false, hostname: this.hostname, error: err?.message || String(err) });
        }
      });

      socket.on('message', (msg, rinfo) => {
        this._handleMessage(msg, rinfo);
      });

      socket.bind(MDNS_PORT, () => {
        try {
          socket.setMulticastTTL(255);
          socket.setMulticastLoopback(true);
        } catch {}

        const addresses = this.getAddresses();
        let joinedAny = false;
        if (Array.isArray(addresses) && addresses.length > 0) {
          try {
            socket.setMulticastInterface(addresses[0]);
          } catch {}
          for (const ip of addresses) {
            try {
              socket.addMembership(MDNS_MULTICAST_ADDR, ip);
              joinedAny = true;
            } catch {}
          }
        }
        if (!joinedAny) {
          try {
            socket.addMembership(MDNS_MULTICAST_ADDR);
          } catch {}
        }

        try { socket.unref(); } catch {}
        this.isActive = true;
        this.announce();
        this.announceTimer = setTimeout(() => {
          this.announceTimer = null;
          this.announce();
        }, 1000);
        if (typeof this.announceTimer.unref === 'function') {
          this.announceTimer.unref();
        }
        // Re-anunciar cada 60s para mantener viva la caché mDNS en celulares/TVs recién conectados
        this.periodicAnnounceInterval = setInterval(() => {
          this.announce();
        }, 60000);
        if (typeof this.periodicAnnounceInterval.unref === 'function') {
          this.periodicAnnounceInterval.unref();
        }
        done({ active: true, hostname: this.hostname });
      });
    });
  }

  _handleMessage(msg, rinfo) {
    if (!this.socket || !this.isActive) return;
    const query = parseMdnsQuery(msg);
    if (!query || !query.questions.length) return;

    const matchingQuestion = query.questions.find(
      (q) =>
        q.name === this.hostname &&
        (q.type === DNS_TYPE_A || q.type === DNS_TYPE_ANY) &&
        (q.qclass === DNS_CLASS_IN || q.qclass === DNS_TYPE_ANY)
    );
    if (!matchingQuestion) return;

    const addresses = this.getAddresses();
    const ip = pickBestIpForSender(addresses, rinfo && rinfo.address);
    if (!ip) return;

    const isLegacyUnicast = rinfo && rinfo.port && rinfo.port !== MDNS_PORT;
    if (isLegacyUnicast || matchingQuestion.unicastResponse) {
      const unicastPacket = buildMdnsAResponse({
        hostname: this.hostname,
        ip,
        ttl: isLegacyUnicast ? 10 : 120,
        txId: isLegacyUnicast ? query.txId : 0,
        cacheFlush: !isLegacyUnicast,
        includeQuestion: Boolean(isLegacyUnicast)
      });
      if (unicastPacket && rinfo && rinfo.address && rinfo.port) {
        try {
          this.socket.send(unicastPacket, 0, unicastPacket.length, rinfo.port, rinfo.address);
        } catch {}
      }
    }

    if (!isLegacyUnicast) {
      const multicastPacket = buildMdnsAResponse({
        hostname: this.hostname,
        ip,
        ttl: 120,
        txId: 0,
        cacheFlush: true
      });
      if (multicastPacket) {
        try {
          this.socket.setMulticastInterface(ip);
        } catch {}
        try {
          this.socket.send(multicastPacket, 0, multicastPacket.length, MDNS_PORT, MDNS_MULTICAST_ADDR);
        } catch {}
      }
    }
  }

  announce(ttl = 120) {
    if (!this.socket || !this.isActive) return;
    const addresses = this.getAddresses();
    if (!Array.isArray(addresses) || addresses.length === 0) return;
    for (const ip of addresses) {
      const packet = buildMdnsAResponse({
        hostname: this.hostname,
        ip,
        ttl,
        txId: 0,
        cacheFlush: true
      });
      if (!packet) continue;
      try {
        this.socket.setMulticastInterface(ip);
      } catch {}
      try {
        this.socket.send(packet, 0, packet.length, MDNS_PORT, MDNS_MULTICAST_ADDR);
      } catch {}
    }
  }

  stop() {
    if (this.announceTimer) {
      clearTimeout(this.announceTimer);
      this.announceTimer = null;
    }
    if (this.periodicAnnounceInterval) {
      clearInterval(this.periodicAnnounceInterval);
      this.periodicAnnounceInterval = null;
    }
    if (this.socket && this.isActive) {
      // Enviar paquete "goodbye" (TTL=0) para limpiar caché en dispositivos de la red
      this.announce(0);
    }
    this.isActive = false;
    if (!this.socket) return Promise.resolve();
    const sock = this.socket;
    this.socket = null;
    return new Promise((resolve) => {
      try {
        sock.close(() => resolve());
      } catch {
        resolve();
      }
    });
  }
}

module.exports = {
  MDNS_MULTICAST_ADDR,
  MDNS_PORT,
  DEFAULT_MDNS_HOSTNAME,
  normalizeMdnsHostname,
  encodeDnsName,
  decodeDnsName,
  parseMdnsQuery,
  buildMdnsAResponse,
  pickBestIpForSender,
  LocalMdnsResponder
};
