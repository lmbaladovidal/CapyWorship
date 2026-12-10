/**
 * Persistencia del perfil de operación de CapyWorship (`lite` | `pro` | null).
 * Se guarda en `<userData>/app-config.json` mediante escritura atómica.
 */
const fs = require('fs');
const { writeFileAtomicSync } = require('./atomic-write');

const VALID_APP_MODES = new Set(['lite', 'pro']);

function normalizeAppMode(mode) {
  if (typeof mode === 'string') {
    const cleaned = mode.trim().toLowerCase();
    if (VALID_APP_MODES.has(cleaned)) return cleaned;
  }
  return null;
}

function loadAppMode(configPath) {
  if (!configPath || typeof configPath !== 'string') return null;
  try {
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return normalizeAppMode(parsed.appMode);
    }
  } catch (err) {
    console.warn('[AppConfig] No se pudo leer app-config.json:', err && err.message);
  }
  return null;
}

function saveAppMode(configPath, mode) {
  const normalized = normalizeAppMode(mode);
  if (!normalized) {
    throw new Error(`Modo de aplicación inválido: ${mode}. Debe ser 'lite' o 'pro'.`);
  }
  const payload = JSON.stringify({
    appMode: normalized,
    updatedAt: new Date().toISOString()
  }, null, 2);
  writeFileAtomicSync(configPath, payload);
  return normalized;
}

function isProMode(mode) {
  return normalizeAppMode(mode) === 'pro';
}

function sanitizeBroadcastStateForMode(state, mode) {
  if (!state || typeof state !== 'object' || isProMode(mode)) {
    return state;
  }
  // En Modo Lite, ignorar propiedades exclusivas de Pro (canal Alpha, Cola y Combinación Dual)
  // sin mutar el objeto recibido.
  const sanitized = { ...state };
  sanitized.forceTransparentBackground = false;
  sanitized.mediaQueue = [];
  if (sanitized.stageMedia && sanitized.stageMedia.active) {
    sanitized.stageMedia = {
      ...sanitized.stageMedia,
      active: false,
      main: null,
      secondary: null
    };
  }
  return sanitized;
}

module.exports = {
  normalizeAppMode,
  loadAppMode,
  saveAppMode,
  isProMode,
  sanitizeBroadcastStateForMode
};
