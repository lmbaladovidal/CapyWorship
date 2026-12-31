# 🦫 CapyWorship — MULTIMEDIOS • Tech for the Kingdom

> **Aplicación de escritorio nativa (`v4.2.0`) para transmisión en vivo, proyección multipantalla (Audiencia + Videowall/Columnas + Monitor de Escenario), Control Remoto en Red Local con PIN/QR, Sesiones por Operador, Combinaciones de Video Guardables, Respaldo en 1 Clic (`.capybackup`), Actualización Automática (`electron-updater`), Multi-idioma (`ES/EN/PT`), Avisos Rápidos, Búsqueda Global `Ctrl+K` e integración OBS / Resolume Arena.**

![Version 4.2.0](https://img.shields.io/badge/Version-4.2.0-FF7A00.svg)
![License MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Electron](https://img.shields.io/badge/Electron-43.4.1-47848F?logo=electron&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5.x-646CFF?logo=vite&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-brightgreen)

---

## 🌟 Descripción General

**CapyWorship** es una estación de control multimedia de código abierto pensada para iglesias, congresos, transmisiones en vivo y eventos escénicos. Construida con **Electron y Vite**, ofrece operación fluida en cabina con múltiples salidas sincronizadas en tiempo real, control remoto desde celulares en red local, gestión bíblica inteligente, interfaz multi-idioma (**ES / EN / PT**) y soporte nativo para **OBS / Spout / Resolume Arena**.

---

## 📸 Capturas de Pantalla

| Cabina Principal (Proyección en Vivo) | Búsqueda Rápida Global (`Ctrl + K`) |
| :---: | :---: |
| ![Cabina Principal](./docs/screenshots/cabina-principal.png) | ![Búsqueda Rápida Global](./docs/screenshots/busqueda-ctrl-k.png) |

<p align="center">
  <strong>Control Remoto en Red Local (Vista Móvil <code>/remote</code>)</strong><br/>
  <img src="./docs/screenshots/control-remoto-movil.png" alt="Control Remoto Móvil" width="240" />
</p>

---

## 🚀 Características Principales

### 🖥️ Proyección Multipantalla y Red Local
- **Pantalla de Audiencia (`audience.html`):** Salida principal a pantalla completa para proyectores, pantallas LED o Browser Source con canal Alpha en OBS (`http://127.0.0.1:3456/audience.html?transparent=1`), además de proyección directa por **Red Local (LAN)** y descubrimiento **mDNS** (`capyworship.local`).
- **Salida Nativa para Videowall / Columnas (`videowall.html`):** Segunda salida independiente para fondos de video sin letras ni overlays, con modos configurables ante imágenes/anuncios (**Mantener último video**, **Color ambiental Blur** o **Negro Fade out**).
- **Monitor de Escenario / Stage Display (`stage.html`):** Vista de alto contraste para predicadores y músicos con reloj, temporizadores regresivos, diapositiva actual y vista previa de la siguiente filmina.

### 🧩 Módulo de Combinación Dual y Combinaciones Guardables *(v3.5.0 – v3.10.0)*
- **Combinación de Fondos Principal + Columnas:** Dispara videos/imágenes sincronizados en ambas pantallas o envía **individualmente solo Principal o solo Columnas** sin cortar ni reiniciar la otra salida.
- **Combinaciones Guardables + Carpeta Virtual Global:** Guarda combinaciones recurrentes en almacenamiento global (`library/combinations/`), accesibles desde cualquier sesión en la carpeta de sistema **Combinaciones** con **tarjetas divididas 50/50 (`P` / `C`)** listas para proyectar en 1 clic.
- **Doble Fondo en Filminas y Drag & Drop sobre Shows:** Arrastra medios directamente sobre un show o sobre una filmina individual (incluyendo modo izquierdo Principal + derecho Columnas).

### 📱 Control Remoto en Red Local con PIN, QR y Preview PPT/PDF *(v3.7.0 – v3.8.1)*
- **Acceso desde cualquier celular o tablet (`/remote`):** Emparejamiento instantáneo mediante código **QR offline** (priorizando IP directa de LAN + respaldo mDNS) protegido por **PIN** y límite de intentos.
- **Sincronización WebSocket en tiempo real:** Avance de diapositivas, cambio de shows, limpieza por capas y **vista previa de diapositivas PPT/PDF** en vivo (`EN PANTALLA` y `SIGUIENTE`).
- **Reglas Automáticas de Firewall en Windows (`v3.7.1`):** El instalador NSIS configura automáticamente las reglas entrantes para `TCP 3456` (LAN/Remoto) y `UDP 5353` (mDNS), y las limpia al desinstalar.

### 🗂️ Sesiones por Operador, 12 Temas y Agilidad en Cabina *(v3.6.0 – v3.9.0)*
- **Sesiones Aisladas (Workspaces):** Cada operador o ministerio puede mantener sus carpetas virtuales y medios locales aislados compartiendo la biblioteca global de canciones y plantillas.
- **12 Temas Visuales ("Las 12 Tribus"):** Personalización visual independiente por sesión y conmutador de **Modo Lite / Pro**.
- **Búsqueda Rápida Global (`Ctrl + K` / `Cmd + K`):** Busca en milisegundos citas bíblicas (`jn 3 16`, `1 cor 13:4-7`), títulos o frases internas de letras, medios de sesión y plantillas.
- **Avisos / Alertas Rápidas sobre la Proyección:** Capa independiente (`z-index: 90`) para mensajes urgentes (Kids, estacionamiento, avisos) sin interrumpir el video ni las letras.
- **Reordenamiento Drag & Drop en Projects**, **Respaldo / Migración en 1 Clic (`.capybackup`)** y **Actualización Automática en 1 Clic (`electron-updater`)** conectada a GitHub Releases.

### 📖 Biblia, Canciones, Plantillas y Presentaciones
- **Navegador Bíblico Avanzado:** Autocompletado con `Tab`, catálogo online e importación de archivos `.json`, división automática de versículos largos y plantillas independientes para Escrituras.
- **Librería de Canciones + Carga Masiva:** Búsqueda online, importación masiva de canciones, etiquetas de sección (`[Coro]`, `[Estrofa]`, `[Puente]`) y editor en pantalla completa.
- **Importación de PowerPoint / PDF** y **Calendario de Eventos** con proyección directa de anuncios.
- **Motor de Transiciones y Audio:** Transiciones `Cut` / `Fade` (100ms–1000ms) independientes para texto y media, velocidad de reproducción (`0.25x`–`2x`), cola de videos y vúmetro RMS en vivo.

---

## ⬇️ Descarga e Instalación (Usuarios Finales)

No necesitas conocimientos de programación ni instalar Node.js:

1. Ingresa a la pestaña **[Releases](https://github.com/lmbaladovidal/CapyWorship/releases)** del repositorio.
2. Descarga el instalador correspondiente a tu sistema operativo:
   - **Windows:** `CapyWorship-Setup-<version>.exe` (instalador con reglas de Firewall incluidas) o versión portable `.exe`.
   - **macOS:** `CapyWorship-<version>.dmg`
   - **Linux:** `CapyWorship-<version>.AppImage`
3. Consulta el **[Manual de Usuario](./docs/MANUAL_DE_USUARIO.md)** (también disponible en cada Release).

---

## 📚 Documentación

| Documento | Descripción |
| :--- | :--- |
| 📖 **[Manual de Usuario](./docs/MANUAL_DE_USUARIO.md)** | Guía práctica paso a paso para operadores de cabina, sesiones, control remoto y atajos. |
| 📝 **[Changelog Oficial](./CHANGELOG.md)** | Historial completo y actualizado de versiones y novedades (`v4.2.0`). |
| 📋 **[Requerimientos Funcionales](./docs/REQUERIMIENTOS_FUNCIONALES.md)** | Especificación funcional del sistema. |
| 🧪 **[Guía de Pruebas de Humo](./docs/SMOKE_TEST.md)** | Cobertura de la suite automatizada (144+ pruebas). |
| ⚙️ **[Configuración de Ejemplo](./appsettings.example.json)** | Plantilla documentada de puertos, red local y Resolume. |

---

## ⌨️ Atajos de Teclado Principales

| Tecla / Combinación | Acción |
| :--- | :--- |
| **`Ctrl + K`** / **`Cmd + K`** | Abrir Búsqueda Rápida Global (Biblia, Canciones, Medios, Plantillas) |
| **`Espacio`** / **`Flecha Derecha`** | Siguiente Diapositiva |
| **`Flecha Izquierda`** | Diapositiva Anterior |
| **`F2`** | Limpiar Texto (`Clear Text`) |
| **`F3`** | Limpiar Fondo Multimedia (`Clear Media`) |
| **`F4`** | Limpiar Overlays (`Clear Overlays`) |
| **`Escape`** | Limpiar Todo / Blackout (`Clear All`) |
| **`Tab ↹`** | Autocompletar libro en el buscador bíblico |
| **`Supr` / `Delete`** | Eliminar elemento seleccionado |

---

## 💻 Desarrollo Local

### Prerrequisitos
- **Node.js** `v20+` (recomendado LTS) y **npm** `v10+`.

### Instalación y Comandos

```bash
# 1. Clonar el repositorio
git clone https://github.com/lmbaladovidal/CapyWorship.git
cd CapyWorship

# 2. Instalar dependencias
npm install

# 3. (Opcional) Personalizar configuración local sin tocar appsettings.json
cp appsettings.example.json appsettings.local.json

# 4. Ejecutar en modo desarrollo (Vite) o con Electron nativo
npm run dev
npm run electron:start

# 5. Ejecutar suite de calidad (ESLint + Smoke Tests + Typecheck)
npm test
npm run typecheck
```

### Compilación de Instaladores

```bash
# Compilar instalador del sistema operativo actual (electron-builder)
npm run electron:build

# Compilar por plataforma específica
npm run dist:win
npm run dist:mac
npm run dist:linux

# Extraer notas de la última versión desde CHANGELOG.md
npm run release:notes
```

> Los artefactos compilados se generan en `dist-electron/` (excluido de Git). Las publicaciones oficiales se automatizan mediante GitHub Actions al crear un tag `v*.*.*`.

---

## 📜 Licencia

Este proyecto está bajo la Licencia **MIT**. Consulta el archivo [LICENSE](./LICENSE) para obtener más detalles.
