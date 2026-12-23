/**
 * CapyWorship - <AlertOverlay /> (Capa superior independiente z-index: 90)
 *
 * Renderiza avisos discretos (Kids, Estacionamiento, etc.) sobre Audiencia, Videowall
 * y la vista previa del operador con animación suave fade + slide y sin tocar el video.
 */

const STYLE_ELEMENT_ID = 'cw-alert-overlay-styles';

function ensureAlertStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
    .cw-alert-overlay {
      position: absolute;
      z-index: 90;
      pointer-events: none;
      max-width: 58%;
      padding: var(--alert-pad-y, 14px) var(--alert-pad-x, 22px);
      border-radius: var(--alert-radius, 12px);
      background: rgba(15, 23, 42, var(--alert-opacity, 0.92));
      border: 1px solid rgba(255, 255, 255, 0.22);
      border-left: var(--alert-accent-w, 5px) solid #f59e0b;
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.65);
      backdrop-filter: blur(12px);
      color: #ffffff;
      font-family: 'Inter', system-ui, sans-serif;
      opacity: 0;
      transform: translate3d(0, 18px, 0);
      transition: opacity 0.35s ease, transform 0.38s cubic-bezier(0.16, 1, 0.3, 1);
      will-change: opacity, transform;
    }

    .cw-alert-overlay.pos-bottom-right {
      bottom: var(--alert-edge, 32px);
      right: var(--alert-edge, 36px);
      transform: translate3d(24px, 0, 0);
    }

    .cw-alert-overlay.pos-bottom-left {
      bottom: var(--alert-edge, 32px);
      left: var(--alert-edge, 36px);
      transform: translate3d(-24px, 0, 0);
    }

    .cw-alert-overlay.pos-top-right {
      top: var(--alert-edge, 32px);
      right: var(--alert-edge, 36px);
      transform: translate3d(24px, 0, 0);
    }

    .cw-alert-overlay.pos-top-left {
      top: var(--alert-edge, 32px);
      left: var(--alert-edge, 36px);
      transform: translate3d(-24px, 0, 0);
    }

    .cw-alert-overlay.pos-bottom-banner {
      bottom: var(--alert-banner-edge, 20px);
      left: 50%;
      max-width: 88%;
      width: auto;
      min-width: 42%;
      text-align: center;
      border-left-width: 1px;
      border-top: var(--alert-accent-w, 4px) solid #f59e0b;
      transform: translate3d(-50%, 22px, 0);
    }

    .cw-alert-overlay.visible {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }

    .cw-alert-overlay.pos-bottom-banner.visible {
      transform: translate3d(-50%, 0, 0);
    }

    .cw-alert-label {
      font-size: var(--alert-label-size, 12px);
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #fbbf24;
      margin-bottom: var(--alert-label-gap, 4px);
      display: none;
    }

    .cw-alert-label.has-label {
      display: block;
    }

    .cw-alert-text {
      font-size: var(--alert-font-size, 28px);
      font-weight: 700;
      line-height: 1.25;
      color: #ffffff;
      text-shadow: 0 2px 8px rgba(0, 0, 0, 0.65);
      word-break: break-word;
    }
  `;
  document.head.appendChild(style);
}

export function mountAlertOverlay(container, { scale = 1, isVideowall = false } = {}) {
  if (!container || typeof document === 'undefined') {
    return { update: () => {} };
  }
  ensureAlertStyles();

  let el = container.querySelector('.cw-alert-overlay');
  if (!el) {
    el = document.createElement('div');
    el.className = 'cw-alert-overlay pos-bottom-right';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<div class="cw-alert-label"></div><div class="cw-alert-text"></div>';
    container.appendChild(el);
  }

  const labelEl = el.querySelector('.cw-alert-label');
  const textEl = el.querySelector('.cw-alert-text');
  let lastKey = '';

  const s = Math.max(0.25, Math.min(2, Number(scale) || 1));
  el.style.setProperty('--alert-pad-y', `${Math.round(14 * s)}px`);
  el.style.setProperty('--alert-pad-x', `${Math.round(22 * s)}px`);
  el.style.setProperty('--alert-radius', `${Math.max(4, Math.round(12 * s))}px`);
  el.style.setProperty('--alert-accent-w', `${Math.max(2, Math.round(5 * s))}px`);
  el.style.setProperty('--alert-edge', `${Math.max(6, Math.round(32 * s))}px`);
  el.style.setProperty('--alert-banner-edge', `${Math.max(4, Math.round(20 * s))}px`);
  el.style.setProperty('--alert-label-size', `${Math.max(7, Math.round(13 * s))}px`);
  el.style.setProperty('--alert-label-gap', `${Math.max(1, Math.round(4 * s))}px`);

  return {
    el,
    update(activeAlert) {
      const shouldShow = Boolean(
        activeAlert &&
        activeAlert.text &&
        (!isVideowall || activeAlert.showOnVideowall !== false)
      );

      const key = shouldShow
        ? `${activeAlert.id}|${activeAlert.text}|${activeAlert.label || ''}|${activeAlert.position}|${activeAlert.opacity}|${activeAlert.fontSize}`
        : 'hidden';

      if (key === lastKey) return;
      lastKey = key;

      if (!shouldShow) {
        el.classList.remove('visible');
        return;
      }

      const pos = activeAlert.position || 'bottom-right';
      el.className = `cw-alert-overlay pos-${pos}`;
      el.style.setProperty('--alert-opacity', String(activeAlert.opacity ?? 0.92));
      const baseFont = Number(activeAlert.fontSize) || 28;
      el.style.setProperty('--alert-font-size', `${Math.max(9, Math.round(baseFont * s))}px`);

      if (labelEl) {
        const lbl = activeAlert.label || '';
        labelEl.textContent = lbl;
        labelEl.classList.toggle('has-label', Boolean(lbl));
      }
      if (textEl) {
        textEl.textContent = activeAlert.text;
      }

      // Forzar reflow para disparar transición fade + slide suavemente
      void el.offsetWidth;
      el.classList.add('visible');
    }
  };
}
