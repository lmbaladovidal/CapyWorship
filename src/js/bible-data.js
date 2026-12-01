import { isBibleStoreAvailable, loadAllBibles, putBible, deleteBible, verifyBibleStored, fingerprintBibles } from './bible-store.js';
/**
 * ProPresenter AI Studio - Bible Canon & Verses Database
 */

export const BIBLE_VERSIONS = [];

export const BIBLE_BOOKS = [
  // Antiguo Testamento (39 Libros)
  { id: "GEN", name: "Génesis", testament: "OT", chapters: 50 },
  { id: "EXO", name: "Éxodo", testament: "OT", chapters: 40 },
  { id: "LEV", name: "Levítico", testament: "OT", chapters: 27 },
  { id: "NUM", name: "Números", testament: "OT", chapters: 36 },
  { id: "DEU", name: "Deuteronomio", testament: "OT", chapters: 34 },
  { id: "JOS", name: "Josué", testament: "OT", chapters: 24 },
  { id: "JDG", name: "Jueces", testament: "OT", chapters: 21 },
  { id: "RUT", name: "Rut", testament: "OT", chapters: 4 },
  { id: "1SA", name: "1 Samuel", testament: "OT", chapters: 31 },
  { id: "2SA", name: "2 Samuel", testament: "OT", chapters: 24 },
  { id: "1KI", name: "1 Reyes", testament: "OT", chapters: 22 },
  { id: "2KI", name: "2 Reyes", testament: "OT", chapters: 25 },
  { id: "1CH", name: "1 Crónicas", testament: "OT", chapters: 29 },
  { id: "2CH", name: "2 Crónicas", testament: "OT", chapters: 36 },
  { id: "EZR", name: "Esdras", testament: "OT", chapters: 10 },
  { id: "NEH", name: "Nehemías", testament: "OT", chapters: 13 },
  { id: "EST", name: "Ester", testament: "OT", chapters: 10 },
  { id: "JOB", name: "Job", testament: "OT", chapters: 42 },
  { id: "PSA", name: "Salmos", testament: "OT", chapters: 150 },
  { id: "PRO", name: "Proverbios", testament: "OT", chapters: 31 },
  { id: "ECC", name: "Eclesiastés", testament: "OT", chapters: 12 },
  { id: "SNG", name: "Cantares", testament: "OT", chapters: 8 },
  { id: "ISA", name: "Isaías", testament: "OT", chapters: 66 },
  { id: "JER", name: "Jeremías", testament: "OT", chapters: 52 },
  { id: "LAM", name: "Lamentaciones", testament: "OT", chapters: 5 },
  { id: "EZK", name: "Ezequiel", testament: "OT", chapters: 48 },
  { id: "DAN", name: "Daniel", testament: "OT", chapters: 12 },
  { id: "HOS", name: "Oseas", testament: "OT", chapters: 14 },
  { id: "JOL", name: "Joel", testament: "OT", chapters: 3 },
  { id: "AMO", name: "Amós", testament: "OT", chapters: 9 },
  { id: "OBA", name: "Abdías", testament: "OT", chapters: 1 },
  { id: "JON", name: "Jonás", testament: "OT", chapters: 4 },
  { id: "MIC", name: "Miqueas", testament: "OT", chapters: 7 },
  { id: "NAM", name: "Nahúm", testament: "OT", chapters: 3 },
  { id: "HAB", name: "Habacuc", testament: "OT", chapters: 3 },
  { id: "ZEP", name: "Sofonías", testament: "OT", chapters: 3 },
  { id: "HAG", name: "Hageo", testament: "OT", chapters: 2 },
  { id: "ZEC", name: "Zacarías", testament: "OT", chapters: 14 },
  { id: "MAL", name: "Malaquías", testament: "OT", chapters: 4 },

  // Nuevo Testamento (27 Libros)
  { id: "MAT", name: "Mateo", testament: "NT", chapters: 28 },
  { id: "MRK", name: "Marcos", testament: "NT", chapters: 16 },
  { id: "LUK", name: "Lucas", testament: "NT", chapters: 24 },
  { id: "JHN", name: "Juan", testament: "NT", chapters: 21 },
  { id: "ACT", name: "Hechos", testament: "NT", chapters: 28 },
  { id: "ROM", name: "Romanos", testament: "NT", chapters: 16 },
  { id: "1CO", name: "1 Corintios", testament: "NT", chapters: 16 },
  { id: "2CO", name: "2 Corintios", testament: "NT", chapters: 13 },
  { id: "GAL", name: "Gálatas", testament: "NT", chapters: 6 },
  { id: "EPH", name: "Efesios", testament: "NT", chapters: 6 },
  { id: "PHP", name: "Filipenses", testament: "NT", chapters: 4 },
  { id: "COL", name: "Colosenses", testament: "NT", chapters: 4 },
  { id: "1TH", name: "1 Tesalonicenses", testament: "NT", chapters: 5 },
  { id: "2TH", name: "2 Tesalonicenses", testament: "NT", chapters: 3 },
  { id: "1TI", name: "1 Timoteo", testament: "NT", chapters: 6 },
  { id: "2TI", name: "2 Timoteo", testament: "NT", chapters: 4 },
  { id: "TIT", name: "Tito", testament: "NT", chapters: 3 },
  { id: "PHM", name: "Filemón", testament: "NT", chapters: 1 },
  { id: "HEB", name: "Hebreos", testament: "NT", chapters: 13 },
  { id: "JAS", name: "Santiago", testament: "NT", chapters: 5 },
  { id: "1PE", name: "1 Pedro", testament: "NT", chapters: 5 },
  { id: "2PE", name: "2 Pedro", testament: "NT", chapters: 3 },
  { id: "1JN", name: "1 Juan", testament: "NT", chapters: 5 },
  { id: "2JN", name: "2 Juan", testament: "NT", chapters: 1 },
  { id: "3JN", name: "3 Juan", testament: "NT", chapters: 1 },
  { id: "JUD", name: "Judas", testament: "NT", chapters: 1 },
  { id: "REV", name: "Apocalipsis", testament: "NT", chapters: 22 }
];

