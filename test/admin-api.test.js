import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { openStore, readConfig } from '../server/store.js';
import { __test } from '../server/index.js';

test('admin autentica, bloqueia o site no servidor e persiste estados das seções', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'equilibrium-admin-'));
  const databasePath = join(directory, 'test.sqlite');
  const staticRoot = join(directory, 'dist');
  mkdirSync(join(staticRoot, 'admin'), { recursive: true });
  mkdirSync(join(staticRoot, 'assets'), { recursive: true });
  writeFileSync(join(staticRoot, 'index.html'), 'public app');
  writeFileSync(join(staticRoot, 'admin', 'index.html'), 'admin app');
  writeFileSync(join(staticRoot, 'assets', 'admin-test.js'), 'admin asset');
  writeFileSync(join(staticRoot, 'assets', 'main-test.js'), 'public asset');
  const oldUsername = process.env.ADMIN_USERNAME;
  const oldHash = process.env.ADMIN_PASSWORD_HASH;
  const oldTrustProxy = process.env.TRUST_PROXY;
  process.env.ADMIN_USERNAME = 'test-admin';
  process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash('SenhaFicticia-Para-Teste-2026!', 4);
  process.env.TRUST_PROXY = '1';
  const db = openStore(databasePath);
  const app = __test.createApplication({ db, staticRoot, production: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  let csrf = '';
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    try { db.close(); } catch {}
    if (oldUsername === undefined) delete process.env.ADMIN_USERNAME; else process.env.ADMIN_USERNAME = oldUsername;
    if (oldHash === undefined) delete process.env.ADMIN_PASSWORD_HASH; else process.env.ADMIN_PASSWORD_HASH = oldHash;
    if (oldTrustProxy === undefined) delete process.env.TRUST_PROXY; else process.env.TRUST_PROXY = oldTrustProxy;
    rmSync(directory, { recursive: true, force: true });
  });
  const secureOrigin = base.replace('http:', 'https:');
  const request = (path, options = {}, origin = secureOrigin) => fetch(`${base}${path}`, { ...options, headers: { ...(options.headers ?? {}), Origin: origin, 'X-Forwarded-Proto': 'https', ...(cookie ? { Cookie: cookie } : {}) } });
  const json = (path, method, body, csrfEnabled = true) => request(path, { method, headers: { 'Content-Type': 'application/json', ...(csrfEnabled && csrf ? { 'X-CSRF-Token': csrf } : {}) }, body: JSON.stringify(body) });

  assert.equal((await request('/api/public-config')).status, 200);
  assert.equal(await (await request('/')).text(), 'public app');
  assert.equal(await (await request('/admin')).text(), 'admin app');
  assert.match((await request('/api/public-config')).headers.get('strict-transport-security') ?? '', /max-age=31536000/u);
  for (const [path, method] of [
    ['/api/admin/session', 'GET'], ['/api/admin/config', 'GET'], ['/api/admin/config', 'PUT'],
    ['/api/admin/announcements', 'POST'], ['/api/admin/announcements', 'DELETE'],
    ['/api/admin/dashboard', 'GET'], ['/api/admin/traffic', 'GET'], ['/api/admin/performance', 'GET'],
    ['/api/admin/availability', 'GET'], ['/api/admin/logs', 'GET'], ['/api/admin/settings', 'GET'],
    ['/api/admin/settings', 'PUT'], ['/api/admin/unknown', 'GET'],
  ]) assert.equal((await request(path, { method })).status, 401, `${method} ${path} must require authentication`);
  assert.equal((await request('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'test-admin', password: 'SenhaFicticia-Para-Teste-2026!' }) }, 'https://attacker.example')).status, 403);
  assert.equal((await json('/api/admin/login', 'POST', { username: 'bad', password: 'wrong' }, false)).status, 401);
  const login = await json('/api/admin/login', 'POST', { username: 'test-admin', password: 'SenhaFicticia-Para-Teste-2026!' }, false);
  assert.equal(login.status, 200);
  const session = await login.json(); csrf = session.csrfToken; cookie = login.headers.get('set-cookie').split(';')[0];
  assert.match(login.headers.get('set-cookie'), /HttpOnly/u);
  assert.match(login.headers.get('set-cookie'), /SameSite=Strict/u);
  assert.match(login.headers.get('set-cookie'), /Secure/u);

  const current = await (await request('/api/admin/config')).json();
  const changed = { siteEnabled: true, securityMessage: current.securityMessage, maintenance: current.maintenance, features: current.features, sections: current.sections, siteMode: 'lockdown', securityMode: true };
  assert.equal((await json('/api/admin/config', 'PUT', changed, false)).status, 403);
  assert.equal((await request('/api/admin/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await request('/api/admin/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'invalid' }, body: '{}' })).status, 403);
  const lockResponse = await json('/api/admin/config', 'PUT', changed);
  assert.equal(lockResponse.status, 200, await lockResponse.text());
  assert.equal((await request('/')).status, 503);
  assert.equal(await (await request('/admin')).text(), 'admin app');
  assert.equal(await (await request('/assets/admin-test.js')).text(), 'admin asset');
  assert.equal((await request('/assets/main-test.js')).status, 503);
  assert.equal((await request('/public/path')).status, 503);
  assert.equal((await request('/api/public-config')).status, 503);
  assert.equal((await request('/api/health')).status, 503);
  assert.equal((await request('/api/metrics/page-view', { method: 'POST' })).status, 503);
  assert.equal((await request('/api/admin/config')).status, 200);

  const maintenance = { ...changed, siteMode: 'maintenance', securityMode: false };
  assert.equal((await json('/api/admin/config', 'PUT', maintenance)).status, 200);
  assert.equal((await request('/api/public-config')).status, 503);
  assert.equal((await request('/api/admin/config')).status, 200);

  const active = { ...changed, siteMode: 'normal', securityMode: false, sections: { ...current.sections, despesas: 'disabled', renda: 'development' } };
  assert.equal((await json('/api/admin/config', 'PUT', active)).status, 200);
  const publicConfig = await (await request('/api/public-config')).json();
  assert.equal(publicConfig.sections.despesas, 'disabled');
  assert.equal(publicConfig.sections.renda, 'development');
  assert.equal(readConfig(db).sections.renda, 'development');
  assert.equal((await request('/api/metrics/page-view', { method: 'POST' })).status, 204);
  const views = await (await request('/api/admin/dashboard')).json();
  assert.equal(views.pageViews.total, 1);
  assert.equal(views.pageViews.today, 1);
  const appSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(appSource, /Estamos preparando novidades! Esta funcionalidade estará disponível em breve\./u);
  assert.match(appSource, /secoes\.filter\(\(\[id\]\)=>estadosSecoes\[id\]!=='disabled'\)/u);

  assert.equal((await json('/api/admin/logout', 'POST', {})).status, 204);
  assert.equal((await request('/api/admin/config')).status, 401);
  const renewal = await json('/api/admin/login', 'POST', { username: 'test-admin', password: 'SenhaFicticia-Para-Teste-2026!' }, false);
  assert.equal(renewal.status, 200);
  cookie = renewal.headers.get('set-cookie').split(';')[0];
  db.prepare('UPDATE sessions SET expires_at=? WHERE admin_id=?').run(new Date(Date.now() - 1000).toISOString(), 1);
  const expired = await request('/api/admin/config');
  assert.equal(expired.status, 401);
  assert.match(expired.headers.get('set-cookie'), /Max-Age=0/u);
  const adminSource = readFileSync(new URL('../src/admin.js', import.meta.url), 'utf8');
  assert.match(adminSource, /response\.status === 401 && path !== '\/api\/admin\/login'/u);
  for (let attempt = 0; attempt < 8; attempt += 1) assert.equal((await json('/api/admin/login', 'POST', { username: `wrong-${attempt}`, password: 'incorrecta' }, false)).status, 401);
  assert.equal((await json('/api/admin/login', 'POST', { username: 'blocked', password: 'incorrecta' }, false)).status, 429);
  const reopened = openStore(databasePath);
  assert.equal(readConfig(reopened).sections.despesas, 'disabled');
  assert.equal(readConfig(reopened).sections.renda, 'development');
  assert.equal(readConfig(reopened).siteMode, 'normal');
  reopened.close();

  const legacyPath = join(directory, 'legacy.sqlite');
  const legacy = openStore(legacyPath);
  legacy.prepare('DELETE FROM settings WHERE key=?').run('siteMode');
  legacy.prepare('UPDATE settings SET value_json=? WHERE key=?').run('true', 'securityMode');
  legacy.close();
  const migrated = openStore(legacyPath);
  assert.equal(readConfig(migrated).siteMode, 'lockdown');
  migrated.close();
});

test('produção rejeita as credenciais administrativas de desenvolvimento', async () => {
  const lowCostHash = await bcrypt.hash('not-dev-password', 8);
  const strongHash = await bcrypt.hash('strong example secret', 12);
  assert.throws(() => __test.assertProductionCredentials({ ADMIN_USERNAME: 'local-dev', ADMIN_PASSWORD_HASH: lowCostHash }), /Produção exige/u);
  assert.throws(() => __test.assertProductionCredentials({ PRODUCTION_ADMIN_USERNAME: 'operator', PRODUCTION_ADMIN_PASSWORD_HASH: lowCostHash }), /Produção exige/u);
  assert.doesNotThrow(() => __test.assertProductionCredentials({ PRODUCTION_ADMIN_USERNAME: 'operator', PRODUCTION_ADMIN_PASSWORD_HASH: strongHash }));
});
