# 📝 Changelog — CapyWorship

Fuente oficial de historial de versiones, novedades, mejoras y correcciones de **CapyWorship** (*MULTIMEDIOS • Tech for the Kingdom*).

---

## ✨ Versión 4.2.0 (Modularización UI, Zod Runtime, Playwright E2E, i18n ES/EN/PT, Capturas y Ajustes por Pestañas) — *31 de Diciembre, 2026*

Esta actualización menor (**v4.2.0**) completa las **Fases 2 y 3 del Roadmap** junto con un rediseño de UX del modal de Ajustes en 3 pestañas limpias.

### 🚀 Novedades Incluidas

#### 🎛️ UX de Ajustes por Pestañas y Sección Acerca de (`index.html`, `src/css/style.css`, `src/js/ui/settings-tabs-ui.js`)
- **General y Acerca de:** Tarjeta *About* con isotipo, versión dinámica, licencia MIT, botón **Buscar actualizaciones** y selector de **Perfil de Operación (Modo Lite / Modo Pro)**.
- **Control Remoto y Red:** Agrupa **Audiencia Normal en Red Local (LAN)** y **Control Remoto (QR + PIN)**; al abrir desde *Menú → Control Remoto* navega directo a esta pestaña.
- **Idioma y Respaldo:** Reúne el selector de idioma (**ES / EN / PT**) y **Respaldo y Migración en 1 Clic (`.capybackup`)**.

#### 🌍 Internacionalización (`src/i18n/`) y Galería Visual en README (`docs/screenshots/`)
- **Multi-idioma en tiempo real (`ES / EN / PT`):** Motor liviano `src/i18n/index.js` con diccionarios `es.json`, `en.json` y `pt.json`, persistencia local y fallback seguro a español.
- **Capturas automatizadas (`scripts/capture-screenshots.mjs`):** Capturas reales de cabina principal, búsqueda global `Ctrl+K` y Control Remoto móvil integradas en `README.md`.

#### 🏗️ Modularización UI, Code-Splitting, Zod en Tiempo Real y Playwright E2E
- **Code-Splitting en Vite (`vite.config.js`) + Módulos UI (`src/js/ui/`):** Extracción de `update-checker-ui.js`, `backup-restore-ui.js` y `settings-tabs-ui.js` más `manualChunks`, reduciendo el bundle principal de `554 kB` a **`393 kB`** (sin warnings de >500 kB).
- **Validación Zod en Tiempo de Ejecución (`electron/contracts/runtime-schemas.js`, `src/contracts/runtime-schemas.js`):** Validación `safeParse` en `RemoteControlManager`, `loadAppSettings` y `BroadcastSync` sin interrumpir jamás la proyección en vivo.
- **Suite E2E Real con Playwright (`playwright.config.mjs`, `tests/e2e/projection.spec.mjs`, `.github/workflows/ci.yml`):** Pruebas reales en Chromium para arranque de cabina, `Ctrl+K`, sincronización multipantalla (`index.html` → `audience.html` + `videowall.html`), `F2` Clear Text, `Escape` Blackout y vista móvil `remote.html`.

### 🧪 Verificación
- Suite ampliada a **151 pruebas de humo** (**Grupos 44 y 45**: `ZOD-RT-01`, `MOD-01`, `I18N-01`, `DOCS-IMG-01`), **3/3 pruebas Playwright E2E** en Chromium, **ESLint** sin errores, `tsc --noEmit` limpio y compilación firmada de **Electron** (`CapyWorship Setup 4.2.0.exe` y ejecutable portable) verificada.

---

## ✨ Versión 4.1.0 (Respaldo / Migración en 1 Clic `.capybackup` y Auto-Actualizador `electron-updater`) — *31 de Diciembre, 2026*

Esta actualización menor (**v4.1.0**) completa la **Fase 1 del Roadmap**, incorporando respaldo y restauración integral de la biblioteca de la iglesia en un único archivo `.capybackup` y actualización automática en 1 clic desde GitHub Releases sin interrumpir la proyección en vivo.

### 🚀 Novedades Incluidas

#### 💾 Respaldo y Restauración en 1 Clic (`.capybackup`) (`electron/backup-service.js`, `main.js`, `preload.js`, `index.html`, `src/js/app.js`)
- **Exportación Integral Comprimida (`gzip`):** Empaqueta en un único archivo `.capybackup` las canciones/shows, plantillas (canciones y escrituras), sesiones y carpetas virtuales, combinaciones de video guardadas (`library/combinations/`), ajustes de `userData` y opcionalmente las Biblias descargadas.
- **Restauración Segura con Vista Previa y Respaldo Preventivo:** Al elegir un `.capybackup`, valida el formato y muestra un resumen del contenido (versión, fecha y conteos) antes de confirmar. Al restaurar, guarda automáticamente un respaldo preventivo en `<userData>/backups/pre-restore-<fecha>.capybackup`, sincroniza disco + `localStorage` y reinicia CapyWorship limpiamente.

#### 🔄 Actualización Automática en 1 Clic (`electron/auto-updater.js`, `package.json`, `index.html`, `src/js/app.js`)
- **Política Segura para Cabina en Vivo:** Integración de `electron-updater` con `autoDownload = false` y `autoInstallOnAppQuit = false` para garantizar que jamás descargue ni reinicie la app durante un culto sin acción explícita del operador.
- **Progreso en Vivo e Instalación Controlada:** El banner de actualización incorpora el botón **Descargar e instalar** con barra de progreso (`0%`–`100%`) y cambio a **Reiniciar e instalar** al terminar, con fallback automático a GitHub Releases en versiones portables y botón **Buscar actualizaciones** en Ajustes.

#### 🛡️ Contratos Zod y Hoja de Ruta (`src/contracts/ipc-and-sync.ts`, `docs/ROADMAP.md`)
- Nuevos esquemas `BackupEnvelopeSchema` y `AutoUpdateStateSchema` verificados con `npm run typecheck`, más el documento vivo `docs/ROADMAP.md`.

### 🧪 Verificación
- Suite ampliada a **147 pruebas automatizadas** (nuevo **Grupo 43**: `BACKUP-01`, `AUTOUPD-01` y `PHASE1-IPC-01`), **ESLint** sin errores, `tsc --noEmit` limpio y compilación firmada de **Electron** (`CapyWorship Setup 4.1.0.exe` y ejecutable portable) verificada.

---

## ✨ Versión 4.0.0 (Lanzamiento Mayor: CI/CD Multiplataforma, Higiene del Repositorio, Documentación Unificada y Base TypeScript/Zod) — *30 de Diciembre, 2026*

Este lanzamiento mayor (**v4.0.0**) consolida todas las capacidades de la serie `v3.x` (Combinaciones de Video guardables con carpeta virtual global, Sesiones aisladas + 12 Temas, Control Remoto PIN/QR con preview PPT/PDF, Avisos Rápidos, Búsqueda Global `Ctrl+K`, Firewall automático NSIS y aviso de actualizaciones) sobre una arquitectura de repositorio limpia, distribución multiplataforma automatizada y contratos tipados.

### 🚀 Novedades Incluidas

#### 🧰 Higiene del Repositorio y Documentación Unificada
- **Repositorio Limpio:** Eliminación definitiva de `node_modules/` y `dist/` del seguimiento de Git, incorporación de `LICENSE` (MIT) y `.gitignore` ampliado para artefactos multiplataforma y overrides locales.
- **Documentación Centralizada en `docs/`:** `CHANGELOG.md` pasa a ser la única fuente oficial de verdad, con `README.md` y `docs/MANUAL_DE_USUARIO.md` actualizados y reorganización de `docs/REQUERIMIENTOS_FUNCIONALES.md` y `docs/SMOKE_TEST.md`.
- **Configuración Segura (`appsettings.example.json`):** Plantilla documentada para iglesias y soporte de overrides locales en `appsettings.local.json` (ignorado por Git) desde `electron/local-audience-server.js`.

#### 🚀 Distribución Multiplataforma y CI/CD en GitHub Actions
- **CI Automático (`.github/workflows/ci.yml`):** Ejecuta `npm test`, `npm run typecheck` y `npm run build` en cada push a `main` y Pull Request.
- **Releases Automatizados (`.github/workflows/release.yml`):** Al publicar un tag `v*.*.*`, valida la suite completa, extrae notas desde `CHANGELOG.md` (`scripts/generate-release-notes.mjs`), genera `MANUAL_DE_USUARIO.pdf`, compila instaladores para **Windows** (`.exe` NSIS + portable), **macOS** (`.dmg` + `.zip`) y **Linux** (`.AppImage`), y publica el Release en GitHub.

#### 🛡️ Base Progresiva TypeScript + Zod (`src/contracts/ipc-and-sync.ts`, `tsconfig.json`)
- Contratos tipados y validadores con **Zod** para payloads de proyección (`ProjectionPayloadSchema`), mensajes de `BroadcastChannel`/IPC/SSE (`BroadcastMessageSchema`), comandos/snapshots del Control Remoto WebSocket (`RemoteCommandSchema`, `RemoteSnapshotSchema`) y configuración (`AppSettingsSchema`), verificados mediante `npm run typecheck`.

### 🧪 Verificación
- **144/144** pruebas automatizadas exitosas, **ESLint** sin errores, `tsc --noEmit` limpio, extracción de `npm run release:notes` verificada y compilación firmada de **Electron** (`CapyWorship Setup 4.0.0.exe` y ejecutable portable) completada.

---

## ✨ Versión 3.10.0 (Combinaciones de Video Guardables y Carpeta Virtual Global) — *30 de Diciembre, 2026*

Esta actualización menor (**v3.10.0**) incorpora el guardado persistente de **Combinaciones de Video** en almacenamiento global (`library/combinations/`), una **carpeta virtual global de sistema** común a todas las sesiones y tarjetas compactas con miniatura dividida 50/50 para proyectar en un clic desde la pantalla **Show**.

### 🚀 Novedades Incluidas

#### 🧩 Guardado de Combinaciones de Video (`electron/combinations-service.js`, `src/js/combinations-store.js`, `index.html`, `src/js/app.js`, `src/js/state.js`)
- **Acción Primaria "Guardar combinación" (`#btn-stage-save-combination`):** Disponible en la barra superior de la sección **Combinación** junto con el modal compacto `#modal-save-combination` (Nombre obligatorio con deduplicación automática y Descripción/Etiqueta opcional).
- **Almacenamiento Global Desacoplado:** Cada combinación (`VideoCombination`) se guarda en `<userData>/library/combinations/<id>.json` + `index.json`, independiente de `sessions/<session-id>/`, con **Loop siempre activo** (`loop: true`) y confirmación visual inmediata (*"Combinación '[Nombre]' guardada"*).

#### 🗂️ Carpeta Virtual Global de Sistema (`SYSTEM_COMBINATIONS_FOLDER` — `electron/sessions-service.js`, `src/js/sessions-store.js`, `main.js`, `preload.js`)
- **Visibilidad Cross-Session:** La carpeta fija **Combinaciones** (`id: 'system-combinations'`, `scope: 'global'`, `isSystem: true`, badge `GLOBAL`) aparece automáticamente en todas las sesiones dentro de **Media** y **Sesión** en la pantalla **Show** (sin mezclar videos en la pestaña de textos *Shows*).
- **Protección de Sistema:** Bloqueada contra eliminación, renombrado o movimiento tanto en la interfaz como en stores y handlers IPC (`combinations:deleteFolder`, `combinations:renameFolder`, `sessions:deleteFolder`, `sessions:renameFolder`), manteniéndose intacta al borrar o cambiar de sesión.
- **Gestión Individual de Ítems:** Cada combinación guardada puede proyectarse en 1 clic, previsualizarse/cargarse en **Combinación**, duplicarse, renombrarse o eliminarse individualmente.

#### 🖼️ Tarjetas con Miniatura Dividida 50/50 y Control de Integridad (`src/css/style.css`, `src/js/app.js`, `audience.html`, `videowall.html`, `stage.html`)
- **Preview Mitad y Mitad (`P` / `C`):** Tarjetas compactas y ampliadas con miniatura dividida al 50% entre el recurso **P** (Principal) y **C** (Columnas), mostrando miniaturas reales desde `MediaCache` y el nombre de cada archivo sobre su mitad, además del estado activo **En vivo** al proyectar.
- **Manejo Seguro de Medios Faltantes:** Si un video referenciado se elimina de `library/media/` o del disco, la UI muestra la alerta controlada **Faltante** sin crashear el proyector.

