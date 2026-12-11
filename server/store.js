import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_SECURITY_MESSAGE = 'O Equilibrium está temporariamente indisponível. Tente novamente mais tarde.';
export const DEFAULTS = {
  siteEnabled: true,
  siteMode: 'normal',
  sections: { inicio: 'active', despesas: 'active', objetivos: 'active', renda: 'active', configuracoes: 'active' },
  securityMode: false,
  securityMessage: DEFAULT_SECURITY_MESSAGE,
  maintenance: { active: false, title: 'Manutenção programada', message: 'Estamos realizando melhorias no sistema.', expectedReturn: '' },
  logRetentionDays: 30,
};
export const DEFAULT_FEATURES = {
  randomGenerator: true,
  customGenerator: true,
  copy: true,
  strength: true,
  publicInterface: true,
  notices: true,
};

const now = () => new Date().toISOString();
const parse = (value, fallback) => {
  try { return JSON.parse(value); } catch { return fallback; }
};

export function openStore(databasePath = process.env.DATABASE_PATH || 'data/senhaforte.sqlite') {
  const absolutePath = resolve(databasePath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  const db = new DatabaseSync(absolutePath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS administrators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      session_hash TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
      csrf_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS features (
      key TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL CHECK(enabled IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      level TEXT NOT NULL CHECK(level IN ('info', 'warning', 'critical')),
      expected_return TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1))
    );
    CREATE INDEX IF NOT EXISTS announcements_active_idx ON announcements(active, published_at);
    CREATE TABLE IF NOT EXISTS page_views_daily (
      day TEXT PRIMARY KEY,
      views INTEGER NOT NULL DEFAULT 0 CHECK(views >= 0)
    );
    CREATE TABLE IF NOT EXISTS performance_samples (
      minute TEXT PRIMARY KEY,
      requests INTEGER NOT NULL DEFAULT 0,
      failures_4xx INTEGER NOT NULL DEFAULT 0,
      failures_5xx INTEGER NOT NULL DEFAULT 0,
      total_duration_ms REAL NOT NULL DEFAULT 0,
      max_response_ms REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS technical_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      level TEXT NOT NULL,
      event TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL DEFAULT '',
      status INTEGER,
      duration_ms REAL,
      message TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS technical_logs_created_idx ON technical_logs(created_at DESC);
    CREATE TABLE IF NOT EXISTS admin_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      admin_id INTEGER NOT NULL,
      administrator TEXT NOT NULL,
      action TEXT NOT NULL,
      before_json TEXT NOT NULL,
      after_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS admin_audit_created_idx ON admin_audit(created_at DESC);
    CREATE TABLE IF NOT EXISTS availability_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      event TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS availability_created_idx ON availability_history(created_at DESC);
  `);

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings(key, value_json, updated_at) VALUES (?, ?, ?)');
  const oldSiteMode = db.prepare('SELECT value_json FROM settings WHERE key=?').get('siteMode');
  const legacySecurity = parse(db.prepare('SELECT value_json FROM settings WHERE key=?').get('securityMode')?.value_json, false);
  const legacyMaintenance = parse(db.prepare('SELECT value_json FROM settings WHERE key=?').get('maintenance')?.value_json, DEFAULTS.maintenance);
  const initialSiteMode = oldSiteMode ? parse(oldSiteMode.value_json, 'normal') : legacySecurity ? 'lockdown' : legacyMaintenance?.active ? 'maintenance' : 'normal';
  for (const [key, value] of Object.entries(DEFAULTS)) insertSetting.run(key, JSON.stringify(key === 'siteMode' ? initialSiteMode : value), now());
  const insertFeature = db.prepare('INSERT OR IGNORE INTO features(key, enabled) VALUES (?, ?)');
  for (const [key, enabled] of Object.entries(DEFAULT_FEATURES)) insertFeature.run(key, Number(enabled));

  const seedUsername = process.env.ADMIN_USERNAME?.trim();
  const seedHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  const admins = db.prepare('SELECT id, username, password_hash FROM administrators ORDER BY id').all();
  if (seedUsername && seedHash && /^\$2[aby]\$\d\d\$/.test(seedHash)) {
    if (!admins.length) {
      db.prepare('INSERT INTO administrators(username, password_hash, created_at) VALUES (?, ?, ?)').run(seedUsername, seedHash, now());
      db.prepare(`INSERT INTO technical_logs(created_at, level, event, message) VALUES (?, 'info', 'admin_bootstrap', 'Primeiro administrador configurado por ambiente.')`).run(now());
    } else if (admins.length === 1 && (admins[0].username !== seedUsername || admins[0].password_hash !== seedHash)) {
      db.prepare('DELETE FROM sessions WHERE admin_id=?').run(admins[0].id);
      db.prepare('UPDATE administrators SET username=?, password_hash=? WHERE id=?').run(seedUsername, seedHash, admins[0].id);
      db.prepare(`INSERT INTO technical_logs(created_at, level, event, message) VALUES (?, 'warning', 'admin_credentials_rotated', 'Credenciais administrativas atualizadas pelo ambiente; sessões encerradas.')`).run(now());
    }
  }

  return db;
}

export function readConfig(db) {
  const values = Object.fromEntries(db.prepare('SELECT key, value_json FROM settings').all().map((row) => [row.key, parse(row.value_json, null)]));
  const features = Object.fromEntries(db.prepare('SELECT key, enabled FROM features').all().map((row) => [row.key, Boolean(row.enabled)]));
  const announcement = db.prepare('SELECT id, title, message, level, expected_return AS expectedReturn, published_at AS publishedAt FROM announcements WHERE active = 1 ORDER BY id DESC LIMIT 1').get() ?? null;
  const version = values.configVersion ?? 1;
  return {
    siteEnabled: values.siteEnabled ?? DEFAULTS.siteEnabled,
    siteMode: values.siteMode ?? ((values.securityMode ?? false) ? 'lockdown' : (values.maintenance?.active ? 'maintenance' : 'normal')),
    sections: { ...DEFAULTS.sections, ...(values.sections ?? {}) },
    securityMode: values.securityMode ?? DEFAULTS.securityMode,
    securityMessage: values.securityMessage ?? DEFAULTS.securityMessage,
    maintenance: values.maintenance ?? DEFAULTS.maintenance,
    logRetentionDays: values.logRetentionDays ?? DEFAULTS.logRetentionDays,
    features: { ...DEFAULT_FEATURES, ...features },
    announcement,
    version,
  };
}

const configWithoutVersion = (config) => {
  const { version, ...rest } = config;
  return rest;
};

export function updateConfig(db, next, administrator) {
  const previous = readConfig(db);
  const updated = { ...previous, ...next, features: { ...previous.features, ...next.features }, version: previous.version + 1 };
  const transaction = db.prepare('INSERT INTO settings(key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at');
  const audit = db.prepare('INSERT INTO admin_audit(created_at, admin_id, administrator, action, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const key of ['siteEnabled', 'siteMode', 'sections', 'securityMode', 'securityMessage', 'maintenance', 'logRetentionDays', 'version']) {
      const settingKey = key === 'version' ? 'configVersion' : key;
      transaction.run(settingKey, JSON.stringify(updated[key]), now());
    }
    const setFeature = db.prepare('INSERT INTO features(key, enabled) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled');
    for (const [key, enabled] of Object.entries(updated.features)) setFeature.run(key, Number(enabled));

    for (const key of ['siteEnabled', 'siteMode', 'sections', 'securityMode', 'securityMessage', 'maintenance']) {
      if (JSON.stringify(previous[key]) === JSON.stringify(updated[key])) continue;
      let action = `setting_${key}_changed`;
      if (key === 'securityMode') action = updated.securityMode ? 'security_mode_enabled' : 'security_mode_disabled';
      if (key === 'siteEnabled') action = updated.siteEnabled ? 'site_enabled' : 'site_disabled';
      if (key === 'maintenance') action = updated.maintenance.active ? 'maintenance_enabled' : previous.maintenance.active ? 'maintenance_disabled' : 'maintenance_changed';
      if (key === 'siteMode') action = `site_mode_${updated.siteMode}`;
      if (key === 'sections') action = 'sections_changed';
      audit.run(now(), administrator.id, administrator.username, action, JSON.stringify({ [key]: previous[key] }), JSON.stringify({ [key]: updated[key] }));
    }
    for (const key of Object.keys(DEFAULT_FEATURES)) {
      if (previous.features[key] === updated.features[key]) continue;
      audit.run(now(), administrator.id, administrator.username, updated.features[key] ? 'feature_enabled' : 'feature_disabled', JSON.stringify({ [key]: previous.features[key] }), JSON.stringify({ [key]: updated.features[key] }));
    }
    if (previous.logRetentionDays !== updated.logRetentionDays) {
      audit.run(now(), administrator.id, administrator.username, 'log_retention_changed', JSON.stringify({ logRetentionDays: previous.logRetentionDays }), JSON.stringify({ logRetentionDays: updated.logRetentionDays }));
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return updated;
}

export function publishAnnouncement(db, announcement, administrator) {
  const previous = db.prepare('SELECT id, title, message, level, expected_return AS expectedReturn FROM announcements WHERE active=1 ORDER BY id DESC LIMIT 1').get() ?? null;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE announcements SET active=0 WHERE active=1').run();
    const result = db.prepare('INSERT INTO announcements(title, message, level, expected_return, published_at, active) VALUES (?, ?, ?, ?, ?, 1)')
      .run(announcement.title, announcement.message, announcement.level, announcement.expectedReturn, now());
    const current = db.prepare('SELECT id, title, message, level, expected_return AS expectedReturn FROM announcements WHERE id=?').get(result.lastInsertRowid);
    db.prepare('INSERT INTO admin_audit(created_at, admin_id, administrator, action, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?)')
      .run(now(), administrator.id, administrator.username, 'announcement_published', JSON.stringify(previous), JSON.stringify(current));
    db.exec('COMMIT');
    return current;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function removeAnnouncement(db, administrator) {
  const previous = db.prepare('SELECT id, title, message, level, expected_return AS expectedReturn FROM announcements WHERE active=1 ORDER BY id DESC LIMIT 1').get() ?? null;
  if (!previous) return false;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE announcements SET active=0 WHERE active=1').run();
    db.prepare('INSERT INTO admin_audit(created_at, admin_id, administrator, action, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?)')
      .run(now(), administrator.id, administrator.username, 'announcement_removed', JSON.stringify(previous), JSON.stringify(null));
    db.exec('COMMIT');
    return true;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function logTechnical(db, event, fields = {}) {
  db.prepare(`INSERT INTO technical_logs(created_at, level, event, method, path, status, duration_ms, message)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(now(), fields.level ?? 'info', event, fields.method ?? '', fields.path ?? '', fields.status ?? null, fields.durationMs ?? null, fields.message ?? '');
}

export function logAvailability(db, event, message = '') {
  db.prepare('INSERT INTO availability_history(created_at, event, message) VALUES (?, ?, ?)').run(now(), event, message);
}

export function cleanupTechnicalLogs(db, retentionDays) {
  const cutoff = new Date(Date.now() - retentionDays * 86400000).toISOString();
  const logs = Number(db.prepare('DELETE FROM technical_logs WHERE created_at < ?').run(cutoff).changes);
  db.prepare('DELETE FROM performance_samples WHERE minute < ?').run(cutoff);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
  db.prepare('DELETE FROM availability_history WHERE created_at < ?').run(new Date(Date.now() - 365 * 86400000).toISOString());
  return logs;
}

export function recordPerformanceSample(db, sample) {
  const minute = new Date(Math.floor(sample.at / 60000) * 60000).toISOString();
  db.prepare(`INSERT INTO performance_samples(minute, requests, failures_4xx, failures_5xx, total_duration_ms, max_response_ms)
    VALUES (?, 1, ?, ?, ?, ?)
    ON CONFLICT(minute) DO UPDATE SET
      requests=requests+1,
      failures_4xx=failures_4xx+excluded.failures_4xx,
      failures_5xx=failures_5xx+excluded.failures_5xx,
      total_duration_ms=total_duration_ms+excluded.total_duration_ms,
      max_response_ms=MAX(max_response_ms, excluded.max_response_ms)`)
    .run(minute, Number(sample.status >= 400 && sample.status < 500), Number(sample.status >= 500), sample.durationMs, sample.durationMs);
}

export function recordPageView(db) {
  const day = new Date().toISOString().slice(0, 10);
  db.prepare('INSERT INTO page_views_daily(day, views) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET views=views+1').run(day);
}
