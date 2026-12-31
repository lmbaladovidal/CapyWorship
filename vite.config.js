import { defineConfig } from 'vite';
import { resolve } from 'path';
import os from 'os';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LocalMdnsResponder, DEFAULT_MDNS_HOSTNAME } = require('./electron/mdns-responder.js');

function getDevLanAddresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const [ifaceName, entries] of Object.entries(interfaces || {})) {
    if (!Array.isArray(entries)) continue;
    const isVirtual = /vethernet|wsl|virtualbox|vmware|docker|hyper-v|vbox|loopback|tailscale|zerotier/i.test(ifaceName);
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      if (entry.family !== 'IPv4' && entry.family !== 4) continue;
      const ip = entry.address;
      if (!ip || ip.startsWith('127.')) continue;
      let priority = 50;
      if (ip.startsWith('192.168.')) priority = 10;
      else if (ip.startsWith('10.')) priority = 20;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) priority = 30;
      else if (ip.startsWith('169.254.')) priority = 90;
      if (isVirtual) priority += 40;
      candidates.push({ ip, priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority || a.ip.localeCompare(b.ip));
  return Array.from(new Set(candidates.map(c => c.ip)));
}

function lanNetworkInfoPlugin() {
  return {
    name: 'lan-network-info',
    configureServer(server) {
      const mdnsResponder = new LocalMdnsResponder({
        hostname: DEFAULT_MDNS_HOSTNAME,
        getAddresses: getDevLanAddresses
      });
      mdnsResponder.start().catch(() => {});
      server.httpServer?.once('close', () => {
        mdnsResponder.stop().catch(() => {});
      });

      server.middlewares.use('/api/network-info', (req, res) => {
        const addr = server.httpServer?.address();
        const port = (addr && typeof addr === 'object' && addr.port) || 3000;
        const lanAddresses = getDevLanAddresses();
        const lanUrls = lanAddresses.map(ip => `http://${ip}:${port}/audience.html`);
        const mdnsActive = Boolean(mdnsResponder.isActive);
        const mdnsUrl = mdnsActive && lanAddresses.length > 0
          ? `http://${mdnsResponder.hostname}:${port}/audience.html`
          : null;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(JSON.stringify({
          running: true,
          host: '0.0.0.0',
          localHost: '127.0.0.1',
          port,
          url: `http://127.0.0.1:${port}/audience.html?transparent=1`,
          forceUrl: `http://127.0.0.1:${port}/audience.html?transparent=force`,
          normalLocalUrl: `http://127.0.0.1:${port}/audience.html`,
          lanExposed: true,
          lanAddresses,
          lanUrl: lanUrls[0] || null,
          lanUrls,
          mdnsHostname: mdnsResponder.hostname,
          mdnsActive,
          mdnsUrl
        }));
      });
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [lanNetworkInfoPlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        audience: resolve(__dirname, 'audience.html'),
        stage: resolve(__dirname, 'stage.html'),
        videowall: resolve(__dirname, 'videowall.html'),
        remote: resolve(__dirname, 'remote.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/pdfjs-dist')) return 'pdf-vendor';
          if (id.includes('node_modules/lucide')) return 'icons-vendor';
          if (id.includes('node_modules/zod')) return 'zod-vendor';
          if (id.includes('/src/js/ui/') || id.includes('\\src\\js\\ui\\')) return 'ui-panels';
          if (id.includes('bible-data.js') || id.includes('bible-store.js')) return 'bible-core';
          if (id.includes('state.js') || id.includes('sessions-store.js') || id.includes('combinations-store.js')) return 'stores-core';
        }
      }
    },
  },
  server: {
    host: true,
    port: 3000,
    open: false,
    watch: {
      ignored: ['**/release-builds/**', '**/dist/**', '**/dist-electron/**', '**/*.rar', '**/*.zip']
    }
  }
});
