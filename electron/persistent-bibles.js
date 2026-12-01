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

  // Cabecera de una línea + contenido crudo, ya codificado a bytes (se reutiliza para todos los destinos)
  const buildPayload = (bibles) => Buffer.from(
    JSON.stringify({ updatedAt: new Date().toISOString(), version: getVersion(), length: bibles.length, format: 2 }) + '\n' + bibles,
    'utf8'
  );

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

  function readHeaderLength(filePath) {
    let fd = null;
    try {
      fd = fs.openSync(filePath, 'r');
      const buf = Buffer.alloc(HEADER_BYTES);
      const read = fs.readSync(fd, buf, 0, HEADER_BYTES, 0);
      const match = /"length":(\d+)/.exec(buf.toString('utf8', 0, read));
      return match ? Number(match[1]) : -1;
    } catch (_) {
      return -1;
    } finally {
      if (fd !== null) { try { fs.closeSync(fd); } catch (_) {} }
    }
  }

  /** Largo del respaldo en disco, o -1 si no existe o no es legible. Barato: no parsea el contenido. */
  function getLength() {
    if (typeof cached === 'string') return cached.length;
    for (const filePath of getPaths()) {
      const len = readHeaderLength(filePath);
      if (len >= 0) return len;
    }
    return -1;
  }

  async function writePendingAsync() {
    if (typeof pending !== 'string') return false;
    const bibles = pending;
    pending = null;
    const serialized = buildPayload(bibles);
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
    pending = null;
    const serialized = buildPayload(bibles);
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
  function schedule(bibles) {
    if (typeof bibles !== 'string') return false;
    pending = bibles;
    cached = bibles;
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

  return { load, getLength, schedule, flush, flushSync, hasPending, idle: () => runner.idle() };
}

module.exports = { createPersistentBibles, BIBLES_STORAGE_KEY };
