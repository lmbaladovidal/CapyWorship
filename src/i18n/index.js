/**
 * CapyWorship - Motor liviano de Internacionalización (i18n: ES / EN / PT)
 * Español ('es') es el idioma por defecto y fallback garantizado.
 */
import es from './es.json' with { type: 'json' };
import en from './en.json' with { type: 'json' };
import pt from './pt.json' with { type: 'json' };

export const LOCALE_STORAGE_KEY = 'capyworship_locale';
export const DEFAULT_LOCALE = 'es';
export const SUPPORTED_LOCALES = ['es', 'en', 'pt'];

export const LOCALE_LABELS = {
  es: 'Español',
  en: 'English',
  pt: 'Português'
};

const DICTIONARIES = { es, en, pt };

let currentLocale = DEFAULT_LOCALE;

export function normalizeLocale(raw) {
  if (typeof raw !== 'string') return DEFAULT_LOCALE;
  const code = raw.trim().toLowerCase().slice(0, 2);
  return SUPPORTED_LOCALES.includes(code) ? code : DEFAULT_LOCALE;
}

export function getLocale() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved) {
        currentLocale = normalizeLocale(saved);
      }
    }
  } catch (_) {}
  return currentLocale;
}

export function setLocale(locale) {
  const normalized = normalizeLocale(locale);
  currentLocale = normalized;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = normalized;
    }
  } catch (_) {}
  return normalized;
}

export function t(key, params = null, explicitLocale = null) {
  const locale = explicitLocale ? normalizeLocale(explicitLocale) : getLocale();
  const dict = DICTIONARIES[locale] || DICTIONARIES[DEFAULT_LOCALE];
  let value = dict[key] ?? DICTIONARIES[DEFAULT_LOCALE][key] ?? key;
  if (params && typeof params === 'object') {
    for (const [k, v] of Object.entries(params)) {
      value = value.replaceAll(`{${k}}`, String(v));
    }
  }
  return value;
}

export function applyI18nToDom(root = typeof document !== 'undefined' ? document : null, explicitLocale = null) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const locale = explicitLocale ? normalizeLocale(explicitLocale) : getLocale();

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = locale;
  }

  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    el.textContent = t(key, null, locale);
  });

  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (!key) return;
    el.setAttribute('placeholder', t(key, null, locale));
  });

  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (!key) return;
    el.setAttribute('title', t(key, null, locale));
  });
}

export function initI18nUI(app) {
  const activeLocale = getLocale();
  applyI18nToDom(document, activeLocale);

  const selectEl = document.getElementById('select-app-locale');
  if (!selectEl) return;
  selectEl.value = activeLocale;

  selectEl.addEventListener('change', () => {
    const next = setLocale(selectEl.value);
    applyI18nToDom(document, next);
    if (app && typeof app.showToast === 'function') {
      app.showToast(`Idioma: ${LOCALE_LABELS[next] || next}`, 'info');
    }
  });
}