#### 🧰 Higiene del Repositorio, Documentación, CI/CD Multiplataforma y Base TypeScript/Zod
- **Higiene Git y Licencia:** Eliminación de `node_modules/` y `dist/` del seguimiento de Git, incorporación de `LICENSE` (MIT) y consolidación de la documentación en `docs/` con `CHANGELOG.md` como única fuente oficial.
- **Documentación y Automatización:** Actualización de `README.md` y `docs/MANUAL_DE_USUARIO.md` a `v3.10.0`, plantilla `appsettings.example.json` con soporte para overrides locales (`appsettings.local.json`) y extractor automático `scripts/generate-release-notes.mjs`.
- **GitHub Actions CI/CD y Releases Multiplataforma:** Workflows `.github/workflows/ci.yml` y `.github/workflows/release.yml` para pruebas automáticas, generación de `MANUAL_DE_USUARIO.pdf` y compilación de instaladores para Windows (`.exe` NSIS/portable), macOS (`.dmg`/`.zip`) y Linux (`.AppImage`).
- **Base Progresiva TypeScript + Zod:** Contratos tipados y validadores en `src/contracts/ipc-and-sync.ts` (`tsconfig.json` + `npm run typecheck`).

### 🧪 Verificación
- Suite ampliada a **144 pruebas automatizadas** (nuevo **Grupo 42**: `COMB-SAVE-01`, `COMB-SESS-02`, `COMB-PROT-03`, `COMB-SHOWS-04` y `COMB-INTEG-05`), **ESLint** sin errores, `tsc --noEmit` limpio y compilación completa de **Electron** (`CapyWorship Setup 3.10.0.exe` y ejecutable portable) verificada.

---

## 🛠️ Versión 3.9.1 (Envío Individual por Pantalla en Combinación y Rehidratación de Medios por Sesión) — *24 de Diciembre, 2026*

Esta actualización de parche (**v3.9.1**) incorpora el envío independiente de fondos en **Combinación** (solo Principal o solo Columnas sin cortar la otra pantalla) y corrige la rehidratación de medios guardados al reiniciar la aplicación.

### 🚀 Mejoras y Correcciones Incluidas

#### 🎛️ Envío Individual por Pantalla en Combinación (`index.html`, `src/css/style.css`, `src/js/app.js`, `src/js/state.js`, `audience.html`, `videowall.html`)
- **Botones Dedicados en Cada Salida:** Nuevos botones **Enviar Principal** (`#btn-stage-send-main`) en Salida 1 y **Enviar Columnas** (`#btn-stage-send-secondary`) en Salida 2, manteniendo **Enviar a pantallas** para disparar ambos fondos sincronizados juntos.
- **Continuidad Sin Cortes ni Pantallas Negras:** Cambiar solo Principal conserva Columnas sin reiniciar (`secondaryPlayInstanceId`), y cambiar solo Columnas conserva Principal sin reiniciar (`playInstanceId`). Además, si venís desde **Shows** con un fondo activo y enviás una sola salida en Combinación, la otra salida hereda automáticamente el fondo actual sin irse a negro ni parpadear.

#### 🔁 Rehidratación de Medios Guardados entre Reinicios (`src/js/state.js`)
- `applySessionMediaState()` ahora invoca `rehydrateMediaBlobs()` para restaurar desde `MediaCache` (IndexedDB) cualquier medio con URL `blob:` guardada al reabrir la app o cambiar de sesión, garantizando que todos los videos guardados reproduzcan de inmediato en **Shows** y **Combinación**.

### 🧪 Verificación
- Suite ampliada a **139 pruebas automatizadas** (nuevo test `STAGE-SINGLE-01`), **ESLint** sin errores y compilación firmada de **Electron** (`CapyWorship Setup 3.9.1.exe` y ejecutable portable) verificada.

---

## ✨ Versión 3.9.0 (Aviso Discreto de Nueva Versión vía GitHub Releases) — *23 de Diciembre, 2026*

Esta actualización menor (**v3.9.0**) agrega verificación automática y silenciosa de nuevas versiones publicadas en **GitHub Releases** (`lmbaladovidal/CapyWorship`), avisando en cabina sin interrumpir la operación en vivo ni afectar el arranque sin conexión.

### 🚀 Novedades Incluidas

#### 🔔 Aviso de Nueva Versión (`electron/update-checker.js`, `main.js`, `preload.js`, `index.html`, `src/css/style.css`, `src/js/app.js`)
- **Chequeo Silencioso en Segundo Plano:** 7 segundos después de iniciar la app, consulta `releases/latest` con `User-Agent: CapyWorship/<version>` y timeout de 5 segundos, comparando `tag_name` contra `app.getVersion()` mediante comparación semántica (**semver**).
- **Notificación No Intrusiva en Cabina:** Cuando existe una versión superior no omitida, muestra un badge discreto en la barra superior (`#btn-update-available-badge`) y un banner flotante no bloqueante (`#update-available-banner`) con **"Ver novedades / Descargar"** (abre GitHub en navegador externo mediante `shell.openExternal`) y **"Omitir esta versión"**.
- **Persistencia y Resiliencia:** Guarda `skippedVersion` y el timestamp del último chequeo en `userData/update-checker.json` con caché de 12 horas para respetar rate-limits (`HTTP 403/429`). Sin internet o ante timeout, falla silenciosamente con solo log local.

### 🧪 Verificación
- Suite ampliada a **138 pruebas automatizadas** (nuevo **Grupo 41**: `UPD-01`, `UPD-02`, `UPD-03`), **ESLint** sin errores y compilación firmada de **Electron** (`CapyWorship Setup 3.9.0.exe` y ejecutable portable) verificada.

---

## 🛠️ Versión 3.8.1 (Barra Superior Ordenada, Preview PPT/PDF en Control Remoto y Mejoras de Red Local) — *23 de Diciembre, 2026*

Esta actualización de parche (**v3.8.1**) refina la barra superior de cabina con menús desplegables dedicados, suma vista previa de diapositivas PPT/PDF en el Control Remoto móvil y mejora la confiabilidad de conexión en red local.

### 🚀 Mejoras y Correcciones Incluidas

#### 🎛️ Barra Superior Reorganizada y Avisos Simplificados (`index.html`, `src/css/style.css`, `src/js/app.js`)
- **Dropdown de Monitores (`#monitors-dropdown-container`):** Agrupa la asignación de monitores de Audiencia, Columnas (Videowall), modo de imagen de Columnas y acceso a Stage Display. A su derecha quedan los botones directos **Audiencia** y **Encender Columnas**.
- **Menú Unificado de Herramientas (`#topbar-tools-container`):** Consolida **Avisos / Alertas**, **Control Remoto (QR / PIN)**, **Fondo Alpha** y **Ajustes de CapyWorship** en un solo desplegable con indicador visual de estado activo, eliminando superposiciones.
- **Modal de Avisos más limpio (`#modal-quick-alert`):** Se retiró la sección de presets rápidos y se corrigió el estilo de las barras deslizantes de opacidad (`100%`) y tamaño de fuente (`48px`) para que el deslizador llegue exactamente hasta el extremo derecho.

#### 📱 Preview de Diapositivas PPT/PDF en Control Remoto (`electron/remote-control.js`, `remote.html`)
- El snapshot WebSocket ahora envía las URLs livianas (`/local-media/<token>`) de `liveSlideImage` y `nextSlideImage` (sin Base64 ni carga extra de CPU).
- La vista móvil `/remote` muestra la diapositiva proyectada en **EN PANTALLA**, una miniatura `88×50` en **SIGUIENTE** y precarga la próxima filmina en caché para una transición instantánea.

#### 🌐 Red Local y mDNS (`electron/mdns-responder.js`, `src/js/app.js`)
- El código QR de Control Remoto prioriza ahora la **IP directa de red local** (compatible con el 100% de celulares, routers y configuraciones con DNS Privado), manteniendo `capyworship.local` como alternativa.
- El respondedor mDNS ahora cumple RFC 6762 §6.7 en respuestas *legacy unicast* (`QDCOUNT = 1`), anuncia en todas las interfaces IPv4 activas y re-anuncia cada 60 segundos.

### 🧪 Verificación
- **ESLint** sin errores, **135/135** pruebas automatizadas exitosas y compilación completa de **Electron** (`CapyWorship Setup 3.8.1.exe` y ejecutable portable) verificada.

---

## ✨ Versión 3.8.0 (Avisos / Alertas Rápidas, Búsqueda Global `Ctrl+K` y Reordenamiento Drag & Drop en Projects) — *23 de Diciembre, 2026*

Esta actualización menor (**v3.8.0**) incorpora tres herramientas clave para agilidad en cabina en vivo: **Avisos / Alertas Rápidas** sobre la proyección sin interrumpir el video ni las letras, **Búsqueda Rápida Global (`Ctrl+K`)** con parser de citas bíblicas y búsqueda por frase de letra, y **reordenamiento Drag & Drop** de canciones en la barra lateral de **Projects**.

### 🚀 Novedades Incluidas

#### 📣 Avisos / Alertas Rápidas sobre la Proyección (`src/js/alert-overlay.js`, `src/js/state.js`, `audience.html`, `videowall.html`)
- **Capa Independiente (`z-index: 90`):** Renderiza avisos discretos (`activeAlert`) con animación `fade + slide` sobre **Audiencia**, **Videowall** (configurable) y el monitor del operador sin provocar re-render del video de fondo.
- **Panel Rápido en Cabina (`#btn-quick-alert` / `#modal-quick-alert`):** Presets editables (**Kids**, **Estacionamiento** + personalizados), selector de duración (`15s`, `20s`, `30s`, `Manual`), posición persistente (4 esquinas o banner inferior), opacidad, tamaño de fuente, cuenta regresiva en vivo y botón **Clear Alert**.
- **Comportamiento Seguro en Vivo:** `Clear Text` y los cambios de diapositiva no ocultan la alerta activa; solo **Blackout**, **Clear Alert** o el vencimiento del timer la retiran. Disparar una segunda alerta reemplaza limpiamente el temporizador anterior.

#### ⌨️ Búsqueda Rápida Global (`Ctrl + K` / `Cmd + K`) (`src/js/command-palette-search.js`, `index.html`, `src/js/app.js`)
- **Búsqueda Unificada Agrupada:** Busca en tiempo real (debounce de 70 ms) sobre **Biblia**, **Canciones y Shows** (título y frases internas de letra sin tildes/ñ), **Medios de la Sesión** (biblioteca + `local_media/`) y **Plantillas**.
- **Parser Dedicado de Citas Bíblicas:** Resuelve abreviaturas y rangos como `jn 3 16`, `juan 3:16` o `1 cor 13:4-7` directamente contra la Biblia local.
- **Navegación 100% Teclado:** `↑`/`↓` para moverse, `Enter` para cargar en cabina (preview), `Shift + Enter` para proyectar en vivo y `Esc` para cerrar restaurando el foco previo.

#### 🔀 Reordenamiento Drag & Drop en Projects (`src/js/state.js`, `src/js/app.js`, `src/css/style.css`)
- Arrastrar y soltar cualquier canción o show en la barra lateral de **Projects** reordena `projectDeckIds` con guía visual superior/inferior, persistiendo el orden en disco y sincronizándolo con el Control Remoto sin interferir con el drag & drop de fondos multimedia.

### 🧪 Verificación
- Suite ampliada a **135 pruebas automatizadas** (nuevos **Grupos 39 y 40**: `ALERT-01`, `ALERT-02`, `CMDPAL-01`, `CMDPAL-02`, `CMDPAL-03` y `PROJ-REORDER-01`), `eslint` limpio y empaquetado de producción con Electron verificado.

---

## 🛠️ Versión 3.7.1 (Reglas Automáticas de Firewall en Instalador NSIS para LAN y Control Remoto) — *23 de Diciembre, 2026*

Esta actualización de parche (**v3.7.1**) configura automáticamente las reglas entrantes del **Firewall de Windows** durante la instalación para que el **Control Remoto (`capyworship.local:3456/remote`)** y la **Audiencia en Red Local** funcionen de inmediato desde celulares y tablets incluso en redes configuradas como Públicas.

### 🚀 Mejoras Incluidas
- **Instalador NSIS con Reglas de Firewall (`build/installer.nsh`, `package.json`):**
  - Al instalar CapyWorship (con elevación UAC habilitada), se crean automáticamente las reglas `CapyWorship LAN (TCP 3456)` y `CapyWorship mDNS (UDP 5353)` en todos los perfiles (`profile=any`), reemplazando duplicados en actualizaciones.
  - Al desinstalar, ambas reglas se eliminan limpiamente del Firewall de Windows.

---

## ✨ Versión 3.7.0 (Control Remoto en Red Local `capyworship.local/remote` con PIN, QR Offline y WebSocket) — *22 de Diciembre, 2026*

