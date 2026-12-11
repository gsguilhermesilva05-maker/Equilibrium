import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarMascaraFinanceira,
  lerPreferenciaPrivacidadeFinanceira,
  salvarPreferenciaPrivacidadeFinanceira,
} from '../src/servicos/privacidade-financeira.js';

function armazenamentoFalso() {
  const dados = new Map();
  return {
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => dados.set(chave, valor),
  };
}

function elemento(textContent) {
  const classes = new Set();
  const atributos = new Map();
  return {
    textContent,
    dataset: {},
    classList: { toggle: (classe, ativo) => ativo ? classes.add(classe) : classes.delete(classe), contains: (classe) => classes.has(classe) },
    setAttribute: (nome, valor) => atributos.set(nome, valor),
    getAttribute: (nome) => atributos.get(nome),
  };
}

test('persiste a preferência de valores ocultos separada dos dados financeiros', () => {
  const storage = armazenamentoFalso();
  assert.equal(lerPreferenciaPrivacidadeFinanceira(storage), false);
  assert.equal(salvarPreferenciaPrivacidadeFinanceira(true, storage), true);
  assert.equal(lerPreferenciaPrivacidadeFinanceira(storage), true);
  assert.equal(salvarPreferenciaPrivacidadeFinanceira(false, storage), true);
  assert.equal(lerPreferenciaPrivacidadeFinanceira(storage), false);
});

test('oculta todos os valores marcados e os revela sem alterar o conteúdo original', () => {
  const renda = elemento('R$ 4.250,00');
  const saldo = elemento('R$ 1.500,00');
  const raiz = { querySelectorAll: () => [renda, saldo] };

  aplicarMascaraFinanceira(raiz, true);
  assert.equal(renda.textContent, '••••••');
  assert.equal(saldo.textContent, '••••••');
  assert.equal(renda.getAttribute('aria-label'), 'Valor financeiro oculto');
  assert.equal(renda.classList.contains('valor-financeiro-oculto'), true);

  aplicarMascaraFinanceira(raiz, false);
  assert.equal(renda.textContent, 'R$ 4.250,00');
  assert.equal(saldo.textContent, 'R$ 1.500,00');
  assert.equal(renda.getAttribute('aria-label'), 'R$ 4.250,00');
  assert.equal(renda.classList.contains('valor-financeiro-oculto'), false);
});

test('continua revelando corretamente um valor novo após renderizar uma nova aba', () => {
  const novoValor = elemento('R$ 820,00');
  const novaAba = { querySelectorAll: () => [novoValor] };
  aplicarMascaraFinanceira(novaAba, true);
  aplicarMascaraFinanceira(novaAba, false);
  assert.equal(novoValor.textContent, 'R$ 820,00');
});
