import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { escaparHtml } from '../src/utilitarios/html.js';

const ler = (caminho) => readFile(new URL(caminho, import.meta.url), 'utf8');

test('a aplicação financeira só consulta a configuração pública e não envia dados nem telemetria', async () => {
  const arquivos = await Promise.all(['../src/main.js', '../src/servicos/armazenamento.js', '../src/servicos/calculos.js', '../src/servicos/despesas.js', '../src/servicos/renda.js'].map(ler));
  const codigo = arquivos.join('\n');
  assert.equal((codigo.match(/\bfetch\s*\(/g) ?? []).length, 2);
  assert.match(codigo, /fetch\('\/api\/public-config'/);
  assert.match(codigo, /fetch\('\/api\/metrics\/page-view'/);
  assert.doesNotMatch(codigo, /XMLHttpRequest|sendBeacon|new\s+WebSocket\s*\(/);
  assert.doesNotMatch(codigo, /\beval\s*\(|new\s+Function\s*\(/);
  assert.doesNotMatch(codigo, /\bonclick\s*=/i);
});

test('a política de conteúdo bloqueia scripts externos e plugins embutidos', async () => {
  const [html, config] = await Promise.all([ler('../index.html'), ler('../vite.config.js')]);
  for (const politica of [html, config]) {
    assert.match(politica, /script-src 'self'/);
    assert.match(politica, /object-src 'none'/);
    assert.match(politica, /base-uri 'self'/);
  }
  assert.match(config, /X-Frame-Options/);
  assert.match(config, /X-Content-Type-Options/);
});

test('texto vindo de despesas e objetivos é codificado antes de entrar no HTML', () => {
  assert.equal(escaparHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(escaparHtml('Compra de "moto" & presente'), 'Compra de &quot;moto&quot; &amp; presente');
});
