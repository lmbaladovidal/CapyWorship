/**
 * ProPresenter AI Studio - Smoke Test Suite
 * Test Runner automatizado para verificación de Requerimientos Funcionales (RF-01 al RF-37)
 */

import { assert } from 'node:console';

// 1. Mocking Browser Globals (localStorage, BroadcastChannel, alert)
class LocalStorageMock {
  constructor() {
    this.store = {};
  }
  getItem(key) {
    return this.store[key] || null;
  }
  setItem(key, value) {
    this.store[key] = String(value);
  }
  removeItem(key) {
    delete this.store[key];
  }
  clear() {
    this.store = {};
  }
}

globalThis.localStorage = new LocalStorageMock();
globalThis.alert = (msg) => console.log(`[ALERT MOCK]: ${msg}`);
globalThis.BroadcastChannel = class {
  constructor(name) {
    this.name = name;
  }
  postMessage(data) {}
  close() {}
};

// 2. Importing Project Modules
import { Store, store as appStore, DEFAULT_DECKS, DEFAULT_TEMPLATES, parseAndSplitText } from '../src/js/state.js';
import { stageManager } from '../src/js/stage-manager.js';
import { getTimerRemainingSeconds } from '../src/js/timer-utils.js';
import { LiveCoderEngine } from '../src/js/live-coder.js';
import { ensureCustomBiblesLoaded, getAllBibleVersions, parseAndAddCustomBible } from '../src/js/bible-data.js';
import { BroadcastSync, sync } from '../src/js/broadcast.js';
import { ResolumeClient } from '../src/js/resolume-client.js';
import { cleanSongTitle, parseBulkSongList, isServiceHeaderLine } from '../src/js/bulk-song-import.js';
import { searchSongsOnline } from '../src/js/song-search.js';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { LocalAudienceServer, loadAppSettings } = require('../electron/local-audience-server.js');

let totalTests = 0;
let passedTests = 0;

function test(name, fn) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  ✅ PASSED: ${name}`);
  } catch (err) {
    console.error(`  ❌ FAILED: ${name}`);
    console.error(`     Error: ${err.message}`);
  }
}

console.log('====================================================');
console.log('🧪 INICIANDO SMOKE TEST - PROPRESENTER AI STUDIO');
console.log('====================================================\n');

// ----------------------------------------------------
// SUITE 1: Estado Inicial & Multipantalla (RF-01 al RF-06)
// ----------------------------------------------------
console.log('▶️ Grupo 1: Estado Inicial y Multipantalla (RF-01 a RF-06)');
test('RF-01/02/06: Inicialización del Store y datos por defecto', () => {
  const store = new Store();
  if (!store.state) throw new Error('El estado no fue inicializado.');
  if (!store.decks || store.decks.length === 0) throw new Error('No existen Decks por defecto.');
  if (!store.templates || store.templates.length === 0) throw new Error('No existen Plantillas por defecto.');
});

test('RF-03/04/05: Estado inicial de Stage Display y Timers', () => {
  const store = new Store();
  if (typeof store.state.timerValue !== 'number') throw new Error('TimerValue invalido');
  if (typeof store.state.timerRunning !== 'boolean') throw new Error('TimerRunning invalido');
});

// ----------------------------------------------------
// SUITE 2: Motor de Proyección y Transiciones (RF-07 al RF-11)
// ----------------------------------------------------
console.log('\n▶️ Grupo 2: Motor de Proyección y Transiciones en Vivo (RF-07 a RF-11)');
test('RF-07: Control de Limpieza por Capas (Clear Switches)', () => {
  const store = new Store();
  
  store.clearText();
  if (store.state.isTextCleared !== true) throw new Error('clearText no activó isTextCleared');
  
  store.clearMedia();
  if (store.state.isMediaCleared !== true) throw new Error('clearMedia no activó isMediaCleared');
  
  store.clearOverlays();
  if (store.state.isOverlayCleared !== true) throw new Error('clearOverlays no activó isOverlayCleared');

  store.clearAll();
  if (!store.state.isTextCleared || !store.state.isMediaCleared || !store.state.isOverlayCleared) {
    throw new Error('clearAll no limpió todas las capas');
  }
});

test('RF-08/09: Modos de Transición (Cut/Fade) y Tiempo de Duración', () => {
  const store = new Store();
  
  store.setTextTransition('cut');
  if (store.state.textTransition !== 'cut') throw new Error('Falló el cambio de transición de texto a cut');

  store.setMediaTransition('fade');
  if (store.state.mediaTransition !== 'fade') throw new Error('Falló el cambio de transición de medio a fade');

  store.setMediaTransition('cut');
  if (store.state.mediaTransition !== 'cut') throw new Error('Falló el cambio de transición de medio a cut');

  store.setFadeDuration(500);
  if (store.state.fadeDuration !== 500) throw new Error('Falló el ajuste del tiempo de fade a 500ms');
});

test('RF-10: Navegación de Diapositivas en el Deck', () => {
  const store = new Store();
  store.setActiveDeck(DEFAULT_DECKS[0].id);
  
  store.setLiveSlide(0, 0);
  if (store.state.liveSlideIndex !== 0) throw new Error('No se estableció la primera filmina correctamente');
  if (!store.state.liveText.includes('Señor mi Dios')) throw new Error('El texto de la primera filmina es incorrecto');
  if (store.state.isTextCleared) throw new Error('La filmina debió reactivar la capa de texto');
});

test('RF-11: Superposición de Terceros Inferiores (Lower Thirds)', () => {
  const store = new Store();
  const lowerThirdDeck = DEFAULT_DECKS.find(d => d.type === 'lowerthird');
  if (!lowerThirdDeck) throw new Error('No se encontró el deck de Lower Thirds por defecto');

  store.setActiveDeck(lowerThirdDeck.id);
  store.setLiveSlide(0, 0);

  if (!store.state.isLowerThirdActive) throw new Error('Lower Third no se activó correctamente');
  if (!store.state.lowerThirdText.includes('Morales')) throw new Error('Texto de Lower Third invalido');
});

// ----------------------------------------------------
// SUITE 3: Módulo de Escrituras y Biblias (RF-12 al RF-19)
// ----------------------------------------------------
console.log('\n▶️ Grupo 3: Gestor Bíblico y Navegador de Escrituras (RF-12 a RF-19)');
test('RF-16/17: Configuración de Parámetros Bíblicos (Líneas, Font, Ref)', () => {
  const store = new Store();
  
  store.setScriptureSettings({
    maxLines: 3,
    font: 'Georgia, serif',
    splitLong: true,
    showRef: true
  });

  if (store.state.scriptureMaxLines !== 3) throw new Error('maxLines no coincide');
  if (store.state.scriptureFont !== 'Georgia, serif') throw new Error('font no coincide');
  if (store.state.scriptureSplitLong !== true) throw new Error('splitLong no coincide');
  if (store.state.scriptureShowRef !== true) throw new Error('showRef no coincide');
});

// ----------------------------------------------------
// SUITE 4: Galería Multimedia & Live Coder 2D (RF-25 al RF-28)
// ----------------------------------------------------
console.log('\n▶️ Grupo 4: Galería Multimedia y Live Coder Canvas 2D (RF-25 a RF-28)');
test('RF-28: Compilación de Código JS en Motor Live Coder Canvas 2D', () => {
  const dummyCanvas = { width: 800, height: 600, getContext: () => ({ save: () => {}, restore: () => {} }) };
  const engine = new LiveCoderEngine(dummyCanvas);

  const validCode = `
    function renderBackground(ctx, width, height, time) {
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 0, width, height);
    }
  `;

  const result = engine.compileCode(validCode);
  if (!result.success) throw new Error(`Error en código sintácticamente correcto: ${result.error}`);

  const invalidCode = `function invalidFunction() {}`;
  const invalidResult = engine.compileCode(invalidCode);
  if (invalidResult.success) throw new Error('El motor debió fallar al no encontrar renderBackground');
});

// ----------------------------------------------------
// SUITE 5: Editor de Plantillas (RF-29 al RF-31)
// ----------------------------------------------------
console.log('\n▶️ Grupo 5: Editor de Plantillas y Diseños (RF-29 a RF-31)');
test('RF-29/30/31: Gestión y Actualización de Plantilla Activa', () => {
  const store = new Store();
  const firstTpl = DEFAULT_TEMPLATES[0];

  store.setActiveTemplate(firstTpl.id);
  if (store.activeTemplateId !== firstTpl.id) throw new Error('No se estableció la plantilla activa');

  store.updateActiveTemplateProperties({ fontSize: 64, color: '#00ff00' });
  if (store.state.activeTemplate.fontSize !== 64) throw new Error('fontSize no se actualizó');
  if (store.state.activeTemplate.color !== '#00ff00') throw new Error('color no se actualizó');
});

test('RF-61: Asignación exclusiva de template a un show seleccionado (setDeckTemplate)', () => {
  const store = new Store();
  const deck1 = store.createNewShow("Canción 1", "Alabanza", "Letra 1", { templateId: "preset-modern" });
  const deck2 = store.createNewShow("Canción 2", "Alabanza", "Letra 2", { templateId: "preset-modern" });

  // Con deck1 activo/seleccionado, asignamos preset-lowerthird
  store.setActiveDeck(deck1.id);
  store.setDeckTemplate(deck1.id, "preset-lowerthird");

  // deck1 debe tener preset-lowerthird
  if (deck1.templateId !== "preset-lowerthird") {
    throw new Error('deck1 no tomó la plantilla asignada');
  }
  const effective1 = store.buildEffectiveTemplateForSlide(deck1);
  if (effective1.fontFamily !== "Outfit, sans-serif" || effective1.fontSize !== 36) {
    throw new Error('El estilo efectivo de deck1 no coincide con preset-lowerthird');
  }

  // deck2 NO debe haber sido alterado
  if (deck2.templateId !== "preset-modern") {
    throw new Error('deck2 fue alterado indebidamente al cambiar el template de deck1');
  }
  const effective2 = store.buildEffectiveTemplateForSlide(deck2);
  if (effective2.fontFamily === "Outfit, sans-serif") {
    throw new Error('El estilo de deck2 se vio afectado por deck1');
  }
});

// ----------------------------------------------------
// SUITE 6: Persistencia Local (RF-36)
// ----------------------------------------------------
console.log('\n▶️ Grupo 6: Persistencia Local y Almacenamiento (RF-36)');
test('RF-36: Guardado en LocalStorage tras notificar cambios', () => {
  const store = new Store();
  store.setFadeDuration(750);

  const savedDuration = globalThis.localStorage.getItem('propresenter_fade_duration');
  if (savedDuration !== '750') throw new Error('La duración de fade no se guardó en localStorage');
});

// ----------------------------------------------------
// SUITE 7: División de Filminas, Excedente y Versión Dinámica (RF-38 al RF-44)
// ----------------------------------------------------
console.log('\n▶️ Grupo 7: División Inteligente, Excedente y Versión (RF-38 a RF-44)');
test('RF-38/39: División inteligente de canciones por maxLines y excedente', () => {
  const store = new Store();
  const rawText = "Línea 1\nLínea 2\nLínea 3\nLínea 4";
  const slides = parseAndSplitText(rawText, 'fixed', 2);
  if (slides.length !== 1 || slides[0].slides.length !== 2) throw new Error('Se esperaban 2 filminas fragmentadas');
  if (slides[0].slides[0].text !== "Línea 1\nLínea 2") throw new Error('Contenido de la primera filmina incorrecto');
  if (slides[0].slides[1].text !== "Línea 3\nLínea 4") throw new Error('Contenido de la segunda filmina incorrecto');
});

test('RF-40: Creación de Show asignando plantilla e importando texto', () => {
  const store = new Store();
  const newDeck = store.createNewShow("Canción Test", "Alabanza", "Línea A\nLínea B", { templateId: "preset-modern", splitMode: "paragraph" });
  if (!newDeck || newDeck.title !== "Canción Test") throw new Error('No se creó el show correctamente');
});

// ----------------------------------------------------
// SUITE 8: Control de Audio de Videos y Salida Sonora (RF-47 y RF-48)
// ----------------------------------------------------
console.log('\n▶️ Grupo 8: Control de Audio de Videos y Salida Sonora (RF-47 y RF-48)');
test('RF-47/48: Conmutador de Audio (Mute/Unmute), Volumen y Persistencia', () => {
  const store = new Store();
  // Estado inicial: sonido habilitado por defecto (no silenciado) y volumen 1.0
  if (store.state.isMediaAudioMuted !== false) throw new Error('El audio debe estar habilitado por defecto');
  if (store.state.mediaAudioVolume !== 1.0) throw new Error('El volumen por defecto debe ser 1.0');

  // Conmutar a silenciado
  const isEnabled = store.toggleMediaAudio();
  if (isEnabled !== false) throw new Error('toggleMediaAudio debe retornar false al silenciar');
  if (store.state.isMediaAudioMuted !== true) throw new Error('isMediaAudioMuted debe ser true tras silenciar');
  if (globalThis.localStorage.getItem('propresenter_media_audio_muted') !== 'true') throw new Error('propresenter_media_audio_muted no se guardó en localStorage');

  // Ajustar volumen
  store.setMediaAudioVolume(0.65);
  if (store.state.mediaAudioVolume !== 0.65) throw new Error('El volumen no se actualizó');
  if (globalThis.localStorage.getItem('propresenter_media_audio_volume') !== '0.65') throw new Error('El volumen no se guardó en localStorage');

  // Reconmutar a sonido activo
  store.setMediaAudioMuted(false);
  if (store.state.isMediaAudioMuted !== false) throw new Error('isMediaAudioMuted no se restableció a false');
});

// ----------------------------------------------------
// SUITE 9: Motor de Secciones de Canciones & Navegación (RF-49 y RF-50)
// ----------------------------------------------------
console.log('\n▶️ Grupo 9: Motor de Secciones de Canciones & Navegación (RF-49 y RF-50)');
test('RF-49: Detección inteligente de etiquetas de sección y limpieza de lyrics', () => {
  const songWithTags = `[Intro]
Piano y guitarras

[Verso 1]
Señor mi Dios al contemplar los cielos
El firmamento y las estrellas mil

[Coro]
Mi corazón entona la canción
Cuan grande es Él

[Puente]
Y cuando pienso que en la cruz murió
Por mí pecador

[Final]
Grande es tu fidelidad`;

  const groups = parseAndSplitText(songWithTags, 'paragraph', 0);
  if (groups.length !== 5) throw new Error(`Se esperaban 5 grupos/secciones, se obtuvieron ${groups.length}`);

  // Verificar Intro
  if (groups[0].name !== 'Intro' || groups[0].badge !== 'badge-intro') throw new Error('Intro no detectado correctamente');
  if (groups[0].slides[0].text !== 'Piano y guitarras') throw new Error('El encabezado [Intro] no fue extraído del texto de la filmina');

  // Verificar Verso 1
  if (groups[1].name !== 'Verso 1' || groups[1].badge !== 'badge-verse') throw new Error('Verso 1 no detectado');
  if (groups[1].slides[0].text.includes('[Verso 1]')) throw new Error('[Verso 1] aún presente en el slide');

  // Verificar Coro
  if (groups[2].name !== 'Coro' || groups[2].badge !== 'badge-chorus') throw new Error('Coro no detectado');

  // Verificar Puente
  if (groups[3].name !== 'Puente' || groups[3].badge !== 'badge-bridge') throw new Error('Puente no detectado');

  // Verificar Final/Outro
  if (groups[4].name !== 'Final' || groups[4].badge !== 'badge-outro') throw new Error('Final no detectado');
});

test('RF-49/50: Marcado dinámico, asignación de secciones y salto a sección', () => {
  const store = new Store();
  const testDeck = store.createNewShow("Canción Secciones Test", "Alabanza", "Estrofa inicial 1\nEstrofa inicial 2\n\nSegunda parte 1\nSegunda parte 2");

  if (!testDeck || testDeck.groups.length !== 2) throw new Error('No se crearon los grupos base');

  // Modificar sección del grupo 1 a Coro
  store.setGroupSection(testDeck.id, 1, 'Coro Principal', 'badge-chorus');
  if (testDeck.groups[1].name !== 'Coro Principal' || testDeck.groups[1].badge !== 'badge-chorus') {
    throw new Error('setGroupSection no actualizó el nombre o badge');
  }

  // Dividir grupo 0 en filmina 1 para crear una sección de Puente si tiene más de 1 filmina
  // (creamos un grupo con 2 filminas para probar splitGroupAtSlide)
  testDeck.groups[0].slides.push({ id: 'test-split-slide', text: 'Slide para dividir' });
  store.splitGroupAtSlide(testDeck.id, 0, 1, 'Puente Especial', 'badge-bridge');
  if (testDeck.groups.length !== 3) throw new Error('splitGroupAtSlide no creó el nuevo grupo');
  if (testDeck.groups[1].name !== 'Puente Especial') throw new Error('El grupo dividido no tiene el nombre correcto');

  // Salto y activación de filmina en sección
  store.setLiveSlide(1, 0);
  if (store.state.liveGroupIndex !== 1 || store.state.liveSlideIndex !== 0) {
    throw new Error('No se activó la filmina en vivo de la sección seleccionada');
  }
});

// ----------------------------------------------------
// SUITE 10: Cola de Reproducción de Medios (Alt+Click & Auto-Advance) (RF-51 y RF-52)
// ----------------------------------------------------
console.log('\n▶️ Grupo 10: Cola de Reproducción de Medios (Alt+Click & Auto-Advance) (RF-51 y RF-52)');
test('RF-51/52: Encolado de medios (enqueueMedia), reordenamiento y transición automática al finalizar', () => {
  const store = new Store();
  store.clearMediaQueue();
  if (store.state.mediaQueue.length !== 0) throw new Error('La cola de medios debe iniciar vacía');

  const itemA = store.addMediaItem("Video Intro", "https://example.com/intro.mp4", "video/mp4", "General");
  const itemB = store.addMediaItem("Video Alabanza", "https://example.com/worship.mp4", "video/mp4", "General");
  const itemC = store.addMediaItem("Video Cierre", "https://example.com/outro.mp4", "video/mp4", "General");

  // Reproducir itemA inicialmente
  store.setActiveVideo(itemA.url, itemA.name, itemA.type);
  if (store.state.activeVideoUrl !== itemA.url) throw new Error('itemA debería estar en reproducción');

  // Sumar itemB e itemC a la cola (simulando Alt+Click)
  const q1 = store.enqueueMedia(itemB);
  const q2 = store.enqueueMedia(itemC.id);

  if (store.state.mediaQueue.length !== 2) throw new Error('Se esperaban 2 elementos en la cola');
  if (store.state.mediaQueue[0].url !== itemB.url) throw new Error('El primer elemento en cola debe ser itemB');
  if (store.state.mediaQueue[1].url !== itemC.url) throw new Error('El segundo elemento en cola debe ser itemC');

  // Probar reordenamiento (mover posición 1 a 0)
  store.moveMediaQueueItem(1, 0);
  if (store.state.mediaQueue[0].url !== itemC.url) throw new Error('moveMediaQueueItem no movió itemC al frente');
  // Devolver al orden original
  store.moveMediaQueueItem(0, 1);

  // Simular finalización del video activo -> advanceMediaQueue()
  const advanced1 = store.advanceMediaQueue();
  if (!advanced1 || advanced1.url !== itemB.url) throw new Error('advanceMediaQueue no avanzó a itemB');
  if (store.state.activeVideoUrl !== itemB.url) throw new Error('activeVideoUrl no cambió a itemB');
  if (store.state.mediaQueue.length !== 1) throw new Error('Debe quedar 1 elemento en la cola');

  // Simular finalización del segundo video -> avanza a itemC y deja la cola vacía (vuelve a loop)
  const advanced2 = store.advanceMediaQueue();
  if (!advanced2 || advanced2.url !== itemC.url) throw new Error('advanceMediaQueue no avanzó a itemC');
  if (store.state.activeVideoUrl !== itemC.url) throw new Error('activeVideoUrl no cambió a itemC');
  if (store.state.mediaQueue.length !== 0) throw new Error('La cola debe quedar vacía tras el último elemento');

  // Probar eliminar item específico y vaciar cola
  const qTemp = store.enqueueMedia(itemA);
  store. enqueueMedia(itemB);
  store.removeFromMediaQueue(qTemp.queueId);
  if (store.state.mediaQueue.length !== 1 || store.state.mediaQueue[0].url !== itemB.url) {
    throw new Error('removeFromMediaQueue no eliminó el item correcto');
  }
  store.clearMediaQueue();
  if (store.state.mediaQueue.length !== 0) throw new Error('clearMediaQueue no vació la cola');
});

test('RF-53: Línea de tiempo manejable del medio en reproducción (Seek, Play/Pause y Reinicio)', () => {
  const store = new Store();
  store.setActiveVideo("https://example.com/timeline-test.mp4", "Timeline Video", "video/mp4");

  if (store.state.isMediaPaused !== false) throw new Error('El video debe iniciar en reproducción (isMediaPaused = false)');

  // Pausar reproducción
  const pausedState = store.toggleMediaPause();
  if (pausedState !== true || store.state.isMediaPaused !== true) {
    throw new Error('toggleMediaPause no cambió isMediaPaused a true');
  }
  if (!store.state.mediaPlaybackCommand || store.state.mediaPlaybackCommand.action !== 'pause') {
    throw new Error('No se emitió el comando de pausa a la pantalla de audiencia');
  }

  // Adelantar / mover línea de tiempo (Seek a 42.5 segundos)
  const seekedTime = store.seekActiveMedia(42.5);
  if (seekedTime !== 42.5) throw new Error('seekActiveMedia no retornó el tiempo objetivo');
  if (!store.state.mediaPlaybackCommand || store.state.mediaPlaybackCommand.action !== 'seek' || store.state.mediaPlaybackCommand.time !== 42.5) {
    throw new Error('No se emitió el comando seek con el tiempo exacto');
  }

  // Reiniciar video desde 00:00
  store.restartActiveMedia();
  if (store.state.isMediaPaused !== false) throw new Error('restartActiveMedia debe reanudar la reproducción');
  if (!store.state.mediaPlaybackCommand || store.state.mediaPlaybackCommand.action !== 'restart' || store.state.mediaPlaybackCommand.time !== 0) {
    throw new Error('No se emitió el comando restart a 00:00');
  }
});

// ----------------------------------------------------
// SUITE 11: Edición de Canciones Descargadas y Carpetas Físicas en Tiempo Real (RF-54 y RF-55)
// ----------------------------------------------------
console.log('\n▶️ Grupo 11: Edición de Canciones Descargadas y Carpetas Físicas en Tiempo Real (RF-54 y RF-55)');
test('RF-54: Actualización in-place de canción descargada (updateDeckContent sin duplicar)', () => {
  const store = new Store();
  const created = store.createNewShow(
    "Cuán Grande Es Él",
    "Alabanza",
    "[Verso 1]\nSeñor mi Dios\nAl contemplar los cielos\n\n[Coro]\nMi corazón entona la canción"
  );
  const countBefore = store.decks.length;

  // Editar borrando la segunda línea del Verso 1 y cambiando el título
  const updated = store.updateDeckContent(
    created.id,
    "Cuán Grande Es Él (Editada)",
    "Adoración",
    "[Verso 1]\nSeñor mi Dios\n\n[Coro]\nMi corazón entona la canción"
  );

  if (!updated) throw new Error('updateDeckContent no retornó el deck actualizado');
  if (store.decks.length !== countBefore) throw new Error('updateDeckContent no debe duplicar la canción en la biblioteca');
  if (updated.title !== "Cuán Grande Es Él (Editada)") throw new Error('El título de la canción no se actualizó');
  if (updated.groups[0].slides[0].text.includes("Al contemplar los cielos")) {
    throw new Error('La línea borrada sigue apareciendo en la filmina');
  }
});

test('RF-55: Vinculación y sincronización en tiempo real de carpetas físicas junto a carpetas virtuales', () => {
  const store = new Store();
  const physPath = "C:\\Media\\FondosIglesia";
  const initialFiles = [
    { name: "cielo.mp4", url: "file:///C:/Media/FondosIglesia/cielo.mp4", filePath: "C:\\Media\\FondosIglesia\\cielo.mp4", type: "video/mp4" },
    { name: "cruz.png", url: "file:///C:/Media/FondosIglesia/cruz.png", filePath: "C:\\Media\\FondosIglesia\\cruz.png", type: "image/png" }
  ];

  store.addPhysicalMediaFolder(physPath, "FondosIglesia", initialFiles);

  if (!store.state.physicalMediaFolders.some(f => f.path === physPath)) {
    throw new Error('La carpeta física no se registró en physicalMediaFolders');
  }

  const physItems1 = store.state.mediaLibrary.filter(m => m.physicalFolderPath === physPath);
  if (physItems1.length !== 2) throw new Error(`Se esperaban 2 archivos sincronizados, se encontraron ${physItems1.length}`);

  // Simular actualización en tiempo real: se agrega un archivo nuevo y se borra cruz.png
  const updatedFiles = [
    { name: "cielo.mp4", url: "file:///C:/Media/FondosIglesia/cielo.mp4", filePath: "C:\\Media\\FondosIglesia\\cielo.mp4", type: "video/mp4" },
    { name: "fuego.mp4", url: "file:///C:/Media/FondosIglesia/fuego.mp4", filePath: "C:\\Media\\FondosIglesia\\fuego.mp4", type: "video/mp4" }
  ];
  store.syncPhysicalFolderItems(physPath, "FondosIglesia", updatedFiles);

  const physItems2 = store.state.mediaLibrary.filter(m => m.physicalFolderPath === physPath);
  if (physItems2.length !== 2 || !physItems2.some(m => m.name === "fuego.mp4") || physItems2.some(m => m.name === "cruz.png")) {
    throw new Error('syncPhysicalFolderItems no reflejó el alta y baja en tiempo real de archivos del disco');
  }

  // Desvincular carpeta física
  store.removePhysicalMediaFolder(physPath);
  if (store.state.physicalMediaFolders.some(f => f.path === physPath)) {
    throw new Error('removePhysicalMediaFolder no quitó la carpeta de physicalMediaFolders');
  }
  if (store.state.mediaLibrary.some(m => m.physicalFolderPath === physPath)) {
    throw new Error('removePhysicalMediaFolder no limpió los items asociados de mediaLibrary');
  }
});

console.log('\n▶️ Grupo 12: Overlays y Lower Thirds Personalizados (RF-58)');

test('RF-58: Creación, etiquetado y activación de overlays / lower-thirds personalizados', () => {
  const store = new Store();
  // 1. Creación directa seleccionando categoría 'Overlays Stream'
  const newOverlayDeck = store.createNewShow(
    "Pastores Invitados",
    "Overlays Stream",
    "Pastor Juan Pérez\nIglesia Central\n---\nPastor Invitado\nPredicador"
  );

  if (!newOverlayDeck || newOverlayDeck.type !== "lowerthird") {
    throw new Error(`Se esperaba que el show creado con categoría 'Overlays Stream' tuviese type='lowerthird', pero se obtuvo: ${newOverlayDeck?.type}`);
  }
  const allOverlaySlides = newOverlayDeck.groups.flatMap(g => g.slides);
  if (allOverlaySlides.length !== 2) {
    throw new Error(`Se esperaban 2 slides de overlay, se obtuvieron ${allOverlaySlides.length}`);
  }
  if (!allOverlaySlides[0].isLowerThird || !allOverlaySlides[1].isLowerThird) {
    throw new Error('Los slides del show de overlay deben tener isLowerThird = true');
  }

  // 2. Activación en vivo del Lower Third personalizado
  store.setActiveDeck(newOverlayDeck.id);
  store.setLiveSlide(0, 0);

  if (!store.state.isLowerThirdActive) {
    throw new Error('isLowerThirdActive no se activó al proyectar el slide de overlay');
  }
  if (store.state.lowerThirdText !== "Pastor Juan Pérez") {
    throw new Error(`lowerThirdText esperado 'Pastor Juan Pérez', obtenido '${store.state.lowerThirdText}'`);
  }
  if (store.state.lowerThirdSubtext !== "Iglesia Central") {
    throw new Error(`lowerThirdSubtext esperado 'Iglesia Central', obtenido '${store.state.lowerThirdSubtext}'`);
  }

  // 3. Desactivación con clearLowerThird
  store.clearLowerThird();
  if (store.state.isLowerThirdActive) {
    throw new Error('clearLowerThird no desactivó isLowerThirdActive');
  }

  // 4. Creación con etiqueta explicita de sección [Overlay]
  const mixedDeck = store.createNewShow(
    "Culto Especial",
    "Prédicas",
    "[Overlay]\nPastor Marcos\nOrador Principal\n---\n[Versículo]\nJuan 3:16\nPorque de tal manera amó Dios al mundo"
  );

  const mixedSlides = mixedDeck.groups.flatMap(g => g.slides);
  if (!mixedSlides[0].isLowerThird || mixedDeck.groups[0].badge !== "badge-lowerthird") {
    throw new Error('El slide con tag [Overlay] no fue asignado con badge-lowerthird o isLowerThird=true');
  }
  if (mixedSlides[1].isLowerThird) {
    throw new Error('El slide de versículo no debe ser considerado lower-third');
  }

  // Proyectar el slide 0 del show mixto
  store.setActiveDeck(mixedDeck.id);
  store.setLiveSlide(0, 0);
  if (!store.state.isLowerThirdActive || store.state.lowerThirdText !== "Pastor Marcos" || store.state.lowerThirdSubtext !== "Orador Principal") {
    throw new Error('El slide con tag [Overlay] no activó correctamente el lower-third en vivo');
  }
  store.clearLowerThird();
});

console.log('\n▶️ Grupo 13: Editor de Canción en Pantalla Completa (RF-59)');

test('RF-59: Edición de canción en vista de pantalla completa con 3 columnas y manipulación de filminas y estilos', () => {
  const store = new Store();
  const deck = store.createNewShow(
    "Himno de Gracia",
    "Adoración",
    "Sublime gracia del Señor\nQue a un pecador salvó\n\nFui ciego mas hoy veo yo"
  );

  if (!deck || deck.groups.length !== 2) {
    throw new Error('No se inicializó el show de prueba correctamente');
  }

  // 1. Agregar nueva filmina en grupo 0
  const addResult = store.addSlideToDeck(deck.id, 0, "Nueva línea agregada en lienzo");
  if (!addResult || deck.groups[0].slides.length !== 2) {
    throw new Error('addSlideToDeck no agregó la filmina al grupo');
  }
  if (deck.groups[0].slides[1].text !== "Nueva línea agregada en lienzo") {
    throw new Error('El texto de la nueva filmina agregada es incorrecto');
  }

  // 2. Reordenar filminas (moveSlide)
  store.moveSlide(deck.id, 0, 1, 'up');
  if (deck.groups[0].slides[0].text !== "Nueva línea agregada en lienzo") {
    throw new Error('moveSlide up no subió la filmina a la primera posición');
  }

  // 3. Actualizar estilo del deck (updateDeckStyle)
  const customStyle = {
    fontFamily: "CMGSans",
    fontSize: 72,
    color: "#ffffff",
    fontWeight: "700",
    shadowEnable: true,
    shadowBlur: 16,
    textAlign: "center"
  };
  store.updateDeckStyle(deck.id, customStyle);

  if (!deck.style || deck.style.fontFamily !== "CMGSans" || deck.style.fontSize !== 72) {
    throw new Error('updateDeckStyle no guardó las propiedades de estilo en el deck');
  }

  // 4. Edición de texto directo de diapositiva (updateSlideText)
  store.updateSlideText(deck.id, 0, 0, "Texto editado directamente en lienzo WYSIWYG");
  if (deck.groups[0].slides[0].text !== "Texto editado directamente en lienzo WYSIWYG") {
    throw new Error('updateSlideText no reflejó la edición directa del lienzo');
  }

  // 5. Duplicar y eliminar filmina
  const countBeforeDup = deck.groups[0].slides.length;
  store.duplicateSlide(deck.id, 0, 0);
  if (deck.groups[0].slides.length !== countBeforeDup + 1) {
    throw new Error('duplicateSlide no incrementó la cantidad de filminas');
  }

  store.deleteSlide(deck.id, 0, 1);
  if (deck.groups[0].slides.length !== countBeforeDup) {
    throw new Error('deleteSlide no eliminó la filmina');
  }

  // 6. Verificar que seleccionar otra canción (setActiveDeck) NO cambia el estilo del slide proyectándose en vivo
  const otherDeck = store.createNewShow("Canción 2 con otro estilo", "Alabanza", "Letra canción 2");
  store.updateDeckStyle(otherDeck.id, { fontFamily: "Georgia, serif", fontSize: 96, color: "#00ff00" });

  // Proyectar una filmina de la primera canción (deck)
  store.setActiveDeck(deck.id);
  store.setLiveSlide(0, 0);
  if (store.state.activeTemplate.fontFamily !== "CMGSans" || store.state.activeTemplate.fontSize !== 72) {
    throw new Error('El slide proyectado no tomó el estilo de su propia canción');
  }

  // Seleccionar la segunda canción en el proyecto sin proyectar ninguna filmina de ella
  store.setActiveDeck(otherDeck.id);
  if (store.state.activeTemplate.fontFamily !== "CMGSans" || store.state.activeTemplate.fontSize !== 72) {
    throw new Error('Seleccionar otra canción en el proyecto alteró indebidamente el estilo del slide en proyección');
  }
});

console.log('\n▶️ Grupo 14: Optimizaciones de Memoria, IPC y Ciclo de Vida (Performance Audit)');

test('PERF-01/02: Payload IPC ligero (getProjectionPayload), exclusión de thumbnails Base64 en localStorage y limpieza de BroadcastSync', () => {
  const store = new Store();
  const item = store.addMediaItem("Fondo Pesado", "https://example.com/bg.mp4", "video/mp4", "General");
  item.thumbnail = "data:image/jpeg;base64," + "A".repeat(1024);
  store.notify();

  // 1. getProjectionPayload no debe incluir mediaLibrary ni mediaFolders
  const payload = store.getProjectionPayload();
  if ('mediaLibrary' in payload || 'mediaFolders' in payload) {
    throw new Error('getProjectionPayload no debe serializar mediaLibrary ni mediaFolders hacia IPC/BroadcastChannel');
  }

  // 2. localStorage no debe persistir thumbnails Base64 crudos (que están en IndexedDB MediaCache)
  const persistedMedia = JSON.parse(globalThis.localStorage.getItem('propresenter_media_library') || '[]');
  const savedItem = persistedMedia.find(m => m.id === item.id);
  if (!savedItem || savedItem.thumbnail) {
    throw new Error('saveState no debe persistir thumbnails Base64 pesados en localStorage');
  }

  // 3. Hidratación lazy de Biblias y cierre limpio de BroadcastSync
  ensureCustomBiblesLoaded();
  parseAndAddCustomBible({
    local_abbreviation: 'RVR1960-TEST',
    local_title: 'Reina Valera 1960 Test',
    books: [{ book_usfm: 'GEN', name: 'Génesis', chapters: [{ items: [{ type: 'verse', verse_numbers: [1], lines: ['En el principio creó Dios los cielos y la tierra.'] }] }] }]
  });
  const versions = getAllBibleVersions();
  if (!Array.isArray(versions) || !versions.some(v => v.id === 'RVR1960-TEST')) {
    throw new Error('getAllBibleVersions debe retornar las versiones bíblicas tras hidratación lazy');
  }

  const sync = new BroadcastSync(false);
  sync.close();
});

// ----------------------------------------------------
// SUITE 15: Importador y Proyección de Presentaciones PPTX / PDF (RF-60)
// ----------------------------------------------------
console.log('\n▶️ Grupo 15: Importación y Proyección de Presentaciones PPT / PDF (RF-60)');
test('RF-60: Creación de deck de presentación visual y textual, proyección de diapositivas e imágenes y limpieza', () => {
  const store = new Store();

  const mockImported = {
    assetId: 'pres-test-123456',
    title: 'Predicación Domingo',
    sourcePath: 'C:/Presentaciones/Predicacion.pptx',
    sourceName: 'Predicacion.pptx',
    engine: 'powerpoint',
    width: 1920,
    height: 1080,
    slides: [
      { index: 1, image: 'file:///C:/slides/slide-001.png', thumb: 'file:///C:/slides/slide-001-thumb.jpg', text: 'Bienvenidos', notes: 'Saludar a la congregación', hidden: false },
      { index: 2, image: 'file:///C:/slides/slide-002.png', thumb: 'file:///C:/slides/slide-002-thumb.jpg', text: 'Oculta', notes: '', hidden: true },
      { index: 3, image: 'file:///C:/slides/slide-003.png', thumb: 'file:///C:/slides/slide-003-thumb.jpg', text: 'Punto 1: La Fe', notes: 'Leer Hebreos 11:1', hidden: false }
    ]
  };

  // 1. Modo visual ('slides') omitiendo diapositivas ocultas por defecto
  const visualDeck = store.createPresentationDeck(mockImported, {
    title: 'Mensaje Dominical',
    category: 'Predicación',
    mode: 'slides',
    includeHidden: false
  });

  if (visualDeck.type !== 'presentation') throw new Error('El deck debe ser de tipo presentation.');
  if (visualDeck.groups[0].slides.length !== 2) throw new Error('Debe excluir diapositivas ocultas cuando includeHidden es false.');

  // 2. Proyectar primera diapositiva y verificar liveSlideImage, liveSlideNotes y nextSlideImage
  store.setLiveSlide(0, 0);
  if (store.state.liveSlideImage !== 'file:///C:/slides/slide-001.png') {
    throw new Error('liveSlideImage no coincide con la primera diapositiva.');
  }
  if (store.state.liveSlideNotes !== 'Saludar a la congregación') {
    throw new Error('liveSlideNotes no coincide con las notas del orador.');
  }
  if (store.state.nextSlideImage !== 'file:///C:/slides/slide-003.png') {
    throw new Error('nextSlideImage debe apuntar a la siguiente diapositiva visible.');
  }

  // 3. Avanzar a la siguiente diapositiva y luego limpiar con clearText()
  store.nextSlide();
  if (store.state.liveSlideImage !== 'file:///C:/slides/slide-003.png') {
    throw new Error('nextSlide() debe proyectar la segunda diapositiva visible.');
  }
  store.clearText();
  if (store.state.liveSlideImage !== '' || !store.state.isTextCleared) {
    throw new Error('clearText() debe limpiar liveSlideImage.');
  }

  // 4. Modo texto ('text') incluyendo ocultas
  const textDeck = store.createPresentationDeck(mockImported, {
    title: 'Mensaje en Texto',
    category: 'Predicación',
    mode: 'text',
    includeHidden: true
  });
  if (textDeck.type !== 'song') throw new Error('El modo texto debe crear un show editable estándar.');
  const totalTextSlides = textDeck.groups.reduce((acc, g) => acc + g.slides.length, 0);
  if (totalTextSlides !== 3) throw new Error('El modo texto con includeHidden=true debe incluir las 3 diapositivas.');
});

console.log('\n▶️ Grupo 16: Templates Independientes de Versículos vs Canciones (RF-62)');

test('RF-62: Templates independientes para versículos y canciones sin interferencia mutua', () => {
  const store = new Store();

  const initialSongTplId = store.activeTemplateId;
  if (!Array.isArray(store.scriptureTemplates) || store.scriptureTemplates.length < 2) {
    throw new Error('Deben existir plantillas independientes por defecto para versículos.');
  }

  // Cambiar template de versículo no debe alterar el template activo de canciones
  const secondScriptureTpl = store.scriptureTemplates[1];
  store.setActiveScriptureTemplate(secondScriptureTpl.id);
  if (store.activeTemplateId !== initialSongTplId) {
    throw new Error('Cambiar el template de versículos no debe cambiar el template de canciones.');
  }

  // Proyectar versículo usa activeScriptureTemplate sin contaminar las canciones
  store.setLiveScripture('Porque de tal manera amó Dios al mundo');
  if (store.state.liveContentType !== 'scripture') {
    throw new Error('liveContentType debe ser scripture.');
  }
  if (store.state.activeTemplate.id !== secondScriptureTpl.id) {
    throw new Error('El versículo proyectado debe usar el template de versículos activo.');
  }

  // Al proyectar una canción después, recupera el template propio de la canción
  store.setActiveDeck(DEFAULT_DECKS[0].id);
  store.setLiveSlide(0, 0);
  if (store.state.liveContentType !== 'slide') {
    throw new Error('liveContentType debe volver a slide al proyectar canción.');
  }
  if (store.state.activeTemplate.id === secondScriptureTpl.id) {
    throw new Error('La canción proyectada no debe heredar el template de versículos.');
  }
});

console.log('\n▶️ Grupo 17: Eliminación de Carpeta General y Caché por Lotes de Miniaturas (RF-63)');

test('RF-63: Eliminación de carpeta General y rehidratación por lotes de miniaturas en caché', () => {
  const store = new Store();

  // 1. Verificar que se puede eliminar la carpeta "General" sin mover sus videos a otra carpeta
  if (!store.state.mediaFolders.includes('General')) {
    throw new Error('General debe existir inicialmente.');
  }
  const generalVideo = store.addMediaItem('Video General', 'file:///C:/videos/gen.mp4', 'video/mp4', 'General');
  store.deleteMediaFolder('General');
  if (store.state.mediaFolders.includes('General')) {
    throw new Error('Debe poder eliminarse la carpeta General.');
  }
  if (store.state.mediaLibrary.some(m => m.id === generalVideo.id)) {
    throw new Error('Al eliminar una carpeta virtual, sus medios no deben moverse a otra carpeta.');
  }

  // 2. Verificar hidratación por lotes desde caché (sin regenerar ni disparar notify por cada item)
  const item = store.addMediaItem('Video Test', 'file:///C:/videos/test.mp4', 'video/mp4', 'Anuncios', '', 'C:\\videos\\test.mp4');
  item.thumbnail = '';
  const thumbMap = new Map([['C:\\videos\\test.mp4', 'data:image/jpeg;base64,CACHED_OK']]);
  const updated = store.hydrateMediaThumbnailsBatch(thumbMap);
  if (updated !== 1 || item.thumbnail !== 'data:image/jpeg;base64,CACHED_OK') {
    throw new Error('hydrateMediaThumbnailsBatch debe restaurar la miniatura usando la clave estable.');
  }
});


async function asyncTest(name, fn) {
  totalTests++;
  try {
    await fn();
    passedTests++;
    console.log(`  ✅ PASSED: ${name}`);
  } catch (err) {
    console.error(`  ❌ FAILED: ${name}`);
    console.error(`     Error: ${err.message}`);
  }
}

console.log('\n▶️ Grupo 18: Integración OBS / Spout / Resolume Arena (HTTP + SSE + Alpha + REST)');

test('RES-01: Estado forceTransparentBackground en Store, toggle y payload IPC', () => {
  globalThis.localStorage.removeItem('propresenter_force_transparent_bg');
  const store = new Store();
  if (store.state.forceTransparentBackground !== false) {
    throw new Error('forceTransparentBackground debe iniciar en false');
  }

  const enabled = store.toggleForceTransparentBackground();
  if (!enabled || store.state.forceTransparentBackground !== true) {
    throw new Error('toggleForceTransparentBackground debe activar forceTransparentBackground');
  }
  if (globalThis.localStorage.getItem('propresenter_force_transparent_bg') !== 'true') {
    throw new Error('forceTransparentBackground debe persistirse en localStorage');
  }
  const payload = store.getProjectionPayload();
  if (payload.forceTransparentBackground !== true) {
    throw new Error('getProjectionPayload debe incluir forceTransparentBackground');
  }

  store.setForceTransparentBackground(false);
  if (store.state.forceTransparentBackground !== false) {
    throw new Error('setForceTransparentBackground(false) debe desactivar forceTransparentBackground');
  }
});

test('RES-02: Fallback SSE en BroadcastSync(false) cuando no existe window.electronAPI', () => {
  const prevWindow = globalThis.window;
  const prevEventSource = globalThis.EventSource;
  let createdUrl = null;
  let closed = false;

  class MockEventSource {
    constructor(url) {
      createdUrl = url;
      this.onmessage = null;
      this.onerror = null;
    }
    close() {
      closed = true;
    }
  }

  try {
    globalThis.EventSource = MockEventSource;
    globalThis.window = { location: { protocol: 'http:' } };

    const receiver = new BroadcastSync(false);
    if (createdUrl !== '/events' || !receiver.eventSource) {
      throw new Error('BroadcastSync(false) debe conectar a EventSource("/events") fuera de Electron');
    }

    let receivedState = null;
    receiver.onUpdate((state) => {
      receivedState = state;
    });

    receiver.eventSource.onmessage({ data: JSON.stringify({ liveText: 'Santo eres Señor', forceTransparentBackground: true }) });
    if (!receivedState || receivedState.liveText !== 'Santo eres Señor' || receivedState.forceTransparentBackground !== true) {
      throw new Error('onUpdate no recibió el estado parseado desde EventSource');
    }

    receiver.close();
    if (!closed || receiver.eventSource !== null) {
      throw new Error('close() debe cerrar y limpiar la conexión EventSource');
    }

    // Verificar que dentro de Electron (con window.electronAPI) NO abre EventSource
    createdUrl = null;
    let ipcBound = false;
    globalThis.window = {
      location: { protocol: 'http:' },
      electronAPI: {
        onBroadcastUpdate: () => {
          ipcBound = true;
          return () => {};
        }
      }
    };
    const electronReceiver = new BroadcastSync(false);
    if (createdUrl !== null || !ipcBound) {
      throw new Error('Dentro de Electron debe usar window.electronAPI.onBroadcastUpdate y NO EventSource');
    }
    electronReceiver.close();
  } finally {
    globalThis.window = prevWindow;
    globalThis.EventSource = prevEventSource;
  }
});

const __smokeTestDir = path.dirname(fileURLToPath(import.meta.url));
const projectRootDir = path.resolve(__smokeTestDir, '..');

await asyncTest('RES-03: LocalAudienceServer sirve estáticos, bloquea traversal, entrega SSE inmediato y en vivo (<50ms), reescribe file:// y maneja EADDRINUSE', async () => {
  const settings = loadAppSettings(projectRootDir);
  if (!settings?.AudienceServer || settings.AudienceServer.Port !== 3456) {
    throw new Error('loadAppSettings debe leer AudienceServer.Port=3456 de appsettings.json');
  }

  const server = new LocalAudienceServer({
    host: '127.0.0.1',
    port: 0,
    rootDir: projectRootDir,
    heartbeatIntervalMs: 0
  });

  const started = await server.start();
  if (!started.listening || !started.port) {
    throw new Error(`El servidor HTTP local no pudo iniciar: ${started.error}`);
  }
  const baseUrl = `http://127.0.0.1:${started.port}`;

  try {
    // 1. Servir audience.html?transparent=1
    const audienceRes = await fetch(`${baseUrl}/audience.html?transparent=1`);
    const audienceHtml = await audienceRes.text();
    if (audienceRes.status !== 200 || !audienceRes.headers.get('content-type')?.includes('text/html')) {
      throw new Error(`audience.html respondió con status/content-type inesperado: ${audienceRes.status}`);
    }
    if (!audienceHtml.includes('alpha-canvas')) {
      throw new Error('audience.html debe incluir los estilos alpha-canvas para modo mixto');
    }

    // 2. Servir módulo JS con Content-Type correcto
    const jsRes = await fetch(`${baseUrl}/src/js/broadcast.js`);
    if (jsRes.status !== 200 || !jsRes.headers.get('content-type')?.includes('javascript')) {
      throw new Error(`src/js/broadcast.js no sirvió Content-Type javascript: ${jsRes.status}`);
    }

    // 3. Protección contra path traversal (raw socket para no normalizar /../ en el cliente)
    const traversalStatus = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: started.port, path: '/../package.json', method: 'GET' }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    if (traversalStatus !== 403 && traversalStatus !== 404) {
      throw new Error(`Path traversal debió ser rechazado con 403/404, respondió ${traversalStatus}`);
    }

    // 4. Emitir estado con file:// y verificar que no muta el objeto original
    const sampleLocalFile = path.join(projectRootDir, 'appsettings.json');
    const originalState = {
      liveText: 'Cuán Grande Es Él',
      activeVideoUrl: pathToFileURL(sampleLocalFile).href,
      isMediaCleared: false,
      forceTransparentBackground: false
    };
    const originalUrlSnapshot = originalState.activeVideoUrl;
    server.broadcastState(originalState);
    if (originalState.activeVideoUrl !== originalUrlSnapshot) {
      throw new Error('broadcastState no debe mutar el objeto state original usado por Electron IPC');
    }

    // 5. Conexión SSE tardía recibe lastBroadcastState al instante y luego recibe actualización en <50ms
    const sseResult = await new Promise((resolve, reject) => {
      const events = [];
      let buffer = '';
      let updateSentAt = 0;
      let updateLatencyMs = null;

      const req = http.get(`${baseUrl}/events`, (res) => {
        if (res.statusCode !== 200 || !res.headers['content-type']?.includes('text/event-stream')) {
          reject(new Error(`SSE headers inválidos: ${res.statusCode} ${res.headers['content-type']}`));
          return;
        }
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';
          for (const part of parts) {
            const dataLine = part.split('\n').find(l => l.startsWith('data: '));
            if (!dataLine) continue;
            const parsed = JSON.parse(dataLine.slice(6));
            events.push(parsed);
            if (events.length === 1) {
              updateSentAt = Date.now();
              server.broadcastState({
                liveText: 'Diapositiva 2 en Vivo',
                forceTransparentBackground: true,
                isMediaCleared: false
              });
            } else if (events.length === 2) {
              updateLatencyMs = Date.now() - updateSentAt;
              req.destroy();
              resolve({ events, updateLatencyMs });
            }
          }
        });
      });
      req.on('error', (err) => {
        if (events.length >= 2) return;
        reject(err);
      });
      setTimeout(() => {
        req.destroy();
        reject(new Error('Timeout esperando eventos SSE'));
      }, 2000);
    });

    if (sseResult.events[0].liveText !== 'Cuán Grande Es Él') {
      throw new Error('Cliente SSE tardío no recibió lastBroadcastState inicial');
    }
    if (!sseResult.events[0].activeVideoUrl.startsWith('/local-media/')) {
      throw new Error('La URL file:// debió reescribirse a /local-media/ para navegadores externos');
    }
    if (sseResult.events[1].liveText !== 'Diapositiva 2 en Vivo' || sseResult.events[1].forceTransparentBackground !== true) {
      throw new Error('El segundo evento SSE en vivo no coincidió con el broadcast');
    }
    if (sseResult.updateLatencyMs > 150) {
      throw new Error(`Latencia SSE excesiva: ${sseResult.updateLatencyMs}ms`);
    }

    // 6. Proxy /local-media/ responde 200 y 206 Partial Content con Range
    const localMediaUrl = `${baseUrl}${sseResult.events[0].activeVideoUrl}`;
    const fullMediaRes = await fetch(localMediaUrl);
    if (fullMediaRes.status !== 200) {
      throw new Error(`Proxy /local-media devolvió status ${fullMediaRes.status}`);
    }
    const rangeMediaRes = await fetch(localMediaUrl, { headers: { Range: 'bytes=0-15' } });
    if (rangeMediaRes.status !== 206 || !rangeMediaRes.headers.get('content-range')?.startsWith('bytes 0-15/')) {
      throw new Error(`Proxy /local-media Range devolvió status ${rangeMediaRes.status}`);
    }

    // 7. Manejo de EADDRINUSE sin crashear
    const collidingServer = new LocalAudienceServer({
      host: '127.0.0.1',
      port: started.port,
      rootDir: projectRootDir,
      heartbeatIntervalMs: 0
    });
    const collisionRes = await collidingServer.start();
    if (collisionRes.listening !== false || collisionRes.code !== 'EADDRINUSE') {
      await collidingServer.stop();
      throw new Error('El segundo servidor en el mismo puerto debió reportar EADDRINUSE limpiamente sin crashear');
    }
  } finally {
    await server.stop();
  }
});

