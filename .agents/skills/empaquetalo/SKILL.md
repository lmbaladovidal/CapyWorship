---
name: empaquetalo
description: >-
  Flujo completo de empaquetado y release de CapyWorship. Activar siempre que el
  usuario diga "empaquetalo", "empaquétalo", "armá el release" o pida generar
  una nueva versión instalable y publicarla.
---

# Flujo de Empaquetado y Release — CapyWorship (`empaquetalo`)

Ejecutar este procedimiento completo de punta a punta cada vez que el usuario indique **"empaquetalo"** (o solicite empaquetar/publicar una versión de CapyWorship).

## 1. Versión y documentación al día
1. Revisar los cambios pendientes (`git status`, `git diff`, `git log`) y confirmar la versión objetivo `X.Y.Z` (si el usuario no indicó un salto específico y la versión actual en `package.json` ya tiene tag publicado, proponer/aplicar el incremento semver correspondiente; si aún no se publicó el tag de la versión actual, mantenerla).
2. Sincronizar la versión en:
   - `package.json` (`version`)
   - `appsettings.json` (`Application.Version`)
   - `appsettings.example.json` (`Application.Version`)
3. Actualizar `CHANGELOG.md` (única fuente oficial de verdad) con la sección de la versión `X.Y.Z`, fecha, novedades, correcciones y resumen de verificación.
4. Si hubo funcionalidades visibles para el operador o nuevos atajos/pantallas, actualizar también `README.md` y `docs/MANUAL_DE_USUARIO.md`.
5. Verificar que `npm run release:notes` extrae sin errores la sección correspondiente de `CHANGELOG.md`.

## 2. Verificación de calidad y compilación web
Ejecutar y verificar que todo termine con código de salida `0` antes de empaquetar:
1. `npm run build` (build de producción con Vite; requerido antes de los smoke tests porque `RF-64` verifica `dist/videowall.html` en repos limpios).
2. `npm run typecheck` (`tsc --noEmit` sobre contratos TypeScript/Zod).
3. `npm test` (`eslint .` + suite completa `tests/smoke-test.mjs`).

Si falla cualquier paso, corregir la causa raíz y volver a ejecutar la verificación completa.

## 3. Empaquetado local de escritorio (Windows)
1. Ejecutar `npm run dist:win` para generar en `dist-electron/`:
   - Instalador NSIS (`CapyWorship Setup <versión>.exe`) con reglas automáticas de Firewall (`build/installer.nsh`).
   - Ejecutable portable (`CapyWorship <versión>.exe`).
2. Verificar higiene de Git: confirmar que `node_modules/`, `dist/`, `dist-electron/` y `release-builds/` tengan `0` archivos trackeados (`git ls-files node_modules dist dist-electron release-builds`).

## 4. Commit, Tag y Publicación en GitHub Releases
1. Hacer commit ordenado con el formato del proyecto:
   `release: CapyWorship vX.Y.Z - <resumen breve>`
2. Crear el tag `vX.Y.Z` (si no existe ya) apuntando al commit del release.
3. Hacer `git push origin main` y `git push origin vX.Y.Z` para disparar automáticamente `.github/workflows/release.yml`, que:
   - Re-ejecuta lint, smoke tests y typecheck.
   - Extrae las notas de `CHANGELOG.md` y genera `MANUAL_DE_USUARIO.pdf`.
   - Compila instaladores para Windows (`.exe`), macOS (`.dmg`/`.zip`) y Linux (`.AppImage`).
   - Publica el GitHub Release con todos los instaladores y el manual adjuntos.

## 5. Reporte final al usuario
Informar de forma concisa:
- Versión empaquetada y rutas de los instaladores generados localmente en `dist-electron/`.
- Resultado de `typecheck`, `eslint`, cantidad de smoke tests aprobados y `vite build`.
- Hash del commit, tag `vX.Y.Z` publicado y enlace/estado del workflow de GitHub Releases.
