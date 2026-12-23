/**
 * CapyWorship - Verificador silencioso de nuevas versiones (GitHub Releases)
 * Consulta https://api.github.com/repos/lmbaladovidal/CapyWorship/releases/latest
 * con timeout de 5s, comparación semver, caché de 12h (rate-limit safe) y persistencia de versión omitida.
 */
const https = require('https');
const fs = require('fs');
const { writeFileAtomicSync } = require('./atomic-write');

const DEFAULT_REPO = 'lmbaladovidal/CapyWorship';
const DEFAULT_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12 horas
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_STARTUP_DELAY_MS = 7000; // 7s (rango 5-10s)

function normalizeVersionString(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^[vV]+/, '');
}

function parseSemver(raw) {
  const cleaned = normalizeVersionString(raw);
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || ''
  };
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  // Release estable > prerelease (ej. 3.9.0 > 3.9.0-beta.1)
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease !== pb.prerelease) {
    return pa.prerelease > pb.prerelease ? 1 : -1;
  }
  return 0;
}

function isNewerVersion(latestTag, currentVersion) {
  return compareSemver(latestTag, currentVersion) > 0;
}

function pickInstallerDownloadUrl(release) {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const validAssets = assets.filter(
    (a) => a && typeof a.browser_download_url === 'string' && /^https:\/\//i.test(a.browser_download_url)
  );
  const setupExe = validAssets.find((a) => /setup.*\.exe$/i.test(a.name || ''));
  if (setupExe) return setupExe.browser_download_url;
  const anyExe = validAssets.find((a) => /\.exe$/i.test(a.name || ''));
  if (anyExe) return anyExe.browser_download_url;
  return typeof release?.html_url === 'string' && /^https:\/\//i.test(release.html_url)
    ? release.html_url
    : '';
}

