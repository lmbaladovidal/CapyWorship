/**
 * CapyWorship - Renderer Sessions Store (Desacoplado de la Biblioteca Global)
 *
 * Maneja el estado de la sesión activa (carpetas virtuales jerárquicas, referencias SessionItemRef
 * y archivos locales de `local_media/`) sin tocar ni duplicar los stores globales de canciones,
 * shows, templates o medios globales.
 */

import {
  CW_THEMES,
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  normalizeThemeId,
  getThemeById,
  applyTheme
} from '../config/themes.js';
import {
  SYSTEM_COMBINATIONS_FOLDER_ID,
  SYSTEM_COMBINATIONS_FOLDER,
  isSystemCombinationsFolder
} from './combinations-store.js';

const FALLBACK_STORAGE_KEY = 'capyworship_sessions_fallback_v1';
const DEFAULT_SESSION_ID = 'sess_principal';
const DEFAULT_SESSION_NAME = 'Sesión Principal';
const DEFAULT_COLOR_PALETTE = DEFAULT_THEME;

export const SESSION_COLOR_PALETTES = CW_THEMES;
export {
  CW_THEMES,
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  normalizeThemeId,
  SYSTEM_COMBINATIONS_FOLDER_ID,
  SYSTEM_COMBINATIONS_FOLDER,
  isSystemCombinationsFolder
};

export function getSessionPalette(paletteId) {
  return getThemeById(paletteId);
}

