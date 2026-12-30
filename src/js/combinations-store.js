/**
 * CapyWorship - Global Video Combinations Store (Renderer)
 *
 * Gestiona las combinaciones de video guardadas en `library/combinations/` (comunes a todas
 * las sesiones de usuario) y expone la carpeta virtual global de sistema `SYSTEM_COMBINATIONS_FOLDER`.
 */

export const SYSTEM_COMBINATIONS_FOLDER_ID = 'system-combinations';

export const SYSTEM_COMBINATIONS_FOLDER = Object.freeze({
  id: SYSTEM_COMBINATIONS_FOLDER_ID,
  name: 'Combinaciones',
  scope: 'global',
  isSystem: true,
  icon: 'layers'
});

const FALLBACK_COMBINATIONS_KEY = 'capyworship_global_combinations_v1';

export function isSystemCombinationsFolder(folderIdOrName) {
  if (typeof folderIdOrName !== 'string') return false;
  return folderIdOrName.trim() === SYSTEM_COMBINATIONS_FOLDER_ID;
}

export function resolveUniqueCombinationName(desiredName, existingCombinations = [], excludeId = null) {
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

function generateFallbackUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function normalizeCombinationClient(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const now = new Date().toISOString();
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateFallbackUuid();
  const items = Array.isArray(raw.items)
    ? raw.items
        .filter((it) => it && typeof it === 'object')
        .map((it, idx) => {
          const target = it.target === 'secondary' ? 'secondary' : 'main';
          const rawOpacity = Number(it.opacity);
          return {
            id: typeof it.id === 'string' && it.id.trim() ? it.id.trim() : `citem_${idx}_${Date.now().toString(36)}`,
            mediaId: typeof it.mediaId === 'string' && it.mediaId.trim()
              ? it.mediaId.trim()
              : (typeof it.id === 'string' && it.id.trim() ? it.id.trim() : `media_ref_${idx}`),
            target,
            layer: Number.isFinite(Number(it.layer)) ? Number(it.layer) : idx,
            order: Number.isFinite(Number(it.order)) ? Number(it.order) : idx,
            name: typeof it.name === 'string' && it.name.trim() ? it.name.trim() : `Medio ${idx + 1}`,
            url: typeof it.url === 'string' ? it.url.trim() : '',
            filePath: typeof it.filePath === 'string' ? it.filePath.trim() : '',
            libraryFileName: typeof it.libraryFileName === 'string' ? it.libraryFileName.trim() : '',
            type: typeof it.type === 'string' && it.type.trim() ? it.type.trim() : (it.isImage ? 'image/png' : 'video/mp4'),
            isImage: Boolean(it.isImage || (typeof it.type === 'string' && it.type.startsWith('image/'))),
            loop: it.loop !== undefined ? Boolean(it.loop) : target === 'secondary',
            opacity: Number.isFinite(rawOpacity) ? Math.max(0, Math.min(1, rawOpacity)) : 1,
            blendMode: typeof it.blendMode === 'string' && it.blendMode.trim() ? it.blendMode.trim() : 'normal',
            missing: Boolean(it.missing)
          };
        })
    : [];

  const ps = raw.playbackSettings && typeof raw.playbackSettings === 'object' ? raw.playbackSettings : {};
  const routing = ps.routing && typeof ps.routing === 'object' ? ps.routing : {};
  const rawFade = Number(ps.fadeDuration);
  const rawPsOpacity = Number(ps.opacity);

  const missingItems = items
    .filter((it) => it.missing || !it.url)
    .map((it) => ({ id: it.id, mediaId: it.mediaId, name: it.name, target: it.target }));

  return {
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Combinación',
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt.trim() : now,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : now,
    items,
    playbackSettings: {
      loop: true,
      syncStart: ps.syncStart !== undefined ? Boolean(ps.syncStart) : true,
      transition: ps.transition === 'cut' ? 'cut' : 'fade',
      fadeDuration: Number.isFinite(rawFade) && rawFade >= 0 ? Math.min(3000, Math.round(rawFade)) : 250,
      opacity: Number.isFinite(rawPsOpacity) ? Math.max(0, Math.min(1, rawPsOpacity)) : 1,
      routing: {
        audience: routing.audience !== undefined ? Boolean(routing.audience) : true,
        videowall: routing.videowall !== undefined ? Boolean(routing.videowall) : true,
        stageDisplay: routing.stageDisplay !== undefined ? Boolean(routing.stageDisplay) : true
      }
    },
    hasMissingMedia: Boolean(raw.hasMissingMedia) || missingItems.length > 0,
    missingItems: Array.isArray(raw.missingItems) && raw.missingItems.length > 0 ? raw.missingItems : missingItems
  };
}

function createLocalStorageCombinationsBridge() {
  const readList = () => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(FALLBACK_COMBINATIONS_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map(normalizeCombinationClient).filter(Boolean);
        }
        if (parsed && Array.isArray(parsed.combinations)) {
          return parsed.combinations.map(normalizeCombinationClient).filter(Boolean);
        }
      }
    } catch (_) {}
    return [];
  };

  const writeList = (list) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FALLBACK_COMBINATIONS_KEY, JSON.stringify({
          folder: SYSTEM_COMBINATIONS_FOLDER,
          combinations: list
        }));
      }
    } catch (_) {}
  };

  return {
    async list() {
      return {
        folder: SYSTEM_COMBINATIONS_FOLDER,
        combinations: readList()
      };
    },
    async get(id) {
      return readList().find((c) => c.id === id) || null;
    },
    async save(payload = {}) {
      const list = readList();
      const rawName = typeof payload.name === 'string' ? payload.name.trim() : '';
      if (!rawName) throw new Error('El nombre de la combinación es obligatorio.');

      const existingIdx = payload.id ? list.findIndex((c) => c.id === payload.id) : -1;
      const isUpdate = existingIdx !== -1 && payload.overwrite === true;
      const id = isUpdate ? payload.id : generateFallbackUuid();
      const uniqueName = resolveUniqueCombinationName(rawName, list, isUpdate ? id : null);
      const now = new Date().toISOString();

      const record = normalizeCombinationClient({
        ...payload,
        id,
        name: uniqueName,
        folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
        createdAt: isUpdate ? list[existingIdx].createdAt : now,
        updatedAt: now
      });

      if (isUpdate) {
        list[existingIdx] = record;
      } else {
        list.unshift(record);
      }
      writeList(list);
      return record;
    },
    async update(id, patch = {}) {
      const list = readList();
      const idx = list.findIndex((c) => c.id === id);
      if (idx === -1) throw new Error(`Combinación no encontrada: ${id}`);
      const current = list[idx];
      const nextRawName = patch.name !== undefined ? String(patch.name).trim() : current.name;
      if (!nextRawName) throw new Error('El nombre de la combinación no puede estar vacío.');
      const uniqueName = resolveUniqueCombinationName(nextRawName, list, id);
      const updated = normalizeCombinationClient({
        ...current,
        ...patch,
        id,
        name: uniqueName,
        folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString()
      });
      list[idx] = updated;
      writeList(list);
      return updated;
    },
    async duplicate(id) {
      const list = readList();
      const sourceIdx = list.findIndex((c) => c.id === id);
      if (sourceIdx === -1) throw new Error(`Combinación no encontrada: ${id}`);
      const source = list[sourceIdx];
      const newId = generateFallbackUuid();
      const newName = resolveUniqueCombinationName(`${source.name} (Copia)`, list, null);
      const now = new Date().toISOString();
      const copy = normalizeCombinationClient({
        ...source,
        id: newId,
        name: newName,
        folderId: SYSTEM_COMBINATIONS_FOLDER_ID,
        createdAt: now,
        updatedAt: now
      });
      list.splice(sourceIdx + 1, 0, copy);
      writeList(list);
      return copy;
    },
    async delete(id) {
      if (isSystemCombinationsFolder(id)) {
        return { ok: false, blocked: true, reason: 'system_folder_protected' };
      }
      const list = readList();
      const next = list.filter((c) => c.id !== id);
      if (next.length === list.length) return false;
      writeList(next);
      return true;
    },
    async deleteFolder() {
      return { ok: false, blocked: true, reason: 'system_folder_protected' };
    },
    async renameFolder() {
      return { ok: false, blocked: true, reason: 'system_folder_protected' };
    },
    async moveFolder() {
      return { ok: false, blocked: true, reason: 'system_folder_protected' };
    }
  };
}