function defaultHttpsJsonFetcher(url, { headers = {}, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, res) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(res);
    };

    const req = https.get(url, { headers }, (res) => {
      const statusCode = res.statusCode || 0;
      const chunks = [];
      let totalBytes = 0;
      const MAX_BYTES = 512 * 1024; // 512 KB máx para metadata JSON

      res.on('data', (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes <= MAX_BYTES) {
          chunks.push(chunk);
        } else {
          res.destroy();
          finish(new Error('Respuesta de GitHub demasiado grande'));
        }
      });

      res.on('end', () => {
        const rawText = Buffer.concat(chunks).toString('utf8');
        let body = null;
        if (rawText) {
          try {
            body = JSON.parse(rawText);
          } catch (_) {
            body = null;
          }
        }
        finish(null, { statusCode, body });
      });

      res.on('error', (err) => finish(err));
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timeout tras ${timeoutMs}ms`));
    });

    req.on('error', (err) => finish(err));
  });
}

class UpdateChecker {
  constructor({
    currentVersion = '0.0.0',
    statePath = null,
    repo = DEFAULT_REPO,
    checkIntervalMs = DEFAULT_CHECK_INTERVAL_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fetcher = null,
    onUpdateAvailable = () => {}
  } = {}) {
    this.currentVersion = normalizeVersionString(currentVersion) || '0.0.0';
    this.statePath = statePath;
    this.repo = repo || DEFAULT_REPO;
    this.checkIntervalMs = Number(checkIntervalMs) > 0 ? Number(checkIntervalMs) : DEFAULT_CHECK_INTERVAL_MS;
    this.timeoutMs = Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_TIMEOUT_MS;
    this.fetcher = typeof fetcher === 'function' ? fetcher : defaultHttpsJsonFetcher;
    this.onUpdateAvailable = typeof onUpdateAvailable === 'function' ? onUpdateAvailable : () => {};

    this.startupTimer = null;
    this.state = this._loadState();
    this.availableUpdate = this._evaluateRelease(this.state.lastRelease);
  }

  _loadState() {
    const empty = { skippedVersion: null, lastCheckedAt: 0, lastRelease: null };
    if (!this.statePath || typeof this.statePath !== 'string') return empty;
    try {
      if (!fs.existsSync(this.statePath)) return empty;
      const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object') return empty;
      return {
        skippedVersion: typeof parsed.skippedVersion === 'string' ? normalizeVersionString(parsed.skippedVersion) : null,
        lastCheckedAt: Number(parsed.lastCheckedAt) || 0,
        lastRelease: parsed.lastRelease && typeof parsed.lastRelease === 'object' ? parsed.lastRelease : null
      };
    } catch (err) {
      console.warn('[UpdateChecker] No se pudo leer estado persistido:', err?.message || err);
      return empty;
    }
  }

  _saveState() {
    if (!this.statePath || typeof this.statePath !== 'string') return;
    try {
      writeFileAtomicSync(this.statePath, JSON.stringify(this.state, null, 2));
    } catch (err) {
      console.warn('[UpdateChecker] No se pudo guardar estado persistido:', err?.message || err);
    }
  }

  _evaluateRelease(releaseInfo) {
    if (!releaseInfo || typeof releaseInfo !== 'object') return null;
    const latestVersion = normalizeVersionString(releaseInfo.version || releaseInfo.tagName || '');
    if (!latestVersion || !parseSemver(latestVersion)) return null;
    if (!isNewerVersion(latestVersion, this.currentVersion)) return null;
    if (this.state.skippedVersion && compareSemver(latestVersion, this.state.skippedVersion) === 0) {
      return null;
    }
    return {
      version: latestVersion,
      tagName: releaseInfo.tagName || `v${latestVersion}`,
      name: releaseInfo.name || `CapyWorship v${latestVersion}`,
      htmlUrl: releaseInfo.htmlUrl || `https://github.com/${this.repo}/releases/latest`,
      downloadUrl: releaseInfo.downloadUrl || releaseInfo.htmlUrl || `https://github.com/${this.repo}/releases/latest`,
      publishedAt: releaseInfo.publishedAt || null,
      currentVersion: this.currentVersion
    };
  }

  getAvailableUpdate() {
    this.availableUpdate = this._evaluateRelease(this.state.lastRelease);
    return this.availableUpdate;
  }

  skipVersion(version) {
    const normalized = normalizeVersionString(version || this.availableUpdate?.version || '');
    if (!normalized) return { ok: false, skippedVersion: this.state.skippedVersion };
    this.state.skippedVersion = normalized;
    this._saveState();
    this.availableUpdate = this._evaluateRelease(this.state.lastRelease);
    return { ok: true, skippedVersion: normalized };
  }

  scheduleStartupCheck(delayMs = DEFAULT_STARTUP_DELAY_MS) {
    this.cancel();
    const safeDelay = Math.max(0, Number(delayMs) || DEFAULT_STARTUP_DELAY_MS);
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      this.checkForUpdates({ force: false }).catch(() => {});
    }, safeDelay);
    if (typeof this.startupTimer.unref === 'function') {
      this.startupTimer.unref();
    }
  }

  cancel() {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }

  async checkForUpdates({ force = false, now = Date.now() } = {}) {
    // Respetar ventana de caché (12-24h) para evitar golpear la API de GitHub innecesariamente
    if (!force && this.state.lastCheckedAt > 0 && now - this.state.lastCheckedAt < this.checkIntervalMs) {
      const cached = this.getAvailableUpdate();
      if (cached) {
        try { this.onUpdateAvailable(cached); } catch (_) {}
      }
      return { checked: false, fromCache: true, update: cached };
    }

    const url = `https://api.github.com/repos/${this.repo}/releases/latest`;
    const headers = {
      'User-Agent': `CapyWorship/${this.currentVersion}`,
      Accept: 'application/vnd.github+json'
    };

    let response;
    try {
      response = await this.fetcher(url, { headers, timeoutMs: this.timeoutMs });
    } catch (err) {
      // Sin conexión o timeout (>5s): fallo silencioso, solo log local
      console.log('[UpdateChecker] Chequeo omitido (sin conexión o timeout):', err?.message || err);
      return { checked: false, fromCache: false, offline: true, update: null };
    }

    const statusCode = Number(response?.statusCode) || 0;
    // Rate-limit (403 / 429): respetar silenciosamente y guardar timestamp para no reintentar por 12h
    if (statusCode === 403 || statusCode === 429) {
      console.log(`[UpdateChecker] Rate-limit de GitHub API (HTTP ${statusCode}); próximo chequeo diferido.`);
      this.state.lastCheckedAt = now;
      this._saveState();
      return { checked: false, rateLimited: true, statusCode, update: this.getAvailableUpdate() };
    }

    if (statusCode === 404) {
      this.state.lastCheckedAt = now;
      this._saveState();
      return { checked: true, statusCode, update: null };
    }

    if (statusCode !== 200 || !response?.body || typeof response.body !== 'object') {
      console.log(`[UpdateChecker] Respuesta inesperada de GitHub (HTTP ${statusCode}).`);
      return { checked: false, statusCode, update: null };
    }

    const release = response.body;
    if (release.draft || release.prerelease) {
      this.state.lastCheckedAt = now;
      this._saveState();
      return { checked: true, update: null };
    }

    const tagName = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
    const version = normalizeVersionString(tagName);
    const htmlUrl = typeof release.html_url === 'string' && /^https:\/\//i.test(release.html_url)
      ? release.html_url
      : `https://github.com/${this.repo}/releases/latest`;
    const downloadUrl = pickInstallerDownloadUrl(release) || htmlUrl;

    this.state.lastCheckedAt = now;
    this.state.lastRelease = version
      ? {
          version,
          tagName: tagName || `v${version}`,
          name: typeof release.name === 'string' && release.name.trim() ? release.name.trim() : `CapyWorship v${version}`,
          htmlUrl,
          downloadUrl,
          publishedAt: release.published_at || null
        }
      : null;
    this._saveState();

    const available = this.getAvailableUpdate();
    if (available) {
      try { this.onUpdateAvailable(available); } catch (_) {}
    }
    return { checked: true, fromCache: false, update: available };
  }
}

module.exports = {
  DEFAULT_REPO,
  DEFAULT_CHECK_INTERVAL_MS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_STARTUP_DELAY_MS,
  normalizeVersionString,
  parseSemver,
  compareSemver,
  isNewerVersion,
  pickInstallerDownloadUrl,
  UpdateChecker
};
