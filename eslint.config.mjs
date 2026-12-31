// Lint mínimo y rápido que corre dentro de `npm test`.
// Objetivo: detectar en segundos identificadores sin declarar (`no-undef`), la clase de error que en v3.1.0 rompió la
// proyección (`isStageModePlaying` usado en app.js sin declarar: ReferenceError en cada notify()).
// No es una guía de estilo: solo se activan reglas que señalan errores reales en ejecución.
import globals from 'globals';

const runtimeErrorRules = {
  'no-undef': 'error'
};

export default [
  {
    ignores: ['dist/**', 'dist-electron/**', 'release-builds/**', 'node_modules/**', 'public/**']
  },
  {
    // Renderer (operador y salidas): ES modules en el navegador
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser }
    },
    rules: runtimeErrorRules
  },
  {
    // Proceso principal de Electron y módulos de electron/: CommonJS en Node
    files: ['main.js', 'electron/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node }
    },
    rules: runtimeErrorRules
  },
  {
    // Preload: CommonJS con acceso a window/document
    files: ['preload.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.browser }
    },
    rules: runtimeErrorRules
  },
  {
    // Pruebas y configuración de build: ES modules en Node (incluye browser globals para page.evaluate en E2E)
    files: ['tests/**/*.mjs', 'vite.config.js', 'eslint.config.mjs', 'playwright.config.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser }
    },
    rules: runtimeErrorRules
  }
];
