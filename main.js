/**
 * ProPresenter AI Studio - Electron Main Process
 * Manages Native Windows, Multi-Monitor Projections & Desktop IPC
 */
const { app, BrowserWindow, ipcMain, dialog, screen, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { PresentationImporter, SUPPORTED_EXTENSIONS } = require('./electron/presentation-importer');
const { LocalAudienceServer, loadAppSettings } = require('./electron/local-audience-server');
const { scanPhysicalFolder } = require('./electron/physical-folder-scan');
const { createPersistentBibles, BIBLES_STORAGE_KEY } = require('./electron/persistent-bibles');
const { writeFileAtomic, writeFileAtomicSync, createSerialRunner } = require('./electron/atomic-write');
const { getSystemFonts, getWindowsScreensInfo, mapDisplaysWithOsNumbers } = require('./electron/system-info');
const { normalizeAppMode, loadAppMode, saveAppMode, isProMode, sanitizeBroadcastStateForMode } = require('./electron/app-config');
const { createSessionsService } = require('./electron/sessions-service');
const { createCombinationsService } = require('./electron/combinations-service');
const { UpdateChecker } = require('./electron/update-checker');
const { createBackupService } = require('./electron/backup-service');
const { createAutoUpdaterController } = require('./electron/auto-updater');

// Unificar siempre la carpeta userData en "%APPDATA%/propresenter-ai-studio" para que actualizaciones,
// ejecutables portables y versiones instaladas compartan y conserven el 100% de canciones, biblias y medios.
const UNIFIED_USER_DATA_DIR = path.join(app.getPath('appData'), 'propresenter-ai-studio');
try {
  if (!fs.existsSync(UNIFIED_USER_DATA_DIR)) {
    fs.mkdirSync(UNIFIED_USER_DATA_DIR, { recursive: true });
  }
  app.setPath('userData', UNIFIED_USER_DATA_DIR);
} catch (err) {
  console.warn('[UserData] No se pudo fijar ruta unificada de userData:', err.message);
}

function getPersistentDbPaths() {
  const paths = [path.join(app.getPath('userData'), 'capyworship-database.json')];
  try {
    const docsDir = path.join(app.getPath('documents'), 'CapyWorship');
    paths.push(path.join(docsDir, 'capyworship-database-backup.json'));
  } catch (_) {}
  return paths;
}

// Las Biblias importadas (~90 % del espejo) viven en su propio archivo y solo se escriben cuando cambian
const persistentBibles = createPersistentBibles({
  getPaths: () => {
    const paths = [path.join(app.getPath('userData'), 'capyworship-bibles.json')];
    try {
      paths.push(path.join(app.getPath('documents'), 'CapyWorship', 'capyworship-bibles-backup.json'));
    } catch (_) {}
    return paths;
  },
  getVersion: () => app.getVersion()
});

function loadPersistentStorageFromDisk() {
  if (cachedDiskStorage !== undefined) {
    return cachedDiskStorage;
  }
  const candidates = getPersistentDbPaths();
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.storage && typeof parsed.storage === 'object') {
          cachedDiskStorage = parsed.storage;
          return cachedDiskStorage;
        }
      }
    } catch (err) {
      console.warn('[PersistentDB] Error leyendo respaldo en disco:', filePath, err.message);
    }
  }
  cachedDiskStorage = null;
  return null;
}

let savePersistentDbTimer = null;
let pendingPersistentStorage = null;
let cachedDiskStorage = undefined;

function flushPersistentStorageToDiskSync(storageSnapshot) {
  const payloadObj = storageSnapshot || pendingPersistentStorage;
  if (!payloadObj || typeof payloadObj !== 'object') return false;
  pendingPersistentStorage = null;
  cachedDiskStorage = payloadObj;
  const serialized = JSON.stringify({
    updatedAt: new Date().toISOString(),
    version: app.getVersion(),
    storage: payloadObj
  });

  for (const filePath of getPersistentDbPaths()) {
    try {
      writeFileAtomicSync(filePath, serialized);
    } catch (err) {
      console.warn('[PersistentDB] No se pudo escribir respaldo en:', filePath, err.message);
    }
  }
  return true;
}

// Una sola escritura del espejo en vuelo; si llega otro pedido, se ejecuta al terminar (sin solaparse)
const persistentStorageRunner = createSerialRunner({
  onError: (err) => console.warn('[PersistentDB] Error de escritura async:', err && err.message)
});

async function writePendingPersistentStorageAsync() {
  const payloadObj = pendingPersistentStorage;
  if (!payloadObj || typeof payloadObj !== 'object') return false;
  pendingPersistentStorage = null;
  cachedDiskStorage = payloadObj;
  const serialized = JSON.stringify({
    updatedAt: new Date().toISOString(),
    version: app.getVersion(),
    storage: payloadObj
  });

  for (const filePath of getPersistentDbPaths()) {
    try {
      await writeFileAtomic(filePath, serialized);
    } catch (err) {
      console.warn('[PersistentDB] No se pudo escribir respaldo async en:', filePath, err.message);
    }
  }
  return true;
}

function flushPersistentStorageToDiskAsync() {
  return persistentStorageRunner.request(writePendingPersistentStorageAsync);
}

function scheduleSavePersistentStorage(storageSnapshot) {
  if (!storageSnapshot || typeof storageSnapshot !== 'object') return;
  // Migración: mientras no exista el archivo propio de Biblias, conservar la que traiga el espejo anterior
  // para que el primer snapshot (sin Biblia) no la borre antes de que se escriba su archivo.
  if (!(BIBLES_STORAGE_KEY in storageSnapshot) && persistentBibles.getLength() < 0) {
    const previous = loadPersistentStorageFromDisk();
    if (previous && typeof previous[BIBLES_STORAGE_KEY] === 'string') {
      storageSnapshot[BIBLES_STORAGE_KEY] = previous[BIBLES_STORAGE_KEY];
    }
  }
  pendingPersistentStorage = storageSnapshot;
  cachedDiskStorage = storageSnapshot;
  if (savePersistentDbTimer) clearTimeout(savePersistentDbTimer);
  savePersistentDbTimer = setTimeout(() => {
    savePersistentDbTimer = null;
    flushPersistentStorageToDiskAsync();
  }, 1200);
}

