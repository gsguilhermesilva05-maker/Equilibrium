export const CHAVE_PREFERENCIA_SONS = 'equilibrium-efeitos-sonoros';

const frequencias = {
  clique: 660,
  modal: 540,
  sucesso: 790,
  exclusao: 410,
  erro: 290,
  alternar: 720,
};

let contextoAudio = null;
let somEmCurso = false;
let somNaFila = null;
let sonsPermitidos = true;

export function lerPreferenciaSons(storage) {
  try {
    const valor = (storage ?? globalThis.localStorage).getItem(CHAVE_PREFERENCIA_SONS);
    return valor === null ? true : valor === 'ativado';
  } catch {
    return true;
  }
}

export function salvarPreferenciaSons(ativados, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(CHAVE_PREFERENCIA_SONS, ativados ? 'ativado' : 'desativado');
    return true;
  } catch {
    return false;
  }
}

export function cancelarSonsNaFila() {
  somNaFila = null;
}

export function definirSonsPermitidos(permitidos) {
  sonsPermitidos = Boolean(permitidos);
  if (!sonsPermitidos) cancelarSonsNaFila();
}

export function tocarSom(tipo, ativado = true) {
  if (!ativado || !sonsPermitidos) return false;
  if (somEmCurso) {
    somNaFila = { tipo, ativado };
    return true;
  }

  const AudioContextLocal = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContextLocal) return false;

  try {
    contextoAudio ??= new AudioContextLocal();
    somEmCurso = true;
    const iniciar = () => {
      if (!ativado || !sonsPermitidos) {
        somEmCurso = false;
        return;
      }
      const instante = contextoAudio.currentTime;
      const oscilador = contextoAudio.createOscillator();
      const ganho = contextoAudio.createGain();
      oscilador.type = 'sine';
      oscilador.frequency.setValueAtTime(frequencias[tipo] || frequencias.clique, instante);
      ganho.gain.setValueAtTime(0.0001, instante);
      ganho.gain.exponentialRampToValueAtTime(0.028, instante + 0.008);
      ganho.gain.exponentialRampToValueAtTime(0.0001, instante + 0.075);
      oscilador.connect(ganho);
      ganho.connect(contextoAudio.destination);
      oscilador.onended = () => {
        somEmCurso = false;
        const seguinte = somNaFila;
        somNaFila = null;
        if (seguinte) tocarSom(seguinte.tipo, seguinte.ativado);
      };
      oscilador.start(instante);
      oscilador.stop(instante + 0.08);
    };

    if (contextoAudio.state === 'suspended') contextoAudio.resume().then(iniciar).catch(() => { somEmCurso = false; somNaFila = null; });
    else iniciar();
    return true;
  } catch {
    somEmCurso = false;
    return false;
  }
}
