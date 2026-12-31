/**
 * ProPresenter AI Studio - Main Application Controller
 */

import { store, DEFAULT_TEMPLATES, parseAndSplitText } from './state.js';
import { sync } from './broadcast.js';
import { stageManager } from './stage-manager.js';
import { getTimerRemainingSeconds } from './timer-utils.js';
import { throttle } from './rate-limit.js';
import { shouldAdvanceOnMediaEnded } from './media-ended.js';
import { normalizeSearchText as normalizeSearchTextShared, deckMatchesQuery as deckMatchesQueryShared, debounce } from './deck-search.js';
import { BIBLE_BOOKS, BIBLE_VERSIONS, getAllBibleVersions, getChapterVerses, splitVerseText, fetchAndLoadBibleFromUrl, parseAndAddCustomBible, deleteCustomBible, DEFAULT_SNAPSHOT_BIBLES, fetchAvailableSnapshotBibles, isSnapshotBibleInstalled, whenCustomBiblesReady } from './bible-data.js';
import { searchSongsOnline } from './song-search.js';
import { calendarManager } from './calendar-manager.js';
import { MediaCache } from './media-cache.js';
import { importPresentationSource, isPresentationFileName } from './presentation-importer.js';
import { DEFAULT_BULK_SAMPLE_TEXT, normalizeBulkTitle, parseBulkSongList } from './bulk-song-import.js';
import { initIcons, iconSvg, getSectionIconSvg, getCategoryIconSvg } from './icons.js';
import { resolumeClient } from './resolume-client.js';
import { APP_MODES, normalizeAppMode, getFeatures } from '../config/features.js';
import { sessionsStore, SESSION_COLOR_PALETTES, getSessionPalette, applySessionColorPalette } from './sessions-store.js';
import {
  combinationsStore,
  SYSTEM_COMBINATIONS_FOLDER,
  SYSTEM_COMBINATIONS_FOLDER_ID,
  isSystemCombinationsFolder
} from './combinations-store.js';
import { computeVuLevelFromSamples } from './vu-meter.js';
import { renderQrSvg } from './qr-svg.js';
import { mountAlertOverlay } from './alert-overlay.js';
import { searchCommandPalette } from './command-palette-search.js';
import pkg from '../../package.json';

// Frecuencia máxima con la que un slider en arrastre actualiza el store y las salidas (el valor final se
// confirma en `change`). 100 ms = 10 actualizaciones/s: fluido para el volumen y barato en PCs modestas.
const SLIDER_LIVE_MS = 100;
// Ventana en la que un segundo aviso de fin del MISMO medio se considera duplicado (llega por IPC y por
// BroadcastChannel, o desde la vista previa del operador y desde la audiencia).
const QUEUE_ADVANCE_DEDUP_MS = 750;

class ProPresenterApp {
  constructor() {
    this.operatorVideoPreview = document.getElementById('operator-video-preview');
    this.contextTarget = null;

    // State for Scriptures Navigator & Operator Video Crossfade
    this.operatorVideoUrl = "";
    this.operatorMediaPlayId = 0;
    this.operatorActiveMediaLayer = 'A';
    this.lastQueueAdvanceTime = 0;
    this.lastQueueAdvanceUrl = '';
    this.selectedBibleVersion = '';
    this.selectedBookId = 'JHN';
    this.selectedChapter = 3;
    this.scriptureQuery = '';
    this.matchedBookSuggestion = null;
    this.isAudienceOpen = false;
    this.bulkParsedItems = [];
    this.bulkFilter = 'all';
    this.bulkSearchItemId = null;
    this.bulkReturnItemId = null;
    // Vista previa de video del operador: ON por defecto. Con OFF y la Audiencia abierta se pausa (A4).
    this.operatorPreviewEnabled = (() => { try { return localStorage.getItem('propresenter_operator_preview') !== 'off'; } catch (_) { return true; } })();
    this._previewSuspendedApplied = false;
    this.isVideowallOpen = false;
    this.videowallPopup = null;
    this.selectedAudienceDisplayId = (typeof localStorage !== 'undefined' && localStorage.getItem('propresenter_audience_display_id')) || '';
    this.selectedVideowallDisplayId = (typeof localStorage !== 'undefined' && localStorage.getItem('propresenter_videowall_display_id')) || '';
    this.availableDisplaysList = [];
    this.projectSearchQuery = '';
    this.editingDeckId = null;
    this.originalEditLines = [];
    this.originalSlideEditLines = [];
    this._lastResolumeTriggerKey = '';
    this.appMode = null;
    this.features = getFeatures(APP_MODES.LITE);
    this.pendingSwitchMode = null;

    // Track Audience window status for operator audio echo prevention
    sync.onAudiencePresence((isOpen) => {
      this.isAudienceOpen = isOpen;
      this.updateAudienceStatusUI(isOpen);
      this.updateOperatorAudioMute();
    });

    // Listen for Audience window reporting video playback completion for queue auto-advance
    // (también cuando el video no se pudo cargar: archivo inaccesible). La URL identifica qué medio terminó.
    sync.onMediaEnded((url) => {
      this.handleActiveVideoEnded(url);
    });

    if (window.electronAPI) {
      if (typeof window.electronAPI.onAudienceStatusChanged === 'function') {
        window.electronAPI.onAudienceStatusChanged((isOpen) => {
          this.isAudienceOpen = !!isOpen;
          this.updateAudienceStatusUI(!!isOpen);
          this.updateOperatorAudioMute();
        });
      }
      if (typeof window.electronAPI.isAudienceOpen === 'function') {
        window.electronAPI.isAudienceOpen().then(isOpen => {
          this.isAudienceOpen = !!isOpen;
          this.updateAudienceStatusUI(!!isOpen);
          this.updateOperatorAudioMute();
        }).catch(() => { });
      }
      if (typeof window.electronAPI.onVideowallStatusChanged === 'function') {
        window.electronAPI.onVideowallStatusChanged((isOpen) => {
          this.updateVideowallStatusUI(!!isOpen);
          if (isOpen) {
            sync.sendUpdate(store.getProjectionPayload());
          }
        });
      }
      if (typeof window.electronAPI.isVideowallOpen === 'function') {
        window.electronAPI.isVideowallOpen().then(isOpen => {
          this.updateVideowallStatusUI(!!isOpen);
        }).catch(() => { });
      }
    }

    window.closeAllModals = () => this.closeAllModals();
    this.reportSplashStatus('Preparando espacio de trabajo e íconos...', 58);
    this.initDOM();
    this.templateScope = 'songs';
    this.bindEvents();
    this.initModeSwitcherEvents();
    this.initModalBackdropListeners();
    this.initUniversalInputFocusHandler();
    this.initKeyboardShortcuts();
    this.bindContextMenuEvents();
    this._appModeReadyPromise = this.initAppMode();
    this._mediaThumbHydrationPromise = this.initMediaCacheHydration();
    // Las Biblias importadas se cargan de IndexedDB de forma asíncrona: repintar el panel bíblico cuando estén listas
    whenCustomBiblesReady().then(() => {
      this.lastBibleSidebarCacheKey = null;
      this.lastScriptureCacheKey = null;
      store.notifyLive();
    });
    this._physicalFoldersSyncPromise = this.initPhysicalFoldersSync();
    this.selectedSessionFolder = null;
    this._sessionNameModalMode = null;
    this._sessionNameModalTargetId = null;
    this._isSwitchingSessionMedia = false;
    this._lastSessionMediaFingerprint = '';
    this._sessionMediaSaveTimer = null;
    this._editingCombinationId = null;
    this.initCombinationsUI();
    this._combinationsReadyPromise = this.initCombinationsState();
    this.initSessionsUI();
    this._sessionsReadyPromise = this.initSessionsState();
    this.initRemoteControl();
    this.initQuickAlertsUI();
    this.initCommandPalette();
    this.initTopbarDropdowns();
    this.initUpdateCheckerUI();
    this.initBackupRestoreUI();

    // Subscribe to state changes and sync displays
    store.subscribe((state, decks) => {
      this.renderUI(state, decks);
      this.handleResolumeSceneTrigger(state);
      this.scheduleSessionMediaSave();
      this.syncRemoteControlCatalog();
      this.updateQuickAlertsUI(state);
    });

    // El timer corre sin notify() por segundo: el operador solo refresca su etiqueta local
    stageManager.onTick((remaining) => {
      if (this.stageTimerEl) this.stageTimerEl.textContent = stageManager.constructor.formatTime(remaining);
    });

    // Initial view render
    store.notify();
    this.finishStartupSequence();


    // Start real-time clock for operator stage preview & FreeShow bottom dock
    setInterval(() => {
      const now = new Date();
      const clockEl = document.getElementById('stage-clock');
      if (clockEl) clockEl.textContent = now.toLocaleTimeString();

      const dockClockEl = document.getElementById('dock-digital-clock');
      const dockDateEl = document.getElementById('dock-digital-date');

      if (dockClockEl) {
        const hours = now.getHours();
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
        const ampm = hours >= 12 ? 'PM' : 'AM';
        const formattedHours = String(hours % 12 || 12).padStart(2, '0');
        dockClockEl.innerHTML = `${formattedHours}:${minutes}:<span style="font-size:1.3rem">${seconds}</span> <span class="ampm">${ampm}</span>`;
      }

      if (dockDateEl) {
        const options = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
        dockDateEl.textContent = now.toLocaleDateString('en-US', options);
      }
    }, 1000);
  }

  reportSplashStatus(message, progress) {
    try {
      window.electronAPI?.sendSplashStatus?.(message, progress);
    } catch (_) { }
  }

  async finishStartupSequence() {
    this.reportSplashStatus('Abriendo espacio de trabajo...', 92);
    // Revelar la ventana principal de inmediato sin bloquear por escaneo de disco o IndexedDB
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        window.electronAPI?.notifyAppReady?.();
      });
    } else {
      window.electronAPI?.notifyAppReady?.();
    }

    // Completar hidratación de miniaturas y carpetas físicas en segundo plano
    try {
      if (this._appModeReadyPromise) {
        await this._appModeReadyPromise.catch(() => { });
      }
      if (this._mediaThumbHydrationPromise) {
        await this._mediaThumbHydrationPromise.catch(() => { });
      }
      if (this._physicalFoldersSyncPromise) {
        await this._physicalFoldersSyncPromise.catch(() => { });
      }
    } catch (_) { }
  }

  initDOM() {
    initIcons();
    this.brandBadgeEl = document.getElementById('app-brand-badge') || document.querySelector('.brand-badge');
    if (this.brandBadgeEl && pkg && pkg.version) {
      this.brandBadgeEl.textContent = `PRO v${pkg.version}`;
    }

    this.deckListEl = document.getElementById('deck-list');
    this.slideGroupsWrapper = document.getElementById('slide-groups-wrapper');
    this.activeDeckTitle = document.getElementById('active-deck-title');
    this.activeDeckCategory = document.getElementById('active-deck-category');
    this.activeDeckBannerEl = document.getElementById('active-deck-banner');
    this.activeDeckMediaChipEl = document.getElementById('active-deck-media-chip');
    this._draggingMediaItem = null;
    this.bindActiveDeckMediaDropTarget();

    this.liveTextEl = document.getElementById('operator-live-text');
    this.stageCurrentEl = document.getElementById('stage-current-preview');
    this.stageNextEl = document.getElementById('stage-next-preview');
    this.stageTimerEl = document.getElementById('stage-timer');
    this.mediaGridEl = document.getElementById('media-grid');
    this.videoFileInput = document.getElementById('input-video-file');
    this.dropzone = document.getElementById('dropzone-video');

    // Shows Dock & Search Elements
    this.showsGridEl = document.getElementById('shows-grid');
    this.dockSearchInput = document.getElementById('dock-search-input');
    this.searchQuery = "";
    this.mediaSearchQuery = "";
    this.activeResTab = "shows";
    this.activeFilter = "all";

    // Virtual Media Elements
    this.mediaFoldersListEl = document.getElementById('media-folders-list');
    this.selectedMediaFolder = "General";

    // Modals
    this.modalCreateShow = document.getElementById('modal-create-show');
    this.inputShowTitle = document.getElementById('input-show-title');
    this.inputShowCategory = document.getElementById('input-show-category');
    this.inputShowTemplate = document.getElementById('input-show-template');
    this.inputShowSplitMode = document.getElementById('input-show-split-mode');
    this.inputShowMaxLines = document.getElementById('input-show-max-lines');
    this.wrapperShowMaxLines = document.getElementById('wrapper-show-max-lines');
    this.inputShowText = document.getElementById('input-show-text');
    this.btnSaveShow = document.getElementById('btn-save-show');

    this.modalUploadMedia = document.getElementById('modal-upload-media');
    this.inputMediaName = document.getElementById('input-media-name');
    this.inputMediaUrl = document.getElementById('input-media-url');
    this.selectMediaFolder = document.getElementById('select-media-folder');
    this.inputNewFolderName = document.getElementById('input-new-folder-name');
    this.btnSaveMedia = document.getElementById('btn-save-media');
    this.selectedMediaFilename = document.getElementById('selected-media-filename');

    this.modalCreateFolder = document.getElementById('modal-create-folder');
    this.inputVirtualFolderName = document.getElementById('input-virtual-folder-name');
    this.btnSaveVirtualFolderConfirm = document.getElementById('btn-save-virtual-folder-confirm');
    this.btnCloseCreateFolderModal = document.getElementById('btn-close-create-folder-modal');
    this.btnCancelCreateFolder = document.getElementById('btn-cancel-create-folder');

    this.modalCreateTemplate = document.getElementById('modal-create-template');
    this.inputTemplateName = document.getElementById('input-template-name');
    this.btnSaveTemplateConfirm = document.getElementById('btn-save-template-confirm');
    this.btnCloseCreateTemplateModal = document.getElementById('btn-close-create-template-modal');
    this.btnCancelCreateTemplate = document.getElementById('btn-cancel-create-template');

    // Slide Edit Modal
    this.modalEditSlide = document.getElementById('modal-edit-slide');
    this.inputEditSlideText = document.getElementById('input-edit-slide-text');
    this.lblEditSlideTarget = document.getElementById('lbl-edit-slide-target');
    this.btnSaveEditSlideConfirm = document.getElementById('btn-save-edit-slide-confirm');
    this.btnCloseEditSlideModal = document.getElementById('btn-close-edit-slide-modal');
    this.btnCancelEditSlide = document.getElementById('btn-cancel-edit-slide');
    this.inputEditSlideSection = document.getElementById('input-edit-slide-section');
    this.pendingEditSlideTarget = null;

    // Section Navigation & Picker Elements
    this.deckSectionsNavEl = document.getElementById('deck-sections-nav');
    this.modalSectionPicker = document.getElementById('modal-section-picker');
    this.lblSectionPickerTarget = document.getElementById('lbl-section-picker-target');
    this.inputCustomSectionName = document.getElementById('input-custom-section-name');
    this.btnApplyCustomSection = document.getElementById('btn-apply-custom-section');
    this.wrapperSectionSplitAction = document.getElementById('wrapper-section-split-action');
    this.btnSplitAtSlide = document.getElementById('btn-split-at-slide');
    this.btnCloseSectionPickerModal = document.getElementById('btn-close-section-picker-modal');
    this.btnCancelSectionPicker = document.getElementById('btn-cancel-section-picker');
    this.ctxActionSection = document.getElementById('ctx-action-section');
    this.pendingSectionPickerTarget = null;
  }

  bindEvents() {
    // 1. Output Launchers & Mode Switching
    document.querySelectorAll('.mode-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const mode = tab.getAttribute('data-mode');
        if (mode === 'edit') {
          this.closeStageModeView(false);
          if (store.activeDeckId) {
            this.openFullScreenSongEditor(store.activeDeckId);
          } else {
            this.showToast("Selecciona una canción para editar en pantalla completa.", "warn");
          }
        } else if (mode === 'stage') {
          if (!this.features.dualMix) return;
          this.openStageModeView();
        } else if (mode === 'show') {
          this.closeFullScreenSongEditor();
          this.closeStageModeView(true);
        }
      });
    });

    this.initStageDualPlayerEvents();

    document.getElementById('btn-edit-active-deck')?.addEventListener('click', () => {
      if (store.activeDeckId) {
        this.openFullScreenSongEditor(store.activeDeckId);
      }
    });

    // Inicializar listeners del editor de pantalla completa desde el arranque
    this.initFullScreenEditorEvents();

    document.getElementById('btn-open-audience')?.addEventListener('click', () => {
      this.toggleAudienceWindow();
    });

    document.getElementById('btn-open-stage')?.addEventListener('click', () => {
      if (!this.features.stageDisplay) return;
      if (window.electronAPI && window.electronAPI.openStageWindow) {
        window.electronAPI.openStageWindow();
      } else {
        window.open('stage.html', 'ProPresenterStage', 'width=1024,height=600,menubar=no,toolbar=no');
      }
    });

    this.initVideowallControls();

    document.getElementById('btn-toggle-alpha-bg')?.addEventListener('click', () => {
      if (!this.features.alphaChannel) return;
      const active = store.toggleForceTransparentBackground();
      this.showToast(
        active
          ? 'Fondo Alpha (Resolume) activado: fondos ocultos en salida.'
          : 'Fondo Alpha desactivado: fondos restaurados.',
        'info'
      );
    });

    this.bindObsResolumeModalEvents();

    // 2. Master Clear Bar
    document.getElementById('btn-clear-all')?.addEventListener('click', () => store.clearAll());
    document.getElementById('btn-clear-text')?.addEventListener('click', () => store.clearText());
    document.getElementById('btn-clear-media')?.addEventListener('click', () => store.clearMedia());
    document.getElementById('btn-clear-overlays')?.addEventListener('click', () => store.clearOverlays());

    // 2b. Media Playback Queue Controls, Timeline Scrubbing & Video Ended Listeners
    this.isScrubbingTimeline = false;
    const opVidA = document.getElementById('operator-video-preview-a');
    const opVidB = document.getElementById('operator-video-preview-b');
    opVidA?.addEventListener('ended', () => {
      if ((opVidA === this.getActiveOperatorVideo() || opVidA.style.opacity === '1') && !opVidA.loop) {
        this.handleActiveVideoEnded(opVidA.dataset.mediaUrl || '');
      }
    });
    opVidB?.addEventListener('ended', () => {
      if ((opVidB === this.getActiveOperatorVideo() || opVidB.style.opacity === '1') && !opVidB.loop) {
        this.handleActiveVideoEnded(opVidB.dataset.mediaUrl || '');
      }
    });

    const timelineEvents = ['timeupdate', 'loadedmetadata', 'durationchange', 'play', 'pause', 'seeked'];
    timelineEvents.forEach(evtName => {
      opVidA?.addEventListener(evtName, () => {
        if (this.getActiveOperatorVideo() === opVidA) this.updateMediaTimelineUI();
      });
      opVidB?.addEventListener(evtName, () => {
        if (this.getActiveOperatorVideo() === opVidB) this.updateMediaTimelineUI();
      });
    });

    this.initMonitorVuMeter();

    const timelineSlider = document.getElementById('input-media-timeline');
    const btnTimelinePlayPause = document.getElementById('btn-timeline-play-pause');
    const btnTimelineStop = document.getElementById('btn-timeline-stop');
    const btnTimelineRestart = document.getElementById('btn-timeline-restart');

    if (timelineSlider) {
      const startScrub = () => { this.isScrubbingTimeline = true; };
      const endScrub = () => {
        if (!this.isScrubbingTimeline) return;
        this.isScrubbingTimeline = false;
        const activeVid = this.getActiveOperatorVideo();
        if (activeVid && activeVid.duration && isFinite(activeVid.duration)) {
          const ratio = Math.max(0, Math.min(1, parseFloat(timelineSlider.value) / 1000));
          const targetTime = ratio * activeVid.duration;
          try { activeVid.currentTime = targetTime; } catch (e) { }
          store.seekActiveMedia(targetTime);
        }
        this.updateMediaTimelineUI();
      };

      timelineSlider.addEventListener('mousedown', startScrub);
      timelineSlider.addEventListener('touchstart', startScrub, { passive: true });
      timelineSlider.addEventListener('mouseup', endScrub);
      timelineSlider.addEventListener('touchend', endScrub);
      timelineSlider.addEventListener('change', endScrub);

      let seekRafId = null;
      let lastBroadcastSeekTs = 0;

      timelineSlider.addEventListener('input', () => {
        this.isScrubbingTimeline = true;
        const activeVid = this.getActiveOperatorVideo();
        const ratio = Math.max(0, Math.min(1, parseFloat(timelineSlider.value) / 1000));
        timelineSlider.style.setProperty('--timeline-progress', `${(ratio * 100).toFixed(1)}%`);

        if (activeVid && activeVid.duration && isFinite(activeVid.duration)) {
          const targetTime = ratio * activeVid.duration;
          const curEl = document.getElementById('lbl-timeline-current');
          const remEl = document.getElementById('lbl-timeline-remaining');
          if (curEl) curEl.textContent = this.formatMediaTime(targetTime);
          if (remEl) remEl.textContent = `-${this.formatMediaTime(Math.max(0, activeVid.duration - targetTime))}`;

          if (seekRafId) cancelAnimationFrame(seekRafId);
          seekRafId = requestAnimationFrame(() => {
            try { activeVid.currentTime = targetTime; } catch (e) { }
            const now = performance.now();
            if (now - lastBroadcastSeekTs > 80) {
              lastBroadcastSeekTs = now;
              store.seekActiveMedia(targetTime, { live: true });
            }
          });
        }
      });
    }

    btnTimelinePlayPause?.addEventListener('click', () => {
      const activeVid = this.getActiveOperatorVideo();
      const isStageActive = Boolean(store.state.stageMedia?.active && store.state.stageMedia?.mainVideo?.src);
      if (!activeVid || (!isStageActive && (store.state.isMediaCleared || !store.state.activeVideoUrl))) return;
      if (this.isOperatorPreviewSuspended()) {
        // El <video> local está pausado a propósito: el estado de pausa lo lleva el store (y la audiencia)
        store.setMediaPaused(!store.state.isMediaPaused);
        this.updateMediaTimelineUI();
        return;
      }
      const shouldPause = !activeVid.paused;
      if (shouldPause) {
        activeVid.pause();
      } else {
        activeVid.play().catch(() => { });
      }
      store.setMediaPaused(shouldPause);
      this.updateMediaTimelineUI();
    });

    btnTimelineStop?.addEventListener('click', () => {
      const isStageActive = Boolean(store.state.stageMedia?.active);
      if (isStageActive) {
        const activeVid = this.getActiveOperatorVideo();
        if (activeVid) {
          activeVid.pause();
          try { activeVid.currentTime = 0; } catch (e) { }
        }
        store.stopStageMedia();
        this.updateMediaTimelineUI();
      } else if (!store.state.isMediaCleared && store.state.activeVideoUrl) {
        store.clearMedia();
        this.updateMediaTimelineUI();
      }
    });

    btnTimelineRestart?.addEventListener('click', () => {
      const activeVid = this.getActiveOperatorVideo();
      const isStageActive = Boolean(store.state.stageMedia?.active && store.state.stageMedia?.mainVideo?.src);
      if (!activeVid || (!isStageActive && (store.state.isMediaCleared || !store.state.activeVideoUrl))) return;
      if (!this.isOperatorPreviewSuspended()) {
        try {
          activeVid.currentTime = 0;
          activeVid.play().catch(() => { });
        } catch (e) { }
      }
      store.restartActiveMedia();
      this.updateMediaTimelineUI();
    });

    document.getElementById('btn-dock-queue-next')?.addEventListener('click', () => {
      if (store.state.stageMedia?.active) store.advanceStageMainQueue();
      else store.advanceMediaQueue();
    });
    document.getElementById('btn-sidebar-queue-next')?.addEventListener('click', () => {
      if (store.state.stageMedia?.active) store.advanceStageMainQueue();
      else store.advanceMediaQueue();
    });
    document.getElementById('btn-dock-queue-clear')?.addEventListener('click', () => store.clearMediaQueue());
    document.getElementById('btn-sidebar-queue-clear')?.addEventListener('click', () => store.clearMediaQueue());

    // 3. Load Bible Modal Events
    this.bindLoadBibleModalEvents();

    // 3. Navigation Controls
    document.getElementById('btn-next-slide')?.addEventListener('click', () => store.nextSlide());
    document.getElementById('btn-prev-slide')?.addEventListener('click', () => store.prevSlide());

    const mediaSpeedInput = document.getElementById('input-media-speed');
    const mediaSpeedResetBtn = document.getElementById('btn-media-speed-reset');
    const speedLive = throttle((rate) => store.setMediaPlaybackRate(rate, { live: true }), SLIDER_LIVE_MS);
    mediaSpeedInput?.addEventListener('input', () => {
      speedLive(parseFloat(mediaSpeedInput.value));
    });
    // Al soltar: confirmar el valor final con una notificación completa
    mediaSpeedInput?.addEventListener('change', () => {
      speedLive.cancel();
      store.setMediaPlaybackRate(parseFloat(mediaSpeedInput.value));
    });
    mediaSpeedResetBtn?.addEventListener('click', () => {
      speedLive.cancel();
      store.setMediaPlaybackRate(1.0);
    });

    // 4. Resource Dock Tabs Switching (Sincroniza Contenido y Sub-sidebar Izquierdo)
    document.querySelectorAll('.res-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const resType = tab.getAttribute('data-res');
        if (resType === 'calendar' && !this.features.calendar) return;
        document.querySelectorAll('.res-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');

        this.activeResTab = resType || 'shows';
        document.querySelectorAll('.res-tab-content').forEach(c => c.classList.remove('active'));
        document.querySelectorAll('.sub-sidebar-content').forEach(s => s.classList.remove('active'));

        if (this.dockSearchInput) {
          if (this.activeResTab === 'media') {
            this.dockSearchInput.value = this.mediaSearchQuery || '';
            this.dockSearchInput.placeholder = 'Buscar videos o imágenes en esta carpeta...';
          } else {
            this.dockSearchInput.value = this.searchQuery || '';
            this.dockSearchInput.placeholder = 'Buscar título o categoría...';
          }
        }

        if (resType === 'shows') {
          document.getElementById('res-tab-shows')?.classList.add('active');
          document.getElementById('sub-sidebar-shows')?.classList.add('active');
        } else if (resType === 'media') {
          document.getElementById('res-tab-media')?.classList.add('active');
          document.getElementById('sub-sidebar-media')?.classList.add('active');
          this.renderMediaDock(store.state);
        } else if (resType === 'session') {
          document.getElementById('res-tab-session')?.classList.add('active');
          document.getElementById('sub-sidebar-session')?.classList.add('active');
          this.renderSessionDock();
        } else if (resType === 'templates') {
          document.getElementById('res-tab-templates')?.classList.add('active');
          document.getElementById('sub-sidebar-templates')?.classList.add('active');
          this.populateTemplateForm(
            this.templateScope === 'scripture' ? store.state.activeScriptureTemplate : store.state.activeTemplate
          );
        } else if (resType === 'scripture') {
          document.getElementById('res-tab-scripture')?.classList.add('active');
          document.getElementById('sub-sidebar-scripture')?.classList.add('active');
          this.renderScriptureSubSidebar();
          this.renderScripture3ColView();
        } else if (resType === 'calendar') {
          document.getElementById('res-tab-calendar')?.classList.add('active');
          document.getElementById('sub-sidebar-calendar')?.classList.add('active');
          calendarManager.renderCalendarUI();
        } else {
          const generic = document.getElementById('res-tab-generic');
          const placeholder = document.getElementById('generic-tab-placeholder');
          if (generic && placeholder) {
            placeholder.textContent = `Pestaña [${resType.toUpperCase()}] lista. Selecciona o carga activos para esta categoría.`;
            generic.classList.add('active');
          }
          document.getElementById('sub-sidebar-generic')?.classList.add('active');
        }
      });
    });

    this.bindCalendarEvents();

    this.bindScriptureEvents();
    this.initDockResizer();

    // 5. Live Search Input in Resource Dock, Shows Header & Projects Sidebar (Accent-insensitive + Lyrics)
    const showsLocalSearchInput = document.getElementById('input-shows-local-search');
    const btnClearShowsSearch = document.getElementById('btn-clear-shows-search');
    const projectSearchInput = document.getElementById('input-project-search');
    const btnClearProjectSearch = document.getElementById('btn-clear-project-search');

    const applyShowsSearch = (rawVal, sourceEl) => {
      this.searchQuery = (rawVal || '').trim();
      if (this.dockSearchInput && sourceEl !== this.dockSearchInput && this.activeResTab !== 'media') {
        this.dockSearchInput.value = rawVal || '';
      }
      if (showsLocalSearchInput && sourceEl !== showsLocalSearchInput) {
        showsLocalSearchInput.value = rawVal || '';
      }
      if (btnClearShowsSearch) {
        btnClearShowsSearch.style.display = this.searchQuery ? 'inline-flex' : 'none';
      }
      this.lastShowsCacheKey = null;
      this.renderShowsDock(store.state, store.decks);
    };

    const applyMediaSearch = (rawVal, sourceEl) => {
      this.mediaSearchQuery = (rawVal || '').trim();
      if (this.dockSearchInput && sourceEl !== this.dockSearchInput && this.activeResTab === 'media') {
        this.dockSearchInput.value = rawVal || '';
      }
      this.lastMediaGridCacheKey = null;
      this.renderMediaDock(store.state);
    };

    const SEARCH_DEBOUNCE_MS = 150;
    const applyShowsSearchDebounced = debounce(applyShowsSearch, SEARCH_DEBOUNCE_MS);
    const applyMediaSearchDebounced = debounce(applyMediaSearch, SEARCH_DEBOUNCE_MS);

    this.dockSearchInput?.addEventListener('input', (e) => {
      if (this.activeResTab === 'media') {
        applyMediaSearchDebounced(e.target.value, this.dockSearchInput);
      } else {
        applyShowsSearchDebounced(e.target.value, this.dockSearchInput);
      }
    });

    showsLocalSearchInput?.addEventListener('input', (e) => {
      applyShowsSearchDebounced(e.target.value, showsLocalSearchInput);
    });

    btnClearShowsSearch?.addEventListener('click', () => {
      applyShowsSearchDebounced.cancel();
      applyShowsSearch('', null);
      showsLocalSearchInput?.focus();
    });

    const applyProjectSidebarSearch = (rawVal) => {
      this.projectSearchQuery = (rawVal || '').trim();
      if (btnClearProjectSearch) {
        btnClearProjectSearch.style.display = this.projectSearchQuery ? 'inline-flex' : 'none';
      }
      this.renderUI(store.state, store.decks);
    };

    const applyProjectSidebarSearchDebounced = debounce(applyProjectSidebarSearch, SEARCH_DEBOUNCE_MS);
    projectSearchInput?.addEventListener('input', (e) => {
      applyProjectSidebarSearchDebounced(e.target.value);
    });

    btnClearProjectSearch?.addEventListener('click', () => {
      applyProjectSidebarSearchDebounced.cancel();
      if (projectSearchInput) projectSearchInput.value = '';
      applyProjectSidebarSearch('');
      projectSearchInput?.focus();
    });

    // 6. Sub-sidebar Filter Click
    document.querySelectorAll('.filter-item').forEach(item => {
      item.addEventListener('click', () => {
        document.querySelectorAll('.filter-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
        this.activeFilter = item.getAttribute('data-filter') || 'all';
        this.renderShowsDock(store.state, store.decks);
      });
    });

    // 7. New Show Modal Handlers
    const tabManual = document.getElementById('tab-create-manual');
    const tabClipboard = document.getElementById('tab-create-clipboard');
    const tabSearch = document.getElementById('tab-create-search');
    const viewManual = document.getElementById('view-create-manual');
    const viewSearch = document.getElementById('view-create-search');
    const btnPasteClipboard = document.getElementById('btn-paste-clipboard');

    const switchModalMode = (mode) => {
      const setTabStyle = (tab, isActive) => {
        if (!tab) return;
        if (isActive) {
          tab.classList.add('active');
          tab.style.background = 'var(--bg-card)';
          tab.style.color = '#fff';
        } else {
          tab.classList.remove('active');
          tab.style.background = 'transparent';
          tab.style.color = 'var(--text-muted)';
        }
      };

      if (mode === 'manual') {
        setTabStyle(tabManual, true);
        setTabStyle(tabClipboard, false);
        setTabStyle(tabSearch, false);

        if (viewManual) viewManual.style.display = 'block';
        if (viewSearch) viewSearch.style.display = 'none';
        this.ensureModalInteractive(this.modalCreateShow, this.editingDeckId ? this.inputShowText : this.inputShowTitle);
      } else if (mode === 'search') {
        setTabStyle(tabSearch, true);
        setTabStyle(tabManual, false);
        setTabStyle(tabClipboard, false);

        if (viewSearch) viewSearch.style.display = 'block';
        if (viewManual) viewManual.style.display = 'none';
        this.ensureModalInteractive(this.modalCreateShow, document.getElementById('input-song-search-query'));
      }
    };
    this.switchCreateModalMode = switchModalMode;

    const pasteFromClipboard = async () => {
      try {
        let clipboardText = "";
        if (navigator.clipboard && navigator.clipboard.readText) {
          clipboardText = await navigator.clipboard.readText();
        }

        if (!clipboardText || !clipboardText.trim()) {
          this.showToast("El portapapeles está vacío o no contiene texto legible.", "warn");
          this.ensureModalInteractive(this.modalCreateShow, this.inputShowText);
          return;
        }

        const trimmed = clipboardText.trim();
        if (this.inputShowText) {
          this.inputShowText.value = trimmed;
          this.renderSongEditDiff();
        }

        // Sugerir título desde la primera línea si el título está vacío
        if (this.inputShowTitle && !this.inputShowTitle.value.trim()) {
          const lines = trimmed.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
          if (lines.length > 0) {
            let candidate = lines[0];
            candidate = candidate.replace(/^(título|canción|song|title)\s*:\s*/i, '');
            if (candidate.length > 60) {
              candidate = candidate.substring(0, 57) + '...';
            }
            this.inputShowTitle.value = candidate;
          }
        }
        this.ensureModalInteractive(this.modalCreateShow, this.inputShowText);
      } catch (err) {
        console.warn("No se pudo acceder directamente al portapapeles:", err);
        this.showToast("Puedes pegar directamente con Ctrl+V en el cuadro de letra.", "info");
        this.ensureModalInteractive(this.modalCreateShow, this.inputShowText);
      }
    };

    tabManual?.addEventListener('click', () => switchModalMode('manual'));
    tabSearch?.addEventListener('click', () => switchModalMode('search'));
    tabClipboard?.addEventListener('click', async () => {
      switchModalMode('manual');
      await pasteFromClipboard();
    });
    btnPasteClipboard?.addEventListener('click', pasteFromClipboard);

    this.inputShowText?.addEventListener('input', () => {
      this.renderSongEditDiff();
    });

    // Local + Web Song Search Logic
    const btnSongSearch = document.getElementById('btn-song-search-submit');
    const inputSongQuery = document.getElementById('input-song-search-query');
    const songResultsList = document.getElementById('song-search-results-list');

    let currentSearchResults = [];

    const renderCombinedSongResults = (localMatches, webResults, q, isLoadingWeb = false) => {
      if (!songResultsList) return;
      let html = '';

      if (localMatches.length > 0) {
        html += `<div style="font-size: 0.72rem; font-weight: 800; color: #34d399; text-transform: uppercase; letter-spacing: 0.04em; padding: 4px 2px; display: flex; align-items: center; gap: 5px;">${iconSvg('book-open', { size: 13, color: '#34d399' })} En tu Biblioteca Local (${localMatches.length} descargada${localMatches.length === 1 ? '' : 's'})</div>`;
        html += localMatches.map(deck => `
          <div class="song-search-item" style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.35); border-radius: 6px; padding: 8px 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px;">
            <div style="display: flex; flex-direction: column; gap: 2px; overflow: hidden; flex: 1;">
              <span style="font-size: 0.85rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 5px;">${iconSvg('music', { size: 13, color: '#34d399' })} ${deck.title}</span>
              <div style="display: flex; align-items: center; gap: 8px; font-size: 0.72rem; color: var(--text-muted);">
                <span style="color: #6ee7b7; font-weight: 700; display: inline-flex; align-items: center; gap: 3px;">${iconSvg('check', { size: 12, color: '#6ee7b7' })} Ya descargada</span>
                <span>•</span>
                <span style="display: inline-flex; align-items: center; gap: 3px;">${iconSvg('folder', { size: 12 })} ${deck.category || 'Alabanza'}</span>
              </div>
            </div>
            <div style="display: flex; gap: 6px; align-items: center;">
              <button type="button" class="btn-project-local-song" data-deck-id="${deck.id}" style="background: #059669; color: white; border: none; padding: 5px 10px; border-radius: 4px; font-size: 0.73rem; font-weight: 700; cursor: pointer; white-space: nowrap;">
                ${iconSvg('play', { size: 12 })} Proyectar
              </button>
              <button type="button" class="btn-edit-local-song" data-deck-id="${deck.id}" style="background: rgba(56, 189, 248, 0.16); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.4); padding: 5px 10px; border-radius: 4px; font-size: 0.73rem; font-weight: 700; cursor: pointer; white-space: nowrap;">
                ${iconSvg('pencil', { size: 12 })} Editar
              </button>
            </div>
          </div>
        `).join('');
      }

      if (isLoadingWeb) {
        html += `<div style="padding: 14px; text-align: center; color: var(--text-muted); font-size: 0.78rem;">⏳ Buscando más resultados en la web para "<strong>${q}</strong>"...</div>`;
      } else if (webResults.length > 0) {
        html += `<div style="font-size: 0.72rem; font-weight: 800; color: var(--accent-cyan); text-transform: uppercase; letter-spacing: 0.04em; padding: 6px 2px 2px 2px; display: flex; align-items: center; gap: 5px;">${iconSvg('globe', { size: 13, color: 'var(--accent-cyan)' })} Resultados Online (${webResults.length})</div>`;
        html += webResults.map((song, idx) => `
          <div class="song-search-item" style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px;">
            <div style="display: flex; flex-direction: column; gap: 2px; overflow: hidden; flex: 1;">
              <span style="font-size: 0.85rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 5px;">${iconSvg('music', { size: 13, color: 'var(--accent-pink)' })} ${song.title}</span>
              <div style="display: flex; align-items: center; gap: 8px; font-size: 0.72rem; color: var(--text-muted);">
                <span style="display: inline-flex; align-items: center; gap: 4px;">${iconSvg('user', { size: 12 })} <strong>Autor:</strong> ${song.artist}</span>
                <span>•</span>
                <span style="color: var(--accent-cyan); display: inline-flex; align-items: center; gap: 4px;">${iconSvg('globe', { size: 12 })} <strong>Página:</strong> ${song.source}</span>
              </div>
            </div>
            <button type="button" class="btn-select-song-result" data-song-idx="${idx}" style="background: linear-gradient(135deg, var(--accent-magenta), #db2777); color: white; border: none; padding: 5px 10px; border-radius: 4px; font-size: 0.73rem; font-weight: 700; cursor: pointer; white-space: nowrap;">
              ${iconSvg('download', { size: 12 })} Cargar Letra
            </button>
          </div>
        `).join('');
      } else if (localMatches.length === 0) {
        html = `<div style="padding: 20px; text-align: center; color: var(--text-muted); font-size: 0.8rem; display: flex; align-items: center; justify-content: center; gap: 6px;">${iconSvg('x-circle', { size: 15, color: '#ef4444' })} No se encontraron coincidencias locales ni online para "${this.escapeHtml(q)}".</div>`;
      } else {
        html += `<div style="padding: 12px; text-align: center; color: var(--text-dim); font-size: 0.76rem; display: flex; align-items: center; justify-content: center; gap: 6px;">${iconSvg('info', { size: 14, color: 'var(--text-dim)' })} No se encontraron coincidencias online para "${this.escapeHtml(q)}".</div>`;
      }

      songResultsList.innerHTML = html;

      songResultsList.querySelectorAll('.btn-project-local-song').forEach(btn => {
        btn.addEventListener('click', (ev) => {
          ev.preventDefault();
          const deckId = btn.getAttribute('data-deck-id');
          if (deckId) {
            store.setActiveDeck(deckId);
            closeModalShow();
          }
        });
      });

      songResultsList.querySelectorAll('.btn-edit-local-song').forEach(btn => {
        btn.addEventListener('click', (ev) => {
          ev.preventDefault();
          const deckId = btn.getAttribute('data-deck-id');
          if (deckId) {
            this.openEditDeckModal(deckId);
          }
        });
      });

      songResultsList.querySelectorAll('.btn-select-song-result').forEach(btn => {
        btn.addEventListener('click', (ev) => {
          ev.preventDefault();
          const idx = parseInt(btn.getAttribute('data-song-idx'));
          const selectedSong = currentSearchResults[idx];
          if (selectedSong) {
            this.editingDeckId = null;
            this.originalEditLines = selectedSong.lyrics.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
            if (this.inputShowTitle) this.inputShowTitle.value = selectedSong.title;
            if (this.inputShowText) this.inputShowText.value = selectedSong.lyrics;
            if (this.activeFilter && this.activeFilter !== 'all' && this.inputShowCategory) {
              this.inputShowCategory.value = this.activeFilter;
            }
            switchModalMode('manual');
            this.renderSongEditDiff();
          }
        });
      });
    };

    const handleSongSearch = async (e) => {
      if (e) e.preventDefault();
      const q = inputSongQuery?.value.trim();
      if (!q) {
        if (songResultsList) {
          songResultsList.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-muted); font-size: 0.8rem; display: flex; align-items: center; justify-content: center; gap: 6px;">${iconSvg('alert-triangle', { size: 14, color: 'var(--accent-gold)' })} Por favor ingresa el título, letra o autor de la canción.</div>`;
        }
        return;
      }

      const localMatches = (store.decks || []).filter(deck => this.deckMatchesQuery(deck, q));

      if (btnSongSearch) {
        btnSongSearch.disabled = true;
        btnSongSearch.textContent = "⌛ Buscando...";
      }
      renderCombinedSongResults(localMatches, [], q, true);

      try {
        currentSearchResults = await searchSongsOnline(q);
        renderCombinedSongResults(localMatches, currentSearchResults, q, false);
      } catch (err) {
        renderCombinedSongResults(localMatches, [], q, false);
      } finally {
        if (btnSongSearch) {
          btnSongSearch.disabled = false;
          btnSongSearch.innerHTML = `${iconSvg('search', { size: 13 })} Buscar`;
        }
      }
    };

    btnSongSearch?.addEventListener('click', handleSongSearch);
    inputSongQuery?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleSongSearch(e);
    });
    inputSongQuery?.addEventListener('input', () => {
      const q = inputSongQuery.value.trim();
      if (!q) return;
      const localMatches = (store.decks || []).filter(deck => this.deckMatchesQuery(deck, q));
      if (localMatches.length > 0) {
        renderCombinedSongResults(localMatches, currentSearchResults, q, false);
      }
    });

    const openModalShow = (opts = {}) => {
      const options = (opts && typeof opts === 'object' && !(opts instanceof Event)) ? opts : {};
      const initialTitle = typeof options.initialTitle === 'string' ? options.initialTitle.trim() : '';
      const returnToBulkItemId = options.returnToBulkItemId || null;

      this.closeAllModals();
      this.editingDeckId = null;
      this.originalEditLines = [];
      this.bulkReturnItemId = returnToBulkItemId;

      const headerTitleEl = document.getElementById('modal-show-header-title');
      if (headerTitleEl) {
        headerTitleEl.innerHTML = returnToBulkItemId
          ? `${iconSvg('music', { size: 16, color: 'var(--accent-pink)' })} Nueva Canción desde 0 (Carga Masiva)`
          : `${iconSvg('music', { size: 16, color: 'var(--accent-pink)' })} Agregar Nueva Canción o Presentación`;
      }
      if (this.btnSaveShow) {
        this.btnSaveShow.innerHTML = returnToBulkItemId
          ? `${iconSvg('save', { size: 13 })} Guardar en Librería`
          : `${iconSvg('save', { size: 13 })} Guardar y Proyectar`;
      }
      if (this.inputShowTitle) this.inputShowTitle.value = initialTitle;
      if (this.inputShowText) this.inputShowText.value = "";
      const songSearchInput = document.getElementById('input-song-search-query');
      if (songSearchInput && initialTitle) {
        songSearchInput.value = initialTitle;
      }
      this.renderSongEditDiff();

      if (this.modalCreateShow) {
        this.modalCreateShow.classList.add('open');
        switchModalMode('manual');

        // Poblar plantillas de estilo dinámicamente
        if (this.inputShowTemplate) {
          const templates = store.templates || [];
          this.inputShowTemplate.innerHTML = templates.map(t =>
            `<option value="${t.id}" ${t.id === store.activeTemplateId ? 'selected' : ''}>${t.name}${t.maxLines > 0 ? ` (Máx. ${t.maxLines} renglones)` : ''}</option>`
          ).join('');

          const updateDefaultMaxLines = () => {
            const selectedTplId = this.inputShowTemplate.value;
            const tpl = templates.find(t => t.id === selectedTplId);
            if (tpl && tpl.maxLines > 0 && this.inputShowMaxLines) {
              this.inputShowMaxLines.value = String(tpl.maxLines);
            }
          };
          this.inputShowTemplate.onchange = updateDefaultMaxLines;
        }

        // Auto-seleccionar la categoría activa actual
        if (this.activeFilter && this.activeFilter !== 'all' && this.inputShowCategory) {
          const filterCategory = this.activeFilter;
          const optionsList = Array.from(this.inputShowCategory.options);
          let matchedOption = optionsList.find(opt =>
            opt.value.toLowerCase() === filterCategory.toLowerCase()
          );

          if (matchedOption) {
            this.inputShowCategory.value = matchedOption.value;
          } else {
            const newOpt = document.createElement('option');
            newOpt.value = filterCategory;
            newOpt.textContent = filterCategory;
            this.inputShowCategory.appendChild(newOpt);
            this.inputShowCategory.value = filterCategory;
          }
        }

        this.ensureModalInteractive(this.modalCreateShow, initialTitle ? this.inputShowText : this.inputShowTitle);
      }
    };
    this.openCreateShowModal = openModalShow;

    const closeModalShow = () => {
      const shouldReturnToBulk = Boolean(this.bulkReturnItemId);
      this.bulkReturnItemId = null;
      if (this.modalCreateShow) {
        this.modalCreateShow.classList.remove('open');
        this.editingDeckId = null;
        this.originalEditLines = [];
        if (this.inputShowTitle) this.inputShowTitle.value = "";
        if (this.inputShowText) this.inputShowText.value = "";
        this.renderSongEditDiff();
      }
      if (shouldReturnToBulk && typeof this.reopenBulkImportModal === 'function') {
        this.reopenBulkImportModal();
      }
    };
    this.closeCreateShowModal = closeModalShow;

    document.getElementById('btn-open-create-modal')?.addEventListener('click', () => openModalShow());
    document.getElementById('btn-add-deck-manual')?.addEventListener('click', () => openModalShow());
    document.getElementById('btn-add-deck-header')?.addEventListener('click', () => openModalShow());
    document.getElementById('btn-close-modal')?.addEventListener('click', closeModalShow);
    document.getElementById('btn-cancel-show')?.addEventListener('click', closeModalShow);

    this.btnSaveShow?.addEventListener('click', () => {
      const title = this.inputShowTitle.value.trim();
      const category = this.inputShowCategory.value;
      const text = this.inputShowText.value.trim();
      const templateId = this.inputShowTemplate?.value || store.activeTemplateId;
      const splitMode = this.inputShowSplitMode?.value || 'paragraph';
      const maxLines = parseInt(this.inputShowMaxLines?.value || 0);

      if (!title || !text) {
        this.showToast("Por favor ingresa un título y el texto del show/canción.", "warn");
        this.ensureModalInteractive(this.modalCreateShow, !title ? this.inputShowTitle : this.inputShowText);
        return;
      }

      if (this.editingDeckId) {
        store.updateDeckContent(this.editingDeckId, title, category, text, {
          templateId,
          splitMode,
          maxLines
        });
        this.showToast(`Canción "${title}" actualizada correctamente.`, "success");
        closeModalShow();
        return;
      }

      if (this.bulkReturnItemId) {
        const targetBulkItemId = this.bulkReturnItemId;
        const createdDeck = store.createNewShow(title, category, text, {
          templateId,
          splitMode,
          maxLines,
          addToProject: false,
          activate: false
        });
        if (typeof this.resolveBulkItemWithCreatedDeck === 'function') {
          this.resolveBulkItemWithCreatedDeck(targetBulkItemId, createdDeck);
        }
        this.showToast(`"${title}" guardada en librería y marcada como lista.`, "success");
        closeModalShow();
        return;
      }

      store.createNewShow(title, category, text, {
        templateId,
        splitMode,
        maxLines
      });
      this.showToast(`Canción "${title}" guardada y proyectada.`, "success");
      closeModalShow();
    });

    // Handlers para el Modal de Re-división de Filminas (Reflow Deck)
    const openModalReflow = () => {
      this.closeAllModals();
      const modalReflow = document.getElementById('modal-reflow-deck');
      if (modalReflow) {
        modalReflow.classList.add('open');
        this.ensureModalInteractive(modalReflow, document.getElementById('input-reflow-lines'));
      }
    };

    const closeModalReflow = () => {
      const modalReflow = document.getElementById('modal-reflow-deck');
      if (modalReflow) modalReflow.classList.remove('open');
    };

    document.getElementById('btn-reflow-deck')?.addEventListener('click', openModalReflow);
    document.getElementById('btn-close-reflow-modal')?.addEventListener('click', closeModalReflow);
    document.getElementById('btn-cancel-reflow')?.addEventListener('click', closeModalReflow);
    document.getElementById('btn-confirm-reflow')?.addEventListener('click', () => {
      const inputReflow = document.getElementById('input-reflow-lines');
      const lines = parseInt(inputReflow?.value || 2);
      if (store.activeDeckId) {
        store.reflowDeckSlides(store.activeDeckId, lines);
      }
      closeModalReflow();
    });

    // 7b. Importador de Presentaciones (PPTX / PPT / PPSX / ODP / PDF)
    this.initPresentationImportEvents();

    // 7c. Carga Masiva de Canciones (Filtro Inteligente de Títulos)
    this.initBulkImportEvents();

    // Control de Tamaño / Zoom de Slide-Cards en el Banner del Grid
    const inputCardSize = document.getElementById('input-slide-card-size');
    const valCardSize = document.getElementById('val-slide-card-size');

    const applySlideCardSize = (sizeVal) => {
      const size = parseInt(sizeVal);
      if (isNaN(size)) return;
      if (valCardSize) valCardSize.textContent = `${size}px`;

      const gridContainer = document.querySelector('.slide-grid-container');
      const gridWrapper = document.querySelector('.slide-cards-grid');
      if (gridContainer) gridContainer.style.setProperty('--slide-card-min-width', `${size}px`);
      if (gridWrapper) gridWrapper.style.setProperty('--slide-card-min-width', `${size}px`);

      try {
        localStorage.setItem('propresenter_slide_card_size', String(size));
      } catch (e) { }
    };

    if (inputCardSize) {
      inputCardSize.addEventListener('input', (e) => applySlideCardSize(e.target.value));
      inputCardSize.addEventListener('change', (e) => applySlideCardSize(e.target.value));

      const savedCardSize = (typeof localStorage !== 'undefined' && localStorage.getItem('propresenter_slide_card_size')) || '220';
      inputCardSize.value = savedCardSize;
      applySlideCardSize(savedCardSize);
    }

    // 8. Upload Media Modal Handlers (Cargar Video asignando carpeta virtual)
    const openModalMedia = () => {
      this.closeAllModals();
      this.pendingBatchFiles = [];
      if (this.inputMediaName) this.inputMediaName.value = "";
      if (this.inputMediaUrl) this.inputMediaUrl.value = "";
      if (this.inputNewFolderName) this.inputNewFolderName.value = "";
      if (this.selectedMediaFilename) this.selectedMediaFilename.textContent = "Ningún archivo seleccionado";

      if (this.selectMediaFolder) {
        const folders = store.state.mediaFolders || ["General"];
        this.selectMediaFolder.innerHTML = folders.map(f => `<option value="${f}">${f}</option>`).join('');
        if (this.selectedMediaFolder && this.selectedMediaFolder !== 'all') {
          this.selectMediaFolder.value = this.selectedMediaFolder;
        }
      }

      if (this.modalUploadMedia) {
        this.modalUploadMedia.classList.add('open');
        this.ensureModalInteractive(this.modalUploadMedia, this.inputMediaName);
      }
    };

    const closeModalMedia = () => {
      this.pendingBatchFiles = [];
      if (this.modalUploadMedia) {
        this.modalUploadMedia.classList.remove('open');
      }
    };

    document.getElementById('btn-open-media-modal')?.addEventListener('click', openModalMedia);
    document.getElementById('btn-close-media-modal')?.addEventListener('click', closeModalMedia);
    document.getElementById('btn-cancel-media')?.addEventListener('click', closeModalMedia);

    // File Browser button inside Upload Modal (Soporte Nativo Electron + Multi-archivo)
    document.getElementById('btn-select-media-file')?.addEventListener('click', async () => {
      if (window.electronAPI && window.electronAPI.selectMediaFiles) {
        const files = await window.electronAPI.selectMediaFiles();
        if (files && files.length > 0) {
          this.pendingBatchFiles = await Promise.all(files.map(async f => {
            const fileName = typeof f === 'string' ? f.split(/[\\/]/).pop() : (f.name || 'Medio');
            const fileUrl = typeof f === 'string' ? f : f.url;
            const filePath = f.filePath || (typeof f === 'string' ? f : '');
            const isImg = !!fileName.match(/\.(jpeg|jpg|png|gif|webp|svg|bmp)$/i);
            const mediaType = isImg ? 'image/png' : 'video/mp4';
            const id = "media-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4);

            let thumb = null;
            try {
              thumb = await MediaCache.generateThumbnail(fileUrl, mediaType);
              if (thumb) await MediaCache.saveThumbnailForItem({ id, filePath, url: fileUrl }, thumb);
            } catch (err) { }

            return {
              id,
              name: fileName,
              url: fileUrl,
              filePath,
              type: mediaType,
              thumbnail: thumb || ''
            };
          }));

          if (this.selectedMediaFilename) {
            this.selectedMediaFilename.textContent = `${this.pendingBatchFiles.length} archivo(s) seleccionado(s)`;
          }
          if (this.inputMediaName && this.pendingBatchFiles.length === 1) {
            this.inputMediaName.value = this.pendingBatchFiles[0].name;
          }
        }
      } else {
        this.videoFileInput?.click();
      }
    });

    this.videoFileInput?.addEventListener('change', async (e) => {
      const selectedFiles = Array.from(e.target.files || []);
      if (selectedFiles.length > 0) {
        this.pendingBatchFiles = await this.processMediaFiles(selectedFiles, this.selectMediaFolder?.value || "General");

        if (this.selectedMediaFilename) {
          const namesSnippet = selectedFiles.map(f => f.name).slice(0, 2).join(', ');
          const extraCount = selectedFiles.length > 2 ? ` (+${selectedFiles.length - 2} más)` : '';
          this.selectedMediaFilename.textContent = `${selectedFiles.length} archivo(s): ${namesSnippet}${extraCount}`;
        }

        if (this.inputMediaName) {
          this.inputMediaName.value = selectedFiles.length === 1 ? selectedFiles[0].name : `Lote de ${selectedFiles.length} medios`;
        }
      }
    });

    this.btnSaveMedia?.addEventListener('click', () => {
      const customName = this.inputMediaName.value.trim();
      let customUrl = this.inputMediaUrl.value.trim();
      const newFolder = this.inputNewFolderName.value.trim();
      let folder = newFolder || this.selectMediaFolder.value || "General";

      if (this.pendingBatchFiles && this.pendingBatchFiles.length > 0) {
        const batchToSave = this.pendingBatchFiles.map((item) => ({
          ...item,
          name: this.pendingBatchFiles.length === 1 && customName ? customName : item.name,
          folder: folder
        }));
        store.addMediaBatch(batchToSave);
        this.pendingBatchFiles = null;
        closeModalMedia();
        return;
      }

      if (customUrl) {
        const isImg = !!customUrl.match(/\.(jpeg|jpg|png|gif|webp|svg|bmp)($|\?)/i);
        const mediaType = isImg ? "image/png" : "video/mp4";
        const id = "media-" + Date.now();
        const newItem = store.addMediaItem(customName || "Medio sin nombre", customUrl, mediaType, folder);
        MediaCache.generateThumbnail(customUrl, mediaType).then(thumb => {
          if (thumb) {
            MediaCache.saveThumbnail(newItem.id, thumb);
            store.updateMediaItemThumbnail(newItem.id, thumb);
          }
        }).catch(() => { });
        closeModalMedia();
        return;
      }

      this.showToast("Por favor selecciona uno o más archivos de video/imagen o ingresa una URL.", "warn");
      this.ensureModalInteractive(this.modalUploadMedia, this.inputMediaUrl);
    });

    // Drag & Drop Directo sobre la biblioteca de Medios para carga por lotes (imágenes y videos)
    const mediaDropTargets = [
      document.getElementById('res-tab-media'),
      document.getElementById('media-grid'),
      document.querySelector('.resource-body'),
      document.querySelector('.bottom-resource-dock')
    ].filter(Boolean);

    mediaDropTargets.forEach(targetEl => {
      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        targetEl.addEventListener(eventName, (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
      });

      targetEl.addEventListener('drop', async (e) => {
        const rawFiles = Array.from(e.dataTransfer.files || []);
        const files = rawFiles.filter(f =>
          f.type.startsWith('video/') ||
          f.type.startsWith('image/') ||
          f.name.match(/\.(jpeg|jpg|png|gif|webp|svg|mp4|webm|mov|mkv|avi)$/i)
        );

        if (files.length > 0) {
          const targetFolder = this.selectedMediaFolder && this.selectedMediaFolder !== 'all' ? this.selectedMediaFolder : 'General';
          const batchItems = await this.processMediaFiles(files, targetFolder);

          store.addMediaBatch(batchItems);

          // Cambiar a la pestaña de Medios en el dock si no está activa
          const mediaTabBtn = document.querySelector('.res-tab[data-res="media"]');
          if (mediaTabBtn && !mediaTabBtn.classList.contains('active')) {
            mediaTabBtn.click();
          }

          // Si se soltó 1 solo archivo, proyectarlo automáticamente
          if (batchItems.length === 1) {
            store.setActiveVideo(batchItems[0].url, batchItems[0].name, batchItems[0].type);
          }
        }
      });
    });

    // Add Virtual Folder quick button (+) & Modal Handlers
    const openModalFolder = () => {
      this.closeAllModals();
      if (this.inputVirtualFolderName) this.inputVirtualFolderName.value = "";
      if (this.modalCreateFolder) {
        this.modalCreateFolder.classList.add('open');
        this.ensureModalInteractive(this.modalCreateFolder, this.inputVirtualFolderName);
      }
    };

    const closeModalFolder = () => {
      if (this.modalCreateFolder) {
        this.modalCreateFolder.classList.remove('open');
      }
    };

    const saveVirtualFolder = () => {
      const folderName = this.inputVirtualFolderName ? this.inputVirtualFolderName.value.trim() : "";
      if (folderName) {
        store.addMediaFolder(folderName);
        this.selectedMediaFolder = folderName;
        closeModalFolder();
        this.showToast(`Carpeta virtual "${folderName}" creada.`, "success");
      } else {
        this.showToast("Por favor ingresa un nombre para la carpeta virtual.", "warn");
        this.ensureModalInteractive(this.modalCreateFolder, this.inputVirtualFolderName);
      }
    };

    document.getElementById('btn-add-virtual-folder')?.addEventListener('click', openModalFolder);
    this.btnCloseCreateFolderModal?.addEventListener('click', closeModalFolder);
    this.btnCancelCreateFolder?.addEventListener('click', closeModalFolder);
    this.btnSaveVirtualFolderConfirm?.addEventListener('click', saveVirtualFolder);
    this.inputVirtualFolderName?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        saveVirtualFolder();
      }
    });

    // Physical Folder Linking Handlers (Real-Time Disk Sync)
    document.getElementById('btn-add-physical-folder')?.addEventListener('click', () => {
      this.handleAddPhysicalFolder();
    });
    document.getElementById('btn-link-physical-folder-modal')?.addEventListener('click', () => {
      closeModalFolder();
      this.handleAddPhysicalFolder();
    });
    const physFallbackInput = document.getElementById('input-physical-folder-fallback');
    physFallbackInput?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;
      const firstPath = files[0].webkitRelativePath || '';
      const folderName = firstPath.split('/')[0] || 'Carpeta Local';
      const folderKey = `local-dir://${folderName}`;
      const processed = await this.processMediaFiles(files, folderName);
      store.addPhysicalMediaFolder(folderKey, folderName, processed);
      this.selectedMediaFolder = `phys:${folderKey}`;
      physFallbackInput.value = '';
    });

    // 8.b. Slide Edit Modal Listeners
    const closeModalEditSlide = () => {
      if (this.modalEditSlide) this.modalEditSlide.classList.remove('open');
      this.pendingEditSlideTarget = null;
      this.originalSlideEditLines = [];
    };

    const saveEditSlide = () => {
      const text = this.inputEditSlideText?.value;
      const isTemp = document.querySelector('input[name="edit-slide-scope"]:checked')?.value === 'temp';
      if (this.pendingEditSlideTarget && text !== undefined) {
        const { deckId, groupIndex, slideIndex } = this.pendingEditSlideTarget;
        store.updateSlideText(deckId, groupIndex, slideIndex, text, isTemp);

        if (!isTemp && this.inputEditSlideSection) {
          const parts = this.inputEditSlideSection.value.split('|');
          const badge = parts[0];
          const name = parts[1];
          if (badge && name) {
            store.setGroupSection(deckId, groupIndex, name, badge);
          }
        }
      }
      closeModalEditSlide();
    };

    this.btnCloseEditSlideModal?.addEventListener('click', closeModalEditSlide);
    this.btnCancelEditSlide?.addEventListener('click', closeModalEditSlide);
    this.btnSaveEditSlideConfirm?.addEventListener('click', saveEditSlide);
    this.inputEditSlideText?.addEventListener('input', () => {
      this.renderSlideEditDiff();
    });

    // 8.c. Section Quick Chips in Create Show Modal
    document.querySelectorAll('.btn-chip-section').forEach(chip => {
      chip.addEventListener('click', () => {
        const secTag = chip.getAttribute('data-sec');
        if (!secTag || !this.inputShowText) return;

        const curVal = this.inputShowText.value;
        const start = this.inputShowText.selectionStart || curVal.length;
        const end = this.inputShowText.selectionEnd || curVal.length;

        const prefix = (start > 0 && curVal[start - 1] !== '\n') ? '\n\n' : '';
        const insertText = `${prefix}${secTag}\n`;
        this.inputShowText.value = curVal.substring(0, start) + insertText + curVal.substring(end);
        this.inputShowText.focus();
        const nextPos = start + insertText.length;
        this.inputShowText.setSelectionRange(nextPos, nextPos);
        this.renderSongEditDiff();
      });
    });

    // 8.d. Section Picker Modal Listeners
    document.querySelectorAll('.btn-picker-section').forEach(btn => {
      btn.addEventListener('click', () => {
        const badge = btn.getAttribute('data-badge');
        const name = btn.getAttribute('data-name');
        if (this.pendingSectionPickerTarget && badge && name) {
          const { deckId, groupIndex } = this.pendingSectionPickerTarget;
          store.setGroupSection(deckId, groupIndex, name, badge);
        }
        this.closeSectionPickerModal();
      });
    });

    this.btnApplyCustomSection?.addEventListener('click', () => {
      const customName = this.inputCustomSectionName?.value?.trim();
      if (this.pendingSectionPickerTarget && customName) {
        const { deckId, groupIndex, currentBadge } = this.pendingSectionPickerTarget;
        store.setGroupSection(deckId, groupIndex, customName, currentBadge || 'badge-custom');
      }
      this.closeSectionPickerModal();
    });

    this.inputCustomSectionName?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.btnApplyCustomSection?.click();
      }
    });

    this.btnSplitAtSlide?.addEventListener('click', () => {
      if (this.pendingSectionPickerTarget) {
        const { deckId, groupIndex, slideIndex } = this.pendingSectionPickerTarget;
        store.splitGroupAtSlide(deckId, groupIndex, slideIndex, 'Coro', 'badge-chorus');
      }
      this.closeSectionPickerModal();
    });

    this.btnCloseSectionPickerModal?.addEventListener('click', () => this.closeSectionPickerModal());
    this.btnCancelSectionPicker?.addEventListener('click', () => this.closeSectionPickerModal());

    // 9. Panel Tabs Switching
    document.querySelectorAll('.panel-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.panel-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

        tab.classList.add('active');
        const targetId = tab.getAttribute('data-tab');
        document.getElementById(targetId)?.classList.add('active');
      });
    });



    // 11. Stage Timer Quick Controls
    document.getElementById('btn-timer-10m')?.addEventListener('click', () => stageManager.startTimer(600));
    document.getElementById('btn-timer-5m')?.addEventListener('click', () => stageManager.startTimer(300));
    document.getElementById('btn-timer-toggle')?.addEventListener('click', () => {
      if (store.state.timerRunning) {
        stageManager.pauseTimer();
      } else {
        stageManager.resumeTimer();
      }
    });

    // 12. Template Editor Control Events
    this.bindTemplateEvents();

    // 13. Transition Controls (Cut vs Fade + Dynamic Duration 100ms-1000ms)
    document.querySelectorAll('.btn-trans-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.getAttribute('data-trans-type');
        const mode = btn.getAttribute('data-mode');
        if (type === 'simple') {
          store.setTextTransition(mode);
          store.setMediaTransition(mode);
          if (mode === 'fade') {
            store.setFadeDuration(300);
          }
        } else if (type === 'text') {
          store.setTextTransition(mode);
        } else if (type === 'media') {
          store.setMediaTransition(mode);
        }
      });
    });

    const fadeDurInput = document.getElementById('input-fade-duration');
    // Durante el arrastre: el badge se actualiza en cada evento y el store como máximo cada SLIDER_LIVE_MS
    const fadeLive = throttle((val) => store.setFadeDuration(val, { live: true }), SLIDER_LIVE_MS);
    fadeDurInput?.addEventListener('input', () => {
      const val = parseInt(fadeDurInput.value);
      const badge = document.getElementById('val-fade-duration');
      if (badge) badge.textContent = val + 'ms';
      fadeLive(val);
    });
    // Al soltar: confirmar el valor final (persistencia completa y respaldo en disco)
    fadeDurInput?.addEventListener('change', () => {
      fadeLive.cancel();
      store.setFadeDuration(parseInt(fadeDurInput.value));
    });

    // 14. Audio Controls (Toggle Mute and Volume Adjustment)
    document.getElementById('btn-toggle-operator-preview')?.addEventListener('click', () => {
      this.operatorPreviewEnabled = !this.operatorPreviewEnabled;
      try { localStorage.setItem('propresenter_operator_preview', this.operatorPreviewEnabled ? 'on' : 'off'); } catch (_) { }
      this.refreshOperatorPreviewMode();
    });
    this.updateOperatorPreviewToggleUI();
    document.getElementById('btn-toggle-video-sound')?.addEventListener('click', () => {
      store.toggleMediaAudio();
      this.updateOperatorAudioMute();
    });
    document.getElementById('btn-audio-mute-toggle')?.addEventListener('click', () => {
      store.toggleMediaAudio();
      this.updateOperatorAudioMute();
    });
    document.getElementById('btn-dock-audio-toggle')?.addEventListener('click', () => {
      store.toggleMediaAudio();
      this.updateOperatorAudioMute();
    });

    const videoVolInput = document.getElementById('input-video-volume');
    const volumeLive = throttle((vol) => store.setMediaAudioVolume(vol, { live: true }), SLIDER_LIVE_MS);
    videoVolInput?.addEventListener('input', () => {
      const val = parseInt(videoVolInput.value);
      const badge = document.getElementById('val-video-volume');
      if (badge) badge.textContent = val + '%';
      // El <video> local responde en cada evento; el store y las salidas, como máximo cada SLIDER_LIVE_MS
      this.updateOperatorAudioMute(val / 100);
      volumeLive(val / 100);
    });
    // Al soltar: confirmar el valor final (persistencia completa y respaldo en disco)
    videoVolInput?.addEventListener('change', () => {
      volumeLive.cancel();
      store.setMediaAudioVolume(parseInt(videoVolInput.value) / 100);
      this.updateOperatorAudioMute();
    });
  }

  // `volumeOverride` aplica el volumen local durante un arrastre, antes de que el store lo reciba
  updateOperatorAudioMute(volumeOverride) {
    const bgA = document.getElementById('operator-video-preview-a');
    const bgB = document.getElementById('operator-video-preview-b');
    const shouldMute = this.isAudienceOpen || !!store.state.isMediaAudioMuted;
    const vol = Number.isFinite(volumeOverride)
      ? Math.max(0, Math.min(1, volumeOverride))
      : (typeof store.state.mediaAudioVolume === 'number' ? store.state.mediaAudioVolume : 1.0);

    if (bgA) {
      bgA.muted = shouldMute;
      bgA.volume = vol;
    }
    if (bgB) {
      bgB.muted = shouldMute;
      bgB.volume = vol;
    }
  }

  initVideowallControls() {
    const selectAudEl = document.getElementById('select-audience-display');
    const selectStageMainEl = document.getElementById('select-stage-main-display');
    const selectEl = document.getElementById('select-videowall-display');
    const selectStageSecEl = document.getElementById('select-stage-secondary-display');
    const selectImageModeEl = document.getElementById('select-videowall-image-mode');
    const btnToggle = document.getElementById('btn-toggle-videowall');

    this.populateVideowallDisplays();

    if (selectImageModeEl) {
      selectImageModeEl.value = store.state.videowallImageMode || 'sticky';
      selectImageModeEl.addEventListener('change', () => {
        store.setVideowallImageMode(selectImageModeEl.value);
      });
    }

    const onAudienceMonitorChange = (val) => {
      this.selectedAudienceDisplayId = val;
      if (selectAudEl && selectAudEl.value !== val) selectAudEl.value = val;
      if (selectStageMainEl && selectStageMainEl.value !== val) selectStageMainEl.value = val;
      try {
        localStorage.setItem('propresenter_audience_display_id', String(val));
      } catch (_) { }

      if (this.isAudienceOpen && window.electronAPI?.openAudienceWindow) {
        window.electronAPI.openAudienceWindow(val);
        sync.sendUpdate(store.getProjectionPayload());
      }
      this.renderStageDualView(store.state);
    };

    const onVideowallMonitorChange = (val) => {
      this.selectedVideowallDisplayId = val;
      if (selectEl && selectEl.value !== val) selectEl.value = val;
      if (selectStageSecEl && selectStageSecEl.value !== val) selectStageSecEl.value = val;
      try {
        localStorage.setItem('propresenter_videowall_display_id', String(val));
      } catch (_) { }

      if (this.isVideowallOpen && window.electronAPI?.openVideowall) {
        window.electronAPI.openVideowall(val);
        sync.sendUpdate(store.getProjectionPayload());
      }
      this.renderStageDualView(store.state);
    };

    selectAudEl?.addEventListener('change', () => onAudienceMonitorChange(selectAudEl.value));
    selectStageMainEl?.addEventListener('change', () => onAudienceMonitorChange(selectStageMainEl.value));
    selectEl?.addEventListener('change', () => onVideowallMonitorChange(selectEl.value));
    selectStageSecEl?.addEventListener('change', () => onVideowallMonitorChange(selectStageSecEl.value));

    btnToggle?.addEventListener('click', () => {
      this.toggleVideowallWindow();
    });
  }

  getDisplayShortLabel(displayId, fallbackLabel = 'Monitor') {
    const found = (this.availableDisplaysList || []).find(d => String(d.id) === String(displayId));
    if (!found) return fallbackLabel;
    return `Monitor ${found.index}${found.isPrimary ? ' (Principal)' : ''}`;
  }

  async populateVideowallDisplays() {
    const selectAudEl = document.getElementById('select-audience-display');
    const selectStageMainEl = document.getElementById('select-stage-main-display');
    const selectEl = document.getElementById('select-videowall-display');
    const selectStageSecEl = document.getElementById('select-stage-secondary-display');

    const savedAudId = (typeof localStorage !== 'undefined' && localStorage.getItem('propresenter_audience_display_id')) || '';
    const savedVwId = (typeof localStorage !== 'undefined' && localStorage.getItem('propresenter_videowall_display_id')) || '';
    let displays = [];

    if (window.electronAPI && typeof window.electronAPI.getDisplays === 'function') {
      try {
        const list = await window.electronAPI.getDisplays();
        if (Array.isArray(list) && list.length > 0) {
          displays = list;
        }
      } catch (_) { }
    }

    if (displays.length === 0) {
      displays = [
        { id: '1', index: 1, bounds: { width: 1920, height: 1080 }, isPrimary: true },
        { id: '2', index: 2, bounds: { width: 1920, height: 1080 }, isPrimary: false },
        { id: '3', index: 3, bounds: { width: 1920, height: 1080 }, isPrimary: false }
      ];
    }

    this.availableDisplaysList = displays;

    const optionsHtml = displays.map(d => {
      const label = `Monitor ${d.index}${d.isPrimary ? ' (Principal)' : ''} (${d.bounds?.width || 1920}×${d.bounds?.height || 1080})`;
      return `<option value="${d.id}">${label}</option>`;
    }).join('');

    [selectAudEl, selectStageMainEl, selectEl, selectStageSecEl].forEach(sel => {
      if (sel) sel.innerHTML = optionsHtml;
    });

    // 1. Selección por defecto para Audiencia (Monitor 2 si existe)
    let chosenAudId = '';
    if (savedAudId && displays.some(d => String(d.id) === String(savedAudId))) {
      chosenAudId = String(savedAudId);
    } else {
      const defAud = displays.find(d => !d.isPrimary) || displays[1] || displays[0];
      chosenAudId = defAud ? String(defAud.id) : '';
      if (chosenAudId) {
        try { localStorage.setItem('propresenter_audience_display_id', chosenAudId); } catch (_) { }
      }
    }
    if (chosenAudId) {
      if (selectAudEl) selectAudEl.value = chosenAudId;
      if (selectStageMainEl) selectStageMainEl.value = chosenAudId;
      this.selectedAudienceDisplayId = chosenAudId;
    }

    // 2. Selección por defecto para Videowall (Monitor 3 si existe, sino Monitor 2)
    let chosenVwId = '';
    if (savedVwId && displays.some(d => String(d.id) === String(savedVwId))) {
      chosenVwId = String(savedVwId);
    } else {
      const defaultDisplay = displays[2] || displays.filter(d => !d.isPrimary)[1] || displays.find(d => !d.isPrimary) || displays[0];
      chosenVwId = defaultDisplay ? String(defaultDisplay.id) : '';
      if (chosenVwId) {
        try {
          localStorage.setItem('propresenter_videowall_display_id', chosenVwId);
        } catch (_) { }
      }
    }

    if (chosenVwId) {
      if (selectEl) selectEl.value = chosenVwId;
      if (selectStageSecEl) selectStageSecEl.value = chosenVwId;
      this.selectedVideowallDisplayId = chosenVwId;
    }

    this.renderStageDualView(store.state);
  }

  // La vista previa de video solo se suspende con la opción en OFF y la Audiencia abierta: sin audiencia el
  // operador es la única salida visible y su propio evento `ended` hace avanzar la cola.
  isOperatorPreviewSuspended() {
    return !this.operatorPreviewEnabled && !!this.isAudienceOpen;
  }

  updateOperatorPreviewToggleUI() {
    const btn = document.getElementById('btn-toggle-operator-preview');
    const text = document.getElementById('monitor-preview-text');
    const icon = document.getElementById('monitor-preview-icon');
    const pausedBadge = document.getElementById('operator-preview-paused-badge');
    const suspended = this.isOperatorPreviewSuspended();
    if (btn) {
      btn.classList.toggle('active', this.operatorPreviewEnabled);
      btn.classList.toggle('preview-off', !this.operatorPreviewEnabled);
      btn.setAttribute('aria-pressed', String(this.operatorPreviewEnabled));
    }
    if (text) text.textContent = this.operatorPreviewEnabled ? 'Preview ON' : (suspended ? 'Preview OFF' : 'Preview OFF (sin Audiencia)');
    if (icon) icon.innerHTML = iconSvg(this.operatorPreviewEnabled ? 'eye' : 'eye-off', { size: 13 });
    if (pausedBadge) pausedBadge.style.display = suspended ? 'inline-flex' : 'none';
  }

  // Aplica el modo actual a los <video> de la vista previa: pausados en suspensión (se ve el primer fotograma),
  // reanudados al volver. Ocultarlos con CSS no evita la decodificación; solo pausar la evita.
  refreshOperatorPreviewMode() {
    const suspended = this.isOperatorPreviewSuspended();
    this.updateOperatorPreviewToggleUI();
    if (suspended === this._previewSuspendedApplied) return;
    this._previewSuspendedApplied = suspended;
    const videos = ['operator-video-preview-a', 'operator-video-preview-b'].map(id => document.getElementById(id)).filter(Boolean);
    videos.forEach(v => { v.autoplay = !suspended; });
    if (suspended) {
      videos.forEach(v => v.pause());
    } else if (!store.state.isMediaPaused) {
      const active = this.getActiveOperatorVideo();
      if (active && active.src && active.style.display !== 'none') active.play().catch(() => { });
    }
    this.updateMediaTimelineUI();
  }

  updateAudienceStatusUI(isOpen) {
    this.isAudienceOpen = Boolean(isOpen);
    this.refreshOperatorPreviewMode();
    const btnAud = document.getElementById('btn-open-audience');
    const dotAud = document.getElementById('audience-status-dot');
    const lblAud = document.getElementById('lbl-toggle-audience');
    if (btnAud) {
      btnAud.classList.toggle('active', this.isAudienceOpen);
      btnAud.setAttribute('aria-pressed', String(this.isAudienceOpen));
    }
    if (dotAud) {
      dotAud.classList.toggle('active', this.isAudienceOpen);
    }
    if (lblAud) {
      lblAud.textContent = this.isAudienceOpen ? 'Audiencia ON' : 'Audiencia';
    }
  }

  async toggleAudienceWindow() {
    const selectAudEl = document.getElementById('select-audience-display');
    const displayId = selectAudEl ? selectAudEl.value : this.selectedAudienceDisplayId;
    if (displayId) {
      this.selectedAudienceDisplayId = displayId;
      try { localStorage.setItem('propresenter_audience_display_id', String(displayId)); } catch (_) { }
    }

    if (window.electronAPI && typeof window.electronAPI.openAudienceWindow === 'function') {
      await window.electronAPI.openAudienceWindow(displayId);
      this.updateAudienceStatusUI(true);
      sync.sendUpdate(store.getProjectionPayload());
    } else {
      window.open('audience.html', 'ProPresenterAudience', 'width=1280,height=720,menubar=no,toolbar=no');
      this.updateAudienceStatusUI(true);
    }
  }

  updateVideowallStatusUI(isOpen) {
    this.isVideowallOpen = Boolean(isOpen);
    const btnToggle = document.getElementById('btn-toggle-videowall');
    const lblToggle = document.getElementById('lbl-toggle-videowall');
    const dotEl = document.getElementById('videowall-status-dot');

    if (btnToggle) {
      btnToggle.classList.toggle('active', this.isVideowallOpen);
      btnToggle.setAttribute('aria-pressed', String(this.isVideowallOpen));
    }
    if (dotEl) {
      dotEl.classList.toggle('active', this.isVideowallOpen);
    }
    if (lblToggle) {
      lblToggle.textContent = this.isVideowallOpen ? 'Apagar Columnas' : 'Encender Columnas';
    }
  }

  async toggleVideowallWindow() {
    if (!this.features.videowall) return;
    const selectEl = document.getElementById('select-videowall-display');
    const displayId = selectEl ? selectEl.value : this.selectedVideowallDisplayId;
    if (displayId) {
      this.selectedVideowallDisplayId = displayId;
      try {
        localStorage.setItem('propresenter_videowall_display_id', String(displayId));
      } catch (_) { }
    }

    if (window.electronAPI && typeof window.electronAPI.openVideowall === 'function') {
      if (this.isVideowallOpen) {
        await window.electronAPI.closeVideowall?.();
        this.updateVideowallStatusUI(false);
      } else {
        await window.electronAPI.openVideowall(displayId);
        this.updateVideowallStatusUI(true);
        sync.sendUpdate(store.getProjectionPayload());
      }
    } else {
      if (this.videowallPopup && !this.videowallPopup.closed) {
        this.videowallPopup.close();
        this.videowallPopup = null;
        this.updateVideowallStatusUI(false);
      } else {
        this.videowallPopup = window.open('videowall.html', 'ProPresenterVideowall', 'width=1280,height=720,menubar=no,toolbar=no');
        this.updateVideowallStatusUI(true);
        setTimeout(() => {
          sync.sendUpdate(store.getProjectionPayload());
        }, 120);
      }
    }
  }


  async processMediaFiles(files, folder = 'General') {
    if (!files || files.length === 0) return [];
    const targetFolder = folder && folder !== 'all' ? folder : 'General';

    const processedItems = await Promise.all(files.map(async (f) => {
      const isImg = f.type ? f.type.startsWith('image/') : !!f.name.match(/\.(jpeg|jpg|png|gif|webp|svg)$/i);
      const mediaType = f.type || (isImg ? 'image/png' : 'video/mp4');

      let filePath = '';
      if (window.electronAPI && typeof window.electronAPI.getPathForFile === 'function') {
        try { filePath = window.electronAPI.getPathForFile(f); } catch (e) { }
      }
      if (!filePath && f.path) {
        filePath = f.path;
      }

      const id = "media-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4);
      let mediaUrl = filePath ? ('file:///' + filePath.replace(/\\/g, '/')) : URL.createObjectURL(f);

      // Si estamos en modo navegador web puro (sin filePath), persistir en IndexedDB
      if (!filePath && (f instanceof Blob || f instanceof File)) {
        await MediaCache.saveBlob(id, f, f.name, mediaType);
      }

      // Generar miniatura inmediatamente en segundo plano
      let thumb = null;
      try {
        thumb = await MediaCache.generateThumbnail(f, mediaType);
        if (thumb) {
          await MediaCache.saveThumbnail(id, thumb);
        }
      } catch (err) {
        console.warn('Error generando miniatura:', err);
      }

      return {
        id,
        name: f.name,
        url: mediaUrl,
        filePath,
        type: mediaType,
        folder: targetFolder,
        thumbnail: thumb || ''
      };
    }));

    return processedItems;
  }

  async handleLoadedVideoFiles(files) {
    const fileList = Array.from(files || []);
    if (fileList.length === 0) return;
    const targetFolder = this.selectedMediaFolder && this.selectedMediaFolder !== 'all' ? this.selectedMediaFolder : 'General';
    const batchItems = await this.processMediaFiles(fileList, targetFolder);
    store.addMediaBatch(batchItems);
  }

  showContextMenu(e, target) {
    e.preventDefault();
    e.stopPropagation();
    this.contextTarget = target;

    const titleEl = document.getElementById('ctx-header-title');
    const primaryEl = document.getElementById('ctx-action-primary');
    const primaryLabel = document.getElementById('ctx-action-primary-label');
    const secondaryEl = document.getElementById('ctx-action-secondary');
    const secondaryLabel = document.getElementById('ctx-action-secondary-label');
    const duplicateEl = document.getElementById('ctx-action-duplicate');
    const duplicateLabel = document.getElementById('ctx-action-duplicate-label');
    const deleteLabel = document.getElementById('ctx-item-label');

    if (titleEl) titleEl.textContent = target.name || 'Componente';
    if (deleteLabel) deleteLabel.textContent = `Eliminar ${target.name || ''}`;

    // Reset default visibility
    if (primaryEl) primaryEl.style.display = 'flex';
    if (secondaryEl) secondaryEl.style.display = 'flex';
    if (duplicateEl) duplicateEl.style.display = 'flex';
    if (duplicateLabel) duplicateLabel.textContent = 'Duplicar Elemento';

    if (target.type === 'project-item') {
      if (primaryLabel) primaryLabel.textContent = 'Proyectar / Activar';
      if (secondaryLabel) secondaryLabel.textContent = 'Editar Contenido';
      if (duplicateLabel) duplicateLabel.textContent = 'Quitar del Proyecto';
      if (duplicateEl) duplicateEl.style.display = 'flex';
      if (deleteLabel) deleteLabel.textContent = `Eliminar de Biblioteca (${target.name || ''})`;
    } else if (target.type === 'deck') {
      const isInProject = store.projectDeckIds.includes(target.id);
      if (primaryLabel) primaryLabel.textContent = 'Proyectar / Activar';
      if (secondaryLabel) secondaryLabel.textContent = 'Editar Contenido';
      if (duplicateLabel) duplicateLabel.textContent = isInProject ? 'Quitar del Proyecto' : 'Agregar al Proyecto';
      if (duplicateEl) duplicateEl.style.display = 'flex';
      if (deleteLabel) deleteLabel.textContent = `Eliminar de Biblioteca (${target.name || ''})`;
    } else if (target.type === 'media') {
      if (primaryLabel) primaryLabel.textContent = 'Transmitir en Vivo';
      if (secondaryLabel) secondaryLabel.textContent = 'Cambiar Carpeta';
      if (duplicateEl) duplicateEl.style.display = 'none';
    } else if (target.type === 'bible') {
      if (primaryLabel) primaryLabel.textContent = 'Activar Biblia';
      if (secondaryEl) secondaryEl.style.display = 'none';
      if (duplicateEl) duplicateEl.style.display = 'none';
    } else if (target.type === 'slide') {
      if (primaryLabel) primaryLabel.textContent = 'Proyectar Filmina';
      if (secondaryLabel) secondaryLabel.textContent = 'Editar Diapositiva';
      if (duplicateLabel) duplicateLabel.textContent = 'Duplicar Diapositiva';
      if (duplicateEl) duplicateEl.style.display = 'flex';
      if (deleteLabel) deleteLabel.textContent = `Eliminar ${target.name || 'Diapositiva'}`;
    } else if (target.type === 'event') {
      if (primaryLabel) primaryLabel.textContent = 'Proyectar Anuncio';
      if (secondaryEl) secondaryEl.style.display = 'none';
      if (duplicateEl) duplicateEl.style.display = 'none';
    } else if (target.type === 'template') {
      if (primaryLabel) primaryLabel.textContent = 'Aplicar Plantilla';
      if (secondaryEl) secondaryEl.style.display = 'none';
      if (duplicateEl) duplicateEl.style.display = 'none';
    } else if (target.type === 'combination') {
      if (primaryLabel) primaryLabel.textContent = 'Proyectar Combinación';
      if (secondaryLabel) secondaryLabel.textContent = 'Renombrar / Etiqueta';
      if (duplicateLabel) duplicateLabel.textContent = 'Duplicar Combinación';
      if (duplicateEl) duplicateEl.style.display = 'flex';
      if (deleteLabel) deleteLabel.textContent = `Eliminar "${target.name || 'Combinación'}"`;
    }

    const addToSessionEl = document.getElementById('ctx-action-add-to-session');
    if (addToSessionEl) {
      const canAddToSession = ['deck', 'project-item', 'media', 'template'].includes(target.type);
      addToSessionEl.style.display = canAddToSession ? 'flex' : 'none';
    }

    const sectionEl = document.getElementById('ctx-action-section');
    if (sectionEl) sectionEl.style.display = target.type === 'slide' ? 'flex' : 'none';

    const queueMediaEl = document.getElementById('ctx-action-queue-media');
    if (queueMediaEl) queueMediaEl.style.display = (target.type === 'media' && this.features.videoQueue) ? 'flex' : 'none';

    const clearDeckMediaEl = document.getElementById('ctx-action-clear-deck-media');
    if (clearDeckMediaEl) {
      let hasAssignedMedia = false;
      if (target.type === 'deck' || target.type === 'project-item') {
        const targetDeck = store.decks.find(d => d.id === target.id);
        hasAssignedMedia = Boolean(targetDeck && targetDeck.assignedMedia);
      } else if (target.type === 'slide') {
        const targetDeck = store.decks.find(d => d.id === target.deckId) || store.activeDeck;
        const targetSlide = targetDeck?.groups?.[target.groupIndex]?.slides?.[target.slideIndex];
        hasAssignedMedia = Boolean(targetSlide && (targetSlide.assignedMedia || targetSlide.assignedColumnsMedia));
      }
      clearDeckMediaEl.style.display = hasAssignedMedia ? 'flex' : 'none';
    }

    const menu = document.getElementById('custom-context-menu');
    if (!menu) return;

    menu.style.display = 'block';

    const winWidth = window.innerWidth;
    const winHeight = window.innerHeight;
    const menuWidth = menu.offsetWidth || 190;
    const menuHeight = menu.offsetHeight || 150;

    let posX = e.clientX;
    let posY = e.clientY;

    if (posX + menuWidth > winWidth) posX = winWidth - menuWidth - 10;
    if (posY + menuHeight > winHeight) posY = winHeight - menuHeight - 10;

    menu.style.left = posX + 'px';
    menu.style.top = posY + 'px';
  }

  bindContextMenuEvents() {
    document.addEventListener('click', () => this.hideContextMenu());
    document.addEventListener('scroll', () => this.hideContextMenu(), true);

    document.getElementById('ctx-action-primary')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.contextTarget;
      this.hideContextMenu();
      if (!target) return;

      if (target.type === 'deck' || target.type === 'project-item') {
        store.setActiveDeck(target.id);
      } else if (target.type === 'media') {
        store.setActiveVideo(target.url, target.name);
      } else if (target.type === 'bible') {
        this.selectedBibleVersion = target.id;
        this.renderScriptureSubSidebar();
        this.renderScripture3ColView();
      } else if (target.type === 'slide') {
        store.setLiveSlide(target.groupIndex, target.slideIndex);
      } else if (target.type === 'event' && target.eventObj) {
        calendarManager.projectEventAnnouncement(target.eventObj);
      } else if (target.type === 'template') {
        if (target.isScripture) {
          store.setActiveScriptureTemplate(target.id);
        } else {
          store.setActiveTemplate(target.id);
        }
      } else if (target.type === 'combination') {
        this.handleProjectCombination(target.id);
      }
    });

    document.getElementById('ctx-action-secondary')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.contextTarget;
      this.hideContextMenu();
      if (!target) return;

      if (target.type === 'deck' || target.type === 'project-item') {
        this.openEditDeckModal(target.id);
      } else if (target.type === 'media') {
        document.getElementById('btn-open-media-modal')?.click();
      } else if (target.type === 'slide') {
        this.openEditSlideModal(target);
      } else if (target.type === 'combination') {
        const comb = combinationsStore.getById(target.id);
        if (comb) this.openSaveCombinationModal(comb);
      }
    });

    document.getElementById('ctx-action-duplicate')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.contextTarget;
      this.hideContextMenu();
      if (!target) return;
      if (target.type === 'project-item') {
        store.removeFromProject(target.id);
      } else if (target.type === 'deck') {
        if (store.projectDeckIds.includes(target.id)) {
          store.removeFromProject(target.id);
        } else {
          store.addToProject(target.id);
        }
      } else if (target.type === 'slide') {
        store.duplicateSlide(target.deckId, target.groupIndex, target.slideIndex);
      } else if (target.type === 'combination') {
        this.handleDuplicateCombination(target.id);
      }
    });

    document.getElementById('ctx-item-delete')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.contextTarget) {
        this.executeDeleteTarget(this.contextTarget);
      }
    });

    document.getElementById('ctx-action-add-to-session')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.contextTarget;
      this.hideContextMenu();
      if (target) {
        this.addGlobalItemToActiveSession(target);
      }
    });

    document.getElementById('ctx-action-section')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.contextTarget;
      this.hideContextMenu();
      if (!target || target.type !== 'slide') return;
      const activeDeck = store.decks.find(d => d.id === target.deckId) || store.activeDeck;
      const groupObj = activeDeck?.groups[target.groupIndex];
      this.openSectionPickerModal({
        deckId: target.deckId,
        groupIndex: target.groupIndex,
        slideIndex: target.slideIndex,
        currentName: groupObj?.name || 'Sección',
        currentBadge: groupObj?.badge || 'badge-verse',
        canSplit: (groupObj?.slides?.length || 0) > 1 && target.slideIndex > 0
      });
    });

    document.getElementById('ctx-action-queue-media')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.contextTarget;
      this.hideContextMenu();
      if (!target || target.type !== 'media') return;
      store.enqueueMedia(target.id || target);
    });

    document.getElementById('ctx-action-clear-deck-media')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.contextTarget;
      this.hideContextMenu();
      if (!target) return;
      if (target.type === 'deck' || target.type === 'project-item') {
        if (store.clearDeckAssignedMedia(target.id)) {
          this.showToast(`Medio asignado quitado de "${target.name || 'Show'}"`, 'info');
        }
      } else if (target.type === 'slide') {
        if (store.clearSlideAssignedMedia(target.deckId, target.groupIndex, target.slideIndex)) {
          this.showToast(`Medio asignado quitado de "${target.name || 'Filmina'}"`, 'info');
        }
      }
    });
  }

  isMediaDragEvent(e) {
    if (this._draggingMediaItem) return true;
    const types = e?.dataTransfer?.types;
    if (!types) return false;
    return Array.from(types).includes('application/x-capyworship-media');
  }

  getDraggedMediaPayload(e) {
    if (this._draggingMediaItem && this._draggingMediaItem.url) {
      return this._draggingMediaItem;
    }
    try {
      const raw = e?.dataTransfer?.getData('application/x-capyworship-media');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.url) return parsed;
      }
    } catch (_) { }
    return null;
  }

  bindMediaCardDragSource(card, getPayload) {
    if (!card || card.dataset.mediaDragBound === '1') return;
    card.dataset.mediaDragBound = '1';
    card.setAttribute('draggable', 'true');

    card.addEventListener('dragstart', (e) => {
      const payload = typeof getPayload === 'function' ? getPayload() : getPayload;
      if (!payload || !payload.url) {
        e.preventDefault();
        return;
      }
      this._draggingMediaItem = payload;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'copy';
        try {
          e.dataTransfer.setData('application/x-capyworship-media', JSON.stringify(payload));
          e.dataTransfer.setData('text/plain', payload.name || '');
        } catch (_) { }
      }
      card.classList.add('is-dragging');
      document.body.classList.add('dragging-media-active');
    });

    card.addEventListener('dragend', () => {
      this._draggingMediaItem = null;
      card.classList.remove('is-dragging');
      document.body.classList.remove('dragging-media-active');
      document.querySelectorAll('.media-drop-target-hover, .media-drop-left, .media-drop-right').forEach(el => {
        el.classList.remove('media-drop-target-hover', 'media-drop-left', 'media-drop-right');
      });
    });
  }

  bindShowMediaDropTarget(el, deckIdOrGetter) {
    if (!el || el.dataset.mediaDropBound === '1') return;
    el.dataset.mediaDropBound = '1';

    el.addEventListener('dragover', (e) => {
      if (!this.isMediaDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      el.classList.add('media-drop-target-hover');
    });

    el.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && el.contains(e.relatedTarget)) return;
      el.classList.remove('media-drop-target-hover');
    });

    el.addEventListener('drop', (e) => {
      if (!this.isMediaDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('media-drop-target-hover');
      document.body.classList.remove('dragging-media-active');

      const deckId = typeof deckIdOrGetter === 'function' ? deckIdOrGetter() : deckIdOrGetter;
      const payload = this.getDraggedMediaPayload(e);
      this._draggingMediaItem = null;
      if (!deckId || !payload || !payload.url) return;

      const assigned = store.assignMediaToDeck(deckId, payload);
      if (assigned) {
        const deck = store.decks.find(d => d.id === deckId);
        this.showToast(`Fondo "${assigned.name}" asignado a "${deck?.title || 'Show'}"`, 'success');
      }
    });
  }

  bindActiveDeckMediaDropTarget() {
    if (!this.activeDeckBannerEl) return;
    this.bindShowMediaDropTarget(this.activeDeckBannerEl, () => store.activeDeckId);
  }

  bindSlideMediaDropTarget(el, deckId, groupIndex, slideIndex, cardIdx) {
    if (!el || el.dataset.slideMediaDropBound === '1') return;
    el.dataset.slideMediaDropBound = '1';

    const getDropSide = (e) => {
      const rect = el.getBoundingClientRect();
      return (e.clientX - rect.left) < (rect.width / 2) ? 'left' : 'right';
    };

    el.addEventListener('dragover', (e) => {
      if (!this.isMediaDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      const side = getDropSide(e);
      el.classList.add('media-drop-target-hover');
      el.classList.toggle('media-drop-left', side === 'left');
      el.classList.toggle('media-drop-right', side === 'right');
    });

    el.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && el.contains(e.relatedTarget)) return;
      el.classList.remove('media-drop-target-hover', 'media-drop-left', 'media-drop-right');
    });

    el.addEventListener('drop', (e) => {
      if (!this.isMediaDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const side = getDropSide(e);
      el.classList.remove('media-drop-target-hover', 'media-drop-left', 'media-drop-right');
      document.body.classList.remove('dragging-media-active');

      const payload = this.getDraggedMediaPayload(e);
      this._draggingMediaItem = null;
      if (!deckId || !payload || !payload.url) return;

      const slot = side === 'right' ? 'columns' : 'main';
      const assigned = store.assignMediaToSlide(deckId, groupIndex, slideIndex, payload, slot);
      if (assigned) {
        const slotLabel = slot === 'columns' ? 'Columnas' : 'Principal';
        this.showToast(`Fondo ${slotLabel} "${assigned.name}" asignado a Filmina #${cardIdx}`, 'success');
      }
    });
  }

  /**
   * Fin (o error de carga) del medio activo: avanza la cola. `endedUrl` viene de la audiencia; la vista previa
   * del operador no la informa. Las reglas de duplicados están en media-ended.js (shouldAdvanceOnMediaEnded).
   */
  handleActiveVideoEnded(endedUrl = '') {
    if (!this.features.videoQueue && !this.features.dualMix) return;
    const now = Date.now();
    const url = typeof endedUrl === 'string' ? endedUrl : '';
    const stageActive = this.features.dualMix && Boolean(store.state.stageMedia && store.state.stageMedia.active);
    const activeUrl = stageActive
      ? (store.state.stageMedia.mainVideo?.src || '')
      : (store.state.activeVideoUrl || '');
    const advance = shouldAdvanceOnMediaEnded({
      endedUrl: url,
      activeUrl,
      now,
      lastAdvanceTime: this.lastQueueAdvanceTime,
      lastAdvanceUrl: this.lastQueueAdvanceUrl,
      dedupMs: QUEUE_ADVANCE_DEDUP_MS
    });
    if (!advance) return;
    if (stageActive) {
      this.lastQueueAdvanceTime = now;
      this.lastQueueAdvanceUrl = url || activeUrl;
      store.advanceStageMainQueue();
      return;
    }
    if (this.features.videoQueue && Array.isArray(store.state.mediaQueue) && store.state.mediaQueue.length > 0) {
      this.lastQueueAdvanceTime = now;
      this.lastQueueAdvanceUrl = url || activeUrl;
      store.advanceMediaQueue();
    }
  }

  initMonitorVuMeter() {
    if (this._vuMeterInterval) {
      clearInterval(this._vuMeterInterval);
    }
    this._vuLastVideoSrc = '';
    this._vuLastDecodedBytes = 0;
    this._vuZeroDeltaTicks = 0;
    this._vuSmoothedLevel = 0;
    this._vuAudioCtx = null;
    this._vuVideoNodes = new WeakMap();
    this._vuMeterInterval = setInterval(() => {
      this.updateMonitorVuMeter(store.state);
    }, 80);
    this.updateMonitorVuMeter(store.state);
  }

  ensureOperatorVideoAudioGraph(video) {
    if (!video || typeof window === 'undefined') return null;
    const existing = this._vuVideoNodes?.get(video);
    if (existing) {
      if (this._vuAudioCtx && this._vuAudioCtx.state === 'suspended') {
        this._vuAudioCtx.resume().catch(() => {});
      }
      return existing;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!this._vuAudioCtx) {
        this._vuAudioCtx = new AudioCtx();
      }
      if (this._vuAudioCtx.state === 'suspended') {
        this._vuAudioCtx.resume().catch(() => {});
      }
      const source = this._vuAudioCtx.createMediaElementSource(video);
      const analyser = this._vuAudioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.55;
      const outputGain = this._vuAudioCtx.createGain();
      outputGain.gain.value = 0;
      source.connect(analyser);
      source.connect(outputGain);
      outputGain.connect(this._vuAudioCtx.destination);
      const record = {
        source,
        analyser,
        outputGain,
        dataArray: new Float32Array(analyser.fftSize)
      };
      this._vuVideoNodes.set(video, record);
      return record;
    } catch (err) {
      console.warn('[VUMeter] No se pudo conectar AnalyserNode:', err?.message || err);
      return null;
    }
  }

  syncOperatorVideoOutputAudio(video, shouldMute, volume) {
    if (!video) return;
    const clampedVol = Math.max(0, Math.min(1, typeof volume === 'number' ? volume : 1.0));
    const node = this.ensureOperatorVideoAudioGraph(video);
    if (node) {
      // El elemento <video> entrega señal real pre-fader al AnalyserNode;
      // outputGain controla si el operador escucha o no audio por parlantes.
      video.muted = false;
      video.volume = 1.0;
      node.outputGain.gain.value = shouldMute ? 0 : clampedVol;
    } else {
      video.muted = !!shouldMute;
      video.volume = clampedVol;
    }
  }

  updateMonitorVuMeter(state = store.state) {
    const vuMeter = document.getElementById('monitor-vu-meter');
    const vuFill = document.getElementById('monitor-vu-fill');
    if (!vuMeter || !vuFill) return;

    const isMuted = !!state.isMediaAudioMuted;
    const volume = typeof state.mediaAudioVolume === 'number' ? state.mediaAudioVolume : 1.0;
    const isAudioOff = isMuted || volume <= 0;
    vuMeter.classList.toggle('is-muted', isAudioOff);

    const stageActive = Boolean(state.stageMedia && state.stageMedia.active);
    const stageMainVideo = stageActive ? state.stageMedia.mainVideo : null;
    const effectiveVideoUrl = stageActive ? (stageMainVideo?.src || '') : state.activeVideoUrl;
    const isCleared = stageActive
      ? !effectiveVideoUrl
      : (!!state.isMediaCleared || !state.activeVideoUrl);
    const isImage = !isCleared && (
      stageActive
        ? Boolean(stageMainVideo?.isImage || (stageMainVideo?.type && stageMainVideo.type.startsWith('image/')) || (effectiveVideoUrl && (effectiveVideoUrl.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp|avif|jfif)($|\?)/i) || effectiveVideoUrl.startsWith('data:image/'))))
        : ((state.activeVideoType && state.activeVideoType.startsWith('image/')) ||
          (state.activeVideoIsImage && !state.activeVideoType?.startsWith('video/')) ||
          !!(state.activeVideoUrl && (state.activeVideoUrl.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp|avif|jfif)($|\?)/i) || state.activeVideoUrl.startsWith('data:image/'))))
    );

    if (isCleared || isImage) {
      this._vuSmoothedLevel = 0;
      vuFill.style.height = '0%';
      vuMeter.title = isAudioOff ? 'Audio en OFF' : 'Sin video en reproducción';
      return;
    }

    const video = this.getActiveOperatorVideo();
    if (!video || !video.src || video.paused || video.ended || video.readyState < 2) {
      this._vuSmoothedLevel = 0;
      vuFill.style.height = '0%';
      vuMeter.title = isAudioOff ? 'Audio en OFF' : 'Video pausado o sin señal';
      return;
    }

    if (this._vuLastVideoSrc !== video.src) {
      this._vuLastVideoSrc = video.src;
      this._vuLastDecodedBytes = typeof video.webkitAudioDecodedByteCount === 'number' ? video.webkitAudioDecodedByteCount : 0;
      this._vuZeroDeltaTicks = 0;
      this._vuSmoothedLevel = 0;
    }

    // 1. Medición real de amplitud PCM vía Web Audio AnalyserNode
    const audioNode = this._vuVideoNodes?.get(video) || this.ensureOperatorVideoAudioGraph(video);
    if (audioNode && this._vuAudioCtx && this._vuAudioCtx.state === 'running') {
      audioNode.analyser.getFloatTimeDomainData(audioNode.dataArray);
      const targetLevel = computeVuLevelFromSamples(audioNode.dataArray, { isAudioOff, volume });
      if (targetLevel <= 0) {
        this._vuSmoothedLevel = this._vuSmoothedLevel > 1.5 ? this._vuSmoothedLevel * 0.4 : 0;
        const pct = Math.round(this._vuSmoothedLevel);
        vuFill.style.height = `${pct}%`;
        vuMeter.title = 'Video sin sonido';
        return;
      }
      this._vuSmoothedLevel = this._vuSmoothedLevel * 0.35 + targetLevel * 0.65;
      vuFill.style.height = `${Math.round(this._vuSmoothedLevel)}%`;
      vuMeter.title = isAudioOff
        ? 'Video con sonido (Salida en OFF)'
        : `Audio activo (${Math.round(volume * 100)}%)`;
      return;
    }

    // 2. Fallback sin Web Audio: solo mostrar actividad si realmente se están decodificando bytes de audio
    let delta = 0;
    if (typeof video.webkitAudioDecodedByteCount === 'number') {
      const currentBytes = video.webkitAudioDecodedByteCount;
      delta = Math.max(0, currentBytes - (this._vuLastDecodedBytes || 0));
      this._vuLastDecodedBytes = currentBytes;
    }

    if (delta <= 0) {
      this._vuZeroDeltaTicks = (this._vuZeroDeltaTicks || 0) + 1;
      if (this._vuZeroDeltaTicks >= 2) {
        this._vuSmoothedLevel = 0;
        vuFill.style.height = '0%';
        vuMeter.title = 'Video sin sonido';
      }
      return;
    }

    this._vuZeroDeltaTicks = 0;
    const normActivity = Math.min(1, 0.25 + (Math.log10(delta + 10) / 5.4));
    const targetLevel = isAudioOff
      ? Math.min(82, Math.max(10, Math.round(normActivity * 70)))
      : Math.min(98, Math.max(8, Math.round(normActivity * volume * 90)));
    this._vuSmoothedLevel = this._vuSmoothedLevel * 0.35 + targetLevel * 0.65;
    vuFill.style.height = `${Math.round(this._vuSmoothedLevel)}%`;
    vuMeter.title = isAudioOff
      ? 'Video con sonido (Salida en OFF)'
      : `Audio activo (${Math.round(volume * 100)}%)`;
  }

  getActiveOperatorVideo() {
    const bgA = document.getElementById('operator-video-preview-a');
    const bgB = document.getElementById('operator-video-preview-b');
    const candidate = this.operatorActiveMediaLayer === 'A' ? bgA : bgB;
    if (candidate && candidate.style.display !== 'none' && candidate.src) {
      return candidate;
    }
    if (bgA && bgA.style.opacity === '1' && bgA.style.display !== 'none') return bgA;
    if (bgB && bgB.style.opacity === '1' && bgB.style.display !== 'none') return bgB;
    return candidate || bgA;
  }

  formatMediaTime(seconds) {
    if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return '00:00';
    const totalSec = Math.floor(seconds);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  updateMediaTimelineUI(state = store.state) {
    const panel = document.getElementById('media-timeline-panel');
    if (!panel) return;

    const iconEl = document.getElementById('lbl-timeline-media-icon');
    const nameEl = document.getElementById('lbl-timeline-media-name');
    const modeBadgeEl = document.getElementById('lbl-timeline-mode-badge');
    const remEl = document.getElementById('lbl-timeline-remaining');
    const curEl = document.getElementById('lbl-timeline-current');
    const durEl = document.getElementById('lbl-timeline-duration');
    const sliderEl = document.getElementById('input-media-timeline');
    const btnPlayPause = document.getElementById('btn-timeline-play-pause');
    const iconPlayPause = document.getElementById('icon-timeline-play-pause');
    const btnRestart = document.getElementById('btn-timeline-restart');

    const stageActive = Boolean(state.stageMedia && state.stageMedia.active);
    const stageMainVideo = stageActive ? state.stageMedia.mainVideo : null;
    const effectiveVideoUrl = stageActive ? (stageMainVideo?.src || '') : state.activeVideoUrl;

    const isCleared = stageActive
      ? !effectiveVideoUrl
      : (!!state.isMediaCleared || !state.activeVideoUrl);
    const isImage = !isCleared && (
      stageActive
        ? Boolean(stageMainVideo?.isImage || (stageMainVideo?.type && stageMainVideo.type.startsWith('image/')) || (effectiveVideoUrl && (effectiveVideoUrl.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp|avif|jfif)($|\?)/i) || effectiveVideoUrl.startsWith('data:image/'))))
        : ((state.activeVideoType && state.activeVideoType.startsWith('image/')) ||
          (state.activeVideoIsImage && !state.activeVideoType?.startsWith('video/')) ||
          !!(state.activeVideoUrl && (state.activeVideoUrl.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp|avif|jfif)($|\?)/i) || state.activeVideoUrl.startsWith('data:image/'))))
    );

    panel.classList.toggle('is-cleared', isCleared);
    panel.classList.toggle('is-static-image', isImage);

    const activeLibItem = state.mediaLibrary?.find(m => m.url === state.activeVideoUrl);
    const activeTitle = stageActive
      ? (stageMainVideo?.name || 'Stage: Cola Finalizada')
      : (state.activeVideoName || activeLibItem?.name || state.activeVideoTitle || 'Fondo Multimedia');

    if (isCleared) {
      if (iconEl) iconEl.textContent = '⬛';
      if (nameEl) nameEl.textContent = 'Sin medio activo (Fondo Limpio)';
      if (modeBadgeEl) {
        modeBadgeEl.textContent = 'LIMPIO';
        modeBadgeEl.className = 'media-timeline-mode-badge';
      }
      if (curEl) curEl.textContent = '00:00';
      if (durEl) durEl.textContent = '00:00';
      if (remEl) remEl.textContent = '-00:00';
      if (sliderEl) {
        sliderEl.value = '0';
        sliderEl.disabled = true;
        sliderEl.style.setProperty('--timeline-progress', '0%');
      }
      if (btnPlayPause) btnPlayPause.disabled = true;
      if (btnRestart) btnRestart.disabled = true;
      if (iconPlayPause) iconPlayPause.innerHTML = iconSvg('play', { size: 13 });
      return;
    }

    if (isImage) {
      if (iconEl) iconEl.innerHTML = iconSvg('image', { size: 14 });
      if (nameEl) nameEl.textContent = activeTitle;
      if (modeBadgeEl) {
        modeBadgeEl.innerHTML = `${iconSvg('image', { size: 11, className: 'lucide-icon' })} IMAGEN FIJA`;
        modeBadgeEl.className = 'media-timeline-mode-badge';
      }
      if (curEl) curEl.textContent = '--:--';
      if (durEl) durEl.textContent = '--:--';
      if (remEl) remEl.textContent = 'FIJO';
      if (sliderEl) {
        sliderEl.value = '1000';
        sliderEl.disabled = true;
        sliderEl.style.setProperty('--timeline-progress', '100%');
      }
      if (btnPlayPause) btnPlayPause.disabled = true;
      if (btnRestart) btnRestart.disabled = true;
      if (iconPlayPause) iconPlayPause.innerHTML = iconSvg('pause', { size: 13 });
      return;
    }

    // Active Video
    const activeVid = this.getActiveOperatorVideo();
    const queueLen = stageActive
      ? (Array.isArray(state.stageMainQueue) ? state.stageMainQueue.length : 0)
      : (Array.isArray(state.mediaQueue) ? state.mediaQueue.length : 0);
    const previewSuspended = this.isOperatorPreviewSuspended();
    const isPaused = previewSuspended ? !!state.isMediaPaused : (activeVid ? activeVid.paused : !!state.isMediaPaused);
    const isLooping = stageActive ? Boolean(state.stageMainLoop) : (queueLen === 0);

    if (iconEl) iconEl.innerHTML = iconSvg('film', { size: 14 });
    if (nameEl) nameEl.textContent = activeTitle;

    if (modeBadgeEl) {
      if (isPaused) {
        modeBadgeEl.innerHTML = `${iconSvg('pause', { size: 11, className: 'lucide-icon' })} EN PAUSA`;
        modeBadgeEl.className = 'media-timeline-mode-badge paused-mode';
      } else if (queueLen > 0) {
        const loopSuffix = (stageActive && isLooping) ? ' • LOOP' : '';
        modeBadgeEl.innerHTML = `${iconSvg('skip-forward', { size: 11, className: 'lucide-icon' })} COLA (${queueLen})${loopSuffix}`;
        modeBadgeEl.className = 'media-timeline-mode-badge queue-mode';
      } else if (isLooping) {
        modeBadgeEl.innerHTML = `${iconSvg('repeat', { size: 11, className: 'lucide-icon' })} LOOP`;
        modeBadgeEl.className = 'media-timeline-mode-badge';
      } else {
        modeBadgeEl.innerHTML = `${iconSvg('play', { size: 11, className: 'lucide-icon' })} 1 VEZ`;
        modeBadgeEl.className = 'media-timeline-mode-badge';
      }
    }

    if (btnPlayPause) btnPlayPause.disabled = false;
    if (btnRestart) btnRestart.disabled = false;
    if (iconPlayPause) iconPlayPause.innerHTML = isPaused ? iconSvg('play', { size: 13 }) : iconSvg('pause', { size: 13 });

    if (previewSuspended) {
      // La hora real de reproducción la lleva la audiencia: no hay reloj local que mostrar
      if (curEl) curEl.textContent = '--:--';
      if (durEl) durEl.textContent = '--:--';
      if (remEl) remEl.textContent = 'PREVIEW OFF';
      if (sliderEl) {
        sliderEl.disabled = true;
        sliderEl.value = '0';
        sliderEl.style.setProperty('--timeline-progress', '0%');
      }
      return;
    }

    const duration = (activeVid && isFinite(activeVid.duration) && activeVid.duration > 0) ? activeVid.duration : 0;
    const currentTime = (activeVid && isFinite(activeVid.currentTime) && activeVid.currentTime >= 0) ? activeVid.currentTime : 0;
    const remaining = Math.max(0, duration - currentTime);

    if (durEl) durEl.textContent = this.formatMediaTime(duration);
    if (!this.isScrubbingTimeline) {
      if (curEl) curEl.textContent = this.formatMediaTime(currentTime);
      if (remEl) remEl.textContent = `-${this.formatMediaTime(remaining)}`;
      if (sliderEl) {
        sliderEl.disabled = duration <= 0;
        const permille = duration > 0 ? Math.min(1000, Math.round((currentTime / duration) * 1000)) : 0;
        sliderEl.value = String(permille);
        sliderEl.style.setProperty('--timeline-progress', `${(permille / 10).toFixed(1)}%`);
      }
    }
  }

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  normalizeSearchText(str) {
    return normalizeSearchTextShared(str);
  }

  // El índice vive fuera del deck (WeakMap en deck-search.js) y se invalida con todo el texto del deck
  deckMatchesQuery(deck, query) {
    return deckMatchesQueryShared(deck, query);
  }

  initPresentationImportEvents() {
    this.selectedPresentationSource = null;
    this.isImportingPresentation = false;
    this.presentationImportCancelled = false;

    const modal = document.getElementById('modal-import-presentation');
    const dropzone = document.getElementById('presentation-dropzone');
    const fileInput = document.getElementById('input-presentation-file-fallback');
    const lblFile = document.getElementById('lbl-presentation-selected-file');
    const lblPath = document.getElementById('lbl-presentation-selected-path');
    const inputTitle = document.getElementById('input-presentation-title');
    const selectCat = document.getElementById('input-presentation-category');
    const selectMode = document.getElementById('input-presentation-mode');
    const chkHidden = document.getElementById('check-presentation-include-hidden');
    const progressBox = document.getElementById('presentation-import-progress-box');
    const lblProgressMsg = document.getElementById('lbl-presentation-progress-msg');
    const lblProgressPct = document.getElementById('lbl-presentation-progress-pct');
    const barProgressFill = document.getElementById('bar-presentation-progress-fill');
    const btnConfirm = document.getElementById('btn-confirm-import-presentation');
    const btnCancel = document.getElementById('btn-cancel-import-presentation');
    const btnClose = document.getElementById('btn-close-import-presentation');
    const badgePpt = document.getElementById('badge-engine-ppt');

    const updateProgressUI = ({ message = 'Convirtiendo...', current = 0, total = 0 } = {}) => {
      if (progressBox) progressBox.style.display = 'flex';
      if (lblProgressMsg) lblProgressMsg.textContent = message;
      const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 20;
      if (lblProgressPct) lblProgressPct.textContent = total > 0 ? `${pct}% (${current}/${total})` : '...';
      if (barProgressFill) barProgressFill.style.width = `${Math.max(8, pct)}%`;
    };

    const resetModalForm = () => {
      this.selectedPresentationSource = null;
      this.presentationImportCancelled = false;
      if (fileInput) fileInput.value = '';
      if (lblFile) lblFile.textContent = 'Haz clic para elegir tu archivo .PPTX / .PPT / .PDF o arrástralo aquí';
      if (lblPath) lblPath.textContent = 'Soporta diseños personalizados, tipografías incrustadas, gráficos e imágenes';
      if (inputTitle) inputTitle.value = '';
      if (progressBox) progressBox.style.display = 'none';
      if (btnConfirm) {
        btnConfirm.disabled = false;
        btnConfirm.innerHTML = `${iconSvg('presentation', { size: 13 })} Importar y Cargar`;
      }
    };

    const setSelectedSource = (source, displayName = '', displayPath = '') => {
      this.selectedPresentationSource = source;
      const cleanTitle = String(displayName || '').replace(/\.[^.]+$/, '');
      if (lblFile) lblFile.innerHTML = `${iconSvg('file-text', { size: 13 })} ${displayName || 'Archivo seleccionado'}`;
      if (lblPath) lblPath.textContent = displayPath || 'Listo para importar';
      if (inputTitle && !inputTitle.value.trim() && cleanTitle) {
        inputTitle.value = cleanTitle;
      }
    };

    const refreshEnginesBadge = async () => {
      if (!badgePpt) return;
      if (window.electronAPI?.getPresentationEngines) {
        try {
          const engines = await window.electronAPI.getPresentationEngines();
          if (engines?.powerpoint) {
            badgePpt.textContent = 'PowerPoint Nativo: Listo ✓';
            badgePpt.style.background = 'rgba(16, 185, 129, 0.18)';
            badgePpt.style.color = '#34d399';
          } else if (engines?.libreoffice) {
            badgePpt.textContent = 'LibreOffice: Listo ✓';
            badgePpt.style.background = 'rgba(56, 189, 248, 0.18)';
            badgePpt.style.color = '#38bdf8';
          } else {
            badgePpt.textContent = 'PPTX: requiere PowerPoint o LibreOffice (PDF activo)';
            badgePpt.style.background = 'rgba(245, 158, 11, 0.18)';
            badgePpt.style.color = '#fbbf24';
          }
        } catch {
          badgePpt.textContent = 'Modo Escritorio';
        }
      } else {
        badgePpt.textContent = 'Modo Web (Importación directa de PDF)';
      }
    };

    const openImportModal = (preselectedFile = null) => {
      if (this.isImportingPresentation) return;
      this.closeAllModals();
      resetModalForm();
      if (modal) {
        modal.classList.add('open');
        refreshEnginesBadge();
        if (preselectedFile) {
          if (typeof preselectedFile === 'string') {
            const name = preselectedFile.split(/[\\/]/).pop();
            setSelectedSource(preselectedFile, name, preselectedFile);
          } else if (preselectedFile instanceof File) {
            const nativePath = window.electronAPI?.getPathForFile?.(preselectedFile) || '';
            setSelectedSource(nativePath || preselectedFile, preselectedFile.name, nativePath || `${(preselectedFile.size / 1024 / 1024).toFixed(2)} MB`);
          }
        }
        this.ensureModalInteractive(modal, inputTitle);
      }
    };
    this.openImportPresentationModal = openImportModal;

    const closeImportModal = async () => {
      if (this.isImportingPresentation) {
        this.presentationImportCancelled = true;
        await window.electronAPI?.cancelPresentationImport?.();
        this.isImportingPresentation = false;
      }
      if (modal) modal.classList.remove('open');
      resetModalForm();
    };

    document.getElementById('btn-open-import-presentation')?.addEventListener('click', () => openImportModal());
    document.getElementById('btn-import-presentation-header')?.addEventListener('click', () => openImportModal());
    btnClose?.addEventListener('click', closeImportModal);
    btnCancel?.addEventListener('click', closeImportModal);

    dropzone?.addEventListener('click', async () => {
      if (this.isImportingPresentation) return;
      if (window.electronAPI?.selectPresentationFile) {
        const picked = await window.electronAPI.selectPresentationFile();
        if (picked?.filePath) {
          setSelectedSource(picked.filePath, picked.name, picked.filePath);
        }
      } else {
        fileInput?.click();
      }
    });

    fileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const nativePath = window.electronAPI?.getPathForFile?.(file) || '';
      setSelectedSource(nativePath || file, file.name, nativePath || `${(file.size / 1024 / 1024).toFixed(2)} MB`);
    });

    ['dragenter', 'dragover'].forEach(evtName => {
      dropzone?.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.style.borderColor = '#38bdf8';
        dropzone.style.background = 'rgba(56, 189, 248, 0.12)';
      });
    });
    ['dragleave', 'drop'].forEach(evtName => {
      dropzone?.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.style.borderColor = 'rgba(245, 158, 11, 0.55)';
        dropzone.style.background = 'rgba(245, 158, 11, 0.06)';
      });
    });
    dropzone?.addEventListener('drop', (e) => {
      if (this.isImportingPresentation) return;
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      if (!isPresentationFileName(file.name)) {
        this.showToast('Formato no válido. Arrastra un archivo .pptx, .ppt, .ppsx, .odp o .pdf.', 'warn');
        return;
      }
      const nativePath = window.electronAPI?.getPathForFile?.(file) || '';
      setSelectedSource(nativePath || file, file.name, nativePath || `${(file.size / 1024 / 1024).toFixed(2)} MB`);
    });

    // Permitir arrastrar y soltar un archivo .pptx / .pdf sobre cualquier parte de la ventana
    window.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    });
    window.addEventListener('drop', (e) => {
      if (modal?.classList.contains('open')) return;
      const file = e.dataTransfer?.files?.[0];
      if (file && isPresentationFileName(file.name)) {
        e.preventDefault();
        openImportModal(file);
      }
    });

    btnConfirm?.addEventListener('click', async () => {
      if (this.isImportingPresentation) return;
      if (!this.selectedPresentationSource) {
        this.showToast('Selecciona primero un archivo de presentación (.pptx, .ppt o .pdf).', 'warn');
        return;
      }

      this.isImportingPresentation = true;
      this.presentationImportCancelled = false;
      btnConfirm.disabled = true;
      btnConfirm.textContent = '⏳ Convirtiendo...';
      updateProgressUI({ message: 'Iniciando conversión de diapositivas...', current: 0, total: 0 });

      try {
        const imported = await importPresentationSource(this.selectedPresentationSource, {
          onProgress: (p) => updateProgressUI(p),
          isCancelled: () => this.presentationImportCancelled
        });

        const deck = store.createPresentationDeck(imported, {
          title: inputTitle?.value?.trim() || imported.title,
          category: selectCat?.value || 'Presentación',
          mode: selectMode?.value || 'slides',
          includeHidden: Boolean(chkHidden?.checked)
        });

        this.isImportingPresentation = false;
        if (modal) modal.classList.remove('open');
        resetModalForm();

        // No proyectar automáticamente al importar: queda cargado en el espacio de trabajo listo para que el operador haga clic
        const slideTotal = deck.groups.reduce((acc, g) => acc + g.slides.length, 0);
        this.showToast(`Presentación "${deck.title}" importada (${slideTotal} diapositivas listas para proyectar).`, 'success');
      } catch (err) {
        this.isImportingPresentation = false;
        if (progressBox) progressBox.style.display = 'none';
        if (btnConfirm) {
          btnConfirm.disabled = false;
          btnConfirm.innerHTML = `${iconSvg('presentation', { size: 13 })} Importar y Cargar`;
        }
        if (err?.code !== 'CANCELLED') {
          this.showToast(`${err?.message || 'No se pudo importar la presentación.'}`, 'warn');
        }
      }
    });
  }

  // =========================================================================
  // MÓDULO CARGA MASIVA DE CANCIONES (FILTRO INTELIGENTE DE TÍTULOS)
  // =========================================================================
  initBulkImportEvents() {
    const modal = document.getElementById('modal-bulk-import');
    const rawInput = document.getElementById('bulk-raw-input');
    const optStripEmojis = document.getElementById('bulk-opt-strip-emojis');
    const optStripKeys = document.getElementById('bulk-opt-strip-keys');
    const optStripPrefixes = document.getElementById('bulk-opt-strip-prefixes');
    const optStripSingers = document.getElementById('bulk-opt-strip-singers');
    const statusPillsEl = document.getElementById('bulk-status-pills');
    const songsListEl = document.getElementById('bulk-songs-list');
    const btnConfirmTop = document.getElementById('btn-bulk-confirm-top');
    const btnConfirmBottom = document.getElementById('btn-bulk-confirm-bottom');
    const lblConfirmTop = document.getElementById('lbl-bulk-confirm-top');
    const lblConfirmBottom = document.getElementById('lbl-bulk-confirm-bottom');
    const filterButtons = Array.from(document.querySelectorAll('.bulk-filter-btn'));

    // Sub-modal de búsqueda manual rápida
    const searchModal = document.getElementById('modal-bulk-search');
    const searchInput = document.getElementById('input-bulk-manual-search');
    const searchResultsEl = document.getElementById('bulk-manual-search-results');

    const getOptions = () => ({
      stripEmojis: optStripEmojis ? optStripEmojis.checked : true,
      stripKeys: optStripKeys ? optStripKeys.checked : true,
      stripPrefixes: optStripPrefixes ? optStripPrefixes.checked : true,
      stripSingers: optStripSingers ? optStripSingers.checked : true
    });

    const renderTransformCue = (item) => {
      const wasCleaned = normalizeBulkTitle(item.rawLine) !== normalizeBulkTitle(item.cleanTitle);
      if (!wasCleaned) {
        return `<div class="bulk-transform-cue"><span>Entrada: "${this.escapeHtml(item.rawLine)}"</span></div>`;
      }
      return `
        <div class="bulk-transform-cue">
          <span>Entrada: <span class="bulk-transform-raw">"${this.escapeHtml(item.rawLine)}"</span></span>
          <span class="bulk-transform-arrow">→</span>
          <span class="bulk-transform-clean">Título limpio: "${this.escapeHtml(item.cleanTitle)}"</span>
        </div>
      `;
    };

    const renderHeaderStats = () => {
      const total = this.bulkParsedItems.length;
      const greenCount = this.bulkParsedItems.filter(i => i.status === 'green').length;
      const yellowCount = this.bulkParsedItems.filter(i => i.status === 'yellow').length;
      const redCount = this.bulkParsedItems.filter(i => i.status === 'red').length;

      if (statusPillsEl) {
        statusPillsEl.innerHTML = `
          <span class="bulk-pill">
            <span class="bulk-pill-dot"></span>
            ${total} Detectada${total === 1 ? '' : 's'}
          </span>
          <span class="bulk-pill is-green">
            <span class="bulk-pill-dot"></span>
            ${greenCount} Lista${greenCount === 1 ? '' : 's'}
          </span>
          ${yellowCount > 0 ? `
            <span class="bulk-pill is-yellow">
              <span class="bulk-pill-dot"></span>
              ${yellowCount} Dudosa${yellowCount === 1 ? '' : 's'}
            </span>` : ''}
          ${redCount > 0 ? `
            <span class="bulk-pill is-red">
              <span class="bulk-pill-dot"></span>
              ${redCount} Faltante${redCount === 1 ? '' : 's'}
            </span>` : ''}
        `;
      }

      const ctaLabel = `Agregar ${greenCount} ${greenCount === 1 ? 'canción lista' : 'canciones listas'} al Show`;
      if (lblConfirmTop) lblConfirmTop.textContent = ctaLabel;
      if (lblConfirmBottom) lblConfirmBottom.textContent = ctaLabel;
      if (btnConfirmTop) btnConfirmTop.disabled = greenCount === 0;
      if (btnConfirmBottom) btnConfirmBottom.disabled = greenCount === 0;
    };

    const renderGreenCard = (item) => {
      const song = item.matchedSong;
      const category = song?.category || song?.type || 'Canción';
      return `
        <div class="bulk-song-card status-green">
          <div class="bulk-card-row">
            <div class="bulk-card-main">
              <div class="bulk-status-icon is-green">${iconSvg('check', { size: 16, strokeWidth: 2.5 })}</div>
              <div class="bulk-card-content">
                ${renderTransformCue(item)}
                <div class="bulk-song-title-row">
                  <h4 class="bulk-song-title">${this.escapeHtml(song?.title || item.cleanTitle)}</h4>
                  <span class="bulk-song-meta">• ${this.escapeHtml(category)}</span>
                  ${item.newlyCreated
                    ? `<span class="bulk-state-tag is-new">${iconSvg('sparkles', { size: 11 })} Cargada en librería</span>`
                    : `<span class="bulk-state-tag is-in-lib">● En librería</span>`}
                </div>
              </div>
            </div>
            <div class="bulk-card-actions">
              <button type="button" class="bulk-btn-secondary" data-bulk-action="open-search" data-item-id="${this.escapeHtml(item.id)}">
                ${iconSvg('refresh-cw', { size: 12 })}
                <span>Cambiar canción</span>
              </button>
            </div>
          </div>
        </div>
      `;
    };

    const renderYellowCard = (item) => `
      <div class="bulk-song-card status-yellow">
        <div class="bulk-card-main">
          <div class="bulk-status-icon is-yellow">${iconSvg('help-circle', { size: 16, strokeWidth: 2.2 })}</div>
          <div class="bulk-card-content">
            <div class="bulk-yellow-header">
              ${renderTransformCue(item)}
              <span class="bulk-yellow-hint">Coincidencia dudosa — Elegí una opción:</span>
            </div>
            <div class="bulk-candidates-grid">
              ${item.candidates.map(cand => `
                <div class="bulk-candidate-card" data-bulk-action="select-candidate" data-item-id="${this.escapeHtml(item.id)}" data-deck-id="${this.escapeHtml(cand.id)}">
                  <div class="bulk-candidate-info">
                    <span class="bulk-candidate-title" title="${this.escapeHtml(cand.title)}">${this.escapeHtml(cand.title)}</span>
                    <span class="bulk-candidate-cat">${this.escapeHtml(cand.category || 'Canción')}</span>
                    <span class="bulk-candidate-sim">${cand.similarity}% similitud</span>
                  </div>
                  <button type="button" class="bulk-candidate-select">Seleccionar</button>
                </div>
              `).join('')}
            </div>
            <div class="bulk-yellow-footer">
              <button type="button" class="bulk-text-link-btn" data-bulk-action="create-from-zero" data-item-id="${this.escapeHtml(item.id)}">
                ${iconSvg('plus-circle', { size: 14, color: 'var(--color-brand-amber)' })}
                <span>Ninguna coincide, cargar "${this.escapeHtml(item.cleanTitle)}" desde 0</span>
              </button>
              <button type="button" class="bulk-text-link-btn" data-bulk-action="open-search" data-item-id="${this.escapeHtml(item.id)}">
                ${iconSvg('search', { size: 12 })}
                <span>Buscar otra en librería</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const renderRedCard = (item) => `
      <div class="bulk-song-card status-red">
        <div class="bulk-card-row">
          <div class="bulk-card-main">
            <div class="bulk-status-icon is-red">${iconSvg('alert-circle', { size: 16, strokeWidth: 2.2 })}</div>
            <div class="bulk-card-content">
              ${renderTransformCue(item)}
              <div class="bulk-song-title-row">
                <h4 class="bulk-song-title">${this.escapeHtml(item.cleanTitle)}</h4>
                <span class="bulk-state-tag is-missing">No existe en librería</span>
              </div>
            </div>
          </div>
          <div class="bulk-card-actions">
            <button type="button" class="bulk-btn-create-zero" data-bulk-action="create-from-zero" data-item-id="${this.escapeHtml(item.id)}">
              ${iconSvg('plus', { size: 14 })}
              <span>Cargar canción desde 0</span>
            </button>
            <button type="button" class="bulk-text-link-btn" data-bulk-action="open-search" data-item-id="${this.escapeHtml(item.id)}">
              ${iconSvg('search', { size: 12 })}
              <span>Vincular con canción existente</span>
            </button>
          </div>
        </div>
      </div>
    `;

    const renderBulkUI = () => {
      renderHeaderStats();
      if (!songsListEl) return;

      const filtered = this.bulkParsedItems.filter(
        item => this.bulkFilter === 'all' || item.status === this.bulkFilter
      );

      if (filtered.length === 0) {
        const msg = this.bulkParsedItems.length === 0
          ? 'Pegá tu lista de canciones a la izquierda para detectar y vincular títulos automáticamente.'
          : 'No hay canciones en esta categoría.';
        songsListEl.innerHTML = `<div class="bulk-empty-state">${msg}</div>`;
        return;
      }

      songsListEl.innerHTML = filtered.map(item => {
        if (item.status === 'green') return renderGreenCard(item);
        if (item.status === 'yellow') return renderYellowCard(item);
        return renderRedCard(item);
      }).join('');
    };

    const runBulkParse = ({ preserveOverrides = true, showNotification = false } = {}) => {
      const rawText = rawInput ? rawInput.value : '';
      this.bulkParsedItems = parseBulkSongList(
        rawText,
        store.decks,
        getOptions(),
        preserveOverrides ? this.bulkParsedItems : []
      );
      renderBulkUI();
      if (showNotification) {
        this.showToast(`Texto filtrado: ${this.bulkParsedItems.length} títulos limpios extraídos.`, 'success');
      }
    };

    const renderManualSearchResults = () => {
      if (!searchResultsEl) return;
      const query = searchInput ? searchInput.value.trim() : '';
      const matches = store.decks.filter(d => !query || deckMatchesQueryShared(d, query));

      if (matches.length === 0) {
        searchResultsEl.innerHTML = `<div class="bulk-empty-state" style="padding: 20px;">No se encontraron canciones con ese término.</div>`;
        return;
      }

      searchResultsEl.innerHTML = matches.slice(0, 60).map(deck => `
        <div class="bulk-search-row" data-bulk-pick-deck="${this.escapeHtml(deck.id)}">
          <div style="min-width: 0;">
            <div class="bulk-search-row-title">${this.escapeHtml(deck.title)}</div>
            <div class="bulk-search-row-cat">${this.escapeHtml(deck.category || deck.type || 'Canción')}</div>
          </div>
          <span class="bulk-search-row-cta">Seleccionar</span>
        </div>
      `).join('');
    };

    const openManualSearchModal = (itemId) => {
      this.bulkSearchItemId = itemId;
      if (searchInput) searchInput.value = '';
      if (searchModal) {
        searchModal.classList.add('open');
        renderManualSearchResults();
        this.ensureModalInteractive(searchModal, searchInput);
      }
    };

    const closeManualSearchModal = () => {
      if (searchModal) searchModal.classList.remove('open');
      this.bulkSearchItemId = null;
    };

    const linkItemToDeck = (itemId, deckId) => {
      const item = this.bulkParsedItems.find(i => i.id === itemId);
      const deck = store.decks.find(d => d.id === deckId);
      if (!item || !deck) return;
      item.status = 'green';
      item.matchedSong = deck;
      item.newlyCreated = false;
      item.manualOverride = true;
      renderBulkUI();
      this.showToast(`Vinculada con "${deck.title}".`, 'success');
    };

    this.resolveBulkItemWithCreatedDeck = (itemId, createdDeck) => {
      if (!itemId || !createdDeck) return;
      const item = this.bulkParsedItems.find(i => i.id === itemId);
      if (item) {
        item.status = 'green';
        item.matchedSong = createdDeck;
        item.newlyCreated = true;
        item.manualOverride = true;
      }
    };

    const openBulkModal = (preserveState = false) => {
      this.closeAllModals();
      if (!preserveState && rawInput && !rawInput.value.trim()) {
        rawInput.value = DEFAULT_BULK_SAMPLE_TEXT;
      }
      if (modal) {
        modal.classList.add('open');
        if (preserveState && this.bulkParsedItems.length > 0) {
          renderBulkUI();
        } else {
          runBulkParse({ preserveOverrides: true, showNotification: false });
        }
        this.ensureModalInteractive(modal, rawInput);
      }
    };

    this.reopenBulkImportModal = () => openBulkModal(true);

    const closeBulkModal = () => {
      closeManualSearchModal();
      if (modal) modal.classList.remove('open');
    };

    const confirmBulkImport = () => {
      const readyItems = this.bulkParsedItems.filter(i => i.status === 'green' && i.matchedSong);
      if (readyItems.length === 0) return;

      const deckIds = readyItems.map(i => i.matchedSong.id);
      const addedCount = store.addManyToProject(deckIds);
      const alreadyCount = deckIds.length - addedCount;
      const unresolvedCount = this.bulkParsedItems.length - readyItems.length;

      closeBulkModal();

      if (addedCount > 0 && unresolvedCount > 0) {
        this.showToast(
          `Se agregaron ${addedCount} ${addedCount === 1 ? 'canción' : 'canciones'} al Proyecto (${unresolvedCount} pendientes omitidas).`,
          'info'
        );
      } else if (addedCount > 0) {
        this.showToast(
          `¡Listo! ${addedCount} ${addedCount === 1 ? 'canción agregada' : 'canciones agregadas'} al Proyecto.`,
          'success'
        );
      } else if (alreadyCount > 0) {
        this.showToast('Las canciones listas ya se encontraban en el Proyecto actual.', 'info');
      }
    };

    // Triggers para abrir la Carga Masiva
    document.getElementById('btn-open-bulk-import')?.addEventListener('click', () => openBulkModal(false));
    document.getElementById('btn-bulk-import-header')?.addEventListener('click', () => openBulkModal(false));

    // Cierre y confirmación
    document.getElementById('btn-close-bulk-import')?.addEventListener('click', closeBulkModal);
    document.getElementById('btn-cancel-bulk-import')?.addEventListener('click', closeBulkModal);
    btnConfirmTop?.addEventListener('click', confirmBulkImport);
    btnConfirmBottom?.addEventListener('click', confirmBulkImport);

    // Input de lista y opciones de filtrado
    rawInput?.addEventListener('input', () => runBulkParse({ preserveOverrides: true }));
    optStripEmojis?.addEventListener('change', () => runBulkParse({ preserveOverrides: true }));
    optStripKeys?.addEventListener('change', () => runBulkParse({ preserveOverrides: true }));
    optStripPrefixes?.addEventListener('change', () => runBulkParse({ preserveOverrides: true }));
    optStripSingers?.addEventListener('change', () => runBulkParse({ preserveOverrides: true }));

    document.getElementById('btn-bulk-process')?.addEventListener('click', () => {
      runBulkParse({ preserveOverrides: false, showNotification: true });
    });

    document.getElementById('btn-bulk-reset-sample')?.addEventListener('click', () => {
      if (rawInput) rawInput.value = DEFAULT_BULK_SAMPLE_TEXT;
      runBulkParse({ preserveOverrides: false, showNotification: true });
    });

    document.getElementById('btn-bulk-paste-clipboard')?.addEventListener('click', async () => {
      try {
        const clipText = await navigator.clipboard.readText();
        if (clipText && clipText.trim()) {
          if (rawInput) rawInput.value = clipText;
          runBulkParse({ preserveOverrides: false, showNotification: true });
        } else {
          this.showToast('El portapapeles está vacío.', 'warn');
        }
      } catch {
        this.showToast('Pegá la lista directamente con Ctrl+V en el cuadro de texto.', 'info');
        rawInput?.focus();
      }
    });

    // Filtros de estado (Todas / Listas / Dudosas / Faltantes)
    filterButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        this.bulkFilter = btn.getAttribute('data-bulk-filter') || 'all';
        filterButtons.forEach(b => b.classList.toggle('active', b === btn));
        renderBulkUI();
      });
    });

    // Delegación de acciones en tarjetas de canciones
    songsListEl?.addEventListener('click', (e) => {
      const target = e.target.closest('[data-bulk-action]');
      if (!target) return;
      const action = target.getAttribute('data-bulk-action');
      const itemId = target.getAttribute('data-item-id');
      if (!itemId) return;

      if (action === 'select-candidate') {
        const deckId = target.getAttribute('data-deck-id');
        if (deckId) linkItemToDeck(itemId, deckId);
      } else if (action === 'open-search') {
        openManualSearchModal(itemId);
      } else if (action === 'create-from-zero') {
        const item = this.bulkParsedItems.find(i => i.id === itemId);
        if (item && typeof this.openCreateShowModal === 'function') {
          this.openCreateShowModal({
            initialTitle: item.cleanTitle,
            returnToBulkItemId: item.id
          });
        }
      }
    });

    // Eventos del sub-modal de búsqueda manual
    document.getElementById('btn-close-bulk-search')?.addEventListener('click', closeManualSearchModal);
    document.getElementById('btn-cancel-bulk-search')?.addEventListener('click', closeManualSearchModal);
    searchInput?.addEventListener('input', renderManualSearchResults);
    searchResultsEl?.addEventListener('click', (e) => {
      const row = e.target.closest('[data-bulk-pick-deck]');
      if (!row || !this.bulkSearchItemId) return;
      const deckId = row.getAttribute('data-bulk-pick-deck');
      if (deckId) {
        linkItemToDeck(this.bulkSearchItemId, deckId);
        closeManualSearchModal();
      }
    });
  }

  openEditDeckModal(deckId) {
    const deck = store.decks.find(d => d.id === deckId);
    if (deck && deck.type === 'presentation') {
      store.setActiveDeck(deck.id);
      this.showToast('Las presentaciones visuales conservan su diseño original. Haz doble clic en cualquier diapositiva para editar sus notas o texto.', 'info');
      return;
    }
    this.openFullScreenSongEditor(deckId);
  }

  // =========================================================================
  // MÓDULO STAGE: REPRODUCTOR DUAL SINCRONIZADO (PANTALLA PRINCIPAL + VIDEOWALL)
  // =========================================================================
  openStageModeView() {
    if (!this.features.dualMix) return;
    this.closeAllModals();
    const appEl = document.getElementById('app');
    if (appEl) {
      if (appEl.classList.contains('edit-mode-active')) {
        this.saveCurrentEditorCanvasText();
        appEl.classList.remove('edit-mode-active');
      }
      appEl.classList.add('stage-mode-active');
    }

    document.querySelectorAll('.mode-tab').forEach(t => {
      t.classList.toggle('active', t.getAttribute('data-mode') === 'stage');
    });

    this.renderStageDualView(store.state);
  }

  closeStageModeView(activateShowTab = true) {
    const appEl = document.getElementById('app');
    if (appEl) {
      appEl.classList.remove('stage-mode-active');
    }
    if (activateShowTab) {
      document.querySelectorAll('.mode-tab').forEach(t => {
        t.classList.toggle('active', t.getAttribute('data-mode') === 'show');
      });
    }
  }

  initStageDualPlayerEvents() {
    this._probingStageDurations = new Set();
    this.stageMainSelectedFolder = "General";
    this.stageSecondarySelectedFolder = "General";
    this.stageMainSearchQuery = "";
    this.stageSecondarySearchQuery = "";

    const stageResizer = document.getElementById('stage-workspace-resizer');
    const mainWorkspaceEl = document.querySelector('.main-workspace');
    if (stageResizer && mainWorkspaceEl) {
      const savedPct = Number.parseFloat(localStorage.getItem('capyworship_stage_top_height') || '');
      if (Number.isFinite(savedPct) && savedPct >= 22 && savedPct <= 72) {
        mainWorkspaceEl.style.setProperty('--stage-top-height', `${savedPct}%`);
      }
      stageResizer.addEventListener('mousedown', (e) => {
        e.preventDefault();
        stageResizer.classList.add('resizing');
        const onMouseMove = (moveEvent) => {
          const rect = mainWorkspaceEl.getBoundingClientRect();
          if (!rect.height) return;
          const relY = moveEvent.clientY - rect.top;
          const pct = Math.max(22, Math.min(72, (relY / rect.height) * 100));
          mainWorkspaceEl.style.setProperty('--stage-top-height', `${pct.toFixed(1)}%`);
        };
        const onMouseUp = () => {
          stageResizer.classList.remove('resizing');
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
          const currentVal = mainWorkspaceEl.style.getPropertyValue('--stage-top-height');
          const parsed = Number.parseFloat(currentVal);
          if (Number.isFinite(parsed)) {
            localStorage.setItem('capyworship_stage_top_height', parsed.toFixed(1));
          }
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
      });
    }

    const btnAddMain = document.getElementById('btn-stage-add-main-video');
    const btnAddSec = document.getElementById('btn-stage-add-secondary-video');
    const inputMainFiles = document.getElementById('input-stage-main-files');
    const inputSecFiles = document.getElementById('input-stage-secondary-files');
    const inputMainSearch = document.getElementById('input-stage-main-search');
    const inputSecSearch = document.getElementById('input-stage-secondary-search');
    const btnClearMainSearch = document.getElementById('btn-clear-stage-main-search');
    const btnClearSecSearch = document.getElementById('btn-clear-stage-secondary-search');
    const btnMainAddPhysFolder = document.getElementById('btn-stage-main-add-phys-folder');
    const btnMainAddVirtFolder = document.getElementById('btn-stage-main-add-virt-folder');
    const btnSecAddPhysFolder = document.getElementById('btn-stage-sec-add-phys-folder');
    const btnSecAddVirtFolder = document.getElementById('btn-stage-sec-add-virt-folder');
    const btnSendScreens = document.getElementById('btn-stage-send-screens');
    const btnSendMain = document.getElementById('btn-stage-send-main');
    const btnSendSecondary = document.getElementById('btn-stage-send-secondary');
    const btnClearSelection = document.getElementById('btn-stage-clear-selection');
    const btnStopStage = document.getElementById('btn-stage-stop-playback');
    const btnSaveCombination = document.getElementById('btn-stage-save-combination');
    const btnMainLoop = document.getElementById('btn-stage-main-loop');
    const btnQueueNext = document.getElementById('btn-stage-queue-next');
    const dockMain = document.getElementById('stage-dock-main');
    const dockSec = document.getElementById('stage-dock-secondary');

    btnAddMain?.addEventListener('click', () => this.triggerStageVideoPicker('main', inputMainFiles));
    btnAddSec?.addEventListener('click', () => this.triggerStageVideoPicker('secondary', inputSecFiles));

    btnMainLoop?.addEventListener('click', () => {
      const enabled = store.toggleStageMainLoop();
      this.showToast(
        enabled
          ? 'Loop de Pantalla Principal ACTIVADO (el video o la cola se repetirá en bucle).'
          : 'Loop de Pantalla Principal DESACTIVADO.',
        'info'
      );
    });

    btnQueueNext?.addEventListener('click', () => {
      if (store.state.stageMedia?.active) {
        store.advanceStageMainQueue();
      }
    });

    btnMainAddPhysFolder?.addEventListener('click', () => this.handleAddPhysicalFolder());
    btnSecAddPhysFolder?.addEventListener('click', () => this.handleAddPhysicalFolder());
    btnMainAddVirtFolder?.addEventListener('click', () => document.getElementById('btn-add-virtual-folder')?.click());
    btnSecAddVirtFolder?.addEventListener('click', () => document.getElementById('btn-add-virtual-folder')?.click());

    inputMainSearch?.addEventListener('input', () => {
      this.stageMainSearchQuery = (inputMainSearch.value || '').trim();
      if (btnClearMainSearch) btnClearMainSearch.style.display = this.stageMainSearchQuery ? 'inline-flex' : 'none';
      this.renderStageDualView(store.state);
    });
    btnClearMainSearch?.addEventListener('click', () => {
      this.stageMainSearchQuery = '';
      if (inputMainSearch) inputMainSearch.value = '';
      btnClearMainSearch.style.display = 'none';
      this.renderStageDualView(store.state);
    });

    inputSecSearch?.addEventListener('input', () => {
      this.stageSecondarySearchQuery = (inputSecSearch.value || '').trim();
      if (btnClearSecSearch) btnClearSecSearch.style.display = this.stageSecondarySearchQuery ? 'inline-flex' : 'none';
      this.renderStageDualView(store.state);
    });
    btnClearSecSearch?.addEventListener('click', () => {
      this.stageSecondarySearchQuery = '';
      if (inputSecSearch) inputSecSearch.value = '';
      btnClearSecSearch.style.display = 'none';
      this.renderStageDualView(store.state);
    });

    inputMainFiles?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length > 0) {
        await this.importStageVideoFiles('main', files);
      }
      inputMainFiles.value = '';
    });

    inputSecFiles?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length > 0) {
        await this.importStageVideoFiles('secondary', files);
      }
      inputSecFiles.value = '';
    });

    // Drag & Drop independiente en ambos docks de Combinación
    [
      { el: dockMain, dock: 'main' },
      { el: dockSec, dock: 'secondary' }
    ].forEach(({ el, dock }) => {
      if (!el) return;
      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(evtName => {
        el.addEventListener(evtName, (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
      });
      el.addEventListener('drop', async (e) => {
        const rawFiles = Array.from(e.dataTransfer?.files || []);
        const mediaFiles = rawFiles.filter(f =>
          (f.type && (f.type.startsWith('video/') || f.type.startsWith('image/'))) ||
          /\.(mp4|webm|mov|mkv|avi|png|jpg|jpeg|gif|webp|svg|bmp)$/i.test(f.name || '')
        );
        if (mediaFiles.length > 0) {
          await this.importStageVideoFiles(dock, mediaFiles);
        } else {
          this.showToast('Arrastra archivos de video o imagen a este dock.', 'warn');
        }
      });
    });

    btnSendScreens?.addEventListener('click', async () => {
      if (!store.canDispatchStage()) return;
      // Asegurar que las ventanas de los monitores seleccionados estén ubicadas en el monitor elegido
      if (window.electronAPI) {
        if (this.isAudienceOpen && this.selectedAudienceDisplayId && window.electronAPI.openAudienceWindow) {
          await window.electronAPI.openAudienceWindow(this.selectedAudienceDisplayId);
        }
        if (this.isVideowallOpen && this.selectedVideowallDisplayId && window.electronAPI.openVideowall) {
          await window.electronAPI.openVideowall(this.selectedVideowallDisplayId);
        }
      }
      const dispatched = store.dispatchStageToScreens();
      if (dispatched) {
        const mainMonLabel = this.getDisplayShortLabel(this.selectedAudienceDisplayId, 'Monitor Principal');
        const secMonLabel = this.getDisplayShortLabel(this.selectedVideowallDisplayId, 'Monitor Columnas');
        this.showToast(
          `Enviado: ${mainMonLabel} ➔ ${dispatched.mainVideo?.name || '--'} | ${secMonLabel} ➔ ${dispatched.secondaryVideo?.name || '--'}`,
          'success'
        );
      }
    });

    btnSendMain?.addEventListener('click', async () => {
      if (!store.canDispatchStageMain()) return;
      if (window.electronAPI && this.isAudienceOpen && this.selectedAudienceDisplayId && window.electronAPI.openAudienceWindow) {
        await window.electronAPI.openAudienceWindow(this.selectedAudienceDisplayId);
      }
      const dispatched = store.dispatchStageMainOnly();
      if (dispatched) {
        const mainMonLabel = this.getDisplayShortLabel(this.selectedAudienceDisplayId, 'Monitor Principal');
        this.showToast(
          `Enviado solo Principal (${mainMonLabel}): ${dispatched.mainVideo?.name || '--'}`,
          'success'
        );
      }
    });

    btnSendSecondary?.addEventListener('click', async () => {
      if (!store.canDispatchStageSecondary()) return;
      if (window.electronAPI && this.isVideowallOpen && this.selectedVideowallDisplayId && window.electronAPI.openVideowall) {
        await window.electronAPI.openVideowall(this.selectedVideowallDisplayId);
      }
      const dispatched = store.dispatchStageSecondaryOnly();
      if (dispatched) {
        const secMonLabel = this.getDisplayShortLabel(this.selectedVideowallDisplayId, 'Monitor Columnas');
        this.showToast(
          `Enviado solo Columnas (${secMonLabel}): ${dispatched.secondaryVideo?.name || '--'}`,
          'success'
        );
      }
    });

    btnClearSelection?.addEventListener('click', () => {
      store.clearStageSelections();
    });

    btnSaveCombination?.addEventListener('click', () => {
      this.openSaveCombinationModal(null);
    });

    btnStopStage?.addEventListener('click', () => {
      const activeVid = this.getActiveOperatorVideo();
      if (activeVid) {
        activeVid.pause();
        try { activeVid.currentTime = 0; } catch (e) { }
      }
      store.stopStageMedia();
      this.updateMediaTimelineUI();
    });
  }

  getActiveStageFolderForImport(targetDock) {
    const rawFolder = targetDock === 'secondary' ? this.stageSecondarySelectedFolder : this.stageMainSelectedFolder;
    if (!rawFolder || rawFolder.startsWith('phys:')) {
      return (store.state.mediaFolders && store.state.mediaFolders[0]) || 'General';
    }
    return rawFolder;
  }

  async triggerStageVideoPicker(targetDock, fallbackInputEl) {
    const targetFolder = this.getActiveStageFolderForImport(targetDock);
    if (window.electronAPI && typeof window.electronAPI.selectMediaFiles === 'function') {
      try {
        const picked = await window.electronAPI.selectMediaFiles();
        if (!Array.isArray(picked) || picked.length === 0) return;
        const validMedia = picked.filter(f => /\.(mp4|webm|mov|mkv|avi|png|jpg|jpeg|gif|webp|svg|bmp)$/i.test(f.name || f.url || ''));
        if (validMedia.length === 0) {
          this.showToast('Selecciona archivos de video o imagen.', 'warn');
          return;
        }
        const items = await Promise.all(validMedia.map(async (f, idx) => {
          const id = `media-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 4)}`;
          const isImg = /\.(png|jpg|jpeg|gif|webp|svg|bmp)$/i.test(f.name || f.url || '');
          const mimeType = isImg ? 'image/png' : 'video/mp4';
          let thumb = isImg ? f.url : '';
          try {
            const gen = await MediaCache.generateThumbnail(f.url, mimeType);
            if (gen) {
              thumb = gen;
              await MediaCache.saveThumbnail(id, thumb);
            }
          } catch (_) { }
          const duration = isImg ? 0 : await this.probeVideoDurationPromise(f.url);
          return {
            id,
            name: f.name,
            url: f.url,
            filePath: f.filePath || '',
            type: mimeType,
            folder: targetFolder,
            isImage: isImg,
            duration,
            thumbnail: thumb
          };
        }));
        store.addMediaBatch(items);
        this.showToast(`${items.length} archivo${items.length === 1 ? '' : 's'} cargado${items.length === 1 ? '' : 's'} en carpeta "${targetFolder}".`, 'success');
      } catch (err) {
        console.warn('[Stage] Error seleccionando archivos:', err);
      }
    } else {
      fallbackInputEl?.click();
    }
  }

  async importStageVideoFiles(targetDock, files) {
    const targetFolder = this.getActiveStageFolderForImport(targetDock);
    const mediaFiles = Array.from(files || []).filter(f =>
      (f.type && (f.type.startsWith('video/') || f.type.startsWith('image/'))) ||
      /\.(mp4|webm|mov|mkv|avi|png|jpg|jpeg|gif|webp|svg|bmp)$/i.test(f.name || '')
    );
    if (mediaFiles.length === 0) {
      this.showToast('Selecciona archivos de video o imagen.', 'warn');
      return;
    }

    const processed = await this.processMediaFiles(mediaFiles, targetFolder);
    const withDurations = await Promise.all(processed.map(async (item) => {
      const isImg = Boolean((item.type && item.type.startsWith('image/')) || /\.(png|jpg|jpeg|gif|webp|svg|bmp)$/i.test(item.name || item.url || ''));
      const duration = isImg ? 0 : await this.probeVideoDurationPromise(item.url);
      return {
        ...item,
        folder: targetFolder,
        isImage: isImg,
        duration
      };
    }));

    store.addMediaBatch(withDurations);
    this.showToast(`${withDurations.length} archivo${withDurations.length === 1 ? '' : 's'} importado${withDurations.length === 1 ? '' : 's'} en carpeta "${targetFolder}".`, 'success');
  }

  copyVideosFromMediaToStageDock(targetDock) {
    const mediaItems = store.state.mediaLibrary || [];

    if (mediaItems.length === 0) {
      this.showToast('No hay videos ni imágenes en la Galería Media para copiar.', 'warn');
      return;
    }

    const cloned = mediaItems.map((m, idx) => {
      const isImg = Boolean((m.type && m.type.startsWith('image/')) || (m.url && /\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i.test(m.url)));
      return {
        id: `stage-${targetDock}-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 4)}`,
        name: m.name,
        url: m.url,
        filePath: m.filePath || '',
        type: m.type || (isImg ? 'image/png' : 'video/mp4'),
        isImage: isImg,
        duration: typeof m.duration === 'number' ? m.duration : 0,
        thumbnail: m.thumbnail || (isImg ? m.url : '')
      };
    });

    store.addStageMediaBatch(targetDock, cloned);
    this.showToast(`Videos e imágenes de Galería Media disponibles en el dock ${targetDock === 'secondary' ? 'Secundario (Videowall)' : 'Principal'}.`, 'info');
  }

  probeVideoDurationPromise(url) {
    if (!url || typeof document === 'undefined') return Promise.resolve(0);
    return new Promise((resolve) => {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.muted = true;
      let done = false;
      const finish = (dur) => {
        if (done) return;
        done = true;
        try {
          vid.removeAttribute('src');
          vid.load();
        } catch (_) { }
        resolve(typeof dur === 'number' && isFinite(dur) && dur > 0 ? dur : 0);
      };
      const timer = setTimeout(() => finish(0), 2200);
      vid.onloadedmetadata = () => {
        clearTimeout(timer);
        finish(vid.duration);
      };
      vid.onerror = () => {
        clearTimeout(timer);
        finish(0);
      };
      vid.src = url;
    });
  }

  ensureStageItemDurationProbed(targetDock, item) {
    if (!item || !item.id || !item.url || item.isImage || (item.type && item.type.startsWith('image/')) || (typeof item.duration === 'number' && item.duration > 0)) return;
    if (!this._probingStageDurations) this._probingStageDurations = new Set();
    if (!this._stageDurationProbeQueue) this._stageDurationProbeQueue = [];
    if (typeof this._activeStageDurationProbes !== 'number') this._activeStageDurationProbes = 0;

    if (this._probingStageDurations.has(item.id)) return;
    this._probingStageDurations.add(item.id);

    this._stageDurationProbeQueue.push({ targetDock, item });
    this._processStageDurationProbeQueue();
  }

  _processStageDurationProbeQueue() {
    while (this._activeStageDurationProbes < 2 && this._stageDurationProbeQueue && this._stageDurationProbeQueue.length > 0) {
      const task = this._stageDurationProbeQueue.shift();
      this._activeStageDurationProbes++;
      this.probeVideoDurationPromise(task.item.url).then((dur) => {
        if (dur > 0) {
          store.updateStageMediaDuration(task.targetDock, task.item.id, dur);
          const durLabel = this.formatMediaTime(dur);
          document.querySelectorAll(`.stage-video-card[data-item-id="${task.item.id}"]`).forEach(card => {
            let badge = card.querySelector('.stage-card-duration-badge');
            if (!badge) {
              badge = document.createElement('span');
              badge.className = 'stage-card-duration-badge';
              card.appendChild(badge);
            }
            badge.textContent = durLabel;
          });
        }
      }).finally(() => {
        this._probingStageDurations?.delete(task.item.id);
        this._activeStageDurationProbes--;
        this._processStageDurationProbeQueue();
      });
    }
  }

  validateStageSelectedFolder(selectedFolder, folders, physicalFolders) {
    const defaultFolder = folders[0] || (physicalFolders[0] ? `phys:${physicalFolders[0].path}` : "General");
    if (!selectedFolder || selectedFolder === 'all') {
      return defaultFolder;
    }
    if (selectedFolder.startsWith('phys:')) {
      const physPath = selectedFolder.slice(5);
      if (!physicalFolders.some(pf => pf.path === physPath)) {
        return defaultFolder;
      }
      return selectedFolder;
    }
    if (!folders.includes(selectedFolder)) {
      return defaultFolder;
    }
    return selectedFolder;
  }

  getStageFolderDisplayLabel(selectedFolder, physicalFolders) {
    if (!selectedFolder) return 'General';
    if (selectedFolder.startsWith('phys:')) {
      const physPath = selectedFolder.slice(5);
      const foundPhys = (physicalFolders || []).find(p => p.path === physPath);
      return foundPhys ? `${foundPhys.name} (En vivo)` : physPath;
    }
    return selectedFolder;
  }

  renderStageFolderTree(containerEl, selectedFolder, folders, physicalFolders, state, cacheKeyProp, onSelectFolder) {
    if (!containerEl) return;
    const allCount = (state.mediaLibrary || []).length;
    const physCountsKey = physicalFolders.map(pf => {
      const c = (state.mediaLibrary || []).filter(m => m.physicalFolderPath === pf.path).length;
      return `${pf.path}:${c}${pf.isOffline ? ':off' : ''}`;
    }).join(',');
    const treeCacheKey = `${JSON.stringify(folders)}|${physCountsKey}|${allCount}|${selectedFolder}`;
    if (cacheKeyProp && this[cacheKeyProp] === treeCacheKey && containerEl.childElementCount > 0) {
      return;
    }
    if (cacheKeyProp) this[cacheKeyProp] = treeCacheKey;

    containerEl.innerHTML = `
      ${folders.map(folder => {
      const count = (state.mediaLibrary || []).filter(m => m.folder === folder && !m.isPhysicalFolderItem).length;
      const isActive = selectedFolder === folder;
      return `
          <div class="folder-item ${isActive ? 'active' : ''}" data-folder-name="${this.escapeHtml(folder)}" title="Carpeta Virtual: ${this.escapeHtml(folder)}">
            <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">${iconSvg('folder', { size: 13, className: 'lucide-icon icon-cyan' })} ${this.escapeHtml(folder)}</span>
            <div style="display: flex; align-items: center; gap: 6px;">
              <span class="count">${count}</span>
            </div>
          </div>
        `;
    }).join('')}
      ${physicalFolders.map(phys => {
      const folderKey = `phys:${phys.path}`;
      const count = (state.mediaLibrary || []).filter(m => m.physicalFolderPath === phys.path).length;
      const isActive = selectedFolder === folderKey;
      return `
          <div class="folder-item physical-folder ${isActive ? 'active' : ''}${phys.isOffline ? ' offline' : ''}" data-folder-name="${this.escapeHtml(folderKey)}" title="Carpeta Física en Tiempo Real: ${this.escapeHtml(phys.path)}">
            <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">${iconSvg('hard-drive', { size: 13, className: 'lucide-icon icon-green' })} ${this.escapeHtml(phys.name)}</span>
            <div style="display: flex; align-items: center; gap: 5px;">
              ${phys.isOffline ? '<span class="phys-live-badge offline" title="Carpeta o unidad no disponible. Se conservan los medios y la cola hasta que vuelva.">SIN CONEXIÓN</span>' : '<span class="phys-live-badge" title="Sincronizada en tiempo real con el disco">LIVE</span>'}
              <span class="count">${count}</span>
            </div>
          </div>
        `;
    }).join('')}
    `;

    containerEl.querySelectorAll('.folder-item').forEach(item => {
      item.addEventListener('click', () => {
        const folderName = item.getAttribute('data-folder-name');
        if (folderName) onSelectFolder(folderName);
      });
    });
  }

  isStageItemImage(item) {
    if (!item) return false;
    if (item.isImage === true) return true;
    const u = item.url || item.src || '';
    const n = item.name || '';
    const p = item.filePath || '';
    if (u.startsWith('data:image/')) return true;
    if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|avif|jfif)($|\?)/i.test(u)) return true;
    if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|avif|jfif)$/i.test(n)) return true;
    if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|avif|jfif)$/i.test(p)) return true;
    if (item.type && item.type.startsWith('image/')) return true;
    return false;
  }

  filterStageMediaByFolderAndSearch(mediaList, selectedFolder, rawQuery) {
    const normQuery = this.normalizeSearchText(rawQuery);
    const sourceList = Array.isArray(mediaList) ? mediaList : [];
    return sourceList.filter(item => {
      if (!item) return false;
      let matchesFolder = false;
      if (selectedFolder && selectedFolder.startsWith('phys:')) {
        const targetPhysPath = selectedFolder.slice(5);
        matchesFolder = (item.physicalFolderPath === targetPhysPath || item.physicalFolder === targetPhysPath);
      } else {
        matchesFolder = !item.isPhysicalFolderItem && (item.folder || 'General') === selectedFolder;
      }

      const matchesSearch = !normQuery ||
        this.normalizeSearchText(item.name).includes(normQuery) ||
        this.normalizeSearchText(item.folder || '').includes(normQuery);

      return matchesFolder && matchesSearch;
    });
  }

  renderStageDualView(state = store.state) {
    const mainGridEl = document.getElementById('stage-main-grid');
    const secGridEl = document.getElementById('stage-secondary-grid');
    const mainFoldersEl = document.getElementById('stage-main-folders-list');
    const secFoldersEl = document.getElementById('stage-secondary-folders-list');
    const lblMainFolderInfo = document.getElementById('lbl-stage-main-folder-info');
    const lblSecFolderInfo = document.getElementById('lbl-stage-secondary-folder-info');
    if (!mainGridEl || !secGridEl) return;

    const folders = state.mediaFolders || ["General"];
    const physicalFolders = state.physicalMediaFolders || [];

    this.stageMainSelectedFolder = this.validateStageSelectedFolder(this.stageMainSelectedFolder, folders, physicalFolders);
    this.stageSecondarySelectedFolder = this.validateStageSelectedFolder(this.stageSecondarySelectedFolder, folders, physicalFolders);

    // Renderizar árbol de carpetas en ambos docks (con cache key para evitar reconstrucción innecesaria)
    this.renderStageFolderTree(mainFoldersEl, this.stageMainSelectedFolder, folders, physicalFolders, state, '_lastStageMainFolderCacheKey', (folderName) => {
      this.stageMainSelectedFolder = folderName;
      this._lastStageMainGridCacheKey = null;
      this.renderStageDualView(store.state);
    });
    this.renderStageFolderTree(secFoldersEl, this.stageSecondarySelectedFolder, folders, physicalFolders, state, '_lastStageSecFolderCacheKey', (folderName) => {
      this.stageSecondarySelectedFolder = folderName;
      this._lastStageSecGridCacheKey = null;
      this.renderStageDualView(store.state);
    });

    const mainFolderLabel = this.getStageFolderDisplayLabel(this.stageMainSelectedFolder, physicalFolders);
    const secFolderLabel = this.getStageFolderDisplayLabel(this.stageSecondarySelectedFolder, physicalFolders);
    if (lblMainFolderInfo) lblMainFolderInfo.textContent = `Carpeta: ${mainFolderLabel}`;
    if (lblSecFolderInfo) lblSecFolderInfo.textContent = `Carpeta: ${secFolderLabel}`;

    // Usar directamente state.mediaLibrary para filtrar por carpeta igual que en la vista Media normal
    // (evitando que listas planas antiguas de stageMainLibrary/stageSecondaryLibrary muestren todos los videos mezclados)
    const folderMediaPool = Array.isArray(state.mediaLibrary) ? state.mediaLibrary : [];
    const fullMainPool = store.getCombinedStagePool('main');
    const fullSecPool = store.getCombinedStagePool('secondary');
    const mainLib = this.filterStageMediaByFolderAndSearch(folderMediaPool, this.stageMainSelectedFolder, this.stageMainSearchQuery);
    const secLib = this.filterStageMediaByFolderAndSearch(folderMediaPool, this.stageSecondarySelectedFolder, this.stageSecondarySearchQuery);

    this.requestMediaThumbnails(mainLib);
    this.requestMediaThumbnails(secLib);

    const queueIds = Array.isArray(state.stageMainQueue) ? state.stageMainQueue : [];
    const mainSelectedId = state.stageMainSelectedId || null;
    const secSelectedId = state.stageSecondarySelectedId || null;
    const stageActive = Boolean(state.stageMedia && state.stageMedia.active);
    const liveMainId = stageActive ? (state.stageMedia.mainVideo?.id || '') : '';
    const liveMainSrc = stageActive ? (state.stageMedia.mainVideo?.src || '') : '';
    const liveSecId = stageActive ? (state.stageMedia.secondaryVideo?.id || '') : '';
    const liveSecSrc = stageActive ? (state.stageMedia.secondaryVideo?.src || '') : '';

    const mainMonLabel = this.getDisplayShortLabel(this.selectedAudienceDisplayId, 'Monitor 2');
    const secMonLabel = this.getDisplayShortLabel(this.selectedVideowallDisplayId, 'Monitor 3');

    const mainGridCacheKey = `${this.stageMainSelectedFolder}|${this.stageMainSearchQuery}|${mainMonLabel}|${mainLib.map(m => `${m.id}:${m.name}`).join('|')}`;
    const secGridCacheKey = `${this.stageSecondarySelectedFolder}|${this.stageSecondarySearchQuery}|${secMonLabel}|${secLib.map(m => `${m.id}:${m.name}`).join('|')}`;

    // 1. Renderizar Grilla de la Carpeta Seleccionada en Dock Superior (Pantalla Principal)
    if (this._lastStageMainGridCacheKey !== mainGridCacheKey || mainGridEl.childElementCount === 0) {
      this._lastStageMainGridCacheKey = mainGridCacheKey;
      if (mainLib.length === 0) {
        mainGridEl.innerHTML = `
          <div class="stage-empty-state">
            <div>${iconSvg('folder-open', { size: 24, className: 'lucide-icon icon-gold' })}</div>
            <div><strong>No hay videos o imágenes en la carpeta "${this.escapeHtml(mainFolderLabel)}"</strong></div>
            <div>Selecciona otra carpeta en el árbol izquierdo o haz clic en <strong>"Cargar Video / Imagen"</strong>.</div>
          </div>
        `;
      } else {
        mainGridEl.innerHTML = mainLib.map(item => {
          const isImg = this.isStageItemImage(item);
          if (!isImg) this.ensureStageItemDurationProbed('main', item);
          const queuePos = queueIds.indexOf(item.id);
          const isInQueue = queuePos !== -1;
          const isSingleSelected = !isInQueue && queueIds.length === 0 && mainSelectedId === item.id;
          const isLive = stageActive && ((liveMainId && liveMainId === item.id) || (!liveMainId && liveMainSrc && liveMainSrc === item.url));
          const durLabel = (!isImg && typeof item.duration === 'number' && item.duration > 0)
            ? this.formatMediaTime(item.duration)
            : '';
          const thumbSrc = item.thumbnail || (isImg ? item.url : '');

          const thumbHtml = thumbSrc
            ? `<img src="${thumbSrc}" class="stage-card-thumb" draggable="false" alt="${this.escapeHtml(item.name)}" loading="lazy" />`
            : `<div class="stage-card-thumb-fallback">${iconSvg(isImg ? 'image' : 'film', { size: 28 })}</div>`;

          return `
            <div class="stage-video-card ${isSingleSelected ? 'selected-single' : ''} ${isInQueue ? 'in-queue' : ''} ${isLive ? 'is-live-playing' : ''}" draggable="true" data-stage-dock="main" data-item-id="${item.id}" data-item-url="${this.escapeHtml(item.url || '')}" data-item-name="${this.escapeHtml(item.name || '')}" data-item-type="${this.escapeHtml(item.type || (isImg ? 'image/png' : 'video/mp4'))}" title="${this.escapeHtml(item.name)} ➔ ${this.escapeHtml(mainMonLabel)} • Clic: Seleccionar • Botón '+ Cola' o Alt+Click: Agregar/Quitar de la cola • Arrastrar sobre un Show o Filmina: Asignar fondo">
              ${thumbHtml}
              ${isInQueue ? `<span class="stage-card-queue-badge" title="Posición #${queuePos + 1} en la cola">${queuePos + 1}</span>` : ''}
              ${isLive ? `<span class="stage-card-live-pill">EN VIVO (${this.escapeHtml(mainMonLabel)})</span>` : ''}
              <button type="button" class="btn-stage-card-queue ${isInQueue ? 'is-queued' : ''}" data-queue-item-id="${item.id}" title="${isInQueue ? `En cola (#${queuePos + 1}) — Clic para quitar de la cola` : 'Agregar este video a la cola de reproducción'}">${isInQueue ? `✓ Cola #${queuePos + 1}` : '+ Cola'}</button>
              <span class="stage-card-type-tag ${isImg ? 'is-img' : ''}">${isImg ? 'IMAGEN' : 'VIDEO'}</span>
              ${durLabel ? `<span class="stage-card-duration-badge">${durLabel}</span>` : ''}
              <div class="stage-card-footer">
                <span class="stage-card-title">${this.escapeHtml(item.name)}</span>
              </div>
            </div>
          `;
        }).join('');

        mainGridEl.querySelectorAll('.stage-video-card').forEach(card => {
          card.addEventListener('click', (e) => {
            const itemId = card.getAttribute('data-item-id');
            if (!itemId) return;
            const clickedQueueBtn = e.target.closest('.btn-stage-card-queue');
            if (clickedQueueBtn || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              store.toggleStageMainQueueItem(itemId);
            } else {
              store.selectStageMainVideo(itemId);
            }
          });
          this.bindMediaCardDragSource(card, () => ({
            id: card.getAttribute('data-item-id') || '',
            url: card.getAttribute('data-item-url') || '',
            name: card.getAttribute('data-item-name') || 'Fondo Multimedia',
            type: card.getAttribute('data-item-type') || ''
          }));
        });
      }
    } else {
      // Actualización rápida in-place de clases y badges sin destruir el DOM ni recargar imágenes
      mainGridEl.querySelectorAll('.stage-video-card').forEach(card => {
        const itemId = card.getAttribute('data-item-id') || '';
        const itemUrl = card.getAttribute('data-item-url') || '';
        const queuePos = queueIds.indexOf(itemId);
        const isInQueue = queuePos !== -1;
        const isSingleSelected = !isInQueue && queueIds.length === 0 && mainSelectedId === itemId;
        const isLive = stageActive && ((liveMainId && liveMainId === itemId) || (!liveMainId && liveMainSrc && liveMainSrc === itemUrl));

        card.classList.toggle('selected-single', isSingleSelected);
        card.classList.toggle('in-queue', isInQueue);
        card.classList.toggle('is-live-playing', isLive);

        let qBadge = card.querySelector('.stage-card-queue-badge');
        if (isInQueue) {
          if (!qBadge) {
            qBadge = document.createElement('span');
            qBadge.className = 'stage-card-queue-badge';
            card.appendChild(qBadge);
          }
          qBadge.textContent = String(queuePos + 1);
          qBadge.title = `Posición #${queuePos + 1} en la cola`;
        } else if (qBadge) {
          qBadge.remove();
        }

        const qBtn = card.querySelector('.btn-stage-card-queue');
        if (qBtn) {
          qBtn.classList.toggle('is-queued', isInQueue);
          qBtn.textContent = isInQueue ? `✓ Cola #${queuePos + 1}` : '+ Cola';
          qBtn.title = isInQueue
            ? `En cola (#${queuePos + 1}) — Clic para quitar de la cola`
            : 'Agregar este video a la cola de reproducción';
        }

        let livePill = card.querySelector('.stage-card-live-pill');
        if (isLive) {
          if (!livePill) {
            livePill = document.createElement('span');
            livePill.className = 'stage-card-live-pill';
            card.appendChild(livePill);
          }
          livePill.textContent = `EN VIVO (${mainMonLabel})`;
        } else if (livePill) {
          livePill.remove();
        }
      });
      this.patchCardThumbnails(mainGridEl, mainLib, { cardSelector: '.stage-video-card', idAttr: 'data-item-id', imgClass: 'stage-card-thumb', fallbackClass: 'stage-card-thumb-fallback' });
    }

    // 2. Renderizar Grilla de la Carpeta Seleccionada en Dock Inferior (Pantalla Secundaria / Columnas)
    if (this._lastStageSecGridCacheKey !== secGridCacheKey || secGridEl.childElementCount === 0) {
      this._lastStageSecGridCacheKey = secGridCacheKey;
      if (secLib.length === 0) {
        secGridEl.innerHTML = `
          <div class="stage-empty-state">
            <div>${iconSvg('folder-open', { size: 24, className: 'lucide-icon icon-green' })}</div>
            <div><strong>No hay videos o imágenes en la carpeta "${this.escapeHtml(secFolderLabel)}"</strong></div>
            <div>Selecciona otra carpeta en el árbol izquierdo o haz clic en <strong>"Cargar Video / Imagen"</strong>.</div>
          </div>
        `;
      } else {
        secGridEl.innerHTML = secLib.map(item => {
          const isImg = this.isStageItemImage(item);
          if (!isImg) this.ensureStageItemDurationProbed('secondary', item);
          const isSelected = secSelectedId === item.id;
          const isLive = stageActive && ((liveSecId && liveSecId === item.id) || (!liveSecId && liveSecSrc && liveSecSrc === item.url));
          const durLabel = (!isImg && typeof item.duration === 'number' && item.duration > 0)
            ? this.formatMediaTime(item.duration)
            : '';
          const thumbSrc = item.thumbnail || (isImg ? item.url : '');

          const thumbHtml = thumbSrc
            ? `<img src="${thumbSrc}" class="stage-card-thumb" draggable="false" alt="${this.escapeHtml(item.name)}" loading="lazy" />`
            : `<div class="stage-card-thumb-fallback">${iconSvg(isImg ? 'image' : 'film', { size: 28 })}</div>`;

          return `
            <div class="stage-video-card ${isSelected ? 'selected-single' : ''} ${isLive ? 'is-live-playing' : ''}" draggable="true" data-stage-dock="secondary" data-item-id="${item.id}" data-item-url="${this.escapeHtml(item.url || '')}" data-item-name="${this.escapeHtml(item.name || '')}" data-item-type="${this.escapeHtml(item.type || (isImg ? 'image/png' : 'video/mp4'))}" title="${this.escapeHtml(item.name)} ➔ ${this.escapeHtml(secMonLabel)} • Clic: Seleccionar para este monitor • Arrastrar sobre un Show o Filmina: Asignar fondo">
              ${thumbHtml}
              ${isLive ? `<span class="stage-card-live-pill">EN VIVO (${this.escapeHtml(secMonLabel)})</span>` : ''}
              <span class="stage-card-type-tag ${isImg ? 'is-img' : ''}">${isImg ? 'IMAGEN' : 'VIDEO'}</span>
              ${durLabel ? `<span class="stage-card-duration-badge">${durLabel}</span>` : ''}
              <div class="stage-card-footer">
                <span class="stage-card-title">${this.escapeHtml(item.name)}</span>
              </div>
            </div>
          `;
        }).join('');

        secGridEl.querySelectorAll('.stage-video-card').forEach(card => {
          card.addEventListener('click', () => {
            const itemId = card.getAttribute('data-item-id');
            if (!itemId) return;
            store.selectStageSecondaryVideo(itemId);
          });
          this.bindMediaCardDragSource(card, () => ({
            id: card.getAttribute('data-item-id') || '',
            url: card.getAttribute('data-item-url') || '',
            name: card.getAttribute('data-item-name') || 'Fondo Multimedia',
            type: card.getAttribute('data-item-type') || ''
          }));
        });
      }
    } else {
      secGridEl.querySelectorAll('.stage-video-card').forEach(card => {
        const itemId = card.getAttribute('data-item-id') || '';
        const itemUrl = card.getAttribute('data-item-url') || '';
        const isSelected = secSelectedId === itemId;
        const isLive = stageActive && ((liveSecId && liveSecId === itemId) || (!liveSecId && liveSecSrc && liveSecSrc === itemUrl));

        card.classList.toggle('selected-single', isSelected);
        card.classList.toggle('is-live-playing', isLive);

        let livePill = card.querySelector('.stage-card-live-pill');
        if (isLive) {
          if (!livePill) {
            livePill = document.createElement('span');
            livePill.className = 'stage-card-live-pill';
            card.appendChild(livePill);
          }
          livePill.textContent = `EN VIVO (${secMonLabel})`;
        } else if (livePill) {
          livePill.remove();
        }
      });
      this.patchCardThumbnails(secGridEl, secLib, { cardSelector: '.stage-video-card', idAttr: 'data-item-id', imgClass: 'stage-card-thumb', fallbackClass: 'stage-card-thumb-fallback' });
    }

    // 3. Actualizar resumen de barra de acción, barra de cola, botón de Loop y estado del botón "Enviar a pantallas"
    const lblTargetMain = document.getElementById('lbl-stage-target-main');
    const lblTargetSec = document.getElementById('lbl-stage-target-secondary');
    const lblSummaryMain = document.getElementById('lbl-stage-summary-main');
    const lblSummarySec = document.getElementById('lbl-stage-summary-secondary');
    const btnSendScreens = document.getElementById('btn-stage-send-screens');
    const btnSendMain = document.getElementById('btn-stage-send-main');
    const btnSendSecondary = document.getElementById('btn-stage-send-secondary');
    const btnSaveCombination = document.getElementById('btn-stage-save-combination');
    const btnStopStage = document.getElementById('btn-stage-stop-playback');
    const btnMainLoop = document.getElementById('btn-stage-main-loop');
    const lblMainLoop = document.getElementById('lbl-stage-main-loop');
    const btnQueueNext = document.getElementById('btn-stage-queue-next');
    const queueStripEl = document.getElementById('stage-main-queue-strip');
    const badgeStageLive = document.getElementById('badge-stage-live-status');

    const isMainLoopOn = Boolean(state.stageMainLoop);
    if (btnMainLoop) {
      btnMainLoop.classList.toggle('active', isMainLoopOn);
      btnMainLoop.setAttribute('aria-pressed', String(isMainLoopOn));
    }
    if (lblMainLoop) {
      lblMainLoop.textContent = isMainLoopOn ? 'Loop Principal: ON' : 'Loop Principal: OFF';
    }

    if (btnQueueNext) {
      btnQueueNext.style.display = (stageActive && queueIds.length > 1) ? 'inline-flex' : 'none';
    }

    if (queueStripEl) {
      if (queueIds.length > 0) {
        queueStripEl.style.display = 'flex';
        const activeQIdx = stageActive ? state.stageActiveQueueIndex : -1;
        const chipsHtml = queueIds.map((id, idx) => {
          const itemObj = fullMainPool.find(m => m.id === id);
          const itemName = itemObj ? itemObj.name : `Video #${idx + 1}`;
          const isPlayingThis = stageActive && activeQIdx === idx && !state.stageQueueFinished && !state.stageMedia?.mainEnded;
          return `
            <div class="stage-queue-chip ${isPlayingThis ? 'is-playing' : ''}" data-q-idx="${idx}" title="${stageActive ? 'Clic para reproducir este elemento de la cola ahora' : `Posición #${idx + 1}: ${this.escapeHtml(itemName)}`}">
              <span class="stage-queue-chip-num">${idx + 1}</span>
              <span class="stage-queue-chip-name">${this.escapeHtml(itemName)}</span>
              <button type="button" class="stage-queue-chip-remove" data-remove-q-idx="${idx}" title="Quitar de la cola">&times;</button>
            </div>
          `;
        }).join('');
        queueStripEl.innerHTML = `
          <span class="stage-queue-strip-title">${iconSvg('list-ordered', { size: 12 })} Cola (${queueIds.length})${isMainLoopOn ? ' 🔁' : ''}:</span>
          ${chipsHtml}
        `;
        queueStripEl.querySelectorAll('.stage-queue-chip').forEach(chip => {
          chip.addEventListener('click', (e) => {
            if (e.target.closest('.stage-queue-chip-remove')) return;
            const idx = parseInt(chip.getAttribute('data-q-idx'), 10);
            if (!isNaN(idx)) {
              if (store.state.stageMedia?.active) {
                store.playStageQueueIndexNow(idx);
              }
            }
          });
        });
        queueStripEl.querySelectorAll('.stage-queue-chip-remove').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(btn.getAttribute('data-remove-q-idx'), 10);
            if (!isNaN(idx)) {
              store.removeStageMainQueueItemAt(idx);
            }
          });
        });
      } else {
        queueStripEl.style.display = 'none';
        queueStripEl.innerHTML = '';
      }
    }

    if (lblTargetMain) lblTargetMain.textContent = `${mainMonLabel} (Principal):`;
    if (lblTargetSec) lblTargetSec.textContent = `${secMonLabel} (Columnas):`;

    if (lblSummaryMain) {
      if (queueIds.length > 0) {
        const firstQueued = fullMainPool.find(m => m.id === queueIds[0]);
        lblSummaryMain.textContent = `Cola (${queueIds.length} medio${queueIds.length === 1 ? '' : 's'}${firstQueued ? `: ${firstQueued.name}` : ''})`;
        lblSummaryMain.style.color = 'var(--color-brand-amber)';
      } else if (mainSelectedId) {
        const sel = fullMainPool.find(m => m.id === mainSelectedId);
        lblSummaryMain.textContent = sel ? sel.name : 'Sin selección';
        lblSummaryMain.style.color = sel ? '#ffffff' : 'var(--text-dim)';
      } else {
        lblSummaryMain.textContent = 'Sin selección';
        lblSummaryMain.style.color = 'var(--text-dim)';
      }
    }

    if (lblSummarySec) {
      if (secSelectedId) {
        const selSec = fullSecPool.find(m => m.id === secSelectedId);
        lblSummarySec.textContent = selSec ? selSec.name : 'Sin selección';
        lblSummarySec.style.color = selSec ? '#34d399' : 'var(--text-dim)';
      } else {
        lblSummarySec.textContent = 'Sin selección';
        lblSummarySec.style.color = 'var(--text-dim)';
      }
    }

    if (btnSendScreens) {
      btnSendScreens.disabled = !store.canDispatchStage();
    }
    if (btnSendMain) {
      btnSendMain.disabled = !store.canDispatchStageMain();
    }
    if (btnSendSecondary) {
      btnSendSecondary.disabled = !store.canDispatchStageSecondary();
    }
    if (btnSaveCombination) {
      btnSaveCombination.disabled = !store.canSaveCurrentCombination();
    }

    if (btnStopStage) {
      btnStopStage.style.display = stageActive ? 'inline-flex' : 'none';
    }

    if (badgeStageLive) {
      if (stageActive) {
        badgeStageLive.style.display = 'inline-flex';
        if (state.stageQueueFinished || state.stageMedia?.mainEnded) {
          badgeStageLive.textContent = 'COLA FINALIZADA';
          badgeStageLive.classList.add('finished');
        } else if (queueIds.length > 0 && state.stageActiveQueueIndex >= 0) {
          badgeStageLive.textContent = `EN VIVO (COLA ${state.stageActiveQueueIndex + 1}/${queueIds.length})`;
          badgeStageLive.classList.remove('finished');
        } else {
          badgeStageLive.textContent = 'STAGE EN VIVO';
          badgeStageLive.classList.remove('finished');
        }
      } else {
        badgeStageLive.style.display = 'none';
      }
    }
  }

  // =========================================================================
  // VISTA DE PANTALLA COMPLETA: EDITOR DE CANCIÓN Y DIAPOSITIVAS (ESTILO FREESHOW)
  // =========================================================================
  openFullScreenSongEditor(deckId, groupIndex = 0, slideIndex = 0) {
    const deck = store.decks.find(d => d.id === deckId) || store.activeDeck || store.decks[0];
    if (!deck) return;

    this.closeAllModals();
    store.setActiveDeck(deck.id);

    // Garantizar que la canción tenga al menos un grupo y una filmina
    if (!Array.isArray(deck.groups) || deck.groups.length === 0) {
      deck.groups = [{
        name: 'Verso 1',
        badge: 'badge-verse',
        slides: [{ id: `slide-${Date.now()}`, text: '' }]
      }];
    } else if (!Array.isArray(deck.groups[0].slides) || deck.groups[0].slides.length === 0) {
      deck.groups[0].slides = [{ id: `slide-${Date.now()}`, text: '' }];
    }

    this.currentEditorDeckId = deck.id;
    const validGIdx = Math.max(0, Math.min(groupIndex, deck.groups.length - 1));
    const maxSIdx = Math.max(0, (deck.groups[validGIdx]?.slides?.length || 1) - 1);
    this.currentEditorGroupIndex = validGIdx;
    this.currentEditorSlideIndex = Math.max(0, Math.min(slideIndex, maxSIdx));
    this.currentEditorSubTab = 'canvas';
    this.currentEditorScope = 'all';
    this.currentEditorZoom = 100;

    // Asegurar que la sub-pestaña Lienzo esté activa al abrir
    document.querySelectorAll('#view-full-editor .editor-sub-tab').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-ed-tab') === 'canvas');
    });
    const canvasMode = document.getElementById('editor-view-canvas-mode');
    const lyricsMode = document.getElementById('editor-view-lyrics-mode');
    if (canvasMode) canvasMode.style.display = 'flex';
    if (lyricsMode) lyricsMode.style.display = 'none';

    // 1. Activar Vista de Pantalla Completa
    const appEl = document.getElementById('app');
    if (appEl) appEl.classList.add('edit-mode-active');

    // 2. Sincronizar Pestañas de Modo Superior
    document.querySelectorAll('.mode-tab').forEach(t => t.classList.remove('active'));
    document.querySelector('.mode-tab[data-mode="edit"]')?.classList.add('active');

    // 3. Inicializar Listeners de Eventos del Editor antes o junto al renderizado
    this.initFullScreenEditorEvents();

    // 4. Renderizar Componentes del Editor
    this.renderEditorHeader(deck);
    this.renderEditorSlidesList(deck);
    this.renderEditorCenterCanvas(deck);
    this.populateEditorInspector(deck);
  }

  closeFullScreenSongEditor() {
    this.saveCurrentEditorCanvasText();
    const appEl = document.getElementById('app');
    if (appEl) appEl.classList.remove('edit-mode-active');

    // Restaurar Pestaña Show activa
    document.querySelectorAll('.mode-tab').forEach(t => t.classList.remove('active'));
    document.querySelector('.mode-tab[data-mode="show"]')?.classList.add('active');

    if (this.currentEditorDeckId) {
      store.setActiveDeck(this.currentEditorDeckId);
    }
    this.renderUI(store.state, store.decks);
  }

  selectEditorSlide(groupIndex, slideIndex) {
    this.saveCurrentEditorCanvasText();
    const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
    if (!deck) return;

    const gIdx = Math.max(0, Math.min(groupIndex, (deck.groups?.length || 1) - 1));
    const maxSlide = (deck.groups[gIdx]?.slides?.length || 1) - 1;
    const sIdx = Math.max(0, Math.min(slideIndex, maxSlide));

    this.currentEditorGroupIndex = gIdx;
    this.currentEditorSlideIndex = sIdx;

    this.renderEditorSlidesList(deck);
    this.renderEditorCenterCanvas(deck);
    this.populateEditorInspector(deck);
  }

  saveCurrentEditorCanvasText() {
    if (!this.currentEditorDeckId) return;
    const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
    if (!deck) return;

    if (this.currentEditorSubTab === 'lyrics') {
      const textarea = document.getElementById('editor-lyrics-textarea');
      if (textarea) {
        store.updateDeckContent(deck.id, deck.title, deck.category, textarea.value);
      }
    } else {
      const textbox = document.getElementById('editor-canvas-textbox');
      if (textbox && deck.groups && deck.groups[this.currentEditorGroupIndex]?.slides[this.currentEditorSlideIndex]) {
        const text = textbox.innerText.trim();
        store.updateSlideText(deck.id, this.currentEditorGroupIndex, this.currentEditorSlideIndex, text);
      }
    }
  }

  renderEditorHeader(deck) {
    const titleEl = document.getElementById('editor-deck-title');
    const catSelectEl = document.getElementById('select-editor-deck-category');
    const catEl = document.getElementById('editor-deck-category');
    const totalSlides = (deck.groups || []).reduce((acc, g) => acc + (g.slides?.length || 0), 0);

    if (titleEl) {
      titleEl.innerText = deck.title || "Canción Sin Título";
      titleEl.onblur = () => {
        deck.title = titleEl.innerText.trim() || "Canción";
        store.notify();
      };
    }

    if (catSelectEl) {
      const currentCategory = (deck.category || 'Alabanza').trim();
      const baseOptions = [
        { value: 'Alabanza', label: 'Alabanza' },
        { value: 'Adoración', label: 'Adoración' },
        { value: 'Sermón', label: 'Sermón / Predicación' },
        { value: 'Lectura', label: 'Lectura Bíblica' },
        { value: 'Anuncio', label: 'Anuncios / Avisos' },
        { value: 'Overlays Stream', label: 'Overlays Stream / Lower Thirds' }
      ];
      const knownValues = new Set(baseOptions.map(o => o.value.toLowerCase()));
      const extraCategories = [];
      (store.decks || []).forEach(d => {
        const c = (d?.category || '').trim();
        if (c && !knownValues.has(c.toLowerCase())) {
          knownValues.add(c.toLowerCase());
          extraCategories.push({ value: c, label: c });
        }
      });
      if (currentCategory && !knownValues.has(currentCategory.toLowerCase())) {
        extraCategories.push({ value: currentCategory, label: currentCategory });
      }

      const allOptions = [...baseOptions, ...extraCategories];
      catSelectEl.innerHTML = allOptions
        .map(o => `<option value="${this.escapeHtml(o.value)}">${this.escapeHtml(o.label)}</option>`)
        .join('');

      const matchedOpt = allOptions.find(o => o.value.toLowerCase() === currentCategory.toLowerCase());
      catSelectEl.value = matchedOpt ? matchedOpt.value : currentCategory;

      catSelectEl.onchange = () => {
        const newCat = catSelectEl.value;
        if (store.updateDeckCategory(deck.id, newCat)) {
          this.showToast(`Categoría actualizada a "${newCat}".`, 'success');
        }
      };
    }

    if (catEl) {
      catEl.textContent = `• ${totalSlides} Diapositiva${totalSlides === 1 ? '' : 's'}`;
    }
  }

  getSlideEffectiveStyle(deck, slide = null) {
    const safeDeck = deck || {};
    const tpl = (store.templates || []).find(t => t.id === safeDeck.templateId)
      || (store.scriptureTemplates || []).find(t => t.id === safeDeck.templateId)
      || (store.templates || []).find(t => t.id === store.activeTemplateId)
      || (store.templates || [])[0]
      || (typeof DEFAULT_TEMPLATES !== 'undefined' && DEFAULT_TEMPLATES[0])
      || {};
    const deckStyle = safeDeck.style || {};
    const slideStyle = (slide && slide.style) ? slide.style : {};

    const shadowEnable = slideStyle.shadowEnable !== undefined ? slideStyle.shadowEnable : (deckStyle.shadowEnable !== undefined ? deckStyle.shadowEnable : true);
    const shadowColor = slideStyle.shadowColor || deckStyle.shadowColor || 'rgba(0,0,0,0.9)';
    const shadowBlur = slideStyle.shadowBlur !== undefined ? slideStyle.shadowBlur : (deckStyle.shadowBlur !== undefined ? deckStyle.shadowBlur : 14);
    const shadowOffsetY = slideStyle.shadowOffsetY !== undefined ? slideStyle.shadowOffsetY : (deckStyle.shadowOffsetY !== undefined ? deckStyle.shadowOffsetY : 4);

    const outlineEnable = slideStyle.outlineEnable !== undefined ? slideStyle.outlineEnable : (deckStyle.outlineEnable !== undefined ? deckStyle.outlineEnable : false);
    const outlineColor = slideStyle.outlineColor || deckStyle.outlineColor || '#000000';
    const outlineWidth = slideStyle.outlineWidth !== undefined ? slideStyle.outlineWidth : (deckStyle.outlineWidth !== undefined ? deckStyle.outlineWidth : 2);

    const bgBoxEnable = slideStyle.bgBoxEnable !== undefined ? slideStyle.bgBoxEnable : (deckStyle.bgBoxEnable !== undefined ? deckStyle.bgBoxEnable : false);
    const bgBoxColor = slideStyle.bgBoxColor || deckStyle.bgBoxColor || '#000000';
    const bgBoxOpacity = slideStyle.bgBoxOpacity !== undefined ? slideStyle.bgBoxOpacity : (deckStyle.bgBoxOpacity !== undefined ? deckStyle.bgBoxOpacity : 40);
    const bgBoxPadding = slideStyle.bgBoxPadding !== undefined ? slideStyle.bgBoxPadding : (deckStyle.bgBoxPadding !== undefined ? deckStyle.bgBoxPadding : 20);
    const bgBoxRadius = slideStyle.bgBoxRadius !== undefined ? slideStyle.bgBoxRadius : (deckStyle.bgBoxRadius !== undefined ? deckStyle.bgBoxRadius : 8);

    let bgColor = tpl.bgColor || 'transparent';
    let padding = tpl.padding || 16;
    let borderRadius = tpl.borderRadius || 6;

    if (slideStyle.bgBoxEnable !== undefined || deckStyle.bgBoxEnable !== undefined) {
      if (bgBoxEnable) {
        const hex = bgBoxColor.replace('#', '');
        const r = parseInt(hex.substring(0, 2), 16) || 0;
        const g = parseInt(hex.substring(2, 4), 16) || 0;
        const b = parseInt(hex.substring(4, 6), 16) || 0;
        const a = bgBoxOpacity / 100;
        bgColor = `rgba(${r}, ${g}, ${b}, ${a})`;
        padding = bgBoxPadding;
        borderRadius = bgBoxRadius;
      } else {
        bgColor = 'transparent';
        padding = 0;
        borderRadius = 0;
      }
    }

    const verticalAlign = slideStyle.verticalAlign || deckStyle.verticalAlign || tpl.verticalAlign || 'center';
    let posY = tpl.posY !== undefined ? tpl.posY : 50;
    if (verticalAlign === 'top') posY = 22;
    else if (verticalAlign === 'bottom') posY = 82;
    else if (verticalAlign === 'center') posY = 50;

    return {
      fontFamily: slideStyle.fontFamily || deckStyle.fontFamily || tpl.fontFamily || 'Inter, sans-serif',
      fontSize: slideStyle.fontSize || deckStyle.fontSize || tpl.fontSize || 56,
      autoSize: slideStyle.autoSize || deckStyle.autoSize || 'none',
      color: slideStyle.color || deckStyle.color || tpl.color || '#ffffff',
      fontWeight: slideStyle.fontWeight || deckStyle.fontWeight || tpl.fontWeight || '700',
      fontStyle: slideStyle.fontStyle || deckStyle.fontStyle || tpl.fontStyle || 'normal',
      textDecoration: slideStyle.textDecoration || deckStyle.textDecoration || tpl.textDecoration || 'none',
      textTransform: slideStyle.textTransform || deckStyle.textTransform || tpl.textTransform || 'none',
      textAlign: slideStyle.textAlign || deckStyle.textAlign || tpl.textAlign || 'center',
      verticalAlign,
      posY,
      lineHeight: slideStyle.lineHeight || deckStyle.lineHeight || tpl.lineHeight || 1.25,
      letterSpacing: slideStyle.letterSpacing !== undefined ? slideStyle.letterSpacing : (deckStyle.letterSpacing !== undefined ? deckStyle.letterSpacing : (tpl.letterSpacing || 0)),
      outlineEnable,
      outlineColor,
      outlineWidth,
      webkitTextStroke: outlineEnable ? `${outlineWidth}px ${outlineColor}` : 'none',
      shadowEnable,
      shadowColor,
      shadowBlur,
      shadowOffsetY,
      textShadow: shadowEnable ? `0 ${shadowOffsetY}px ${shadowBlur}px ${shadowColor}` : 'none',
      bgBoxEnable,
      bgBoxColor,
      bgBoxOpacity,
      bgBoxPadding,
      bgBoxRadius,
      bgColor,
      padding,
      borderRadius,
      maxLines: slideStyle.maxLines !== undefined ? slideStyle.maxLines : (deckStyle.maxLines !== undefined ? deckStyle.maxLines : (tpl.maxLines || 0))
    };
  }

  buildEditorThumbInlineStyle(slideStyle) {
    return `font-family: ${slideStyle.fontFamily || 'Inter, sans-serif'}; font-size: calc(${slideStyle.fontSize || 52} * 0.0521cqw); letter-spacing: calc(${slideStyle.letterSpacing || 0} * 0.0521cqw); line-height: ${slideStyle.lineHeight || 1.25}; color: ${slideStyle.color || '#ffffff'}; font-weight: ${slideStyle.fontWeight || '700'}; font-style: ${slideStyle.fontStyle || 'normal'}; text-decoration: ${slideStyle.textDecoration || 'none'}; text-transform: ${slideStyle.textTransform || 'none'}; text-align: ${slideStyle.textAlign || 'center'}; text-shadow: ${slideStyle.textShadow || 'none'}; -webkit-text-stroke: ${slideStyle.webkitTextStroke || 'none'}; background-color: ${slideStyle.bgColor || 'transparent'}; padding: calc(${slideStyle.padding || 16} * 0.025cqw) calc(${slideStyle.padding || 16} * 0.045cqw); border-radius: calc(${slideStyle.borderRadius || 6} * 0.04cqw); box-sizing: border-box; white-space: pre-wrap; word-break: normal; overflow-wrap: normal; ${slideStyle.maxLines > 0 ? `display: -webkit-box; -webkit-line-clamp: ${slideStyle.maxLines}; -webkit-box-orient: vertical; overflow: hidden;` : 'display: inline-block;'}`;
  }

  updateEditorSlidesListStylesInPlace(deck) {
    const listEl = document.getElementById('editor-slides-list');
    if (!listEl || !deck) return false;
    const cards = listEl.querySelectorAll('.editor-slide-thumb-card');
    const totalSlides = (deck.groups || []).reduce((acc, g) => acc + (g.slides?.length || 0), 0);
    if (cards.length !== totalSlides) return false;

    cards.forEach(card => {
      const gIdx = parseInt(card.getAttribute('data-gidx'));
      const sIdx = parseInt(card.getAttribute('data-sidx'));
      const slide = deck.groups?.[gIdx]?.slides?.[sIdx];
      if (!slide) return;
      const slideStyle = this.getSlideEffectiveStyle(deck, slide);
      const wrapperEl = card.querySelector('.editor-slide-thumb-text-wrapper');
      const textEl = card.querySelector('.editor-slide-thumb-text');
      if (wrapperEl) {
        wrapperEl.style.top = `${slideStyle.posY !== undefined ? slideStyle.posY : 50}%`;
        wrapperEl.style.textAlign = slideStyle.textAlign || 'center';
      }
      if (textEl) {
        textEl.setAttribute('style', this.buildEditorThumbInlineStyle(slideStyle));
      }
    });
    return true;
  }

  renderEditorSlidesList(deck) {
    const listEl = document.getElementById('editor-slides-list');
    const countEl = document.getElementById('editor-slides-count');
    if (!listEl) return;

    const groups = deck.groups || [];
    let globalSlideNum = 1;
    let html = '';

    groups.forEach((group, gIdx) => {
      const slides = group.slides || [];
      slides.forEach((slide, sIdx) => {
        const isCurrent = gIdx === this.currentEditorGroupIndex && sIdx === this.currentEditorSlideIndex;
        const textPreview = (slide.text || '').replace(/<[^>]*>/g, '');
        const badgeClass = group.badge || 'badge-verse';
        const sectionName = group.name || `Estrofa ${gIdx + 1}`;
        const slideStyle = this.getSlideEffectiveStyle(deck, slide);

        html += `
          <div class="editor-slide-thumb-card ${isCurrent ? 'active' : ''}" data-gidx="${gIdx}" data-sidx="${sIdx}">
            <div class="editor-slide-thumb-header">
              <div class="editor-slide-thumb-meta">
                <span class="editor-slide-num-badge">${globalSlideNum++}</span>
                <span class="editor-slide-section-badge ${badgeClass}">${this.escapeHtml(sectionName)}</span>
              </div>
              <div class="editor-slide-thumb-actions">
                <button type="button" class="btn-slide-thumb-action btn-move-slide-up" data-gidx="${gIdx}" data-sidx="${sIdx}" title="Subir">${iconSvg('arrow-up', { size: 11 })}</button>
                <button type="button" class="btn-slide-thumb-action btn-move-slide-down" data-gidx="${gIdx}" data-sidx="${sIdx}" title="Bajar">${iconSvg('arrow-down', { size: 11 })}</button>
                <button type="button" class="btn-slide-thumb-action btn-dup-slide-card" data-gidx="${gIdx}" data-sidx="${sIdx}" title="Duplicar">${iconSvg('copy', { size: 11 })}</button>
                <button type="button" class="btn-slide-thumb-action btn-del-slide-card" data-gidx="${gIdx}" data-sidx="${sIdx}" title="Eliminar">${iconSvg('x', { size: 11 })}</button>
              </div>
            </div>
            <div class="editor-slide-thumb-preview-box">
              <div class="editor-slide-thumb-text-wrapper" style="position: absolute; left: 5%; right: 5%; top: ${slideStyle.posY !== undefined ? slideStyle.posY : 50}%; transform: translateY(-50%); text-align: ${slideStyle.textAlign || 'center'}; pointer-events: none; z-index: 2;">
                <div class="editor-slide-thumb-text" style="${this.buildEditorThumbInlineStyle(slideStyle)}">${textPreview ? this.escapeHtml(textPreview).replace(/\n/g, '<br/>') : '<em style="opacity:0.4;">[Vacía]</em>'}</div>
              </div>
            </div>
          </div>
        `;
      });
    });

    listEl.innerHTML = html;
    if (countEl) countEl.textContent = String(globalSlideNum - 1);

    // Selección al hacer clic en tarjeta
    listEl.querySelectorAll('.editor-slide-thumb-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-slide-thumb-action')) return;
        const gIdx = parseInt(card.getAttribute('data-gidx'));
        const sIdx = parseInt(card.getAttribute('data-sidx'));
        this.selectEditorSlide(gIdx, sIdx);
      });
    });

    // Botones de acción en miniatura
    listEl.querySelectorAll('.btn-move-slide-up').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const gIdx = parseInt(btn.getAttribute('data-gidx'));
        const sIdx = parseInt(btn.getAttribute('data-sidx'));
        store.moveSlide(deck.id, gIdx, sIdx, 'up');
        this.renderEditorSlidesList(deck);
      });
    });

    listEl.querySelectorAll('.btn-move-slide-down').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const gIdx = parseInt(btn.getAttribute('data-gidx'));
        const sIdx = parseInt(btn.getAttribute('data-sidx'));
        store.moveSlide(deck.id, gIdx, sIdx, 'down');
        this.renderEditorSlidesList(deck);
      });
    });

    listEl.querySelectorAll('.btn-dup-slide-card').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const gIdx = parseInt(btn.getAttribute('data-gidx'));
        const sIdx = parseInt(btn.getAttribute('data-sidx'));
        store.duplicateSlide(deck.id, gIdx, sIdx);
        this.renderEditorSlidesList(deck);
      });
    });

    listEl.querySelectorAll('.btn-del-slide-card').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const gIdx = parseInt(btn.getAttribute('data-gidx'));
        const sIdx = parseInt(btn.getAttribute('data-sidx'));
        store.deleteSlide(deck.id, gIdx, sIdx);
        this.selectEditorSlide(0, 0);
      });
    });
  }

  renderEditorCenterCanvas(deck) {
    if (!deck) return;
    const gIdx = this.currentEditorGroupIndex;
    const sIdx = this.currentEditorSlideIndex;
    const group = deck.groups[gIdx] || deck.groups[0];
    if (!group) return;
    const slide = group.slides[sIdx] || group.slides[0];
    if (!slide) return;

    // 1. Etiqueta de navegación
    const totalSlides = deck.groups.reduce((acc, g) => acc + (g.slides?.length || 0), 0);
    let currentGlobalNum = 1;
    for (let i = 0; i < gIdx; i++) currentGlobalNum += deck.groups[i].slides.length;
    currentGlobalNum += sIdx;

    const posLabel = document.getElementById('label-editor-slide-pos');
    if (posLabel) posLabel.textContent = `Filmina ${currentGlobalNum} de ${totalSlides}`;

    // 2. Sección actual
    const secSelect = document.getElementById('select-editor-current-section');
    const secNameInput = document.getElementById('input-editor-section-name');
    if (secSelect) {
      let matched = Array.from(secSelect.options).find(o => o.value.startsWith(group.badge || 'badge-verse'));
      if (matched) secSelect.value = matched.value;
    }
    if (secNameInput) {
      secNameInput.value = group.name || '';
    }

    // 3. Fondo opcional de lienzo
    const bgEl = document.getElementById('editor-canvas-bg');
    if (bgEl) {
      if (store.state.activeVideoUrl && store.state.activeVideoIsImage) {
        bgEl.style.backgroundImage = `url("${store.state.activeVideoUrl}")`;
      } else {
        bgEl.style.backgroundImage = 'none';
      }
    }

    // 4. Textbox y Bounding Box (FreeShow)
    const textbox = document.getElementById('editor-canvas-textbox');
    const boundingBox = document.getElementById('editor-bounding-box');
    const style = this.getSlideEffectiveStyle(deck, slide);

    if (textbox) {
      if (document.activeElement !== textbox) {
        textbox.innerText = slide.text || '';
      }
      let effectiveFontSize = Number(style.fontSize) || 56;
      const charCount = (slide.text || '').length;
      const lineCount = (slide.text || '').split('\n').length;
      if (style.autoSize === 'shrink' && (charCount > 110 || lineCount > 4)) {
        effectiveFontSize = Math.max(22, Math.round(effectiveFontSize * Math.min(110 / charCount, 4 / lineCount)));
      } else if (style.autoSize === 'fit') {
        if (charCount > 0 && charCount < 40 && lineCount <= 2) {
          effectiveFontSize = Math.min(110, Math.round(effectiveFontSize * 1.25));
        } else if (charCount > 100 || lineCount > 4) {
          effectiveFontSize = Math.max(22, Math.round(effectiveFontSize * 0.78));
        }
      }

      const basePadding = style.padding !== undefined ? style.padding : 16;
      const baseRadius = style.borderRadius !== undefined ? style.borderRadius : 6;

      textbox.style.fontFamily = style.fontFamily;
      textbox.style.fontSize = `calc(${effectiveFontSize} * 0.0521cqw)`;
      textbox.style.color = style.color;
      textbox.style.fontWeight = style.fontWeight;
      textbox.style.fontStyle = style.fontStyle;
      textbox.style.textDecoration = style.textDecoration;
      textbox.style.textTransform = style.textTransform;
      textbox.style.textAlign = style.textAlign;
      textbox.style.lineHeight = String(style.lineHeight);
      textbox.style.letterSpacing = `calc(${style.letterSpacing || 0} * 0.0521cqw)`;
      textbox.style.backgroundColor = style.bgColor || 'transparent';
      textbox.style.padding = `calc(${basePadding} * 0.025cqw) calc(${basePadding} * 0.045cqw)`;
      textbox.style.borderRadius = `calc(${baseRadius} * 0.04cqw)`;

      // Sombra
      if (style.shadowEnable) {
        textbox.style.textShadow = `0 ${style.shadowOffsetY}px ${style.shadowBlur}px ${style.shadowColor}`;
      } else {
        textbox.style.textShadow = 'none';
      }

      // Contorno
      if (style.outlineEnable) {
        textbox.style.webkitTextStroke = `${style.outlineWidth}px ${style.outlineColor}`;
      } else {
        textbox.style.webkitTextStroke = 'none';
      }

      // Caja contenedora (Bounding Box al 90% del ancho de pantalla: left 5%, right 5%)
      if (boundingBox) {
        boundingBox.style.left = '5%';
        boundingBox.style.right = '5%';
        boundingBox.style.padding = '0';
        boundingBox.style.backgroundColor = 'transparent';
        boundingBox.style.borderRadius = '4px';
        boundingBox.style.top = `${style.posY !== undefined ? style.posY : 50}%`;
        boundingBox.style.bottom = 'auto';
        boundingBox.style.transform = 'translateY(-50%)';
      }
    }
  }

  populateEditorInspector(deck) {
    if (!deck) return;
    const group = deck.groups[this.currentEditorGroupIndex] || deck.groups[0];
    const slide = group?.slides[this.currentEditorSlideIndex] || group?.slides[0];
    const style = this.getSlideEffectiveStyle(deck, slide);

    // Tipografía
    const fontSelect = document.getElementById('ed-font-family');
    if (fontSelect) fontSelect.value = style.fontFamily;

    const colorInput = document.getElementById('ed-font-color');
    const colorHex = document.getElementById('ed-font-color-hex');
    if (colorInput) colorInput.value = style.color.startsWith('#') ? style.color : '#ffffff';
    if (colorHex) colorHex.textContent = colorInput ? colorInput.value.toUpperCase() : '#FFF';

    const sizeNum = document.getElementById('ed-font-size-num');
    const sizeRange = document.getElementById('ed-font-size-range');
    if (sizeNum) sizeNum.value = style.fontSize;
    if (sizeRange) sizeRange.value = style.fontSize;

    const autoSizeSelect = document.getElementById('ed-auto-size');
    if (autoSizeSelect) autoSizeSelect.value = style.autoSize || 'none';

    // Botones de Formato
    document.getElementById('ed-btn-bold')?.classList.toggle('active', style.fontWeight === '700' || style.fontWeight === 'bold');
    document.getElementById('ed-btn-italic')?.classList.toggle('active', style.fontStyle === 'italic');
    document.getElementById('ed-btn-underline')?.classList.toggle('active', style.textDecoration === 'underline');
    document.getElementById('ed-btn-strike')?.classList.toggle('active', style.textDecoration === 'line-through');
    document.getElementById('ed-btn-uppercase')?.classList.toggle('active', style.textTransform === 'uppercase');

    // Alineación Horizontal
    document.querySelectorAll('.ed-align-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-align') === style.textAlign);
    });

    // Posición Vertical
    document.querySelectorAll('.ed-valign-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-valign') === style.verticalAlign);
    });

    // Párrafos y Espaciado
    const lhSelect = document.getElementById('ed-line-height');
    if (lhSelect) lhSelect.value = String(style.lineHeight);

    const lsInput = document.getElementById('ed-letter-spacing');
    if (lsInput) lsInput.value = style.letterSpacing;

    const mlSelect = document.getElementById('ed-max-lines');
    if (mlSelect) mlSelect.value = String(style.maxLines || 0);

    // Contorno
    const outCheck = document.getElementById('ed-outline-enable');
    const outColor = document.getElementById('ed-outline-color');
    const outWidth = document.getElementById('ed-outline-width');
    const valOutWidth = document.getElementById('val-ed-outline-width');
    if (outCheck) outCheck.checked = !!style.outlineEnable;
    if (outColor) outColor.value = style.outlineColor || '#000000';
    if (outWidth) outWidth.value = style.outlineWidth || 2;
    if (valOutWidth) valOutWidth.textContent = `${style.outlineWidth || 2}px`;

    // Sombra
    const shCheck = document.getElementById('ed-shadow-enable');
    const shColor = document.getElementById('ed-shadow-color');
    const shBlur = document.getElementById('ed-shadow-blur');
    const valShBlur = document.getElementById('val-ed-shadow-blur');
    const shOffY = document.getElementById('ed-shadow-offset-y');
    const valShOffY = document.getElementById('val-ed-shadow-offset-y');
    if (shCheck) shCheck.checked = !!style.shadowEnable;
    if (shColor) shColor.value = style.shadowColor.startsWith('#') ? style.shadowColor : '#000000';
    if (shBlur) shBlur.value = style.shadowBlur !== undefined ? style.shadowBlur : 14;
    if (valShBlur) valShBlur.textContent = `${style.shadowBlur || 14}px`;
    if (shOffY) shOffY.value = style.shadowOffsetY !== undefined ? style.shadowOffsetY : 4;
    if (valShOffY) valShOffY.textContent = `${style.shadowOffsetY || 4}px`;

    // Caja de Fondo
    const bgCheck = document.getElementById('ed-bgbox-enable');
    const bgColor = document.getElementById('ed-bgbox-color');
    const bgOpacity = document.getElementById('ed-bgbox-opacity');
    const valBgOpacity = document.getElementById('val-ed-bgbox-opacity');
    const bgPadding = document.getElementById('ed-bgbox-padding');
    const valBgPadding = document.getElementById('val-ed-bgbox-padding');
    const bgRadius = document.getElementById('ed-bgbox-radius');
    const valBgRadius = document.getElementById('val-ed-bgbox-radius');
    if (bgCheck) bgCheck.checked = !!style.bgBoxEnable;
    if (bgColor) bgColor.value = style.bgBoxColor.startsWith('#') ? style.bgBoxColor : '#000000';
    if (bgOpacity) bgOpacity.value = style.bgBoxOpacity || 40;
    if (valBgOpacity) valBgOpacity.textContent = `${style.bgBoxOpacity || 40}%`;
    if (bgPadding) bgPadding.value = style.bgBoxPadding || 20;
    if (valBgPadding) valBgPadding.textContent = `${style.bgBoxPadding || 20}px`;
    if (bgRadius) bgRadius.value = style.bgBoxRadius || 8;
    if (valBgRadius) valBgRadius.textContent = `${style.bgBoxRadius || 8}px`;

    // Plantillas
    const tplSelect = document.getElementById('ed-deck-template');
    if (tplSelect) {
      tplSelect.innerHTML = (store.templates || []).map(t =>
        `<option value="${t.id}" ${t.id === (deck.templateId || store.activeTemplateId) ? 'selected' : ''}>${t.name}</option>`
      ).join('');
    }

    // Categoría
    const catSelect = document.getElementById('ed-deck-category-select');
    if (catSelect) catSelect.value = deck.category || 'Alabanza';
  }

  applyEditorInspectorChanges() {
    if (!this.currentEditorDeckId) return;
    const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
    if (!deck) return;

    const group = deck.groups[this.currentEditorGroupIndex];
    const slide = group?.slides[this.currentEditorSlideIndex];
    if (!slide) return;

    const scope = document.querySelector('input[name="ed-scope"]:checked')?.value || 'all';
    this.currentEditorScope = scope;

    // Recolectar valores actuales
    const fontFamily = document.getElementById('ed-font-family')?.value || 'Inter, sans-serif';
    const color = document.getElementById('ed-font-color')?.value || '#ffffff';
    const fontSize = parseInt(document.getElementById('ed-font-size-num')?.value || 56);
    const autoSize = document.getElementById('ed-auto-size')?.value || 'none';
    const fontWeight = document.getElementById('ed-btn-bold')?.classList.contains('active') ? '700' : '400';
    const fontStyle = document.getElementById('ed-btn-italic')?.classList.contains('active') ? 'italic' : 'normal';
    const textDecoration = document.getElementById('ed-btn-underline')?.classList.contains('active')
      ? 'underline'
      : (document.getElementById('ed-btn-strike')?.classList.contains('active') ? 'line-through' : 'none');
    const textTransform = document.getElementById('ed-btn-uppercase')?.classList.contains('active') ? 'uppercase' : 'none';

    const activeAlignBtn = document.querySelector('.ed-align-btn.active');
    const textAlign = activeAlignBtn ? activeAlignBtn.getAttribute('data-align') : 'center';

    const activeValignBtn = document.querySelector('.ed-valign-btn.active');
    const verticalAlign = activeValignBtn ? activeValignBtn.getAttribute('data-valign') : 'center';

    const lineHeight = parseFloat(document.getElementById('ed-line-height')?.value || 1.25);
    const letterSpacing = parseFloat(document.getElementById('ed-letter-spacing')?.value || 0);
    const maxLines = parseInt(document.getElementById('ed-max-lines')?.value || 0);

    const outlineEnable = !!document.getElementById('ed-outline-enable')?.checked;
    const outlineColor = document.getElementById('ed-outline-color')?.value || '#000000';
    const outlineWidth = parseInt(document.getElementById('ed-outline-width')?.value || 2);

    const shadowEnable = !!document.getElementById('ed-shadow-enable')?.checked;
    const shadowColor = document.getElementById('ed-shadow-color')?.value || 'rgba(0,0,0,0.9)';
    const shadowBlur = parseInt(document.getElementById('ed-shadow-blur')?.value || 14);
    const shadowOffsetY = parseInt(document.getElementById('ed-shadow-offset-y')?.value || 4);

    const bgBoxEnable = !!document.getElementById('ed-bgbox-enable')?.checked;
    const bgBoxColor = document.getElementById('ed-bgbox-color')?.value || '#000000';
    const bgBoxOpacity = parseInt(document.getElementById('ed-bgbox-opacity')?.value || 40);
    const bgBoxPadding = parseInt(document.getElementById('ed-bgbox-padding')?.value || 20);
    const bgBoxRadius = parseInt(document.getElementById('ed-bgbox-radius')?.value || 8);

    const updatedStyle = {
      fontFamily,
      color,
      fontSize,
      autoSize,
      fontWeight,
      fontStyle,
      textDecoration,
      textTransform,
      textAlign,
      verticalAlign,
      lineHeight,
      letterSpacing,
      maxLines,
      outlineEnable,
      outlineColor,
      outlineWidth,
      shadowEnable,
      shadowColor,
      shadowBlur,
      shadowOffsetY,
      bgBoxEnable,
      bgBoxColor,
      bgBoxOpacity,
      bgBoxPadding,
      bgBoxRadius
    };

    if (scope === 'all') {
      store.updateDeckStyle(deck.id, updatedStyle);
    } else {
      slide.style = { ...(slide.style || {}), ...updatedStyle };
      if (store.state.liveSlideId === slide.id) {
        store.state.activeTemplate = store.buildEffectiveTemplateForSlide(deck, slide);
      }
      store.notify();
    }

    // Actualizar hex y labels
    const colorHex = document.getElementById('ed-font-color-hex');
    if (colorHex) colorHex.textContent = color.toUpperCase();
    const valOut = document.getElementById('val-ed-outline-width');
    if (valOut) valOut.textContent = `${outlineWidth}px`;
    const valBlur = document.getElementById('val-ed-shadow-blur');
    if (valBlur) valBlur.textContent = `${shadowBlur}px`;
    const valOffY = document.getElementById('val-ed-shadow-offset-y');
    if (valOffY) valOffY.textContent = `${shadowOffsetY}px`;
    const valBgOp = document.getElementById('val-ed-bgbox-opacity');
    if (valBgOp) valBgOp.textContent = `${bgBoxOpacity}%`;
    const valBgPad = document.getElementById('val-ed-bgbox-padding');
    if (valBgPad) valBgPad.textContent = `${bgBoxPadding}px`;
    const valBgRad = document.getElementById('val-ed-bgbox-radius');
    if (valBgRad) valBgRad.textContent = `${bgBoxRadius}px`;

    // Re-renderizar lienzo y actualizar estilos de miniaturas in-place
    this.renderEditorCenterCanvas(deck);
    if (!this.updateEditorSlidesListStylesInPlace(deck)) {
      this.renderEditorSlidesList(deck);
    }
  }

  renderEditorLyricsDiff() {
    const diffContainer = document.getElementById('editor-lyrics-diff');
    const textarea = document.getElementById('editor-lyrics-textarea');
    if (!diffContainer || !textarea) return;

    const currentText = textarea.value || '';
    const currentLines = currentText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const original = this.originalEditLines || [];

    if (original.length === 0) {
      diffContainer.innerHTML = currentLines.map(l =>
        `<div style="color: #4ade80; padding: 2px 0;">+ ${this.escapeHtml(l)}</div>`
      ).join('');
      return;
    }

    const currentSet = new Set(currentLines);
    const origSet = new Set(original);

    let html = '';
    currentLines.forEach(l => {
      if (origSet.has(l)) {
        html += `<div style="color: #94a3b8; padding: 2px 0;">  ${this.escapeHtml(l)}</div>`;
      } else {
        html += `<div style="color: #4ade80; font-weight: 700; background: rgba(74, 222, 128, 0.1); padding: 2px 6px; border-radius: 3px;">+ ${this.escapeHtml(l)} (NUEVA)</div>`;
      }
    });

    original.forEach(l => {
      if (!currentSet.has(l)) {
        html += `<div style="color: #f87171; text-decoration: line-through; background: rgba(239, 68, 68, 0.12); padding: 2px 6px; border-radius: 3px;">- ${this.escapeHtml(l)} (SE BORRA)</div>`;
      }
    });

    diffContainer.innerHTML = html;
  }

  initFullScreenEditorEvents() {
    if (this.fullScreenEditorInitialized) return;
    this.fullScreenEditorInitialized = true;

    // 1. Escritura directa en Lienzo (WYSIWYG en vivo)
    const textbox = document.getElementById('editor-canvas-textbox');
    textbox?.addEventListener('input', () => {
      const text = textbox.innerText;
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (deck && deck.groups && deck.groups[this.currentEditorGroupIndex]?.slides[this.currentEditorSlideIndex]) {
        deck.groups[this.currentEditorGroupIndex].slides[this.currentEditorSlideIndex].text = text;
        const activeThumb = document.querySelector(`.editor-slide-thumb-card[data-gidx="${this.currentEditorGroupIndex}"][data-sidx="${this.currentEditorSlideIndex}"] .editor-slide-thumb-text`);
        if (activeThumb) {
          activeThumb.innerHTML = text ? this.escapeHtml(text).replace(/\n/g, '<br/>') : '<em style="opacity:0.4;">[Vacía]</em>';
        }

        if (store.state.liveSlideId === deck.groups[this.currentEditorGroupIndex].slides[this.currentEditorSlideIndex].id) {
          store.state.liveText = text;
          store.notify();
        }
      }
    });

    // 2. Guardar y Salir
    const saveAndClose = () => {
      this.closeFullScreenSongEditor();
      this.showToast("Cambios guardados exitosamente.", "success");
    };

    document.getElementById('btn-editor-save')?.addEventListener('click', saveAndClose);
    document.getElementById('btn-editor-quick-save')?.addEventListener('click', saveAndClose);
    document.getElementById('btn-editor-close')?.addEventListener('click', () => {
      this.closeFullScreenSongEditor();
    });

    // 3. Sub-Pestañas del Editor (Lienzo vs Texto Completo)
    document.querySelectorAll('#view-full-editor .editor-sub-tab').forEach(tabBtn => {
      tabBtn.addEventListener('click', () => {
        document.querySelectorAll('#view-full-editor .editor-sub-tab').forEach(b => b.classList.remove('active'));
        tabBtn.classList.add('active');
        const tab = tabBtn.getAttribute('data-ed-tab');
        this.currentEditorSubTab = tab;

        const canvasMode = document.getElementById('editor-view-canvas-mode');
        const lyricsMode = document.getElementById('editor-view-lyrics-mode');
        const deck = store.decks.find(d => d.id === this.currentEditorDeckId);

        if (tab === 'lyrics') {
          if (canvasMode) canvasMode.style.display = 'none';
          if (lyricsMode) lyricsMode.style.display = 'block';

          // Cargar texto completo
          const textarea = document.getElementById('editor-lyrics-textarea');
          if (textarea && deck) {
            const fullText = (deck.groups || [])
              .map(g => `${g.name}:\n` + (g.slides || []).map(s => (s.text || '').replace(/<br\s*\/?>/gi, '\n')).join('\n\n'))
              .join('\n\n');
            textarea.value = fullText;
            this.originalEditLines = fullText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
            this.renderEditorLyricsDiff();
          }
        } else {
          if (canvasMode) canvasMode.style.display = 'flex';
          if (lyricsMode) lyricsMode.style.display = 'none';
          if (deck) {
            this.renderEditorSlidesList(deck);
            this.renderEditorCenterCanvas(deck);
          }
        }
      });
    });

    // Letras textarea input
    document.getElementById('editor-lyrics-textarea')?.addEventListener('input', (e) => {
      this.renderEditorLyricsDiff();
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (deck) {
        const parsedGroups = parseAndSplitText(e.target.value || '');
        if (parsedGroups && parsedGroups.length > 0) {
          deck.groups = parsedGroups;
          this.renderEditorHeader(deck);
          this.renderEditorSlidesList(deck);
        }
      }
    });

    // 4. Navegación entre filminas
    document.getElementById('btn-editor-prev-slide')?.addEventListener('click', () => {
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (!deck) return;
      if (this.currentEditorSlideIndex > 0) {
        this.selectEditorSlide(this.currentEditorGroupIndex, this.currentEditorSlideIndex - 1);
      } else if (this.currentEditorGroupIndex > 0) {
        const prevGroup = deck.groups[this.currentEditorGroupIndex - 1];
        this.selectEditorSlide(this.currentEditorGroupIndex - 1, (prevGroup.slides?.length || 1) - 1);
      }
    });

    document.getElementById('btn-editor-next-slide')?.addEventListener('click', () => {
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (!deck) return;
      const curGroup = deck.groups[this.currentEditorGroupIndex];
      if (this.currentEditorSlideIndex < (curGroup.slides?.length || 1) - 1) {
        this.selectEditorSlide(this.currentEditorGroupIndex, this.currentEditorSlideIndex + 1);
      } else if (this.currentEditorGroupIndex < (deck.groups?.length || 1) - 1) {
        this.selectEditorSlide(this.currentEditorGroupIndex + 1, 0);
      }
    });

    // 5. Botones de acción de filmina
    const handleAddSlide = () => {
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (!deck) return;
      const res = store.addSlideToDeck(deck.id, this.currentEditorGroupIndex, "Nueva diapositiva");
      if (res) {
        this.selectEditorSlide(res.groupIndex, res.slideIndex);
      }
    };
    document.getElementById('btn-editor-add-slide')?.addEventListener('click', handleAddSlide);
    document.getElementById('btn-editor-add-slide-top')?.addEventListener('click', handleAddSlide);

    document.getElementById('btn-editor-dup-slide')?.addEventListener('click', () => {
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (!deck) return;
      store.duplicateSlide(deck.id, this.currentEditorGroupIndex, this.currentEditorSlideIndex);
      this.selectEditorSlide(this.currentEditorGroupIndex, this.currentEditorSlideIndex + 1);
    });

    document.getElementById('btn-editor-del-slide')?.addEventListener('click', () => {
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (!deck) return;
      store.deleteSlide(deck.id, this.currentEditorGroupIndex, this.currentEditorSlideIndex);
      this.selectEditorSlide(0, 0);
    });

    document.getElementById('btn-editor-split-slide')?.addEventListener('click', () => {
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (!deck) return;
      const group = deck.groups[this.currentEditorGroupIndex];
      const slide = group?.slides[this.currentEditorSlideIndex];
      if (!slide || !slide.text) return;

      const lines = slide.text.split('\n');
      if (lines.length <= 1) {
        this.showToast("La diapositiva contiene una sola línea, no es necesario dividir.", "info");
        return;
      }
      const mid = Math.ceil(lines.length / 2);
      const text1 = lines.slice(0, mid).join('\n');
      const text2 = lines.slice(mid).join('\n');

      slide.text = text1;
      group.slides.splice(this.currentEditorSlideIndex + 1, 0, {
        id: `slide-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        text: text2,
        isLowerThird: slide.isLowerThird || false
      });
      store.notify();
      this.selectEditorSlide(this.currentEditorGroupIndex, this.currentEditorSlideIndex + 1);
    });

    // 6. Cambio de sección de filmina
    document.getElementById('select-editor-current-section')?.addEventListener('change', (e) => {
      const val = e.target.value;
      const [badge, defaultName] = val.split('|');
      const nameInput = document.getElementById('input-editor-section-name');
      const name = nameInput?.value.trim() || defaultName;
      store.setGroupSection(this.currentEditorDeckId, this.currentEditorGroupIndex, name, badge);
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (deck) {
        this.renderEditorSlidesList(deck);
      }
    });

    document.getElementById('input-editor-section-name')?.addEventListener('blur', (e) => {
      const name = e.target.value.trim();
      if (!name) return;
      const secSelect = document.getElementById('select-editor-current-section');
      const badge = secSelect ? secSelect.value.split('|')[0] : 'badge-verse';
      store.setGroupSection(this.currentEditorDeckId, this.currentEditorGroupIndex, name, badge);
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (deck) {
        this.renderEditorSlidesList(deck);
      }
    });

    // 7. Inspector de Estilos: inputs y sliders
    const inspectorInputs = [
      'ed-font-family', 'ed-font-color', 'ed-font-size-num', 'ed-font-size-range', 'ed-auto-size',
      'ed-line-height', 'ed-letter-spacing', 'ed-max-lines',
      'ed-outline-enable', 'ed-outline-color', 'ed-outline-width',
      'ed-shadow-enable', 'ed-shadow-color', 'ed-shadow-blur', 'ed-shadow-offset-y',
      'ed-bgbox-enable', 'ed-bgbox-color', 'ed-bgbox-opacity', 'ed-bgbox-padding', 'ed-bgbox-radius'
    ];

    inspectorInputs.forEach(id => {
      const el = document.getElementById(id);
      el?.addEventListener('input', () => {
        // Sincronizar font size num y range
        if (id === 'ed-font-size-range') {
          const num = document.getElementById('ed-font-size-num');
          if (num) num.value = el.value;
        } else if (id === 'ed-font-size-num') {
          const range = document.getElementById('ed-font-size-range');
          if (range) range.value = el.value;
        }
        this.applyEditorInspectorChanges();
      });
      el?.addEventListener('change', () => this.applyEditorInspectorChanges());
    });

    // Radios de alcance (Toda la Canción vs Solo esta Filmina)
    document.querySelectorAll('input[name="ed-scope"]').forEach(radio => {
      radio.addEventListener('change', () => {
        this.currentEditorScope = radio.value;
        const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
        if (deck) this.populateEditorInspector(deck);
      });
    });

    // Botones de formato rápido (Negrita, Cursiva, Subrayado, Tachado, Mayúsculas)
    ['ed-btn-bold', 'ed-btn-italic', 'ed-btn-underline', 'ed-btn-strike', 'ed-btn-uppercase'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', (e) => {
        const btn = e.currentTarget;
        if (id === 'ed-btn-underline' && !btn.classList.contains('active')) {
          document.getElementById('ed-btn-strike')?.classList.remove('active');
        } else if (id === 'ed-btn-strike' && !btn.classList.contains('active')) {
          document.getElementById('ed-btn-underline')?.classList.remove('active');
        }
        btn.classList.toggle('active');
        this.applyEditorInspectorChanges();
      });
    });

    // Botones de Re-dividir / Reflow de Filminas
    const handleEditorReflow = () => {
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (!deck) return;
      const maxLinesSelect = document.getElementById('ed-max-lines');
      let maxLines = parseInt(maxLinesSelect?.value || 0);
      if (!maxLines || maxLines <= 0) {
        maxLines = 4;
        if (maxLinesSelect) maxLinesSelect.value = '4';
      }
      store.reflowDeckSlides(deck.id, maxLines);
      this.selectEditorSlide(0, 0);
      this.renderEditorHeader(deck);
      this.showToast(`Filminas re-divididas a máximo ${maxLines} líneas por diapositiva.`, "success");
    };
    document.getElementById('btn-editor-reflow')?.addEventListener('click', handleEditorReflow);
    document.getElementById('btn-ed-apply-reflow')?.addEventListener('click', handleEditorReflow);

    // Controles de Zoom del Lienzo Central
    const applyCanvasZoom = (zoomPct) => {
      this.currentEditorZoom = Math.max(50, Math.min(150, zoomPct));
      const viewport = document.getElementById('editor-canvas-viewport');
      const zoomLabel = document.getElementById('label-editor-canvas-zoom');
      if (viewport) {
        viewport.style.transform = `scale(${this.currentEditorZoom / 100})`;
        viewport.style.transformOrigin = 'center center';
      }
      if (zoomLabel) {
        zoomLabel.textContent = `${this.currentEditorZoom}%`;
      }
    };
    document.getElementById('btn-editor-zoom-out')?.addEventListener('click', () => {
      applyCanvasZoom((this.currentEditorZoom || 100) - 10);
    });
    document.getElementById('btn-editor-zoom-in')?.addEventListener('click', () => {
      applyCanvasZoom((this.currentEditorZoom || 100) + 10);
    });
    document.getElementById('btn-editor-zoom-fit')?.addEventListener('click', () => {
      applyCanvasZoom(100);
    });

    // Botones de alineación horizontal
    document.querySelectorAll('.ed-align-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('.ed-align-btn').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this.applyEditorInspectorChanges();
      });
    });

    // Botones de alineación vertical
    document.querySelectorAll('.ed-valign-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('.ed-valign-btn').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this.applyEditorInspectorChanges();
      });
    });

    // Pestañas del Inspector (Textbox vs Diapositiva)
    document.querySelectorAll('.editor-insp-tab').forEach(tabBtn => {
      tabBtn.addEventListener('click', () => {
        document.querySelectorAll('.editor-insp-tab').forEach(b => b.classList.remove('active'));
        tabBtn.classList.add('active');
        const tab = tabBtn.getAttribute('data-insp-tab');
        document.querySelectorAll('.insp-panel').forEach(p => p.classList.remove('active'));
        if (tab === 'textbox') {
          document.getElementById('insp-panel-textbox')?.classList.add('active');
        } else {
          document.getElementById('insp-panel-item')?.classList.add('active');
        }
      });
    });

    // Acordeones colapsables
    document.querySelectorAll('.insp-accordion-header').forEach(header => {
      header.addEventListener('click', () => {
        header.closest('.insp-accordion')?.classList.toggle('open');
      });
    });

    // Aplicar plantilla preset
    document.getElementById('btn-ed-apply-template')?.addEventListener('click', () => {
      const tplId = document.getElementById('ed-deck-template')?.value;
      const tpl = store.templates.find(t => t.id === tplId);
      if (tpl && this.currentEditorDeckId) {
        const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
        if (deck) {
          deck.templateId = tpl.id;
          deck.style = { ...(deck.style || {}), ...tpl };
          store.notify();
          this.renderEditorCenterCanvas(deck);
          this.renderEditorSlidesList(deck);
          this.populateEditorInspector(deck);
          this.showToast(`Plantilla "${tpl.name}" aplicada a la canción.`, "success");
        }
      }
    });

    // Categoría de la canción
    document.getElementById('ed-deck-category-select')?.addEventListener('change', (e) => {
      const deck = store.decks.find(d => d.id === this.currentEditorDeckId);
      if (deck) {
        deck.category = e.target.value;
        store.notify();
        this.renderEditorHeader(deck);
      }
    });

    // Slider de zoom de miniaturas
    document.getElementById('input-editor-thumb-size')?.addEventListener('input', (e) => {
      const val = e.target.value;
      const listEl = document.getElementById('editor-slides-list');
      if (listEl) {
        listEl.style.setProperty('--thumb-size', `${val}px`);
      }
    });

    // Atajos de teclado en el editor
    document.addEventListener('keydown', (e) => {
      const appEl = document.getElementById('app');
      if (!appEl || !appEl.classList.contains('edit-mode-active')) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeFullScreenSongEditor();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        this.saveCurrentEditorCanvasText();
        this.showToast("Cambios guardados correctamente.", "success");
      }
    });
  }

  renderSongEditDiff() {
    const diffPanel = document.getElementById('song-edit-diff-panel');
    const diffList = document.getElementById('song-edit-diff-list');
    const badgeKept = document.getElementById('badge-diff-kept');
    const badgeDeleted = document.getElementById('badge-diff-deleted');

    if (!diffPanel || !diffList) return;

    const rawText = this.inputShowText?.value || '';
    const currentLinesWithMeta = rawText
      .split(/\r?\n/)
      .map((line, rawIdx) => ({ text: line.trim(), rawIdx }))
      .filter(item => item.text.length > 0);

    const baseline = (Array.isArray(this.originalEditLines) && this.originalEditLines.length > 0)
      ? this.originalEditLines
      : currentLinesWithMeta.map(item => item.text);

    if (currentLinesWithMeta.length === 0 && baseline.length === 0) {
      diffPanel.style.display = 'none';
      diffList.innerHTML = '';
      return;
    }

    diffPanel.style.display = 'flex';

    // Count remaining occurrences from current lines to detect which baseline lines were deleted
    const remainingPool = [...currentLinesWithMeta.map(i => i.text)];
    const diffItems = [];
    let keptCount = 0;
    let deletedCount = 0;

    if (Array.isArray(this.originalEditLines) && this.originalEditLines.length > 0) {
      // Show current lines + any deleted original lines in order
      const usedCurrentIndices = new Set();
      this.originalEditLines.forEach((origLine) => {
        const matchIdx = currentLinesWithMeta.findIndex((c, idx) => !usedCurrentIndices.has(idx) && c.text === origLine);
        if (matchIdx !== -1) {
          usedCurrentIndices.add(matchIdx);
          keptCount++;
          diffItems.push({
            status: 'kept',
            text: origLine,
            rawIdx: currentLinesWithMeta[matchIdx].rawIdx
          });
        } else {
          deletedCount++;
          diffItems.push({
            status: 'deleted',
            text: origLine
          });
        }
      });

      // Also include newly added lines
      currentLinesWithMeta.forEach((c, idx) => {
        if (!usedCurrentIndices.has(idx)) {
          keptCount++;
          diffItems.push({
            status: 'kept',
            isNew: true,
            text: c.text,
            rawIdx: c.rawIdx
          });
        }
      });
    } else {
      // Creating a new song: establish baseline on first non-empty paste/edit or show active lines with delete button
      currentLinesWithMeta.forEach(c => {
        keptCount++;
        diffItems.push({
          status: 'kept',
          text: c.text,
          rawIdx: c.rawIdx
        });
      });
    }

    if (badgeKept) badgeKept.textContent = `✓ ${keptCount} se conservan`;
    if (badgeDeleted) badgeDeleted.innerHTML = `${iconSvg('trash-2', { size: 11 })} ${deletedCount} se borran`;

    diffList.innerHTML = diffItems.map((item, idx) => {
      const safeText = item.text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (item.status === 'deleted') {
        return `
          <div class="diff-line-item deleted">
            <span class="diff-status-tag">SE BORRA</span>
            <span class="diff-line-text" title="${safeText}">${safeText}</span>
            <button type="button" class="btn-restore-line" data-restore-idx="${idx}" title="Restaurar esta línea al texto">↩ Restaurar</button>
          </div>
        `;
      }
      return `
        <div class="diff-line-item kept">
          <span class="diff-status-tag">${item.isNew ? 'NUEVO' : 'QUEDA'}</span>
          <span class="diff-line-text" title="${safeText}">${safeText}</span>
          <button type="button" class="btn-delete-line" data-raw-line-idx="${item.rawIdx}" title="Borrar esta línea de la canción">${iconSvg('trash-2', { size: 11 })} Borrar</button>
        </div>
      `;
    }).join('');

    diffList.querySelectorAll('.btn-delete-line').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const rawIdx = parseInt(btn.getAttribute('data-raw-line-idx'));
        if (isNaN(rawIdx) || !this.inputShowText) return;
        if (!this.originalEditLines || this.originalEditLines.length === 0) {
          this.originalEditLines = this.inputShowText.value
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(Boolean);
        }
        const allLines = this.inputShowText.value.split(/\r?\n/);
        allLines.splice(rawIdx, 1);
        this.inputShowText.value = allLines.join('\n');
        this.renderSongEditDiff();
      });
    });

    diffList.querySelectorAll('.btn-restore-line').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const itemIdx = parseInt(btn.getAttribute('data-restore-idx'));
        const item = diffItems[itemIdx];
        if (!item || !this.inputShowText) return;
        const cur = this.inputShowText.value.trim();
        this.inputShowText.value = cur ? `${cur}\n${item.text}` : item.text;
        this.renderSongEditDiff();
      });
    });
  }

  renderSlideEditDiff() {
    const previewEl = document.getElementById('slide-edit-diff-preview');
    if (!previewEl || !this.inputEditSlideText) return;

    const currentLines = this.inputEditSlideText.value
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    const origLines = Array.isArray(this.originalSlideEditLines) ? this.originalSlideEditLines : [];

    if (origLines.length === 0 && currentLines.length === 0) {
      previewEl.style.display = 'none';
      return;
    }

    previewEl.style.display = 'flex';
    const used = new Set();
    const rows = [];

    origLines.forEach(orig => {
      const mIdx = currentLines.findIndex((c, idx) => !used.has(idx) && c === orig);
      if (mIdx !== -1) {
        used.add(mIdx);
        rows.push({ status: 'kept', text: orig });
      } else {
        rows.push({ status: 'deleted', text: orig });
      }
    });

    currentLines.forEach((c, idx) => {
      if (!used.has(idx)) {
        rows.push({ status: 'kept', isNew: true, text: c });
      }
    });

    previewEl.innerHTML = rows.map(r => {
      const safe = r.text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (r.status === 'deleted') {
        return `<div class="diff-line-item deleted"><span class="diff-status-tag">SE BORRA</span><span class="diff-line-text">${safe}</span></div>`;
      }
      return `<div class="diff-line-item kept"><span class="diff-status-tag">${r.isNew ? 'NUEVO' : 'QUEDA'}</span><span class="diff-line-text">${safe}</span></div>`;
    }).join('');
  }

  async initMediaCacheHydration() {
    try {
      const thumbMap = await MediaCache.getAllThumbnailsMap();
      this._cachedThumbMap = thumbMap;
      if (thumbMap && thumbMap.size > 0) {
        store.hydrateMediaThumbnailsBatch(thumbMap);
      }
    } catch (err) {
      console.warn("Error hidratando caché de miniaturas:", err);
    } finally {
      this._mediaCacheHydrated = true;
    }
  }

  async initPhysicalFoldersSync() {
    if (!window.electronAPI) return;

    if (window.electronAPI.onPhysicalFolderUpdated) {
      window.electronAPI.onPhysicalFolderUpdated(async (payload) => {
        const folderPath = payload?.path || payload?.folderPath;
        const folderName = payload?.name || payload?.folderName;
        if (folderPath) {
          // Carpeta/unidad no disponible: conservar biblioteca y cola, solo marcar sin conexión
          if (payload.available === false) {
            store.setPhysicalFolderAvailability(folderPath, false);
            return;
          }
          store.syncPhysicalFolderItems(folderPath, folderName, payload.files || []);
          const thumbMap = this._cachedThumbMap || await MediaCache.getAllThumbnailsMap();
          store.hydrateMediaThumbnailsBatch(thumbMap);
        }
      });
    }

    const savedFolders = store.state.physicalMediaFolders || [];
    if (savedFolders.length > 0 && window.electronAPI.syncPhysicalFolders) {
      try {
        const paths = savedFolders.map(f => f.path).filter(p => p && !p.startsWith('local-dir://'));
        if (paths.length > 0) {
          const synced = await window.electronAPI.syncPhysicalFolders(paths);
          const syncedList = Array.isArray(synced) ? synced : Object.values(synced || {});
          let anySynced = false;
          syncedList.forEach(folderData => {
            const fPath = folderData?.path || folderData?.folderPath;
            const fName = folderData?.name || folderData?.folderName;
            if (fPath) {
              if (folderData.exists === false || folderData.available === false) {
                store.setPhysicalFolderAvailability(fPath, false, false);
              } else {
                store.syncPhysicalFolderItems(fPath, fName, folderData.files || [], false);
              }
              anySynced = true;
            }
          });
          if (this._mediaThumbHydrationPromise) {
            await this._mediaThumbHydrationPromise;
          }
          if (this._cachedThumbMap && this._cachedThumbMap.size > 0) {
            store.hydrateMediaThumbnailsBatch(this._cachedThumbMap);
          }
          if (anySynced) {
            store.notify();
          }
        }
      } catch (err) {
        console.warn("Error al sincronizar carpetas físicas al iniciar:", err);
      }
    }
  }

  async handleAddPhysicalFolder() {
    if (window.electronAPI && window.electronAPI.selectPhysicalFolder) {
      try {
        const res = await window.electronAPI.selectPhysicalFolder();
        const folderPath = res?.path || res?.folderPath;
        const folderName = res?.name || res?.folderName;
        if (folderPath) {
          store.addPhysicalMediaFolder(folderPath, folderName, res.files || []);
          this.selectedMediaFolder = `phys:${folderPath}`;
          const mediaTabBtn = document.querySelector('.res-tab[data-res="media"]');
          if (mediaTabBtn && !mediaTabBtn.classList.contains('active')) {
            mediaTabBtn.click();
          }
          this.showToast(`Carpeta física "${folderName}" vinculada en tiempo real.`, "success");
        }
      } catch (err) {
        console.warn("Error al vincular carpeta física:", err);
      }
    } else {
      document.getElementById('input-physical-folder-fallback')?.click();
    }
  }

  showToast(message, type = 'info') {
    if (!message) return;
    const container = document.getElementById('app-toast-container');
    if (!container) return;

    // Quitar emojis iniciales si los hubiera
    const cleanMsg = String(message).replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{2700}-\u{27BF}\s]+/u, '').trim();

    let iconName = 'info';
    let iconColor = 'var(--accent-blue)';
    if (type === 'warn' || type === 'error') {
      iconName = 'alert-triangle';
      iconColor = 'var(--accent-gold)';
    } else if (type === 'success') {
      iconName = 'check-circle-2';
      iconColor = 'var(--accent-green)';
    }

    const toast = document.createElement('div');
    toast.className = `app-toast ${type === 'warn' ? 'toast-warn' : (type === 'success' ? 'toast-success' : '')}`;
    toast.style.display = 'inline-flex';
    toast.style.alignItems = 'center';
    toast.style.gap = '8px';
    toast.innerHTML = `${iconSvg(iconName, { size: 16, color: iconColor })} <span>${cleanMsg}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 3200);
  }

  ensureModalInteractive(modalEl, focusTargetEl = null) {
    // Clear any residual drag/resizer lock on body
    if (document.body) {
      document.body.style.userSelect = '';
      document.body.style.pointerEvents = '';
      document.body.style.cursor = '';
    }

    // Restore OS/Electron webContents focus if stolen by secondary window or native dialog
    try {
      if (window.electronAPI && typeof window.electronAPI.focusMainWindow === 'function') {
        window.electronAPI.focusMainWindow();
      }
      window.focus();
    } catch (e) { }

    if (modalEl) {
      modalEl.style.pointerEvents = 'auto';
      const card = modalEl.querySelector('.modal-card');
      if (card) card.style.pointerEvents = 'auto';
    }

    if (focusTargetEl) {
      requestAnimationFrame(() => {
        try {
          focusTargetEl.disabled = false;
          focusTargetEl.readOnly = false;
          focusTargetEl.focus();
        } catch (e) { }
        setTimeout(() => {
          try {
            if (document.activeElement !== focusTargetEl && modalEl?.classList.contains('open')) {
              focusTargetEl.focus();
            }
          } catch (e) { }
        }, 45);
      });
    }
  }

  openEditSlideModal(target) {
    if (!target) return;
    this.pendingEditSlideTarget = target;
    const modal = document.getElementById('modal-edit-slide');
    const lblTarget = document.getElementById('lbl-edit-slide-target');
    const inputArea = document.getElementById('input-edit-slide-text');
    const inputSec = document.getElementById('input-edit-slide-section');

    const cleanSlideText = (target.text || '').replace(/<br\s*\/?>/gi, '\n');
    this.originalSlideEditLines = cleanSlideText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    if (lblTarget) lblTarget.textContent = target.name || 'Diapositiva';
    if (inputArea) inputArea.value = cleanSlideText;
    this.renderSlideEditDiff();

    if (inputSec) {
      const activeDeck = store.decks.find(d => d.id === target.deckId) || store.activeDeck;
      const group = activeDeck?.groups[target.groupIndex];
      if (group) {
        const matchingOpt = Array.from(inputSec.options).find(opt => opt.value.startsWith(group.badge) || opt.value.endsWith(`|${group.name}`));
        if (matchingOpt) {
          inputSec.value = matchingOpt.value;
        } else {
          inputSec.value = "badge-verse|Verso";
        }
      }
    }

    const radioBase = document.querySelector('input[name="edit-slide-scope"][value="base"]');
    if (radioBase) radioBase.checked = true;

    if (modal) {
      modal.classList.add('open');
      this.ensureModalInteractive(modal, inputArea);
    }
  }

  openSectionPickerModal(target) {
    if (!target) return;
    this.pendingSectionPickerTarget = target;

    if (this.lblSectionPickerTarget) {
      this.lblSectionPickerTarget.textContent = `Filmina #${target.slideIndex + 1} • Sección actual: "${target.currentName || 'Estrofa'}"`;
    }

    if (this.inputCustomSectionName) {
      this.inputCustomSectionName.value = target.currentName || '';
    }

    if (this.wrapperSectionSplitAction) {
      this.wrapperSectionSplitAction.style.display = target.canSplit ? 'block' : 'none';
    }

    if (this.modalSectionPicker) {
      this.modalSectionPicker.classList.add('open');
      this.ensureModalInteractive(this.modalSectionPicker, this.inputCustomSectionName);
    }
  }

  closeSectionPickerModal() {
    if (this.modalSectionPicker) {
      this.modalSectionPicker.classList.remove('open');
    }
    this.pendingSectionPickerTarget = null;
  }

  navigateToSection(groupIndex, focusOnly = false) {
    const activeDeck = store.activeDeck;
    if (!activeDeck || !activeDeck.groups[groupIndex]) return;

    const targetCard = this.slideGroupsWrapper?.querySelector(`.slide-card[data-gidx="${groupIndex}"][data-sidx="0"]`);
    if (targetCard) {
      targetCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      targetCard.classList.remove('section-target-highlight');
      void targetCard.offsetWidth; // trigger reflow
      targetCard.classList.add('section-target-highlight');
      setTimeout(() => targetCard.classList.remove('section-target-highlight'), 1200);
    }

    if (!focusOnly) {
      store.setLiveSlide(groupIndex, 0);
    }
  }

  closeAllModals() {
    this.hideContextMenu();
    document.querySelectorAll('.modal-overlay').forEach(modal => {
      if (modal.getAttribute('data-blocking') === 'true') return;
      modal.classList.remove('open');
    });
  }

  initModalBackdropListeners() {
    document.querySelectorAll('.modal-overlay').forEach(modal => {
      // Regla de usuario: Al hacer click fuera de la ventana modal sea cual sea, NO debe cerrarse.
      // Las ventanas modales solo se cierran con sus botones explícitos de cancelar / cerrar o tecla Esc.
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          e.preventDefault();
          e.stopPropagation();
        }
      });

      const card = modal.querySelector('.modal-card');
      if (card) {
        card.addEventListener('click', (e) => {
          e.stopPropagation();
        });
      }
    });
  }

  initUniversalInputFocusHandler() {
    // Garantiza que cualquier clic sobre textboxes, inputs, selects o áreas editables tome foco de inmediato
    const focusElementIfApplicable = (target) => {
      if (!target) return;
      const el = target.closest('input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]');
      if (el && !el.disabled && !el.readOnly) {
        el.style.pointerEvents = 'auto';
        if (document.activeElement !== el) {
          try { el.focus(); } catch (err) { }
        }
        setTimeout(() => {
          if (document.activeElement !== el && !el.disabled && !el.readOnly) {
            try { el.focus(); } catch (err) { }
          }
        }, 0);
      }
    };

    document.addEventListener('pointerdown', (e) => {
      focusElementIfApplicable(e.target);
    }, true);

    document.addEventListener('click', (e) => {
      focusElementIfApplicable(e.target);
    }, true);
  }

  hideContextMenu() {
    const menu = document.getElementById('custom-context-menu');
    if (menu) menu.style.display = 'none';
    this.contextTarget = null;
  }

  executeDeleteTarget(target) {
    if (!target) return;
    this.hideContextMenu();

    if (target.type === 'slide') {
      if (confirm(`¿Estás seguro de que deseas eliminar la diapositiva "${target.name}"?`)) {
        store.deleteSlide(target.deckId, target.groupIndex, target.slideIndex);
        this.contextTarget = null;
      }
    } else if (target.type === 'deck' || target.type === 'project-item') {
      if (confirm(`¿Estás seguro de que deseas eliminar la canción/lectura "${target.name}" permanentemente de la biblioteca base?`)) {
        store.deleteDeck(target.id);
        this.contextTarget = null;
      }
    } else if (target.type === 'media') {
      if (confirm(`¿Estás seguro de que deseas eliminar el recurso multimedia "${target.name}"?`)) {
        store.deleteMediaItem(target.id);
        this.contextTarget = null;
      }
    } else if (target.type === 'combination') {
      this.handleDeleteCombination(target.id);
      this.contextTarget = null;
    } else if (target.type === 'bible') {
      if (confirm(`¿Estás seguro de que deseas eliminar la Biblia "${target.name}"?`)) {
        deleteCustomBible(target.id);
        if (this.selectedBibleVersion === target.id) {
          this.selectedBibleVersion = 'RVR1960';
        }
        this.renderScriptureSubSidebar();
        this.renderScripture3ColView();
        this.contextTarget = null;
      }
    }
    try {
      window.electronAPI?.focusMainWindow?.();
      window.focus();
    } catch (e) { }
  }

  initKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      // Atajo global Ctrl + K (o Cmd + K en macOS): Paleta de Búsqueda Rápida
      if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || '').toLowerCase() === 'k') {
        const paletteModal = document.getElementById('modal-command-palette');
        const otherOpenModal = Array.from(document.querySelectorAll('.modal-overlay.open'))
          .find((m) => m !== paletteModal);
        if (otherOpenModal) return; // Bloqueado si hay otro modal abierto
        e.preventDefault();
        if (paletteModal && paletteModal.classList.contains('open')) {
          this.closeCommandPalette();
        } else {
          this.openCommandPalette();
        }
        return;
      }

      const openModal = document.querySelector('.modal-overlay.open');
      if (openModal) {
        if ((e.code === 'Escape' || e.key === 'Escape') && openModal.getAttribute('data-blocking') !== 'true') {
          e.preventDefault();
          if (openModal.id === 'modal-command-palette') {
            this.closeCommandPalette();
            return;
          }
          const bulkSearchModal = document.getElementById('modal-bulk-search');
          if (bulkSearchModal && bulkSearchModal.classList.contains('open')) {
            bulkSearchModal.classList.remove('open');
            this.bulkSearchItemId = null;
            return;
          }
          if (this.modalCreateShow && this.modalCreateShow.classList.contains('open') && this.bulkReturnItemId) {
            this.closeCreateShowModal?.();
            return;
          }
          this.closeAllModals();
        }
        return;
      }

      // Permitir siempre F2, F3 y F4 (limpieza rápida en vivo) incluso si el foco quedó en un buscador o selector
      if (e.code === 'F2' || e.key === 'F2') {
        e.preventDefault();
        store.clearText();
        return;
      } else if (e.code === 'F3' || e.key === 'F3') {
        e.preventDefault();
        store.clearMedia();
        return;
      } else if (e.code === 'F4' || e.key === 'F4') {
        if (!this.features.overlaysShortcut) return;
        e.preventDefault();
        store.clearOverlays();
        return;
      }

      const activeTag = document.activeElement?.tagName;
      const activeType = (document.activeElement?.getAttribute?.('type') || '').toLowerCase();
      const isTextInput =
        activeTag === 'TEXTAREA' ||
        Boolean(document.activeElement?.isContentEditable) ||
        (activeTag === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'file', 'color'].includes(activeType));

      // Ignore other keybindings if user is typing text in an input or editor
      if (isTextInput) {
        if (e.code === 'Escape' || e.key === 'Escape') {
          e.preventDefault();
          document.activeElement?.blur?.();
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Supr' || e.code === 'Delete') {
        e.preventDefault();
        if (this.contextTarget) {
          this.executeDeleteTarget(this.contextTarget);
        } else {
          const versions = getAllBibleVersions();
          const activeVer = versions.find(v => v.id === this.selectedBibleVersion);
          if (activeVer && activeVer.isCustom) {
            this.executeDeleteTarget({ type: 'bible', id: activeVer.id, name: activeVer.name });
          } else if (store.activeDeck) {
            this.executeDeleteTarget({ type: 'deck', id: store.activeDeck.id, name: store.activeDeck.title });
          }
        }
      } else if (e.code === 'Space' || e.code === 'ArrowRight') {
        e.preventDefault();
        store.nextSlide();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        store.prevSlide();
      } else if (e.code === 'KeyM' || e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        store.toggleMediaAudio();
        this.updateOperatorAudioMute();
      } else if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault();
        const openModal = document.querySelector('.modal-overlay.open');
        if (openModal) {
          this.closeAllModals();
        } else {
          store.clearAll();
        }
      }

    });
  }

  initDockResizer() {
    const resizer = document.getElementById('bottom-dock-resizer');
    const appEl = document.getElementById('app');
    if (!resizer || !appEl) return;

    let isDragging = false;
    let startY = 0;
    let startHeight = Math.floor(window.innerHeight * 0.3);

    const onMouseDown = (e) => {
      isDragging = true;
      startY = e.clientY;

      const currentVarVal = getComputedStyle(appEl).getPropertyValue('--bottom-dock-height');
      startHeight = parseInt(currentVarVal) || Math.floor(window.innerHeight * 0.3);

      resizer.classList.add('dragging');
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'ns-resize';

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
      window.addEventListener('mouseup', onMouseUp);
      window.addEventListener('blur', onMouseUp);
    };

    const onMouseMove = (e) => {
      if (!isDragging) return;

      const deltaY = startY - e.clientY;
      const windowHeight = window.innerHeight;
      const minHeight = 120;
      const maxHeight = Math.floor(windowHeight * 0.75);

      let newHeight = startHeight + deltaY;
      if (newHeight < minHeight) newHeight = minHeight;
      if (newHeight > maxHeight) newHeight = maxHeight;

      appEl.style.setProperty('--bottom-dock-height', `${newHeight}px`);
    };

    const onMouseUp = () => {
      if (!isDragging) return;
      isDragging = false;
      resizer.classList.remove('dragging');
      document.body.style.userSelect = '';
      document.body.style.cursor = '';

      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onMouseUp);
    };

    resizer.addEventListener('mousedown', onMouseDown);
  }

  renderShowsCategories(decks) {
    const listEl = document.getElementById('shows-categories-list');
    if (!listEl) return;

    const defaultCategories = [
      { id: 'Alabanza', name: 'Alabanza', icon: 'music' },
      { id: 'Adoración', name: 'Adoración', icon: 'heart' },
      { id: 'Sermón', name: 'Sermones', icon: 'mic' },
      { id: 'Lectura', name: 'Escrituras / Lectura', icon: 'book-open' },
      { id: 'Anuncio', name: 'Anuncios / Avisos', icon: 'megaphone' },
      { id: 'Overlays Stream', name: 'Overlays Stream', icon: 'user' }
    ];

    const categoriesMap = new Map();
    defaultCategories.forEach(c => categoriesMap.set(c.id.toLowerCase(), c));

    decks.forEach(d => {
      const catName = d.category || d.type || 'General';
      const catKey = catName.toLowerCase();
      if (!categoriesMap.has(catKey)) {
        categoriesMap.set(catKey, { id: catName, name: catName, icon: 'file-text' });
      }
    });

    const categoryItems = Array.from(categoriesMap.values());
    const countsByCat = categoryItems.map(cat => {
      const targetLower = cat.id.toLowerCase();
      let count = 0;
      for (let i = 0; i < decks.length; i++) {
        const cLower = (decks[i].category || decks[i].type || '').toLowerCase();
        if (cLower.includes(targetLower) || targetLower.includes(cLower)) count++;
      }
      return count;
    });

    const catsKey = `${this.activeFilter}|${decks.length}|${categoryItems.map((c, idx) => `${c.id}:${countsByCat[idx]}`).join(',')}`;
    if (this._lastShowsCategoriesKey === catsKey) return;
    this._lastShowsCategoriesKey = catsKey;

    listEl.innerHTML = `
      <div class="filter-item ${this.activeFilter === 'all' ? 'active' : ''}" data-filter="all">
        <span class="filter-item-label"><span class="dot-indicator"></span> <span>Todos los Shows</span></span>
        <span class="count">${decks.length}</span>
      </div>
      ${categoryItems.map((cat, idx) => {
      const count = countsByCat[idx];
      const isActive = this.activeFilter.toLowerCase() === cat.id.toLowerCase();
      return `
          <div class="filter-item ${isActive ? 'active' : ''}" data-filter="${cat.id}">
            <span class="filter-item-label">${iconSvg(cat.icon, { size: 13, className: 'lucide-icon icon-cyan' })} <span>${cat.name}</span></span>
            <span class="count">${count}</span>
          </div>
        `;
    }).join('')}
    `;

    listEl.querySelectorAll('.filter-item').forEach(item => {
      item.addEventListener('click', () => {
        this.activeFilter = item.getAttribute('data-filter') || 'all';
        this.renderShowsCategories(decks);
        this.renderShowsDock(store.state, decks);
      });
    });
  }

  renderShowsDock(state, decks) {
    if (!this.showsGridEl) return;

    const badgeCount = document.getElementById('badge-shows-count');
    const dockInfo = document.getElementById('dock-shows-info');
    const projectBadge = document.querySelector('.project-count-badge');

    if (badgeCount) badgeCount.textContent = decks.length;
    if (projectBadge) projectBadge.textContent = decks.length;

    const hasSearch = Boolean(this.searchQuery && this.searchQuery.trim().length > 0);

    const filteredDecks = decks.filter(deck => {
      const matchesSearch = !hasSearch || this.deckMatchesQuery(deck, this.searchQuery);

      let matchesFilter = true;
      if (!hasSearch && this.activeFilter && this.activeFilter !== 'all') {
        const catLower = this.normalizeSearchText(deck.category || deck.type || '');
        const filterLower = this.normalizeSearchText(this.activeFilter);
        matchesFilter = catLower.includes(filterLower) || filterLower.includes(catLower);
      }

      return matchesSearch && matchesFilter;
    });

    if (dockInfo) dockInfo.textContent = `${filteredDecks.length} de ${decks.length} textos`;

    const showsCacheKey = JSON.stringify(filteredDecks.map(d => d.id + d.title + d.category + (d.groups?.length || 0) + (d.assignedMedia ? `|${d.assignedMedia.id || d.assignedMedia.url}:${d.assignedMedia.name}` : ''))) + '|' + this.searchQuery + '|' + this.activeFilter;

    if (this.lastShowsCacheKey !== showsCacheKey) {
      this.lastShowsCacheKey = showsCacheKey;

      if (filteredDecks.length === 0) {
        this.showsGridEl.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 20px; font-size: 0.78rem;">
            No se encontraron canciones o textos para "${this.searchQuery}".
          </div>
        `;
      } else {
        this.showsGridEl.innerHTML = filteredDecks.map(deck => {
          const isActive = deck.id === store.activeDeckId;
          const isInProject = store.projectDeckIds.includes(deck.id);
          const slideCount = deck.groups.reduce((acc, g) => acc + g.slides.length, 0);
          const firstSlide = deck.groups[0]?.slides[0] || {};
          const isPresentation = deck.type === 'presentation' || Boolean(firstSlide.image);
          const snippetText = firstSlide.text || (isPresentation ? `${iconSvg('presentation', { size: 12 })} Presentación visual (${deck.sourceName || 'PPT/PDF'})` : "Sin texto");
          const thumbPreview = isPresentation && (firstSlide.thumb || firstSlide.image)
            ? `<div style="height: 62px; margin-bottom: 6px; border-radius: 5px; overflow: hidden; background: #000; border: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: center;"><img src="${firstSlide.thumb || firstSlide.image}" style="width: 100%; height: 100%; object-fit: contain;" alt="" /></div>`
            : '';
          const assignedMedia = store.resolveDeckAssignedMedia(deck);
          const isAssignedImg = assignedMedia && ((assignedMedia.type && assignedMedia.type.startsWith('image/')) || (assignedMedia.url && /\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i.test(assignedMedia.url)));
          const assignedMediaBadge = assignedMedia
            ? `<div class="show-card-assigned-media" title="Fondo asignado: ${this.escapeHtml(assignedMedia.name)} (se proyectará con este show)">
                <span class="show-card-assigned-media-label">${iconSvg(isAssignedImg ? 'image' : 'film', { size: 11 })} <span>${this.escapeHtml(assignedMedia.name)}</span></span>
                <button class="btn-clear-deck-media" data-clear-media-deck-id="${deck.id}" title="Quitar medio asignado">&times;</button>
              </div>`
            : '';

          return `
            <div class="show-dock-card ${isActive ? 'active-dock-show' : ''} ${assignedMedia ? 'has-assigned-media' : ''}" draggable="true" data-deck-id="${deck.id}">
              <div class="show-card-top">
                <span class="show-card-title" title="${deck.title}">${isPresentation ? iconSvg('presentation', { size: 13, className: 'lucide-icon icon-gold' }) + ' ' : ''}${deck.title}</span>
                <span class="show-card-badge">${deck.category || 'General'}</span>
              </div>
              ${assignedMediaBadge}
              ${thumbPreview}
              <div class="show-card-snippet">${snippetText}</div>
              <div class="show-card-footer">
                <span class="show-card-slide-count">${slideCount} ${slideCount === 1 ? 'diapositiva' : 'diap.'}</span>
                <div class="show-card-actions">
                  ${!isPresentation ? `<button class="btn-edit-show-card" data-edit-id="${deck.id}" title="Editar canción (ver qué se borra y qué queda)">${iconSvg('pencil', { size: 11 })} <span>Editar</span></button>` : ''}
                  <button class="btn-toggle-project-show ${isInProject ? 'in-project' : ''}" data-project-id="${deck.id}" title="${isInProject ? 'Quitar del proyecto' : 'Agregar al proyecto'}">
                    ${isInProject ? `${iconSvg('check', { size: 11 })} <span>Proyecto</span>` : `${iconSvg('plus', { size: 11 })} <span>Proyecto</span>`}
                  </button>
                  <button class="btn-delete-show" data-delete-id="${deck.id}" title="Eliminar de la biblioteca base">${iconSvg('trash-2', { size: 12 })}</button>
                </div>
              </div>
            </div>
          `;
        }).join('');

        this.showsGridEl.querySelectorAll('.show-dock-card').forEach(card => {
          const id = card.getAttribute('data-deck-id');
          const deckObj = decks.find(d => d.id === id);
          card.addEventListener('click', (e) => {
            if (
              e.target.closest('.btn-delete-show') ||
              e.target.closest('.btn-toggle-project-show') ||
              e.target.closest('.btn-edit-show-card') ||
              e.target.closest('.btn-clear-deck-media')
            ) return;
            store.setActiveDeck(id);
          });
          card.addEventListener('contextmenu', (e) => {
            if (deckObj) this.showContextMenu(e, { type: 'deck', id: deckObj.id, name: deckObj.title });
          });
          card.addEventListener('dragstart', (e) => {
            if (!deckObj || !e.dataTransfer) return;
            const refType = deckObj.type === 'song' ? 'song' : 'show';
            const refPayload = { type: refType, refId: deckObj.id, name: deckObj.title };
            e.dataTransfer.effectAllowed = 'copy';
            try {
              e.dataTransfer.setData('application/x-capyworship-session-ref', JSON.stringify(refPayload));
              e.dataTransfer.setData('text/plain', deckObj.title);
            } catch (_) { }
          });
          this.bindShowMediaDropTarget(card, id);
        });

        this.showsGridEl.querySelectorAll('.btn-clear-deck-media').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-clear-media-deck-id');
            if (id && store.clearDeckAssignedMedia(id)) {
              this.showToast('Medio asignado quitado del show', 'info');
            }
          });
        });

        this.showsGridEl.querySelectorAll('.btn-edit-show-card').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-edit-id');
            if (id) this.openEditDeckModal(id);
          });
        });

        this.showsGridEl.querySelectorAll('.btn-toggle-project-show').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-project-id');
            if (store.projectDeckIds.includes(id)) {
              store.removeFromProject(id);
            } else {
              store.addToProject(id);
            }
          });
        });

        this.showsGridEl.querySelectorAll('.btn-delete-show').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-delete-id');
            if (confirm("¿Deseas eliminar este texto/show de la biblioteca?")) {
              store.deleteDeck(id);
            }
          });
        });
      }
    }

    // Fast CSS active class toggle without DOM destruction
    this.showsGridEl.querySelectorAll('.show-dock-card').forEach(card => {
      const id = card.getAttribute('data-deck-id');
      card.classList.toggle('active-dock-show', id === store.activeDeckId);
    });
  }

  renderMediaDock(state) {
    if (!this.mediaGridEl || !this.mediaFoldersListEl) return;

    // 1. Render Virtual & Physical Folders in the exact same Sub-sidebar list (sin "Todos los Medios")
    const folders = state.mediaFolders || ["General"];
    const physicalFolders = state.physicalMediaFolders || [];
    const defaultFolder = folders[0] || (physicalFolders[0] ? `phys:${physicalFolders[0].path}` : "General");
    const sessionLocalFiles = sessionsStore.getLocalFiles();
    const activeSessionName = sessionsStore.getActiveSessionName();
    const allCombinations = combinationsStore.getAll();
    if (!this.selectedMediaFolder || this.selectedMediaFolder === 'all') {
      this.selectedMediaFolder = defaultFolder;
    } else if (this.selectedMediaFolder === 'session-local' || this.selectedMediaFolder === SYSTEM_COMBINATIONS_FOLDER_ID) {
      // Carpeta física local_media de la sesión o carpeta virtual global Combinaciones: siempre válidas
    } else if (this.selectedMediaFolder.startsWith('phys:')) {
      const physPath = this.selectedMediaFolder.slice(5);
      if (!physicalFolders.some(pf => pf.path === physPath)) {
        this.selectedMediaFolder = defaultFolder;
      }
    } else if (!folders.includes(this.selectedMediaFolder)) {
      this.selectedMediaFolder = defaultFolder;
    }

    const allCount = state.mediaLibrary.length;
    const physCountsKey = physicalFolders.map(pf => {
      const c = state.mediaLibrary.filter(m => m.physicalFolderPath === pf.path).length;
      return `${pf.path}:${c}${pf.isOffline ? ':off' : ''}`;
    }).join(',');
    const sessionLocalKey = `${sessionsStore.getActiveSessionId()}:${activeSessionName}:${sessionLocalFiles.length}`;
    const folderCacheKey = JSON.stringify(folders) + '|' + physCountsKey + '|' + allCount + '|' + sessionLocalKey + '|comb:' + allCombinations.length + '|' + this.selectedMediaFolder;

    if (this.lastFolderCacheKey !== folderCacheKey) {
      this.lastFolderCacheKey = folderCacheKey;
      const isSessionLocalActive = this.selectedMediaFolder === 'session-local';
      const isSystemCombActive = this.selectedMediaFolder === SYSTEM_COMBINATIONS_FOLDER_ID;
      this.mediaFoldersListEl.innerHTML = `
        <div class="folder-item system-folder-item ${isSystemCombActive ? 'active' : ''}" data-folder-name="${SYSTEM_COMBINATIONS_FOLDER_ID}" data-is-system-folder="true" title="Carpeta Virtual Global de Sistema (común a todas las sesiones, no eliminable)">
          <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">${iconSvg(SYSTEM_COMBINATIONS_FOLDER.icon, { size: 13, className: 'lucide-icon icon-cyan' })} ${this.escapeHtml(SYSTEM_COMBINATIONS_FOLDER.name)}</span>
          <div style="display: flex; align-items: center; gap: 5px;">
            <span class="system-global-badge" title="Carpeta global de sistema">GLOBAL</span>
            <span class="count">${allCombinations.length}</span>
          </div>
        </div>
        <div class="folder-item physical-folder ${isSessionLocalActive ? 'active' : ''}" data-folder-name="session-local" title="Carpeta física exclusiva de la sesión activa: ${this.escapeHtml(sessionsStore.getLocalMediaPath())}">
          <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">${iconSvg('folder-open', { size: 13, className: 'lucide-icon icon-green' })} local_media (${this.escapeHtml(activeSessionName)})</span>
          <div style="display: flex; align-items: center; gap: 5px;">
            <span class="phys-live-badge" title="Carpeta aislada de esta sesión">SESIÓN</span>
            <span class="count">${sessionLocalFiles.length}</span>
          </div>
        </div>
        ${folders.map(folder => {
        const count = state.mediaLibrary.filter(m => m.folder === folder && !m.isPhysicalFolderItem).length;
        const isActive = this.selectedMediaFolder === folder;
        return `
            <div class="folder-item ${isActive ? 'active' : ''}" data-folder-name="${folder}" title="Carpeta Virtual: ${folder}">
              <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">${iconSvg('folder', { size: 13, className: 'lucide-icon icon-cyan' })} ${folder}</span>
              <div style="display: flex; align-items: center; gap: 6px;">
                <span class="count">${count}</span>
                <button class="btn-delete-folder" data-folder="${folder}" title="Eliminar carpeta virtual" style="background: none; border: none; color: #ef4444; cursor: pointer; padding: 0 4px; display: inline-flex; align-items: center; opacity: 0.6; transition: opacity 0.2s;">${iconSvg('trash-2', { size: 13, color: '#ef4444' })}</button>
              </div>
            </div>
          `;
      }).join('')}
        ${physicalFolders.map(phys => {
        const folderKey = `phys:${phys.path}`;
        const count = state.mediaLibrary.filter(m => m.physicalFolderPath === phys.path).length;
        const isActive = this.selectedMediaFolder === folderKey;
        return `
            <div class="folder-item physical-folder ${isActive ? 'active' : ''}${phys.isOffline ? ' offline' : ''}" data-folder-name="${this.escapeHtml(folderKey)}" title="Carpeta Física en Tiempo Real: ${this.escapeHtml(phys.path)}">
              <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">${iconSvg('hard-drive', { size: 13, className: 'lucide-icon icon-green' })} ${this.escapeHtml(phys.name)}</span>
              <div style="display: flex; align-items: center; gap: 5px;">
                ${phys.isOffline ? '<span class="phys-live-badge offline" title="Carpeta o unidad no disponible. Se conservan los medios y la cola hasta que vuelva.">SIN CONEXIÓN</span>' : '<span class="phys-live-badge" title="Sincronizada en tiempo real con el disco">LIVE</span>'}
                <span class="count">${count}</span>
                <button class="btn-delete-phys-folder" data-phys-path="${this.escapeHtml(phys.path)}" data-phys-name="${this.escapeHtml(phys.name)}" title="Desvincular carpeta física de la lista" style="background: none; border: none; color: #ef4444; cursor: pointer; padding: 0 4px; display: inline-flex; align-items: center; opacity: 0.7; transition: opacity 0.2s;">${iconSvg('trash-2', { size: 13, color: '#ef4444' })}</button>
              </div>
            </div>
          `;
      }).join('')}
      `;

      this.mediaFoldersListEl.querySelectorAll('.folder-item').forEach(item => {
        item.addEventListener('click', (e) => {
          if (e.target.closest('.btn-delete-folder') || e.target.closest('.btn-delete-phys-folder')) return;
          this.selectedMediaFolder = item.getAttribute('data-folder-name');
          this.renderMediaDock(store.state);
        });
      });

      this.mediaFoldersListEl.querySelectorAll('.btn-delete-folder').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const folderToDelete = btn.getAttribute('data-folder');
          const remainingFolders = (store.state.mediaFolders || []).filter(f => f !== folderToDelete);
          const nextFolder = remainingFolders[0] || (physicalFolders[0] ? `phys:${physicalFolders[0].path}` : '');
          const msg = `¿Estás seguro de eliminar la carpeta virtual "${folderToDelete}" y quitar los medios que contiene de la biblioteca?`;
          if (confirm(msg)) {
            if (this.selectedMediaFolder === folderToDelete) {
              this.selectedMediaFolder = nextFolder;
            }
            store.deleteMediaFolder(folderToDelete);
          }
        });
      });

      this.mediaFoldersListEl.querySelectorAll('.btn-delete-phys-folder').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const physPath = btn.getAttribute('data-phys-path');
          const physName = btn.getAttribute('data-phys-name');
          if (confirm(`¿Deseas desvincular la carpeta física "${physName}" de la biblioteca? (Los archivos en tu disco duro no se borrarán).`)) {
            if (this.selectedMediaFolder === `phys:${physPath}`) {
              this.selectedMediaFolder = 'General';
            }
            if (window.electronAPI && window.electronAPI.unwatchPhysicalFolder) {
              try {
                await window.electronAPI.unwatchPhysicalFolder(physPath);
              } catch (err) { }
            }
            store.removePhysicalMediaFolder(physPath);
          }
        });
      });
    }

    // Update Dock Header Info
    const mediaInfo = document.getElementById('dock-media-info');
    let selectedFolderLabel = 'General';
    if (this.selectedMediaFolder) {
      if (this.selectedMediaFolder === SYSTEM_COMBINATIONS_FOLDER_ID) {
        selectedFolderLabel = `${SYSTEM_COMBINATIONS_FOLDER.name} (Global)`;
      } else if (this.selectedMediaFolder === 'session-local') {
        selectedFolderLabel = `local_media (${activeSessionName})`;
      } else if (this.selectedMediaFolder.startsWith('phys:')) {
        const physPath = this.selectedMediaFolder.slice(5);
        const foundPhys = physicalFolders.find(p => p.path === physPath);
        selectedFolderLabel = foundPhys ? `${foundPhys.name} (En vivo)` : physPath;
      } else {
        selectedFolderLabel = this.selectedMediaFolder;
      }
    }
    if (mediaInfo) {
      mediaInfo.textContent = `Carpeta: ${selectedFolderLabel}`;
    }

    // Carpeta Virtual Global de Sistema "Combinaciones" en Media Dock
    if (this.selectedMediaFolder === SYSTEM_COMBINATIONS_FOLDER_ID) {
      this.mediaGridEl.classList.add('combinations-grid-mode');
      const filteredCombs = this.filterCombinationsByQuery(allCombinations, this.mediaSearchQuery);
      const liveCombId = (!state.isMediaCleared && state.stageMedia?.active) ? (state.stageMedia.combinationId || '') : '';
      const deletedSig = store.deletedMediaIds ? Array.from(store.deletedMediaIds).join(',') : '';
      const combMediaKey = `COMBS_MEDIA|${this.mediaSearchQuery}|${liveCombId}|${deletedSig}|` +
        filteredCombs.map((c) => `${c.id}:${c.updatedAt}:${c.name}:${c.description || ''}:${c.hasMissingMedia ? 'm' : 'ok'}`).join('|');

      if (this.lastMediaGridCacheKey !== combMediaKey || this.mediaGridEl.childElementCount === 0) {
        this.lastMediaGridCacheKey = combMediaKey;
        if (this.mediaIntersectionObserver) {
          this.mediaIntersectionObserver.disconnect();
        }
        if (filteredCombs.length === 0) {
          this.mediaGridEl.innerHTML = `
            <div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 20px; font-size: 0.78rem;">
              ${allCombinations.length === 0
                ? 'No hay combinaciones guardadas aún. Guarda una desde la sección <strong>Combinación</strong>.'
                : `No hay coincidencias para "${this.escapeHtml(this.mediaSearchQuery)}" en Combinaciones.`}
            </div>
          `;
        } else {
          this.mediaGridEl.innerHTML = filteredCombs
            .map((comb) => this.renderCombinationCardHTML(comb, state))
            .join('');
          this.bindCombinationCardsEvents(this.mediaGridEl, filteredCombs);
        }
      }
      this.renderMediaQueuePanels(state);
      return;
    }

    this.mediaGridEl.classList.remove('combinations-grid-mode');

    // 2. Filter media library by selected folder (virtual, physical or session local_media) & search query
    const normMediaQuery = this.normalizeSearchText(this.mediaSearchQuery);
    const filteredMedia = this.selectedMediaFolder === 'session-local'
      ? sessionLocalFiles.map((f, idx) => ({
          id: `sess-local-${sessionsStore.getActiveSessionId()}-${idx}-${f.name}`,
          name: f.name,
          url: f.url,
          filePath: f.filePath || '',
          type: f.type || 'video/mp4',
          isImage: Boolean(f.type && f.type.startsWith('image/')),
          folder: 'session-local',
          isSessionLocalFile: true,
          relativePath: f.relativePath || f.name
        })).filter(item => !normMediaQuery || this.normalizeSearchText(item.name).includes(normMediaQuery))
      : state.mediaLibrary.filter(item => {
          let matchesFolder = false;
          if (this.selectedMediaFolder && this.selectedMediaFolder.startsWith('phys:')) {
            const targetPhysPath = this.selectedMediaFolder.slice(5);
            matchesFolder = item.physicalFolderPath === targetPhysPath;
          } else {
            matchesFolder = item.folder === this.selectedMediaFolder && !item.isPhysicalFolderItem;
          }

          const matchesSearch = !normMediaQuery ||
            this.normalizeSearchText(item.name).includes(normMediaQuery) ||
            this.normalizeSearchText(item.folder || '').includes(normMediaQuery);
          return matchesFolder && matchesSearch;
        });

    const mediaQueue = Array.isArray(state.mediaQueue) ? state.mediaQueue : [];
    const queueKeyPart = mediaQueue.map(q => q.queueId + q.id + q.url).join(',');
    const mediaGridCacheKey = JSON.stringify(filteredMedia.map(m => m.id + m.name + m.url + m.folder + (m.isOffline ? '|off' : ''))) + '|' + this.selectedMediaFolder + '|' + this.mediaSearchQuery + '|' + queueKeyPart;

    if (this.lastMediaGridCacheKey !== mediaGridCacheKey || this.mediaGridEl.childElementCount === 0) {
      this.lastMediaGridCacheKey = mediaGridCacheKey;

      if (this.mediaIntersectionObserver) {
        this.mediaIntersectionObserver.disconnect();
      }

      if (filteredMedia.length === 0) {
        if (normMediaQuery) {
          this.mediaGridEl.innerHTML = `
            <div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 20px; font-size: 0.78rem; display: flex; flex-direction: column; align-items: center; gap: 10px;">
              <span>No hay coincidencias para "${this.mediaSearchQuery}" en la carpeta "${selectedFolderLabel}".</span>
              <button type="button" id="btn-clear-media-search-inline" style="background: rgba(56,189,248,0.15); border: 1px solid rgba(56,189,248,0.4); color: var(--accent-cyan); padding: 5px 12px; border-radius: 6px; cursor: pointer; font-size: 0.75rem;">Limpiar búsqueda</button>
            </div>
          `;
          document.getElementById('btn-clear-media-search-inline')?.addEventListener('click', () => {
            this.mediaSearchQuery = '';
            if (this.dockSearchInput && this.activeResTab === 'media') {
              this.dockSearchInput.value = '';
            }
            this.lastMediaGridCacheKey = null;
            this.renderMediaDock(store.state);
          });
        } else {
          this.mediaGridEl.innerHTML = `
            <div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 20px; font-size: 0.78rem;">
              No hay videos o imágenes en la carpeta "${selectedFolderLabel}".
            </div>
          `;
        }
      } else {
        this.mediaGridEl.innerHTML = filteredMedia.map(item => {
          const isActive = !state.stageMedia?.active && Boolean(state.activeVideoUrl) && state.activeVideoUrl === item.url && !state.isMediaCleared;
          const isImg = (item.type && item.type.startsWith('image/')) || (item.url && item.url.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i));

          const thumbSrc = item.thumbnail || (isImg ? item.url : '');
          const mediaTag = thumbSrc
            ? `<img class="video-card-thumb" src="${thumbSrc}" alt="${item.name}" loading="lazy" />`
            : (isImg
              ? `<img class="video-card-thumb" data-src="${item.url}" alt="${item.name}" />`
              : `<div class="video-card-thumb" style="background: #0f172a; display: flex; align-items: center; justify-content: center;">${iconSvg('film', { size: 22, color: 'rgba(56,189,248,0.4)' })}</div>`);

          const typeBadge = isImg
            ? `<span class="video-card-type-badge img-badge">${iconSvg('image', { size: 11, className: 'lucide-icon' })} IMG</span>`
            : `<span class="video-card-type-badge vid-badge">${iconSvg('film', { size: 11, className: 'lucide-icon' })} VIDEO</span>`;

          // Find positions of this item in the active mediaQueue
          const queuePositions = [];
          mediaQueue.forEach((qItem, qIdx) => {
            if ((item.id && qItem.id === item.id) || qItem.url === item.url) {
              queuePositions.push(`#${qIdx + 1}`);
            }
          });
          const isQueued = this.features.videoQueue && queuePositions.length > 0;
          const offlineBadgeHTML = item.isOffline
            ? `<span class="video-card-offline-badge" title="La carpeta o unidad no está disponible. Si está en la cola, se saltea al avanzar.">SIN CONEXIÓN</span>`
            : '';
          const queueBadgeHTML = isQueued
            ? `<span class="video-card-queue-badge" title="En cola de reproducción (${queuePositions.join(', ')})">${iconSvg('skip-forward', { size: 11, className: 'lucide-icon' })} ${queuePositions.join(', ')}</span>`
            : '';
          const cardTooltip = this.features.videoQueue
            ? 'Clic: Proyectar ahora • Alt + Clic: Agregar a la cola • Arrastrar sobre un Show: Asignar fondo'
            : 'Clic: Proyectar ahora • Arrastrar sobre un Show: Asignar fondo';

          return `
            <div class="video-card ${isActive ? 'active-video' : ''} ${isQueued ? 'queued-video' : ''} ${item.isOffline ? 'offline-media' : ''}" draggable="true" data-media-id="${item.id}" data-video-url="${item.url}" data-video-name="${item.name}" data-video-type="${item.type || ''}" title="${cardTooltip}">
              <div class="video-card-top-bar">
                <div style="display: flex; align-items: center; gap: 4px; overflow: hidden;">
                  ${typeBadge}
                  ${queueBadgeHTML}
                  ${offlineBadgeHTML}
                </div>
                <div style="display: flex; align-items: center; gap: 4px;">
                  <button class="btn-delete-media" data-media-id="${item.id}" title="Eliminar este elemento">&times;</button>
                </div>
              </div>
              ${mediaTag}
              <div class="video-card-overlay">
                <div class="video-card-title" title="${item.name}">${item.name}</div>
              </div>
            </div>
          `;
        }).join('');

        // Pedir las miniaturas que faltan (una sola vez por medio, ver requestMediaThumbnails)
        this.requestMediaThumbnails(filteredMedia);

        // Setup IntersectionObserver for Lazy Media Loading in Grid
        this.mediaIntersectionObserver = new IntersectionObserver((entries) => {
          entries.forEach(entry => {
            const video = entry.target.querySelector('video');
            const img = entry.target.querySelector('img');
            if (entry.isIntersecting) {
              if (video && !video.src && video.dataset.src) {
                video.src = video.dataset.src;
                video.preload = "metadata";
              }
              if (img && !img.src && img.dataset.src) {
                img.src = img.dataset.src;
              }
            } else {
              if (video && !video.paused) {
                video.pause();
              }
            }
          });
        }, { root: this.mediaGridEl.parentElement, rootMargin: '150px' });

        // Bind media click, Alt+Click queue, delete click, mouseenter/mouseleave hover play
        this.mediaGridEl.querySelectorAll('.video-card').forEach(card => {
          const video = card.querySelector('video');
          this.mediaIntersectionObserver.observe(card);

          if (video) {
            card.addEventListener('mouseenter', () => {
              if (video.src) {
                video.play().catch(() => { });
              }
            });
            card.addEventListener('mouseleave', () => {
              video.pause();
              try { video.currentTime = 0; } catch (e) { }
            });
          }

          const mediaId = card.getAttribute('data-media-id') || card.querySelector('.btn-delete-media')?.getAttribute('data-media-id');
          const mediaItem = state.mediaLibrary.find(m => m.id === mediaId);
          card.addEventListener('click', (e) => {
            if (e.target.closest('.btn-delete-media') || e.target.closest('.btn-queue-media-card')) return;
            const url = card.getAttribute('data-video-url');
            const name = card.getAttribute('data-video-name');
            const type = card.getAttribute('data-video-type') || (mediaItem ? mediaItem.type : '');
            if (e.altKey && this.features.videoQueue) {
              e.preventDefault();
              e.stopPropagation();
              store.enqueueMedia(mediaItem || { id: mediaId, name, url, type });
              return;
            }
            store.setActiveVideo(url, name, type);
          });
          card.addEventListener('contextmenu', (e) => {
            if (mediaItem) {
              this.showContextMenu(e, { type: 'media', id: mediaItem.id, name: mediaItem.name, url: mediaItem.url });
            }
          });
          card.addEventListener('dragstart', (e) => {
            const url = card.getAttribute('data-video-url');
            const name = card.getAttribute('data-video-name');
            const type = card.getAttribute('data-video-type') || (mediaItem ? mediaItem.type : '');
            if (!url) {
              e.preventDefault();
              return;
            }
            const payload = { id: mediaId || '', url, name: name || 'Fondo Multimedia', type };
            this._draggingMediaItem = payload;
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'copy';
              try {
                e.dataTransfer.setData('application/x-capyworship-media', JSON.stringify(payload));
                if (mediaItem && mediaItem.id) {
                  e.dataTransfer.setData('application/x-capyworship-session-ref', JSON.stringify({
                    type: 'media',
                    refId: mediaItem.id,
                    name: mediaItem.name
                  }));
                }
                e.dataTransfer.setData('text/plain', payload.name);
              } catch (_) { }
            }
            card.classList.add('is-dragging');
            document.body.classList.add('dragging-media-active');
          });
          card.addEventListener('dragend', () => {
            this._draggingMediaItem = null;
            card.classList.remove('is-dragging');
            document.body.classList.remove('dragging-media-active');
            document.querySelectorAll('.media-drop-target-hover, .media-drop-left, .media-drop-right').forEach(el => {
              el.classList.remove('media-drop-target-hover', 'media-drop-left', 'media-drop-right');
            });
          });
        });

        this.mediaGridEl.querySelectorAll('.btn-queue-media-card').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-queue-media-id');
            store.enqueueMedia(id);
          });
        });

        this.mediaGridEl.querySelectorAll('.btn-delete-media').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-media-id');
            if (confirm("¿Deseas eliminar este video/medio de la biblioteca?")) {
              store.deleteMediaItem(id);
            }
          });
        });
      }
    }

    // Miniaturas que llegaron sin reconstruir la grilla
    else {
      this.patchCardThumbnails(this.mediaGridEl, filteredMedia, { cardSelector: '.video-card', idAttr: 'data-media-id', imgClass: 'video-card-thumb', fallbackClass: 'video-card-thumb' });
    }

    // 3. Fast CSS active class update without DOM destruction
    this.mediaGridEl.querySelectorAll('.video-card').forEach(card => {
      const url = card.getAttribute('data-video-url');
      const isActive = !state.stageMedia?.active && Boolean(state.activeVideoUrl) && state.activeVideoUrl === url && !state.isMediaCleared;
      card.classList.toggle('active-video', isActive);
    });

    // 4. Render Right-Side Media Queue Panels
    this.renderMediaQueuePanels(state);
  }

  /**
   * Pide las miniaturas que faltan. Vive fuera del render y es idempotente: cada medio se pide una sola vez por
   * sesión (aunque la grilla se reconstruya muchas veces), se consulta primero la caché en memoria y los resultados
   * se aplican en lotes. Antes, cada miniatura reconstruía la grilla y cada reconstrucción volvía a pedir todas.
   */
  requestMediaThumbnails(items) {
    if (!Array.isArray(items) || items.length === 0) return;
    if (!this._thumbRequested) this._thumbRequested = new Set();
    const pending = items.filter(item => item && item.id && item.url && !item.thumbnail && !this._thumbRequested.has(item.id));
    if (pending.length === 0) return;
    pending.forEach(item => this._thumbRequested.add(item.id));
    // Esperar a la hidratación por lotes desde IndexedDB antes de generar miniaturas nuevas
    Promise.resolve(this._mediaThumbHydrationPromise).then(() => {
      pending.forEach(item => this.resolveMediaThumbnail(item));
    });
  }

  async resolveMediaThumbnail(item) {
    const stableKey = item.filePath || item.url || '';
    try {
      const memo = this._cachedThumbMap;
      let thumb = memo ? (memo.get(item.id) || (stableKey ? memo.get(stableKey) : null)) : null;
      if (!thumb) thumb = await MediaCache.getThumbnail(item.id, stableKey);
      if (!thumb) {
        const isImg = this.isStageItemImage(item);
        const mimeType = isImg ? 'image/png' : (item.type || 'video/mp4');
        // Un pedido en vuelo devuelve la misma promesa: nunca llega un null espurio por duplicado
        thumb = await MediaCache.enqueueThumbnailGeneration(item.id, item.url, mimeType);
        const generic = !thumb && !isImg;
        if (!thumb) thumb = isImg ? item.url : MediaCache.getFallbackVideoThumb();
        // La genérica se guarda marcada y caduca (no queda como definitiva)
        MediaCache.saveThumbnailForItem(item, thumb, { generic });
      }
      if (memo) {
        memo.set(item.id, thumb);
        if (stableKey) memo.set(stableKey, thumb);
      }
      this.queueThumbnailUpdate(item.id, thumb);
    } catch (err) {
      this._thumbRequested.delete(item.id);
    }
  }

  // Junta las miniaturas que van llegando y refresca la UI una sola vez por lote
  queueThumbnailUpdate(id, thumb) {
    if (!this._thumbUpdates) this._thumbUpdates = new Map();
    this._thumbUpdates.set(id, thumb);
    if (this._thumbUpdateTimer) return;
    this._thumbUpdateTimer = setTimeout(() => {
      this._thumbUpdateTimer = null;
      const batch = this._thumbUpdates;
      this._thumbUpdates = new Map();
      store.updateMediaItemThumbnailsBatch(batch);
    }, 120);
  }

  // Aplica en el lugar la miniatura de las tarjetas ya pintadas, sin reconstruir la grilla
  patchCardThumbnails(gridEl, items, { cardSelector, idAttr, imgClass, fallbackClass }) {
    if (!gridEl || !Array.isArray(items) || items.length === 0) return;
    let cards = null;
    for (const item of items) {
      if (!item || !item.thumbnail) continue;
      if (!cards) {
        cards = new Map();
        gridEl.querySelectorAll(cardSelector).forEach(card => cards.set(card.getAttribute(idAttr), card));
      }
      const card = cards.get(item.id);
      if (!card || card._thumb === item.thumbnail) continue;
      const el = card.querySelector(`.${imgClass}, .${fallbackClass}`);
      if (!el) continue;
      if (el.tagName === 'IMG') {
        if (el.getAttribute('src') !== item.thumbnail) el.src = item.thumbnail;
      } else {
        const img = document.createElement('img');
        img.className = imgClass;
        img.alt = item.name || '';
        img.loading = 'lazy';
        img.src = item.thumbnail;
        el.replaceWith(img);
      }
      card._thumb = item.thumbnail;
    }
  }

  renderMediaQueuePanels(state) {
    const queue = Array.isArray(state.mediaQueue) ? state.mediaQueue : [];
    const dockPanel = document.getElementById('media-dock-queue-panel');
    const sidebarBox = document.getElementById('right-sidebar-queue-box');

    if (!this.features.videoQueue || queue.length === 0) {
      if (dockPanel) dockPanel.style.display = 'none';
      if (sidebarBox) sidebarBox.style.display = 'none';
      return;
    }

    if (dockPanel) dockPanel.style.display = 'flex';
    if (sidebarBox) sidebarBox.style.display = 'flex';

    const dockCountEl = document.getElementById('dock-queue-count');
    const sidebarCountEl = document.getElementById('sidebar-queue-count');
    if (dockCountEl) dockCountEl.textContent = String(queue.length);
    if (sidebarCountEl) sidebarCountEl.textContent = String(queue.length);

    const activeMediaObj = state.mediaLibrary?.find(m => m.url === state.activeVideoUrl);
    const currentPlayingName = (!state.isMediaCleared && state.activeVideoUrl)
      ? (state.activeVideoName || activeMediaObj?.name || state.activeVideoTitle || 'Video Activo')
      : 'Sin reproducción activa';

    // El siguiente que realmente se va a reproducir (los medios sin conexión se saltean)
    const nextPlayable = queue.find(q => !store.isMediaEntryOffline(q));
    const nextItemName = nextPlayable ? (nextPlayable.name || '#1') : 'fin de la cola';
    const currentBannerHTML = `${iconSvg('film', { size: 13, className: 'lucide-icon icon-cyan' })} En curso: <strong title="${currentPlayingName}">${currentPlayingName}</strong> <span>(Al finalizar ➔ ${nextItemName})</span>`;

    const dockCurrentBanner = document.getElementById('dock-queue-current-info');
    const sidebarCurrentBanner = document.getElementById('sidebar-queue-current-info');
    if (dockCurrentBanner) dockCurrentBanner.innerHTML = currentBannerHTML;
    if (sidebarCurrentBanner) sidebarCurrentBanner.innerHTML = currentBannerHTML;

    const buildQueueItemsHTML = () => queue.map((item, idx) => {
      const libMatch = state.mediaLibrary?.find(m => (item.id && m.id === item.id) || m.url === item.url);
      // Las entradas de la cola ya no guardan miniatura: se toma la de la biblioteca
      const thumb = libMatch?.thumbnail || item.thumbnail || '';
      const isOffline = Boolean(libMatch && libMatch.isOffline);
      const isImg = (item.type && item.type.startsWith('image/')) || (item.url && item.url.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i));
      const thumbEl = thumb
        ? `<img class="media-queue-thumb" src="${thumb}" alt="${item.name}" />`
        : (isImg
          ? `<img class="media-queue-thumb" src="${item.url}" alt="${item.name}" />`
          : `<div class="media-queue-thumb" style="display:flex;align-items:center;justify-content:center;">${iconSvg('film', { size: 14, className: 'lucide-icon icon-cyan' })}</div>`);

      const statusLabel = isOffline
        ? 'Sin conexión: se saltea al avanzar'
        : (idx === 0 ? `${iconSvg('zap', { size: 11, className: 'lucide-icon icon-gold' })} Siguiente al terminar actual` : `En espera (Posición #${idx + 1})`);

      return `
        <div class="media-queue-item${isOffline ? ' offline-media' : ''}" data-queue-id="${item.queueId}" data-queue-idx="${idx}">
          <span class="media-queue-order-badge">#${idx + 1}</span>
          ${thumbEl}
          <div class="media-queue-info">
            <span class="media-queue-name" title="${item.name}">${item.name}</span>
            <span class="media-queue-sub">${statusLabel} • ${item.folder || 'General'}</span>
          </div>
          <div class="media-queue-item-controls">
            <button type="button" class="btn-queue-item-ctrl play-now" data-q-action="play" data-q-id="${item.queueId}" title="Reproducir ahora mismo">${iconSvg('play', { size: 11 })}</button>
            ${idx > 0 ? `<button type="button" class="btn-queue-item-ctrl" data-q-action="up" data-q-idx="${idx}" title="Subir posición">${iconSvg('arrow-up', { size: 11 })}</button>` : ''}
            ${idx < queue.length - 1 ? `<button type="button" class="btn-queue-item-ctrl" data-q-action="down" data-q-idx="${idx}" title="Bajar posición">${iconSvg('arrow-down', { size: 11 })}</button>` : ''}
            <button type="button" class="btn-queue-item-ctrl remove-item" data-q-action="remove" data-q-id="${item.queueId}" title="Quitar de la cola">${iconSvg('x', { size: 11 })}</button>
          </div>
        </div>
      `;
    }).join('');

    const itemsHTML = buildQueueItemsHTML();
    const dockListEl = document.getElementById('dock-media-queue-list');
    const sidebarListEl = document.getElementById('sidebar-media-queue-list');

    [dockListEl, sidebarListEl].forEach(listContainer => {
      if (!listContainer) return;
      listContainer.innerHTML = itemsHTML;

      listContainer.querySelectorAll('.btn-queue-item-ctrl').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const action = btn.getAttribute('data-q-action');
          const qId = btn.getAttribute('data-q-id');
          const qIdx = parseInt(btn.getAttribute('data-q-idx'));

          if (action === 'play' && qId) {
            store.playQueueItemNow(qId);
          } else if (action === 'remove' && qId) {
            store.removeFromMediaQueue(qId);
          } else if (action === 'up' && !isNaN(qIdx)) {
            store.moveMediaQueueItem(qIdx, qIdx - 1);
          } else if (action === 'down' && !isNaN(qIdx)) {
            store.moveMediaQueueItem(qIdx, qIdx + 1);
          }
        });
      });
    });
  }

  setTemplateScope(scope) {
    this.templateScope = scope === 'scripture' ? 'scripture' : 'songs';
    const btnSongs = document.getElementById('btn-tpl-scope-songs');
    const btnScripture = document.getElementById('btn-tpl-scope-scripture');
    if (btnSongs) {
      const isSongs = this.templateScope === 'songs';
      btnSongs.classList.toggle('active', isSongs);
      btnSongs.style.background = isSongs ? 'rgba(236, 72, 153, 0.16)' : 'transparent';
      btnSongs.style.borderColor = isSongs ? 'rgba(236, 72, 153, 0.5)' : 'var(--border-color)';
      btnSongs.style.color = isSongs ? '#fff' : 'var(--text-muted)';
    }
    if (btnScripture) {
      const isSc = this.templateScope === 'scripture';
      btnScripture.classList.toggle('active', isSc);
      btnScripture.style.background = isSc ? 'rgba(56, 189, 248, 0.18)' : 'transparent';
      btnScripture.style.borderColor = isSc ? 'rgba(56, 189, 248, 0.5)' : 'var(--border-color)';
      btnScripture.style.color = isSc ? '#fff' : 'var(--text-muted)';
    }
    const previewSample = document.getElementById('template-preview-text');
    if (previewSample) {
      previewSample.textContent = this.templateScope === 'scripture'
        ? 'Porque de tal manera amó Dios al mundo, que ha dado a su Hijo unigénito...'
        : 'Cuan grande es Él, cantará mi corazón...';
    }
    this.lastTemplatesCacheKey = null;
    this.renderTemplatesSidebar(store.state);
    this.populateTemplateForm(
      this.templateScope === 'scripture' ? store.state.activeScriptureTemplate : store.state.activeTemplate
    );
  }

  renderTemplatesSidebar(state) {
    const sidebarEl = document.getElementById('template-list-sidebar');
    if (!sidebarEl) return;

    const isScripture = this.templateScope === 'scripture';
    const templates = isScripture ? (store.scriptureTemplates || []) : (store.templates || []);
    const activeId = isScripture ? store.activeScriptureTemplateId : store.activeTemplateId;
    const tplCacheKey = this.templateScope + '|' + JSON.stringify(templates.map(t => t.id + t.name)) + '|' + activeId;
    if (this.lastTemplatesCacheKey === tplCacheKey) return;
    this.lastTemplatesCacheKey = tplCacheKey;
    sidebarEl.innerHTML = templates.map(tpl => {
      const isActive = tpl.id === activeId;
      return `
        <div class="folder-item ${isActive ? 'active' : ''}" draggable="true" data-tpl-id="${tpl.id}" data-tpl-name="${this.escapeHtml(tpl.name)}">
          <span class="filter-item-label">${iconSvg(isScripture ? 'book-open' : 'file-text', { size: 13, className: isScripture ? 'lucide-icon icon-cyan' : 'lucide-icon icon-pink' })} <span>${tpl.name}</span></span>
          <div style="display: flex; gap: 4px; align-items: center;">
            ${isActive ? '<span class="count" style="color: var(--accent-cyan); font-weight:700;">ACTIVO</span>' : ''}
            <button class="btn-delete-media btn-delete-tpl" data-delete-tpl-id="${tpl.id}" title="Eliminar plantilla">${iconSvg('x', { size: 11 })}</button>
          </div>
        </div>
      `;
    }).join('');

    sidebarEl.querySelectorAll('.folder-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.btn-delete-tpl')) return;
        const id = item.getAttribute('data-tpl-id');
        if (this.templateScope === 'scripture') {
          store.setActiveScriptureTemplate(id);
          if (this.activeVerseData && store.state.liveContentType === 'scripture' && !store.state.isTextCleared) {
            this.projectActiveVerse();
          }
          this.renderScripture3ColView();
          this.populateTemplateForm(store.state.activeScriptureTemplate);
        } else {
          store.setActiveTemplate(id);
          const targetDeckId = store.activeDeckId || store.state.liveDeckId;
          if (targetDeckId) {
            store.setDeckTemplate(targetDeckId, id);
          }
          this.populateTemplateForm(store.state.activeTemplate);
        }
      });
      item.addEventListener('contextmenu', (e) => {
        const id = item.getAttribute('data-tpl-id');
        const name = item.getAttribute('data-tpl-name') || 'Plantilla';
        this.showContextMenu(e, { type: 'template', id, name, isScripture: this.templateScope === 'scripture' });
      });
      item.addEventListener('dragstart', (e) => {
        const id = item.getAttribute('data-tpl-id');
        const name = item.getAttribute('data-tpl-name') || 'Plantilla';
        if (!id || !e.dataTransfer) return;
        e.dataTransfer.effectAllowed = 'copy';
        try {
          e.dataTransfer.setData('application/x-capyworship-session-ref', JSON.stringify({
            type: 'template',
            refId: id,
            name
          }));
          e.dataTransfer.setData('text/plain', name);
        } catch (_) { }
      });
    });

    sidebarEl.querySelectorAll('.btn-delete-tpl').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-delete-tpl-id');
        if (confirm("¿Deseas eliminar esta plantilla de la biblioteca?")) {
          if (this.templateScope === 'scripture') {
            if (!store.deleteScriptureTemplate(id)) {
              this.showToast("Debes conservar al menos una plantilla de versículos.", "warn");
              return;
            }
            this.populateTemplateForm(store.state.activeScriptureTemplate);
          } else {
            store.deleteTemplate(id);
            this.populateTemplateForm(store.state.activeTemplate);
          }
        }
      });
    });
  }

  getCurrentTemplateFormObject() {
    const name = document.getElementById('input-tpl-name')?.value.trim() || 'Plantilla Personalizada';
    const font = document.getElementById('select-tpl-font')?.value || 'Inter, sans-serif';
    const size = parseInt(document.getElementById('input-tpl-size')?.value || 52);
    const kerning = parseFloat(document.getElementById('input-tpl-kerning')?.value || 0);
    const leading = parseFloat(document.getElementById('input-tpl-leading')?.value || 1.25);
    const color = document.getElementById('input-tpl-color')?.value || '#ffffff';
    const align = document.getElementById('select-tpl-align')?.value || 'center';
    const textTransform = document.getElementById('check-tpl-uppercase')?.checked ? 'uppercase' : 'none';
    const maxlines = parseInt(document.getElementById('select-tpl-maxlines')?.value || 0);
    const posy = parseInt(document.getElementById('input-tpl-posy')?.value || 50);
    const bgHex = document.getElementById('input-tpl-bgcolor-hex')?.value || '#000000';
    const bgOpacity = parseFloat(document.getElementById('input-tpl-bgopacity')?.value || 0.4);
    const padding = parseInt(document.getElementById('input-tpl-padding')?.value || 20);
    const radius = parseInt(document.getElementById('input-tpl-radius')?.value || 8);
    const bgImage = document.getElementById('input-tpl-bgimage')?.value.trim() || "";

    const r = parseInt(bgHex.slice(1, 3), 16) || 0;
    const g = parseInt(bgHex.slice(3, 5), 16) || 0;
    const b = parseInt(bgHex.slice(5, 7), 16) || 0;
    const rgbaBg = `rgba(${r}, ${g}, ${b}, ${bgOpacity})`;

    const activeId = this.templateScope === 'scripture'
      ? (store.activeScriptureTemplateId || 'scripture-tpl-' + Date.now())
      : (store.activeTemplateId || 'tpl-' + Date.now());

    return {
      id: activeId,
      name,
      fontFamily: font,
      fontSize: size,
      letterSpacing: kerning,
      lineHeight: leading,
      color,
      textAlign: align,
      textTransform,
      maxLines: maxlines,
      posY: posy,
      bgColor: rgbaBg,
      padding,
      borderRadius: radius,
      bgImageUrl: bgImage
    };
  }

  populateTemplateForm(tpl) {
    if (!tpl) return;
    const nameEl = document.getElementById('input-tpl-name');
    const fontEl = document.getElementById('select-tpl-font');
    const sizeEl = document.getElementById('input-tpl-size');
    const valSizeEl = document.getElementById('val-tpl-size');
    const kerningEl = document.getElementById('input-tpl-kerning');
    const valKerningEl = document.getElementById('val-tpl-kerning');
    const leadingEl = document.getElementById('input-tpl-leading');
    const valLeadingEl = document.getElementById('val-tpl-leading');
    const colorEl = document.getElementById('input-tpl-color');
    const alignEl = document.getElementById('select-tpl-align');
    const uppercaseEl = document.getElementById('check-tpl-uppercase');
    const maxlinesEl = document.getElementById('select-tpl-maxlines');
    const posyEl = document.getElementById('input-tpl-posy');
    const valPosyEl = document.getElementById('val-tpl-posy');
    const bgHexEl = document.getElementById('input-tpl-bgcolor-hex');
    const bgOpacityEl = document.getElementById('input-tpl-bgopacity');
    const valOpacityEl = document.getElementById('val-tpl-bgopacity');
    const paddingEl = document.getElementById('input-tpl-padding');
    const valPaddingEl = document.getElementById('val-tpl-padding');
    const radiusEl = document.getElementById('input-tpl-radius');
    const valRadiusEl = document.getElementById('val-tpl-radius');
    const bgImageEl = document.getElementById('input-tpl-bgimage');

    if (nameEl) nameEl.value = tpl.name || "";
    if (fontEl) {
      const targetFont = tpl.fontFamily || "Inter, sans-serif";
      const hasOption = Array.from(fontEl.options).some(opt => opt.value === targetFont);
      if (!hasOption && targetFont) {
        const opt = document.createElement('option');
        opt.value = targetFont;
        opt.textContent = targetFont.replace(/['"]/g, '').split(',')[0].trim() || targetFont;
        const sysGroup = document.getElementById('optgroup-tpl-system-fonts');
        (sysGroup || fontEl).appendChild(opt);
      }
      fontEl.value = targetFont;
    }
    if (sizeEl) sizeEl.value = tpl.fontSize || 52;
    if (valSizeEl) valSizeEl.textContent = (tpl.fontSize || 52) + "px";
    if (kerningEl) kerningEl.value = tpl.letterSpacing || 0;
    if (valKerningEl) valKerningEl.textContent = (tpl.letterSpacing || 0) + "px";
    if (leadingEl) leadingEl.value = tpl.lineHeight || 1.25;
    if (valLeadingEl) valLeadingEl.textContent = tpl.lineHeight || 1.25;
    if (colorEl) colorEl.value = tpl.color || "#ffffff";
    if (alignEl) alignEl.value = tpl.textAlign || "center";
    if (uppercaseEl) uppercaseEl.checked = tpl.textTransform === 'uppercase';
    if (maxlinesEl) maxlinesEl.value = tpl.maxLines !== undefined ? tpl.maxLines : 0;
    if (posyEl) posyEl.value = tpl.posY !== undefined ? tpl.posY : 50;
    if (valPosyEl) valPosyEl.textContent = (tpl.posY !== undefined ? tpl.posY : 50) + "%";

    // Extraer Hex y Opacidad desde rgba si existe
    let hexBg = "#000000";
    let alphaBg = 0.4;
    if (tpl.bgColor) {
      const rgbaMatch = tpl.bgColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (rgbaMatch) {
        const r = parseInt(rgbaMatch[1]).toString(16).padStart(2, '0');
        const g = parseInt(rgbaMatch[2]).toString(16).padStart(2, '0');
        const b = parseInt(rgbaMatch[3]).toString(16).padStart(2, '0');
        hexBg = `#${r}${g}${b}`;
        alphaBg = rgbaMatch[4] !== undefined ? parseFloat(rgbaMatch[4]) : 1;
      }
    }

    if (bgHexEl) bgHexEl.value = hexBg;
    if (bgOpacityEl) bgOpacityEl.value = alphaBg;
    if (valOpacityEl) valOpacityEl.textContent = Math.round(alphaBg * 100) + "%";

    if (paddingEl) paddingEl.value = tpl.padding !== undefined ? tpl.padding : 20;
    if (valPaddingEl) valPaddingEl.textContent = (tpl.padding !== undefined ? tpl.padding : 20) + "px";
    if (radiusEl) radiusEl.value = tpl.borderRadius !== undefined ? tpl.borderRadius : 8;
    if (valRadiusEl) valRadiusEl.textContent = (tpl.borderRadius !== undefined ? tpl.borderRadius : 8) + "px";
    if (bgImageEl) bgImageEl.value = tpl.bgImageUrl || "";

    this.updateTemplateLivePreview();
  }

  updateTemplateLivePreview() {
    const textPreview = document.getElementById('template-preview-text');
    const textWrapper = document.getElementById('template-preview-text-wrapper');
    if (!textPreview || !textWrapper) return;

    const tpl = this.getCurrentTemplateFormObject();

    textWrapper.style.top = tpl.posY + '%';

    textPreview.style.fontFamily = tpl.fontFamily;
    textPreview.style.fontSize = Math.round(tpl.fontSize * 0.45) + 'px';
    textPreview.style.letterSpacing = tpl.letterSpacing + 'px';
    textPreview.style.lineHeight = tpl.lineHeight;
    textPreview.style.color = tpl.color;
    textPreview.style.textAlign = tpl.textAlign;
    textPreview.style.textTransform = tpl.textTransform || 'none';
    textPreview.style.backgroundColor = tpl.bgColor;
    textPreview.style.padding = Math.round(tpl.padding * 0.5) + 'px';
    textPreview.style.borderRadius = Math.round(tpl.borderRadius * 0.5) + 'px';

    if (tpl.maxLines > 0) {
      textPreview.style.display = '-webkit-box';
      textPreview.style['-webkit-line-clamp'] = tpl.maxLines;
      textPreview.style['-webkit-box-orient'] = 'vertical';
      textPreview.style.overflow = 'hidden';
    } else {
      textPreview.style.display = 'block';
      textPreview.style.overflow = 'visible';
    }
  }

  async populateSystemFonts() {
    let fontNames = [];
    if (window.electronAPI && typeof window.electronAPI.getSystemFonts === 'function') {
      try {
        const list = await window.electronAPI.getSystemFonts();
        if (Array.isArray(list)) fontNames = list;
      } catch (_) { }
    } else if (typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function') {
      try {
        const localFonts = await window.queryLocalFonts();
        fontNames = Array.from(new Set(localFonts.map(f => f.family).filter(Boolean))).sort((a, b) => a.localeCompare(b));
      } catch (_) { }
    }

    if (fontNames.length === 0) return;

    const builtinLower = new Set(['inter', 'outfit', 'montserrat', 'roboto', 'georgia', 'monospace']);
    const filtered = fontNames.filter(name => typeof name === 'string' && name.trim() && !builtinLower.has(name.trim().toLowerCase()));

    const tplSelect = document.getElementById('select-tpl-font');
    const tplSysGroup = document.getElementById('optgroup-tpl-system-fonts');
    if (tplSelect && tplSysGroup) {
      const currentVal = tplSelect.value;
      tplSysGroup.innerHTML = '';
      const frag = document.createDocumentFragment();
      for (const name of filtered) {
        const safeVal = `'${name.replace(/'/g, "\\'")}', sans-serif`;
        const opt = document.createElement('option');
        opt.value = safeVal;
        opt.textContent = name;
        opt.style.fontFamily = safeVal;
        frag.appendChild(opt);
      }
      tplSysGroup.appendChild(frag);
      if (currentVal && Array.from(tplSelect.options).some(o => o.value === currentVal)) {
        tplSelect.value = currentVal;
      }
    }

    const edFontSelect = document.getElementById('ed-font-family');
    if (edFontSelect) {
      const currentEdVal = edFontSelect.value;
      let edGroup = edFontSelect.querySelector('optgroup[data-system-fonts="true"]');
      if (!edGroup) {
        edGroup = document.createElement('optgroup');
        edGroup.label = 'Fuentes del Sistema';
        edGroup.setAttribute('data-system-fonts', 'true');
        edFontSelect.appendChild(edGroup);
      }
      edGroup.innerHTML = '';
      const frag = document.createDocumentFragment();
      for (const name of filtered) {
        const safeVal = `'${name.replace(/'/g, "\\'")}', sans-serif`;
        const opt = document.createElement('option');
        opt.value = safeVal;
        opt.textContent = name;
        frag.appendChild(opt);
      }
      edGroup.appendChild(frag);
      if (currentEdVal && Array.from(edFontSelect.options).some(o => o.value === currentEdVal)) {
        edFontSelect.value = currentEdVal;
      }
    }
  }

  bindTemplateEvents() {
    this.populateSystemFonts();
    const inputs = [
      'input-tpl-name', 'select-tpl-font', 'input-tpl-size', 'input-tpl-kerning',
      'input-tpl-leading', 'input-tpl-color', 'select-tpl-align', 'check-tpl-uppercase',
      'select-tpl-maxlines', 'input-tpl-posy', 'input-tpl-bgcolor-hex', 'input-tpl-bgopacity',
      'input-tpl-padding', 'input-tpl-radius', 'input-tpl-bgimage'
    ];

    inputs.forEach(id => {
      const el = document.getElementById(id);
      const handleInput = () => {
        if (id === 'input-tpl-size') document.getElementById('val-tpl-size').textContent = el.value + 'px';
        if (id === 'input-tpl-kerning') document.getElementById('val-tpl-kerning').textContent = el.value + 'px';
        if (id === 'input-tpl-leading') document.getElementById('val-tpl-leading').textContent = el.value;
        if (id === 'input-tpl-posy') document.getElementById('val-tpl-posy').textContent = el.value + '%';
        if (id === 'input-tpl-bgopacity') document.getElementById('val-tpl-bgopacity').textContent = Math.round(el.value * 100) + '%';
        if (id === 'input-tpl-padding') document.getElementById('val-tpl-padding').textContent = el.value + 'px';
        if (id === 'input-tpl-radius') document.getElementById('val-tpl-radius').textContent = el.value + 'px';

        this.updateTemplateLivePreview();

        // INSTANT REAL-TIME UPDATE TO ACTIVE TEMPLATE (SONGS OR SCRIPTURE INDEPENDENTLY)
        const updatedTpl = this.getCurrentTemplateFormObject();
        if (this.templateScope === 'scripture') {
          store.updateActiveScriptureTemplateProperties(updatedTpl);
        } else {
          store.updateActiveTemplateProperties(updatedTpl);
        }
      };

      el?.addEventListener('input', handleInput);
      el?.addEventListener('change', handleInput);
    });

    document.getElementById('btn-tpl-scope-songs')?.addEventListener('click', () => {
      this.setTemplateScope('songs');
    });
    document.getElementById('btn-tpl-scope-scripture')?.addEventListener('click', () => {
      this.setTemplateScope('scripture');
    });

    const applyCurrentTemplate = () => {
      const tplObj = this.getCurrentTemplateFormObject();
      if (this.templateScope === 'scripture') {
        store.saveScriptureTemplate(tplObj);
      } else {
        store.saveTemplate(tplObj);
        const activeDeck = store.activeDeck;
        if (activeDeck) {
          activeDeck.templateId = tplObj.id;
        }
      }
      this.renderTemplatesSidebar(store.state);
    };

    document.getElementById('btn-save-tpl')?.addEventListener('click', applyCurrentTemplate);

    // Modal Create Template
    const openModalTemplate = () => {
      this.closeAllModals();
      if (this.inputTemplateName) this.inputTemplateName.value = "";
      if (this.modalCreateTemplate) {
        this.modalCreateTemplate.classList.add('open');
        this.ensureModalInteractive(this.modalCreateTemplate, this.inputTemplateName);
      }
    };

    const closeModalTemplate = () => {
      if (this.modalCreateTemplate) {
        this.modalCreateTemplate.classList.remove('open');
      }
    };

    const saveNewTemplate = () => {
      const tplName = this.inputTemplateName ? this.inputTemplateName.value.trim() : "";
      if (tplName) {
        const isScripture = this.templateScope === 'scripture';
        const newId = (isScripture ? 'scripture-tpl-' : 'tpl-') + Date.now();
        const newTpl = {
          id: newId,
          name: tplName,
          category: isScripture ? 'Escrituras' : 'Estándar',
          fontFamily: 'Inter, sans-serif',
          fontSize: isScripture ? 44 : 52,
          letterSpacing: 0,
          lineHeight: isScripture ? 1.3 : 1.25,
          color: '#ffffff',
          textAlign: 'center',
          maxLines: 0,
          posY: 50,
          bgColor: isScripture ? 'rgba(15, 23, 42, 0.55)' : 'rgba(0, 0, 0, 0.4)',
          padding: 20,
          borderRadius: 10,
          bgImageUrl: ''
        };
        if (isScripture) {
          store.saveScriptureTemplate(newTpl);
        } else {
          store.saveTemplate(newTpl);
        }
        this.populateTemplateForm(newTpl);
        closeModalTemplate();
        this.showToast(`Plantilla de ${isScripture ? 'versículos' : 'canciones'} "${tplName}" creada.`, "success");
      } else {
        this.showToast("Por favor ingresa un nombre para la plantilla.", "warn");
        this.ensureModalInteractive(this.modalCreateTemplate, this.inputTemplateName);
      }
    };

    document.getElementById('btn-create-template')?.addEventListener('click', openModalTemplate);
    this.btnCloseCreateTemplateModal?.addEventListener('click', closeModalTemplate);
    this.btnCancelCreateTemplate?.addEventListener('click', closeModalTemplate);
    this.btnSaveTemplateConfirm?.addEventListener('click', saveNewTemplate);
    this.inputTemplateName?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        saveNewTemplate();
      }
    });
  }

  renderScriptureSubSidebar() {
    const listEl = document.getElementById('scripture-bibles-list');
    if (!listEl) return;

    const versions = getAllBibleVersions();
    const verCacheKey = JSON.stringify(versions.map(v => v.id + v.name)) + '|' + this.selectedBibleVersion;
    if (this.lastBibleSidebarCacheKey === verCacheKey) return;
    this.lastBibleSidebarCacheKey = verCacheKey;

    if (versions.length === 0) {
      listEl.innerHTML = `
        <div style="padding: 12px; font-size: 0.72rem; color: var(--text-muted); text-align: center; border: 1px dashed var(--border-color); border-radius: 6px; margin-top: 6px;">
          No hay Biblias cargadas.<br/><br/>
          Haz clic en <strong style="color: var(--accent-magenta); font-size: 1.1rem;">"+"</strong> para cargar una Biblia desde URL o JSON.
        </div>
      `;
      return;
    }

    if (!this.selectedBibleVersion || !versions.some(v => v.id === this.selectedBibleVersion)) {
      this.selectedBibleVersion = versions[0].id;
    }

    listEl.innerHTML = versions.map(ver => {
      const isActive = ver.id === this.selectedBibleVersion;
      return `
        <div class="folder-item ${isActive ? 'active' : ''}" data-bible-id="${ver.id}">
          <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; display: inline-flex; align-items: center; gap: 4px;">${iconSvg('book-open', { size: 13, className: 'lucide-icon icon-blue' })} ${ver.name}</span>
          <div style="display: flex; align-items: center; gap: 4px;">
            <span class="count">${ver.tag}</span>
            <button class="btn-delete-bible" data-bible-id="${ver.id}" data-bible-name="${ver.name.replace(/"/g, '&quot;')}" title="Eliminar Biblia" style="background: none; border: none; color: #ef4444; cursor: pointer; padding: 2px 4px; border-radius: 4px; display: inline-flex; align-items: center;">${iconSvg('trash-2', { size: 13, color: '#ef4444' })}</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.folder-item').forEach(item => {
      const verId = item.getAttribute('data-bible-id');
      const verObj = versions.find(v => v.id === verId);

      item.addEventListener('click', (e) => {
        if (e.target.classList.contains('btn-delete-bible') || e.target.closest('.btn-delete-bible')) return;
        this.selectedBibleVersion = verId;
        this.renderScriptureSubSidebar();
        this.renderScripture3ColView();
        if (this.activeVerseData) this.projectActiveVerse();
      });

      if (verObj) {
        item.addEventListener('contextmenu', (e) => {
          this.showContextMenu(e, { type: 'bible', id: verObj.id, name: verObj.name });
        });
      }
    });

    listEl.querySelectorAll('.btn-delete-bible').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const bId = btn.getAttribute('data-bible-id');
        const bName = btn.getAttribute('data-bible-name');
        this.executeDeleteTarget({ type: 'bible', id: bId, name: bName });
      });
    });
  }

  renderScripture3ColView() {
    const booksListEl = document.getElementById('scripture-books-list');
    const chaptersListEl = document.getElementById('scripture-chapters-list');
    const versesListEl = document.getElementById('scripture-verses-list');
    const countBooksEl = document.getElementById('count-scripture-books');
    const labelBookEl = document.getElementById('label-scripture-book');
    const labelChapterRefEl = document.getElementById('label-scripture-chapter-ref');
    const activeRefTagEl = document.getElementById('scripture-active-ref');
    const autocompleteHintEl = document.getElementById('scripture-autocomplete-hint');

    if (!booksListEl || !chaptersListEl || !versesListEl) return;

    const scriptureCacheKey = `${this.selectedBookId}|${this.selectedChapter}|${this.selectedBibleVersion}|${this.scriptureQuery}`;
    if (this.lastScriptureCacheKey === scriptureCacheKey) return;
    this.lastScriptureCacheKey = scriptureCacheKey;

    const normQuery = (this.scriptureQuery || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    // 1. Filter Books
    let matchedBooks = BIBLE_BOOKS;
    this.matchedBookSuggestion = null;

    const rawQuery = String(this.scriptureQuery || '');
    const parsedForHint = this.parseScriptureReference(rawQuery);
    const hasColonInQuery = rawQuery.includes(':');
    const hasTrailingNumber = /\d+\s*$/.test(rawQuery);

    if (normQuery) {
      const bookQueryPart = parsedForHint
        ? parsedForHint.book.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        : normQuery;

      matchedBooks = BIBLE_BOOKS.filter(b => {
        const normName = b.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return normName.includes(bookQueryPart);
      });

      // Find prefix match for Tab autocomplete (only when user hasn't typed a chapter yet)
      const prefixMatch = BIBLE_BOOKS.find(b => {
        const normName = b.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return normName.startsWith(normQuery);
      });

      if (parsedForHint && parsedForHint.book && parsedForHint.chapter !== null && !hasColonInQuery) {
        this.matchedBookSuggestion = parsedForHint.book;
        if (autocompleteHintEl) {
          autocompleteHintEl.textContent = `Tab ↹ ${parsedForHint.book.name} ${parsedForHint.chapter}:`;
          autocompleteHintEl.style.display = 'block';
        }
      } else if (prefixMatch && !hasColonInQuery && !hasTrailingNumber) {
        this.matchedBookSuggestion = prefixMatch;
        if (autocompleteHintEl) {
          autocompleteHintEl.textContent = `Tab ↹ ${prefixMatch.name} `;
          autocompleteHintEl.style.display = 'block';
        }
      } else if (autocompleteHintEl) {
        autocompleteHintEl.style.display = 'none';
      }
    } else if (autocompleteHintEl) {
      autocompleteHintEl.style.display = 'none';
    }

    if (countBooksEl) countBooksEl.textContent = matchedBooks.length;

    // Render Books Column
    booksListEl.innerHTML = matchedBooks.map(book => {
      const isActive = book.id === this.selectedBookId;
      const isMatch = normQuery && book.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(normQuery);
      return `
        <div class="scripture-book-item ${isActive ? 'active' : ''} ${isMatch ? 'match-search' : ''}" data-book-id="${book.id}">
          <span>${book.name}</span>
          <span style="font-size:0.65rem; opacity:0.7;">${book.chapters} cap</span>
        </div>
      `;
    }).join('');

    booksListEl.querySelectorAll('.scripture-book-item').forEach(item => {
      item.addEventListener('click', () => {
        this.selectedBookId = item.getAttribute('data-book-id');
        this.selectedChapter = 1;
        this.selectedVerseRange = null;
        this.renderScripture3ColView();
      });
    });

    // 2. Selected Book & Chapters Column
    const activeBookObj = BIBLE_BOOKS.find(b => b.id === this.selectedBookId) || BIBLE_BOOKS[0];
    if (labelBookEl) labelBookEl.textContent = activeBookObj.name;

    if (this.selectedChapter > activeBookObj.chapters) {
      this.selectedChapter = 1;
    }

    const chapterCount = activeBookObj.chapters;
    const chaptersArray = Array.from({ length: chapterCount }, (_, i) => i + 1);

    chaptersListEl.innerHTML = chaptersArray.map(chapNum => {
      const isActive = chapNum === this.selectedChapter;
      return `
        <button class="scripture-chapter-btn ${isActive ? 'active' : ''}" data-chap-num="${chapNum}">
          ${chapNum}
        </button>
      `;
    }).join('');

    chaptersListEl.querySelectorAll('.scripture-chapter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.selectedChapter = parseInt(btn.getAttribute('data-chap-num'));
        this.selectedVerseRange = null;
        this.renderScripture3ColView();
      });
    });

    // 3. Verses Column
    let activeRefText = `${activeBookObj.name} ${this.selectedChapter}`;
    const allChapterVerses = getChapterVerses(this.selectedBookId, this.selectedChapter, this.selectedBibleVersion);
    let verses = allChapterVerses;
    if (this.selectedVerseRange && this.selectedVerseRange.start !== null) {
      const { start, end } = this.selectedVerseRange;
      activeRefText = start === end
        ? `${activeBookObj.name} ${this.selectedChapter}:${start}`
        : `${activeBookObj.name} ${this.selectedChapter}:${start}-${end}`;
      const filteredVerses = allChapterVerses.filter(v => Number(v.number) >= start && Number(v.number) <= end);
      if (filteredVerses.length > 0) {
        verses = filteredVerses;
      }
    }
    if (labelChapterRefEl) labelChapterRefEl.textContent = activeRefText;
    if (activeRefTagEl) activeRefTagEl.innerHTML = this.selectedBibleVersion ? `${iconSvg('book-open', { size: 13, className: 'lucide-icon icon-blue' })} ${activeRefText} (${this.selectedBibleVersion})` : `${iconSvg('book-open', { size: 13, className: 'lucide-icon icon-muted' })} Ninguna Biblia Seleccionada`;

    if (verses.length === 0) {
      versesListEl.innerHTML = `
        <div style="padding: 30px; text-align: center; color: var(--text-muted); font-size: 0.82rem; width: 100%;">
          <div style="margin-bottom: 8px;">${iconSvg('book-open', { size: 36, className: 'lucide-icon icon-muted' })}</div>
          No hay pasajes disponibles en esta vista.<br/><br/>
          Por favor presiona el botón <strong style="color: var(--accent-magenta); font-size: 1rem;">"+"</strong> en el panel lateral izquierdo para cargar una Biblia en formato JSON.
        </div>
      `;
      return;
    }

    versesListEl.innerHTML = verses.map(v => `
      <div class="scripture-verse-item" data-verse-num="${v.number}" data-verse-text="${v.text.replace(/"/g, '&quot;')}">
        <span class="scripture-verse-num">${v.number}</span>
        <span class="scripture-verse-text">${v.text}</span>
      </div>
    `).join('');

    // Bind verse click (Project verse live with smart splitting & ref subscript)
    versesListEl.querySelectorAll('.scripture-verse-item').forEach(item => {
      item.addEventListener('click', () => {
        const vNum = item.getAttribute('data-verse-num');
        const vText = item.getAttribute('data-verse-text');
        const fullTitle = `${activeBookObj.name} ${this.selectedChapter}:${vNum} (${this.selectedBibleVersion})`;

        this.activeVerseData = { vNum, vText, fullTitle };
        this.projectActiveVerse();
      });
    });
  }

  bindCalendarEvents() {
    const modalEvt = document.getElementById('modal-create-event');
    const inputTitle = document.getElementById('input-event-title');
    const inputDate = document.getElementById('input-event-date');
    const inputTime = document.getElementById('input-event-time');
    const selectCat = document.getElementById('input-event-category');
    const inputNotes = document.getElementById('input-event-notes');

    const openModalEvt = () => {
      this.closeAllModals();
      if (modalEvt) {
        modalEvt.classList.add('open');
        const todayStr = new Date().toISOString().split('T')[0];
        if (inputDate && !inputDate.value) inputDate.value = todayStr;
        if (inputTime && !inputTime.value) inputTime.value = "19:00";
        this.ensureModalInteractive(modalEvt, inputTitle);
      }
    };

    const closeModalEvt = () => {
      if (modalEvt) {
        modalEvt.classList.remove('open');
        if (inputTitle) inputTitle.value = "";
        if (inputNotes) inputNotes.value = "";
      }
    };

    document.getElementById('btn-open-create-event-modal')?.addEventListener('click', openModalEvt);
    document.getElementById('btn-create-event-dock')?.addEventListener('click', openModalEvt);
    document.getElementById('btn-close-event-modal')?.addEventListener('click', closeModalEvt);
    document.getElementById('btn-cancel-event')?.addEventListener('click', closeModalEvt);

    document.getElementById('btn-save-event')?.addEventListener('click', () => {
      const title = inputTitle?.value.trim();
      const date = inputDate?.value;
      const time = inputTime?.value;
      const category = selectCat?.value;
      const notes = inputNotes?.value.trim();

      if (!title) {
        this.showToast("Por favor ingresa un título para el evento.", "warn");
        this.ensureModalInteractive(modalEvt, inputTitle);
        return;
      }

      calendarManager.addEvent(title, date, time, category, notes);
      closeModalEvt();
      this.showToast(`Evento "${title}" guardado en el calendario.`, "success");
    });

    document.getElementById('btn-cal-prev-month')?.addEventListener('click', () => calendarManager.changeMonth(-1));
    document.getElementById('btn-cal-next-month')?.addEventListener('click', () => calendarManager.changeMonth(1));
    document.getElementById('btn-cal-today')?.addEventListener('click', () => calendarManager.setToday());

    document.querySelectorAll('#calendar-categories-list .filter-item').forEach(item => {
      item.addEventListener('click', () => {
        document.querySelectorAll('#calendar-categories-list .filter-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
        const filterVal = item.getAttribute('data-cal-filter');
        calendarManager.setFilter(filterVal);
      });
    });
  }

  bindLoadBibleModalEvents() {
    const modal = document.getElementById('modal-load-bible');
    const btnOpen = document.getElementById('btn-open-load-bible-modal');
    const btnClose = document.getElementById('btn-close-load-bible-modal');
    const btnCancel = document.getElementById('btn-cancel-load-bible');
    const btnSubmit = document.getElementById('btn-submit-load-bible');
    const btnSelectFile = document.getElementById('btn-select-bible-file');
    const inputFile = document.getElementById('input-bible-file');
    const inputUrl = document.getElementById('input-bible-url');
    const statusEl = document.getElementById('bible-load-status');
    const fileLabel = document.getElementById('label-selected-bible-file');
    const catalogListEl = document.getElementById('bible-catalog-list');
    const catalogSearchEl = document.getElementById('input-bible-catalog-search');
    const langFilterBtns = document.querySelectorAll('.btn-bible-lang-filter');

    let loadedFileJSON = null;
    let catalogItems = [...DEFAULT_SNAPSHOT_BIBLES];
    let activeCatalogLang = 'ALL';
    let catalogQuery = '';

    const renderCatalog = () => {
      if (!catalogListEl) return;
      const installed = getAllBibleVersions();
      const normQ = this.normalizeSearchText(catalogQuery);

      const available = catalogItems.filter(item => {
        if (isSnapshotBibleInstalled(item, installed)) return false;
        if (activeCatalogLang !== 'ALL' && item.lang !== activeCatalogLang) return false;
        if (normQ) {
          const haystack = this.normalizeSearchText(`${item.abbr} ${item.name} ${item.lang}`);
          if (!haystack.includes(normQ)) return false;
        }
        return true;
      });

      if (available.length === 0) {
        catalogListEl.innerHTML = `
          <div style="padding: 18px; text-align: center; font-size: 0.76rem; color: var(--text-muted);">
            ${catalogItems.every(it => isSnapshotBibleInstalled(it, installed))
            ? 'Todas las biblias del catálogo ya están instaladas.'
            : 'No hay biblias disponibles sin instalar que coincidan con el filtro.'}
          </div>
        `;
        return;
      }

      catalogListEl.innerHTML = available.map(item => `
        <div class="bible-catalog-row" style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 6px; background: var(--bg-card); border: 1px solid var(--border-color);">
          <div style="display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1;">
            <span style="background: rgba(255, 122, 0, 0.18); color: var(--color-brand-amber); border: 1px solid rgba(255, 122, 0, 0.45); font-size: 0.68rem; font-weight: 800; padding: 2px 6px; border-radius: 4px; flex-shrink: 0;">${item.abbr}</span>
            <div style="min-width: 0; flex: 1;">
              <div style="font-size: 0.78rem; font-weight: 600; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${item.name}">${item.name}</div>
              <div style="font-size: 0.66rem; color: var(--text-muted);">${item.lang} • ${item.books} libros</div>
            </div>
          </div>
          <button type="button" class="btn-install-catalog-bible" data-bible-url="${item.url}" data-bible-name="${item.name.replace(/"/g, '&quot;')}" style="background: var(--color-brand-orange); color: #FFFFFF; border: none; border-radius: 6px; padding: 5px 11px; font-size: 0.72rem; font-weight: 600; cursor: pointer; flex-shrink: 0; transition: background-color 150ms ease;">
            Instalar
          </button>
        </div>
      `).join('');

      catalogListEl.querySelectorAll('.btn-install-catalog-bible').forEach(btn => {
        btn.addEventListener('click', async () => {
          const targetUrl = btn.getAttribute('data-bible-url');
          const targetName = btn.getAttribute('data-bible-name');
          if (!targetUrl) return;
          btn.disabled = true;
          btn.textContent = 'Instalando...';
          btn.style.opacity = '0.7';
          if (statusEl) {
            statusEl.textContent = `⏳ Descargando "${targetName}"...`;
            statusEl.style.color = 'var(--color-brand-amber)';
            statusEl.style.display = 'block';
          }
          try {
            const newBible = await fetchAndLoadBibleFromUrl(targetUrl);
            if (newBible) {
              this.selectedBibleVersion = newBible.id;
              this.lastBibleSidebarCacheKey = null;
              this.renderScriptureSubSidebar();
              this.renderScripture3ColView();
              renderCatalog();
              if (statusEl) {
                statusEl.textContent = `✓ "${newBible.name}" instalada correctamente.`;
                statusEl.style.color = '#34d399';
                statusEl.style.display = 'block';
              }
              this.showToast(`Biblia "${newBible.name}" instalada.`, "success");
            }
          } catch (err) {
            btn.disabled = false;
            btn.textContent = 'Instalar';
            btn.style.opacity = '1';
            if (statusEl) {
              statusEl.textContent = `❌ Error al instalar: ${err.message}`;
              statusEl.style.color = '#f87171';
              statusEl.style.display = 'block';
            }
          }
        });
      });
    };

    langFilterBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        activeCatalogLang = btn.getAttribute('data-lang') || 'ALL';
        langFilterBtns.forEach(b => {
          const isAct = b === btn;
          b.classList.toggle('active', isAct);
          b.style.background = isAct ? 'var(--color-brand-orange)' : 'transparent';
          b.style.borderColor = isAct ? 'var(--color-brand-orange)' : 'var(--border-color)';
          b.style.color = isAct ? '#FFFFFF' : 'var(--text-muted)';
        });
        renderCatalog();
      });
    });

    catalogSearchEl?.addEventListener('input', (e) => {
      catalogQuery = e.target.value || '';
      renderCatalog();
    });

    const openModal = () => {
      this.closeAllModals();
      if (modal) {
        modal.classList.add('open');
        this.ensureModalInteractive(modal, catalogSearchEl || inputUrl);
      }
      if (statusEl) statusEl.style.display = 'none';
      loadedFileJSON = null;
      if (fileLabel) fileLabel.textContent = 'Ningún archivo seleccionado';
      renderCatalog();
      fetchAvailableSnapshotBibles().then(list => {
        if (Array.isArray(list) && list.length > 0) {
          catalogItems = list;
          renderCatalog();
        }
      }).catch(() => { });
    };

    const closeModal = () => {
      if (modal) modal.classList.remove('open');
      loadedFileJSON = null;
    };

    btnOpen?.addEventListener('click', openModal);
    btnClose?.addEventListener('click', closeModal);
    btnCancel?.addEventListener('click', closeModal);

    btnSelectFile?.addEventListener('click', () => inputFile?.click());

    inputFile?.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;

      if (fileLabel) fileLabel.textContent = file.name;

      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          loadedFileJSON = JSON.parse(event.target.result);
          if (statusEl) {
            statusEl.textContent = `✓ Archivo '${file.name}' listo para cargar.`;
            statusEl.style.color = '#34d399';
            statusEl.style.display = 'block';
          }
        } catch (err) {
          if (statusEl) {
            statusEl.innerHTML = `${iconSvg('x-circle', { size: 13, color: '#ef4444' })} Error: El archivo no es un JSON válido.`;
            statusEl.style.color = '#f87171';
            statusEl.style.display = 'block';
          }
        }
      };
      reader.readAsText(file);
    });

    btnSubmit?.addEventListener('click', async () => {
      const url = inputUrl?.value.trim();

      if (statusEl) {
        statusEl.textContent = '⏳ Descargando y procesando estructura de la Biblia...';
        statusEl.style.color = '#38bdf8';
        statusEl.style.display = 'block';
      }

      try {
        let newBible = null;
        if (loadedFileJSON) {
          newBible = parseAndAddCustomBible(loadedFileJSON, fileLabel?.textContent || 'Archivo Local');
        } else if (url) {
          newBible = await fetchAndLoadBibleFromUrl(url);
        } else {
          this.showToast("Por favor ingresa una URL o selecciona un archivo JSON de Biblia.", "warn");
          this.ensureModalInteractive(modal, inputUrl);
          return;
        }

        if (newBible) {
          this.selectedBibleVersion = newBible.id;
          this.renderScriptureSubSidebar();
          this.renderScripture3ColView();
          closeModal();
          this.showToast(`Biblia "${newBible.name}" cargada y seleccionada exitosamente.`, "success");
        }
      } catch (err) {
        if (statusEl) {
          statusEl.innerHTML = `${iconSvg('x-circle', { size: 13, color: '#ef4444' })} ${err.message}`;
          statusEl.style.color = '#f87171';
          statusEl.style.display = 'block';
        }
      }
    });
  }

  projectActiveVerse() {
    if (!this.activeVerseData) return;
    const { vText, fullTitle } = this.activeVerseData;
    const maxLines = store.state.scriptureMaxLines;
    const splitLong = store.state.scriptureSplitLong;
    const showRef = store.state.scriptureShowRef;

    const chunks = splitLong ? splitVerseText(vText, maxLines) : [vText];
    const firstChunk = chunks[0];
    const refLine = showRef ? `\n<span class="slide-scripture-ref">${fullTitle}</span>` : '';

    store.setLiveScripture(`${firstChunk}${refLine}`);
  }

  populateScriptureSettingsForm() {
    const selTemplate = document.getElementById('select-scripture-template');
    const selMaxLines = document.getElementById('select-scripture-maxlines');
    const selFont = document.getElementById('select-scripture-font');
    const selSplit = document.getElementById('select-scripture-split');
    const chkShowRef = document.getElementById('check-scripture-show-ref');

    if (selTemplate && Array.isArray(store.scriptureTemplates)) {
      const optionsKey = store.scriptureTemplates.map(t => `${t.id}:${t.name}`).join('|');
      if (selTemplate.getAttribute('data-tpl-key') !== optionsKey) {
        selTemplate.innerHTML = store.scriptureTemplates
          .map(t => `<option value="${t.id}">${t.name}</option>`)
          .join('');
        selTemplate.setAttribute('data-tpl-key', optionsKey);
      }
      if (document.activeElement !== selTemplate && selTemplate.value !== store.activeScriptureTemplateId) {
        selTemplate.value = store.activeScriptureTemplateId;
      }
    }
    if (selMaxLines && document.activeElement !== selMaxLines && selMaxLines.value !== String(store.state.scriptureMaxLines)) {
      selMaxLines.value = String(store.state.scriptureMaxLines);
    }
    if (selFont && document.activeElement !== selFont && selFont.value !== store.state.scriptureFont) {
      selFont.value = store.state.scriptureFont;
    }
    if (selSplit && document.activeElement !== selSplit && selSplit.value !== String(store.state.scriptureSplitLong)) {
      selSplit.value = String(store.state.scriptureSplitLong);
    }
    if (chkShowRef && document.activeElement !== chkShowRef && chkShowRef.checked !== store.state.scriptureShowRef) {
      chkShowRef.checked = store.state.scriptureShowRef;
    }
  }

  parseScriptureReference(rawQuery = '') {
    const trimmed = String(rawQuery || '').trim();
    if (!trimmed) return null;

    // Soporta "Juan 3:16", "mateo 10:4-12", "Mateo 10:", "Mateo 10: 4 - 12", "1 Corintios 13:4-7", "Cantar de los Cantares 2:1-4"
    const refRegex = /^([1-3]?\s*[a-zA-ZñÑáéíóúÁÉÍÓÚ]+(?:\s+[a-zA-ZñÑáéíóúÁÉÍÓÚ]+)*)(?:\s+(\d+))?(?:\s*:\s*(\d+)?(?:\s*[-–]\s*(\d+)?)?)?$/i;
    const match = trimmed.match(refRegex);
    if (!match) return null;

    const rawBookName = match[1].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
    const matchedBook =
      BIBLE_BOOKS.find(b => {
        const bNorm = b.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return bNorm === rawBookName;
      }) ||
      BIBLE_BOOKS.find(b => {
        const bNorm = b.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return bNorm.startsWith(rawBookName);
      }) ||
      BIBLE_BOOKS.find(b => {
        const bNorm = b.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return bNorm.includes(rawBookName);
      });
    if (!matchedBook) return null;

    let chapter = null;
    if (match[2]) {
      const chapNum = parseInt(match[2], 10);
      if (chapNum >= 1 && chapNum <= matchedBook.chapters) {
        chapter = chapNum;
      }
    }

    let startVerse = match[3] ? parseInt(match[3], 10) : null;
    let endVerse = match[4] ? parseInt(match[4], 10) : startVerse;
    if (startVerse !== null && endVerse !== null && endVerse < startVerse) {
      [startVerse, endVerse] = [endVerse, startVerse];
    }

    return {
      book: matchedBook,
      chapter,
      startVerse,
      endVerse,
      hasColon: trimmed.includes(':')
    };
  }

  bindScriptureEvents() {
    const searchInput = document.getElementById('input-scripture-search');

    searchInput?.addEventListener('input', () => {
      this.scriptureQuery = searchInput.value;
      const parsed = this.parseScriptureReference(this.scriptureQuery);

      if (parsed) {
        this.selectedBookId = parsed.book.id;
        if (parsed.chapter !== null) {
          this.selectedChapter = parsed.chapter;
        }
        this.selectedVerseRange = parsed.startVerse !== null
          ? { start: parsed.startVerse, end: parsed.endVerse }
          : null;
      } else {
        this.selectedVerseRange = null;
      }

      this.renderScripture3ColView();
    });

    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        const currentVal = searchInput.value || '';
        const parsed = this.parseScriptureReference(currentVal);

        // 1. Libro + capítulo válido sin ":" todavía -> completar con ":" para escribir el versículo
        if (parsed && parsed.book && parsed.chapter !== null && !currentVal.includes(':')) {
          e.preventDefault();
          const completed = `${parsed.book.name} ${parsed.chapter}:`;
          this.scriptureQuery = completed;
          searchInput.value = completed;
          this.selectedBookId = parsed.book.id;
          this.selectedChapter = parsed.chapter;
          this.selectedVerseRange = null;
          this.renderScripture3ColView();
          return;
        }

        // 2. Prefijo de libro (sin capítulo todavía) -> autocompletar nombre del libro + espacio
        const bookTarget = this.matchedBookSuggestion || (parsed && parsed.chapter === null && !/\d/.test(currentVal.replace(/^[1-3]\s*/, '')) ? parsed.book : null);
        if (bookTarget && !currentVal.includes(':')) {
          e.preventDefault();
          const completed = `${bookTarget.name} `;
          this.scriptureQuery = completed;
          searchInput.value = completed;
          this.selectedBookId = bookTarget.id;
          this.selectedChapter = 1;
          this.selectedVerseRange = null;
          this.renderScripture3ColView();
        }
      }
    });

    // Dock Scripture Settings Form Handlers (Real-time Instant Updating)
    document.getElementById('select-scripture-template')?.addEventListener('change', (e) => {
      store.setActiveScriptureTemplate(e.target.value);
      if (this.activeVerseData) this.projectActiveVerse();
      this.renderScripture3ColView();
    });

    document.getElementById('btn-edit-scripture-templates')?.addEventListener('click', () => {
      const tplTab = document.querySelector('.res-tab[data-res="templates"]');
      if (tplTab) tplTab.click();
      this.setTemplateScope('scripture');
    });

    document.getElementById('select-scripture-maxlines')?.addEventListener('change', (e) => {
      store.setScriptureSettings({ maxLines: parseInt(e.target.value) });
      this.projectActiveVerse();
      this.renderScripture3ColView();
    });

    document.getElementById('select-scripture-font')?.addEventListener('change', (e) => {
      store.setScriptureSettings({ font: e.target.value });
      this.projectActiveVerse();
      this.renderScripture3ColView();
    });

    document.getElementById('select-scripture-split')?.addEventListener('change', (e) => {
      store.setScriptureSettings({ splitLong: e.target.value === 'true' });
      this.projectActiveVerse();
      this.renderScripture3ColView();
    });

    document.getElementById('check-scripture-show-ref')?.addEventListener('change', (e) => {
      store.setScriptureSettings({ showRef: e.target.checked });
      this.projectActiveVerse();
      this.renderScripture3ColView();
    });

    // Convert current scripture passage (or typed verse/range like "genesis 1:10-11") to permanent show deck
    document.getElementById('btn-convert-scripture-to-show')?.addEventListener('click', () => {
      const searchVal = document.getElementById('input-scripture-search')?.value || this.scriptureQuery || '';
      const parsed = this.parseScriptureReference(searchVal);
      if (parsed) {
        this.selectedBookId = parsed.book.id;
        if (parsed.chapter !== null) this.selectedChapter = parsed.chapter;
        this.selectedVerseRange = parsed.startVerse !== null
          ? { start: parsed.startVerse, end: parsed.endVerse }
          : null;
      }

      const activeBookObj = BIBLE_BOOKS.find(b => b.id === this.selectedBookId) || BIBLE_BOOKS[0];
      const allVerses = getChapterVerses(this.selectedBookId, this.selectedChapter, this.selectedBibleVersion);

      let verses = allVerses;
      let refLabel = `${activeBookObj.name} ${this.selectedChapter}`;
      if (this.selectedVerseRange && this.selectedVerseRange.start !== null) {
        const { start, end } = this.selectedVerseRange;
        const filtered = allVerses.filter(v => Number(v.number) >= start && Number(v.number) <= end);
        if (filtered.length === 0) {
          this.showToast(`No se encontraron los versículos ${start}${end !== start ? `-${end}` : ''} en ${activeBookObj.name} ${this.selectedChapter}.`, 'warn');
          return;
        }
        verses = filtered;
        refLabel = start === end
          ? `${activeBookObj.name} ${this.selectedChapter}:${start}`
          : `${activeBookObj.name} ${this.selectedChapter}:${start}-${end}`;
      }

      const title = `${refLabel} (${this.selectedBibleVersion})`;
      const maxLines = store.state.scriptureMaxLines;
      const splitLong = store.state.scriptureSplitLong;
      const showRef = store.state.scriptureShowRef;

      const passageBlocks = [];
      verses.forEach(v => {
        const fullRef = `${activeBookObj.name} ${this.selectedChapter}:${v.number} (${this.selectedBibleVersion})`;
        const chunks = splitLong ? splitVerseText(v.text, maxLines) : [v.text];

        chunks.forEach((chunk, cIdx) => {
          const refPart = showRef ? `\n<span class="slide-scripture-ref">${fullRef}${chunks.length > 1 ? ` (${cIdx + 1}/${chunks.length})` : ''}</span>` : '';
          passageBlocks.push(`${v.number}. ${chunk}${refPart}`);
        });
      });

      const rawPassageText = passageBlocks.join('\n\n');
      const scriptureTplId = store.activeScriptureTemplateId
        || store.state.activeScriptureTemplate?.id
        || store.scriptureTemplates?.[0]?.id
        || '';
      store.createNewShow(title, "Lectura", rawPassageText, {
        templateId: scriptureTplId,
        splitMode: 'paragraph',
        maxLines: 0,
        preserveBlocks: true
      });
      this.showToast(`Se ha creado el show "${title}" con ${passageBlocks.length} diapositivas (manteniendo plantilla de Escrituras).`, "success");
    });
  }

  bindObsResolumeModalEvents() {
    const modal = document.getElementById('modal-obs-resolume-settings');
    const btnOpen = document.getElementById('btn-quick-settings');
    const btnClose = document.getElementById('btn-close-obs-settings');
    const btnCancel = document.getElementById('btn-cancel-obs-settings');
    const btnCopyLan = document.getElementById('btn-copy-lan-audience-url');
    const inputLanUrl = document.getElementById('input-lan-audience-url');
    const inputLanMdnsUrl = document.getElementById('input-lan-mdns-url');
    const btnCopyLanMdns = document.getElementById('btn-copy-lan-mdns-url');
    const lblLanMdnsHint = document.getElementById('lbl-lan-mdns-hint');
    const badgeLanStatus = document.getElementById('badge-lan-audience-status');
    const lanExtraUrlsEl = document.getElementById('lan-audience-extra-urls');
    const btnCopyMixed = document.getElementById('btn-copy-obs-url');
    const btnCopyForce = document.getElementById('btn-copy-obs-force-url');
    const inputMixedUrl = document.getElementById('input-obs-mixed-url');
    const inputForceUrl = document.getElementById('input-obs-force-url');
    const statusBadge = document.getElementById('badge-audience-server-status');
    const checkAlphaBg = document.getElementById('check-modal-alpha-bg');
    const checkResolumeEnabled = document.getElementById('check-resolume-enabled');
    const inputResolumeHost = document.getElementById('input-resolume-host');
    const inputResolumePort = document.getElementById('input-resolume-port');
    const inputTestCol = document.getElementById('input-resolume-test-col');
    const btnTestCol = document.getElementById('btn-test-resolume-col');
    const btnSaveResolume = document.getElementById('btn-save-resolume-settings');

    if (window.electronAPI?.getAppSettings) {
      window.electronAPI.getAppSettings().then((settings) => {
        if (settings) {
          resolumeClient.loadConfig(settings);
        }
      }).catch(() => { });
    }

    const syncModalFields = async () => {
      this.syncSettingsModeUI();

      if (checkAlphaBg) {
        checkAlphaBg.checked = Boolean(store.state.forceTransparentBackground);
      }
      const cfg = resolumeClient.getConfig();
      if (checkResolumeEnabled) checkResolumeEnabled.checked = Boolean(cfg.enabled);
      if (inputResolumeHost) inputResolumeHost.value = cfg.host || '127.0.0.1';
      if (inputResolumePort) inputResolumePort.value = String(cfg.port || 8080);

      if (!this.features.httpServer) {
        if (inputLanMdnsUrl) inputLanMdnsUrl.value = '';
        if (btnCopyLanMdns) btnCopyLanMdns.disabled = true;
        if (inputLanUrl) inputLanUrl.value = '';
        if (btnCopyLan) btnCopyLan.disabled = true;
        if (badgeLanStatus) badgeLanStatus.textContent = 'Apagado (Modo Lite)';
        if (lanExtraUrlsEl) lanExtraUrlsEl.style.display = 'none';
        this.renderRemoteControlSettings(null);
        return;
      }

      let serverInfo = null;
      if (window.electronAPI?.getAudienceServerInfo) {
        try {
          serverInfo = await window.electronAPI.getAudienceServerInfo();
        } catch (_) { }
      }
      if (!serverInfo || !serverInfo.lanUrl) {
        const probeUrls = ['/api/network-info', 'http://127.0.0.1:3456/api/network-info'];
        for (const probeUrl of probeUrls) {
          try {
            const res = await fetch(probeUrl, { cache: 'no-store' });
            if (res.ok) {
              const data = await res.json();
              if (data && typeof data === 'object') {
                serverInfo = serverInfo ? { ...serverInfo, ...data } : data;
                if (serverInfo.lanUrl) break;
              }
            }
          } catch (_) { }
        }
      }

      if (serverInfo) {
        this.renderRemoteControlSettings(serverInfo);
        if (inputMixedUrl && serverInfo.url) inputMixedUrl.value = serverInfo.url;
        if (inputForceUrl && serverInfo.forceUrl) inputForceUrl.value = serverInfo.forceUrl;
        const mdnsUrl = serverInfo.mdnsUrl || '';
        const ipUrl = serverInfo.lanUrl || '';
        if (inputLanMdnsUrl) {
          if (mdnsUrl) {
            inputLanMdnsUrl.value = mdnsUrl;
            inputLanMdnsUrl.placeholder = '';
          } else {
            inputLanMdnsUrl.value = '';
            inputLanMdnsUrl.placeholder = 'DNS local inactivo (verificá conexión Wi-Fi/Ethernet o puerto UDP 5353)';
          }
        }
        if (btnCopyLanMdns) {
          btnCopyLanMdns.disabled = !mdnsUrl;
        }
        if (lblLanMdnsHint) {
          lblLanMdnsHint.textContent = mdnsUrl
            ? 'Enlace Fijo (DNS Local — no cambia aunque cambie la IP):'
            : 'Enlace Fijo (DNS Local — no disponible en esta red):';
        }
        if (inputLanUrl) {
          if (ipUrl) {
            inputLanUrl.value = ipUrl;
            inputLanUrl.placeholder = '';
          } else {
            inputLanUrl.value = '';
            inputLanUrl.placeholder = 'No se detectó IP de red local (conectate a Wi-Fi o Ethernet)';
          }
        }
        if (btnCopyLan) {
          btnCopyLan.disabled = !ipUrl;
        }
        if (badgeLanStatus) {
          if (serverInfo.running && serverInfo.lanExposed && mdnsUrl) {
            badgeLanStatus.textContent = `DNS Local Activo :${serverInfo.port}`;
            badgeLanStatus.style.color = '#34d399';
            badgeLanStatus.style.background = 'rgba(16, 185, 129, 0.16)';
          } else if (serverInfo.running && serverInfo.lanExposed && ipUrl) {
            badgeLanStatus.textContent = `Red Local Activa :${serverInfo.port}`;
            badgeLanStatus.style.color = '#34d399';
            badgeLanStatus.style.background = 'rgba(16, 185, 129, 0.16)';
          } else if (serverInfo.running && serverInfo.lanExposed) {
            badgeLanStatus.textContent = `Sin IP de Red :${serverInfo.port}`;
            badgeLanStatus.style.color = '#fbbf24';
            badgeLanStatus.style.background = 'rgba(245, 158, 11, 0.16)';
          } else {
            badgeLanStatus.textContent = serverInfo.running ? 'Solo Local (reiniciá la app)' : `Inactivo (:${serverInfo.port || 3456})`;
            badgeLanStatus.style.color = '#fbbf24';
            badgeLanStatus.style.background = 'rgba(245, 158, 11, 0.16)';
          }
        }
        if (lanExtraUrlsEl) {
          const extraUrls = Array.isArray(serverInfo.lanUrls) ? serverInfo.lanUrls.slice(1) : [];
          if (extraUrls.length > 0) {
            lanExtraUrlsEl.style.display = 'block';
            lanExtraUrlsEl.innerHTML = `Otras interfaces de red: ${extraUrls.map(u => `<code style="color:#93c5fd;">${this.escapeHtml(u)}</code>`).join(' · ')}`;
          } else {
            lanExtraUrlsEl.style.display = 'none';
            lanExtraUrlsEl.innerHTML = '';
          }
        }
        if (statusBadge) {
          statusBadge.textContent = serverInfo.running ? `Activo :${serverInfo.port}` : `Inactivo (:${serverInfo.port || 3456})`;
          statusBadge.style.color = serverInfo.running ? '#34d399' : '#fbbf24';
          statusBadge.style.background = serverInfo.running ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 158, 11, 0.16)';
        }
      } else {
        const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'http://127.0.0.1:3456';
        const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
        if (inputLanUrl) {
          inputLanUrl.value = isLocalOrigin ? '' : `${origin}/audience.html`;
          if (isLocalOrigin) {
            inputLanUrl.placeholder = 'Iniciá la app de escritorio para detectar la IP de red local';
          }
        }
        if (btnCopyLan) btnCopyLan.disabled = isLocalOrigin;
        if (badgeLanStatus) badgeLanStatus.textContent = isLocalOrigin ? 'Sin IP de Red' : 'Red Local';
        if (lanExtraUrlsEl) lanExtraUrlsEl.style.display = 'none';
        if (inputMixedUrl) inputMixedUrl.value = `${origin}/audience.html?transparent=1`;
        if (inputForceUrl) inputForceUrl.value = `${origin}/audience.html?transparent=force`;
        if (statusBadge) statusBadge.textContent = 'Modo Navegador';
      }
    };

    const copyUrlInput = async (inputEl, label) => {
      const value = inputEl?.value || '';
      if (!value) return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
        } else {
          inputEl.select();
          document.execCommand('copy');
        }
        this.showToast(`${label} copiada al portapapeles.`, 'success');
      } catch {
        inputEl.select();
        this.showToast('Selecciona y copia la URL con Ctrl+C.', 'info');
      }
    };

    btnOpen?.addEventListener('click', async () => {
      if (!modal) return;
      this.closeAllModals();
      await syncModalFields();
      modal.classList.add('open');
      this.ensureModalInteractive(modal, inputLanUrl || inputMixedUrl);
    });

    inputLanMdnsUrl?.addEventListener('click', () => {
      if (inputLanMdnsUrl.value) inputLanMdnsUrl.select();
    });
    inputLanUrl?.addEventListener('click', () => {
      if (inputLanUrl.value) inputLanUrl.select();
    });

    const closeObsModal = () => modal?.classList.remove('open');
    btnClose?.addEventListener('click', closeObsModal);
    btnCancel?.addEventListener('click', closeObsModal);
    btnCopyLanMdns?.addEventListener('click', () => copyUrlInput(inputLanMdnsUrl, 'Enlace Fijo (DNS Local)'));
    btnCopyLan?.addEventListener('click', () => copyUrlInput(inputLanUrl, 'URL por IP Dinámica'));
    btnCopyMixed?.addEventListener('click', () => copyUrlInput(inputMixedUrl, 'URL Modo Mixto OBS'));
    btnCopyForce?.addEventListener('click', () => copyUrlInput(inputForceUrl, 'URL Fondo Forzado OBS'));

    checkAlphaBg?.addEventListener('change', () => {
      store.setForceTransparentBackground(checkAlphaBg.checked);
    });

    btnSaveResolume?.addEventListener('click', () => {
      const updated = resolumeClient.configure({
        enabled: Boolean(checkResolumeEnabled?.checked),
        host: inputResolumeHost?.value || '127.0.0.1',
        port: Number.parseInt(inputResolumePort?.value || '8080', 10)
      });
      this.showToast(
        `Resolume ${updated.enabled ? 'habilitado' : 'deshabilitado'} (${updated.host}:${updated.port}).`,
        'success'
      );
      closeObsModal();
    });

    btnTestCol?.addEventListener('click', async () => {
      const col = Number.parseInt(inputTestCol?.value || '1', 10) || 1;
      const res = await resolumeClient.triggerColumn(col, {
        force: true,
        host: inputResolumeHost?.value || undefined,
        port: Number.parseInt(inputResolumePort?.value || '', 10) || undefined
      });
      if (res.ok) {
        this.showToast(`Columna ${col} disparada en Resolume.`, 'success');
      } else {
        this.showToast(`Sin respuesta de Resolume (${res.error || res.status || 'desconectado'}).`, 'warn');
      }
    });
  }

  handleResolumeSceneTrigger(state) {
    if (!this.features.alphaChannel && !this.features.httpServer) return;
    if (!state || state.isTextCleared || !state.liveSlideId) return;
    const triggerKey = `${state.liveDeckId || ''}:${state.liveSlideId}`;
    if (triggerKey === this._lastResolumeTriggerKey) return;
    this._lastResolumeTriggerKey = triggerKey;

    if (!resolumeClient.getConfig().enabled) return;

    const liveDeck = (store.decks || []).find(d => d.id === state.liveDeckId);
    const liveGroup = liveDeck?.groups?.[state.liveGroupIndex];
    const liveSlide = liveGroup?.slides?.[state.liveSlideIndex];
    const targetColumn = liveSlide?.resolumeColumn ?? liveDeck?.resolumeColumn;

    if (targetColumn !== undefined && targetColumn !== null && Number.parseInt(targetColumn, 10) >= 1) {
      resolumeClient.triggerColumn(targetColumn).catch(() => { });
    }
  }

  renderUI(state, decks) {
    // 1. Sidebar Project Decks (con búsqueda instantánea en toda la biblioteca descargada)
    const hasProjSearch = Boolean(this.projectSearchQuery && this.projectSearchQuery.trim().length > 0);
    const baseSidebarDecks = hasProjSearch ? decks : store.projectDecks;
    const filteredSidebarDecks = hasProjSearch
      ? baseSidebarDecks.filter(deck => this.deckMatchesQuery(deck, this.projectSearchQuery))
      : baseSidebarDecks;

    const projectBadge = document.querySelector('.project-count-badge');
    if (projectBadge) projectBadge.textContent = filteredSidebarDecks.length;

    const projectSidebarKey = `${this.projectSearchQuery || ''}|${store.activeDeckId || ''}|${store.projectDeckIds.join(',')}|${filteredSidebarDecks.map(d => `${d.id}:${d.title}:${d.category || d.type}:${d.assignedMedia?.url || ''}:${d.assignedMedia?.name || ''}`).join('|')}`;
    if (this._lastProjectSidebarKey !== projectSidebarKey) {
      this._lastProjectSidebarKey = projectSidebarKey;
      if (filteredSidebarDecks.length === 0 && hasProjSearch) {
        this.deckListEl.innerHTML = `
          <div style="padding: 12px 8px; text-align: center; color: var(--text-muted); font-size: 0.73rem;">
            Sin coincidencias para "${this.projectSearchQuery}"
          </div>
        `;
      } else {
        this.deckListEl.innerHTML = filteredSidebarDecks.map(deck => {
          const isInProject = store.projectDeckIds.includes(deck.id);
          const assignedMedia = store.resolveDeckAssignedMedia(deck);
          const isAssignedImg = assignedMedia && ((assignedMedia.type && assignedMedia.type.startsWith('image/')) || (assignedMedia.url && /\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i.test(assignedMedia.url)));
          const assignedBadgeHtml = assignedMedia
            ? `<span class="deck-item-media-badge" title="Medio asignado: ${this.escapeHtml(assignedMedia.name)} (se proyectará con este show)">
                ${iconSvg(isAssignedImg ? 'image' : 'film', { size: 11 })}
                <button class="btn-clear-deck-media" data-clear-media-deck-id="${deck.id}" title="Quitar medio asignado">&times;</button>
              </span>`
            : '';
          return `
            <div class="deck-item ${deck.id === store.activeDeckId ? 'active' : ''} ${assignedMedia ? 'has-assigned-media' : ''}" ${!hasProjSearch ? 'draggable="true"' : ''} data-deck-id="${deck.id}">
              <span class="deck-item-title" title="${deck.title}">${deck.title}</span>
              <div class="deck-item-actions">
                ${assignedBadgeHtml}
                <span class="deck-item-tag">${deck.category || deck.type}</span>
                <button class="btn-edit-project-item" data-edit-id="${deck.id}" title="Editar canción">${iconSvg('pencil', { size: 12 })}</button>
                ${isInProject ? `<button class="btn-remove-project-item" data-remove-id="${deck.id}" title="Quitar del proyecto (mantener en biblioteca)">${iconSvg('x', { size: 12 })}</button>` : ''}
              </div>
            </div>
          `;
        }).join('');
      }

      this.deckListEl.querySelectorAll('.deck-item').forEach(el => {
        const id = el.getAttribute('data-deck-id');
        const deckObj = decks.find(d => d.id === id);
        el.addEventListener('click', (e) => {
          if (
            e.target.closest('.btn-remove-project-item') ||
            e.target.closest('.btn-edit-project-item') ||
            e.target.closest('.btn-clear-deck-media')
          ) return;
          store.setActiveDeck(id);
        });
        el.addEventListener('contextmenu', (e) => {
          if (deckObj) this.showContextMenu(e, { type: 'project-item', id: deckObj.id, name: deckObj.title });
        });
        if (!hasProjSearch) {
          el.addEventListener('dragstart', (e) => {
            if (e.target.closest('button')) {
              e.preventDefault();
              return;
            }
            this._draggingProjectDeckId = id;
            el.classList.add('is-reordering');
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'move';
              try {
                e.dataTransfer.setData('application/x-capyworship-project-deck', id);
                if (deckObj) {
                  e.dataTransfer.setData('application/x-capyworship-session-ref', JSON.stringify({
                    type: deckObj.type === 'song' ? 'song' : 'show',
                    refId: deckObj.id,
                    name: deckObj.title
                  }));
                  e.dataTransfer.setData('text/plain', deckObj.title);
                }
              } catch (_) {}
            }
          });
          el.addEventListener('dragover', (e) => {
            const isProjectDrag = Boolean(this._draggingProjectDeckId) ||
              e.dataTransfer?.types?.includes('application/x-capyworship-project-deck');
            if (!isProjectDrag || this._draggingProjectDeckId === id) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            const rect = el.getBoundingClientRect();
            const insertAfter = (e.clientY - rect.top) > (rect.height / 2);
            el.classList.toggle('drag-insert-before', !insertAfter);
            el.classList.toggle('drag-insert-after', insertAfter);
          });
          el.addEventListener('dragleave', () => {
            el.classList.remove('drag-insert-before', 'drag-insert-after');
          });
          el.addEventListener('drop', (e) => {
            const sourceId = this._draggingProjectDeckId || e.dataTransfer?.getData('application/x-capyworship-project-deck');
            if (!sourceId) return;
            e.preventDefault();
            e.stopPropagation();
            const insertAfter = el.classList.contains('drag-insert-after');
            el.classList.remove('drag-insert-before', 'drag-insert-after');
            this._draggingProjectDeckId = null;
            if (sourceId !== id) {
              store.reorderProjectDecks(sourceId, id, insertAfter);
            }
          });
          el.addEventListener('dragend', () => {
            this._draggingProjectDeckId = null;
            this.deckListEl.querySelectorAll('.deck-item').forEach((item) => {
              item.classList.remove('is-reordering', 'drag-insert-before', 'drag-insert-after');
            });
          });
        }
        this.bindShowMediaDropTarget(el, id);
      });

      this.deckListEl.querySelectorAll('.btn-clear-deck-media').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.getAttribute('data-clear-media-deck-id');
          if (id && store.clearDeckAssignedMedia(id)) {
            this.showToast('Medio asignado quitado del show', 'info');
          }
        });
      });

      this.deckListEl.querySelectorAll('.btn-edit-project-item').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.getAttribute('data-edit-id');
          if (id) this.openEditDeckModal(id);
        });
      });

      this.deckListEl.querySelectorAll('.btn-remove-project-item').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.getAttribute('data-remove-id');
          store.removeFromProject(id);
        });
      });
    }

    // 2. Render Shows, Media, Templates & Scripture Dock
    this.renderShowsCategories(decks);
    this.renderShowsDock(state, decks);
    this.renderMediaDock(state);
    this.renderTemplatesSidebar(state);
    if (this.activeResTab === 'session') {
      this.renderSessionDock();
    }
    this.renderScriptureSubSidebar();
    this.renderScripture3ColView();
    this.populateScriptureSettingsForm();

    // 3. Active Deck, Sections Navigation Bar & Slide Cards
    const activeDeck = store.activeDeck;
    if (activeDeck) {
      this.activeDeckTitle.textContent = activeDeck.title;
      this.activeDeckCategory.textContent = `${activeDeck.category || activeDeck.type} • ${activeDeck.groups.length} Secciones`;

      const activeDeckAssigned = store.resolveDeckAssignedMedia(activeDeck);
      if (this.activeDeckMediaChipEl) {
        if (activeDeckAssigned && activeDeckAssigned.url) {
          const isAssignedImg = (activeDeckAssigned.type && activeDeckAssigned.type.startsWith('image/')) ||
            /\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i.test(activeDeckAssigned.url);
          const chipThumb = activeDeckAssigned.thumbnail || (isAssignedImg ? activeDeckAssigned.url : '');
          const chipKey = `${activeDeck.id}|${activeDeckAssigned.url}|${activeDeckAssigned.name}|${chipThumb ? '1' : '0'}`;
          if (this._lastActiveDeckMediaChipKey !== chipKey) {
            this._lastActiveDeckMediaChipKey = chipKey;
            this.activeDeckMediaChipEl.style.display = 'inline-flex';
            this.activeDeckMediaChipEl.innerHTML = `
              ${chipThumb ? `<img class="deck-assigned-media-chip-thumb" src="${chipThumb}" alt="" />` : `<span class="deck-assigned-media-chip-icon">${iconSvg(isAssignedImg ? 'image' : 'film', { size: 11 })}</span>`}
              <span class="deck-assigned-media-chip-name" title="Fondo asignado: ${this.escapeHtml(activeDeckAssigned.name)}">${this.escapeHtml(activeDeckAssigned.name)}</span>
              <button type="button" class="btn-clear-deck-media" data-clear-media-deck-id="${activeDeck.id}" title="Quitar fondo asignado">&times;</button>
            `;
            this.activeDeckMediaChipEl.querySelector('.btn-clear-deck-media')?.addEventListener('click', (e) => {
              e.stopPropagation();
              if (store.clearDeckAssignedMedia(activeDeck.id)) {
                this.showToast('Medio asignado quitado del show', 'info');
              }
            });
          }
        } else {
          this._lastActiveDeckMediaChipKey = '';
          this.activeDeckMediaChipEl.style.display = 'none';
          this.activeDeckMediaChipEl.innerHTML = '';
        }
      }

      // Render Deck Sections Quick Navigation Bar
      const sectionsNavEl = document.getElementById('deck-sections-nav');
      if (sectionsNavEl) {
        const sectionsNavKey = `${activeDeck.id}|${!state.isTextCleared ? state.liveGroupIndex : -1}|${(activeDeck.groups || []).map(g => `${g.name}:${g.badge}:${g.slides?.length || 0}`).join('|')}`;
        if (this._lastSectionsNavKey !== sectionsNavKey) {
          this._lastSectionsNavKey = sectionsNavKey;
          if (!activeDeck.groups || activeDeck.groups.length === 0) {
            sectionsNavEl.innerHTML = `<span class="section-nav-empty">Sin secciones definidas en esta canción</span>`;
          } else {
            const liveGIdx = state.liveGroupIndex;
            const sectionButtonsHTML = activeDeck.groups.map((group, gIdx) => {
              const isGroupLive = liveGIdx === gIdx && !state.isTextCleared;
              const badgeClass = group.badge || 'badge-verse';
              const slideCount = group.slides?.length || 1;

              const sectionSvg = getSectionIconSvg(badgeClass, { size: 12 });

              return `
                <button type="button" class="btn-section-nav ${badgeClass} ${isGroupLive ? 'active-live-section' : ''}" data-gidx="${gIdx}" title="Saltar a ${group.name} (${slideCount} filminas)">
                  <span class="section-icon">${sectionSvg}</span>
                  <span class="section-title">${group.name}</span>
                  <span class="section-count">${slideCount}</span>
                  ${isGroupLive ? '<span class="section-live-dot" title="En Vivo">●</span>' : ''}
                </button>
              `;
            }).join('');

            sectionsNavEl.innerHTML = `
              <span class="section-nav-label">
                ${iconSvg('list', { size: 12 })}
                <span>SECCIONES:</span>
              </span>
              <div class="section-nav-buttons-track">
                ${sectionButtonsHTML}
              </div>
            `;

            sectionsNavEl.querySelectorAll('.btn-section-nav').forEach(btn => {
              btn.addEventListener('click', () => {
                const gIdx = parseInt(btn.getAttribute('data-gidx'));
                this.navigateToSection(gIdx);
              });
            });
          }
        }
      }

      const liveMediaUrlForKey = (!state.isMediaCleared && state.activeVideoUrl) ? state.activeVideoUrl : '';
      const isDeckLiveNow = state.liveDeckId === activeDeck.id && !state.isTextCleared && state.liveContentType === 'slide';
      const useAssignedForPreview = Boolean(!isDeckLiveNow && activeDeckAssigned && activeDeckAssigned.url && !activeDeckAssigned.isOffline);
      const previewMediaUrlForKey = useAssignedForPreview ? activeDeckAssigned.url : liveMediaUrlForKey;
      const previewMediaItemForKey = useAssignedForPreview
        ? activeDeckAssigned
        : (liveMediaUrlForKey ? state.mediaLibrary?.find(m => m.url === liveMediaUrlForKey) : null);
      const slideCardsStructuralKey = JSON.stringify({
        deckId: activeDeck.id,
        templateId: activeDeck.templateId,
        activeTplId: store.activeTemplateId,
        deckStyle: activeDeck.style,
        mediaUrl: previewMediaUrlForKey,
        mediaThumb: previewMediaItemForKey?.thumbnail ? '1' : '0',
        groups: activeDeck.groups.map(g => ({
          name: g.name,
          badge: g.badge,
          slides: g.slides.map(s => {
            const resolvedSlideMedia = store.resolveSlideAssignedMedia(s);
            const resolvedSlideColumns = store.resolveSlideAssignedColumnsMedia(s);
            return {
              id: s.id,
              text: s.text,
              image: s.image,
              notes: s.notes,
              style: s.style,
              isLt: s.isLowerThird,
              mediaUrl: resolvedSlideMedia?.url || '',
              mediaName: resolvedSlideMedia?.name || '',
              mediaThumb: resolvedSlideMedia?.thumbnail ? '1' : '0',
              colMediaUrl: resolvedSlideColumns?.url || '',
              colMediaName: resolvedSlideColumns?.name || '',
              colMediaThumb: resolvedSlideColumns?.thumbnail ? '1' : '0'
            };
          })
        }))
      });

      const btnEditDeck = document.getElementById('btn-edit-active-deck');
      const btnReflowDeck = document.getElementById('btn-reflow-deck');
      const isPresDeck = activeDeck.type === 'presentation';
      if (btnEditDeck) btnEditDeck.style.display = isPresDeck ? 'none' : '';
      if (btnReflowDeck) btnReflowDeck.style.display = isPresDeck ? 'none' : '';

      if (this.lastSlideCardsStructuralKey === slideCardsStructuralKey && this.slideGroupsWrapper.querySelector('.slide-cards-grid')) {
        // Fast-path: actualizar únicamente la clase .active-live sin destruir el DOM ni los decodificadores <video>
        this.slideGroupsWrapper.querySelectorAll('.slide-card').forEach(card => {
          const gIdx = parseInt(card.getAttribute('data-gidx'));
          const sIdx = parseInt(card.getAttribute('data-sidx'));
          const group = activeDeck.groups[gIdx];
          const slide = group?.slides?.[sIdx];
          if (!slide) return;
          const isLtSlide = slide.isLowerThird || (group.badge === 'badge-lowerthird');
          const isLive = isLtSlide
            ? (state.isLowerThirdActive && !state.isOverlayCleared && state.lowerThirdText === (slide.text.split('\n')[0] || ''))
            : (state.liveSlideId === slide.id && !state.isTextCleared);
          card.classList.toggle('active-live', isLive);
        });
      } else {
        this.lastSlideCardsStructuralKey = slideCardsStructuralKey;
        let globalIndex = 1;
        const allCardsHTML = activeDeck.groups.flatMap((group, gIdx) => {
          return group.slides.map((slide, sIdx) => {
            const isLtSlide = slide.isLowerThird || (group.badge === 'badge-lowerthird');
            const isLive = isLtSlide
              ? (state.isLowerThirdActive && !state.isOverlayCleared && state.lowerThirdText === (slide.text.split('\n')[0] || ''))
              : (state.liveSlideId === slide.id && !state.isTextCleared);
            const cardIdx = globalIndex++;
            const tpl = this.getSlideEffectiveStyle(activeDeck, slide);

            const posY = tpl.posY !== undefined ? tpl.posY : 50;
            const textAlign = tpl.textAlign || 'center';
            const baseFontSize = tpl.fontSize || 52;
            const baseLetterSpacing = tpl.letterSpacing || 0;
            const basePadding = tpl.padding || 16;
            const baseRadius = tpl.borderRadius || 6;
            const maxLines = tpl.maxLines || 0;

            const tplStyles = [
              `font-family: ${tpl.fontFamily || 'Inter, sans-serif'}`,
              `font-size: calc(${baseFontSize} * 0.0521cqw)`,
              `font-weight: ${tpl.fontWeight || '700'}`,
              `font-style: ${tpl.fontStyle || 'normal'}`,
              `text-decoration: ${tpl.textDecoration || 'none'}`,
              `text-transform: ${tpl.textTransform || 'none'}`,
              `-webkit-text-stroke: ${tpl.webkitTextStroke || 'none'}`,
              `letter-spacing: calc(${baseLetterSpacing} * 0.0521cqw)`,
              `line-height: ${tpl.lineHeight || 1.25}`,
              `color: ${tpl.color || '#ffffff'}`,
              `text-align: ${textAlign}`,
              `text-shadow: ${tpl.textShadow || '0 0.3cqw 1cqw rgba(0,0,0,0.9)'}`,
              `background-color: ${tpl.bgColor || 'transparent'}`,
              `padding: calc(${basePadding} * 0.025cqw) calc(${basePadding} * 0.045cqw)`,
              `border-radius: calc(${baseRadius} * 0.04cqw)`,
              `box-sizing: border-box`,
              `white-space: pre-wrap`,
              `word-break: normal`,
              `overflow-wrap: normal`,
              maxLines > 0 ? `display: -webkit-box; -webkit-line-clamp: ${maxLines}; -webkit-box-orient: vertical; overflow: hidden;` : 'display: inline-block;'
            ].join('; ');

            const slideMainAssigned = store.resolveSlideAssignedMedia(slide);
            const slideColumnsAssigned = store.resolveSlideAssignedColumnsMedia(slide);
            const hasSlideMain = Boolean(slideMainAssigned && slideMainAssigned.url && !slideMainAssigned.isOffline);
            const hasSlideColumns = Boolean(slideColumnsAssigned && slideColumnsAssigned.url && !slideColumnsAssigned.isOffline);
            const hasDualSlideMedia = hasSlideMain && hasSlideColumns;
            const hasAnySlideAssigned = Boolean((slideMainAssigned && slideMainAssigned.url) || (slideColumnsAssigned && slideColumnsAssigned.url));

            const isMediaObjImage = (m) => Boolean(
              m && (
                (m.type && m.type.startsWith('image/')) ||
                (m.url && !m.url.startsWith('blob:') && /\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i.test(m.url))
              )
            );

            const renderBgMediaTag = (mediaObj, fallbackType = '', fallbackIsImg = false, extraStyle = '') => {
              if (!mediaObj || !mediaObj.url) return '';
              const thumb = mediaObj.thumbnail || '';
              const isImgItem = isMediaObjImage(mediaObj) ||
                (fallbackType && fallbackType.startsWith('image/')) ||
                (fallbackIsImg && !fallbackType?.startsWith('video/'));
              if (isImgItem || thumb) {
                return `<img src="${thumb || mediaObj.url}" style="width: 100%; height: 100%; object-fit: cover; opacity: 0.58; pointer-events: none; ${extraStyle}" alt="" />`;
              }
              return `<video src="${mediaObj.url}" muted preload="metadata" style="width: 100%; height: 100%; object-fit: cover; opacity: 0.58; pointer-events: none; ${extraStyle}"></video>`;
            };

            const mainBadgeHTML = (slideMainAssigned && slideMainAssigned.url)
              ? `<span class="slide-card-media-badge badge-main" title="${hasDualSlideMedia ? 'Pantalla Principal' : 'Principal (y Columnas al ser único fondo)'}: ${this.escapeHtml(slideMainAssigned.name)}">
                  ${iconSvg(isMediaObjImage(slideMainAssigned) ? 'image' : 'film', { size: 10 })}
                  <span class="slide-card-media-badge-name">${this.escapeHtml(slideMainAssigned.name)}</span>
                  <button type="button" class="btn-clear-slide-media" data-slot="main" data-gidx="${gIdx}" data-sidx="${sIdx}" title="Quitar fondo principal">&times;</button>
                </span>`
              : '';
            const columnsBadgeHTML = (slideColumnsAssigned && slideColumnsAssigned.url)
              ? `<span class="slide-card-media-badge badge-columns" title="${hasDualSlideMedia ? 'Columnas (Videowall)' : 'Columnas (y Principal al ser único fondo)'}: ${this.escapeHtml(slideColumnsAssigned.name)}">
                  ${iconSvg(isMediaObjImage(slideColumnsAssigned) ? 'image' : 'film', { size: 10 })}
                  <span class="slide-card-media-badge-name">${this.escapeHtml(slideColumnsAssigned.name)}</span>
                  <button type="button" class="btn-clear-slide-media" data-slot="columns" data-gidx="${gIdx}" data-sidx="${sIdx}" title="Quitar fondo de columnas">&times;</button>
                </span>`
              : '';
            const slideAssignedBadgesHTML = hasAnySlideAssigned
              ? `<div class="slide-card-media-badges-row">${mainBadgeHTML}${columnsBadgeHTML}</div>`
              : '';
            const dropZonesOverlayHTML = `
              <div class="slide-card-drop-zones" aria-hidden="true">
                <div class="slide-card-drop-zone zone-left"><span>Principal</span></div>
                <div class="slide-card-drop-zone zone-right"><span>Columnas</span></div>
              </div>
            `;

            const slideImgSrc = slide.thumb || slide.image || '';

            if (slideImgSrc) {
              const notesIndicator = slide.notes
                ? `<span title="Notas del orador: ${this.escapeHtml(slide.notes)}" style="position: absolute; bottom: 26px; right: 6px; background: rgba(15, 23, 42, 0.85); color: #fde68a; border: 1px solid rgba(251, 191, 36, 0.45); border-radius: 4px; font-size: 0.62rem; font-weight: 700; padding: 1px 5px; z-index: 3; display: inline-flex; align-items: center; gap: 3px;">${iconSvg('file-text', { size: 10 })} Notas</span>`
                : '';
              return `
                <div class="slide-card ${isLive ? 'active-live' : ''} ${hasAnySlideAssigned ? 'has-assigned-media' : ''} ${hasDualSlideMedia ? 'has-dual-media' : ''}" data-gidx="${gIdx}" data-sidx="${sIdx}" data-card-idx="${cardIdx}" style="background: #000;">
                  <img src="${slideImgSrc}" alt="Diapositiva ${cardIdx}" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; z-index: 1; pointer-events: none;" />
                  ${dropZonesOverlayHTML}
                  <span class="slide-card-index">${cardIdx}</span>
                  <span class="slide-card-live-badge">EN VIVO</span>
                  ${slideAssignedBadgesHTML}
                  ${notesIndicator}
                  <div class="slide-card-footer-line">
                    <span class="badge ${group.badge} slide-card-section-badge" data-gidx="${gIdx}" data-sidx="${sIdx}" title="Diapositiva ${cardIdx}">
                      Diapositiva ${cardIdx}
                    </span>
                  </div>
                </div>
              `;
            }

            let cardBgHTML = '';
            if (hasDualSlideMedia) {
              cardBgHTML = `
                <div class="slide-card-dual-bg">
                  <div class="slide-card-dual-half half-left">${renderBgMediaTag(slideMainAssigned)}</div>
                  <div class="slide-card-dual-half half-right">${renderBgMediaTag(slideColumnsAssigned)}</div>
                </div>
              `;
            } else {
              const singleSlideAssigned = hasSlideMain ? slideMainAssigned : (hasSlideColumns ? slideColumnsAssigned : null);
              const activeMediaUrl = singleSlideAssigned ? singleSlideAssigned.url : previewMediaUrlForKey;
              const activeMediaItem = singleSlideAssigned || previewMediaItemForKey;
              const activeMediaThumb = activeMediaItem?.thumbnail || '';
              const effectiveMediaType = singleSlideAssigned
                ? (singleSlideAssigned.type || '')
                : (useAssignedForPreview ? (activeDeckAssigned?.type || '') : (state.activeVideoType || ''));
              const isImg = (effectiveMediaType && effectiveMediaType.startsWith('image/')) ||
                (!singleSlideAssigned && !useAssignedForPreview && state.activeVideoIsImage && !effectiveMediaType?.startsWith('video/')) ||
                (activeMediaUrl && !activeMediaUrl.startsWith('blob:') && !!activeMediaUrl.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i));

              if (activeMediaUrl) {
                if (isImg || activeMediaThumb) {
                  cardBgHTML = `<img src="${activeMediaThumb || activeMediaUrl}" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0.55; z-index: 0; pointer-events: none;" />`;
                } else {
                  cardBgHTML = `<video src="${activeMediaUrl}" muted preload="metadata" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0.55; z-index: 0; pointer-events: none;"></video>`;
                }
              } else {
                cardBgHTML = `<div style="position: absolute; inset: 0; background: #000000; z-index: 0; pointer-events: none;"></div>`;
              }
            }

            return `
              <div class="slide-card ${isLive ? 'active-live' : ''} ${hasAnySlideAssigned ? 'has-assigned-media' : ''} ${hasDualSlideMedia ? 'has-dual-media' : ''}" data-gidx="${gIdx}" data-sidx="${sIdx}" data-card-idx="${cardIdx}">
                ${cardBgHTML}
                ${dropZonesOverlayHTML}
                <span class="slide-card-index">${cardIdx}</span>
                <span class="slide-card-live-badge">EN VIVO</span>
                ${slideAssignedBadgesHTML}
                <div class="slide-card-text-wrapper" style="position: absolute; left: 5%; right: 5%; top: ${posY}%; transform: translateY(-50%); text-align: ${textAlign}; pointer-events: none; z-index: 2;">
                  <div class="slide-card-text" style="${tplStyles}">${slide.text.replace(/\n/g, '<br/>')}</div>
                </div>
                <div class="slide-card-footer-line">
                  <span class="badge ${group.badge} slide-card-section-badge" data-gidx="${gIdx}" data-sidx="${sIdx}" title="Clic para cambiar o asignar sección">
                    ${group.name} ▾
                  </span>
                </div>
              </div>
            `;
          });
        }).join('');

        const savedCardSize = (typeof localStorage !== 'undefined' && localStorage.getItem('propresenter_slide_card_size')) || '220';
        this.slideGroupsWrapper.innerHTML = `
          <div class="slide-cards-grid" style="--slide-card-min-width: ${savedCardSize}px;">
            ${allCardsHTML}
          </div>
        `;

        this.slideGroupsWrapper.querySelectorAll('.slide-card').forEach(card => {
          const gIdx = parseInt(card.getAttribute('data-gidx'));
          const sIdx = parseInt(card.getAttribute('data-sidx'));
          const cardIdx = parseInt(card.getAttribute('data-card-idx')) || (sIdx + 1);
          const groupObj = activeDeck.groups[gIdx];
          const slideObj = groupObj?.slides[sIdx];

          card.addEventListener('click', (e) => {
            if (e.target.closest('.btn-clear-slide-media')) return;
            store.setLiveSlide(gIdx, sIdx);
          });

          card.querySelectorAll('.btn-clear-slide-media').forEach(btn => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const slot = btn.getAttribute('data-slot') || 'all';
              if (store.clearSlideAssignedMedia(activeDeck.id, gIdx, sIdx, slot)) {
                const label = slot === 'columns' ? 'de Columnas' : (slot === 'main' ? 'Principal' : '');
                this.showToast(`Fondo ${label} quitado de Filmina #${cardIdx}`.replace(/\s+/g, ' '), 'info');
              }
            });
          });

          this.bindSlideMediaDropTarget(card, activeDeck.id, gIdx, sIdx, cardIdx);

          card.querySelector('.slide-card-section-badge')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openSectionPickerModal({
              deckId: activeDeck.id,
              groupIndex: gIdx,
              slideIndex: sIdx,
              currentName: groupObj.name,
              currentBadge: groupObj.badge,
              canSplit: (groupObj.slides?.length || 0) > 1 && sIdx > 0
            });
          });

          card.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            if (slideObj) {
              this.openEditSlideModal({
                type: 'slide',
                deckId: activeDeck.id,
                groupIndex: gIdx,
                slideIndex: sIdx,
                text: slideObj.text,
                name: `${groupObj.name || 'Filmina'} #${sIdx + 1}`
              });
            }
          });

          card.addEventListener('contextmenu', (e) => {
            if (slideObj) {
              this.showContextMenu(e, {
                type: 'slide',
                deckId: activeDeck.id,
                groupIndex: gIdx,
                slideIndex: sIdx,
                text: slideObj.text,
                name: `${groupObj.name || 'Filmina'} #${sIdx + 1}`
              });
            }
          });
        });
      }
    }

    // Sync transition toggle buttons active state
    document.querySelectorAll('.btn-trans-toggle[data-trans-type="text"]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === state.textTransition);
    });
    document.querySelectorAll('.btn-trans-toggle[data-trans-type="media"]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === state.mediaTransition);
    });

    // Sync Fondo Alpha (Resolume) toggle & preview checkerboard state
    const isAlphaBgActive = this.features.alphaChannel && Boolean(state.forceTransparentBackground);
    const btnAlphaBg = document.getElementById('btn-toggle-alpha-bg');
    const lblAlphaBg = document.getElementById('lbl-alpha-bg-toggle');
    if (btnAlphaBg) {
      btnAlphaBg.classList.toggle('active', isAlphaBgActive);
      btnAlphaBg.setAttribute('aria-pressed', String(isAlphaBgActive));
    }
    if (lblAlphaBg) {
      lblAlphaBg.textContent = isAlphaBgActive ? 'Fondo Alpha ON' : 'Fondo Alpha';
    }
    const checkModalAlphaBg = document.getElementById('check-modal-alpha-bg');
    if (checkModalAlphaBg) {
      checkModalAlphaBg.checked = isAlphaBgActive;
    }
    const monitorScreenEl = document.getElementById('operator-monitor-screen');
    if (monitorScreenEl) {
      monitorScreenEl.classList.toggle('alpha-preview-active', isAlphaBgActive);
    }

    const selectVwImgMode = document.getElementById('select-videowall-image-mode');
    if (selectVwImgMode && document.activeElement !== selectVwImgMode && state.videowallImageMode) {
      selectVwImgMode.value = state.videowallImageMode;
    }

    // 4. Operator Live Video Preview (Dual Layer Crossfade)
    const dur = state.fadeDuration || 250;
    const mediaMode = state.mediaTransition || 'fade';
    const bgA = document.getElementById('operator-video-preview-a');
    const bgB = document.getElementById('operator-video-preview-b');
    const imgA = document.getElementById('operator-img-preview-a');
    const imgB = document.getElementById('operator-img-preview-b');

    function isMediaImage(url, type = "") {
      if (url && (!!url.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp|avif|jfif)($|\?)/i) || url.startsWith('data:image/'))) return true;
      if (type && type.startsWith('image/')) return true;
      return false;
    }

    if (bgA && bgB) {
      const stageActive = this.features.dualMix && Boolean(state.stageMedia && state.stageMedia.active);
      const targetOperatorMediaUrl = stageActive
        ? (state.stageMedia.mainVideo?.src || '')
        : state.activeVideoUrl;
      const targetOperatorPlayId = stageActive
        ? (`stage-${state.stageMedia.playInstanceId || state.stageMedia.syncTimestamp || 0}-${state.stageMedia.queueIndex ?? -1}-${targetOperatorMediaUrl}`)
        : (state.activeMediaPlayId || 0);

      const shouldOperatorMute = this.isAudienceOpen || !!state.isMediaAudioMuted;
      const operatorVolume = typeof state.mediaAudioVolume === 'number' ? state.mediaAudioVolume : 1.0;
      const playbackRate = typeof state.mediaPlaybackRate === 'number' ? Math.max(0.25, Math.min(2.0, state.mediaPlaybackRate)) : 1.0;
      const hasQueue = this.features.videoQueue && Array.isArray(state.mediaQueue) && state.mediaQueue.length > 0;
      const shouldLoop = stageActive ? Boolean(state.stageMedia.mainVideo?.loop) : !hasQueue;

      this.syncOperatorVideoOutputAudio(bgA, shouldOperatorMute, operatorVolume);
      this.syncOperatorVideoOutputAudio(bgB, shouldOperatorMute, operatorVolume);
      bgA.playbackRate = playbackRate;
      bgB.playbackRate = playbackRate;
      bgA.loop = shouldLoop;
      bgB.loop = shouldLoop;
      // `autoplay` también arrancaría la reproducción al asignar src
      bgA.autoplay = !this.isOperatorPreviewSuspended();
      bgB.autoplay = !this.isOperatorPreviewSuspended();

      const shouldClearOperatorPreview = stageActive
        ? !targetOperatorMediaUrl
        : (state.forceTransparentBackground || state.isMediaCleared || !state.activeVideoUrl);

      if (shouldClearOperatorPreview) {
        if (mediaMode === 'cut') {
          bgA.style.transition = 'none';
          bgB.style.transition = 'none';
          if (imgA) imgA.style.transition = 'none';
          if (imgB) imgB.style.transition = 'none';
          void bgA.offsetWidth;
          void bgB.offsetWidth;
        } else {
          bgA.style.transition = `opacity ${dur}ms ease-in-out`;
          bgB.style.transition = `opacity ${dur}ms ease-in-out`;
          if (imgA) imgA.style.transition = `opacity ${dur}ms ease-in-out`;
          if (imgB) imgB.style.transition = `opacity ${dur}ms ease-in-out`;
        }
        bgA.style.opacity = '0';
        bgB.style.opacity = '0';
        if (imgA) imgA.style.opacity = '0';
        if (imgB) imgB.style.opacity = '0';
        bgA.pause();
        bgB.pause();
        if (this.operatorVideoUrl) {
          this.operatorVideoUrl = "";
          this.operatorMediaPlayId = 0;
          if (this._operatorClearVramTimeout) clearTimeout(this._operatorClearVramTimeout);
          this._operatorClearVramTimeout = setTimeout(() => {
            if (!this.operatorVideoUrl) {
              bgA.removeAttribute('src');
              bgB.removeAttribute('src');
              try { bgA.load(); bgB.load(); } catch (e) { }
            }
          }, (mediaMode === 'cut' ? 0 : dur) + 60);
        }
      } else if (this.operatorVideoUrl !== targetOperatorMediaUrl || (targetOperatorPlayId && this.operatorMediaPlayId !== targetOperatorPlayId)) {
        if (this._operatorClearVramTimeout) {
          clearTimeout(this._operatorClearVramTimeout);
          this._operatorClearVramTimeout = null;
        }
        this.operatorVideoUrl = targetOperatorMediaUrl;
        this.operatorMediaPlayId = targetOperatorPlayId;

        const isImage = stageActive
          ? Boolean(state.stageMedia.mainVideo?.isImage || isMediaImage(targetOperatorMediaUrl, state.stageMedia.mainVideo?.type))
          : ((state.activeVideoType && state.activeVideoType.startsWith('image/')) || (state.activeVideoIsImage && !state.activeVideoType?.startsWith('video/')) || isMediaImage(targetOperatorMediaUrl, state.activeVideoType));
        const incomingMedia = this.operatorActiveMediaLayer === 'A' ? { video: bgB, img: imgB } : { video: bgA, img: imgA };
        const outgoingMedia = this.operatorActiveMediaLayer === 'A' ? { video: bgA, img: imgA } : { video: bgB, img: imgB };
        this.operatorActiveMediaLayer = this.operatorActiveMediaLayer === 'A' ? 'B' : 'A';

        const incomingEl = (isImage && incomingMedia.img) ? incomingMedia.img : incomingMedia.video;

        if (isImage && incomingMedia.img) {
          incomingMedia.img.src = targetOperatorMediaUrl;
          incomingMedia.img.style.display = 'block';
          if (incomingMedia.video) {
            incomingMedia.video.style.display = 'none';
            incomingMedia.video.pause();
          }
        } else if (incomingMedia.video) {
          incomingMedia.video.src = targetOperatorMediaUrl;
          incomingMedia.video.dataset.mediaUrl = targetOperatorMediaUrl;
          incomingMedia.video.currentTime = 0;
          incomingMedia.video.loop = shouldLoop;
          incomingMedia.video.muted = shouldOperatorMute;
          incomingMedia.video.volume = operatorVolume;
          incomingMedia.video.playbackRate = playbackRate;
          incomingMedia.video.style.display = 'block';
          if (incomingMedia.img) incomingMedia.img.style.display = 'none';
        }

        if (this.operatorMediaFadeTimeout) {
          clearTimeout(this.operatorMediaFadeTimeout);
        }

        const performOperatorFade = () => {
          if (mediaMode === 'cut') {
            if (incomingMedia.video) incomingMedia.video.style.transition = 'none';
            if (incomingMedia.img) incomingMedia.img.style.transition = 'none';
            if (outgoingMedia.video) outgoingMedia.video.style.transition = 'none';
            if (outgoingMedia.img) outgoingMedia.img.style.transition = 'none';
            if (incomingMedia.video) void incomingMedia.video.offsetWidth;
            if (outgoingMedia.video) void outgoingMedia.video.offsetWidth;
            if (outgoingMedia.video) outgoingMedia.video.pause();
            if (outgoingMedia.video) outgoingMedia.video.style.opacity = '0';
            if (outgoingMedia.img) outgoingMedia.img.style.opacity = '0';
            if (incomingEl) incomingEl.style.opacity = '1';
          } else {
            if (incomingEl) incomingEl.style.transition = `opacity ${dur}ms ease-in-out`;
            if (outgoingMedia.video) outgoingMedia.video.style.transition = `opacity ${dur}ms ease-in-out`;
            if (outgoingMedia.img) outgoingMedia.img.style.transition = `opacity ${dur}ms ease-in-out`;
            if (incomingEl) incomingEl.style.opacity = '1';
            if (outgoingMedia.video) outgoingMedia.video.style.opacity = '0';
            if (outgoingMedia.img) outgoingMedia.img.style.opacity = '0';
            this.operatorMediaFadeTimeout = setTimeout(() => {
              if (outgoingMedia.video) outgoingMedia.video.pause();
            }, dur + 50);
          }
        };

        if (isImage) {
          performOperatorFade();
        } else if (incomingMedia.video) {
          if (mediaMode === 'cut') {
            performOperatorFade();
          }
          const playPromise = this.isOperatorPreviewSuspended() ? undefined : incomingMedia.video.play();
          if (playPromise !== undefined) {
            playPromise
              .then(() => {
                if (mediaMode !== 'cut') performOperatorFade();
              })
              .catch(() => {
                incomingMedia.video.muted = true;
                incomingMedia.video.play()
                  .then(() => {
                    if (mediaMode !== 'cut') performOperatorFade();
                  })
                  .catch(() => {
                    if (mediaMode !== 'cut') performOperatorFade();
                  });
              });
          } else {
            if (mediaMode !== 'cut') performOperatorFade();
          }
        }
      } else {
        // Asegurar que la capa activa de imagen o video siga visible en el monitor del operador
        const isImage = stageActive
          ? Boolean(state.stageMedia.mainVideo?.isImage || isMediaImage(targetOperatorMediaUrl, state.stageMedia.mainVideo?.type))
          : ((state.activeVideoType && state.activeVideoType.startsWith('image/')) || isMediaImage(targetOperatorMediaUrl, state.activeVideoType));
        const currentActive = this.operatorActiveMediaLayer === 'A' ? { video: bgA, img: imgA } : { video: bgB, img: imgB };
        if (isImage && currentActive.img) {
          currentActive.img.style.display = 'block';
          currentActive.img.style.opacity = '1';
        } else if (!isImage && currentActive.video) {
          currentActive.video.style.display = 'block';
          currentActive.video.style.opacity = '1';
        }
      }
    }

    // Update Interactive Media Timeline UI
    this.updateMediaTimelineUI(state);
    const appContainerEl = document.getElementById('app');
    if (appContainerEl && appContainerEl.classList.contains('stage-mode-active')) {
      this.renderStageDualView(state);
    }

    // 5. Presentation Slide Image + Text & Stage Previews (Escalado equivalente e idéntico a la pantalla de Audiencia: letras y shows conviven sobre el fondo activo o la combinación)
    const targetSlideImage = (!state.isTextCleared && state.liveSlideImage) ? state.liveSlideImage : "";
    const operatorSlideImgEl = document.getElementById('operator-slide-img-preview');
    if (operatorSlideImgEl) {
      operatorSlideImgEl.style.transition = state.textTransition === 'cut' ? 'opacity 0s' : `opacity ${dur}ms ease-in-out`;
      if (targetSlideImage) {
        if (operatorSlideImgEl.getAttribute('src') !== targetSlideImage) {
          operatorSlideImgEl.src = targetSlideImage;
        }
        operatorSlideImgEl.style.display = 'block';
        operatorSlideImgEl.style.opacity = '1';
      } else {
        operatorSlideImgEl.style.opacity = '0';
        operatorSlideImgEl.style.display = 'none';
      }
    }

    const targetText = (state.isTextCleared || targetSlideImage || !state.liveText) ? "" : state.liveText;
    const operatorTextWrapper = document.getElementById('operator-live-text-wrapper');

    if (!targetText) {
      if (operatorTextWrapper) operatorTextWrapper.style.display = 'none';
      if (this.liveTextEl) {
        this.liveTextEl.style.opacity = "0";
        this.liveTextEl.innerHTML = "";
      }
      this.operatorLiveTextContent = "";
    } else {
      if (operatorTextWrapper) operatorTextWrapper.style.display = 'block';
      const formattedHTML = targetText.replace(/\n/g, '<br/>');

      if (state.textTransition === 'fade' && this.operatorLiveTextContent && this.liveTextEl.style.opacity === '1') {
        this.liveTextEl.style.opacity = '0';
        if (this.operatorFadeTimeout) clearTimeout(this.operatorFadeTimeout);
        this.operatorFadeTimeout = setTimeout(() => {
          this.liveTextEl.innerHTML = formattedHTML;
          this.liveTextEl.style.opacity = '1';
        }, Math.round(dur * 0.48));
      } else {
        if (this.operatorFadeTimeout) clearTimeout(this.operatorFadeTimeout);
        this.liveTextEl.innerHTML = formattedHTML;
        this.liveTextEl.style.opacity = '1';
      }
      this.operatorLiveTextContent = targetText;
    }

    if (targetText && state.activeTemplate && this.liveTextEl) {
      const tpl = state.activeTemplate;

      if (operatorTextWrapper) {
        operatorTextWrapper.style.position = 'absolute';
        operatorTextWrapper.style.left = '5%';
        operatorTextWrapper.style.right = '5%';
        operatorTextWrapper.style.top = (tpl.posY !== undefined ? tpl.posY : 50) + '%';
        operatorTextWrapper.style.transform = 'translateY(-50%)';
      }

      const baseFontSize = tpl.fontSize || 52;
      const baseLetterSpacing = tpl.letterSpacing || 0;
      const basePadding = tpl.padding || 0;
      const baseRadius = tpl.borderRadius || 0;

      this.liveTextEl.style.fontFamily = tpl.fontFamily || 'Inter, sans-serif';
      this.liveTextEl.style.fontSize = `calc(${baseFontSize} * 0.0521cqw)`;
      this.liveTextEl.style.fontWeight = tpl.fontWeight || '700';
      this.liveTextEl.style.fontStyle = tpl.fontStyle || 'normal';
      this.liveTextEl.style.textDecoration = tpl.textDecoration || 'none';
      this.liveTextEl.style.textTransform = tpl.textTransform || 'none';
      this.liveTextEl.style.webkitTextStroke = tpl.webkitTextStroke || (tpl.outlineEnable ? `${tpl.outlineWidth || 2}px ${tpl.outlineColor || '#000'}` : 'none');
      this.liveTextEl.style.letterSpacing = `calc(${baseLetterSpacing} * 0.0521cqw)`;
      this.liveTextEl.style.lineHeight = tpl.lineHeight || 1.25;
      this.liveTextEl.style.color = tpl.color || '#ffffff';
      this.liveTextEl.style.textShadow = tpl.textShadow || '0 0.3cqw 1cqw rgba(0,0,0,0.9)';
      this.liveTextEl.style.textAlign = tpl.textAlign || 'center';
      this.liveTextEl.style.backgroundColor = tpl.bgColor || 'transparent';
      this.liveTextEl.style.padding = `calc(${basePadding} * 0.025cqw) calc(${basePadding} * 0.045cqw)`;
      this.liveTextEl.style.borderRadius = `calc(${baseRadius} * 0.04cqw)`;
      this.liveTextEl.style.whiteSpace = 'pre-wrap';
      this.liveTextEl.style.wordBreak = 'normal';
      this.liveTextEl.style.overflowWrap = 'normal';

      if (tpl.maxLines && tpl.maxLines > 0) {
        this.liveTextEl.style.display = '-webkit-box';
        this.liveTextEl.style['-webkit-line-clamp'] = tpl.maxLines;
        this.liveTextEl.style['-webkit-box-orient'] = 'vertical';
        this.liveTextEl.style.overflow = 'hidden';
      } else {
        this.liveTextEl.style.display = 'block';
        this.liveTextEl.style.overflow = 'visible';
      }
    }

    // 5.b. Operator Monitor Lower Third Overlay Synchronization
    const opLtBanner = document.getElementById('operator-lower-third-banner');
    const opLtTitle = document.getElementById('operator-lower-third-title');
    const opLtSub = document.getElementById('operator-lower-third-subtitle');
    if (opLtBanner) {
      // Igual que audience.html: el tercio inferior convive con la combinación de fondos (stageMedia)
      if (!state.isOverlayCleared && state.isLowerThirdActive) {
        if (opLtTitle) opLtTitle.textContent = state.lowerThirdText || "";
        if (opLtSub) opLtSub.textContent = state.lowerThirdSubtext || "";
        opLtBanner.style.transform = 'translateX(0)';
        opLtBanner.style.opacity = '1';
      } else {
        opLtBanner.style.transform = 'translateX(-120%)';
        opLtBanner.style.opacity = '0';
      }
    }

    const liveStageSummary = state.isTextCleared
      ? "TEXTO LIMPIO"
      : (state.liveSlideNotes || state.liveText || (state.liveSlideImage ? "Diapositiva en proyección" : "--"));
    this.stageCurrentEl.textContent = liveStageSummary;
    this.stageNextEl.textContent = "SIGUIENTE: " + (state.nextText || "--");
    this.stageTimerEl.textContent = stageManager.constructor.formatTime(getTimerRemainingSeconds(state));
    if (this.btnTimerToggle) {
      this.btnTimerToggle.innerHTML = state.timerRunning
        ? `${iconSvg('pause', { size: 12 })} <span>Pausar</span>`
        : `${iconSvg('play', { size: 12 })} <span>Iniciar</span>`;
      this.btnTimerToggle.classList.toggle('active', !!state.timerRunning);
    }

    // Update transition toggle buttons & slider active state
    const simpleMode = (state.textTransition === 'cut' && state.mediaTransition === 'cut') ? 'cut' : 'fade';
    document.querySelectorAll('.btn-trans-toggle').forEach(btn => {
      const type = btn.getAttribute('data-trans-type');
      const mode = btn.getAttribute('data-mode');
      if (type === 'simple') {
        btn.classList.toggle('active', simpleMode === mode);
      } else if (type === 'text') {
        btn.classList.toggle('active', state.textTransition === mode);
      } else if (type === 'media') {
        btn.classList.toggle('active', state.mediaTransition === mode);
      }
    });

    const fadeDurInput = document.getElementById('input-fade-duration');
    const fadeDurBadge = document.getElementById('val-fade-duration');
    if (fadeDurInput && document.activeElement !== fadeDurInput) {
      fadeDurInput.value = state.fadeDuration || 250;
    }
    if (fadeDurBadge) {
      fadeDurBadge.textContent = (state.fadeDuration || 250) + 'ms';
    }

    // Video audio UI synchronization
    const isAudioMuted = !!state.isMediaAudioMuted;
    const audioVol = Math.round((typeof state.mediaAudioVolume === 'number' ? state.mediaAudioVolume : 1.0) * 100);

    const btnToggleSound = document.getElementById('btn-toggle-video-sound');
    const soundIcon = document.getElementById('monitor-sound-icon');
    const soundText = document.getElementById('monitor-sound-text');
    if (btnToggleSound) {
      btnToggleSound.classList.toggle('muted', isAudioMuted);
      btnToggleSound.classList.toggle('active', !isAudioMuted);
      if (soundIcon) soundIcon.innerHTML = isAudioMuted ? iconSvg('volume-x', { size: 14 }) : iconSvg('volume-2', { size: 14 });
      if (soundText) soundText.textContent = isAudioMuted ? 'Silenciado' : 'Sonido ON';
    }

    const btnAudioPill = document.getElementById('btn-audio-mute-toggle');
    const audioPillIcon = document.getElementById('audio-pill-icon');
    const audioPillText = document.getElementById('audio-pill-text');
    if (btnAudioPill) {
      btnAudioPill.classList.toggle('muted', isAudioMuted);
      if (audioPillIcon) audioPillIcon.innerHTML = isAudioMuted ? iconSvg('volume-x', { size: 14 }) : iconSvg('volume-2', { size: 14 });
      if (audioPillText) audioPillText.textContent = isAudioMuted ? 'MUTE' : 'ON';
    }

    const btnDockAudio = document.getElementById('btn-dock-audio-toggle');
    const dockAudioIcon = document.getElementById('dock-audio-icon');
    const dockAudioText = document.getElementById('dock-audio-text');
    if (btnDockAudio) {
      btnDockAudio.classList.toggle('muted', isAudioMuted);
      if (dockAudioIcon) dockAudioIcon.innerHTML = isAudioMuted ? iconSvg('volume-x', { size: 14 }) : iconSvg('volume-2', { size: 14 });
      if (dockAudioText) dockAudioText.textContent = isAudioMuted ? 'Audio: Mute' : 'Audio: ON';
    }

    const videoVolInput = document.getElementById('input-video-volume');
    const videoVolBadge = document.getElementById('val-video-volume');
    if (videoVolInput && document.activeElement !== videoVolInput) {
      videoVolInput.value = audioVol;
    }
    if (videoVolBadge) {
      videoVolBadge.textContent = `${audioVol}%`;
    }

    const playbackRate = typeof state.mediaPlaybackRate === 'number'
      ? Math.max(0.25, Math.min(2.0, state.mediaPlaybackRate))
      : 1.0;
    const mediaSpeedInput = document.getElementById('input-media-speed');
    const mediaSpeedBadge = document.getElementById('btn-media-speed-reset');
    if (mediaSpeedInput && document.activeElement !== mediaSpeedInput) {
      mediaSpeedInput.value = playbackRate;
    }
    if (mediaSpeedBadge) {
      mediaSpeedBadge.textContent = `${Number(playbackRate.toFixed(2))}x`;
    }
    this.updateMonitorVuMeter(state);

    // Apply live transition timing CSS to operator live preview
    if (this.liveTextEl) {
      this.liveTextEl.style.transition = state.textTransition === 'cut' ? 'opacity 0s, transform 0s' : `opacity ${dur}ms ease-in-out, transform ${dur}ms ease-in-out`;
    }

    // Status bar updates
    const statusDot = document.getElementById('status-dot');
    const statusText = document.getElementById('status-text');
    const statusBgLayer = document.getElementById('status-bg-layer');
    if (statusBgLayer) {
      const qLen = this.features.videoQueue && Array.isArray(state.mediaQueue) ? state.mediaQueue.length : 0;
      if (this.features.alphaChannel && state.forceTransparentBackground) {
        statusBgLayer.textContent = "ALPHA (RESOLUME)";
        statusBgLayer.style.color = "#34d399";
      } else if (!state.isMediaCleared && state.stageMedia?.active) {
        statusBgLayer.textContent = state.stageMedia.combinationName
          ? `COMBINACIÓN: ${state.stageMedia.combinationName}`
          : "COMBINACIÓN EN VIVO";
        statusBgLayer.style.color = "#34d399";
      } else if (state.isMediaCleared || !state.activeVideoUrl) {
        statusBgLayer.textContent = "LIMPIO";
        statusBgLayer.style.color = "var(--text-muted)";
      } else if (qLen > 0) {
        statusBgLayer.textContent = `COLA ACTIVA (${qLen} en espera)`;
        statusBgLayer.style.color = "#fbbf24";
      } else {
        statusBgLayer.textContent = "VIDEO LOOP";
        statusBgLayer.style.color = "var(--accent-cyan)";
      }
    }
    if (!state.isTextCleared && (state.liveText || state.liveSlideImage)) {
      statusDot?.classList.add('live');
      if (statusText) statusText.textContent = "PROYECTANDO EN VIVO • Sincronización OK";
    } else {
      statusDot?.classList.remove('live');
      if (statusText) statusText.textContent = "Consola lista • Esperando diapositiva";
    }
  }

  // =========================================================================
  // PERFILES MODO LITE / MODO PRO (Feature Flags & Cambio de Perfil)
  // =========================================================================
  async initAppMode() {
    let resolvedMode = null;
    try {
      if (window.electronAPI && typeof window.electronAPI.getAppMode === 'function') {
        resolvedMode = normalizeAppMode(await window.electronAPI.getAppMode());
      } else if (typeof localStorage !== 'undefined') {
        resolvedMode = normalizeAppMode(localStorage.getItem('capyworship_app_mode'));
      }
    } catch (_) {
      resolvedMode = null;
    }

    if (!resolvedMode) {
      // Primera ejecución: aplicar Modo Lite detrás y mostrar modal de bienvenida bloqueante
      this.applyAppMode(APP_MODES.LITE, { isPendingSelection: true });
      const welcomeModal = document.getElementById('modal-welcome-mode');
      if (welcomeModal) {
        welcomeModal.classList.add('open');
      }
      return;
    }

    this.applyAppMode(resolvedMode);
  }

  applyAppMode(mode, { isPendingSelection = false } = {}) {
    const normalized = normalizeAppMode(mode) || APP_MODES.LITE;
    this.appMode = isPendingSelection ? null : normalized;
    this.features = getFeatures(normalized);
    const isPro = normalized === APP_MODES.PRO;

    if (document.body) {
      document.body.dataset.appMode = normalized;
    }

    // Badge indicador en barra superior
    if (this.brandBadgeEl) {
      const ver = pkg && pkg.version ? ` v${pkg.version}` : '';
      this.brandBadgeEl.textContent = `${isPro ? 'PRO' : 'LITE'}${ver}`;
      this.brandBadgeEl.classList.toggle('mode-pro', isPro);
      this.brandBadgeEl.classList.toggle('mode-lite', !isPro);
      this.brandBadgeEl.classList.add('mode-clickable');
      this.brandBadgeEl.title = isPro
        ? 'Modo Pro activo — Clic para cambiar de perfil en Ajustes'
        : 'Modo Lite activo — Clic para cambiar de perfil en Ajustes';
    }

    // 1. Combinación Dual (tab en barra superior)
    const stageModeTab = document.querySelector('.mode-tab[data-mode="stage"]');
    if (stageModeTab) stageModeTab.style.display = this.features.dualMix ? '' : 'none';
    if (!this.features.dualMix) {
      this.closeStageModeView(true);
    }

    // 2. Stage Display (botón header + panel derecho)
    const btnOpenStage = document.getElementById('btn-open-stage');
    if (btnOpenStage) btnOpenStage.style.display = this.features.stageDisplay ? '' : 'none';
    const rightStageTabs = document.getElementById('right-stage-panel-tabs');
    if (rightStageTabs) rightStageTabs.style.display = this.features.stageDisplay ? '' : 'none';
    const tabMonitors = document.getElementById('tab-monitors');
    if (tabMonitors) tabMonitors.style.display = this.features.stageDisplay ? '' : 'none';

    // 3. Videowall (grupo completo en barra superior + selectores dentro del menú Monitores)
    const videowallGroup = document.getElementById('videowall-output-group');
    if (videowallGroup) videowallGroup.style.display = this.features.videowall ? '' : 'none';
    document.querySelectorAll('.videowall-monitor-field').forEach((el) => {
      el.style.display = this.features.videowall ? '' : 'none';
    });

    // 4. Canal Alpha (botón header + badge en preview)
    const btnAlpha = document.getElementById('btn-toggle-alpha-bg');
    if (btnAlpha) btnAlpha.style.display = this.features.alphaChannel ? '' : 'none';
    const alphaBadge = document.getElementById('operator-alpha-badge');
    if (alphaBadge) alphaBadge.style.display = this.features.alphaChannel ? '' : 'none';

    // 5. Dock Inferior: Calendar (4 pestañas en Lite, 5 en Pro)
    const calendarTab = document.querySelector('.res-tab[data-res="calendar"]');
    if (calendarTab) calendarTab.style.display = this.features.calendar ? '' : 'none';
    if (!this.features.calendar && this.activeResTab === 'calendar') {
      document.querySelector('.res-tab[data-res="shows"]')?.click();
    }

    // 6. Cola de Videos (píldora de ayuda y paneles de cola)
    const queueHintPill = document.getElementById('media-queue-hint-pill');
    if (queueHintPill) queueHintPill.style.display = this.features.videoQueue ? '' : 'none';
    if (!this.features.videoQueue) {
      const dockQueue = document.getElementById('media-dock-queue-panel');
      const sidebarQueue = document.getElementById('right-sidebar-queue-box');
      if (dockQueue) dockQueue.style.display = 'none';
      if (sidebarQueue) sidebarQueue.style.display = 'none';
    }

    // 7. Motor de Transiciones (Simplificado en Lite vs Avanzado en Pro)
    const transSimpleRow = document.getElementById('transition-row-simple');
    const transTextRow = document.getElementById('transition-row-text');
    const transMediaRow = document.getElementById('transition-row-media');
    const transDurRow = document.getElementById('transition-row-duration');
    if (transSimpleRow) transSimpleRow.style.display = this.features.advancedTransitions ? 'none' : '';
    if (transTextRow) transTextRow.style.display = this.features.advancedTransitions ? '' : 'none';
    if (transMediaRow) transMediaRow.style.display = this.features.advancedTransitions ? '' : 'none';
    if (transDurRow) transDurRow.style.display = this.features.advancedTransitions ? '' : 'none';

    // 8. Atajo / botón Overlays (F4)
    const btnClearOverlays = document.getElementById('btn-clear-overlays');
    if (btnClearOverlays) btnClearOverlays.style.display = this.features.overlaysShortcut ? '' : 'none';

    // 9. Sección LAN y Control Remoto en Ajustes / Topbar (solo si httpServer está activo)
    const lanSection = document.getElementById('settings-lan-section');
    const remoteSection = document.getElementById('settings-remote-section');
    const btnQuickRemote = document.getElementById('btn-quick-remote');
    const lanLiteNote = document.getElementById('settings-lan-lite-note');
    if (lanSection) lanSection.style.display = this.features.httpServer ? '' : 'none';
    if (remoteSection) remoteSection.style.display = this.features.httpServer ? '' : 'none';
    if (btnQuickRemote) btnQuickRemote.style.display = this.features.httpServer ? '' : 'none';
    if (lanLiteNote) lanLiteNote.style.display = this.features.httpServer ? 'none' : 'block';

    this.syncSettingsModeUI();

    // Re-renderizar grilla de medios y controles con los nuevos flags
    this.lastMediaCacheKey = null;
    if (!isPendingSelection) {
      this.renderUI(store.state, store.decks);
    }
  }

  syncSettingsModeUI() {
    const activeMode = this.appMode || APP_MODES.LITE;
    const isPro = activeMode === APP_MODES.PRO;

    const badge = document.getElementById('badge-settings-current-mode');
    if (badge) {
      badge.textContent = isPro ? 'Modo Pro Activo' : 'Modo Lite Activo';
      badge.classList.toggle('mode-pro', isPro);
      badge.classList.toggle('mode-lite', !isPro);
    }

    const btnLite = document.getElementById('btn-select-mode-lite');
    const btnPro = document.getElementById('btn-select-mode-pro');
    if (btnLite) btnLite.classList.toggle('active', !isPro);
    if (btnPro) btnPro.classList.toggle('active', isPro);
  }

  initModeSwitcherEvents() {
    // Clic en el badge LITE/PRO del header abre Ajustes
    this.brandBadgeEl?.addEventListener('click', () => {
      document.getElementById('btn-quick-settings')?.click();
    });

    // Botones del modal de bienvenida (primera ejecución)
    const welcomeModal = document.getElementById('modal-welcome-mode');
    const handleInitialModeChoice = async (chosenMode) => {
      const normalized = normalizeAppMode(chosenMode);
      if (!normalized) return;
      try {
        if (window.electronAPI && typeof window.electronAPI.setAppMode === 'function') {
          await window.electronAPI.setAppMode(normalized, { relaunch: false });
        } else if (typeof localStorage !== 'undefined') {
          localStorage.setItem('capyworship_app_mode', normalized);
        }
      } catch (err) {
        console.warn('[AppMode] No se pudo guardar el perfil inicial:', err);
      }
      if (welcomeModal) {
        welcomeModal.classList.remove('open');
      }
      this.applyAppMode(normalized);
      this.showToast(
        normalized === APP_MODES.PRO
          ? 'Modo Pro activado: todas las funciones avanzadas están listas.'
          : 'Modo Lite activado: interfaz simple y liviana lista para operar.',
        'success'
      );
    };

    document.getElementById('btn-welcome-choose-lite')?.addEventListener('click', () => {
      handleInitialModeChoice(APP_MODES.LITE);
    });
    document.getElementById('btn-welcome-choose-pro')?.addEventListener('click', () => {
      handleInitialModeChoice(APP_MODES.PRO);
    });

    // Selector de perfil en Ajustes -> abre modal de confirmación
    const confirmModal = document.getElementById('modal-confirm-mode-switch');
    const confirmMsg = document.getElementById('lbl-confirm-mode-switch-msg');
    const requestModeSwitch = (targetMode) => {
      const normalized = normalizeAppMode(targetMode);
      if (!normalized || normalized === this.appMode) return;
      this.pendingSwitchMode = normalized;
      if (confirmMsg) {
        const label = normalized === APP_MODES.PRO ? 'Modo Pro' : 'Modo Lite';
        confirmMsg.textContent = `Cambiar a ${label} reiniciará CapyWorship. ¿Continuar?`;
      }
      confirmModal?.classList.add('open');
    };

    document.getElementById('btn-select-mode-lite')?.addEventListener('click', () => {
      requestModeSwitch(APP_MODES.LITE);
    });
    document.getElementById('btn-select-mode-pro')?.addEventListener('click', () => {
      requestModeSwitch(APP_MODES.PRO);
    });

    const closeConfirmModal = () => {
      this.pendingSwitchMode = null;
      confirmModal?.classList.remove('open');
    };

    document.getElementById('btn-cancel-mode-switch')?.addEventListener('click', closeConfirmModal);
    document.getElementById('btn-close-confirm-mode-switch')?.addEventListener('click', closeConfirmModal);

    document.getElementById('btn-confirm-mode-switch')?.addEventListener('click', async () => {
      const targetMode = this.pendingSwitchMode;
      if (!targetMode) {
        closeConfirmModal();
        return;
      }
      try {
        if (window.electronAPI && typeof window.electronAPI.setAppMode === 'function') {
          await window.electronAPI.setAppMode(targetMode);
        } else if (typeof localStorage !== 'undefined') {
          localStorage.setItem('capyworship_app_mode', targetMode);
          window.location.reload();
        }
      } catch (err) {
        console.warn('[AppMode] Error al cambiar de modo:', err);
        this.showToast('No se pudo cambiar el modo de la aplicación.', 'warn');
        closeConfirmModal();
      }
    });
  }

  // =========================================================================
  // SESIONES (WORKSPACES): SELECTOR TOPBAR, CARPETAS VIRTUALES & LOCAL_MEDIA
  // =========================================================================
  async initSessionsState() {
    try {
      await sessionsStore.init({
        mediaFolders: store.state.mediaFolders,
        physicalMediaFolders: store.state.physicalMediaFolders,
        mediaLibrary: store.state.mediaLibrary,
        mediaQueue: store.state.mediaQueue
      });
    } catch (err) {
      console.warn('[Sessions] Error inicializando sesiones:', err);
    }
  }

  computeSessionMediaFingerprint(mediaState) {
    if (!mediaState) return '';
    try {
      return JSON.stringify({
        f: mediaState.mediaFolders || [],
        p: (mediaState.physicalMediaFolders || []).map((pf) => `${pf.path}|${pf.name}`),
        m: (mediaState.mediaLibrary || []).map((m) => `${m.id}|${m.name}|${m.folder}|${m.url}|${m.physicalFolderPath || ''}`),
        q: (mediaState.mediaQueue || []).map((q) => `${q.queueId || ''}|${q.id || ''}|${q.url || ''}`)
      });
    } catch (_) {
      return '';
    }
  }

  async flushPendingSessionMediaSave() {
    if (this._sessionMediaSaveTimer) {
      clearTimeout(this._sessionMediaSaveTimer);
      this._sessionMediaSaveTimer = null;
    }
    if (!sessionsStore._initialized || this._isSwitchingSessionMedia) return;
    const currentMedia = store.exportSessionMediaState();
    const fp = this.computeSessionMediaFingerprint(currentMedia);
    if (fp && fp !== this._lastSessionMediaFingerprint) {
      this._lastSessionMediaFingerprint = fp;
      try {
        await sessionsStore.saveMediaState(currentMedia);
      } catch (err) {
        console.warn('[Sessions] Error guardando medios de la sesión:', err);
      }
    }
  }

  scheduleSessionMediaSave() {
    if (!sessionsStore._initialized || this._isSwitchingSessionMedia) return;
    const currentMedia = store.exportSessionMediaState();
    const fp = this.computeSessionMediaFingerprint(currentMedia);
    if (!fp || fp === this._lastSessionMediaFingerprint) return;

    if (this._sessionMediaSaveTimer) {
      clearTimeout(this._sessionMediaSaveTimer);
    }
    this._sessionMediaSaveTimer = setTimeout(async () => {
      this._sessionMediaSaveTimer = null;
      if (this._isSwitchingSessionMedia || !sessionsStore._initialized) return;
      const latest = store.exportSessionMediaState();
      const latestFp = this.computeSessionMediaFingerprint(latest);
      this._lastSessionMediaFingerprint = latestFp;
      try {
        await sessionsStore.saveMediaState(latest);
      } catch (err) {
        console.warn('[Sessions] Error persistiendo medios de la sesión:', err);
      }
    }, 280);
  }

  async applyActiveSessionMediaToStore() {
    if (this._sessionMediaSaveTimer) {
      clearTimeout(this._sessionMediaSaveTimer);
      this._sessionMediaSaveTimer = null;
    }
    const prevPhysPaths = new Set(
      (store.state.physicalMediaFolders || [])
        .map((f) => f?.path)
        .filter((p) => p && !p.startsWith('local-dir://'))
    );

    this._isSwitchingSessionMedia = true;
    try {
      const nextMediaState = sessionsStore.getMediaState();
      store.applySessionMediaState(nextMediaState, { shouldNotify: false });

      const nextFolders = store.state.mediaFolders || ['General'];
      const nextPhys = store.state.physicalMediaFolders || [];
      this.selectedMediaFolder = nextFolders[0] || (nextPhys[0] ? `phys:${nextPhys[0].path}` : 'session-local');
      this.lastFolderCacheKey = null;
      this.lastMediaGridCacheKey = null;
      this._lastStageMainFolderCacheKey = null;
      this._lastStageSecFolderCacheKey = null;
      this._lastStageMainGridCacheKey = null;
      this._lastStageSecGridCacheKey = null;

      if (this._cachedThumbMap && this._cachedThumbMap.size > 0) {
        store.hydrateMediaThumbnailsBatch(this._cachedThumbMap);
      }

      this._lastSessionMediaFingerprint = this.computeSessionMediaFingerprint(store.exportSessionMediaState());
      store.notify();
    } finally {
      this._isSwitchingSessionMedia = false;
    }

    // Re-sincronizar watchers de carpetas físicas en disco para la nueva sesión
    if (window.electronAPI) {
      const nextPhysPaths = (store.state.physicalMediaFolders || [])
        .map((f) => f?.path)
        .filter((p) => p && !p.startsWith('local-dir://'));
      const nextPhysSet = new Set(nextPhysPaths);

      if (typeof window.electronAPI.unwatchPhysicalFolder === 'function') {
        for (const oldPath of prevPhysPaths) {
          if (!nextPhysSet.has(oldPath)) {
            try { await window.electronAPI.unwatchPhysicalFolder(oldPath); } catch (_) {}
          }
        }
      }

      if (nextPhysPaths.length > 0 && typeof window.electronAPI.syncPhysicalFolders === 'function') {
        try {
          const synced = await window.electronAPI.syncPhysicalFolders(nextPhysPaths);
          const syncedList = Array.isArray(synced) ? synced : Object.values(synced || {});
          let anySynced = false;
          syncedList.forEach((folderData) => {
            const fPath = folderData?.path || folderData?.folderPath;
            const fName = folderData?.name || folderData?.folderName;
            if (fPath) {
              if (folderData.exists === false || folderData.available === false) {
                store.setPhysicalFolderAvailability(fPath, false, false);
              } else {
                store.syncPhysicalFolderItems(fPath, fName, folderData.files || [], false);
              }
              anySynced = true;
            }
          });
          if (this._cachedThumbMap && this._cachedThumbMap.size > 0) {
            store.hydrateMediaThumbnailsBatch(this._cachedThumbMap);
          }
          if (anySynced) {
            this._lastSessionMediaFingerprint = this.computeSessionMediaFingerprint(store.exportSessionMediaState());
            store.notify();
          }
        } catch (err) {
          console.warn('[Sessions] Error sincronizando carpetas físicas de la sesión:', err);
        }
      }
    }
  }

  initSessionsUI() {
    const container = document.getElementById('session-selector-container');
    const toggleBtn = document.getElementById('btn-session-selector');
    const nameModal = document.getElementById('modal-session-name');
    const nameInput = document.getElementById('input-session-name');
    const deleteModal = document.getElementById('modal-delete-session');

    const closeDropdown = () => {
      container?.classList.remove('open');
      toggleBtn?.setAttribute('aria-expanded', 'false');
    };

    toggleBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !container?.classList.contains('open');
      if (willOpen) {
        this.renderSessionSelector();
        container?.classList.add('open');
        toggleBtn.setAttribute('aria-expanded', 'true');
      } else {
        closeDropdown();
      }
    });

    document.addEventListener('click', (e) => {
      if (container && container.classList.contains('open') && !container.contains(e.target)) {
        closeDropdown();
      }
    });

    document.getElementById('btn-session-new')?.addEventListener('click', () => {
      closeDropdown();
      this.openSessionNameModal('create-session');
    });

    document.getElementById('btn-session-rename')?.addEventListener('click', () => {
      closeDropdown();
      this.openSessionNameModal('rename-session', sessionsStore.getActiveSessionId(), sessionsStore.getActiveSessionName());
    });

    document.getElementById('btn-session-open-folder')?.addEventListener('click', async () => {
      closeDropdown();
      try {
        await sessionsStore.openPhysicalFolder();
      } catch (err) {
        this.showToast('No se pudo abrir la carpeta física de la sesión.', 'warn');
      }
    });

    document.getElementById('btn-session-delete')?.addEventListener('click', () => {
      closeDropdown();
      this.openDeleteSessionModal();
    });

    // Session Name Modal (Crear / Renombrar sesión o carpeta virtual)
    const closeNameModal = () => {
      nameModal?.classList.remove('open');
      this._sessionNameModalMode = null;
      this._sessionNameModalTargetId = null;
    };

    const confirmNameModal = async () => {
      const value = (nameInput?.value || '').trim();
      if (!value) {
        this.showToast('Ingresa un nombre válido.', 'warn');
        this.ensureModalInteractive(nameModal, nameInput);
        return;
      }
      const mode = this._sessionNameModalMode;
      const targetId = this._sessionNameModalTargetId;
      closeNameModal();

      try {
        if (mode === 'create-session') {
          await this.flushPendingSessionMediaSave();
          await sessionsStore.createSession(value, { switchTo: true });
        } else if (mode === 'rename-session') {
          await sessionsStore.renameSession(targetId, value);
          this.showToast(`Sesión renombrada a "${value}".`, 'success');
        } else if (mode === 'create-vfolder') {
          const created = await sessionsStore.createVirtualFolder(value, targetId || null);
          if (created) {
            this.selectedSessionFolder = created.id;
            this.renderSessionDock();
            this.showToast(`Carpeta virtual "${value}" creada en la sesión.`, 'success');
          }
        } else if (mode === 'rename-vfolder') {
          await sessionsStore.renameVirtualFolder(targetId, value);
          this.showToast(`Carpeta renombrada a "${value}".`, 'success');
        }
      } catch (err) {
        console.warn('[Sessions] Error guardando nombre:', err);
        this.showToast('No se pudo completar la operación.', 'warn');
      }
    };

    document.getElementById('btn-close-session-name-modal')?.addEventListener('click', closeNameModal);
    document.getElementById('btn-cancel-session-name')?.addEventListener('click', closeNameModal);
    document.getElementById('btn-confirm-session-name')?.addEventListener('click', confirmNameModal);
    nameInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') confirmNameModal();
      if (e.key === 'Escape') closeNameModal();
    });

    // Delete Session Confirmation Modal
    const closeDeleteModal = () => {
      deleteModal?.classList.remove('open');
    };
    document.getElementById('btn-close-delete-session-modal')?.addEventListener('click', closeDeleteModal);
    document.getElementById('btn-cancel-delete-session')?.addEventListener('click', closeDeleteModal);
    document.getElementById('btn-confirm-delete-session')?.addEventListener('click', async () => {
      const targetId = sessionsStore.getActiveSessionId();
      const targetName = sessionsStore.getActiveSessionName();
      closeDeleteModal();
      try {
        const deleted = await sessionsStore.deleteSession(targetId);
        if (deleted) {
          this.showToast(`Sesión "${targetName}" eliminada. Biblioteca global intacta.`, 'info');
        } else {
          this.showToast('Debe existir al menos una sesión activa.', 'warn');
        }
      } catch (err) {
        console.warn('[Sessions] Error eliminando sesión:', err);
        this.showToast('No se pudo eliminar la sesión.', 'warn');
      }
    });

    // Session Dock Buttons
    document.getElementById('btn-session-add-vfolder')?.addEventListener('click', () => {
      const parentId = (
        this.selectedSessionFolder &&
        this.selectedSessionFolder !== '__local_media__' &&
        !isSystemCombinationsFolder(this.selectedSessionFolder)
      )
        ? this.selectedSessionFolder
        : null;
      this.openSessionNameModal('create-vfolder', parentId);
    });

    const openLocalMedia = async () => {
      try {
        await sessionsStore.openPhysicalFolder();
      } catch (_) {
        this.showToast('No se pudo abrir la carpeta local_media/.', 'warn');
      }
    };
    document.getElementById('btn-session-open-local-media')?.addEventListener('click', openLocalMedia);
    document.getElementById('btn-session-open-local-folder-header')?.addEventListener('click', openLocalMedia);

    document.getElementById('btn-session-add-local-files')?.addEventListener('click', async () => {
      try {
        const updated = await sessionsStore.addLocalFiles();
        if (updated) {
          this.showToast('Archivos agregados a local_media/ de esta sesión.', 'success');
        }
      } catch (err) {
        console.warn('[Sessions] Error agregando archivos locales:', err);
        this.showToast('No se pudieron copiar los archivos a la sesión.', 'warn');
      }
    });

    // Drop target on the "Sesión" dock tab button for quick drag-and-drop from global library
    const sessionTabBtn = document.querySelector('.res-tab[data-res="session"]');
    if (sessionTabBtn) {
      sessionTabBtn.addEventListener('dragover', (e) => {
        if (e.dataTransfer?.types?.includes('application/x-capyworship-session-ref')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      });
      sessionTabBtn.addEventListener('drop', (e) => {
        const raw = e.dataTransfer?.getData('application/x-capyworship-session-ref');
        if (!raw) return;
        e.preventDefault();
        try {
          const payload = JSON.parse(raw);
          this.handleSessionRefDrop(payload, null);
        } catch (_) {}
      });
    }

    // Subscribe to decoupled sessionsStore updates
    sessionsStore.subscribe((_snapshot, eventType) => {
      if (eventType === 'init' || eventType === 'switch' || eventType === 'palette') {
        applySessionColorPalette(sessionsStore.getActiveColorPalette());
      }
      this.renderSessionSelector();
      if (eventType === 'init') {
        this.applyActiveSessionMediaToStore();
        this.renderSessionDock();
      } else if (eventType === 'switch') {
        // Recargar ÚNICAMENTE carpetas de medios, distribución de medios, carpetas virtuales y local_media de la sesión
        const vfolders = sessionsStore.getVirtualFolders();
        if (this.selectedSessionFolder !== SYSTEM_COMBINATIONS_FOLDER_ID) {
          this.selectedSessionFolder = vfolders[0]?.id || SYSTEM_COMBINATIONS_FOLDER_ID;
        }
        this.applyActiveSessionMediaToStore();
        this.renderSessionDock();
        this.showToast(`Sesión activa: "${sessionsStore.getActiveSessionName()}"`, 'info');
      } else {
        this.renderSessionDock();
        if (eventType === 'local-media' || eventType === 'rename') {
          this.lastFolderCacheKey = null;
          if (this.selectedMediaFolder === 'session-local') {
            this.lastMediaGridCacheKey = null;
          }
          this.renderMediaDock(store.state);
        }
      }
    });

    window.addEventListener('beforeunload', () => {
      this.flushPendingSessionMediaSave();
    });
  }

  // =========================================================================
  // COMBINACIONES DE VIDEO GUARDABLES Y CARPETA VIRTUAL GLOBAL (`library/combinations/`)
  // =========================================================================
  async initCombinationsState() {
    try {
      await combinationsStore.init();
    } catch (err) {
      console.warn('[Combinations] Error inicializando combinaciones globales:', err);
    }
  }

  initCombinationsUI() {
    const modal = document.getElementById('modal-save-combination');
    const nameInput = document.getElementById('input-combination-name');
    const descInput = document.getElementById('input-combination-description');
    const dupHint = document.getElementById('hint-combination-duplicate');

    const updateDuplicateHint = () => {
      if (!dupHint || !nameInput) return;
      const raw = (nameInput.value || '').trim();
      if (!raw) {
        dupHint.style.display = 'none';
        dupHint.textContent = '';
        return;
      }
      const unique = combinationsStore.previewUniqueName(raw, this._editingCombinationId);
      if (unique && unique.toLowerCase() !== raw.toLowerCase()) {
        dupHint.textContent = `Ya existe una combinación con ese nombre; se guardará como "${unique}".`;
        dupHint.style.display = 'block';
      } else {
        dupHint.style.display = 'none';
        dupHint.textContent = '';
      }
    };

    nameInput?.addEventListener('input', updateDuplicateHint);
    nameInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.confirmSaveCombination();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeSaveCombinationModal();
      }
    });
    descInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.confirmSaveCombination();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeSaveCombinationModal();
      }
    });

    document.getElementById('btn-close-save-combination-modal')?.addEventListener('click', () => this.closeSaveCombinationModal());
    document.getElementById('btn-cancel-save-combination')?.addEventListener('click', () => this.closeSaveCombinationModal());
    document.getElementById('btn-confirm-save-combination')?.addEventListener('click', () => this.confirmSaveCombination());

    combinationsStore.subscribe(() => {
      this.lastFolderCacheKey = null;
      this.lastMediaGridCacheKey = null;
      this.renderMediaDock(store.state);
      this.renderSessionDock();
    });

    modal?.addEventListener('click', (e) => {
      if (e.target === modal) {
        e.preventDefault();
        e.stopPropagation();
      }
    });
  }

  openSaveCombinationModal(existingCombination = null) {
    const isEditing = Boolean(existingCombination && existingCombination.id);
    if (!isEditing && !store.canSaveCurrentCombination()) {
      this.showToast('Selecciona al menos un video o imagen en Principal o Columnas antes de guardar.', 'warn');
      return;
    }

    const modal = document.getElementById('modal-save-combination');
    const titleEl = document.getElementById('modal-save-combination-title');
    const summaryEl = document.getElementById('save-combination-summary');
    const nameInput = document.getElementById('input-combination-name');
    const descInput = document.getElementById('input-combination-description');
    const dupHint = document.getElementById('hint-combination-duplicate');
    const confirmLbl = document.getElementById('lbl-confirm-save-combination');

    this._editingCombinationId = isEditing ? existingCombination.id : null;

    if (titleEl) {
      titleEl.innerHTML = `${iconSvg('layers', { size: 16, className: 'lucide-icon icon-cyan' })} <span>${isEditing ? 'Editar combinación' : 'Guardar combinación'}</span>`;
    }
    if (confirmLbl) {
      confirmLbl.textContent = isEditing ? 'Guardar cambios' : 'Guardar combinación';
    }

    const draft = isEditing ? existingCombination : store.buildCurrentCombinationPayload();
    const draftIntegrity = store.inspectCombinationIntegrity(draft);
    const mainItems = draftIntegrity.items.filter((it) => it.target !== 'secondary');
    const secItems = draftIntegrity.items.filter((it) => it.target === 'secondary');

    if (summaryEl) {
      const splitPreviewHTML = this.renderCombinationSplitPreviewHTML(mainItems, secItems, { isModal: true, isLive: false });
      const queueInfoHTML = mainItems.length > 1
        ? `<div style="font-size: 0.7rem; color: #fde68a; padding: 2px 4px;"><strong>Cola P (${mainItems.length}):</strong> ${mainItems.map((it, i) => `${i + 1}. ${this.escapeHtml(it.name)}`).join(' ➔ ')}</div>`
        : '';
      summaryEl.innerHTML = `
        ${splitPreviewHTML}
        ${queueInfoHTML}
      `;
      this.ensureCombinationThumbnails(draftIntegrity.items);
    }

    if (nameInput) nameInput.value = isEditing ? (existingCombination.name || '') : '';
    if (descInput) descInput.value = isEditing ? (existingCombination.description || '') : '';
    if (dupHint) {
      dupHint.style.display = 'none';
      dupHint.textContent = '';
    }

    if (modal) {
      this.closeAllModals();
      this._editingCombinationId = isEditing ? existingCombination.id : null;
      modal.classList.add('open');
      this.ensureModalInteractive(modal, nameInput);
    }
  }

  closeSaveCombinationModal() {
    const modal = document.getElementById('modal-save-combination');
    modal?.classList.remove('open');
    this._editingCombinationId = null;
  }

  async confirmSaveCombination() {
    const modal = document.getElementById('modal-save-combination');
    const nameInput = document.getElementById('input-combination-name');
    const descInput = document.getElementById('input-combination-description');
    const rawName = (nameInput?.value || '').trim();
    const rawDesc = (descInput?.value || '').trim();

    if (!rawName) {
      this.showToast('El nombre de la combinación es obligatorio.', 'warn');
      this.ensureModalInteractive(modal, nameInput);
      return;
    }

    const editingId = this._editingCombinationId;
    try {
      if (editingId) {
        const updated = await combinationsStore.renameCombination(editingId, rawName, rawDesc);
        this.closeSaveCombinationModal();
        if (updated) {
          if (store.isCombinationLive(updated.id) && store.state.stageMedia) {
            store.state.stageMedia = { ...store.state.stageMedia, combinationName: updated.name };
            store.notifyLive();
          }
          this.showToast(`Combinación '${updated.name}' actualizada`, 'success');
        }
        return;
      }

      const payload = store.buildCurrentCombinationPayload({
        name: rawName,
        description: rawDesc
      });
      if (!Array.isArray(payload.items) || payload.items.length === 0) {
        this.showToast('Selecciona al menos un video o imagen antes de guardar la combinación.', 'warn');
        return;
      }

      const saved = await combinationsStore.saveCombination(payload);
      this.closeSaveCombinationModal();
      if (saved) {
        this.showToast(`Combinación '${saved.name}' guardada`, 'success');
      }
    } catch (err) {
      console.warn('[Combinations] Error guardando combinación:', err);
      this.showToast(err?.message || 'No se pudo guardar la combinación.', 'warn');
    }
  }

  filterCombinationsByQuery(combinations, rawQuery) {
    const list = Array.isArray(combinations) ? combinations : [];
    const norm = this.normalizeSearchText(rawQuery);
    if (!norm) return list;
    return list.filter((c) => {
      if (!c) return false;
      if (this.normalizeSearchText(c.name || '').includes(norm)) return true;
      if (this.normalizeSearchText(c.description || '').includes(norm)) return true;
      return (c.items || []).some((it) => this.normalizeSearchText(it.name || '').includes(norm));
    });
  }

  getCombinationItemThumbKey(item) {
    if (!item) return '';
    return item.mediaId || item.filePath || item.url || item.id || '';
  }

  resolveCombinationItemThumbnail(item) {
    if (!item || item.missing) return '';
    if (item.thumbnail) return item.thumbnail;
    const stableKey = item.filePath || item.url || '';
    const memo = this._cachedThumbMap;
    if (memo) {
      const hit = (item.mediaId && memo.get(item.mediaId))
        || (item.id && memo.get(item.id))
        || (stableKey && memo.get(stableKey));
      if (hit) return hit;
    }
    if (item.isImage && item.url) {
      return item.url;
    }
    return '';
  }

  ensureCombinationThumbnails(items = []) {
    if (!Array.isArray(items) || items.length === 0) return;
    if (!this._combThumbInFlight) this._combThumbInFlight = new Set();

    const pending = items.filter((item) => {
      if (!item || item.missing || !item.url) return false;
      if (this.resolveCombinationItemThumbnail(item)) return false;
      const key = this.getCombinationItemThumbKey(item);
      return Boolean(key && !this._combThumbInFlight.has(key));
    });
    if (pending.length === 0) return;

    Promise.resolve(this._mediaThumbHydrationPromise).then(() => {
      pending.forEach(async (item) => {
        const key = this.getCombinationItemThumbKey(item);
        if (!key || this._combThumbInFlight.has(key)) return;
        this._combThumbInFlight.add(key);

        try {
          const stableKey = item.filePath || item.url || '';
          const mediaId = item.mediaId || item.id || key;
          let thumb = this.resolveCombinationItemThumbnail(item);
          if (!thumb) {
            thumb = await MediaCache.getThumbnail(mediaId, stableKey);
          }
          if (!thumb) {
            const isImg = this.isStageItemImage(item);
            const mimeType = isImg ? 'image/png' : (item.type || 'video/mp4');
            thumb = await MediaCache.enqueueThumbnailGeneration(mediaId, item.url, mimeType);
            const generic = !thumb && !isImg;
            if (!thumb) thumb = isImg ? item.url : MediaCache.getFallbackVideoThumb();
            MediaCache.saveThumbnailForItem({ id: mediaId, filePath: item.filePath, url: item.url }, thumb, { generic });
          }
          if (thumb) {
            if (!this._cachedThumbMap) this._cachedThumbMap = new Map();
            this._cachedThumbMap.set(key, thumb);
            if (mediaId) this._cachedThumbMap.set(mediaId, thumb);
            if (stableKey) this._cachedThumbMap.set(stableKey, thumb);
            this.patchCombinationSplitThumbInDOM(key, thumb, item.name || '');
          }
        } catch (_) {
        } finally {
          this._combThumbInFlight.delete(key);
        }
      });
    });
  }

  patchCombinationSplitThumbInDOM(thumbKey, thumbUrl, altText = '') {
    if (!thumbKey || !thumbUrl || typeof document === 'undefined') return;
    document.querySelectorAll('.comb-split-half[data-comb-thumb-key]').forEach((halfEl) => {
      if (halfEl.getAttribute('data-comb-thumb-key') !== thumbKey) return;
      let imgEl = halfEl.querySelector('.comb-split-img');
      if (!imgEl) {
        imgEl = document.createElement('img');
        imgEl.className = 'comb-split-img';
        imgEl.loading = 'lazy';
        imgEl.alt = altText;
        halfEl.prepend(imgEl);
      }
      if (imgEl.getAttribute('src') !== thumbUrl) {
        imgEl.src = thumbUrl;
      }
      const placeholder = halfEl.querySelector('.comb-split-placeholder');
      if (placeholder) placeholder.remove();
    });
  }

  renderCombinationSplitHalfHTML(item, {
    sideClass = 'half-left',
    roleLabel = 'P',
    roleTitle = 'Principal',
    roleClass = 'role-main',
    extraQueueCount = 0,
    emptyLabel = 'Sin medio'
  } = {}) {
    if (!item) {
      return `
        <div class="comb-split-half ${sideClass} is-empty">
          <div class="comb-split-top-badges">
            <span class="comb-half-role-pill ${roleClass}" title="${this.escapeHtml(roleTitle)}">${this.escapeHtml(roleLabel)}</span>
          </div>
          <div class="comb-split-placeholder">
            ${iconSvg(roleClass === 'role-sec' ? 'film' : 'tv', { size: 18 })}
            <span>${this.escapeHtml(emptyLabel)}</span>
          </div>
          <div class="comb-split-caption">
            <span class="comb-split-caption-text">${this.escapeHtml(emptyLabel)}</span>
          </div>
        </div>
      `;
    }

    const isMissing = Boolean(item.missing);
    const thumbSrc = isMissing ? '' : this.resolveCombinationItemThumbnail(item);
    const thumbKey = !isMissing ? this.getCombinationItemThumbKey(item) : '';
    const isImg = this.isStageItemImage(item);
    const queuePill = extraQueueCount > 1
      ? `<span class="comb-half-queue-pill" title="${extraQueueCount} recursos en cola">${iconSvg('list-ordered', { size: 10 })} ${extraQueueCount}</span>`
      : '';

    const visualHTML = thumbSrc
      ? `<img class="comb-split-img" src="${thumbSrc}" alt="${this.escapeHtml(item.name)}" loading="lazy" draggable="false" />`
      : `<div class="comb-split-placeholder">
          ${iconSvg(isMissing ? 'alert-triangle' : (isImg ? 'image' : 'film'), { size: 20 })}
          <span>${isMissing ? 'Archivo faltante' : (isImg ? 'Imagen' : 'Video')}</span>
        </div>`;

    return `
      <div class="comb-split-half ${sideClass} ${isMissing ? 'is-missing' : ''}"
           ${thumbKey ? `data-comb-thumb-key="${this.escapeHtml(thumbKey)}"` : ''}
           title="${this.escapeHtml(roleTitle)}: ${this.escapeHtml(item.name)}${isMissing ? ' (Faltante)' : ''}">
        ${visualHTML}
        <div class="comb-split-top-badges">
          <span class="comb-half-role-pill ${roleClass}" title="${this.escapeHtml(roleTitle)}">${this.escapeHtml(roleLabel)}</span>
          ${queuePill}
        </div>
        <div class="comb-split-caption">
          ${iconSvg(isMissing ? 'alert-triangle' : (isImg ? 'image' : 'film'), { size: 11, className: 'lucide-icon' })}
          <span class="comb-split-caption-text">${this.escapeHtml(item.name)}</span>
        </div>
      </div>
    `;
  }

  renderCombinationSplitPreviewHTML(mainItems = [], secItems = [], { isModal = false, isLive = false } = {}) {
    const primaryLeftItem = mainItems[0] || null;
    // Mitad izquierda = Recurso Principal (P); Mitad derecha = Recurso Columnas (C) (o P2 si es cola sin Columnas)
    const hasSecondary = secItems.length > 0;
    const useSecondMainOnRight = !hasSecondary && mainItems.length >= 2;
    const primaryRightItem = hasSecondary
      ? secItems[0]
      : (useSecondMainOnRight ? mainItems[1] : null);

    const leftHTML = this.renderCombinationSplitHalfHTML(primaryLeftItem, {
      sideClass: 'half-left',
      roleLabel: useSecondMainOnRight ? 'P1' : 'P',
      roleTitle: 'Principal',
      roleClass: 'role-main',
      extraQueueCount: useSecondMainOnRight ? 0 : mainItems.length,
      emptyLabel: 'Sin medio'
    });

    const rightHTML = this.renderCombinationSplitHalfHTML(primaryRightItem, {
      sideClass: 'half-right',
      roleLabel: useSecondMainOnRight ? 'P2' : 'C',
      roleTitle: useSecondMainOnRight ? 'Principal (#2 en cola)' : 'Columnas',
      roleClass: useSecondMainOnRight ? 'role-main' : 'role-sec',
      extraQueueCount: useSecondMainOnRight && mainItems.length > 2 ? mainItems.length : 0,
      emptyLabel: 'Sin medio'
    });

    const centerBadge = isModal
      ? `<div class="comb-split-center-badge">${iconSvg('layers', { size: 12 })}</div>`
      : `<div class="comb-split-center-badge" title="${isLive ? 'En reproducción' : 'Clic para proyectar combinación'}">${iconSvg('play', { size: 11 })}</div>`;

    return `
      <div class="comb-split-preview ${isModal ? 'is-modal-preview' : ''}">
        ${leftHTML}
        ${rightHTML}
        ${centerBadge}
      </div>
    `;
  }

  renderCombinationCardHTML(comb, _state = store.state) {
    const isLive = store.isCombinationLive(comb.id);
    const integrity = store.inspectCombinationIntegrity(comb);
    const mainItems = integrity.items.filter((it) => it.target !== 'secondary');
    const secItems = integrity.items.filter((it) => it.target === 'secondary');

    const missingNames = integrity.missingItems.map((m) => m.name).join(', ');
    const missingBadge = integrity.hasMissingMedia
      ? `<span class="comb-missing-pill" title="Medio faltante en librería: ${this.escapeHtml(missingNames)}">${iconSvg('alert-triangle', { size: 11 })} Faltante</span>`
      : '';
    const liveBadge = isLive
      ? `<span class="comb-live-pill">${iconSvg('play', { size: 9 })} En vivo</span>`
      : '';

    const splitPreviewHTML = this.renderCombinationSplitPreviewHTML(mainItems, secItems, {
      isModal: false,
      isLive
    });

    const queueDetailText = mainItems.length > 1
      ? mainItems.map((it, idx) => `${idx + 1}. ${it.name}`).join(' ➔ ')
      : '';

    return `
      <div class="combination-card ${isLive ? 'is-live-combination' : ''} ${integrity.hasMissingMedia ? 'has-missing-media' : ''}"
           data-combination-id="${this.escapeHtml(comb.id)}"
           title="Clic para proyectar '${this.escapeHtml(comb.name)}' en pantallas configuradas">
        ${splitPreviewHTML}

        <div class="comb-card-body">
          <div class="comb-card-main-row">
            <div class="comb-card-title" title="${this.escapeHtml(comb.name)}">
              ${iconSvg('layers', { size: 13, className: 'lucide-icon icon-cyan' })}
              <span>${this.escapeHtml(comb.name)}</span>
              ${liveBadge}
              ${missingBadge}
            </div>
            <div class="comb-card-actions">
              <button type="button" class="btn-comb-action" data-comb-action="preview" data-comb-id="${this.escapeHtml(comb.id)}" title="Previsualizar / Cargar en Combinación">
                ${iconSvg('eye', { size: 11 })}
              </button>
              <button type="button" class="btn-comb-action" data-comb-action="duplicate" data-comb-id="${this.escapeHtml(comb.id)}" title="Duplicar combinación">
                ${iconSvg('copy', { size: 11 })}
              </button>
              <button type="button" class="btn-comb-action" data-comb-action="rename" data-comb-id="${this.escapeHtml(comb.id)}" title="Renombrar combinación">
                ${iconSvg('pencil', { size: 11 })}
              </button>
              <button type="button" class="btn-comb-action danger" data-comb-action="delete" data-comb-id="${this.escapeHtml(comb.id)}" title="Eliminar combinación">
                ${iconSvg('trash-2', { size: 11 })}
              </button>
            </div>
          </div>
          ${comb.description ? `<div class="comb-card-desc" title="${this.escapeHtml(comb.description)}">${this.escapeHtml(comb.description)}</div>` : ''}
          ${queueDetailText ? `<div class="comb-card-queue-detail" title="${this.escapeHtml(queueDetailText)}">${iconSvg('list-ordered', { size: 10, className: 'lucide-icon icon-gold' })} ${this.escapeHtml(queueDetailText)}</div>` : ''}
        </div>
      </div>
    `;
  }

  bindCombinationCardsEvents(containerEl, combinationsList = null) {
    if (!containerEl) return;
    const sourceList = Array.isArray(combinationsList) ? combinationsList : combinationsStore.getAll();
    const itemsToHydrate = [];
    sourceList.forEach((comb) => {
      const integrity = store.inspectCombinationIntegrity(comb);
      integrity.items.forEach((it) => itemsToHydrate.push(it));
    });
    if (itemsToHydrate.length > 0) {
      this.ensureCombinationThumbnails(itemsToHydrate);
    }

    containerEl.querySelectorAll('.combination-card').forEach((card) => {
      const combId = card.getAttribute('data-combination-id');
      if (!combId) return;

      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-comb-action]')) return;
        this.handleProjectCombination(combId);
      });

      card.addEventListener('contextmenu', (e) => {
        const comb = combinationsStore.getById(combId);
        if (comb) {
          this.showContextMenu(e, { type: 'combination', id: comb.id, name: comb.name });
        }
      });
    });

    containerEl.querySelectorAll('[data-comb-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.getAttribute('data-comb-action');
        const combId = btn.getAttribute('data-comb-id');
        if (!combId) return;
        if (action === 'preview') {
          this.handlePreviewCombination(combId);
        } else if (action === 'duplicate') {
          this.handleDuplicateCombination(combId);
        } else if (action === 'rename') {
          const comb = combinationsStore.getById(combId);
          if (comb) this.openSaveCombinationModal(comb);
        } else if (action === 'delete') {
          this.handleDeleteCombination(combId);
        }
      });
    });
  }

  async handleProjectCombination(combinationId) {
    if (!combinationId) return;
    let comb = combinationsStore.getById(combinationId);
    if (window.electronAPI?.combinations?.get) {
      try {
        const fresh = await window.electronAPI.combinations.get(combinationId);
        if (fresh) {
          comb = fresh;
          await combinationsStore.refresh('integrity');
        }
      } catch (_) {}
    }
    if (!comb) {
      this.showToast('La combinación seleccionada ya no existe.', 'warn');
      return;
    }

    if (window.electronAPI) {
      if (this.isAudienceOpen && this.selectedAudienceDisplayId && window.electronAPI.openAudienceWindow) {
        try { await window.electronAPI.openAudienceWindow(this.selectedAudienceDisplayId); } catch (_) {}
      }
      if (this.isVideowallOpen && this.selectedVideowallDisplayId && window.electronAPI.openVideowall) {
        try { await window.electronAPI.openVideowall(this.selectedVideowallDisplayId); } catch (_) {}
      }
    }

    const res = store.projectCombination(comb);
    const missingNames = (res.missingItems || []).map((m) => m.name).join(', ');

    if (!res.ok) {
      this.showToast(
        missingNames
          ? `Medio faltante en '${comb.name}': no se encontró ${missingNames}.`
          : `No se pudo proyectar la combinación '${comb.name}'.`,
        'warn'
      );
      this.lastMediaGridCacheKey = null;
      this.renderMediaDock(store.state);
      this.renderSessionDock();
      return;
    }

    this.lastMediaGridCacheKey = null;
    this.renderMediaDock(store.state);
    this.renderSessionDock();

    if (res.partial) {
      this.showToast(`Proyectando '${comb.name}' con alerta: medio faltante (${missingNames}).`, 'warn');
    } else {
      this.showToast(`Proyectando combinación '${comb.name}' en vivo.`, 'success');
    }
  }

  handlePreviewCombination(combinationId) {
    const comb = combinationsStore.getById(combinationId);
    if (!comb) return;
    const res = store.loadCombinationIntoStage(comb);
    if (this.features.dualMix) {
      this.openStageModeView();
    }
    if (res.hasMissingMedia) {
      const missingNames = res.missingItems.map((m) => m.name).join(', ');
      this.showToast(`Combinación '${comb.name}' cargada con medio faltante: ${missingNames}.`, 'warn');
    } else {
      this.showToast(`Combinación '${comb.name}' cargada en vista previa.`, 'info');
    }
  }

  async handleDuplicateCombination(combinationId) {
    try {
      const copy = await combinationsStore.duplicateCombination(combinationId);
      if (copy) {
        this.showToast(`Combinación duplicada como '${copy.name}'.`, 'success');
      }
    } catch (err) {
      console.warn('[Combinations] Error duplicando combinación:', err);
      this.showToast('No se pudo duplicar la combinación.', 'warn');
    }
  }

  async handleDeleteCombination(combinationId) {
    const comb = combinationsStore.getById(combinationId);
    if (!comb) return;
    if (!confirm(`¿Deseas eliminar la combinación "${comb.name}" de la carpeta global Combinaciones?`)) {
      return;
    }
    try {
      const wasLive = store.isCombinationLive(combinationId);
      const deleted = await combinationsStore.deleteCombination(combinationId);
      if (deleted) {
        if (wasLive && store.state.stageMedia) {
          store.state.stageMedia = {
            ...store.state.stageMedia,
            combinationId: null,
            combinationName: ''
          };
          store.notifyLive();
        }
        this.showToast(`Combinación '${comb.name}' eliminada.`, 'info');
      }
    } catch (err) {
      console.warn('[Combinations] Error eliminando combinación:', err);
      this.showToast('No se pudo eliminar la combinación.', 'warn');
    }
  }

  openSessionNameModal(mode, targetId = null, initialValue = '') {
    const modal = document.getElementById('modal-session-name');
    const titleEl = document.getElementById('modal-session-name-title');
    const labelEl = document.getElementById('lbl-input-session-name');
    const inputEl = document.getElementById('input-session-name');
    const confirmBtn = document.getElementById('btn-confirm-session-name');

    this._sessionNameModalMode = mode;
    this._sessionNameModalTargetId = targetId;

    const copyByMode = {
      'create-session': { title: 'Nueva Sesión', label: 'Nombre de la sesión', placeholder: 'Ej: Culto Domingo 19hs, Congreso Jóvenes...', btn: 'Crear sesión' },
      'rename-session': { title: 'Renombrar Sesión', label: 'Nuevo nombre de la sesión', placeholder: 'Ej: Culto Especial', btn: 'Renombrar' },
      'create-vfolder': { title: targetId ? 'Nueva Subcarpeta Virtual' : 'Nueva Carpeta Virtual', label: 'Nombre de la carpeta virtual', placeholder: 'Ej: Apertura, Alabanza, Predicación...', btn: 'Crear carpeta' },
      'rename-vfolder': { title: 'Renombrar Carpeta Virtual', label: 'Nuevo nombre de la carpeta', placeholder: 'Nombre de la carpeta...', btn: 'Guardar' }
    };
    const cfg = copyByMode[mode] || copyByMode['create-session'];
    if (titleEl) titleEl.innerHTML = `${iconSvg('folder-plus', { size: 16, className: 'lucide-icon icon-cyan' })} <span>${cfg.title}</span>`;
    if (labelEl) labelEl.textContent = cfg.label;
    if (confirmBtn) confirmBtn.textContent = cfg.btn;
    if (inputEl) {
      inputEl.placeholder = cfg.placeholder;
      inputEl.value = initialValue || '';
    }
    if (modal) {
      modal.classList.add('open');
      this.ensureModalInteractive(modal, inputEl);
    }
  }

  openDeleteSessionModal() {
    const index = sessionsStore.index;
    if (!index || !Array.isArray(index.sessions) || index.sessions.length <= 1) {
      this.showToast('No puedes eliminar la última sesión disponible.', 'warn');
      return;
    }
    const modal = document.getElementById('modal-delete-session');
    const nameLbl = document.getElementById('lbl-delete-session-name');
    if (nameLbl) nameLbl.textContent = `"${sessionsStore.getActiveSessionName()}"`;
    modal?.classList.add('open');
  }

  renderSessionSelector() {
    const labelEl = document.getElementById('session-selector-label');
    const colorDotEl = document.getElementById('session-selector-color-dot');
    const countEl = document.getElementById('session-dropdown-count');
    const listEl = document.getElementById('session-selector-list');
    const palettePickerEl = document.getElementById('session-palette-picker');
    const deleteBtn = document.getElementById('btn-session-delete');
    const dockBadge = document.getElementById('badge-session-dock-name');

    const activeName = sessionsStore.getActiveSessionName();
    const activeId = sessionsStore.getActiveSessionId();
    const activePaletteId = sessionsStore.getActiveColorPalette();
    const activePalette = getSessionPalette(activePaletteId);
    const sessions = Array.isArray(sessionsStore.index?.sessions) ? sessionsStore.index.sessions : [];

    if (labelEl) labelEl.textContent = activeName;
    if (colorDotEl) colorDotEl.style.backgroundColor = activePalette.swatch;
    if (countEl) countEl.textContent = String(sessions.length);
    if (deleteBtn) deleteBtn.disabled = sessions.length <= 1;
    if (dockBadge) {
      dockBadge.innerHTML = `${iconSvg('folder-open', { size: 12, className: 'lucide-icon' })} <span>${this.escapeHtml(activeName)}</span>`;
    }

    if (listEl) {
      listEl.innerHTML = sessions.map((sess) => {
        const isActive = sess.id === activeId;
        const sessPalette = getSessionPalette(sess.colorPalette);
        return `
          <button type="button" class="session-list-item ${isActive ? 'active' : ''}" data-session-id="${this.escapeHtml(sess.id)}">
            <span class="session-color-dot" style="background-color: ${sessPalette.swatch};" aria-hidden="true"></span>
            <span class="session-list-item-name">${this.escapeHtml(sess.name)}</span>
            ${isActive ? iconSvg('check', { size: 13, className: 'lucide-icon icon-cyan' }) : ''}
          </button>
        `;
      }).join('');

      listEl.querySelectorAll('.session-list-item').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const targetId = btn.getAttribute('data-session-id');
          document.getElementById('session-selector-container')?.classList.remove('open');
          document.getElementById('btn-session-selector')?.setAttribute('aria-expanded', 'false');
          if (targetId && targetId !== sessionsStore.getActiveSessionId()) {
            try {
              await this.flushPendingSessionMediaSave();
              await sessionsStore.switchSession(targetId);
            } catch (err) {
              console.warn('[Sessions] Error cambiando de sesión:', err);
              this.showToast('No se pudo cambiar de sesión.', 'warn');
            }
          }
        });
      });
    }

    if (palettePickerEl) {
      palettePickerEl.innerHTML = SESSION_COLOR_PALETTES.map((pal) => {
        const isSelected = pal.id === activePaletteId;
        return `
          <button type="button" class="session-palette-option ${isSelected ? 'active' : ''}"
            data-palette-id="${pal.id}"
            style="--palette-swatch: ${pal.swatch};"
            title="Aplicar tema ${pal.label} a esta sesión">
            <span class="session-palette-swatch" style="background: ${pal.swatch};"></span>
            <span class="session-palette-name">${pal.label}</span>
          </button>
        `;
      }).join('');

      palettePickerEl.querySelectorAll('.session-palette-option').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const paletteId = btn.getAttribute('data-palette-id');
          if (!paletteId || paletteId === sessionsStore.getActiveColorPalette()) return;
          try {
            await sessionsStore.setColorPalette(paletteId);
            const pal = getSessionPalette(paletteId);
            this.showToast(`Tema "${pal.label}" guardado para "${sessionsStore.getActiveSessionName()}".`, 'success');
          } catch (err) {
            console.warn('[Sessions] Error guardando paleta:', err);
            this.showToast('No se pudo cambiar el tema de color.', 'warn');
          }
        });
      });
    }
  }

  resolveSessionItem(ref) {
    if (!ref) return null;
    if (ref.type === 'song' || ref.type === 'show') {
      const deck = store.decks.find((d) => d.id === ref.refId);
      if (!deck) return { title: 'Show eliminado', subtitle: ref.refId, badge: ref.type === 'song' ? 'Canción' : 'Show', icon: 'music', missing: true };
      return {
        title: deck.title,
        subtitle: deck.category || (deck.type === 'presentation' ? 'Presentación' : 'Show'),
        badge: deck.type === 'song' ? 'Canción' : 'Show',
        icon: deck.type === 'presentation' ? 'presentation' : 'music',
        deck
      };
    }
    if (ref.type === 'template') {
      const tpl = (store.templates || []).find((t) => t.id === ref.refId) ||
        (store.scriptureTemplates || []).find((t) => t.id === ref.refId);
      if (!tpl) return { title: 'Plantilla eliminada', subtitle: ref.refId, badge: 'Template', icon: 'palette', missing: true };
      const isScripture = (store.scriptureTemplates || []).some((t) => t.id === ref.refId);
      return {
        title: tpl.name,
        subtitle: tpl.category || (isScripture ? 'Escrituras' : 'Plantilla'),
        badge: 'Template',
        icon: 'palette',
        template: tpl,
        isScripture
      };
    }
    if (ref.type === 'media') {
      const media = (store.state.mediaLibrary || []).find((m) => m.id === ref.refId);
      if (!media) return { title: 'Medio eliminado', subtitle: ref.refId, badge: 'Medio', icon: 'film', missing: true };
      return {
        title: media.name,
        subtitle: media.folder || 'Biblioteca Global',
        badge: media.isImage ? 'Imagen' : 'Video',
        icon: media.isImage ? 'image' : 'film',
        media
      };
    }
    if (ref.type === 'local_file') {
      const localFiles = sessionsStore.getLocalFiles();
      const file = localFiles.find((f) => (f.relativePath || f.name) === ref.refId || f.filePath === ref.refId);
      if (!file) return { title: ref.refId, subtitle: 'local_media (no encontrado)', badge: 'Local', icon: 'file', missing: true };
      const isImg = Boolean(file.type && file.type.startsWith('image/'));
      return {
        title: file.name,
        subtitle: 'local_media/',
        badge: 'Local',
        icon: isImg ? 'image' : 'film',
        isLocal: true,
        localFile: file
      };
    }
    if (ref.type === 'combination') {
      const comb = combinationsStore.getById(ref.refId);
      if (!comb) return { title: 'Combinación eliminada', subtitle: ref.refId, badge: 'Combinación', icon: 'layers', missing: true };
      return {
        title: comb.name,
        subtitle: comb.description || 'Combinación global',
        badge: 'Combinación',
        icon: 'layers',
        combination: comb
      };
    }
    return null;
  }

  async addGlobalItemToActiveSession(target, explicitFolderId = undefined) {
    if (!target) return;
    let refType = null;
    let refId = null;
    if (target.type === 'deck' || target.type === 'project-item') {
      const deck = store.decks.find((d) => d.id === target.id);
      refType = deck?.type === 'song' ? 'song' : 'show';
      refId = target.id;
    } else if (target.type === 'media') {
      refType = 'media';
      refId = target.id;
    } else if (target.type === 'template') {
      refType = 'template';
      refId = target.id;
    } else if (['song', 'show', 'local_file'].includes(target.type)) {
      refType = target.type;
      refId = target.refId || target.id;
    }
    if (!refType || !refId) return;

    let folderId = explicitFolderId;
    if (folderId === undefined) {
      if (this.selectedSessionFolder && this.selectedSessionFolder !== '__local_media__') {
        folderId = this.selectedSessionFolder;
      } else {
        folderId = sessionsStore.getVirtualFolders()[0]?.id || null;
      }
    }

    await sessionsStore.addItemRef({ folderId, type: refType, refId });
    const folderName = folderId
      ? (sessionsStore.getVirtualFolders().find((f) => f.id === folderId)?.name || 'Sesión')
      : 'Raíz';
    this.showToast(`"${target.name || 'Elemento'}" agregado a "${sessionsStore.getActiveSessionName()}" (${folderName}).`, 'success');
  }

  async handleSessionRefDrop(payload, targetFolderId) {
    if (!payload || !payload.type || !payload.refId) return;
    await this.addGlobalItemToActiveSession(
      { type: payload.type, id: payload.refId, refId: payload.refId, name: payload.name },
      targetFolderId
    );
  }

  renderSessionDock() {
    const treeEl = document.getElementById('session-folders-tree');
    const gridEl = document.getElementById('session-items-grid');
    const folderLblEl = document.getElementById('lbl-session-selected-folder');
    const addLocalBtn = document.getElementById('btn-session-add-local-files');
    if (!treeEl || !gridEl) return;

    const vfolders = sessionsStore.getVirtualFolders();
    const items = sessionsStore.getItems();
    const localFiles = sessionsStore.getLocalFiles();
    const globalCombinations = combinationsStore.getAll();

    // Validar carpeta seleccionada
    if (
      this.selectedSessionFolder &&
      this.selectedSessionFolder !== '__local_media__' &&
      this.selectedSessionFolder !== SYSTEM_COMBINATIONS_FOLDER_ID &&
      !vfolders.some((f) => f.id === this.selectedSessionFolder)
    ) {
      this.selectedSessionFolder = vfolders[0]?.id || SYSTEM_COMBINATIONS_FOLDER_ID;
    }

    // Construir árbol jerárquico (parentId)
    const byParent = new Map();
    vfolders.forEach((f) => {
      const key = f.parentId && vfolders.some((p) => p.id === f.parentId) ? f.parentId : '__root__';
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(f);
    });
    byParent.forEach((list) => list.sort((a, b) => (a.order || 0) - (b.order || 0)));

    const flatTree = [];
    const visited = new Set();
    const walk = (parentKey, depth) => {
      const children = byParent.get(parentKey) || [];
      children.forEach((folder) => {
        if (visited.has(folder.id)) return;
        visited.add(folder.id);
        flatTree.push({ folder, depth });
        walk(folder.id, depth + 1);
      });
    };
    walk('__root__', 0);

    const rootItemsCount = items.filter((it) => !it.folderId).length;
    const isSystemCombSelected = this.selectedSessionFolder === SYSTEM_COMBINATIONS_FOLDER_ID;
    const isRootSelected = this.selectedSessionFolder === null;
    const isLocalSelected = this.selectedSessionFolder === '__local_media__';

    treeEl.innerHTML = `
      <div class="folder-item system-folder-item ${isSystemCombSelected ? 'active' : ''}" data-session-folder-id="${SYSTEM_COMBINATIONS_FOLDER_ID}" data-is-system-folder="true" title="Carpeta virtual fija de sistema (común a todas las sesiones; no se puede eliminar, renombrar ni mover)">
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px;">
          ${iconSvg(SYSTEM_COMBINATIONS_FOLDER.icon, { size: 13, className: 'lucide-icon icon-cyan' })} ${this.escapeHtml(SYSTEM_COMBINATIONS_FOLDER.name)}
        </span>
        <div style="display: flex; align-items: center; gap: 5px;">
          <span class="system-global-badge" title="Carpeta global de sistema">GLOBAL</span>
          <span class="count">${globalCombinations.length}</span>
        </div>
      </div>
      <div class="session-dropdown-divider" style="margin: 4px;"></div>
      <div class="folder-item ${isRootSelected ? 'active' : ''}" data-session-folder-id="__root__" title="Elementos en la raíz de la sesión">
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px;">
          ${iconSvg('layers', { size: 13, className: 'lucide-icon icon-cyan' })} Raíz de Sesión
        </span>
        <span class="count">${rootItemsCount}</span>
      </div>
      ${flatTree.map(({ folder, depth }) => {
        const count = items.filter((it) => it.folderId === folder.id).length;
        const isActive = this.selectedSessionFolder === folder.id;
        const indentPx = depth * 14;
        return `
          <div class="folder-item ${isActive ? 'active' : ''}" data-session-folder-id="${this.escapeHtml(folder.id)}" style="padding-left: ${10 + indentPx}px;" title="Carpeta virtual: ${this.escapeHtml(folder.name)}">
            <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px;">
              ${iconSvg('folder', { size: 13, className: 'lucide-icon icon-cyan' })} ${this.escapeHtml(folder.name)}
            </span>
            <div class="session-vfolder-actions">
              <span class="count">${count}</span>
              <button type="button" class="session-vfolder-action-btn btn-vfolder-add-child" data-vfolder-id="${this.escapeHtml(folder.id)}" title="Crear subcarpeta">${iconSvg('plus', { size: 11 })}</button>
              <button type="button" class="session-vfolder-action-btn btn-vfolder-rename" data-vfolder-id="${this.escapeHtml(folder.id)}" data-vfolder-name="${this.escapeHtml(folder.name)}" title="Renombrar carpeta">${iconSvg('pencil', { size: 11 })}</button>
              <button type="button" class="session-vfolder-action-btn danger btn-vfolder-delete" data-vfolder-id="${this.escapeHtml(folder.id)}" data-vfolder-name="${this.escapeHtml(folder.name)}" title="Eliminar carpeta virtual">${iconSvg('trash-2', { size: 11 })}</button>
            </div>
          </div>
        `;
      }).join('')}
      <div class="session-dropdown-divider" style="margin: 6px 4px;"></div>
      <div class="folder-item physical-folder ${isLocalSelected ? 'active' : ''}" data-session-folder-id="__local_media__" title="Carpeta física exclusiva de esta sesión: ${this.escapeHtml(sessionsStore.getLocalMediaPath())}">
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px;">
          ${iconSvg('hard-drive', { size: 13, className: 'lucide-icon icon-green' })} local_media
        </span>
        <div style="display: flex; align-items: center; gap: 5px;">
          <span class="phys-live-badge" title="Sincronizada en tiempo real con disco">LIVE</span>
          <span class="count">${localFiles.length}</span>
        </div>
      </div>
    `;

    // Click & Drag-and-Drop listeners on tree folders
    treeEl.querySelectorAll('.folder-item').forEach((el) => {
      const folderKey = el.getAttribute('data-session-folder-id');
      el.addEventListener('click', (e) => {
        if (e.target.closest('.session-vfolder-action-btn')) return;
        this.selectedSessionFolder = folderKey === '__root__' ? null : folderKey;
        this.renderSessionDock();
      });

      if (folderKey !== '__local_media__' && folderKey !== SYSTEM_COMBINATIONS_FOLDER_ID) {
        const dropFolderId = folderKey === '__root__' ? null : folderKey;
        el.addEventListener('dragover', (e) => {
          if (e.dataTransfer?.types?.includes('application/x-capyworship-session-ref')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            el.classList.add('session-vfolder-drop-over');
          }
        });
        el.addEventListener('dragleave', () => el.classList.remove('session-vfolder-drop-over'));
        el.addEventListener('drop', (e) => {
          el.classList.remove('session-vfolder-drop-over');
          const raw = e.dataTransfer?.getData('application/x-capyworship-session-ref');
          if (!raw) return;
          e.preventDefault();
          try {
            this.handleSessionRefDrop(JSON.parse(raw), dropFolderId);
          } catch (_) {}
        });
      }
    });

    treeEl.querySelectorAll('.btn-vfolder-add-child').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openSessionNameModal('create-vfolder', btn.getAttribute('data-vfolder-id'));
      });
    });

    treeEl.querySelectorAll('.btn-vfolder-rename').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openSessionNameModal('rename-vfolder', btn.getAttribute('data-vfolder-id'), btn.getAttribute('data-vfolder-name'));
      });
    });

    treeEl.querySelectorAll('.btn-vfolder-delete').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-vfolder-id');
        const name = btn.getAttribute('data-vfolder-name');
        if (confirm(`¿Eliminar la carpeta virtual "${name}" de esta sesión? (Los recursos globales no se eliminarán).`)) {
          if (this.selectedSessionFolder === id) this.selectedSessionFolder = null;
          await sessionsStore.deleteVirtualFolder(id);
        }
      });
    });

    // Render Right Grid: System Global Folder "Combinaciones" (RF-02)
    if (isSystemCombSelected) {
      gridEl.classList.add('combinations-grid-mode');
      if (folderLblEl) folderLblEl.textContent = `Carpeta global de sistema: ${SYSTEM_COMBINATIONS_FOLDER.name} (${globalCombinations.length})`;
      if (addLocalBtn) addLocalBtn.style.display = 'none';
      gridEl.ondragover = null;
      gridEl.ondragleave = null;
      gridEl.ondrop = null;

      if (globalCombinations.length === 0) {
        gridEl.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; color: var(--text-dim); padding: 28px 16px; font-size: 0.78rem;">
            La carpeta global <strong>Combinaciones</strong> aún no tiene elementos guardados.<br />
            Construye una combinación en la pestaña superior <strong>Combinación</strong> y pulsa <strong>"Guardar combinación"</strong>.
          </div>
        `;
      } else {
        gridEl.innerHTML = globalCombinations
          .map((comb) => this.renderCombinationCardHTML(comb, store.state))
          .join('');
        this.bindCombinationCardsEvents(gridEl, globalCombinations);
      }
      return;
    }

    gridEl.classList.remove('combinations-grid-mode');

    // Render Right Grid (either local_media or selected virtual folder)
    if (isLocalSelected) {
      if (folderLblEl) folderLblEl.textContent = `Carpeta física: local_media/ (${localFiles.length})`;
      if (addLocalBtn) addLocalBtn.style.display = 'inline-flex';
      if (localFiles.length === 0) {
        gridEl.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; color: var(--text-dim); padding: 28px 16px; font-size: 0.78rem;">
            No hay archivos en <code>local_media/</code> de esta sesión.<br />
            Usa <strong>Agregar a local_media</strong> o copia archivos directamente en la carpeta física de la sesión.
          </div>
        `;
      } else {
        gridEl.innerHTML = localFiles.map((file, idx) => {
          const isImg = Boolean(file.type && file.type.startsWith('image/'));
          return `
            <div class="session-ref-card" data-local-file-idx="${idx}" title="Clic para proyectar este archivo exclusivo de la sesión">
              <div class="session-ref-card-top">
                <span class="session-ref-type-badge type-local">${iconSvg(isImg ? 'image' : 'film', { size: 11 })} ${isImg ? 'Imagen' : 'Video'} Local</span>
              </div>
              <div class="session-ref-title" title="${this.escapeHtml(file.name)}">${this.escapeHtml(file.name)}</div>
              <div class="session-ref-subtitle">local_media/</div>
            </div>
          `;
        }).join('');

        gridEl.querySelectorAll('.session-ref-card').forEach((card) => {
          card.addEventListener('click', () => {
            const idx = Number(card.getAttribute('data-local-file-idx'));
            const file = localFiles[idx];
            if (file && file.url) {
              store.setActiveVideo(file.url, file.name, file.type || '');
            }
          });
        });
      }
      return;
    }

    if (addLocalBtn) addLocalBtn.style.display = 'none';
    const selectedFolderObj = vfolders.find((f) => f.id === this.selectedSessionFolder);
    if (folderLblEl) {
      folderLblEl.textContent = selectedFolderObj
        ? `Carpeta virtual: ${selectedFolderObj.name}`
        : 'Raíz de Sesión';
    }

    const folderItems = items
      .filter((it) => (it.folderId || null) === (this.selectedSessionFolder || null))
      .sort((a, b) => (a.order || 0) - (b.order || 0));

    // Allow dropping directly onto the grid to add to current virtual folder
    gridEl.ondragover = (e) => {
      if (e.dataTransfer?.types?.includes('application/x-capyworship-session-ref')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        gridEl.classList.add('session-grid-drop-over');
      }
    };
    gridEl.ondragleave = () => gridEl.classList.remove('session-grid-drop-over');
    gridEl.ondrop = (e) => {
      gridEl.classList.remove('session-grid-drop-over');
      const raw = e.dataTransfer?.getData('application/x-capyworship-session-ref');
      if (!raw) return;
      e.preventDefault();
      try {
        this.handleSessionRefDrop(JSON.parse(raw), this.selectedSessionFolder || null);
      } catch (_) {}
    };

    if (folderItems.length === 0) {
      gridEl.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; color: var(--text-dim); padding: 28px 16px; font-size: 0.78rem;">
          Esta carpeta virtual está vacía.<br />
          Arrastra canciones, shows, plantillas o medios globales aquí, o usa clic derecho → <strong>"Agregar a la sesión actual"</strong>.
        </div>
      `;
      return;
    }

    gridEl.innerHTML = folderItems.map((ref) => {
      const resolved = this.resolveSessionItem(ref);
      if (!resolved) return '';
      return `
        <div class="session-ref-card" data-session-ref-id="${this.escapeHtml(ref.id)}" title="Clic para activar / proyectar">
          <div class="session-ref-card-top">
            <span class="session-ref-type-badge ${resolved.isLocal ? 'type-local' : ''}">${iconSvg(resolved.icon, { size: 11 })} ${this.escapeHtml(resolved.badge)}</span>
            <button type="button" class="btn-remove-session-ref" data-remove-ref-id="${this.escapeHtml(ref.id)}" title="Quitar acceso directo de esta sesión (no borra el original)">${iconSvg('x', { size: 12 })}</button>
          </div>
          <div class="session-ref-title" title="${this.escapeHtml(resolved.title)}">${this.escapeHtml(resolved.title)}</div>
          <div class="session-ref-subtitle">${this.escapeHtml(resolved.subtitle)}</div>
        </div>
      `;
    }).join('');

    gridEl.querySelectorAll('.session-ref-card').forEach((card) => {
      const refId = card.getAttribute('data-session-ref-id');
      const refObj = folderItems.find((it) => it.id === refId);
      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-remove-session-ref')) return;
        const resolved = this.resolveSessionItem(refObj);
        if (!resolved || resolved.missing) return;
        if (resolved.deck) {
          store.setActiveDeck(resolved.deck.id);
        } else if (resolved.template) {
          if (resolved.isScripture) store.setActiveScriptureTemplate(resolved.template.id);
          else store.setActiveTemplate(resolved.template.id);
        } else if (resolved.media) {
          store.setActiveVideo(resolved.media.url, resolved.media.name, resolved.media.type || '');
        } else if (resolved.localFile) {
          store.setActiveVideo(resolved.localFile.url, resolved.localFile.name, resolved.localFile.type || '');
        } else if (resolved.combination) {
          this.handleProjectCombination(resolved.combination.id);
        }
      });
    });

    gridEl.querySelectorAll('.btn-remove-session-ref').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-remove-ref-id');
        if (id) {
          await sessionsStore.removeItemRef(id);
        }
      });
    });
  }

  // =========================================================================
  // CONTROL REMOTO EN RED LOCAL (QR + PIN + WEBSOCKET COMMANDS)
  // =========================================================================
  initRemoteControl() {
    this._lastRemoteCatalogSig = '';

    document.getElementById('btn-quick-remote')?.addEventListener('click', () => {
      document.getElementById('btn-quick-settings')?.click();
      setTimeout(() => {
        document.getElementById('settings-remote-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    });

    document.getElementById('btn-remote-regenerate-pin')?.addEventListener('click', async () => {
      if (!window.electronAPI?.remoteControl?.regeneratePin) return;
      try {
        const res = await window.electronAPI.remoteControl.regeneratePin();
        if (res) {
          this.updateRemoteStatusBadges(res.pin, res.clientCount);
          this.showToast(`Nuevo PIN remoto generado: ${res.pin}. Clientes desconectados.`, 'success');
        }
      } catch (err) {
        this.showToast('No se pudo regenerar el PIN.', 'warn');
      }
    });

    document.getElementById('btn-remote-save-pin')?.addEventListener('click', async () => {
      const input = document.getElementById('input-remote-custom-pin');
      const cleaned = (input?.value || '').replace(/\D/g, '');
      if (cleaned.length !== 4) {
        this.showToast('El PIN debe tener exactamente 4 dígitos numéricos.', 'warn');
        return;
      }
      if (!window.electronAPI?.remoteControl?.setPin) return;
      try {
        const res = await window.electronAPI.remoteControl.setPin(cleaned);
        if (res) {
          if (input) input.value = '';
          this.updateRemoteStatusBadges(res.pin, res.clientCount);
          this.showToast(`PIN remoto actualizado a ${res.pin}.`, 'success');
        }
      } catch (err) {
        this.showToast(err?.message || 'No se pudo fijar el PIN.', 'warn');
      }
    });

    document.getElementById('btn-remote-disconnect-all')?.addEventListener('click', async () => {
      if (!window.electronAPI?.remoteControl?.disconnectAll) return;
      try {
        const res = await window.electronAPI.remoteControl.disconnectAll();
        this.updateRemoteStatusBadges(null, res?.clientCount || 0);
        this.showToast('Todos los clientes remotos fueron desconectados.', 'info');
      } catch (_) {}
    });

    document.getElementById('btn-copy-remote-url')?.addEventListener('click', async () => {
      const urlVal = document.getElementById('input-remote-url')?.value || '';
      if (!urlVal) return;
      try {
        await navigator.clipboard.writeText(urlVal);
        this.showToast('Enlace de Control Remoto copiado.', 'success');
      } catch (_) {}
    });

    if (window.electronAPI?.remoteControl?.onCommand) {
      window.electronAPI.remoteControl.onCommand((cmd) => {
        this.handleRemoteCommand(cmd);
      });
    }

    if (window.electronAPI?.remoteControl?.onStatusChanged) {
      window.electronAPI.remoteControl.onStatusChanged((status) => {
        if (status) {
          this.updateRemoteStatusBadges(status.pin, status.clientCount);
        }
      });
    }

    if (window.electronAPI?.remoteControl?.getInfo) {
      window.electronAPI.remoteControl.getInfo().then((info) => {
        if (info) {
          this.updateRemoteStatusBadges(info.pin, info.clientCount);
        }
      }).catch(() => {});
    }

    this.syncRemoteControlCatalog();
  }

  handleRemoteCommand(cmd) {
    if (!cmd || typeof cmd !== 'object') return;
    const action = cmd.action;
    if (action === 'nextSlide') {
      store.nextSlide();
    } else if (action === 'prevSlide') {
      store.prevSlide();
    } else if (action === 'clearText') {
      store.clearText();
    } else if (action === 'blackout') {
      store.clearAll();
    } else if (action === 'selectDeck' && cmd.deckId) {
      const targetDeck = store.decks.find((d) => d.id === cmd.deckId);
      if (targetDeck) {
        store.setActiveDeck(targetDeck.id);
        if (Array.isArray(targetDeck.groups) && targetDeck.groups[0]?.slides?.length > 0) {
          store.setLiveSlide(0, 0);
        }
      }
    }
  }

  syncRemoteControlCatalog() {
    if (!window.electronAPI?.remoteControl?.syncCatalog) return;
    const projectDecks = Array.isArray(store.projectDecks) ? store.projectDecks : [];
    const items = projectDecks.map((d) => {
      const slideCount = Array.isArray(d.groups)
        ? d.groups.reduce((acc, g) => acc + (Array.isArray(g.slides) ? g.slides.length : 0), 0)
        : 0;
      return {
        id: d.id,
        title: d.title || 'Sin título',
        category: d.category || d.type || 'Show',
        type: d.type || 'show',
        slideCount
      };
    });
    const sessionName = sessionsStore.getActiveSessionName();
    const activeDeckId = store.activeDeckId || null;
    const sig = `${sessionName}|${activeDeckId}|${items.map((i) => `${i.id}:${i.title}:${i.slideCount}`).join(',')}`;
    if (sig === this._lastRemoteCatalogSig) return;
    this._lastRemoteCatalogSig = sig;
    window.electronAPI.remoteControl.syncCatalog({
      sessionName,
      activeDeckId,
      items
    });
  }

  updateRemoteStatusBadges(pin, clientCount) {
    const pinEl = document.getElementById('remote-pin-display');
    const badgeEl = document.getElementById('badge-remote-clients');
    const topBtn = document.getElementById('btn-quick-remote');
    if (pinEl && pin) pinEl.textContent = pin;
    if (typeof clientCount === 'number') {
      if (badgeEl) {
        badgeEl.textContent = `${clientCount} ${clientCount === 1 ? 'conectado' : 'conectados'}`;
      }
      if (topBtn) {
        topBtn.classList.toggle('has-clients', clientCount > 0);
        topBtn.title = clientCount > 0
          ? `Control Remoto (${clientCount} ${clientCount === 1 ? 'dispositivo conectado' : 'dispositivos conectados'})`
          : 'Control Remoto en Red Local (QR y PIN para celular / tablet)';
      }
      this.syncTopbarToolsIndicator();
    }
  }

  renderRemoteControlSettings(serverInfo) {
    const section = document.getElementById('settings-remote-section');
    const qrBox = document.getElementById('remote-qr-container');
    const urlInput = document.getElementById('input-remote-url');
    const copyBtn = document.getElementById('btn-copy-remote-url');
    const fallbackHint = document.getElementById('remote-fallback-ip-hint');
    if (!section) return;

    if (!this.features.httpServer) {
      section.style.display = 'none';
      return;
    }

    section.style.display = 'flex';
    const remote = serverInfo?.remote;
    if (!serverInfo || !serverInfo.running || !remote) {
      this.updateRemoteStatusBadges('----', 0);
      if (urlInput) urlInput.value = '';
      if (copyBtn) copyBtn.disabled = true;
      if (fallbackHint) {
        fallbackHint.textContent = 'Servidor LAN no disponible en esta vista. Abrí CapyWorship desde Electron en Modo Pro.';
      }
      if (qrBox) {
        qrBox.innerHTML = '<span style="font-size: 0.7rem; color: #334155; text-align: center; padding: 8px;">Servidor remoto inactivo</span>';
      }
      return;
    }

    this.updateRemoteStatusBadges(remote.pin, remote.clientCount);

    // Priorizar IP directa para el QR (funciona en 100% de celulares/routers incluso si bloquean multicast mDNS o usan DNS Privado)
    const primaryUrl = remote.remoteLanUrl || remote.remoteMdnsUrl || remote.remoteLocalUrl || '';
    if (urlInput) urlInput.value = primaryUrl;
    if (copyBtn) copyBtn.disabled = !primaryUrl;
    if (fallbackHint) {
      fallbackHint.textContent = remote.remoteLanUrl && remote.remoteMdnsUrl
        ? `Alternativa DNS Local (mDNS): ${remote.remoteMdnsUrl}`
        : '';
    }
    if (qrBox && primaryUrl) {
      try {
        qrBox.innerHTML = renderQrSvg(primaryUrl, { sizePx: 140, margin: 2 });
      } catch (_) {
        qrBox.textContent = primaryUrl;
      }
    }
  }

  // =========================================================================
  // AVISOS / ALERTAS RÁPIDAS SOBRE LA PROYECCIÓN (CAPA INDEPENDIENTE)
  // =========================================================================
  initQuickAlertsUI() {
    const monitorScreen = document.getElementById('operator-monitor-screen');
    this._operatorAlertOverlay = monitorScreen
      ? mountAlertOverlay(monitorScreen, { scale: 0.34, isVideowall: false })
      : null;

    this._selectedAlertDuration = Number(store.state.alertConfig?.defaultDuration ?? 20);
    this._selectedAlertLabel = '';

    const modal = document.getElementById('modal-quick-alert');
    const textInput = document.getElementById('input-quick-alert-text');
    const posSelect = document.getElementById('select-alert-position');
    const fontRange = document.getElementById('input-alert-font-size');
    const fontVal = document.getElementById('val-alert-font-size');
    const opacityRange = document.getElementById('input-alert-opacity');
    const opacityVal = document.getElementById('val-alert-opacity');
    const checkVideowall = document.getElementById('check-alert-videowall');

    const syncStyleInputs = () => {
      const cfg = store.state.alertConfig || {};
      if (posSelect) posSelect.value = cfg.position || 'bottom-right';
      if (fontRange) fontRange.value = String(cfg.fontSize || 28);
      if (fontVal) fontVal.textContent = `${cfg.fontSize || 28}px`;
      const pct = Math.round((cfg.opacity ?? 0.92) * 100);
      if (opacityRange) opacityRange.value = String(pct);
      if (opacityVal) opacityVal.textContent = `${pct}%`;
      if (checkVideowall) checkVideowall.checked = cfg.showOnVideowall !== false;
      this._selectedAlertDuration = Number(cfg.defaultDuration ?? 20);
      document.querySelectorAll('.alert-dur-btn').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.getAttribute('data-dur')) === this._selectedAlertDuration);
      });
    };

    const closeModal = () => modal?.classList.remove('open');

    document.getElementById('btn-quick-alert')?.addEventListener('click', () => {
      syncStyleInputs();
      this.updateQuickAlertsUI(store.state);
      modal?.classList.add('open');
      this.ensureModalInteractive(modal, textInput);
    });

    document.getElementById('btn-close-quick-alert')?.addEventListener('click', closeModal);
    document.getElementById('btn-cancel-quick-alert')?.addEventListener('click', closeModal);

    document.querySelectorAll('.alert-dur-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dur = Number(btn.getAttribute('data-dur')) || 0;
        this._selectedAlertDuration = dur;
        document.querySelectorAll('.alert-dur-btn').forEach((b) => b.classList.toggle('active', b === btn));
        store.updateAlertConfig({ defaultDuration: dur });
      });
    });

    posSelect?.addEventListener('change', () => {
      store.updateAlertConfig({ position: posSelect.value });
    });
    fontRange?.addEventListener('input', () => {
      const v = parseInt(fontRange.value, 10) || 28;
      if (fontVal) fontVal.textContent = `${v}px`;
      store.updateAlertConfig({ fontSize: v });
    });
    opacityRange?.addEventListener('input', () => {
      const pct = parseInt(opacityRange.value, 10) || 92;
      if (opacityVal) opacityVal.textContent = `${pct}%`;
      store.updateAlertConfig({ opacity: pct / 100 });
    });
    checkVideowall?.addEventListener('change', () => {
      store.updateAlertConfig({ showOnVideowall: checkVideowall.checked });
    });

    const sendAlert = () => {
      const text = (textInput?.value || '').trim();
      if (!text) {
        this.showToast('Escribe el texto del aviso para mostrar en pantalla.', 'warn');
        this.ensureModalInteractive(modal, textInput);
        return;
      }
      store.triggerAlert(text, {
        label: this._selectedAlertLabel || '',
        durationSec: this._selectedAlertDuration
      });
      this._selectedAlertLabel = '';
      if (textInput) textInput.value = '';
      this.showToast(
        this._selectedAlertDuration > 0
          ? `Aviso proyectado (${this._selectedAlertDuration}s).`
          : 'Aviso proyectado en modo Manual.',
        'success'
      );
    };

    document.getElementById('btn-send-quick-alert')?.addEventListener('click', sendAlert);
    textInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendAlert();
    });

    const handleClearAlert = () => {
      if (store.clearAlert()) {
        this.showToast('Aviso retirado de pantalla.', 'info');
      }
    };
    document.getElementById('btn-clear-alert-inline')?.addEventListener('click', handleClearAlert);
    document.getElementById('btn-clear-alert-modal')?.addEventListener('click', handleClearAlert);

    // Actualizar cuenta regresiva del aviso activo en cabina cada 500ms
    setInterval(() => {
      if (store.state.activeAlert) {
        this.updateQuickAlertsUI(store.state);
      }
    }, 500);

    this.updateQuickAlertsUI(store.state);
  }

  updateQuickAlertsUI(state = store.state) {
    const alertObj = state?.activeAlert || null;
    if (this._operatorAlertOverlay) {
      this._operatorAlertOverlay.update(alertObj);
    }

    const topBtn = document.getElementById('btn-quick-alert');
    const liveStrip = document.getElementById('quick-alert-live-strip');
    const activeTextEl = document.getElementById('lbl-quick-alert-active-text');
    const countdownEl = document.getElementById('lbl-quick-alert-countdown');
    const clearModalBtn = document.getElementById('btn-clear-alert-modal');

    if (topBtn) {
      topBtn.classList.toggle('has-active-alert', Boolean(alertObj));
    }
    this.syncTopbarToolsIndicator();
    if (clearModalBtn) {
      clearModalBtn.disabled = !alertObj;
    }
    if (liveStrip) {
      liveStrip.style.display = alertObj ? 'flex' : 'none';
    }
    if (alertObj) {
      if (activeTextEl) activeTextEl.textContent = alertObj.text;
      if (countdownEl) {
        if (alertObj.expiresAt) {
          const rem = Math.max(0, Math.ceil((alertObj.expiresAt - Date.now()) / 1000));
          countdownEl.textContent = `${rem}s restantes`;
        } else {
          countdownEl.textContent = 'Manual';
        }
      }
    }
  }

  // =========================================================================
  // BÚSQUEDA RÁPIDA GLOBAL (CTRL + K / CMD + K)
  // =========================================================================
  initCommandPalette() {
    this._cmdPalettePrevFocus = null;
    this._cmdPaletteFlatItems = [];
    this._cmdPaletteSelectedIdx = 0;

    const modal = document.getElementById('modal-command-palette');
    const input = document.getElementById('input-command-palette');
    if (!modal || !input) return;

    const debouncedSearch = debounce((val) => {
      this.renderCommandPaletteResults(val);
    }, 70);

    input.addEventListener('input', () => {
      debouncedSearch(input.value);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeCommandPalette();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this._cmdPaletteFlatItems.length > 0) {
          this._cmdPaletteSelectedIdx = (this._cmdPaletteSelectedIdx + 1) % this._cmdPaletteFlatItems.length;
          this.highlightCommandPaletteSelection();
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this._cmdPaletteFlatItems.length > 0) {
          this._cmdPaletteSelectedIdx = (this._cmdPaletteSelectedIdx - 1 + this._cmdPaletteFlatItems.length) % this._cmdPaletteFlatItems.length;
          this.highlightCommandPaletteSelection();
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const item = this._cmdPaletteFlatItems[this._cmdPaletteSelectedIdx];
        if (item) {
          this.executeCommandPaletteItem(item, { projectLive: e.shiftKey });
        }
      }
    });

    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        this.closeCommandPalette();
      }
    });
  }

  openCommandPalette() {
    const modal = document.getElementById('modal-command-palette');
    const input = document.getElementById('input-command-palette');
    if (!modal || !input) return;

    this._cmdPalettePrevFocus = document.activeElement;
    input.value = '';
    this._cmdPaletteSelectedIdx = 0;
    modal.classList.add('open');
    this.renderCommandPaletteResults('');
    this.ensureModalInteractive(modal, input);
  }

  closeCommandPalette() {
    const modal = document.getElementById('modal-command-palette');
    if (modal) modal.classList.remove('open');
    const prev = this._cmdPalettePrevFocus;
    this._cmdPalettePrevFocus = null;
    if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
      setTimeout(() => {
        try { prev.focus(); } catch (_) {}
      }, 10);
    }
  }

  renderCommandPaletteResults(rawQuery) {
    const container = document.getElementById('command-palette-results');
    if (!container) return;

    const groups = searchCommandPalette(rawQuery, {
      decks: store.decks || [],
      projectDeckIds: store.projectDeckIds || [],
      mediaLibrary: store.state.mediaLibrary || [],
      sessionLocalFiles: sessionsStore.getLocalFiles() || [],
      templates: store.templates || [],
      scriptureTemplates: store.scriptureTemplates || [],
      bibleBooks: BIBLE_BOOKS,
      activeBibleVersion: this.selectedBibleVersion || 'RVR1960',
      getChapterVerses
    });

    const flat = [];
    if (groups.length === 0) {
      this._cmdPaletteFlatItems = [];
      this._cmdPaletteSelectedIdx = 0;
      container.innerHTML = `<div class="cmd-empty">Sin resultados para "${this.escapeHtml(rawQuery)}".</div>`;
      return;
    }

    const iconByCat = {
      bible: 'book-open',
      song: 'music',
      media: 'film',
      template: 'palette'
    };

    let html = '';
    for (const group of groups) {
      html += `<div class="cmd-group-title">${this.escapeHtml(group.label)}</div>`;
      for (const item of group.items) {
        const idx = flat.length;
        flat.push(item);
        const iconName = iconByCat[item.category] || 'search';
        html += `
          <button type="button" class="cmd-item ${idx === 0 ? 'selected' : ''}" data-cmd-idx="${idx}">
            <div class="cmd-item-main">
              ${iconSvg(iconName, { size: 15, className: 'lucide-icon icon-cyan' })}
              <div class="cmd-item-text">
                <span class="cmd-item-title">${this.escapeHtml(item.title)}</span>
                ${item.subtitle ? `<span class="cmd-item-sub">${this.escapeHtml(item.subtitle)}</span>` : ''}
              </div>
            </div>
            <div class="cmd-item-right">
              <span class="cmd-item-badge">${this.escapeHtml(item.badge || '')}</span>
            </div>
          </button>
        `;
      }
    }

    this._cmdPaletteFlatItems = flat;
    this._cmdPaletteSelectedIdx = 0;
    container.innerHTML = html;

    container.querySelectorAll('.cmd-item').forEach((btn) => {
      const idx = Number(btn.getAttribute('data-cmd-idx'));
      btn.addEventListener('mouseenter', () => {
        this._cmdPaletteSelectedIdx = idx;
        this.highlightCommandPaletteSelection(false);
      });
      btn.addEventListener('click', (e) => {
        const item = this._cmdPaletteFlatItems[idx];
        if (item) {
          this.executeCommandPaletteItem(item, { projectLive: e.shiftKey });
        }
      });
    });
  }

  highlightCommandPaletteSelection(scroll = true) {
    const container = document.getElementById('command-palette-results');
    if (!container) return;
    container.querySelectorAll('.cmd-item').forEach((el) => {
      const isSelected = Number(el.getAttribute('data-cmd-idx')) === this._cmdPaletteSelectedIdx;
      el.classList.toggle('selected', isSelected);
      if (isSelected && scroll) {
        el.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  executeCommandPaletteItem(item, { projectLive = false } = {}) {
    if (!item) return;
    this.closeCommandPalette();

    if (item.category === 'bible' && item.citation) {
      const { book, chapter, verseStart, verseEnd, refLabel } = item.citation;
      const version = this.selectedBibleVersion || 'RVR1960';
      this.selectedBibleBook = book.id;
      this.selectedBibleChapter = chapter;
      const verses = getChapterVerses(version, book.id, chapter) || [];
      const slice = verses.slice(verseStart - 1, verseEnd);
      const vText = slice.length > 0
        ? slice.map((v, idx) => (slice.length > 1 ? `${verseStart + idx}. ${v}` : v)).join('\n')
        : (item.verseText || '');
      this.activeVerseData = {
        bookId: book.id,
        bookName: book.name,
        chapter,
        verse: verseStart,
        vText,
        fullTitle: `${refLabel} (${version})`
      };
      document.querySelector('.res-tab[data-res="scripture"]')?.click();
      this.renderScripture3ColView?.();
      if (projectLive && vText) {
        this.projectActiveVerse();
        this.showToast(`Versículo proyectado: ${refLabel}`, 'success');
      } else {
        this.showToast(`Cita cargada en Escrituras: ${refLabel}`, 'info');
      }
      return;
    }

    if (item.category === 'song' && item.deckId) {
      store.setActiveDeck(item.deckId);
      if (projectLive) {
        store.setLiveSlide(0, 0);
        this.showToast(`Proyectando "${item.title}"`, 'success');
      } else {
        this.showToast(`"${item.title}" cargado en cabina`, 'info');
      }
      return;
    }

    if (item.category === 'media' && item.media) {
      if (projectLive) {
        store.setActiveVideo(item.media.url, item.media.name, item.media.type || '');
        this.showToast(`Proyectando fondo "${item.media.name}"`, 'success');
      } else {
        this.selectedMediaFolder = item.media.isLocal ? 'session-local' : (item.media.folder || 'General');
        document.querySelector('.res-tab[data-res="media"]')?.click();
        this.renderMediaDock(store.state);
        this.showToast(`Medio ubicado en "${item.media.folder}"`, 'info');
      }
      return;
    }

    if (item.category === 'template' && item.templateId) {
      this.templateScope = item.isScripture ? 'scripture' : 'songs';
      if (projectLive) {
        if (item.isScripture) store.setActiveScriptureTemplate(item.templateId);
        else store.setActiveTemplate(item.templateId);
        this.showToast(`Plantilla "${item.title}" aplicada en vivo`, 'success');
      } else {
        document.querySelector('.res-tab[data-res="templates"]')?.click();
        if (item.isScripture) store.setActiveScriptureTemplate(item.templateId);
        else store.setActiveTemplate(item.templateId);
        this.showToast(`Plantilla "${item.title}" seleccionada`, 'info');
      }
    }
  }

  initTopbarDropdowns() {
    const dropdowns = [
      {
        container: document.getElementById('monitors-dropdown-container'),
        btn: document.getElementById('btn-monitors-dropdown'),
        panel: document.getElementById('monitors-dropdown-panel')
      },
      {
        container: document.getElementById('topbar-tools-container'),
        btn: document.getElementById('btn-topbar-tools-menu'),
        panel: document.getElementById('topbar-tools-dropdown')
      }
    ].filter((d) => d.container && d.btn && d.panel);

    if (dropdowns.length === 0) return;

    const closeAll = (exceptContainer = null) => {
      dropdowns.forEach(({ container, btn }) => {
        if (container !== exceptContainer) {
          container.classList.remove('open');
          btn.setAttribute('aria-expanded', 'false');
        }
      });
    };

    dropdowns.forEach(({ container, btn, panel }) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !container.classList.contains('open');
        closeAll(willOpen ? container : null);
        // Cerrar también el selector de sesiones si estuviera abierto
        document.getElementById('session-selector-container')?.classList.remove('open');
        container.classList.toggle('open', willOpen);
        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });

      panel.addEventListener('click', (e) => {
        // Si el usuario clickea una acción del menú (.topbar-menu-item), cerrar el menú tras ejecutarla
        if (e.target.closest('.topbar-menu-item')) {
          closeAll();
          return;
        }
        // Evitar que clicks en <select>/<label> dentro del panel cierren el dropdown
        e.stopPropagation();
      });
    });

    document.addEventListener('click', (e) => {
      const clickedInside = dropdowns.some(({ container }) => container.contains(e.target));
      if (!clickedInside) closeAll();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAll();
    });

    this.syncTopbarToolsIndicator();
  }

  syncTopbarToolsIndicator() {
    const toolsBtn = document.getElementById('btn-topbar-tools-menu');
    if (!toolsBtn) return;
    const hasAlert = document.getElementById('btn-quick-alert')?.classList.contains('has-active-alert') || false;
    const hasRemoteClients = document.getElementById('btn-quick-remote')?.classList.contains('has-clients') || false;
    const hasAlpha = document.getElementById('btn-toggle-alpha-bg')?.classList.contains('active') || false;
    toolsBtn.classList.toggle('has-indicator', hasAlert || hasRemoteClients || hasAlpha);
  }

  initUpdateCheckerUI() {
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

    this._availableUpdate = null;
    this._autoUpdateState = { supported: false, status: 'unsupported', percent: 0 };

    const applyAutoUpdateState = (autoState) => {
      if (!autoState || typeof autoState !== 'object') return;
      this._autoUpdateState = autoState;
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
        this._availableUpdate = null;
        if (badgeBtn) badgeBtn.style.display = 'none';
        if (banner) banner.style.display = 'none';
        return;
      }
      this._availableUpdate = info;
      const versionLabel = `v${info.version}`;
      if (badgeLabel) badgeLabel.textContent = versionLabel;
      if (badgeBtn) {
        badgeBtn.style.display = '';
        badgeBtn.title = `Nueva versión ${versionLabel} disponible`;
      }
      if (heading) heading.textContent = `Nueva versión ${versionLabel} disponible`;
      if (sub && this._autoUpdateState.status !== 'downloading' && this._autoUpdateState.status !== 'downloaded') {
        sub.textContent = info.currentVersion
          ? `Versión actual: v${info.currentVersion}. Podés actualizar en 1 clic o ver las novedades cuando termines.`
          : 'Hay una nueva versión publicada en GitHub Releases.';
      }
      applyAutoUpdateState(this._autoUpdateState);
      if (banner && showBanner) {
        banner.style.display = 'flex';
      }
    };

    badgeBtn?.addEventListener('click', () => {
      if (!this._availableUpdate || !banner) return;
      banner.style.display = banner.style.display === 'none' ? 'flex' : 'none';
    });

    btnClose?.addEventListener('click', () => {
      if (banner) banner.style.display = 'none';
    });

    btnInstallNow?.addEventListener('click', async () => {
      if (this._autoUpdateState?.status === 'downloaded') {
        const res = await updatesApi.quitAndInstall();
        if (!res?.ok) {
          this.showToast(res?.reason || res?.error || 'No se pudo iniciar la instalación.', 'error');
        }
        return;
      }
      if (typeof updatesApi.downloadNow !== 'function') return;
      const res = await updatesApi.downloadNow();
      if (!res?.ok && res?.fallbackToBrowser) {
        const targetUrl = this._availableUpdate?.htmlUrl || this._availableUpdate?.downloadUrl;
        this.showToast(res.reason || 'Abriendo GitHub Releases para descargar el instalador.', 'info');
        if (targetUrl) updatesApi.openUrl(targetUrl).catch(() => {});
      }
    });

    btnDownload?.addEventListener('click', () => {
      const targetUrl = this._availableUpdate?.htmlUrl || this._availableUpdate?.downloadUrl;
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
          this.showToast(`Nueva versión v${res.update.version} disponible.`, 'success');
        } else {
          this.showToast('Ya tienes la última versión de CapyWorship.', 'info');
        }
      } catch (_) {
        this.showToast('No se pudo consultar GitHub Releases en este momento.', 'error');
      } finally {
        btnSettingsCheck.disabled = false;
      }
    });

    btnSkip?.addEventListener('click', async () => {
      const ver = this._availableUpdate?.version;
      if (!ver) return;
      try {
        await updatesApi.skipVersion(ver);
      } catch (_) {}
      renderUpdateNotice(null);
      this.showToast(`Aviso omitido para la versión v${ver}.`, 'info');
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

  initBackupRestoreUI() {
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
          this.showToast(errMsg, 'error');
          return;
        }
        const s = res.summary || {};
        const sizeKb = Math.max(1, Math.round((res.sizeBytes || 0) / 1024));
        const msg = `Respaldo guardado (${sizeKb} KB): ${s.decksCount || 0} canciones/shows, ${s.templatesCount || 0} plantillas, ${s.sessionsCount || 0} sesiones, ${s.combinationsCount || 0} combinaciones.`;
        showStatus(msg, false);
        this.showToast('Respaldo .capybackup exportado con éxito.', 'success');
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
          this.showToast(errMsg, 'error');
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
          this.showToast(errMsg, 'error');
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

        this.showToast('Respaldo restaurado. Reiniciando CapyWorship...', 'success');
        await backupApi.relaunchApp();
      } catch (err) {
        showStatus(err?.message || 'Error restaurando respaldo.', true);
      } finally {
        btnConfirmRestore.disabled = false;
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new ProPresenterApp();
});
