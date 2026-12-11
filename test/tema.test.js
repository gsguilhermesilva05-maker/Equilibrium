import test from 'node:test';
import assert from 'node:assert/strict';
import { alternarTema, escolherTema } from '../src/servicos/tema.js';

test('usa a preferência do sistema na primeira visita e respeita escolha salva', () => {
  assert.equal(escolherTema(null, 'escuro'), 'escuro');
  assert.equal(escolherTema(null, 'claro'), 'claro');
  assert.equal(escolherTema('escuro', 'claro'), 'escuro');
  assert.equal(escolherTema('claro', 'escuro'), 'claro');
});

test('alterna manualmente entre os dois temas', () => {
  assert.equal(alternarTema('claro'), 'escuro');
  assert.equal(alternarTema('escuro'), 'claro');
});
