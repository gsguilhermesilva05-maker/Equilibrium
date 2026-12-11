import { centavos, reais } from './calculos.js';

const MODALIDADES_PADRAO = ['sabado', 'domingo', 'feriado'];

export function criarRendaVazia() {
  return {
    modo: 'mensal',
    rendaMensal: 0,
    valorDiario: 0,
    diasNormais: 0,
    sabado: { dias: 0, percentual: 0 },
    domingo: { dias: 0, percentual: 0 },
    feriado: { dias: 0, percentual: 0 },
    outros: [],
  };
}

export function normalizarRenda(renda = {}) {
  if (!renda || typeof renda !== 'object') renda = {};
  const vazia = criarRendaVazia();
  const valorDiario = Number(renda.valorDiario);
  const rendaMensal = Number(renda.rendaMensal);
  const temValoresDiariosExistentes = valorDiario > 0 || Number(renda.diasNormais) > 0 || Boolean(renda.outros?.length);
  return {
    ...vazia,
    ...renda,
    modo: renda.modo === 'mensal' || renda.modo === 'manual'
      ? renda.modo
      : temValoresDiariosExistentes ? 'manual' : 'mensal',
    rendaMensal: Number.isFinite(rendaMensal) ? Math.round(Math.max(0, rendaMensal) * 100) / 100 : 0,
    valorDiario: Number.isFinite(valorDiario) ? Math.round(Math.max(0, valorDiario) * 100) / 100 : 0,
    diasNormais: diasDoMes(renda.diasNormais),
    sabado: normalizarModalidade(renda.sabado, vazia.sabado),
    domingo: normalizarModalidade(renda.domingo, vazia.domingo),
    feriado: normalizarModalidade(renda.feriado, vazia.feriado),
    outros: Array.isArray(renda.outros) ? renda.outros.map((extra) => {
      const item = extra && typeof extra === 'object' ? extra : {};
      return {
        id: String(item.id || ''),
        nome: String(item.nome || ''),
        ...normalizarModalidade(item, vazia.sabado),
      };
    }) : [],
  };
}

function diasDoMes(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero) ? Math.min(31, Math.max(0, Math.floor(numero))) : 0;
}

function normalizarModalidade(modalidade = {}, padrao) {
  if (!modalidade || typeof modalidade !== 'object') modalidade = {};
  const percentual = Number(modalidade.percentual);
  return {
    dias: diasDoMes(modalidade.dias),
    percentual: Number.isFinite(percentual) ? Math.max(0, percentual) : padrao.percentual,
  };
}

function calcularModalidade(rendaDiariaCentavos, modalidade) {
  const valorDiario = Math.round(rendaDiariaCentavos * (100 + modalidade.percentual) / 100);
  return { valorDiarioCentavos: valorDiario, totalCentavos: valorDiario * modalidade.dias };
}

export function contarDiasDoMes(mes) {
  const correspondencia = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(mes || ''));
  if (!correspondencia) return { valido: false, total: 0, uteis: 0, sabados: 0, domingos: 0 };
  const ano = Number(correspondencia[1]);
  if (ano === 0) return { valido: false, total: 0, uteis: 0, sabados: 0, domingos: 0 };
  const numeroMes = Number(correspondencia[2]);
  const inicio = new Date(0);
  inicio.setUTCFullYear(ano, numeroMes - 1, 1);
  inicio.setUTCHours(0, 0, 0, 0);
  const fimDoMes = new Date(0);
  fimDoMes.setUTCFullYear(ano, numeroMes, 0);
  fimDoMes.setUTCHours(0, 0, 0, 0);
  const calendario = { valido: true, total: fimDoMes.getUTCDate(), uteis: 0, sabados: 0, domingos: 0 };
  for (let dia = 0; dia < calendario.total; dia += 1) {
    const diaSemana = new Date(inicio.getTime() + dia * 86_400_000).getUTCDay();
    if (diaSemana === 0) calendario.domingos += 1;
    else if (diaSemana === 6) calendario.sabados += 1;
    else calendario.uteis += 1;
  }
  return calendario;
}