export function applySessionColorPalette(paletteId) {
  return applyTheme(paletteId);
}

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function createLocalStorageFallbackBridge() {
  const readStore = () => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(FALLBACK_STORAGE_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.index && parsed.byId) return parsed;
      }
    } catch (_) {}
    const now = new Date().toISOString();
    const meta = {
      id: DEFAULT_SESSION_ID,
      name: DEFAULT_SESSION_NAME,
      colorPalette: DEFAULT_COLOR_PALETTE,
      createdAt: now,
      updatedAt: now,
      physicalPath: `sessions/${DEFAULT_SESSION_ID}`
    };
    const initial = {
      index: { activeSessionId: DEFAULT_SESSION_ID, sessions: [meta] },
      byId: {
        [DEFAULT_SESSION_ID]: {
          meta,
          virtualFolders: [],
          items: [],
          mediaState: null,
          migratedFromLegacy: false,
          localMediaPath: `sessions/${DEFAULT_SESSION_ID}/local_media`,
          localFiles: []
        }
      }
    };
    writeStore(initial);
    return initial;
  };

  const writeStore = (data) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(data));
      }
    } catch (_) {}
  };

  return {
    async list() {
      return readStore().index;
    },
    async getActive() {
      const db = readStore();
      return db.byId[db.index.activeSessionId] || Object.values(db.byId)[0];
    },
    async create(name) {
      const db = readStore();
      const id = makeId('sess');
      const now = new Date().toISOString();
      const cleanName = typeof name === 'string' && name.trim() ? name.trim() : `Sesión ${db.index.sessions.length + 1}`;
      const meta = {
        id,
        name: cleanName,
        colorPalette: DEFAULT_COLOR_PALETTE,
        createdAt: now,
        updatedAt: now,
        physicalPath: `sessions/${id}`
      };
      const sessionState = {
        meta,
        virtualFolders: [],
        items: [],
        mediaState: {
          mediaFolders: ['General'],
          physicalMediaFolders: [],
          mediaLibrary: [],
          mediaQueue: []
        },
        migratedFromLegacy: true,
        localMediaPath: `sessions/${id}/local_media`,
        localFiles: []
      };
      db.index.sessions.push(meta);
      db.byId[id] = sessionState;
      writeStore(db);
      return sessionState;
    },
    async switch(sessionId) {
      const db = readStore();
      if (!db.byId[sessionId]) throw new Error(`Sesión no encontrada: ${sessionId}`);
      db.index.activeSessionId = sessionId;
      writeStore(db);
      return db.byId[sessionId];
    },
    async rename(sessionId, newName) {
      const db = readStore();
      const trimmed = typeof newName === 'string' ? newName.trim() : '';
      if (!trimmed) throw new Error('Nombre vacío');
      const meta = db.index.sessions.find((s) => s.id === sessionId);
      if (!meta || !db.byId[sessionId]) throw new Error(`Sesión no encontrada: ${sessionId}`);
      meta.name = trimmed;
      meta.updatedAt = new Date().toISOString();
      db.byId[sessionId].meta = { ...meta };
      writeStore(db);
      return { ...meta };
    },
    async setColorPalette(sessionId, paletteId) {
      const db = readStore();
      const palette = getSessionPalette(paletteId);
      const meta = db.index.sessions.find((s) => s.id === sessionId);
      if (!meta || !db.byId[sessionId]) throw new Error(`Sesión no encontrada: ${sessionId}`);
      meta.colorPalette = palette.id;
      meta.updatedAt = new Date().toISOString();
      db.byId[sessionId].meta = { ...meta };
      writeStore(db);
      return { ...meta };
    },
    async delete(sessionId) {
      const db = readStore();
      if (db.index.sessions.length <= 1) return false;
      if (!db.byId[sessionId]) return false;
      db.index.sessions = db.index.sessions.filter((s) => s.id !== sessionId);
      delete db.byId[sessionId];
      if (db.index.activeSessionId === sessionId) {
        db.index.activeSessionId = db.index.sessions[0].id;
      }
      writeStore(db);
      return true;
    },
    async saveFolders(sessionId, virtualFolders, items, options = {}) {
      const db = readStore();
      if (!db.byId[sessionId]) return;
      db.byId[sessionId].virtualFolders = Array.isArray(virtualFolders)
        ? virtualFolders.filter((f) => f && !isSystemCombinationsFolder(f.id)).map((f) => ({
            ...f,
            parentId: isSystemCombinationsFolder(f.parentId) ? null : (f.parentId || null)
          }))
        : [];
      db.byId[sessionId].items = Array.isArray(items) ? items : [];
      if (options.markMigrated === true) {
        db.byId[sessionId].migratedFromLegacy = true;
      }
      const now = new Date().toISOString();
      db.byId[sessionId].meta.updatedAt = now;
      const meta = db.index.sessions.find((s) => s.id === sessionId);
      if (meta) meta.updatedAt = now;
      writeStore(db);
    },
    async deleteFolder(_sessionId, folderId) {
      if (isSystemCombinationsFolder(folderId)) {
        return { ok: false, blocked: true, reason: 'system_folder_protected' };
      }
      return { ok: true };
    },
    async renameFolder(_sessionId, folderId) {
      if (isSystemCombinationsFolder(folderId)) {
        return { ok: false, blocked: true, reason: 'system_folder_protected' };
      }
      return { ok: true };
    },
    async moveFolder(_sessionId, folderId, newParentId) {
      if (isSystemCombinationsFolder(folderId) || isSystemCombinationsFolder(newParentId)) {
        return { ok: false, blocked: true, reason: 'system_folder_protected' };
      }
      return { ok: true };
    },
    async saveMediaState(sessionId, mediaState) {
      const db = readStore();
      if (!db.byId[sessionId]) return null;
      db.byId[sessionId].mediaState = mediaState;
      const now = new Date().toISOString();
      db.byId[sessionId].meta.updatedAt = now;
      const meta = db.index.sessions.find((s) => s.id === sessionId);
      if (meta) meta.updatedAt = now;
      writeStore(db);
      return mediaState;
    },
    async openPhysicalFolder() {},
    async addLocalFiles() { return null; },
    onLocalMediaUpdated() { return () => {}; }
  };
}

export class SessionsStore {
  constructor(bridge = null) {
    this._customBridge = bridge;
    this.index = { activeSessionId: '', sessions: [] };
    this.activeSession = null;
    this.listeners = [];
    this._unsubLocalMedia = null;
    this._initialized = false;
  }

