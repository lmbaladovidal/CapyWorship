/**
 * CapyWorship - Navegación por pestañas del modal de Ajustes y sección Acerca de (About)
 */

export function initSettingsTabsUI(app, appVersion = '') {
  const modal = document.getElementById('modal-obs-resolume-settings');
  if (!modal) return;

  const tabButtons = Array.from(modal.querySelectorAll('.settings-tab-btn[data-settings-tab]'));
  const tabPanels = Array.from(modal.querySelectorAll('.settings-tab-panel[data-settings-panel]'));

  const versionEl = document.getElementById('settings-about-version');
  if (versionEl && appVersion) {
    versionEl.textContent = `v${appVersion}`;
  }

  const activateSettingsTab = (tabId = 'general') => {
    tabButtons.forEach((btn) => {
      const active = btn.getAttribute('data-settings-tab') === tabId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    tabPanels.forEach((panel) => {
      const active = panel.getAttribute('data-settings-panel') === tabId;
      panel.classList.toggle('active', active);
      panel.style.display = active ? 'flex' : 'none';
    });
  };

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-settings-tab') || 'general';
      activateSettingsTab(target);
    });
  });

  // Abrir en "General / Acerca de" al pulsar Ajustes, o directo en "Control Remoto y Red" desde el menú rápido
  document.getElementById('btn-quick-settings')?.addEventListener('click', () => {
    activateSettingsTab('general');
  });

  document.getElementById('btn-quick-remote')?.addEventListener('click', () => {
    setTimeout(() => activateSettingsTab('remote'), 0);
  });

  if (app) {
    app.activateSettingsTab = activateSettingsTab;
  }

  activateSettingsTab('general');
}
