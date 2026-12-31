/**
 * CapyWorship - Módulo UI del Aviso de Nueva Versión y Auto-Actualizador (1 Clic)
 * Extraído de src/js/app.js para reducir complejidad y facilitar mantenimiento.
 */

export function initUpdateCheckerUI(app) {
  const updatesApi = window.electronAPI?.updates;
  if (!updatesApi) return;

  const badgeBtn = document.getElementById('btn-update-available-badge');
  const badgeLabel = document.getElementById('lbl-update-badge-version');
  const banner = document.getElementById('update-available-banner');
  const heading = document.getElementById('update-banner-heading');
  const sub = document.getElementById('update-banner-sub');
  const btnDownload = document.getElementById('btn-update-download');
  const btnInstallNow = document.getElementById('btn-update-install-now');
  const lblInstallNow = document.getElementById('lbl-update-install-now');
  const progressWrap = document.getElementById('update-banner-progress-wrap');
  const progressBar = document.getElementById('update-banner-progress-bar');
  const progressLabel = document.getElementById('update-banner-progress-label');
  const btnSkip = document.getElementById('btn-update-skip');
  const btnClose = document.getElementById('btn-update-banner-close');
  const btnSettingsCheck = document.getElementById('btn-settings-check-updates');

  app._availableUpdate = null;
  app._autoUpdateState = { supported: false, status: 'unsupported', percent: 0 };

  const applyAutoUpdateState = (autoState) => {
    if (!autoState || typeof autoState !== 'object') return;
    app._autoUpdateState = autoState;
    const supported = Boolean(autoState.supported);

    if (btnInstallNow) {
      btnInstallNow.style.display = supported ? 'inline-flex' : 'none';
    }
    if (btnDownload) {
      btnDownload.classList.toggle('btn-primary', !supported);
      btnDownload.classList.toggle('btn-output', supported);
      const span = btnDownload.querySelector('span');
      if (span) span.textContent = supported ? 'Ver novedades' : 'Ver novedades / Descargar';
    }

    if (autoState.status === 'checking') {
      if (btnInstallNow) btnInstallNow.disabled = true;
      if (lblInstallNow) lblInstallNow.textContent = 'Verificando paquete...';
      if (progressWrap) progressWrap.style.display = 'none';
    } else if (autoState.status === 'downloading') {
      const pct = Math.max(0, Math.min(100, Number(autoState.percent) || 0));
      if (btnInstallNow) btnInstallNow.disabled = true;
      if (lblInstallNow) lblInstallNow.textContent = `Descargando (${pct}%)`;
      if (progressWrap) progressWrap.style.display = 'flex';
      if (progressBar) progressBar.style.width = `${pct}%`;
      if (progressLabel) progressLabel.textContent = `${pct}%`;
      if (sub) sub.textContent = 'Descargando actualización en segundo plano sin interrumpir la proyección...';
    } else if (autoState.status === 'downloaded') {
      if (btnInstallNow) btnInstallNow.disabled = false;
      if (lblInstallNow) lblInstallNow.textContent = 'Reiniciar e instalar';
      if (progressWrap) progressWrap.style.display = 'flex';
      if (progressBar) progressBar.style.width = '100%';
      if (progressLabel) progressLabel.textContent = '100%';
      if (sub) sub.textContent = 'Actualización descargada y lista. Se instalará solo cuando pulses "Reiniciar e instalar".';
      if (banner) banner.style.display = 'flex';
    } else if (autoState.status === 'error') {
      if (btnInstallNow) btnInstallNow.disabled = false;
      if (lblInstallNow) lblInstallNow.textContent = 'Reintentar descarga';
      if (progressWrap) progressWrap.style.display = 'none';
      if (sub && autoState.error) {
        sub.textContent = `No se pudo completar la descarga automática (${autoState.error}). Podés descargarla desde GitHub.`;
      }
    } else {
      if (btnInstallNow) btnInstallNow.disabled = false;
      if (lblInstallNow) lblInstallNow.textContent = 'Descargar e instalar';
      if (progressWrap) progressWrap.style.display = 'none';
    }
  };

  const renderUpdateNotice = (info, { showBanner = true } = {}) => {
    if (!info || !info.version) {
      app._availableUpdate = null;
      if (badgeBtn) badgeBtn.style.display = 'none';
      if (banner) banner.style.display = 'none';
      return;
    }
    app._availableUpdate = info;
    const versionLabel = `v${info.version}`;
    if (badgeLabel) badgeLabel.textContent = versionLabel;
    if (badgeBtn) {
      badgeBtn.style.display = '';
      badgeBtn.title = `Nueva versión ${versionLabel} disponible`;
    }
    if (heading) heading.textContent = `Nueva versión ${versionLabel} disponible`;
    if (sub && app._autoUpdateState.status !== 'downloading' && app._autoUpdateState.status !== 'downloaded') {
      sub.textContent = info.currentVersion
        ? `Versión actual: v${info.currentVersion}. Podés actualizar en 1 clic o ver las novedades cuando termines.`
        : 'Hay una nueva versión publicada en GitHub Releases.';
    }
    applyAutoUpdateState(app._autoUpdateState);
    if (banner && showBanner) {
      banner.style.display = 'flex';
    }
  };

  badgeBtn?.addEventListener('click', () => {
    if (!app._availableUpdate || !banner) return;
    banner.style.display = banner.style.display === 'none' ? 'flex' : 'none';
  });

  btnClose?.addEventListener('click', () => {
    if (banner) banner.style.display = 'none';
  });

  btnInstallNow?.addEventListener('click', async () => {
    if (app._autoUpdateState?.status === 'downloaded') {
      const res = await updatesApi.quitAndInstall();
      if (!res?.ok) {
        app.showToast(res?.reason || res?.error || 'No se pudo iniciar la instalación.', 'error');
      }
      return;
    }
    if (typeof updatesApi.downloadNow !== 'function') return;
    const res = await updatesApi.downloadNow();
    if (!res?.ok && res?.fallbackToBrowser) {
      const targetUrl = app._availableUpdate?.htmlUrl || app._availableUpdate?.downloadUrl;
      app.showToast(res.reason || 'Abriendo GitHub Releases para descargar el instalador.', 'info');
      if (targetUrl) updatesApi.openUrl(targetUrl).catch(() => {});
    }
  });

  btnDownload?.addEventListener('click', () => {
    const targetUrl = app._availableUpdate?.htmlUrl || app._availableUpdate?.downloadUrl;
    if (targetUrl) {
      updatesApi.openUrl(targetUrl).catch(() => {});
    }
  });

  btnSettingsCheck?.addEventListener('click', async () => {
    if (typeof updatesApi.checkNow !== 'function') return;
    btnSettingsCheck.disabled = true;
    try {
      const res = await updatesApi.checkNow();
      if (res?.update) {
        renderUpdateNotice(res.update, { showBanner: true });
        app.showToast(`Nueva versión v${res.update.version} disponible.`, 'success');
      } else {
        app.showToast('Ya tienes la última versión de CapyWorship.', 'info');
      }
    } catch (_) {
      app.showToast('No se pudo consultar GitHub Releases en este momento.', 'error');
    } finally {
      btnSettingsCheck.disabled = false;
    }
  });

  btnSkip?.addEventListener('click', async () => {
    const ver = app._availableUpdate?.version;
    if (!ver) return;
    try {
      await updatesApi.skipVersion(ver);
    } catch (_) {}
    renderUpdateNotice(null);
    app.showToast(`Aviso omitido para la versión v${ver}.`, 'info');
  });

  if (typeof updatesApi.onAutoState === 'function') {
    updatesApi.onAutoState((autoState) => {
      applyAutoUpdateState(autoState);
    });
  }

  if (typeof updatesApi.getAutoState === 'function') {
    updatesApi.getAutoState().then((autoState) => {
      applyAutoUpdateState(autoState);
    }).catch(() => {});
  }

  if (typeof updatesApi.onAvailable === 'function') {
    updatesApi.onAvailable((info) => {
      renderUpdateNotice(info, { showBanner: true });
    });
  }

  if (typeof updatesApi.getAvailable === 'function') {
    updatesApi.getAvailable().then((info) => {
      if (info) renderUpdateNotice(info, { showBanner: true });
    }).catch(() => {});
  }
}
