import bcrypt from 'bcryptjs';
import express from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanupTechnicalLogs, logAvailability, logTechnical, openStore, publishAnnouncement,
  readConfig, recordPageView, recordPerformanceSample, removeAnnouncement, updateConfig,
} from './store.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '..');
const PRODUCTION = process.env.NODE_ENV === 'production';
const SESSION_MS = 4 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;
const loginAttempts = new Map();
const metrics = [];
const metricLimit = 500;
let pageViewWindow = [];
let lastHealthRecord = 0;
const dummyPasswordHash = bcrypt.hashSync(randomBytes(32).toString('base64url'), 12);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const safeEquals = (a, b) => {
  const left = Buffer.from(a ?? ''); const right = Buffer.from(b ?? '');
  return left.length === right.length && timingSafeEqual(left, right);
};
const cleanText = (value, max) => typeof value === 'string' && value.trim().length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value)
  ? value.trim() : null;

function setSecurityHeaders(req, res, next, production) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy': "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'",
    'Cache-Control': 'no-store',
  });
  if (production && req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

function originIsSame(req) {
  const origin = req.get('origin');
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === req.get('host') && parsed.protocol === `${req.protocol}:`;
  } catch { return false; }
}

function cookieValue(req, name) {
  const prefix = `${name}=`;
  const item = (req.headers.cookie ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
  if (!item) return '';
  try { return decodeURIComponent(item.slice(prefix.length)); } catch { return ''; }
}

function sendSessionCookie(res, value, maxAge, secure) {
  const parts = [`sf_admin_session=${encodeURIComponent(value)}`, 'Path=/api/admin', 'HttpOnly', 'SameSite=Strict', `Max-Age=${Math.floor(maxAge / 1000)}`];
  if (secure) parts.push('Secure');
  res.set('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, secure) {
  const parts = ['sf_admin_session=', 'Path=/api/admin', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  res.set('Set-Cookie', parts.join('; '));
}

function validateConfig(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const known = ['siteEnabled', 'securityMode', 'securityMessage', 'maintenance', 'features', 'siteMode', 'sections'];
  if (Object.keys(body).some((key) => !known.includes(key))) return null;
  if (typeof body.siteEnabled !== 'boolean' || typeof body.securityMode !== 'boolean') return null;
  const securityMessage = cleanText(body.securityMessage, 500);
  if (securityMessage === null || !body.maintenance || typeof body.maintenance !== 'object') return null;
  const { active, title, message, expectedReturn = '' } = body.maintenance;
  const maintenanceTitle = cleanText(title, 100); const maintenanceMessage = cleanText(message, 500); const expected = cleanText(expectedReturn, 30);
  if (typeof active !== 'boolean' || maintenanceTitle === null || maintenanceMessage === null || expected === null) return null;
  if (expected && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/u.test(expected)) return null;
  if (!body.features || typeof body.features !== 'object' || Array.isArray(body.features)) return null;
  const featureKeys = ['randomGenerator', 'customGenerator', 'copy', 'strength', 'publicInterface', 'notices'];
  if (Object.keys(body.features).length !== featureKeys.length || featureKeys.some((key) => typeof body.features[key] !== 'boolean') || Object.keys(body.features).some((key) => !featureKeys.includes(key))) return null;
  const sectionDefaults = { inicio: 'active', despesas: 'active', objetivos: 'active', renda: 'active', configuracoes: 'active' };
  const sections = body.sections ?? readConfigForSections;
  if (!sections || Object.keys(sections).length !== Object.keys(sectionDefaults).length || Object.keys(sectionDefaults).some((key) => !['active', 'disabled', 'development'].includes(sections[key]))) return null;
  const siteMode = body.siteMode ?? (body.securityMode ? 'lockdown' : (body.maintenance.active ? 'maintenance' : 'normal'));
  if (!['normal', 'lockdown', 'maintenance'].includes(siteMode)) return null;
  return {
    siteEnabled: body.siteEnabled,
    siteMode,
    sections,
    securityMode: body.securityMode,
    securityMessage: securityMessage || readConfigForMessage,
    maintenance: { active, title: maintenanceTitle || 'Manutenção programada', message: maintenanceMessage || 'Estamos realizando melhorias no sistema.', expectedReturn: expected },
    features: body.features,
  };
}

// Set by createApplication so an intentionally blank security message returns to the safe default.
let readConfigForMessage = '';
let readConfigForSections = { inicio: 'active', despesas: 'active', objetivos: 'active', renda: 'active', configuracoes: 'active' };

function validateAnnouncement(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const title = cleanText(body.title, 100); const message = cleanText(body.message, 500);
  const expectedReturn = cleanText(body.expectedReturn ?? '', 30);
  if (!title || !message || expectedReturn === null || !['info', 'warning', 'critical'].includes(body.level)) return null;
  if (expectedReturn && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/u.test(expectedReturn)) return null;
  return { title, message, expectedReturn, level: body.level };
}

function sessionGuard(db) {
  return (req, res, next) => {
    const token = cookieValue(req, 'sf_admin_session');
    if (!token) return res.status(401).json({ error: 'Autenticação necessária.' });
    const session = db.prepare(`SELECT s.session_hash, s.csrf_hash, s.expires_at, a.id, a.username
      FROM sessions s JOIN administrators a ON a.id=s.admin_id WHERE s.session_hash=?`).get(hash(token));
    if (!session || Date.parse(session.expires_at) <= Date.now()) {
      if (session) db.prepare('DELETE FROM sessions WHERE session_hash=?').run(session.session_hash);
      clearSessionCookie(res);
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    req.admin = { id: session.id, username: session.username };
    req.adminSession = session;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (!originIsSame(req)) return res.status(403).json({ error: 'Origem não autorizada.' });
      const csrf = req.get('x-csrf-token');
      if (!csrf || !safeEquals(hash(csrf), session.csrf_hash)) return res.status(403).json({ error: 'Validação da sessão falhou.' });
    }
    next();
  };
}

function adminAudit(db, admin, action, before, after) {
  db.prepare(`INSERT INTO admin_audit(created_at, admin_id, administrator, action, before_json, after_json)
    VALUES (?, ?, ?, ?, ?, ?)`).run(new Date().toISOString(), admin.id, admin.username, action, JSON.stringify(before), JSON.stringify(after));
}

function createApplication({ db, startedAt = Date.now(), staticRoot = resolve(root, 'dist'), production = PRODUCTION }) {
  const app = express();
  app.disable('x-powered-by');
  if (production && process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.use((req, res, next) => setSecurityHeaders(req, res, next, production));
  app.use(express.json({ limit: '16kb', strict: true }));
  app.use((req, res, next) => {
    const begin = performance.now();
    res.on('finish', () => {
      if (!req.path.startsWith('/api/')) return;
      const entry = { method: req.method, path: req.path, status: res.statusCode, durationMs: Math.round((performance.now() - begin) * 100) / 100, at: Date.now() };
      metrics.push(entry); if (metrics.length > metricLimit) metrics.shift();
      try { recordPerformanceSample(db, entry); } catch {}
      if (res.statusCode >= 400 && req.path !== '/api/admin/login') {
        try { logTechnical(db, 'request_failed', { level: res.statusCode >= 500 ? 'error' : 'warning', ...entry, message: 'Requisição respondida com erro.' }); } catch {}
      }
    });
    next();
  });

  // Global access gate runs before every public API and production static file.
  app.use((req, res, next) => {
    if (req.path === '/admin' || req.path.startsWith('/api/admin')) return next();
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      if (['lockdown', 'maintenance'].includes(readConfig(db).siteMode)) return res.status(503).json({ app: 'equilibrium-financas', error: 'Equilibrium temporariamente indisponível.' });
      return next();
    }
    if (req.path === '/admin/' || req.path.startsWith('/assets/admin-') || req.path.startsWith('/assets/admin.')) return next();
    const mode = readConfig(db).siteMode;
    if (mode === 'lockdown' || mode === 'maintenance') {
      const title = mode === 'lockdown' ? 'Site temporariamente indisponível' : 'Em manutenção';
      const message = mode === 'lockdown' ? 'O Equilibrium está temporariamente indisponível. Tente novamente mais tarde.' : 'Estamos realizando uma manutenção. Tente novamente em breve.';
      res.status(503).type('html').send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} — Equilibrium</title><main style="font:16px system-ui;max-width:36rem;margin:15vh auto;padding:2rem;text-align:center"><h1>${title}</h1><p>${message}</p></main></html>`);
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      if (Date.now() - lastHealthRecord > 60000) {
        lastHealthRecord = Date.now();
        try { logAvailability(db, 'health_check', 'API e SQLite operacionais.'); } catch {}
      }
      res.json({ app: 'equilibrium-financas', status: 'ok', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000), checkedAt: new Date().toISOString() });
    } catch {
      try { logAvailability(db, 'health_failure', 'Verificação de saúde indisponível.'); } catch {}
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.get('/api/public-config', (_req, res) => {
    const { siteEnabled, siteMode, sections, securityMode, securityMessage, maintenance, features, announcement, version } = readConfig(db);
    res.json({ siteEnabled, siteMode, sections, securityMode, securityMessage, maintenance, features, announcement, version });
  });

  app.post('/api/metrics/page-view', (req, res) => {
    if (!originIsSame(req)) return res.status(403).json({ error: 'Origem não autorizada.' });
    const now = Date.now(); pageViewWindow = pageViewWindow.filter((time) => now - time < 60000);
    if (pageViewWindow.length >= 600) return res.status(429).json({ error: 'Limite temporário excedido.' });
    pageViewWindow.push(now);
    recordPageView(db);
    res.status(204).end();
  });

  app.post('/api/admin/login', async (req, res) => {
    if (!originIsSame(req)) return res.status(403).json({ error: 'Origem não autorizada.' });
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().slice(0, 100) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length > 200) return res.status(401).json({ error: 'Não foi possível autenticar.' });
    const remote = hash(req.ip ?? req.socket.remoteAddress ?? 'local');
    const key = remote;
    if (loginAttempts.size >= 5000 && !loginAttempts.has(key)) {
      for (const [attemptKey, attempts] of loginAttempts) if (attempts.every((time) => Date.now() - time >= LOGIN_WINDOW_MS)) loginAttempts.delete(attemptKey);
      if (loginAttempts.size >= 5000) loginAttempts.delete(loginAttempts.keys().next().value);
    }
    const current = (loginAttempts.get(key) ?? []).filter((time) => Date.now() - time < LOGIN_WINDOW_MS);
    if (current.length >= LOGIN_MAX_ATTEMPTS) {
      loginAttempts.set(key, current);
      return res.status(429).json({ error: 'Não foi possível autenticar agora. Tente novamente mais tarde.' });
    }
    const admin = db.prepare('SELECT id, username, password_hash FROM administrators WHERE username=? COLLATE NOCASE').get(username);
    const hashToCheck = admin?.password_hash ?? dummyPasswordHash;
    let valid = false;
    try { valid = await bcrypt.compare(password, hashToCheck); } catch {}
    if (!admin || !valid) {
      current.push(Date.now()); loginAttempts.set(key, current);
      try { logTechnical(db, 'admin_login_failed', { level: 'warning', method: 'POST', path: '/api/admin/login', status: 401, message: 'Falha de autenticação administrativa.' }); } catch {}
      return res.status(401).json({ error: 'Não foi possível autenticar.' });
    }
    loginAttempts.delete(key);
    const sessionToken = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const createdAt = new Date(); const expiresAt = new Date(createdAt.getTime() + SESSION_MS);
    db.prepare('INSERT INTO sessions(session_hash, admin_id, csrf_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(hash(sessionToken), admin.id, hash(csrfToken), createdAt.toISOString(), expiresAt.toISOString());
    sendSessionCookie(res, sessionToken, SESSION_MS, production && req.secure);
    adminAudit(db, { id: admin.id, username: admin.username }, 'admin_login', { authenticated: false }, { authenticated: true });
    res.json({ admin: { username: admin.username }, csrfToken, expiresAt: expiresAt.toISOString() });
  });

  app.post('/api/admin/logout', sessionGuard(db), (req, res) => {
    db.prepare('DELETE FROM sessions WHERE session_hash=?').run(req.adminSession.session_hash);
    adminAudit(db, req.admin, 'admin_logout', { authenticated: true }, { authenticated: false });
    clearSessionCookie(res, production && req.secure);
    res.status(204).end();
  });

  app.get('/api/admin/session', sessionGuard(db), (req, res) => {
    const csrfToken = randomBytes(32).toString('base64url');
    db.prepare('UPDATE sessions SET csrf_hash=? WHERE session_hash=?').run(hash(csrfToken), req.adminSession.session_hash);
    res.json({ admin: { username: req.admin.username }, csrfToken, expiresAt: req.adminSession.expires_at });
  });

  app.use('/api/admin', sessionGuard(db));

  app.get('/api/admin/config', (_req, res) => res.json(readConfig(db)));
  app.put('/api/admin/config', (req, res) => {
    readConfigForMessage = readConfig(db).securityMessage;
    readConfigForSections = readConfig(db).sections;
    const next = validateConfig(req.body);
    if (!next) return res.status(400).json({ error: 'Revise os campos da configuração.' });
    res.json(updateConfig(db, next, req.admin));
  });

  app.post('/api/admin/announcements', (req, res) => {
    const announcement = validateAnnouncement(req.body);
    if (!announcement) return res.status(400).json({ error: 'Revise título, mensagem, nível e previsão de retorno.' });
    res.status(201).json(publishAnnouncement(db, announcement, req.admin));
  });
  app.delete('/api/admin/announcements', (req, res) => res.json({ removed: removeAnnouncement(db, req.admin) }));

  app.get('/api/admin/dashboard', (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const from7 = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    const from30 = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
    const counts = db.prepare('SELECT COALESCE(SUM(views),0) AS total, COALESCE(SUM(CASE WHEN day=? THEN views ELSE 0 END),0) AS today, COALESCE(SUM(CASE WHEN day>=? THEN views ELSE 0 END),0) AS days7, COALESCE(SUM(CASE WHEN day>=? THEN views ELSE 0 END),0) AS days30 FROM page_views_daily').get(today, from7, from30);
    const errors = metrics.filter((item) => item.status >= 400);
    const recentAvailability = db.prepare('SELECT created_at AS createdAt, event, message FROM availability_history ORDER BY id DESC LIMIT 1').get() ?? null;
    const lastFailure = db.prepare("SELECT created_at AS createdAt FROM technical_logs WHERE level='error' ORDER BY id DESC LIMIT 1").get() ?? null;
    res.json({ pageViews: counts, uniqueVisitors: null, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000), availability: 'operational', lastAvailabilityEvent: recentAvailability, errors: { client: errors.filter((e) => e.status >= 400 && e.status < 500).length, server: errors.filter((e) => e.status >= 500).length, lastFailure }, config: readConfig(db) });
  });

  app.get('/api/admin/traffic', (req, res) => {
    const days = Number(req.query.days ?? 7);
    if (![1, 7, 30, 90].includes(days)) return res.status(400).json({ error: 'Período inválido.' });
    const from = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
    const records = db.prepare('SELECT day, views FROM page_views_daily WHERE day>=? ORDER BY day LIMIT ?').all(from, days);
    const byDay = new Map(records.map((row) => [row.day, row.views]));
    const values = Array.from({ length: days }, (_, offset) => {
      const date = new Date(Date.now() - (days - offset - 1) * 86400000).toISOString().slice(0, 10);
      return { date, views: byDay.get(date) ?? 0 };
    });
    res.json({ days, pageViews: values, total: values.reduce((sum, item) => sum + item.views, 0), uniqueVisitors: null });
  });

  app.get('/api/admin/performance', (req, res) => {
    const hours = Number(req.query.hours ?? 24);
    if (![24, 168, 720].includes(hours)) return res.status(400).json({ error: 'Período inválido.' });
    const latencies = metrics.map((item) => item.durationMs).sort((a, b) => a - b);
    const avg = latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length * 100) / 100 : 0;
    const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] : 0;
    const since = new Date(Date.now() - hours * 3600000).toISOString();
    const history = db.prepare(`SELECT substr(minute, 1, 13) || ':00:00Z' AS hour,
      SUM(requests) AS requests, SUM(failures_4xx) AS failures4xx, SUM(failures_5xx) AS failures5xx,
      CASE WHEN SUM(requests)>0 THEN ROUND(SUM(total_duration_ms) / SUM(requests), 2) ELSE 0 END AS averageResponseMs,
      MAX(max_response_ms) AS maxResponseMs
      FROM performance_samples WHERE minute>=? GROUP BY substr(minute, 1, 13) ORDER BY hour ASC LIMIT ?`).all(since, hours);
    res.json({ hours, history, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000), sampleSize: metrics.length, requests: metrics.length, failures4xx: metrics.filter((item) => item.status >= 400 && item.status < 500).length, failures5xx: metrics.filter((item) => item.status >= 500).length, averageResponseMs: avg, p95ResponseMs: p95, measuredSince: metrics[0]?.at ? new Date(metrics[0].at).toISOString() : null, database: db.prepare('SELECT 1 AS ok').get().ok === 1 ? 'operational' : 'unavailable' });
  });

  app.get('/api/admin/availability', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    res.json({ current: 'operational', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000), events: db.prepare('SELECT created_at AS createdAt, event, message FROM availability_history ORDER BY id DESC LIMIT ?').all(limit) });
  });

  app.get('/api/admin/logs', (req, res) => {
    const type = req.query.type === 'admin' ? 'admin' : 'technical';
    const page = Math.max(1, Number(req.query.page) || 1); const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25)); const offset = (page - 1) * limit;
    if (type === 'admin') {
      const total = db.prepare('SELECT COUNT(*) AS total FROM admin_audit').get().total;
      const rows = db.prepare(`SELECT id, created_at AS createdAt, administrator, action, before_json AS beforeJson, after_json AS afterJson FROM admin_audit ORDER BY id DESC LIMIT ? OFFSET ?`).all(limit, offset)
        .map((row) => ({ ...row, before: parseJson(row.beforeJson), after: parseJson(row.afterJson) }));
      return res.json({ type, page, limit, total, rows });
    }
    const total = db.prepare('SELECT COUNT(*) AS total FROM technical_logs').get().total;
    const rows = db.prepare('SELECT id, created_at AS createdAt, level, event, method, path, status, duration_ms AS durationMs, message FROM technical_logs ORDER BY id DESC LIMIT ? OFFSET ?').all(limit, offset);
    res.json({ type, page, limit, total, rows });
  });

  app.get('/api/admin/settings', (_req, res) => res.json({ logRetentionDays: readConfig(db).logRetentionDays }));
  app.put('/api/admin/settings', (req, res) => {
    const value = req.body?.logRetentionDays;
    if (!Number.isInteger(value) || value < 7 || value > 365) return res.status(400).json({ error: 'A retenção deve ficar entre 7 e 365 dias.' });
    const current = readConfig(db);
    if (current.logRetentionDays !== value) {
      updateConfig(db, { ...current, logRetentionDays: value }, req.admin);
      cleanupTechnicalLogs(db, value);
    }
    res.json({ logRetentionDays: value });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint não encontrado.' }));

  if (production && existsSync(staticRoot)) {
    app.get(['/admin', '/admin/'], (_req, res) => res.sendFile(resolve(staticRoot, 'admin/index.html')));
    app.use(express.static(staticRoot, { index: false, dotfiles: 'deny', maxAge: '1h' }));
    app.get('/', (_req, res) => res.sendFile(resolve(staticRoot, 'index.html')));
    app.use((_req, res) => res.status(404).send('Página não encontrada.'));
  }

  app.use((error, req, res, _next) => {
    if (process.env.NODE_ENV !== 'production') console.error('Application error:', error?.message);
    if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'Requisição muito grande.' });
    if (error instanceof SyntaxError && 'body' in error) return res.status(400).json({ error: 'JSON inválido.' });
    try { logTechnical(db, 'unhandled_request_error', { level: 'error', method: req.method, path: req.path, status: 500, message: 'Erro interno da aplicação.' }); } catch {}
    if (!res.headersSent) res.status(500).json({ error: 'Erro interno.' });
  });
  return app;
}

function parseJson(value) { try { return JSON.parse(value); } catch { return null; } }

function assertProductionCredentials(env = process.env) {
  const username = env.PRODUCTION_ADMIN_USERNAME?.trim();
  const passwordHash = env.PRODUCTION_ADMIN_PASSWORD_HASH?.trim();
  const rounds = /^\$2[aby]\$(\d\d)\$/u.exec(passwordHash ?? '')?.[1];
  if (!username || username.length > 100 || !rounds || Number(rounds) < 12 || Number(rounds) > 14) {
    throw new Error('Produção exige PRODUCTION_ADMIN_USERNAME próprio e PRODUCTION_ADMIN_PASSWORD_HASH bcrypt (custo 12–14). Gere o hash com npm run admin:hash.');
  }
}

export function startServer() {
  if (PRODUCTION) {
    assertProductionCredentials();
    process.env.ADMIN_USERNAME = process.env.PRODUCTION_ADMIN_USERNAME;
    process.env.ADMIN_PASSWORD_HASH = process.env.PRODUCTION_ADMIN_PASSWORD_HASH;
  }
  const dbPath = process.env.DATABASE_PATH || resolve(root, 'data/senhaforte.sqlite');
  const db = openStore(dbPath);
  const lastAvailability = db.prepare('SELECT event FROM availability_history ORDER BY id DESC LIMIT 1').get();
  if (lastAvailability && lastAvailability.event !== 'shutdown') logAvailability(db, 'restart_after_unknown_shutdown', 'Reinício sem encerramento registrado; período de indisponibilidade desconhecido.');
  logAvailability(db, 'startup', 'Servidor iniciado.');
  logTechnical(db, 'server_startup', { message: 'Servidor iniciado.' });
  const retention = readConfig(db).logRetentionDays;
  cleanupTechnicalLogs(db, retention);
  const cleanupTimer = setInterval(() => {
    try { cleanupTechnicalLogs(db, readConfig(db).logRetentionDays); } catch {}
  }, 6 * 60 * 60 * 1000);
  cleanupTimer.unref();
  const app = createApplication({ db });
  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST || 'localhost';
  const server = app.listen(port, host, () => {
    console.log(`Equilibrium API ${PRODUCTION ? '(produção)' : '(desenvolvimento)'} em http://${host}:${port}`);
    if (db.prepare('SELECT COUNT(*) AS count FROM administrators').get().count === 0) console.warn('Admin não configurado: defina ADMIN_USERNAME e ADMIN_PASSWORD_HASH para habilitar o primeiro login.');
  });
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(cleanupTimer);
    logAvailability(db, 'shutdown', 'Encerramento solicitado.');
    logTechnical(db, 'server_shutdown', { message: 'Encerramento conhecido.' });
    server.close(() => { db.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
  return { app, server, db, shutdown };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startServer();

export const __test = { createApplication, sessionGuard, validateConfig, validateAnnouncement, assertProductionCredentials, metrics, SESSION_MS };
