#!/usr/bin/env node
/**
 * Extrae automáticamente las notas de la versión solicitada (o la más reciente)
 * desde CHANGELOG.md para usarlas en GitHub Releases o publicaciones locales.
 *
 * Uso:
 *   node scripts/generate-release-notes.mjs            # Usa la versión de package.json
 *   node scripts/generate-release-notes.mjs 3.10.0     # Extrae v3.10.0 específicamente
 *   node scripts/generate-release-notes.mjs --out release-notes.md
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
let targetVersion = null;
let outFile = null;

for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--out' && args[i + 1]) {
    outFile = args[i + 1];
    i += 1;
  } else if (!args[i].startsWith('--') && !targetVersion) {
    targetVersion = args[i].replace(/^v/i, '');
  }
}

if (!targetVersion) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  targetVersion = String(pkg.version || '').replace(/^v/i, '');
}

const changelogPath = path.join(rootDir, 'CHANGELOG.md');
const changelog = fs.readFileSync(changelogPath, 'utf8');

// Divide por encabezados de nivel 2 (## ...)
const sections = changelog.split(/\r?\n(?=##\s)/);
const escapedVersion = targetVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const versionRegex = new RegExp(`^##\\s+.*\\b${escapedVersion}\\b`, 'm');

const matchedSection = sections.find((section) => versionRegex.test(section));

if (!matchedSection) {
  console.error(`No se encontró una sección en CHANGELOG.md para la versión ${targetVersion}`);
  process.exit(1);
}

const cleaned = matchedSection.replace(/\r?\n---\s*$/, '').trim() + '\n';

if (outFile) {
  fs.writeFileSync(path.resolve(process.cwd(), outFile), cleaned, 'utf8');
  console.log(`Notas de versión v${targetVersion} escritas en ${outFile}`);
} else {
  process.stdout.write(cleaned);
}