let presentationImporter = null;
function getPresentationImporter() {
  if (!presentationImporter) {
    presentationImporter = new PresentationImporter({
      assetsRoot: path.join(app.getPath('userData'), 'presentations'),
      makeThumbnail: async (srcPath, destPath) => {
        try {
          const img = nativeImage.createFromPath(srcPath);
          if (img.isEmpty()) return false;
          const resized = img.resize({ width: 420 });
          await fs.promises.writeFile(destPath, resized.toJPEG(82));
          return true;
        } catch {
          return false;
        }
      }
    });
  }
  return presentationImporter;
}

// Optimize Chromium GPU Hardware Acceleration & Video Decoding Performance
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-accelerated-video-decode');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');


let mainWindow = null;
let splashWindow = null;
let audienceWindow = null;
let stageWindow = null;
let videowallWindow = null;
let lastBroadcastState = null;
let localAudienceServer = null;
let appSettings = loadAppSettings(__dirname);
let currentAppMode = null;
let splashShownAt = 0;
let isMainRevealed = false;
let splashFallbackTimer = null;

function getAppConfigPath() {
  return path.join(app.getPath('userData'), 'app-config.json');
}

function startLocalAudienceServerIfNeeded() {
  if (!isProMode(currentAppMode)) return null;
  if (localAudienceServer) return localAudienceServer;

  const rawPort = appSettings?.AudienceServer?.Port ?? appSettings?.audienceServer?.port ?? appSettings?.httpPort;
  const parsedPort = Number.parseInt(rawPort, 10);
  const audienceServerPort = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 3456;
  const audienceServerHost = appSettings?.AudienceServer?.Host || '0.0.0.0';
  const audienceServerMdnsHostname = appSettings?.AudienceServer?.LocalDomain || 'capyworship.local';
  const audienceServerEnableMdns = appSettings?.AudienceServer?.EnableMdns !== false;

  const distDir = path.join(__dirname, 'dist');
  const preferDist = !isDev || app.isPackaged || !fs.existsSync(path.join(__dirname, 'audience.html'));
  const staticRootDir = preferDist && fs.existsSync(distDir) ? distDir : __dirname;
  const staticFallbackDir = staticRootDir === distDir ? __dirname : (fs.existsSync(distDir) ? distDir : null);

  localAudienceServer = new LocalAudienceServer({
    host: audienceServerHost,
    port: audienceServerPort,
    rootDir: staticRootDir,
    fallbackRootDir: staticFallbackDir,
    mdnsHostname: audienceServerMdnsHostname,
    enableMdns: audienceServerEnableMdns,
    onRemoteCommand: (cmd) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        // Enviar comando al renderer SIN robar el foco de la ventana principal
        mainWindow.webContents.send('remote-control:command', cmd);
      }
    },
    onRemoteClientsChanged: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('remote-control:statusChanged', status);
      }
    }
  });
  localAudienceServer.start();
  return localAudienceServer;
}

const isDev = process.env.NODE_ENV === 'development' || (!app.isPackaged && process.env.NODE_ENV !== 'production');
const DEV_PORT = process.env.PORT || 3000;
const DEV_URL = `http://localhost:${DEV_PORT}`;

function sendSplashStatus(message, progress) {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.webContents.send('splash-status', { message, progress });
  }
}

function createSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) return;

  splashWindow = new BrowserWindow({
    width: 600,
    height: 340,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    center: true,
    show: false,
    icon: path.join(__dirname, 'Branding/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  splashWindow.loadFile(path.join(__dirname, 'electron/splash.html'), {
    query: { v: app.getVersion() }
  });

  splashWindow.once('ready-to-show', () => {
    splashShownAt = Date.now();
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.show();
    }
  });

  splashWindow.on('closed', () => {
    splashWindow = null;
  });
}

function revealMainWindow() {
  if (isMainRevealed) return;
  isMainRevealed = true;

  if (splashFallbackTimer) {
    clearTimeout(splashFallbackTimer);
    splashFallbackTimer = null;
  }

  const MIN_SPLASH_MS = 350;
  const elapsed = splashShownAt ? Date.now() - splashShownAt : 0;
  const waitMs = Math.max(0, MIN_SPLASH_MS - elapsed);

  setTimeout(() => {
    sendSplashStatus('¡Sistema listo! Abriendo estudio...', 100);

    setTimeout(() => {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.webContents.send('splash-fade-out');
      }

      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.maximize();
          mainWindow.focus();
        }

        if (splashWindow && !splashWindow.isDestroyed()) {
          splashWindow.close();
        }

        // Auto-launch Audience Window on secondary screen if multiple displays are connected
        const displays = screen.getAllDisplays();
        const primaryDisplay = screen.getPrimaryDisplay();
        const hasSecondaryDisplay = displays.some(d => d.id !== primaryDisplay.id);
        if (hasSecondaryDisplay) {
          openAudienceWindow();
        }
      }, 140);
    }, 120);
  }, waitMs);
}

function createMainWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.workAreaSize;

  mainWindow = new BrowserWindow({
    width: Math.min(1366, width),
    height: Math.min(768, height),
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: "CapyWorship — Tech for the Kingdom",
    backgroundColor: '#121E36',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'Branding/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false // Allows loading local file:// video paths directly
    }
  });

  mainWindow.webContents.on('did-start-loading', () => {
    sendSplashStatus('Cargando interfaz de CapyWorship...', 28);
  });

  mainWindow.webContents.on('did-finish-load', () => {
    sendSplashStatus('Inicializando módulos de proyección...', 48);
  });

  if (splashFallbackTimer) clearTimeout(splashFallbackTimer);
  splashFallbackTimer = setTimeout(() => {
    revealMainWindow();
  }, 12000);

  let usingLocalDist = !isDev;

  if (isDev) {
    mainWindow.loadURL(DEV_URL).catch(() => {
      usingLocalDist = true;
      mainWindow.loadFile(path.join(__dirname, 'dist/index.html'));
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    stopActiveSessionMediaWatcher();
    for (const folderPath of physicalFolderWatchers.keys()) {
      unwatchPhysicalFolder(folderPath);
    }
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    if (audienceWindow && !audienceWindow.isDestroyed()) audienceWindow.close();
    if (stageWindow && !stageWindow.isDestroyed()) stageWindow.close();
    if (videowallWindow && !videowallWindow.isDestroyed()) videowallWindow.close();
  });
}

