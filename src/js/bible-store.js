/**
 * ProPresenter AI Studio - Almacén de Biblias importadas en IndexedDB.
 *
 * Cada Biblia es un registro propio (`bibles`, keyPath `id`) en una base independiente de la de miniaturas:
 * importar o borrar una Biblia escribe solo esa, en vez de reserializar todas en un único valor de localStorage
 * (126 → ~57 ms con una Biblia y proporcional al total de Biblias en el caso anterior).
 */

export const BIBLE_DB_NAME = 'CapyWorshipBiblesDB';
export const BIBLE_DB_VERSION = 1;
const STORE = 'bibles';

let dbPromise = null;
let dbIndexedDB = null;

export function isBibleStoreAvailable() {
  return typeof indexedDB !== 'undefined' && !!indexedDB;
}

function openDb() {
  // Se vuelve a abrir si cambió el objeto indexedDB (útil en pruebas con un IndexedDB simulado)
  if (dbPromise && dbIndexedDB === indexedDB) return dbPromise;
  dbIndexedDB = indexedDB;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(BIBLE_DB_NAME, BIBLE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
  return dbPromise;
}

function runTx(mode, work) {
  return openDb().then((db) => {
    if (!db) throw new Error('IndexedDB de Biblias no disponible');
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('Error de transacción'));
      tx.onabort = () => reject(tx.error || new Error('Transacción abortada'));
      result = work(tx.objectStore(STORE), (value) => { result = value; });
    });
  });
}

/** Todas las Biblias guardadas, como { id: biblia }. */
export function loadAllBibles() {
  return runTx('readonly', (store, setResult) => {
    const req = store.getAll();
    req.onsuccess = () => {
      const map = {};
      (Array.isArray(req.result) ? req.result : []).forEach((b) => { if (b && b.id) map[b.id] = b; });
      setResult(map);
    };
    return {};
  });
}

export function putBible(bible) {
  if (!bible || !bible.id) return Promise.reject(new Error('Biblia sin id'));
  return runTx('readwrite', (store) => { store.put(bible); });
}

export function deleteBible(id) {
  return runTx('readwrite', (store) => { store.delete(id); });
}

export function getBible(id) {
  return runTx('readonly', (store, setResult) => {
    const req = store.get(id);
    req.onsuccess = () => setResult(req.result || null);
  });
}

/** Firma estructural barata para comprobar que lo leído es lo escrito (libros, capítulos, versículos y caracteres). */
export function bibleSignature(bible) {
  if (!bible || typeof bible !== 'object') return '';
  let books = 0, chapters = 0, verses = 0, chars = 0;
  const bookMap = bible.books || {};
  for (const key of Object.keys(bookMap)) {
    books++;
    const chapterMap = (bookMap[key] && bookMap[key].chapters) || {};
    for (const ch of Object.keys(chapterMap)) {
      chapters++;
      const list = Array.isArray(chapterMap[ch]) ? chapterMap[ch] : [];
      verses += list.length;
      for (const v of list) chars += (v && v.text ? v.text.length : 0);
    }
  }
  return `${bible.id}|${bible.name}|${books}|${chapters}|${verses}|${chars}`;
}

/**
 * Huella corta de un conjunto de Biblias ({ id: biblia }): hash de las firmas estructurales ordenadas por id.
 * Sirve para comprobar que el respaldo en disco refleja lo que hay en memoria sin serializar 5-6 M de caracteres.
 * Cambia si se agrega, borra o modifica (en estructura o cantidad de caracteres) cualquier Biblia.
 */
export function fingerprintBibles(biblesById) {
  const ids = Object.keys(biblesById || {}).sort();
  let h1 = 0xdeadbeef ^ ids.length;
  let h2 = 0x41c6ce57 ^ ids.length;
  for (const id of ids) {
    const sig = bibleSignature(biblesById[id]) + '\u0000';
    for (let i = 0; i < sig.length; i++) {
      const ch = sig.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `v1-${ids.length}-${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/** Relee la Biblia desde IndexedDB y confirma que coincide con la original. */
export async function verifyBibleStored(bible) {
  const stored = await getBible(bible.id);
  return !!stored && bibleSignature(stored) === bibleSignature(bible);
}