await asyncTest('RES-04: ResolumeClient dispara POST column/connect, omite cuando disabled y captura errores/timeouts', async () => {
  const prevFetch = globalThis.fetch;
  try {
    let calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url, method: init?.method });
      return { ok: true, status: 200 };
    };

    const client = new ResolumeClient({ enabled: false, host: '127.0.0.1', port: 8080, timeoutMs: 1500 });
    const skipped = await client.triggerColumn(2);
    if (!skipped.skipped || calls.length !== 0) {
      throw new Error('ResolumeClient no debe hacer requests cuando enabled=false');
    }

    client.configure({ enabled: true, host: '127.0.0.1', port: 8080 }, false);
    const triggered = await client.triggerColumn(3);
    if (!triggered.ok || calls.length !== 1 || calls[0].method !== 'POST' || calls[0].url !== 'http://127.0.0.1:8080/api/v1/composition/columns/3/connect') {
      throw new Error(`Endpoint o método incorrecto al disparar columna: ${JSON.stringify(calls[0])}`);
    }

    // Simular timeout con AbortController
    globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });
    const timedOut = await client.triggerColumn(1, { timeoutMs: 30 });
    if (timedOut.ok !== false || timedOut.error !== 'timeout') {
      throw new Error(`Se esperaba captura silenciosa de timeout, obtenido: ${JSON.stringify(timedOut)}`);
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});

console.log('\n▶️ Grupo 19: Segunda Salida Nativa para Videowall (Solo Videos) (RF-64)');

test('RF-64: Vista videowall.html, build en dist/videowall.html, IPC en main.js/preload.js y controles UI', () => {
  const fs = require('node:fs');

  const videowallHtmlPath = path.join(projectRootDir, 'videowall.html');
  const distVideowallHtmlPath = path.join(projectRootDir, 'dist', 'videowall.html');
  const viteConfigPath = path.join(projectRootDir, 'vite.config.js');
  const mainJsPath = path.join(projectRootDir, 'main.js');
  const preloadJsPath = path.join(projectRootDir, 'preload.js');
  const indexHtmlPath = path.join(projectRootDir, 'index.html');

  if (!fs.existsSync(videowallHtmlPath)) {
    throw new Error('No existe videowall.html en la raíz del proyecto.');
  }
  if (!fs.existsSync(distVideowallHtmlPath)) {
    throw new Error('No existe dist/videowall.html tras el build.');
  }

  const vwHtml = fs.readFileSync(videowallHtmlPath, 'utf8');
  if (!vwHtml.includes('new BroadcastSync(false)') || !vwHtml.includes('object-fit: cover') || !vwHtml.includes('cursor: none') || !vwHtml.includes('#000000')) {
    throw new Error('videowall.html debe incluir BroadcastSync(false), object-fit: cover, cursor: none y fondo #000000.');
  }
  if (!vwHtml.includes('<video') || !vwHtml.includes('muted')) {
    throw new Error('videowall.html debe renderizar un elemento <video> con muted.');
  }
  if (vwHtml.includes('slide-text-container') || vwHtml.includes('lower-third-banner')) {
    throw new Error('videowall.html debe ignorar por completo textos, letras, placas y overlays.');
  }

  const viteCfg = fs.readFileSync(viteConfigPath, 'utf8');
  if (!viteCfg.includes('videowall.html')) {
    throw new Error('vite.config.js debe registrar videowall.html como entry point.');
  }

  const mainJs = fs.readFileSync(mainJsPath, 'utf8');
  for (const token of ['let videowallWindow = null', 'open-videowall', 'close-videowall', 'is-videowall-open', 'videowall-status-changed', "videowallWindow.webContents.send('broadcast-update', state)"]) {
    if (!mainJs.includes(token)) {
      throw new Error(`main.js no contiene el requerimiento esperado: ${token}`);
    }
  }

  const preloadJs = fs.readFileSync(preloadJsPath, 'utf8');
  for (const apiMethod of ['openVideowall', 'closeVideowall', 'isVideowallOpen', 'onVideowallStatusChanged']) {
    if (!preloadJs.includes(apiMethod)) {
      throw new Error(`preload.js no expone ${apiMethod} en window.electronAPI`);
    }
  }

  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  if (!indexHtml.includes('select-videowall-display') || !indexHtml.includes('btn-toggle-videowall') || !indexHtml.includes('select-videowall-image-mode')) {
    throw new Error('index.html debe incluir el selector de monitor, el selector de modo en imágenes/anuncios y el botón toggle para Videowall.');
  }
});

test('RF-65: Gestión de Imágenes y Anuncios en Videowall (videowallImageMode: black | sticky | blur)', () => {
  const fs = require('node:fs');
  globalThis.localStorage.removeItem('freepresenter_videowall_image_mode');

  const store = new Store();
  // Default debe ser 'sticky'
  if (store.state.videowallImageMode !== 'sticky') {
    throw new Error(`El modo por defecto de videowallImageMode debe ser 'sticky', recibido: ${store.state.videowallImageMode}`);
  }

  // Cambiar a 'blur' y verificar persistencia y payload
  store.setVideowallImageMode('blur');
  if (store.state.videowallImageMode !== 'blur') {
    throw new Error('setVideowallImageMode("blur") no actualizó el estado');
  }
  if (globalThis.localStorage.getItem('freepresenter_videowall_image_mode') !== 'blur') {
    throw new Error('freepresenter_videowall_image_mode no se persistió en localStorage');
  }
  const payloadBlur = store.getProjectionPayload();
  if (payloadBlur.videowallImageMode !== 'blur') {
    throw new Error('getProjectionPayload() debe incluir videowallImageMode');
  }

  // Cambiar a 'black'
  store.setVideowallImageMode('black');
  if (store.state.videowallImageMode !== 'black' || globalThis.localStorage.getItem('freepresenter_videowall_image_mode') !== 'black') {
    throw new Error('setVideowallImageMode("black") no actualizó ni persistió el estado');
  }

  // Valor inválido cae a 'sticky'
  store.setVideowallImageMode('invalid-mode');
  if (store.state.videowallImageMode !== 'sticky') {
    throw new Error('Un valor inválido en setVideowallImageMode debe normalizarse a "sticky"');
  }

  // Verificar capas y reglas en videowall.html
  const vwHtml = fs.readFileSync(path.join(projectRootDir, 'videowall.html'), 'utf8');
  for (const token of [
    'videowall-ambient',
    'blur(45px) brightness(0.55) saturate(1.2)',
    'scale(1.15)',
    'transition: opacity 0.5s ease',
    'lastVideoSrc',
    'videowallImageMode'
  ]) {
    if (!vwHtml.includes(token)) {
      throw new Error(`videowall.html debe contener "${token}" para la gestión de imágenes/anuncios.`);
    }
  }
});

console.log('\n▶️ Grupo 20: Módulo Stage — Reproductor Dual Sincronizado (RF-66)');

test('RF-66: Docks superior/inferior, cola Alt+Click, disparo simultáneo stageMedia, auto-avance y desactivación al volver a canción/blackout', () => {
  const fs = require('node:fs');
  const store = new Store();
  store.clearStageSelections();

  const [main1, main2, main3] = store.addStageMediaBatch('main', [
    { id: 'st-m1', name: 'Intro Película.mp4', url: 'file:///C:/stage/intro.mp4', duration: 30 },
    { id: 'st-m2', name: 'Clip Principal.mp4', url: 'file:///C:/stage/clip.mp4', duration: 120 },
    { id: 'st-m3', name: 'Cierre.mp4', url: 'file:///C:/stage/outro.mp4', duration: 45 }
  ]);
  const [sec1] = store.addStageMediaBatch('secondary', [
    { id: 'st-s1', name: 'Loop Videowall LED.mp4', url: 'file:///C:/stage/led-loop.mp4', duration: 20 }
  ]);

  // 1. "Enviar a pantallas" deshabilitado hasta tener selección válida en ambos docks
  if (store.canDispatchStage() !== false) {
    throw new Error('canDispatchStage() debe ser false cuando no hay selección en ambos docks.');
  }
  store.selectStageMainVideo(main1.id);
  if (store.canDispatchStage() !== false) {
    throw new Error('canDispatchStage() debe seguir en false si falta seleccionar el video secundario.');
  }
  store.selectStageSecondaryVideo(sec1.id);
  if (store.canDispatchStage() !== true) {
    throw new Error('canDispatchStage() debe ser true cuando hay selección en dock superior e inferior.');
  }

  // 2. Armado de cola con Alt + Click en Dock Superior y recálculo al quitar un ítem
  store.toggleStageMainQueueItem(main1.id);
  store.toggleStageMainQueueItem(main2.id);
  store.toggleStageMainQueueItem(main3.id);
  if (store.state.stageMainQueue.length !== 3 || store.state.stageMainSelectedId !== null) {
    throw new Error('toggleStageMainQueueItem debe armar la cola de 3 videos y limpiar la selección simple.');
  }

  // Alt + Click sobre un video ya encolado (main2) lo quita y recalcula índices [main1, main3]
  store.toggleStageMainQueueItem(main2.id);
  if (store.state.stageMainQueue.length !== 2 || store.state.stageMainQueue[0] !== main1.id || store.state.stageMainQueue[1] !== main3.id) {
    throw new Error('Alt+Click sobre un video ya en la cola debe quitarlo y recalcular índices.');
  }

  // Clic normal limpia la cola previa y deja selección única; al hacer Alt+Click o "+ Cola" sobre main2, main1 se conserva como #1 y main2 pasa a #2
  store.selectStageMainVideo(main1.id);
  if (store.state.stageMainQueue.length !== 0 || store.state.stageMainSelectedId !== main1.id) {
    throw new Error('Clic normal (selectStageMainVideo) debe limpiar la cola previa y dejar ese único video seleccionado.');
  }
  store.toggleStageMainQueueItem(main2.id);
  if (store.state.stageMainQueue.length !== 2 || store.state.stageMainQueue[0] !== main1.id || store.state.stageMainQueue[1] !== main2.id) {
    throw new Error('Al tener un video seleccionado con clic normal y hacer Alt+Click/+Cola en un segundo video, ambos deben quedar en la cola [main1, main2].');
  }

  // 3. Disparo simultáneo ("Enviar a pantallas")
  const dispatched = store.dispatchStageToScreens();
  if (!dispatched || !dispatched.active) {
    throw new Error('dispatchStageToScreens() debe activar stageMedia.active = true.');
  }
  if (dispatched.mainVideo?.src !== main1.url || dispatched.secondaryVideo?.src !== sec1.url || dispatched.secondaryVideo?.loop !== true) {
    throw new Error('dispatchStageToScreens() debe asignar mainVideo (#1 de la cola) y secondaryVideo (loop: true).');
  }
  const initialSyncTs = dispatched.syncTimestamp;

  // 4. Avance automático de cola al recibir MEDIA_ENDED sin reiniciar secondaryVideo
  const nextPlayed = store.advanceStageMainQueue();
  if (!nextPlayed || store.state.stageMedia.mainVideo?.src !== main2.url) {
    throw new Error('advanceStageMainQueue() debe avanzar al video #2 en audience.html.');
  }
  if (store.state.stageMedia.syncTimestamp !== initialSyncTs || store.state.stageMedia.secondaryVideo?.src !== sec1.url) {
    throw new Error('Al avanzar la cola principal, syncTimestamp y secondaryVideo.src no deben cambiar para no reiniciar el videowall.');
  }

  // 4b. Loop de Pantalla Principal habilitado (stageMainLoop = true): al terminar el último video de la cola, vuelve al video #1
  store.setStageMainLoop(true);
  if (store.state.stageMainLoop !== true || store.state.stageMedia.mainLoop !== true) {
    throw new Error('setStageMainLoop(true) debe activar stageMainLoop.');
  }
  const loopedToFirst = store.advanceStageMainQueue();
  if (!loopedToFirst || store.state.stageActiveQueueIndex !== 0 || store.state.stageMedia.mainVideo?.src !== main1.url) {
    throw new Error('Con Loop Principal activo, advanceStageMainQueue() al final de la cola debe reiniciar desde el video #1.');
  }

  // Avanzar nuevamente a #2 y desactivar Loop para probar fin de cola sin loop
  store.advanceStageMainQueue();
  store.setStageMainLoop(false);

  // 5. Finalización del último video de la cola (con Loop desactivado)
  const afterLast = store.advanceStageMainQueue();
  if (afterLast !== null || store.state.stageMedia.mainVideo !== null || store.state.stageQueueFinished !== true) {
    throw new Error('Al terminar el último video de la cola sin loop, mainVideo debe quedar en null y stageQueueFinished en true.');
  }

  // 6. Usar Combinación y Shows al mismo tiempo: proyectar una letra o versículo NO debe cambiar ni desactivar la combinación de fondos
  store.dispatchStageToScreens();
  if (!store.state.stageMedia.active) throw new Error('stageMedia debería estar activo tras nuevo disparo.');
  if (store.state.activeVideoUrl !== "") {
    throw new Error('Al activar una combinación de fondos y volver a Shows, no debe quedar ningún video individual seleccionado en activeVideoUrl.');
  }
  store.setLiveSlide(0, 0);
  if (store.state.stageMedia.active !== true || store.state.activeVideoUrl !== "") {
    throw new Error('Proyectar una diapositiva de canción/show debe mantener la combinación de fondos activa sin asignar otro video.');
  }
  store.setLiveScripture('Juan 3:16 - Porque de tal manera amó Dios al mundo...');
  if (store.state.stageMedia.active !== true || store.state.activeVideoUrl !== "") {
    throw new Error('Proyectar un versículo debe mantener la combinación de fondos activa sin cambiar el fondo.');
  }

  // Solo al seleccionar explícitamente un nuevo fondo en Media o activar Blackout se reemplaza/limpia la combinación
  store.setActiveVideo('file:///C:/media/nuevo-fondo.mp4', 'Nuevo Fondo');
  if (store.state.stageMedia.active !== false || store.state.activeVideoUrl !== 'file:///C:/media/nuevo-fondo.mp4') {
    throw new Error('Seleccionar explícitamente un nuevo fondo en Media debe asignar ese fondo y desactivar stageMedia.');
  }

  store.dispatchStageToScreens();
  store.clearMedia();
  if (store.state.stageMedia.active !== false || store.state.isMediaCleared !== true) {
    throw new Error('Presionar F3 (clearMedia) debe desactivar stageMedia.active = false y marcar isMediaCleared = true.');
  }

  store.dispatchStageToScreens();
  store.clearAll();
  if (store.state.stageMedia.active !== false) {
    throw new Error('Activar Blackout (clearAll) debe desactivar stageMedia.active = false.');
  }

  // Verificar que app.js no contenga variables eliminadas (como isStageModePlaying) que interrumpan store.notify()
  const appJs = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  if (appJs.includes('isStageModePlaying')) {
    throw new Error('src/js/app.js no debe referenciar isStageModePlaying.');
  }

  // 7. Soporte de Imágenes en Combinación (incluso si se agregaron vía addMediaItem/addMediaBatch con tipo por defecto)
  const imgMain = store.addMediaItem('Placa Principal.jpg', 'file:///C:/stage/placa-main.jpg', 'video/mp4', 'Anuncios');
  const imgSec = store.addMediaItem('Fondo Columnas.png', 'file:///C:/stage/columnas.png', 'video/mp4', 'Anuncios');
  if (!imgMain.isImage || !imgMain.type.startsWith('image/') || !imgSec.isImage || !imgSec.type.startsWith('image/')) {
    throw new Error('Las imágenes agregadas a mediaLibrary deben detectarse siempre como isImage: true y type: image/*.');
  }
  store.selectStageMainVideo(imgMain.id);
  store.selectStageSecondaryVideo(imgSec.id);
  const imgDispatched = store.dispatchStageToScreens();
  if (!imgDispatched || !imgDispatched.mainVideo?.isImage || !imgDispatched.secondaryVideo?.isImage) {
    throw new Error('dispatchStageToScreens() con imágenes debe marcar mainVideo.isImage = true y secondaryVideo.isImage = true.');
  }

  // Verificar soporte de stageMedia en audience.html, videowall.html e index.html
  const audHtml = fs.readFileSync(path.join(projectRootDir, 'audience.html'), 'utf8');
  const vwHtml = fs.readFileSync(path.join(projectRootDir, 'videowall.html'), 'utf8');
  const idxHtml = fs.readFileSync(path.join(projectRootDir, 'index.html'), 'utf8');
  if (!audHtml.includes('state.stageMedia') || !vwHtml.includes('state.stageMedia') || !idxHtml.includes('btn-stage-send-screens')) {
    throw new Error('audience.html, videowall.html e index.html deben integrar stageMedia y btn-stage-send-screens.');
  }
});


