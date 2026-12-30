import { sync } from './broadcast.js';
import { stripLegacySearchFields } from './deck-search.js';
import { MediaCache } from './media-cache.js';

export const SECTION_DEFINITIONS = [
  { id: 'intro', name: 'Intro', badge: 'badge-intro', icon: 'music', regex: /^\s*\[?(?:intro|introducci[oó]n)\]?:?\s*$/i },
  { id: 'verse', name: 'Verso', badge: 'badge-verse', icon: 'book-open', regex: /^\s*\[?(?:verso|estrofa|vers[ií]culo)\s*(\d*)\]?:?\s*$/i },
  { id: 'prechorus', name: 'Pre-Coro', badge: 'badge-prechorus', icon: 'zap', regex: /^\s*\[?(?:pre-?coro|pre-?chorus)\]?:?\s*$/i },
  { id: 'chorus', name: 'Coro', badge: 'badge-chorus', icon: 'flame', regex: /^\s*\[?(?:coro|chorus)\s*(\d*)\]?:?\s*$/i },
  { id: 'bridge', name: 'Puente', badge: 'badge-bridge', icon: 'git-commit', regex: /^\s*\[?(?:puente|bridge)\s*(\d*)\]?:?\s*$/i },
  { id: 'instrumental', name: 'Instrumental', badge: 'badge-instrumental', icon: 'headphones', regex: /^\s*\[?(?:instrumental|solo)\s*(\d*)\]?:?\s*$/i },
  { id: 'outro', name: 'Final', badge: 'badge-outro', icon: 'flag', regex: /^\s*\[?(?:outro|final|coda)\]?:?\s*$/i },
  { id: 'sermon', name: 'Sermón', badge: 'badge-sermon', icon: 'message-square', regex: /^\s*\[?(?:serm[oó]n|puntos)\]?:?\s*$/i },
  { id: 'lowerthird', name: 'Overlay', badge: 'badge-lowerthird', icon: 'user', regex: /^\s*\[?(?:lower-?third|overlay|tercero|z[oó]calo)\]?:?\s*$/i }
];

export function parseAndSplitText(rawText, splitMode = 'paragraph', maxLines = 0) {
  if (!rawText || !rawText.trim()) return [];

  const paragraphs = rawText.split(/(?:\r?\n\s*){2,}|(?:\r?\n\s*-{3,}\s*\r?\n)/).filter(p => p.trim());

  const groups = paragraphs.map((p, idx) => {
    let textBlock = p.trim();
    let badge = "badge-verse";
    let name = `Estrofa ${idx + 1}`;

    let rawLines = textBlock.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
    if (rawLines.length === 0) return null;

    // 1. Check if first line is an explicit section tag like [Coro], [Verso 2], Coro:, etc.
    const firstLine = rawLines[0];
    let matchedDef = null;

    for (const def of SECTION_DEFINITIONS) {
      if (def.regex.test(firstLine)) {
        matchedDef = def;
        break;
      }
    }

    if (matchedDef) {
      badge = matchedDef.badge;
      const cleanName = firstLine.replace(/[\[\]:]/g, '').trim();
      name = cleanName || matchedDef.name;

      if (rawLines.length > 1) {
        rawLines.shift();
        textBlock = rawLines.join('\n');
      }
    } else {
      // 2. Check if first line starts with an inline prefix e.g. "Coro: Al contemplar..."
      const colonMatch = firstLine.match(/^(?:\[?(intro|verso\s*\d*|estrofa\s*\d*|pre-?coro|coro|chorus|puente|bridge|instrumental|outro|final|serm[oó]n)\]?)\s*:\s*(.+)$/i);
      if (colonMatch) {
        const secTag = colonMatch[1].toLowerCase();
        const remainingFirstLine = colonMatch[2].trim();
        for (const def of SECTION_DEFINITIONS) {
          if (def.regex.test(secTag)) {
            matchedDef = def;
            badge = def.badge;
            name = colonMatch[1].trim();
            rawLines[0] = remainingFirstLine;
            textBlock = rawLines.join('\n');
            break;
          }
        }
      }
    }

    // 3. Fallback heuristic keyword detection if not yet matched
    if (!matchedDef) {
      const lower = textBlock.toLowerCase();
      if (lower.startsWith("coro") || lower.includes("chorus")) {
        badge = "badge-chorus";
        name = "Coro";
      } else if (lower.startsWith("puente") || lower.includes("bridge")) {
        badge = "badge-bridge";
        name = "Puente";
      } else if (lower.startsWith("sermon") || lower.includes("puntos")) {
        badge = "badge-sermon";
        name = "Sermón";
      } else if (lower.startsWith("intro")) {
        badge = "badge-intro";
        name = "Intro";
      } else if (lower.startsWith("outro") || lower.includes("final")) {
        badge = "badge-outro";
        name = "Final";
      } else if (lower.startsWith("overlay") || lower.startsWith("lowerthird") || lower.startsWith("zocalo")) {
        badge = "badge-lowerthird";
        name = "Overlay";
      }
    }

    const isLowerThirdBadge = badge === "badge-lowerthird";
    let slides = [];

    if (splitMode === 'lines') {
      // 1 renglón por filmina
      slides = rawLines.map((lineText, sIdx) => ({
        id: `slide-${Date.now()}-${idx}-${sIdx}-${Math.random().toString(36).substr(2, 4)}`,
        text: lineText,
        isLowerThird: isLowerThirdBadge
      }));
    } else if ((splitMode === 'fixed' || maxLines > 0) && maxLines > 0) {
      // Bloques de N renglones por filmina
      let slideCount = 0;
      for (let i = 0; i < rawLines.length; i += maxLines) {
        const chunk = rawLines.slice(i, i + maxLines).join('\n');
        if (chunk) {
          slides.push({
            id: `slide-${Date.now()}-${idx}-${slideCount++}-${Math.random().toString(36).substr(2, 4)}`,
            text: chunk,
            isLowerThird: isLowerThirdBadge
          });
        }
      }
    } else {
      // Párrafo completo por filmina
      slides = [{
        id: `slide-${Date.now()}-${idx}-0`,
        text: textBlock,
        isLowerThird: isLowerThirdBadge
      }];
    }

    return {
      name,
      badge,
      slides: slides.length > 0 ? slides : [{ id: `slide-${Date.now()}-${idx}-0`, text: textBlock, isLowerThird: isLowerThirdBadge }]
    };
  }).filter(Boolean);

  return groups;
}

export const DEFAULT_DECKS = [
  {
    id: "song-1",
    title: "Cuan Grande Es Él (How Great Thou Art)",
    type: "song",
    category: "Alabanza",
    groups: [
      {
        name: "Estrofa 1",
        badge: "badge-verse",
        slides: [
          { id: "s1-1", text: "Señor mi Dios, al contemplar los cielos,\nel firmamento y las estrellas mil," },
          { id: "s1-2", text: "Al oír tu voz en los potentes truenos,\ny ver el sol en su esplendor brillante." }
        ]
      },
      {
        name: "Coro",
        badge: "badge-chorus",
        slides: [
          { id: "s1-3", text: "¡Mi corazón entona la canción,\nCuán grande es Él! ¡Cuán grande es Él!" },
          { id: "s1-4", text: "¡Mi corazón entona la canción,\nCuán grande es Él! ¡Cuán grande es Él!" }
        ]
      },
      {
        name: "Estrofa 2",
        badge: "badge-verse",
        slides: [
          { id: "s1-5", text: "Al recorrer los montes y los valles,\ny ver las bellas flores al pasar." },
          { id: "s1-6", text: "Al escuchar el canto de las aves,\ny el murmurar del claro manantial." }
        ]
      }
    ]
  },
  {
    id: "song-2",
    title: "Gracia Sublime Es (Amazing Grace)",
    type: "song",
    category: "Adoración",
    groups: [
      {
        name: "Estrofa 1",
        badge: "badge-verse",
        slides: [
          { id: "s2-1", text: "Gracia sublime es, qué dulce sonido\nque salvó a un miserable como yo." },
          { id: "s2-2", text: "Una vez fui perdido, pero ahora fui hallado;\nestaba ciego, pero ahora veo." }
        ]
      },
      {
        name: "Coro",
        badge: "badge-chorus",
        slides: [
          { id: "s2-3", text: "Sublime gracia del Señor,\nque a un pecador salvó." },
          { id: "s2-4", text: "Fui ciego mas hoy veo yo,\nperdido fui mas me halló." }
        ]
      }
    ]
  },
  {
    id: "sermon-1",
    title: "Sermón: Caminando en Esperanza",
    type: "sermon",
    category: "Predicación",
    groups: [
      {
        name: "Título Principal",
        badge: "badge-sermon",
        slides: [
          { id: "s3-1", text: "CAMINANDO EN ESPERANZA\nSerie: Fe en Tiempos de Cambio" }
        ]
      },
      {
        name: "Punto 1: La Promesa",
        badge: "badge-sermon",
        slides: [
          { id: "s3-2", text: "1. La Esperanza no avergüenza\nRomanos 5:5 - El amor de Dios ha sido derramado" },
          { id: "s3-3", text: "«Y la esperanza no avergüenza; porque el amor de Dios ha sido derramado en nuestros corazones»" }
        ]
      }
    ]
  },
  {
    id: "lowerthird-1",
    title: "Overlay Lower Thirds (Terceros Inferiores)",
    type: "lowerthird",
    category: "Overlays Stream",
    groups: [
      {
        name: "Presentadores",
        badge: "badge-lowerthird",
        slides: [
          { id: "lt-1", text: "Pr. Alejandro Morales\nPastor Principal & Conferencista", isLowerThird: true },
          { id: "lt-2", text: "Carolina Herrera\nDirectora de Alabanza", isLowerThird: true }
        ]
      }
    ]
  }
];

export const DEFAULT_TEMPLATES = [
  {
    id: "preset-modern",
    name: "Moderno Centrado",
    category: "Estándar",
    fontFamily: "Inter, sans-serif",
    fontSize: 52,
    letterSpacing: 0,
    lineHeight: 1.25,
    color: "#ffffff",
    textShadow: "0 4px 16px rgba(0,0,0,0.8)",
    textAlign: "center",
    maxLines: 0,
    verticalAlign: "center",
    posY: 50,
    bgColor: "rgba(0, 0, 0, 0.3)",
    padding: 20,
    borderRadius: 8,
    bgImageUrl: ""
  },
  {
    id: "preset-lowerthird",
    name: "Lower Third (Subtítulo Inferior)",
    category: "Transmisión",
    fontFamily: "Outfit, sans-serif",
    fontSize: 36,
    letterSpacing: 1,
    lineHeight: 1.2,
    color: "#ffffff",
    textShadow: "0 2px 8px rgba(0,0,0,0.9)",
    textAlign: "left",
    maxLines: 2,
    verticalAlign: "bottom",
    posY: 80,
    bgColor: "rgba(15, 18, 26, 0.85)",
    padding: 16,
    borderRadius: 8,
    bgImageUrl: ""
  },
  {
    id: "preset-worship",
    name: "Caja Oscura Adoración",
    category: "Adoración",
    fontFamily: "Montserrat, sans-serif",
    fontSize: 48,
    letterSpacing: 2,
    lineHeight: 1.3,
    color: "#f8fafc",
    textShadow: "none",
    textAlign: "center",
    maxLines: 4,
    verticalAlign: "center",
    posY: 50,
    bgColor: "rgba(0, 0, 0, 0.65)",
    padding: 24,
    borderRadius: 12,
    bgImageUrl: ""
  },
  {
    id: "preset-neon",
    name: "Estilo Neón Cyan",
    category: "Jóvenes",
    fontFamily: "Outfit, sans-serif",
    fontSize: 50,
    letterSpacing: 1.5,
    lineHeight: 1.2,
    color: "#38bdf8",
    textShadow: "0 0 20px #0ea5e9, 0 0 40px #0284c7",
    textAlign: "center",
    maxLines: 0,
    verticalAlign: "center",
    posY: 50,
    bgColor: "rgba(13, 15, 21, 0.75)",
    padding: 20,
    borderRadius: 10,
    bgImageUrl: ""
  }
];

export const DEFAULT_SCRIPTURE_TEMPLATES = [
  {
    id: "scripture-modern",
    name: "Versículo Moderno",
    category: "Escrituras",
    fontFamily: "Inter, sans-serif",
    fontSize: 44,
    letterSpacing: 0,
    lineHeight: 1.3,
    color: "#ffffff",
    textShadow: "0 4px 16px rgba(0,0,0,0.85)",
    textAlign: "center",
    maxLines: 0,
    verticalAlign: "center",
    posY: 50,
    bgColor: "rgba(15, 23, 42, 0.55)",
    padding: 24,
    borderRadius: 12,
    bgImageUrl: ""
  },
  {
    id: "scripture-lower",
    name: "Versículo Inferior (Tercios)",
    category: "Escrituras",
    fontFamily: "Outfit, sans-serif",
    fontSize: 34,
    letterSpacing: 0.5,
    lineHeight: 1.25,
    color: "#f8fafc",
    textShadow: "0 2px 10px rgba(0,0,0,0.9)",
    textAlign: "left",
    maxLines: 0,
    verticalAlign: "bottom",
    posY: 82,
    bgColor: "rgba(10, 15, 28, 0.85)",
    padding: 18,
    borderRadius: 10,
    bgImageUrl: ""
  },
  {
    id: "scripture-classic",
    name: "Versículo Clásico",
    category: "Escrituras",
    fontFamily: "Georgia, serif",
    fontSize: 46,
    letterSpacing: 0,
    lineHeight: 1.35,
    color: "#fef3c7",
    textShadow: "0 4px 18px rgba(0,0,0,0.9)",
    textAlign: "center",
    maxLines: 0,
    verticalAlign: "center",
    posY: 50,
    bgColor: "rgba(0, 0, 0, 0.45)",
    padding: 24,
    borderRadius: 8,
    bgImageUrl: ""
  }
];

function isMediaItemImage(itemOrUrl, explicitType = "") {
  if (!itemOrUrl) return false;
  if (typeof itemOrUrl === "object") {
    if (itemOrUrl.isImage === true) return true;
    const u = itemOrUrl.url || itemOrUrl.src || "";
    const n = itemOrUrl.name || "";
    const p = itemOrUrl.filePath || "";
    if (u.startsWith("data:image/")) return true;
    if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|avif|jfif)($|\?)/i.test(u)) return true;
    if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|avif|jfif)$/i.test(n)) return true;
    if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|avif|jfif)$/i.test(p)) return true;
    const t = itemOrUrl.type || explicitType || "";
    if (t.startsWith("image/")) return true;
    return false;
  }
  const urlStr = String(itemOrUrl);
  if (urlStr.startsWith("data:image/") || /\.(png|jpg|jpeg|gif|webp|svg|bmp|avif|jfif)($|\?)/i.test(urlStr)) {
    return true;
  }
  if (explicitType && explicitType.startsWith("image/")) return true;
  return false;
}
const getStorageItem = (key) => (typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null);
const setStorageItem = (key, val) => (typeof localStorage !== 'undefined' ? localStorage.setItem(key, val) : null);

