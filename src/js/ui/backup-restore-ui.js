/**
 * CapyWorship - Módulo UI de Respaldo y Restauración en 1 Clic (.capybackup)
 * Extraído de src/js/app.js para mantener la cabina modular y fácil de mantener.
 */

export function initBackupRestoreUI(app) {
  const backupApi = window.electronAPI?.backup;
  const section = document.getElementById('settings-backup-section');
  if (!backupApi) {
    if (section) section.style.display = 'none';
    return;
  }

  const chkIncludeBibles = document.getElementById('chk-backup-include-bibles');
  const btnExport = document.getElementById('btn-backup-export');
  const btnRestore = document.getElementById('btn-backup-restore');
  const previewBox = document.getElementById('backup-restore-preview');
  const previewDetails = document.getElementById('backup-preview-details');
  const btnConfirmRestore = document.getElementById('btn-backup-confirm-restore');
  const btnCancelRestore = document.getElementById('btn-backup-cancel-restore');
  const statusMsg = document.getElementById('backup-status-msg');

  let pendingRestorePath = null;

  const showStatus = (msg, isError = false) => {
    if (!statusMsg) return;
    statusMsg.textContent = msg;
    statusMsg.style.color = isError ? '#f87171' : '#34d399';
    statusMsg.style.display = msg ? 'block' : 'none';
  };

  const collectLocalStorageSnapshot = () => {
    const snapshot = {};
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && (key.startsWith('propresenter_') || key.startsWith('freepresenter_') || key.startsWith('capyworship_'))) {
          snapshot[key] = window.localStorage.getItem(key);
        }
      }
    } catch (_) {}
    return snapshot;
  };

  btnExport?.addEventListener('click', async () => {
    btnExport.disabled = true;
    showStatus('');
    try {
      const res = await backupApi.exportBackup({
        storageSnapshot: collectLocalStorageSnapshot(),
        includeBibles: chkIncludeBibles ? Boolean(chkIncludeBibles.checked) : true
      });
      if (res?.canceled) return;
      if (!res?.ok) {
        const errMsg = res?.error || 'No se pudo exportar el respaldo.';
        showStatus(errMsg, true);
        app.showToast(errMsg, 'error');
        return;
      }
      const s = res.summary || {};
      const sizeKb = Math.max(1, Math.round((res.sizeBytes || 0) / 1024));
      const msg = `Respaldo guardado (${sizeKb} KB): ${s.decksCount || 0} canciones/shows, ${s.templatesCount || 0} plantillas, ${s.sessionsCount || 0} sesiones, ${s.combinationsCount || 0} combinaciones.`;
      showStatus(msg, false);
      app.showToast('Respaldo .capybackup exportado con éxito.', 'success');
    } catch (err) {
      showStatus(err?.message || 'Error exportando respaldo.', true);
    } finally {
      btnExport.disabled = false;
    }
  });

  btnRestore?.addEventListener('click', async () => {
    btnRestore.disabled = true;
    showStatus('');
    try {
      const info = await backupApi.selectAndInspect();
      if (info?.canceled) return;
      if (!info?.ok) {
        const errMsg = info?.error || 'El archivo seleccionado no es un respaldo válido.';
        showStatus(errMsg, true);
        app.showToast(errMsg, 'error');
        return;
      }
      pendingRestorePath = info.filePath;
      const s = info.summary || {};
      const dateStr = info.createdAt ? new Date(info.createdAt).toLocaleString() : 'Desconocida';
      if (previewDetails) {
        previewDetails.innerHTML =
          `<strong>Respaldo listo para restaurar</strong> (CapyWorship v${info.appVersion || '?'})<br>` +
          `Fecha: ${dateStr}<br>` +
          `Contenido: <strong>${s.decksCount || 0}</strong> canciones/shows · <strong>${s.templatesCount || 0}</strong> plantillas · ` +
          `<strong>${s.biblesCount || 0}</strong> biblias · <strong>${s.sessionsCount || 0}</strong> sesiones · <strong>${s.combinationsCount || 0}</strong> combinaciones.`;
      }
      if (previewBox) previewBox.style.display = 'block';
    } catch (err) {
      showStatus(err?.message || 'Error leyendo respaldo.', true);
    } finally {
      btnRestore.disabled = false;
    }
  });

  btnCancelRestore?.addEventListener('click', () => {
    pendingRestorePath = null;
    if (previewBox) previewBox.style.display = 'none';
  });

  btnConfirmRestore?.addEventListener('click', async () => {
    if (!pendingRestorePath) return;
    btnConfirmRestore.disabled = true;
    try {
      const res = await backupApi.restoreBackup(pendingRestorePath);
      if (!res?.ok) {
        const errMsg = res?.error || 'No se pudo restaurar el respaldo.';
        showStatus(errMsg, true);
        app.showToast(errMsg, 'error');
        return;
      }
      try {
        const keysToRemove = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i);
          if (key && (key.startsWith('propresenter_') || key.startsWith('freepresenter_') || key.startsWith('capyworship_'))) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
        if (res.restoredStorage && typeof res.restoredStorage === 'object') {
          for (const [k, v] of Object.entries(res.restoredStorage)) {
            if (typeof v === 'string') window.localStorage.setItem(k, v);
          }
        }
        if (typeof res.restoredBibles === 'string') {
          window.localStorage.setItem('propresenter_custom_bibles', res.restoredBibles);
        }
      } catch (_) {}

      app.showToast('Respaldo restaurado. Reiniciando CapyWorship...', 'success');
      await backupApi.relaunchApp();
    } catch (err) {
      showStatus(err?.message || 'Error restaurando respaldo.', true);
    } finally {
      btnConfirmRestore.disabled = false;
    }
  });
}
