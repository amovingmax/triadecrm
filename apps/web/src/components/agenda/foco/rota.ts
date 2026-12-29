import { linkDoTrajetoPorBusca } from '../rota-tipos';
import {
  consultaDoMapa,
  diaDoInstante,
  lugarDeVerdade,
  ondeDoCompromisso,
  type Compromisso,
  type Dia,
} from '../tipos';
import { jaPassou, ordenarODia } from './regra';

/**
 * A ROTA DO DIA NA IMOVA (29/12/2026), a parte pura.
 *
 * A rota da KOMUNE pede a ordem a um programa que calcula o tempo de carro (o OSRM), a partir
 * do bairro da ficha. Na Imova esse programa não existe, a ficha é do cliente e não do imóvel,
 * e as visitas têm hora marcada: nenhuma rota chegou a ser calculada. Aqui a ordem é a do
 * relógio, o endereço é o do imóvel, e quem calcula o caminho é o Google Maps.
 */
export interface Parada {
  c: Compromisso;
  endereco: string;
  /** O que vai na busca do mapa. */
  busca: string;
}

/** Onde é o compromisso; nulo quando ninguém disse. O endereço do cliente não serve. */
function lugarDe(c: Compromisso): { endereco: string; busca: string } | null {
  if (c.tipo !== 'visita') {
    const onde = ondeDoCompromisso(c);
    return onde?.formato === 'presencial' ? { endereco: onde.texto, busca: onde.texto } : null;
  }
  const endereco = lugarDeVerdade(c.imovel?.endereco) ?? lugarDeVerdade(c.local);
  return endereco ? { endereco, busca: consultaDoMapa(c) } : null;
}

/** Visita, ou reunião com lugar: o que tira a pessoa da mesa. */
function ehNaRua(c: Compromisso): boolean {
  return c.natureza !== 'a_marcar' && (c.tipo === 'visita' || lugarDe(c) !== null);
}

export interface RotaNaImova {
  /** As que ainda vão acontecer, na ordem do relógio. */
  paradas: Parada[];
  semEndereco: Compromisso[];
  /** As que já foram: aparecem, mas não entram no trajeto. */
  passadas: Compromisso[];
  /** Quem mais tem visita no dia, na agenda do admin: cada um dirige o próprio carro. */
  daEquipe: { id: string; nome: string; quantas: number }[];
}

export function rotaDoDiaNaImova(
  itens: readonly Compromisso[],
  dia: Dia,
  agora: number,
): RotaNaImova {
  const rota: RotaNaImova = { paradas: [], semEndereco: [], passadas: [], daEquipe: [] };
  for (const c of ordenarODia(itens)) {
    if (diaDoInstante(c.quando) !== dia || !ehNaRua(c)) continue;
    if (c.daAgendaDe) {
      const dela = rota.daEquipe.find((p) => p.id === c.responsavelId);
      if (dela) dela.quantas += 1;
      else rota.daEquipe.push({ id: c.responsavelId, nome: c.daAgendaDe, quantas: 1 });
      continue;
    }
    const lugar = lugarDe(c);
    if (c.concluido || jaPassou(c, agora)) rota.passadas.push(c);
    else if (lugar) rota.paradas.push({ c, ...lugar });
    else rota.semEndereco.push(c);
  }
  return rota;
}

/** Quantas saídas cada dia tem, para os pontos da semana: só as da própria pessoa. */
export function contarSaidas(itens: readonly Compromisso[]): Map<Dia, number> {
  const contagem = new Map<Dia, number>();
  for (const c of itens) {
    if (c.concluido || c.daAgendaDe || !ehNaRua(c)) continue;
    const dia = diaDoInstante(c.quando);
    contagem.set(dia, (contagem.get(dia) ?? 0) + 1);
  }
  return contagem;
}

/**
 * O trajeto do que falta visitar, num link só. Duas visitas seguidas ao mesmo imóvel são uma
 * parada. `foraDoLink` é quantas não couberam (o link aceita quatro).
 */
export function trajetoDe(paradas: readonly Parada[]): { url: string; foraDoLink: number } | null {
  const buscas = paradas.map((p) => p.busca).filter((b, i, todas) => b !== todas[i - 1]);
  const link = linkDoTrajetoPorBusca(buscas);
  return link ? { url: link.url, foraDoLink: buscas.length - link.incluidas } : null;
}
