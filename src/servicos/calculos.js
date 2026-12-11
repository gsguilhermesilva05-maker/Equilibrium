export const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
export const reais = (valorCentavos) => valorCentavos / 100;
const formatadorMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const formatadorData = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });
export const formatarMoeda = (valor) => formatadorMoeda.format(valor || 0);
export const formatarData = (data) => data ? formatadorData.format(new Date(`${data}T12:00:00`)) : 'Sem vencimento';

export function resumir(planejamento) {
  const renda = centavos(planejamento.renda);
  const despesas = planejamento.despesas || [];
  let total = 0;
  let pagas = 0;
  for (const item of despesas) {
    const valor = centavos(item.valor);
    total += valor;
    if (item.situacao === 'Paga') pagas += valor;
  }
  const pendentes = total - pagas;
  return { renda: reais(renda), total: reais(total), pagas: reais(pagas), pendentes: reais(pendentes), saldo: reais(renda - total), saldoAposPagamentos: reais(renda - pagas), percentual: renda > 0 ? total / renda * 100 : 0 };
}

export function analisar(planejamento) {
  const resumo = resumir(planejamento);
  const avisos = [];
  if (resumo.renda === 0) avisos.push('Informe sua renda para começar a análise do orçamento.');
  if (resumo.saldo < 0) avisos.push('Seu orçamento apresenta saldo negativo. Revise as despesas previstas.');
  else if (resumo.percentual >= 70) avisos.push('Suas despesas estão comprometendo uma parcela elevada da sua renda.');
  if (resumo.pendentes > 0) avisos.push('Você possui contas pendentes.');
  if (resumo.saldo > 0) avisos.push('Você possui dinheiro disponível para planejar seus objetivos.');
  const porCategoria = new Map();
  for (const item of planejamento.despesas || []) {
    porCategoria.set(item.categoria, (porCategoria.get(item.categoria) || 0) + Number(item.valor));
  }
  let maiorCategoria;
  let maiorTotal = -Infinity;
  for (const [categoria, total] of porCategoria) {
    if (total > maiorTotal) {
      maiorCategoria = categoria;
      maiorTotal = total;
    }
  }
  if (maiorCategoria !== undefined) avisos.push(`Sua maior categoria de despesas é ${maiorCategoria.toLowerCase()}.`);
  if (!(planejamento.objetivos || []).some((item) => item.nome.toLowerCase().includes('reserva'))) avisos.push('Você ainda não possui uma reserva financeira registrada.');
  return avisos;
}
