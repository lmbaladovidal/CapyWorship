/**
 * Feature flags centralizados de CapyWorship derivados del perfil activo (`lite` | `pro`).
 */

export const APP_MODES = Object.freeze({
  LITE: 'lite',
  PRO: 'pro'
});

export function normalizeAppMode(mode) {
  if (typeof mode === 'string') {
    const cleaned = mode.trim().toLowerCase();
    if (cleaned === APP_MODES.LITE || cleaned === APP_MODES.PRO) {
      return cleaned;
    }
  }
  return null;
}

export function getFeatures(mode) {
  const isPro = normalizeAppMode(mode) === APP_MODES.PRO;
  return {
    videowall: isPro,
    stageDisplay: isPro,
    calendar: isPro,
    dualMix: isPro,
    videoQueue: isPro,
    httpServer: isPro,
    alphaChannel: isPro,
    advancedTransitions: isPro,
    overlaysShortcut: isPro
  };
}
