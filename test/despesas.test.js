import test from 'node:test';
import assert from 'node:assert/strict';
import { despesaValida, lerValorBrasileiro, salvarDespesaNaLista } from '../src/servicos/despesas.js';
import { resumir } from '../src/servicos/calculos.js';

test('converte valores monetários brasileiros em números com centavos', () => {
  assert.equal(lerValorBrasileiro('R$ 1.500,99'), 1500.99);
  assert.equal(lerValorBrasileiro('3500,5'), 3500.5);
  assert.equal(lerValorBrasileiro('0,00'), 0);
  assert.equal(lerValorBrasileiro(''), null);
  assert.equal(lerValorBrasileiro('-10,00'), null);
  assert.equal(lerValorBrasileiro('1,2,3'), null);
});

test('aceita nome longo e categoria criada pela pessoa, sem vencimento', () => {
  const despesa = {
    id: 'd-1', nome: `Parcela especial ${'x'.repeat(180)}`, valor: 123.45,
    categoria: 'Hobby e equipamento de trilha', tipo: 'Despesa variável',
    situacao: 'Pendente', vencimento: '',
  };
  assert.equal(despesaValida(despesa), true);
  assert.equal(despesaValida({ ...despesa, vencimento: '2025-02-31' }), false);
  assert.equal(despesaValida({ ...despesa, categoria: '   ' }), false);
  assert.equal(despesaValida({ ...despesa, valor: -1 }), false);
});

test('editar substitui a despesa existente sem duplicar o lançamento', () => {
  const anterior = { id: 'd-1', nome: 'Academia', categoria: 'Saúde', valor: 80 };
  const editada = { ...anterior, nome: 'Academia e natação', categoria: 'Bem-estar', valor: 125 };
  const lista = salvarDespesaNaLista([anterior], editada);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].categoria, 'Bem-estar');
  assert.equal(lista[0].valor, 125);
});

test('categoria personalizada entra no total, no saldo e no percentual comprometido', () => {
  const resumo = resumir({ renda: 2000, despesas: [
    { valor: 250.25, situacao: 'Paga', categoria: 'Aula de cerâmica' },
    { valor: 99.75, situacao: 'Pendente', categoria: 'Aula de cerâmica' },
  ] });
  assert.equal(resumo.total, 350);
  assert.equal(resumo.pagas, 250.25);
  assert.equal(resumo.pendentes, 99.75);
  assert.equal(resumo.saldo, 1650);
  assert.equal(resumo.percentual, 17.5);
});

test('separa saldo após pagamentos, pendências e saldo final projetado', () => {
  const planejamento = { renda: 3500, despesas: [
    { valor: 500, situacao: 'Paga' },
    { valor: 950, situacao: 'Pendente' },
  ] };
  assert.deepEqual(
    (({ saldoAposPagamentos, pendentes, saldo }) => ({ saldoAposPagamentos, pendentes, saldo }))(resumir(planejamento)),
    { saldoAposPagamentos: 3000, pendentes: 950, saldo: 2050 },
  );
});

test('representa saldo projetado negativo com precisão em centavos', () => {
  const resumo = resumir({ renda: 2000, despesas: [{ valor: 2500, situacao: 'Pendente' }] });
  assert.equal(resumo.saldo, -500);
  assert.equal(resumo.saldoAposPagamentos, 2000);
});
