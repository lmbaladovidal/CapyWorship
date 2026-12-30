/**
 * CapyWorship - Global Video Combinations Service (Electron Main Process)
 *
 * Almacena las combinaciones de video de forma global en `<userData>/library/combinations/`
 * (`index.json` + `<combination-id>.json`), completamente separadas de `<userData>/sessions/<session-id>/`
 * para que sean comunes a todas las sesiones de usuario e inmunes al borrado o limpieza de sesiones.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fileURLToPath } = require('url');
const { writeFileAtomic, writeFileAtomicSync } = require('./atomic-write');

const SYSTEM_COMBINATIONS_FOLDER_ID = 'system-combinations';

const SYSTEM_COMBINATIONS_FOLDER = Object.freeze({
  id: SYSTEM_COMBINATIONS_FOLDER_ID,
  name: 'Combinaciones',
  scope: 'global',
  isSystem: true,
  icon: 'layers'
});

const VALID_TARGETS = new Set(['main', 'secondary']);
const VALID_TRANSITIONS = new Set(['cut', 'fade']);

function isSystemProtectedFolderId(folderId) {
  if (typeof folderId !== 'string') return false;
  return folderId.trim() === SYSTEM_COMBINATIONS_FOLDER_ID;
}

function generateUuidV4() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = crypto.randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isImageMediaCandidate(raw = {}) {
  if (raw.isImage === true) return true;
  const type = typeof raw.type === 'string' ? raw.type.toLowerCase() : '';
  if (type.startsWith('image/')) return true;
  const probe = `${raw.filePath || ''} ${raw.url || ''} ${raw.name || ''}`;
  return /\.(png|jpg|jpeg|gif|webp|svg|bmp|avif|jfif)(\?|$|\s)/i.test(probe);
}

function resolveLocalPathFromItem(item, libraryMediaDir) {
  if (!item || typeof item !== 'object') return '';

  if (typeof item.filePath === 'string' && item.filePath.trim()) {
    const rawFp = item.filePath.trim();
    if (!path.isAbsolute(rawFp) && libraryMediaDir) {
      return path.join(libraryMediaDir, rawFp);
    }
    return rawFp;
  }

  if (typeof item.libraryFileName === 'string' && item.libraryFileName.trim() && libraryMediaDir) {
    return path.join(libraryMediaDir, path.basename(item.libraryFileName.trim()));
  }

  if (typeof item.url === 'string' && item.url.trim().toLowerCase().startsWith('file://')) {
    try {
      return fileURLToPath(item.url.trim());
    } catch (_) {
      const stripped = decodeURIComponent(item.url.trim().replace(/^file:\/\/\/?/i, ''));
      return stripped;
    }
  }

  return '';
}

function sanitizeCombinationItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((it) => it && typeof it === 'object')
    .map((it, idx) => {
      const target = VALID_TARGETS.has(it.target) ? it.target : 'main';
      const isImage = isImageMediaCandidate(it);
      const rawOpacity = Number(it.opacity);
      const opacity = Number.isFinite(rawOpacity) ? Math.max(0, Math.min(1, rawOpacity)) : 1;
      const rawOrder = Number(it.order);
      const rawLayer = Number(it.layer);
      const mediaId = typeof it.mediaId === 'string' && it.mediaId.trim()
        ? it.mediaId.trim()
        : (typeof it.id === 'string' && it.id.trim() ? it.id.trim() : `media_ref_${idx}`);

      return {
        id: typeof it.id === 'string' && it.id.trim() ? it.id.trim() : `citem_${idx}_${mediaId}`,
        mediaId,
        target,
        layer: Number.isFinite(rawLayer) ? rawLayer : idx,
        order: Number.isFinite(rawOrder) ? rawOrder : idx,
        name: typeof it.name === 'string' && it.name.trim() ? it.name.trim() : `Medio ${idx + 1}`,
        url: typeof it.url === 'string' ? it.url.trim() : '',
        filePath: typeof it.filePath === 'string' ? it.filePath.trim() : '',
        libraryFileName: typeof it.libraryFileName === 'string' ? it.libraryFileName.trim() : '',
        type: typeof it.type === 'string' && it.type.trim()
          ? it.type.trim()
          : (isImage ? 'image/png' : 'video/mp4'),
        isImage,
        loop: it.loop !== undefined ? Boolean(it.loop) : target === 'secondary',
        opacity,
        blendMode: typeof it.blendMode === 'string' && it.blendMode.trim() ? it.blendMode.trim() : 'normal'
      };
    });
}

function sanitizePlaybackSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const transition = VALID_TRANSITIONS.has(src.transition) ? src.transition : 'fade';
  const rawFade = Number(src.fadeDuration);
  const rawOpacity = Number(src.opacity);
  const routingSrc = src.routing && typeof src.routing === 'object' ? src.routing : {};

  return {
    loop: true,
    syncStart: src.syncStart !== undefined ? Boolean(src.syncStart) : true,
    transition,
    fadeDuration: Number.isFinite(rawFade) && rawFade >= 0 ? Math.min(3000, Math.round(rawFade)) : 250,
    opacity: Number.isFinite(rawOpacity) ? Math.max(0, Math.min(1, rawOpacity)) : 1,
    routing: {
      audience: routingSrc.audience !== undefined ? Boolean(routingSrc.audience) : true,
      videowall: routingSrc.videowall !== undefined ? Boolean(routingSrc.videowall) : true,
      stageDisplay: routingSrc.stageDisplay !== undefined ? Boolean(routingSrc.stageDisplay) : true
    }
  };
}

function resolveUniqueCombinationName(desiredName, existingCombinations, excludeId = null) {
  const baseName = typeof desiredName === 'string' ? desiredName.trim() : '';
  if (!baseName) {
    throw new Error('El nombre de la combinación es obligatorio.');
  }
  const takenLower = new Set(
    (Array.isArray(existingCombinations) ? existingCombinations : [])
      .filter((c) => c && c.id !== excludeId && typeof c.name === 'string')
      .map((c) => c.name.trim().toLowerCase())
  );
  if (!takenLower.has(baseName.toLowerCase())) {
    return baseName;
  }
  let counter = 2;
  while (takenLower.has(`${baseName} (${counter})`.toLowerCase())) {
    counter++;
  }
  return `${baseName} (${counter})`;
}

function isSafeCombinationFileId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(id.trim());
}

function createCombinationsService({ getUserDataDir } = {}) {
  if (typeof getUserDataDir !== 'function') {
    throw new Error('createCombinationsService requiere getUserDataDir()');
  }

  const getLibraryRoot = () => path.join(getUserDataDir(), 'library');
  const getLibraryMediaDir = () => path.join(getLibraryRoot(), 'media');
  const getCombinationsDir = () => path.join(getLibraryRoot(), 'combinations');
  const getIndexPath = () => path.join(getCombinationsDir(), 'index.json');
  const getCombinationFilePath = (id) => path.join(getCombinationsDir(), `${id}.json`);

  function ensureDirsSync() {
    const mediaDir = getLibraryMediaDir();
    const combinationsDir = getCombinationsDir();
    fs.mkdirSync(mediaDir, { recursive: true });
    fs.mkdirSync(combinationsDir, { recursive: true });
    return { mediaDir, combinationsDir };
  }

  function normalizeCombinationRecord(raw, fallbackId = '') {
    if (!raw || typeof raw !== 'object') return null;
    const id = isSafeCombinationFileId(raw.id) ? raw.id.trim() : (isSafeCombinationFileId(fallbackId) ? fallbackId.trim() : '');
    if (!id) return null;
    const now = new Date().toISOString();
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Combinación sin nombre';
    const description = typeof raw.description === 'string' ? raw.description.trim() : '';

    return {
      id,
      name,
      description,
      folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt.trim() : now,
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : now,
      items: sanitizeCombinationItems(raw.items),
      playbackSettings: sanitizePlaybackSettings(raw.playbackSettings)
    };
  }

  function attachMediaIntegrity(combination) {
    if (!combination) return null;
    const mediaDir = getLibraryMediaDir();
    const itemsWithIntegrity = (combination.items || []).map((item) => {
      const localPath = resolveLocalPathFromItem(item, mediaDir);
      let missing = false;
      if (localPath) {
        missing = !fs.existsSync(localPath);
      } else if (!item.url) {
        missing = true;
      }
      return {
        ...item,
        missing
      };
    });
    const missingItems = itemsWithIntegrity
      .filter((it) => it.missing)
      .map((it) => ({ id: it.id, mediaId: it.mediaId, name: it.name, target: it.target }));

    return {
      ...combination,
      folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
      items: itemsWithIntegrity,
      hasMissingMedia: missingItems.length > 0,
      missingItems
    };
  }

  function readCombinationFileSync(id) {
    if (!isSafeCombinationFileId(id)) return null;
    const filePath = getCombinationFilePath(id);
    if (!fs.existsSync(filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return normalizeCombinationRecord(parsed, id);
    } catch (err) {
      console.warn(`[Combinations] Error leyendo ${id}.json:`, err.message);
      return null;
    }
  }

  function readAllRecordsOrderedSync() {
    const { combinationsDir } = ensureDirsSync();
    let orderedIds = [];
    const indexPath = getIndexPath();

    if (fs.existsSync(indexPath)) {
      try {
        const parsedIdx = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
        if (parsedIdx && Array.isArray(parsedIdx.order)) {
          orderedIds = parsedIdx.order.filter(isSafeCombinationFileId);
        } else if (parsedIdx && Array.isArray(parsedIdx.combinations)) {
          orderedIds = parsedIdx.combinations
            .map((entry) => (typeof entry === 'string' ? entry : entry?.id))
            .filter(isSafeCombinationFileId);
        }
      } catch (err) {
        console.warn('[Combinations] Error leyendo combinations/index.json:', err.message);
      }
    }

    const diskIds = fs.readdirSync(combinationsDir)
      .filter((fname) => fname.endsWith('.json') && fname !== 'index.json')
      .map((fname) => path.basename(fname, '.json'))
      .filter(isSafeCombinationFileId);

    const seen = new Set();
    const mergedIds = [];
    for (const id of [...orderedIds, ...diskIds]) {
      if (!seen.has(id)) {
        seen.add(id);
        mergedIds.push(id);
      }
    }

    const records = [];
    for (const id of mergedIds) {
      const rec = readCombinationFileSync(id);
      if (rec) records.push(rec);
    }

    if (!fs.existsSync(indexPath) && records.length === 0) {
      writeIndexSync([]);
    }

    return records;
  }

  function buildIndexPayload(records) {
    return {
      folder: SYSTEM_COMBINATIONS_FOLDER,
      updatedAt: new Date().toISOString(),
      order: records.map((r) => r.id),
      combinations: records.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description || '',
        folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        itemCount: Array.isArray(r.items) ? r.items.length : 0
      }))
    };
  }

  function writeIndexSync(records) {
    writeFileAtomicSync(getIndexPath(), JSON.stringify(buildIndexPayload(records), null, 2));
  }

  async function writeIndexAsync(records) {
    await writeFileAtomic(getIndexPath(), JSON.stringify(buildIndexPayload(records), null, 2));
  }

  async function list() {
    const records = readAllRecordsOrderedSync();
    return {
      folder: SYSTEM_COMBINATIONS_FOLDER,
      combinations: records.map(attachMediaIntegrity)
    };
  }

  async function getById(id) {
    ensureDirsSync();
    const rec = readCombinationFileSync(id);
    return rec ? attachMediaIntegrity(rec) : null;
  }

  async function save(payload = {}) {
    ensureDirsSync();
    const existing = readAllRecordsOrderedSync();
    const rawName = typeof payload.name === 'string' ? payload.name.trim() : '';
    if (!rawName) {
      throw new Error('El nombre de la combinación es obligatorio.');
    }

    const requestedId = isSafeCombinationFileId(payload.id) ? payload.id.trim() : '';
    const existingIdx = requestedId ? existing.findIndex((c) => c.id === requestedId) : -1;
    const isUpdate = existingIdx !== -1 && payload.overwrite === true;

    const id = isUpdate ? requestedId : generateUuidV4();
    const uniqueName = resolveUniqueCombinationName(rawName, existing, isUpdate ? id : null);
    const now = new Date().toISOString();

    const record = normalizeCombinationRecord({
      id,
      name: uniqueName,
      description: typeof payload.description === 'string' ? payload.description.trim() : '',
      folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
      createdAt: isUpdate ? existing[existingIdx].createdAt : now,
      updatedAt: now,
      items: payload.items,
      playbackSettings: payload.playbackSettings
    }, id);

    await writeFileAtomic(getCombinationFilePath(id), JSON.stringify(record, null, 2));

    let nextRecords;
    if (isUpdate) {
      nextRecords = existing.slice();
      nextRecords[existingIdx] = record;
    } else {
      nextRecords = [record, ...existing.filter((c) => c.id !== id)];
    }
    await writeIndexAsync(nextRecords);

    return attachMediaIntegrity(record);
  }

  async function update(id, patch = {}) {
    ensureDirsSync();
    if (!isSafeCombinationFileId(id)) {
      throw new Error('ID de combinación inválido.');
    }
    const existing = readAllRecordsOrderedSync();
    const targetIdx = existing.findIndex((c) => c.id === id);
    if (targetIdx === -1) {
      throw new Error(`Combinación no encontrada: ${id}`);
    }
    const current = existing[targetIdx];
    const nextRawName = patch.name !== undefined ? String(patch.name).trim() : current.name;
    if (!nextRawName) {
      throw new Error('El nombre de la combinación no puede estar vacío.');
    }
    const uniqueName = resolveUniqueCombinationName(nextRawName, existing, id);
    const now = new Date().toISOString();

    const updated = normalizeCombinationRecord({
      ...current,
      name: uniqueName,
      description: patch.description !== undefined ? String(patch.description || '').trim() : current.description,
      folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
      updatedAt: now,
      items: patch.items !== undefined ? patch.items : current.items,
      playbackSettings: patch.playbackSettings !== undefined ? patch.playbackSettings : current.playbackSettings
    }, id);

    await writeFileAtomic(getCombinationFilePath(id), JSON.stringify(updated, null, 2));
    const nextRecords = existing.slice();
    nextRecords[targetIdx] = updated;
    await writeIndexAsync(nextRecords);

    return attachMediaIntegrity(updated);
  }

  async function duplicate(id) {
    ensureDirsSync();
    const existing = readAllRecordsOrderedSync();
    const source = existing.find((c) => c.id === id);
    if (!source) {
      throw new Error(`Combinación no encontrada: ${id}`);
    }
    const newId = generateUuidV4();
    const newName = resolveUniqueCombinationName(`${source.name} (Copia)`, existing, null);
    const now = new Date().toISOString();

    const copyRecord = normalizeCombinationRecord({
      ...source,
      id: newId,
      name: newName,
      folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
      createdAt: now,
      updatedAt: now,
      items: (source.items || []).map((it, idx) => ({
        ...it,
        id: `citem_${idx}_${Date.now().toString(36)}`
      }))
    }, newId);

    await writeFileAtomic(getCombinationFilePath(newId), JSON.stringify(copyRecord, null, 2));
    const sourceIdx = existing.findIndex((c) => c.id === id);
    const nextRecords = existing.slice();
    nextRecords.splice(sourceIdx + 1, 0, copyRecord);
    await writeIndexAsync(nextRecords);

    return attachMediaIntegrity(copyRecord);
  }

  async function remove(id) {
    ensureDirsSync();
    if (isSystemProtectedFolderId(id)) {
      return { ok: false, blocked: true, reason: 'system_folder_protected' };
    }
    if (!isSafeCombinationFileId(id)) return false;
    const existing = readAllRecordsOrderedSync();
    const exists = existing.some((c) => c.id === id);
    const filePath = getCombinationFilePath(id);

    if (!exists && !fs.existsSync(filePath)) {
      return false;
    }

    try {
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
    } catch (err) {
      console.warn(`[Combinations] No se pudo eliminar ${id}.json:`, err.message);
      return false;
    }

    const remaining = existing.filter((c) => c.id !== id);
    await writeIndexAsync(remaining);
    return true;
  }

  // Protección explícita en backend/IPC contra eliminación, renombrado o movimiento de la carpeta de sistema
  async function deleteFolder(folderId) {
    if (!folderId || isSystemProtectedFolderId(folderId)) {
      return { ok: false, blocked: true, reason: 'La carpeta de sistema Combinaciones no puede eliminarse.' };
    }
    return { ok: false, blocked: true };
  }

  async function renameFolder(folderId) {
    if (!folderId || isSystemProtectedFolderId(folderId)) {
      return { ok: false, blocked: true, reason: 'La carpeta de sistema Combinaciones no puede renombrarse.' };
    }
    return { ok: false, blocked: true };
  }

  async function moveFolder(folderId) {
    if (!folderId || isSystemProtectedFolderId(folderId)) {
      return { ok: false, blocked: true, reason: 'La carpeta de sistema Combinaciones no puede moverse.' };
    }
    return { ok: false, blocked: true };
  }

  return {
    ensureDirsSync,
    getLibraryRoot,
    getLibraryMediaDir,
    getCombinationsDir,
    getSystemFolder: () => SYSTEM_COMBINATIONS_FOLDER,
    list,
    getById,
    save,
    update,
    duplicate,
    delete: remove,
    deleteFolder,
    renameFolder,
    moveFolder
  };
}

module.exports = {
  createCombinationsService,
  SYSTEM_COMBINATIONS_FOLDER_ID,
  SYSTEM_COMBINATIONS_FOLDER,
  isSystemProtectedFolderId,
  resolveUniqueCombinationName,
  sanitizeCombinationItems,
  sanitizePlaybackSettings
};