Esta actualización menor (**v3.7.0**) incorpora el módulo de **Control Remoto en Red Local** para operar la proyección en vivo desde cualquier celular o tablet conectado al Wi-Fi de la iglesia, sin instalar apps adicionales ni depender de internet.

### 🚀 Novedades Incluidas

#### 📱 Control Remoto Web Mobile-First (`remote.html`, `electron/remote-control.js`, `electron/local-audience-server.js`)
- **Acceso Directo desde LAN / mDNS:** Disponible en `http://capyworship.local:<PUERTO>/remote` (y respaldo por IP LAN) sobre el servidor HTTP existente en Modo Pro.
- **Autenticación por PIN de 4 Dígitos y Seguridad:**
  - PIN aleatorio generado al iniciar sesión (o personalizable desde **Ajustes**), validado mediante `POST /api/remote/auth`.
  - Rate-limiting por IP (**máx. 5 intentos por minuto**, devolviendo `429 Too Many Requests`) y tokens efímeros exclusivamente en memoria (sin persistencia en disco).
- **WebSocket Nativo (RFC 6455) en Tiempo Real (`/ws/remote`):**
  - Sincronización inmediata del texto en pantalla, preview del siguiente slide, temporizador del Stage Display y lista de ítems de la sesión actual.
  - Controles táctiles grandes (**Anterior**, **Siguiente**, **Clear Text**, **Blackout**) y selector rápido de canciones/sermones/versículos, ejecutados sin robar el foco de la ventana principal de cabina.
  - Reconexión automática con **exponential backoff** (`0.5s → 8s`) al bloquear la pantalla o cambiar de punto de acceso Wi-Fi.
- **Panel de Cabina con Código QR Offline (`src/js/qr-svg.js`, `index.html`, `src/js/app.js`):**
  - Botón de acceso rápido en la barra superior (`#btn-quick-remote` con indicador de dispositivos conectados) y tarjeta **Control Remoto en Red Local** en **Ajustes** con código QR SVG 100% offline, PIN visible, **Regenerar PIN**, **Fijar PIN** y **Desconectar todos**.

### 🧪 Verificación
- Suite ampliada a **129 pruebas automatizadas** (nuevo **Grupo 38**: `REMOTE-01`, `REMOTE-02` y `REMOTE-03`), `eslint` limpio y empaquetado de producción con Electron verificado.

---

## 🛠️ Versión 3.6.1 (Ajuste de Ventana Maximizada, Vúmetro Real por RMS y Mejora de Preview ON/OFF) — *20 de Diciembre, 2026*

Esta actualización de parche (**v3.6.1**) corrige el desborde horizontal al maximizar la ventana de escritorio, reemplaza la estimación del vúmetro por medición real de señal de audio (evitando barras falsas en videos sin sonido) y mejora el indicador visual del botón **Preview ON/OFF**.

### 🚀 Correcciones y Mejoras Incluidas
- **Ajuste Exacto al Maximizar en Escritorio (`src/css/style.css`):**
  - Se fijó `grid-template-columns: minmax(0, 1fr)` en `#app`, se unificó la altura de `.top-header` a `54px` y se agregaron breakpoints responsive (`<= 1620px`, `<= 1380px`, `<= 1180px`) para que todos los controles, paneles y barras quepan completos dentro de la pantalla al maximizar (incluyendo escalas Windows 125% y 150%).
- **Vúmetro Real por Amplitud RMS (`src/js/vu-meter.js`, `src/js/app.js`):**
  - El vúmetro del monitor (`#monitor-vu-meter`) ahora mide la amplitud PCM real mediante Web Audio `AnalyserNode` pre-fader (con `GainNode` independiente para controlar la salida del operador).
  - Si un video no posee pista de audio o su pista está en silencio (`RMS < 0.002`), el vúmetro permanece en **0% (sin señal)**.
- **Indicador Mejorado de `Preview ON / OFF` (`index.html`, `src/js/app.js`, `src/css/style.css`):**
  - Estado visual diferenciado para `Preview OFF` y badge `PREVIEW OFF • AHORRO GPU` sobre el monitor del operador cuando el preview está pausado con Audiencia abierta.

### 🧪 Verificación
- Suite ampliada a **126 pruebas automatizadas** (nuevas pruebas `VU-01` y `LAYOUT-01`), `eslint` limpio y empaquetado de producción con Electron verificado.

---

## ✨ Versión 3.6.0 (Sesiones / Workspaces Aislados por Operador y 12 Temas "Las 12 Tribus") — *17 de Diciembre, 2026*

Esta actualización menor (**v3.6.0**) introduce el sistema de **Sesiones (Workspaces)** para aislar la biblioteca de medios, carpetas y tema visual de cada operador o culto sin duplicar la biblioteca global de canciones, plantillas y biblias, junto con el nuevo sistema de **12 temas de color ("Las 12 Tribus")** persistidos por sesión.

### 🚀 Novedades Incluidas

#### 🗂️ Sesiones (Workspaces) con Aislamiento de Medios (`electron/sessions-service.js`, `src/js/sessions-store.js`, `main.js`, `preload.js`)
- **Arquitectura Global vs. Sesión:**
  - **Capa Global (compartida entre sesiones):** Canciones, Shows, Presentaciones, Plantillas (Songs & Scriptures), Biblias y Calendario. Cualquier creación o edición en la Sesión A se refleja inmediatamente en la Sesión B.
  - **Capa de Sesión (aislada y persistida en `userData/sessions/<id>/`):** Carpetas de medios (`mediaFolders`), carpetas físicas vinculadas (`physicalMediaFolders`), biblioteca/distribución de medios (`mediaLibrary`), cola de medios (`mediaQueue`), carpetas virtuales jerárquicas (`VirtualFolder` + `SessionItemRef`) y carpeta física dedicada `local_media/` observada en tiempo real.
- **Selector de Sesión en Topbar (`index.html`, `src/js/app.js`, `src/css/style.css`):**
  - Dropdown siempre visible con indicador de color y nombre de la sesión activa, cambio rápido entre sesiones y acciones **Nueva sesión**, **Renombrar sesión**, **Abrir carpeta física** (`shell.openPath`) y **Eliminar sesión** (con modal de confirmación advirtiendo que la biblioteca global permanece intacta e impidiendo borrar la última sesión).
- **Pestaña `Sesión` e Integración sin Duplicación:**
  - Árbol jerárquico de carpetas virtuales y vista de `local_media/` en el dock inferior, con soporte de **Drag & Drop** y acción contextual **"Agregar a la sesión actual"** desde Canciones/Shows, Plantillas y Medios.
- **Migración Automática y Borrado Seguro:**
  - Al actualizar desde versiones previas, se crea automáticamente `"Sesión Principal"` migrando las carpetas y medios existentes sin pérdida de datos. Eliminar una sesión borra únicamente su subdirectorio dentro de `userData/sessions/`.

#### 🎨 Sistema de 12 Temas de Color — "Las 12 Tribus" (`src/css/themes.css`, `src/config/themes.js`)
- **12 Paletas Oscuras de Alto Contraste para Cabina:** `Rubén`, `Simeón`, `Leví`, `Judá`, `Isacar` *(tema por defecto)*, `Zabulón`, `Dan`, `Neftalí`, `Gad`, `Aser`, `José` y `Benjamín`, dispuestas en una grilla 3×4 dentro del mismo menú de sesiones.
- **Persistencia Independiente por Sesión y Carga Sin Flash:** Cada sesión recuerda su propio tema (`colorPalette` en `session.json` e `index.json`), y `index.html` aplica `data-theme` desde `localStorage['cw-theme']` antes del primer render.

### 🧪 Verificación
- Suite ampliada a **124 pruebas automatizadas** (nuevo **Grupo 37**: `SESS-01` a `SESS-08`), `eslint` limpio y empaquetado de producción con Electron verificado.

---

## ✨ Versión 3.5.0 (Doble Fondo en Filminas, Drag & Drop + Cola en Combinación y Mejoras en Escrituras) — *14 de Diciembre, 2026*

Esta actualización menor (**v3.5.0**) añade asignación de **doble fondo independiente en cada `.slide-card`** (izquierdo para **Principal** y derecho para **Columnas**), habilita el drag & drop desde los docks de **Combinación**, corrige el avance automático de la cola en **Combinación** y perfecciona el flujo rápido de **Escrituras**.

### 🚀 Novedades y Correcciones Incluidas

#### 🎬 Doble Fondo por Filmina (`.slide-card`) y Drag & Drop en Combinación (`src/js/state.js`, `src/js/app.js`, `src/css/style.css`)
- **Dos Zonas de Soltado en `.slide-card`:** Al arrastrar un video o imagen sobre una filmina, aparecen dos zonas diferenciadas: mitad izquierda (**Principal**, celeste) y mitad derecha (**Columnas**, ámbar).
- **Proyección Dual Automática y Fallback Unificado:**
  - Con **ambos fondos asignados** (`assignedMedia` + `assignedColumnsMedia`), proyectar la filmina activa la salida dual (`stageMedia` con `source: 'slide'`): el izquierdo va a **Audiencia (Principal)** y el derecho a **Videowall (Columnas)**, conservando `syncTimestamp` si el fondo de Columnas no cambió entre filminas para evitar reinicios.
  - Con **un solo fondo asignado** (izquierdo o derecho), se mantiene la lógica unificada proyectando ese fondo en ambas pantallas.
- **Vista Previa Dividida 50/50 y Controles Independientes:** Las filminas con doble fondo dividen su vista previa al 50/50 con badges independientes (cada uno con su botón `×` para quitar solo ese lado).
- **Drag & Drop desde Combinación:** Las tarjetas `.stage-video-card` de ambos docks de **Combinación** (`#stage-main-grid` y `#stage-secondary-grid`) ahora son arrastrables hacia cualquier show o filmina.

#### 🔁 Corrección de la Cola en Combinación (`src/js/state.js`, `src/js/app.js`)
- **Sincronización en Vivo (`_syncLiveStageQueueMeta`):** Agregar o quitar videos de la cola mientras una combinación está reproduciéndose conserva correctamente `stageActiveQueueIndex` y actualiza `mainVideo.loop` sin reiniciar el video actual, permitiendo que al finalizar dispare `ended` y avance al siguiente elemento.
- **Recuperación de Índice y Deduplicación Exacta:** `advanceStageMainQueue()` recupera automáticamente la posición si el índice quedó en `-1`, y la vista previa del operador informa `dataset.mediaUrl` al evento `ended`.

#### 📖 Mejoras en Escrituras / Scriptures (`src/js/app.js`, `src/js/state.js`)
- **Autocompletado con `Tab` en 2 Pasos:** Escribir parte de un libro (ej. `mat`) + `Tab` autocompleta con espacio (`"Mateo "`); escribir un capítulo válido (`"Mateo 10"`) + `Tab` agrega `:` (`"Mateo 10:"`) listo para el versículo.
- **Convertir a Show Solo la Sección Escrita:** Referencias como `mateo 10:4-12` filtran tanto la vista de versículos como la conversión a Show estrictamente a ese rango (avisando si el rango no existe en vez de volcar todo el capítulo).
- **Preservación de Plantilla de Escrituras:** Los shows creados desde Escrituras conservan `activeScriptureTemplateId` (resuelto en `buildEffectiveTemplateForSlide` y `getSlideEffectiveStyle`) sin alterar el template activo de Shows.

### 🧪 Verificación
- Suite ampliada a **118 pruebas automatizadas** (nuevas pruebas `SLIDE-MEDIA-02`, `COMB-QUEUE-01` y `SCRIPTURE-SHOW-01`), `eslint` limpio y empaquetado de producción con Electron verificado.

---

## ✨ Versión 3.4.0 (Drag & Drop de Medios sobre Shows y Filminas Individuales) — *10 de Diciembre, 2026*

Esta actualización menor (**v3.4.0**) incorpora la asignación visual por **Drag & Drop de medios (videos e imágenes)** tanto a nivel de **Show** completo como a nivel de **filmina individual (`.slide-card`)**, permitiendo proyectar automáticamente el fondo correspondiente al disparar cada canción o diapositiva sin interrumpir el medio actual en los elementos sin asignación.

### 🚀 Novedades Incluidas

#### 🎬 Drag & Drop de Medios sobre Shows y Filminas (`src/js/state.js`, `src/js/app.js`, `src/css/style.css`)
- **Arrastrar y Soltar desde Media (`.video-card`):** Todas las tarjetas de la biblioteca de **Media** ahora son arrastrables (`draggable="true"`) y resaltan con borde guía los destinos válidos:
  - Shows en la barra lateral de **Projects** (`.deck-item`).
  - Tarjetas de la pestaña **Shows** (`.show-dock-card`).
  - Encabezado del show activo (`.deck-banner`).
  - Cualquier filmina individual (`.slide-card`) en la grilla central.
