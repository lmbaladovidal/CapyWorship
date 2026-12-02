/**
 * ProPresenter AI Studio - Búsqueda de decks.
 *
 * El índice de búsqueda (texto normalizado de título, categoría y letras) vive en un WeakMap fuera del deck:
 * no se serializa a localStorage, al respaldo en disco ni a la proyección por IPC (antes engordaba los decks ~78 %).
 * La firma de invalidación cubre TODO el texto del deck (no solo la primera y la última slide), así que editar
 * una slide intermedia reconstruye el índice.
 */

export function normalizeSearchText(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// Firma barata (FNV-1a de 32 bits sobre todo el texto + largo total). No guarda copias del texto.
export function computeDeckSignature(deck) {
  let hash = 0x811c9dc5;
  let length = 0;
  const feed = (value) => {
    const s = value === undefined || value === null ? '' : String(value);
    length += s.length;
    for (let i = 0; i < s.length; i++) {
      hash ^= s.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    hash ^= 31; // separador entre campos
    hash = Math.imul(hash, 16777619);
  };
  feed(deck.title);
  feed(deck.category || deck.type);
  const groups = deck.groups || [];
  for (const group of groups) {
    feed(group.name);
    for (const slide of (group.slides || [])) feed(slide.text);
  }
  return `${hash >>> 0}:${length}:${groups.length}`;
}

const indexCache = new WeakMap(); // deck -> { signature, index }

export function buildDeckSearchIndex(deck) {
  const groups = deck.groups || [];
  const titleNorm = normalizeSearchText(deck.title);
  const catNorm = normalizeSearchText(deck.category || deck.type);
  const lyricsNorm = normalizeSearchText(
    groups
      .map(g => `${g.name || ''} ${(g.slides || []).map(s => (s.text || '').replace(/<[^>]+>/g, ' ')).join(' ')}`)
      .join(' ')
  );
  return `${titleNorm} ${catNorm} ${lyricsNorm}`;
}

export function getDeckSearchIndex(deck) {
  const signature = computeDeckSignature(deck);
  const cached = indexCache.get(deck);
  if (cached && cached.signature === signature) return cached.index;
  const index = buildDeckSearchIndex(deck);
  indexCache.set(deck, { signature, index });
  return index;
}

export function deckMatchesQuery(deck, query) {
  if (!query) return true;
  if (!deck) return false;
  const normQuery = normalizeSearchText(query);
  if (!normQuery) return true;
  const terms = normQuery.split(/\s+/).filter(Boolean);
  const index = getDeckSearchIndex(deck);
  return terms.every(term => index.includes(term));
}

// Quita los campos de índice que versiones anteriores guardaron dentro de los decks
export function stripLegacySearchFields(decks) {
  if (!Array.isArray(decks)) return 0;
  let cleaned = 0;
  for (const deck of decks) {
    if (deck && ('_searchIndex' in deck || '_searchSnapshot' in deck)) {
      delete deck._searchIndex;
      delete deck._searchSnapshot;
      cleaned++;
    }
  }
  return cleaned;
}

export function debounce(fn, waitMs) {
  let timer = null;
  const debounced = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, waitMs);
  };
  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return debounced;
}
