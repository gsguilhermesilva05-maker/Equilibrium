const NOME_BANCO = 'equilibrium-local';
const VERSAO_BANCO = 1;
const COLECAO = 'planejamentos';
let bancoAberto;

function abrirBanco() {
  if (!bancoAberto) {
    bancoAberto = new Promise((resolve, reject) => {
      const solicitacao = indexedDB.open(NOME_BANCO, VERSAO_BANCO);
      let bloqueada = false;
      solicitacao.onupgradeneeded = () => {
        if (!solicitacao.result.objectStoreNames.contains(COLECAO)) {
          solicitacao.result.createObjectStore(COLECAO, { keyPath: 'id' });
        }
      };
      solicitacao.onsuccess = () => {
        const banco = solicitacao.result;
        if (bloqueada) {
          banco.close();
          return;
        }
        banco.onversionchange = () => {
          banco.close();
          bancoAberto = undefined;
        };
        resolve(banco);
      };
      solicitacao.onerror = () => {
        bancoAberto = undefined;
        reject(solicitacao.error);
      };
      solicitacao.onblocked = () => {
        bloqueada = true;
        bancoAberto = undefined;
        reject(new Error('A abertura do armazenamento foi bloqueada por outra conexão.'));
      };
    });
  }
  return bancoAberto;
}

export async function listarPlanejamentos() {
  const banco = await abrirBanco();
  return new Promise((resolve, reject) => {
    const requisicao = banco.transaction(COLECAO).objectStore(COLECAO).getAll();
    requisicao.onsuccess = () => resolve(requisicao.result.sort((a, b) => b.id.localeCompare(a.id)));
    requisicao.onerror = () => reject(requisicao.error);
  });
}

export async function salvarPlanejamento(planejamento) {
  const banco = await abrirBanco();
  return new Promise((resolve, reject) => {
    const transacao = banco.transaction(COLECAO, 'readwrite');
    transacao.objectStore(COLECAO).put(planejamento);
    transacao.oncomplete = () => resolve(planejamento);
    transacao.onerror = () => reject(transacao.error);
  });
}

export async function excluirPlanejamento(id) {
  const banco = await abrirBanco();
  return new Promise((resolve, reject) => {
    const transacao = banco.transaction(COLECAO, 'readwrite');
    transacao.objectStore(COLECAO).delete(id);
    transacao.oncomplete = resolve;
    transacao.onerror = () => reject(transacao.error);
  });
}

export async function apagarDados() {
  const banco = await abrirBanco();
  return new Promise((resolve, reject) => {
    const transacao = banco.transaction(COLECAO, 'readwrite');
    transacao.objectStore(COLECAO).clear();
    transacao.oncomplete = resolve;
    transacao.onerror = () => reject(transacao.error);
  });
}
