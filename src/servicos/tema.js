export const CHAVE_TEMA = 'equilibrium-preferencia-tema';

export function escolherTema(preferenciaSalva, preferenciaSistema) {
  if (preferenciaSalva === 'claro' || preferenciaSalva === 'escuro') return preferenciaSalva;
  return preferenciaSistema === 'escuro' ? 'escuro' : 'claro';
}

export function alternarTema(temaAtual) {
  return temaAtual === 'escuro' ? 'claro' : 'escuro';
}
