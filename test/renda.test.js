import test from 'node:test';
import assert from 'node:assert/strict';
import { aplicarFonteRenda, atualizarRendaCalculada, calcularRenda, contarDiasDoMes, criarRendaVazia, normalizarRenda } from '../src/servicos/renda.js';
import { resumir } from '../src/servicos/calculos.js';

test('calcula renda mensal com dias normais, sÃ¡bados, domingos e feriados', () => {
  const resultado = calcularRenda({
    valorDiario: 160,
    diasNormais: 20,
    sabado: { dias: 2, percentual: 50 },
    domingo: { dias: 1, percentual: 100 },
    feriado: { dias: 0, percentual: 100 },
    outros: [],
  });

  assert.equal(resultado.normais, 3200);
  assert.equal(resultado.sabado, 480);
  assert.equal(resultado.domingo, 320);
  assert.equal(resultado.feriado, 0);
  assert.equal(resultado.totalAdicionais, 800);
  assert.equal(resultado.total, 4000);
});

test('calcula percentuais personalizados e outros extras de forma independente', () => {
  const resultado = calcularRenda({
    valorDiario: 100.01,
    diasNormais: 1,
    sabado: { dias: 1, percentual: 25 },
    domingo: { dias: 0, percentual: 0 },
    feriado: { dias: 1, percentual: 100 },
    outros: [{ id: 'extra-1', nome: 'PlantÃ£o', dias: 2, percentual: 10 }],
  });

  assert.equal(resultado.sabado, 125.01);
  assert.equal(resultado.feriado, 200.02);
  assert.equal(resultado.outros, 220.02);
  assert.equal(resultado.total, 645.06);
  assert.equal(resultado.extras[0].nome, 'PlantÃ£o');
});

test('alterna a fonte sem somar rendas e preserva o valor manual', () => {
  const planejamento = {
    renda: 2500,
    minhaRenda: { ...criarRendaVazia(), modo: 'manual', valorDiario: 160, diasNormais: 20 },
    despesas: [{ id: 'd-1', valor: 300, situacao: 'Paga' }],
  };

  aplicarFonteRenda(planejamento, 'calculada');
  assert.equal(planejamento.renda, 3200);
  assert.equal(planejamento.rendaManual, 2500);
  assert.equal(resumir(planejamento).renda, 3200);
  planejamento.minhaRenda.diasNormais = 21;
  assert.equal(atualizarRendaCalculada(planejamento), 3360);
  aplicarFonteRenda(planejamento, 'manual');
  assert.equal(planejamento.renda, 2500);
  assert.equal(resumir(planejamento).saldo, 2200);
  assert.equal(planejamento.rendaManual, 2500);
  assert.equal(planejamento.minhaRenda.diasNormais, 21);
  assert.equal(planejamento.despesas[0].valor, 300);
});

test('registros de renda pertencem ao mÃªs do planejamento', () => {
  const janeiro = { id: '2026-01', renda: 1000, minhaRenda: { ...criarRendaVazia(), modo: 'manual', valorDiario: 100, diasNormais: 10 } };
  const fevereiro = { id: '2026-02', renda: 2000, minhaRenda: { ...criarRendaVazia(), modo: 'manual', valorDiario: 200, diasNormais: 10 } };
  aplicarFonteRenda(janeiro, 'calculada');
  aplicarFonteRenda(fevereiro, 'calculada');

  assert.equal(janeiro.renda, 1000);
  assert.equal(fevereiro.renda, 2000);
  assert.notEqual(janeiro.minhaRenda.valorDiario, fevereiro.minhaRenda.valorDiario);
});

test('normaliza entradas invÃ¡lidas de renda e limita dias ao mÃ¡ximo mensal', () => {
  const renda = normalizarRenda({
    valorDiario: -10,
    diasNormais: 80,
    sabado: null,
    outros: [null, { id: 'extra-1', nome: 'PlantÃ£o', dias: 50, percentual: -20 }],
  });

  assert.equal(renda.valorDiario, 0);
  assert.equal(renda.diasNormais, 31);
  assert.equal(renda.sabado.dias, 0);
  assert.equal(renda.outros[0].nome, '');
  assert.equal(renda.outros[1].dias, 31);
  assert.equal(renda.outros[1].percentual, 0);
});

test('conta dias Ãºteis, sÃ¡bados e domingos conforme cada calendÃ¡rio mensal', () => {
  assert.deepEqual(contarDiasDoMes('2026-12'), { valido: true, total: 31, uteis: 23, sabados: 4, domingos: 4 });
  assert.deepEqual(contarDiasDoMes('2027-01'), { valido: true, total: 31, uteis: 21, sabados: 5, domingos: 5 });
  assert.deepEqual(contarDiasDoMes('2028-02'), { valido: true, total: 29, uteis: 21, sabados: 4, domingos: 4 });
  assert.deepEqual(contarDiasDoMes('2026-13'), { valido: false, total: 0, uteis: 0, sabados: 0, domingos: 0 });
  assert.deepEqual(contarDiasDoMes('0000-02'), { valido: false, total: 0, uteis: 0, sabados: 0, domingos: 0 });
});

test('estima valor diÃ¡rio pela renda mensal sem alterar o total mensal', () => {
  const dezembro = calcularRenda({ modo: 'mensal', rendaMensal: 1800 }, '2026-12');
  const janeiro = calcularRenda({ modo: 'mensal', rendaMensal: 1800 }, '2027-01');

  assert.equal(dezembro.diasUteis, 23);
  assert.equal(dezembro.diaria, 1800 / 23);
  assert.equal(dezembro.total, 1800);
  assert.equal(janeiro.diasUteis, 21);
  assert.equal(janeiro.diaria, 1800 / 21);
  assert.equal(janeiro.total, 1800);
});

test('preserva valores manuais ao alternar modos e integra a renda selecionada', () => {
  const planejamento = {
    id: '2026-12',
    renda: 2400,
    minhaRenda: {
      modo: 'manual',
      rendaMensal: 1800,
      valorDiario: 160,
      diasNormais: 20,
      sabado: { dias: 1, percentual: 50 },
      domingo: { dias: 0, percentual: 0 },
      feriado: { dias: 0, percentual: 0 },
      outros: [],
    },
  };

  aplicarFonteRenda(planejamento, 'calculada');
  assert.equal(planejamento.renda, 3440);
  planejamento.minhaRenda.modo = 'mensal';
  atualizarRendaCalculada(planejamento);
  assert.equal(planejamento.renda, 1800);
  planejamento.minhaRenda.modo = 'manual';
  atualizarRendaCalculada(planejamento);
  assert.equal(planejamento.renda, 3440);
  assert.equal(planejamento.minhaRenda.rendaMensal, 1800);
  assert.equal(planejamento.minhaRenda.valorDiario, 160);
});