function resolveAudienceTargetDisplay(displayId) {
  const displays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  if (displayId !== undefined && displayId !== null && displayId !== '') {
    const byId = displays.find(d => String(d.id) === String(displayId));
    if (byId) return byId;

    const parsedIndex = Number(displayId);
    if (Number.isInteger(parsedIndex) && parsedIndex >= 1 && parsedIndex <= displays.length) {
      return displays[parsedIndex - 1];
    }
  }

  return displays.find(d => d.id !== primaryDisplay.id) || displays[0];
}

function openAudienceWindow(displayId) {
  const targetDisplay = resolveAudienceTargetDisplay(displayId);

  if (audienceWindow && !audienceWindow.isDestroyed()) {
    if (targetDisplay && displayId !== undefined && displayId !== null && displayId !== '') {
      try {
        audienceWindow.setFullScreen(false);
        audienceWindow.setBounds({
          x: targetDisplay.bounds.x,
          y: targetDisplay.bounds.y,
          width: targetDisplay.bounds.width,
          height: targetDisplay.bounds.height
        });
        audienceWindow.setFullScreen(true);
      } catch (e) {}
    }
    audienceWindow.focus();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('audience-status-changed', true);
    }
    return true;
  }

  const displays = screen.getAllDisplays();

  audienceWindow = new BrowserWindow({
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y,
    width: targetDisplay.bounds.width,
    height: targetDisplay.bounds.height,
    fullscreen: displays.length > 1 || Boolean(displayId),
    frame: false,
    autoHideMenuBar: true,
    title: "CapyWorship - Salida Audiencia (OBS / Proyector)",
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false
    }
  });

  audienceWindow.maximize();

  audienceWindow.webContents.on('did-finish-load', () => {
    if (lastBroadcastState && audienceWindow && !audienceWindow.isDestroyed()) {
      audienceWindow.webContents.send('broadcast-update', lastBroadcastState);
    }
  });

  if (isDev) {
    audienceWindow.loadURL(`${DEV_URL}/audience.html`).catch(() => {
      if (audienceWindow && !audienceWindow.isDestroyed()) {
        audienceWindow.loadFile(path.join(__dirname, 'dist/audience.html'));
      }
    });
  } else {
    audienceWindow.loadFile(path.join(__dirname, 'dist/audience.html'));
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('audience-status-changed', true);
  }

  audienceWindow.on('closed', () => {
    audienceWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('audience-status-changed', false);
    }
  });

  return true;
}

function closeAudienceWindow() {
  if (audienceWindow && !audienceWindow.isDestroyed()) {
    audienceWindow.close();
  }
  audienceWindow = null;
  return false;
}


function openStageWindow() {
  if (!isProMode(currentAppMode)) return false;
  if (stageWindow && !stageWindow.isDestroyed()) {
    stageWindow.focus();
    return true;
  }

  const displays = screen.getAllDisplays();
  // Target display 3 if available, otherwise display 2 or 1
  const targetDisplay = displays[2] || displays[1] || displays[0];

  stageWindow = new BrowserWindow({
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y,
    width: targetDisplay.bounds.width,
    height: targetDisplay.bounds.height,
    fullscreen: displays.length > 2,
    frame: false,
    autoHideMenuBar: true,
    title: "CapyWorship - Stage Display (Monitor Orador)",
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false
    }
  });

  if (isDev) {
    stageWindow.loadURL(`${DEV_URL}/stage.html`).catch(() => {
      stageWindow.loadFile(path.join(__dirname, 'dist/stage.html'));
    });
  } else {
    stageWindow.loadFile(path.join(__dirname, 'dist/stage.html'));
  }

  stageWindow.on('closed', () => {
    stageWindow = null;
  });
}

function resolveTargetDisplay(displayId) {
  const displays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  if (displayId !== undefined && displayId !== null && displayId !== '') {
    const byId = displays.find(d => String(d.id) === String(displayId));
    if (byId) return byId;

    const parsedIndex = Number(displayId);
    if (Number.isInteger(parsedIndex) && parsedIndex >= 1 && parsedIndex <= displays.length) {
      return displays[parsedIndex - 1];
    }
  }

  // Fallback: Monitor 3 si existe, sino Monitor secundario, sino Monitor principal
  const secondaryDisplays = displays.filter(d => d.id !== primaryDisplay.id);
  return secondaryDisplays[1] || secondaryDisplays[0] || displays[0];
}

function openVideowallWindow(displayId) {
  if (!isProMode(currentAppMode)) return false;
  const targetDisplay = resolveTargetDisplay(displayId);

  if (videowallWindow && !videowallWindow.isDestroyed()) {
    if (targetDisplay && displayId !== undefined && displayId !== null && displayId !== '') {
      try {
        videowallWindow.setFullScreen(false);
        videowallWindow.setBounds({
          x: targetDisplay.bounds.x,
          y: targetDisplay.bounds.y,
          width: targetDisplay.bounds.width,
          height: targetDisplay.bounds.height
        });
        videowallWindow.setFullScreen(true);
      } catch (e) {}
    }
    videowallWindow.focus();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('videowall-status-changed', true);
    }
    return true;
  }

  videowallWindow = new BrowserWindow({
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y,
    width: targetDisplay.bounds.width,
    height: targetDisplay.bounds.height,
    fullscreen: true,
    frame: false,
    autoHideMenuBar: true,
    title: "CapyWorship - Salida Videowall (Solo Videos)",
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false
    }
  });

  videowallWindow.webContents.on('did-finish-load', () => {
    if (lastBroadcastState && videowallWindow && !videowallWindow.isDestroyed()) {
      videowallWindow.webContents.send('broadcast-update', lastBroadcastState);
    }
  });

  if (isDev) {
    videowallWindow.loadURL(`${DEV_URL}/videowall.html`).catch(() => {
      if (videowallWindow && !videowallWindow.isDestroyed()) {
        videowallWindow.loadFile(path.join(__dirname, 'dist/videowall.html'));
      }
    });
  } else {
    videowallWindow.loadFile(path.join(__dirname, 'dist/videowall.html'));
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('videowall-status-changed', true);
  }

  videowallWindow.on('closed', () => {
    videowallWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('videowall-status-changed', false);
    }
  });

  return true;
}

