import { describe, expect, it } from 'vitest';

import { type Compromisso } from '../tipos';
import { contarSaidas, rotaDoDiaNaImova, trajetoDe } from './rota';

/** Terça, 29/12/2026, 13h40 em Natal. */
const AGORA = Date.parse('2026-12-29T16:40:00.000Z');
const HOJE = '2026-12-29';

const imovel = (endereco: string) => ({
  anuncioId: 'a1',
  codigo: 'TE0004',
  endereco,
  titulo: 'Terreno',
  situacao: null,
  origem: 'crm' as const,
});

function visita(hora: string, parcial: Partial<Compromisso> = {}): Compromisso {
  return {
    taskId: crypto.randomUUID(),
    natureza: 'visita',
    tipo: 'visita',
    titulo: 'Visita',
    quando: new Date(`2026-12-29T${hora}:00-03:00`).toISOString(),
    concluido: false,
    reuniaoId: null,
    fim: null,
    link: null,
    local: null,
    estado: null,
    marcadaPeloRobo: false,
    peloCalendly: false,
    emConflito: false,
    horaCombinada: true,
    respostaDoLembrete: null,
    novo: false,
    avisoEnviadoEm: null,
    reuniaoCriadaEm: null,
    organizationId: 'org-1',
    organizacao: 'Renata Azevedo',
    bairro: 'Lagoa Nova',
    cidade: 'Natal',
    endereco: 'Rua onde a cliente mora, 10',
    categoria: null,
    temperatura: 'quente',
    precisaAtencao: false,
    dealId: 'deal-1',
    pipelineId: 2,
    etapa: 'Visita marcada',
    etapaId: 17,
    diasSemContato: 0,
    naoContatar: false,
    resultado: null,
    reagendada: false,
    responsavelId: 'rafael',
    imovel: imovel('Av. Barra de Tabatinga, 2004, Nísia Floresta'),
    ...parcial,
  };
}

const reuniao = (hora: string, parcial: Partial<Compromisso>) =>
  visita(hora, { tipo: 'reuniao', natureza: 'marcado', imovel: null, ...parcial });

describe('a rota do dia na Imova', () => {
  it('segue o relógio e vai ao imóvel, nunca à casa do cliente', () => {
    const tarde = visita('17:00');
    const cedo = visita('15:00', { imovel: imovel('Rua do Cruzeiro, Pipa') });
    const { paradas } = rotaDoDiaNaImova([tarde, cedo], HOJE, AGORA);
    expect(paradas.map((p) => p.c)).toEqual([cedo, tarde]);
    expect(paradas.map((p) => p.busca)).toEqual([
      'Rua do Cruzeiro, Pipa',
      'Av. Barra de Tabatinga, 2004, Nísia Floresta',
    ]);
  });

  it('sem imóvel fica fora do trajeto, mesmo com o endereço do cliente na ficha', () => {
    const c = visita('16:00', { imovel: null, faltaImovel: true });
    const rota = rotaDoDiaNaImova([c], HOJE, AGORA);
    expect(rota.paradas).toEqual([]);
    expect(rota.semEndereco).toEqual([c]);
    expect(trajetoDe(rota.paradas)).toBeNull();
  });

  it('a que já foi aparece separada e não entra no trajeto', () => {
    const foi = visita('09:00');
    const feita = visita('16:00', { concluido: true });
    const rota = rotaDoDiaNaImova([foi, feita], HOJE, AGORA);
    expect(rota.passadas).toEqual([foi, feita]);
    expect(rota.paradas).toEqual([]);
  });

  it('reunião com lugar é parada; on-line e a combinar não são', () => {
    const presencial = reuniao('15:00', { local: 'Av. Praia de Ponta Negra, 9110' });
    const online = reuniao('16:00', { link: 'https://meet.google.com/abc' });
    const aCombinar = reuniao('17:00', { natureza: 'a_marcar' });
    const rota = rotaDoDiaNaImova([presencial, online, aCombinar], HOJE, AGORA);
    expect(rota.paradas.map((p) => p.busca)).toEqual(['Av. Praia de Ponta Negra, 9110']);
    expect(rota.semEndereco).toEqual([]);
  });

  it('a visita de outra pessoa não entra no meu trajeto', () => {
    const minha = visita('15:00');
    const doJanio = visita('16:00', { responsavelId: 'janio', daAgendaDe: 'Janio Ramalho' });
    const rota = rotaDoDiaNaImova([minha, doJanio], HOJE, AGORA);
    expect(rota.paradas.map((p) => p.c)).toEqual([minha]);
    expect(rota.daEquipe).toEqual([{ id: 'janio', nome: 'Janio Ramalho', quantas: 1 }]);
    expect(contarSaidas([minha, doJanio]).get(HOJE)).toBe(1);
  });

  it('dois clientes seguidos no mesmo imóvel são uma parada, e o link diz o que não coube', () => {
    const em = (hora: string, rua: string) => visita(hora, { imovel: imovel(rua) });
    const { paradas } = rotaDoDiaNaImova(
      [em('14:00', 'A'), em('15:00', 'A'), em('16:00', 'B')],
      HOJE,
      AGORA,
    );
    const link = trajetoDe(paradas);
    expect(link?.foraDoLink).toBe(0);
    expect(link?.url).toContain('destination=B');
    expect(link?.url).toContain('waypoints=A&');
    expect(link?.url).not.toContain('origin=');

    const seis = ['A', 'B', 'C', 'D', 'E', 'F'].map((r, i) => em(`${14 + i}:00`, r));
    expect(trajetoDe(rotaDoDiaNaImova(seis, HOJE, AGORA).paradas)?.foraDoLink).toBe(2);
  });
});
