/**
 * Respaldo en disco de las Biblias importadas (clave de localStorage `propresenter_custom_bibles`).
 *
 * La Biblia ocupa ~90 % del espejo general de localStorage (≈5,4 de 6 MB) y casi nunca cambia. Si viajara en
 * cada snapshot del espejo, se clonaría, enviaría por IPC y reescribiría en disco (dos archivos) con cada
 * cambio de estado. Por eso vive en su propio archivo, que solo se escribe cuando la Biblia cambia.
 *
 * Formato (v2): una primera línea de cabecera JSON `{ updatedAt, version, length, format: 2 }`, un salto de línea y a
 * continuación el texto de las Biblias TAL CUAL, sin volver a escaparlo. Así el hilo principal no serializa ni escapa
 * 5-6 M de caracteres en cada importación/borrado (24 ms de JSON.stringify), y el archivo se codifica una sola vez
 * aunque se escriba en dos ubicaciones. `length` permite comprobar el respaldo leyendo solo la cabecera y detectar un
 * archivo truncado. El formato anterior (un único JSON con `bibles`) se sigue leyendo.
 * Escritura atómica (archivo temporal + renombrado) para no dejar archivos truncados si la app se cierra.
 */
const fs = require('fs');
const { writeFileAtomic, writeFileAtomicSync, createSerialRunner } = require('./atomic-write');

const BIBLES_STORAGE_KEY = 'propresenter_custom_bibles';
const HEADER_BYTES = 512;