function closeVideowallWindow() {
  if (!isProMode(currentAppMode)) return false;
  if (videowallWindow && !videowallWindow.isDestroyed()) {
    videowallWindow.close();
  }
  videowallWindow = null;
  return false;
}

// Electron IPC Events Handling
ipcMain.on('open-audience-window', (_event, displayId) => openAudienceWindow(displayId));
ipcMain.handle('open-audience-window', (_event, displayId) => openAudienceWindow(displayId));
ipcMain.on('close-audience-window', () => closeAudienceWindow());
ipcMain.handle('close-audience-window', () => closeAudienceWindow());
ipcMain.on('open-stage-window', () => {
  if (!isProMode(currentAppMode)) return;
  openStageWindow();
});
ipcMain.handle('is-audience-open', () => !!(audienceWindow && !audienceWindow.isDestroyed()));

ipcMain.on('open-videowall', (_event, displayId) => {
  if (!isProMode(currentAppMode)) return;
  openVideowallWindow(displayId);
});
ipcMain.handle('open-videowall', (_event, displayId) => {
  if (!isProMode(currentAppMode)) return false;
  return openVideowallWindow(displayId);
});
ipcMain.on('close-videowall', () => {
  if (!isProMode(currentAppMode)) return;
  closeVideowallWindow();
});
ipcMain.handle('close-videowall', () => {
  if (!isProMode(currentAppMode)) return false;
  return closeVideowallWindow();
});
ipcMain.handle('is-videowall-open', () => {
  if (!isProMode(currentAppMode)) return false;
  return !!(videowallWindow && !videowallWindow.isDestroyed());
});

ipcMain.on('focus-main-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (mainWindow?.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow?.maximize();
  }
});
ipcMain.on('window-close', () => app.quit());

ipcMain.handle('get-displays', async () => {
  const allDisplays = screen.getAllDisplays();
  const primaryId = screen.getPrimaryDisplay().id;
  const winScreens = await getWindowsScreensInfo();
  return mapDisplaysWithOsNumbers(allDisplays, primaryId, winScreens);
});

ipcMain.handle('get-system-fonts', async () => {
  try {
    return await getSystemFonts();
  } catch {
    return [];
  }
});

// Native Windows File Selector Dialog
ipcMain.handle('select-media-files', async () => {
  if (!mainWindow) return [];
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Seleccionar Archivos de Video o Imágenes",
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Archivos Multimedia', extensions: ['mp4', 'webm', 'mov', 'avi', 'mkv', 'png', 'jpg', 'jpeg', 'gif', 'mp3', 'wav'] },
      { name: 'Todos los Archivos', extensions: ['*'] }
    ]
  });

  if (result.canceled) return [];
  return result.filePaths.map(filePath => {
    const name = path.basename(filePath);
    return {
      name,
      filePath,
      url: `file:///${filePath.replace(/\\/g, '/')}`
    };
  });
});

// Physical Disk Folders Real-Time Watching & Synchronization
const physicalFolderWatchers = new Map();

// scanPhysicalFolder (electron/physical-folder-scan.js) devuelve `null` si la carpeta no se pudo leer.
// Esa condición se informa como `available: false` y nunca como "carpeta vacía".
const physicalFolderSignature = (files) => (files === null ? '\u0000offline' : files.map(f => f.name).join('|'));

function unwatchPhysicalFolder(folderPath) {
  const existing = physicalFolderWatchers.get(folderPath);
  if (existing) {
    if (existing.watcher) {
      try { existing.watcher.close(); } catch (e) { }
    }
    if (existing.debounceTimer) {
      clearTimeout(existing.debounceTimer);
    }
    if (existing.pollInterval) {
      clearInterval(existing.pollInterval);
    }
    physicalFolderWatchers.delete(folderPath);
  }
}

// Devuelve la lista de archivos, o `null` si la carpeta no está disponible. En ese caso igualmente se deja
// el sondeo activo para detectar cuando la carpeta/unidad vuelva y sincronizar sin reiniciar la app.
async function watchPhysicalFolder(folderPath) {
  if (!folderPath) return null;
  unwatchPhysicalFolder(folderPath);

  const folderName = path.basename(folderPath) || folderPath;
  let lastFilesSignature = '';
  let isScanning = false;

  const emitIfChanged = async (force = false) => {
    if (isScanning) return [];
    isScanning = true;
    try {
      const files = await scanPhysicalFolder(folderPath);
      const sig = physicalFolderSignature(files);
      if (force || sig !== lastFilesSignature) {
        lastFilesSignature = sig;
        if (files === null) {
          console.warn('[PhysicalFolder] Carpeta no disponible, se conservan los medios vinculados:', folderPath);
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('physical-folder-updated', {
            path: folderPath,
            name: folderName,
            folderPath,
            folderName,
            available: files !== null,
            files: files || []
          });
        }
      }
      return files;
    } finally {
      isScanning = false;
    }
  };

  const initialFiles = await scanPhysicalFolder(folderPath);
  lastFilesSignature = physicalFolderSignature(initialFiles);

  let watcher = null;
  const record = { watcher: null, debounceTimer: null, pollInterval: null };

  try {
    watcher = fs.watch(folderPath, { persistent: false }, () => {
      if (record.debounceTimer) clearTimeout(record.debounceTimer);
      record.debounceTimer = setTimeout(() => {
        emitIfChanged(false);
      }, 280);
    });
    watcher.on('error', () => { });
    record.watcher = watcher;
  } catch (e) {
    console.warn('[PhysicalFolder] fs.watch fallback to polling for:', folderPath);
  }

  // Lightweight polling backup so external drives / bulk copy operations never miss an update
  record.pollInterval = setInterval(() => {
    emitIfChanged(false);
  }, 3000);

  physicalFolderWatchers.set(folderPath, record);
  return initialFiles;
}