// Rich Passages Database (RVR1960 / NVI)
const POPULAR_PASSAGES = {
  "GEN-1": [
    "En el principio creó Dios los cielos y la tierra.",
    "Y la tierra estaba desordenada y vacía, y las tinieblas estaban sobre la faz del abismo, y el Espíritu de Dios se movía sobre la faz de las aguas.",
    "Y dijo Dios: Sea la luz; y fue la luz.",
    "Y vio Dios que la luz era buena; y separó Dios la luz de las tinieblas.",
    "Y llamó Dios a la luz Día, y a las tinieblas llamó Noche. Y fue la tarde y la mañana un día.",
    "Luego dijo Dios: Haya expansión en medio de las aguas, y separe las aguas de las aguas.",
    "E hizo Dios la expansión, y separó las aguas que estaban debajo de la expansión, de las aguas que estaban sobre la expansión. Y fue así.",
    "Y llamó Dios a la expansión Cielos. Y fue la tarde y la mañana el día segundo.",
    "Dijo también Dios: Júntense las aguas que están debajo de los cielos en un lugar, y descúbrase lo seco. Y fue así.",
    "Y llamó Dios a lo seco Tierra, y a la reunión de las aguas llamó Mares. Y vio Dios que era bueno."
  ],
  "PSA-23": [
    "Jehová es mi pastor; nada me faltará.",
    "En lugares de delicados pastos me hará descansar; Junto a aguas de reposo me pastoreará.",
    "Confortará mi alma; Me guiará por sendas de justicia por amor de su nombre.",
    "Aunque ande en valle de sombra de muerte, no temeré mal alguno, porque tú estarás conmigo; Tu vara y tu cayado me infundirán aliento.",
    "Aderezas mesa delante de mí en presencia de mis angustiadores; Unges mi cabeza con aceite; mi copa está rebosando.",
    "Ciertamente el bien y la misericordia me seguirán todos los días de mi vida, Y en la casa de Jehová moraré por largos días."
  ],
  "JHN-3": [
    "Había un hombre de los fariseos que se llamaba Nicodemo, un principal entre los judíos.",
    "Este vino a Jesús de noche, y le dijo: Rabí, sabemos que has venido de Dios como maestro; porque nadie puede hacer estas señales que tú haces, si no está Dios con él.",
    "Respondió Jesús y le dijo: De cierto, de cierto te digo, que el que no naciere de nuevo, no puede ver el reino de Dios.",
    "Nicodemo le dijo: ¿Cómo puede un hombre nacer siendo viejo? ¿Puede acaso entrar por segunda vez en el vientre de su madre, y nacer?",
    "Respondió Jesús: De cierto, de cierto te digo, que el que no naciere de agua y del Espíritu, no puede entrar en el reino de Dios.",
    "Lo que es nacido de la carne, carne es; y lo que es nacido del Espíritu, espíritu es.",
    "No te me maravilles de que te dije: Os es necesario nacer de nuevo.",
    "El viento sopla de donde quiere, y oyes su sonido; mas ni sabes de dónde viene, ni a dónde va; así es todo aquel que es nacido del Espíritu.",
    "Respondió Nicodemo y le dijo: ¿Cómo puede hacerse esto?",
    "Respondió Jesús y le dijo: ¿Eres tú maestro de Israel, y no sabes esto?",
    "De cierto, de cierto te digo, que lo que sabemos hablamos, y lo que hemos visto, testificamos; y no recibís nuestro testimonio.",
    "Si os he dicho cosas terrenales, y no creéis, ¿cómo creeréis si os dijere las celestiales?",
    "Nadie subió al cielo, sino el que descendió del cielo; el Hijo del Hombre, que está en el cielo.",
    "Y como Moisés levantó la serpiente en el desierto, así es necesario que el Hijo del Hombre sea levantado,",
    "Para que todo aquel que en él cree, no se pierda, mas tenga vida eterna.",
    "Porque de tal manera amó Dios al mundo, que ha dado a su Hijo unigénito, para que todo aquel que en él cree, no se pierda, mas tenga vida eterna.",
    "Porque no envió Dios a su Hijo al mundo para condenar al mundo, sino para que el mundo sea salvo por él.",
    "El que en él cree, no es condenado; pero el que no cree, ya ha sido condenado, porque no ha creído en el nombre del unigénito Hijo de Dios."
  ],
  "PHP-4": [
    "Así que, hermanos míos amados y deseados, gozo y corona mía, estad así firmes en el Señor, amados.",
    "Ruego a Evodia y a Síntique, que sean de un mismo sentir en el Señor.",
    "Asimismo te ruego también a ti, compañero fiel, que ayudes a éstas que combatieron juntamente conmigo en el evangelio, con Clemente también y los demás mis colaboradores, cuyos nombres están en el libro de la vida.",
    "Regocijaos en el Señor siempre. Otra vez digo: ¡Regocijaos!",
    "Vuestra gentileza sea conocida de todos los hombres. El Señor está cerca.",
    "Por nada estéis afanosos, sino sean conocidas vuestras peticiones delante de Dios en toda oración y ruego, con acción de gracias.",
    "Y la paz de Dios, que sobrepasa todo entendimiento, guardará vuestros corazones y vuestros pensamientos en Cristo Jesús.",
    "Por lo demás, hermanos, todo lo que es verdadero, todo lo honesto, todo lo justo, todo lo puro, todo lo amable, todo lo que es de buen nombre; si hay virtud alguna, si algo digno de alabanza, en esto pensad.",
    "Lo que aprendisteis y recibisteis y oísteis y visteis en mí, esto haced; y el Dios de paz estará con vosotros.",
    "En gran manera me gocé en el Señor de que ya al fin habéis florecido vuestro cuidado de mí; de lo cual también estabais solícitos, pero os faltaba la oportunidad.",
    "No lo digo porque tenga escasez, pues he aprendido a contentarme, cualquiera que sea mi situación.",
    "Sé vivir humildemente, y sé tener abundancia; en todo y por todo estoy enseñado, así para estar saciado como para tener hambre, así para tener abundancia como para padecer necesidad.",
    "Todo lo puedo en Cristo que me fortalece."
  ],
  "ROM-8": [
    "Ahora, pues, ninguna condenación hay para los que están en Cristo Jesús, los que no andan conforme a la carne, sino conforme al Espíritu.",
    "Porque la ley del Espíritu de vida en Cristo Jesús me ha librado de la ley del pecado y de la muerte.",
    "Porque lo que era imposible para la ley, por cuanto era débil por la carne, Dios, enviando a su Hijo en semejanza de carne de pecado y a causa del pecado, condenó al pecado en la carne;",
    "Para que la justicia de la ley se cumpliese en nosotros, que no andamos conforme a la carne, sino conforme al Espíritu.",
    "Porque los que son de la carne piensan en las cosas de la carne; pero los que son del Espíritu, en las cosas del Espíritu.",
    "Porque el ocuparse de la carne es muerte, pero el ocuparse del Espíritu es vida y paz.",
    "Por cuanto los designios de la carne son enemistad contra Dios; porque no se sujetan a la ley de Dios, ni tampoco pueden;",
    "Y los que viven según la carne no pueden agradar a Dios.",
    "Mas vosotros no vivís según la carne, sino según el Espíritu, si es que el Espíritu de Dios mora en vosotros.",
    "Y si Cristo está en vosotros, el cuerpo en verdad está muerto a causa del pecado, mas el espíritu vive a causa de la justicia.",
    "Y si el Espíritu de aquel que levantó de los muertos a Jesús mora en vosotros, el que levantó de los muertos a Cristo Jesús vivificará también vuestros cuerpos mortales por su Espíritu que mora en vosotros.",
    "Así que, hermanos, deudores somos, no a la carne, para que vivamos conforme a la carne;",
    "Porque si vivís conforme a la carne, moriréis; mas si por el Espíritu hacéis morir las obras de la carne, viviréis.",
    "Porque todos los que son guiados por el Espíritu de Dios, éstos son hijos de Dios.",
    "Pues no habéis recibido el espíritu de esclavitud para estar otra vez en temor, sino que habéis recibido el espíritu de adopción, por el cual clamamos: ¡Abba, Padre!",
    "El Espíritu mismo da testimonio a nuestro espíritu, de que somos hijos de Dios.",
    "Y si hijos, también herederos; herederos de Dios y coherederos con Cristo, si es que padecemos juntamente con él, para que juntamente con él seamos glorificados.",
    "Pues tengo por cierto que las aflicciones del tiempo presente no son comparables con la gloria venidera que en nosotros ha de manifestarse.",
    "Porque el anhelo ardiente de la creación es el aguardar la manifestación de los hijos de Dios.",
    "Porque la creación fue sujetada a vanidad, no por su propia voluntad, sino por causa del que la sujetó en esperanza;",
    "Porque también la creación misma será librada de la esclavitud de corrupción, a la libertad gloriosa de los hijos de Dios.",
    "Porque sabemos que toda la creación gime a una, y a una está con dolores de parto hasta ahora;",
    "Y no sólo ella, sino que también nosotros mismos, que tenemos las primicias del Espíritu, nosotros también gemimos dentro de nosotros mismos, esperando la adopción, la redención de nuestro cuerpo.",
    "Porque en esperanza fuimos salvos; pero la esperanza que se ve, no es esperanza; porque lo que alguno ve, ¿a qué esperarlo?",
    "Pero si esperamos lo que no vemos, con paciencia lo aguardamos.",
    "Y de igual manera el Espíritu nos ayuda en nuestra debilidad; pues qué hemos de pedir como conviene, no lo sabemos, pero el Espíritu mismo intercede por nosotros con gemidos indecibles.",
    "Mas el que escudriña los corazones sabe cuál es la intención del Espíritu, porque conforme a la voluntad de Dios intercede por los santos.",
    "Y sabemos que a los que aman a Dios, todas las cosas les ayudan a bien, esto es, a los que conforme a su propósito son llamados."
  ]
};

