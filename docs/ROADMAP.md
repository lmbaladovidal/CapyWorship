# 🗺️ Roadmap y Plan de Acción — CapyWorship

Documento vivo con las próximas mejoras planificadas, su prioridad y las ideas en espera (*stand-by*) para futuras versiones de **CapyWorship** (`v4.x`).

---

## ✅ Fase 1 — Cabina y Confiabilidad Operativa (`v4.1.0` — Completada)

### 1.1 Backup y Restauración en 1 Clic (`.capybackup` / `.zip`)
- **Objetivo:** Permitir exportar e importar toda la información de la iglesia en un único archivo para respaldos periódicos o migración de PC sin perder nada.
- **Alcance:**
  - Exportar: canciones/shows, plantillas (canciones y escrituras), sesiones y carpetas virtuales, combinaciones guardadas (`library/combinations/`), configuraciones y opcionalmente medios locales.
  - Importar con vista previa de contenido y respaldo automático preventivo del estado actual antes de sobrescribir.
  - Botones dedicados en **Ajustes → Respaldo y Migración**.

### 1.2 Actualización Automática con 1 Clic (`electron-updater`)
- **Objetivo:** Evolucionar el aviso actual de GitHub Releases para que el operador pueda descargar e instalar la nueva versión desde dentro de CapyWorship.
- **Alcance:**
  - Integración de `electron-updater` en `main.js` leyendo los artefactos `latest.yml` ya publicados por `.github/workflows/release.yml`.
  - Descarga en segundo plano con barra de progreso discreta (sin interrumpir la proyección en vivo).
  - Botón **"Reiniciar e instalar actualización"** solo cuando el operador lo decida.

---

## ✅ Fase 2 — Arquitectura, Contratos y Testing E2E (`v4.2.0` — Completada)

### 2.1 Modularización de `src/js/app.js` y Code-Splitting en Vite
- **Objetivo:** Reducir complejidad, acelerar el arranque y eliminar la advertencia de bundle >500 KB en Vite.
- **Alcance:**
  - Extraer `src/js/app.js` (+8.000 líneas) en módulos enfocados por dominio:
    - `src/js/ui/shows-panel.js`
    - `src/js/ui/combination-panel.js`
    - `src/js/ui/scripture-panel.js`
    - `src/js/ui/templates-panel.js`
    - `src/js/ui/remote-modal.js`
    - `src/js/ui/sessions-ui.js`
  - Configurar `manualChunks` en `vite.config.js` (separando `pdfjs-dist`, `lucide`, etc.).

### 2.2 Validación Zod en Tiempo de Ejecución (Contratos IPC, SSE y WebSocket)
- **Objetivo:** Activar los contratos tipados de `src/contracts/ipc-and-sync.ts` en los puntos de entrada reales de la app para evitar errores silenciosos entre ventanas (`index`, `audience`, `videowall`, `stage`, `remote`).
- **Alcance:**
  - Validar comandos entrantes en `electron/remote-control.js` (`RemoteCommandSchema`) rechazando payloads malformados antes de ejecutarlos.
  - Validar payloads de sincronización en `src/js/broadcast.js` (`ProjectionPayloadSchema` / `BroadcastMessageSchema`) y configuración en `electron/local-audience-server.js` (`AppSettingsSchema`).
  - Ampliar contratos a **Sesiones**, **Combinaciones Guardadas** y **Backup/Restauración**.
  - Agregar pruebas unitarias de validación en `tests/smoke-test.mjs` y mantener `npm run typecheck` en verde.
- **Principio de seguridad en vivo:** Nunca crashear una pantalla durante un culto por un campo inesperado; usar siempre `safeParse`, descartar únicamente comandos inválidos del Control Remoto y registrar advertencias claras en consola/logs.

### 2.3 Tests E2E Reales con Playwright
- **Objetivo:** Complementar los 144 smoke tests unitarios con pruebas de navegador reales extremo a extremo.
- **Escenarios mínimos:**
  1. Arranque de consola (`index.html`) y apertura/sincronización con `audience.html` y `videowall.html`.
  2. Cambio de filmina, `Clear Text`, `Clear Media` y `Blackout`.
  3. Emparejamiento y comando desde Control Remoto (`/remote`) con PIN válido e inválido.
  4. Proyección de una Combinación guardada 50/50.
- Integración en `.github/workflows/ci.yml`.

---

## ✅ Fase 3 — Adopción, Presentación y Comunidad (`v4.3.0` — Completada)

### 3.1 Capturas de Pantalla y GIFs en `README.md`
- Capturas limpias (incluso automatizables con Playwright) de:
  - Cabina principal y temas *Las 12 Tribus*.
  - Módulo Combinación dual y tarjetas 50/50.
  - Control Remoto móvil con QR y preview PPT/PDF.
  - Búsqueda Global `Ctrl + K`.

### 3.2 Soporte Multi-idioma (`i18n`: Español / Inglés / Portugués)
- Diccionario liviano `src/i18n/{es,en,pt}.json` con selector en **Ajustes** y persistencia local.
- Español (`es`) como idioma por defecto.

---

## ⏸️ En Stand-by (Evaluar más adelante)

- **Mensajes privados a Escenario (`Stage Display`):** Avisos exclusivos para predicadores/músicos en `stage.html` sin mostrarse en Audiencia (en pausa hasta que se comience a usar monitor de escenario en los cultos).
- **API HTTP para Stream Deck / Bitfocus Companion:** Endpoints dedicados (`/api/cmd/next`, `/api/cmd/blackout`, etc.) para botoneras físicas externas. Hoy cubierto en la práctica por el teclado de cabina y el Control Remoto móvil (`/remote`); retomar si en el futuro se integra hardware de automatización o switcher OBS/ATEM.