  getBridge() {
    if (this._customBridge) return this._customBridge;
    if (typeof window !== 'undefined' && window.electronAPI && window.electronAPI.sessions) {
      return window.electronAPI.sessions;
    }
    this._customBridge = createLocalStorageFallbackBridge();
    return this._customBridge;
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
        console.error('[SessionsStore] Error en suscriptor:', err);
      }
    });
  }

  getSnapshot() {
    return {
      index: this.index,
      activeSession: this.activeSession
    };
  }

  getActiveSessionId() {
    return this.activeSession?.meta?.id || this.index.activeSessionId || '';
  }

  getActiveSessionName() {
    return this.activeSession?.meta?.name || DEFAULT_SESSION_NAME;
  }

  getActiveColorPalette() {
    return getSessionPalette(this.activeSession?.meta?.colorPalette).id;
  }

  getVirtualFolders() {
    return Array.isArray(this.activeSession?.virtualFolders) ? this.activeSession.virtualFolders : [];
  }

  getSystemFolders() {
    return [SYSTEM_COMBINATIONS_FOLDER];
  }

  getAllVirtualFolders() {
    return [SYSTEM_COMBINATIONS_FOLDER, ...this.getVirtualFolders()];
  }

  getItems() {
    return Array.isArray(this.activeSession?.items) ? this.activeSession.items : [];
  }

  getLocalFiles() {
    return Array.isArray(this.activeSession?.localFiles) ? this.activeSession.localFiles : [];
  }

  getLocalMediaPath() {
    return this.activeSession?.localMediaPath || '';
  }

  getMediaState() {
    if (this.activeSession && this.activeSession.mediaState && typeof this.activeSession.mediaState === 'object') {
      return this.activeSession.mediaState;
    }
    return {
      mediaFolders: ['General'],
      physicalMediaFolders: [],
      mediaLibrary: [],
      mediaQueue: []
    };
  }

  async saveMediaState(mediaState, sessionId = null) {
    const bridge = this.getBridge();
    const targetId = sessionId || this.getActiveSessionId();
    if (!targetId || !mediaState || typeof bridge.saveMediaState !== 'function') return null;
    const saved = await bridge.saveMediaState(targetId, mediaState);
    if (this.activeSession && this.activeSession.meta.id === targetId) {
      this.activeSession = { ...this.activeSession, mediaState: saved || mediaState };
    }
    return saved || mediaState;
  }

  async init(legacyContext = null) {
    const bridge = this.getBridge();
    this.index = await bridge.list();
    this.activeSession = await bridge.getActive();

    // Migración automática de carpetas y distribución de medios previas a "Sesión Principal" sin pérdida de datos
    if (
      this.activeSession &&
      (this.activeSession.mediaState === null || this.activeSession.mediaState === undefined) &&
      legacyContext
    ) {
      const migratedMediaState = {
        mediaFolders: Array.isArray(legacyContext.mediaFolders) && legacyContext.mediaFolders.length > 0
          ? legacyContext.mediaFolders.slice()
          : ['General'],
        physicalMediaFolders: Array.isArray(legacyContext.physicalMediaFolders)
          ? legacyContext.physicalMediaFolders.map((f) => ({ ...f }))
          : [],
        mediaLibrary: Array.isArray(legacyContext.mediaLibrary)
          ? legacyContext.mediaLibrary.map(({ thumbnail, ...rest }) => ({ ...rest }))
          : [],
        mediaQueue: Array.isArray(legacyContext.mediaQueue)
          ? legacyContext.mediaQueue.map(({ thumbnail, ...rest }) => ({ ...rest }))
          : []
      };
      this.activeSession.mediaState = migratedMediaState;
      if (typeof bridge.saveMediaState === 'function') {
        await bridge.saveMediaState(this.activeSession.meta.id, migratedMediaState);
      }
    }

    // Migración automática de carpetas virtuales previas a "Sesión Principal" sin duplicar recursos globales
    if (
      this.activeSession &&
      this.activeSession.migratedFromLegacy === false &&
      this.activeSession.virtualFolders.length === 0 &&
      legacyContext
    ) {
      const legacyFolders = Array.isArray(legacyContext.mediaFolders) ? legacyContext.mediaFolders : [];
      const legacyMedia = Array.isArray(legacyContext.mediaLibrary) ? legacyContext.mediaLibrary : [];
      if (legacyFolders.length > 0) {
        const folderIdByName = new Map();
        const migratedFolders = legacyFolders.map((name, idx) => {
          const id = makeId('vfolder');
          folderIdByName.set(name, id);
          return { id, name: String(name), parentId: null, order: idx };
        });

        const migratedItems = [];
        legacyMedia.forEach((mediaItem) => {
          if (!mediaItem || mediaItem.isPhysicalFolderItem || !mediaItem.id) return;
          const folderId = folderIdByName.get(mediaItem.folder);
          if (!folderId) return;
          migratedItems.push({
            id: makeId('sitem'),
            folderId,
            type: 'media',
            refId: mediaItem.id,
            order: migratedItems.length
          });
        });

        this.activeSession.virtualFolders = migratedFolders;
        this.activeSession.items = migratedItems;
        this.activeSession.migratedFromLegacy = true;
        await bridge.saveFolders(
          this.activeSession.meta.id,
          migratedFolders,
          migratedItems,
          { markMigrated: true }
        );
      } else {
        this.activeSession.migratedFromLegacy = true;
        await bridge.saveFolders(this.activeSession.meta.id, [], [], { markMigrated: true });
      }
    }

    if (typeof bridge.onLocalMediaUpdated === 'function' && !this._unsubLocalMedia) {
      this._unsubLocalMedia = bridge.onLocalMediaUpdated((payload) => {
        if (!payload || !this.activeSession) return;
        if (payload.sessionId === this.activeSession.meta.id) {
          this.activeSession = {
            ...this.activeSession,
            localMediaPath: payload.localMediaPath || this.activeSession.localMediaPath,
            localFiles: Array.isArray(payload.localFiles) ? payload.localFiles : []
          };
          this.notify('local-media');
        }
      });
    }

    this._initialized = true;
    this.notify('init');
    return this.activeSession;
  }

  async createSession(name, { switchTo = true } = {}) {
    const bridge = this.getBridge();
    const created = await bridge.create(name);
    if (switchTo && created?.meta?.id) {
      this.activeSession = await bridge.switch(created.meta.id);
      this.index = await bridge.list();
      this.notify('switch');
      return this.activeSession;
    }
    this.index = await bridge.list();
    this.notify('list');
    return created;
  }

  async switchSession(sessionId) {
    if (!sessionId || sessionId === this.getActiveSessionId()) {
      return this.activeSession;
    }
    const bridge = this.getBridge();
    this.activeSession = await bridge.switch(sessionId);
    this.index = await bridge.list();
    this.notify('switch');
    return this.activeSession;
  }

  async renameSession(sessionId, newName) {
    const bridge = this.getBridge();
    const targetId = sessionId || this.getActiveSessionId();
    const updatedMeta = await bridge.rename(targetId, newName);
    this.index = await bridge.list();
    if (this.activeSession && this.activeSession.meta.id === targetId) {
      this.activeSession = { ...this.activeSession, meta: updatedMeta };
    }
    this.notify('rename');
    return updatedMeta;
  }

  async setColorPalette(paletteId, sessionId = null) {
    const bridge = this.getBridge();
    const targetId = sessionId || this.getActiveSessionId();
    if (!targetId) return null;
    const palette = getSessionPalette(paletteId);
    const updatedMeta = await bridge.setColorPalette(targetId, palette.id);
    this.index = await bridge.list();
    if (this.activeSession && this.activeSession.meta.id === targetId) {
      this.activeSession = { ...this.activeSession, meta: updatedMeta };
    }
    this.notify('palette');
    return updatedMeta;
  }

  async deleteSession(sessionId) {
    const bridge = this.getBridge();
    const targetId = sessionId || this.getActiveSessionId();
    const wasActive = targetId === this.getActiveSessionId();
    const deleted = await bridge.delete(targetId);
    if (!deleted) return false;
    this.index = await bridge.list();
    this.activeSession = await bridge.getActive();
    this.notify(wasActive ? 'switch' : 'list');
    return true;
  }

  async openPhysicalFolder(sessionId) {
    const bridge = this.getBridge();
    const targetId = sessionId || this.getActiveSessionId();
    await bridge.openPhysicalFolder(targetId);
  }

  async addLocalFiles(sourcePaths = null) {
    const bridge = this.getBridge();
    const targetId = this.getActiveSessionId();
    if (!targetId || typeof bridge.addLocalFiles !== 'function') return null;
    const updated = await bridge.addLocalFiles(targetId, sourcePaths);
    if (updated) {
      this.activeSession = updated;
      this.notify('local-media');
    }
    return updated;
  }

  async _persistActiveFolders() {
    if (!this.activeSession) return;
    const bridge = this.getBridge();
    await bridge.saveFolders(
      this.activeSession.meta.id,
      this.activeSession.virtualFolders,
      this.activeSession.items
    );
    this.notify('folders');
  }

  async createVirtualFolder(name, parentId = null) {
    if (!this.activeSession) return null;
    if (parentId && isSystemCombinationsFolder(parentId)) return null;
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) return null;
    const siblings = this.activeSession.virtualFolders.filter((f) => (f.parentId || null) === (parentId || null));
    const folder = {
      id: makeId('vfolder'),
      name: trimmed,
      parentId: parentId || null,
      order: siblings.length
    };
    this.activeSession.virtualFolders = [...this.activeSession.virtualFolders, folder];
    await this._persistActiveFolders();
    return folder;
  }

  async renameVirtualFolder(folderId, newName) {
    if (!folderId || isSystemCombinationsFolder(folderId)) {
      const bridge = this.getBridge();
      if (typeof bridge.renameFolder === 'function') {
        await bridge.renameFolder(this.getActiveSessionId(), folderId, newName);
      }
      return null;
    }
    if (!this.activeSession) return null;
    const trimmed = typeof newName === 'string' ? newName.trim() : '';
    if (!trimmed) return null;
    const idx = this.activeSession.virtualFolders.findIndex((f) => f.id === folderId);
    if (idx === -1) return null;
    const next = this.activeSession.virtualFolders.slice();
    next[idx] = { ...next[idx], name: trimmed };
    this.activeSession.virtualFolders = next;
    await this._persistActiveFolders();
    return next[idx];
  }

  async moveVirtualFolder(folderId, newParentId = null) {
    if (!folderId || isSystemCombinationsFolder(folderId) || isSystemCombinationsFolder(newParentId)) {
      const bridge = this.getBridge();
      if (typeof bridge.moveFolder === 'function') {
        await bridge.moveFolder(this.getActiveSessionId(), folderId, newParentId);
      }
      return null;
    }
    if (!this.activeSession) return null;
    const idx = this.activeSession.virtualFolders.findIndex((f) => f.id === folderId);
    if (idx === -1) return null;
    const next = this.activeSession.virtualFolders.slice();
    next[idx] = { ...next[idx], parentId: newParentId || null };
    this.activeSession.virtualFolders = next;
    await this._persistActiveFolders();
    return next[idx];
  }

  async deleteVirtualFolder(folderId) {
    if (!folderId || isSystemCombinationsFolder(folderId)) {
      const bridge = this.getBridge();
      if (typeof bridge.deleteFolder === 'function') {
        await bridge.deleteFolder(this.getActiveSessionId(), folderId);
      }
      return false;
    }
    if (!this.activeSession) return false;
    const toRemove = new Set([folderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of this.activeSession.virtualFolders) {
        if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
          toRemove.add(f.id);
          added = true;
        }
      }
    }
    this.activeSession.virtualFolders = this.activeSession.virtualFolders.filter((f) => !toRemove.has(f.id));
    this.activeSession.items = this.activeSession.items.filter((it) => !toRemove.has(it.folderId));
    await this._persistActiveFolders();
    return true;
  }

  async addItemRef({ folderId = null, type, refId }) {
    if (!this.activeSession || !type || !refId) return null;
    const targetFolderId = folderId || null;
    const duplicate = this.activeSession.items.find(
      (it) => (it.folderId || null) === targetFolderId && it.type === type && it.refId === refId
    );
    if (duplicate) return duplicate;

    const folderItems = this.activeSession.items.filter((it) => (it.folderId || null) === targetFolderId);
    const ref = {
      id: makeId('sitem'),
      folderId: targetFolderId,
      type,
      refId,
      order: folderItems.length
    };
    this.activeSession.items = [...this.activeSession.items, ref];
    await this._persistActiveFolders();
    return ref;
  }

  async removeItemRef(itemId) {
    if (!this.activeSession || !itemId) return false;
    const prevLen = this.activeSession.items.length;
    this.activeSession.items = this.activeSession.items.filter((it) => it.id !== itemId);
    if (this.activeSession.items.length === prevLen) return false;
    await this._persistActiveFolders();
    return true;
  }
}

export const sessionsStore = new SessionsStore();
