import { describe, expect, it } from 'vitest';

import type { ConferenciaDaConta } from '@/components/relatorios/dados-vende';

import { textoDaConferencia } from './todos-os-anuncios';

const conta = (parte: Partial<ConferenciaDaConta>) => ({ id: 1, novos: 0, ...parte }) as ConferenciaDaConta;

describe('de onde veio a lista de todos os anúncios', () => {
  it('sem a chave de leitura, não finge que leu a conta da Meta', () => {
    const t = textoDaConferencia(conta({ situacao: 'sem_chave' }), 5, false);
    expect(t).toContain('5 anúncios que o CRM já conhece.');
    expect(t).toContain('falta a chave de leitura');
  });
  it('lida, diz quantos e quantos são novos', () => {
    expect(textoDaConferencia(conta({ situacao: 'feita', novos: 2 }), 7, false)).toBe(
      '7 anúncios, conferidos agora na conta da Meta, 2 novos. Marque os que você quer acompanhar.',
    );
  });
  it('se a Meta não responde, mostra o que já se sabe e avisa', () => {
    expect(textoDaConferencia(conta({ situacao: 'erro' }), 5, false)).toContain('A conta da Meta não respondeu agora.');
    expect(textoDaConferencia(undefined, 5, true)).toContain('A conta da Meta não respondeu agora.');
    expect(textoDaConferencia(undefined, 5, false)).toBe('Conferindo a conta da Meta…');
  });
});
