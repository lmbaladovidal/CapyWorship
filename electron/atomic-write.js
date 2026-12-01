/**
 * Escritura de archivos atómica y serializada para los respaldos en disco.
 *
 * - writeFileAtomic / writeFileAtomicSync: escriben a `<archivo>.tmp` y lo renombran sobre el destino, de modo
 *   que un cierre o corte a mitad de la escritura nunca deja el archivo final truncado. En Windows el renombrado
 *   puede fallar de forma transitoria (antivirus, indexador): se reintenta unas veces antes de rendirse.
 * - createSerialRunner: garantiza una sola escritura en vuelo. Si llegan pedidos mientras hay una en curso, se
 *   marca "otra vuelta" y se ejecuta al terminar, sin solapar escrituras al mismo archivo.
 */
const fs = require('fs');
const path = require('path');

const RETRYABLE_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const DEFAULT_RETRIES = 4;
const DEFAULT_DELAY_MS = 40;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch (_) {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* espera activa mínima */ }
  }
}

async function writeFileAtomic(filePath, data, { retries = DEFAULT_RETRIES, delayMs = DEFAULT_DELAY_MS } = {}) {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  try {
    await fs.promises.writeFile(tmpPath, data, 'utf8');
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.promises.rename(tmpPath, filePath);
        return;
      } catch (err) {
        if (attempt >= retries || !RETRYABLE_CODES.has(err && err.code)) throw err;
        await sleep(delayMs * (attempt + 1));
      }
    }
  } catch (err) {
    try { await fs.promises.unlink(tmpPath); } catch (_) {}
    throw err;
  }
}

function writeFileAtomicSync(filePath, data, { retries = DEFAULT_RETRIES, delayMs = DEFAULT_DELAY_MS } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  try {
    fs.writeFileSync(tmpPath, data, 'utf8');
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(tmpPath, filePath);
        return;
      } catch (err) {
        if (attempt >= retries || !RETRYABLE_CODES.has(err && err.code)) throw err;
        sleepSync(delayMs * (attempt + 1));
      }
    }
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch (_) {}
    throw err;
  }
}

function createSerialRunner({ onError = () => {} } = {}) {
  let current = null;
  let again = false;
  return {
    /** Ejecuta `job` ahora o, si ya hay una escritura en curso, una vez más al terminar. */
    request(job) {
      if (current) {
        again = true;
        return current;
      }
      current = (async () => {
        try {
          do {
            again = false;
            try {
              await job();
            } catch (err) {
              onError(err);
            }
          } while (again);
        } finally {
          current = null;
        }
      })();
      return current;
    },
    /** Promesa que se resuelve cuando no queda ninguna escritura en curso. */
    idle() {
      return current || Promise.resolve();
    },
    isBusy() {
      return current !== null;
    }
  };
}

module.exports = { writeFileAtomic, writeFileAtomicSync, createSerialRunner };
