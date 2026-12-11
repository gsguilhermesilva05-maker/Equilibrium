export const SUGESTOES_CATEGORIA_DESPESA = [
  'Moradia', 'Alimentação', 'Transporte', 'Energia elétrica', 'Água', 'Internet',
  'Cartão de crédito', 'Saúde', 'Educação', 'Lazer', 'Assinaturas', 'Compras', 'Outros',
];

export function lerValorBrasileiro(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) && valor >= 0 ? Math.round(valor * 100) / 100 : null;
  const texto = String(valor ?? '').trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!texto || !/^\d+(?:\.\d{3})*(?:,\d{1,2})?$|^\d+(?:,\d{1,2})?$/.test(texto)) return null;
  const numero = Number(texto.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(numero) ? Math.round(numero * 100) / 100 : null;
}

export function despesaValida(despesa) {
  return Boolean(despesa)
    && typeof despesa.nome === 'string' && despesa.nome.trim().length > 0
    && typeof despesa.categoria === 'string' && (despesa.categoria.length === 0 || despesa.categoria.trim().length > 0)
    && lerValorBrasileiro(despesa.valor) !== null
    && ['Paga', 'Pendente'].includes(despesa.situacao)
    && ['Despesa fixa', 'Despesa variável'].includes(despesa.tipo)
    && (despesa.vencimento === '' || despesa.vencimento == null || dataValida(despesa.vencimento))
    && (despesa.dataPagamento == null || dataValida(despesa.dataPagamento));
}

function dataValida(data) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const [ano, mes, dia] = data.split('-').map(Number);
  const dataUTC = new Date(`${data}T00:00:00.000Z`);
  return Number.isFinite(dataUTC.getTime()) && dataUTC.getUTCFullYear() === ano && dataUTC.getUTCMonth() === mes - 1 && dataUTC.getUTCDate() === dia;
}

export function salvarDespesaNaLista(despesas, despesa) {
  const indice = despesas.findIndex((item) => item.id === despesa.id);
  if (indice < 0) return [...despesas, despesa];
  return despesas.map((item, i) => i === indice ? despesa : item);
}
