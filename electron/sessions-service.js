/**
 * CapyWorship - Sessions (Workspaces) Service (Electron Main Process)
 *
 * Aísla por sesión las carpetas virtuales (SessionItemRef) y una carpeta física dedicada
 * en disco (`userData/sessions/<sessionId>/local_media/`) sin duplicar ni borrar nunca
 * los recursos globales de la biblioteca (canciones, shows, templates, medios globales).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeFileAtomic, writeFileAtomicSync } = require('./atomic-write');
const { scanPhysicalFolder } = require('./physical-folder-scan');
const {
  SYSTEM_COMBINATIONS_FOLDER_ID,
  SYSTEM_COMBINATIONS_FOLDER,
  isSystemProtectedFolderId
} = require('./combinations-service');

const DEFAULT_SESSION_ID = 'sess_principal';
const DEFAULT_SESSION_NAME = 'Sesión Principal';
const DEFAULT_COLOR_PALETTE = 'isacar';
const VALID_COLOR_PALETTES = new Set([
  'ruben',
  'simeon',
  'levi',
  'juda',
  'isacar',
  'zabulon',
  'dan',
  'neftali',
  'gad',
  'aser',
  'jose',
  'benjamin'
]);
const LEGACY_COLOR_PALETTE_MAP = {
  sardio: 'ruben',
  topacio: 'simeon',
  carbunclo: 'levi',
  esmeralda: 'juda',
  zafiro: 'isacar',
  diamante: 'zabulon',
  jacinto: 'dan',
  agata: 'neftali',
  amatista: 'gad',
  berilo: 'aser',
  onice: 'jose',
  jaspe: 'benjamin',
  default: 'isacar',
  ocean: 'aser',
  emerald: 'juda',
  violet: 'gad',
  crimson: 'ruben',
  midnight: 'jose'
};
const VALID_ITEM_TYPES = new Set(['song', 'show', 'template', 'media', 'local_file', 'combination']);

function normalizeColorPalette(paletteId) {
  if (typeof paletteId !== 'string') return DEFAULT_COLOR_PALETTE;
  const trimmed = paletteId.trim().toLowerCase();
  if (VALID_COLOR_PALETTES.has(trimmed)) return trimmed;
  if (LEGACY_COLOR_PALETTE_MAP[trimmed]) return LEGACY_COLOR_PALETTE_MAP[trimmed];
  return DEFAULT_COLOR_PALETTE;
}

function generateSessionId() {
  const rand = crypto.randomBytes(4).toString('hex');
  return `sess_${Date.now().toString(36)}_${rand}`;
}

function sanitizeVirtualFolders(folders) {
  if (!Array.isArray(folders)) return [];
  return folders
    .filter((f) => f && typeof f === 'object' && typeof f.id === 'string' && f.id.trim() && !isSystemProtectedFolderId(f.id))
    .map((f, idx) => {
      const rawParent = typeof f.parentId === 'string' && f.parentId.trim() ? f.parentId.trim() : null;
      return {
        id: f.id.trim(),
        name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : `Carpeta ${idx + 1}`,
        parentId: rawParent && !isSystemProtectedFolderId(rawParent) ? rawParent : null,
        order: Number.isFinite(Number(f.order)) ? Number(f.order) : idx
      };
    });
}

function sanitizeSessionItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((it) => it && typeof it === 'object' && typeof it.id === 'string' && it.id.trim() && typeof it.refId === 'string' && it.refId.trim())
    .map((it, idx) => ({
      id: it.id.trim(),
      folderId: typeof it.folderId === 'string' && it.folderId.trim() ? it.folderId.trim() : null,
      type: VALID_ITEM_TYPES.has(it.type) ? it.type : 'media',
      refId: it.refId.trim(),
      order: Number.isFinite(Number(it.order)) ? Number(it.order) : idx
    }));
}

function sanitizeMediaState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const mediaFolders = Array.isArray(raw.mediaFolders)
    ? Array.from(new Set(raw.mediaFolders.filter((f) => typeof f === 'string' && f.trim()).map((f) => f.trim())))
    : ['General'];
  const physicalMediaFolders = Array.isArray(raw.physicalMediaFolders)
    ? raw.physicalMediaFolders
        .filter((f) => f && typeof f === 'object' && typeof f.path === 'string' && f.path.trim())
        .map((f) => ({
          path: f.path.trim(),
          name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : path.basename(f.path.trim()),
          isPhysical: true,
          addedAt: Number.isFinite(Number(f.addedAt)) ? Number(f.addedAt) : Date.now()
        }))
    : [];
  const mediaLibrary = Array.isArray(raw.mediaLibrary)
    ? raw.mediaLibrary
        .filter((m) => m && typeof m === 'object' && typeof m.url === 'string' && m.url.trim())
        .map(({ thumbnail, ...rest }) => rest)
    : [];
  const mediaQueue = Array.isArray(raw.mediaQueue)
    ? raw.mediaQueue
        .filter((q) => q && typeof q === 'object')
        .map(({ thumbnail, ...rest }) => rest)
    : [];
  return { mediaFolders, physicalMediaFolders, mediaLibrary, mediaQueue };
}

function createEmptyMediaState() {
  return {
    mediaFolders: ['General'],
    physicalMediaFolders: [],
    mediaLibrary: [],
    mediaQueue: []
  };
}

function isPathInsideDir(parentDir, targetPath) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function createSessionsService({
  getUserDataDir,
  openPath = async () => '',
  scanFolder = scanPhysicalFolder
} = {}) {
  if (typeof getUserDataDir !== 'function') {
    throw new Error('createSessionsService requiere getUserDataDir()');
  }

  const getSessionsRoot = () => path.join(getUserDataDir(), 'sessions');
  const getIndexPath = () => path.join(getSessionsRoot(), 'index.json');
  const getSessionDir = (sessionId) => path.join(getSessionsRoot(), sessionId);
  const getSessionFilePath = (sessionId) => path.join(getSessionDir(sessionId), 'session.json');
  const getLocalMediaDir = (sessionId) => path.join(getSessionDir(sessionId), 'local_media');

  function ensureSessionDirsSync(sessionId) {
    const sessionDir = getSessionDir(sessionId);
    const localMediaDir = getLocalMediaDir(sessionId);
    fs.mkdirSync(localMediaDir, { recursive: true });
    return { sessionDir, localMediaDir };
  }

  function readIndexRawSync() {
    const indexPath = getIndexPath();
    if (!fs.existsSync(indexPath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.sessions)) {
        return parsed;
      }
    } catch (err) {
      console.warn('[Sessions] Error leyendo sessions/index.json:', err.message);
    }
    return null;
  }

  function writeIndexSync(indexData) {
    writeFileAtomicSync(getIndexPath(), JSON.stringify(indexData, null, 2));
  }

  async function writeIndexAsync(indexData) {
    await writeFileAtomic(getIndexPath(), JSON.stringify(indexData, null, 2));
  }

  function normalizeMeta(rawMeta) {
    const id = String(rawMeta.id);
    const now = new Date().toISOString();
    return {
      id,
      name: typeof rawMeta.name === 'string' && rawMeta.name.trim() ? rawMeta.name.trim() : DEFAULT_SESSION_NAME,
      colorPalette: normalizeColorPalette(rawMeta.colorPalette),
      createdAt: typeof rawMeta.createdAt === 'string' ? rawMeta.createdAt : now,
      updatedAt: typeof rawMeta.updatedAt === 'string' ? rawMeta.updatedAt : now,
      physicalPath: getSessionDir(id)
    };
  }

  function readSessionFileSync(meta) {
    const filePath = getSessionFilePath(meta.id);
    ensureSessionDirsSync(meta.id);
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          return {
            meta: { ...meta, physicalPath: getSessionDir(meta.id) },
            virtualFolders: sanitizeVirtualFolders(parsed.virtualFolders),
            items: sanitizeSessionItems(parsed.items),
            mediaState: parsed.mediaState === null || parsed.mediaState === undefined
              ? null
              : sanitizeMediaState(parsed.mediaState),
            migratedFromLegacy: parsed.migratedFromLegacy === true
          };
        }
      } catch (err) {
        console.warn(`[Sessions] Error leyendo session.json de ${meta.id}:`, err.message);
      }
    }
    const fresh = {
      meta: { ...meta, physicalPath: getSessionDir(meta.id) },
      virtualFolders: [],
      items: [],
      mediaState: createEmptyMediaState(),
      migratedFromLegacy: true
    };
    writeFileAtomicSync(filePath, JSON.stringify(fresh, null, 2));
    return fresh;
  }

  function ensureInitialized() {
    fs.mkdirSync(getSessionsRoot(), { recursive: true });
    let indexData = readIndexRawSync();
    let needsSave = false;

    if (!indexData || !Array.isArray(indexData.sessions) || indexData.sessions.length === 0) {
      const now = new Date().toISOString();
      const defaultMeta = {
        id: DEFAULT_SESSION_ID,
        name: DEFAULT_SESSION_NAME,
        colorPalette: DEFAULT_COLOR_PALETTE,
        createdAt: now,
        updatedAt: now,
        physicalPath: getSessionDir(DEFAULT_SESSION_ID)
      };
      ensureSessionDirsSync(DEFAULT_SESSION_ID);

      const sessionFile = getSessionFilePath(DEFAULT_SESSION_ID);
      if (!fs.existsSync(sessionFile)) {
        const defaultState = {
          meta: defaultMeta,
          virtualFolders: [],
          items: [],
          mediaState: null,
          migratedFromLegacy: false
        };
        writeFileAtomicSync(sessionFile, JSON.stringify(defaultState, null, 2));
      }

      indexData = {
        activeSessionId: DEFAULT_SESSION_ID,
        sessions: [defaultMeta]
      };
      writeIndexSync(indexData);
      return indexData;
    }

    const normalizedSessions = indexData.sessions
      .filter((s) => s && typeof s === 'object' && typeof s.id === 'string' && s.id.trim())
      .map((s) => {
        const norm = normalizeMeta(s);
        if (norm.physicalPath !== s.physicalPath) needsSave = true;
        return norm;
      });

    if (normalizedSessions.length === 0) {
      // Fallback si todas las entradas estaban corruptas
      fs.unlinkSync(getIndexPath());
      return ensureInitialized();
    }

    let activeSessionId = indexData.activeSessionId;
    if (!normalizedSessions.some((s) => s.id === activeSessionId)) {
      activeSessionId = normalizedSessions[0].id;
      needsSave = true;
    }

    const normalizedIndex = { activeSessionId, sessions: normalizedSessions };
    ensureSessionDirsSync(activeSessionId);
    if (needsSave) {
      writeIndexSync(normalizedIndex);
    }
    return normalizedIndex;
  }

  async function hydrateSessionState(meta) {
    const data = readSessionFileSync(meta);
    const localMediaPath = getLocalMediaDir(meta.id);
    let localFiles = [];
    try {
      const scanned = await scanFolder(localMediaPath);
      if (Array.isArray(scanned)) {
        localFiles = scanned.map((f) => ({
          ...f,
          relativePath: path.basename(f.filePath || f.name)
        }));
      }
    } catch (_) {
      localFiles = [];
    }
    return {
      meta: data.meta,
      systemFolders: [SYSTEM_COMBINATIONS_FOLDER],
      virtualFolders: data.virtualFolders,
      items: data.items,
      mediaState: data.mediaState,
      migratedFromLegacy: data.migratedFromLegacy === true,
      localMediaPath,
      localFiles
    };
  }

  async function list() {
    return ensureInitialized();
  }

  async function getActive() {
    const index = ensureInitialized();
    const activeMeta = index.sessions.find((s) => s.id === index.activeSessionId) || index.sessions[0];
    return hydrateSessionState(activeMeta);
  }

  async function create(name) {
    const index = ensureInitialized();
    const cleanName = typeof name === 'string' && name.trim() ? name.trim() : `Sesión ${index.sessions.length + 1}`;
    const id = generateSessionId();
    const now = new Date().toISOString();
    const meta = {
      id,
      name: cleanName,
      colorPalette: DEFAULT_COLOR_PALETTE,
      createdAt: now,
      updatedAt: now,
      physicalPath: getSessionDir(id)
    };

    ensureSessionDirsSync(id);
    const sessionState = {
      meta,
      virtualFolders: [],
      items: [],
      mediaState: createEmptyMediaState(),
      migratedFromLegacy: true
    };
    await writeFileAtomic(getSessionFilePath(id), JSON.stringify(sessionState, null, 2));

    const updatedIndex = {
      activeSessionId: index.activeSessionId,
      sessions: [...index.sessions, meta]
    };
    await writeIndexAsync(updatedIndex);

    return hydrateSessionState(meta);
  }

  async function switchSession(sessionId) {
    const index = ensureInitialized();
    const target = index.sessions.find((s) => s.id === sessionId);
    if (!target) {
      throw new Error(`Sesión no encontrada: ${sessionId}`);
    }
    const updatedIndex = {
      activeSessionId: target.id,
      sessions: index.sessions
    };
    await writeIndexAsync(updatedIndex);
    return hydrateSessionState(target);
  }

  async function rename(sessionId, newName) {
    const index = ensureInitialized();
    const trimmed = typeof newName === 'string' ? newName.trim() : '';
    if (!trimmed) {
      throw new Error('El nombre de la sesión no puede estar vacío.');
    }
    const targetIdx = index.sessions.findIndex((s) => s.id === sessionId);
    if (targetIdx === -1) {
      throw new Error(`Sesión no encontrada: ${sessionId}`);
    }
    const now = new Date().toISOString();
    const updatedMeta = {
      ...index.sessions[targetIdx],
      name: trimmed,
      updatedAt: now,
      physicalPath: getSessionDir(sessionId)
    };
    const nextSessions = index.sessions.slice();
    nextSessions[targetIdx] = updatedMeta;

    const currentState = readSessionFileSync(updatedMeta);
    await writeFileAtomic(
      getSessionFilePath(sessionId),
      JSON.stringify({ ...currentState, meta: updatedMeta }, null, 2)
    );
    await writeIndexAsync({
      activeSessionId: index.activeSessionId,
      sessions: nextSessions
    });

    return updatedMeta;
  }

  async function setColorPalette(sessionId, paletteId) {
    const index = ensureInitialized();
    const targetId = sessionId || index.activeSessionId;
    const targetIdx = index.sessions.findIndex((s) => s.id === targetId);
    if (targetIdx === -1) {
      throw new Error(`Sesión no encontrada: ${targetId}`);
    }
    const normalizedPalette = normalizeColorPalette(paletteId);
    const now = new Date().toISOString();
    const updatedMeta = {
      ...index.sessions[targetIdx],
      colorPalette: normalizedPalette,
      updatedAt: now,
      physicalPath: getSessionDir(targetId)
    };
    const nextSessions = index.sessions.slice();
    nextSessions[targetIdx] = updatedMeta;

    const currentState = readSessionFileSync(updatedMeta);
    await writeFileAtomic(
      getSessionFilePath(targetId),
      JSON.stringify({ ...currentState, meta: updatedMeta }, null, 2)
    );
    await writeIndexAsync({
      activeSessionId: index.activeSessionId,
      sessions: nextSessions
    });

    return updatedMeta;
  }

  async function deleteSession(sessionId) {
    const index = ensureInitialized();
    if (index.sessions.length <= 1) {
      return false;
    }
    const target = index.sessions.find((s) => s.id === sessionId);
    if (!target) {
      return false;
    }

    const sessionsRoot = getSessionsRoot();
    const targetDir = getSessionDir(sessionId);
    if (!isPathInsideDir(sessionsRoot, targetDir)) {
      throw new Error('Ruta de sesión fuera del directorio permitido.');
    }

    const remaining = index.sessions.filter((s) => s.id !== sessionId);
    const nextActiveId = index.activeSessionId === sessionId ? remaining[0].id : index.activeSessionId;

    await writeIndexAsync({
      activeSessionId: nextActiveId,
      sessions: remaining
    });

    try {
      await fs.promises.rm(targetDir, { recursive: true, force: true });
    } catch (err) {
      console.warn(`[Sessions] No se pudo eliminar la carpeta física de ${sessionId}:`, err.message);
    }

    return true;
  }

  async function saveFolders(sessionId, virtualFolders, items, options = {}) {
    const index = ensureInitialized();
    const targetIdx = index.sessions.findIndex((s) => s.id === sessionId);
    if (targetIdx === -1) {
      throw new Error(`Sesión no encontrada: ${sessionId}`);
    }
    const now = new Date().toISOString();
    const updatedMeta = {
      ...index.sessions[targetIdx],
      updatedAt: now,
      physicalPath: getSessionDir(sessionId)
    };
    const existing = readSessionFileSync(updatedMeta);
    const nextState = {
      meta: updatedMeta,
      virtualFolders: sanitizeVirtualFolders(virtualFolders),
      items: sanitizeSessionItems(items),
      mediaState: existing.mediaState,
      migratedFromLegacy: options.markMigrated === true ? true : existing.migratedFromLegacy === true
    };
    await writeFileAtomic(getSessionFilePath(sessionId), JSON.stringify(nextState, null, 2));

    const nextSessions = index.sessions.slice();
    nextSessions[targetIdx] = updatedMeta;
    await writeIndexAsync({
      activeSessionId: index.activeSessionId,
      sessions: nextSessions
    });
  }

  async function saveMediaState(sessionId, mediaState) {
    const index = ensureInitialized();
    const targetId = sessionId || index.activeSessionId;
    const targetIdx = index.sessions.findIndex((s) => s.id === targetId);
    if (targetIdx === -1) {
      throw new Error(`Sesión no encontrada: ${targetId}`);
    }
    const now = new Date().toISOString();
    const updatedMeta = {
      ...index.sessions[targetIdx],
      updatedAt: now,
      physicalPath: getSessionDir(targetId)
    };
    const existing = readSessionFileSync(updatedMeta);
    const sanitized = sanitizeMediaState(mediaState) || createEmptyMediaState();
    const nextState = {
      ...existing,
      meta: updatedMeta,
      mediaState: sanitized
    };
    await writeFileAtomic(getSessionFilePath(targetId), JSON.stringify(nextState, null, 2));

    const nextSessions = index.sessions.slice();
    nextSessions[targetIdx] = updatedMeta;
    await writeIndexAsync({
      activeSessionId: index.activeSessionId,
      sessions: nextSessions
    });
    return sanitized;
  }

  async function openPhysicalFolder(sessionId) {
    const index = ensureInitialized();
    const targetId = sessionId || index.activeSessionId;
    const target = index.sessions.find((s) => s.id === targetId);
    if (!target) {
      throw new Error(`Sesión no encontrada: ${targetId}`);
    }
    const { localMediaDir } = ensureSessionDirsSync(target.id);
    await openPath(localMediaDir);
  }

  async function copyFilesToLocalMedia(sessionId, sourcePaths) {
    const index = ensureInitialized();
    const targetId = sessionId || index.activeSessionId;
    const target = index.sessions.find((s) => s.id === targetId);
    if (!target) {
      throw new Error(`Sesión no encontrada: ${targetId}`);
    }
    const { localMediaDir } = ensureSessionDirsSync(target.id);
    const copied = [];
    for (const srcPath of Array.isArray(sourcePaths) ? sourcePaths : []) {
      if (!srcPath || typeof srcPath !== 'string') continue;
      if (!fs.existsSync(srcPath)) continue;
      const ext = path.extname(srcPath);
      const base = path.basename(srcPath, ext);
      let destName = path.basename(srcPath);
      let destPath = path.join(localMediaDir, destName);
      let counter = 1;
      while (fs.existsSync(destPath) && path.resolve(srcPath) !== path.resolve(destPath)) {
        destName = `${base}_${counter}${ext}`;
        destPath = path.join(localMediaDir, destName);
        counter++;
      }
      if (path.resolve(srcPath) !== path.resolve(destPath)) {
        await fs.promises.copyFile(srcPath, destPath);
      }
      copied.push(destPath);
    }
    return hydrateSessionState(target);
  }

  function getLocalMediaPath(sessionId) {
    const index = ensureInitialized();
    const targetId = sessionId || index.activeSessionId;
    return getLocalMediaDir(targetId);
  }

  async function deleteVirtualFolder(sessionId, folderId) {
    if (!folderId || isSystemProtectedFolderId(folderId)) {
      return { ok: false, blocked: true, reason: 'system_folder_protected' };
    }
    const index = ensureInitialized();
    const targetId = sessionId || index.activeSessionId;
    const targetMeta = index.sessions.find((s) => s.id === targetId);
    if (!targetMeta) return { ok: false };
    const existing = readSessionFileSync(targetMeta);
    const toRemove = new Set([folderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of existing.virtualFolders) {
        if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
          toRemove.add(f.id);
          added = true;
        }
      }
    }
    const nextFolders = existing.virtualFolders.filter((f) => !toRemove.has(f.id));
    if (nextFolders.length === existing.virtualFolders.length) return { ok: false };
    const nextItems = existing.items.filter((it) => !toRemove.has(it.folderId));
    await saveFolders(targetId, nextFolders, nextItems);
    return { ok: true };
  }

  async function renameVirtualFolder(sessionId, folderId, newName) {
    if (!folderId || isSystemProtectedFolderId(folderId)) {
      return { ok: false, blocked: true, reason: 'system_folder_protected' };
    }
    const trimmed = typeof newName === 'string' ? newName.trim() : '';
    if (!trimmed) return { ok: false };
    const index = ensureInitialized();
    const targetId = sessionId || index.activeSessionId;
    const targetMeta = index.sessions.find((s) => s.id === targetId);
    if (!targetMeta) return { ok: false };
    const existing = readSessionFileSync(targetMeta);
    const idx = existing.virtualFolders.findIndex((f) => f.id === folderId);
    if (idx === -1) return { ok: false };
    const nextFolders = existing.virtualFolders.slice();
    nextFolders[idx] = { ...nextFolders[idx], name: trimmed };
    await saveFolders(targetId, nextFolders, existing.items);
    return { ok: true, folder: nextFolders[idx] };
  }

  async function moveVirtualFolder(sessionId, folderId, newParentId = null) {
    if (!folderId || isSystemProtectedFolderId(folderId) || isSystemProtectedFolderId(newParentId)) {
      return { ok: false, blocked: true, reason: 'system_folder_protected' };
    }
    const index = ensureInitialized();
    const targetId = sessionId || index.activeSessionId;
    const targetMeta = index.sessions.find((s) => s.id === targetId);
    if (!targetMeta) return { ok: false };
    const existing = readSessionFileSync(targetMeta);
    const idx = existing.virtualFolders.findIndex((f) => f.id === folderId);
    if (idx === -1) return { ok: false };
    const nextFolders = existing.virtualFolders.slice();
    nextFolders[idx] = { ...nextFolders[idx], parentId: newParentId || null };
    await saveFolders(targetId, nextFolders, existing.items);
    return { ok: true, folder: nextFolders[idx] };
  }

  return {
    ensureInitialized,
    list,
    getActive,
    create,
    switchSession,
    rename,
    setColorPalette,
    deleteSession,
    saveFolders,
    deleteVirtualFolder,
    renameVirtualFolder,
    moveVirtualFolder,
    saveMediaState,
    openPhysicalFolder,
    copyFilesToLocalMedia,
    getLocalMediaPath
  };
}

module.exports = {
  createSessionsService,
  DEFAULT_SESSION_ID,
  DEFAULT_SESSION_NAME,
  DEFAULT_COLOR_PALETTE,
  VALID_COLOR_PALETTES,
  SYSTEM_COMBINATIONS_FOLDER_ID,
  SYSTEM_COMBINATIONS_FOLDER,
  isSystemProtectedFolderId,
  normalizeColorPalette,
  sanitizeVirtualFolders,
  sanitizeSessionItems
};
