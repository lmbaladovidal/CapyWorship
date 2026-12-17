/**
 * CapyWorship — Sistema de 12 Temas de Color ("Las 12 Tribus")
 */

export const DEFAULT_THEME = 'isacar';
export const THEME_STORAGE_KEY = 'cw-theme';

export const CW_THEMES = [
  { id: 'ruben', label: 'Rubén', swatch: '#E11D48', surface: '#1C1214' },
  { id: 'simeon', label: 'Simeón', swatch: '#EAB308', surface: '#1A1811' },
  { id: 'levi', label: 'Leví', swatch: '#DC2626', surface: '#1A1111' },
  { id: 'juda', label: 'Judá', swatch: '#10B981', surface: '#101A17' },
  { id: 'isacar', label: 'Isacar', swatch: '#3B82F6', surface: '#11161F' },
  { id: 'zabulon', label: 'Zabulón', swatch: '#E2E8F0', surface: '#16181D' },
  { id: 'dan', label: 'Dan', swatch: '#F97316', surface: '#1C1510' },
  { id: 'neftali', label: 'Neftalí', swatch: '#B45309', surface: '#191512' },
  { id: 'gad', label: 'Gad', swatch: '#A855F7', surface: '#17121E' },
  { id: 'aser', label: 'Aser', swatch: '#06B6D4', surface: '#10191C' },
  { id: 'jose', label: 'José', swatch: '#94A3B8', surface: '#141414' },
  { id: 'benjamin', label: 'Benjamín', swatch: '#65A30D', surface: '#151910' }
];

const LEGACY_PALETTE_MAP = {
  sardio: 'ruben',
  topacio: 'simeon',
  carbunclo: 'levi',
  esmeralda: 'juda',
  zafiro: 'isacar',
  diamante: 'zabulon',
  jacinto: 'dan',
  agata: 'neftali',
  amatista: 'gad',
  berilo: 'aser',
  onice: 'jose',
  jaspe: 'benjamin',
  default: 'isacar',
  ocean: 'aser',
  emerald: 'juda',
  violet: 'gad',
  crimson: 'ruben',
  midnight: 'jose'
};

export const VALID_THEME_IDS = new Set(CW_THEMES.map((t) => t.id));

export function normalizeThemeId(themeId) {
  if (typeof themeId !== 'string') return DEFAULT_THEME;
  const trimmed = themeId.trim().toLowerCase();
  if (VALID_THEME_IDS.has(trimmed)) return trimmed;
  if (LEGACY_PALETTE_MAP[trimmed]) return LEGACY_PALETTE_MAP[trimmed];
  return DEFAULT_THEME;
}

export function getThemeById(themeId) {
  const id = normalizeThemeId(themeId);
  return CW_THEMES.find((t) => t.id === id) || CW_THEMES[4];
}

export function applyTheme(themeId) {
  const theme = getThemeById(themeId);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-theme', theme.id);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, theme.id);
    }
  } catch (_) {}
  return theme;
}
