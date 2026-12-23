/**
 * Quem PARECE ser o dono (23/12/2026, pedido do dono da Imova: "quero que o agente
 * identifique e prospecte esses terrenos e liste para a gente").
 *
 * Quase ninguém marca a opção "direto com proprietário" no portal. O outro sinal é a
 * conta: imobiliária tem dezenas de anúncios, e o dono costuma ter um só. A conta vem no
 * caminho da foto ("conta/anúncio/arquivo.jpg"): é um número, não é nome nem telefone.
 *
 * Entra o terreno à venda que:
 *   1. é o ÚNICO anúncio da conta em tudo o que a rodada leu (inclusive casa, loja e aluguel);
 *   2. não tem um igual em outra conta (mesma cidade, área até 2% e preço até 3%, a régua dos
 *      repetidos do Cientista): se tem, alguém mais está vendendo;
 *   3. não tem título de loteadora ou imobiliária ("lotes", "a partir de", "lançamento",
 *      "etapa", código de referência, CRECI).
 *
 * É suspeita, não prova: a marca é `anunciante_unico`, a tela diz "Parece ser do dono" e
 * pede para conferir no anúncio. Só vale se o estado inteiro foi lido na rodada: com a
 * leitura pela metade, toda conta pareceria ter um anúncio só.
 */
import { semAcento } from './texto';

/** A marca do terreno de anunciante único (`mercado_anuncios.marcas_do_coletor`). */
export const MARCA_DO_UNICO = 'anunciante_unico';
/** O preço anunciado é só a entrada: há parcelas a assumir. */
export const MARCA_DE_REPASSE = 'repasse';

const AREA_IGUAL = 0.02;
const PRECO_IGUAL = 0.03;
const TITULO_DE_IMOBILIARIA =
  /\blotes\b|\ba partir\b|\blancamentos?\b|\betapa\b|\bcod(igo)?\b|\bref(erencia)?\b|\bcreci\b/;

/** O que esta regra lê de um resultado do portal. */
export interface AnuncioDaConta {
  id?: string | number;
  title?: string;
  propertyType?: string;
  transaction?: string;
  priceBRL?: number;
  areaM2?: number;
  imageUrl?: string;
  location?: { city?: string };
}

/** O número da conta, igual a `app.mercado_conta_do_anunciante` no banco. */
export function contaDoAnunciante(imagem: string | null | undefined): string | null {
  return /(?:^|\/)(\d+)\/\d+\//.exec(imagem ?? '')?.[1] ?? null;
}

const ehTerrenoAVenda = (r: AnuncioDaConta): boolean =>
  semAcento(r.propertyType).startsWith('terreno') && !semAcento(r.transaction).startsWith('alug');

interface Lido<T> {
  anuncio: T;
  conta: string | null;
  consultaId: string;
  hash: string | null;
}

/** Junta tudo o que a rodada leu e, no fim, diz quais terrenos são de anunciante único. */
export class Anunciantes<T extends AnuncioDaConta> {
  private readonly porConta = new Map<string, Set<string>>();
  private readonly terrenos = new Map<string, Lido<T>>();

  /** Guarda a PRIMEIRA vez que vê cada terreno: é a mesma consulta com que ele foi ao banco. */
  somar(anuncio: T, consultaId: string, hash: string | null): void {
    const id = String(anuncio.id ?? '').trim();
    if (!id) return;
    const conta = contaDoAnunciante(anuncio.imageUrl);
    if (conta) {
      const ids = this.porConta.get(conta) ?? new Set<string>();
      ids.add(id);
      this.porConta.set(conta, ids);
    }
    if (ehTerrenoAVenda(anuncio) && !this.terrenos.has(id))
      this.terrenos.set(id, { anuncio, conta, consultaId, hash });
  }

  get contas(): number {
    return this.porConta.size;
  }

  unicos(): Array<{ anuncio: T; consultaId: string; hash: string | null }> {
    const todos = [...this.terrenos.values()];
    return todos.filter(
      (t) =>
        t.conta !== null &&
        this.porConta.get(t.conta)?.size === 1 &&
        !TITULO_DE_IMOBILIARIA.test(semAcento(t.anuncio.title)) &&
        !todos.some((o) => o.conta !== t.conta && ehOMesmoTerreno(t.anuncio, o.anuncio)),
    );
  }
}

function ehOMesmoTerreno(a: AnuncioDaConta, b: AnuncioDaConta): boolean {
  if (!a.areaM2 || !b.areaM2 || !a.priceBRL || !b.priceBRL) return false;
  return (
    semAcento(a.location?.city) === semAcento(b.location?.city) &&
    Math.abs(b.areaM2 / a.areaM2 - 1) <= AREA_IGUAL &&
    Math.abs(b.priceBRL / a.priceBRL - 1) <= PRECO_IGUAL
  );
}
