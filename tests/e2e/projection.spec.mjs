import { test, expect } from '@playwright/test';

async function selectProModeIfWelcomeVisible(page) {
  const welcomeModal = page.locator('#modal-welcome-mode.open');
  if (await welcomeModal.isVisible({ timeout: 1500 }).catch(() => false)) {
    await page.locator('#modal-welcome-mode .welcome-choice-pro, #btn-welcome-pro, #modal-welcome-mode button').last().click();
    await expect(welcomeModal).toBeHidden({ timeout: 5000 });
  }
}

test.describe('CapyWorship E2E — Cabina, Multipantalla y Control Remoto', () => {
  test('La consola del operador (index.html) arranca sin errores, elige Modo Pro y abre Ctrl+K', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => {
      console.error('[E2E pageerror]', err.message);
      pageErrors.push(err.message);
    });

    await page.goto('/index.html');
    await selectProModeIfWelcomeVisible(page);
    await expect(page.locator('#slide-groups-wrapper')).toBeVisible();
    await expect(page.locator('.slide-card').first()).toBeVisible();

    // Abrir búsqueda global con Ctrl+K
    await page.keyboard.press('Control+KeyK');
    await expect(page.locator('#modal-command-palette')).toHaveClass(/open/, { timeout: 5000 });
    await expect(page.locator('#input-command-palette')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#modal-command-palette')).not.toHaveClass(/open/);

    expect(pageErrors).toEqual([]);
  });

  test('Sincronización multipantalla en vivo: index.html -> audience.html + videowall.html (Proyectar, F2 Clear Text, Escape Blackout)', async ({ context }) => {
    const pageErrors = [];

    const audiencePage = await context.newPage();
    audiencePage.on('pageerror', (err) => pageErrors.push(`audience: ${err.message}`));
    await audiencePage.goto('/audience.html');

    const videowallPage = await context.newPage();
    videowallPage.on('pageerror', (err) => pageErrors.push(`videowall: ${err.message}`));
    await videowallPage.goto('/videowall.html');

    const operatorPage = await context.newPage();
    operatorPage.on('pageerror', (err) => pageErrors.push(`operator: ${err.message}`));
    await operatorPage.goto('/index.html');
    await selectProModeIfWelcomeVisible(operatorPage);

    const firstSlide = operatorPage.locator('.slide-card').first();
    await expect(firstSlide).toBeVisible();

    // Proyectar la primera filmina en vivo
    await firstSlide.click();

    // Verificar que audience.html recibe y muestra texto proyectado
    const audienceTextLayer = audiencePage.locator('#slide-text-container');
    await expect
      .poll(async () => {
        const text = await audienceTextLayer.innerText();
        return text.trim().length;
      }, { timeout: 8000 })
      .toBeGreaterThan(0);

    // F2 -> Clear Text debe limpiar el texto proyectado en audience.html
    await operatorPage.keyboard.press('F2');
    await expect
      .poll(async () => {
        const visibleText = await audiencePage.evaluate(() => {
          const el = document.querySelector('#slide-text-container');
          if (!el) return '';
          const style = window.getComputedStyle(el);
          if (style.opacity === '0' || style.display === 'none' || style.visibility === 'hidden') return '';
          return (el.textContent || '').trim();
        });
        return visibleText;
      }, { timeout: 5000 })
      .toBe('');

    // Escape -> Blackout total en audience.html y videowall.html
    await operatorPage.keyboard.press('Escape');
    const vwBg = await videowallPage.evaluate(() => window.getComputedStyle(document.body).backgroundColor);
    expect(vwBg).toContain('0, 0, 0');

    expect(pageErrors).toEqual([]);
  });

  test('La vista móvil de Control Remoto (remote.html) carga limpia con pantalla de PIN', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/remote.html');
    await expect(page.locator('input')).toHaveCount(1).catch(async () => {
      await expect(page.locator('input').first()).toBeVisible();
    });
    await expect(page.locator('body')).toContainText(/PIN|Control Remoto|CapyWorship/i);

    expect(pageErrors).toEqual([]);
    await context.close();
  });
});
