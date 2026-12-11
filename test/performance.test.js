import test from 'node:test';
import assert from 'node:assert/strict';
import { analisar, resumir } from '../src/servicos/calculos.js';
import { salvarDespesaNaLista } from '../src/servicos/despesas.js';

test('resumo e análise processam listas financeiras sintéticas extensas', () => {
  const despesas = Array.from({ length: 10_000 }, (_, indice) => ({
    id: `despesa-${indice}`,
    valor: (indice % 97) + 0.25,
    situacao: indice % 3 === 0 ? 'Paga' : 'Pendente',
    categoria: `Categoria ${indice % 20}`,
  }));
  const planejamento = { renda: 100_000, despesas, objetivos: [] };

  const resumo = resumir(planejamento);
  const totalEsperado = despesas.reduce((soma, despesa) => soma + Math.round(despesa.valor * 100), 0) / 100;
  assert.equal(resumo.total, totalEsperado);
  assert.equal(resumo.pagas + resumo.pendentes, resumo.total);
  assert.match(analisar(planejamento).join(' '), /maior categoria de despesas/);
});

test('edições consecutivas preservam quantidade e identidade das despesas', () => {
  let despesas = Array.from({ length: 2_000 }, (_, indice) => ({
    id: `despesa-${indice}`, nome: `Conta ${indice}`, valor: indice + 1,
  }));

  for (let indice = 0; indice < 500; indice += 1) {
    const existente = despesas[indice];
    despesas = salvarDespesaNaLista(despesas, { ...existente, valor: existente.valor + 0.5 });
  }

  assert.equal(despesas.length, 2_000);
  assert.equal(despesas[0].valor, 1.5);
  assert.equal(despesas[499].valor, 500.5);
  assert.equal(despesas[500].valor, 501);
});

test('coleções grandes de objetivos sintéticos permanecem intactas no planejamento', () => {
  const objetivos = Array.from({ length: 5_000 }, (_, indice) => ({
    id: `objetivo-${indice}`, nome: `Objetivo ${indice}`,
    valorDesejado: 10_000, valorReservado: indice,
  }));
  const planejamento = { renda: 1_000, despesas: [], objetivos };

  assert.equal(planejamento.objetivos.length, 5_000);
  assert.equal(planejamento.objetivos.at(-1).valorReservado, 4_999);
  assert.equal(resumir(planejamento).total, 0);
});
