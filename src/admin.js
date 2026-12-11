import './admin.css';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const sectionNames = { inicio: 'Início', despesas: 'Despesas', objetivos: 'Objetivos', renda: 'Minha Renda', configuracoes: 'Configurações' };
const sectionStates = { active: 'Ativa', disabled: 'Desativada', development: 'Em desenvolvimento' };
let csrfToken = '';
let session = null;
let config = null;
let currentSection = 'overview';

function toast(message, error = false) {
  const el = $('#toast'); el.textContent = message; el.classList.toggle('error', error); el.classList.add('visible');
  setTimeout(() => el.classList.remove('visible'), 2800);
}

async function api(path, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.method && options.method !== 'GET' && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}), ...(options.headers ?? {}) };
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  if (response.status === 401 && path !== '/api/admin/login') { showLogin(); throw new Error('A sessão expirou. Entre novamente.'); }
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || 'Não foi possível concluir a operação.'); }
  return response.status === 204 ? null : response.json();
}

function showLogin(error = '') { $('#login-view').hidden = false; $('#admin-app').hidden = true; $('#login-error').textContent = error; }
function showApp() { $('#login-view').hidden = true; $('#admin-app').hidden = false; $('#admin-user').textContent = session.admin.username; $('#security-admin-user').textContent = session.admin.username; $('#security-session-expiry').textContent = new Date(session.expiresAt).toLocaleString('pt-BR'); }

async function loadConfig() {
  config = await api('/api/admin/config');
  $('#site-mode').value = config.siteMode ?? (config.securityMode ? 'lockdown' : config.maintenance.active ? 'maintenance' : 'normal');
  $('#overview-state-text').textContent = ({ normal: 'Site funcionando normalmente', lockdown: 'Lockdown ativo', maintenance: 'Manutenção ativa' })[$('#site-mode').value];
  $('#sidebar-state').textContent = $('#overview-state-text').textContent;
  const states = config.sections ?? { inicio: 'active', despesas: 'active', objetivos: 'active', renda: 'active', configuracoes: 'active' };
  const list = $('#section-list');
  list.replaceChildren(...Object.entries(sectionNames).map(([id, name]) => {
    const row = document.createElement('div'); row.className = 'feature-row';
    const label = document.createElement('strong'); label.textContent = name;
    const select = document.createElement('select'); select.dataset.section = id;
    for (const [value, text] of Object.entries(sectionStates)) { const option = document.createElement('option'); option.value = value; option.textContent = text; select.append(option); }
    select.value = states[id] ?? 'active';
    const button = document.createElement('button'); button.className = 'button button-light'; button.type = 'button'; button.textContent = 'Salvar'; button.addEventListener('click', () => saveSection(id, select.value));
    row.append(label, select, button); return row;
  }));
}

async function updateConfig(values, success) {
  const next = { siteEnabled: true, securityMessage: config.securityMessage, maintenance: config.maintenance, features: config.features, sections: config.sections, ...values };
  next.securityMode = next.siteMode === 'lockdown';
  next.siteEnabled = true;
  next.maintenance = { ...next.maintenance, active: next.siteMode === 'maintenance' };
  config = await api('/api/admin/config', { method: 'PUT', body: JSON.stringify(next) });
  await loadConfig(); toast(success);
}

async function saveSection(id, state) {
  try {
    const sections = { ...config.sections, [id]: state };
    await updateConfig({ sections }, `Seção ${sectionStates[state].toLowerCase()}.`);
  } catch (error) { toast(error.message, true); }
}

async function loadOverview() {
  const data = await api('/api/admin/dashboard');
  $('#views-today').textContent = Number(data.pageViews.today).toLocaleString('pt-BR');
  $('#views-total').textContent = Number(data.pageViews.total).toLocaleString('pt-BR');
}

function activateSection(section) {
  currentSection = section;
  $$('.admin-section').forEach((el) => el.classList.toggle('active', el.dataset.view === section));
  $$('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.section === section));
  $('#page-title').textContent = ({ overview: 'Visão geral', site: 'Controle do site', sections: 'Gerenciar seções', security: 'Acesso e segurança' })[section];
  if (section === 'overview') loadOverview().catch((error) => toast(error.message, true));
  if (section === 'site' || section === 'sections') loadConfig().catch((error) => toast(error.message, true));
}

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault(); const form = new FormData(event.currentTarget);
  try { session = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ username: form.get('username'), password: form.get('password') }) }); csrfToken = session.csrfToken; showApp(); await loadConfig(); await loadOverview(); }
  catch (error) { showLogin(error.message); }
});

async function logout() { try { await api('/api/admin/logout', { method: 'POST', body: '{}' }); } catch {} csrfToken = ''; session = null; showLogin(); }
$('#logout-button').addEventListener('click', logout);
$('#security-logout').addEventListener('click', logout);
$('#site-form').addEventListener('submit', async (event) => {
  event.preventDefault(); const siteMode = $('#site-mode').value;
  if (siteMode === 'lockdown' && config.siteMode !== 'lockdown' && !window.confirm('O lockdown bloqueará imediatamente todas as páginas e APIs públicas. Continuar?')) return;
  try { await updateConfig({ siteMode }, `Estado do site alterado para ${siteMode}.`); } catch (error) { toast(error.message, true); }
});
for (const button of $$('.nav-item')) button.addEventListener('click', () => activateSection(button.dataset.section));

async function initialize() {
try {
  session = await api('/api/admin/session'); csrfToken = session.csrfToken;
  showApp(); await loadConfig(); await loadOverview();
} catch { showLogin(); }
}
initialize();
