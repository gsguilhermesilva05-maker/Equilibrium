import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAVE_PREFERENCIA_SONS, definirSonsPermitidos, lerPreferenciaSons, salvarPreferenciaSons, tocarSom } from '../src/servicos/sons.js';

function criarArmazenamento() {
  const itens = new Map();
  return {
    getItem: (chave) => itens.get(chave) ?? null,
    setItem: (chave, valor) => itens.set(chave, valor),
  };
}

test('sons vêm ativados inicialmente e a escolha fica persistida localmente', () => {
  const storage = criarArmazenamento();
  assert.equal(lerPreferenciaSons(storage), true);
  assert.equal(salvarPreferenciaSons(false, storage), true);
  assert.equal(storage.getItem(CHAVE_PREFERENCIA_SONS), 'desativado');
  assert.equal(lerPreferenciaSons(storage), false);
  assert.equal(salvarPreferenciaSons(true, storage), true);
  assert.equal(lerPreferenciaSons(storage), true);
});

test('não tenta reproduzir sons quando a preferência está desativada', () => {
  assert.equal(tocarSom('clique', false), false);
  definirSonsPermitidos(false);
  assert.equal(tocarSom('clique', true), false);
  definirSonsPermitidos(true);
});

test('sintetiza sons curtos localmente e reproduz no máximo um efeito por vez', async () => {
  const originalAudioContext = globalThis.AudioContext;
  let iniciados = 0;
  globalThis.AudioContext = class AudioContextFalso {
    state = 'running';
    currentTime = 0;
    destination = {};
    createOscillator() {
      const oscillator = {
        type: '',
        frequency: { setValueAtTime: () => {} },
        connect: () => {},
        start: () => { iniciados += 1; },
        stop: () => setTimeout(() => oscillator.onended?.(), 0),
        onended: null,
      };
      return oscillator;
    }
    createGain() {
      return { gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: () => {} };
    }
  };

  try {
    definirSonsPermitidos(true);
    assert.equal(tocarSom('clique'), true);
    assert.equal(tocarSom('sucesso'), true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(iniciados, 2);
  } finally {
    definirSonsPermitidos(true);
    if (originalAudioContext === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = originalAudioContext;
  }
});