export const CUSTOM_BIBLES = {};
let _customBiblesLoaded = false;

const BIBLES_LS_KEY = "propresenter_custom_bibles"; // clave heredada (un único valor con todas las Biblias)
let _storageMode = "localStorage";                  // "indexedDB" cuando está disponible (un registro por Biblia)
let _initDone = false;
let _backupPending = false;
const _deletedIds = new Set();
let _resolveReady;
const _ready = new Promise((resolve) => { _resolveReady = resolve; });

/** Se resuelve cuando las Biblias guardadas ya están en memoria (de inmediato si no se usa IndexedDB). */
export function whenCustomBiblesReady() {
  return _ready;
}

function loadLegacyFromLocalStorage() {
  try {
    if (typeof localStorage === "undefined") return;
    const saved = localStorage.getItem(BIBLES_LS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      for (const [id, bible] of Object.entries(parsed)) {
        if (!(id in CUSTOM_BIBLES) && !_deletedIds.has(id)) CUSTOM_BIBLES[id] = bible;
      }
    }
  } catch (e) {
    console.error("No se pudieron cargar las biblias guardadas:", e);
  }
}

function writeLegacyLocalStorage() {
  try {
    const serialized = JSON.stringify(CUSTOM_BIBLES);
    localStorage.setItem(BIBLES_LS_KEY, serialized);
    return serialized;
  } catch (e) {
    console.error("Límite de almacenamiento alcanzado al guardar biblias:", e);
    return null;
  }
}