ipcMain.handle('select-physical-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Vincular Carpeta Física de Medios (Actualización en Tiempo Real)",
    properties: ['openDirectory']
  });

  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }

  const folderPath = result.filePaths[0];
  const folderName = path.basename(folderPath) || folderPath;
  const files = await watchPhysicalFolder(folderPath);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus();
  }

  return {
    path: folderPath,
    name: folderName,
    folderPath,
    folderName,
    available: files !== null,
    files: files || []
  };
});

ipcMain.handle('sync-physical-folders', async (event, folderPaths) => {
  if (!Array.isArray(folderPaths)) return [];
  const synced = [];
  for (const rawPath of folderPaths) {
    if (!rawPath || typeof rawPath !== 'string') continue;
    const folderName = path.basename(rawPath) || rawPath;
    // `null` = no disponible: el renderer conserva biblioteca y cola y marca la carpeta sin conexión
    const files = await watchPhysicalFolder(rawPath);
    const exists = files !== null;
    synced.push({
      path: rawPath,
      name: folderName,
      folderPath: rawPath,
      folderName,
      exists,
      available: exists,
      files: files || []
    });
  }
  return synced;
});

ipcMain.handle('unwatch-physical-folder', async (event, folderPath) => {
  if (folderPath) {
    unwatchPhysicalFolder(folderPath);
  }
  return true;
});

// =========================================================================
// SESIONES (WORKSPACES) — CARPETAS VIRTUALES Y LOCAL_MEDIA AISLADAS POR SESIÓN
// =========================================================================
const sessionsService = createSessionsService({
  getUserDataDir: () => app.getPath('userData'),
  openPath: (targetPath) => shell.openPath(targetPath),
  scanFolder: scanPhysicalFolder
});

let activeSessionMediaWatcher = null;
let activeSessionWatchedId = null;

function stopActiveSessionMediaWatcher() {
  if (activeSessionMediaWatcher) {
    if (activeSessionMediaWatcher.watcher) {
      try { activeSessionMediaWatcher.watcher.close(); } catch (_) {}
    }
    if (activeSessionMediaWatcher.debounceTimer) {
      clearTimeout(activeSessionMediaWatcher.debounceTimer);
    }
    if (activeSessionMediaWatcher.pollInterval) {
      clearInterval(activeSessionMediaWatcher.pollInterval);
    }
    activeSessionMediaWatcher = null;
  }
  activeSessionWatchedId = null;
}

async function watchActiveSessionLocalMedia(sessionId, localMediaPath) {
  if (!sessionId || !localMediaPath) return;
  if (activeSessionWatchedId === sessionId && activeSessionMediaWatcher) return;
  stopActiveSessionMediaWatcher();
  activeSessionWatchedId = sessionId;

  let lastSig = '';
  let scanning = false;
  const emitIfChanged = async () => {
    if (scanning || activeSessionWatchedId !== sessionId) return;
    scanning = true;
    try {
      const files = await scanPhysicalFolder(localMediaPath);
      const sig = physicalFolderSignature(files);
      if (sig !== lastSig) {
        lastSig = sig;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('sessions:localMediaUpdated', {
            sessionId,
            localMediaPath,
            localFiles: (files || []).map((f) => ({
              ...f,
              relativePath: path.basename(f.filePath || f.name)
            }))
          });
        }
      }
    } finally {
      scanning = false;
    }
  };

  const initialFiles = await scanPhysicalFolder(localMediaPath);
  lastSig = physicalFolderSignature(initialFiles);

  const record = { watcher: null, debounceTimer: null, pollInterval: null };
  try {
    const watcher = fs.watch(localMediaPath, { persistent: false }, () => {
      if (record.debounceTimer) clearTimeout(record.debounceTimer);
      record.debounceTimer = setTimeout(() => { emitIfChanged(); }, 250);
    });
    watcher.on('error', () => {});
    record.watcher = watcher;
  } catch (_) {}

  record.pollInterval = setInterval(() => { emitIfChanged(); }, 3000);
  activeSessionMediaWatcher = record;
}

ipcMain.handle('sessions:list', async () => {
  return sessionsService.list();
});

ipcMain.handle('sessions:getActive', async () => {
  const state = await sessionsService.getActive();
  await watchActiveSessionLocalMedia(state.meta.id, state.localMediaPath);
  return state;
});

ipcMain.handle('sessions:create', async (_event, name) => {
  return sessionsService.create(name);
});

ipcMain.handle('sessions:switch', async (_event, sessionId) => {
  const state = await sessionsService.switchSession(sessionId);
  await watchActiveSessionLocalMedia(state.meta.id, state.localMediaPath);
  return state;
});

ipcMain.handle('sessions:rename', async (_event, sessionId, newName) => {
  return sessionsService.rename(sessionId, newName);
});

ipcMain.handle('sessions:setColorPalette', async (_event, sessionId, paletteId) => {
  return sessionsService.setColorPalette(sessionId, paletteId);
});

ipcMain.handle('sessions:delete', async (_event, sessionId) => {
  if (activeSessionWatchedId === sessionId) {
    stopActiveSessionMediaWatcher();
  }
  const deleted = await sessionsService.deleteSession(sessionId);
  if (deleted) {
    const nextActive = await sessionsService.getActive();
    await watchActiveSessionLocalMedia(nextActive.meta.id, nextActive.localMediaPath);
  }
  return deleted;
});

