/**
 * CapyWorship - Servicio de Respaldo y Restauración en 1 Clic (.capybackup)
 * Empaqueta en un único archivo comprimido (gzip JSON) toda la biblioteca de la iglesia:
 * canciones/shows, plantillas, biblias, sesiones, combinaciones globales y configuración.
 * Antes de restaurar, genera automáticamente un respaldo preventivo en <userData>/backups/.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { writeFileAtomicSync } = require('./atomic-write');

const BACKUP_FORMAT = 'capyworship-backup';
const BACKUP_SCHEMA_VERSION = 1;
const MAX_BACKUP_BYTES = 150 * 1024 * 1024; // 150 MB límite de seguridad

function safeReadJson(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function safeJsonArrayLength(serialized) {
  if (typeof serialized !== 'string' || !serialized.trim()) return 0;
  try {
    const parsed = JSON.parse(serialized);
    if (Array.isArray(parsed)) return parsed.length;
    if (parsed && typeof parsed === 'object') return Object.keys(parsed).length;
  } catch (_) {}
  return 0;
}

function sanitizeIdForPath(id) {
  if (typeof id !== 'string') return '';
  const trimmed = id.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    return '';
  }
  return trimmed;
}

function parseBackupBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('El archivo de respaldo está vacío.');
  }
  if (buffer.length > MAX_BACKUP_BYTES) {
    throw new Error('El archivo de respaldo supera el tamaño máximo permitido (150 MB).');
  }

  let rawText = '';
  const isGzip = buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  try {
    rawText = isGzip ? zlib.gunzipSync(buffer).toString('utf8') : buffer.toString('utf8');
  } catch (err) {
    throw new Error(`No se pudo descomprimir el archivo de respaldo: ${err?.message || err}`);
  }

  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch (_) {
    throw new Error('El archivo seleccionado no es un respaldo válido de CapyWorship (JSON inválido).');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Formato de respaldo inválido.');
  }
  if (parsed.format !== BACKUP_FORMAT) {
    throw new Error('El archivo no corresponde a un respaldo de CapyWorship (.capybackup).');
  }
  if (Number(parsed.schemaVersion) !== BACKUP_SCHEMA_VERSION) {
    throw new Error(`Versión de esquema de respaldo no soportada: ${parsed.schemaVersion}`);
  }
  if (!parsed.data || typeof parsed.data !== 'object') {
    throw new Error('El archivo de respaldo no contiene bloque de datos.');
  }

  return parsed;
}

function computeBackupSummary(data) {
  const storage = data?.storage && typeof data.storage === 'object' ? data.storage : {};
  const decksCount = safeJsonArrayLength(storage.propresenter_decks);
  const songTemplates = safeJsonArrayLength(storage.propresenter_templates);
  const scriptureTemplates = safeJsonArrayLength(storage.propresenter_scripture_templates);
  const biblesCount = safeJsonArrayLength(data?.bibles || storage.propresenter_custom_bibles);
  const sessionsItems = data?.sessions?.items && typeof data.sessions.items === 'object'
    ? Object.keys(data.sessions.items).length
    : (Array.isArray(data?.sessions?.index?.sessions) ? data.sessions.index.sessions.length : 0);
  const combinationsItems = data?.combinations?.items && typeof data.combinations.items === 'object'
    ? Object.keys(data.combinations.items).length
    : (Array.isArray(data?.combinations?.index?.combinations) ? data.combinations.index.combinations.length : 0);

  return {
    decksCount,
    templatesCount: songTemplates + scriptureTemplates,
    biblesCount,
    sessionsCount: sessionsItems,
    combinationsCount: combinationsItems,
    hasAppSettings: Boolean(data?.appSettings && typeof data.appSettings === 'object')
  };
}

function createBackupService({
  userDataDir,
  getAppVersion = () => '0.0.0',
  getPersistentDbPaths = null,
  getBiblesPaths = null
} = {}) {
  if (!userDataDir || typeof userDataDir !== 'string') {
    throw new Error('createBackupService requiere userDataDir');
  }

  const resolveDbPaths = () => {
    if (typeof getPersistentDbPaths === 'function') {
      const list = getPersistentDbPaths();
      if (Array.isArray(list) && list.length > 0) return list;
    }
    return [path.join(userDataDir, 'capyworship-database.json')];
  };

  const resolveBiblesPaths = () => {
    if (typeof getBiblesPaths === 'function') {
      const list = getBiblesPaths();
      if (Array.isArray(list) && list.length > 0) return list;
    }
    return [path.join(userDataDir, 'capyworship-bibles.json')];
  };

  function readStorageFromDisk() {
    for (const dbPath of resolveDbPaths()) {
      const parsed = safeReadJson(dbPath);
      if (parsed && parsed.storage && typeof parsed.storage === 'object') {
        return parsed.storage;
      }
    }
    return {};
  }

  function readBiblesFromDisk() {
    for (const biblesPath of resolveBiblesPaths()) {
      const parsed = safeReadJson(biblesPath);
      if (parsed && typeof parsed.bibles === 'string') {
        return parsed.bibles;
      }
    }
    return null;
  }

  function readSessionsFromDisk() {
    const sessionsDir = path.join(userDataDir, 'sessions');
    const index = safeReadJson(path.join(sessionsDir, 'index.json'));
    const items = {};
    if (fs.existsSync(sessionsDir)) {
      let entries = [];
      try {
        entries = fs.readdirSync(sessionsDir, { withFileTypes: true });
      } catch (_) {
        entries = [];
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const safeId = sanitizeIdForPath(entry.name);
        if (!safeId) continue;
        const sessionJson = safeReadJson(path.join(sessionsDir, safeId, 'session.json'));
        if (sessionJson) {
          items[safeId] = sessionJson;
        }
      }
    }
    return { index, items };
  }

  function readCombinationsFromDisk() {
    const combinationsDir = path.join(userDataDir, 'library', 'combinations');
    const index = safeReadJson(path.join(combinationsDir, 'index.json'));
    const items = {};
    if (fs.existsSync(combinationsDir)) {
      let entries = [];
      try {
        entries = fs.readdirSync(combinationsDir, { withFileTypes: true });
      } catch (_) {
        entries = [];
      }
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name === 'index.json') continue;
        const id = sanitizeIdForPath(entry.name.replace(/\.json$/i, ''));
        if (!id) continue;
        const itemJson = safeReadJson(path.join(combinationsDir, entry.name));
        if (itemJson) {
          items[id] = itemJson;
        }
      }
    }
    return { index, items };
  }

  function buildBackupPayload({ storageSnapshot = null, includeBibles = true } = {}) {
    const storage = storageSnapshot && typeof storageSnapshot === 'object'
      ? { ...storageSnapshot }
      : readStorageFromDisk();

    let bibles = null;
    if (includeBibles) {
      if (typeof storage.propresenter_custom_bibles === 'string') {
        bibles = storage.propresenter_custom_bibles;
      } else {
        bibles = readBiblesFromDisk();
      }
    }
    // Evitar duplicar las biblias dentro de storage y bibles a la vez
    delete storage.propresenter_custom_bibles;

    const sessions = readSessionsFromDisk();
    const combinations = readCombinationsFromDisk();
    const appSettings = safeReadJson(path.join(userDataDir, 'appsettings.json'));

    const data = {
      storage,
      bibles,
      sessions,
      combinations,
      appSettings
    };

    const summary = computeBackupSummary(data);

    return {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion: String(getAppVersion() || '0.0.0'),
      createdAt: new Date().toISOString(),
      summary,
      data
    };
  }

  function exportBackupToFile(destFilePath, options = {}) {
    if (!destFilePath || typeof destFilePath !== 'string') {
      throw new Error('Ruta de destino inválida para el respaldo.');
    }
    const payload = buildBackupPayload(options);
    const jsonBuffer = Buffer.from(JSON.stringify(payload), 'utf8');
    const compressed = zlib.gzipSync(jsonBuffer, { level: 6 });
    writeFileAtomicSync(destFilePath, compressed);
    return {
      ok: true,
      filePath: destFilePath,
      sizeBytes: compressed.length,
      appVersion: payload.appVersion,
      createdAt: payload.createdAt,
      summary: payload.summary
    };
  }

  function inspectBackupFile(filePath) {
    try {
      if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
        return { ok: false, error: 'El archivo de respaldo no existe.' };
      }
      const stat = fs.statSync(filePath);
      const buffer = fs.readFileSync(filePath);
      const parsed = parseBackupBuffer(buffer);
      const summary = computeBackupSummary(parsed.data);
      return {
        ok: true,
        filePath,
        sizeBytes: stat.size,
        appVersion: parsed.appVersion || 'desconocida',
        createdAt: parsed.createdAt || null,
        summary
      };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  function restoreBackupFromFile(filePath, { createSafetyBackup = true } = {}) {
    if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
      throw new Error('El archivo de respaldo no existe.');
    }
    const buffer = fs.readFileSync(filePath);
    const parsed = parseBackupBuffer(buffer);
    const data = parsed.data;
    const summary = computeBackupSummary(data);

    let safetyBackupPath = null;
    if (createSafetyBackup) {
      const backupsDir = path.join(userDataDir, 'backups');
      fs.mkdirSync(backupsDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      safetyBackupPath = path.join(backupsDir, `pre-restore-${stamp}.capybackup`);
      try {
        exportBackupToFile(safetyBackupPath, { includeBibles: true });
      } catch (err) {
        console.warn('[Backup] No se pudo crear respaldo preventivo:', err?.message || err);
        safetyBackupPath = null;
      }
    }

    const nowIso = new Date().toISOString();
    const restoredStorage = data.storage && typeof data.storage === 'object' ? { ...data.storage } : {};

    // 1. Restaurar base principal (capyworship-database.json y espejo en Documentos)
    const dbSerialized = JSON.stringify({
      updatedAt: nowIso,
      version: String(getAppVersion() || '0.0.0'),
      storage: restoredStorage
    });
    for (const dbPath of resolveDbPaths()) {
      writeFileAtomicSync(dbPath, dbSerialized);
    }

    // 2. Restaurar biblias si el respaldo las incluye
    if (typeof data.bibles === 'string') {
      const biblesSerialized = JSON.stringify({
        updatedAt: nowIso,
        version: String(getAppVersion() || '0.0.0'),
        length: data.bibles.length,
        fingerprint: '',
        bibles: data.bibles
      });
      for (const biblesPath of resolveBiblesPaths()) {
        writeFileAtomicSync(biblesPath, biblesSerialized);
      }
    }

    // 3. Restaurar sesiones
    if (data.sessions && typeof data.sessions === 'object') {
      const sessionsDir = path.join(userDataDir, 'sessions');
      fs.mkdirSync(sessionsDir, { recursive: true });
      if (data.sessions.index && typeof data.sessions.index === 'object') {
        writeFileAtomicSync(path.join(sessionsDir, 'index.json'), JSON.stringify(data.sessions.index, null, 2));
      }
      if (data.sessions.items && typeof data.sessions.items === 'object') {
        for (const [rawId, sessionObj] of Object.entries(data.sessions.items)) {
          const safeId = sanitizeIdForPath(rawId);
          if (!safeId || !sessionObj || typeof sessionObj !== 'object') continue;
          const sessionDir = path.join(sessionsDir, safeId);
          fs.mkdirSync(sessionDir, { recursive: true });
          writeFileAtomicSync(path.join(sessionDir, 'session.json'), JSON.stringify(sessionObj, null, 2));
        }
      }
    }

    // 4. Restaurar combinaciones globales
    if (data.combinations && typeof data.combinations === 'object') {
      const combinationsDir = path.join(userDataDir, 'library', 'combinations');
      fs.mkdirSync(combinationsDir, { recursive: true });
      if (data.combinations.index && typeof data.combinations.index === 'object') {
        writeFileAtomicSync(
          path.join(combinationsDir, 'index.json'),
          JSON.stringify(data.combinations.index, null, 2)
        );
      }
      if (data.combinations.items && typeof data.combinations.items === 'object') {
        for (const [rawId, combObj] of Object.entries(data.combinations.items)) {
          const safeId = sanitizeIdForPath(rawId);
          if (!safeId || !combObj || typeof combObj !== 'object') continue;
          writeFileAtomicSync(
            path.join(combinationsDir, `${safeId}.json`),
            JSON.stringify(combObj, null, 2)
          );
        }
      }
    }

    // 5. Restaurar appsettings.json de userData si existe en el respaldo
    if (data.appSettings && typeof data.appSettings === 'object') {
      writeFileAtomicSync(
        path.join(userDataDir, 'appsettings.json'),
        JSON.stringify(data.appSettings, null, 2)
      );
    }

    return {
      ok: true,
      safetyBackupPath,
      summary,
      restoredStorage,
      restoredBibles: typeof data.bibles === 'string' ? data.bibles : null
    };
  }

  return {
    buildBackupPayload,
    exportBackupToFile,
    inspectBackupFile,
    restoreBackupFromFile
  };
}

module.exports = {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseBackupBuffer,
  computeBackupSummary,
  createBackupService
};