// Respaldo en disco (archivo propio de Biblias, ver electron/persistent-bibles.js). Solo se escribe al agregar o
// borrar, y nunca antes de terminar de cargar: un borrado temprano no debe sobrescribir el respaldo con una lista incompleta.
function backupBiblesToDisk(serialized) {
  if (typeof window === "undefined" || !window.electronAPI || typeof window.electronAPI.savePersistentBibles !== "function") return;
  if (!_initDone) { _backupPending = true; return; }
  try {
    window.electronAPI.savePersistentBibles(serialized || JSON.stringify(CUSTOM_BIBLES), fingerprintBibles(CUSTOM_BIBLES));
  } catch (e) {
    console.error("No se pudo solicitar el respaldo de biblias:", e);
  }
}

/**
 * Reparación al arrancar: si el respaldo en disco no coincide con las Biblias en memoria (archivo borrado, escritura
 * interrumpida por un cierre, o respaldo de una versión sin huella), se vuelve a escribir. Solo lee la cabecera del
 * archivo. Nunca pisa un respaldo con una lista vacía: vaciarlo solo ocurre por un borrado explícito del usuario.
 */
export async function verifyBiblesBackupOnDisk() {
  if (typeof window === "undefined" || !window.electronAPI) return "unavailable";
  if (typeof window.electronAPI.getPersistentBiblesInfo !== "function" || typeof window.electronAPI.savePersistentBibles !== "function") {
    return "unavailable";
  }
  if (Object.keys(CUSTOM_BIBLES).length === 0) return "empty";
  try {
    const info = await window.electronAPI.getPersistentBiblesInfo();
    if (info && info.fingerprint && info.fingerprint === fingerprintBibles(CUSTOM_BIBLES)) return "ok";
    backupBiblesToDisk();
    return "repaired";
  } catch (e) {
    console.error("No se pudo verificar el respaldo de biblias:", e);
    return "error";
  }
}

