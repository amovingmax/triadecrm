/**
 * Que campos do anúncio fazem sentido em cada tipo de imóvel (17/12/2026, pedido
 * do usuário: "se for um terreno, não faz sentido declarar a quantidade de
 * quartos, garagem etc."). A tela mostra só estes; ao salvar, o que o tipo não
 * mostra vai vazio, para não chegar ao portal um terreno com 3 quartos que
 * sobrou de quando o anúncio era casa.
 *
 * O banco não muda: `app.anuncio_pendencias` já cobra quartos e banheiros só dos
 * tipos em que o portal pede (`pedeQuartos`, `pedeBanheiros`).
 */
import { familiaDoTipo } from './perguntas-do-cliente';
import { CARACTERISTICAS, tipoDeImovel } from './tipos';

export type CamposDoTipo = {
  areaUtil: boolean;
  quartos: boolean;
  suites: boolean;
  banheiros: boolean;
  vagas: boolean;
  /** Largura e comprimento do terreno (ficam no CRM). */
  medidas: boolean;
};

/** Comerciais que ficam sobre um terreno próprio: as medidas do lote importam. */
const COMERCIAIS_COM_TERRENO: ReadonlySet<string> = new Set([
  'galpao',
  'imovel_comercial',
  'predio_comercial',
  'predio_residencial',
  'hotel',
]);

export function camposDoTipo(tipo: string): CamposDoTipo {
  const familia = familiaDoTipo(tipo);
  if (familia === 'terreno') {
    return {
      areaUtil: false,
      quartos: false,
      suites: false,
      banheiros: false,
      vagas: false,
      medidas: true,
    };
  }
  // Kitnet e studio são um ambiente só; sala, loja e galpão não têm quarto. Hotel e
  // pousada contam quartos, mas o portal não pede.
  const comQuartos = tipoDeImovel(tipo).pedeQuartos || tipo === 'hotel';
  return {
    areaUtil: true,
    quartos: comQuartos,
    suites: comQuartos,
    banheiros: tipo !== 'garagem',
    vagas: true,
    medidas: familia === 'casa' || COMERCIAIS_COM_TERRENO.has(tipo),
  };
}

/** No terreno, "No imóvel" vira só o que se vê do lote. */
const NO_TERRENO: ReadonlySet<string> = new Set([
  'Corner Property',
  'Ocean View',
  'Panoramic View',
]);

/** No comercial, o que uma sala, loja ou galpão tem por dentro. */
const NO_COMERCIAL: ReadonlySet<string> = new Set([
  'Balcony',
  'Kitchen Cabinets',
  'Furnished',
  'Planned Furniture',
  'Cooling',
  'Lavabo',
  'Solar Energy',
  'Corner Property',
  'Ocean View',
  'Panoramic View',
]);

/** Lazer de condomínio residencial: não aparece em comercial. */
const LAZER: ReadonlySet<string> = new Set([
  'Pool',
  'Childrens Pool',
  'Gym',
  'Party Room',
  'Gourmet Area',
  'BBQ',
  'Playground',
  'Sports Court',
  'Game room',
  'Pet Space',
  'Sauna',
]);

export type GrupoDeCaracteristicas = {
  grupo: string;
  itens: readonly { valor: string; rotulo: string }[];
};

/** As características que o tipo mostra, com o nome do grupo que ele lê. */
export function caracteristicasDoTipo(tipo: string): GrupoDeCaracteristicas[] {
  const familia = familiaDoTipo(tipo);
  const cabe = (grupo: string, valor: string): boolean => {
    if (grupo === 'No imóvel') {
      if (familia === 'terreno') return NO_TERRENO.has(valor);
      if (familia === 'comercial') return NO_COMERCIAL.has(valor);
      return true;
    }
    if (familia === 'comercial') return !LAZER.has(valor);
    // Terreno, casa e sobrado não têm elevador.
    if (familia === 'terreno' || familia === 'casa') return valor !== 'Elevator';
    return true;
  };
  return CARACTERISTICAS.map((g) => ({
    grupo:
      familia === 'terreno' && g.grupo === 'No imóvel'
        ? 'No terreno'
        : familia === 'terreno' && g.grupo === 'No condomínio'
          ? 'No loteamento ou condomínio'
          : familia === 'comercial' && g.grupo === 'No condomínio'
            ? 'No prédio ou condomínio'
            : g.grupo,
    itens: g.itens.filter((i) => cabe(g.grupo, i.valor)),
  })).filter((g) => g.itens.length > 0);
}

/** As características marcadas que o tipo mostra, na ordem em que foram marcadas. */
export function caracteristicasParaSalvar(marcadas: readonly string[], tipo: string): string[] {
  const visiveis = new Set(caracteristicasDoTipo(tipo).flatMap((g) => g.itens.map((i) => i.valor)));
  return marcadas.filter((v) => visiveis.has(v));
}