- **Prioridad Inteligente de Proyección (`setLiveSlide`):**
  1. **Filmina con medio propio (`assignMediaToSlide`):** Al hacer clic sobre la `.slide-card`, proyecta automáticamente su medio asignado (sin reiniciarlo si ya estaba reproduciéndose).
  2. **Show con medio asignado (`assignMediaToDeck`):** Al ingresar a un show con fondo asignado en una filmina sin medio propio, proyecta el medio del show junto con la letra/diapositiva y mantiene continuidad fluida al avanzar entre filminas del mismo show.
  3. **Sin medio asignado:** Conserva intacto el medio que ya se encuentra proyectándose en vivo.
- **Indicadores Visuales, Vista Previa y Limpieza:**
  - Badges con el nombre del fondo asignado y botón `×` de desvinculación rápida en **Projects**, **Shows**, **Banner del show activo** y cada **`.slide-card`** (además de la opción **Quitar Medio Asignado** en el menú contextual con clic derecho).
  - Previsualización inmediata del fondo asignado en las tarjetas de filminas y persistencia ligera en `propresenter_decks` (sin almacenar miniaturas Base64).
  - Desvinculación automática cuando un medio se elimina de la biblioteca (`deleteMediaItem`).

### 🧪 Verificación
- Suite ampliada a **115 pruebas automatizadas** (nuevas pruebas `SHOW-MEDIA-01` y `SLIDE-MEDIA-01`), `eslint` limpio y compilación de producción verificada.

---

## ✨ Versión 3.3.0 (Carga Masiva de Canciones con Filtro Inteligente de Títulos) — *10 de Diciembre, 2026*

Esta actualización menor (**v3.3.0**) incorpora el módulo de **Carga Masiva de Canciones**, diseñado para pegar repertorios directamente desde WhatsApp o Notas, limpiar automáticamente el ruido del texto y vincular cada canción con la librería local o crearla desde 0 con el editor nativo.

### 🚀 Novedades Incluidas

#### 📋 Carga Masiva de Canciones (`src/js/bulk-song-import.js`)
- **Filtro Inteligente de Títulos:** Descarta automáticamente tonalidades (`(B)`, `[Am]`, `- Re`, `en Do`), prefijos de momento (`Santa Cena:`), numeración, viñetas, nombres de voces/cantantes (`(Voz: Leandro)`, `- Lucas`) y encabezados de culto (`Domingo 15 - Alabanza`).
- **Vinculación Inteligente con la Librería:** Clasifica cada canción detectada en tres estados visuales: **Listas (verde)**, **Dudosas (ámbar, con candidatos y porcentaje de similitud)** y **Faltantes (rojo)**, con filtros rápidos y búsqueda manual en librería (`#modal-bulk-search`).
- **Integración Directa con "Cargar Canción desde 0":** El botón **Cargar canción desde 0** abre el modal nativo `#modal-create-show` con el título limpio pre-cargado (tanto en el editor manual como en el buscador web de letras). Al guardar, la canción se persiste en librería (`store.decks`) y regresa automáticamente a la carga masiva marcándola como lista.
- **Inserción en Bloque al Proyecto:** Agrega todas las canciones listas en orden al Proyecto actual mediante `store.addManyToProject(...)`, accesible desde el dock de **Shows** (`Carga Masiva`) y la cabecera de **Projects**.

### 🧪 Verificación
- Suite ampliada a **110 pruebas automatizadas** (nuevas pruebas `BULK-01`, `BULK-02` y `BULK-03`), `eslint` limpio y empaquetado de producción con Electron verificado.

---

## 🛠️ Versión 3.2.1 (Streaming LAN Rápido de Fondos, Mayúsculas y Fuentes del Sistema en Templates, Ajustes Limpios y Numeración Real de Monitores) — *3 de Diciembre, 2026*

Esta actualización de parche (**v3.2.1**) corrige la carga lenta o bloqueada de fondos en dispositivos de la red local, agrega formato en mayúsculas y fuentes del sistema a los **Templates**, simplifica el modal de **Ajustes** dejando únicamente la exposición en red local, y respeta la numeración real de monitores del sistema operativo en todos los selectores.

### 🔧 Mejoras y Correcciones Incluidas

#### 🌐 Carga Rápida y Confiable de Fondos en Red Local (LAN)
- **Streaming HTTP por Chunks y Caché (`LocalAudienceServer`):** Las peticiones `Range` abiertas (`bytes=0-`) de video ahora se acotan a chunks de **4 MB** con buffer de lectura de `256 KB`, se destruyen inmediatamente los streams de disco cuando el cliente cancela una petición Range, y se agregan cabeceras `Cache-Control`, `ETag`, `Last-Modified` y respuesta `304 Not Modified` para reutilizar fondos sin volver a descargarlos por Wi-Fi/LAN.
- **Autoplay sin Bloqueos en Navegadores Remotos (`audience.html`):** Los clientes externos (fuera de Electron) arrancan silenciados con `preload="auto"` y mantienen el silencio protegido ante cada cambio de filmina (`resolveEffectiveMuted`) hasta la interacción del usuario, disparando el crossfade apenas llega el primer frame (`loadeddata`).
- **Rutas con Caracteres Especiales y Formatos Adicionales:** `fileUrlToLocalPath` conserva nombres con `#` o `?` sin codificar y se añadieron los MIME `.m4v`, `.ogv`, `.avif` y `.jfif`.

#### 🎨 Templates: Mayúsculas y Fuentes del Sistema
- **Formateo en MAYÚSCULAS (`#check-tpl-uppercase`):** Nueva casilla en el editor de plantillas para proyectar todo el texto en mayúsculas (`textTransform: 'uppercase'`) con actualización en tiempo real en vista previa, filminas, monitor de operador y pantalla de Audiencia.
- **Fuentes Instaladas del Sistema (`electron/system-info.js`):** Nuevo IPC `get-system-fonts` que detecta todas las familias tipográficas instaladas en el sistema operativo y las carga en el grupo **Fuentes del Sistema** tanto en **Templates** como en el editor de canciones.

#### ⚙️ Ajustes Simplificados (Solo Red Local)
- Se retiraron del modal de **Ajustes** todas las configuraciones de OBS y Resolume Arena, dejando un panel limpio enfocado exclusivamente en la exposición de la pantalla de Audiencia en la red local (LAN) y su URL dinámica para copiar.

#### 🖥️ Numeración Real de Monitores del Sistema Operativo
- **`get-displays` con Mapeo Windows (`DISPLAY1`, `DISPLAY2`, `DISPLAY3`...):** `electron/system-info.js` empareja cada pantalla detectada por Electron contra los monitores reales de Windows por coordenadas/resolución (incluyendo escalado DPI) y los ordena por su número real del sistema. Todos los selectores de monitor (barra superior y Combinación) ahora muestran exactamente el número que indica Windows.

### 🧪 Verificación
- Suite ampliada a **101 pruebas automatizadas** (nuevas pruebas `LAN-02`, `UI-01` y `MON-01`), `eslint` limpio y empaquetado de producción verificado.

---

## 🚀 Versión 3.2.0 (Pantalla de Audiencia en Red Local LAN y Rediseño del Módulo Combinación con Shows Arriba) — *2 de Diciembre, 2026*

Esta actualización menor (**v3.2.0**) expone la pantalla normal de **Audiencia** en toda la red local (**LAN**) para visualizar la proyección desde cualquier dispositivo conectado a la misma red, y rediseña por completo el espacio de trabajo de **Combinación** con los shows de canciones arriba y ambos docks de video lado a lado abajo.

### ✨ Novedades Principales

#### 🌐 Pantalla de Audiencia Normal en Red Local (LAN)
- **Servidor HTTP/SSE abierto a la red (`0.0.0.0:3456`):** `LocalAudienceServer` y `appsettings.json` ahora escuchan en todas las interfaces de red para que celulares, tablets, televisores u otras PCs en la misma red abran `http://<IP_LOCAL>:3456/audience.html` y vean la proyección sincronizada en tiempo real (letras, fondos, imágenes, videos y lower thirds).
- **Exposición exclusiva de la pantalla normal:** Los clientes externos de la red (no loopback) acceden únicamente a la pantalla normal de Audiencia; cualquier intento de abrir otras vistas (`index.html`, `stage.html`, `videowall.html`) responde `403`, y los parámetros de transparencia (`?transparent=...` / `?mode=...`) se redirigen automáticamente a `/audience.html`. En el equipo local (`127.0.0.1`), las URLs de OBS/Resolume en modo mixto y fondo forzado siguen funcionando sin cambios.
- **URL LAN dinámica en Configuraciones:** El modal de configuraciones (`#btn-quick-settings`) incorpora la tarjeta **Pantalla de Audiencia Normal en Red Local (LAN)** con detección automática y en vivo de la IP local del equipo (`os.networkInterfaces()`, priorizando Wi-Fi/Ethernet real sobre adaptadores virtuales), botón **Copiar**, selección automática al hacer clic y respaldo vía `GET /api/network-info` también en modo desarrollo (`vite.config.js`).

#### 🎛️ Rediseño Completo del Área de Combinación
- **Shows de canciones siempre visibles arriba:** Al activar **Combinación**, el panel izquierdo de **Projects** (lista de canciones) y el área central con las **filminas del show activo** permanecen visibles en la mitad superior, mientras el monitor **LIVE PROGRAM** y los controles se mantienen a altura completa en la columna derecha.
- **Docks lado a lado abajo:** La barra de acción de Combinación pasa a la parte superior del módulo y los dos docks (**Salida 1 — Principal** a la izquierda y **Salida 2 — Columnas** a la derecha) se disponen horizontalmente uno junto al otro (`1fr 1fr`), con cabeceras, árboles de carpetas y grillas optimizadas para el formato en paralelo.
- **Divisor redimensionable persistente:** Nueva barra deslizante (`#stage-workspace-resizer`) entre las canciones y los docks de Combinación que permite ajustar la altura de cada zona y guarda la proporción elegida en `localStorage`.

### 🧪 Verificación
- Suite ampliada a **98 pruebas automatizadas** (nuevas pruebas `LAN-01` y `COMB-01`), `eslint` limpio y build de producción verificado.

---

## 🛠️ Versión 3.1.1 (Auditoria de Performance, Filtrado Estricto de Carpetas, Imágenes en Combinación y Coexistencia con Shows) — *2 de Diciembre, 2026*

Esta actualización de parche (**v3.1.1**) integra las mejoras de la auditoría integral de rendimiento (`perf/auditoria-v3.1.0`), corrige el filtrado del árbol de carpetas, la visualización de imágenes y la tecla `F3` en el módulo **Combinación**, y garantiza la coexistencia transparente entre fondos combinados y la proyección de letras o shows en vivo.

### 🔧 Correcciones y Mejoras Incluidas

#### ⚡ Auditoría Integral de Performance y Estabilidad
- **Bundle Principal Reducido (~67% menos):** Registro local de íconos Lucide (`lucide-registry.js`) y fuentes locales incrustadas (`Inter`, `Montserrat`, `Plus Jakarta Sans`, `Fira Code`), reduciendo el bundle principal de `~1.1 MB` a `~362 KB`.
- **Vista Previa del Operador Pausable (`Preview ON / OFF`):** Permite suspender la decodificación del `<video>` en el monitor local cuando la pantalla de Audiencia está abierta, reduciendo carga de CPU/GPU sin perder control de reproducción ni avance de colas.
- **Pipeline de Miniaturas por Lotes e Idempotente:** `requestMediaThumbnails()` + `patchCardThumbnails()` eliminan pedidos duplicados y evitan reconstruir las grillas de *Media* y *Combinación* al llegar cada miniatura.
- **Notificación En Vivo (`notifyLive`) y Persistencia Atómica:** La proyección a Audiencia/Stage/Columnas se envía siempre primero con aislamiento de errores y deduplicación de doble vía (BroadcastChannel + IPC), mientras que los respaldos en disco usan escritura atómica serializada (`atomic-write.js`) y Biblias en IndexedDB con respaldo v2 dedicado.
- **Índice de Búsqueda Fuera del Deck y Linting (`ESLint`):** Búsqueda rápida con debounce e invalidación precisa al editar diapositivas intermedias, más suite ampliada a **96 pruebas automatizadas**.

