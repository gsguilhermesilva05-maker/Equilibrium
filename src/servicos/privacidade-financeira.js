export const CHAVE_PRIVACIDADE_FINANCEIRA = 'equilibrium-privacidade-financeira';

export function lerPreferenciaPrivacidadeFinanceira(storage) {
  try {
    return (storage ?? globalThis.localStorage).getItem(CHAVE_PRIVACIDADE_FINANCEIRA) === 'oculto';
  } catch {
    return false;
  }
}

export function salvarPreferenciaPrivacidadeFinanceira(oculto, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(CHAVE_PRIVACIDADE_FINANCEIRA, oculto ? 'oculto' : 'visivel');
    return true;
  } catch {
    return false;
  }
}

export function aplicarMascaraFinanceira(root, oculto) {
  root.querySelectorAll('[data-valor-financeiro]').forEach((elemento) => {
    if (!Object.hasOwn(elemento.dataset, 'valorVisivel')) elemento.dataset.valorVisivel = elemento.textContent;
    elemento.textContent = oculto ? '••••••' : elemento.dataset.valorVisivel;
    elemento.classList.toggle('valor-financeiro-oculto', oculto);
    elemento.setAttribute('aria-label', oculto ? 'Valor financeiro oculto' : elemento.dataset.valorVisivel);
  });
}