export class CombinationsStore {
  constructor(bridge = null) {
    this._customBridge = bridge;
    this.combinations = [];
    this.listeners = [];
    this._initialized = false;
  }

  getBridge() {
    if (this._customBridge) return this._customBridge;
    if (typeof window !== 'undefined' && window.electronAPI && window.electronAPI.combinations) {
      return window.electronAPI.combinations;
    }
    this._customBridge = createLocalStorageCombinationsBridge();
    return this._customBridge;
  }

  getSystemFolder() {
    return SYSTEM_COMBINATIONS_FOLDER;
  }

  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== listener);
    };
  }

  notify(eventType = 'update') {
    const snapshot = this.getSnapshot();
    this.listeners.slice().forEach((fn) => {
      try {
        fn(snapshot, eventType);
      } catch (err) {
        console.error('[CombinationsStore] Error en suscriptor:', err);
      }
    });
  }

  getSnapshot() {
    return {
      folder: SYSTEM_COMBINATIONS_FOLDER,
      combinations: this.combinations.slice()
    };
  }

  getAll() {
    return this.combinations.slice();
  }

  getById(id) {
    if (!id) return null;
    return this.combinations.find((c) => c.id === id) || null;
  }

  previewUniqueName(desiredName, excludeId = null) {
    const trimmed = typeof desiredName === 'string' ? desiredName.trim() : '';
    if (!trimmed) return '';
    return resolveUniqueCombinationName(trimmed, this.combinations, excludeId);
  }

  async init() {
    return this.refresh('init');
  }

  async refresh(eventType = 'refresh') {
    const bridge = this.getBridge();
    const res = await bridge.list();
    const rawList = Array.isArray(res) ? res : (Array.isArray(res?.combinations) ? res.combinations : []);
    this.combinations = rawList.map(normalizeCombinationClient).filter(Boolean);
    this._initialized = true;
    this.notify(eventType);
    return this.combinations;
  }

  async saveCombination(payload = {}) {
    const bridge = this.getBridge();
    const savedRaw = await bridge.save({
      ...payload,
      folderId: SYSTEM_COMBINATIONS_FOLDER_ID
    });
    const saved = normalizeCombinationClient(savedRaw);
    if (!saved) return null;

    const existingIdx = this.combinations.findIndex((c) => c.id === saved.id);
    if (existingIdx !== -1) {
      const next = this.combinations.slice();
      next[existingIdx] = saved;
      this.combinations = next;
    } else {
      this.combinations = [saved, ...this.combinations];
    }
    this.notify('save');
    return saved;
  }

  async updateCombination(id, patch = {}) {
    const bridge = this.getBridge();
    const updatedRaw = await bridge.update(id, patch);
    const updated = normalizeCombinationClient(updatedRaw);
    if (!updated) return null;
    const idx = this.combinations.findIndex((c) => c.id === id);
    if (idx !== -1) {
      const next = this.combinations.slice();
      next[idx] = updated;
      this.combinations = next;
    } else {
      this.combinations = [updated, ...this.combinations];
    }
    this.notify('update');
    return updated;
  }

  async renameCombination(id, newName, newDescription = undefined) {
    const patch = { name: newName };
    if (newDescription !== undefined) {
      patch.description = newDescription;
    }
    return this.updateCombination(id, patch);
  }

  async duplicateCombination(id) {
    const bridge = this.getBridge();
    const copyRaw = await bridge.duplicate(id);
    const copy = normalizeCombinationClient(copyRaw);
    if (!copy) return null;
    const sourceIdx = this.combinations.findIndex((c) => c.id === id);
    const next = this.combinations.slice();
    if (sourceIdx !== -1) {
      next.splice(sourceIdx + 1, 0, copy);
    } else {
      next.unshift(copy);
    }
    this.combinations = next;
    this.notify('duplicate');
    return copy;
  }

  async deleteCombination(id) {
    if (!id || isSystemCombinationsFolder(id)) return false;
    const bridge = this.getBridge();
    const deleted = await bridge.delete(id);
    if (!deleted || (typeof deleted === 'object' && deleted.blocked)) return false;
    this.combinations = this.combinations.filter((c) => c.id !== id);
    this.notify('delete');
    return true;
  }

  // Protección estricta de la carpeta virtual global de sistema
  async deleteFolder(folderId = SYSTEM_COMBINATIONS_FOLDER_ID) {
    const bridge = this.getBridge();
    if (typeof bridge.deleteFolder === 'function') {
      await bridge.deleteFolder(folderId);
    }
    return false;
  }

  async renameFolder(folderId = SYSTEM_COMBINATIONS_FOLDER_ID, newName = '') {
    const bridge = this.getBridge();
    if (typeof bridge.renameFolder === 'function') {
      await bridge.renameFolder(folderId, newName);
    }
    return null;
  }

  async moveFolder(folderId = SYSTEM_COMBINATIONS_FOLDER_ID, newParentId = null) {
    const bridge = this.getBridge();
    if (typeof bridge.moveFolder === 'function') {
      await bridge.moveFolder(folderId, newParentId);
    }
    return null;
  }
}

export const combinationsStore = new CombinationsStore();
