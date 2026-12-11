import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raizProjeto = resolve(fileURLToPath(new URL('.', import.meta.url)));
const idProjeto = createHash('sha256').update(raizProjeto.toLowerCase()).digest('hex').slice(0, 16);
let modoPublicoCache = 'normal';
let modoPublicoCacheAte = 0;

const identificacaoLocal = {
  name: 'equilibrium-local-health-check',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split('?')[0] ?? '/';
      if (req.method === 'GET' && path === '/__equilibrium_health') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ app: 'equilibrium-financas', projectId: idProjeto }));
        return;
      }
      if (path === '/admin') { req.url = req.url.replace('/admin', '/admin/index.html'); return next(); }
      if (path.startsWith('/api/') || path.startsWith('/admin/') || ['/src/admin.js', '/src/admin.css', '/@vite/client'].includes(path) || path.startsWith('/node_modules/.vite/')) return next();
      if (Date.now() >= modoPublicoCacheAte) {
        try {
          const response = await fetch('http://127.0.0.1:3001/api/public-config', { signal: AbortSignal.timeout(800) });
          modoPublicoCache = response.status === 503 ? 'lockdown' : response.ok ? (await response.json()).siteMode ?? 'normal' : 'normal';
          modoPublicoCacheAte = Date.now() + 500;
        } catch { modoPublicoCacheAte = Date.now() + 500; }
      }
      if (['lockdown', 'maintenance'].includes(modoPublicoCache)) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Equilibrium indisponível</title><main style="font:16px system-ui;max-width:36rem;margin:15vh auto;padding:2rem;text-align:center"><h1>Equilibrium temporariamente indisponível</h1><p>O site está em lockdown ou manutenção.</p></main></html>');
          return;
      }
      next();
    });
  },
};

const cabecalhosSeguros = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ws://localhost:* ws://127.0.0.1:*; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export default defineConfig({
  plugins: [identificacaoLocal],
  server: { host: 'localhost', port: 5173, strictPort: true, open: false, headers: cabecalhosSeguros, proxy: { '/api': { target: 'http://127.0.0.1:3001', changeOrigin: true, configure(proxy) { proxy.on('proxyReq', (proxyReq, req) => { if (req.headers.origin) proxyReq.setHeader('origin', 'http://127.0.0.1:3001'); }); } } } },
  preview: { host: '127.0.0.1', port: 4173, open: false, headers: cabecalhosSeguros },
  build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { input: { main: resolve(raizProjeto, 'index.html'), admin: resolve(raizProjeto, 'admin/index.html') } } },
});