ipcMain.handle('sessions:saveFolders', async (_event, sessionId, folders, items, options) => {
  await sessionsService.saveFolders(sessionId, folders, items, options);
});

ipcMain.handle('sessions:deleteFolder', async (_event, sessionId, folderId) => {
  return sessionsService.deleteVirtualFolder(sessionId, folderId);
});

ipcMain.handle('sessions:renameFolder', async (_event, sessionId, folderId, newName) => {
  return sessionsService.renameVirtualFolder(sessionId, folderId, newName);
});

ipcMain.handle('sessions:moveFolder', async (_event, sessionId, folderId, newParentId) => {
  return sessionsService.moveVirtualFolder(sessionId, folderId, newParentId);
});

ipcMain.handle('sessions:saveMediaState', async (_event, sessionId, mediaState) => {
  return sessionsService.saveMediaState(sessionId, mediaState);
});

ipcMain.handle('sessions:openPhysicalFolder', async (_event, sessionId) => {
  await sessionsService.openPhysicalFolder(sessionId);
});

ipcMain.handle('sessions:addLocalFiles', async (_event, sessionId, sourcePaths) => {
  let pathsToCopy = Array.isArray(sourcePaths) ? sourcePaths : null;
  if (!pathsToCopy) {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Agregar archivos locales a esta sesión',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Archivos Multimedia', extensions: ['mp4', 'webm', 'mov', 'avi', 'mkv', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'] },
        { name: 'Todos los Archivos', extensions: ['*'] }
      ]
    });
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) return null;
    pathsToCopy = result.filePaths;
  }
  return sessionsService.copyFilesToLocalMedia(sessionId, pathsToCopy);
});

// =========================================================================
// COMBINACIONES DE VIDEO GLOBALES (`library/combinations/`)
// =========================================================================
const combinationsService = createCombinationsService({
  getUserDataDir: () => app.getPath('userData')
});

ipcMain.handle('combinations:list', async () => {
  return combinationsService.list();
});

ipcMain.handle('combinations:get', async (_event, id) => {
  return combinationsService.getById(id);
});

ipcMain.handle('combinations:save', async (_event, payload) => {
  return combinationsService.save(payload);
});

ipcMain.handle('combinations:update', async (_event, id, patch) => {
  return combinationsService.update(id, patch);
});

ipcMain.handle('combinations:duplicate', async (_event, id) => {
  return combinationsService.duplicate(id);
});

ipcMain.handle('combinations:delete', async (_event, id) => {
  return combinationsService.delete(id);
});

ipcMain.handle('combinations:deleteFolder', async (_event, folderId) => {
  return combinationsService.deleteFolder(folderId);
});

ipcMain.handle('combinations:renameFolder', async (_event, folderId, newName) => {
  return combinationsService.renameFolder(folderId, newName);
});

ipcMain.handle('combinations:moveFolder', async (_event, folderId, newParentId) => {
  return combinationsService.moveFolder(folderId, newParentId);
});

// =========================================================================
// IMPORTACIÓN NATIVA DE PRESENTACIONES (PPTX / PPT / PPSX / ODP / PDF)
// =========================================================================
ipcMain.handle('select-presentation-file', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar Presentación (PowerPoint / Impress / PDF)',
    properties: ['openFile'],
    filters: [
      { name: 'Presentaciones y PDF', extensions: SUPPORTED_EXTENSIONS },
      { name: 'PowerPoint / Impress', extensions: ['pptx', 'ppt', 'ppsx', 'pps', 'pptm', 'potx', 'odp'] },
      { name: 'Documento PDF', extensions: ['pdf'] }
    ]
  });

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus();
  }

  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }

  const filePath = result.filePaths[0];
  return {
    filePath,
    name: path.basename(filePath),
    title: path.basename(filePath, path.extname(filePath))
  };
});

ipcMain.handle('get-presentation-engines', async () => {
  try {
    return await getPresentationImporter().getEngines();
  } catch {
    return { powerpoint: false, libreoffice: false, pdf: true };
  }
});

ipcMain.handle('import-presentation-file', async (_event, filePath) => {
  try {
    const importer = getPresentationImporter();
    const res = await importer.importFile(filePath, {
      onProgress: (payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('presentation-import-progress', payload);
        }
      }
    });
    return { ok: true, ...res };
  } catch (err) {
    return {
      ok: false,
      code: err?.code || 'IMPORT_ERROR',
      error: err?.message || 'Error al importar la presentación.'
    };
  }
});

ipcMain.handle('save-presentation-slide-image', async (_event, { assetId, index, data } = {}) => {
  try {
    const saved = await getPresentationImporter().saveSlideImage(assetId, index, data);
    return { ok: true, ...saved };
  } catch (err) {
    return { ok: false, error: err?.message || 'No se pudo guardar la imagen de la diapositiva.' };
  }
});

ipcMain.handle('cancel-presentation-import', () => {
  try {
    return getPresentationImporter().cancel();
  } catch {
    return false;
  }
});

ipcMain.handle('delete-presentation-assets', async (_event, assetId) => {
  try {
    return await getPresentationImporter().deleteAssets(assetId);
  } catch {
    return false;
  }
});

// Real-Time High Performance Local IPC Broadcast Synchronization
ipcMain.on('broadcast-update', (event, state) => {
  const effectiveState = sanitizeBroadcastStateForMode(state, currentAppMode);
  lastBroadcastState = effectiveState;
  if (audienceWindow && !audienceWindow.isDestroyed()) {
    audienceWindow.webContents.send('broadcast-update', effectiveState);
  }
  if (isProMode(currentAppMode)) {
    if (stageWindow && !stageWindow.isDestroyed()) {
      stageWindow.webContents.send('broadcast-update', state);
    }
    if (videowallWindow && !videowallWindow.isDestroyed()) {
      videowallWindow.webContents.send('broadcast-update', state);
    }
    if (localAudienceServer) {
      localAudienceServer.broadcastState(state);
    }
  }
});