function finishBiblesInit() {
  _initDone = true;
  if (_backupPending) {
    _backupPending = false;
    backupBiblesToDisk();
  } else {
    verifyBiblesBackupOnDisk();
  }
  _resolveReady();
}

function persistBibleAdded(bible) {
  if (_storageMode === "indexedDB") {
    putBible(bible)
      .then(() => backupBiblesToDisk())
      .catch((err) => {
        console.error("IndexedDB no pudo guardar la Biblia; se usa localStorage:", err);
        const serialized = writeLegacyLocalStorage();
        if (serialized) backupBiblesToDisk(serialized);
      });
    return;
  }
  const serialized = writeLegacyLocalStorage();
  if (serialized) backupBiblesToDisk(serialized);
}

function persistBibleDeleted(id) {
  if (_storageMode === "indexedDB") {
    _deletedIds.add(id);
    deleteBible(id)
      .then(() => backupBiblesToDisk())
      .catch((err) => console.error("IndexedDB no pudo borrar la Biblia:", err));
    return;
  }
  const serialized = writeLegacyLocalStorage();
  if (serialized) backupBiblesToDisk(serialized);
}

async function initCustomBiblesFromIndexedDb() {
  try {
    // 1. Lo guardado en IndexedDB (sin pisar lo importado mientras tanto ni lo borrado)
    const stored = await loadAllBibles();
    for (const [id, bible] of Object.entries(stored)) {
      if (!(id in CUSTOM_BIBLES) && !_deletedIds.has(id)) CUSTOM_BIBLES[id] = bible;
    }

    // 2. Migración de la clave heredada de localStorage: copiar, VERIFICAR y recién entonces borrarla
    let migrated = 0;
    const legacyRaw = typeof localStorage !== "undefined" ? localStorage.getItem(BIBLES_LS_KEY) : null;
    if (legacyRaw) {
      let legacy = null;
      try { legacy = JSON.parse(legacyRaw); } catch (e) { console.error("Biblias heredadas ilegibles; se conservan sin tocar:", e); }
      if (legacy && typeof legacy === "object") {
        let allSafe = true;
        for (const [id, bible] of Object.entries(legacy)) {
          if (_deletedIds.has(id)) continue;
          if (!(id in CUSTOM_BIBLES)) CUSTOM_BIBLES[id] = bible; // disponible ya en esta sesión
          if (stored[id]) continue;                               // ya estaba en IndexedDB
          try {
            await putBible(bible);
            if (await verifyBibleStored(bible)) migrated++; else allSafe = false;
          } catch (err) {
            allSafe = false;
            console.error(`No se pudo migrar la Biblia ${id} a IndexedDB:`, err);
          }
        }
        if (allSafe) localStorage.removeItem(BIBLES_LS_KEY);
      }
    }

    // 3. Sin nada en IndexedDB ni en localStorage: restaurar desde el respaldo en disco (si existe)
    if (Object.keys(CUSTOM_BIBLES).length === 0 && typeof window !== "undefined" && window.electronAPI && typeof window.electronAPI.loadPersistentBibles === "function") {
      try {
        const raw = await window.electronAPI.loadPersistentBibles();
        const backup = raw ? JSON.parse(raw) : null;
        if (backup && typeof backup === "object") {
          for (const [id, bible] of Object.entries(backup)) {
            if (_deletedIds.has(id)) continue;
            CUSTOM_BIBLES[id] = bible;
            try { await putBible(bible); } catch (err) { console.error(`No se pudo restaurar la Biblia ${id}:`, err); }
          }
        }
      } catch (err) {
        console.error("No se pudo restaurar el respaldo de Biblias:", err);
      }
    }
    if (migrated > 0) _backupPending = true; // el respaldo en disco debe reflejar el contenido migrado
  } catch (err) {
    console.error("IndexedDB de Biblias no disponible; se usa localStorage:", err);
    _storageMode = "localStorage";
    loadLegacyFromLocalStorage();
  } finally {
    finishBiblesInit();
  }
}