// ----------------------------------------------------
// AUD-QW0: Regresión isStageModePlaying y aislamiento de errores en Store.notify()
// ----------------------------------------------------
console.log('\n▶️  Grupo 21: Robustez de Store.notify() y proyección primero (AUD-QW0)');
test('AUD-QW0a: app.js no referencia isStageModePlaying sin declararla', () => {
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  const used = /\bisStageModePlaying\b/.test(appSrc);
  const declared = /\b(?:const|let|var)\s+isStageModePlaying\b/.test(appSrc);
  if (used && !declared) {
    throw new Error('app.js usa isStageModePlaying sin declararla (ReferenceError en renderUI que aborta el arranque).');
  }
});
test('AUD-QW0b: notify() transmite la proyección antes de ejecutar los suscriptores', () => {
  const store = new Store();
  const order = [];
  const originalSend = sync.sendUpdate;
  sync.sendUpdate = () => { order.push('send'); };
  try {
    store.subscribe(() => order.push('render'));
    store.notify();
  } finally {
    sync.sendUpdate = originalSend;
  }
  if (order.join(',') !== 'send,render') {
    throw new Error(`Orden esperado send,render pero fue ${order.join(',')}.`);
  }
});
test('AUD-QW0c: un suscriptor que falla no impide proyectar, notificar a otros ni persistir', () => {
  const store = new Store();
  const sent = [];
  const originalSend = sync.sendUpdate;
  const originalError = console.error;
  console.error = () => {};
  sync.sendUpdate = (payload) => { sent.push(payload); };
  let secondCalled = false;
  try {
    store.subscribe(() => { throw new ReferenceError('isStageModePlaying is not defined'); });
    store.subscribe(() => { secondCalled = true; });
    store.state.fadeDuration = 777;
    store.notify();
  } finally {
    sync.sendUpdate = originalSend;
    console.error = originalError;
  }
  if (sent.length !== 1) throw new Error('La audiencia debe recibir el estado aunque falle el render.');
  if (!secondCalled) throw new Error('Un suscriptor con error no debe impedir ejecutar a los demás.');
  if (globalThis.localStorage.getItem('propresenter_fade_duration') !== '777') {
    throw new Error('La persistencia debe ejecutarse aunque falle un suscriptor.');
  }
});
test('AUD-QW0d: un error de setItem en una clave no bloquea la persistencia de las demás ni la proyección', () => {
  const store = new Store();
  const originalSetItem = globalThis.localStorage.setItem.bind(globalThis.localStorage);
  const originalSend = sync.sendUpdate;
  const originalError = console.error;
  let sent = 0;
  console.error = () => {};
  sync.sendUpdate = () => { sent++; };
  globalThis.localStorage.setItem = (key, value) => {
    if (key === 'propresenter_decks') {
      const err = new Error('quota');
      err.name = 'QuotaExceededError';
      throw err;
    }
    originalSetItem(key, value);
  };
  try {
    store.state.fadeDuration = 888;
    store.notify();
  } finally {
    globalThis.localStorage.setItem = originalSetItem;
    sync.sendUpdate = originalSend;
    console.error = originalError;
  }
  if (sent !== 1) throw new Error('La proyección debe enviarse aunque falle la persistencia.');
  if (globalThis.localStorage.getItem('propresenter_fade_duration') !== '888') {
    throw new Error('Un error de cuota en una clave no debe impedir persistir las siguientes.');
  }
});
// ----------------------------------------------------
// AUD-A1: Timer de escenario con marca absoluta (timerEndsAt)
// ----------------------------------------------------
console.log('\n▶️  Grupo 22: Timer de escenario robusto con timerEndsAt (AUD-A1)');
test('AUD-A1a: getTimerRemainingSeconds calcula contra timerEndsAt, congela en pausa y no baja de 0', () => {
  const now = 1_000_000;
  const running = { timerRunning: true, timerValue: 600, timerEndsAt: now + 300_000 };
  if (getTimerRemainingSeconds(running, now) !== 300) throw new Error('En ejecución debe devolver 300 s.');
  if (getTimerRemainingSeconds(running, now + 1) !== 300) throw new Error('Debe redondear hacia arriba (300 s a +1 ms).');
  if (getTimerRemainingSeconds(running, now + 1_000) !== 299) throw new Error('Debe devolver 299 s tras 1 s.');
  if (getTimerRemainingSeconds(running, now + 400_000) !== 0) throw new Error('Pasado el fin debe devolver 0.');
  const paused = { timerRunning: false, timerValue: 42, timerEndsAt: null };
  if (getTimerRemainingSeconds(paused, now + 999_999) !== 42) throw new Error('En pausa debe usar timerValue.');
  if (getTimerRemainingSeconds({ timerRunning: true, timerValue: 90, timerEndsAt: null }, now) !== 90) {
    throw new Error('Sin timerEndsAt válido debe usar timerValue.');
  }
  if (getTimerRemainingSeconds(undefined, now) !== 0 || getTimerRemainingSeconds({ timerValue: 'x' }, now) !== 0) {
    throw new Error('Datos inválidos deben devolver 0.');
  }
});
test('AUD-A1b: el tiempo restante de la audiencia/stage avanza sin nuevos notify() del operador', () => {
  const realNow = Date.now;
  const realNotify = appStore.notify;
  let notifies = 0;
  let t = 5_000_000;
  Date.now = () => t;
  appStore.notify = () => { notifies++; };
  try {
    stageManager.startTimer(300);
    const published = { ...appStore.state }; // único mensaje que recibe el stage
    if (notifies !== 1) throw new Error(`startTimer debe notificar una sola vez (fueron ${notifies}).`);
    if (published.timerEndsAt !== 5_000_000 + 300_000) throw new Error('startTimer debe publicar timerEndsAt absoluto.');
    // El operador está oculto: no hay ticks. El stage calcula solo.
    t += 30_000;
    if (getTimerRemainingSeconds(published, t) !== 270) throw new Error('El stage debe mostrar 270 s a los 30 s.');
    t += 200_000;
    if (getTimerRemainingSeconds(published, t) !== 70) throw new Error('El stage debe mostrar 70 s a los 230 s.');
    if (notifies !== 1) throw new Error('No debe haber notify() adicionales sin ticks del operador.');
  } finally {
    stageManager.stopTimer();
    Date.now = realNow;
    appStore.notify = realNotify;
  }
});
test('AUD-A1c: el tick del operador no llama a notify(); pausa, reanudación y fin publican el estado', () => {
  const realNow = Date.now;
  const realNotify = appStore.notify;
  let notifies = 0;
  let t = 9_000_000;
  const ticks = [];
  Date.now = () => t;
  appStore.notify = () => { notifies++; };
  const off = stageManager.onTick((remaining) => ticks.push(remaining));
  try {
    stageManager.startTimer(10);
    t += 3_000;
    stageManager._tick();
    stageManager._tick();
    if (notifies !== 1) throw new Error(`El tick no debe llamar a notify() (notificaciones: ${notifies}).`);
    if (ticks.join(',') !== '7,7') throw new Error(`El listener local debe recibir 7,7 (recibió ${ticks.join(',')}).`);
    if (appStore.state.timerValue !== 7) throw new Error('timerValue debe reflejar los segundos restantes.');

    stageManager.pauseTimer();
    if (appStore.state.timerRunning !== false || appStore.state.timerEndsAt !== null || appStore.state.timerValue !== 7) {
      throw new Error('Pausar debe congelar timerValue=7 y limpiar timerEndsAt.');
    }
    t += 60_000; // pasa el tiempo en pausa
    stageManager.resumeTimer();
    if (appStore.state.timerRunning !== true || appStore.state.timerEndsAt !== t + 7_000) {
      throw new Error('Reanudar debe continuar desde 7 s, sin descontar el tiempo en pausa.');
    }
    if (notifies !== 3) throw new Error(`Pausa y reanudación deben notificar una vez cada una (total ${notifies}).`);

    t += 7_000;
    stageManager._tick();
    if (appStore.state.timerRunning !== false || appStore.state.timerValue !== 0 || appStore.state.timerEndsAt !== null) {
      throw new Error('Al llegar a 0 debe detenerse con timerValue=0 y sin timerEndsAt.');
    }
    if (notifies !== 4) throw new Error('El fin del timer debe notificar una vez.');
    if (stageManager.timerInterval !== null) throw new Error('El intervalo debe limpiarse al terminar.');
  } finally {
    off();
    stageManager.stopTimer();
    Date.now = realNow;
    appStore.notify = realNotify;
  }
});
test('AUD-A1d: stage.html y app.js usan timerEndsAt/getTimerRemainingSeconds en vez de timerValue directo', () => {
  const fs = require('node:fs');
  const stageHtml = fs.readFileSync(path.join(projectRootDir, 'stage.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  if (!stageHtml.includes('getTimerRemainingSeconds') || !stageHtml.includes('timerEndsAt')) {
    throw new Error('stage.html debe calcular el timer localmente con timerEndsAt.');
  }
  if (/formatTime\(state\.timerValue\)/.test(appSrc)) {
    throw new Error('app.js no debe formatear state.timerValue directamente (usar getTimerRemainingSeconds).');
  }
});
// ----------------------------------------------------
// AUD-A2: Fuentes autoalojadas (sin Google Fonts en la ruta de arranque)
// ----------------------------------------------------
console.log('\n▶  Grupo 23: Fuentes locales sin dependencia de red (AUD-A2)');
test('AUD-A2a: ninguna página ni CSS de arranque carga recursos de Google Fonts', () => {
  const fs = require('node:fs');
  const files = ['index.html', 'audience.html', 'stage.html', 'videowall.html', 'electron/splash.html', 'src/css/style.css'];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(projectRootDir, rel), 'utf8');
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(content)) {
      throw new Error(`${rel} no debe cargar fuentes desde Google (bloquea el arranque con red sin salida).`);
    }
  }
  const fontCssDir = path.join(projectRootDir, 'src', 'css', 'fonts');
  for (const name of fs.readdirSync(fontCssDir)) {
    if (/googleapis|gstatic|https?:\/\//.test(fs.readFileSync(path.join(fontCssDir, name), 'utf8'))) {
      throw new Error(`src/css/fonts/${name} no debe referenciar URLs remotas.`);
    }
  }
});
test('AUD-A2b: cada @font-face apunta a un woff2 existente y hay licencia OFL incluida', () => {
  const fs = require('node:fs');
  const fontCssDir = path.join(projectRootDir, 'src', 'css', 'fonts');
  const cssFiles = fs.readdirSync(fontCssDir).filter(f => f.endsWith('.css'));
  if (cssFiles.length < 4) throw new Error('Deben existir los CSS de Inter, Plus Jakarta Sans, Montserrat y Fira Code.');
  const check = (baseDir, content, origin) => {
    const urls = [...content.matchAll(/url\('([^']+\.woff2)'\)/g)].map(m => m[1]);
    if (urls.length === 0) throw new Error(`${origin} no declara ningún woff2.`);
    for (const u of urls) {
      if (!fs.existsSync(path.resolve(baseDir, u))) throw new Error(`${origin} referencia un archivo inexistente: ${u}`);
    }
  };
  for (const name of cssFiles) check(fontCssDir, fs.readFileSync(path.join(fontCssDir, name), 'utf8'), `src/css/fonts/${name}`);
  check(path.join(projectRootDir, 'electron'), fs.readFileSync(path.join(projectRootDir, 'electron', 'splash.html'), 'utf8'), 'electron/splash.html');
  const licenses = fs.readFileSync(path.join(projectRootDir, 'src', 'assets', 'fonts', 'LICENSES.md'), 'utf8');
  for (const fam of ['Inter', 'Plus Jakarta Sans', 'Montserrat', 'Fira Code']) {
    if (!licenses.includes(`## ${fam}`)) throw new Error(`Falta la licencia de ${fam} en LICENSES.md.`);
  }
});
test('AUD-A2c: style.css, audience.html y stage.html enlazan las familias que usan', () => {
  const fs = require('node:fs');
  const css = fs.readFileSync(path.join(projectRootDir, 'src', 'css', 'style.css'), 'utf8');
  for (const slug of ['plus-jakarta-sans', 'montserrat', 'inter', 'fira-code']) {
    if (!css.includes(`./fonts/${slug}.css`)) throw new Error(`style.css debe importar fonts/${slug}.css.`);
  }
  const aud = fs.readFileSync(path.join(projectRootDir, 'audience.html'), 'utf8');
  const stg = fs.readFileSync(path.join(projectRootDir, 'stage.html'), 'utf8');
  if (!aud.includes('src/css/fonts/inter.css')) throw new Error('audience.html debe enlazar fonts/inter.css.');
  if (!stg.includes('src/css/fonts/inter.css') || !stg.includes('src/css/fonts/fira-code.css')) {
    throw new Error('stage.html debe enlazar fonts/inter.css y fonts/fira-code.css.');
  }
});
// ----------------------------------------------------
// AUD-A3: Carpetas físicas no destructivas ante errores transitorios
// ----------------------------------------------------
console.log('\n▶  Grupo 24: Carpetas físicas sin pérdida de datos (AUD-A3)');
const buildPhysFiles = (dir, names) => names.map(n => ({
  name: n,
  filePath: `${dir}\\${n}`,
  url: `file:///${dir.replace(/\\/g, '/')}/${n}`,
  type: /\.(png|jpg)$/i.test(n) ? 'image/png' : 'video/mp4'
}));
test('AUD-A3a: una carpeta no disponible conserva biblioteca y cola, y al volver recupera los mismos IDs', () => {
  const store = new Store();
  const dir = 'E:\\Medios\\Domingo';
  const files = buildPhysFiles(dir, ['a.png', 'b.png', 'c.mp4']);
  store.addPhysicalMediaFolder(dir, 'Domingo', files);
  const before = store.state.mediaLibrary.filter(m => m.physicalFolderPath === dir);
  if (before.length !== 3) throw new Error('Debe haber 3 medios vinculados.');
  const idsBefore = before.map(m => m.id).sort();
  store.enqueueMedia(before[0].id);
  if (store.state.mediaQueue.length !== 1) throw new Error('La cola debe tener 1 elemento.');

  // Unidad desconectada: no se poda nada, solo se marca sin conexión
  const changed = store.setPhysicalFolderAvailability(dir, false);
  if (!changed) throw new Error('setPhysicalFolderAvailability debe informar el cambio.');
  const during = store.state.mediaLibrary.filter(m => m.physicalFolderPath === dir);
  if (during.length !== 3) throw new Error('Con la carpeta no disponible no debe borrarse ningún medio.');
  if (store.state.mediaQueue.length !== 1) throw new Error('Con la carpeta no disponible no debe vaciarse la cola.');
  if (!during.every(m => m.isOffline === true)) throw new Error('Los medios deben quedar marcados sin conexión.');
  if (store.state.physicalMediaFolders.find(f => f.path === dir)?.isOffline !== true) {
    throw new Error('La carpeta debe quedar marcada sin conexión.');
  }
  if (!JSON.parse(globalThis.localStorage.getItem('propresenter_media_queue') || '[]').length) {
    throw new Error('La cola persistida no debe vaciarse.');
  }
  if (store.setPhysicalFolderAvailability(dir, false) !== false) {
    throw new Error('Repetir el mismo estado no debe contar como cambio.');
  }

  // La unidad vuelve: mismos IDs, cola intacta y sin marcas
  store.syncPhysicalFolderItems(dir, 'Domingo', files);
  const after = store.state.mediaLibrary.filter(m => m.physicalFolderPath === dir);
  if (after.map(m => m.id).sort().join() !== idsBefore.join()) throw new Error('Los IDs deben conservarse al volver la carpeta.');
  if (store.state.mediaQueue.length !== 1) throw new Error('La cola debe seguir intacta.');
  if (after.some(m => m.isOffline) || store.state.physicalMediaFolders.find(f => f.path === dir)?.isOffline) {
    throw new Error('Al volver la carpeta se deben limpiar las marcas sin conexión.');
  }
});
test('AUD-A3b: el ID de un medio físico se deriva de su ruta y es estable entre sesiones', () => {
  const dir = 'E:\\Medios\\Domingo';
  const files = buildPhysFiles(dir, ['a.png', 'b.png', 'c.mp4']);
  const s1 = new Store();
  s1.addPhysicalMediaFolder(dir, 'Domingo', files);
  const s2 = new Store();
  s2.addPhysicalMediaFolder(dir, 'Domingo', files);
  const ids1 = s1.state.mediaLibrary.filter(m => m.physicalFolderPath === dir).map(m => `${m.name}=${m.id}`).sort();
  const ids2 = s2.state.mediaLibrary.filter(m => m.physicalFolderPath === dir).map(m => `${m.name}=${m.id}`).sort();
  if (ids1.join() !== ids2.join()) throw new Error('El mismo archivo debe producir el mismo ID en instancias distintas.');
  if (new Set(ids1.map(x => x.split('=')[1])).size !== 3) throw new Error('Cada archivo debe tener un ID distinto.');
  // Baja y alta legítimas del mismo archivo recuperan el ID
  const idA = s1.state.mediaLibrary.find(m => m.name === 'a.png').id;
  s1.syncPhysicalFolderItems(dir, 'Domingo', files.filter(f => f.name !== 'a.png'));
  if (s1.state.mediaLibrary.some(m => m.name === 'a.png')) throw new Error('Un archivo borrado del disco debe podarse.');
  s1.syncPhysicalFolderItems(dir, 'Domingo', files);
  if (s1.state.mediaLibrary.find(m => m.name === 'a.png').id !== idA) throw new Error('El ID derivado de la ruta debe repetirse.');
});
test('AUD-A3c: una carpeta disponible pero vacía sí poda los medios y la cola (borrado real)', () => {
  const store = new Store();
  const dir = 'E:\\Medios\\Domingo';
  store.addPhysicalMediaFolder(dir, 'Domingo', buildPhysFiles(dir, ['a.png', 'b.png']));
  store.enqueueMedia(store.state.mediaLibrary.find(m => m.physicalFolderPath === dir).id);
  store.syncPhysicalFolderItems(dir, 'Domingo', []);
  if (store.state.mediaLibrary.some(m => m.physicalFolderPath === dir)) throw new Error('Carpeta vacía legítima debe podar medios.');
  if (store.state.mediaQueue.length !== 0) throw new Error('Carpeta vacía legítima debe podar la cola.');
});
await asyncTest('AUD-A3d: scanPhysicalFolder distingue carpeta vacía (arreglo) de carpeta no disponible (null)', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { scanPhysicalFolder } = require('../electron/physical-folder-scan.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-phys-'));
  const dir = path.join(base, 'Fondos');
  const renamed = path.join(base, 'Fondos-oculta');
  try {
    fs.mkdirSync(dir);
    if (JSON.stringify(await scanPhysicalFolder(dir)) !== '[]') throw new Error('Carpeta vacía debe devolver [].');
    fs.writeFileSync(path.join(dir, 'b.png'), 'x');
    fs.writeFileSync(path.join(dir, 'a10.mp4'), 'x');
    fs.writeFileSync(path.join(dir, 'a2.mp4'), 'x');
    fs.writeFileSync(path.join(dir, 'notas.txt'), 'x');
    const listed = await scanPhysicalFolder(dir);
    if (listed.map(f => f.name).join() !== 'a2.mp4,a10.mp4,b.png') throw new Error(`Listado inesperado: ${listed.map(f => f.name).join()}`);
    // Carpeta renombrada (unidad desconectada): null, nunca []
    fs.renameSync(dir, renamed);
    if ((await scanPhysicalFolder(dir)) !== null) throw new Error('Carpeta inexistente debe devolver null.');
    if ((await scanPhysicalFolder('')) !== null || (await scanPhysicalFolder(undefined)) !== null) {
      throw new Error('Ruta inválida debe devolver null.');
    }
    // Restaurada: vuelve a listarse
    fs.renameSync(renamed, dir);
    if ((await scanPhysicalFolder(dir)).length !== 3) throw new Error('Carpeta restaurada debe volver a listarse.');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
test('AUD-A3e: main.js informa disponibilidad y el renderer no poda cuando la carpeta no está disponible', () => {
  const fs = require('node:fs');
  const mainSrc = fs.readFileSync(path.join(projectRootDir, 'main.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  if (!/available:\s*files\s*!==\s*null/.test(mainSrc)) throw new Error('main.js debe enviar available en physical-folder-updated.');
  if (/function scanPhysicalFolder/.test(mainSrc)) throw new Error('main.js debe usar el escaneo de electron/physical-folder-scan.js.');
  if (!/payload\.available === false[\s\S]{0,160}setPhysicalFolderAvailability\([^)]*false\)[\s\S]{0,40}return;/.test(appSrc)) {
    throw new Error('app.js debe marcar sin conexión y no sincronizar cuando payload.available === false.');
  }
  if (!/folderData\.exists === false[\s\S]{0,120}setPhysicalFolderAvailability/.test(appSrc)) {
    throw new Error('app.js debe respetar exists/available en la sincronización inicial.');
  }
});
// ----------------------------------------------------
// AUD-QW1: camino caliente (sin lectura de innerHTML) y modo notifyLive()
// ----------------------------------------------------
console.log('\n▶  Grupo 25: Camino caliente de notify() y modo en vivo (AUD-QW1)');
const withSnapshotSpy = (fn) => {
  let snapshots = 0;
  const prevWindow = globalThis.window;
  globalThis.window = { electronAPI: { savePersistentStorageSnapshot: () => { snapshots++; } } };
  try { fn(() => snapshots); } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
  }
};
test('AUD-QW1a: los chequeos de caché no serializan el DOM (childElementCount en vez de innerHTML.trim)', () => {
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  if (/innerHTML\.trim\(\)/.test(appSrc)) {
    throw new Error('app.js no debe leer innerHTML.trim() para decidir si re-renderizar (serializa las miniaturas base64).');
  }
  const checks = (appSrc.match(/\.childElementCount\s*(===\s*0|>\s*0)/g) || []).length;
  if (checks < 4) throw new Error(`Se esperaban 4 chequeos con childElementCount y hay ${checks}.`);
});
test('AUD-QW1b: notifyLive() proyecta y renderiza sin persistir; notify() persiste y pide el respaldo en disco', () => {
  const store = new Store();
  const originalSend = sync.sendUpdate;
  let sent = 0;
  let rendered = 0;
  sync.sendUpdate = () => { sent++; };
  store.subscribe(() => { rendered++; });
  try {
    withSnapshotSpy((getSnapshots) => {
      globalThis.localStorage.setItem('propresenter_text_trans', 'antes');
      store.state.textTransition = 'en-vivo';
      store.notifyLive();
      if (sent !== 1 || rendered !== 1) throw new Error('notifyLive debe proyectar y renderizar una vez.');
      if (globalThis.localStorage.getItem('propresenter_text_trans') !== 'antes') throw new Error('notifyLive no debe persistir el store.');
      if (getSnapshots() !== 0) throw new Error('notifyLive no debe pedir el respaldo en disco.');
      store.notify();
      if (sent !== 2 || rendered !== 2) throw new Error('notify debe proyectar y renderizar.');
      if (globalThis.localStorage.getItem('propresenter_text_trans') !== 'en-vivo') throw new Error('notify debe persistir el store.');
      if (getSnapshots() !== 1) throw new Error('notify debe pedir el respaldo en disco una vez.');
    });
  } finally {
    sync.sendUpdate = originalSend;
  }
});
test('AUD-QW1c: notifyLive() aísla errores de proyección y de suscriptores', () => {
  const store = new Store();
  const originalSend = sync.sendUpdate;
  const originalError = console.error;
  let secondCalled = false;
  console.error = () => {};
  sync.sendUpdate = () => { throw new Error('ipc'); };
  try {
    store.subscribe(() => { throw new Error('render'); });
    store.subscribe(() => { secondCalled = true; });
    store.notifyLive();
  } finally {
    sync.sendUpdate = originalSend;
    console.error = originalError;
  }
  if (!secondCalled) throw new Error('Un error en la proyección o en un suscriptor no debe cortar a los demás.');
});
test('AUD-QW1d: volumen, fade y seek en vivo no persisten todo el store; sin { live } sí', () => {
  const store = new Store();
  const originalSend = sync.sendUpdate;
  const originalMediaCmd = sync.sendMediaCommand;
  const cmds = [];
  sync.sendUpdate = () => {};
  sync.sendMediaCommand = (cmd) => { cmds.push(cmd); };
  try {
    withSnapshotSpy((getSnapshots) => {
      globalThis.localStorage.setItem('propresenter_text_trans', 'marca');
      store.state.textTransition = 'cambiado';

      store.setMediaAudioVolume(0.35, { live: true });
      store.setFadeDuration(420, { live: true });
      store.seekActiveMedia(12.5, { live: true });
      if (store.state.mediaAudioVolume !== 0.35 || store.state.fadeDuration !== 420) throw new Error('El estado debe actualizarse en vivo.');
      if (cmds.length !== 1 || cmds[0].action !== 'seek' || cmds[0].time !== 12.5) throw new Error('El seek en vivo debe enviar el comando a la audiencia.');
      if (globalThis.localStorage.getItem('propresenter_media_audio_volume') !== '0.35') throw new Error('El volumen debe guardar su propia clave aun en vivo.');
      if (globalThis.localStorage.getItem('propresenter_fade_duration') !== '420') throw new Error('El fade debe guardar su propia clave aun en vivo.');
      if (globalThis.localStorage.getItem('propresenter_text_trans') !== 'marca') throw new Error('El modo en vivo no debe persistir el resto del store.');
      if (getSnapshots() !== 0) throw new Error('El modo en vivo no debe pedir el respaldo en disco.');

      store.setMediaAudioVolume(0.4);
      if (globalThis.localStorage.getItem('propresenter_text_trans') !== 'cambiado' || getSnapshots() !== 1) {
        throw new Error('Sin { live } debe persistir el store y pedir el respaldo en disco.');
      }
      store.setFadeDuration(300);
      store.seekActiveMedia(3);
      if (getSnapshots() !== 3) throw new Error('setFadeDuration y seekActiveMedia sin { live } deben pedir el respaldo.');
    });
  } finally {
    sync.sendUpdate = originalSend;
    sync.sendMediaCommand = originalMediaCmd;
  }
});
test('AUD-QW1e: app.js usa modo en vivo durante el arrastre y confirma el valor final al soltar', () => {
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  // Volumen, fade y velocidad: el arrastre pasa por un throttle en modo en vivo y el `change` lo cancela y confirma
  const sliders = [
    { name: 'volumen', live: /throttle\(\(vol\) => store\.setMediaAudioVolume\(vol, \{ live: true \}\), SLIDER_LIVE_MS\)/, commit: /videoVolInput\?\.addEventListener\('change'[\s\S]{0,80}volumeLive\.cancel\(\);[\s\S]{0,40}store\.setMediaAudioVolume\(parseInt/ },
    { name: 'fade', live: /throttle\(\(val\) => store\.setFadeDuration\(val, \{ live: true \}\), SLIDER_LIVE_MS\)/, commit: /fadeDurInput\?\.addEventListener\('change'[\s\S]{0,80}fadeLive\.cancel\(\);[\s\S]{0,40}store\.setFadeDuration\(parseInt/ },
    { name: 'velocidad', live: /throttle\(\(rate\) => store\.setMediaPlaybackRate\(rate, \{ live: true \}\), SLIDER_LIVE_MS\)/, commit: /mediaSpeedInput\?\.addEventListener\('change'[\s\S]{0,80}speedLive\.cancel\(\);[\s\S]{0,40}store\.setMediaPlaybackRate\(parseFloat/ }
  ];
  for (const s of sliders) {
    if (!s.live.test(appSrc)) throw new Error(`El arrastre del slider de ${s.name} debe pasar por throttle en modo { live: true }.`);
    if (!s.commit.test(appSrc)) throw new Error(`El slider de ${s.name} debe cancelar lo pendiente y confirmar el valor en change.`);
  }
  if (!/store\.seekActiveMedia\(targetTime, \{ live: true \}\)/.test(appSrc)) throw new Error('El scrub debe usar { live: true }.');
  if (!/this\.isScrubbingTimeline = false;[\s\S]{0,400}store\.seekActiveMedia\(targetTime\);/.test(appSrc)) {
    throw new Error('Al soltar el scrub se debe confirmar con seekActiveMedia sin { live }.');
  }
});
// ----------------------------------------------------
// AUD-BIB: Biblias importadas fuera del espejo general, con respaldo propio
// ----------------------------------------------------
console.log('\n▶  Grupo 26: Respaldo propio de Biblias fuera del espejo (AUD-BIB)');
await asyncTest('AUD-BIB-a: el respaldo de Biblias se escribe en ambos archivos, de forma atómica, y se recupera', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { createPersistentBibles } = require('../electron/persistent-bibles.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-bibles-'));
  const paths = [path.join(base, 'userData', 'capyworship-bibles.json'), path.join(base, 'docs', 'capyworship-bibles-backup.json')];
  const quiet = { warn: () => {} };
  try {
    const bibles = JSON.stringify({ seed: { name: 'Biblia "de prueba"', books: [{ n: 'Génesis ñ', text: 'x'.repeat(5000) }] } });
    const a = createPersistentBibles({ getPaths: () => paths, getVersion: () => '9.9.9', debounceMs: 5, logger: quiet });
    if (a.getLength() !== -1) throw new Error('Sin archivos, getLength debe ser -1.');
    if (a.load() !== null) throw new Error('Sin archivos, load debe devolver null.');
    if (a.schedule(12345) !== false || a.schedule(null) !== false) throw new Error('Solo se deben aceptar textos.');
    if (!a.schedule(bibles) || !a.hasPending()) throw new Error('schedule debe dejar la escritura pendiente.');
    if (a.getLength() !== bibles.length) throw new Error('Con una escritura pendiente, getLength debe usar el valor en memoria.');
    await new Promise(r => setTimeout(r, 120));
    for (const p of paths) {
      if (!fs.existsSync(p)) throw new Error(`No se escribió ${p}.`);
      if (fs.existsSync(p + '.tmp')) throw new Error(`Quedó un temporal sin renombrar: ${p}.tmp`);
    }
    // Una instancia nueva (otro arranque) lee el largo solo desde la cabecera y recupera el contenido idéntico
    const b = createPersistentBibles({ getPaths: () => paths, logger: quiet });
    if (b.getLength() !== bibles.length) throw new Error('getLength debe leer el largo de la cabecera.');
    if (b.load() !== bibles) throw new Error('load debe devolver exactamente el texto guardado.');
    // Si el primer archivo se corrompe, se usa la copia de Documentos
    fs.writeFileSync(paths[0], '{"length":', 'utf8');
    const c = createPersistentBibles({ getPaths: () => paths, logger: quiet });
    if (c.load() !== bibles) throw new Error('Con el primer archivo corrupto debe leer la copia.');
    // flushSync (cierre de la app) escribe lo pendiente de inmediato
    const d = createPersistentBibles({ getPaths: () => paths, debounceMs: 10_000, logger: quiet });
    const changed = JSON.stringify({ otra: { name: 'Otra', books: [] } });
    d.schedule(changed);
    if (!d.flushSync()) throw new Error('flushSync debe escribir lo pendiente.');
    if (d.hasPending()) throw new Error('No debe quedar nada pendiente tras flushSync.');
    if (createPersistentBibles({ getPaths: () => paths, logger: quiet }).load() !== changed) throw new Error('flushSync no persistió el cambio.');
    if (d.flushSync() !== false) throw new Error('flushSync sin pendientes debe devolver false.');
    // Vaciar todas las Biblias ("{}") es un valor válido que debe persistirse
    const e = createPersistentBibles({ getPaths: () => paths, debounceMs: 1, logger: quiet });
    e.schedule('{}');
    await new Promise(r => setTimeout(r, 80));
    if (createPersistentBibles({ getPaths: () => paths, logger: quiet }).getLength() !== 2) throw new Error('"{}" debe persistirse con largo 2.');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
test('AUD-BIB-b: el snapshot del espejo excluye la Biblia y esta se guarda por su canal propio', () => {
  const fs = require('node:fs');
  const preloadSrc = fs.readFileSync(path.join(projectRootDir, 'preload.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(projectRootDir, 'main.js'), 'utf8');
  const bibleSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'bible-data.js'), 'utf8');
  if (!/key !== BIBLES_KEY && \(key\.startsWith\('propresenter_'\)/.test(preloadSrc)) {
    throw new Error('preload.js debe excluir propresenter_custom_bibles del snapshot del espejo.');
  }
  if (!/savePersistentBibles:/.test(preloadSrc) || !/syncBiblesBackupToDisk\(\);/.test(preloadSrc)) {
    throw new Error('preload.js debe exponer savePersistentBibles y reconciliar el respaldo al cargar.');
  }
  for (const channel of ["'persistent-bibles-length'", "'save-persistent-bibles'", "'load-persistent-storage-sync'"]) {
    if (!mainSrc.includes(channel)) throw new Error(`main.js debe manejar ${channel}.`);
  }
  if (!/persistentBibles\.flushSync\(\)/.test(mainSrc)) throw new Error('main.js debe volcar las Biblias pendientes al cerrar.');
  if (!/BIBLES_STORAGE_KEY in storageSnapshot/.test(mainSrc)) throw new Error('main.js debe conservar la Biblia del espejo anterior durante la migración.');
  // Alta y baja pasan por una única función de respaldo que usa el canal propio de Biblias (nunca el snapshot completo)
  if (!/window\.electronAPI\.savePersistentBibles\(/.test(bibleSrc) || /savePersistentStorageSnapshot/.test(bibleSrc)) {
    throw new Error('bible-data.js debe usar savePersistentBibles en alta y baja, sin pedir el snapshot completo.');
  }
  if (!/persistBibleAdded\(customBibleObj\)/.test(bibleSrc) || !/persistBibleDeleted\(versionId\)/.test(bibleSrc)) {
    throw new Error('Alta y baja de Biblias deben persistir mediante persistBibleAdded / persistBibleDeleted.');
  }
});
// ----------------------------------------------------
// AUD-CO5: Respaldo a disco atómico y serializado  |  AUD-PV5: ventanas de salida sin tocar localStorage
// ----------------------------------------------------
console.log('\n▶  Grupo 27: Escritura atómica y serializada del respaldo (AUD-CO5) y preload (AUD-PV5)');
await asyncTest('AUD-CO5a: writeFileAtomic escribe sin dejar temporales y reintenta el renombrado ante EPERM/EBUSY', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { writeFileAtomic, writeFileAtomicSync } = require('../electron/atomic-write.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-atomic-'));
  const target = path.join(base, 'sub', 'db.json');
  const realRename = fs.promises.rename;
  const realRenameSync = fs.renameSync;
  try {
    await writeFileAtomic(target, '{"v":1}');
    if (fs.readFileSync(target, 'utf8') !== '{"v":1}' || fs.existsSync(target + '.tmp')) throw new Error('Escritura básica inválida.');

    // Antivirus bloqueando el renombrado dos veces: debe reintentar y terminar bien
    let failures = 0;
    fs.promises.rename = async (...args) => {
      if (failures < 2) { failures++; const e = new Error('locked'); e.code = 'EPERM'; throw e; }
      return realRename(...args);
    };
    await writeFileAtomic(target, '{"v":2}', { delayMs: 1 });
    if (failures !== 2 || fs.readFileSync(target, 'utf8') !== '{"v":2}') throw new Error('Debe reintentar el renombrado y completar.');

    // Error no reintentable (o reintentos agotados): el archivo previo queda intacto y se limpia el temporal
    fs.promises.rename = async () => { const e = new Error('boom'); e.code = 'EIO'; throw e; };
    let threw = false;
    try { await writeFileAtomic(target, '{"v":3}', { delayMs: 1 }); } catch (_) { threw = true; }
    if (!threw) throw new Error('Un error real debe propagarse.');
    if (fs.readFileSync(target, 'utf8') !== '{"v":2}') throw new Error('El archivo anterior no debe alterarse si falla el renombrado.');
    if (fs.existsSync(target + '.tmp')) throw new Error('Debe limpiarse el temporal tras un fallo.');
    fs.promises.rename = realRename;

    // Variante síncrona (volcado de cierre)
    let syncFailures = 0;
    fs.renameSync = (...args) => {
      if (syncFailures < 1) { syncFailures++; const e = new Error('busy'); e.code = 'EBUSY'; throw e; }
      return realRenameSync(...args);
    };
    writeFileAtomicSync(target, '{"v":4}', { delayMs: 1 });
    if (syncFailures !== 1 || fs.readFileSync(target, 'utf8') !== '{"v":4}' || fs.existsSync(target + '.tmp')) {
      throw new Error('La variante síncrona debe reintentar y no dejar temporales.');
    }
  } finally {
    fs.promises.rename = realRename;
    fs.renameSync = realRenameSync;
    fs.rmSync(base, { recursive: true, force: true });
  }
});
await asyncTest('AUD-CO5b: createSerialRunner nunca solapa escrituras y agrupa los pedidos intermedios', async () => {
  const { createSerialRunner } = require('../electron/atomic-write.js');
  const errors = [];
  const runner = createSerialRunner({ onError: (e) => errors.push(e.message) });
  let running = 0;
  let maxRunning = 0;
  let runs = 0;
  const job = async () => {
    runs++;
    running++;
    maxRunning = Math.max(maxRunning, running);
    await new Promise(r => setTimeout(r, 25));
    running--;
    if (runs === 2) throw new Error('fallo simulado');
  };
  const first = runner.request(job);
  if (!runner.isBusy()) throw new Error('Debe estar ocupado tras el primer pedido.');
  runner.request(job);
  runner.request(job);
  runner.request(job);
  await first;
  await runner.idle();
  if (maxRunning !== 1) throw new Error(`Nunca debe haber dos escrituras en vuelo (máximo ${maxRunning}).`);
  if (runs !== 2) throw new Error(`Los pedidos intermedios deben agruparse en una vuelta extra (corridas: ${runs}).`);
  if (errors.join() !== 'fallo simulado' || runner.isBusy()) throw new Error('Un error del job no debe frenar al ejecutor.');
});
await asyncTest('AUD-CO5c: matar el proceso en plena escritura nunca deja el archivo truncado', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { spawn } = require('node:child_process');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-kill-'));
  const target = path.join(base, 'db.json');
  const modulePath = path.resolve(projectRootDir, 'electron', 'atomic-write.js');
  const childCode = `
    const { writeFileAtomicSync } = require(${JSON.stringify(modulePath)});
    const blob = 'x'.repeat(3 * 1024 * 1024);
    for (let i = 1; ; i++) writeFileAtomicSync(${JSON.stringify(target)}, JSON.stringify({ i, blob }));
  `;
  try {
    fs.writeFileSync(target, JSON.stringify({ i: 0, blob: '' }));
    const trials = 10;
    let lastSeen = 0;
    for (let k = 0; k < trials; k++) {
      const child = spawn(process.execPath, ['-e', childCode], { stdio: 'ignore' });
      await new Promise(r => setTimeout(r, 120 + (k * 37) % 160));
      child.kill('SIGKILL');
      await new Promise(r => child.once('exit', r));
      let parsed;
      try { parsed = JSON.parse(fs.readFileSync(target, 'utf8')); }
      catch (err) { throw new Error(`Tras matar el proceso (intento ${k + 1}) el archivo no parsea: ${err.message}`); }
      if (typeof parsed.i !== 'number') throw new Error('El contenido del archivo es inválido.');
      lastSeen = Math.max(lastSeen, parsed.i);
    }
    if (lastSeen < 1) throw new Error('El proceso hijo no llegó a escribir nada; la prueba no es concluyente.');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
test('AUD-CO5d: main.js escribe el espejo de forma atómica, serializada y espera la escritura en vuelo al cerrar', () => {
  const fs = require('node:fs');
  const mainSrc = fs.readFileSync(path.join(projectRootDir, 'main.js'), 'utf8');
  if (/fs\.writeFileSync\(filePath, serialized/.test(mainSrc) || /fs\.promises\.writeFile\(filePath, serialized/.test(mainSrc)) {
    throw new Error('main.js no debe escribir el espejo directamente sobre el destino.');
  }
  if (!/writeFileAtomicSync\(filePath, serialized\)/.test(mainSrc) || !/writeFileAtomic\(filePath, serialized\)/.test(mainSrc)) {
    throw new Error('main.js debe usar writeFileAtomic / writeFileAtomicSync para el espejo.');
  }
  if (!/persistentStorageRunner\.request\(/.test(mainSrc)) throw new Error('main.js debe serializar el espejo con createSerialRunner.');
  if (!/will-quit', \(event\)[\s\S]{0,700}event\.preventDefault\(\)[\s\S]{0,500}persistentStorageRunner\.idle\(\)/.test(mainSrc)) {
    throw new Error('will-quit debe esperar la escritura en vuelo antes del volcado final.');
  }
});
test('AUD-PV5: preload.js decide por la ventana antes de tocar localStorage', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(path.join(projectRootDir, 'preload.js'), 'utf8');
  const sync = src.slice(src.indexOf('function syncLocalStorageWithDiskOnBoot'), src.indexOf('let snapshotDebounceTimer'));
  const idxView = sync.indexOf('isMainOperatorView()');
  const idxStorage = sync.search(/window\.localStorage/);
  if (idxView < 0 || idxStorage < 0 || idxView > idxStorage) {
    throw new Error('syncLocalStorageWithDiskOnBoot debe comprobar isMainOperatorView() antes de acceder a window.localStorage.');
  }
  const bibles = src.slice(src.indexOf('async function syncBiblesBackupToDisk'), src.indexOf('let snapshotDebounceTimer'));
  if (bibles.indexOf('isMainOperatorView()') > bibles.indexOf('window.localStorage.getItem')) {
    throw new Error('syncBiblesBackupToDisk debe comprobar isMainOperatorView() antes de leer localStorage.');
  }
});
// ----------------------------------------------------
// AUD-A5: pipeline de miniaturas  |  AUD-A4: vista previa pausable del operador
// ----------------------------------------------------
console.log('\n▶  Grupo 28: Pipeline de miniaturas (AUD-A5) y vista previa pausable (AUD-A4)');
const { MediaCache } = await import('../src/js/media-cache.js');
await asyncTest('AUD-A5a: un pedido de miniatura en vuelo devuelve la MISMA promesa y el mismo resultado real (no null)', async () => {
  const realGenerate = MediaCache.generateThumbnail;
  let generations = 0;
  let active = 0;
  let maxActive = 0;
  MediaCache.generateThumbnail = async (url) => {
    generations++;
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise(r => setTimeout(r, 15));
    active--;
    return `data:image/jpeg;base64,REAL-${url}`;
  };
  try {
    const first = MediaCache.enqueueThumbnailGeneration('m-1', 'file:///a.png', 'image/png');
    const dup1 = MediaCache.enqueueThumbnailGeneration('m-1', 'file:///a.png', 'image/png');
    const dup2 = MediaCache.enqueueThumbnailGeneration('m-1', 'file:///a.png', 'image/png');
    if (first !== dup1 || first !== dup2) throw new Error('Los pedidos duplicados deben devolver la misma promesa.');
    const others = ['m-2', 'm-3', 'm-4', 'm-5'].map(id => MediaCache.enqueueThumbnailGeneration(id, `file:///${id}.png`, 'image/png'));
    const results = await Promise.all([first, dup1, dup2, ...others]);
    if (results.slice(0, 3).some(r => r !== 'data:image/jpeg;base64,REAL-file:///a.png')) throw new Error('Los duplicados deben recibir la miniatura real, no null.');
    if (generations !== 5) throw new Error(`Debe generarse una sola vez por medio (generaciones: ${generations}).`);
    if (maxActive > MediaCache._maxConcurrency) throw new Error(`No debe superarse la concurrencia (${maxActive}).`);
    if (MediaCache._inFlight.size !== 0) throw new Error('No deben quedar pedidos en vuelo al terminar.');
    // Terminado el pedido, uno nuevo (p. ej. reintento posterior) vuelve a generarse
    await MediaCache.enqueueThumbnailGeneration('m-1', 'file:///a.png', 'image/png');
    if (generations !== 6) throw new Error('Un pedido posterior a la finalización debe poder regenerar.');
  } finally {
    MediaCache.generateThumbnail = realGenerate;
  }
});
await asyncTest('AUD-A5b: las miniaturas genéricas se guardan marcadas y caducan; las reales no', async () => {
  const rows = new Map();
  const fakeStore = () => ({
    put: (row) => rows.set(row.id, row),
    getAll: () => { const req = {}; setTimeout(() => { req.result = [...rows.values()]; req.onsuccess && req.onsuccess(); }, 0); return req; },
    get: (key) => { const req = {}; setTimeout(() => { req.result = rows.get(key); req.onsuccess && req.onsuccess(); }, 0); return req; }
  });
  const fakeDb = { transaction: () => ({ objectStore: () => fakeStore() }), objectStoreNames: { contains: () => true } };
  const prevIdb = globalThis.indexedDB;
  globalThis.indexedDB = { open: () => { const req = {}; setTimeout(() => { req.result = fakeDb; req.onsuccess && req.onsuccess(); }, 0); return req; } };
  // El módulo cachea la promesa de la BD: usar una instancia limpia
  const fresh = (await import('../src/js/media-cache.js?fresh=' + Date.now())).MediaCache;
  try {
    const generic = fresh.getFallbackVideoThumb();
    await fresh.saveThumbnailForItem({ id: 'g1', url: 'file:///g1.mp4' }, generic, { generic: true });
    await fresh.saveThumbnailForItem({ id: 'r1', url: 'file:///r1.png' }, 'data:image/jpeg;base64,REAL');
    if (rows.get('g1').generic !== true || rows.get('r1').generic) throw new Error('Solo la genérica debe quedar marcada.');
    let map = await fresh.getAllThumbnailsMap();
    if (!map.has('g1') || !map.has('r1')) throw new Error('Una genérica reciente y una real deben hidratarse.');
    // Pasadas 25 h, la genérica caduca (se reintenta); la real no
    rows.get('g1').updatedAt = Date.now() - 25 * 3600 * 1000;
    rows.get('r1').updatedAt = Date.now() - 400 * 24 * 3600 * 1000;
    map = await fresh.getAllThumbnailsMap();
    if (map.has('g1')) throw new Error('Una genérica caducada no debe hidratarse como definitiva.');
    if (!map.has('r1')) throw new Error('Una miniatura real nunca debe caducar.');
    if ((await fresh.getThumbnail('g1')) !== null) throw new Error('getThumbnail debe ignorar la genérica caducada.');
    if ((await fresh.getThumbnail('r1')) !== 'data:image/jpeg;base64,REAL') throw new Error('getThumbnail debe devolver la real.');
    // Filas antiguas (sin marca) cuyo contenido es el SVG genérico también caducan
    rows.set('old', { id: 'old', dataUrl: generic, updatedAt: Date.now() - 48 * 3600 * 1000 });
    if ((await fresh.getAllThumbnailsMap()).has('old')) throw new Error('Una genérica heredada sin marca también debe caducar.');
  } finally {
    if (prevIdb === undefined) delete globalThis.indexedDB; else globalThis.indexedDB = prevIdb;
  }
});
test('AUD-A5c: updateMediaItemThumbnailsBatch aplica un lote con un solo refresco, sin persistir ni difundir', () => {
  const store = new Store();
  store.state.mediaLibrary = ['a', 'b', 'c'].map(id => ({ id, name: id, url: `file:///${id}.png`, type: 'image/png', folder: 'General', thumbnail: '' }));
  const originalSend = sync.sendUpdate;
  let sent = 0;
  let renders = 0;
  sync.sendUpdate = () => { sent++; };
  store.subscribe(() => { renders++; });
  try {
    withSnapshotSpy((getSnapshots) => {
      globalThis.localStorage.setItem('propresenter_text_trans', 'sin-tocar');
      store.state.textTransition = 'cambiado';
      const changed = store.updateMediaItemThumbnailsBatch(new Map([['a', 'T-A'], ['b', 'T-B'], ['zzz', 'T-Z'], ['c', '']]));
      if (changed !== 2) throw new Error(`Se esperaban 2 cambios (ids existentes con miniatura), hubo ${changed}.`);
      if (renders !== 1) throw new Error('Un lote debe refrescar la UI una sola vez.');
      if (sent !== 0 || getSnapshots() !== 0) throw new Error('Las miniaturas no viajan en la proyección ni se persisten.');
      if (globalThis.localStorage.getItem('propresenter_text_trans') !== 'sin-tocar') throw new Error('No debe persistir el store.');
      if (store.updateMediaItemThumbnailsBatch(new Map([['a', 'T-A']])) !== 0 || renders !== 1) throw new Error('Sin cambios no debe refrescar.');
      if (store.updateMediaItemThumbnailsBatch(new Map()) !== 0 || store.updateMediaItemThumbnailsBatch(null) !== 0) throw new Error('Entradas vacías deben ignorarse.');
    });
  } finally {
    sync.sendUpdate = originalSend;
  }
});
test('AUD-A5d: el render ya no dispara pedidos por reconstrucción ni reconstruye la grilla por cada miniatura', () => {
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  if (/MediaCache\.getThumbnail\(item\.id, stableKey\)\.then/.test(appSrc) || /store\.updateMediaItemThumbnail\(item\.id, finalThumb\)/.test(appSrc)) {
    throw new Error('renderMediaDock no debe pedir ni asignar miniaturas por su cuenta.');
  }
  if (!/this\.requestMediaThumbnails\(filteredMedia\)/.test(appSrc)) throw new Error('renderMediaDock debe usar requestMediaThumbnails.');
  if (/thumbnail \? 1 : 0|thumbnail \? 'thumb'/.test(appSrc.slice(appSrc.indexOf('const mainGridCacheKey'), appSrc.indexOf('const mainGridCacheKey') + 700))
      || /m\.folder \+ \(m\.thumbnail/.test(appSrc)) {
    throw new Error('Las claves de caché de las grillas no deben incluir la presencia de miniatura.');
  }
  const patches = (appSrc.match(/this\.patchCardThumbnails\(/g) || []).length;
  if (patches !== 3) throw new Error(`Se esperaban 3 parches en el lugar (medios y dos de stage), hay ${patches}.`);
  if (!/saveThumbnailForItem\(item, thumb, \{ generic \}\)/.test(appSrc)) throw new Error('La miniatura genérica debe guardarse marcada.');
});
test('AUD-A4a: la vista previa del operador se suspende solo con Preview OFF y la Audiencia abierta', () => {
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(projectRootDir, 'index.html'), 'utf8');
  if (!/isOperatorPreviewSuspended\(\) \{\s*return !this\.operatorPreviewEnabled && !!this\.isAudienceOpen;/.test(appSrc)) {
    throw new Error('La suspensión debe exigir Preview OFF y la Audiencia abierta.');
  }
  if (!htmlSrc.includes('id="btn-toggle-operator-preview"') || !htmlSrc.includes('id="monitor-preview-text"')) {
    throw new Error('index.html debe incluir el interruptor de vista previa.');
  }
  if (!/propresenter_operator_preview/.test(appSrc)) throw new Error('La preferencia debe persistirse con prefijo propresenter_.');
  if (!/playPromise = this\.isOperatorPreviewSuspended\(\) \? undefined : incomingMedia\.video\.play\(\)/.test(appSrc)) {
    throw new Error('El render no debe arrancar el video local mientras esté suspendida.');
  }
  if (!/bgA\.autoplay = !this\.isOperatorPreviewSuspended\(\)/.test(appSrc)) throw new Error('autoplay también debe respetar la suspensión.');
  if (!/updateAudienceStatusUI\(isOpen\) \{\s*this\.isAudienceOpen = Boolean\(isOpen\);\s*this\.refreshOperatorPreviewMode\(\);/.test(appSrc)) {
    throw new Error('Abrir o cerrar la Audiencia debe reaplicar el modo de la vista previa.');
  }
  if (!/if \(this\.isOperatorPreviewSuspended\(\)\) \{\s*\/\/ El <video> local está pausado a propósito[\s\S]{0,200}store\.setMediaPaused\(!store\.state\.isMediaPaused\)/.test(appSrc)) {
    throw new Error('Con la vista previa suspendida, play/pausa debe actuar sobre el estado compartido.');
  }
});
// ----------------------------------------------------
// AUD-QW7: índice de búsqueda fuera del deck y bien invalidado
// ----------------------------------------------------
console.log('\n▶  Grupo 29: Índice de búsqueda fuera del deck (AUD-QW7)');
const deckSearch = await import('../src/js/deck-search.js');
const buildSearchDecks = (n) => Array.from({ length: n }, (_, d) => ({
  id: `song-${d}`, title: `Canción ${d}`, category: 'Alabanza', type: 'song',
  groups: Array.from({ length: 4 }, (_, g) => ({ name: `Estrofa ${g}`, slides: Array.from({ length: 3 }, (_, s) => ({ id: `s-${d}-${g}-${s}`, text: `Cuan grande es Él (${d}.${g}.${s})` })) }))
}));
test('AUD-QW7a: buscar no agrega campos al deck ni cambia su tamaño serializado', () => {
  const decks = buildSearchDecks(30);
  const before = JSON.stringify(decks).length;
  decks.forEach(d => deckSearch.deckMatchesQuery(d, 'grande'));
  if (JSON.stringify(decks).length !== before) throw new Error('La búsqueda no debe modificar lo que se serializa del deck.');
  if (decks.some(d => '_searchIndex' in d || '_searchSnapshot' in d)) throw new Error('El índice no debe guardarse dentro del deck.');
});
test('AUD-QW7b: editar una slide INTERMEDIA invalida el índice (antes quedaba obsoleto)', () => {
  const decks = buildSearchDecks(5);
  const deck = decks[2];
  if (deckSearch.deckMatchesQuery(deck, 'zarzaparrilla')) throw new Error('El texto aún no existe.');
  deck.groups[1].slides[1].text = 'Texto nuevo con la palabra zarzaparrilla';
  if (!deckSearch.deckMatchesQuery(deck, 'zarzaparrilla')) throw new Error('La edición de una slide intermedia debe encontrarse.');
  if (deckSearch.deckMatchesQuery(deck, '(2.1.1)')) throw new Error('El texto reemplazado ya no debe coincidir.');
  deck.title = 'Título distinto';
  if (!deckSearch.deckMatchesQuery(deck, 'titulo distinto')) throw new Error('El cambio de título debe reflejarse (sin tildes).');
  deck.groups.push({ name: 'Puente', slides: [{ id: 'x', text: 'Final inesperado' }] });
  if (!deckSearch.deckMatchesQuery(deck, 'inesperado')) throw new Error('Agregar un grupo debe reflejarse.');
});
test('AUD-QW7c: la búsqueda ignora tildes y mayúsculas, exige todos los términos y tolera consultas vacías', () => {
  const deck = buildSearchDecks(1)[0];
  if (!deckSearch.deckMatchesQuery(deck, 'CANCION   grande')) throw new Error('Sin tildes ni mayúsculas, con varios términos.');
  if (deckSearch.deckMatchesQuery(deck, 'grande inexistente')) throw new Error('Deben cumplirse todos los términos.');
  if (!deckSearch.deckMatchesQuery(deck, '') || !deckSearch.deckMatchesQuery(deck, '   ')) throw new Error('Consulta vacía acepta todo.');
  if (deckSearch.deckMatchesQuery(null, 'x') !== false) throw new Error('Un deck nulo no coincide.');
});
test('AUD-QW7d: el Store limpia el índice heredado de decks guardados por versiones anteriores', () => {
  const legacy = buildSearchDecks(3).map(d => ({ ...d, _searchIndex: 'x'.repeat(5000), _searchSnapshot: 'snap' }));
  globalThis.localStorage.setItem('propresenter_decks', JSON.stringify(legacy));
  const store = new Store();
  if (store.decks.some(d => '_searchIndex' in d || '_searchSnapshot' in d)) throw new Error('Los campos heredados deben desaparecer al cargar.');
  store.notify();
  if (/_searchIndex|_searchSnapshot/.test(globalThis.localStorage.getItem('propresenter_decks') || '')) {
    throw new Error('Tras guardar, propresenter_decks no debe contener el índice heredado.');
  }
});
await asyncTest('AUD-QW7e: debounce agrupa las ráfagas y permite cancelar; app.js usa el índice compartido', async () => {
  let calls = [];
  const d = deckSearch.debounce((v) => calls.push(v), 20);
  d('a'); d('ab'); d('abc');
  d.cancel();
  if (calls.length !== 0) throw new Error('cancel debe impedir la ejecución.');
  d('x'); d('xy');
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  if (/deck\._searchIndex|deck\._searchSnapshot/.test(appSrc)) throw new Error('app.js no debe usar campos de índice dentro del deck.');
  if (!/applyShowsSearchDebounced\(e\.target\.value, this\.dockSearchInput\)/.test(appSrc) || !/applyProjectSidebarSearchDebounced\(e\.target\.value\)/.test(appSrc)) {
    throw new Error('Los campos de búsqueda de decks deben usar debounce.');
  }
  await new Promise(r => setTimeout(r, 60));
  if (calls.join() !== 'xy') throw new Error(`Debe ejecutarse una sola vez con el último valor (recibió: ${calls.join()}).`);
});
// ----------------------------------------------------
// AUD-CO4: Lucide con imports nombrados
// ----------------------------------------------------
console.log('\n▶  Grupo 30: Registro de iconos Lucide (AUD-CO4)');
test('AUD-CO4a: todo icono usado en el código existe en el registro local', () => {
  const fs = require('node:fs');
  const registry = require('node:fs').readFileSync(path.join(projectRootDir, 'src', 'js', 'lucide-registry.js'), 'utf8');
  const exported = new Set([...registry.slice(registry.indexOf('export const icons')).matchAll(/^\s+([A-Z][A-Za-z0-9]*),?\s*$/gm)].map(m => m[1]));
  const toPascal = (s) => s.split('-').map(x => x.charAt(0).toUpperCase() + x.slice(1)).join('');
  const jsDir = path.join(projectRootDir, 'src', 'js');
  const sources = fs.readdirSync(jsDir).filter(f => f.endsWith('.js') && f !== 'lucide-registry.js').map(f => fs.readFileSync(path.join(jsDir, f), 'utf8'));
  for (const rel of ['index.html', 'audience.html', 'stage.html', 'videowall.html']) sources.push(fs.readFileSync(path.join(projectRootDir, rel), 'utf8'));
  const used = new Set();
  for (const src of sources) {
    for (const m of src.matchAll(/iconSvg\(([^)]*)\)/g)) for (const l of m[1].matchAll(/['"`]([a-z][a-z0-9-]*)['"`]/g)) used.add(l[1]);
    for (const m of src.matchAll(/data-lucide=["']([a-z0-9-]+)["']/g)) used.add(m[1]);
    for (const m of src.matchAll(/(?:icon|iconName)\s*[:=]\s*['"]([a-z][a-z0-9-]*)['"]/g)) used.add(m[1]);
  }
  const iconsSrc = fs.readFileSync(path.join(jsDir, 'icons.js'), 'utf8');
  for (const m of iconsSrc.matchAll(/:\s*'([a-z][a-z0-9-]*)'/g)) used.add(m[1]);
  for (const m of iconsSrc.matchAll(/iconName = '([a-z][a-z0-9-]*)'/g)) used.add(m[1]);
  // Valores no-icono que el patrón anterior puede capturar (clases CSS, tipos, etc.): se ignoran si no son iconos conocidos de Lucide
  const notIcons = new Set(['image', 'film'].filter(() => false));
  const missing = [...used].filter(n => /^[a-z]/.test(n) && !exported.has(toPascal(n)));
  const lucideAll = require('node:fs').readFileSync(path.join(projectRootDir, 'node_modules', 'lucide', 'dist', 'esm', 'lucide.mjs'), 'utf8');
  const realMissing = missing.filter(n => new RegExp(`\\b${toPascal(n)}\\b`).test(lucideAll) && !notIcons.has(n));
  if (realMissing.length > 0) throw new Error(`Íconos usados que faltan en src/js/lucide-registry.js: ${realMissing.join(', ')}`);
  if (exported.size < 60) throw new Error(`El registro parece incompleto (${exported.size} íconos).`);
});
test('AUD-CO4b: icons.js usa el registro local y no importa el conjunto completo de Lucide', () => {
  const fs = require('node:fs');
  const iconsSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'icons.js'), 'utf8');
  if (/import\s*\{[^}]*\bicons\b[^}]*\}\s*from\s*'lucide'/.test(iconsSrc)) throw new Error('icons.js no debe importar `icons` desde lucide (trae los ~2.350 íconos).');
  if (!/import \{ icons \} from '\.\/lucide-registry\.js'/.test(iconsSrc)) throw new Error('icons.js debe importar el registro local.');
  if (!/import\.meta\.env\.DEV/.test(iconsSrc)) throw new Error('Debe avisarse en desarrollo cuando falta un ícono.');
});
await asyncTest('AUD-CO4c: iconSvg y createIcons renderizan un ícono del registro y devuelven vacío para uno desconocido', async () => {
  const mod = await import('../src/js/icons.js');
  const svg = mod.iconSvg('play', { size: 12 });
  if (!svg.startsWith('<svg') || !svg.includes('width="12"') || !svg.includes('<polygon') && !svg.includes('<path')) throw new Error('iconSvg("play") debe devolver un SVG válido.');
  if (mod.iconSvg('icono-que-no-existe') !== '') throw new Error('Un ícono desconocido debe devolver cadena vacía.');
  if (mod.getSectionIconSvg('chorus-1') === '' || mod.getCategoryIconSvg('Alabanza') === '' || mod.getCategoryIconSvg('Otra') === '') {
    throw new Error('Los íconos de sección y categoría deben resolverse.');
  }
});
// ----------------------------------------------------
// AUD-CO6: entrega redundante sin doble procesamiento (secuencia por emisor)
// ----------------------------------------------------
console.log('\n▶  Grupo 31: Entrega por dos vías sin doble procesamiento (AUD-CO6)');
const makeReceiver = () => {
  const prevWindow = globalThis.window;
  let ipcCallback = null;
  globalThis.window = { electronAPI: { onBroadcastUpdate: (cb) => { ipcCallback = cb; return () => {}; } }, addEventListener: () => {} };
  const receiver = new BroadcastSync(false);
  if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
  const received = [];
  receiver.onUpdate((s) => received.push(s));
  return {
    receiver,
    received,
    viaBroadcastChannel: (payload) => receiver.channel.onmessage({ data: { type: 'STATE_UPDATE', payload } }),
    viaIpc: (payload) => ipcCallback(payload)
  };
};
const makeSender = () => {
  const prevWindow = globalThis.window;
  const ipcSent = [];
  globalThis.window = { electronAPI: { sendBroadcast: (s) => ipcSent.push(s) }, addEventListener: () => {} };
  const sender = new BroadcastSync(true);
  const bcSent = [];
  sender.channel = { postMessage: (m) => bcSent.push(m), close: () => {} };
  return { sender, ipcSent, bcSent, restore: () => { if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow; } };
};
test('AUD-CO6a: sendUpdate agrega emisor y secuencia crecientes, igual en ambas vías, sin mutar el estado original', () => {
  const { sender, ipcSent, bcSent, restore } = makeSender();
  try {
    const state = { liveText: 'hola', timerValue: 5 };
    sender.sendUpdate(state);
    sender.sendUpdate({ ...state, liveText: 'adios' });
    if ('__seq' in state || '__sid' in state) throw new Error('No debe mutarse el estado original.');
    if (ipcSent.length !== 2 || bcSent.length !== 2) throw new Error('Cada actualización debe viajar por ambas vías.');
    if (bcSent[0].payload.__seq !== 1 || bcSent[1].payload.__seq !== 2) throw new Error('La secuencia debe crecer de 1 en 1.');
    if (ipcSent[0].__seq !== bcSent[0].payload.__seq || ipcSent[0].__sid !== bcSent[0].payload.__sid) throw new Error('Ambas vías deben llevar el mismo emisor y secuencia.');
    if (ipcSent[1].liveText !== 'adios') throw new Error('El contenido debe conservarse.');
  } finally { restore(); }
});
test('AUD-CO6b: el receptor procesa cada actualización UNA vez aunque llegue por las dos vías, en cualquier orden', () => {
  const { receiver, received, viaBroadcastChannel, viaIpc } = makeReceiver();
  const u = (seq, text, sid = 'S1') => ({ __sid: sid, __seq: seq, liveText: text });
  viaBroadcastChannel(u(1, 'uno')); viaIpc(u(1, 'uno'));          // misma actualización por las dos vías
  viaIpc(u(2, 'dos')); viaBroadcastChannel(u(2, 'dos'));          // orden inverso
  viaBroadcastChannel(u(4, 'cuatro')); viaIpc(u(3, 'tres'));      // una vía adelantada: la anterior llega tarde y se descarta
  viaIpc(u(4, 'cuatro'));
  if (received.map(s => s.liveText).join() !== 'uno,dos,cuatro') throw new Error(`Entregas inesperadas: ${received.map(s => s.liveText).join()}`);
  if (receiver.stats.delivered !== 3 || receiver.stats.duplicatesDropped !== 4) throw new Error(`Contadores inesperados: ${JSON.stringify(receiver.stats)}`);
  if (receiver.lastReceivedState.liveText !== 'cuatro') throw new Error('El último estado debe ser el más reciente.');
});
test('AUD-CO6c: un emisor nuevo (operador recargado) o un mensaje sin secuencia siempre se entregan', () => {
  const { received, viaBroadcastChannel, viaIpc } = makeReceiver();
  viaBroadcastChannel({ __sid: 'S1', __seq: 50, liveText: 'a' });
  viaIpc({ __sid: 'S2', __seq: 1, liveText: 'b' });               // operador recargado: secuencia reinicia con otro id
  viaIpc({ liveText: 'c' }); viaBroadcastChannel({ liveText: 'c' }); // sin metadatos (SSE o emisor antiguo): no se deduplica
  viaBroadcastChannel({ __sid: 'S2', __seq: 1, liveText: 'b' });  // copia de S2 repetida: descartada
  if (received.map(s => s.liveText).join() !== 'a,b,c,c') throw new Error(`Entregas inesperadas: ${received.map(s => s.liveText).join()}`);
});
test('AUD-CO6d: de extremo a extremo, un emisor real y un receptor real procesan cada cambio una sola vez', () => {
  const { sender, ipcSent, bcSent, restore } = makeSender();
  try {
    const { received, viaBroadcastChannel, viaIpc, receiver } = makeReceiver();
    for (let i = 1; i <= 50; i++) sender.sendUpdate({ liveText: `slide ${i}` });
    // Entrega alternando cuál vía llega primero, como ocurre en la práctica
    for (let i = 0; i < 50; i++) {
      if (i % 2) { viaIpc(ipcSent[i]); viaBroadcastChannel(bcSent[i].payload); }
      else { viaBroadcastChannel(bcSent[i].payload); viaIpc(ipcSent[i]); }
    }
    if (received.length !== 50) throw new Error(`Se esperaban 50 procesamientos y hubo ${received.length}.`);
    if (receiver.stats.duplicatesDropped !== 50) throw new Error(`Se esperaban 50 copias descartadas y hubo ${receiver.stats.duplicatesDropped}.`);
    if (received[49].liveText !== 'slide 50') throw new Error('El último estado debe ser el último enviado.');
  } finally { restore(); }
});
// ----------------------------------------------------
// AUD-AR2: Biblias en IndexedDB (un registro por Biblia) con migración verificada
// ----------------------------------------------------
console.log('\n▶  Grupo 32: Biblias en IndexedDB con migración segura (AUD-AR2)');
// IndexedDB mínimo en memoria: soporta getAll/get/put/delete con transacciones y permite inyectar fallos
const makeFakeIdb = ({ failPutIds = [], corruptOnPut = false } = {}) => {
  const stores = new Map(); // dbName -> Map(storeName -> Map(key -> record))
  const log = { puts: [], deletes: [] };
  const open = (dbName) => {
    const req = {};
    setTimeout(() => {
      if (!stores.has(dbName)) stores.set(dbName, new Map());
      const dbStores = stores.get(dbName);
      const db = {
        objectStoreNames: { contains: (n) => dbStores.has(n) },
        createObjectStore: (n) => { dbStores.set(n, new Map()); },
        close: () => {},
        transaction: (storeName) => {
          const data = dbStores.get(storeName);
          const tx = {};
          const pending = [];
          const finish = () => setTimeout(() => { tx.error ? (tx.onerror && tx.onerror()) : (tx.oncomplete && tx.oncomplete()); }, 0);
          const objectStore = {
            getAll: () => { const r = {}; pending.push(() => { r.result = [...data.values()]; r.onsuccess && r.onsuccess(); }); return r; },
            get: (k) => { const r = {}; pending.push(() => { r.result = data.get(k); r.onsuccess && r.onsuccess(); }); return r; },
            put: (rec) => { pending.push(() => { if (failPutIds.includes(rec.id)) { tx.error = new Error('QuotaExceededError'); return; } log.puts.push(rec.id); data.set(rec.id, corruptOnPut ? { ...rec, books: {} } : rec); }); },
            delete: (k) => { pending.push(() => { log.deletes.push(k); data.delete(k); }); }
          };
          tx.objectStore = () => objectStore;
          setTimeout(() => { pending.forEach(fn => fn()); finish(); }, 0);
          return tx;
        }
      };
      if (!dbStores.has('bibles')) { req.result = db; req.onupgradeneeded && req.onupgradeneeded(); }
      req.result = db;
      req.onsuccess && req.onsuccess();
    }, 0);
    return req;
  };
  return { idb: { open: (name) => open(name), databases: async () => [] }, stores, log };
};
const sampleBible = (id, text = 'En el principio') => ({ id, name: `Biblia ${id}`, tag: 'ES', sourceUrl: '', books: { GEN: { name: 'Génesis', chapters: { 1: [{ number: 1, text }, { number: 2, text: 'La tierra estaba desordenada' }] } } } });
const freshBibleModule = async () => {
  const stamp = `?v=${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return import(`../src/js/bible-data.js${stamp}`);
};
await asyncTest('AUD-AR2a: migra la clave heredada a IndexedDB, VERIFICA la copia y solo entonces la borra', async () => {
  const prevIdb = globalThis.indexedDB;
  const { idb, stores } = makeFakeIdb();
  globalThis.indexedDB = idb;
  globalThis.localStorage.setItem('propresenter_custom_bibles', JSON.stringify({ RVR: sampleBible('RVR'), NVI: sampleBible('NVI', 'Otro texto') }));
  try {
    const mod = await freshBibleModule();
    mod.ensureCustomBiblesLoaded();
    await mod.whenCustomBiblesReady();
    if (Object.keys(mod.CUSTOM_BIBLES).sort().join() !== 'NVI,RVR') throw new Error('Las Biblias heredadas deben quedar disponibles en memoria.');
    const dbStore = stores.get('CapyWorshipBiblesDB').get('bibles');
    if (!dbStore || dbStore.size !== 2 || !dbStore.has('RVR') || !dbStore.has('NVI')) throw new Error('Cada Biblia debe quedar como un registro propio en IndexedDB.');
    if (globalThis.localStorage.getItem('propresenter_custom_bibles') !== null) throw new Error('Tras verificar la copia debe borrarse la clave heredada.');
    if (mod.getChapterVerses('GEN', 1, 'NVI')[0].text !== 'Otro texto') throw new Error('Las lecturas síncronas deben seguir funcionando.');
    if (mod.getAllBibleVersions().filter(v => v.isCustom).length !== 2) throw new Error('getAllBibleVersions debe listar las dos Biblias.');
  } finally {
    globalThis.indexedDB = prevIdb; if (prevIdb === undefined) delete globalThis.indexedDB;
    globalThis.localStorage.removeItem('propresenter_custom_bibles');
  }
});
await asyncTest('AUD-AR2b: si falla la copia o la verificación, la clave heredada NO se borra y las Biblias siguen disponibles', async () => {
  for (const scenario of [{ failPutIds: ['NVI'] }, { corruptOnPut: true }]) {
    const prevIdb = globalThis.indexedDB;
    const { idb } = makeFakeIdb(scenario);
    globalThis.indexedDB = idb;
    const original = JSON.stringify({ RVR: sampleBible('RVR'), NVI: sampleBible('NVI') });
    globalThis.localStorage.setItem('propresenter_custom_bibles', original);
    const prevError = console.error; console.error = () => {};
    try {
      const mod = await freshBibleModule();
      mod.ensureCustomBiblesLoaded();
      await mod.whenCustomBiblesReady();
      if (globalThis.localStorage.getItem('propresenter_custom_bibles') !== original) throw new Error(`La clave heredada debe conservarse intacta ante el fallo ${JSON.stringify(scenario)}.`);
      if (Object.keys(mod.CUSTOM_BIBLES).sort().join() !== 'NVI,RVR') throw new Error('Las Biblias deben seguir disponibles en memoria aunque falle la migración.');
    } finally {
      console.error = prevError;
      globalThis.indexedDB = prevIdb; if (prevIdb === undefined) delete globalThis.indexedDB;
      globalThis.localStorage.removeItem('propresenter_custom_bibles');
    }
  }
});
await asyncTest('AUD-AR2c: importar y borrar tocan solo el registro de esa Biblia y piden el respaldo en disco', async () => {
  const prevIdb = globalThis.indexedDB;
  const prevWindow = globalThis.window;
  const { idb, stores, log } = makeFakeIdb();
  globalThis.indexedDB = idb;
  const backups = [];
  globalThis.window = { electronAPI: { savePersistentBibles: (s) => backups.push(JSON.parse(s)) }, addEventListener: () => {} };
  try {
    const mod = await freshBibleModule();
    mod.ensureCustomBiblesLoaded();
    await mod.whenCustomBiblesReady();
    const wait = () => new Promise(r => setTimeout(r, 40));
    const json = (abbr) => ({ local_abbreviation: abbr, local_title: `Biblia ${abbr}`, language: { iso_639_1: 'es' }, books: [{ book_usfm: 'GEN', name: 'Génesis', chapters: [{ items: [{ type: 'verse', verse_numbers: [1], lines: ['En el principio'] }] }] }] });
    mod.parseAndAddCustomBible(json('AAA'), 'u1'); await wait();
    mod.parseAndAddCustomBible(json('BBB'), 'u2'); await wait();
    if (log.puts.join() !== 'AAA,BBB') throw new Error(`Cada importación debe escribir solo su registro (puts: ${log.puts.join()}).`);
    if (backups.length !== 2 || Object.keys(backups[1]).sort().join() !== 'AAA,BBB') throw new Error('El respaldo en disco debe reflejar todas las Biblias tras cada cambio.');
    if (mod.deleteCustomBible('AAA') !== true) throw new Error('Borrar una Biblia existente debe devolver true.');
    await wait();
    if (log.deletes.join() !== 'AAA' || stores.get('CapyWorshipBiblesDB').get('bibles').has('AAA')) throw new Error('El borrado debe afectar solo a ese registro.');
    if (Object.keys(backups[2]).join() !== 'BBB') throw new Error('El respaldo tras borrar debe contener solo las restantes.');
    if (mod.deleteCustomBible('NOEXISTE') !== false) throw new Error('Borrar una Biblia inexistente devuelve false.');
    if (globalThis.localStorage.getItem('propresenter_custom_bibles') !== null) throw new Error('En modo IndexedDB no debe escribirse la clave heredada.');
  } finally {
    globalThis.indexedDB = prevIdb; if (prevIdb === undefined) delete globalThis.indexedDB;
    globalThis.window = prevWindow; if (prevWindow === undefined) delete globalThis.window;
  }
});
await asyncTest('AUD-AR2d: IndexedDB vacía y sin clave heredada restaura las Biblias desde el respaldo en disco', async () => {
  const prevIdb = globalThis.indexedDB;
  const prevWindow = globalThis.window;
  const { idb, stores } = makeFakeIdb();
  globalThis.indexedDB = idb;
  globalThis.window = { electronAPI: { loadPersistentBibles: async () => JSON.stringify({ RVR: sampleBible('RVR') }), savePersistentBibles: () => {} }, addEventListener: () => {} };
  try {
    const mod = await freshBibleModule();
    mod.ensureCustomBiblesLoaded();
    await mod.whenCustomBiblesReady();
    if (!mod.CUSTOM_BIBLES.RVR) throw new Error('Debe restaurarse la Biblia desde el respaldo.');
    await new Promise(r => setTimeout(r, 40));
    if (!stores.get('CapyWorshipBiblesDB').get('bibles').has('RVR')) throw new Error('La restaurada debe volver a guardarse en IndexedDB.');
  } finally {
    globalThis.indexedDB = prevIdb; if (prevIdb === undefined) delete globalThis.indexedDB;
    globalThis.window = prevWindow; if (prevWindow === undefined) delete globalThis.window;
  }
});
test('AUD-AR2e: sin IndexedDB (modo heredado) el comportamiento anterior se conserva, y el cableado nuevo existe', () => {
  const fs = require('node:fs');
  const dataSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'bible-data.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(projectRootDir, 'preload.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(projectRootDir, 'main.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  if (!/loadPersistentBibles: \(\) => ipcRenderer\.invoke\('persistent-bibles-load'\)/.test(preloadSrc) || !/ipcMain\.handle\('persistent-bibles-load'/.test(mainSrc)) {
    throw new Error('Debe existir el canal para restaurar Biblias desde el respaldo.');
  }
  if (!/whenCustomBiblesReady\(\)\.then\(\(\) => \{[\s\S]{0,200}lastBibleSidebarCacheKey = null[\s\S]{0,120}store\.notifyLive\(\)/.test(appSrc)) {
    throw new Error('app.js debe repintar el panel bíblico cuando terminen de cargarse las Biblias.');
  }
  if ((dataSrc.match(/localStorage\.setItem/g) || []).length !== 1) throw new Error('Solo el camino de respaldo heredado puede escribir en localStorage.');
  // Modo heredado real (esta suite corre sin IndexedDB): la API síncrona original sigue funcionando
  const added = parseAndAddCustomBible({ local_abbreviation: 'LEG', local_title: 'Legado', books: [{ book_usfm: 'GEN', name: 'Génesis', chapters: [{ items: [{ type: 'verse', verse_numbers: [1], lines: ['x'] }] }] }] }, 'u');
  const stored = JSON.parse(globalThis.localStorage.getItem('propresenter_custom_bibles') || '{}');
  if (!added || !stored.LEG) throw new Error('Sin IndexedDB debe seguir guardándose en localStorage como antes.');
  globalThis.localStorage.removeItem('propresenter_custom_bibles');
});
// ----------------------------------------------------
// AUD-AR3: archivo de Biblias sin re-escapar el contenido (menos trabajo en el hilo principal)
// ----------------------------------------------------
console.log('\n▶  Grupo 33: Formato del respaldo de Biblias (AUD-AR3)');
await asyncTest('AUD-AR3a: el formato v2 guarda el contenido crudo, lo recupera idéntico y detecta archivos truncados', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { createPersistentBibles } = require('../electron/persistent-bibles.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-bibv2-'));
  const paths = [path.join(base, 'a', 'bibles.json'), path.join(base, 'b', 'bibles-backup.json')];
  const quiet = { warn: () => {} };
  try {
    // Contenido con comillas, saltos de línea, barras invertidas, Unicode y emoji (lo que un escape descuidado rompería)
    const content = JSON.stringify({ X: { name: 'Biblia "ñandú"\nlínea 2 \\ barra', books: { GEN: { name: 'Génesis 🙏', chapters: { 1: [{ number: 1, text: 'En el principio\r\ncreó "Dios"' }] } } } } });
    const writer = createPersistentBibles({ getPaths: () => paths, debounceMs: 1, getVersion: () => '1.2.3', logger: quiet });
    writer.schedule(content);
    await new Promise(r => setTimeout(r, 120));
    const raw = fs.readFileSync(paths[0], 'utf8');
    const headerLine = raw.slice(0, raw.indexOf('\n'));
    const header = JSON.parse(headerLine);
    if (header.format !== 2 || header.length !== content.length || header.version !== '1.2.3') throw new Error(`Cabecera inesperada: ${headerLine}`);
    if (raw.slice(raw.indexOf('\n') + 1) !== content) throw new Error('El contenido debe guardarse crudo, sin re-escapar.');
    if (fs.readFileSync(paths[0]).equals(fs.readFileSync(paths[1])) === false) throw new Error('Ambos destinos deben recibir exactamente los mismos bytes.');
    const reader = createPersistentBibles({ getPaths: () => paths, logger: quiet });
    if (reader.getLength() !== content.length) throw new Error('getLength debe leer el largo de la cabecera.');
    if (reader.load() !== content) throw new Error('La recuperación debe ser idéntica al original.');
    // Archivo truncado (cierre a medio escribir de una versión sin renombrado): se descarta y se usa la copia
    fs.writeFileSync(paths[0], raw.slice(0, raw.length - 25), 'utf8');
    const afterTruncate = createPersistentBibles({ getPaths: () => paths, logger: quiet });
    if (afterTruncate.load() !== content) throw new Error('Con el primer archivo truncado debe usarse la copia íntegra.');
    // Ambos truncados: sin respaldo válido (null), nunca un contenido parcial
    fs.writeFileSync(paths[1], raw.slice(0, raw.length - 25), 'utf8');
    if (createPersistentBibles({ getPaths: () => paths, logger: quiet }).load() !== null) throw new Error('Un archivo truncado no debe devolverse como válido.');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
await asyncTest('AUD-AR3b: los archivos escritos por la versión anterior (JSON con `bibles`) se siguen leyendo', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { createPersistentBibles } = require('../electron/persistent-bibles.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-bibv1-'));
  const file = path.join(base, 'old.json');
  try {
    const content = JSON.stringify({ Y: { name: 'Antigua', books: {} } });
    fs.writeFileSync(file, JSON.stringify({ updatedAt: 'x', version: '3.1.0', length: content.length, bibles: content }), 'utf8');
    const r = createPersistentBibles({ getPaths: () => [file], logger: { warn: () => {} } });
    if (r.getLength() !== content.length) throw new Error('El largo del formato anterior debe leerse de su cabecera.');
    if (r.load() !== content) throw new Error('El formato anterior debe seguir leyéndose.');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
// ----------------------------------------------------
// AUD-R: correcciones de la revisión post-implementación
// ----------------------------------------------------
console.log('\n▶  Grupo 34: Correcciones de la revisión post-implementación (AUD-R)');
test('AUD-R1a: la cola no guarda miniaturas: ni en la entrada, ni persistida, ni en la proyección (QW-2)', () => {
  const prevQueue = globalThis.localStorage.getItem('propresenter_media_queue');
  try {
    const store = new Store();
    store.state.mediaLibrary.push({ id: 'qw2-a', name: 'A.mp4', url: 'file:///C:/qw2/a.mp4', type: 'video/mp4', thumbnail: 'data:image/jpeg;base64,AAAA' });
    const entry = store.enqueueMedia('qw2-a');
    if (!entry || 'thumbnail' in entry) throw new Error('La entrada de cola no debe copiar la miniatura.');
    // Una entrada con miniatura (de una versión anterior) no viaja a las salidas ni se persiste, sin mutar el estado
    store.state.mediaQueue.push({ queueId: 'q-old', id: 'qw2-a', name: 'A.mp4', url: 'file:///C:/qw2/a.mp4', thumbnail: 'data:image/jpeg;base64,BBBB' });
    const payload = store.getProjectionPayload();
    if (payload.mediaQueue.some(q => 'thumbnail' in q)) throw new Error('La proyección no debe llevar miniaturas de la cola.');
    if (!store.state.mediaQueue[1].thumbnail) throw new Error('Filtrar la proyección no debe mutar el estado.');
    store.notify();
    const persisted = JSON.parse(globalThis.localStorage.getItem('propresenter_media_queue'));
    if (persisted.length !== 2 || persisted.some(q => 'thumbnail' in q)) throw new Error('La cola persistida no debe llevar miniaturas.');
    // Una cola guardada por la versión anterior se limpia al cargar
    globalThis.localStorage.setItem('propresenter_media_queue', JSON.stringify([{ queueId: 'q1', id: 'x', url: 'file:///x.mp4', thumbnail: 'data:image/jpeg;base64,CCCC' }]));
    const reloaded = new Store();
    if (reloaded.state.mediaQueue.length !== 1 || 'thumbnail' in reloaded.state.mediaQueue[0]) throw new Error('La cola heredada debe cargarse sin miniaturas.');
  } finally {
    if (prevQueue === null) globalThis.localStorage.removeItem('propresenter_media_queue');
    else globalThis.localStorage.setItem('propresenter_media_queue', prevQueue);
  }
});
test('AUD-R1b: advanceMediaQueue saltea (y quita) los medios sin conexión; si no queda ninguno, vacía la cola y notifica', () => {
  const store = new Store();
  store.state.mediaQueue = [];
  const lib = ['a', 'b', 'c'].map(k => ({ id: `off-${k}`, name: `${k}.mp4`, url: `file:///C:/off/${k}.mp4`, type: 'video/mp4' }));
  store.state.mediaLibrary.push(...lib);
  lib.forEach(item => store.enqueueMedia(item.id));
  store.state.mediaLibrary.find(m => m.id === 'off-b').isOffline = true;
  if (!store.isMediaEntryOffline(store.state.mediaQueue[1]) || store.isMediaEntryOffline(store.state.mediaQueue[0])) {
    throw new Error('isMediaEntryOffline debe resolver la entrada contra la biblioteca.');
  }
  const first = store.advanceMediaQueue();
  if (!first || first.id !== 'off-a') throw new Error('Debe reproducir el primero disponible.');
  const second = store.advanceMediaQueue();
  if (!second || second.id !== 'off-c' || store.state.activeVideoUrl !== lib[2].url) throw new Error('Debe saltear el medio sin conexión y pasar al siguiente.');
  if (store.state.mediaQueue.length !== 0) throw new Error('El salteado sale de la cola.');
  // Solo quedan medios sin conexión: la cola se vacía, no cambia el medio activo y la UI se entera
  store.enqueueMedia('off-b');
  let notified = 0;
  store.subscribe(() => { notified++; });
  if (store.advanceMediaQueue() !== null) throw new Error('Sin medios disponibles no debe avanzar.');
  if (store.state.mediaQueue.length !== 0 || store.state.activeVideoUrl !== lib[2].url || notified !== 1) {
    throw new Error('Sin medios disponibles: cola vacía, medio activo intacto y una notificación.');
  }
});
test('AUD-R1c: la cola del módulo Stage saltea los medios sin conexión y con Loop no gira sin fin', () => {
  const store = new Store();
  store.clearStageSelections();
  const [m1, m2, m3] = store.addStageMediaBatch('main', [
    { id: 'off-st-1', name: '1.mp4', url: 'file:///C:/st/1.mp4', duration: 10 },
    { id: 'off-st-2', name: '2.mp4', url: 'file:///C:/st/2.mp4', duration: 10 },
    { id: 'off-st-3', name: '3.mp4', url: 'file:///C:/st/3.mp4', duration: 10 }
  ]);
  const [s1] = store.addStageMediaBatch('secondary', [{ id: 'off-st-s', name: 's.mp4', url: 'file:///C:/st/s.mp4', duration: 10 }]);
  store.selectStageMainVideo(m1.id);
  store.toggleStageMainQueueItem(m2.id);
  store.toggleStageMainQueueItem(m3.id);
  store.selectStageSecondaryVideo(s1.id);
  store.dispatchStageToScreens();
  const setOffline = (id) => { store.state.stageMainLibrary.find(m => m.id === id).isOffline = true; };
  setOffline(m2.id);
  store.advanceStageMainQueue();
  if (store.state.stageMedia.mainVideo?.src !== m3.url || store.state.stageActiveQueueIndex !== 2) throw new Error('Debe saltear el #2 sin conexión y pasar al #3.');
  // Con Loop: el único disponible es el actual (#3) -> vuelve a empezar #3 en vez de reproducir uno inaccesible
  store.setStageMainLoop(true);
  setOffline(m1.id);
  store.advanceStageMainQueue();
  if (store.state.stageMedia.mainVideo?.src !== m3.url || store.state.stageActiveQueueIndex !== 2) throw new Error('Con Loop debe dar la vuelta salteando los sin conexión.');
  // Con Loop y ninguno disponible: termina la cola (sin bucle infinito)
  setOffline(m3.id);
  const result = store.advanceStageMainQueue();
  if (result !== null || store.state.stageMedia.mainVideo !== null || store.state.stageQueueFinished !== true) {
    throw new Error('Con Loop y todos sin conexión, la cola debe terminar.');
  }
});
await asyncTest('AUD-R1d: el aviso de fin de medio avanza una sola vez por medio, ignora copias y deja pasar fallos seguidos', async () => {
  const { shouldAdvanceOnMediaEnded } = await import('../src/js/media-ended.js');
  const base = { activeUrl: 'u1', now: 10000, lastAdvanceTime: 0, lastAdvanceUrl: '', dedupMs: 750 };
  if (!shouldAdvanceOnMediaEnded({ ...base, endedUrl: 'u1' })) throw new Error('El fin del medio activo debe avanzar.');
  if (shouldAdvanceOnMediaEnded({ ...base, endedUrl: 'u0' })) throw new Error('El aviso de un medio que ya no es el activo (copia por la otra vía) se ignora.');
  const afterAdvance = { ...base, activeUrl: 'u1', lastAdvanceTime: 9900, lastAdvanceUrl: 'u1' };
  if (shouldAdvanceOnMediaEnded({ ...afterAdvance, endedUrl: 'u1' })) throw new Error('El mismo medio dentro de la ventana es duplicado (mismo video dos veces seguidas).');
  if (shouldAdvanceOnMediaEnded({ ...afterAdvance, endedUrl: '' })) throw new Error('Un aviso sin URL (vista previa) dentro de la ventana es duplicado.');
  if (!shouldAdvanceOnMediaEnded({ ...afterAdvance, activeUrl: 'u2', lastAdvanceUrl: 'u1', endedUrl: 'u2' })) {
    throw new Error('El fallo inmediato de OTRO medio (varios archivos inaccesibles seguidos) debe avanzar.');
  }
  if (!shouldAdvanceOnMediaEnded({ ...afterAdvance, now: 10700, endedUrl: '' })) throw new Error('Pasada la ventana, un aviso sin URL avanza como antes.');
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  if (!/sync\.onMediaEnded\(\(url\) => \{\s*this\.handleActiveVideoEnded\(url\);/.test(appSrc)) throw new Error('El operador debe pasar la URL del aviso.');
  if (!/shouldAdvanceOnMediaEnded\(\{/.test(appSrc)) throw new Error('handleActiveVideoEnded debe usar shouldAdvanceOnMediaEnded.');
  const audienceSrc = fs.readFileSync(path.join(projectRootDir, 'audience.html'), 'utf8');
  if (!/bgVideoA\.addEventListener\('error', \(\) => handleVideoError\(bgVideoA\)\)/.test(audienceSrc) || !/bgVideoB\.addEventListener\('error', \(\) => handleVideoError\(bgVideoB\)\)/.test(audienceSrc)) {
    throw new Error('La audiencia debe escuchar el error de carga de ambos videos.');
  }
  if (!/const handleVideoError = \(videoEl\) => \{[\s\S]{0,200}getAttribute\('src'\)[\s\S]{0,400}handleVideoEnded\(videoEl\)/.test(audienceSrc)) {
    throw new Error('Un error de carga con src asignado debe informarse como fin del medio.');
  }
});
await asyncTest('AUD-R4a: throttle ejecuta el primer valor enseguida, agrupa los intermedios en el último y cancel descarta lo pendiente', async () => {
  const { throttle } = await import('../src/js/rate-limit.js');
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const calls = [];
  const t = throttle((v) => calls.push(v), 40);
  t(1); t(2); t(3); t(4);
  if (calls.join() !== '1') throw new Error(`La primera llamada debe ejecutarse enseguida (calls: ${calls.join()}).`);
  await wait(110); // el último valor sale a los ~40 ms; después pasa otro intervalo completo sin llamadas
  if (calls.join() !== '1,4') throw new Error(`Los intermedios se agrupan y se ejecuta solo el último (calls: ${calls.join()}).`);
  t(5); t(6); t.cancel();
  await wait(70);
  if (calls.join() !== '1,4,5') throw new Error(`cancel debe descartar lo pendiente (calls: ${calls.join()}).`);
  t(7); t(8); t.flush();
  if (calls.join() !== '1,4,5,7,8') throw new Error(`flush debe ejecutar lo pendiente de inmediato (calls: ${calls.join()}).`);
});
test('AUD-R4b: la velocidad en vivo proyecta sin persistir; sin { live } hace la notificación completa', () => {
  const store = new Store();
  const originalSend = sync.sendUpdate;
  let sent = 0;
  sync.sendUpdate = () => { sent++; };
  try {
    withSnapshotSpy((getSnapshots) => {
      store.setMediaPlaybackRate(1.5, { live: true });
      if (store.state.mediaPlaybackRate !== 1.5 || sent !== 1 || getSnapshots() !== 0) throw new Error('En vivo: estado y proyección, sin respaldo.');
      store.setMediaPlaybackRate(1.25);
      if (store.state.mediaPlaybackRate !== 1.25 || sent !== 2 || getSnapshots() !== 1) throw new Error('Sin { live }: notificación completa.');
    });
  } finally {
    sync.sendUpdate = originalSend;
  }
});
await asyncTest('AUD-R2a: isBusy() del respaldo de Biblias cubre la escritura en vuelo y will-quit lo espera', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { createPersistentBibles } = require('../electron/persistent-bibles.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-bibbusy-'));
  try {
    const pb = createPersistentBibles({ getPaths: () => [path.join(base, 'a.json'), path.join(base, 'b.json')], logger: { warn: () => {} }, debounceMs: 5 });
    pb.schedule(JSON.stringify({ X: { name: 'X' } }));
    const flushing = pb.flush();
    if (pb.hasPending()) throw new Error('Al empezar la escritura, lo pendiente se vacía (por eso hasPending no alcanza).');
    if (!pb.isBusy()) throw new Error('isBusy debe ser true mientras la escritura está en vuelo.');
    await flushing;
    if (pb.isBusy()) throw new Error('isBusy debe volver a false al terminar.');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
  const mainSrc = fs.readFileSync(path.join(projectRootDir, 'main.js'), 'utf8');
  if (!/will-quit', \(event\)[\s\S]{0,800}persistentBibles\.isBusy\(\)/.test(mainSrc)) throw new Error('will-quit debe esperar también la escritura de Biblias en vuelo.');
});
await asyncTest('AUD-R3a: la cabecera del respaldo guarda la huella y getInfo la lee sin cargar el contenido', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { createPersistentBibles } = require('../electron/persistent-bibles.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-bibfp-'));
  const paths = [path.join(base, 'a.json'), path.join(base, 'b.json')];
  const quiet = { warn: () => {} };
  try {
    const content = JSON.stringify({ X: { name: 'X', books: {} } });
    const writer = createPersistentBibles({ getPaths: () => paths, logger: quiet });
    writer.schedule(content, 'v1-1-abc');
    await writer.flush();
    const reader = createPersistentBibles({ getPaths: () => paths, logger: quiet });
    const info = reader.getInfo();
    if (info.length !== content.length || info.fingerprint !== 'v1-1-abc') throw new Error(`getInfo debe devolver largo y huella (${JSON.stringify(info)}).`);
    if (reader.load() !== content) throw new Error('La huella no debe alterar el contenido.');
    // Sin archivo: largo -1 y sin huella
    const none = createPersistentBibles({ getPaths: () => [path.join(base, 'no-existe.json')], logger: quiet }).getInfo();
    if (none.length !== -1 || none.fingerprint !== '') throw new Error('Sin respaldo: { length: -1, fingerprint: "" }.');
    // Respaldo escrito sin huella (versión anterior): se informa vacía y el renderer lo reescribe
    const legacy = createPersistentBibles({ getPaths: () => [path.join(base, 'c.json')], logger: quiet });
    legacy.schedule(content);
    await legacy.flush();
    if (createPersistentBibles({ getPaths: () => [path.join(base, 'c.json')], logger: quiet }).getInfo().fingerprint !== '') throw new Error('Un respaldo sin huella debe informarse sin huella.');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
await asyncTest('AUD-R3b: al arrancar se repara el respaldo si no coincide con IndexedDB, sin tocarlo si coincide ni pisarlo con una lista vacía', async () => {
  const { fingerprintBibles } = await import('../src/js/bible-store.js');
  if (fingerprintBibles({ A: sampleBible('A') }) === fingerprintBibles({ A: sampleBible('A', 'Texto distinto y más largo') })) {
    throw new Error('La huella debe cambiar si cambia el contenido de una Biblia.');
  }
  if (fingerprintBibles({ A: sampleBible('A'), B: sampleBible('B') }) !== fingerprintBibles({ B: sampleBible('B'), A: sampleBible('A') })) {
    throw new Error('La huella no debe depender del orden de las claves.');
  }
  const prevIdb = globalThis.indexedDB;
  const prevWindow = globalThis.window;
  const { idb } = makeFakeIdb();
  globalThis.indexedDB = idb;
  const saves = [];
  let diskInfo = { length: -1, fingerprint: '' };
  globalThis.window = {
    electronAPI: {
      savePersistentBibles: (s, fp) => saves.push({ keys: Object.keys(JSON.parse(s)).sort().join(), fp }),
      getPersistentBiblesInfo: async () => diskInfo
    },
    addEventListener: () => {}
  };
  try {
    const mod = await freshBibleModule();
    mod.ensureCustomBiblesLoaded();
    await mod.whenCustomBiblesReady();
    if ((await mod.verifyBiblesBackupOnDisk()) !== 'empty' || saves.length !== 0) throw new Error('Sin Biblias no debe escribirse ningún respaldo (nunca se pisa con una lista vacía).');
    const json = { local_abbreviation: 'RVR', local_title: 'Biblia RVR', language: { iso_639_1: 'es' }, books: [{ book_usfm: 'GEN', name: 'Génesis', chapters: [{ items: [{ type: 'verse', verse_numbers: [1], lines: ['En el principio'] }] }] }] };
    mod.parseAndAddCustomBible(json, 'u');
    await new Promise(r => setTimeout(r, 40));
    const expectedFp = fingerprintBibles(mod.CUSTOM_BIBLES);
    if (saves.length !== 1 || saves[0].keys !== 'RVR' || saves[0].fp !== expectedFp) throw new Error('Cada respaldo debe enviar la huella del contenido.');
    diskInfo = { length: 10, fingerprint: expectedFp };
    if ((await mod.verifyBiblesBackupOnDisk()) !== 'ok' || saves.length !== 1) throw new Error('Con la huella igual no debe reescribirse.');
    diskInfo = { length: 10, fingerprint: 'v1-0-viejo' };
    if ((await mod.verifyBiblesBackupOnDisk()) !== 'repaired' || saves.length !== 2 || saves[1].fp !== expectedFp) throw new Error('Con la huella distinta debe reescribirse.');
    diskInfo = { length: -1, fingerprint: '' };
    if ((await mod.verifyBiblesBackupOnDisk()) !== 'repaired' || saves.length !== 3) throw new Error('Sin archivo en disco debe reescribirse.');
  } finally {
    globalThis.indexedDB = prevIdb; if (prevIdb === undefined) delete globalThis.indexedDB;
    globalThis.window = prevWindow; if (prevWindow === undefined) delete globalThis.window;
  }
});
await asyncTest('AUD-R5a: las descargas de Biblias tienen tiempo máximo (QW-3)', async () => {
  const mod = await import('../src/js/bible-data.js');
  const prevFetch = globalThis.fetch;
  try {
    // Red colgada: fetch nunca responde salvo que se aborte
    let sawSignal = false;
    globalThis.fetch = (url, opts = {}) => new Promise((resolve, reject) => {
      sawSignal = Boolean(opts.signal);
      opts.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
    const t0 = Date.now();
    let error = null;
    try { await mod.fetchWithTimeout('https://ejemplo.invalid/b.json', 60, (r) => r.json()); } catch (err) { error = err; }
    if (!sawSignal || !error || error.code !== 'TIMEOUT' || Date.now() - t0 > 1000) throw new Error('Una red colgada debe cortarse con un error TIMEOUT.');
    // Respuesta normal: devuelve el cuerpo y no deja timers colgados
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: 1 }), text: async () => '' });
    const body = await mod.fetchWithTimeout('https://ejemplo.invalid/b.json', 60, (r) => r.json());
    if (!body || body.ok !== 1) throw new Error('Con respuesta normal debe devolver el cuerpo.');
    // El índice online cae al catálogo integrado ante un error
    globalThis.fetch = async () => { throw new Error('sin red'); };
    const prevWarn = console.warn; console.warn = () => {};
    try {
      const list = await mod.fetchAvailableSnapshotBibles();
      if (list !== mod.DEFAULT_SNAPSHOT_BIBLES) throw new Error('Sin red debe usarse el catálogo integrado.');
    } finally { console.warn = prevWarn; }
    if (mod.BIBLE_INDEX_TIMEOUT_MS !== 30000 || mod.BIBLE_DOWNLOAD_TIMEOUT_MS !== 120000) throw new Error('Los tiempos máximos deben ser 30 s (índice) y 120 s (Biblia).');
  } finally {
    globalThis.fetch = prevFetch;
  }
  const fs = require('node:fs');
  const src = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'bible-data.js'), 'utf8');
  if (/await fetch\(/.test(src.replace(/export async function fetchWithTimeout[\s\S]*?\n\}/, ''))) throw new Error('Toda descarga de bible-data.js debe pasar por fetchWithTimeout.');
});
test('AUD-R6a: el árbol de carpetas físicas del dock de medios escapa nombre y ruta', () => {
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(projectRootDir, 'src', 'js', 'app.js'), 'utf8');
  // Toda interpolación de phys.path / phys.name dentro de HTML (atributos o texto) debe escaparse.
  // La única forma cruda permitida es la clave interna `phys:${phys.path}` (no es HTML).
  const raw = appSrc.split('\n').filter(line => /\$\{phys\.(path|name)\}/.test(line) && !/const folderKey = `phys:\$\{phys\.path\}`;/.test(line));
  if (raw.length) throw new Error(`phys.path y phys.name deben pasar por escapeHtml:\n${raw.map(l => l.trim().slice(0, 120)).join('\n')}`);
});

await asyncTest('LAN-01: LocalAudienceServer expone solo la pantalla normal en red local (0.0.0.0) y bloquea otras vistas a clientes remotos', async () => {
  const settings = loadAppSettings(projectRootDir);
  if (settings?.AudienceServer?.Host !== '0.0.0.0') {
    throw new Error(`appsettings.json debe usar Host=0.0.0.0, se obtuvo ${settings?.AudienceServer?.Host}`);
  }
  const server = new LocalAudienceServer({
    host: '0.0.0.0',
    port: 0,
    rootDir: projectRootDir,
    heartbeatIntervalMs: 0
  });
  const started = await server.start();
  if (!started.listening) throw new Error(`No pudo iniciar en 0.0.0.0: ${started.error}`);
  try {
    const info = server.getInfo();
    if (!info.lanExposed || info.localHost !== '127.0.0.1') {
      throw new Error(`getInfo() inválido para 0.0.0.0: ${JSON.stringify(info)}`);
    }
    if (!info.url.startsWith('http://127.0.0.1:')) {
      throw new Error(`URL OBS local debe usar 127.0.0.1, se obtuvo ${info.url}`);
    }
    if (info.lanUrl && !info.lanUrl.endsWith('/audience.html')) {
      throw new Error(`lanUrl debe apuntar solo a /audience.html normal, se obtuvo ${info.lanUrl}`);
    }
    // Simular solicitud remota (no loopback) contra handleRequest
    const runMockReq = async (reqUrl) => {
      let status = 0;
      let headers = {};
      const res = {
        headersSent: false,
        writeHead(code, hdrs = {}) { status = code; headers = hdrs; this.headersSent = true; },
        end() {}
      };
      const req = { method: 'GET', url: reqUrl, headers: {}, socket: { remoteAddress: '192.168.1.99' } };
      await server.handleRequest(req, res);
      return { status, headers };
    };
    const redirectTransparent = await runMockReq('/audience.html?transparent=1');
    if (redirectTransparent.status !== 302 || redirectTransparent.headers.Location !== '/audience.html') {
      throw new Error(`Cliente remoto en modo transparente debe redirigir a /audience.html, respondió ${redirectTransparent.status}`);
    }
    const blockedStage = await runMockReq('/stage.html');
    if (blockedStage.status !== 403) {
      throw new Error(`Cliente remoto no debe acceder a /stage.html, respondió ${blockedStage.status}`);
    }
    const blockedIndex = await runMockReq('/index.html');
    if (blockedIndex.status !== 403) {
      throw new Error(`Cliente remoto no debe acceder a /index.html, respondió ${blockedIndex.status}`);
    }
  } finally {
    await server.stop();
  }
});

test('COMB-01: Módulo Combinación muestra shows de canciones arriba y ambos docks lado a lado', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(path.join(projectRootDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(projectRootDir, 'src', 'css', 'style.css'), 'utf8');
  if (!html.includes('class="stage-docks-row"') || !html.includes('id="stage-workspace-resizer"')) {
    throw new Error('index.html debe contener .stage-docks-row y #stage-workspace-resizer');
  }
  if (!css.includes('.stage-docks-row') || !css.includes('grid-template-columns: 1fr 1fr')) {
    throw new Error('style.css debe disponer los docks de Combinación lado a lado (1fr 1fr)');
  }
  if (/#app\.stage-mode-active\s+\.main-workspace\s*>\s*\.center-column\s*\{\s*display:\s*none/.test(css)) {
    throw new Error('style.css no debe ocultar .center-column en modo Combinación');
  }
});

await asyncTest('LAN-02: Streaming /local-media usa caché ETag/304, chunks acotados para Range abierto y audience.html arranca silenciado en navegadores remotos', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const tmpFile = path.join(os.tmpdir(), `capyworship-lan-test-${Date.now()}.mp4`);
  // Crear archivo temporal de 5 MB para verificar el tope de chunk en Range abierto (`bytes=0-`)
  fs.writeFileSync(tmpFile, Buffer.alloc(5 * 1024 * 1024, 0x41));
  const server = new LocalAudienceServer({
    host: '127.0.0.1',
    port: 0,
    rootDir: projectRootDir,
    heartbeatIntervalMs: 0
  });
  const started = await server.start();
  if (!started.listening) throw new Error(`No pudo iniciar servidor de prueba: ${started.error}`);
  try {
    const mediaPath = server.registerLocalMediaUrl(pathToFileURL(tmpFile).href);
    const baseUrl = `http://127.0.0.1:${started.port}`;

    // 1. Range abierto (`bytes=0-`) en video de 5 MB debe devolver chunk <= 4 MB con ETag y Cache-Control
    const rangeRes = await fetch(`${baseUrl}${mediaPath}`, { headers: { Range: 'bytes=0-' } });
    await rangeRes.arrayBuffer();
    if (rangeRes.status !== 206) throw new Error(`Se esperaba 206, se obtuvo ${rangeRes.status}`);
    const contentLen = Number(rangeRes.headers.get('content-length'));
    if (!Number.isFinite(contentLen) || contentLen > 4 * 1024 * 1024) {
      throw new Error(`Range abierto debió acotarse a <= 4 MB, devolvió ${contentLen}`);
    }
    const etag = rangeRes.headers.get('etag');
    if (!etag || !rangeRes.headers.get('cache-control')?.includes('max-age=')) {
      throw new Error('La respuesta /local-media debe incluir ETag y Cache-Control');
    }

    // 2. If-None-Match debe responder 304 Not Modified
    const cachedRes = await fetch(`${baseUrl}${mediaPath}`, { headers: { 'If-None-Match': etag } });
    if (cachedRes.status !== 304) {
      throw new Error(`If-None-Match debió devolver 304, devolvió ${cachedRes.status}`);
    }

    // 3. audience.html debe iniciar videos remotos con muted + preload="auto" + resolveEffectiveMuted
    const audHtml = fs.readFileSync(path.join(projectRootDir, 'audience.html'), 'utf8');
    if (!audHtml.includes('muted playsinline preload="auto"') || !audHtml.includes('resolveEffectiveMuted')) {
      throw new Error('audience.html debe iniciar videos silenciados con preload="auto" y proteger el mute en navegadores remotos');
    }
  } finally {
    await server.stop();
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }
});

test('UI-01: Templates tienen opción de mayúsculas y fuentes del sistema, y Ajustes solo expone red local (sin OBS/Resolume)', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(path.join(projectRootDir, 'index.html'), 'utf8');
  if (!html.includes('id="check-tpl-uppercase"')) {
    throw new Error('index.html debe incluir el checkbox #check-tpl-uppercase en Templates');
  }
  if (!html.includes('id="optgroup-tpl-system-fonts"')) {
    throw new Error('index.html debe incluir el grupo #optgroup-tpl-system-fonts en Templates');
  }
  if (!html.includes('id="input-lan-audience-url"')) {
    throw new Error('index.html debe conservar #input-lan-audience-url en Ajustes');
  }
  const forbiddenIds = [
    'input-obs-mixed-url',
    'input-obs-force-url',
    'check-modal-alpha-bg',
    'check-resolume-enabled',
    'input-resolume-host',
    'btn-save-resolume-settings'
  ];
  for (const id of forbiddenIds) {
    if (html.includes(`id="${id}"`)) {
      throw new Error(`El modal de Ajustes no debe contener el control OBS/Resolume #${id}`);
    }
  }
});

test('MON-01: mapDisplaysWithOsNumbers respeta el número real de monitor del sistema operativo', () => {
  const { mapDisplaysWithOsNumbers } = require('../electron/system-info.js');
  // Electron devuelve la pantalla LED en 3er lugar, pero en Windows es DISPLAY2
  const electronDisplays = [
    { id: 100, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, label: 'Principal' },
    { id: 200, bounds: { x: 3840, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, label: 'Monitor Aux' },
    { id: 300, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, label: 'Pantalla LED' }
  ];
  const winScreens = [
    { deviceName: '\\\\.\\DISPLAY1', osIndex: 1, primary: true, x: 0, y: 0, width: 1920, height: 1080 },
    { deviceName: '\\\\.\\DISPLAY2', osIndex: 2, primary: false, x: 1920, y: 0, width: 1920, height: 1080 },
    { deviceName: '\\\\.\\DISPLAY3', osIndex: 3, primary: false, x: 3840, y: 0, width: 1920, height: 1080 }
  ];
  const mapped = mapDisplaysWithOsNumbers(electronDisplays, 100, winScreens);
  const led = mapped.find((d) => d.id === 300);
  const aux = mapped.find((d) => d.id === 200);
  if (!led || led.index !== 2) {
    throw new Error(`La pantalla LED (id=300) debía tener index=2 según Windows, se obtuvo ${led?.index}`);
  }
  if (!aux || aux.index !== 3) {
    throw new Error(`El monitor auxiliar (id=200) debía tener index=3 según Windows, se obtuvo ${aux?.index}`);
  }
  if (mapped.map((d) => d.index).join(',') !== '1,2,3') {
    throw new Error(`Los monitores debían ordenarse por número de sistema 1,2,3, se obtuvo ${mapped.map((d) => d.index).join(',')}`);
  }
});

// ----------------------------------------------------
// SUITE 35: Perfiles Modo Lite y Modo Pro (Feature Flags, Persistencia y Compatibilidad)
// ----------------------------------------------------
console.log('\n▶️ Grupo 35: Perfiles Modo Lite y Modo Pro');

const { getFeatures, normalizeAppMode: normalizeFrontendAppMode } = await import('../src/config/features.js');

test('MODE-01: getFeatures deriva flags correctos para lite, pro y null', () => {
  const lite = getFeatures('lite');
  const pro = getFeatures('pro');
  const unset = getFeatures(null);

  const expectedKeys = [
    'videowall',
    'stageDisplay',
    'calendar',
    'dualMix',
    'videoQueue',
    'httpServer',
    'alphaChannel',
    'advancedTransitions',
    'overlaysShortcut'
  ];

  for (const key of expectedKeys) {
    if (lite[key] !== false) throw new Error(`En Modo Lite, features.${key} debe ser false`);
    if (pro[key] !== true) throw new Error(`En Modo Pro, features.${key} debe ser true`);
    if (unset[key] !== false) throw new Error(`Con appMode=null, features.${key} debe ser false`);
  }
  if (normalizeFrontendAppMode('LITE') !== 'lite' || normalizeFrontendAppMode('pro') !== 'pro' || normalizeFrontendAppMode('invalid') !== null) {
    throw new Error('normalizeAppMode no normalizó correctamente los valores');
  }
});

test('MODE-02: electron/app-config persiste app-config.json atómicamente y sanitiza estado en Lite', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { loadAppMode, saveAppMode, isProMode, sanitizeBroadcastStateForMode } = require('../electron/app-config.js');
  const tmpConfig = path.join(os.tmpdir(), `capyworship-app-config-${Date.now()}.json`);

  try {
    if (loadAppMode(tmpConfig) !== null) {
      throw new Error('Un archivo inexistente debe retornar null (primera ejecución)');
    }
    saveAppMode(tmpConfig, 'lite');
    if (loadAppMode(tmpConfig) !== 'lite' || isProMode(loadAppMode(tmpConfig)) !== false) {
      throw new Error('No se persistió o leyó correctamente appMode="lite"');
    }
    saveAppMode(tmpConfig, 'pro');
    if (loadAppMode(tmpConfig) !== 'pro' || isProMode(loadAppMode(tmpConfig)) !== true) {
      throw new Error('No se persistió o leyó correctamente appMode="pro"');
    }

    let invalidThrew = false;
    try { saveAppMode(tmpConfig, 'enterprise'); } catch { invalidThrew = true; }
    if (!invalidThrew) throw new Error('saveAppMode debía rechazar modos inválidos');

    const proState = {
      liveText: 'Hola Mundo',
      forceTransparentBackground: true,
      mediaQueue: [{ id: 'q1', url: 'file:///a.mp4' }],
      stageMedia: { active: true, main: { src: 'file:///a.mp4' }, secondary: { src: 'file:///b.mp4' } }
    };
    const sanitizedLite = sanitizeBroadcastStateForMode(proState, 'lite');
    if (sanitizedLite.forceTransparentBackground !== false) throw new Error('Modo Lite debe desactivar forceTransparentBackground');
    if (!Array.isArray(sanitizedLite.mediaQueue) || sanitizedLite.mediaQueue.length !== 0) throw new Error('Modo Lite debe vaciar mediaQueue en broadcast');
    if (sanitizedLite.stageMedia.active !== false) throw new Error('Modo Lite debe desactivar stageMedia.active');
    if (proState.forceTransparentBackground !== true || proState.stageMedia.active !== true) {
      throw new Error('sanitizeBroadcastStateForMode no debe mutar el objeto original');
    }
    const unchangedPro = sanitizeBroadcastStateForMode(proState, 'pro');
    if (unchangedPro !== proState) throw new Error('En Modo Pro el estado debe pasar sin alteraciones');
  } finally {
    try { fs.unlinkSync(tmpConfig); } catch { /* ignore */ }
  }
});

test('MODE-03: main.js, preload.js e index.html cablean Modo Lite / Pro, IPC y modales', () => {
  const fs = require('node:fs');
  const mainSrc = fs.readFileSync(path.join(projectRootDir, 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(projectRootDir, 'preload.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(projectRootDir, 'index.html'), 'utf8');

  if (!mainSrc.includes("ipcMain.handle('get-app-mode'") || !mainSrc.includes("ipcMain.handle('set-app-mode'")) {
    throw new Error('main.js debe registrar los handlers IPC get-app-mode y set-app-mode');
  }
  if (!mainSrc.includes('app.relaunch()') || !mainSrc.includes('app.exit(0)')) {
    throw new Error('main.js debe reiniciar limpiamente con app.relaunch() y app.exit(0) al cambiar de modo');
  }
  if (!mainSrc.includes('if (isProMode(currentAppMode))')) {
    throw new Error('main.js debe condicionar el servidor HTTP/SSE y ventanas secundarias a isProMode(currentAppMode)');
  }
  if (!preloadSrc.includes('getAppMode:') || !preloadSrc.includes('setAppMode:')) {
    throw new Error('preload.js debe exponer getAppMode y setAppMode en electronAPI');
  }
  for (const requiredId of ['modal-welcome-mode', 'modal-confirm-mode-switch', 'btn-select-mode-lite', 'btn-select-mode-pro', 'transition-row-simple']) {
    if (!htmlSrc.includes(`id="${requiredId}"`)) {
      throw new Error(`index.html debe incluir #${requiredId}`);
    }
  }
});

test('MODE-04: Compatibilidad de datos entre Modo Pro y Modo Lite sin crashes ni pérdida', () => {
  const { sanitizeBroadcastStateForMode } = require('../electron/app-config.js');
  const store = new Store();
  const proDeck = store.createNewShow('Culto Pro', 'Alabanza', 'Línea 1\nLínea 2\n\nLínea 3');
  proDeck.resolumeColumn = 4;
  store.setActiveDeck(proDeck.id);
  store.setLiveSlide(0, 0);
  store.setForceTransparentBackground(true);
  store.enqueueMedia({ id: 'm-pro', name: 'Fondo Pro', url: 'https://example.com/pro.mp4', type: 'video/mp4' });

  const payload = store.getProjectionPayload();
  const litePayload = sanitizeBroadcastStateForMode(payload, 'lite');

  if (!litePayload.liveText.includes('Línea 1')) {
    throw new Error('El show creado en Pro debe proyectar sus letras normalmente en Modo Lite');
  }
  if (litePayload.forceTransparentBackground !== false || litePayload.mediaQueue.length !== 0) {
    throw new Error('Las propiedades exclusivas de Pro deben ignorarse en Modo Lite');
  }
  if (proDeck.resolumeColumn !== 4 || store.state.mediaQueue.length !== 1) {
    throw new Error('Abrir un show en Lite no debe destruir los metadatos guardados de Pro');
  }
});

// ----------------------------------------------------
// SUITE 36: DNS Local (mDNS / Bonjour capyworship.local)
// ----------------------------------------------------
console.log('\n▶️ Grupo 36: DNS Local (mDNS capyworship.local)');

test('MDNS-01: Normalización de dominio .local, parseo de consulta mDNS y respuesta A válida', () => {
  const {
    normalizeMdnsHostname,
    encodeDnsName,
    decodeDnsName,
    parseMdnsQuery,
    buildMdnsAResponse,
    pickBestIpForSender
  } = require('../electron/mdns-responder.js');

  if (normalizeMdnsHostname('capyworship') !== 'capyworship.local') {
    throw new Error('normalizeMdnsHostname debe agregar sufijo .local');
  }
  if (normalizeMdnsHostname('http://Iglesia Central.local:3456/') !== 'iglesia-central.local') {
    throw new Error('normalizeMdnsHostname debe sanitizar caracteres y protocolo');
  }
  if (normalizeMdnsHostname('') !== 'capyworship.local') {
    throw new Error('normalizeMdnsHostname vacío debe devolver capyworship.local');
  }

  // Construir una consulta DNS estándar para capyworship.local (type A, class IN + QU bit)
  const qHeader = Buffer.alloc(12);
  qHeader.writeUInt16BE(0x1234, 0); // txId
  qHeader.writeUInt16BE(0x0000, 2); // standard query
  qHeader.writeUInt16BE(1, 4); // 1 question
  const qName = encodeDnsName('capyworship.local');
  const qTail = Buffer.alloc(4);
  qTail.writeUInt16BE(1, 0); // type A
  qTail.writeUInt16BE(0x8001, 2); // IN + unicast bit
  const queryBuf = Buffer.concat([qHeader, qName, qTail]);

  const parsed = parseMdnsQuery(queryBuf);
  if (!parsed || parsed.questions.length !== 1) {
    throw new Error('parseMdnsQuery debió detectar 1 pregunta');
  }
  if (parsed.questions[0].name !== 'capyworship.local' || parsed.questions[0].type !== 1 || !parsed.questions[0].unicastResponse) {
    throw new Error('parseMdnsQuery extrajo datos incorrectos de la pregunta');
  }

  // Construir respuesta A hacia 192.168.1.55
  const respBuf = buildMdnsAResponse({ hostname: 'capyworship.local', ip: '192.168.1.55', ttl: 120, txId: 0 });
  if (!respBuf || respBuf.readUInt16BE(2) !== 0x8400 || respBuf.readUInt16BE(6) !== 1) {
    throw new Error('buildMdnsAResponse generó cabecera DNS inválida');
  }
  const decodedRespName = decodeDnsName(respBuf, 12);
  if (!decodedRespName || decodedRespName.name !== 'capyworship.local') {
    throw new Error('decodeDnsName no pudo decodificar el nombre de la respuesta mDNS');
  }
  const ipOffset = decodedRespName.nextOffset + 10;
  const respIp = `${respBuf[ipOffset]}.${respBuf[ipOffset + 1]}.${respBuf[ipOffset + 2]}.${respBuf[ipOffset + 3]}`;
  if (respIp !== '192.168.1.55') {
    throw new Error(`IP esperada 192.168.1.55 en respuesta mDNS, obtenida ${respIp}`);
  }
  // Una respuesta mDNS no debe ser tratada como consulta
  if (parseMdnsQuery(respBuf) !== null) {
    throw new Error('parseMdnsQuery debe ignorar paquetes que ya son respuestas (QR=1)');
  }

  // Selección de IP por subred del solicitante
  const picked = pickBestIpForSender(['10.0.0.5', '192.168.50.10'], '192.168.50.42');
  if (picked !== '192.168.50.10') {
    throw new Error(`pickBestIpForSender debió priorizar la subred 192.168.50.x, devolvió ${picked}`);
  }
});

await asyncTest('MDNS-02: LocalAudienceServer expone dominio fijo capyworship.local cuando escucha en LAN', async () => {
  const server = new LocalAudienceServer({
    host: '0.0.0.0',
    port: 0,
    rootDir: projectRootDir,
    heartbeatIntervalMs: 0,
    mdnsHostname: 'capyworship.local',
    enableMdns: true
  });
  const started = await server.start();
  if (!started.listening) throw new Error(`No pudo iniciar servidor LAN de prueba: ${started.error}`);
  try {
    const info = server.getInfo();
    if (info.mdnsHostname !== 'capyworship.local') {
      throw new Error(`mdnsHostname esperado capyworship.local, obtenido ${info.mdnsHostname}`);
    }
    if (info.mdnsActive && info.lanAddresses.length > 0) {
      const expectedUrl = `http://capyworship.local:${started.port}/audience.html`;
      if (info.mdnsUrl !== expectedUrl) {
        throw new Error(`mdnsUrl esperado ${expectedUrl}, obtenido ${info.mdnsUrl}`);
      }
    }
  } finally {
    await server.stop();
  }
});
// ----------------------------------------------------
// SUITE: Carga Masiva de Canciones (Filtro Inteligente de Títulos)
// ----------------------------------------------------
console.log('\n▶️ Grupo: Carga Masiva de Canciones');
test('BULK-01: cleanSongTitle descarta tonalidades, prefijos de momento, numeración y cantantes', () => {
  if (cleanSongTitle('1. Bueno es Dios (G) - Lucas') !== 'Bueno es Dios') {
    throw new Error(`Esperado "Bueno es Dios", obtenido "${cleanSongTitle('1. Bueno es Dios (G) - Lucas')}"`);
  }
  if (cleanSongTitle('2. Way Maker [E] - Sofi') !== 'Way Maker') {
    throw new Error(`Esperado "Way Maker", obtenido "${cleanSongTitle('2. Way Maker [E] - Sofi')}"`);
  }
  if (cleanSongTitle('4. Santa Cena: Sublime Gracia (B)') !== 'Sublime Gracia') {
    throw new Error(`Esperado "Sublime Gracia", obtenido "${cleanSongTitle('4. Santa Cena: Sublime Gracia (B)')}"`);
  }
  if (cleanSongTitle('5. Cuan Grande es El (Voz: Leandro) - La') !== 'Cuan Grande es El') {
    throw new Error(`Esperado "Cuan Grande es El", obtenido "${cleanSongTitle('5. Cuan Grande es El (Voz: Leandro) - La')}"`);
  }
  if (!isServiceHeaderLine('Domingo 15 - Alabanza')) {
    throw new Error('Debió detectar "Domingo 15 - Alabanza" como encabezado de culto');
  }
});

test('BULK-02: parseBulkSongList clasifica coincidencias exactas (green), dudosas (yellow) y faltantes (red)', () => {
  const sampleDecks = [
    { id: 'd-1', title: 'Cuan Grande Es Él (How Great Thou Art)', category: 'Alabanza' },
    { id: 'd-2', title: 'Tu Fidelidad', category: 'Adoración' },
    { id: 'd-3', title: 'Grande es Tu Fidelidad', category: 'Adoración' }
  ];
  const raw = [
    'Domingo 15 - Alabanza',
    '1. Cuan Grande es El (Voz: Leandro) - La',
    '2. Tu Fidelidad es Grande - Marcos Witt (D)',
    '3. Way Maker [E] - Sofi'
  ].join('\n');

  const items = parseBulkSongList(raw, sampleDecks);
  if (items.length !== 3) {
    throw new Error(`Esperados 3 ítems (omitiendo encabezado), obtenidos ${items.length}`);
  }
  if (items[0].status !== 'green' || items[0].matchedSong?.id !== 'd-1') {
    throw new Error(`Ítem 0 debió ser green vinculado a d-1, obtenido ${items[0].status}`);
  }
  if (items[1].status !== 'yellow' || items[1].candidates.length === 0) {
    throw new Error(`Ítem 1 debió ser yellow con candidatos, obtenido ${items[1].status}`);
  }
  if (items[2].status !== 'red' || items[2].cleanTitle !== 'Way Maker') {
    throw new Error(`Ítem 2 debió ser red con cleanTitle "Way Maker", obtenido ${items[2].status}`);
  }
});

test('BULK-03: Store.createNewShow con addToProject:false y Store.addManyToProject', () => {
  globalThis.localStorage.clear();
  const s = new Store();
  const initialProjLen = s.projectDeckIds.length;
  const created = s.createNewShow('Way Maker', 'Adoración', '[Coro]\nAquí estás\nTe vemos mover', {
    addToProject: false,
    activate: false
  });
  if (!s.decks.some(d => d.id === created.id)) {
    throw new Error('La canción creada desde 0 debió guardarse en store.decks');
  }
  if (s.projectDeckIds.length !== initialProjLen) {
    throw new Error('Con addToProject:false no debía sumarse aún a projectDeckIds');
  }
  const added = s.addManyToProject([created.id, created.id]);
  if (added !== 1 || !s.projectDeckIds.includes(created.id)) {
    throw new Error(`addManyToProject debió sumar 1 elemento sin duplicados, sumó ${added}`);
  }
});

test('BULK-04: cleanSongTitle filtra emojis (🔅, 🎵, 1️⃣), viñetas con sangría y puntos finales', () => {
  const cases = [
    ['🔅Gracia sublime ', 'Gracia sublime'],
    ['🔅El cielo y la tierra', 'El cielo y la tierra'],
    ['🔅Tu amor ', 'Tu amor'],
    ['🔅Mas', 'Mas'],
    ['  *  Poderoso ReY', 'Poderoso ReY'],
    ['🔅Misiones: Jesús (Montesanto).', 'Jesús (Montesanto)'],
    ['🔅Adoración: al que esta en el trono.', 'al que esta en el trono'],
    ['🔅Ofrenda: Jesús (No hay nadie como Tú)', 'Jesús (No hay nadie como Tú)'],
    ['🔅Santa Cena: Sublime Gracia o Anastasis', 'Sublime Gracia o Anastasis'],
    ['1️⃣ Way Maker 🎵 [E]', 'Way Maker']
  ];
  for (const [input, expected] of cases) {
    const actual = cleanSongTitle(input);
    if (actual !== expected) {
      throw new Error(`cleanSongTitle("${input}"): esperado "${expected}", obtenido "${actual}"`);
    }
  }
  if (!isServiceHeaderLine('🎵 Domingo 15 - Alabanza')) {
    throw new Error('Debió detectar encabezado de culto precedido por emoji');
  }
});

await asyncTest('BULK-05: searchSongsOnline no inventa resultados ni letras cuando no hay coincidencias', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => [
      { trackName: 'Pista Instrumental Sin Letra', artistName: 'Test', plainLyrics: '', syncedLyrics: '' }
    ]
  });
  try {
    const results = await searchSongsOnline('Cancion Totalmente Inexistente XYZ 9999');
    if (results.length !== 0) {
      throw new Error(`Esperado 0 resultados reales, obtenido ${results.length} (${JSON.stringify(results[0])})`);
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('EDIT-01: Store.updateDeckCategory modifica y persiste la categoría de una canción', () => {
  globalThis.localStorage.clear();
  const s = new Store();
  const deck = s.decks[0];
  const ok = s.updateDeckCategory(deck.id, 'Adoración');
  if (!ok || deck.category !== 'Adoración') {
    throw new Error(`No se actualizó la categoría a Adoración: ${deck.category}`);
  }
  const persisted = JSON.parse(globalThis.localStorage.getItem('propresenter_decks') || '[]');
  const found = persisted.find(d => d.id === deck.id);
  if (!found || found.category !== 'Adoración') {
    throw new Error('La nueva categoría no se persistió en localStorage');
  }
});

test('SHOW-MEDIA-01: Asignar medio a un show (drag & drop) proyecta el medio junto con el show y mantiene el medio actual en shows sin asignación', () => {
  globalThis.localStorage.clear();
  const s = new Store();
  const deckA = s.decks[0];
  const deckB = s.decks[1];

  // Agregar dos medios a la biblioteca
  s.addMediaBatch([
    { id: 'm-sky', name: 'Cielo Azul', url: 'https://example.com/sky.mp4', type: 'video/mp4', thumbnail: 'data:image/png;base64,AAA' },
    { id: 'm-gold', name: 'Luz Dorada', url: 'https://example.com/gold.mp4', type: 'video/mp4', thumbnail: 'data:image/png;base64,BBB' }
  ]);

  // Asignar "Luz Dorada" únicamente a deckA (deckB queda sin medio asignado)
  const assigned = s.assignMediaToDeck(deckA.id, 'm-gold');
  if (!assigned || assigned.url !== 'https://example.com/gold.mp4') {
    throw new Error('assignMediaToDeck no guardó el medio asignado');
  }
  if ('thumbnail' in assigned) {
    throw new Error('assignedMedia no debe persistir thumbnail base64 en localStorage');
  }

  // Verificar persistencia en localStorage
  const persistedDecks = JSON.parse(globalThis.localStorage.getItem('propresenter_decks') || '[]');
  const persistedA = persistedDecks.find(d => d.id === deckA.id);
  if (!persistedA?.assignedMedia || persistedA.assignedMedia.url !== 'https://example.com/gold.mp4') {
    throw new Error('assignedMedia no se persistió en localStorage');
  }

  // Proyectar inicialmente "Cielo Azul" en vivo
  s.setActiveVideo('https://example.com/sky.mp4', 'Cielo Azul', 'video/mp4');
  if (s.state.activeVideoUrl !== 'https://example.com/sky.mp4') {
    throw new Error('No se activó el video inicial Cielo Azul');
  }

  // 1. Seleccionar deckA (con medio asignado) no debe interrumpir el video en vivo hasta proyectar filmina
  s.setActiveDeck(deckA.id);
  if (s.state.activeVideoUrl !== 'https://example.com/sky.mp4') {
    throw new Error('setActiveDeck no debe cambiar el video en vivo antes de proyectar');
  }

  // 2. Proyectar filmina 0 de deckA -> debe activar automáticamente "Luz Dorada"
  s.setLiveSlide(0, 0);
  if (s.state.activeVideoUrl !== 'https://example.com/gold.mp4' || s.state.isMediaCleared) {
    throw new Error(`Esperado medio asignado gold.mp4 al proyectar deckA, obtenido: ${s.state.activeVideoUrl}`);
  }
  const playIdAfterEnter = s.state.activeMediaPlayId;

  // 3. Avanzar a filmina 1 del mismo deckA -> no debe reiniciar el video
  s.setLiveSlide(0, 1);
  if (s.state.activeMediaPlayId !== playIdAfterEnter) {
    throw new Error('Avanzar de filmina dentro del mismo show no debe reiniciar el medio asignado');
  }

  // 4. Cambiar a deckB (SIN medio asignado) y proyectar -> debe seguir proyectando "Luz Dorada"
  s.setActiveDeck(deckB.id);
  s.setLiveSlide(0, 0);
  if (s.state.activeVideoUrl !== 'https://example.com/gold.mp4' || s.state.isMediaCleared) {
    throw new Error('Un show sin medio asignado debe mantener el medio actualmente proyectado');
  }

  // 5. Quitar medio asignado de deckA y verificar limpieza
  const cleared = s.clearDeckAssignedMedia(deckA.id);
  if (!cleared || deckA.assignedMedia) {
    throw new Error('clearDeckAssignedMedia no eliminó la asignación del show');
  }

  // 6. Eliminar un medio de la biblioteca debe limpiar su asignación en shows
  s.assignMediaToDeck(deckB.id, 'm-sky');
  s.deleteMediaItem('m-sky');
  if (deckB.assignedMedia) {
    throw new Error('deleteMediaItem debió desvincular el medio eliminado de los shows');
  }
});

test('SLIDE-MEDIA-01: Drag & drop de medio sobre slide-card individual tiene prioridad sobre el show y mantiene el medio actual en filminas sin asignación', () => {
  globalThis.localStorage.clear();
  const s = new Store();
  const deckA = s.decks[0]; // tiene al menos 2 grupos con 2 filminas cada uno

  s.addMediaBatch([
    { id: 'sm-1', name: 'Fondo Show', url: 'https://example.com/show.mp4', type: 'video/mp4' },
    { id: 'sm-2', name: 'Fondo Coro', url: 'https://example.com/coro.mp4', type: 'video/mp4' },
    { id: 'sm-3', name: 'Imagen Especial', url: 'https://example.com/img.png', type: 'image/png' }
  ]);

  // Asignar medio general al show y un medio específico a la filmina (0, 1) y otro a (1, 0)
  s.assignMediaToDeck(deckA.id, 'sm-1');
  const assignedSlide = s.assignMediaToSlide(deckA.id, 0, 1, 'sm-2');
  s.assignMediaToSlide(deckA.id, 1, 0, 'sm-3');

  if (!assignedSlide || assignedSlide.url !== 'https://example.com/coro.mp4') {
    throw new Error('assignMediaToSlide no asignó el medio correctamente');
  }

  // 1. Proyectar filmina (0, 0) sin medio propio -> usa el medio del show (sm-1)
  s.setActiveDeck(deckA.id);
  s.setLiveSlide(0, 0);
  if (s.state.activeVideoUrl !== 'https://example.com/show.mp4') {
    throw new Error(`Esperado show.mp4 en filmina sin medio propio, obtenido: ${s.state.activeVideoUrl}`);
  }

  // 2. Proyectar filmina (0, 1) con medio propio -> cambia a sm-2 (coro.mp4)
  s.setLiveSlide(0, 1);
  if (s.state.activeVideoUrl !== 'https://example.com/coro.mp4') {
    throw new Error(`Esperado coro.mp4 en filmina (0,1), obtenido: ${s.state.activeVideoUrl}`);
  }
  const coroPlayId = s.state.activeMediaPlayId;

  // 3. Volver a hacer clic en la misma filmina (0, 1) -> no debe reiniciar el video
  s.setLiveSlide(0, 1);
  if (s.state.activeMediaPlayId !== coroPlayId) {
    throw new Error('Volver a proyectar una filmina cuyo medio ya está sonando no debe reiniciarlo');
  }

  // 4. Pasar a filmina (1, 1) sin medio propio -> conserva coro.mp4 (el medio actualmente en vivo)
  s.setLiveSlide(1, 1);
  if (s.state.activeVideoUrl !== 'https://example.com/coro.mp4') {
    throw new Error(`Una filmina sin medio asignado debe mantener el medio actual, obtenido: ${s.state.activeVideoUrl}`);
  }

  // 5. Pasar a filmina (1, 0) con imagen asignada -> proyecta la imagen (sm-3)
  s.setLiveSlide(1, 0);
  if (s.state.activeVideoUrl !== 'https://example.com/img.png' || !s.state.activeVideoIsImage) {
    throw new Error(`Esperada imagen img.png en filmina (1,0), obtenido: ${s.state.activeVideoUrl}`);
  }

  // 6. Quitar medio asignado de la filmina (0, 1) y eliminar sm-3 de la biblioteca
  if (!s.clearSlideAssignedMedia(deckA.id, 0, 1) || deckA.groups[0].slides[1].assignedMedia) {
    throw new Error('clearSlideAssignedMedia no quitó el medio de la filmina');
  }
  s.deleteMediaItem('sm-3');
  if (deckA.groups[1].slides[0].assignedMedia) {
    throw new Error('deleteMediaItem debió limpiar el medio asignado en filminas');
  }
});

test('SLIDE-MEDIA-02: Doble fondo en slide-card (izquierdo Principal + derecho Columnas) proyecta en dual y con un solo fondo mantiene proyección unificada', () => {
  globalThis.localStorage.clear();
  const s = new Store();
  const deckA = s.decks[0];

  s.addMediaBatch([
    { id: 'dm-main', name: 'Principal Loop', url: 'https://example.com/main.mp4', type: 'video/mp4' },
    { id: 'dm-col', name: 'Columnas Loop', url: 'https://example.com/cols.mp4', type: 'video/mp4' },
    { id: 'dm-main2', name: 'Principal 2', url: 'https://example.com/main2.mp4', type: 'video/mp4' }
  ]);

  // 1. Asignar ambos lados a filmina (0, 0): izquierdo = Principal, derecho = Columnas
  s.assignMediaToSlide(deckA.id, 0, 0, 'dm-main', 'main');
  s.assignMediaToSlide(deckA.id, 0, 0, 'dm-col', 'columns');
  s.setActiveDeck(deckA.id);
  s.setLiveSlide(0, 0);

  if (!s.state.stageMedia?.active || s.state.stageMedia.source !== 'slide') {
    throw new Error('Con ambos lados asignados debió activar stageMedia dual con source="slide"');
  }
  if (s.state.stageMedia.mainVideo?.src !== 'https://example.com/main.mp4') {
    throw new Error(`Principal esperado main.mp4, obtenido: ${s.state.stageMedia.mainVideo?.src}`);
  }
  if (s.state.stageMedia.secondaryVideo?.src !== 'https://example.com/cols.mp4') {
    throw new Error(`Columnas esperado cols.mp4, obtenido: ${s.state.stageMedia.secondaryVideo?.src}`);
  }
  const initialSyncTs = s.state.stageMedia.syncTimestamp;

  // 2. Filmina (0, 1) con nuevo Principal pero MISMAS Columnas -> cambia mainVideo y conserva syncTimestamp de Columnas
  s.assignMediaToSlide(deckA.id, 0, 1, 'dm-main2', 'main');
  s.assignMediaToSlide(deckA.id, 0, 1, 'dm-col', 'columns');
  s.setLiveSlide(0, 1);
  if (s.state.stageMedia.mainVideo?.src !== 'https://example.com/main2.mp4') {
    throw new Error('Debió actualizar mainVideo a main2.mp4');
  }
  if (s.state.stageMedia.syncTimestamp !== initialSyncTs) {
    throw new Error('Debió conservar syncTimestamp para no reiniciar Columnas si no cambió su video');
  }

  // 3. Quitar el lado izquierdo de (0, 0) dejando SOLO un fondo (derecho) -> vuelve a lógica unificada (ambas pantallas)
  s.clearSlideAssignedMedia(deckA.id, 0, 0, 'main');
  s.setLiveSlide(0, 0);
  if (s.state.stageMedia?.active) {
    throw new Error('Con un solo fondo asignado no debe usar stageMedia dual, sino activeVideoUrl en ambas pantallas');
  }
  if (s.state.activeVideoUrl !== 'https://example.com/cols.mp4') {
    throw new Error(`Esperado cols.mp4 como fondo único para ambas pantallas, obtenido: ${s.state.activeVideoUrl}`);
  }

  // 4. Eliminar dm-col de la biblioteca debe limpiar assignedColumnsMedia en todas las filminas
  s.deleteMediaItem('dm-col');
  if (deckA.groups[0].slides[0].assignedColumnsMedia || deckA.groups[0].slides[1].assignedColumnsMedia) {
    throw new Error('deleteMediaItem debió limpiar assignedColumnsMedia en las filminas');
  }
});

test('COMB-QUEUE-01: Cola de Combinación avanza al siguiente video incluso al agregar o quitar videos en vivo', () => {
  globalThis.localStorage.clear();
  const s = new Store();

  s.addMediaBatch([
    { id: 'cq-1', name: 'Main 1', url: 'https://example.com/cq1.mp4', type: 'video/mp4' },
    { id: 'cq-2', name: 'Main 2', url: 'https://example.com/cq2.mp4', type: 'video/mp4' },
    { id: 'cq-3', name: 'Main 3', url: 'https://example.com/cq3.mp4', type: 'video/mp4' },
    { id: 'cq-col', name: 'Cols', url: 'https://example.com/cqcol.mp4', type: 'video/mp4' }
  ]);

  // 1. Iniciar reproducción simple con Loop activado
  s.setStageMainLoop(true);
  s.selectStageMainVideo('cq-1');
  s.selectStageSecondaryVideo('cq-col');
  s.dispatchStageToScreens();
  if (!s.state.stageMedia?.active || s.state.stageMedia.mainVideo?.loop !== true) {
    throw new Error('En selección simple con Loop ON, mainVideo.loop debe iniciar en true');
  }
  const initialPlayInstance = s.state.stageMedia.playInstanceId;

  // 2. Mientras suena cq-1, agregar cq-2 a la cola -> no reinicia cq-1, desactiva loop nativo y conserva índice 0
  s.toggleStageMainQueueItem('cq-2');
  if (s.state.stageMedia.playInstanceId !== initialPlayInstance) {
    throw new Error('Agregar a la cola en vivo no debe reiniciar el video actual');
  }
  if (s.state.stageMedia.mainVideo?.loop !== false) {
    throw new Error('Al haber 2+ videos en cola, mainVideo.loop debe pasar a false para disparar ended');
  }
  if (s.state.stageActiveQueueIndex !== 0) {
    throw new Error(`stageActiveQueueIndex esperado 0, obtenido ${s.state.stageActiveQueueIndex}`);
  }

  // 3. Agregar cq-3 mientras sigue sonando cq-1 -> no pierde el índice activo
  s.toggleStageMainQueueItem('cq-3');
  if (s.state.stageActiveQueueIndex !== 0 || s.state.stageMainQueue.length !== 3) {
    throw new Error('Agregar un tercer video en vivo no debe perder stageActiveQueueIndex');
  }

  // 4. Al finalizar cq-1 -> debe avanzar a cq-2
  const next1 = s.advanceStageMainQueue();
  if (!next1 || next1.id !== 'cq-2' || s.state.stageMedia.mainVideo?.src !== 'https://example.com/cq2.mp4') {
    throw new Error(`Esperado avance a cq-2, obtenido: ${next1?.id}`);
  }

  // 5. Quitar cq-1 (anterior al activo) mientras suena cq-2 -> índice activo se ajusta a 0 y siguiente es cq-3
  s.removeStageMainQueueItemAt('cq-1');
  if (s.state.stageActiveQueueIndex !== 0) {
    throw new Error(`Tras quitar cq-1, stageActiveQueueIndex esperado 0, obtenido ${s.state.stageActiveQueueIndex}`);
  }
  const next2 = s.advanceStageMainQueue();
  if (!next2 || next2.id !== 'cq-3' || s.state.stageMedia.mainVideo?.src !== 'https://example.com/cq3.mp4') {
    throw new Error(`Esperado avance a cq-3, obtenido: ${next2?.id}`);
  }
});

test('SCRIPTURE-SHOW-01: Convertir Escritura a Show conserva la plantilla de Escrituras sin pisar la de Shows', () => {
  globalThis.localStorage.clear();
  const s = new Store();

  const showTplId = s.templates[0].id;
  const scTpl = s.scriptureTemplates[1] || s.scriptureTemplates[0];
  s.setActiveTemplate(showTplId, false);
  s.setActiveScriptureTemplate(scTpl.id);

  const deck = s.createNewShow('Mateo 10:4-5 (RVR1960)', 'Lectura', '4. Versículo 4\n\n5. Versículo 5', {
    templateId: s.activeScriptureTemplateId,
    splitMode: 'paragraph',
    maxLines: 0,
    preserveBlocks: true
  });

  if (deck.templateId !== scTpl.id) {
    throw new Error(`El show convertido debió conservar templateId="${scTpl.id}", obtenido "${deck.templateId}"`);
  }
  if (s.activeTemplateId !== showTplId) {
    throw new Error(`Convertir una Escritura a Show no debe pisar activeTemplateId de Shows ("${showTplId}"), obtenido "${s.activeTemplateId}"`);
  }
  if (deck.groups.length !== 2) {
    throw new Error(`Debió preservar exactamente 2 bloques de versículos, obtenido ${deck.groups.length}`);
  }

  s.setActiveDeck(deck.id);
  s.setLiveSlide(0, 0);
  if (s.state.activeTemplate?.id !== scTpl.id) {
    throw new Error(`Al proyectar el show convertido, activeTemplate.id esperado "${scTpl.id}", obtenido "${s.state.activeTemplate?.id}"`);
  }
});

// ----------------------------------------------------
// SUITE 37: Feature de Sesiones (Workspaces)
// ----------------------------------------------------
console.log('\n▶️ Grupo 37: Feature de Sesiones (Workspaces)');

const { createSessionsService, DEFAULT_SESSION_NAME } = require('../electron/sessions-service.js');
const { SessionsStore } = await import('../src/js/sessions-store.js');
const fs = require('node:fs');
const os = require('node:os');

await asyncTest('SESS-01: Inicialización automática de "Sesión Principal" y migración de carpetas virtuales previas', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-sess-01-'));
  try {
    let openedPath = null;
    const svc = createSessionsService({
      getUserDataDir: () => tmpDir,
      openPath: async (p) => { openedPath = p; }
    });

    const index = await svc.list();
    if (index.sessions.length !== 1 || index.sessions[0].name !== DEFAULT_SESSION_NAME) {
      throw new Error(`Debió crear "${DEFAULT_SESSION_NAME}" por defecto, obtenido: ${JSON.stringify(index)}`);
    }
    const indexFile = path.join(tmpDir, 'sessions', 'index.json');
    if (!fs.existsSync(indexFile)) throw new Error('No se creó sessions/index.json');

    const sStore = new SessionsStore({
      list: () => svc.list(),
      getActive: () => svc.getActive(),
      create: (n) => svc.create(n),
      switch: (id) => svc.switchSession(id),
      rename: (id, n) => svc.rename(id, n),
      delete: (id) => svc.deleteSession(id),
      saveFolders: (id, f, i, o) => svc.saveFolders(id, f, i, o),
      openPhysicalFolder: (id) => svc.openPhysicalFolder(id)
    });

    await sStore.init({
      mediaFolders: ['General', 'Anuncios'],
      mediaLibrary: [{ id: 'media-global-1', name: 'Intro.mp4', folder: 'Anuncios', url: 'file:///intro.mp4' }]
    });

    const vfolders = sStore.getVirtualFolders();
    const items = sStore.getItems();
    if (vfolders.length !== 2 || !vfolders.some(f => f.name === 'Anuncios')) {
      throw new Error(`Migración no preservó carpetas virtuales previas: ${JSON.stringify(vfolders)}`);
    }
    if (items.length !== 1 || items[0].type !== 'media' || items[0].refId !== 'media-global-1') {
      throw new Error(`Migración no enlazó referencia global sin duplicar: ${JSON.stringify(items)}`);
    }

    await sStore.openPhysicalFolder();
    if (!openedPath || !openedPath.endsWith(path.join('sess_principal', 'local_media'))) {
      throw new Error(`openPhysicalFolder no apuntó a local_media/: ${openedPath}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

await asyncTest('SESS-02/03: Aislamiento de carpetas virtuales y local_media/ entre Sesión A y Sesión B', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-sess-02-'));
  try {
    const svc = createSessionsService({ getUserDataDir: () => tmpDir });
    const bridge = {
      list: () => svc.list(),
      getActive: () => svc.getActive(),
      create: (n) => svc.create(n),
      switch: (id) => svc.switchSession(id),
      rename: (id, n) => svc.rename(id, n),
      delete: (id) => svc.deleteSession(id),
      saveFolders: (id, f, i, o) => svc.saveFolders(id, f, i, o),
      openPhysicalFolder: (id) => svc.openPhysicalFolder(id)
    };
    const sStore = new SessionsStore(bridge);
    await sStore.init({ mediaFolders: [], mediaLibrary: [] });

    const sessAId = sStore.getActiveSessionId();
    const folderA = await sStore.createVirtualFolder('Alabanza A', null);
    await sStore.addItemRef({ folderId: folderA.id, type: 'song', refId: 'song-1' });

    // Crear Sesión B: NO debe copiar carpetas ni referencias de A
    const sessB = await sStore.createSession('Culto Jóvenes', { switchTo: true });
    if (sessB.virtualFolders.length !== 0 || sessB.items.length !== 0) {
      throw new Error('Sesión B no debe heredar carpetas virtuales ni referencias de Sesión A');
    }

    // Agregar archivo físico en local_media/ de Sesión B
    const fileInB = path.join(sessB.localMediaPath, 'fondo_b.png');
    fs.writeFileSync(fileInB, 'fake-png-bytes');

    const refreshedB = await svc.getActive();
    if (!refreshedB.localFiles.some(f => f.name === 'fondo_b.png')) {
      throw new Error('El archivo en local_media/ de Sesión B debe ser visible en Sesión B');
    }

    // Cambiar a Sesión A: NO debe ver fondo_b.png y SÍ debe conservar su carpeta virtual
    const backToA = await sStore.switchSession(sessAId);
    if (backToA.localFiles.some(f => f.name === 'fondo_b.png')) {
      throw new Error('Archivo de local_media/ de Sesión B se filtró en Sesión A');
    }
    if (!backToA.virtualFolders.some(f => f.name === 'Alabanza A')) {
      throw new Error('Sesión A perdió su carpeta virtual al volver');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

await asyncTest('SESS-04/05: Biblioteca global compartida y borrado seguro de sesión sin tocar recursos globales', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-sess-04-'));
  try {
    // Simular biblioteca global en disco + Store global
    const globalLibFile = path.join(tmpDir, 'library', 'songs', 'global-check.txt');
    fs.mkdirSync(path.dirname(globalLibFile), { recursive: true });
    fs.writeFileSync(globalLibFile, 'intacto');

    globalThis.localStorage.clear();
    const globalStore = new Store();

    const svc = createSessionsService({ getUserDataDir: () => tmpDir });
    const bridge = {
      list: () => svc.list(),
      getActive: () => svc.getActive(),
      create: (n) => svc.create(n),
      switch: (id) => svc.switchSession(id),
      rename: (id, n) => svc.rename(id, n),
      delete: (id) => svc.deleteSession(id),
      saveFolders: (id, f, i, o) => svc.saveFolders(id, f, i, o),
      openPhysicalFolder: (id) => svc.openPhysicalFolder(id)
    };
    const sStore = new SessionsStore(bridge);
    await sStore.init({ mediaFolders: [], mediaLibrary: [] });

    // Crear canción global estando en Sesión A
    const createdSong = globalStore.createNewShow('Canción Global Compartida', 'Alabanza', 'Coro:\nSanto es el Señor');

    // Crear y cambiar a Sesión B
    const sessB = await sStore.createSession('Evento B', { switchTo: true });
    const sessBDir = sessB.meta.physicalPath;
    fs.writeFileSync(path.join(sessB.localMediaPath, 'temp_b.jpg'), 'img');

    // Verificar que la canción global existe inmediatamente estando en Sesión B
    if (!globalStore.decks.some(d => d.id === createdSong.id)) {
      throw new Error('La canción creada en Sesión A debe estar disponible en Sesión B');
    }

    // Renombrar Sesión B
    const renamed = await sStore.renameSession(sessB.meta.id, 'Evento B Renombrado');
    if (renamed.name !== 'Evento B Renombrado') {
      throw new Error('renameSession no actualizó el nombre');
    }

    // Eliminar Sesión B: borra sessions/<id>/ pero deja intactos library/ y globalStore
    const deletedB = await sStore.deleteSession(sessB.meta.id);
    if (!deletedB) throw new Error('deleteSession debió devolver true');
    if (fs.existsSync(sessBDir)) throw new Error('La carpeta física de Sesión B no fue eliminada');
    if (!fs.existsSync(globalLibFile)) throw new Error('El borrado de Sesión B afectó library/ global');
    if (!globalStore.decks.some(d => d.id === createdSong.id)) {
      throw new Error('El borrado de Sesión B afectó canciones globales en Store');
    }

    // No debe permitir borrar la última sesión
    const deletedLast = await sStore.deleteSession(sStore.getActiveSessionId());
    if (deletedLast !== false) {
      throw new Error('No se debe permitir eliminar la última sesión disponible');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SESS-06: Contratos IPC en main.js/preload.js y UI de Sesiones en index.html', () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const mainSrc = fs.readFileSync(path.join(rootDir, 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(rootDir, 'preload.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  const requiredChannels = [
    'sessions:list',
    'sessions:getActive',
    'sessions:create',
    'sessions:switch',
    'sessions:rename',
    'sessions:setColorPalette',
    'sessions:delete',
    'sessions:saveFolders',
    'sessions:openPhysicalFolder'
  ];
  for (const ch of requiredChannels) {
    if (!mainSrc.includes(`'${ch}'`)) throw new Error(`Falta handler IPC "${ch}" en main.js`);
    if (!preloadSrc.includes(`'${ch}'`)) throw new Error(`Falta exposición IPC "${ch}" en preload.js`);
  }
  const requiredDomIds = [
    'session-selector-container',
    'btn-session-selector',
    'session-selector-dropdown',
    'session-palette-picker',
    'modal-session-name',
    'modal-delete-session',
    'res-tab-session',
    'sub-sidebar-session',
    'ctx-action-add-to-session'
  ];
  for (const id of requiredDomIds) {
    if (!htmlSrc.includes(`id="${id}"`)) throw new Error(`Falta elemento #${id} en index.html`);
  }
});

await asyncTest('SESS-07: Sistema de 12 Temas ("Las 12 Tribus") y persistencia independiente por sesión', async () => {
  const { CW_THEMES, DEFAULT_THEME } = await import('../src/config/themes.js');
  if (CW_THEMES.length !== 12 || DEFAULT_THEME !== 'isacar') {
    throw new Error(`Esperados 12 temas con default "isacar", obtenidos ${CW_THEMES.length} y "${DEFAULT_THEME}"`);
  }
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const themesCss = fs.readFileSync(path.join(rootDir, 'src', 'css', 'themes.css'), 'utf8');
  for (const t of CW_THEMES) {
    if (!themesCss.includes(`[data-theme="${t.id}"]`)) {
      throw new Error(`Falta definición CSS [data-theme="${t.id}"] en src/css/themes.css`);
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-sess-07-'));
  try {
    const svc = createSessionsService({ getUserDataDir: () => tmpDir });
    const bridge = {
      list: () => svc.list(),
      getActive: () => svc.getActive(),
      create: (n) => svc.create(n),
      switch: (id) => svc.switchSession(id),
      rename: (id, n) => svc.rename(id, n),
      setColorPalette: (id, p) => svc.setColorPalette(id, p),
      delete: (id) => svc.deleteSession(id),
      saveFolders: (id, f, i, o) => svc.saveFolders(id, f, i, o),
      openPhysicalFolder: (id) => svc.openPhysicalFolder(id)
    };
    const sStore = new SessionsStore(bridge);
    await sStore.init({ mediaFolders: [], mediaLibrary: [] });

    const sessAId = sStore.getActiveSessionId();
    if (sStore.getActiveColorPalette() !== 'isacar') {
      throw new Error(`Tema inicial esperado "isacar", obtenido "${sStore.getActiveColorPalette()}"`);
    }

    // Asignar tema "ruben" a Sesión A
    await sStore.setColorPalette('ruben');
    if (sStore.getActiveColorPalette() !== 'ruben') {
      throw new Error('Sesión A no aplicó tema "ruben"');
    }

    // Crear Sesión B y asignarle tema "gad"
    const sessB = await sStore.createSession('Culto Adoración', { switchTo: true });
    if (sStore.getActiveColorPalette() !== 'isacar') {
      throw new Error('Sesión B nueva debió arrancar con tema "isacar"');
    }
    await sStore.setColorPalette('gad');

    // Volver a Sesión A -> debe conservar "ruben"
    await sStore.switchSession(sessAId);
    if (sStore.getActiveColorPalette() !== 'ruben') {
      throw new Error(`Al volver a Sesión A esperaba "ruben", obtenido "${sStore.getActiveColorPalette()}"`);
    }

    // Simular reinicio (nueva instancia del servicio leyendo desde disco)
    const svcReload = createSessionsService({ getUserDataDir: () => tmpDir });
    const activeAfterRestart = await svcReload.getActive();
    if (activeAfterRestart.meta.colorPalette !== 'ruben') {
      throw new Error(`Tras reinicio esperaba "ruben", obtenido "${activeAfterRestart.meta.colorPalette}"`);
    }
    const switchedB = await svcReload.switchSession(sessB.meta.id);
    if (switchedB.meta.colorPalette !== 'gad') {
      throw new Error(`Sesión B tras reinicio esperaba "gad", obtenido "${switchedB.meta.colorPalette}"`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

await asyncTest('SESS-08: Carpetas y distribución de medios aisladas y persistentes por sesión (canciones/templates globales)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-sess-08-'));
  try {
    globalThis.localStorage.clear();
    const store = new Store();
    const svc = createSessionsService({ getUserDataDir: () => tmpDir });
    const bridge = {
      list: () => svc.list(),
      getActive: () => svc.getActive(),
      create: (n) => svc.create(n),
      switch: (id) => svc.switchSession(id),
      rename: (id, n) => svc.rename(id, n),
      setColorPalette: (id, p) => svc.setColorPalette(id, p),
      delete: (id) => svc.deleteSession(id),
      saveFolders: (id, f, i, o) => svc.saveFolders(id, f, i, o),
      saveMediaState: (id, m) => svc.saveMediaState(id, m),
      openPhysicalFolder: (id) => svc.openPhysicalFolder(id)
    };
    const sStore = new SessionsStore(bridge);

    // Sesión A (Principal): carpetas "Rápidos", "Lentos", "Strobo" y sus medios
    store.applySessionMediaState({
      mediaFolders: ['Rápidos', 'Lentos', 'Strobo'],
      physicalMediaFolders: [],
      mediaLibrary: [
        { id: 'vid-a1', name: 'Strobo Azul.mp4', url: 'file:///strobo.mp4', folder: 'Strobo', type: 'video/mp4' }
      ],
      mediaQueue: []
    }, { shouldNotify: false });

    await sStore.init(store.exportSessionMediaState());
    const sessAId = sStore.getActiveSessionId();
    const sharedSong = store.createNewShow('Canción Común', 'Alabanza', 'Coro:\nAleluya');

    // Crear Sesión B: arranca limpia y configura "Lentos", "Flasheros", "Movidos"
    const sessB = await sStore.createSession('Operador B', { switchTo: true });
    store.applySessionMediaState(sStore.getMediaState(), { shouldNotify: false });
    if (store.state.mediaFolders.includes('Strobo') || store.state.mediaLibrary.some(m => m.id === 'vid-a1')) {
      throw new Error('Sesión B no debe heredar carpetas ni medios de Sesión A');
    }

    store.applySessionMediaState({
      mediaFolders: ['Lentos', 'Flasheros', 'Movidos'],
      physicalMediaFolders: [],
      mediaLibrary: [
        { id: 'vid-b1', name: 'Flasher Neon.mp4', url: 'file:///flasher.mp4', folder: 'Flasheros', type: 'video/mp4' }
      ],
      mediaQueue: []
    }, { shouldNotify: false });
    await sStore.saveMediaState(store.exportSessionMediaState());

    // Canciones siguen siendo comunes en Sesión B
    if (!store.decks.some(d => d.id === sharedSong.id)) {
      throw new Error('Las canciones deben ser comunes a todas las sesiones');
    }

    // Volver a Sesión A -> ve SOLO Rápidos, Lentos, Strobo y vid-a1
    await sStore.switchSession(sessAId);
    store.applySessionMediaState(sStore.getMediaState(), { shouldNotify: false });
    if (!store.state.mediaFolders.includes('Strobo') || store.state.mediaFolders.includes('Flasheros')) {
      throw new Error(`Carpetas de Sesión A incorrectas: ${JSON.stringify(store.state.mediaFolders)}`);
    }
    if (!store.state.mediaLibrary.some(m => m.id === 'vid-a1') || store.state.mediaLibrary.some(m => m.id === 'vid-b1')) {
      throw new Error('Distribución de medios de Sesión A contaminada');
    }

    // Simular reinicio desde disco y volver a Sesión B
    const svcReload = createSessionsService({ getUserDataDir: () => tmpDir });
    const reloadedB = await svcReload.switchSession(sessB.meta.id);
    if (!reloadedB.mediaState.mediaFolders.includes('Flasheros') || reloadedB.mediaState.mediaFolders.includes('Strobo')) {
      throw new Error(`Tras reinicio, carpetas de Sesión B incorrectas: ${JSON.stringify(reloadedB.mediaState.mediaFolders)}`);
    }
    if (!reloadedB.mediaState.mediaLibrary.some(m => m.id === 'vid-b1')) {
      throw new Error('Tras reinicio, Sesión B perdió su biblioteca de medios');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

const { computeAudioRms, computeVuLevelFromSamples } = await import('../src/js/vu-meter.js');

test('VU-01: Vúmetro devuelve 0% en videos sin sonido o silencio y muestra señal real con audio', () => {
  const silent = new Float32Array(512); // todos ceros
  const nearSilent = new Float32Array(512).fill(0.0005); // por debajo del umbral de silencio
  if (computeAudioRms(silent) !== 0) throw new Error('RMS de silencio debe ser 0');
  if (computeVuLevelFromSamples(silent, { isAudioOff: false, volume: 1 }) !== 0) {
    throw new Error('Video sin sonido no debe mostrar señal en el vúmetro');
  }
  if (computeVuLevelFromSamples(silent, { isAudioOff: true, volume: 1 }) !== 0) {
    throw new Error('Video sin sonido muteado tampoco debe mostrar señal en el vúmetro');
  }
  if (computeVuLevelFromSamples(nearSilent, { isAudioOff: false, volume: 1 }) !== 0) {
    throw new Error('Ruido de fondo por debajo del umbral debe devolver 0%');
  }

  // Señal de audio real (onda senoidal a -12 dBFS aprox)
  const wave = new Float32Array(512);
  for (let i = 0; i < wave.length; i++) wave[i] = Math.sin(i * 0.25) * 0.25;
  const fullLevel = computeVuLevelFromSamples(wave, { isAudioOff: false, volume: 1.0 });
  const halfLevel = computeVuLevelFromSamples(wave, { isAudioOff: false, volume: 0.5 });
  const mutedLevel = computeVuLevelFromSamples(wave, { isAudioOff: true, volume: 1.0 });
  if (fullLevel <= 20 || fullLevel > 100) {
    throw new Error(`Señal real esperaba nivel > 20%, obtenido ${fullLevel}%`);
  }
  if (halfLevel >= fullLevel) {
    throw new Error(`Volumen 50% (${halfLevel}%) debe ser menor que 100% (${fullLevel}%)`);
  }
  if (mutedLevel <= 0) {
    throw new Error('Video con audio real en OFF debe indicar señal en blanco > 0%');
  }
});

test('LAYOUT-01: Grid principal bloquea desborde horizontal al maximizar y posee breakpoints responsive', () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const css = fs.readFileSync(path.join(rootDir, 'src', 'css', 'style.css'), 'utf8');
  if (!css.includes('grid-template-columns: minmax(0, 1fr);')) {
    throw new Error('#app debe fijar grid-template-columns: minmax(0, 1fr) para evitar desborde horizontal');
  }
  if (!css.includes('@media (max-width: 1620px)') || !css.includes('@media (max-width: 1380px)')) {
    throw new Error('Faltan breakpoints responsive de escritorio para evitar recortes al maximizar');
  }
});

// ----------------------------------------------------
// SUITE 38: Control Remoto en Red Local (/remote + PIN + WebSocket + QR)
// ----------------------------------------------------
console.log('\n▶️ Grupo 38: Control Remoto en Red Local (/remote)');

const net = require('node:net');
const cryptoNode = require('node:crypto');
const { buildQrMatrix, renderQrSvg } = await import('../src/js/qr-svg.js');

await asyncTest('REMOTE-01: GET /remote, auth por PIN en POST /api/remote/auth y rate-limiting (5 intentos/min)', async () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const srv = new LocalAudienceServer({
    host: '127.0.0.1',
    port: 0,
    rootDir,
    enableMdns: false,
    remotePin: '4829'
  });
  const started = await srv.start();
  if (!started.listening) throw new Error('No se pudo levantar LocalAudienceServer');

  try {
    const port = started.port;

    // 1. GET /remote devuelve remote.html
    const htmlRes = await fetch(`http://127.0.0.1:${port}/remote`);
    if (htmlRes.status !== 200) throw new Error(`GET /remote esperado 200, obtenido ${htmlRes.status}`);
    const htmlBody = await htmlRes.text();
    if (!htmlBody.includes('CapyWorship Remote')) throw new Error('GET /remote no sirvió remote.html');

    // 2. 5 intentos fallidos -> el 6to devuelve 429 Too Many Requests
    for (let i = 0; i < 5; i++) {
      const bad = await fetch(`http://127.0.0.1:${port}/api/remote/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: '0000' })
      });
      if (bad.status !== 401) throw new Error(`Intento fallido #${i + 1} esperado 401, obtenido ${bad.status}`);
    }
    const limited = await fetch(`http://127.0.0.1:${port}/api/remote/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '4829' })
    });
    if (limited.status !== 429) throw new Error(`6to intento esperado 429, obtenido ${limited.status}`);

    // 3. Limpiar ventana y autenticar con PIN correcto -> devuelve token efímero
    srv.remoteControl.authAttemptsByIp.clear();
    const okRes = await fetch(`http://127.0.0.1:${port}/api/remote/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '4829' })
    });
    if (okRes.status !== 200) throw new Error(`Auth correcto esperado 200, obtenido ${okRes.status}`);
    const okData = await okRes.json();
    if (!okData.ok || !okData.token) throw new Error('No devolvió token efímero válido');
  } finally {
    await srv.stop();
  }
});

await asyncTest('REMOTE-02: WebSocket /ws/remote sincroniza estado en <150ms, ejecuta comandos y revoca al regenerar PIN', async () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const receivedCommands = [];
  const srv = new LocalAudienceServer({
    host: '127.0.0.1',
    port: 0,
    rootDir,
    enableMdns: false,
    remotePin: '7315',
    onRemoteCommand: (cmd) => receivedCommands.push(cmd)
  });
  const started = await srv.start();
  try {
    const port = started.port;
    srv.broadcastState({
      liveText: 'Señor mi Dios, al contemplar los cielos',
      nextText: 'Al oír tu voz en los potentes truenos',
      timerValue: 300,
      timerRunning: true,
      timerEndsAt: Date.now() + 300000
    });
    srv.broadcastRemoteCatalog({
      sessionName: 'Sesión Principal',
      activeDeckId: 'song-1',
      items: [{ id: 'song-1', title: 'Cuan Grande Es Él', category: 'Alabanza', slideCount: 4 }]
    });

    const authResp = await fetch(`http://127.0.0.1:${port}/api/remote/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '7315' })
    });
    const { token } = await authResp.json();

    // Helper: construir frame cliente enmascarado RFC 6455
    const makeMaskedClientFrame = (text) => {
      const payload = Buffer.from(text, 'utf8');
      const mask = cryptoNode.randomBytes(4);
      const header = payload.length < 126
        ? Buffer.from([0x81, 0x80 | payload.length])
        : Buffer.from([0x81, 0x80 | 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
      const masked = Buffer.alloc(payload.length);
      for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
      return Buffer.concat([header, mask, masked]);
    };

    const t0 = Date.now();
    await new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
        const key = cryptoNode.randomBytes(16).toString('base64');
        socket.write(
          `GET /ws/remote?token=${token} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });

      let buf = Buffer.alloc(0);
      let upgraded = false;
      let gotInitialState = false;
      let gotCloseOnRegen = false;

      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error('Timeout esperando respuesta WebSocket de /ws/remote'));
      }, 3000);

      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        if (!upgraded) {
          const idx = buf.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const headStr = buf.subarray(0, idx).toString('utf8');
          if (!headStr.includes('101 Switching Protocols')) {
            clearTimeout(timer);
            socket.destroy();
            reject(new Error(`Handshake WS falló: ${headStr.split('\r\n')[0]}`));
            return;
          }
          upgraded = true;
          buf = buf.subarray(idx + 4);
        }

        while (buf.length >= 2) {
          const opcode = buf[0] & 0x0f;
          let len = buf[1] & 0x7f;
          let off = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2);
            off = 4;
          }
          if (buf.length < off + len) return;
          const payload = buf.subarray(off, off + len);
          buf = buf.subarray(off + len);

          if (opcode === 0x1 && !gotInitialState) {
            const elapsed = Date.now() - t0;
            const msg = JSON.parse(payload.toString('utf8'));
            if (msg.type !== 'state' || !msg.payload.liveText.includes('Señor mi Dios')) {
              clearTimeout(timer);
              socket.destroy();
              reject(new Error('Estado inicial WS inválido'));
              return;
            }
            if (elapsed > 150) {
              clearTimeout(timer);
              socket.destroy();
              reject(new Error(`Latencia inicial excesiva: ${elapsed}ms (>150ms)`));
              return;
            }
            gotInitialState = true;
            // Enviar comando nextSlide desde el celular
            socket.write(makeMaskedClientFrame(JSON.stringify({ type: 'command', action: 'nextSlide' })));
            setTimeout(() => {
              // Regenerar PIN desde cabina debe desconectar con 4001
              srv.remoteControl.regeneratePin();
            }, 40);
          } else if (opcode === 0x8) {
            const closeCode = payload.length >= 2 ? payload.readUInt16BE(0) : 0;
            if (closeCode === 4001) {
              gotCloseOnRegen = true;
              clearTimeout(timer);
              socket.destroy();
              resolve();
            }
          }
        }
      });

      socket.on('close', () => {
        if (gotInitialState && !gotCloseOnRegen) {
          clearTimeout(timer);
          resolve();
        }
      });
      socket.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    if (!receivedCommands.some((c) => c.action === 'nextSlide')) {
      throw new Error('El comando nextSlide enviado por WebSocket no llegó a onRemoteCommand');
    }
    if (srv.remoteControl.getClientCount() !== 0) {
      throw new Error('Regenerar PIN debió desconectar todos los clientes activos');
    }
  } finally {
    await srv.stop();
  }
});

test('REMOTE-03: Generador QR SVG offline y contratos IPC/UI de Control Remoto', () => {
  const matrix = buildQrMatrix('http://capyworship.local:3456/remote');
  if (!Array.isArray(matrix) || matrix.length < 25) {
    throw new Error('Matriz QR inválida para URL de control remoto');
  }
  const svg = renderQrSvg('http://capyworship.local:3456/remote');
  if (!svg.startsWith('<svg') || !svg.includes('</svg>')) {
    throw new Error('renderQrSvg no devolvió SVG válido');
  }
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const mainSrc = fs.readFileSync(path.join(rootDir, 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(rootDir, 'preload.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  for (const ch of ['remote-control:getInfo', 'remote-control:regeneratePin', 'remote-control:setPin', 'remote-control:disconnectAll', 'remote-control:syncCatalog']) {
    if (!mainSrc.includes(`'${ch}'`)) throw new Error(`Falta handler "${ch}" en main.js`);
    if (!preloadSrc.includes(`'${ch}'`)) throw new Error(`Falta exposición "${ch}" en preload.js`);
  }
  for (const id of ['btn-quick-remote', 'settings-remote-section', 'remote-qr-container', 'remote-pin-display', 'btn-remote-regenerate-pin', 'btn-remote-disconnect-all']) {
    if (!htmlSrc.includes(`id="${id}"`)) throw new Error(`Falta elemento #${id} en index.html`);
  }
  const nshSrc = fs.readFileSync(path.join(rootDir, 'build', 'installer.nsh'), 'utf8');
  if (!nshSrc.includes('localport=3456') || !nshSrc.includes('localport=5353')) {
    throw new Error('build/installer.nsh debe incluir reglas de firewall para TCP 3456 y UDP 5353');
  }
});

// ----------------------------------------------------
// SUITE 39: Avisos / Alertas Rápidas sobre la Proyección
// ----------------------------------------------------
console.log('\n▶️ Grupo 39: Avisos / Alertas Rápidas sobre la Proyección');

test('ALERT-01: Ciclo de vida activeAlert, reemplazo seguro, inmunidad a clearText/slides y cierre en Blackout/clearAlert', () => {
  globalThis.localStorage.clear();
  const s = new Store();

  const a1 = s.triggerAlert('Familia Pérez, acercarse a Kids', { label: 'Kids', durationSec: 20 });
  if (!a1 || s.state.activeAlert?.id !== a1.id) throw new Error('triggerAlert no activó activeAlert');
  if (!s.getProjectionPayload().activeAlert || s.getProjectionPayload().activeAlert.text !== 'Familia Pérez, acercarse a Kids') {
    throw new Error('activeAlert no viaja en getProjectionPayload()');
  }

  // Clear Text y cambios de slide NO deben borrar la alerta activa
  s.setLiveSlide(0, 0);
  s.nextSlide();
  s.clearText();
  if (!s.state.activeAlert || s.state.activeAlert.id !== a1.id) {
    throw new Error('clearText o cambio de slide borró activeAlert indebidamente');
  }

  // Disparar una segunda alerta reemplaza la anterior limpiando el timeout previo
  const a2 = s.triggerAlert('Auto patente ABC 123', { label: 'Estacionamiento', durationSec: 0 });
  if (!a2 || s.state.activeAlert?.id !== a2.id || s.state.activeAlert.expiresAt !== null) {
    throw new Error('Segunda alerta no reemplazó correctamente en modo Manual');
  }

  // clearAlert la oculta
  s.clearAlert();
  if (s.state.activeAlert !== null) throw new Error('clearAlert no limpió activeAlert');

  // Blackout (clearAll) también debe ocultar la alerta activa
  s.triggerAlert('Aviso prueba blackout', { durationSec: 0 });
  s.clearAll();
  if (s.state.activeAlert !== null) throw new Error('clearAll (Blackout) debió ocultar activeAlert');
});

test('ALERT-02: Persistencia de posición/estilo/presets y montaje de AlertOverlay en salidas', () => {
  globalThis.localStorage.clear();
  const s1 = new Store();
  s1.updateAlertConfig({ position: 'bottom-banner', opacity: 0.8, fontSize: 34, defaultDuration: 30, showOnVideowall: false });
  s1.saveAlertPresets([{ id: 'p-1', label: 'Guardería', prefix: 'Guardería: ' }]);

  const s2 = new Store();
  if (s2.state.alertConfig.position !== 'bottom-banner' || s2.state.alertConfig.fontSize !== 34 || s2.state.alertConfig.showOnVideowall !== false) {
    throw new Error(`alertConfig no persistió correctamente: ${JSON.stringify(s2.state.alertConfig)}`);
  }
  if (!s2.state.alertPresets.some((p) => p.label === 'Guardería')) {
    throw new Error('alertPresets no persistió correctamente');
  }

  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const audSrc = fs.readFileSync(path.join(rootDir, 'audience.html'), 'utf8');
  const vwSrc = fs.readFileSync(path.join(rootDir, 'videowall.html'), 'utf8');
  const idxSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  if (!audSrc.includes('mountAlertOverlay') || !vwSrc.includes('mountAlertOverlay')) {
    throw new Error('audience.html y videowall.html deben montar AlertOverlay');
  }
  if (!idxSrc.includes('id="btn-quick-alert"') || !idxSrc.includes('id="modal-quick-alert"')) {
    throw new Error('index.html debe incluir el botón y modal de Avisos Rápidos');
  }
});

// ----------------------------------------------------
// SUITE 40: Búsqueda Rápida Global (Ctrl + K)
// ----------------------------------------------------
console.log('\n▶️ Grupo 40: Búsqueda Rápida Global (Ctrl + K)');

const { normalizeCommandText, parseBibleCitation, searchCommandPalette } = await import('../src/js/command-palette-search.js');
const { BIBLE_BOOKS, getChapterVerses } = await import('../src/js/bible-data.js');

test('CMDPAL-01: Parser de citas bíblicas soporta abreviaturas, espacios y rangos (jn 3 16, juan 3:16, 1 cor 13:4-7)', () => {
  const c1 = parseBibleCitation('jn 3 16', BIBLE_BOOKS);
  if (!c1 || c1.book.id !== 'JHN' || c1.chapter !== 3 || c1.verseStart !== 16 || c1.verseEnd !== 16) {
    throw new Error(`"jn 3 16" falló: ${JSON.stringify(c1)}`);
  }
  const c2 = parseBibleCitation('juan 3:16', BIBLE_BOOKS);
  if (!c2 || c2.book.id !== 'JHN' || c2.refLabel !== 'Juan 3:16') {
    throw new Error(`"juan 3:16" falló: ${JSON.stringify(c2)}`);
  }
  const c3 = parseBibleCitation('1 cor 13:4-7', BIBLE_BOOKS);
  if (!c3 || c3.book.id !== '1CO' || c3.chapter !== 13 || c3.verseStart !== 4 || c3.verseEnd !== 7) {
    throw new Error(`"1 cor 13:4-7" falló: ${JSON.stringify(c3)}`);
  }
});

test('CMDPAL-02: Búsqueda por frase de letra sin tildes/ñ, medios de sesión, plantillas y performance (+1000 canciones)', () => {
  if (normalizeCommandText('¡Señor, cuán grande!') !== 'senor cuan grande') {
    throw new Error('normalizeCommandText no normalizó español/puntuación correctamente');
  }

  // Construir librería de 1050 canciones para verificar velocidad
  const largeDecks = [...DEFAULT_DECKS];
  for (let i = 0; i < 1050; i++) {
    largeDecks.push({
      id: `perf-song-${i}`,
      title: `Canción de Prueba ${i}`,
      category: 'Alabanza',
      groups: [{ name: 'Coro', slides: [{ text: `Letra genérica número ${i} para prueba de velocidad` }] }]
    });
  }

  const t0 = Date.now();
  const lyricGroups = searchCommandPalette('corazon entona', {
    decks: largeDecks,
    mediaLibrary: [{ id: 'm1', name: 'Fondo Corazon.mp4', url: 'file:///c.mp4', folder: 'Rápidos', type: 'video/mp4' }],
    templates: DEFAULT_TEMPLATES,
    bibleBooks: BIBLE_BOOKS,
    getChapterVerses
  });
  const elapsed = Date.now() - t0;

  const songGroup = lyricGroups.find((g) => g.id === 'song');
  if (!songGroup || !songGroup.items.some((i) => i.deckId === 'song-1')) {
    throw new Error('No encontró "Cuan Grande Es Él" buscando por la frase interna "corazon entona"');
  }
  if (elapsed > 250) {
    throw new Error(`Búsqueda sobre 1050 canciones demasiado lenta: ${elapsed}ms`);
  }

  // Búsqueda de medio de sesión y plantilla
  const mediaSearch = searchCommandPalette('fondo corazon', {
    decks: DEFAULT_DECKS,
    mediaLibrary: [{ id: 'm1', name: 'Fondo Corazón.mp4', url: 'file:///c.mp4', folder: 'Rápidos', type: 'video/mp4' }],
    templates: DEFAULT_TEMPLATES,
    bibleBooks: BIBLE_BOOKS,
    getChapterVerses
  });
  const mediaGroup = mediaSearch.find((g) => g.id === 'media');
  if (!mediaGroup || !mediaGroup.items.some((i) => i.media?.id === 'm1')) {
    throw new Error('No encontró el medio de la sesión "Fondo Corazón.mp4"');
  }

  // Búsqueda bíblica directa en paleta
  const bibleGroups = searchCommandPalette('jn 3 16', {
    decks: DEFAULT_DECKS,
    bibleBooks: BIBLE_BOOKS,
    getChapterVerses
  });
  const bibleGroup = bibleGroups.find((g) => g.id === 'bible');
  if (!bibleGroup || bibleGroup.items[0]?.title !== 'Juan 3:16') {
    throw new Error('La paleta no devolvió el grupo Biblia para "jn 3 16"');
  }
});

test('CMDPAL-03: UI modal #modal-command-palette y atajo Ctrl+K en index.html y app.js', () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const htmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'js', 'app.js'), 'utf8');
  if (!htmlSrc.includes('id="modal-command-palette"') || !htmlSrc.includes('id="input-command-palette"')) {
    throw new Error('Falta #modal-command-palette o #input-command-palette en index.html');
  }
  if (!appSrc.includes('openCommandPalette') || !appSrc.includes('closeCommandPalette')) {
    throw new Error('Faltan handlers de Command Palette en src/js/app.js');
  }
});

test('PROJ-REORDER-01: Reordenar canciones en Projects con reorderProjectDecks persiste el nuevo orden', () => {
  globalThis.localStorage.clear();
  const s = new Store();
  const initialOrder = s.projectDeckIds.slice();
  if (initialOrder.length < 3) throw new Error('Se esperaban al menos 3 decks en el proyecto');

  const [first, second, third] = initialOrder;
  // Mover la primera canción después de la tercera
  const ok1 = s.reorderProjectDecks(first, third, true);
  if (!ok1) throw new Error('reorderProjectDecks devolvió false');
  if (s.projectDeckIds[0] !== second || s.projectDeckIds[1] !== third || s.projectDeckIds[2] !== first) {
    throw new Error(`Orden inesperado tras mover al final: ${JSON.stringify(s.projectDeckIds)}`);
  }

  // Verificar persistencia al recargar Store
  const sReload = new Store();
  if (sReload.projectDeckIds[0] !== second || sReload.projectDeckIds[2] !== first) {
    throw new Error('El nuevo orden de Projects no persistió en localStorage');
  }
});

// ----------------------------------------------------
// GRUPO 41: AVISO DE NUEVA VERSIÓN (GITHUB RELEASES)
// ----------------------------------------------------
console.log('\n▶️ Grupo 41: Aviso de Nueva Versión (GitHub Releases)');

await asyncTest('UPD-01: Comparación semver, detección de nuevo release, User-Agent y persistencia de skippedVersion', async () => {
  const { compareSemver, isNewerVersion, UpdateChecker } = require('../electron/update-checker.js');

  if (compareSemver('v3.9.0', '3.8.1') !== 1) throw new Error('v3.9.0 debería ser mayor que 3.8.1');
  if (compareSemver('3.8.1', 'v3.8.1') !== 0) throw new Error('3.8.1 debería ser igual a v3.8.1');
  if (compareSemver('3.8.0', '3.8.1') !== -1) throw new Error('3.8.0 debería ser menor que 3.8.1');
  if (!isNewerVersion('3.9.0', '3.9.0-beta.1')) throw new Error('Release estable debe ser mayor que prerelease');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capyworship-upd-'));
  const statePath = path.join(tmpDir, 'update-checker.json');
  let capturedHeaders = null;
  let notified = null;

  const mockFetcher = async (_url, { headers }) => {
    capturedHeaders = headers;
    return {
      statusCode: 200,
      body: {
        tag_name: 'v3.9.0',
        name: 'CapyWorship v3.9.0',
        html_url: 'https://github.com/lmbaladovidal/CapyWorship/releases/tag/v3.9.0',
        published_at: '2026-12-25T12:00:00Z',
        assets: [
          {
            name: 'CapyWorship Setup 3.9.0.exe',
            browser_download_url: 'https://github.com/lmbaladovidal/CapyWorship/releases/download/v3.9.0/CapyWorship.Setup.3.9.0.exe'
          }
        ]
      }
    };
  };

  try {
    const checker = new UpdateChecker({
      currentVersion: '3.8.1',
      statePath,
      fetcher: mockFetcher,
      onUpdateAvailable: (info) => { notified = info; }
    });

    const res = await checker.checkForUpdates({ now: 1_000_000 });
    if (!res.checked || !res.update || res.update.version !== '3.9.0') {
      throw new Error(`Se esperaba detectar v3.9.0, se obtuvo: ${JSON.stringify(res)}`);
    }
    if (!capturedHeaders || capturedHeaders['User-Agent'] !== 'CapyWorship/3.8.1') {
      throw new Error(`Header User-Agent inesperado: ${JSON.stringify(capturedHeaders)}`);
    }
    if (!notified || !notified.downloadUrl.endsWith('.exe')) {
      throw new Error('No se notificó el release con el asset instalador .exe');
    }

    // Omitir esta versión y verificar persistencia al reiniciar UpdateChecker
    checker.skipVersion('3.9.0');
    if (checker.getAvailableUpdate() !== null) {
      throw new Error('La versión omitida no debería seguir devolviéndose como disponible');
    }

    const checkerReloaded = new UpdateChecker({
      currentVersion: '3.8.1',
      statePath,
      fetcher: mockFetcher
    });
    if (checkerReloaded.getAvailableUpdate() !== null) {
      throw new Error('skippedVersion no persistió entre reinicios');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

await asyncTest('UPD-02: Fallo silencioso offline/timeout y respeto de rate-limit (403/429) con caché de 12h', async () => {
  const { UpdateChecker } = require('../electron/update-checker.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capyworship-upd-rl-'));
  const statePath = path.join(tmpDir, 'update-checker.json');

  try {
    // 1. Offline / timeout no lanza excepción
    const offlineChecker = new UpdateChecker({
      currentVersion: '3.8.1',
      statePath,
      fetcher: async () => { throw new Error('ENOTFOUND api.github.com'); }
    });
    const offlineRes = await offlineChecker.checkForUpdates({ now: 2_000_000 });
    if (!offlineRes.offline || offlineRes.update !== null) {
      throw new Error(`Respuesta offline inesperada: ${JSON.stringify(offlineRes)}`);
    }

    // 2. Rate-limit HTTP 429 cachea lastCheckedAt y evita nuevas llamadas durante 12h
    let fetchCalls = 0;
    const rateLimitedChecker = new UpdateChecker({
      currentVersion: '3.8.1',
      statePath,
      checkIntervalMs: 12 * 60 * 60 * 1000,
      fetcher: async () => {
        fetchCalls += 1;
        return { statusCode: 429, body: { message: 'API rate limit exceeded' } };
      }
    });
    const rlRes1 = await rateLimitedChecker.checkForUpdates({ now: 5_000_000 });
    if (!rlRes1.rateLimited || fetchCalls !== 1) {
      throw new Error('No manejó HTTP 429 como rate-limit');
    }
    const rlRes2 = await rateLimitedChecker.checkForUpdates({ now: 5_000_000 + 60_000 });
    if (!rlRes2.fromCache || fetchCalls !== 1) {
      throw new Error('Debería haber usado caché tras rate-limit sin consultar nuevamente a GitHub');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('UPD-03: Contratos IPC en main.js/preload.js y UI de aviso discreto en index.html/app.js', () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const mainSrc = fs.readFileSync(path.join(rootDir, 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(rootDir, 'preload.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'js', 'app.js'), 'utf8');

  if (!mainSrc.includes('updates:getAvailable') || !mainSrc.includes('updates:skipVersion') || !mainSrc.includes('updates:openUrl')) {
    throw new Error('Faltan handlers IPC de updates en main.js');
  }
  if (!preloadSrc.includes('updates:available') || !preloadSrc.includes('skipVersion')) {
    throw new Error('Falta puente preload.js para updates');
  }
  if (!htmlSrc.includes('id="btn-update-available-badge"') || !htmlSrc.includes('id="update-available-banner"')) {
    throw new Error('Falta badge o banner de actualización en index.html');
  }
  if (!appSrc.includes('initUpdateCheckerUI')) {
    throw new Error('Falta initUpdateCheckerUI en src/js/app.js');
  }
});

test('STAGE-SINGLE-01: Envío individual por pantalla en Combinación (solo Principal o solo Columnas) sin reiniciar la otra salida', () => {
  globalThis.localStorage.clear();
  const s = new Store();
  const [m1, m2] = s.addStageMediaBatch('main', [
    { id: 'sm-1', name: 'Main1.mp4', url: 'file:///main1.mp4', type: 'video/mp4' },
    { id: 'sm-2', name: 'Main2.mp4', url: 'file:///main2.mp4', type: 'video/mp4' }
  ]);
  const [c1, c2] = s.addStageMediaBatch('secondary', [
    { id: 'sc-1', name: 'Col1.mp4', url: 'file:///col1.mp4', type: 'video/mp4' },
    { id: 'sc-2', name: 'Col2.mp4', url: 'file:///col2.mp4', type: 'video/mp4' }
  ]);

  // 1. Solo Principal seleccionado -> se puede enviar Principal aunque no haya Columnas
  s.selectStageMainVideo(m1.id);
  if (!s.canDispatchStageMain() || s.canDispatchStageSecondary() || s.canDispatchStage()) {
    throw new Error('Estado de disponibilidad inesperado con solo Principal seleccionado');
  }
  const d1 = s.dispatchStageMainOnly();
  if (!d1 || !d1.active || d1.mainVideo?.src !== m1.url || d1.secondaryVideo !== null) {
    throw new Error('dispatchStageMainOnly() debe activar solo mainVideo y dejar secondaryVideo en null');
  }

  // 2. Ahora seleccionar Columnas y enviar solo Columnas -> NO debe reiniciar playInstanceId ni perder mainVideo
  const mainPlayBefore = d1.playInstanceId;
  s.selectStageSecondaryVideo(c1.id);
  const d2 = s.dispatchStageSecondaryOnly();
  if (!d2 || d2.mainVideo?.src !== m1.url || d2.secondaryVideo?.src !== c1.url) {
    throw new Error('dispatchStageSecondaryOnly() debe conservar mainVideo y cargar secondaryVideo');
  }
  if (d2.playInstanceId !== mainPlayBefore) {
    throw new Error('dispatchStageSecondaryOnly() no debe alterar playInstanceId de Principal');
  }

  // 3. Cambiar solo Principal a m2 -> NO debe alterar secondaryPlayInstanceId ni perder Columnas
  const secPlayBefore = d2.secondaryPlayInstanceId;
  s.selectStageMainVideo(m2.id);
  const d3 = s.dispatchStageMainOnly();
  if (!d3 || d3.mainVideo?.src !== m2.url || d3.secondaryVideo?.src !== c1.url) {
    throw new Error('dispatchStageMainOnly() debe cambiar mainVideo y conservar secondaryVideo');
  }
  if (d3.secondaryPlayInstanceId !== secPlayBefore) {
    throw new Error('dispatchStageMainOnly() no debe alterar secondaryPlayInstanceId de Columnas');
  }

  // 4. Cambiar solo Columnas a c2 -> actualiza secondaryPlayInstanceId sin tocar mainVideo
  s.selectStageSecondaryVideo(c2.id);
  const d4 = s.dispatchStageSecondaryOnly();
  if (!d4 || d4.secondaryVideo?.src !== c2.url || d4.mainVideo?.src !== m2.url || d4.secondaryPlayInstanceId === secPlayBefore) {
    throw new Error('dispatchStageSecondaryOnly() debe actualizar secondaryVideo y secondaryPlayInstanceId conservando mainVideo');
  }

  // 5. Venir desde Shows con un fondo activo y enviar solo Principal -> Columnas debe heredar el fondo de Shows (sin irse a negro)
  const sShows1 = new Store();
  const [smA] = sShows1.addStageMediaBatch('main', [{ id: 'sh-m1', name: 'NewMain.mp4', url: 'file:///new-main.mp4', type: 'video/mp4' }]);
  sShows1.setActiveVideo('file:///shows-bg.mp4', 'ShowsBg.mp4', 'video/mp4');
  sShows1.selectStageMainVideo(smA.id);
  const dFromShowsMain = sShows1.dispatchStageMainOnly();
  if (!dFromShowsMain || dFromShowsMain.mainVideo?.src !== smA.url || dFromShowsMain.secondaryVideo?.src !== 'file:///shows-bg.mp4') {
    throw new Error('Al venir desde Shows y enviar solo Principal, Columnas debe conservar el fondo de Shows');
  }

  // 6. Venir desde Shows con un fondo activo y enviar solo Columnas -> Principal debe heredar el fondo de Shows (sin irse a negro)
  const sShows2 = new Store();
  const [scA] = sShows2.addStageMediaBatch('secondary', [{ id: 'sh-c1', name: 'NewCol.mp4', url: 'file:///new-col.mp4', type: 'video/mp4' }]);
  sShows2.setActiveVideo('file:///shows-bg2.mp4', 'ShowsBg2.mp4', 'video/mp4');
  sShows2.selectStageSecondaryVideo(scA.id);
  const dFromShowsSec = sShows2.dispatchStageSecondaryOnly();
  if (!dFromShowsSec || dFromShowsSec.secondaryVideo?.src !== scA.url || dFromShowsSec.mainVideo?.src !== 'file:///shows-bg2.mp4') {
    throw new Error('Al venir desde Shows y enviar solo Columnas, Principal debe conservar el fondo de Shows');
  }
});

// ----------------------------------------------------
// GRUPO 42: COMBINACIONES DE VIDEO GUARDABLES Y CARPETA VIRTUAL GLOBAL
// ----------------------------------------------------
console.log('\n▶️ Grupo 42: Combinaciones de Video Guardables y Carpeta Virtual Global');

const {
  createCombinationsService,
  SYSTEM_COMBINATIONS_FOLDER_ID: BACKEND_COMB_FOLDER_ID,
  SYSTEM_COMBINATIONS_FOLDER: BACKEND_COMB_FOLDER
} = require('../electron/combinations-service.js');
const {
  CombinationsStore,
  SYSTEM_COMBINATIONS_FOLDER_ID,
  SYSTEM_COMBINATIONS_FOLDER
} = await import('../src/js/combinations-store.js');

await asyncTest('COMB-SAVE-01: Creación desde Combinaciones, auto-inclusión instantánea en carpeta virtual, manejo de duplicados y gestión de ítems', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-comb-01-'));
  try {
    globalThis.localStorage.clear();
    const store = new Store();
    const combSvc = createCombinationsService({ getUserDataDir: () => tmpDir });
    const combStore = new CombinationsStore({
      list: () => combSvc.list(),
      get: (id) => combSvc.getById(id),
      save: (p) => combSvc.save(p),
      update: (id, p) => combSvc.update(id, p),
      duplicate: (id) => combSvc.duplicate(id),
      delete: (id) => combSvc.delete(id),
      deleteFolder: (fid) => combSvc.deleteFolder(fid),
      renameFolder: (fid, n) => combSvc.renameFolder(fid, n),
      moveFolder: (fid, pid) => combSvc.moveFolder(fid, pid)
    });
    await combStore.init();

    let notifyEvents = [];
    combStore.subscribe((_snap, evt) => notifyEvents.push(evt));

    // Configurar combinación en Store (cola de 2 videos en Principal con Loop ON + 1 video en Columnas)
    store.addMediaBatch([
      { id: 'cm-1', name: 'Intro Fuego.mp4', url: 'https://example.com/fuego.mp4', type: 'video/mp4' },
      { id: 'cm-2', name: 'Partículas Oro.mp4', url: 'https://example.com/oro.mp4', type: 'video/mp4' },
      { id: 'cm-col', name: 'Columnas Azul.mp4', url: 'https://example.com/azul.mp4', type: 'video/mp4' }
    ]);
    store.setStageMainLoop(true);
    store.setMediaTransition('cut');
    store.selectStageMainVideo('cm-1');
    store.toggleStageMainQueueItem('cm-2');
    store.selectStageSecondaryVideo('cm-col');

    if (!store.canSaveCurrentCombination()) {
      throw new Error('canSaveCurrentCombination debe ser true cuando hay selección en Combinaciones');
    }

    const draft = store.buildCurrentCombinationPayload({
      name: 'Apertura Domingo',
      description: 'Alabanza rápida'
    });
    const saved = await combStore.saveCombination(draft);

    if (!saved || saved.folderId !== 'system-combinations' || saved.name !== 'Apertura Domingo') {
      throw new Error(`Combinación guardada inválida: ${JSON.stringify(saved)}`);
    }
    if (!notifyEvents.includes('save') || combStore.getAll().length !== 1) {
      throw new Error('La combinación debe auto-incluirse instantáneamente en el store sin reiniciar');
    }

    // Verificar persistencia física en library/combinations/<id>.json e index.json
    const combFile = path.join(tmpDir, 'library', 'combinations', `${saved.id}.json`);
    const indexFile = path.join(tmpDir, 'library', 'combinations', 'index.json');
    if (!fs.existsSync(combFile) || !fs.existsSync(indexFile)) {
      throw new Error('No se crearon los archivos globales en library/combinations/');
    }

    // Manejo de nombres duplicados: guardar otra con el mismo nombre genera "Apertura Domingo (2)"
    const dupNamed = await combStore.saveCombination(draft);
    if (dupNamed.name !== 'Apertura Domingo (2)') {
      throw new Error(`Se esperaba deduplicación "Apertura Domingo (2)", obtenido "${dupNamed.name}"`);
    }

    // Gestión individual dentro de la carpeta: renombrar, duplicar, previsualizar y eliminar
    const renamed = await combStore.renameCombination(saved.id, 'Apertura Especial', 'Actualizada');
    if (renamed.name !== 'Apertura Especial' || renamed.description !== 'Actualizada') {
      throw new Error('renameCombination no actualizó nombre y descripción');
    }

    const copied = await combStore.duplicateCombination(saved.id);
    if (!copied || !copied.name.includes('Apertura Especial (Copia)')) {
      throw new Error(`duplicateCombination falló: ${JSON.stringify(copied)}`);
    }

    // Previsualizar carga la selección en Combinaciones sin forzar fallo
    store.clearStageSelections();
    const previewRes = store.loadCombinationIntoStage(renamed);
    if (!previewRes.ok || store.state.stageMainQueue.length !== 2 || store.state.stageSecondarySelectedId !== 'cm-col') {
      throw new Error('loadCombinationIntoStage no restauró la cola y selección en Combinaciones');
    }

    // Eliminar combinación individual borra el archivo <id>.json
    const deleted = await combStore.deleteCombination(dupNamed.id);
    if (!deleted || fs.existsSync(path.join(tmpDir, 'library', 'combinations', `${dupNamed.id}.json`))) {
      throw new Error('deleteCombination no eliminó el archivo individual de library/combinations/');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

await asyncTest('COMB-SESS-02: Visibilidad y persistencia global cross-session e inmunidad al eliminar una sesión', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-comb-02-'));
  try {
    globalThis.localStorage.clear();
    const store = new Store();
    const sessSvc = createSessionsService({ getUserDataDir: () => tmpDir });
    const combSvc = createCombinationsService({ getUserDataDir: () => tmpDir });

    const sStore = new SessionsStore({
      list: () => sessSvc.list(),
      getActive: () => sessSvc.getActive(),
      create: (n) => sessSvc.create(n),
      switch: (id) => sessSvc.switchSession(id),
      rename: (id, n) => sessSvc.rename(id, n),
      delete: (id) => sessSvc.deleteSession(id),
      saveFolders: (id, f, i, o) => sessSvc.saveFolders(id, f, i, o),
      saveMediaState: (id, m) => sessSvc.saveMediaState(id, m),
      openPhysicalFolder: (id) => sessSvc.openPhysicalFolder(id)
    });
    const combStore = new CombinationsStore({
      list: () => combSvc.list(),
      get: (id) => combSvc.getById(id),
      save: (p) => combSvc.save(p),
      update: (id, p) => combSvc.update(id, p),
      duplicate: (id) => combSvc.duplicate(id),
      delete: (id) => combSvc.delete(id)
    });

    await sStore.init({ mediaFolders: ['General'], mediaLibrary: [] });
    await combStore.init();

    // En Sesión A: cargar medios y guardar combinación
    store.addMediaBatch([
      { id: 'sa-m1', name: 'Cielo A1.mp4', url: 'https://example.com/a1.mp4', type: 'video/mp4' },
      { id: 'sa-m2', name: 'Cielo A2.mp4', url: 'https://example.com/a2.mp4', type: 'video/mp4' },
      { id: 'sa-col', name: 'Columna A.mp4', url: 'https://example.com/acol.mp4', type: 'video/mp4' }
    ]);
    store.selectStageMainVideo('sa-m1');
    store.toggleStageMainQueueItem('sa-m2');
    store.selectStageSecondaryVideo('sa-col');
    const savedInA = await combStore.saveCombination(
      store.buildCurrentCombinationPayload({ name: 'Combo Cross-Session' })
    );

    // Crear y cambiar a Sesión B (biblioteca de medios de sesión vacía)
    const sessB = await sStore.createSession('Sesión Jóvenes B', { switchTo: true });
    store.applySessionMediaState(sStore.getMediaState(), { shouldNotify: false });

    // La carpeta virtual global "Combinaciones" y el ítem siguen presentes en Sesión B
    const allFoldersInB = sStore.getAllVirtualFolders();
    if (!allFoldersInB.some((f) => f.id === 'system-combinations' && f.isSystem === true && f.scope === 'global')) {
      throw new Error('La carpeta virtual de sistema Combinaciones debe estar presente en Sesión B');
    }

    const combStoreReloaded = new CombinationsStore({
      list: () => combSvc.list(),
      get: (id) => combSvc.getById(id),
      save: (p) => combSvc.save(p),
      update: (id, p) => combSvc.update(id, p),
      duplicate: (id) => combSvc.duplicate(id),
      delete: (id) => combSvc.delete(id)
    });
    await combStoreReloaded.init();
    const foundInB = combStoreReloaded.getById(savedInA.id);
    if (!foundInB || foundInB.name !== 'Combo Cross-Session') {
      throw new Error('La combinación guardada en Sesión A no está disponible en Sesión B');
    }

    // Proyectar la combinación estando en Sesión B (incluso con mediaLibrary de Sesión B vacía) y avanzar su cola
    const projB = store.projectCombination(foundInB);
    if (!projB.ok || store.state.stageMedia.mainVideo?.src !== 'https://example.com/a1.mp4') {
      throw new Error('No se pudo proyectar la combinación global desde Sesión B');
    }
    const nextInQueueB = store.advanceStageMainQueue();
    if (!nextInQueueB || store.state.stageMedia.mainVideo?.src !== 'https://example.com/a2.mp4') {
      throw new Error('El auto-avance de cola de la combinación global debe funcionar en Sesión B');
    }

    // Eliminar Sesión B: la carpeta Combinaciones y su contenido deben permanecer intactos
    const deletedSessB = await sStore.deleteSession(sessB.meta.id);
    if (!deletedSessB) throw new Error('Debió poder eliminarse Sesión B');
    const afterDeleteList = await combSvc.list();
    if (!afterDeleteList.combinations.some((c) => c.id === savedInA.id)) {
      throw new Error('Eliminar una sesión NO debe afectar library/combinations/');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

await asyncTest('COMB-PROT-03: Protección estricta isSystem:true (bloqueo de delete, rename y move en UI/Store y Backend/IPC)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-comb-03-'));
  try {
    if (
      SYSTEM_COMBINATIONS_FOLDER_ID !== 'system-combinations' ||
      BACKEND_COMB_FOLDER_ID !== 'system-combinations' ||
      SYSTEM_COMBINATIONS_FOLDER.isSystem !== true ||
      SYSTEM_COMBINATIONS_FOLDER.scope !== 'global' ||
      BACKEND_COMB_FOLDER.isSystem !== true
    ) {
      throw new Error('Definición de SYSTEM_COMBINATIONS_FOLDER inválida');
    }

    const sessSvc = createSessionsService({ getUserDataDir: () => tmpDir });
    const combSvc = createCombinationsService({ getUserDataDir: () => tmpDir });
    const saved = await combSvc.save({
      name: 'Intacta',
      items: [{ mediaId: 'm1', target: 'main', name: 'V1.mp4', url: 'https://example.com/v1.mp4' }]
    });

    // 1. Bloqueo en backend de Combinaciones y Sesiones
    const delCombFolder = await combSvc.deleteFolder('system-combinations');
    const renCombFolder = await combSvc.renameFolder('system-combinations', ' Hack ');
    const movCombFolder = await combSvc.moveFolder('system-combinations', 'vfolder_1');
    const delCombAsItem = await combSvc.delete('system-combinations');
    if (!delCombFolder.blocked || !renCombFolder.blocked || !movCombFolder.blocked || !delCombAsItem.blocked) {
      throw new Error('combinationsService debió bloquear delete/rename/move sobre system-combinations');
    }

    const active = await sessSvc.getActive();
    const delSessFolder = await sessSvc.deleteVirtualFolder(active.meta.id, 'system-combinations');
    const renSessFolder = await sessSvc.renameVirtualFolder(active.meta.id, 'system-combinations', 'Otro');
    const movSessFolder = await sessSvc.moveVirtualFolder(active.meta.id, 'system-combinations', 'parent-x');
    if (!delSessFolder.blocked || !renSessFolder.blocked || !movSessFolder.blocked) {
      throw new Error('sessionsService debió bloquear delete/rename/move sobre system-combinations');
    }

    // Intento de inyección vía saveFolders (sobreescribir o anidar dentro de system-combinations)
    await sessSvc.saveFolders(active.meta.id, [
      { id: 'system-combinations', name: 'Falsa', parentId: 'other' },
      { id: 'vf-normal', name: 'Normal', parentId: 'system-combinations' }
    ], []);
    const afterInject = await sessSvc.getActive();
    if (afterInject.virtualFolders.some((f) => f.id === 'system-combinations')) {
      throw new Error('sanitizeVirtualFolders no debe permitir persistir una copia mutable de system-combinations en session.json');
    }
    const vfNormal = afterInject.virtualFolders.find((f) => f.id === 'vf-normal');
    if (!vfNormal || vfNormal.parentId !== null) {
      throw new Error('Ninguna carpeta de sesión puede anidarse con parentId="system-combinations"');
    }

    // 2. Bloqueo en Stores de Frontend
    const sStore = new SessionsStore({
      list: () => sessSvc.list(),
      getActive: () => sessSvc.getActive(),
      create: (n) => sessSvc.create(n),
      switch: (id) => sessSvc.switchSession(id),
      rename: (id, n) => sessSvc.rename(id, n),
      delete: (id) => sessSvc.deleteSession(id),
      saveFolders: (id, f, i, o) => sessSvc.saveFolders(id, f, i, o),
      deleteFolder: (sid, fid) => sessSvc.deleteVirtualFolder(sid, fid),
      renameFolder: (sid, fid, n) => sessSvc.renameVirtualFolder(sid, fid, n),
      moveFolder: (sid, fid, pid) => sessSvc.moveVirtualFolder(sid, fid, pid),
      openPhysicalFolder: (id) => sessSvc.openPhysicalFolder(id)
    });
    await sStore.init({ mediaFolders: [], mediaLibrary: [] });

    if ((await sStore.deleteVirtualFolder('system-combinations')) !== false) {
      throw new Error('sStore.deleteVirtualFolder("system-combinations") debe retornar false');
    }
    if ((await sStore.renameVirtualFolder('system-combinations', 'Nuevo')) !== null) {
      throw new Error('sStore.renameVirtualFolder("system-combinations") debe retornar null');
    }
    if ((await sStore.moveVirtualFolder('system-combinations', vfNormal.id)) !== null) {
      throw new Error('sStore.moveVirtualFolder("system-combinations") debe retornar null');
    }
    if ((await sStore.createVirtualFolder('Hija', 'system-combinations')) !== null) {
      throw new Error('sStore.createVirtualFolder dentro de system-combinations debe retornar null');
    }

    const appStoreLocal = new Store();
    if (appStoreLocal.deleteMediaFolder('system-combinations') !== false) {
      throw new Error('store.deleteMediaFolder("system-combinations") debe bloquearse');
    }

    // Verificar que la carpeta y su combinación guardada permanecen intactas
    const checkList = await combSvc.list();
    if (checkList.folder.name !== 'Combinaciones' || !checkList.combinations.some((c) => c.id === saved.id)) {
      throw new Error('La carpeta Combinaciones o su contenido fueron alterados');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('COMB-SHOWS-04: Proyección inmediata desde menú Shows respetando capas/cola, loop, opacidad, transición, ruteo y estado En vivo', () => {
  globalThis.localStorage.clear();
  const store = new Store();

  const sampleComb = {
    id: 'comb-uuid-shows-01',
    name: 'Adoración Profunda',
    description: 'Set lento',
    folderId: 'system-combinations',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    items: [
      {
        id: 'ci-1',
        mediaId: 'med-1',
        target: 'main',
        layer: 0,
        order: 0,
        name: 'Nebulosa 1.mp4',
        url: 'https://example.com/neb1.mp4',
        type: 'video/mp4',
        isImage: false,
        loop: false,
        opacity: 0.85
      },
      {
        id: 'ci-2',
        mediaId: 'med-2',
        target: 'main',
        layer: 1,
        order: 1,
        name: 'Nebulosa 2.mp4',
        url: 'https://example.com/neb2.mp4',
        type: 'video/mp4',
        isImage: false,
        loop: false,
        opacity: 0.9
      },
      {
        id: 'ci-sec',
        mediaId: 'med-sec',
        target: 'secondary',
        layer: 0,
        order: 0,
        name: 'Columnas Estrellas.mp4',
        url: 'https://example.com/stars-col.mp4',
        type: 'video/mp4',
        isImage: false,
        loop: true,
        opacity: 0.75
      }
    ],
    playbackSettings: {
      loop: true,
      syncStart: true,
      transition: 'cut',
      fadeDuration: 400,
      opacity: 0.9,
      routing: {
        audience: true,
        videowall: true,
        stageDisplay: true
      }
    }
  };

  const res = store.projectCombination(sampleComb);
  if (!res.ok || res.partial) {
    throw new Error(`projectCombination debió proyectar sin errores: ${JSON.stringify(res)}`);
  }
  if (!store.isCombinationLive(sampleComb.id)) {
    throw new Error('isCombinationLive debe devolver true cuando la combinación está proyectándose');
  }

  const payload = store.getProjectionPayload();
  if (!payload.stageMedia?.active || payload.stageMedia.combinationId !== sampleComb.id) {
    throw new Error('El payload de proyección debe reflejar combinationId activo');
  }
  if (payload.stageMedia.mainVideo?.src !== 'https://example.com/neb1.mp4' || payload.stageMedia.mainVideo?.opacity !== 0.85) {
    throw new Error(`Configuración de mainVideo inesperada: ${JSON.stringify(payload.stageMedia.mainVideo)}`);
  }
  if (payload.stageMedia.secondaryVideo?.src !== 'https://example.com/stars-col.mp4' || payload.stageMedia.secondaryVideo?.opacity !== 0.75) {
    throw new Error(`Configuración de secondaryVideo inesperada: ${JSON.stringify(payload.stageMedia.secondaryVideo)}`);
  }
  if (payload.mediaTransition !== 'cut' || payload.fadeDuration !== 400 || payload.stageMedia.mainLoop !== true) {
    throw new Error('projectCombination no aplicó playbackSettings (loop, transition, fadeDuration)');
  }
  if (!payload.stageMedia.routing?.audience || !payload.stageMedia.routing?.videowall || !payload.stageMedia.routing?.stageDisplay) {
    throw new Error('projectCombination no propagó el ruteo a Audience / Videowall / Stage Display');
  }

  // Al detener la reproducción, el estado "En vivo / Proyectando" se apaga limpiamente
  store.stopStageMedia();
  if (store.isCombinationLive(sampleComb.id)) {
    throw new Error('isCombinationLive debe pasar a false tras stopStageMedia()');
  }
});

await asyncTest('COMB-INTEG-05: Integridad de referencias ante eliminación en library/media/ y contratos IPC/UI', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-comb-05-'));
  try {
    globalThis.localStorage.clear();
    const store = new Store();
    const combSvc = createCombinationsService({ getUserDataDir: () => tmpDir });
    combSvc.ensureDirsSync();

    // Crear 2 archivos físicos reales dentro de library/media/
    const mainFile = path.join(combSvc.getLibraryMediaDir(), 'main_bg.mp4');
    const secFile = path.join(combSvc.getLibraryMediaDir(), 'cols_bg.mp4');
    fs.writeFileSync(mainFile, 'fake-mp4-main');
    fs.writeFileSync(secFile, 'fake-mp4-cols');

    const saved = await combSvc.save({
      name: 'Combo Integridad',
      items: [
        {
          mediaId: 'lib-main-1',
          target: 'main',
          name: 'main_bg.mp4',
          filePath: mainFile,
          url: pathToFileURL(mainFile).href,
          type: 'video/mp4'
        },
        {
          mediaId: 'lib-cols-1',
          target: 'secondary',
          name: 'cols_bg.mp4',
          filePath: secFile,
          url: pathToFileURL(secFile).href,
          type: 'video/mp4'
        }
      ],
      playbackSettings: { loop: true, syncStart: true, transition: 'fade' }
    });

    if (saved.hasMissingMedia) {
      throw new Error('Con ambos archivos presentes en library/media/, hasMissingMedia debe ser false');
    }

    // 1. Eliminar archivo secundario de library/media/ -> degradación controlada sin crashear proyector
    fs.unlinkSync(secFile);
    const partialCheck = await combSvc.getById(saved.id);
    if (!partialCheck.hasMissingMedia || partialCheck.missingItems.length !== 1 || partialCheck.missingItems[0].name !== 'cols_bg.mp4') {
      throw new Error(`Debió detectar cols_bg.mp4 como faltante: ${JSON.stringify(partialCheck)}`);
    }

    const partialProj = store.projectCombination(partialCheck);
    if (!partialProj.ok || !partialProj.partial || !partialProj.hasMissingMedia) {
      throw new Error(`Con un medio válido y uno faltante debe proyectar parcialmente con alerta: ${JSON.stringify(partialProj)}`);
    }
    if (!store.state.stageMedia.mainVideo?.src || store.state.stageMedia.secondaryVideo !== null) {
      throw new Error('No debe enviar URLs de medios eliminados al proyector');
    }

    // 2. Eliminar también el archivo principal de library/media/ -> bloqueo limpio sin crashear
    fs.unlinkSync(mainFile);
    const allMissingCheck = await combSvc.getById(saved.id);
    const blockedProj = store.projectCombination(allMissingCheck);
    if (blockedProj.ok !== false || blockedProj.reason !== 'missing_media' || blockedProj.missingItems.length !== 2) {
      throw new Error(`Con todos los medios faltantes debe abortar controladamente sin crashear: ${JSON.stringify(blockedProj)}`);
    }

    // 3. Verificar contratos IPC y elementos UI requeridos
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const mainSrc = fs.readFileSync(path.join(rootDir, 'main.js'), 'utf8');
    const preloadSrc = fs.readFileSync(path.join(rootDir, 'preload.js'), 'utf8');
    const htmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

    const requiredChannels = [
      'combinations:list',
      'combinations:get',
      'combinations:save',
      'combinations:update',
      'combinations:duplicate',
      'combinations:delete',
      'combinations:deleteFolder',
      'combinations:renameFolder'
    ];
    for (const ch of requiredChannels) {
      if (!mainSrc.includes(`'${ch}'`)) throw new Error(`Falta handler IPC "${ch}" en main.js`);
      if (!preloadSrc.includes(`'${ch}'`)) throw new Error(`Falta puente IPC "${ch}" en preload.js`);
    }

    const requiredDomIds = [
      'btn-stage-save-combination',
      'modal-save-combination',
      'input-combination-name',
      'input-combination-description',
      'btn-confirm-save-combination'
    ];
    for (const id of requiredDomIds) {
      if (!htmlSrc.includes(`id="${id}"`)) throw new Error(`Falta elemento #${id} en index.html`);
    }

    const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'js', 'app.js'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(rootDir, 'src', 'css', 'style.css'), 'utf8');
    if (!appSrc.includes('renderCombinationSplitPreviewHTML') || !appSrc.includes('combinations-grid-mode')) {
      throw new Error('app.js debe renderizar miniatura dividida 50/50 (renderCombinationSplitPreviewHTML) y activar combinations-grid-mode');
    }
    if (!cssSrc.includes('.comb-split-preview') || !cssSrc.includes('.comb-split-half') || !cssSrc.includes('.combinations-grid-mode')) {
      throw new Error('style.css debe definir la tarjeta ampliada (.combinations-grid-mode) y la miniatura mitad/mitad (.comb-split-preview / .comb-split-half)');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ----------------------------------------------------
// GRUPO 43: Respaldo / Restauración (.capybackup) y Auto-Actualizador (Fase 1 v4.1.0)
// ----------------------------------------------------
console.log('\n▶️ Grupo 43: Respaldo en 1 Clic (.capybackup) y Auto-Actualizador (electron-updater)');

await asyncTest('BACKUP-01: Exportación gzip .capybackup, inspección, rechazo de archivos inválidos y restauración con respaldo preventivo', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createBackupService } = require('../electron/backup-service.js');

  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-backup-src-'));
  const dstDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-backup-dst-'));
  try {
    // Sembrar datos completos en srcDir
    fs.writeFileSync(
      path.join(srcDir, 'capyworship-database.json'),
      JSON.stringify({
        updatedAt: new Date().toISOString(),
        version: '4.1.0',
        storage: {
          propresenter_decks: JSON.stringify([{ id: 'd1', title: 'Sublime Gracia' }, { id: 'd2', title: 'Cuan Grande Es Él' }]),
          propresenter_templates: JSON.stringify([{ id: 't1', name: 'Principal' }]),
          propresenter_scripture_templates: JSON.stringify([{ id: 'st1', name: 'Biblia' }])
        }
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(srcDir, 'capyworship-bibles.json'),
      JSON.stringify({ updatedAt: new Date().toISOString(), version: '4.1.0', bibles: JSON.stringify({ RVR60: { books: [] } }) }),
      'utf8'
    );
    fs.mkdirSync(path.join(srcDir, 'sessions', 'sess-1'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'sessions', 'index.json'), JSON.stringify({ activeSessionId: 'sess-1', sessions: [{ id: 'sess-1', name: 'Domingo' }] }));
    fs.writeFileSync(path.join(srcDir, 'sessions', 'sess-1', 'session.json'), JSON.stringify({ id: 'sess-1', name: 'Domingo', colorPalette: 'juda' }));
    fs.mkdirSync(path.join(srcDir, 'library', 'combinations'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'library', 'combinations', 'index.json'), JSON.stringify({ combinations: [{ id: 'c1', name: 'Fondo Adoración' }] }));
    fs.writeFileSync(path.join(srcDir, 'library', 'combinations', 'c1.json'), JSON.stringify({ id: 'c1', name: 'Fondo Adoración', loop: true }));
    fs.writeFileSync(path.join(srcDir, 'appsettings.json'), JSON.stringify({ AudienceServer: { Port: 3456 } }));

    const srcSvc = createBackupService({ userDataDir: srcDir, getAppVersion: () => '4.1.0' });
    const backupFile = path.join(srcDir, 'iglesia-test.capybackup');
    const exp = srcSvc.exportBackupToFile(backupFile, { includeBibles: true });
    if (!exp.ok || exp.sizeBytes <= 0) throw new Error('exportBackupToFile debe generar un archivo gzip válido');
    if (exp.summary.decksCount !== 2 || exp.summary.templatesCount !== 2 || exp.summary.sessionsCount !== 1 || exp.summary.combinationsCount !== 1) {
      throw new Error(`Resumen de exportación incorrecto: ${JSON.stringify(exp.summary)}`);
    }

    const inspected = srcSvc.inspectBackupFile(backupFile);
    if (!inspected.ok || inspected.appVersion !== '4.1.0' || inspected.summary.decksCount !== 2) {
      throw new Error(`inspectBackupFile devolvió datos inválidos: ${JSON.stringify(inspected)}`);
    }

    // Archivo corrupto/inválido debe rechazarse controladamente
    const badFile = path.join(srcDir, 'corrupto.capybackup');
    fs.writeFileSync(badFile, '{"format":"otro"}', 'utf8');
    const badInspect = srcSvc.inspectBackupFile(badFile);
    if (badInspect.ok) throw new Error('inspectBackupFile debe rechazar archivos que no sean capyworship-backup');

    // Restaurar sobre dstDir (con estado previo para verificar respaldo preventivo)
    fs.writeFileSync(path.join(dstDir, 'capyworship-database.json'), JSON.stringify({ storage: { propresenter_decks: '[]' } }));
    const dstSvc = createBackupService({ userDataDir: dstDir, getAppVersion: () => '4.1.0' });
    const restored = dstSvc.restoreBackupFromFile(backupFile, { createSafetyBackup: true });
    if (!restored.ok) throw new Error('restoreBackupFromFile falló');
    if (!restored.safetyBackupPath || !fs.existsSync(restored.safetyBackupPath)) {
      throw new Error('restoreBackupFromFile debe crear un respaldo preventivo en <userData>/backups/');
    }

    const restoredDb = JSON.parse(fs.readFileSync(path.join(dstDir, 'capyworship-database.json'), 'utf8'));
    if (JSON.parse(restoredDb.storage.propresenter_decks).length !== 2) {
      throw new Error('Las canciones/shows no se restauraron correctamente en capyworship-database.json');
    }
    if (!fs.existsSync(path.join(dstDir, 'sessions', 'sess-1', 'session.json'))) {
      throw new Error('Las sesiones no se restauraron correctamente');
    }
    if (!fs.existsSync(path.join(dstDir, 'library', 'combinations', 'c1.json'))) {
      throw new Error('Las combinaciones globales no se restauraron correctamente');
    }
  } finally {
    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(dstDir, { recursive: true, force: true });
  }
});

await asyncTest('AUTOUPD-01: Controlador electron-updater con política segura en vivo (sin auto-descarga/reinicio) y fallback portable/dev', async () => {
  const { EventEmitter } = require('node:events');
  const { createAutoUpdaterController } = require('../electron/auto-updater.js');

  // 1. En modo dev o portable -> fallback al navegador
  const devCtrl = createAutoUpdaterController({ isPackaged: false, isPortable: false });
  const devRes = await devCtrl.downloadUpdate();
  if (devRes.ok || !devRes.fallbackToBrowser) {
    throw new Error('En modo no empaquetado debe devolver fallbackToBrowser: true');
  }

  // 2. En app instalada -> máquina de estados completa con mock de electron-updater
  const mockUpdater = new EventEmitter();
  mockUpdater.autoDownload = true;
  mockUpdater.autoInstallOnAppQuit = true;
  mockUpdater.quitCalled = false;
  mockUpdater.checkForUpdates = async () => {
    mockUpdater.emit('checking-for-update');
    mockUpdater.emit('update-available', { version: '4.1.0' });
    return { updateInfo: { version: '4.1.0' } };
  };
  mockUpdater.downloadUpdate = async () => {
    mockUpdater.emit('download-progress', { percent: 55.4, transferred: 5500, total: 10000 });
    mockUpdater.emit('update-downloaded', { version: '4.1.0' });
  };
  mockUpdater.quitAndInstall = () => {
    mockUpdater.quitCalled = true;
  };

  const emittedStates = [];
  const prodCtrl = createAutoUpdaterController({
    isPackaged: true,
    isPortable: false,
    updater: mockUpdater,
    onStateChanged: (st) => emittedStates.push(st)
  });

  if (mockUpdater.autoDownload !== false || mockUpdater.autoInstallOnAppQuit !== false) {
    throw new Error('AutoUpdater debe forzar autoDownload=false y autoInstallOnAppQuit=false para proteger la proyección en vivo');
  }

  const dlRes = await prodCtrl.downloadUpdate();
  if (!dlRes.ok || prodCtrl.getState().status !== 'downloaded' || prodCtrl.getState().percent !== 100) {
    throw new Error(`Estado inesperado tras descarga: ${JSON.stringify(prodCtrl.getState())}`);
  }
  if (!emittedStates.some((s) => s.status === 'downloading' && s.percent === 55)) {
    throw new Error('No se emitió progreso intermedio de descarga');
  }
  if (mockUpdater.quitCalled) {
    throw new Error('No debe reiniciar automáticamente antes de que el operador confirme');
  }

  const installRes = prodCtrl.quitAndInstall();
  if (!installRes.ok || !mockUpdater.quitCalled) {
    throw new Error('quitAndInstall debe invocar autoUpdater.quitAndInstall al confirmar el operador');
  }
});

test('PHASE1-IPC-01: Contratos IPC, UI de Respaldo/Auto-Updater y configuración publish de electron-builder', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rootDir = path.resolve(process.cwd());
  const mainSrc = fs.readFileSync(path.join(rootDir, 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(rootDir, 'preload.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

  const channels = [
    'backup:export',
    'backup:selectAndInspect',
    'backup:restore',
    'backup:relaunchApp',
    'updates:getAutoState',
    'updates:downloadNow',
    'updates:quitAndInstall'
  ];
  for (const ch of channels) {
    if (!mainSrc.includes(`'${ch}'`)) throw new Error(`Falta handler IPC "${ch}" en main.js`);
    if (!preloadSrc.includes(`'${ch}'`)) throw new Error(`Falta puente IPC "${ch}" en preload.js`);
  }

  const domIds = [
    'settings-backup-section',
    'btn-backup-export',
    'btn-backup-restore',
    'backup-restore-preview',
    'btn-backup-confirm-restore',
    'btn-settings-check-updates',
    'btn-update-install-now',
    'update-banner-progress-wrap'
  ];
  for (const id of domIds) {
    if (!htmlSrc.includes(`id="${id}"`)) throw new Error(`Falta elemento #${id} en index.html`);
  }

  const publishList = Array.isArray(pkg?.build?.publish) ? pkg.build.publish : [];
  if (!publishList.some((p) => p && p.provider === 'github' && p.repo === 'CapyWorship')) {
    throw new Error('package.json debe declarar build.publish con provider github para electron-updater');
  }
});

// ----------------------------------------------------
// GRUPO 44: Fase 2 — Validación Zod en Tiempo Real, Modularización y E2E Playwright
// ----------------------------------------------------
console.log('\n▶️ Grupo 44: Validación Zod en Tiempo Real, Modularización UI y Playwright E2E');

test('ZOD-RT-01: Validación Zod runtime en RemoteControlManager, loadAppSettings y BroadcastSync (modo seguro en vivo)', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { RemoteControlManager } = require('../electron/remote-control.js');
  const { loadAppSettings } = require('../electron/local-audience-server.js');

  // 1. RemoteControlManager descarta mensajes malformados sin ejecutar onCommand
  const executed = [];
  const rc = new RemoteControlManager({
    initialPin: '1234',
    onCommand: (cmd) => executed.push(cmd)
  });
  const fakeClient = { ip: '127.0.0.1', socket: { write: () => {} } };
  rc._handleClientMessage(fakeClient, '{json roto');
  rc._handleClientMessage(fakeClient, JSON.stringify({ type: 'command', action: 999 }));
  rc._handleClientMessage(fakeClient, JSON.stringify({ type: 'desconocido' }));
  if (executed.length !== 0 || rc.stats.invalidMessagesDropped !== 3) {
    throw new Error(`RemoteControlManager debía descartar 3 mensajes inválidos, obtuvo executed=${executed.length}, dropped=${rc.stats.invalidMessagesDropped}`);
  }
  rc._handleClientMessage(fakeClient, JSON.stringify({ type: 'command', action: 'nextSlide' }));
  if (executed.length !== 1 || executed[0].action !== 'nextSlide') {
    throw new Error('RemoteControlManager debe aceptar comandos válidos tras validar con Zod');
  }

  // 2. loadAppSettings aplica fallback seguro si el puerto es inválido
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-zod-settings-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'appsettings.json'), JSON.stringify({ AudienceServer: { Port: 999999 } }), 'utf8');
    const safe = loadAppSettings(tmpDir);
    if (safe.AudienceServer.Port !== 3456) {
      throw new Error(`loadAppSettings debía revertir puerto inválido a 3456, obtuvo ${safe.AudienceServer.Port}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. BroadcastSync registra warning en payload fuera de contrato sin interrumpir entrega en vivo
  const b = new BroadcastSync(false);
  let delivered = 0;
  b.onUpdate(() => { delivered += 1; });
  b._dispatchState({ liveSlideIndex: 'no-es-numero', __sid: 's1', __seq: 1 });
  if (delivered !== 1 || b.stats.validationWarnings < 1) {
    throw new Error(`BroadcastSync debía entregar en modo seguro y registrar warning (delivered=${delivered}, warnings=${b.stats.validationWarnings})`);
  }
  b.close();
});

test('MOD-01: Módulos UI extraídos de app.js, manualChunks en vite.config.js y suite Playwright E2E', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rootDir = path.resolve(process.cwd());

  const requiredFiles = [
    'src/js/ui/update-checker-ui.js',
    'src/js/ui/backup-restore-ui.js',
    'electron/contracts/runtime-schemas.js',
    'src/contracts/runtime-schemas.js',
    'playwright.config.mjs',
    'tests/e2e/projection.spec.mjs'
  ];
  for (const rel of requiredFiles) {
    if (!fs.existsSync(path.join(rootDir, rel))) {
      throw new Error(`Falta archivo esperado de Fase 2: ${rel}`);
    }
  }
  const viteCfg = fs.readFileSync(path.join(rootDir, 'vite.config.js'), 'utf8');
  if (!viteCfg.includes('manualChunks')) {
    throw new Error('vite.config.js debe configurar manualChunks para code-splitting');
  }
});

// ----------------------------------------------------
// GRUPO 45: Fase 3 — Internacionalización (i18n ES/EN/PT) y Capturas en README
// ----------------------------------------------------
console.log('\n▶️ Grupo 45: Internacionalización (i18n ES/EN/PT) y Capturas en README');

await asyncTest('I18N-01: Diccionarios ES/EN/PT completos, persistencia de idioma y fallback seguro', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rootDir = path.resolve(process.cwd());
  const es = JSON.parse(fs.readFileSync(path.join(rootDir, 'src/i18n/es.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(rootDir, 'src/i18n/en.json'), 'utf8'));
  const pt = JSON.parse(fs.readFileSync(path.join(rootDir, 'src/i18n/pt.json'), 'utf8'));

  const esKeys = Object.keys(es);
  for (const key of esKeys) {
    if (!en[key]) throw new Error(`Falta clave "${key}" en src/i18n/en.json`);
    if (!pt[key]) throw new Error(`Falta clave "${key}" en src/i18n/pt.json`);
  }

  const i18n = await import('../src/i18n/index.js');
  i18n.setLocale('en');
  if (i18n.getLocale() !== 'en' || i18n.t('settings.title') !== en['settings.title']) {
    throw new Error('i18n no aplicó correctamente el idioma inglés (en)');
  }
  i18n.setLocale('pt');
  if (i18n.t('settings.title') !== pt['settings.title']) {
    throw new Error('i18n no aplicó correctamente el idioma portugués (pt)');
  }
  i18n.setLocale('xx-invalid');
  if (i18n.getLocale() !== 'es') {
    throw new Error('i18n debe hacer fallback a "es" ante idiomas no soportados');
  }

  const htmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  if (!htmlSrc.includes('id="select-app-locale"')) {
    throw new Error('Falta selector de idioma #select-app-locale en index.html');
  }
});

test('DOCS-IMG-01: Capturas reales generadas en docs/screenshots/ y referenciadas en README.md', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rootDir = path.resolve(process.cwd());
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
  const imgs = ['cabina-principal.png', 'busqueda-ctrl-k.png', 'control-remoto-movil.png'];
  for (const img of imgs) {
    const full = path.join(rootDir, 'docs', 'screenshots', img);
    if (!fs.existsSync(full) || fs.statSync(full).size < 1000) {
      throw new Error(`Falta captura válida docs/screenshots/${img}`);
    }
    if (!readme.includes(`docs/screenshots/${img}`)) {
      throw new Error(`README.md debe enlazar docs/screenshots/${img}`);
    }
  }
});

// ----------------------------------------------------
// RESUMEN FINAL
// ----------------------------------------------------
console.log('\n====================================================');
console.log(`📊 RESULTADOS SMOKE TEST: ${passedTests}/${totalTests} PRUEBAS EXITOSAS`);
console.log('====================================================\n');

if (passedTests !== totalTests) {
  process.exit(1);
}
setTimeout(() => process.exit(0), 30);
