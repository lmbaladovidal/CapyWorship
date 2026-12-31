# 📖 Manual de Usuario — CapyWorship

> **Versión del Software:** `v4.2.0`  
> **Propósito:** Guía integral de operación para operadores de medios, técnicos de sonido/video, pastores y líderes de alabanza en cultos, congresos y transmisiones en vivo.

---

## 📑 Tabla de Contenidos

1. [Introducción y Arquitectura de Pantallas](#1-introducción-y-arquitectura-de-pantallas)
2. [Barra Superior y Gestión de Monitores](#2-barra-superior-y-gestión-de-monitores)
3. [Sesiones por Operador y Temas ("Las 12 Tribus")](#3-sesiones-por-operador-y-temas-las-12-tribus)
4. [Gestión de Canciones, Shows y Drag & Drop](#4-gestión-de-canciones-shows-y-drag--drop)
5. [Búsqueda Rápida Global (`Ctrl + K`)](#5-búsqueda-rápida-global-ctrl--k)
6. [Módulo de Combinación Dual y Combinaciones Guardables](#6-módulo-de-combinación-dual-y-combinaciones-guardables)
7. [Avisos / Alertas Rápidas en Vivo](#7-avisos--alertas-rápidas-en-vivo)
8. [Control Remoto en Red Local (PIN, QR y Preview PPT/PDF)](#8-control-remoto-en-red-local-pin-qr-y-preview-pptpdf)
9. [Sistema de Plantillas (Templates)](#9-sistema-de-plantillas-templates)
10. [Módulo Bíblico (Scripture)](#10-módulo-bíblico-scripture)
11. [Presentaciones PowerPoint / PDF, Calendario y OBS/Resolume](#11-presentaciones-powerpoint--pdf-calendario-y-obsresolume)
12. [Atajos de Teclado y Solución de Problemas](#12-atajos-de-teclado-y-solución-de-problemas)

---

## 1. Introducción y Arquitectura de Pantallas

**CapyWorship** opera con un modelo **multipantalla sincronizado en tiempo real** mediante Electron IPC, BroadcastChannel, HTTP/SSE y WebSocket:

- **Consola del Operador (`index.html`):** Cabina principal para gestionar proyectos, canciones, medios, Biblia, sesiones y salidas.
- **Pantalla de Audiencia (`audience.html`):** Salida principal a pantalla completa para proyector/LED, Browser Source en OBS (`?transparent=1`) o navegadores en red local (LAN).
- **Videowall / Columnas (`videowall.html`):** Segunda salida nativa dedicada exclusivamente a fondos de video (sin letras ni overlays, audio silenciado) con 3 modos ante imágenes/anuncios:
  - **Mantener último video (`sticky`):** Conserva el último video en loop sin cortes.
  - **Color ambiental Blur (`blur`):** Muestra un fondo difuminado basado en la imagen proyectada.
  - **Negro Fade out (`black`):** Realiza un fundido suave a negro puro.
- **Monitor de Escenario / Stage Display (`stage.html`):** Vista de alto contraste para músicos y predicadores con reloj, temporizadores, filmina actual y siguiente filmina.
- **Control Remoto Móvil (`remote.html`):** Interfaz liviana para celulares y tablets en la misma red Wi-Fi.

---

## 2. Barra Superior y Gestión de Monitores

- **Dropdown de Monitores:** Permite asignar qué monitor físico corresponde a **Audiencia** y cuál a **Columnas (Videowall)**, elegir el modo de imagen de Columnas y abrir **Stage Display**.
- **Botones directos:** **Audiencia** y **Encender Columnas** encienden o apagan las salidas en 1 clic.
- **Menú de Herramientas:** Agrupa **Avisos / Alertas**, **Control Remoto (QR / PIN)**, **Fondo Alpha** y **Ajustes de CapyWorship** (incluyendo Modo Lite/Pro y configuración de OBS/Resolume).
- **Actualización Automática en 1 Clic:** Si existe una versión más reciente en GitHub Releases, aparece un indicador discreto en la barra superior que permite **descargar e instalar en 1 clic** (con barra de progreso en segundo plano y reinicio solo cuando vos confirmes) u omitir esa versión sin interrumpir la proyección. También podés buscar actualizaciones manualmente desde **Ajustes**.
- **Ajustes Organizados en 3 Pestañas + Multi-idioma (`ES / EN / PT`):** El modal de Ajustes ahora separa **General y Acerca de** (versión, licencia, buscar actualizaciones y Perfil Lite/Pro), **Control Remoto y Red** (Audiencia LAN + QR/PIN) e **Idioma y Respaldo** (selector de idioma Español/Inglés/Portugués y `.capybackup`).

---

## 3. Sesiones por Operador y Temas ("Las 12 Tribus")

- Desde el selector de **Sesiones**, cada operador, reunión o ministerio puede crear su propio espacio de trabajo aislado.
- **Qué se aísla por sesión:** Carpetas virtuales de medios, archivos en `local_media/`, orden de trabajo y tema visual elegido (entre los **12 temas de Las 12 Tribus**).
- **Qué se comparte globalmente:** Biblioteca de canciones/shows, plantillas, Biblias instaladas y la carpeta de sistema **Combinaciones**.
- Eliminar una sesión nunca borra canciones, plantillas ni combinaciones guardadas globales.

---

## 4. Gestión de Canciones, Shows y Drag & Drop

- **Carga individual y masiva:** Crea canciones manualmente, búscalas en línea o utiliza la **carga masiva** para importar varias canciones de una vez.
- **Etiquetas de sección:** Usa `[Estrofa 1]`, `[Coro]`, `[Puente]`, `[Pre-Coro]` o `[Outro]` para identificar bloques con colores y saltar rápidamente en vivo.
- **Reordenamiento en Projects:** Arrastra y suelta canciones en la barra lateral de **Projects** para reorganizar el orden del culto al instante.
- **Drag & Drop de Medios:**
  - Arrastra un video o imagen sobre un **Show** para asociarle un fondo automático.
  - Arrastra un medio sobre una **filmina individual** para cambiar el fondo solo en esa diapositiva (soporta **doble fondo**: lado izquierdo para Principal y lado derecho para Columnas).
- **Editor en Pantalla Completa:** Edita letras, filminas y estilos con vista previa inmediata.

---

## 5. Búsqueda Rápida Global (`Ctrl + K`)

Presiona **`Ctrl + K`** (o **`Cmd + K`** en macOS) en cualquier momento para abrir la paleta de búsqueda unificada:

- **Citas bíblicas:** Escribe formatos naturales como `jn 3 16`, `juan 3:16` o rangos como `1 cor 13:4-7`.
- **Canciones y letras:** Busca por título o por cualquier frase interna (sin importar tildes ni `ñ`).
- **Medios y Plantillas:** Encuentra videos, imágenes y plantillas de tu sesión actual.
- **Controles:** Usa `↑`/`↓` para elegir, **`Enter`** para cargar en vista previa, **`Shift + Enter`** para proyectar en vivo y **`Esc`** para cerrar.

---

## 6. Módulo de Combinación Dual y Combinaciones Guardables

En la pestaña **Combinación** puedes preparar y disparar fondos para **Salida 1 (Principal)** y **Salida 2 (Columnas)** de forma conjunta o independiente:

- **Enviar a pantallas:** Dispara ambos fondos sincronizados al mismo tiempo.
- **Envío individual:** Usa **Enviar Principal** o **Enviar Columnas** para actualizar una sola pantalla sin reiniciar ni cortar la otra.
- **Cola de Combinación:** Encola videos para encadenar transiciones automáticas en vivo.
- **Guardar Combinación (`v3.10.0`):** Haz clic en **Guardar combinación**, asigna un nombre (y descripción opcional) y quedará guardada en la carpeta global **Combinaciones** con tarjeta dividida **50/50 (`P` / `C`)**. Podrás proyectarla en 1 clic desde **Show → Media / Sesión** en cualquier sesión.

---

## 7. Avisos / Alertas Rápidas en Vivo

Desde el menú de herramientas abre **Avisos / Alertas** para mostrar mensajes urgentes (por ejemplo, número de niño en Kids o patente de estacionamiento) sin interrumpir las letras ni el video:

- Configura texto, duración (`15s`, `20s`, `30s` o `Manual`), posición (4 esquinas o banner inferior), opacidad y tamaño de fuente.
- Cambiar de diapositiva o presionar `Clear Text` no borra el aviso; solo se retira al vencer el temporizador, pulsar **Clear Alert** o activar **Blackout (`Esc`)**.

---

## 8. Control Remoto en Red Local (PIN, QR y Preview PPT/PDF)

1. Abre **Herramientas → Control Remoto (QR / PIN)**.
2. Escanea el código **QR** desde un celular o tablet conectado a la misma red Wi-Fi (o ingresa la URL mostrada, por ejemplo `http://<IP-LOCAL>:3456/remote` o `http://capyworship.local:3456/remote`).
3. Ingresa el **PIN de seguridad** que aparece en pantalla.
4. Desde el celular podrás avanzar/retroceder diapositivas, elegir canciones del proyecto, limpiar capas y ver en vivo la **vista previa de diapositivas PPT/PDF** tanto en **EN PANTALLA** como en **SIGUIENTE**.
5. Si necesitas revocar accesos, presiona **Regenerar PIN** para desconectar sesiones anteriores al instante.

> **Firewall de Windows:** El instalador oficial de Windows (`Setup.exe`) crea automáticamente las reglas entrantes para `TCP 3456` y `UDP 5353`. Si utilizas la versión portable, asegúrate de permitir el acceso en red privada/pública cuando Windows lo solicite.

---

## 9. Sistema de Plantillas (Templates)

- **Ámbitos separados:** Administra plantillas de **Canciones** y plantillas de **Versículos** de forma independiente.
- Personaliza tipografía (incluyendo fuentes del sistema), tamaño, mayúsculas, alineación, contorno, sombra, márgenes y color de cita bíblica.
- Asigna una plantilla exclusiva a un show en 1 clic o edítala con reflejo inmediato en vivo.

---

## 10. Módulo Bíblico (Scripture)

- Selecciona libros con autocompletado mediante **`Tab`**, navega capítulos/versículos o busca por texto.
- Descarga nuevas versiones desde el catálogo en línea o importa archivos `.json` locales.
- Configura el máximo de renglones por filmina y convierte rangos completos (ej. `genesis 1:10-11`) en un Show listo para el culto.

---

## 11. Presentaciones PowerPoint / PDF, Calendario y OBS/Resolume

- **PPT / PDF:** Importa presentaciones directamente como shows navegables con miniaturas y soporte de preview en Control Remoto.
- **Calendario:** Agenda cultos, ensayos y eventos con proyección rápida de anuncios.
- **OBS / Spout / Resolume Arena:** Agrega `http://127.0.0.1:3456/audience.html?transparent=1` como *Browser Source* en OBS y activa **Fondo Alpha** cuando necesites sobreimpresión transparente (Lower Thirds / letras sobre cámara en vivo). También puedes configurar disparos REST hacia Resolume Arena desde **Ajustes**.

---

## 12. Atajos de Teclado y Solución de Problemas

### Atajos Esenciales

| Tecla | Función |
| :--- | :--- |
| **`Ctrl + K`** / **`Cmd + K`** | Búsqueda Rápida Global |
| **`Espacio`** / **`→`** | Siguiente diapositiva |
| **`←`** | Diapositiva anterior |
| **`F2`** | Limpiar Texto (`Clear Text`) |
| **`F3`** | Limpiar Fondo Multimedia (`Clear Media`) |
| **`F4`** | Limpiar Overlays (`Clear Overlays`) |
| **`Esc`** | Limpiar Todo / Blackout (`Clear All`) |
| **`Tab`** | Autocompletar libro bíblico |
| **`Supr` / `Delete`** | Eliminar elemento seleccionado |

### Solución de Problemas Frecuentes

- **El celular no conecta al Control Remoto:** Verifica que ambos dispositivos estén en la misma red Wi-Fi (sin aislamiento de clientes AP), usa el QR con IP directa y comprueba que el puerto `3456` esté permitido en el Firewall.
- **Un video guardado aparece como "Faltante":** El archivo original fue movido o eliminado del disco; vuelve a importarlo en tu biblioteca y actualiza la combinación o el show.
- **No se escucha el audio de un video:** Verifica el botón de audio (Mute/Unmute) y el vúmetro junto al monitor de vista previa en cabina.