export function ensureCustomBiblesLoaded() {
  if (_customBiblesLoaded) return;
  _customBiblesLoaded = true;
  if (isBibleStoreAvailable()) {
    _storageMode = "indexedDB";
    initCustomBiblesFromIndexedDb();
    return;
  }
  loadLegacyFromLocalStorage();
  finishBiblesInit();
}

if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
  window.requestIdleCallback(() => ensureCustomBiblesLoaded());
} else if (typeof setTimeout === "function") {
  setTimeout(() => ensureCustomBiblesLoaded(), 0);
}

export function getAllBibleVersions() {
  ensureCustomBiblesLoaded();
  const customList = Object.keys(CUSTOM_BIBLES).map(id => ({
    id: id,
    name: CUSTOM_BIBLES[id].name,
    tag: CUSTOM_BIBLES[id].tag || "JSON",
    sourceUrl: CUSTOM_BIBLES[id].sourceUrl || "",
    isCustom: true
  }));
  return [...BIBLE_VERSIONS.map(v => ({ ...v, isCustom: false })), ...customList];
}

export const SNAPSHOTS_INDEX_URL = "https://mrk214.github.io/snapshots/";

export const DEFAULT_SNAPSHOT_BIBLES = [
  { abbr: "RVR1960", name: "Biblia Reina Valera 1960", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/RVR1960_vid_149.json" },
  { abbr: "NVI", name: "Nueva Versión Internacional - Español", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/NVI_vid_128.json" },
  { abbr: "NTV", name: "Nueva Traducción Viviente", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/NTV_vid_127.json" },
  { abbr: "DHH94I", name: "Biblia Dios Habla Hoy", books: 75, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/DHH94I_vid_52.json" },
  { abbr: "DHHS94", name: "Dios habla Hoy Estándar", books: 75, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/DHHS94_vid_1846.json" },
  { abbr: "LBLA", name: "La Biblia de las Américas", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/LBLA_vid_89.json" },
  { abbr: "NBLA", name: "Nueva Biblia de las Américas", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/NBLA_vid_103.json" },
  { abbr: "RVA2015", name: "Reina Valera Actualizada", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/RVA2015_vid_1782.json" },
  { abbr: "RVC", name: "Reina Valera Contemporánea", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/RVC_vid_146.json" },
  { abbr: "TLA", name: "Traducción en Lenguaje Actual", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/TLA_vid_176.json" },
  { abbr: "TLAI", name: "Traducción en Lenguaje Actual Interconfesional", books: 78, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa/TLAI_vid_178.json" },
  { abbr: "NVI-ES", name: "Nueva Versión Internacional - Castellano", books: 66, lang: "ES", url: "https://mrk214.github.io/snapshots/es___spa___spa_es/NVI_vid_1637.json" },
  { abbr: "ESV", name: "English Standard Version 2016", books: 66, lang: "EN", url: "https://mrk214.github.io/snapshots/en___eng___eng/ESV_vid_59.json" },
  { abbr: "NIV", name: "New International Version", books: 66, lang: "EN", url: "https://mrk214.github.io/snapshots/en___eng___eng/NIV_vid_111.json" },
  { abbr: "NLT", name: "New Living Translation", books: 66, lang: "EN", url: "https://mrk214.github.io/snapshots/en___eng___eng/NLT_vid_116.json" },
  { abbr: "KJV", name: "King James Version", books: 66, lang: "EN", url: "https://mrk214.github.io/snapshots/en___eng___eng/KJV_vid_1.json" },
  { abbr: "NKJV", name: "New King James Version", books: 66, lang: "EN", url: "https://mrk214.github.io/snapshots/en___eng___eng/NKJV_vid_114.json" },
  { abbr: "CSB", name: "Christian Standard Bible", books: 66, lang: "EN", url: "https://mrk214.github.io/snapshots/en___eng___eng/CSB_vid_1713.json" },
  { abbr: "NASB2020", name: "New American Standard Bible - NASB", books: 66, lang: "EN", url: "https://mrk214.github.io/snapshots/en___eng___eng/NASB2020_vid_2692.json" },
  { abbr: "NVI-PT", name: "Nova Versão Internacional 2011", books: 66, lang: "PT", url: "https://mrk214.github.io/snapshots/pt___por___por/NVI_vid_4360.json" },
  { abbr: "A21", name: "Biblia Almeida Século 21", books: 66, lang: "PT", url: "https://mrk214.github.io/snapshots/pt___por___por/A21_vid_2645.json" },
  { abbr: "ARA", name: "Almeida Revista e Atualizada", books: 66, lang: "PT", url: "https://mrk214.github.io/snapshots/pt___por___por/ARA_vid_1608.json" },
  { abbr: "ARC", name: "Almeida Revista e Corrigida", books: 66, lang: "PT", url: "https://mrk214.github.io/snapshots/pt___por___por/ARC_vid_212.json" },
  { abbr: "NAA", name: "Nova Almeida Atualizada", books: 66, lang: "PT", url: "https://mrk214.github.io/snapshots/pt___por___por/NAA_vid_1840.json" },
  { abbr: "NTLH", name: "Nova Tradução na Linguagem de Hoje", books: 66, lang: "PT", url: "https://mrk214.github.io/snapshots/pt___por___por/NTLH_vid_211.json" },
  { abbr: "ARC-PT", name: "Almeida Revista e Corrigida (Portugal)", books: 66, lang: "PT", url: "https://mrk214.github.io/snapshots/pt___por___por_pt/ARC_vid_215.json" }
];

export function isSnapshotBibleInstalled(item, installedList = getAllBibleVersions()) {
  if (!item) return false;
  const targetUrl = (item.url || "").trim();
  const targetAbbr = (item.abbr || "").toUpperCase();
  const targetLang = (item.lang || "").toUpperCase();
  const targetName = (item.name || "").trim().toLowerCase();

  return installedList.some(v => {
    if (v.sourceUrl && targetUrl && v.sourceUrl === targetUrl) return true;
    const vId = (v.id || "").toUpperCase();
    const vTag = (v.tag || "").toUpperCase();
    const vName = (v.name || "").trim().toLowerCase();
    if (vName && targetName && vName === targetName) return true;
    if (vId === targetAbbr && (!targetLang || vTag === targetLang)) return true;
    return false;
  });
}

// Tiempos máximos de las descargas (incluyen leer el cuerpo). Generosos para conexiones lentas: el JSON de una
// Biblia pesa ~7,5 MB, y 120 s equivalen a ~63 KB/s. Sin límite, una red sin salida dejaba la UI esperando para siempre.
export const BIBLE_INDEX_TIMEOUT_MS = 30000;
export const BIBLE_DOWNLOAD_TIMEOUT_MS = 120000;

/**
 * fetch con tiempo máximo. `read(response)` consume el cuerpo dentro del mismo plazo (el AbortController
 * también corta la lectura del cuerpo). Un vencimiento se informa como un Error con `code = "TIMEOUT"`.
 */
export async function fetchWithTimeout(url, timeoutMs, read) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timedOut = false;
  const timer = controller ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : null;
  try {
    const response = await fetch(url, controller ? { signal: controller.signal } : undefined);
    return await read(response);
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(`La descarga superó el tiempo máximo de ${Math.round(timeoutMs / 1000)} s. Revisá la conexión a Internet e intentá de nuevo.`);
      timeoutErr.code = "TIMEOUT";
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchAvailableSnapshotBibles() {
  try {
    const html = await fetchWithTimeout(SNAPSHOTS_INDEX_URL, BIBLE_INDEX_TIMEOUT_MS, async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    });
    const rowRegex = /<tr>\s*<td><code[^>]*>([^<]+)<\/code><\/td>\s*<td>([^<]+)<\/td>\s*<td[^>]*>(?:<strong>)?(\d+)(?:<\/strong>)?<\/td>\s*<td><a href="([^"]+\.json)">json<\/a><\/td>\s*<\/tr>/gi;
    const parsed = [];
    let match;
    while ((match = rowRegex.exec(html)) !== null) {
      const abbr = match[1].trim();
      const name = match[2].trim();
      const books = parseInt(match[3], 10) || 66;
      const url = match[4].trim();
      let lang = "OT";
      if (url.includes("/es___")) lang = "ES";
      else if (url.includes("/en___")) lang = "EN";
      else if (url.includes("/pt___")) lang = "PT";
      parsed.push({ abbr, name, books, lang, url });
    }
    if (parsed.length > 0) {
      return parsed;
    }
  } catch (err) {
    console.warn("No se pudo actualizar el índice online de snapshots, usando catálogo integrado:", err);
  }
  return DEFAULT_SNAPSHOT_BIBLES;
}

export function deleteCustomBible(versionId) {
  ensureCustomBiblesLoaded();
  if (CUSTOM_BIBLES[versionId]) {
    delete CUSTOM_BIBLES[versionId];
    persistBibleDeleted(versionId);
    return true;
  }
  return false;
}

export function parseAndAddCustomBible(jsonData, sourceUrl = '') {
  ensureCustomBiblesLoaded();
  if (!jsonData || !jsonData.books || !Array.isArray(jsonData.books)) {
    throw new Error("El archivo JSON no tiene la estructura de libros bíblicos requerida.");
  }

  const versionId = jsonData.local_abbreviation || `CUSTOM-${Date.now()}`;
  const versionName = jsonData.local_title || jsonData.name || `Biblia (${versionId})`;
  const tag = (jsonData.language && (jsonData.language.iso_639_1 || jsonData.language.iso_639_3) ? (jsonData.language.iso_639_1 || jsonData.language.iso_639_3) : "JSON").toUpperCase();

  const parsedBooks = {};

  jsonData.books.forEach(b => {
    const usfm = (b.book_usfm || b.usfm || b.name || "").toUpperCase();
    if (!usfm) return;

    parsedBooks[usfm] = {
      name: b.name,
      chapters: {}
    };

    if (b.chapters && Array.isArray(b.chapters)) {
      b.chapters.forEach((c, cIdx) => {
        const chapNum = cIdx + 1;
        const verseList = [];

        if (c.items && Array.isArray(c.items)) {
          c.items.forEach(item => {
            if (item.type === 'verse' && item.lines && item.lines.length > 0) {
              const vNum = (item.verse_numbers && item.verse_numbers.length > 0) ? item.verse_numbers[0] : (verseList.length + 1);
              const vText = item.lines.join(' ').trim();
              if (vText) {
                verseList.push({
                  number: vNum,
                  text: vText
                });
              }
            }
          });
        }

        parsedBooks[usfm].chapters[chapNum] = verseList;
      });
    }
  });

  const customBibleObj = {
    id: versionId,
    name: versionName,
    tag: tag,
    sourceUrl: sourceUrl,
    books: parsedBooks
  };

  CUSTOM_BIBLES[versionId] = customBibleObj;
  _deletedIds.delete(versionId);
  persistBibleAdded(customBibleObj);

  return customBibleObj;
}

export async function fetchAndLoadBibleFromUrl(url) {
  const jsonData = await fetchWithTimeout(url, BIBLE_DOWNLOAD_TIMEOUT_MS, async (response) => {
    if (!response.ok) {
      throw new Error(`Error HTTP ${response.status}: No se pudo descargar la Biblia desde la URL especificada.`);
    }
    return response.json();
  });
  return parseAndAddCustomBible(jsonData, url);
}

// Retrieve Verses for any Book & Chapter & Version
export function getChapterVerses(bookId, chapterNum, bibleVersionId = '') {
  ensureCustomBiblesLoaded();
  if (CUSTOM_BIBLES[bibleVersionId]) {
    const custom = CUSTOM_BIBLES[bibleVersionId];
    if (custom.books) {
      const bObj = custom.books[bookId] || Object.values(custom.books).find(b => b.name.toLowerCase() === (bookId || '').toLowerCase());
      if (bObj && bObj.chapters && bObj.chapters[chapterNum]) {
        const verses = bObj.chapters[chapterNum];
        if (verses && verses.length > 0) return verses;
      }
    }
  }

  // Si no se especifica versión o se eliminó, usar la primera Biblia cargada
  const allLoadedKeys = Object.keys(CUSTOM_BIBLES);
  if (allLoadedKeys.length > 0) {
    const firstCustom = CUSTOM_BIBLES[allLoadedKeys[0]];
    if (firstCustom && firstCustom.books && firstCustom.books[bookId] && firstCustom.books[bookId].chapters[chapterNum]) {
      return firstCustom.books[bookId].chapters[chapterNum];
    }
  }

  return [];
}

export function splitVerseText(verseText, maxLines = 2) {
  if (!verseText) return [""];
  if (maxLines <= 0) return [verseText];

  const rawLines = verseText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const formattedLines = [];

  for (const line of rawLines) {
    if (line.length > 60) {
      const parts = line.split(/(?<=[;,\.\?!])\s+/);
      let currentChunk = "";
      for (const part of parts) {
        if ((currentChunk + " " + part).trim().length > 55) {
          if (currentChunk) formattedLines.push(currentChunk.trim());
          currentChunk = part;
        } else {
          currentChunk = (currentChunk + " " + part).trim();
        }
      }
      if (currentChunk) formattedLines.push(currentChunk.trim());
    } else {
      formattedLines.push(line);
    }
  }

  const slideTexts = [];
  for (let i = 0; i < formattedLines.length; i += maxLines) {
    const chunk = formattedLines.slice(i, i + maxLines).join('\n');
    slideTexts.push(chunk);
  }

  return slideTexts.length > 0 ? slideTexts : [verseText];
}