export function calcularRenda(rendaInformada, mes) {
  const renda = normalizarRenda(rendaInformada);
  if (renda.modo === 'mensal') {
    const calendario = contarDiasDoMes(mes);
    const mensalCentavos = centavos(renda.rendaMensal);
    const diariaCentavos = calendario.valido && calendario.uteis > 0
      ? mensalCentavos / calendario.uteis
      : 0;
    return {
      modo: renda.modo,
      diaria: reais(diariaCentavos),
      rendaMensal: reais(mensalCentavos),
      diasUteis: calendario.uteis,
      sabadosNoMes: calendario.sabados,
      domingosNoMes: calendario.domingos,
      normais: reais(mensalCentavos),
      sabado: 0,
      domingo: 0,
      feriado: 0,
      outros: 0,
      totalAdicionais: 0,
      total: reais(mensalCentavos),
      modalidades: { sabado: { valorDiario: 0, total: 0 }, domingo: { valorDiario: 0, total: 0 }, feriado: { valorDiario: 0, total: 0 } },
      extras: [],
    };
  }

  const diariaCentavos = centavos(renda.valorDiario);
  const normaisCentavos = diariaCentavos * renda.diasNormais;
  const modalidades = Object.fromEntries(MODALIDADES_PADRAO.map((nome) => [nome, calcularModalidade(diariaCentavos, renda[nome])]));
  const outros = renda.outros.map((extra) => ({
    id: extra.id,
    nome: extra.nome,
    ...calcularModalidade(diariaCentavos, extra),
  }));
  const totalOutrosCentavos = outros.reduce((total, extra) => total + extra.totalCentavos, 0);
  const adicionaisCentavos = MODALIDADES_PADRAO.reduce((total, nome) => total + modalidades[nome].totalCentavos, totalOutrosCentavos);
  const totalCentavos = normaisCentavos + adicionaisCentavos;

  return {
    modo: renda.modo,
    diaria: reais(diariaCentavos),
    rendaMensal: 0,
    diasUteis: 0,
    sabadosNoMes: 0,
    domingosNoMes: 0,
    normais: reais(normaisCentavos),
    sabado: reais(modalidades.sabado.totalCentavos),
    domingo: reais(modalidades.domingo.totalCentavos),
    feriado: reais(modalidades.feriado.totalCentavos),
    outros: reais(totalOutrosCentavos),
    totalAdicionais: reais(adicionaisCentavos),
    total: reais(totalCentavos),
    modalidades: Object.fromEntries(MODALIDADES_PADRAO.map((nome) => [nome, {
      valorDiario: reais(modalidades[nome].valorDiarioCentavos),
      total: reais(modalidades[nome].totalCentavos),
    }])),
    extras: outros.map((extra) => ({
      id: extra.id,
      nome: extra.nome,
      valorDiario: reais(extra.valorDiarioCentavos),
      total: reais(extra.totalCentavos),
    })),
  };
}

export function valorRendaManual(planejamento) {
  if (Number.isFinite(Number(planejamento.rendaManual))) return Number(planejamento.rendaManual);
  return Number(planejamento.renda) || 0;
}

export function aplicarFonteRenda(planejamento, fonte) {
  const rendaManual = valorRendaManual(planejamento);
  planejamento.rendaManual = rendaManual;
  planejamento.fonteRenda = fonte === 'calculada' ? 'calculada' : 'manual';
  planejamento.renda = planejamento.fonteRenda === 'calculada'
    ? calcularRenda(planejamento.minhaRenda, planejamento.id).total
    : rendaManual;
  return planejamento.renda;
}

export function atualizarRendaCalculada(planejamento) {
  if (planejamento.fonteRenda === 'calculada') {
    planejamento.renda = calcularRenda(planejamento.minhaRenda, planejamento.id).total;
  }
  return planejamento.renda;
}