// Hash de 53 bits (cyrb53) para derivar IDs estables a partir de la ruta de un archivo
function hashString53(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

// ID estable de un medio de carpeta física: el mismo archivo conserva su ID aunque salga y vuelva a la biblioteca
function buildPhysicalMediaId(filePathOrUrl) {
  const key = String(filePathOrUrl || '').replace(/\\/g, '/').toLowerCase();
  return "phys-media-" + hashString53(key).toString(36);
}

// Las entradas de la cola no llevan miniatura: la UI la toma de la biblioteca. Así la cola persistida y cada
// difusión a las salidas no cargan imágenes base64 (las salidas solo usan mediaQueue.length).
function stripQueueThumbnails(queue) {
  if (!Array.isArray(queue)) return [];
  return queue.map(entry => {
    if (!entry || typeof entry !== "object" || !("thumbnail" in entry)) return entry;
    const { thumbnail, ...rest } = entry;
    return rest;
  });
}

const DEFAULT_ALERT_CONFIG = {
  position: 'bottom-right',
  opacity: 0.92,
  fontSize: 28,
  defaultDuration: 20,
  showOnVideowall: true
};

const DEFAULT_ALERT_PRESETS = [
  { id: 'preset-kids', label: 'Kids', prefix: 'Kids: ' },
  { id: 'preset-parking', label: 'Estacionamiento', prefix: 'Estacionamiento: ' }
];

const VALID_ALERT_POSITIONS = new Set([
  'bottom-right',
  'bottom-left',
  'top-right',
  'top-left',
  'bottom-banner'
]);

export class Store {
  constructor() {
    // Persistent Decks & Project Items
    const savedDecks = getStorageItem("propresenter_decks");
    this.decks = savedDecks ? JSON.parse(savedDecks) : JSON.parse(JSON.stringify(DEFAULT_DECKS));
    // Versiones anteriores guardaban el índice de búsqueda dentro de cada deck (+78 % de tamaño): desaparece al guardar
    stripLegacySearchFields(this.decks);

    const savedProjectIds = getStorageItem("propresenter_project_deck_ids");
    this.projectDeckIds = savedProjectIds ? JSON.parse(savedProjectIds) : this.decks.map(d => d.id);
    this.activeDeckId = this.projectDeckIds[0] || this.decks[0]?.id || "song-1";

    // Persistent Templates (Songs / Shows)
    const savedTemplates = getStorageItem("propresenter_templates");
    this.templates = savedTemplates ? JSON.parse(savedTemplates) : JSON.parse(JSON.stringify(DEFAULT_TEMPLATES));
    this.activeTemplateId = getStorageItem("propresenter_active_template") || "preset-modern";

    // Persistent Scripture Templates (Independent from Song / Show Templates)
    const savedScriptureTemplates = getStorageItem("propresenter_scripture_templates");
    this.scriptureTemplates = savedScriptureTemplates ? JSON.parse(savedScriptureTemplates) : JSON.parse(JSON.stringify(DEFAULT_SCRIPTURE_TEMPLATES));
    this.activeScriptureTemplateId = getStorageItem("propresenter_active_scripture_template") || this.scriptureTemplates[0]?.id || "scripture-modern";

    // Persistent Media Library & Folders
    const savedMedia = getStorageItem("propresenter_media_library");
    const savedFolders = getStorageItem("propresenter_media_folders");
    const savedPhysicalFolders = getStorageItem("propresenter_physical_media_folders");
    const savedMediaQueue = getStorageItem("propresenter_media_queue");
    const savedStageMainLib = getStorageItem("propresenter_stage_main_library");
    const savedStageSecLib = getStorageItem("propresenter_stage_secondary_library");
    const savedAlertConfig = getStorageItem("propresenter_alert_config");
    const savedAlertPresets = getStorageItem("propresenter_alert_presets");
    let parsedAlertConfig = DEFAULT_ALERT_CONFIG;
    try {
      if (savedAlertConfig) {
        parsedAlertConfig = { ...DEFAULT_ALERT_CONFIG, ...JSON.parse(savedAlertConfig) };
      }
    } catch (_) {}
    let parsedAlertPresets = DEFAULT_ALERT_PRESETS.map((p) => ({ ...p }));
    try {
      if (savedAlertPresets) {
        const arr = JSON.parse(savedAlertPresets);
        if (Array.isArray(arr) && arr.length > 0) parsedAlertPresets = arr;
      }
    } catch (_) {}
    this._alertTimeout = null;

    this.state = {
      // Proyección Live (Sin fondo preseleccionado al abrir: solo se asigna cuando el operador lo selecciona)
      activeVideoUrl: "",
      activeVideoTitle: "",
      activeVideoName: "",
      activeMediaPlayId: 1,
      liveText: "",
      liveSlideImage: "",
      liveSlideNotes: "",
      liveDeckId: null,
      liveSlideId: null,
      liveGroupIndex: null,
      liveSlideIndex: null,
      nextText: "",
      nextSlideImage: "",

      // Master Clear Switches
      isTextCleared: false,
      isMediaCleared: false,
      isOverlayCleared: false,
      forceTransparentBackground: getStorageItem("propresenter_force_transparent_bg") === "true",
      videowallImageMode: ['black', 'sticky', 'blur'].includes(getStorageItem("freepresenter_videowall_image_mode"))
        ? getStorageItem("freepresenter_videowall_image_mode")
        : "sticky",

      // Active Template Object
      activeTemplate: this.templates.find(t => t.id === this.activeTemplateId) || this.templates[0],
      activeScriptureTemplate: this.scriptureTemplates.find(t => t.id === this.activeScriptureTemplateId) || this.scriptureTemplates[0],
      liveContentType: "slide",

      // Media Virtual & Physical Folders
      mediaFolders: savedFolders ? JSON.parse(savedFolders) : ["General", "Anuncios", "Rápidos", "Estribos"],
      physicalMediaFolders: savedPhysicalFolders ? JSON.parse(savedPhysicalFolders) : [],
      mediaLibrary: savedMedia ? JSON.parse(savedMedia) : [
        {
          id: "default-bg-1",
          name: "Space Stars Motion",
          url: "https://assets.mixkit.co/videos/preview/mixkit-stars-in-space-background-1610-large.mp4",
          type: "video/mp4",
          folder: "Rápidos"
        },
        {
          id: "default-bg-2",
          name: "Golden Particles Loop",
          url: "https://assets.mixkit.co/videos/preview/mixkit-abstract-particles-in-the-dark-42998-large.mp4",
          type: "video/mp4",
          folder: "Estribos"
        }
      ],
      mediaQueue: savedMediaQueue ? stripQueueThumbnails(JSON.parse(savedMediaQueue)) : [],

      // Lower Third / Overlay
      lowerThirdText: "",
      lowerThirdSubtext: "",
      isLowerThirdActive: false,

      // Quick Alerts / Avisos Rápidos (capa superior independiente de texto y media)
      activeAlert: null,
      alertConfig: parsedAlertConfig,
      alertPresets: parsedAlertPresets,

      // Transitions Settings (cut | fade)
      textTransition: getStorageItem("propresenter_text_trans") || "fade",
      mediaTransition: getStorageItem("propresenter_media_trans") || "fade",
      fadeDuration: parseInt(getStorageItem("propresenter_fade_duration") || "250"),

      // Audio & Playback Settings for Video
      isMediaAudioMuted: getStorageItem("propresenter_media_audio_muted") === "true",
      mediaAudioVolume: getStorageItem("propresenter_media_audio_volume") !== null ? parseFloat(getStorageItem("propresenter_media_audio_volume")) : 1.0,
      mediaPlaybackRate: 1.0,
      isMediaPaused: false,
      mediaPlaybackCommand: null,

      // Scripture Settings
      scriptureMaxLines: parseInt(getStorageItem("propresenter_scripture_maxlines") || "2"),
      scriptureFont: getStorageItem("propresenter_scripture_font") || "Inter, sans-serif",
      scriptureSplitLong: getStorageItem("propresenter_scripture_split") !== "false",
      scriptureShowRef: getStorageItem("propresenter_scripture_show_ref") !== "false",

      // Stage & Timers
      stageMessage: "",
      timerValue: 600,
      timerRunning: false,
      timerEndsAt: null, // epoch (ms) de fin cuando timerRunning=true; cada ventana calcula el restante localmente

      // Stage Dual Video Player Module (Main Screen + Videowall)
      stageMainLibrary: savedStageMainLib ? JSON.parse(savedStageMainLib) : [],
      stageSecondaryLibrary: savedStageSecLib ? JSON.parse(savedStageSecLib) : [],
      stageMainSelectedId: null,
      stageMainQueue: [],
      stageSecondarySelectedId: null,
      stageActiveQueueIndex: -1,
      stageQueueFinished: false,
      stageMainLoop: getStorageItem("propresenter_stage_main_loop") === "true",
      stageMedia: {
        active: false,
        syncTimestamp: 0,
        mainLoop: getStorageItem("propresenter_stage_main_loop") === "true",
        mainVideo: null,
        secondaryVideo: null
      }
    };

    this.listeners = [];
    this.deletedMediaIds = new Set();

    // Normalizar tipo de imagen/video y restaurar URLs de archivo local o blobs persistentes desde IndexedDB en un solo lote
    const allMediaCollections = [
      this.state.mediaLibrary,
      this.state.stageMainLibrary,
      this.state.stageSecondaryLibrary
    ];
    allMediaCollections.forEach(collection => {
      if (!Array.isArray(collection)) return;
      collection.forEach(item => {
        if (!item) return;
        if (isMediaItemImage(item)) {
          item.isImage = true;
          if (!item.type || item.type.startsWith('video/')) {
            item.type = 'image/png';
          }
        }
      });
    });
    if (typeof window !== 'undefined') {
      this.rehydrateMediaBlobs(allMediaCollections);
    }

    // Provider for new windows requesting current state on launch
    sync.setStateProvider(() => this.getProjectionPayload());
  }

  rehydrateMediaBlobs(collections = []) {
    if (typeof window === 'undefined' || !Array.isArray(collections)) return Promise.resolve(false);
    const pendingBlobPromises = [];
    const blobUrlById = new Map();

    collections.forEach((collection) => {
      if (!Array.isArray(collection)) return;
      collection.forEach((item) => {
        if (!item || typeof item !== 'object') return;
        if (item.url && item.url.startsWith('blob:')) {
          if (item.filePath) {
            item.url = 'file:///' + item.filePath.replace(/\\/g, '/');
          } else if (item.id) {
            if (!blobUrlById.has(item.id)) {
              const p = MediaCache.getBlob(item.id)
                .then((blob) => (blob ? URL.createObjectURL(blob) : null))
                .catch(() => null);
              blobUrlById.set(item.id, p);
            }
            const oldUrl = item.url;
            pendingBlobPromises.push(
              blobUrlById.get(item.id).then((freshUrl) => {
                if (!freshUrl) return false;
                item.url = freshUrl;
                if (this.state.activeVideoUrl === oldUrl) {
                  this.state.activeVideoUrl = freshUrl;
                }
                return true;
              })
            );
          }
        }
      });
    });

    if (pendingBlobPromises.length === 0) return Promise.resolve(false);
    return Promise.all(pendingBlobPromises).then((results) => {
      const changed = results.some(Boolean);
      if (changed) {
        this.notify();
      }
      return changed;
    });
  }

  get activeDeck() {
    return this.decks.find(d => d.id === this.activeDeckId) || this.decks[0];
  }

  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  getProjectionPayload() {
    const {
      mediaLibrary,
      mediaFolders,
      physicalMediaFolders,
      stageMainLibrary,
      stageSecondaryLibrary,
      alertPresets,
      ...projectionState
    } = this.state;
    // Defensa: aunque una entrada traiga miniatura (p. ej. agregada por código externo), no viaja a las salidas
    if (Array.isArray(projectionState.mediaQueue) && projectionState.mediaQueue.some(q => q && q.thumbnail)) {
      projectionState.mediaQueue = stripQueueThumbnails(projectionState.mediaQueue);
    }
    return projectionState;
  }

  /**
   * Notificación completa: proyección + render + persistencia (localStorage y respaldo en disco).
   * Usar tras cambios de datos que deben sobrevivir al cierre de la app.
   */
  notify() {
    this.notifyLive();
    // Persistencia, aislada clave por clave (un error de cuota o de serialización no bloquea el resto).
    this.persistState();
  }

  /**
   * Notificación "en vivo": proyección + render, SIN persistir ni pedir el respaldo en disco.
   * Para cambios continuos de alta frecuencia (arrastre de sliders, scrub de video) donde el valor
   * final se confirma luego con notify(). Mismo aislamiento de errores que notify().
   */
  notifyLive() {
    // 1. Proyección primero: la audiencia/stage no debe esperar al render ni a la persistencia,
    //    ni quedar sin actualizarse si alguno de ellos falla.
    try {
      sync.sendUpdate(this.getProjectionPayload());
    } catch (err) {
      console.error("[Store.notify] Error transmitiendo el estado a Audiencia/Stage:", err);
    }

    // 2. Render del operador y demás suscriptores, aislados entre sí.
    this._runListeners();
  }

  _runListeners() {
    this.listeners.slice().forEach(fn => {
      try {
        fn(this.state, this.decks);
      } catch (err) {
        console.error("[Store.notify] Error en un suscriptor del store:", err);
      }
    });
  }

  persistState() {
    // Persistir en localStorage sin duplicar miniaturas Base64 pesadas (que viven en IndexedDB)
    const stripThumbnails = (lib) => Array.isArray(lib)
      ? lib.map(({ thumbnail, ...rest }) => rest)
      : [];

    const entries = [
      ["propresenter_decks", () => JSON.stringify(this.decks)],
      ["propresenter_media_library", () => JSON.stringify(stripThumbnails(this.state.mediaLibrary))],
      ["propresenter_stage_main_library", () => JSON.stringify(stripThumbnails(this.state.stageMainLibrary))],
      ["propresenter_stage_secondary_library", () => JSON.stringify(stripThumbnails(this.state.stageSecondaryLibrary))],
      ["propresenter_media_folders", () => JSON.stringify(this.state.mediaFolders)],
      ["propresenter_physical_media_folders", () => JSON.stringify(this.state.physicalMediaFolders || [])],
      ["propresenter_media_queue", () => JSON.stringify(stripQueueThumbnails(this.state.mediaQueue))],
      ["propresenter_templates", () => JSON.stringify(this.templates)],
      ["propresenter_active_template", () => this.activeTemplateId],
      ["propresenter_scripture_templates", () => JSON.stringify(this.scriptureTemplates)],
      ["propresenter_active_scripture_template", () => this.activeScriptureTemplateId],
      ["propresenter_text_trans", () => this.state.textTransition],
      ["propresenter_media_trans", () => this.state.mediaTransition],
      ["propresenter_fade_duration", () => this.state.fadeDuration],
      ["propresenter_media_audio_muted", () => String(this.state.isMediaAudioMuted)],
      ["propresenter_media_audio_volume", () => String(this.state.mediaAudioVolume)],
      ["propresenter_force_transparent_bg", () => String(!!this.state.forceTransparentBackground)],
      ["freepresenter_videowall_image_mode", () => this.state.videowallImageMode || "sticky"],
      ["propresenter_stage_main_loop", () => String(!!this.state.stageMainLoop)],
      ["propresenter_alert_config", () => JSON.stringify(this.state.alertConfig || DEFAULT_ALERT_CONFIG)],
      ["propresenter_alert_presets", () => JSON.stringify(this.state.alertPresets || DEFAULT_ALERT_PRESETS)]
    ];

    for (const [key, getValue] of entries) {
      try {
        setStorageItem(key, getValue());
      } catch (err) {
        console.error(`[Store.persistState] No se pudo persistir "${key}":`, err);
      }
    }

    try {
      if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.savePersistentStorageSnapshot === 'function') {
        window.electronAPI.savePersistentStorageSnapshot();
      }
    } catch (err) {
      console.error("[Store.persistState] No se pudo solicitar el respaldo en disco:", err);
    }
  }

  setVideowallImageMode(mode) {
    const normalized = ['black', 'sticky', 'blur'].includes(mode) ? mode : 'sticky';
    this.state.videowallImageMode = normalized;
    setStorageItem("freepresenter_videowall_image_mode", normalized);
    this.notify();
    return this.state.videowallImageMode;
  }

  setForceTransparentBackground(enabled) {
    this.state.forceTransparentBackground = !!enabled;
    setStorageItem("propresenter_force_transparent_bg", String(this.state.forceTransparentBackground));
    this.notify();
    return this.state.forceTransparentBackground;
  }

  toggleForceTransparentBackground() {
    return this.setForceTransparentBackground(!this.state.forceTransparentBackground);
  }

  toggleMediaAudio() {
    this.state.isMediaAudioMuted = !this.state.isMediaAudioMuted;
    setStorageItem("propresenter_media_audio_muted", String(this.state.isMediaAudioMuted));
    this.notify();
    return !this.state.isMediaAudioMuted;
  }

  setMediaAudioMuted(muted) {
    this.state.isMediaAudioMuted = !!muted;
    setStorageItem("propresenter_media_audio_muted", String(this.state.isMediaAudioMuted));
    this.notify();
  }

  // { live: true } = valor intermedio de un arrastre: se actualiza proyección y UI sin persistir todo el store.
  // La clave propia se escribe igual (barato); el cierre del gesto debe llamar sin `live` para confirmar.
  setMediaAudioVolume(volume, { live = false } = {}) {
    const clamped = Math.max(0, Math.min(1, parseFloat(volume) || 0));
    this.state.mediaAudioVolume = clamped;
    setStorageItem("propresenter_media_audio_volume", String(clamped));
    if (live) this.notifyLive(); else this.notify();
  }

  setMediaPlaybackRate(rate, { live = false } = {}) {
    const parsed = parseFloat(rate);
    const clamped = Number.isFinite(parsed)
      ? Math.max(0.25, Math.min(2.0, Math.round(parsed * 100) / 100))
      : 1.0;
    this.state.mediaPlaybackRate = clamped;
    if (live) this.notifyLive(); else this.notify();
  }

  setTextTransition(mode) {
    this.state.textTransition = mode;
    this.notify();
  }

  setMediaTransition(mode) {
    this.state.mediaTransition = mode;
    this.notify();
  }

  setFadeDuration(duration, { live = false } = {}) {
    this.state.fadeDuration = parseInt(duration) || 250;
    if (live) {
      setStorageItem("propresenter_fade_duration", this.state.fadeDuration);
      this.notifyLive();
    } else {
      this.notify();
    }
  }

  setScriptureSettings(settings) {
    if (settings.maxLines !== undefined) this.state.scriptureMaxLines = settings.maxLines;
    if (settings.font !== undefined) {
      this.state.scriptureFont = settings.font;
      if (this.state.activeScriptureTemplate) {
        this.state.activeScriptureTemplate = { ...this.state.activeScriptureTemplate, fontFamily: settings.font };
        const idx = this.scriptureTemplates.findIndex(t => t.id === this.activeScriptureTemplateId);
        if (idx !== -1) {
          this.scriptureTemplates[idx] = { ...this.state.activeScriptureTemplate };
        }
        if (this.state.liveContentType === "scripture") {
          this.state.activeTemplate = { ...this.state.activeScriptureTemplate };
        }
      }
    }
    if (settings.splitLong !== undefined) this.state.scriptureSplitLong = settings.splitLong;
    if (settings.showRef !== undefined) this.state.scriptureShowRef = settings.showRef;

    setStorageItem("propresenter_scripture_maxlines", this.state.scriptureMaxLines);
    setStorageItem("propresenter_scripture_font", this.state.scriptureFont);
    setStorageItem("propresenter_scripture_split", this.state.scriptureSplitLong);
    setStorageItem("propresenter_scripture_show_ref", this.state.scriptureShowRef);

    this.notify();
  }

  buildEffectiveTemplateForSlide(deck, slide = null) {
    const baseTpl = (deck && deck.templateId && (
      this.templates.find(t => t.id === deck.templateId) ||
      (this.scriptureTemplates || []).find(t => t.id === deck.templateId)
    ))
      || this.templates.find(t => t.id === this.activeTemplateId)
      || this.templates[0]
      || DEFAULT_TEMPLATES[0]
      || {};
    const deckStyle = (deck && deck.style) ? deck.style : {};
    const slideStyle = (slide && slide.style) ? slide.style : {};
    const merged = { ...baseTpl, ...deckStyle, ...slideStyle };

    const shadowEnable = merged.shadowEnable !== undefined ? merged.shadowEnable : true;
    const shadowColor = merged.shadowColor || 'rgba(0,0,0,0.9)';
    const shadowBlur = merged.shadowBlur !== undefined ? merged.shadowBlur : 14;
    const shadowOffsetY = merged.shadowOffsetY !== undefined ? merged.shadowOffsetY : 4;
    merged.textShadow = shadowEnable ? `0 ${shadowOffsetY}px ${shadowBlur}px ${shadowColor}` : 'none';

    if (merged.bgBoxEnable !== undefined) {
      if (merged.bgBoxEnable) {
        const hex = (merged.bgBoxColor || '#000000').replace('#', '');
        const r = parseInt(hex.substring(0, 2), 16) || 0;
        const g = parseInt(hex.substring(2, 4), 16) || 0;
        const b = parseInt(hex.substring(4, 6), 16) || 0;
        const a = (merged.bgBoxOpacity !== undefined ? merged.bgBoxOpacity : 40) / 100;
        merged.bgColor = `rgba(${r}, ${g}, ${b}, ${a})`;
        merged.padding = merged.bgBoxPadding !== undefined ? merged.bgBoxPadding : 20;
        merged.borderRadius = merged.bgBoxRadius !== undefined ? merged.bgBoxRadius : 8;
      } else {
        merged.bgColor = 'transparent';
        merged.padding = 0;
        merged.borderRadius = 0;
      }
    }

    if (merged.verticalAlign === 'top') merged.posY = 22;
    else if (merged.verticalAlign === 'bottom') merged.posY = 82;
    else if (merged.verticalAlign === 'center') merged.posY = 50;

    merged.webkitTextStroke = merged.outlineEnable
      ? `${merged.outlineWidth || 2}px ${merged.outlineColor || '#000000'}`
      : 'none';

    return merged;
  }

  setActiveDeck(deckId) {
    this.activeDeckId = deckId;
    // Importante: seleccionar otra canción en el proyecto o biblioteca NO debe alterar
    // el estilo (activeTemplate) de la diapositiva que ya se encuentra proyectándose en vivo.
    this.notify();
  }

  setActiveTemplate(templateId, autoReflow = true) {
    const template = this.templates.find(t => t.id === templateId);
    if (template) {
      this.activeTemplateId = templateId;
      this.state.activeTemplate = { ...template };
      setStorageItem("propresenter_active_template", templateId);

      // Si la plantilla especifica un máximo de renglones (> 0) y autoReflow es activo,
      // re-dividimos automáticamente las filminas excedentes de la presentación activa.
      if (autoReflow && template.maxLines && template.maxLines > 0 && this.activeDeckId) {
        this.reflowDeckSlides(this.activeDeckId, template.maxLines);
      } else {
        this.notify();
      }
    }
  }

  updateActiveTemplateProperties(props) {
    if (!this.state.activeTemplate) return;
    const oldMaxLines = this.state.activeTemplate.maxLines;
    this.state.activeTemplate = { ...this.state.activeTemplate, ...props };
    const idx = this.templates.findIndex(t => t.id === (props.id || this.activeTemplateId));
    if (idx !== -1) {
      this.templates[idx] = { ...this.state.activeTemplate };
    }
    setStorageItem("propresenter_templates", JSON.stringify(this.templates));

    // Si cambió maxLines a un valor > 0, re-dividir filminas excedentes del deck activo
    if (props.maxLines !== undefined && props.maxLines > 0 && props.maxLines !== oldMaxLines && this.activeDeckId) {
      this.reflowDeckSlides(this.activeDeckId, props.maxLines);
      return;
    }

    // Si hay un show proyectándose con esta plantilla, refrescar su estilo efectivo en vivo
    if (this.state.liveContentType === "slide" && this.state.liveDeckId) {
      const liveDeck = this.decks.find(d => d.id === this.state.liveDeckId);
      const targetTplId = props.id || this.activeTemplateId;
      if (liveDeck && (!liveDeck.templateId || liveDeck.templateId === targetTplId)) {
        const activeGroup = liveDeck.groups?.[this.state.liveGroupIndex] || liveDeck.groups?.[0];
        const activeSlide = activeGroup?.slides?.[this.state.liveSlideIndex] || null;
        this.state.activeTemplate = this.buildEffectiveTemplateForSlide(liveDeck, activeSlide);
      }
    }
    this.notify();
  }

  saveTemplate(templateData) {
    const existingIndex = this.templates.findIndex(t => t.id === templateData.id);
    if (existingIndex >= 0) {
      this.templates[existingIndex] = { ...this.templates[existingIndex], ...templateData };
    } else {
      this.templates.push(templateData);
    }
    this.activeTemplateId = templateData.id;
    this.state.activeTemplate = templateData;
    this.notify();
  }

  deleteTemplate(templateId) {
    if (this.templates.length <= 1) {
      alert("Debes conservar al menos una plantilla en la biblioteca.");
      return;
    }
    this.templates = this.templates.filter(t => t.id !== templateId);
    if (this.activeTemplateId === templateId) {
      this.activeTemplateId = this.templates[0].id;
      this.state.activeTemplate = this.templates[0];
    }
    this.notify();
  }

  // =========================================================================
  // TEMPLATES INDEPENDIENTES PARA VERSÍCULOS / ESCRITURAS
  // =========================================================================
  setActiveScriptureTemplate(templateId) {
    const template = this.scriptureTemplates.find(t => t.id === templateId);
    if (!template) return;
    this.activeScriptureTemplateId = templateId;
    this.state.activeScriptureTemplate = { ...template };
    if (template.fontFamily) {
      this.state.scriptureFont = template.fontFamily;
      setStorageItem("propresenter_scripture_font", template.fontFamily);
    }
    setStorageItem("propresenter_active_scripture_template", templateId);
    if (this.state.liveContentType === "scripture" && !this.state.isTextCleared) {
      this.state.activeTemplate = { ...template };
    }
    this.notify();
  }

  updateActiveScriptureTemplateProperties(props) {
    if (!this.state.activeScriptureTemplate) return;
    this.state.activeScriptureTemplate = { ...this.state.activeScriptureTemplate, ...props };
    const idx = this.scriptureTemplates.findIndex(t => t.id === (props.id || this.activeScriptureTemplateId));
    if (idx !== -1) {
      this.scriptureTemplates[idx] = { ...this.state.activeScriptureTemplate };
    }
    if (this.state.activeScriptureTemplate.fontFamily) {
      this.state.scriptureFont = this.state.activeScriptureTemplate.fontFamily;
      setStorageItem("propresenter_scripture_font", this.state.scriptureFont);
    }
    setStorageItem("propresenter_scripture_templates", JSON.stringify(this.scriptureTemplates));
    if (this.state.liveContentType === "scripture") {
      this.state.activeTemplate = { ...this.state.activeScriptureTemplate };
    }
    this.notify();
  }

  saveScriptureTemplate(templateData) {
    const existingIndex = this.scriptureTemplates.findIndex(t => t.id === templateData.id);
    if (existingIndex >= 0) {
      this.scriptureTemplates[existingIndex] = { ...this.scriptureTemplates[existingIndex], ...templateData };
    } else {
      this.scriptureTemplates.push(templateData);
    }
    this.activeScriptureTemplateId = templateData.id;
    this.state.activeScriptureTemplate = { ...templateData };
    if (templateData.fontFamily) {
      this.state.scriptureFont = templateData.fontFamily;
      setStorageItem("propresenter_scripture_font", templateData.fontFamily);
    }
    if (this.state.liveContentType === "scripture") {
      this.state.activeTemplate = { ...templateData };
    }
    this.notify();
  }

  deleteScriptureTemplate(templateId) {
    if (this.scriptureTemplates.length <= 1) {
      return false;
    }
    this.scriptureTemplates = this.scriptureTemplates.filter(t => t.id !== templateId);
    if (this.activeScriptureTemplateId === templateId) {
      this.activeScriptureTemplateId = this.scriptureTemplates[0].id;
      this.state.activeScriptureTemplate = { ...this.scriptureTemplates[0] };
      if (this.state.liveContentType === "scripture") {
        this.state.activeTemplate = { ...this.state.activeScriptureTemplate };
      }
    }
    this.notify();
    return true;
  }

  setLiveScripture(text) {
    // Importante: proyectar un versículo NO debe cambiar ni desactivar el fondo activo (ni de Media ni de Combinación)
    this.state.liveContentType = "scripture";
    this.state.liveText = text;
    this.state.liveSlideImage = "";
    this.state.liveSlideNotes = "";
    this.state.liveSlideId = null;
    this.state.isTextCleared = false;
    const activeScTpl = this.scriptureTemplates.find(t => t.id === this.activeScriptureTemplateId)
      || this.state.activeScriptureTemplate
      || this.scriptureTemplates[0];
    if (activeScTpl) {
      this.state.activeScriptureTemplate = { ...activeScTpl };
      this.state.activeTemplate = { ...activeScTpl };
    }
    this.notify();
  }

  resolveAssignedMedia(assigned) {
    if (!assigned) return null;
    const libItem = (this.state.mediaLibrary || []).find(m =>
      (assigned.id && m.id === assigned.id) || (assigned.url && m.url === assigned.url)
    );
    if (libItem) {
      return {
        id: libItem.id || assigned.id || "",
        url: libItem.url || assigned.url || "",
        name: libItem.name || assigned.name || "Fondo Multimedia",
        type: libItem.type || assigned.type || "",
        thumbnail: libItem.thumbnail || "",
        isOffline: Boolean(libItem.isOffline)
      };
    }
    if (!assigned.url) return null;
    return {
      id: assigned.id || "",
      url: assigned.url,
      name: assigned.name || "Fondo Multimedia",
      type: assigned.type || "",
      thumbnail: "",
      isOffline: false
    };
  }

  resolveDeckAssignedMedia(deck) {
    if (!deck || !deck.assignedMedia) return null;
    return this.resolveAssignedMedia(deck.assignedMedia);
  }

  resolveSlideAssignedMedia(slide) {
    if (!slide || !slide.assignedMedia) return null;
    return this.resolveAssignedMedia(slide.assignedMedia);
  }

  resolveSlideAssignedColumnsMedia(slide) {
    if (!slide || !slide.assignedColumnsMedia) return null;
    return this.resolveAssignedMedia(slide.assignedColumnsMedia);
  }

  _normalizeMediaAssignment(mediaItemOrId) {
    if (!mediaItemOrId) return null;
    let resolved = null;
    if (typeof mediaItemOrId === "string") {
      resolved = (this.state.mediaLibrary || []).find(m => m.id === mediaItemOrId || m.url === mediaItemOrId) || null;
    } else if (typeof mediaItemOrId === "object") {
      const libMatch = (this.state.mediaLibrary || []).find(m =>
        (mediaItemOrId.id && m.id === mediaItemOrId.id) || (mediaItemOrId.url && m.url === mediaItemOrId.url)
      );
      resolved = libMatch || mediaItemOrId;
    }
    if (!resolved || !resolved.url) return null;
    return {
      id: resolved.id || "",
      url: resolved.url,
      name: resolved.name || "Fondo Multimedia",
      type: resolved.type || ""
    };
  }

  assignMediaToDeck(deckId, mediaItemOrId) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck) return null;
    const normalized = this._normalizeMediaAssignment(mediaItemOrId);
    if (!normalized) return null;

    deck.assignedMedia = normalized;
    this.notify();
    return deck.assignedMedia;
  }

  clearDeckAssignedMedia(deckId) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck || !deck.assignedMedia) return false;
    delete deck.assignedMedia;
    this.notify();
    return true;
  }

  assignMediaToSlide(deckId, groupIndex, slideIndex, mediaItemOrId, slot = "main") {
    const deck = this.decks.find(d => d.id === deckId);
    const slide = deck?.groups?.[groupIndex]?.slides?.[slideIndex];
    if (!slide) return null;
    const normalized = this._normalizeMediaAssignment(mediaItemOrId);
    if (!normalized) return null;

    if (slot === "columns") {
      slide.assignedColumnsMedia = normalized;
    } else {
      slide.assignedMedia = normalized;
    }
    this.notify();
    return slot === "columns" ? slide.assignedColumnsMedia : slide.assignedMedia;
  }

  clearSlideAssignedMedia(deckId, groupIndex, slideIndex, slot = "all") {
    const deck = this.decks.find(d => d.id === deckId);
    const slide = deck?.groups?.[groupIndex]?.slides?.[slideIndex];
    if (!slide) return false;

    let changed = false;
    if ((slot === "all" || slot === "main") && slide.assignedMedia) {
      delete slide.assignedMedia;
      changed = true;
    }
    if ((slot === "all" || slot === "columns") && slide.assignedColumnsMedia) {
      delete slide.assignedColumnsMedia;
      changed = true;
    }
    if (!changed) return false;

    this.notify();
    return true;
  }

  _applyDualSlideMediaState(mainMedia, columnsMedia) {
    const prevStage = this.state.stageMedia;
    const isSameDualLive = Boolean(
      prevStage &&
      prevStage.active &&
      !this.state.isMediaCleared &&
      prevStage.mainVideo?.src === mainMedia.url &&
      prevStage.secondaryVideo?.src === columnsMedia.url
    );
    if (isSameDualLive) return;

    const now = Date.now();
    const prevSecSame = Boolean(
      prevStage &&
      prevStage.active &&
      !this.state.isMediaCleared &&
      prevStage.secondaryVideo?.src === columnsMedia.url &&
      prevStage.syncTimestamp
    );
    const mainIsImg = isMediaItemImage(mainMedia, mainMedia.type);
    const secIsImg = isMediaItemImage(columnsMedia, columnsMedia.type);

    this.state.stageQueueFinished = false;
    this.state.isMediaPaused = false;
    this.state.mediaPlaybackRate = 1.0;
    this.state.mediaPlaybackCommand = null;
    this.state.isMediaCleared = false;
    this.state.activeVideoUrl = "";
    this.state.activeVideoName = "";
    this.state.activeVideoTitle = "";
    this.state.activeVideoType = "";
    this.state.activeVideoIsImage = false;
    this.state.mediaQueue = [];

    this.state.stageMedia = {
      active: true,
      source: "slide",
      syncTimestamp: prevSecSame ? prevStage.syncTimestamp : now,
      playInstanceId: now,
      mainLoop: true,
      mainEnded: false,
      queueIndex: -1,
      queueTotal: 0,
      mainVideo: {
        id: mainMedia.id || "",
        src: mainMedia.url,
        name: mainMedia.name || "Fondo Principal",
        type: mainIsImg
          ? ((mainMedia.type && mainMedia.type.startsWith("image/")) ? mainMedia.type : "image/png")
          : (mainMedia.type || "video/mp4"),
        isImage: mainIsImg,
        loop: true
      },
      secondaryVideo: {
        id: columnsMedia.id || "",
        src: columnsMedia.url,
        name: columnsMedia.name || "Fondo Columnas",
        type: secIsImg
          ? ((columnsMedia.type && columnsMedia.type.startsWith("image/")) ? columnsMedia.type : "image/png")
          : (columnsMedia.type || "video/mp4"),
        isImage: secIsImg,
        loop: true
      }
    };
  }

  setLiveSlide(groupIndex, slideIndex) {
    const deck = this.activeDeck;
    if (!deck || !deck.groups[groupIndex]) return;

    const group = deck.groups[groupIndex];
    const slide = group.slides[slideIndex];
    if (!slide) return;

    const prevLiveDeckId = this.state.liveDeckId;
    const wasTextCleared = this.state.isTextCleared;
    const prevLiveContentType = this.state.liveContentType;

    // Prioridad 1: Medios asignados directamente a esta filmina (slide-card):
    //   - Si tiene ambos lados (izquierdo = Principal, derecho = Columnas) -> proyección dual (stageMedia).
    //   - Si tiene un solo fondo asignado (izquierdo o derecho) -> lógica actual en ambas pantallas.
    // Prioridad 2: Medio asignado al show (deck) al ingresar a él.
    // Si ninguno tiene medio asignado, se conserva el medio que ya está proyectándose.
    const rawSlideMain = this.resolveSlideAssignedMedia(slide);
    const rawSlideColumns = this.resolveSlideAssignedColumnsMedia(slide);
    const slideMain = (rawSlideMain && rawSlideMain.url && !rawSlideMain.isOffline) ? rawSlideMain : null;
    const slideColumns = (rawSlideColumns && rawSlideColumns.url && !rawSlideColumns.isOffline) ? rawSlideColumns : null;

    if (slideMain && slideColumns) {
      this._applyDualSlideMediaState(slideMain, slideColumns);
    } else if (slideMain || slideColumns) {
      const singleSlideMedia = slideMain || slideColumns;
      const needsMediaSwitch =
        this.state.activeVideoUrl !== singleSlideMedia.url ||
        this.state.isMediaCleared ||
        Boolean(this.state.stageMedia?.active);
      if (needsMediaSwitch) {
        this._applyActiveVideoState(singleSlideMedia.url, singleSlideMedia.name, singleSlideMedia.type);
      }
    } else {
      const assignedMedia = this.resolveDeckAssignedMedia(deck);
      if (assignedMedia && assignedMedia.url && !assignedMedia.isOffline) {
        const isEnteringDeck = prevLiveDeckId !== deck.id || wasTextCleared || prevLiveContentType !== "slide";
        const needsMediaSwitch =
          this.state.activeVideoUrl !== assignedMedia.url ||
          this.state.isMediaCleared ||
          Boolean(this.state.stageMedia?.active);
        if (isEnteringDeck && needsMediaSwitch) {
          this._applyActiveVideoState(assignedMedia.url, assignedMedia.name, assignedMedia.type);
        }
      }
    }

    if (slide.isLowerThird) {
      const parts = slide.text.split("\n");
      this.state.lowerThirdText = parts[0] || "";
      this.state.lowerThirdSubtext = parts[1] || "";
      this.state.isLowerThirdActive = true;
      this.state.isOverlayCleared = false;
    } else {
      const slideLabel = slide.text || (slide.image ? `${deck.title} — Diapositiva ${slideIndex + 1}` : "");
      this.state.liveContentType = "slide";
      this.state.liveText = slide.image ? (slide.text || slideLabel) : slide.text;
      this.state.liveSlideImage = slide.image || "";
      this.state.liveSlideNotes = slide.notes || "";
      this.state.liveDeckId = deck.id;
      this.state.liveSlideId = slide.id;
      this.state.liveGroupIndex = groupIndex;
      this.state.liveSlideIndex = slideIndex;
      this.state.isTextCleared = false;
      this.state.activeTemplate = this.buildEffectiveTemplateForSlide(deck, slide);

      let nextSlideObj = null;
      if (slideIndex + 1 < group.slides.length) {
        nextSlideObj = group.slides[slideIndex + 1];
      } else if (groupIndex + 1 < deck.groups.length) {
        nextSlideObj = deck.groups[groupIndex + 1].slides[0] || null;
      }
      this.state.nextText = nextSlideObj
        ? (nextSlideObj.text || (nextSlideObj.image ? `Diapositiva siguiente` : ""))
        : "";
      this.state.nextSlideImage = nextSlideObj?.image || "";
    }

    this.notify();
  }

  // Master Clear Functions
  clearAll() {
    this.deactivateStageMedia(false);
    if (this._alertTimeout) {
      clearTimeout(this._alertTimeout);
      this._alertTimeout = null;
    }
    this.state.activeAlert = null;
    this.state.isTextCleared = true;
    this.state.isMediaCleared = true;
    this.state.isOverlayCleared = true;
    this.state.liveSlideId = null;
    this.state.liveSlideImage = "";
    this.state.liveSlideNotes = "";
    this.state.nextSlideImage = "";
    this.state.isLowerThirdActive = false;
    this.state.isMediaPaused = false;
    this.notify();
  }

  // Quick Alerts / Avisos Rápidos (no afectados por clearText ni cambios de slide; solo clearAlert o clearAll/Blackout)
  triggerAlert(rawText, options = {}) {
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text) return null;

    if (this._alertTimeout) {
      clearTimeout(this._alertTimeout);
      this._alertTimeout = null;
    }

    const cfg = this.state.alertConfig || DEFAULT_ALERT_CONFIG;
    const rawDuration = options.durationSec !== undefined ? Number(options.durationSec) : Number(cfg.defaultDuration);
    const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(300, Math.round(rawDuration)) : 0;
    const position = VALID_ALERT_POSITIONS.has(options.position) ? options.position : (VALID_ALERT_POSITIONS.has(cfg.position) ? cfg.position : 'bottom-right');
    const opacityVal = options.opacity !== undefined ? Number(options.opacity) : Number(cfg.opacity);
    const opacity = Number.isFinite(opacityVal) ? Math.max(0.4, Math.min(1, opacityVal)) : 0.92;
    const fontSizeVal = options.fontSize !== undefined ? Number(options.fontSize) : Number(cfg.fontSize);
    const fontSize = Number.isFinite(fontSizeVal) ? Math.max(16, Math.min(54, Math.round(fontSizeVal))) : 28;
    const showOnVideowall = options.showOnVideowall !== undefined ? Boolean(options.showOnVideowall) : cfg.showOnVideowall !== false;

    const now = Date.now();
    const alertId = `alert_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const alertObj = {
      id: alertId,
      text,
      label: typeof options.label === 'string' ? options.label.trim() : '',
      durationSec,
      createdAt: now,
      expiresAt: durationSec > 0 ? now + durationSec * 1000 : null,
      position,
      opacity,
      fontSize,
      showOnVideowall
    };

    this.state.activeAlert = alertObj;
    if (durationSec > 0) {
      this._alertTimeout = setTimeout(() => {
        this._alertTimeout = null;
        if (this.state.activeAlert && this.state.activeAlert.id === alertId) {
          this.clearAlert();
        }
      }, durationSec * 1000);
    }

    this.notifyLive();
    return alertObj;
  }

  clearAlert() {
    if (this._alertTimeout) {
      clearTimeout(this._alertTimeout);
      this._alertTimeout = null;
    }
    if (this.state.activeAlert === null) return false;
    this.state.activeAlert = null;
    this.notifyLive();
    return true;
  }

  updateAlertConfig(partial = {}) {
    const prev = this.state.alertConfig || DEFAULT_ALERT_CONFIG;
    const next = {
      position: VALID_ALERT_POSITIONS.has(partial.position) ? partial.position : prev.position,
      opacity: partial.opacity !== undefined && Number.isFinite(Number(partial.opacity))
        ? Math.max(0.4, Math.min(1, Number(partial.opacity)))
        : prev.opacity,
      fontSize: partial.fontSize !== undefined && Number.isFinite(Number(partial.fontSize))
        ? Math.max(16, Math.min(54, Math.round(Number(partial.fontSize))))
        : prev.fontSize,
      defaultDuration: partial.defaultDuration !== undefined && Number.isFinite(Number(partial.defaultDuration))
        ? Math.max(0, Math.min(300, Math.round(Number(partial.defaultDuration))))
        : prev.defaultDuration,
      showOnVideowall: partial.showOnVideowall !== undefined ? Boolean(partial.showOnVideowall) : prev.showOnVideowall
    };
    this.state.alertConfig = next;
    if (this.state.activeAlert) {
      this.state.activeAlert = {
        ...this.state.activeAlert,
        position: next.position,
        opacity: next.opacity,
        fontSize: next.fontSize,
        showOnVideowall: next.showOnVideowall
      };
    }
    this.notify();
    return next;
  }

  saveAlertPresets(presets) {
    if (!Array.isArray(presets)) return this.state.alertPresets;
    const cleaned = presets
      .filter((p) => p && typeof p.label === 'string' && p.label.trim())
      .map((p, idx) => ({
        id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `preset-${Date.now()}-${idx}`,
        label: p.label.trim(),
        prefix: typeof p.prefix === 'string' ? p.prefix : `${p.label.trim()}: `
      }));
    this.state.alertPresets = cleaned.length > 0 ? cleaned : DEFAULT_ALERT_PRESETS.map((p) => ({ ...p }));
    this.notify();
    return this.state.alertPresets;
  }

  clearText() {
    this.state.isTextCleared = true;
    this.state.liveSlideId = null;
    this.state.liveSlideImage = "";
    this.state.liveSlideNotes = "";
    this.state.nextSlideImage = "";
    this.notify();
  }

  clearMedia() {
    this.deactivateStageMedia(false);
    this.state.isMediaCleared = true;
    this.state.isMediaPaused = false;
    this.notify();
  }

  clearOverlays() {
    this.state.isOverlayCleared = true;
    this.state.isLowerThirdActive = false;
    this.notify();
  }

  clearLowerThird() {
    this.clearOverlays();
  }

  nextSlide() {
    if (this.state.liveGroupIndex === null || this.state.liveSlideIndex === null) {
      this.setLiveSlide(0, 0);
      return;
    }

    const deck = this.activeDeck;
    let gIdx = this.state.liveGroupIndex;
    let sIdx = this.state.liveSlideIndex + 1;

    if (sIdx < deck.groups[gIdx].slides.length) {
      this.setLiveSlide(gIdx, sIdx);
    } else if (gIdx + 1 < deck.groups.length) {
      this.setLiveSlide(gIdx + 1, 0);
    }
  }

  prevSlide() {
    if (this.state.liveGroupIndex === null || this.state.liveSlideIndex === null) return;

    const deck = this.activeDeck;
    let gIdx = this.state.liveGroupIndex;
    let sIdx = this.state.liveSlideIndex - 1;

    if (sIdx >= 0) {
      this.setLiveSlide(gIdx, sIdx);
    } else if (gIdx - 1 >= 0) {
      const prevGroup = deck.groups[gIdx - 1];
      this.setLiveSlide(gIdx - 1, prevGroup.slides.length - 1);
    }
  }

  get projectDecks() {
    const list = [];
    if (Array.isArray(this.projectDeckIds)) {
      this.projectDeckIds.forEach(id => {
        const d = this.decks.find(deck => deck.id === id);
        if (d) list.push(d);
      });
    }
    return list.length > 0 ? list : this.decks;
  }

  addToProject(deckId) {
    if (!this.projectDeckIds.includes(deckId)) {
      this.projectDeckIds.push(deckId);
      setStorageItem("propresenter_project_deck_ids", JSON.stringify(this.projectDeckIds));
      this.notify();
    }
  }

  reorderProjectDecks(sourceDeckId, targetDeckId, insertAfter = false) {
    if (!sourceDeckId || !targetDeckId || sourceDeckId === targetDeckId) return false;
    const fromIdx = this.projectDeckIds.indexOf(sourceDeckId);
    const targetIdx = this.projectDeckIds.indexOf(targetDeckId);
    if (fromIdx === -1 || targetIdx === -1) return false;

    const next = this.projectDeckIds.slice();
    const [moved] = next.splice(fromIdx, 1);
    let newTargetIdx = next.indexOf(targetDeckId);
    if (newTargetIdx === -1) return false;
    if (insertAfter) newTargetIdx += 1;
    next.splice(newTargetIdx, 0, moved);

    this.projectDeckIds = next;
    setStorageItem("propresenter_project_deck_ids", JSON.stringify(this.projectDeckIds));
    this.notify();
    return true;
  }

  updateDeckCategory(deckId, category) {
    const deck = this.decks.find(d => d.id === deckId);
    const cleanCategory = String(category || '').trim();
    if (!deck || !cleanCategory) return false;
    deck.category = cleanCategory;
    const isOverlay = cleanCategory.toLowerCase().includes('overlay') || cleanCategory.toLowerCase().includes('lowerthird');
    if (isOverlay && deck.type !== 'presentation') {
      deck.type = 'lowerthird';
    } else if (deck.type === 'lowerthird' && !isOverlay) {
      deck.type = 'song';
    }
    setStorageItem("propresenter_decks", JSON.stringify(this.decks));
    this.notify();
    return true;
  }

  addManyToProject(deckIds = []) {
    if (!Array.isArray(deckIds) || deckIds.length === 0) return 0;
    let added = 0;
    for (const deckId of deckIds) {
      if (!deckId) continue;
      if (!this.decks.some(d => d.id === deckId)) continue;
      if (!this.projectDeckIds.includes(deckId)) {
        this.projectDeckIds.push(deckId);
        added++;
      }
    }
    if (added > 0) {
      setStorageItem("propresenter_project_deck_ids", JSON.stringify(this.projectDeckIds));
      this.notify();
    }
    return added;
  }

  removeFromProject(deckId) {
    if (this.projectDeckIds.length <= 1) {
      alert("El proyecto debe conservar al menos un elemento.");
      return;
    }
    this.projectDeckIds = this.projectDeckIds.filter(id => id !== deckId);
    setStorageItem("propresenter_project_deck_ids", JSON.stringify(this.projectDeckIds));
    if (this.activeDeckId === deckId) {
      this.activeDeckId = this.projectDeckIds[0] || this.decks[0]?.id;
    }
    this.notify();
  }

  addDeck(deck, options = {}) {
    const { addToProject = true, activate = true } = options;
    this.decks.push(deck);
    if (addToProject && !this.projectDeckIds.includes(deck.id)) {
      this.projectDeckIds.push(deck.id);
      setStorageItem("propresenter_project_deck_ids", JSON.stringify(this.projectDeckIds));
    }
    setStorageItem("propresenter_decks", JSON.stringify(this.decks));
    if (activate) {
      this.activeDeckId = deck.id;
    }
    this.notify();
  }

  reflowDeckSlides(deckId, maxLines) {
    const targetMax = parseInt(maxLines);
    if (!targetMax || targetMax <= 0) return;
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck) return;

    let modified = false;
    deck.groups.forEach((group, gIdx) => {
      const newSlides = [];
      group.slides.forEach((slide, sIdx) => {
        const lines = slide.text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
        if (lines.length > targetMax) {
          modified = true;
          for (let i = 0; i < lines.length; i += targetMax) {
            const chunkLines = lines.slice(i, i + targetMax);
            newSlides.push({
              id: `slide-${Date.now()}-${gIdx}-${sIdx}-${i / targetMax}`,
              text: chunkLines.join('\n'),
              isLowerThird: slide.isLowerThird || false
            });
          }
        } else {
          newSlides.push(slide);
        }
      });
      group.slides = newSlides;
    });

    if (modified) {
      setStorageItem("propresenter_decks", JSON.stringify(this.decks));
      this.notify();
    }
  }

  createNewShow(title, category, rawText, options = {}) {
    const opts = typeof options === 'object' && options !== null ? options : {};
    const splitMode = opts.splitMode || 'paragraph';
    let maxLines = parseInt(opts.maxLines) || 0;
    const targetTemplateId = opts.templateId || this.activeTemplateId;
    const isShowTemplate = this.templates.some(t => t.id === targetTemplateId);
    const targetTemplate = this.templates.find(t => t.id === targetTemplateId)
      || (this.scriptureTemplates || []).find(t => t.id === targetTemplateId);

    if (!opts.preserveBlocks && maxLines <= 0 && targetTemplate && targetTemplate.maxLines > 0) {
      maxLines = targetTemplate.maxLines;
    }

    const groups = parseAndSplitText(rawText, splitMode, maxLines);

    const isOverlayCategory = (category || "").toLowerCase().includes("overlay") || (category || "").toLowerCase().includes("lowerthird");
    const isOverlayType = isOverlayCategory || groups.some(g => g.badge === "badge-lowerthird");

    const newDeck = {
      id: "deck-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      title: title || (isOverlayType ? "Nuevo Overlay Lower Third" : "Nuevo Texto de Proyección"),
      type: isOverlayType ? "lowerthird" : "song",
      category: category || (isOverlayType ? "Overlays Stream" : "Alabanza"),
      templateId: targetTemplateId || (isOverlayType ? "preset-lowerthird" : this.activeTemplateId),
      groups: groups.length > 0 ? groups : [
        {
          name: isOverlayType ? "Presentador" : "Diapositiva 1",
          badge: isOverlayType ? "badge-lowerthird" : "badge-verse",
          slides: [{ id: `slide-${Date.now()}-0`, text: rawText || (isOverlayType ? "Nombre del Presentador\nCargo o Función" : "Texto de diapositiva"), isLowerThird: isOverlayType }]
        }
      ]
    };

    if (isOverlayCategory) {
      newDeck.groups.forEach(g => {
        if (!g.badge || g.badge === "badge-verse") g.badge = "badge-lowerthird";
        g.slides.forEach(s => s.isLowerThird = true);
      });
    }

    this.addDeck(newDeck, {
      addToProject: opts.addToProject !== false,
      activate: opts.activate !== false
    });
    if (targetTemplateId && isShowTemplate && opts.activate !== false) {
      this.setActiveTemplate(targetTemplateId, false);
    }
    return newDeck;
  }

  /**
   * Crea un deck a partir de una presentación importada (PPTX / PPT / PPSX / ODP / PDF).
   * - mode === 'slides' (por defecto): proyecta cada diapositiva tal cual con su diseño original.
   * - mode === 'text': extrae el texto de cada diapositiva como filminas editables con plantilla.
   */
  createPresentationDeck(payload = {}, options = {}) {
    const mode = options.mode === 'text' ? 'text' : 'slides';
    const includeHidden = Boolean(options.includeHidden);
    const category = options.category || 'Presentación';
    const title = (options.title || payload.title || 'Presentación Importada').trim();
    const rawSlides = Array.isArray(payload.slides) ? payload.slides : [];
    const visibleSlides = includeHidden ? rawSlides : rawSlides.filter(s => !s.hidden);
    const slidesSource = visibleSlides.length > 0 ? visibleSlides : rawSlides;

    if (mode === 'text') {
      const blocks = slidesSource
        .map((s, idx) => (s.text || '').trim() || `Diapositiva ${idx + 1}`)
        .filter(Boolean);
      if (payload.assetId && typeof window !== 'undefined' && window.electronAPI?.deletePresentationAssets) {
        window.electronAPI.deletePresentationAssets(payload.assetId).catch(() => { });
      }
      return this.createNewShow(title, category, blocks.join('\n\n'), {
        templateId: options.templateId || this.activeTemplateId,
        splitMode: 'paragraph',
        maxLines: options.maxLines || 0
      });
    }

    const now = Date.now();
    const deckSlides = slidesSource.map((s, idx) => ({
      id: `slide-${now}-${idx}`,
      text: (s.text || '').trim(),
      notes: (s.notes || '').trim(),
      image: s.image || '',
      thumb: s.thumb || s.image || '',
      slideNumber: s.index || (idx + 1)
    }));

    const newDeck = {
      id: `pres-deck-${now}-${Math.random().toString(36).substr(2, 4)}`,
      title,
      type: 'presentation',
      category,
      assetId: payload.assetId || null,
      sourcePath: payload.sourcePath || '',
      sourceName: payload.sourceName || '',
      engine: payload.engine || 'powerpoint',
      aspectWidth: payload.width || 1920,
      aspectHeight: payload.height || 1080,
      groups: [
        {
          name: 'Diapositivas',
          badge: 'badge-sermon',
          slides: deckSlides.length > 0 ? deckSlides : [
            { id: `slide-${now}-0`, text: title, image: '', thumb: '' }
          ]
        }
      ]
    };

    this.addDeck(newDeck);
    return newDeck;
  }

  updateDeckContent(deckId, title, category, rawText, options = {}) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck) return null;

    const opts = typeof options === 'object' && options !== null ? options : {};
    const splitMode = opts.splitMode || 'paragraph';
    let maxLines = parseInt(opts.maxLines) || 0;
    const targetTemplateId = opts.templateId || deck.templateId || this.activeTemplateId;
    const targetTemplate = this.templates.find(t => t.id === targetTemplateId);

    if (maxLines <= 0 && targetTemplate && targetTemplate.maxLines > 0) {
      maxLines = targetTemplate.maxLines;
    }

    const groups = parseAndSplitText(rawText, splitMode, maxLines);
    const isOverlayCategory = (category || "").toLowerCase().includes("overlay") || (category || "").toLowerCase().includes("lowerthird");
    const isOverlayType = isOverlayCategory || groups.some(g => g.badge === "badge-lowerthird");

    deck.title = title || deck.title;
    deck.category = category || deck.category || "Alabanza";
    deck.type = isOverlayType ? "lowerthird" : (deck.type === "lowerthird" ? "lowerthird" : "song");
    deck.templateId = targetTemplateId;
    deck.groups = groups.length > 0 ? groups : [
      {
        name: isOverlayType ? "Presentador" : "Diapositiva 1",
        badge: isOverlayType ? "badge-lowerthird" : "badge-verse",
        slides: [{ id: `slide-${Date.now()}-0`, text: rawText || "Texto de diapositiva", isLowerThird: isOverlayType }]
      }
    ];

    if (isOverlayCategory) {
      deck.groups.forEach(g => {
        if (!g.badge || g.badge === "badge-verse") g.badge = "badge-lowerthird";
        g.slides.forEach(s => s.isLowerThird = true);
      });
    }

    setStorageItem("propresenter_decks", JSON.stringify(this.decks));
    if (this.activeDeckId === deck.id && !this.state.isTextCleared && this.state.liveGroupIndex !== null) {
      const gIdx = Math.min(this.state.liveGroupIndex, deck.groups.length - 1);
      const sIdx = Math.min(this.state.liveSlideIndex || 0, deck.groups[gIdx].slides.length - 1);
      this.setLiveSlide(gIdx, sIdx);
    } else {
      this.notify();
    }
    return deck;
  }

  duplicateDeck(deckId) {
    const source = this.decks.find(d => d.id === deckId);
    if (!source) return;

    const duplicated = JSON.parse(JSON.stringify(source));
    duplicated.id = "deck-" + Date.now() + Math.random().toString(36).substr(2, 4);
    duplicated.title = `${source.title} (Copia)`;

    duplicated.groups.forEach((group, gIdx) => {
      group.slides.forEach((slide, sIdx) => {
        slide.id = `slide-${Date.now()}-${gIdx}-${sIdx}`;
      });
    });

    this.decks.unshift(duplicated);
    this.projectDeckIds.unshift(duplicated.id);
    setStorageItem("propresenter_decks", JSON.stringify(this.decks));
    setStorageItem("propresenter_project_deck_ids", JSON.stringify(this.projectDeckIds));
    this.activeDeckId = duplicated.id;
    this.notify();
    return duplicated;
  }

  updateSlideText(deckId, groupIndex, slideIndex, newText, isTemporary = false) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck || !deck.groups[groupIndex] || !deck.groups[groupIndex].slides[slideIndex]) return;

    const slide = deck.groups[groupIndex].slides[slideIndex];

    if (isTemporary) {
      this.state.liveText = newText;
      this.state.liveSlideId = slide.id;
      this.state.liveGroupIndex = groupIndex;
      this.state.liveSlideIndex = slideIndex;
      this.state.isTextCleared = false;
    } else {
      slide.text = newText;
      if (this.state.liveSlideId === slide.id) {
        this.state.liveText = newText;
      }
    }
    this.notify();
  }

  setGroupSection(deckId, groupIndex, sectionName, sectionBadge) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck || !deck.groups[groupIndex]) return;

    deck.groups[groupIndex].name = sectionName;
    if (sectionBadge) {
      deck.groups[groupIndex].badge = sectionBadge;
      const isLt = sectionBadge === "badge-lowerthird";
      deck.groups[groupIndex].slides.forEach(s => s.isLowerThird = isLt);
      if (isLt && deck.type !== "lowerthird") {
        deck.type = "lowerthird";
      }
    }
    this.notify();
  }

  splitGroupAtSlide(deckId, groupIndex, slideIndex, newSectionName = 'Coro', newSectionBadge = 'badge-chorus') {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck || !deck.groups[groupIndex]) return;

    const group = deck.groups[groupIndex];
    if (slideIndex <= 0 || slideIndex >= group.slides.length) return;

    const remainingSlides = group.slides.splice(slideIndex);
    const isLt = newSectionBadge === "badge-lowerthird";
    remainingSlides.forEach(s => s.isLowerThird = isLt);

    const newGroup = {
      name: newSectionName,
      badge: newSectionBadge,
      slides: remainingSlides
    };

    deck.groups.splice(groupIndex + 1, 0, newGroup);
    this.notify();
  }

  duplicateSlide(deckId, groupIndex, slideIndex) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck || !deck.groups[groupIndex] || !deck.groups[groupIndex].slides[slideIndex]) return;

    const group = deck.groups[groupIndex];
    const sourceSlide = group.slides[slideIndex];
    const duplicatedSlide = {
      id: `slide-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      text: sourceSlide.text,
      isLowerThird: sourceSlide.isLowerThird || false
    };

    group.slides.splice(slideIndex + 1, 0, duplicatedSlide);
    this.notify();
    return duplicatedSlide;
  }

  deleteSlide(deckId, groupIndex, slideIndex) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck || !deck.groups[groupIndex] || !deck.groups[groupIndex].slides[slideIndex]) return;

    const totalSlides = deck.groups.reduce((acc, g) => acc + g.slides.length, 0);
    if (totalSlides <= 1) {
      alert("Debes conservar al menos una diapositiva en la presentación.");
      return;
    }

    const group = deck.groups[groupIndex];
    const deletedSlide = group.slides[slideIndex];
    group.slides.splice(slideIndex, 1);

    if (group.slides.length === 0 && deck.groups.length > 1) {
      deck.groups.splice(groupIndex, 1);
    }

    if (this.state.liveSlideId === deletedSlide.id) {
      this.clearText();
    }
    this.notify();
  }

  addSlideToDeck(deckId, groupIndex = null, text = "Nueva filmina", isLowerThird = false) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck) return null;

    if (!Array.isArray(deck.groups) || deck.groups.length === 0) {
      deck.groups = [{
        name: isLowerThird ? "Presentador" : "Estrofa 1",
        badge: isLowerThird ? "badge-lowerthird" : "badge-verse",
        slides: []
      }];
    }

    let targetGIdx = typeof groupIndex === 'number' && groupIndex >= 0 && groupIndex < deck.groups.length
      ? groupIndex
      : deck.groups.length - 1;

    const group = deck.groups[targetGIdx];
    const newSlide = {
      id: `slide-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      text: text || "Texto de diapositiva",
      isLowerThird: !!isLowerThird || group.badge === "badge-lowerthird" || deck.type === "lowerthird"
    };

    group.slides.push(newSlide);
    this.notify();
    return { groupIndex: targetGIdx, slideIndex: group.slides.length - 1, slide: newSlide };
  }

  moveSlide(deckId, fromGroupIndex, fromSlideIndex, direction) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck || !deck.groups[fromGroupIndex] || !deck.groups[fromGroupIndex].slides[fromSlideIndex]) return false;

    const currentGroup = deck.groups[fromGroupIndex];
    const [slide] = currentGroup.slides.splice(fromSlideIndex, 1);

    if (direction === 'up') {
      if (fromSlideIndex > 0) {
        currentGroup.slides.splice(fromSlideIndex - 1, 0, slide);
      } else if (fromGroupIndex > 0) {
        const prevGroup = deck.groups[fromGroupIndex - 1];
        prevGroup.slides.push(slide);
      } else {
        currentGroup.slides.unshift(slide);
      }
    } else if (direction === 'down') {
      if (fromSlideIndex < currentGroup.slides.length) {
        currentGroup.slides.splice(fromSlideIndex + 1, 0, slide);
      } else if (fromGroupIndex < deck.groups.length - 1) {
        const nextGroup = deck.groups[fromGroupIndex + 1];
        nextGroup.slides.unshift(slide);
      } else {
        currentGroup.slides.push(slide);
      }
    }

    this.notify();
    return true;
  }

  updateDeckStyle(deckId, styleUpdates) {
    const deck = this.decks.find(d => d.id === deckId);
    if (!deck || typeof styleUpdates !== 'object') return;

    deck.style = { ...(deck.style || {}), ...styleUpdates };
    // Limpiar overrides individuales de las claves actualizadas cuando se aplica a toda la canción
    const updatedKeys = Object.keys(styleUpdates);
    if (Array.isArray(deck.groups)) {
      deck.groups.forEach(group => {
        (group.slides || []).forEach(slide => {
          if (slide && slide.style) {
            updatedKeys.forEach(k => {
              delete slide.style[k];
            });
          }
        });
      });
    }
    if (deck.id === this.state.liveDeckId) {
      const activeGroup = deck.groups?.[this.state.liveGroupIndex] || deck.groups?.[0];
      const activeSlide = activeGroup?.slides?.[this.state.liveSlideIndex] || null;
      this.state.activeTemplate = this.buildEffectiveTemplateForSlide(deck, activeSlide);
    }
    this.notify();
    return deck.style;
  }

  setDeckTemplate(deckId, templateId) {
    const deck = this.decks.find(d => d.id === deckId);
    const template = this.templates.find(t => t.id === templateId);
    if (!deck || !template) return false;

    deck.templateId = templateId;
    // Limpiar overrides locales del deck y sus diapositivas para aplicar la plantilla limpia
    deck.style = {};
    if (Array.isArray(deck.groups)) {
      deck.groups.forEach(group => {
        (group.slides || []).forEach(slide => {
          if (slide && slide.style) {
            slide.style = {};
          }
        });
      });
    }

    // Si la plantilla define límite de renglones, re-dividir las filminas de este show si excede
    if (template.maxLines && template.maxLines > 0) {
      const targetMax = parseInt(template.maxLines);
      let modified = false;
      deck.groups.forEach((group, gIdx) => {
        const newSlides = [];
        group.slides.forEach((slide, sIdx) => {
          const lines = (slide.text || '').split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
          if (lines.length > targetMax) {
            modified = true;
            for (let i = 0; i < lines.length; i += targetMax) {
              const chunkLines = lines.slice(i, i + targetMax);
              newSlides.push({
                id: `slide-${Date.now()}-${gIdx}-${sIdx}-${i / targetMax}`,
                text: chunkLines.join('\n'),
                isLowerThird: slide.isLowerThird || false
              });
            }
          } else {
            newSlides.push(slide);
          }
        });
        group.slides = newSlides;
      });
    }

    // Si este show está proyectándose actualmente en vivo, actualizar el activeTemplate proyectado
    if (deck.id === this.state.liveDeckId) {
      const activeGroup = deck.groups?.[this.state.liveGroupIndex] || deck.groups?.[0];
      const activeSlide = activeGroup?.slides?.[this.state.liveSlideIndex] || null;
      this.state.activeTemplate = this.buildEffectiveTemplateForSlide(deck, activeSlide);
    }

    this.notify();
    return true;
  }

  deleteDeck(deckId) {
    if (this.decks.length <= 1) return;
    const target = this.decks.find(d => d.id === deckId);
    this.decks = this.decks.filter(d => d.id !== deckId);
    this.projectDeckIds = this.projectDeckIds.filter(id => id !== deckId);
    setStorageItem("propresenter_decks", JSON.stringify(this.decks));
    setStorageItem("propresenter_project_deck_ids", JSON.stringify(this.projectDeckIds));
    if (this.activeDeckId === deckId) {
      this.activeDeckId = this.projectDeckIds[0] || this.decks[0]?.id;
    }
    if (this.state.liveDeckId === deckId) {
      this.clearText();
    }
    if (target?.assetId && !this.decks.some(d => d.assetId === target.assetId)) {
      if (typeof window !== 'undefined' && window.electronAPI?.deletePresentationAssets) {
        window.electronAPI.deletePresentationAssets(target.assetId).catch(() => { });
      }
    }
    this.notify();
  }

  // Exporta únicamente el estado de carpetas y distribución de medios de la sesión activa
  exportSessionMediaState() {
    const stripThumbs = (list) => Array.isArray(list)
      ? list.map(({ thumbnail, ...rest }) => ({ ...rest }))
      : [];
    return {
      mediaFolders: Array.isArray(this.state.mediaFolders) ? this.state.mediaFolders.slice() : ['General'],
      physicalMediaFolders: Array.isArray(this.state.physicalMediaFolders)
        ? this.state.physicalMediaFolders.map((f) => ({ ...f }))
        : [],
      mediaLibrary: stripThumbs(this.state.mediaLibrary),
      mediaQueue: stripQueueThumbnails(this.state.mediaQueue)
    };
  }

  // Reemplaza únicamente las carpetas y biblioteca de medios al cambiar de sesión (sin tocar decks, templates ni biblias)
  applySessionMediaState(mediaState, { shouldNotify = true } = {}) {
    const safe = mediaState && typeof mediaState === 'object' ? mediaState : {};
    const folders = Array.isArray(safe.mediaFolders) && safe.mediaFolders.length > 0
      ? Array.from(new Set(safe.mediaFolders.filter((f) => typeof f === 'string' && f.trim()).map((f) => f.trim())))
      : ['General'];
    const physFolders = Array.isArray(safe.physicalMediaFolders)
      ? safe.physicalMediaFolders.filter((f) => f && typeof f.path === 'string').map((f) => ({ ...f }))
      : [];
    const library = Array.isArray(safe.mediaLibrary)
      ? safe.mediaLibrary.filter((m) => m && typeof m === 'object').map((item) => {
          const copy = { ...item };
          if (isMediaItemImage(copy)) {
            copy.isImage = true;
            if (!copy.type || copy.type.startsWith('video/')) {
              copy.type = 'image/png';
            }
          }
          if (copy.url && copy.url.startsWith('blob:') && copy.filePath) {
            copy.url = 'file:///' + copy.filePath.replace(/\\/g, '/');
          }
          return copy;
        })
      : [];
    const queue = Array.isArray(safe.mediaQueue) ? stripQueueThumbnails(safe.mediaQueue) : [];

    this.state.mediaFolders = folders;
    this.state.physicalMediaFolders = physFolders;
    this.state.mediaLibrary = library;
    this.state.mediaQueue = queue;

    if (typeof window !== 'undefined') {
      this.rehydrateMediaBlobs([this.state.mediaLibrary, this.state.mediaQueue]);
    }

    if (shouldNotify) {
      this.notify();
    }
  }

  // Virtual Media Folders & Items Management
  addMediaFolder(folderName) {
    const trimmed = typeof folderName === 'string' ? folderName.trim() : '';
    if (!trimmed || trimmed === 'system-combinations' || this.state.mediaFolders.includes(trimmed)) return;
    this.state.mediaFolders.push(trimmed);
    this.notify();
  }

  deleteMediaFolder(folderName) {
    if (!folderName || folderName === 'system-combinations') return false;
    this.state.mediaFolders = this.state.mediaFolders.filter(f => f !== folderName);
    const removedIds = new Set();
    const removedUrls = new Set();
    this.state.mediaLibrary.forEach(item => {
      if (!item.isPhysicalFolderItem && item.folder === folderName) {
        if (item.id) removedIds.add(item.id);
        if (item.url) removedUrls.add(item.url);
        if (typeof item.url === 'string' && item.url.startsWith('blob:')) {
          try { URL.revokeObjectURL(item.url); } catch (e) { }
        }
      }
    });
    this.state.mediaLibrary = this.state.mediaLibrary.filter(item =>
      item.isPhysicalFolderItem || item.folder !== folderName
    );
    if (Array.isArray(this.state.mediaQueue) && (removedIds.size > 0 || removedUrls.size > 0)) {
      this.state.mediaQueue = this.state.mediaQueue.filter(q => !removedIds.has(q.id) && !removedUrls.has(q.url));
    }
    this.notify();
  }

  // Physical Disk Folders Management (Real-Time Sync)
  addPhysicalMediaFolder(folderPath, folderName = "", files = []) {
    if (!folderPath || typeof folderPath !== "string") return null;
    const normalizedPath = folderPath.trim();
    if (!Array.isArray(this.state.physicalMediaFolders)) {
      this.state.physicalMediaFolders = [];
    }

    const derivedName = folderName ? folderName.trim() : (normalizedPath.split(/[\\/]/).filter(Boolean).pop() || normalizedPath);
    let existing = this.state.physicalMediaFolders.find(f => f.path === normalizedPath);
    if (!existing) {
      existing = {
        path: normalizedPath,
        name: derivedName,
        isPhysical: true,
        addedAt: Date.now()
      };
      this.state.physicalMediaFolders.push(existing);
    } else {
      existing.name = derivedName;
    }

    this.syncPhysicalFolderItems(normalizedPath, derivedName, files);
    return existing;
  }

  syncPhysicalFolderItems(folderPath, folderName = "", files = [], shouldNotify = true) {
    if (!folderPath) return;
    const normalizedPath = folderPath.trim();
    const derivedName = folderName ? folderName.trim() : (normalizedPath.split(/[\\/]/).filter(Boolean).pop() || normalizedPath);
    const folderTag = `phys:${normalizedPath}`;

    if (!Array.isArray(this.state.physicalMediaFolders)) {
      this.state.physicalMediaFolders = [];
    }
    const physRecord = this.state.physicalMediaFolders.find(f => f.path === normalizedPath);
    if (physRecord) {
      physRecord.name = derivedName;
    }

    const incomingFiles = Array.isArray(files) ? files : [];
    const incomingUrlSet = new Set(incomingFiles.map(f => f.url || (`file:///${(f.filePath || '').replace(/\\/g, '/')}`)));
    const incomingPathSet = new Set(incomingFiles.map(f => f.filePath).filter(Boolean));

    // Map existing items from this physical folder by url or filePath to preserve IDs and generated thumbnails
    const existingByPathOrUrl = new Map();
    this.state.mediaLibrary.forEach(item => {
      if (item.physicalFolder === normalizedPath || item.physicalFolderPath === normalizedPath || item.folder === folderTag) {
        if (item.filePath) existingByPathOrUrl.set(item.filePath, item);
        if (item.url) existingByPathOrUrl.set(item.url, item);
      }
    });

    // La carpeta se leyó correctamente: ya no está sin conexión
    if (physRecord) delete physRecord.isOffline;
    this.state.mediaLibrary.forEach(item => {
      if (item.isOffline && (item.physicalFolder === normalizedPath || item.physicalFolderPath === normalizedPath || item.folder === folderTag)) {
        delete item.isOffline;
      }
    });

    // Remove items from this physical folder that were deleted on disk
    this.state.mediaLibrary = this.state.mediaLibrary.filter(item => {
      const belongsToFolder = item.physicalFolder === normalizedPath || item.physicalFolderPath === normalizedPath || item.folder === folderTag;
      if (!belongsToFolder) return true;
      const stillExists = (item.filePath && incomingPathSet.has(item.filePath)) || (item.url && incomingUrlSet.has(item.url));
      if (!stillExists && Array.isArray(this.state.mediaQueue)) {
        this.state.mediaQueue = this.state.mediaQueue.filter(q => q.id !== item.id && q.url !== item.url);
      }
      return stillExists;
    });

    // Add any new files added on disk
    incomingFiles.forEach((f, idx) => {
      const fileUrl = f.url || (f.filePath ? `file:///${f.filePath.replace(/\\/g, '/')}` : '');
      const existingItem = (f.filePath && existingByPathOrUrl.get(f.filePath)) || (fileUrl && existingByPathOrUrl.get(fileUrl));
      if (!existingItem && fileUrl) {
        const isImg = (f.type && f.type.startsWith('image/')) || !!(f.name && f.name.match(/\.(png|jpg|jpeg|gif|webp|svg|bmp)$/i));
        let newId = buildPhysicalMediaId(f.filePath || fileUrl);
        if (this.state.mediaLibrary.some(m => m.id === newId)) newId += "-" + idx;
        this.state.mediaLibrary.push({
          id: newId,
          name: f.name || fileUrl.split('/').pop() || "Medio de Disco",
          url: fileUrl,
          filePath: f.filePath || "",
          type: isImg ? "image/png" : (f.type || "video/mp4"),
          isImage: isImg,
          folder: derivedName,
          folderDisplayName: derivedName,
          physicalFolder: normalizedPath,
          physicalFolderPath: normalizedPath,
          isPhysicalFolderItem: true,
          thumbnail: f.thumbnail || ""
        });
      } else if (existingItem) {
        const isImg = isMediaItemImage(existingItem) || isMediaItemImage(f);
        existingItem.isImage = isImg;
        if (isImg) existingItem.type = "image/png";
        existingItem.folder = derivedName;
        existingItem.folderDisplayName = derivedName;
        existingItem.physicalFolder = normalizedPath;
        existingItem.physicalFolderPath = normalizedPath;
        existingItem.isPhysicalFolderItem = true;
      }
    });

    if (shouldNotify) {
      this.notify();
    }
  }

  /**
   * Marca una carpeta física (y sus medios) como disponible o sin conexión, sin tocar la biblioteca ni la cola.
   * Se usa cuando el disco no pudo leerse (unidad desconectada, carpeta renombrada, error transitorio).
   * Devuelve true si hubo un cambio.
   */
  setPhysicalFolderAvailability(folderPath, available, shouldNotify = true) {
    if (!folderPath || typeof folderPath !== "string") return false;
    const normalizedPath = folderPath.trim();
    const folderTag = `phys:${normalizedPath}`;
    const offline = !available;
    let changed = false;

    const physRecord = (this.state.physicalMediaFolders || []).find(f => f.path === normalizedPath);
    if (physRecord && !!physRecord.isOffline !== offline) {
      if (offline) physRecord.isOffline = true; else delete physRecord.isOffline;
      changed = true;
    }
    this.state.mediaLibrary.forEach(item => {
      const belongsToFolder = item.physicalFolder === normalizedPath || item.physicalFolderPath === normalizedPath || item.folder === folderTag;
      if (belongsToFolder && !!item.isOffline !== offline) {
        if (offline) item.isOffline = true; else delete item.isOffline;
        changed = true;
      }
    });

    if (changed && shouldNotify) this.notify();
    return changed;
  }

  removePhysicalMediaFolder(folderPath) {
    if (!folderPath) return;
    const normalizedPath = folderPath.trim();
    const folderTag = `phys:${normalizedPath}`;
    if (Array.isArray(this.state.physicalMediaFolders)) {
      this.state.physicalMediaFolders = this.state.physicalMediaFolders.filter(f => f.path !== normalizedPath);
    }
    this.state.mediaLibrary.forEach(item => {
      const belongsToFolder = item.physicalFolder === normalizedPath ||
        item.physicalFolderPath === normalizedPath ||
        item.folder === folderTag;
      if (belongsToFolder && typeof item.url === 'string' && item.url.startsWith('blob:')) {
        try { URL.revokeObjectURL(item.url); } catch (e) { }
      }
    });
    this.state.mediaLibrary = this.state.mediaLibrary.filter(item =>
      item.physicalFolder !== normalizedPath &&
      item.physicalFolderPath !== normalizedPath &&
      item.folder !== folderTag
    );
    if (Array.isArray(this.state.mediaQueue)) {
      this.state.mediaQueue = this.state.mediaQueue.filter(q =>
        q.folder !== folderTag &&
        q.physicalFolder !== normalizedPath &&
        q.physicalFolderPath !== normalizedPath
      );
    }
    this.notify();
  }

  addMediaItem(name, url, type = "video/mp4", folder = "General", thumbnail = "", filePath = "") {
    const targetFolder = folder ? folder.trim() : "General";
    if (targetFolder && !this.state.mediaFolders.includes(targetFolder)) {
      this.state.mediaFolders.push(targetFolder);
    }
    const isImg = isMediaItemImage({ name, url, type, filePath });
    const newItem = {
      id: "media-" + Date.now() + Math.random().toString(36).substr(2, 4),
      name,
      url,
      filePath: filePath || "",
      type: isImg ? ((type && type.startsWith("image/")) ? type : "image/png") : (type || "video/mp4"),
      isImage: isImg,
      folder: targetFolder || "General",
      thumbnail: thumbnail || ""
    };
    this.state.mediaLibrary.unshift(newItem);
    if (this.deletedMediaIds) this.deletedMediaIds.delete(newItem.id);
    this.notify();
    return newItem;
  }

  addMediaBatch(items) {
    if (!Array.isArray(items) || items.length === 0) return [];

    const added = [];
    items.forEach((item, index) => {
      const targetFolder = item.folder ? item.folder.trim() : "General";
      if (targetFolder && !this.state.mediaFolders.includes(targetFolder)) {
        this.state.mediaFolders.push(targetFolder);
      }
      const isImg = isMediaItemImage(item);
      const newItem = {
        id: item.id || ("media-" + Date.now() + "-" + index + "-" + Math.random().toString(36).substr(2, 4)),
        name: item.name || "Medio sin nombre",
        url: item.url,
        filePath: item.filePath || "",
        type: isImg ? ((item.type && item.type.startsWith("image/")) ? item.type : "image/png") : (item.type || "video/mp4"),
        isImage: isImg,
        duration: typeof item.duration === "number" ? item.duration : 0,
        folder: targetFolder || "General",
        thumbnail: item.thumbnail || ""
      };
      if (this.deletedMediaIds) this.deletedMediaIds.delete(newItem.id);
      this.state.mediaLibrary.unshift(newItem);
      added.push(newItem);
    });

    this.notify();
    return added;
  }

  updateMediaItemThumbnail(itemId, thumbnail) {
    const target = this.state.mediaLibrary.find(m => m.id === itemId);
    if (target && thumbnail && target.thumbnail !== thumbnail) {
      target.thumbnail = thumbnail;
      // Solo refrescar UI sin reescribir todo localStorage por cada miniatura
      this.listeners.forEach(fn => fn(this.state, this.decks));
    }
  }

  // Aplica varias miniaturas de una vez (Map id -> dataUrl) y refresca la UI una sola vez.
  // Como updateMediaItemThumbnail, no persiste ni difunde: las miniaturas viven en IndexedDB y no viajan en la proyección.
  updateMediaItemThumbnailsBatch(thumbById) {
    if (!(thumbById instanceof Map) || thumbById.size === 0) return 0;
    const byId = new Map(this.state.mediaLibrary.map(m => [m.id, m]));
    let changed = 0;
    thumbById.forEach((thumbnail, id) => {
      const target = byId.get(id);
      if (target && thumbnail && target.thumbnail !== thumbnail) {
        target.thumbnail = thumbnail;
        changed++;
      }
    });
    if (changed > 0) this._runListeners();
    return changed;
  }

  hydrateMediaThumbnailsBatch(thumbMap) {
    if (!thumbMap || !(thumbMap instanceof Map) || thumbMap.size === 0) return 0;
    let updatedCount = 0;
    const collections = [
      this.state.mediaLibrary,
      this.state.stageMainLibrary,
      this.state.stageSecondaryLibrary
    ];
    collections.forEach(list => {
      if (!Array.isArray(list)) return;
      list.forEach(item => {
        if (item.thumbnail) return;
        const stableKey = item.filePath || item.url || '';
        const cached = thumbMap.get(item.id) || (stableKey ? thumbMap.get(stableKey) : null);
        if (cached) {
          item.thumbnail = cached;
          updatedCount++;
        }
      });
    });
    if (updatedCount > 0) {
      this.listeners.forEach(fn => fn(this.state, this.decks));
    }
    return updatedCount;
  }

  deleteMediaItem(itemId) {
    const target = this.state.mediaLibrary.find(m => m.id === itemId);
    if (itemId && this.deletedMediaIds) {
      this.deletedMediaIds.add(itemId);
    }
    if (!target) return;

    if (target.url && target.url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(target.url);
      } catch (e) {
        console.warn("Failed to revoke Blob URL:", e);
      }
    }

    try {
      MediaCache.deleteMedia(itemId);
    } catch (e) { }

    this.state.mediaLibrary = this.state.mediaLibrary.filter(m => m.id !== itemId);
    if (Array.isArray(this.state.mediaQueue)) {
      this.state.mediaQueue = this.state.mediaQueue.filter(q => q.id !== itemId && q.url !== target.url);
    }
    this.decks.forEach(d => {
      if (d.assignedMedia && (d.assignedMedia.id === itemId || d.assignedMedia.url === target.url)) {
        delete d.assignedMedia;
      }
      if (Array.isArray(d.groups)) {
        d.groups.forEach(g => {
          if (Array.isArray(g.slides)) {
            g.slides.forEach(s => {
              if (s.assignedMedia && (s.assignedMedia.id === itemId || s.assignedMedia.url === target.url)) {
                delete s.assignedMedia;
              }
              if (s.assignedColumnsMedia && (s.assignedColumnsMedia.id === itemId || s.assignedColumnsMedia.url === target.url)) {
                delete s.assignedColumnsMedia;
              }
            });
          }
        });
      }
    });
    if (this.state.activeVideoUrl === target.url) {
      this.clearMedia();
    }
    this.notify();
  }

  _applyActiveVideoState(url, name = "", type = "") {
    this.deactivateStageMedia(false);
    const libItem = this.state.mediaLibrary.find(m => m.url === url) || null;
    this.state.activeVideoUrl = url;
    this.state.activeVideoName = name || libItem?.name || "Fondo Multimedia";
    this.state.activeVideoTitle = this.state.activeVideoName;
    const isImage = isMediaItemImage(libItem || { name: this.state.activeVideoName, url, type }, type);
    this.state.activeVideoType = isImage
      ? ((type && type.startsWith("image/")) ? type : "image/png")
      : (type || libItem?.type || "video/mp4");
    this.state.activeMediaPlayId = (this.state.activeMediaPlayId || 0) + 1;
    this.state.activeVideoIsImage = !!isImage;
    this.state.backgroundType = isImage ? "image" : "video";
    this.state.isMediaCleared = false;
    this.state.isMediaPaused = false;
    this.state.mediaPlaybackRate = 1.0;
    this.state.mediaPlaybackCommand = null;
  }

  setActiveVideo(url, name = "", type = "") {
    this._applyActiveVideoState(url, name, type);
    this.notify();
  }

  // Media Playback Timeline & Transport Control (Play / Pause / Seek / Restart)
  setMediaPaused(paused) {
    this.state.isMediaPaused = !!paused;
    const cmd = {
      id: "cmd-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      action: this.state.isMediaPaused ? "pause" : "play",
      timestamp: Date.now()
    };
    this.state.mediaPlaybackCommand = cmd;
    sync.sendMediaCommand(cmd);
    this.notify();
    return this.state.isMediaPaused;
  }

  toggleMediaPause() {
    return this.setMediaPaused(!this.state.isMediaPaused);
  }

  seekActiveMedia(timeSeconds, { live = false } = {}) {
    const targetTime = Math.max(0, Number(timeSeconds) || 0);
    const cmd = {
      id: "cmd-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      action: "seek",
      time: targetTime,
      timestamp: Date.now()
    };
    this.state.mediaPlaybackCommand = cmd;
    sync.sendMediaCommand(cmd);
    if (live) this.notifyLive(); else this.notify();
    return targetTime;
  }

  restartActiveMedia() {
    this.state.isMediaPaused = false;
    const cmd = {
      id: "cmd-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      action: "restart",
      time: 0,
      timestamp: Date.now()
    };
    this.state.mediaPlaybackCommand = cmd;
    sync.sendMediaCommand(cmd);
    this.notify();
  }

  // Media Playback Queue Management (Alt+Click / Auto-advance on video end)
  enqueueMedia(itemOrId) {
    if (!Array.isArray(this.state.mediaQueue)) {
      this.state.mediaQueue = [];
    }

    let source = null;
    if (typeof itemOrId === "string") {
      source = this.state.mediaLibrary.find(m => m.id === itemOrId || m.url === itemOrId);
    } else if (itemOrId && typeof itemOrId === "object") {
      source = this.state.mediaLibrary.find(m => (itemOrId.id && m.id === itemOrId.id) || (itemOrId.url && m.url === itemOrId.url)) || itemOrId;
    }

    if (!source || !source.url) return null;

    const queueEntry = {
      queueId: "q-" + Date.now() + "-" + Math.random().toString(36).substr(2, 5),
      id: source.id || "",
      name: source.name || "Elemento Multimedia",
      url: source.url,
      type: source.type || "video/mp4",
      folder: source.folder || "General"
    };

    this.state.mediaQueue.push(queueEntry);
    this.notify();
    return queueEntry;
  }

  removeFromMediaQueue(queueIdOrIndex) {
    if (!Array.isArray(this.state.mediaQueue)) return;
    if (typeof queueIdOrIndex === "number") {
      if (queueIdOrIndex >= 0 && queueIdOrIndex < this.state.mediaQueue.length) {
        this.state.mediaQueue.splice(queueIdOrIndex, 1);
      }
    } else {
      this.state.mediaQueue = this.state.mediaQueue.filter(q => q.queueId !== queueIdOrIndex);
    }
    this.notify();
  }

  moveMediaQueueItem(fromIndex, toIndex) {
    if (!Array.isArray(this.state.mediaQueue)) return;
    if (
      fromIndex < 0 ||
      fromIndex >= this.state.mediaQueue.length ||
      toIndex < 0 ||
      toIndex >= this.state.mediaQueue.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const [moved] = this.state.mediaQueue.splice(fromIndex, 1);
    this.state.mediaQueue.splice(toIndex, 0, moved);
    this.notify();
  }

  clearMediaQueue() {
    this.state.mediaQueue = [];
    this.notify();
  }

  /**
   * true si el medio pertenece a una carpeta física sin conexión (unidad USB/red desconectada). Acepta un ítem de
   * la biblioteca o una entrada de cola (que se resuelve contra la biblioteca por id o URL).
   */
  isMediaEntryOffline(entry) {
    if (!entry) return false;
    if (entry.isOffline) return true;
    const libItem = (this.state.mediaLibrary || []).find(m => (entry.id && m.id === entry.id) || (entry.url && m.url === entry.url));
    return Boolean(libItem && libItem.isOffline);
  }

  advanceMediaQueue() {
    if (!Array.isArray(this.state.mediaQueue) || this.state.mediaQueue.length === 0) {
      return null;
    }
    // Las entradas sin conexión se saltean (y salen de la cola, como si se hubieran reproducido): un archivo
    // inaccesible nunca emite `ended` y dejaría la cola detenida en pleno servicio.
    let nextItem = null;
    let skipped = 0;
    while (this.state.mediaQueue.length > 0) {
      const candidate = this.state.mediaQueue.shift();
      if (candidate && !this.isMediaEntryOffline(candidate)) {
        nextItem = candidate;
        break;
      }
      skipped++;
    }
    if (!nextItem) {
      if (skipped > 0) this.notify();
      return null;
    }
    this.setActiveVideo(nextItem.url, nextItem.name, nextItem.type);
    return nextItem;
  }

  playQueueItemNow(queueId) {
    if (!Array.isArray(this.state.mediaQueue) || this.state.mediaQueue.length === 0) return null;
    const idx = this.state.mediaQueue.findIndex(q => q.queueId === queueId);
    if (idx === -1) return null;
    const [targetItem] = this.state.mediaQueue.splice(idx, 1);
    this.setActiveVideo(targetItem.url, targetItem.name, targetItem.type);
    return targetItem;
  }

  // =========================================================================
  // MÓDULO STAGE: REPRODUCTOR DUAL SINCRONIZADO (PANTALLA PRINCIPAL + VIDEOWALL)
  // =========================================================================

  addStageMediaBatch(targetDock, items) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const isSecondary = targetDock === 'secondary';
    const listKey = isSecondary ? 'stageSecondaryLibrary' : 'stageMainLibrary';
    if (!Array.isArray(this.state[listKey])) {
      this.state[listKey] = [];
    }

    const added = [];
    items.forEach((item, index) => {
      if (!item || !item.url) return;
      // Evitar duplicar por misma ruta o URL dentro del mismo dock
      const existing = this.state[listKey].find(m =>
        (item.filePath && m.filePath === item.filePath) || (item.url && m.url === item.url)
      );
      if (existing) {
        added.push(existing);
        return;
      }
      const isImg = Boolean(
        item.isImage ||
        (item.type && item.type.startsWith('image/')) ||
        (item.url && /\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i.test(item.url))
      );
      const newItem = {
        id: item.id || (`stage-${isSecondary ? 'sec' : 'main'}-${Date.now()}-${index}-${Math.random().toString(36).substr(2, 4)}`),
        name: item.name || (isImg ? "Imagen Stage" : "Video Stage"),
        url: item.url,
        filePath: item.filePath || "",
        type: item.type || (isImg ? "image/png" : "video/mp4"),
        isImage: isImg,
        duration: typeof item.duration === 'number' ? item.duration : 0,
        thumbnail: item.thumbnail || ""
      };
      this.state[listKey].push(newItem);
      added.push(newItem);
    });

    this.notify();
    return added;
  }

  updateStageMediaDuration(targetDock, itemId, durationSeconds) {
    if (typeof durationSeconds !== 'number' || !isFinite(durationSeconds) || durationSeconds <= 0) return false;
    const isSecondary = targetDock === 'secondary';
    const stageList = isSecondary ? this.state.stageSecondaryLibrary : this.state.stageMainLibrary;
    let updated = false;

    [stageList, this.state.mediaLibrary].forEach(list => {
      if (!Array.isArray(list)) return;
      const target = list.find(m => m && m.id === itemId);
      if (target && Math.abs((target.duration || 0) - durationSeconds) > 0.2) {
        target.duration = durationSeconds;
        updated = true;
      }
    });

    return updated;
  }

  deleteStageMediaItem(targetDock, itemId) {
    const isSecondary = targetDock === 'secondary';
    const listKey = isSecondary ? 'stageSecondaryLibrary' : 'stageMainLibrary';
    if (!Array.isArray(this.state[listKey])) return;

    const target = this.state[listKey].find(m => m.id === itemId);
    if (!target) return;

    this.state[listKey] = this.state[listKey].filter(m => m.id !== itemId);

    if (isSecondary) {
      if (this.state.stageSecondarySelectedId === itemId) {
        this.state.stageSecondarySelectedId = null;
      }
    } else {
      if (this.state.stageMainSelectedId === itemId) {
        this.state.stageMainSelectedId = null;
      }
      if (Array.isArray(this.state.stageMainQueue)) {
        this.state.stageMainQueue = this.state.stageMainQueue.filter(id => id !== itemId);
      }
    }

    this.notify();
  }

  getCombinedStagePool(targetDock = 'main') {
    const isSecondary = targetDock === 'secondary';
    const stageList = isSecondary ? (this.state.stageSecondaryLibrary || []) : (this.state.stageMainLibrary || []);
    const mediaList = this.state.mediaLibrary || [];
    const byId = new Map();
    const seenUrls = new Set();
    const seenPaths = new Set();

    // 1. Priorizar siempre los elementos de mediaLibrary (que tienen su carpeta virtual o física real)
    mediaList.forEach(item => {
      if (!item || !item.id) return;
      byId.set(item.id, item);
      if (item.url) seenUrls.add(item.url);
      if (item.filePath) seenPaths.add(item.filePath);
    });

    // 2. Incluir elementos exclusivos de stageList únicamente si no son duplicados de mediaLibrary
    stageList.forEach(item => {
      if (!item || !item.id || byId.has(item.id)) return;
      if ((item.url && seenUrls.has(item.url)) || (item.filePath && seenPaths.has(item.filePath))) {
        return;
      }
      byId.set(item.id, item);
    });

    return Array.from(byId.values());
  }

  selectStageMainVideo(itemId) {
    const exists = this.getCombinedStagePool('main').some(m => m.id === itemId);
    if (!exists) return null;
    // Clic normal: limpia la cola previa y deja ese único video seleccionado
    this.state.stageMainQueue = [];
    this.state.stageMainSelectedId = itemId;
    this.state.stageActiveQueueIndex = -1;
    this.state.stageQueueFinished = false;
    this.notify();
    return itemId;
  }

  _syncLiveStageQueueMeta() {
    if (!this.state.stageMedia || !this.state.stageMedia.active || this.state.stageMedia.source === "slide") {
      return;
    }
    const pool = this.getCombinedStagePool('main');
    const validQueueIds = (this.state.stageMainQueue || []).filter(id => pool.some(m => m.id === id));
    const liveMainId = this.state.stageMedia.mainVideo?.id || null;
    const liveIdx = liveMainId ? validQueueIds.indexOf(liveMainId) : -1;
    this.state.stageActiveQueueIndex = liveIdx;

    const hasPendingQueue = validQueueIds.length > 1 || (validQueueIds.length === 1 && liveIdx === -1);
    const shouldLoopMain = Boolean(this.state.stageMainLoop && !hasPendingQueue);

    this.state.stageMedia = {
      ...this.state.stageMedia,
      queueTotal: validQueueIds.length,
      mainLoop: Boolean(this.state.stageMainLoop),
      mainVideo: this.state.stageMedia.mainVideo
        ? { ...this.state.stageMedia.mainVideo, loop: shouldLoopMain }
        : null
    };
  }

  toggleStageMainQueueItem(itemId) {
    const pool = this.getCombinedStagePool('main');
    const exists = pool.some(m => m.id === itemId);
    if (!exists) return [];

    if (!Array.isArray(this.state.stageMainQueue)) {
      this.state.stageMainQueue = [];
    }

    const isStageLive = Boolean(this.state.stageMedia?.active && this.state.stageMedia.source !== "slide");
    const liveMainId = isStageLive ? (this.state.stageMedia.mainVideo?.id || null) : null;

    // Si había una selección simple previa (o un video en vivo) y la cola estaba vacía, conservar ese primer video como #1 en la cola
    if (this.state.stageMainQueue.length === 0 && (this.state.stageMainSelectedId || liveMainId)) {
      const prevSelectedId = this.state.stageMainSelectedId || liveMainId;
      this.state.stageMainSelectedId = null;
      if (pool.some(m => m.id === prevSelectedId)) {
        this.state.stageMainQueue.push(prevSelectedId);
        if (prevSelectedId === itemId) {
          this.state.stageQueueFinished = false;
          if (isStageLive) {
            this._syncLiveStageQueueMeta();
          } else {
            this.state.stageActiveQueueIndex = -1;
          }
          this.notify();
          return [...this.state.stageMainQueue];
        }
      }
    } else {
      this.state.stageMainSelectedId = null;
    }

    this.state.stageQueueFinished = false;

    const existingIdx = this.state.stageMainQueue.indexOf(itemId);
    if (existingIdx !== -1) {
      // Quitar de la cola y recalcular índices
      this.state.stageMainQueue.splice(existingIdx, 1);
    } else {
      // Agregar al final de la cola
      this.state.stageMainQueue.push(itemId);
    }

    if (isStageLive) {
      this._syncLiveStageQueueMeta();
    } else {
      this.state.stageActiveQueueIndex = -1;
    }

    this.notify();
    return [...this.state.stageMainQueue];
  }

  removeStageMainQueueItemAt(indexOrId) {
    if (!Array.isArray(this.state.stageMainQueue)) return [];
    if (typeof indexOrId === 'number') {
      if (indexOrId >= 0 && indexOrId < this.state.stageMainQueue.length) {
        this.state.stageMainQueue.splice(indexOrId, 1);
      }
    } else {
      const idx = this.state.stageMainQueue.indexOf(indexOrId);
      if (idx !== -1) this.state.stageMainQueue.splice(idx, 1);
    }
    if (this.state.stageMedia?.active && this.state.stageMedia.source !== "slide") {
      this._syncLiveStageQueueMeta();
    } else if (this.state.stageActiveQueueIndex >= this.state.stageMainQueue.length) {
      this.state.stageActiveQueueIndex = Math.max(-1, this.state.stageMainQueue.length - 1);
    }
    this.notify();
    return [...this.state.stageMainQueue];
  }

  playStageQueueIndexNow(targetIndex) {
    if (!Array.isArray(this.state.stageMainQueue) || targetIndex < 0 || targetIndex >= this.state.stageMainQueue.length) {
      return null;
    }
    const mainLib = this.getCombinedStagePool('main');
    const targetId = this.state.stageMainQueue[targetIndex];
    const targetItem = mainLib.find(m => m.id === targetId);
    if (!targetItem) return null;

    this.state.stageActiveQueueIndex = targetIndex;
    this.state.stageQueueFinished = false;
    this.state.isMediaPaused = false;
    this.state.mediaPlaybackCommand = null;

    if (this.state.stageMedia && this.state.stageMedia.active) {
      const nextIsImg = isMediaItemImage(targetItem);
      const isSingleItemLoop = Boolean(this.state.stageMainLoop && this.state.stageMainQueue.length <= 1);
      this.state.stageMedia = {
        ...this.state.stageMedia,
        mainLoop: Boolean(this.state.stageMainLoop),
        mainEnded: false,
        queueIndex: targetIndex,
        queueTotal: this.state.stageMainQueue.length,
        playInstanceId: Date.now(),
        mainVideo: {
          id: targetItem.id,
          src: targetItem.url,
          name: targetItem.name,
          type: nextIsImg ? ((targetItem.type && targetItem.type.startsWith('image/')) ? targetItem.type : 'image/png') : (targetItem.type || 'video/mp4'),
          isImage: nextIsImg,
          loop: isSingleItemLoop
        }
      };
    }

    this.notify();
    return targetItem;
  }

  setStageMainLoop(enabled) {
    this.state.stageMainLoop = Boolean(enabled);
    setStorageItem("propresenter_stage_main_loop", String(this.state.stageMainLoop));

    if (this.state.stageMedia && this.state.stageMedia.active) {
      const mainLib = this.getCombinedStagePool('main');
      const queueIds = (this.state.stageMainQueue || []).filter(id => mainLib.some(m => m.id === id));
      const isSingleVideoLoop = Boolean(this.state.stageMainLoop && queueIds.length <= 1);

      this.state.stageMedia = {
        ...this.state.stageMedia,
        mainLoop: this.state.stageMainLoop,
        mainVideo: this.state.stageMedia.mainVideo
          ? { ...this.state.stageMedia.mainVideo, loop: isSingleVideoLoop }
          : null
      };

      // Si la pantalla principal ya había terminado y el usuario activa Loop, reanudar automáticamente
      if (this.state.stageMainLoop && (this.state.stageQueueFinished || this.state.stageMedia.mainEnded || !this.state.stageMedia.mainVideo)) {
        if (queueIds.length > 0) {
          this.playStageQueueIndexNow(0);
          return this.state.stageMainLoop;
        } else if (this.state.stageMainSelectedId) {
          const selItem = mainLib.find(m => m.id === this.state.stageMainSelectedId);
          if (selItem) {
            const isImg = Boolean(
              selItem.isImage ||
              (selItem.type && selItem.type.startsWith('image/')) ||
              /\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i.test(selItem.url || '')
            );
            this.state.stageQueueFinished = false;
            this.state.stageMedia = {
              ...this.state.stageMedia,
              mainLoop: true,
              mainEnded: false,
              playInstanceId: Date.now(),
              mainVideo: {
                id: selItem.id,
                src: selItem.url,
                name: selItem.name,
                type: selItem.type || (isImg ? 'image/png' : 'video/mp4'),
                isImage: isImg,
                loop: true
              }
            };
          }
        }
      }
    }

    this.notify();
    return this.state.stageMainLoop;
  }

  toggleStageMainLoop() {
    return this.setStageMainLoop(!this.state.stageMainLoop);
  }

  selectStageSecondaryVideo(itemId) {
    const exists = this.getCombinedStagePool('secondary').some(m => m.id === itemId);
    if (!exists) return null;
    this.state.stageSecondarySelectedId = itemId;
    this.notify();
    return itemId;
  }

  clearStageSelections() {
    this.state.stageMainSelectedId = null;
    this.state.stageMainQueue = [];
    this.state.stageSecondarySelectedId = null;
    this.state.stageActiveQueueIndex = -1;
    this.state.stageQueueFinished = false;
    this.notify();
  }

  canDispatchStageMain() {
    const mainLib = this.getCombinedStagePool('main');
    const queue = Array.isArray(this.state.stageMainQueue) ? this.state.stageMainQueue : [];
    return queue.length > 0
      ? queue.some(id => mainLib.some(m => m.id === id))
      : Boolean(this.state.stageMainSelectedId && mainLib.some(m => m.id === this.state.stageMainSelectedId));
  }

  canDispatchStageSecondary() {
    const secLib = this.getCombinedStagePool('secondary');
    return Boolean(
      this.state.stageSecondarySelectedId && secLib.some(m => m.id === this.state.stageSecondarySelectedId)
    );
  }

  canDispatchStage() {
    return this.canDispatchStageMain() && this.canDispatchStageSecondary();
  }

  _buildStageVideoPayload(item, loop) {
    if (!item) return null;
    const isImg = isMediaItemImage(item);
    return {
      id: item.id,
      src: item.url,
      name: item.name,
      type: isImg
        ? ((item.type && item.type.startsWith('image/')) ? item.type : 'image/png')
        : (item.type || 'video/mp4'),
      isImage: isImg,
      loop: Boolean(loop)
    };
  }

  _resetGlobalMediaForStageDispatch() {
    this.state.isMediaPaused = false;
    this.state.mediaPlaybackCommand = null;
    this.state.isMediaCleared = false;

    // Al activar fondos de Combinación, deseleccionar cualquier fondo individual previo de la galería Media
    // para que al volver a Shows no quede ningún video individual seleccionado ni pise la combinación al proyectar letras.
    this.state.activeVideoUrl = "";
    this.state.activeVideoName = "";
    this.state.activeVideoTitle = "";
    this.state.activeVideoType = "";
    this.state.activeVideoIsImage = false;
    this.state.mediaQueue = [];
  }

  _buildCarriedGlobalStageMedia() {
    if (this.state.isMediaCleared || !this.state.activeVideoUrl) return null;
    const url = this.state.activeVideoUrl;
    const rawType = this.state.activeVideoType || '';
    const isImg = Boolean(
      this.state.activeVideoIsImage ||
      rawType.startsWith('image/') ||
      /\.(jpeg|jpg|gif|png|webp|svg|bmp)($|\?)/i.test(url) ||
      url.startsWith('data:image/')
    );
    return {
      id: 'carried-global-media',
      src: url,
      name: this.state.activeVideoName || this.state.activeVideoTitle || 'Fondo actual',
      type: isImg ? (rawType.startsWith('image/') ? rawType : 'image/png') : (rawType || 'video/mp4'),
      isImage: isImg,
      loop: true,
      carriedFromGlobal: true
    };
  }

  dispatchStageMainOnly() {
    if (!this.canDispatchStageMain()) return null;

    const mainLib = this.getCombinedStagePool('main');
    const queueIds = (this.state.stageMainQueue || []).filter(id => mainLib.some(m => m.id === id));

    let firstMainItem = null;
    if (queueIds.length > 0) {
      this.state.stageMainQueue = queueIds;
      this.state.stageActiveQueueIndex = 0;
      firstMainItem = mainLib.find(m => m.id === queueIds[0]) || null;
    } else {
      this.state.stageActiveQueueIndex = -1;
      firstMainItem = mainLib.find(m => m.id === this.state.stageMainSelectedId) || null;
    }
    if (!firstMainItem) return null;

    const now = Date.now();
    const prevStage = (this.state.stageMedia && this.state.stageMedia.active) ? this.state.stageMedia : null;
    const preservedSyncTs = prevStage?.syncTimestamp || now;
    const preservedSecPlayId = prevStage?.secondaryPlayInstanceId || preservedSyncTs;
    // Si no había stageMedia activo pero sí un fondo proyectándose desde Shows, conservarlo en Columnas
    const preservedSecondary = prevStage?.secondaryVideo
      ? { ...prevStage.secondaryVideo }
      : this._buildCarriedGlobalStageMedia();

    this.state.stageQueueFinished = false;
    this._resetGlobalMediaForStageDispatch();

    const isSingleItemLoop = Boolean(this.state.stageMainLoop && queueIds.length <= 1);
    const nextPlayInstanceId = (prevStage?.playInstanceId && now <= prevStage.playInstanceId)
      ? prevStage.playInstanceId + 1
      : now;

    this.state.stageMedia = {
      active: true,
      syncTimestamp: preservedSyncTs,
      playInstanceId: nextPlayInstanceId,
      secondaryPlayInstanceId: preservedSecPlayId,
      mainLoop: Boolean(this.state.stageMainLoop),
      mainEnded: false,
      queueIndex: this.state.stageActiveQueueIndex,
      queueTotal: queueIds.length,
      mainVideo: this._buildStageVideoPayload(firstMainItem, isSingleItemLoop),
      secondaryVideo: preservedSecondary
    };

    this.notify();
    return this.state.stageMedia;
  }

  dispatchStageSecondaryOnly() {
    if (!this.canDispatchStageSecondary()) return null;

    const secLib = this.getCombinedStagePool('secondary');
    const secondaryItem = secLib.find(m => m.id === this.state.stageSecondarySelectedId) || null;
    if (!secondaryItem) return null;

    const now = Date.now();
    const prevStage = (this.state.stageMedia && this.state.stageMedia.active) ? this.state.stageMedia : null;
    const preservedSyncTs = prevStage?.syncTimestamp || now;
    const preservedMainPlayId = prevStage?.playInstanceId || preservedSyncTs;
    // Si no había stageMedia activo pero sí un fondo proyectándose desde Shows, conservarlo en Principal
    const preservedMain = prevStage?.mainVideo
      ? { ...prevStage.mainVideo }
      : this._buildCarriedGlobalStageMedia();
    const nextSecPlayId = (prevStage?.secondaryPlayInstanceId && now <= prevStage.secondaryPlayInstanceId)
      ? prevStage.secondaryPlayInstanceId + 1
      : now;

    this._resetGlobalMediaForStageDispatch();

    this.state.stageMedia = {
      active: true,
      syncTimestamp: preservedSyncTs,
      playInstanceId: preservedMainPlayId,
      secondaryPlayInstanceId: nextSecPlayId,
      mainLoop: prevStage ? Boolean(prevStage.mainLoop) : Boolean(this.state.stageMainLoop),
      mainEnded: prevStage ? Boolean(prevStage.mainEnded) : false,
      queueIndex: prevStage && typeof prevStage.queueIndex === 'number' ? prevStage.queueIndex : -1,
      queueTotal: prevStage && typeof prevStage.queueTotal === 'number' ? prevStage.queueTotal : 0,
      mainVideo: preservedMain,
      secondaryVideo: this._buildStageVideoPayload(secondaryItem, true)
    };

    this.notify();
    return this.state.stageMedia;
  }

  dispatchStageToScreens() {
    if (!this.canDispatchStage()) return null;

    const mainLib = this.getCombinedStagePool('main');
    const secLib = this.getCombinedStagePool('secondary');
    const queueIds = (this.state.stageMainQueue || []).filter(id => mainLib.some(m => m.id === id));

    let firstMainItem = null;
    if (queueIds.length > 0) {
      this.state.stageMainQueue = queueIds;
      this.state.stageActiveQueueIndex = 0;
      firstMainItem = mainLib.find(m => m.id === queueIds[0]) || null;
    } else {
      this.state.stageActiveQueueIndex = -1;
      firstMainItem = mainLib.find(m => m.id === this.state.stageMainSelectedId) || null;
    }

    const secondaryItem = secLib.find(m => m.id === this.state.stageSecondarySelectedId) || null;
    if (!firstMainItem || !secondaryItem) return null;

    const now = Date.now();
    this.state.stageQueueFinished = false;
    this._resetGlobalMediaForStageDispatch();

    const isSingleItemLoop = Boolean(this.state.stageMainLoop && queueIds.length <= 1);

    this.state.stageMedia = {
      active: true,
      syncTimestamp: now,
      playInstanceId: now,
      secondaryPlayInstanceId: now,
      mainLoop: Boolean(this.state.stageMainLoop),
      mainEnded: false,
      queueIndex: this.state.stageActiveQueueIndex,
      queueTotal: queueIds.length,
      mainVideo: this._buildStageVideoPayload(firstMainItem, isSingleItemLoop),
      secondaryVideo: this._buildStageVideoPayload(secondaryItem, true)
    };

    this.notify();
    return this.state.stageMedia;
  }

  advanceStageMainQueue() {
    if (!this.state.stageMedia || !this.state.stageMedia.active) return null;
    if (this.state.stageMedia.source === "slide") return null;

    const mainLib = this.getCombinedStagePool('main');
    const queueIds = (this.state.stageMainQueue || []).filter(id => mainLib.some(m => m.id === id));
    const loopEnabled = Boolean(this.state.stageMainLoop);

    if (queueIds.length > 0) {
      let currentIdx = this.state.stageActiveQueueIndex;
      if (currentIdx < 0 || currentIdx >= queueIds.length) {
        const liveMainId = this.state.stageMedia.mainVideo?.id || null;
        currentIdx = liveMainId ? queueIds.indexOf(liveMainId) : -1;
      }
      let nextIndex = currentIdx >= 0 ? currentIdx + 1 : 0;
      // Saltear los medios sin conexión. Con Loop se da como máximo una vuelta completa: si ninguno está
      // disponible, la cola termina en vez de girar sin fin.
      for (let step = 0; step < queueIds.length; step++) {
        if (nextIndex >= queueIds.length) {
          if (!loopEnabled) break;
          // Si el Loop de Pantalla Principal está activo, reiniciar la cola desde el primer video (#1)
          nextIndex = 0;
        }
        const candidate = mainLib.find(m => m.id === queueIds[nextIndex]);
        if (candidate && !this.isMediaEntryOffline(candidate)) break;
        nextIndex++;
        if (step === queueIds.length - 1) nextIndex = queueIds.length; // ninguno disponible
      }
      if (nextIndex < queueIds.length) {
        const nextItem = mainLib.find(m => m.id === queueIds[nextIndex]);
        if (nextItem) {
          this.state.stageActiveQueueIndex = nextIndex;
          this.state.stageQueueFinished = false;
          this.state.isMediaPaused = false;
          this.state.mediaPlaybackCommand = null;
          // Importante: conservar syncTimestamp y secondaryVideo intactos para que videowall.html NO reinicie su video
          const nextIsImg = isMediaItemImage(nextItem);
          const isSingleItemLoop = Boolean(loopEnabled && queueIds.length <= 1);
          this.state.stageMedia = {
            ...this.state.stageMedia,
            mainLoop: loopEnabled,
            mainEnded: false,
            playInstanceId: Date.now(),
            queueIndex: nextIndex,
            queueTotal: queueIds.length,
            mainVideo: {
              id: nextItem.id,
              src: nextItem.url,
              name: nextItem.name,
              type: nextIsImg ? ((nextItem.type && nextItem.type.startsWith('image/')) ? nextItem.type : 'image/png') : (nextItem.type || 'video/mp4'),
              isImage: nextIsImg,
              loop: isSingleItemLoop
            }
          };
          this.notify();
          return nextItem;
        }
      }
    } else if (loopEnabled && this.state.stageMedia.mainVideo) {
      // Selección simple con Loop activo: mantener reproducción en bucle
      this.state.stageQueueFinished = false;
      this.state.isMediaPaused = false;
      this.state.mediaPlaybackCommand = null;
      this.state.stageMedia = {
        ...this.state.stageMedia,
        mainLoop: true,
        mainEnded: false,
        playInstanceId: Date.now(),
        mainVideo: {
          ...this.state.stageMedia.mainVideo,
          loop: true
        }
      };
      this.notify();
      return this.state.stageMedia.mainVideo;
    }

    // Si era el último video de la cola (o selección simple sin loop), detener limpiamente la pantalla principal y marcar cola como finalizada
    this.state.stageQueueFinished = true;
    this.state.isMediaPaused = false;
    this.state.mediaPlaybackCommand = null;
    this.state.stageMedia = {
      ...this.state.stageMedia,
      mainLoop: loopEnabled,
      mainVideo: null,
      mainEnded: true
    };
    this.notify();
    return null;
  }

  stopStageMedia() {
    if (!this.state.stageMedia?.active) return;
    const cmd = {
      id: "cmd-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      action: "stop",
      timestamp: Date.now()
    };
    this.state.isMediaPaused = false;
    this.state.mediaPlaybackCommand = cmd;
    this.state.stageMedia = {
      ...this.state.stageMedia,
      active: false,
      combinationId: null,
      combinationName: '',
      mainVideo: null,
      secondaryVideo: null
    };
    sync.sendMediaCommand(cmd);
    this.notify();
  }

  deactivateStageMedia(shouldNotify = true) {
    if (this.state.stageMedia && this.state.stageMedia.active) {
      this.state.stageMedia = {
        ...this.state.stageMedia,
        active: false,
        combinationId: null,
        combinationName: '',
        mainVideo: null,
        secondaryVideo: null
      };
      this.state.stageActiveQueueIndex = -1;
      this.state.stageQueueFinished = false;
      if (shouldNotify) {
        this.notify();
      }
    }
  }

  // =========================================================================
  // COMBINACIONES DE VIDEO GUARDABLES (`VideoCombination` -> Proyección / Stage)
  // =========================================================================

  canSaveCurrentCombination() {
    if (this.canDispatchStageMain() || this.canDispatchStageSecondary()) {
      return true;
    }
    const liveStage = this.state.stageMedia;
    return Boolean(
      liveStage &&
      liveStage.active &&
      liveStage.source !== 'slide' &&
      (liveStage.mainVideo?.src || liveStage.secondaryVideo?.src)
    );
  }

  buildCurrentCombinationPayload({ name = '', description = '' } = {}) {
    const mainPool = this.getCombinedStagePool('main');
    const secPool = this.getCombinedStagePool('secondary');
    const items = [];

    const queueIds = (Array.isArray(this.state.stageMainQueue) ? this.state.stageMainQueue : [])
      .filter((id) => mainPool.some((m) => m.id === id));

    if (queueIds.length > 0) {
      queueIds.forEach((mediaId, idx) => {
        const found = mainPool.find((m) => m.id === mediaId);
        if (!found) return;
        const isImg = isMediaItemImage(found);
        items.push({
          id: `citem_main_${idx}_${found.id}`,
          mediaId: found.id,
          target: 'main',
          layer: idx,
          order: idx,
          name: found.name || `Video Principal #${idx + 1}`,
          url: found.url || '',
          filePath: found.filePath || '',
          type: isImg ? ((found.type && found.type.startsWith('image/')) ? found.type : 'image/png') : (found.type || 'video/mp4'),
          isImage: isImg,
          loop: queueIds.length <= 1,
          opacity: 1
        });
      });
    } else if (this.state.stageMainSelectedId) {
      const foundMain = mainPool.find((m) => m.id === this.state.stageMainSelectedId);
      if (foundMain) {
        const isImg = isMediaItemImage(foundMain);
        items.push({
          id: `citem_main_0_${foundMain.id}`,
          mediaId: foundMain.id,
          target: 'main',
          layer: 0,
          order: 0,
          name: foundMain.name || 'Video Principal',
          url: foundMain.url || '',
          filePath: foundMain.filePath || '',
          type: isImg ? ((foundMain.type && foundMain.type.startsWith('image/')) ? foundMain.type : 'image/png') : (foundMain.type || 'video/mp4'),
          isImage: isImg,
          loop: true,
          opacity: 1
        });
      }
    } else if (this.state.stageMedia?.active && this.state.stageMedia.mainVideo?.src) {
      const mv = this.state.stageMedia.mainVideo;
      const matched = mainPool.find((m) => (mv.id && m.id === mv.id) || m.url === mv.src);
      items.push({
        id: `citem_main_0_${mv.id || 'live'}`,
        mediaId: matched?.id || mv.id || 'live-main',
        target: 'main',
        layer: 0,
        order: 0,
        name: mv.name || matched?.name || 'Video Principal',
        url: mv.src,
        filePath: matched?.filePath || '',
        type: mv.type || (mv.isImage ? 'image/png' : 'video/mp4'),
        isImage: Boolean(mv.isImage),
        loop: true,
        opacity: Number.isFinite(Number(mv.opacity)) ? Number(mv.opacity) : 1
      });
    }

    if (this.state.stageSecondarySelectedId) {
      const foundSec = secPool.find((m) => m.id === this.state.stageSecondarySelectedId);
      if (foundSec) {
        const isImg = isMediaItemImage(foundSec);
        items.push({
          id: `citem_sec_0_${foundSec.id}`,
          mediaId: foundSec.id,
          target: 'secondary',
          layer: 0,
          order: 0,
          name: foundSec.name || 'Video Columnas',
          url: foundSec.url || '',
          filePath: foundSec.filePath || '',
          type: isImg ? ((foundSec.type && foundSec.type.startsWith('image/')) ? foundSec.type : 'image/png') : (foundSec.type || 'video/mp4'),
          isImage: isImg,
          loop: true,
          opacity: 1
        });
      }
    } else if (this.state.stageMedia?.active && this.state.stageMedia.secondaryVideo?.src) {
      const sv = this.state.stageMedia.secondaryVideo;
      const matched = secPool.find((m) => (sv.id && m.id === sv.id) || m.url === sv.src);
      items.push({
        id: `citem_sec_0_${sv.id || 'live'}`,
        mediaId: matched?.id || sv.id || 'live-secondary',
        target: 'secondary',
        layer: 0,
        order: 0,
        name: sv.name || matched?.name || 'Video Columnas',
        url: sv.src,
        filePath: matched?.filePath || '',
        type: sv.type || (sv.isImage ? 'image/png' : 'video/mp4'),
        isImage: Boolean(sv.isImage),
        loop: sv.loop !== false,
        opacity: Number.isFinite(Number(sv.opacity)) ? Number(sv.opacity) : 1
      });
    }

    const hasMain = items.some((it) => it.target !== 'secondary');
    const hasSec = items.some((it) => it.target === 'secondary');

    return {
      name: typeof name === 'string' ? name.trim() : '',
      description: typeof description === 'string' ? description.trim() : '',
      folderId: 'system-combinations',
      items,
      playbackSettings: {
        loop: true,
        syncStart: true,
        transition: this.state.mediaTransition === 'cut' ? 'cut' : 'fade',
        fadeDuration: Number(this.state.fadeDuration) || 250,
        opacity: 1,
        routing: {
          audience: hasMain,
          videowall: hasSec,
          stageDisplay: true
        }
      }
    };
  }

  isCombinationItemMissing(item) {
    if (!item || typeof item !== 'object') return true;
    if (item.missing === true) return true;
    if (item.mediaId && this.deletedMediaIds && this.deletedMediaIds.has(item.mediaId)) {
      return true;
    }
    const libMatch = (this.state.mediaLibrary || []).find(
      (m) => (item.mediaId && m.id === item.mediaId) || (item.url && m.url === item.url)
    );
    if (libMatch && libMatch.isOffline) return true;
    const effectiveUrl = libMatch?.url || item.url || '';
    if (!effectiveUrl) return true;
    return false;
  }

  inspectCombinationIntegrity(combination) {
    const rawItems = Array.isArray(combination?.items) ? combination.items : [];
    const resolvedItems = rawItems.map((item, idx) => {
      const target = item.target === 'secondary' ? 'secondary' : 'main';
      const libMatch = (this.state.mediaLibrary || []).find(
        (m) => (item.mediaId && m.id === item.mediaId) || (item.url && m.url === item.url)
      );
      const missing = this.isCombinationItemMissing(item);
      const url = libMatch?.url || item.url || '';
      const filePath = libMatch?.filePath || item.filePath || '';
      const name = libMatch?.name || item.name || `Medio ${idx + 1}`;
      const type = libMatch?.type || item.type || (item.isImage ? 'image/png' : 'video/mp4');
      const isImage = isMediaItemImage({ name, url, filePath, type, isImage: item.isImage }, type);

      return {
        ...item,
        id: item.mediaId || item.id || `comb-media-${idx}`,
        mediaId: item.mediaId || item.id || `comb-media-${idx}`,
        target,
        order: Number.isFinite(Number(item.order)) ? Number(item.order) : idx,
        layer: Number.isFinite(Number(item.layer)) ? Number(item.layer) : idx,
        name,
        url,
        filePath,
        type: isImage ? (type.startsWith('image/') ? type : 'image/png') : (type || 'video/mp4'),
        isImage,
        thumbnail: libMatch?.thumbnail || item.thumbnail || '',
        missing
      };
    });

    const validMainItems = resolvedItems
      .filter((it) => it.target !== 'secondary' && !it.missing)
      .sort((a, b) => (a.order - b.order) || (a.layer - b.layer));
    const validSecondaryItems = resolvedItems
      .filter((it) => it.target === 'secondary' && !it.missing)
      .sort((a, b) => (a.order - b.order) || (a.layer - b.layer));
    const missingItems = resolvedItems
      .filter((it) => it.missing)
      .map((it) => ({ id: it.id, mediaId: it.mediaId, name: it.name, target: it.target }));

    return {
      items: resolvedItems,
      validMainItems,
      validSecondaryItems,
      missingItems,
      hasMissingMedia: missingItems.length > 0,
      isPlayable: validMainItems.length > 0 || validSecondaryItems.length > 0
    };
  }

  _hydrateCombinationItemsToStagePools(validMainItems, validSecondaryItems) {
    if (!Array.isArray(this.state.stageMainLibrary)) this.state.stageMainLibrary = [];
    if (!Array.isArray(this.state.stageSecondaryLibrary)) this.state.stageSecondaryLibrary = [];

    const upsertIntoPool = (poolList, item) => {
      const existing = poolList.find((m) => m && m.id === item.mediaId);
      if (existing) {
        existing.name = item.name;
        existing.url = item.url;
        if (item.filePath) existing.filePath = item.filePath;
        existing.type = item.type;
        existing.isImage = Boolean(item.isImage);
        if (item.thumbnail && !existing.thumbnail) existing.thumbnail = item.thumbnail;
        return;
      }
      poolList.push({
        id: item.mediaId,
        name: item.name,
        url: item.url,
        filePath: item.filePath || '',
        type: item.type,
        isImage: Boolean(item.isImage),
        thumbnail: item.thumbnail || ''
      });
    };

    validMainItems.forEach((it) => upsertIntoPool(this.state.stageMainLibrary, it));
    validSecondaryItems.forEach((it) => upsertIntoPool(this.state.stageSecondaryLibrary, it));
  }

  loadCombinationIntoStage(combination) {
    if (!combination || typeof combination !== 'object') {
      return { ok: false, reason: 'invalid_combination', missingItems: [] };
    }
    const integrity = this.inspectCombinationIntegrity(combination);
    this._hydrateCombinationItemsToStagePools(integrity.validMainItems, integrity.validSecondaryItems);

    this.state.stageMainLoop = true;
    setStorageItem('propresenter_stage_main_loop', 'true');

    if (integrity.validMainItems.length > 1) {
      this.state.stageMainQueue = integrity.validMainItems.map((it) => it.mediaId);
      this.state.stageMainSelectedId = null;
    } else if (integrity.validMainItems.length === 1) {
      this.state.stageMainQueue = [];
      this.state.stageMainSelectedId = integrity.validMainItems[0].mediaId;
    } else {
      this.state.stageMainQueue = [];
      this.state.stageMainSelectedId = null;
    }

    this.state.stageSecondarySelectedId = integrity.validSecondaryItems[0]?.mediaId || null;
    this.state.stageActiveQueueIndex = -1;
    this.state.stageQueueFinished = false;
    this.notify();

    return {
      ok: integrity.isPlayable,
      hasMissingMedia: integrity.hasMissingMedia,
      missingItems: integrity.missingItems
    };
  }

  projectCombination(combination) {
    if (!combination || typeof combination !== 'object') {
      return { ok: false, reason: 'invalid_combination', hasMissingMedia: false, missingItems: [] };
    }

    const integrity = this.inspectCombinationIntegrity(combination);
    if (!integrity.isPlayable) {
      return {
        ok: false,
        reason: 'missing_media',
        hasMissingMedia: true,
        missingItems: integrity.missingItems
      };
    }

    this._hydrateCombinationItemsToStagePools(integrity.validMainItems, integrity.validSecondaryItems);

    const ps = combination.playbackSettings && typeof combination.playbackSettings === 'object'
      ? combination.playbackSettings
      : {};
    const routing = ps.routing && typeof ps.routing === 'object' ? ps.routing : {};
    const loopEnabled = true;

    this.state.stageMainLoop = true;
    setStorageItem('propresenter_stage_main_loop', 'true');

    if (ps.transition === 'cut' || ps.transition === 'fade') {
      this.state.mediaTransition = ps.transition;
    }
    if (Number.isFinite(Number(ps.fadeDuration)) && Number(ps.fadeDuration) > 0) {
      this.state.fadeDuration = Math.round(Number(ps.fadeDuration));
    }

    const routeAudience = routing.audience !== false && integrity.validMainItems.length > 0;
    const routeVideowall = routing.videowall !== false && integrity.validSecondaryItems.length > 0;
    const routeStageDisplay = routing.stageDisplay !== false;

    let firstMain = null;
    if (routeAudience) {
      firstMain = integrity.validMainItems[0];
      if (integrity.validMainItems.length > 1) {
        this.state.stageMainQueue = integrity.validMainItems.map((it) => it.mediaId);
        this.state.stageMainSelectedId = null;
        this.state.stageActiveQueueIndex = 0;
      } else {
        this.state.stageMainQueue = [];
        this.state.stageMainSelectedId = firstMain.mediaId;
        this.state.stageActiveQueueIndex = -1;
      }
    } else {
      this.state.stageMainQueue = [];
      this.state.stageMainSelectedId = null;
      this.state.stageActiveQueueIndex = -1;
    }

    const firstSec = routeVideowall ? integrity.validSecondaryItems[0] : null;
    this.state.stageSecondarySelectedId = firstSec ? firstSec.mediaId : null;

    if (!firstMain && !firstSec) {
      return {
        ok: false,
        reason: 'no_routed_outputs',
        hasMissingMedia: integrity.hasMissingMedia,
        missingItems: integrity.missingItems
      };
    }

    const now = Date.now();
    this.state.stageQueueFinished = false;
    this._resetGlobalMediaForStageDispatch();

    const isSingleMainLoop = Boolean(loopEnabled && integrity.validMainItems.length <= 1);
    const baseOpacity = Number.isFinite(Number(ps.opacity)) ? Math.max(0, Math.min(1, Number(ps.opacity))) : 1;

    const mainPayload = firstMain
      ? {
          ...this._buildStageVideoPayload(firstMain, isSingleMainLoop),
          opacity: Number.isFinite(Number(firstMain.opacity))
            ? Math.max(0, Math.min(1, Number(firstMain.opacity)))
            : baseOpacity,
          blendMode: firstMain.blendMode || 'normal'
        }
      : null;

    const secondaryPayload = firstSec
      ? {
          ...this._buildStageVideoPayload(firstSec, firstSec.loop !== false),
          opacity: Number.isFinite(Number(firstSec.opacity))
            ? Math.max(0, Math.min(1, Number(firstSec.opacity)))
            : baseOpacity,
          blendMode: firstSec.blendMode || 'normal'
        }
      : null;

    this.state.stageMedia = {
      active: true,
      source: 'combination',
      combinationId: combination.id,
      combinationName: combination.name || 'Combinación',
      syncTimestamp: now,
      playInstanceId: now,
      secondaryPlayInstanceId: now,
      mainLoop: loopEnabled,
      mainEnded: false,
      queueIndex: integrity.validMainItems.length > 1 ? 0 : -1,
      queueTotal: integrity.validMainItems.length > 1 ? integrity.validMainItems.length : 0,
      opacity: baseOpacity,
      transition: this.state.mediaTransition,
      routing: {
        audience: Boolean(mainPayload),
        videowall: Boolean(secondaryPayload),
        stageDisplay: routeStageDisplay
      },
      mainVideo: mainPayload,
      secondaryVideo: secondaryPayload
    };

    this.notify();
    return {
      ok: true,
      partial: integrity.hasMissingMedia,
      hasMissingMedia: integrity.hasMissingMedia,
      missingItems: integrity.missingItems,
      stageMedia: this.state.stageMedia
    };
  }

  isCombinationLive(combinationId) {
    if (!combinationId) return false;
    return Boolean(
      this.state.stageMedia &&
      this.state.stageMedia.active &&
      !this.state.isMediaCleared &&
      this.state.stageMedia.combinationId === combinationId
    );
  }
}

export const store = new Store();