function createPersistentBibles({ getPaths, getVersion = () => '', debounceMs = 600, logger = console }) {
  let cached; // undefined = sin cargar, null = sin respaldo, string = contenido
  let pending = null;
  let timer = null;
  const runner = createSerialRunner({ onError: (err) => logger.warn('[PersistentBibles] Error de escritura:', err && err.message) });

  let pendingFingerprint = '';
  let cachedFingerprint; // undefined = sin leer de disco

  // Cabecera de una línea + contenido crudo, ya codificado a bytes (se reutiliza para todos los destinos).
  // `fingerprint` (opcional) lo calcula el renderer sobre las Biblias en memoria: permite comprobar al arrancar,
  // sin leer ni parsear el archivo completo, que el respaldo refleja lo que hay en IndexedDB.
  const buildPayload = (bibles, fingerprint) => {
    const header = { updatedAt: new Date().toISOString(), version: getVersion(), length: bibles.length, format: 2 };
    if (fingerprint) header.fingerprint = fingerprint;
    return Buffer.from(JSON.stringify(header) + '\n' + bibles, 'utf8');
  };

  // Devuelve el texto de las Biblias de un archivo (v2 o anterior), o null si no es válido o está truncado
  function parseBiblesFile(text) {
    const newline = text.indexOf('\n');
    if (newline > 0 && newline < 2048) {
      let header = null;
      try { header = JSON.parse(text.slice(0, newline)); } catch (_) { header = null; }
      if (header && header.format === 2 && typeof header.length === 'number') {
        const payload = text.slice(newline + 1);
        return payload.length === header.length ? payload : null; // largo distinto = archivo truncado
      }
    }
    const legacy = JSON.parse(text); // formato anterior: un único JSON con la clave `bibles`
    return legacy && typeof legacy.bibles === 'string' ? legacy.bibles : null;
  }

  function load() {
    if (cached !== undefined) return cached;
    for (const filePath of getPaths()) {
      try {
        if (!fs.existsSync(filePath)) continue;
        const bibles = parseBiblesFile(fs.readFileSync(filePath, 'utf8'));
        if (typeof bibles === 'string') {
          cached = bibles;
          return cached;
        }
      } catch (err) {
        logger.warn('[PersistentBibles] Error leyendo respaldo de Biblias:', filePath, err.message);
      }
    }
    cached = null;
    return cached;
  }

  // Lee solo la cabecera: { length, fingerprint } o null si no existe o no es legible.
  // Los archivos del formato anterior (un único JSON) informan length -1 y sin huella.
  function readHeader(filePath) {
    let fd = null;
    try {
      fd = fs.openSync(filePath, 'r');
      const buf = Buffer.alloc(HEADER_BYTES);
      const read = fs.readSync(fd, buf, 0, HEADER_BYTES, 0);
      const text = buf.toString('utf8', 0, read);
      const newline = text.indexOf('\n');
      if (newline > 0) {
        try {
          const header = JSON.parse(text.slice(0, newline));
          if (header && header.format === 2 && typeof header.length === 'number') {
            return { length: header.length, fingerprint: typeof header.fingerprint === 'string' ? header.fingerprint : '' };
          }
        } catch (_) { /* no es una cabecera v2 */ }
      }
      const match = /"length":(\d+)/.exec(text);
      return { length: match ? Number(match[1]) : -1, fingerprint: '' };
    } catch (_) {
      return null;
    } finally {
      if (fd !== null) { try { fs.closeSync(fd); } catch (_) {} }
    }
  }

  function readFirstHeader() {
    for (const filePath of getPaths()) {
      const header = readHeader(filePath);
      if (header && header.length >= 0) return header;
    }
    return null;
  }

  /** Largo del respaldo en disco, o -1 si no existe o no es legible. Barato: no parsea el contenido. */
  function getLength() {
    if (typeof cached === 'string') return cached.length;
    const header = readFirstHeader();
    return header ? header.length : -1;
  }

  /** { length, fingerprint } del respaldo (length -1 si no existe). Lee solo la cabecera, una vez por sesión. */
  function getInfo() {
    if (cachedFingerprint === undefined) {
      const header = readFirstHeader();
      cachedFingerprint = header ? header.fingerprint : '';
    }
    return { length: getLength(), fingerprint: cachedFingerprint };
  }

  async function writePendingAsync() {
    if (typeof pending !== 'string') return false;
    const bibles = pending;
    const fingerprint = pendingFingerprint;
    pending = null;
    const serialized = buildPayload(bibles, fingerprint);
    for (const filePath of getPaths()) {
      try {
        await writeFileAtomic(filePath, serialized);
      } catch (err) {
        logger.warn('[PersistentBibles] No se pudo escribir respaldo de Biblias en:', filePath, err.message);
      }
    }
    return true;
  }

  /** Escritura asíncrona serializada: nunca hay dos escrituras de Biblias en vuelo. */
  function flush() {
    return runner.request(writePendingAsync);
  }

  function flushSync() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (typeof pending !== 'string') return false;
    const bibles = pending;
    const fingerprint = pendingFingerprint;
    pending = null;
    const serialized = buildPayload(bibles, fingerprint);
    for (const filePath of getPaths()) {
      try {
        writeFileAtomicSync(filePath, serialized);
      } catch (err) {
        logger.warn('[PersistentBibles] No se pudo escribir respaldo de Biblias en:', filePath, err.message);
      }
    }
    return true;
  }

  /** Programa la escritura (con debounce). Devuelve false si el valor no es un texto. */
  function schedule(bibles, fingerprint = '') {
    if (typeof bibles !== 'string') return false;
    pending = bibles;
    pendingFingerprint = typeof fingerprint === 'string' ? fingerprint : '';
    cached = bibles;
    cachedFingerprint = pendingFingerprint;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, debounceMs);
    return true;
  }

  function hasPending() {
    return typeof pending === 'string';
  }

  // true mientras una escritura asíncrona está en vuelo (`pending` ya se vació al empezar)
  function isBusy() {
    return runner.isBusy();
  }

  return { load, getLength, getInfo, schedule, flush, flushSync, hasPending, isBusy, idle: () => runner.idle() };
}

module.exports = { createPersistentBibles, BIBLES_STORAGE_KEY };