ipcMain.on('media-ended', (_event, url) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('media-ended', url || '');
  }
});

ipcMain.handle('get-app-settings', () => appSettings);
ipcMain.handle('get-audience-server-info', () => (isProMode(currentAppMode) && localAudienceServer ? localAudienceServer.getInfo() : null));
ipcMain.handle('remote-control:getInfo', () => {
  if (!isProMode(currentAppMode) || !localAudienceServer) return null;
  const info = localAudienceServer.getInfo();
  return info ? { running: info.running, port: info.port, ...info.remote } : null;
});
ipcMain.handle('remote-control:regeneratePin', () => {
  if (!isProMode(currentAppMode) || !localAudienceServer) return null;
  const pin = localAudienceServer.remoteControl.regeneratePin();
  return { pin, clientCount: localAudienceServer.remoteControl.getClientCount() };
});
ipcMain.handle('remote-control:setPin', (_event, newPin) => {
  if (!isProMode(currentAppMode) || !localAudienceServer) return null;
  const pin = localAudienceServer.remoteControl.setPin(newPin);
  return { pin, clientCount: localAudienceServer.remoteControl.getClientCount() };
});
ipcMain.handle('remote-control:disconnectAll', () => {
  if (!isProMode(currentAppMode) || !localAudienceServer) return { clientCount: 0 };
  localAudienceServer.remoteControl.disconnectAll(4001, 'Desconectado por la cabina');
  return { clientCount: localAudienceServer.remoteControl.getClientCount() };
});
ipcMain.on('remote-control:syncCatalog', (_event, catalog) => {
  if (isProMode(currentAppMode) && localAudienceServer) {
    localAudienceServer.broadcastRemoteCatalog(catalog);
  }
});
ipcMain.handle('get-app-mode', () => currentAppMode);
ipcMain.handle('set-app-mode', (_event, mode, options = {}) => {
  const normalized = normalizeAppMode(mode);
  if (!normalized) {
    throw new Error(`Modo de aplicación inválido: ${mode}`);
  }
  const wasUnconfigured = currentAppMode === null;
  saveAppMode(getAppConfigPath(), normalized);
  currentAppMode = normalized;

  // En primera ejecución (appMode era null), permitir aplicar sin reiniciar si se solicita
  if (options && options.relaunch === false && wasUnconfigured) {
    if (isProMode(currentAppMode)) {
      startLocalAudienceServerIfNeeded();
    }
    return currentAppMode;
  }

  // Cambio de modo con reinicio limpio para inicializar o liberar servidor HTTP/SSE y ventanas
  if (savePersistentDbTimer) {
    clearTimeout(savePersistentDbTimer);
    savePersistentDbTimer = null;
  }
  if (pendingPersistentStorage) {
    flushPersistentStorageToDiskSync();
  }
  persistentBibles.flushSync();
  if (localAudienceServer) {
    try { localAudienceServer.stop(); } catch (_) {}
    localAudienceServer = null;
  }
  app.relaunch();
  app.exit(0);
  return currentAppMode;
});

// Respaldo Persistente en Disco (Protección Total ante Actualizaciones o Reinstalaciones)
ipcMain.on('load-persistent-storage-sync', (event) => {
  const storage = loadPersistentStorageFromDisk();
  // Reinyectar las Biblias desde su archivo propio (el espejo general ya no las incluye).
  // Si no hay archivo propio, se conserva la que traiga un espejo anterior a esta versión.
  const bibles = persistentBibles.load();
  event.returnValue = bibles === null ? storage : { ...(storage || {}), [BIBLES_STORAGE_KEY]: bibles };
});
ipcMain.handle('persistent-bibles-length', () => persistentBibles.getLength());
// Cabecera del respaldo ({ length, fingerprint }): el renderer la compara con las Biblias en memoria al arrancar
ipcMain.handle('persistent-bibles-info', () => persistentBibles.getInfo());
// Restauración de Biblias cuando IndexedDB quedó vacía pero existe el respaldo en disco
ipcMain.handle('persistent-bibles-load', () => persistentBibles.load());
ipcMain.on('save-persistent-bibles', (_event, bibles, fingerprint) => {
  persistentBibles.schedule(bibles, typeof fingerprint === 'string' ? fingerprint : '');
});
ipcMain.on('save-persistent-storage', (_event, storageSnapshot) => {
  scheduleSavePersistentStorage(storageSnapshot);
});

let updateChecker = null;
let autoUpdaterController = null;
let backupService = null;

function ensureBackupService() {
  if (!backupService) {
    backupService = createBackupService({
      userDataDir: app.getPath('userData'),
      getAppVersion: () => app.getVersion(),
      getPersistentDbPaths,
      getBiblesPaths: () => {
        const paths = [path.join(app.getPath('userData'), 'capyworship-bibles.json')];
        try {
          paths.push(path.join(app.getPath('documents'), 'CapyWorship', 'capyworship-bibles-backup.json'));
        } catch (_) {}
        return paths;
      }
    });
  }
  return backupService;
}

ipcMain.handle('backup:export', async (_event, options = {}) => {
  try {
    const stamp = new Date().toISOString().slice(0, 10);
    const defaultName = `CapyWorship-Backup-${stamp}.capybackup`;
    const result = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Exportar respaldo completo de CapyWorship',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [
        { name: 'Respaldo CapyWorship (*.capybackup)', extensions: ['capybackup'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    });
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    const svc = ensureBackupService();
    return svc.exportBackupToFile(result.filePath, {
      storageSnapshot: options?.storageSnapshot || null,
      includeBibles: options?.includeBibles !== false
    });
  } catch (err) {
    console.error('[Backup] Error exportando respaldo:', err);
    return { ok: false, error: err?.message || String(err) };
  }
});

