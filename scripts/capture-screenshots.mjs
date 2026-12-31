#!/usr/bin/env node
/**
 * Captura automáticamente capturas de pantalla limpias de CapyWorship usando Playwright
 * contra el build de producción (vite preview) y las guarda en docs/screenshots/.
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'docs', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const PORT = 4174;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Servidor preview no respondió en ${url}`);
}

const server = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { cwd: rootDir, stdio: 'ignore', shell: process.platform === 'win32' }
);

try {
  await waitForServer(`${BASE_URL}/index.html`);
  const browser = await chromium.launch({ headless: true });

  // 1. Cabina principal (1366x800)
  const desktopCtx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await desktopCtx.newPage();
  await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'networkidle' });

  const welcome = page.locator('#modal-welcome-mode.open');
  if (await welcome.isVisible({ timeout: 1500 }).catch(() => false)) {
    await page.locator('#modal-welcome-mode .welcome-choice-pro, #modal-welcome-mode button').last().click();
    await page.waitForTimeout(300);
  }

  // Proyectar la primera filmina para que el monitor de vista previa se vea activo
  await page.locator('.slide-card').first().click();
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(outDir, 'cabina-principal.png') });
  console.log('✓ docs/screenshots/cabina-principal.png');

  // 2. Búsqueda Rápida Global (Ctrl+K) con cita bíblica
  await page.keyboard.press('Control+KeyK');
  await page.waitForTimeout(250);
  await page.locator('#input-command-palette').fill('jn 3 16');
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(outDir, 'busqueda-ctrl-k.png') });
  console.log('✓ docs/screenshots/busqueda-ctrl-k.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // 3. Control Remoto móvil (390x844)
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const remotePage = await mobileCtx.newPage();
  await remotePage.goto(`${BASE_URL}/remote.html`, { waitUntil: 'networkidle' });
  await remotePage.waitForTimeout(300);
  await remotePage.screenshot({ path: path.join(outDir, 'control-remoto-movil.png') });
  console.log('✓ docs/screenshots/control-remoto-movil.png');

  await desktopCtx.close();
  await mobileCtx.close();
  await browser.close();
} finally {
  server.kill();
}
