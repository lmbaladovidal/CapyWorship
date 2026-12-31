/**
 * ProPresenter AI Studio - Electron Preload Script
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Hidratar automáticamente localStorage desde la base de datos persistente en disco antes de iniciar la app.
// Esto garantiza que al actualizar la versión, usar el instalador o abrir el ejecutable portable,
// jamás se pierdan canciones, biblias, plantillas, carpetas ni configuraciones previas.
function isMainOperatorView() {
  try {
    if (typeof window === 'undefined' || !window.location) return false;
    const p = (window.location.pathname || '').toLowerCase();
    if (p.endsWith('splash.html') || p.endsWith('audience.html') || p.endsWith('videowall.html') || p.endsWith('stage.html')) {
      return false;
    }
    return true;
  } catch (_) {
    return true;
  }
}

function syncLocalStorageWithDiskOnBoot() {
  try {
    if (typeof window === 'undefined') return;
    // Primero decidir por la ventana: las salidas (audiencia, stage, videowall, splash) no deben tocar
    // localStorage, porque acceder a él las suscribe a los eventos `storage` del operador (hasta ~461 KB por edición).
    if (!isMainOperatorView()) return;
    if (!window.localStorage) return;

    // Fast path: si localStorage ya está poblado con los decks del usuario, evitar lectura síncrona pesada de disco
    const hasCustomDecksInLocal = Boolean(window.localStorage.getItem('propresenter_decks'));
    if (hasCustomDecksInLocal) return;

    const diskStorage = ipcRenderer.sendSync('load-persistent-storage-sync');
    if (diskStorage && typeof diskStorage === 'object') {
      for (const [key, val] of Object.entries(diskStorage)) {
        if (typeof val !== 'string') continue;
        const currentVal = window.localStorage.getItem(key);
        if (currentVal === null || (!hasCustomDecksInLocal && key.startsWith('propresenter_'))) {
          window.localStorage.setItem(key, val);
        }
      }
    }
  } catch (err) {
    console.warn('[Preload] No se pudo hidratar almacenamiento persistente:', err);
  }
}

// Las Biblias importadas (~90 % del tamaño del espejo) no viajan en el snapshot: tienen su propio respaldo en
// disco, que solo se escribe cuando cambian (ver electron/persistent-bibles.js).
const BIBLES_KEY = 'propresenter_custom_bibles';

// Migración / reparación: si el respaldo de Biblias en disco no coincide con la Biblia local, enviarla una vez.
// El largo del respaldo se consulta sin leer el archivo completo.
async function syncBiblesBackupToDisk() {
  try {
    if (typeof window === 'undefined' || !isMainOperatorView() || !window.localStorage) return;
    const local = window.localStorage.getItem(BIBLES_KEY);
    if (typeof local !== 'string') return;
    const diskLength = await ipcRenderer.invoke('persistent-bibles-length');
    if (diskLength !== local.length) {
      ipcRenderer.send('save-persistent-bibles', local);
    }
  } catch (_) {}
}

let snapshotDebounceTimer = null;

function pushLocalStorageSnapshotToDisk(immediate = false) {
  if (!isMainOperatorView()) return;
  if (!immediate) {
    if (snapshotDebounceTimer) clearTimeout(snapshotDebounceTimer);
    snapshotDebounceTimer = setTimeout(() => {
      snapshotDebounceTimer = null;
      pushLocalStorageSnapshotToDisk(true);
    }, 1800);
    return;
  }
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const snapshot = {};
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key !== BIBLES_KEY && (key.startsWith('propresenter_') || key.startsWith('freepresenter_') || key.startsWith('capyworship_'))) {
        snapshot[key] = window.localStorage.getItem(key);
      }
    }
    if (Object.keys(snapshot).length > 0) {
      ipcRenderer.send('save-persistent-storage', snapshot);
    }
  } catch (_) {}
}

syncLocalStorageWithDiskOnBoot();
if (typeof window !== 'undefined' && isMainOperatorView()) {
  window.addEventListener('DOMContentLoaded', () => {
    syncBiblesBackupToDisk();
    pushLocalStorageSnapshotToDisk(false);
  });
  window.addEventListener('beforeunload', () => {
    if (snapshotDebounceTimer) {
      clearTimeout(snapshotDebounceTimer);
      snapshotDebounceTimer = null;
    }
    pushLocalStorageSnapshotToDisk(true);
  });
}

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  getPathForFile: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file);
      }
    } catch (e) {}
    return file?.path || '';
  },
  openAudienceWindow: (displayId) => ipcRenderer.invoke('open-audience-window', displayId),
  closeAudienceWindow: () => ipcRenderer.invoke('close-audience-window'),
  openStageWindow: () => ipcRenderer.send('open-stage-window'),
  focusMainWindow: () => ipcRenderer.send('focus-main-window'),
  selectMediaFiles: () => ipcRenderer.invoke('select-media-files'),
  selectPhysicalFolder: () => ipcRenderer.invoke('select-physical-folder'),
  syncPhysicalFolders: (folderPaths) => ipcRenderer.invoke('sync-physical-folders', folderPaths),
  unwatchPhysicalFolder: (folderPath) => ipcRenderer.invoke('unwatch-physical-folder', folderPath),
  onPhysicalFolderUpdated: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('physical-folder-updated', handler);
    return () => ipcRenderer.removeListener('physical-folder-updated', handler);
  },
  getDisplays: () => ipcRenderer.invoke('get-displays'),
  getSystemFonts: () => ipcRenderer.invoke('get-system-fonts'),
  minimizeWindow: () => ipcRenderer.send('window-minimize'),
  maximizeWindow: () => ipcRenderer.send('window-maximize'),
  closeWindow: () => ipcRenderer.send('window-close'),
  sendBroadcast: (state) => ipcRenderer.send('broadcast-update', state),
  onBroadcastUpdate: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('broadcast-update', handler);
    return () => ipcRenderer.removeListener('broadcast-update', handler);
  },
  sendMediaEnded: (url) => ipcRenderer.send('media-ended', url),
  onMediaEnded: (callback) => {
    const handler = (_event, url) => callback(url);
    ipcRenderer.on('media-ended', handler);
    return () => ipcRenderer.removeListener('media-ended', handler);
  },
  isAudienceOpen: () => ipcRenderer.invoke('is-audience-open'),
  onAudienceStatusChanged: (callback) => {
    const handler = (_event, isOpen) => callback(isOpen);
    ipcRenderer.on('audience-status-changed', handler);
    return () => ipcRenderer.removeListener('audience-status-changed', handler);
  },
  openVideowall: (displayId) => ipcRenderer.invoke('open-videowall', displayId),
  closeVideowall: () => ipcRenderer.invoke('close-videowall'),
  isVideowallOpen: () => ipcRenderer.invoke('is-videowall-open'),
  onVideowallStatusChanged: (callback) => {
    const handler = (_event, isOpen) => callback(isOpen);
    ipcRenderer.on('videowall-status-changed', handler);
    return () => ipcRenderer.removeListener('videowall-status-changed', handler);
  },
  // Importación de Presentaciones (PPTX / PPT / PPSX / ODP / PDF)
  selectPresentationFile: () => ipcRenderer.invoke('select-presentation-file'),
  getPresentationEngines: () => ipcRenderer.invoke('get-presentation-engines'),
  importPresentationFile: (filePath) => ipcRenderer.invoke('import-presentation-file', filePath),
  savePresentationSlideImage: (assetId, index, data) => ipcRenderer.invoke('save-presentation-slide-image', { assetId, index, data }),
  cancelPresentationImport: () => ipcRenderer.invoke('cancel-presentation-import'),
  deletePresentationAssets: (assetId) => ipcRenderer.invoke('delete-presentation-assets', assetId),
  onPresentationImportProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('presentation-import-progress', handler);
    return () => ipcRenderer.removeListener('presentation-import-progress', handler);
  },
  // Splash Banner Startup Lifecycle
  sendSplashStatus: (message, progress) => ipcRenderer.send('splash-status', { message, progress }),
  notifyAppReady: () => ipcRenderer.send('app-ready'),
  onSplashStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('splash-status', handler);
    return () => ipcRenderer.removeListener('splash-status', handler);
  },
  onSplashFadeOut: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('splash-fade-out', handler);
    return () => ipcRenderer.removeListener('splash-fade-out', handler);
  },
  getAppSettings: () => ipcRenderer.invoke('get-app-settings'),
  getAudienceServerInfo: () => ipcRenderer.invoke('get-audience-server-info'),
  remoteControl: {
    getInfo: () => ipcRenderer.invoke('remote-control:getInfo'),
    regeneratePin: () => ipcRenderer.invoke('remote-control:regeneratePin'),
    setPin: (newPin) => ipcRenderer.invoke('remote-control:setPin', newPin),
    disconnectAll: () => ipcRenderer.invoke('remote-control:disconnectAll'),
    syncCatalog: (catalog) => ipcRenderer.send('remote-control:syncCatalog', catalog),
    onCommand: (callback) => {
      const handler = (_event, cmd) => callback(cmd);
      ipcRenderer.on('remote-control:command', handler);
      return () => ipcRenderer.removeListener('remote-control:command', handler);
    },
    onStatusChanged: (callback) => {
      const handler = (_event, status) => callback(status);
      ipcRenderer.on('remote-control:statusChanged', handler);
      return () => ipcRenderer.removeListener('remote-control:statusChanged', handler);
    }
  },
  getAppMode: () => ipcRenderer.invoke('get-app-mode'),
  setAppMode: (mode, options) => ipcRenderer.invoke('set-app-mode', mode, options),
  savePersistentStorageSnapshot: () => pushLocalStorageSnapshotToDisk(),
  loadPersistentBibles: () => ipcRenderer.invoke('persistent-bibles-load'),
  getPersistentBiblesInfo: () => ipcRenderer.invoke('persistent-bibles-info'),
  savePersistentBibles: (serializedBibles, fingerprint = '') => {
    if (typeof serializedBibles === 'string') {
      ipcRenderer.send('save-persistent-bibles', serializedBibles, typeof fingerprint === 'string' ? fingerprint : '');
    }
  },
  // Sesiones (Workspaces)
  sessions: {
    list: () => ipcRenderer.invoke('sessions:list'),
    getActive: () => ipcRenderer.invoke('sessions:getActive'),
    create: (name) => ipcRenderer.invoke('sessions:create', name),
    switch: (sessionId) => ipcRenderer.invoke('sessions:switch', sessionId),
    rename: (sessionId, newName) => ipcRenderer.invoke('sessions:rename', sessionId, newName),
    setColorPalette: (sessionId, paletteId) => ipcRenderer.invoke('sessions:setColorPalette', sessionId, paletteId),
    delete: (sessionId) => ipcRenderer.invoke('sessions:delete', sessionId),
    saveFolders: (sessionId, folders, items, options) => ipcRenderer.invoke('sessions:saveFolders', sessionId, folders, items, options),
    deleteFolder: (sessionId, folderId) => ipcRenderer.invoke('sessions:deleteFolder', sessionId, folderId),
    renameFolder: (sessionId, folderId, newName) => ipcRenderer.invoke('sessions:renameFolder', sessionId, folderId, newName),
    moveFolder: (sessionId, folderId, newParentId) => ipcRenderer.invoke('sessions:moveFolder', sessionId, folderId, newParentId),
    saveMediaState: (sessionId, mediaState) => ipcRenderer.invoke('sessions:saveMediaState', sessionId, mediaState),
    openPhysicalFolder: (sessionId) => ipcRenderer.invoke('sessions:openPhysicalFolder', sessionId),
    addLocalFiles: (sessionId, sourcePaths) => ipcRenderer.invoke('sessions:addLocalFiles', sessionId, sourcePaths),
    onLocalMediaUpdated: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('sessions:localMediaUpdated', handler);
      return () => ipcRenderer.removeListener('sessions:localMediaUpdated', handler);
    }
  },
  // Combinaciones Globales (`library/combinations/`)
  combinations: {
    list: () => ipcRenderer.invoke('combinations:list'),
    get: (id) => ipcRenderer.invoke('combinations:get', id),
    save: (payload) => ipcRenderer.invoke('combinations:save', payload),
    update: (id, patch) => ipcRenderer.invoke('combinations:update', id, patch),
    duplicate: (id) => ipcRenderer.invoke('combinations:duplicate', id),
    delete: (id) => ipcRenderer.invoke('combinations:delete', id),
    deleteFolder: (folderId) => ipcRenderer.invoke('combinations:deleteFolder', folderId),
    renameFolder: (folderId, newName) => ipcRenderer.invoke('combinations:renameFolder', folderId, newName),
    moveFolder: (folderId, newParentId) => ipcRenderer.invoke('combinations:moveFolder', folderId, newParentId)
  },
  // Respaldo y Restauración en 1 Clic (.capybackup)
  backup: {
    exportBackup: (options) => ipcRenderer.invoke('backup:export', options),
    selectAndInspect: () => ipcRenderer.invoke('backup:selectAndInspect'),
    restoreBackup: (filePath) => ipcRenderer.invoke('backup:restore', filePath),
    relaunchApp: () => ipcRenderer.invoke('backup:relaunchApp')
  },
  // Aviso de nueva versión y Auto-Actualizador (GitHub Releases)
  updates: {
    getAvailable: () => ipcRenderer.invoke('updates:getAvailable'),
    skipVersion: (version) => ipcRenderer.invoke('updates:skipVersion', version),
    openUrl: (url) => ipcRenderer.invoke('updates:openUrl', url),
    checkNow: () => ipcRenderer.invoke('updates:checkNow'),
    getAutoState: () => ipcRenderer.invoke('updates:getAutoState'),
    downloadNow: () => ipcRenderer.invoke('updates:downloadNow'),
    quitAndInstall: () => ipcRenderer.invoke('updates:quitAndInstall'),
    onAvailable: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('updates:available', handler);
      return () => ipcRenderer.removeListener('updates:available', handler);
    },
    onAutoState: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('updates:autoState', handler);
      return () => ipcRenderer.removeListener('updates:autoState', handler);
    }
  }
});

