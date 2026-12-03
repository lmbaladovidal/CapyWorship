/**
 * CapyWorship - System Info Helpers (Windows OS Monitor Numbers & Installed System Fonts)
 * Uses only Node.js built-in modules (no external npm dependencies).
 */
const { execFile } = require('child_process');

let cachedSystemFonts = null;

function execFileUtf8(cmd, args, timeoutMs = 4000) {
  return new Promise((resolve) => {
    try {
      execFile(
        cmd,
        args,
        {
          encoding: 'utf8',
          timeout: timeoutMs,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true
        },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(null);
            return;
          }
          resolve(stdout);
        }
      );
    } catch {
      resolve(null);
    }
  });
}

function parseDisplayNumberFromDeviceName(deviceName) {
  const match = String(deviceName || '').match(/DISPLAY(\d+)/i);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isInteger(num) && num >= 1 ? num : null;
}

async function getWindowsScreensInfo() {
  if (process.platform !== 'win32') return [];
  const psScript = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$items = @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object { [PSCustomObject]@{ DeviceName = $_.DeviceName; Primary = [bool]$_.Primary; X = $_.Bounds.X; Y = $_.Bounds.Y; Width = $_.Bounds.Width; Height = $_.Bounds.Height } })',
    'ConvertTo-Json -InputObject $items -Compress'
  ].join('; ');

  const raw = await execFileUtf8('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], 4000);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw.trim());
    const list = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
    return list
      .map((item) => ({
        deviceName: String(item.DeviceName || ''),
        osIndex: parseDisplayNumberFromDeviceName(item.DeviceName),
        primary: Boolean(item.Primary),
        x: Number(item.X) || 0,
        y: Number(item.Y) || 0,
        width: Number(item.Width) || 0,
        height: Number(item.Height) || 0
      }))
      .filter((item) => item.osIndex !== null);
  } catch {
    return [];
  }
}

/**
 * Empareja los monitores devueltos por Electron (`screen.getAllDisplays()`) con los números
 * reales de pantalla del sistema operativo (`\\.\DISPLAY1`, `\\.\DISPLAY2`, etc.) usando
 * sus coordenadas/tamaño (tanto lógicos como escalados por DPI) y el indicador de pantalla principal.
 */
function mapDisplaysWithOsNumbers(electronDisplays, primaryDisplayId, winScreens = []) {
  if (!Array.isArray(electronDisplays)) return [];

  const remainingWin = Array.isArray(winScreens) ? winScreens.slice() : [];
  const usedOsNumbers = new Set();

  const matchDisplayToWin = (d, isPrimary) => {
    if (remainingWin.length === 0) return null;
    const b = d.bounds || { x: 0, y: 0, width: 0, height: 0 };
    const sf = Number(d.scaleFactor) > 0 ? Number(d.scaleFactor) : 1;

    const candidates = [
      { x: b.x, y: b.y, w: b.width, h: b.height },
      { x: Math.round(b.x * sf), y: Math.round(b.y * sf), w: Math.round(b.width * sf), h: Math.round(b.height * sf) }
    ];

    let bestIdx = -1;
    let bestScore = Infinity;

    for (let i = 0; i < remainingWin.length; i++) {
      const ws = remainingWin[i];
      for (const c of candidates) {
        const dx = Math.abs(ws.x - c.x);
        const dy = Math.abs(ws.y - c.y);
        const dw = Math.abs(ws.width - c.w);
        const dh = Math.abs(ws.height - c.h);
        const primaryPenalty = ws.primary === isPrimary ? 0 : 10000;
        const score = dx + dy + dw + dh + primaryPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }

    // Aceptar coincidencia exacta o muy cercana (tolerancia por redondeo DPI)
    if (bestIdx >= 0 && bestScore <= 200) {
      const [matched] = remainingWin.splice(bestIdx, 1);
      return matched;
    }

    // Respaldo: si coincide la bandera de monitor principal y es única
    if (isPrimary) {
      const pIdx = remainingWin.findIndex((ws) => ws.primary);
      if (pIdx >= 0) {
        const [matched] = remainingWin.splice(pIdx, 1);
        return matched;
      }
    }
    return null;
  };

  const mapped = electronDisplays.map((d, arrayIdx) => {
    const isPrimary = d.id === primaryDisplayId;
    const matched = matchDisplayToWin(d, isPrimary);
    let osIndex = matched ? matched.osIndex : null;
    if (osIndex !== null && usedOsNumbers.has(osIndex)) {
      osIndex = null;
    }
    if (osIndex !== null) {
      usedOsNumbers.add(osIndex);
    }
    return {
      id: d.id,
      index: osIndex,
      fallbackIndex: arrayIdx + 1,
      bounds: d.bounds,
      isPrimary,
      label: typeof d.label === 'string' ? d.label.trim() : '',
      deviceName: matched ? matched.deviceName : ''
    };
  });

  // Asignar números libres a cualquier monitor que no pudo emparejarse
  let nextFree = 1;
  for (const item of mapped) {
    if (item.index === null) {
      while (usedOsNumbers.has(nextFree)) nextFree++;
      item.index = nextFree;
      usedOsNumbers.add(nextFree);
    }
    delete item.fallbackIndex;
  }

  // Ordenar por el número real de monitor del sistema (1, 2, 3...)
  mapped.sort((a, b) => a.index - b.index);
  return mapped;
}

async function getSystemFonts() {
  if (Array.isArray(cachedSystemFonts) && cachedSystemFonts.length > 0) {
    return cachedSystemFonts;
  }

  let fonts = [];
  if (process.platform === 'win32') {
    const psScript = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Drawing',
      '$f = @((New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name } | Sort-Object -Unique)',
      'ConvertTo-Json -InputObject $f -Compress'
    ].join('; ');
    const raw = await execFileUtf8('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], 6000);
    if (raw) {
      try {
        const parsed = JSON.parse(raw.trim());
        if (Array.isArray(parsed)) {
          fonts = parsed.filter((name) => typeof name === 'string' && name.trim().length > 0);
        }
      } catch { /* ignore */ }
    }
  } else {
    const raw = await execFileUtf8('fc-list', [':', 'family'], 5000);
    if (raw) {
      const set = new Set();
      for (const line of raw.split(/\r?\n/)) {
        for (const part of line.split(',')) {
          const name = part.trim();
          if (name) set.add(name);
        }
      }
      fonts = Array.from(set).sort((a, b) => a.localeCompare(b));
    }
  }

  if (fonts.length > 0) {
    cachedSystemFonts = fonts;
  }
  return fonts;
}

module.exports = {
  getSystemFonts,
  getWindowsScreensInfo,
  mapDisplaysWithOsNumbers,
  parseDisplayNumberFromDeviceName
};