ipcMain.handle('backup:selectAndInspect', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Seleccionar respaldo de CapyWorship (.capybackup)',
      defaultPath: app.getPath('documents'),
      properties: ['openFile'],
      filters: [
        { name: 'Respaldo CapyWorship (*.capybackup, *.json)', extensions: ['capybackup', 'json'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    });
    if (result.canceled || !Array.isArray(result.filePaths) || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    const svc = ensureBackupService();
    return svc.inspectBackupFile(result.filePaths[0]);
  } catch (err) {
    console.error('[Backup] Error inspeccionando respaldo:', err);
    return { ok: false, error: err?.message || String(err) };
  }
});

ipcMain.handle('backup:restore', async (_event, filePath) => {
  try {
    if (!filePath || typeof filePath !== 'string') {
      return { ok: false, error: 'Ruta de respaldo inválida.' };
    }
    const svc = ensureBackupService();
    const res = svc.restoreBackupFromFile(filePath, { createSafetyBackup: true });
    // Limpiar caché en memoria para que el próximo reinicio cargue el respaldo recién restaurado
    cachedDiskStorage = res.restoredStorage;
    return {
      ok: true,
      safetyBackupPath: res.safetyBackupPath,
      summary: res.summary,
      restoredStorage: res.restoredStorage,
      restoredBibles: res.restoredBibles
    };
  } catch (err) {
    console.error('[Backup] Error restaurando respaldo:', err);
    return { ok: false, error: err?.message || String(err) };
  }
});

ipcMain.handle('backup:relaunchApp', () => {
  app.relaunch();
  app.exit(0);
  return { ok: true };
});

ipcMain.handle('updates:getAvailable', () => {
  return updateChecker ? updateChecker.getAvailableUpdate() : null;
});

ipcMain.handle('updates:skipVersion', (_event, version) => {
  if (!updateChecker) return { ok: false, skippedVersion: null };
  return updateChecker.skipVersion(version);
});

ipcMain.handle('updates:openUrl', async (_event, targetUrl) => {
  const safeUrl = typeof targetUrl === 'string' && /^https:\/\/github\.com\/lmbaladovidal\/CapyWorship(\/|$)/i.test(targetUrl)
    ? targetUrl
    : 'https://github.com/lmbaladovidal/CapyWorship/releases/latest';
  try {
    await shell.openExternal(safeUrl);
    return { ok: true };
  } catch (err) {
    console.warn('[UpdateChecker] No se pudo abrir URL externa:', err?.message || err);
    return { ok: false };
  }
});

ipcMain.handle('updates:checkNow', async () => {
  if (!updateChecker) return { checked: false, update: null };
  return updateChecker.checkForUpdates({ force: true });
});

ipcMain.handle('updates:getAutoState', () => {
  return autoUpdaterController ? autoUpdaterController.getState() : { supported: false, status: 'unsupported' };
});

ipcMain.handle('updates:downloadNow', async () => {
  if (!autoUpdaterController) {
    return { ok: false, fallbackToBrowser: true, reason: 'Actualizador automático no inicializado.' };
  }
  return autoUpdaterController.downloadUpdate();
});

ipcMain.handle('updates:quitAndInstall', () => {
  if (!autoUpdaterController) {
    return { ok: false, reason: 'Actualizador automático no inicializado.' };
  }
  return autoUpdaterController.quitAndInstall();
});

// Splash Banner Startup IPC
ipcMain.on('splash-status', (_event, payload) => {
  if (payload && payload.message) {
    sendSplashStatus(payload.message, payload.progress);
  }
});

ipcMain.on('app-ready', () => {
  revealMainWindow();
});

app.whenReady().then(() => {
  // Leer el perfil persistido ANTES de crear ventanas o levantar servidores
  currentAppMode = loadAppMode(getAppConfigPath());

  const extraSettingsPaths = [
    process.resourcesPath ? path.join(process.resourcesPath, 'appsettings.json') : null,
    path.join(app.getPath('userData'), 'appsettings.json')
  ].filter(Boolean);
  appSettings = loadAppSettings(__dirname, extraSettingsPaths);

  // Solo iniciar servidor HTTP/SSE (puerto 3456) en Modo Pro
  if (isProMode(currentAppMode)) {
    startLocalAudienceServerIfNeeded();
  }

  isMainRevealed = false;
  createSplashWindow();
  createMainWindow();

  // Verificación silenciosa de nueva versión en GitHub Releases (delay de 7s para no afectar arranque)
  updateChecker = new UpdateChecker({
    currentVersion: app.getVersion(),
    statePath: path.join(app.getPath('userData'), 'update-checker.json'),
    onUpdateAvailable: (updateInfo) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updates:available', updateInfo);
      }
    }
  });
  updateChecker.scheduleStartupCheck(7000);

  autoUpdaterController = createAutoUpdaterController({
    isPackaged: app.isPackaged,
    onStateChanged: (autoState) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updates:autoState', autoState);
      }
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      isMainRevealed = false;
      createSplashWindow();
      createMainWindow();
    }
  });
});

let quitFlushDone = false;
app.on('will-quit', (event) => {
  // Si hay una escritura asíncrona en vuelo, esperarla (con tope) antes del volcado final síncrono, para que
  // no se solapen ni una escritura vieja termine después de la nueva.
  // Lo pendiente que todavía no empezó a escribirse lo cubre el volcado síncrono de abajo; acá solo hay que esperar
  // lo que YA está en vuelo (en ambos respaldos: el pedido pendiente se vacía al empezar la escritura).
  if (!quitFlushDone && (persistentStorageRunner.isBusy() || persistentBibles.isBusy())) {
    event.preventDefault();
    const finish = () => { quitFlushDone = true; app.quit(); };
    Promise.race([
      Promise.all([persistentStorageRunner.idle(), persistentBibles.idle()]),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ]).then(finish, finish);
    return;
  }
  if (updateChecker) {
    updateChecker.cancel();
  }
  if (savePersistentDbTimer) {
    clearTimeout(savePersistentDbTimer);
    savePersistentDbTimer = null;
  }
  if (pendingPersistentStorage) {
    flushPersistentStorageToDiskSync();
  }
  persistentBibles.flushSync();
  if (localAudienceServer) {
    localAudienceServer.stop();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