#### 📁 Filtrado Estricto por Carpeta en el Árbol de Combinación
- **Sincronización con `mediaLibrary`:** Los dos paneles del módulo **Combinación** (**Salida 1 — Pantalla Principal** y **Salida 2 — Columnas**) ahora filtran directamente sobre `state.mediaLibrary` respetando de forma estricta la carpeta virtual (`General` o carpetas personalizadas) o la carpeta física vinculada en disco (`phys:...`) seleccionada en su árbol lateral.
- **Eliminación de Duplicados Heredados (`stage-*`):** Se eliminó la regla heredada que mostraba elementos antiguos sin propiedad `folder` en todas las carpetas, y se invalidan las cachés de grilla al cambiar de carpeta para refrescar los resultados al instante.

#### 🖼️ Visualización Completa de Imágenes en Combinación y Pantallas de Salida
- **Detección Prioritaria por Extensión y Normalización:** Se corrigió la detección de imágenes (`isMediaItemImage` / `isMediaImage`) para verificar primero la extensión del archivo (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.avif`, `.jfif`) y URLs `data:image/` antes del tipo MIME por defecto, normalizando automáticamente en el arranque cualquier imagen ya guardada en `localStorage`.
- **Miniaturas y Capas `<img>` Activas:** Se integró la hidratación de imágenes al pipeline por lotes y se reforzó la visibilidad (`display: block; opacity: 1`) de la capa `<img>` en `audience.html`, `videowall.html` y el Monitor de Operador durante cambios de letras en vivo.

#### 🎤 Uso Simultáneo de Combinación, Cambio de Fondo y Limpieza `F3`
- **Independencia entre Letras y Fondos Combinados:** Al disparar una combinación de fondos y volver a la vista **`Show`**, se limpia cualquier selección de video individual en la galería *Media*. Proyectar letras de canciones, diapositivas o versículos bíblicos conserva intacta la combinación activa hasta que el operador elija explícitamente un nuevo fondo.
- **Cambio Inmediato y `F3` Siempre Activo:** Se corrigió la referencia residual que interrumpía el refresco al salir de Combinación, asegurando que seleccionar otro fondo en *Media* o presionar `F2` / `F3` / `F4` funcione al instante desde cualquier foco de la consola y limpie limpiamente la VRAM en `audience.html`.

---

## 🚀 Versión 3.1.0 (Módulo "Combinación" con Árbol de Carpetas, Colas + Loop Principal, Control de Columnas y Optimización de Performance) — *25 de Noviembre, 2026*

Esta actualización menor (**v3.1.0**) incorpora mejoras clave de usabilidad y control en el módulo de reproducción dual (renombrado a **Combinación**), controles claros para **Encender / Apagar Columnas**, reproducción en bucle (**Loop Principal**) y una optimización integral de velocidad de arranque y rendimiento en tiempo real.

### ✨ Novedades y Mejoras Principales

#### 🎛️ Módulo "Combinación" con Estructura en Árbol de Carpetas
- **Pestaña Superior `Combinación`:** El botón superior `Stage` pasa a llamarse **`Combinación`**, reflejando su función de combinar contenidos independientes entre la **Salida 1 — Pantalla Principal (Audiencia)** y la **Salida 2 — Pantalla Secundaria (Columnas)**.
- **Árbol de Carpetas en Ambos Docks:** Tanto el dock superior como el inferior ahora cuentan con el panel lateral de **Carpetas de Medios** (Carpetas Virtuales y Carpetas Físicas `LIVE` en disco) idéntico a la vista normal, evitando mezclar todos los videos en una sola lista plana y permitiendo filtrar y buscar dentro de la carpeta seleccionada en cada salida de manera independiente.
- **Uso Simultáneo de Combinación de Fondos y Shows / Letras:**
  - Al enviar una combinación de fondos (**Salida 1 Principal + Salida 2 Columnas**) y volver a la vista **`Show`**, se deselecciona cualquier video individual previo en la galería *Media*.
  - Proyectar letras de canciones, diapositivas de presentaciones, overlays o versículos bíblicos **no cambia ni desactiva los fondos combinados**: las letras se proyectan directamente sobre el fondo activo de la Pantalla Principal mientras las Columnas mantienen su fondo independiente.
  - El fondo solo cambia cuando el operador selecciona explícitamente un nuevo video/imagen en *Media*, envía una nueva combinación o limpia el fondo (`F3` / `Clear All`).

#### 🔁 Colas de Reproducción Mejoradas y Botón "Loop Principal: ON / OFF" en Combinación
- **Armado Intuitivo de Colas (`+ Cola`, `Alt + Click`, `Ctrl + Click`, `Shift + Click`):**
  - Cada tarjeta del Dock Superior (**Salida 1 — Pantalla Principal**) incluye ahora un botón directo **`+ Cola` / `✓ Cola #N`** en la esquina superior derecha para agregar o quitar videos con un solo clic sin depender del teclado.
  - Al tener un video seleccionado con clic normal y agregar un segundo video con `+ Cola` o `Alt + Click`, el primer video se conserva automáticamente como `#1` de la cola y el nuevo pasa a `#2`.
- **Tira Visual de Cola Activa y Salto Directo:** En la barra central de **Combinación** se despliega la lista ordenada de videos encolados (`1`, `2`, `3`...), permitiendo saltar a cualquier elemento con un clic, quitar elementos individuales (`×`) o avanzar manualmente con el botón **Siguiente en Cola**.
- **Sincronización IPC Nativa de Fin de Video (`media-ended`):** El evento de finalización de video desde `audience.html` ahora se transmite también por IPC nativo de Electron además de `BroadcastChannel`, garantizando el auto-avance fiable entre ventanas locales.
- **Nuevo Botón `Loop Principal: ON / OFF`:**
  - Con **1 solo video** seleccionado en la Pantalla Principal: si `Loop Principal` está en **ON**, el video se repite en bucle continuo (`video.loop = true`).
  - Con una **cola de varios videos** (`1 ➔ 2 ➔ 3`): si `Loop Principal` está en **ON**, al finalizar el último video de la cola reinicia automáticamente desde el video `#1` en bucle continuo. Si la cola ya había terminado y se activa el botón en vivo, se reanuda de inmediato.

#### ⚡ Optimización Integral de Performance y Velocidad de Arranque
- **Arranque Ultrarrápido (~0.5s):** La ventana principal se revela inmediatamente tras el primer frame de interfaz mientras la hidratación de miniaturas y carpetas físicas corre en segundo plano en un solo lote, sin lecturas síncronas bloqueantes de disco cuando `localStorage` ya está inicializado.
- **Persistencia Asíncrona con Debounce:** El respaldo automático en disco (`capyworship-database.json` y `Documents/CapyWorship/capyworship-database-backup.json`) ahora utiliza *debounce* y escritura asíncrona (`fs.promises.writeFile`), reservando la escritura síncrona únicamente para el cierre de la aplicación (`will-quit`).
- **Caché de DOM y Sondeo Controlado de Videos:** `renderStageDualView()` solo se ejecuta cuando la vista **Combinación** está activa, actualiza selecciones y badges *in-place* sin reconstruir el DOM y limita el sondeo de duración de videos a una cola de máximo 2 archivos en paralelo.
- **Carga Diferida de PDF.js y Caché de Íconos:** `pdfjs-dist` (`~458 KB`) se carga bajo demanda solo al importar un PDF/presentación y los íconos SVG de Lucide se sirven desde caché en memoria (`_iconSvgCache`).

---

## 🚀 Versión 3.0.0 (Segunda Salida Nativa para Videowall, Modos de Imágenes/Anuncios y Consolidación CapyWorship) — *25 de Noviembre, 2026*

Esta versión mayor (**v3.0.0**) introduce la **Segunda Salida Nativa para Videowall (`videowall.html`)** junto con el sistema inteligente de **Gestión de Imágenes y Anuncios en Videowall** y consolida oficialmente el nombre del software y del repositorio bajo la identidad **CapyWorship**.

### ✨ Novedades Principales

#### 📺 Segunda Salida Nativa para Videowall (Solo Videos)
- **Ventana Nativa Independiente (`videowall.html`):** Nueva salida a pantalla completa en Electron que permite enviar **únicamente los videos/fondos activos** a un monitor o salida HDMI independiente (ej. Monitor 3 hacia la controladora de videowall), mientras la pantalla de **Audiencia (`audience.html`)** en el Monitor 2 sigue proyectando normalmente los videos junto con las letras, versículos, presentaciones y overlays.
- **Cero Ruido Visual y Sin Audio Duplicado:** Lienzo negro puro (`#000000`), cursor oculto (`cursor: none`) y elemento `<video>` a pantalla completa (`object-fit: cover`) con `muted` permanente para evitar eco o doble audio con la salida principal de Audiencia.
- **Continuidad Fluida entre Diapositivas:** Al avanzar o retroceder diapositivas dentro de una canción o show que conserva el mismo video de fondo, el video en `videowall.html` continúa reproduciéndose sin reiniciarse ni parpadear.
- **Selector de Monitor y Toggle en Vivo:** Nuevos controles en la barra superior de la consola para elegir en qué monitor abrir el Videowall (guardando la preferencia en `localStorage`) y botón **Abrir / Cerrar Videowall** con indicador luminoso de estado activo/inactivo y sincronización instantánea del video en curso al abrirse.

#### 🖼️ Gestión Inteligente de Imágenes y Anuncios en Videowall
Para evitar que las placas, flyers o anuncios diseñados en formato horizontal se vean cortados o con texto deformado en los paneles/TVs del videowall, se incorporó el selector en vivo **"En imágenes/anuncios:"** con 3 modos de comportamiento:
1. **`Mantener último video` (`sticky`, recomendado por defecto):** Mientras `audience.html` proyecta la placa o imagen del anuncio, `videowall.html` ignora la imagen y continúa reproduciendo en bucle continuo (`loop`) el último video proyectado (`lastVideoSrc`) sin cortes ni parpadeos (o permanece en negro si aún no se reprodujo ningún video en la sesión).
2. **`Color ambiental (Blur)` (`blur`):** Activa una segunda **Capa Ambiental** a pantalla completa (`#videowall-ambient`) que toma la imagen o placa activa y genera un fondo atmosférico desenfocado y oscurecido con la paleta de colores del anuncio (`filter: blur(45px) brightness(0.55) saturate(1.2); transform: scale(1.15);`), sin bordes oscuros ni texto cortado, pausando el video de fondo para ahorrar recursos de GPU.
3. **`Negro (Fade out)` (`black`):** Realiza un fundido suave (`transition: opacity 0.5s ease`) a negro puro (`#000000`) y pausa el video al concluir la transición.
- **Cambio en Vivo y Prioridad de Blackout:** Cambiar de modo en el selector actualiza `videowall.html` al instante sin necesidad de cambiar de diapositiva. El botón **CLEAR ALL (Blackout)** o **Clear Media (F3)** tiene siempre prioridad absoluta y lleva el Videowall a negro puro (`#000000`) en cualquiera de los 3 modos.

#### 🎚️ Módulo "Stage" — Reproductor Dual Sincronizado con Selector de Monitor por Salida
- **Dos Docks Verticales (Salida 1 Principal + Salida 2 Videowall):** Al activar la pestaña superior **`Stage`**, se despliega una estación con dos docks independientes que aceptan **tanto videos como imágenes**, cada uno con su propio selector **`Enviar a: [Monitor X]`** sincronizado con la barra superior.
- **Cola Numerada (`Alt + Click`) y Disparo Simultáneo:** Permite seleccionar qué imagen o video (o cola numerada `1, 2, 3...` con `Alt + Click` y auto-avance al terminar cada clip) va al monitor de **Audiencia** y qué imagen o video acompañante va al monitor de **Videowall**, enviando ambos en simultáneo con el botón **"Enviar a pantallas"**.

#### 🦫 Repositorio Oficial CapyWorship
- El repositorio y el paquete de distribución pasan a llamarse oficialmente **CapyWorship** (`https://github.com/lmbaladovidal/CapyWorship.git`).

---

## 🚀 Versión 2.3.0 (Integración OBS / Spout / Resolume Arena — Modo Mixto) — *22 de Noviembre, 2026*

### ✨ Novedades
- **🌐 Servidor HTTP + SSE Local para OBS / Navegadores Externos:** Al iniciar la aplicación se levanta un servidor local en `http://127.0.0.1:3456` (configurable en `appsettings.json`) que sirve `audience.html` y transmite actualizaciones en tiempo real por `GET /events` (Server-Sent Events) con sincronización instantánea al conectar tarde y reproducción segura de medios locales.
- **🎭 Modo Mixto con Canal Alpha Real (`?transparent=1`):** Permite usar `audience.html?transparent=1` como *Browser Source* en OBS (hacia Spout2 / Resolume Arena) con fondo 100% transparente cuando no hay fondo activo y renderizado normal al proyectar videos, imágenes o presentaciones.
- **🟢 Toggle "Fondo Alpha" y Ajustes OBS / Resolume:** Nuevo botón en la barra superior para ocultar los fondos en vivo al instante sin borrar los fondos de las canciones (con indicador ajedrezado en la vista previa del operador) y modal de configuración accesible desde el icono de engranaje (`#btn-quick-settings`).
- **🎛️ Cliente REST de Resolume Arena (`src/js/resolume-client.js`):** Módulo liviano con `triggerColumn(columnIndex)` y timeout corto con `AbortController`, listo para disparar columnas/escenas en Resolume Arena sin bloquear la consola si Resolume está cerrado.

---

## 🚀 Versión 2.2.2 (Rangos Bíblicos a Show, Templates Automáticos y Velocidad por Video) — *22 de Noviembre, 2026*

### ✨ Mejoras y Correcciones
- **⏩ Velocidad de Video por Medio en Curso:** El ajuste de velocidad (`0.25x` – `2x`) ahora aplica únicamente al video que se está reproduciendo y se restablece automáticamente a `1x` al enviar un video nuevo.
- **📖 Conversión Exacta de Rangos de Versículos a Show:** Al escribir una cita o rango (ej. `genesis 1:10-11`) y presionar *Convertir a Show*, se crea el show únicamente con los versículos indicados en lugar de todo el capítulo.
- **🎨 Aplicación Automática de Templates:** Al seleccionar un template de canciones se asigna y refresca de forma inmediata en la canción activa/en vivo (eliminando estilos residuales), y al seleccionar un template de escrituras se aplica automáticamente al versículo proyectado.
- **🎬 Tiempo Mínimo del Banner de Inicio:** Se garantizó un mínimo de 2 segundos de visualización de la `splashWindow` antes de mostrar la ventana principal.

---

## 🚀 Versión 2.2.1 (Banner de Inicio, Control de Velocidad y Miniaturas) — *18 de Noviembre, 2026*

### ✨ Novedades y Mejoras
- **🎬 Banner de Inicio (Splash Screen) CapyWorship:** Al iniciar el sistema se muestra un banner flotante siguiendo el manual de marca *MULTIMEDIOS* con el isotipo, el nombre **CapyWorship**, el slogan *"Tech for the Kingdom"* y un texto con efecto máquina de escribir que indica paso a paso lo que se está cargando antes de abrir la ventana principal.
- **⏩ Control de Velocidad de Reproducción (`0.25x` – `2x`):** Se reemplazaron los botones *Anterior* y *Siguiente* de la barra de monitoreo por un deslizador de velocidad para el medio en vivo (`1x` por defecto, con clic en el indicador para restablecer) sincronizado en tiempo real con la salida de Audiencia.

### 🐛 Correcciones
- **🖼️ Miniaturas en Videos Cortos / Livianos:** Se optimizó la generación de miniaturas en `MediaCache` para capturar automáticamente el primer frame disponible cuando un video corto no dispara `onseeked` o carece de tabla de búsqueda.

---

## 🚀 Versión 2.2.0 (CapyWorship — Identidad MULTIMEDIOS y Catálogo de Biblias) — *16 de Noviembre, 2026*

### ✨ Novedades
- **🦫 Nueva Identidad CapyWorship (MULTIMEDIOS):** Nuevo nombre de aplicación **CapyWorship** con el lema *"Tech for the Kingdom"*, paleta oficial Navy & Naranja (`#1A2B4C`, `#FF7A00`, `#FFAE42`), nuevo ícono de aplicación y barra superior simplificada.
- **📖 Catálogo de Biblias en 1 Clic:** Al abrir el gestor para agregar Biblias, ahora se listan directamente las versiones disponibles de `mrk214.github.io/snapshots/` que aún no están instaladas, con filtros por idioma (*Español*, *English*, *Português*) y buscador instantáneo.

---

## 🚀 Versión 2.1.2 (Miniaturas Uniformes y Carpetas Limpias) — *16 de Noviembre, 2026*

### ✨ Mejoras
- **📐 Alto Fijo en Miniaturas de Videos:** Las tarjetas de medios mantienen siempre una altura uniforme (`96px`) sin variar según la cantidad de elementos.
- **🧹 Miniaturas Sin Ruido Visual:** Se eliminaron la etiqueta de carpeta virtual y el botón `+Cola` dentro de cada miniatura.
- **🗑️ Eliminación Directa de Carpetas:** Al borrar una carpeta virtual, los medios que contiene ya no se mueven a otra carpeta.
- **🎚️ Vúmetro de Audio en Monitor en Vivo:** Se añadió un vúmetro vertical fijo a la derecha del monitor del operador para visualizar si el video tiene audio (en blanco cuando está en OFF y de verde a rojo cuando está ON).

---

## 🚀 Versión 2.1.1 (Corrección de Visualización en Carpetas de Medios) — *15 de Noviembre, 2026*

### 🐛 Correcciones
- **Carpetas Virtuales y Físicas Siempre Visibles:** Se separó el estado de búsqueda entre *Shows* y *Media* para que filtrar canciones no oculte por error el contenido de las carpetas de medios al cambiar de pestaña.
- **Indicador y Limpieza de Filtro en Media:** Si hay una búsqueda activa en *Media* sin coincidencias, ahora se muestra el término buscado junto con un botón **Limpiar búsqueda**, y se garantiza el refresco de la grilla al cambiar de pestaña o carpeta.

---

## 🚀 Versión 2.1.0 (Templates Independientes de Versículos, Videos en Fit, Caché de Miniaturas y Estabilidad) — *15 de Noviembre, 2026*

### ✨ Novedades y Mejoras Principales
- **📖 Templates Independientes para Versículos:** Los versículos bíblicos ahora cuentan con su propia biblioteca de plantillas (`Versículo Moderno`, `Versículo Inferior`, `Versículo Clásico`, etc.) completamente independiente de los templates de canciones/shows, con selector directo en *Ajustes de Escrituras* y editor dedicado en *Templates → Versículos*.
- **🎬 Videos en Modo Fit y Pantalla Negra:** Los videos (incluidos verticales) se ajustan completos sin recortes (`object-fit: contain`), y cuando no hay nada proyectándose la pantalla de Audiencia permanece completamente negra (`#000000`).
- **⚡ Transición Cut Real en Videos:** El modo *Cut* ahora conmuta capas multimedia de forma instantánea sin fundidos residuales.
- **🚀 Caché de Miniaturas en Arranque:** Hidratación por lotes desde IndexedDB en una sola lectura al iniciar la app, evitando decodificar o regenerar miniaturas de videos ya cacheados.
- **📁 Gestión Total de Carpetas y Presentaciones:** Se puede eliminar cualquier carpeta virtual de medios (incluida *General*) y las presentaciones PowerPoint/PDF importadas ya no se envían automáticamente a pantalla en vivo.
- **🪟 Estabilidad de Modales y Textboxes:** Los modales no se cierran al hacer clic fuera de ellos y se corrigió de raíz el foco de cajas de texto e inputs en Electron.

---

## 🚀 Versión 2.0.0 (Rediseño Visual Completo, Coherencia Tipográfica y Experiencia Pro) — *12 de Noviembre, 2026*

Esta versión mayor representa una renovación visual integral para **ProPresenter AI Studio / FreePresenter AI**, logrando una estética coherente, limpia y profesional en todas sus vistas, modales y barras de herramientas.

### ✨ Novedades y Mejoras Visuales

#### 🎨 Alineación e Iconografía Vectorial
- Estandarización de toda la iconografía a gráficos vectoriales **Lucide** con un tamaño nítido uniforme (`14×14px`), eliminando desalineaciones y desbordes.
- Sustitución completa de emojis y símbolos Unicode (`▶`, `⏸`, `⏮`, `+`, `◀`, `■`, `×`) por componentes SVG vectoriales integrados.
- Incorporación de paleta de variables CSS `--accent-magenta` y corrección de contrastes.

#### 📐 Coherencia en Tarjetas, Botones y Docks
- **Dock de Shows & Canciones:** Rediseño del pie de cada tarjeta (`.show-card-footer`) con botones de acción (`Editar`, `Proyecto`, `Eliminar`) en una sola línea homogénea de 22px de alto, eliminando saltos de línea antiestéticos.
- **Banner del Deck Central:** Reorganización de acciones con botones de altura uniforme (30px), zoom slider integrado y navegación limpia sin envolturas de texto.
- **Consola del Operador y Monitor en Vivo:** Ajuste del monitor al 100% del ancho del contenedor, alineado con la barra de transporte de medios y el panel de transiciones en vivo.
- **Stage Display:** Ajuste de proporción para mantener visible y legible el monitor de confianza sin solapamientos.

---

## 🚀 Versión 1.7.0 (Importador de Presentaciones PowerPoint y PDF & Mejoras de Monitores) — *11 de Noviembre, 2026*

Esta versión introduce la importación directa de presentaciones de PowerPoint y archivos PDF, rasterizando páginas a diapositivas proyectables con extracción de texto y optimizaciones integrales para los monitores de Escenario y Audiencia.

### ✨ Novedades y Funcionalidades Principales

#### 📊 Importador Directo de Presentaciones PowerPoint y PDF
- Soporte para archivos `.pptx`, `.ppt`, `.ppsx`, `.pps`, `.odp` y documentos `.pdf`.
- Renderizado de alta definición de diapositivas mediante `pdfjs-dist` y rasterización de lienzo.
- Extracción automática de títulos y contenido de texto editable por diapositiva.

#### 🖥️ Mejoras en Monitores de Escenario (Stage) y Audiencia
- Mayor robustez en la sincronización en tiempo real vía IPC y BroadcastChannel entre la ventana principal, el monitor de escenario y la pantalla de proyección.
- Suite de pruebas de humo automatizadas (`tests/smoke-test.mjs`).

---

## 🚀 Versión 1.6.0 (Editor de Canción en Pantalla Completa Estilo FreeShow & Overlays Personalizados) — *8 de Noviembre, 2026*

Esta versión transforma por completo la experiencia de edición de canciones, sustituyendo los modales flotantes por una **vista inmersiva de pantalla completa en 3 columnas** inspirada en los estándares de producción profesional (FreeShow), junto con el soporte integral para creación y proyección de Overlays / Lower Thirds personalizados.

### ✨ Novedades y Funcionalidades Principales

#### 🖥️ Editor de Canción en Pantalla Completa (3 Columnas)
Al editar una canción completa (`✏️ Editar Canción`, pestaña superior `[Edit]` o menú contextual), la aplicación transiciona suavemente a la vista de edición full-screen:

1. **Columna Izquierda (Lista de Filminas):**
   - Vista vertical de todas las diapositivas de la canción en tarjetas miniatura de relación de aspecto 16:9.
   - Numeración ordinal, badge de sección (`Estrofa 1`, `Coro`, `Puente`, etc.) y previsualización tipográfica en miniatura.
   - Resaltado visual activo con borde magenta (`#ec4899`).
   - Acciones directas por tarjeta al pasar el cursor: reordenar hacia arriba (`↑`), reordenar hacia abajo (`↓`), duplicar (`📑`) y eliminar (`×`).
   - Botón `+ Nueva Filmina` al pie y control deslizante de zoom para personalizar el tamaño de las miniaturas.

2. **Columna Central (Lienzo 16:9 y Filmina Seleccionada):**
   - Lienzo central 16:9 con fondo de previsualización (fondo de video/imagen activo o degradado cinematográfico).
   - **Bounding Box Interactivo (Estilo FreeShow):**
     - Recuadro de selección con borde magenta y 8 handles de redimensionamiento (esquinas y puntos medios) más stalk superior de arrastre.
     - Edición directa de texto en tiempo real (`contenteditable` WYSIWYG): haz clic directo en el recuadro y escribe; el texto se actualiza instantáneamente en la diapositiva, en la miniatura de la izquierda y en la proyección en vivo si la filmina está activa.
   - Barra superior del lienzo: selector de sección con chips desplegables, renombrado de sección, navegación rápida (`‹ Anterior` • `Filmina X de Y` • `Siguiente ›`), división de filmina en cursor (`✂️`), duplicar y borrar.
   - Barra inferior: atajos rápidos y controles de zoom (`-`, `+`, `Ajustar`).
   - Pestaña alternativa `Texto Completo`: permite editar la letra completa en un textarea con comparador visual (Diff) de líneas añadidas y borradas.

3. **Columna Derecha (Inspector de Estilos y Propiedades):**
   - **Tipografía y Fuente:** Selector de familias tipográficas (`CMGSans`, `Inter`, `Montserrat`, `Roboto`, `Poppins`, `Oswald`, `Arial`, `Georgia`, `Playfair Display`), selector numérico de tamaño y slider continuo (16px a 220px), selector de auto-size (`None`, `Shrink`, `Fit Box`), selector de color y previsualización Hex.
   - **Formato Rápido:** Botones de un clic para **B** (Negrita), *I* (Cursiva), <u>U</u> (Subrayado), <s>S</s> (Tachado) y TT (Mayúsculas).
   - **Alineación (Align):** Botones de alineación horizontal (Izquierda, Centro, Derecha, Justificado) y alineación vertical (Arriba, Centro, Abajo).
   - **Párrafos y Espaciado (Text):** Ajuste de interlineado (Line height) y espaciado entre letras (Letter spacing).
   - **Renglones (Lines):** Límite de renglones máximos por filmina con botón de re-división automática.
   - **Contorno de Texto (Outline):** Activación/desactivación, selector de color y control de grosor de trazo en píxeles.
   - **Sombra de Texto (Shadow):** Activación/desactivación, selector de color, desenfoque (blur) y desplazamiento vertical (offset Y).
   - **Caja de Fondo y Bordes:** Activación de caja semitransparente detrás del texto, selector de color, opacidad (0% a 100%), padding interno y redondez de bordes.
   - **Ámbito de Aplicación:** Selector para aplicar los cambios a *Toda la Canción* o *Solo a esta filmina*.

#### 👤 Creación y Proyección de Overlays / Lower Thirds Personalizados
- Categoría dedicada `Overlays Stream / Lower Thirds` y reconocimiento de etiquetas `[Overlay]` y `[Lower-Third]`.
- Proyección simultánea del banner de zócalo inferior tanto en la pantalla de Audiencia como en la vista previa del operador (`#operator-lower-third-banner`) sin borrar ni reemplazar la capa de texto principal.

---

## 🚀 Versión 1.5.0 (Buscador Global de Descargas, Control Visual de Edición, Carpetas Físicas en Vivo y Corrección Definitiva de Modales) — *5 de Noviembre, 2026*

Esta versión incluye la resolución definitiva a la falta de respuesta en modales de carga de canciones, la búsqueda inteligente de canciones ya descargadas, control visual en tiempo real de cambios al editar letras y vinculación de carpetas físicas del disco en la misma lista multimedia.

### ✨ Novedades y Funcionalidades

#### 🔍 Buscador de Canciones ya Descargadas
- **Coincidencia Total Insensible a Tildes y Mayúsculas:** Búsqueda en simultáneo por título, categoría, etiquetas de sección y contenido completo de la letra.
- **Acceso Unificado:** Disponible en el dock de shows (`#input-shows-local-search`), en la barra lateral de proyectos (`#input-project-search`) y en el buscador general.
- **Resultados Locales Prioritarios en Búsqueda Web:** Al buscar letras online en el modal de canciones, el sistema prioriza y resalta las canciones ya presentes en la biblioteca local con botones directos para **▶️ Proyectar** o **✏️ Editar**.

#### 👁️ Control Visual de Edición (Qué Queda y Qué se Borra)
- **Comparador Visual en Vivo:** Panel interactivo al editar canciones o diapositivas individuales mostrando qué renglones permanecen en verde (`QUEDA` / `NUEVO`) y cuáles han sido eliminados en rojo tachado (`SE BORRA`).
- **Botón de Restauración Rápida (`↩ Restaurar`):** Permite recuperar renglones borrados accidentalmente sin tener que volver a escribirlos.
- **Edición In-Place Sin Duplicados:** Modificación directa de la canción seleccionada actualizando diapositivas y metadatos sin generar copias duplicadas.

#### 💽 Carpetas Físicas de Medios en Tiempo Real
- **Convivencia en la Misma Lista:** Las carpetas del disco de Windows se integran en `#media-folders-list` con distintivo `💽` y badge `LIVE`.
- **Detección Automática:** Monitoreo mediante `fs.watch` nativo en Electron que actualiza la lista de videos e imágenes de forma instantánea al copiar, mover o borrar archivos en el disco.

#### ⏱️ Línea de Tiempo Manejable y Dock de Audiencia Ampliado
- **Dock Ampliado al Doble:** Espaciado confortable para los controles de emisión y estado de audiencia.
- **Línea de Tiempo Interactiva:** Control deslizante de posición (seek slider), botones de reproducir/pausar, reiniciar y contadores precisos de tiempo transcurrido y restante.

#### 🛡️ Corrección Definitiva del Bug de Modales Inactivos en Electron
- **Desacoplamiento Estructural:** Modales reubicados fuera del grid CSS con `overflow: hidden` de `#app`.
- **Optimización de Hit-Testing GPU:** Retiro del switch problemático `enable-zero-copy` y sustitución de `backdrop-filter: blur` por capas sólidas translúcidas de alto rendimiento.
- **Foco Confiable sin Bloqueos:** Reemplazo de alertas nativas por sistema Toast no bloqueante y recuperación proactiva de foco con `ensureModalInteractive`.

---

## 🚀 Versión 1.3.4 (Cola de Reproducción Multimedia con Alt+Click y Transición Automática al Finalizar) — *4 de Noviembre, 2026*

Esta versión introduce la **Cola de Reproducción Multimedia inteligente**, permitiendo programar qué video o imagen debe reproducirse automáticamente apenas termine el video actual sin cortar su reproducción de forma abrupta.

### ✨ Novedades y Funcionalidades

#### ⏭️ Encolado con `Alt + Click` y Paso Automático al Finalizar Video
- **Transición Inteligente Loop vs. Cola:** Por defecto, los videos se reproducen en bucle continuo (`loop`). En cuanto se suma un elemento a la cola, el video en reproducción desactiva el bucle y, al llegar a su final (`ended`), transiciona automáticamente al siguiente elemento marcado en la cola. Al llegar al último elemento de la cola, este vuelve a quedar en modo `loop`.
- **Atajo Rápido `Alt + Click`:** Manteniendo presionada la tecla `Alt` y haciendo clic sobre cualquier tarjeta en la pestaña `Media`, el elemento se suma al final de la cola (también disponible mediante el botón `+Cola` en la tarjeta o con clic derecho `⏭️ Agregar a la Cola`).
- **Badges de Posición en Tarjetas:** Las tarjetas de medios que están en espera muestran una insignia ámbar con su orden en la cola (`⏭️ #1`, `#2`).

#### 📋 Lista de Cola a la Derecha (En Pestaña Media y Barra Lateral Derecha)
- **Aparición Automática al Crear Cola:** Una vez que se agrega al menos un elemento a la cola, aparece automáticamente un panel a la derecha de la grilla de medios (`#media-dock-queue-panel`) y debajo del monitor en vivo en la barra derecha (`#right-sidebar-queue-box`) mostrando qué elemento está en curso y cuáles siguen (`#1`, `#2`, `#3`...).
- **Control Total de la Cola:** Permite pasar inmediatamente al siguiente (`⏭️ Pasar`), reproducir cualquier elemento de la lista al instante (`▶`), reordenar elementos (`↑` / `↓`), quitar elementos individuales (`×`) o vaciar la cola completa (`🗑️ Vaciar`).

---

## 🚀 Versión 1.3.3 (Motor de Secciones de Canciones / Shows y Barra de Salto Rápido) — *15 de Octubre, 2026*

Esta versión introduce el soporte nativo integral para **Secciones de Canciones y Shows** (Intro, Verso, Pre-Coro, Coro, Puente, Instrumental, Outro/Final y Sermón), permitiendo etiquetar, dividir, reorganizar y saltar instantáneamente entre secciones durante eventos en vivo con un solo clic.

### ✨ Novedades y Funcionalidades

#### 🏷️ Detección Inteligente y Marcado de Secciones
- **Reconocimiento Automático de Encabezados:** Al pegar o importar letras con etiquetas como `[Intro]`, `[Verso 1]`, `[Coro]`, `[Puente]`, `Coro:`, etc., el sistema las detecta y clasifica automáticamente.
- **Proyección de Letras Limpias:** El encabezado de sección se elimina automáticamente del contenido de la diapositiva, garantizando que en las pantallas del público y de transmisión solo se muestre la letra de adoración limpia.
- **Chips Rápidos de Inserción:** En el modal de creación de canciones, una hilera de botones de un solo clic permite insertar marcas como `+Intro`, `+Verso`, `+Pre-Coro`, `+Coro`, `+Puente`, `+Instrumental` y `+Final`.

#### 🚀 Barra Superior de Navegación Rápida a Secciones (`#deck-sections-nav`)
- **Dock de Salto en Vivo:** Una elegante barra horizontal compacta ubicada directamente arriba de las diapositivas muestra las secciones de la canción activa con códigos de color e íconos.
- **Salto y Proyección Instantánea:** Al presionar un botón de sección (ej. `🔥 Coro (2)`), la cuadrícula hace scroll suave hacia dicha sección, resalta la tarjeta con un destello animado y proyecta de inmediato su primera diapositiva en vivo.
- **Indicador de Sección en Vivo:** La sección activa emite un pulso visual (`active-live-section`) para que el operador sepa en todo momento en qué parte de la canción se encuentra el equipo de alabanza.

#### 🎨 Selector Interactivo y División de Secciones
- **Píldora Clickeable en Tarjeta:** Cada diapositiva cuenta con su badge de sección interactivo (`slide-card-section-badge`) en el pie de la tarjeta para cambiar su sección al instante.
- **Menú Contextual:** Opción de clic derecho "🏷️ Asignar Sección" en cualquier diapositiva.
- **Modal de Selección y División (`#modal-section-picker`):** Permite elegir entre secciones predefinidas, ingresar un nombre personalizado o dividir un bloque de diapositivas en dos secciones independientes.

---

## 🚀 Versión 1.3.2 (Reproducción de Audio en Videos, Conmutador Mute/Unmute y Control de Volumen) — *12 de Octubre, 2026*

Esta versión habilita la salida sonora completa en la reproducción de videos, incorporando botones de control interactivo para silenciar o habilitar el sonido (`Mute/Unmute`), un control deslizante de volumen master, atajo de teclado dedicado (`M`) y un sistema inteligente de prevención de eco acústico multipantalla.

### ✨ Novedades y Funcionalidades

#### 🔊 Reproducción de Audio en Videos en Vivo
- **Salida Sonora Activa:** Se eliminó la propiedad `muted` forzada en las capas de video de la ventana de Audiencia (`audience.html`), permitiendo que el audio de los videos de fondo o presentaciones multimedia se proyecte con fidelidad sonora a los sistemas de sonido y transmisión (OBS / NDI).
- **Compatibilidad Autoplay en Electron:** Incorporado el flag `--autoplay-policy=no-user-gesture-required` en el proceso principal de Electron, garantizando que los videos arranquen con sonido de inmediato sin ser bloqueados por políticas de Chromium.

#### 🎛️ Botón Maestro de Sonido (Mute / Unmute) y Control de Volumen
- **Botón en Cabecera de Live Program:** Ubicado junto al indicador de audiencia, muestra el estado en vivo (`🔊 Sonido ON` en verde vs `🔇 Silenciado` en rojo) para conmutar el sonido con 1 clic.
- **Control en Panel de Transiciones:** Añadida fila de `AUDIO:` con botón toggle y deslizador interactivo de volumen (`0% - 100%`).
- **Control en Biblioteca Multimedia:** Botón sincronizado en la barra de herramientas del dock de medios (`res-tab-media`).
- **Atajo de Teclado Rápido (`M`):** Permite silenciar o reactivar el sonido instantáneamente sin necesidad de usar el mouse.
- **Persistencia en LocalStorage:** La preferencia sonora y el nivel de volumen se guardan automáticamente entre reinicios.

#### 🎧 Prevención Inteligente de Eco Acústico Dual
- **Detección Automática de Pantalla de Audiencia:** Al proyectar en una pantalla secundaria (`audience.html`), el monitor del operador se silencia automáticamente para evitar doble reproducción o eco por retraso de fase en los altavoces de la computadora.
- **Modo Ensayo Autónomo:** Si la ventana de audiencia no está abierta, el monitor del operador reproduce el audio para permitir previsualizar y ensayar videos directamente.

---

## 🚀 Versión 1.3.1 (Persistencia de Medios, Caché de Miniaturas vía IndexedDB y Corrección de Visualización) — *11 de Octubre, 2026*


Esta versión introduce el nuevo motor de persistencia y caché multimedia (`media-cache.js`), resolviendo la pérdida de miniaturas tras reiniciar la aplicación y corrigiendo la visualización de videos locales en la consola del operador y la ventana de audiencia.

### ✨ Novedades y Funcionalidades

#### 🖼️ Motor de Persistencia y Caché de Miniaturas vía IndexedDB (`media-cache.js`)
- **Base de Datos IndexedDB Dedicada (`FreePresenterMediaDB`):** Permite almacenar miniaturas y archivos binarios sin restricciones de tamaño y sin saturar la cuota de 5MB de `localStorage`.
- **Extracción Automática de Fotogramas (Canvas 320x180):** Al cargar o arrastrar cualquier video o imagen, un proceso en segundo plano captura un fotograma representativo y genera una miniatura ultraligera JPEG (~10-15 KB).
- **Rendimiento Ultrarrápido (< 1ms):** La cuadrícula de medios del dock (`media-grid`) ahora renderiza miniaturas estáticas cacheadas (`.video-card-thumb`), eliminando el consumo excesivo de memoria GPU y decodificadores de hardware.
- **Auto-hidratación al Iniciar:** Al abrir la aplicación, las miniaturas e identificadores de medios se restauran instantáneamente desde IndexedDB, garantizando que los medios nunca desaparezcan al cerrar y volver a abrir la sesión.

#### 📁 Rutas Permanentes en Entornos de Escritorio Electron
- **Integración con `webUtils.getPathForFile`:** Se incorporó el método nativo en `preload.js` para capturar la ruta absoluta en disco (`file:///...`) al soltar o cargar medios locales en Windows.
- **Rutas no caducables:** Se erradicó la dependencia exclusiva de URLs `blob:` efímeras que morían al cerrar el proceso de Electron.

#### 🩹 Corrección Crítica en Clasificación de Medios (Solución de Imagen Rota)
- **Eliminación de Falso Positivo `url.startsWith('blob:')`:** Se corrigió la función `isMediaImage` en `app.js` y `audience.html` para evitar que los videos en formato blob fueran tratados erróneamente como imágenes e insertados en etiquetas `<img>`.
- **Reproducción Fluida de Video:** Los videos locales se proyectan de forma correcta y limpia en reproductores `<video>` tanto en el monitor en vivo (`.monitor-screen`) como en la pantalla de audiencia (`audience.html`).

#### 🏷️ Insignias Visuales de Tipo de Medio
- **Etiquetas de Identificación (`.video-card-type-badge`):** Cada tarjeta en la biblioteca de medios incluye ahora un distintivo visible en su cabecera (`🎬 VIDEO` o `🖼️ IMG`) junto a su carpeta virtual.

---

## 🚀 Versión 1.3.0 (División Automática de Filminas, Importación desde Portapapeles, Zoom Grid y Paridad 1:1 en Monitor de Audiencia) — *10 de Octubre, 2026*

Esta versión introduce la división inteligente de canciones por reglas de renglones y plantillas, división automática del texto excedente en nuevas tarjetas de filmina, importación directa desde el portapapeles en la creación de shows, proyección fluida de medios en carpetas virtuales, control deslizante de zoom para tarjetas de filmina y paridad 100% fiel 1:1 entre el monitor del operador y la pantalla de audiencia (`audience.html`).

### ✨ Novedades y Funcionalidades

#### ✂️ División Inteligente de Canciones y Re-división por Plantillas
- **Reglas de División Flexible:** Soporte para dividir letras de canciones por saltos de línea, número límite de renglones (`maxLines`) o párrafos.
- **Botón de Re-dividir Filminas (`btn-reflow-deck`):** Permite re-organizar dinámicamente cualquier canción activa especificando el número máximo de líneas por filmina.
- **División Automática por Excedente:** Al asignar o editar una plantilla con restricción `maxLines > 0`, el sistema corta automáticamente el texto excedente y genera nuevas filminas consecutivas preservando el orden.

#### 📋 Carga de Canciones desde Portapapeles & Selección de Plantilla
- **Creación Asistida de Presentaciones:** El modal de creación de canciones permite seleccionar la plantilla gráfica inicial antes de guardar.
- **Pegado Rápido (`btn-paste-clipboard`):** Permite pegar contenido directamente desde el portapapeles del sistema operativo con un solo clic.

#### 🖼️ Proyección de Medios en Carpetas Virtuales
- **Carga y Arrastre (Drag & Drop):** Las imágenes y videos agregados a las carpetas virtuales generan miniaturas en tiempo real y se proyectan limpiamente tanto a la pantalla de audiencia (`audience.html`) como al monitor del operador.

#### 🔍 Zoom Dinámico de Tarjetas de Filmina (`.slide-card`)
- **Control Deslizante de Zoom:** Ubicado en la barra superior de las filminas (`input-slide-card-size`), permite ajustar dinámicamente el tamaño de las tarjetas entre `140px` y `380px`.

#### 🖥️ Paridad Fiel 1:1 en Monitor de Audiencia (`.monitor-screen`)
- **Container Queries CSS (`cqw`):** Se actualizó el monitor del programa en vivo (`.monitor-screen`) con `container-type: inline-size; padding: 0;`.
- **Escalado idéntico a `audience.html`:** Las letras en el monitor del operador escalan sus fuentes, espaciados, saltos de línea, distribución y posiciones verticales de forma 100% proporcional e idéntica a la señal proyectada en vivo.

---

## 🚀 Versión 1.2.0 (Menú Contextual Dinámico, Gestión de Modales & QA Suite) — *7 de Octubre, 2026*

Esta versión introduce un menú contextual inteligente para componentes, corrige la gestión e interacción de ventanas emergentes, agrega la suite automatizada de Smoke Test y resuelve la compatibilidad en ejecutables `.exe`.

### ✨ Novedades y Funcionalidades

#### 🖱️ Menú Contextual Dinámico para Componentes (Clic Derecho)
- **Acciones Rápidas por Componente:** El menú contextual detecta automáticamente el elemento seleccionado al hacer clic derecho y adapta sus opciones:
  - **Canciones / Shows:** Proyectar Ahora (`▶️`), Editar Contenido (`✏️`), Duplicar Show (`📋`) y Eliminar (`🗑️`).
  - **Galería Multimedia:** Transmitir en Vivo (`🎬`), Cambiar Carpeta Virtual (`📁`) y Eliminar Recurso (`🗑️`).
  - **Biblias Importadas:** Activar Biblia (`📖`) y Eliminar Biblia Personalizada (`🗑️`).
  - **Filminas / Diapositivas:** Proyectar Filmina en Vivo (`▶️`), Copiar Texto al Portapapeles (`📋`) y Limpiar Capa (`F2`).
  - **Eventos de Calendario:** Proyectar Anuncio en Vivo (`📢`) y Eliminar Evento (`🗑️`).
- **Función Duplicar Show:** Nuevo método `duplicateDeck()` en el motor de estado para clonar canciones o guiones con 1 solo clic.

#### 🪟 Gestión Robusta de Modales y Ventanas Emergentes
- **Exclusión Mutua de Modales (`closeAllModals()`):** Al abrir una nueva ventana emergente se descartan e inhabilitan automáticamente modales y menús previos, evitando bloqueos de interfaz.
- **Cierre por Clic en Backdrop:** Hacer clic fuera de la tarjeta modal (en el área oscura traslúcida) descarte el modal inmediatamente.
- **Interacción Tecla `Escape`:** Si hay un modal abierto, presionar `Escape` cierra la ventana emergente limpiamente sin interferir en la señal proyectada en vivo.
- **Z-Index y Pointer-Events Optimizados:** Configurado `pointer-events: none` cuando las capas están cerradas y `pointer-events: auto` al abrirse con `z-index: 10000`, evitando bloqueos fantasmas de clics.

#### 📄 Documentación Técnica y Suite de Smoke Test Automatizado
- **`REQUERIMIENTOS_FUNCIONALES.md`:** Especificación detallada de los 37 Requerimientos Funcionales (**RF-01 al RF-37**) estructurados por módulos operativos.
- **`SMOKE_TEST.md`:** Protocolo completo de pruebas de humo para control de calidad manual en eventos.
- **`tests/smoke-test.mjs`:** Suite de pruebas de humo automatizadas en Node.js ejecutable mediante `npm test` (**10/10 pruebas pasadas en 100%**).

---

### 🛠️ Correcciones de Errores y Compatibilidad

- **Ejecutables `.exe` Nativos de Windows:** Resuelto el fallo `ReferenceError: require is not defined in ES module scope` ajustando la declaración en `package.json` para permitir la ejecución nativa de Electron (`main.js` y `preload.js`) conservando la arquitectura de ES Modules en Vite (`src/js/*.js`) y CLI (`tests/*.mjs`).
- **Sincronización IPC de Electron:** Protegidas las invocaciones a `window.electronAPI` con `typeof window !== 'undefined'` para ejecuciones seguras en entornos de pruebas.

---

## 🚀 Versión 1.1.0 — *25 de Agosto, 2026*

¡Nos alegra presentar la primera versión pública oficial de **ProPresenter AI Studio**! Esta entrega inicial ofrece una suite completa para control de proyección multimedia en vivo, transmisiones y monitores de escenario.

### ✨ Novedades y Funcionalidades

#### 🖥️ Salidas Multipantalla y Visualización
- **Ventana de Audiencia (`audience.html`):** Transmisión a pantalla completa con soporte para capas de texto, fondos de video loop, imágenes estáticas y banners de tercio inferior (Lower Third).
- **Monitor de Escenario / Stage Display (`stage.html`):** Pantalla dedicada para predicadores y músicos con reloj digital en tiempo real, cronómetros regresivos (5 min, 10 min, Pausa/Reanudar), vista previa de la diapositiva actual y siguiente filmina.

#### ⚡ Transiciones en Vivo en Tiempo Real
- Botones de transición independientes para **Texto** y **Medios** (`Cut` instantáneo vs `Fade` suave).
- Deslizador de tiempo de transición ajustable desde **100 ms hasta 1000 ms** (por defecto 250 ms).

#### 📖 Navegador Bíblico y Carga Dinámica de Biblias
- **Carga de Biblias desde URL / JSON:** Botón `+` en la barra lateral para descargar e importar Biblias en tiempo real pasándole una URL (ej: `https://mrk214.github.io/snapshots/es___spa___spa/DHH94I_vid_52.json`) o seleccionando un archivo `.json` local.
- **Navegación en 3 Columnas:** Selección ágil de **Libros (66) | Capítulos | Versículos**.
- **Búsqueda en Árbol y Autocompletado:** Filtrado de libros en tiempo real con sugerencia e inserción instantánea al presionar **`Tab ↹`**.
- **Ajustes de Escrituras (Dock Inferior Derecho):**
  - Configuración de renglones máximos por filmina (*1, 2, 3 renglones o Sin Límite*).
  - Selector de fuentes tipográficas (*Inter, Outfit, Montserrat, Georgia, Roboto*).
  - División inteligente de versículos largos en filminas continuas respetando puntuaciones.
  - Subtítulo con cita bíblica (*Libro Cap:Versículo - Versión*) en fuente pequeña, itálica y color cian al pie de la filmina en vista previa y Audiencia.
- **Convertidor a Show:** Botón `✨ Convertir a Show` para transformar cualquier capítulo bíblico completo en una presentación permanente en la biblioteca.

#### 🗑️ Gestión de Recursos y Menú Contextual
- Menú contextual con clic derecho en canciones, fondos multimedia y Biblias personalizadas con opción `Eliminar Elemento`.
- Botón directo de papelera (`🗑️`) en la lista de Biblias.
- Atajo de teclado **`Supr` / `Delete`** para eliminar rápidamente el elemento seleccionado.

#### 🎨 Diseño de Interfaz Pro
- Panel de recursos inferior redimensionable verticalmente mediante arrastre (`#bottom-dock-resizer`).
- Disposición horizontal fluida de tarjetas de letras de canciones con etiquetado inferior (*Estrofa 1, Coro, Puente*).
- Organización de fondos de video e imágenes mediante **Carpetas Virtuales** personalizadas.

---

### 🛠️ Correcciones de Errores y Optimización

- **Actualización Instantánea de Ajustes:** Corregido el flujo de eventos para que cualquier cambio en los selectores de escrituras (*Renglones, Fuente, División*) se aplique de inmediato en la filmina en vivo.
- **Estilo Fiel de Cita Bíblica en Audiencia:** Corregidas las reglas CSS de `.slide-scripture-ref` en `audience.html` para asegurar que la referencia bíblica conserve su fuente reducida, itálica y cian sin heredar el tamaño gigante del texto principal.
- **Desplegables Interactivos:** Ajustados los eventos y propiedades de puntero (`user-select: text` y `pointer-events: auto`) en los controles `<select>` para asegurar la apertura fluida de sus listas desplegables.

---

### 📦 Empaquetado
- Soporte de empaquetado nativo para Windows (`win32 x64`) emitiendo un ejecutable portable independiente mediante `npm run package:exe`.
