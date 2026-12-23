/**
 * CapyWorship - Motor de Búsqueda Rápida Global (Ctrl + K / Cmd + K)
 *
 * - Normalización completa para español (tildes, ñ, signos de puntuación).
 * - Parser dedicado de citas bíblicas (ej. "jn 3 16", "juan 3:16", "1 cor 13:4-7").
 * - Búsqueda fuzzy / por frase sobre Canciones (título + letras con extracto),
 *   Medios de la sesión actual (biblioteca + local_media) y Plantillas.
 */
import { getDeckSearchIndex } from './deck-search.js';

export function normalizeCommandText(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[¿?¡!.,;:"'()[\]{}\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Abreviaturas comunes en español (y variantes sin espacios) -> Book ID canónico
const BIBLE_ABBREV_TO_ID = {
  gn: 'GEN', gen: 'GEN', genesis: 'GEN',
  ex: 'EXO', exo: 'EXO', exodo: 'EXO',
  lv: 'LEV', lev: 'LEV', levitico: 'LEV',
  nm: 'NUM', num: 'NUM', numeros: 'NUM',
  dt: 'DEU', deu: 'DEU', deut: 'DEU', deuteronomio: 'DEU',
  jos: 'JOS', josue: 'JOS',
  jue: 'JDG', jdg: 'JDG', jueces: 'JDG',
  rt: 'RUT', rut: 'RUT',
  '1s': '1SA', '1sa': '1SA', '1sam': '1SA', '1 sam': '1SA', '1 samuel': '1SA',
  '2s': '2SA', '2sa': '2SA', '2sam': '2SA', '2 sam': '2SA', '2 samuel': '2SA',
  '1r': '1KI', '1re': '1KI', '1rey': '1KI', '1 rey': '1KI', '1 reyes': '1KI', '1ki': '1KI',
  '2r': '2KI', '2re': '2KI', '2rey': '2KI', '2 rey': '2KI', '2 reyes': '2KI', '2ki': '2KI',
  '1cr': '1CH', '1cro': '1CH', '1 cro': '1CH', '1 cronicas': '1CH', '1ch': '1CH',
  '2cr': '2CH', '2cro': '2CH', '2 cro': '2CH', '2 cronicas': '2CH', '2ch': '2CH',
  esd: 'EZR', ezr: 'EZR', esdras: 'EZR',
  neh: 'NEH', nehemias: 'NEH',
  est: 'EST', ester: 'EST',
  job: 'JOB',
  sal: 'PSA', salmo: 'PSA', salmos: 'PSA', psa: 'PSA', ps: 'PSA',
  pr: 'PRO', pro: 'PRO', prov: 'PRO', proverbios: 'PRO',
  ec: 'ECC', ecl: 'ECC', ecc: 'ECC', eclesiastes: 'ECC',
  cnt: 'SNG', cant: 'SNG', cantares: 'SNG', sng: 'SNG',
  is: 'ISA', isa: 'ISA', isaias: 'ISA',
  jr: 'JER', jer: 'JER', jeremias: 'JER',
  lm: 'LAM', lam: 'LAM', lamentaciones: 'LAM',
  ez: 'EZK', eze: 'EZK', ezk: 'EZK', ezequiel: 'EZK',
  dn: 'DAN', dan: 'DAN', daniel: 'DAN',
  os: 'HOS', ose: 'HOS', hos: 'HOS', oseas: 'HOS',
  jl: 'JOL', joe: 'JOL', jol: 'JOL', joel: 'JOL',
  am: 'AMO', amo: 'AMO', amos: 'AMO',
  abd: 'OBA', oba: 'OBA', abdias: 'OBA',
  jon: 'JON', jonas: 'JON',
  mi: 'MIC', miq: 'MIC', mic: 'MIC', miqueas: 'MIC',
  nah: 'NAM', nam: 'NAM', nahum: 'NAM',
  hab: 'HAB', habacuc: 'HAB',
  sof: 'ZEP', zep: 'ZEP', sofonias: 'ZEP',
  hag: 'HAG', hageo: 'HAG',
  zac: 'ZEC', zec: 'ZEC', zacarias: 'ZEC',
  mal: 'MAL', malaquias: 'MAL',
  mt: 'MAT', mat: 'MAT', mateo: 'MAT',
  mc: 'MRK', mar: 'MRK', mrk: 'MRK', marcos: 'MRK',
  lc: 'LUK', luc: 'LUK', luk: 'LUK', lucas: 'LUK',
  jn: 'JHN', jua: 'JHN', juan: 'JHN', jhn: 'JHN',
  hch: 'ACT', hec: 'ACT', act: 'ACT', hechos: 'ACT',
  rm: 'ROM', ro: 'ROM', rom: 'ROM', romanos: 'ROM',
  '1co': '1CO', '1cor': '1CO', '1 co': '1CO', '1 cor': '1CO', '1 corintios': '1CO',
  '2co': '2CO', '2cor': '2CO', '2 co': '2CO', '2 cor': '2CO', '2 corintios': '2CO',
  ga: 'GAL', gal: 'GAL', galatas: 'GAL',
  ef: 'EPH', efe: 'EPH', eph: 'EPH', efesios: 'EPH',
  fil: 'PHP', flp: 'PHP', php: 'PHP', filipenses: 'PHP',
  col: 'COL', colosenses: 'COL',
  '1ts': '1TH', '1tes': '1TH', '1 ts': '1TH', '1 tes': '1TH', '1 tesalonicenses': '1TH', '1th': '1TH',
  '2ts': '2TH', '2tes': '2TH', '2 ts': '2TH', '2 tes': '2TH', '2 tesalonicenses': '2TH', '2th': '2TH',
  '1ti': '1TI', '1tim': '1TI', '1 ti': '1TI', '1 tim': '1TI', '1 timoteo': '1TI',
  '2ti': '2TI', '2tim': '2TI', '2 ti': '2TI', '2 tim': '2TI', '2 timoteo': '2TI',
  tit: 'TIT', tito: 'TIT',
  flm: 'PHM', film: 'PHM', phm: 'PHM', filemon: 'PHM',
  hb: 'HEB', heb: 'HEB', hebreos: 'HEB',
  stg: 'JAS', stgo: 'JAS', sant: 'JAS', jas: 'JAS', santiago: 'JAS',
  '1p': '1PE', '1pe': '1PE', '1ped': '1PE', '1 pe': '1PE', '1 ped': '1PE', '1 pedro': '1PE',
  '2p': '2PE', '2pe': '2PE', '2ped': '2PE', '2 pe': '2PE', '2 ped': '2PE', '2 pedro': '2PE',
  '1jn': '1JN', '1jua': '1JN', '1 jn': '1JN', '1 juan': '1JN',
  '2jn': '2JN', '2jua': '2JN', '2 jn': '2JN', '2 juan': '2JN',
  '3jn': '3JN', '3jua': '3JN', '3 jn': '3JN', '3 juan': '3JN',
  jud: 'JUD', judas: 'JUD',
  ap: 'REV', apo: 'REV', apoc: 'REV', rev: 'REV', apocalipsis: 'REV'
};

/**
 * Parsea citas bíblicas como "jn 3 16", "juan 3:16", "1 cor 13:4-7", "sal 23".
 */
export function parseBibleCitation(rawQuery, bibleBooks = []) {
  if (!rawQuery || typeof rawQuery !== 'string') return null;
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  // Patrón: <libro (puede empezar con 1/2/3)> <capítulo> [(:|.| ) <versículo> [- <versículoFin>]]
  const match = trimmed.match(/^([1-3]?\s*[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ.]+)\s+(\d{1,3})(?:\s*[:.,\s]\s*(\d{1,3})(?:\s*[-–a]\s*(\d{1,3}))?)?$/i);
  if (!match) return null;

  const rawBook = normalizeCommandText(match[1]);
  const compactBook = rawBook.replace(/\s+/g, '');
  const chapter = parseInt(match[2], 10);
  const verseStart = match[3] ? parseInt(match[3], 10) : 1;
  const verseEnd = match[4] ? parseInt(match[4], 10) : (match[3] ? verseStart : null);

  if (!Number.isInteger(chapter) || chapter < 1) return null;

  const mappedId = BIBLE_ABBREV_TO_ID[rawBook] || BIBLE_ABBREV_TO_ID[compactBook];
  let matchedBook = mappedId ? bibleBooks.find((b) => b.id === mappedId) : null;

  if (!matchedBook && rawBook.length >= 2) {
    matchedBook = bibleBooks.find((b) => {
      const normName = normalizeCommandText(b.name);
      const compactName = normName.replace(/\s+/g, '');
      return normName.startsWith(rawBook) || compactName.startsWith(compactBook);
    });
  }

  if (!matchedBook) return null;
  if (matchedBook.chapters && chapter > matchedBook.chapters) return null;

  const safeStart = Math.max(1, verseStart);
  const safeEnd = verseEnd && verseEnd >= safeStart ? verseEnd : safeStart;
  const refLabel = match[3]
    ? (safeEnd > safeStart ? `${matchedBook.name} ${chapter}:${safeStart}-${safeEnd}` : `${matchedBook.name} ${chapter}:${safeStart}`)
    : `${matchedBook.name} ${chapter}:1`;

  return {
    book: matchedBook,
    chapter,
    verseStart: safeStart,
    verseEnd: safeEnd,
    hasExplicitVerse: Boolean(match[3]),
    refLabel
  };
}

function fuzzySubsequenceScore(query, target) {
  if (!query || !target) return 0;
  if (target === query) return 100;
  if (target.startsWith(query)) return 85;
  if (target.includes(query)) return 70;

  let qi = 0;
  let consecutive = 0;
  let maxConsecutive = 0;
  for (let ti = 0; ti < target.length && qi < query.length; ti++) {
    if (target[ti] === query[qi]) {
      qi++;
      consecutive++;
      if (consecutive > maxConsecutive) maxConsecutive = consecutive;
    } else {
      consecutive = 0;
    }
  }
  if (qi < query.length) return 0;
  return 25 + Math.min(35, maxConsecutive * 5);
}

function extractMatchingLyricSnippet(deck, terms) {
  if (!deck || !Array.isArray(deck.groups)) return '';
  for (const group of deck.groups) {
    for (const slide of (group.slides || [])) {
      const raw = String(slide.text || '').replace(/<[^>]+>/g, ' ').trim();
      if (!raw) continue;
      const norm = normalizeCommandText(raw);
      if (terms.every((t) => norm.includes(t)) || terms.some((t) => t.length >= 3 && norm.includes(t))) {
        const cleanLine = raw.replace(/\s+/g, ' ').trim();
        return cleanLine.length > 78 ? `${cleanLine.slice(0, 75)}...` : cleanLine;
      }
    }
  }
  const firstSlide = deck.groups[0]?.slides?.[0]?.text || '';
  const cleanFirst = String(firstSlide).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return cleanFirst.length > 78 ? `${cleanFirst.slice(0, 75)}...` : cleanFirst;
}

/**
 * Ejecuta búsqueda global agrupada por categoría: Biblia, Canciones, Medios, Plantillas.
 */
export function searchCommandPalette(rawQuery, {
  decks = [],
  projectDeckIds = [],
  mediaLibrary = [],
  sessionLocalFiles = [],
  templates = [],
  scriptureTemplates = [],
  bibleBooks = [],
  activeBibleVersion = 'RVR1960',
  getChapterVerses = null
} = {}) {
  const query = String(rawQuery || '').trim();
  const normQuery = normalizeCommandText(query);
  const terms = normQuery ? normQuery.split(' ').filter(Boolean) : [];

  const groups = [];

  // 1. BIBLIA (Parser dedicado de citas)
  if (query && bibleBooks.length > 0) {
    const citation = parseBibleCitation(query, bibleBooks);
    if (citation) {
      let verseText = '';
      if (typeof getChapterVerses === 'function') {
        try {
          const verses = getChapterVerses(activeBibleVersion, citation.book.id, citation.chapter) || [];
          const slice = verses.slice(citation.verseStart - 1, citation.verseEnd);
          verseText = slice.map((v, idx) => (slice.length > 1 ? `${citation.verseStart + idx}. ${v}` : v)).join(' ');
        } catch (_) {}
      }
      const previewText = verseText
        ? (verseText.length > 96 ? `${verseText.slice(0, 93)}...` : verseText)
        : `Ir a ${citation.refLabel} (${activeBibleVersion})`;
      groups.push({
        id: 'bible',
        label: 'Biblia',
        items: [{
          id: `bible:${citation.book.id}:${citation.chapter}:${citation.verseStart}-${citation.verseEnd}`,
          category: 'bible',
          title: citation.refLabel,
          subtitle: previewText,
          badge: activeBibleVersion,
          citation,
          verseText
        }]
      });
    }
  }

  // 2. CANCIONES / SHOWS
  const projectSet = new Set(projectDeckIds || []);
  const songMatches = [];
  if (!normQuery) {
    const ordered = [...decks].sort((a, b) => (projectSet.has(b.id) ? 1 : 0) - (projectSet.has(a.id) ? 1 : 0));
    ordered.slice(0, 6).forEach((deck) => {
      songMatches.push({
        id: `song:${deck.id}`,
        category: 'song',
        deckId: deck.id,
        title: deck.title || 'Sin título',
        subtitle: extractMatchingLyricSnippet(deck, []),
        badge: projectSet.has(deck.id) ? 'En Proyecto' : (deck.category || 'Show'),
        score: 50
      });
    });
  } else {
    for (const deck of decks) {
      const titleNorm = normalizeCommandText(deck.title);
      const fullIndex = normalizeCommandText(getDeckSearchIndex(deck));
      let score = 0;

      if (titleNorm.includes(normQuery)) {
        score = titleNorm.startsWith(normQuery) ? 120 : 100;
      } else if (terms.every((t) => titleNorm.includes(t))) {
        score = 92;
      } else if (terms.every((t) => fullIndex.includes(t))) {
        score = 75;
      } else {
        score = fuzzySubsequenceScore(normQuery, titleNorm);
      }

      if (score > 0) {
        if (projectSet.has(deck.id)) score += 6;
        songMatches.push({
          id: `song:${deck.id}`,
          category: 'song',
          deckId: deck.id,
          title: deck.title || 'Sin título',
          subtitle: extractMatchingLyricSnippet(deck, terms),
          badge: projectSet.has(deck.id) ? 'En Proyecto' : (deck.category || 'Show'),
          score
        });
      }
    }
    songMatches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  }
  if (songMatches.length > 0) {
    groups.push({ id: 'song', label: 'Canciones y Shows', items: songMatches.slice(0, 7) });
  }

  // 3. MEDIOS DE LA SESIÓN ACTUAL (Biblioteca de la sesión + local_media)
  const combinedMedia = [
    ...(Array.isArray(mediaLibrary) ? mediaLibrary.map((m) => ({
      id: m.id,
      name: m.name || 'Medio',
      url: m.url,
      type: m.type || '',
      folder: m.folderDisplayName || m.folder || 'General',
      isLocal: false
    })) : []),
    ...(Array.isArray(sessionLocalFiles) ? sessionLocalFiles.map((f, idx) => ({
      id: `local-${idx}-${f.name}`,
      name: f.name || 'Archivo local',
      url: f.url,
      type: f.type || '',
      folder: 'local_media/',
      isLocal: true
    })) : [])
  ];

  const mediaMatches = [];
  if (!normQuery) {
    combinedMedia.slice(0, 4).forEach((m) => {
      mediaMatches.push({
        id: `media:${m.id}`,
        category: 'media',
        media: m,
        title: m.name,
        subtitle: `Carpeta: ${m.folder}`,
        badge: m.isLocal ? 'Local' : (m.type?.startsWith('image/') ? 'Imagen' : 'Video'),
        score: 40
      });
    });
  } else {
    for (const m of combinedMedia) {
      const nameNorm = normalizeCommandText(m.name);
      const folderNorm = normalizeCommandText(m.folder);
      const combined = `${nameNorm} ${folderNorm}`;
      let score = 0;
      if (nameNorm.includes(normQuery)) score = 95;
      else if (terms.every((t) => combined.includes(t))) score = 78;
      else score = fuzzySubsequenceScore(normQuery, nameNorm);

      if (score > 0) {
        mediaMatches.push({
          id: `media:${m.id}`,
          category: 'media',
          media: m,
          title: m.name,
          subtitle: `Carpeta: ${m.folder}`,
          badge: m.isLocal ? 'Local' : (m.type?.startsWith('image/') ? 'Imagen' : 'Video'),
          score
        });
      }
    }
    mediaMatches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  }
  if (mediaMatches.length > 0) {
    groups.push({ id: 'media', label: 'Medios de la Sesión', items: mediaMatches.slice(0, 5) });
  }

  // 4. PLANTILLAS (Canciones + Escrituras)
  const allTemplates = [
    ...(Array.isArray(templates) ? templates.map((t) => ({ ...t, isScripture: false })) : []),
    ...(Array.isArray(scriptureTemplates) ? scriptureTemplates.map((t) => ({ ...t, isScripture: true })) : [])
  ];
  const tplMatches = [];
  if (!normQuery) {
    allTemplates.slice(0, 3).forEach((t) => {
      tplMatches.push({
        id: `tpl:${t.id}`,
        category: 'template',
        templateId: t.id,
        isScripture: t.isScripture,
        title: t.name,
        subtitle: t.isScripture ? 'Plantilla de Escrituras' : (t.category || 'Plantilla de Shows'),
        badge: t.isScripture ? 'Escrituras' : 'Template',
        score: 30
      });
    });
  } else {
    for (const t of allTemplates) {
      const nameNorm = normalizeCommandText(t.name);
      const catNorm = normalizeCommandText(t.category || (t.isScripture ? 'escrituras versiculos' : 'shows canciones'));
      const combined = `${nameNorm} ${catNorm}`;
      let score = 0;
      if (nameNorm.includes(normQuery)) score = 90;
      else if (terms.every((term) => combined.includes(term))) score = 72;
      else score = fuzzySubsequenceScore(normQuery, nameNorm);

      if (score > 0) {
        tplMatches.push({
          id: `tpl:${t.id}`,
          category: 'template',
          templateId: t.id,
          isScripture: t.isScripture,
          title: t.name,
          subtitle: t.isScripture ? 'Plantilla de Escrituras' : (t.category || 'Plantilla de Shows'),
          badge: t.isScripture ? 'Escrituras' : 'Template',
          score
        });
      }
    }
    tplMatches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  }
  if (tplMatches.length > 0) {
    groups.push({ id: 'template', label: 'Plantillas', items: tplMatches.slice(0, 4) });
  }

  return groups;
}
