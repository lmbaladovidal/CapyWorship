/**
 * CapyWorship - Actualizador en 1 Clic basado en electron-updater (GitHub Releases)
 * Política segura para cabina en vivo:
 * - autoDownload = false y autoInstallOnAppQuit = false (jamás descarga ni reinicia sin acción del operador).
 * - Emite progreso en tiempo real y solo reinicia cuando el operador hace clic en "Reiniciar e instalar".
 * - En modo desarrollo o ejecutable portable, informa `fallbackToBrowser: true` para abrir GitHub Releases.
 */

function createAutoUpdaterController({
  isPackaged = false,
  isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE),
  updater = null,
  onStateChanged = () => {}
} = {}) {
  const supported = Boolean(isPackaged) && !isPortable;

  let activeUpdater = updater;
  if (!activeUpdater && supported) {
    try {
      ({ autoUpdater: activeUpdater } = require('electron-updater'));
    } catch (err) {
      console.warn('[AutoUpdater] No se pudo cargar electron-updater:', err?.message || err);
      activeUpdater = null;
    }
  }

  const state = {
    supported: Boolean(supported && activeUpdater),
    status: supported && activeUpdater ? 'idle' : 'unsupported',
    version: null,
    percent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    error: null
  };

  const emit = () => {
    try {
      onStateChanged({ ...state });
    } catch (_) {}
  };

  if (activeUpdater) {
    try {
      activeUpdater.autoDownload = false;
      activeUpdater.autoInstallOnAppQuit = false;
    } catch (_) {}

    if (typeof activeUpdater.on === 'function') {
      activeUpdater.on('checking-for-update', () => {
        state.status = 'checking';
        state.error = null;
        emit();
      });

      activeUpdater.on('update-available', (info) => {
        state.version = info?.version || state.version;
        state.error = null;
        emit();
      });

      activeUpdater.on('update-not-available', () => {
        state.status = 'idle';
        state.percent = 0;
        state.error = null;
        emit();
      });

      activeUpdater.on('download-progress', (progress) => {
        state.status = 'downloading';
        state.percent = Math.max(0, Math.min(100, Math.round(Number(progress?.percent) || 0)));
        state.transferredBytes = Number(progress?.transferred) || 0;
        state.totalBytes = Number(progress?.total) || 0;
        state.error = null;
        emit();
      });

      activeUpdater.on('update-downloaded', (info) => {
        state.status = 'downloaded';
        state.version = info?.version || state.version;
        state.percent = 100;
        state.error = null;
        emit();
      });

      activeUpdater.on('error', (err) => {
        state.status = 'error';
        state.error = err?.message || String(err || 'Error descargando actualización');
        emit();
      });
    }
  }

  function getState() {
    return { ...state };
  }

  async function downloadUpdate() {
    if (!state.supported || !activeUpdater) {
      return {
        ok: false,
        fallbackToBrowser: true,
        reason: isPortable
          ? 'La versión portable se actualiza descargando el nuevo ejecutable desde GitHub Releases.'
          : 'La actualización automática solo está disponible en la aplicación instalada.'
      };
    }

    if (state.status === 'downloading') {
      return { ok: true, status: 'downloading' };
    }
    if (state.status === 'downloaded') {
      return { ok: true, status: 'downloaded', version: state.version };
    }

    try {
      state.status = 'checking';
      state.percent = 0;
      state.error = null;
      emit();

      const checkResult = await activeUpdater.checkForUpdates();
      if (!checkResult || !checkResult.updateInfo) {
        state.status = 'idle';
        emit();
        return { ok: false, fallbackToBrowser: true, reason: 'No se encontró un paquete instalable compatible.' };
      }

      state.version = checkResult.updateInfo.version || state.version;
      state.status = 'downloading';
      emit();

      await activeUpdater.downloadUpdate();
      return { ok: true, status: state.status, version: state.version };
    } catch (err) {
      state.status = 'error';
      state.error = err?.message || String(err);
      emit();
      return { ok: false, fallbackToBrowser: true, error: state.error };
    }
  }

  function quitAndInstall() {
    if (!state.supported || !activeUpdater || state.status !== 'downloaded') {
      return { ok: false, reason: 'No hay una actualización descargada lista para instalar.' };
    }
    try {
      activeUpdater.quitAndInstall(false, true);
      return { ok: true };
    } catch (err) {
      state.status = 'error';
      state.error = err?.message || String(err);
      emit();
      return { ok: false, error: state.error };
    }
  }

  return {
    getState,
    downloadUpdate,
    quitAndInstall
  };
}

module.exports = {
  createAutoUpdaterController
};
