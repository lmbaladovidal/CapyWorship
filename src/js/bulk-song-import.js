/**
 * CapyWorship - Motor de Carga Masiva de Canciones (Filtro Inteligente de Títulos)
 *
 * Limpia listas pegadas desde WhatsApp o Notas (descartando tonalidades, prefijos de momento,
 * numeración y cantantes) y vincula cada título limpio con la librería de canciones/shows existente.
 */

export const DEFAULT_BULK_SAMPLE_TEXT = `Domingo 15 - Alabanza
🔅Cuan Grande es El (Voz: Leandro) - La
🔅Way Maker [E] - Sofi
🔅Santa Cena: Sublime Gracia (B)
🔅Misiones: Jesús (Montesanto).
  *  Bueno es Dios (G) - Lucas`;

// Emojis, pictográficos, keycaps (1️⃣) y símbolos decorativos de listas (WhatsApp / Notas)
const KEYCAP_EMOJI_REGEX = /[0-9#*]\uFE0F?\u20E3/gu;
const EMOJI_AND_SYMBOLS_REGEX = /[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0E\uFE0F\u200D\u20E3\u2600-\u27BF\u25A0-\u25FF]/gu;

/**
 * Normaliza una cadena para comparación insensible a mayúsculas, tildes y puntuación.
 */
export function normalizeBulkTitle(str) {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normaliza un título quitando subtítulos entre paréntesis (ej: "Cuán Grande Es Él (How Great Thou Art)").
 */
function normalizeBaseTitle(str) {
  if (!str) return '';
  const withoutParens = String(str).replace(/\([^)]*\)/g, ' ');
  return normalizeBulkTitle(withoutParens);
}

/**
 * Limpia una línea cruda de texto para extraer únicamente el título puro de la canción.
 */
export function cleanSongTitle(rawLine, options = {}) {
  const {
    stripKeys = true,
    stripPrefixes = true,
    stripSingers = true,
    stripEmojis = true
  } = options;

  let text = String(rawLine || '').trim();
  if (!text) return '';

  // 0. Quitar emojis, keycaps (1️⃣) y símbolos decorativos (🔅, 🎵, ▪, etc.)
  if (stripEmojis) {
    text = text
      .replace(KEYCAP_EMOJI_REGEX, ' ')
      .replace(EMOJI_AND_SYMBOLS_REGEX, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  // 1. Quitar numeración o viñetas iniciales: "1.", "02)", "-", "•", "*"
  text = text.replace(/^(\d+[.):-]\s*|[-*•·▪▫➤➜→]\s*)/, '').trim();

  // 2. Quitar anotaciones explícitas de voz / cantante / líder (antes de evaluar prefijos con ":")
  if (stripSingers) {
    text = text.replace(/\(\s*(?:voz|canta|lider|líder|cantante)\s*:?[^)]*\)/gi, '').trim();
    text = text.replace(/[-–—]\s*(?:voz|canta|lider|líder|cantante)\s*:?.*$/i, '').trim();
  }

  // 3. Quitar prefijos de momento antes de dos puntos: "Santa Cena: Sublime Gracia (B)" -> "Sublime Gracia (B)"
  if (stripPrefixes && text.includes(':')) {
    const colonIdx = text.indexOf(':');
    const beforeColon = text.slice(0, colonIdx);
    const afterColon = text.slice(colonIdx + 1).trim();
    // Evitar cortar horarios como "10:00" o dos puntos dentro de paréntesis
    if (!beforeColon.includes('(') && afterColon.length > 0 && !/^\d{2}\b/.test(afterColon)) {
      text = afterColon;
    }
  }

  // 4. Quitar tonalidades musicales entre paréntesis, corchetes o sufijo "en <nota>"
  if (stripKeys) {
    text = text
      .replace(
        /[(\[]\s*(?:[A-G](?:#|b)?(?:m|maj|min|sus|dim|aug)?\d*|Do|Re|Mi|Fa|Sol|La|Si)(?:#|b)?m?\s*[)\]]/gi,
        ''
      )
      .trim();
    text = text
      .replace(/\s+en\s+(?:[A-G](?:#|b)?m?|Do|Re|Mi|Fa|Sol|La|Si)(?:#|b)?m?\s*$/i, '')
      .trim();
  }

  // 5. Quitar sufijos con guion ("Título - Cantante / Autor / Tono")
  if (text.includes(' - ') || text.includes(' – ') || text.includes(' — ')) {
    const segments = text.split(/\s*[-–—]\s*/);
    if (segments.length > 1) {
      const trailing = segments.slice(1).join(' - ').trim();
      const isTrailingKey = /^(?:[A-G](?:#|b)?m?|Do|Re|Mi|Fa|Sol|La|Si)(?:#|b)?m?$/i.test(trailing);
      if (stripSingers || (stripKeys && isTrailingKey)) {
        text = segments[0].trim();
      }
    }
  }

  // 6. Limpieza final de tonalidades sueltas al final, guiones o espacios duplicados
  if (stripKeys) {
    text = text
      .replace(/\s+[-–—]?\s*(?:[A-G](?:#|b)?m?|Do|Re|Mi|Fa|Sol|La|Si)(?:#|b)?m?\s*$/i, '')
      .trim();
  }
  text = text
    .replace(/^[-–—:\s]+|[-–—:\s.,;]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return text;
}

/**
 * Verifica si una línea corresponde a un encabezado de culto/reunión que debe omitirse.
 */
export function isServiceHeaderLine(line) {
  const trimmed = String(line || '')
    .replace(KEYCAP_EMOJI_REGEX, ' ')
    .replace(EMOJI_AND_SYMBOLS_REGEX, ' ')
    .trim();
  if (!trimmed) return true;
  if (/^(domingo|miercoles|miércoles|viernes|sabado|sábado|culto|reunion|reunión|setlist|lista|repertorio)\b/i.test(trimmed) && !trimmed.includes(':')) {
    return true;
  }
  if (/^(setlist|lista|repertorio|alabanza|adoracion|adoración)\s*:\s*$/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Calcula un puntaje de similitud (0-100) entre dos títulos normalizados.
 */
export function computeTitleSimilarity(normA, normB) {
  if (!normA || !normB) return 0;
  if (normA === normB) return 100;

  const stopWords = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'y', 'en', 'a', 'un', 'una']);
  const tokensA = normA.split(' ').filter(t => t.length > 1 && !stopWords.has(t));
  const tokensB = normB.split(' ').filter(t => t.length > 1 && !stopWords.has(t));

  let tokenScore = 0;
  if (tokensA.length > 0 && tokensB.length > 0) {
    const setB = new Set(tokensB);
    let matches = 0;
    for (const tok of tokensA) {
      if (setB.has(tok) || tokensB.some(tb => (tb.length >= 4 && tok.length >= 4 && (tb.includes(tok) || tok.includes(tb))))) {
        matches++;
      }
    }
    const unionSize = new Set([...tokensA, ...tokensB]).size;
    tokenScore = unionSize > 0 ? Math.round((matches / unionSize) * 100) : 0;
  }

  let containmentScore = 0;
  if (normB.includes(normA) || normA.includes(normB)) {
    const shorter = Math.min(normA.length, normB.length);
    const longer = Math.max(normA.length, normB.length);
    containmentScore = Math.max(70, Math.round((shorter / longer) * 95));
  }

  // Coeficiente de Dice por bigramas para detectar errores tipográficos leves
  let diceScore = 0;
  if (normA.length >= 2 && normB.length >= 2) {
    const bigramsA = new Map();
    for (let i = 0; i < normA.length - 1; i++) {
      const bg = normA.slice(i, i + 2);
      bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
    }
    let intersect = 0;
    for (let i = 0; i < normB.length - 1; i++) {
      const bg = normB.slice(i, i + 2);
      const count = bigramsA.get(bg) || 0;
      if (count > 0) {
        intersect++;
        bigramsA.set(bg, count - 1);
      }
    }
    diceScore = Math.round((2 * intersect * 100) / (normA.length - 1 + normB.length - 1));
  }

  return Math.min(99, Math.max(tokenScore, containmentScore, diceScore));
}

/**
 * Procesa una lista completa de texto crudo y vincula cada canción detectada contra la librería de decks.
 *
 * @param {string} rawText Texto crudo pegado por el usuario
 * @param {Array<Object>} decks Librería actual de CapyWorship (`store.decks`)
 * @param {Object} [options] Opciones de filtrado (`stripKeys`, `stripPrefixes`, `stripSingers`)
 * @param {Array<Object>} [previousItems] Items previos para preservar resoluciones manuales si la línea no cambió
 * @returns {Array<Object>} Lista de items parseados con estado `green` | `yellow` | `red`
 */
export function parseBulkSongList(rawText, decks = [], options = {}, previousItems = []) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0);

  const prevByRaw = new Map();
  if (Array.isArray(previousItems)) {
    for (const prev of previousItems) {
      if (prev && prev.rawLine && prev.manualOverride && prev.matchedSong) {
        const stillExists = decks.find(d => d.id === prev.matchedSong.id);
        if (stillExists) {
          prevByRaw.set(prev.rawLine, { ...prev, matchedSong: stillExists });
        }
      }
    }
  }

  const parsed = [];
  const deckList = Array.isArray(decks) ? decks : [];

  lines.forEach((line, index) => {
    if (isServiceHeaderLine(line)) return;

    const cleanTitle = cleanSongTitle(line, options);
    if (!cleanTitle) return;

    // Preservar resolución manual (selección de candidato, búsqueda manual o creación desde 0)
    const preserved = prevByRaw.get(line);
    if (preserved && preserved.cleanTitle === cleanTitle) {
      parsed.push({
        ...preserved,
        id: preserved.id || `bulk-${index}-${Date.now()}`
      });
      return;
    }

    const normTitle = normalizeBulkTitle(cleanTitle);
    const exactMatch = deckList.find(d => {
      if (!d || !d.title) return false;
      const normFull = normalizeBulkTitle(d.title);
      const normBase = normalizeBaseTitle(d.title);
      return normFull === normTitle || (normBase && normBase === normTitle);
    });

    if (exactMatch) {
      parsed.push({
        id: `bulk-${index}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rawLine: line,
        cleanTitle,
        status: 'green',
        newlyCreated: false,
        manualOverride: false,
        matchedSong: exactMatch,
        candidates: []
      });
      return;
    }

    // Buscar coincidencias parciales / difusas para estado Amarillo
    const candidates = [];
    for (const deck of deckList) {
      if (!deck || !deck.title) continue;
      const simFull = computeTitleSimilarity(normTitle, normalizeBulkTitle(deck.title));
      const simBase = computeTitleSimilarity(normTitle, normalizeBaseTitle(deck.title));
      const similarity = Math.max(simFull, simBase);
      if (similarity >= 52) {
        candidates.push({
          deck,
          id: deck.id,
          title: deck.title,
          category: deck.category || deck.type || 'Canción',
          similarity
        });
      }
    }

    candidates.sort((a, b) => b.similarity - a.similarity);
    const topCandidates = candidates.slice(0, 4);

    if (topCandidates.length > 0) {
      parsed.push({
        id: `bulk-${index}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rawLine: line,
        cleanTitle,
        status: 'yellow',
        newlyCreated: false,
        manualOverride: false,
        matchedSong: null,
        candidates: topCandidates
      });
    } else {
      parsed.push({
        id: `bulk-${index}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rawLine: line,
        cleanTitle,
        status: 'red',
        newlyCreated: false,
        manualOverride: false,
        matchedSong: null,
        candidates: []
      });
    }
  });

  return parsed;
}
