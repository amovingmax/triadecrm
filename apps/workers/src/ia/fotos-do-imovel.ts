/**
 * As fotos do imóvel que a IA manda quando o cliente pede (só Imova, 08/12/2026).
 *
 * Pedido do dono: "Quando algum cliente pedir as fotos do terreno da pipa a IA deve mandar
 * as fotos que estão cadastradas no CRM." O TE0007 e o TE0008 são o mesmo terreno: vão as
 * fotos de um só (`app_settings` 'ia.fotos_do_imovel').
 *
 * A `atendente-imova@v13` devolve `fotosDoImovel` (o código). Antes de o texto sair,
 * `prepararFotosDoImovel` pergunta ao banco quais fotos vão
 * (`ia_atendente_fotos_do_imovel`) e as copia, na ordem do anúncio, do balde `anuncios`
 * para o balde `mensagens`, sob `ia/<conversa>/`, que é de onde o worker-wa manda mídia.
 * Depois que o texto sai, o atendente chama `ia_atendente_mandar_fotos` com os caminhos.
 *
 * Desde a v19 (21/12/2026) não vão todas de uma vez: a IA diz quais (`fotosQuais`), e só as
 * da vez são copiadas (`fotosQueVao`): as 3 principais, as primeiras do anúncio, ou as outras.
 * O anúncio com até 4 fotos vai inteiro. Sem a escolha (a v18), as principais. Desde a v20
 * (22/12/2026), o de Pipa (`ANUNCIOS_COM_O_ALBUM_INTEIRO`) também vai inteiro.
 *
 * Quando não dá (imóvel fora da lista, as fotos já foram nesta conversa, o Storage falhou),
 * nada fica copiado pela metade: o que subiu é apagado, e o motivo volta para o atendente
 * decidir o que fazer com o texto.
 *
 * ## O que este arquivo NUNCA faz
 *
 * Não põe nada na fila do WhatsApp: só copia os arquivos. Quem decide se as fotos saem é o
 * banco, pela porta das fotos.
 */
import { randomUUID } from 'node:crypto';

import { type QuaisFotos, fotosQueVao } from '@komune/prompts';

import type { ContextoDaIa } from './execucao';

const BALDE_DOS_ANUNCIOS = 'anuncios';
const BALDE_DE_MIDIAS = 'mensagens';

/** As fotos prontas para sair, ou o motivo de elas não saírem. */
export type FotosPreparadas =
  | {
      readonly pronta: true;
      /** O código que o cliente pediu, como o banco escreve. */
      readonly codigo: string;
      /** O anúncio cujas fotos vão. */
      readonly fotosDe: string;
      /** As cópias no balde das mensagens, na ordem do anúncio: só as desta vez. */
      readonly caminhos: readonly string[];
      /** Quais foram desta vez: as principais, as outras ou todas (até 4 no anúncio, ou Pipa). */
      readonly quais: QuaisFotos | 'todas';
      /** Quantas fotos o anúncio tem. */
      readonly doAnuncio: number;
    }
  | {
      readonly pronta: false;
      readonly codigo: string;
      readonly fotosDe: string | null;
      /**
       * `nao_liberadas` (fora da lista, desconhecido ou sem foto), `ja_mandadas` (as fotos
       * deste anúncio já foram nesta conversa) ou o erro do banco ou do Storage.
       */
      readonly motivo: string;
    };

/** O que o banco devolve, só com o que importa aqui. */
interface FotosDoBanco {
  readonly codigo: string;
  readonly fotosDe: string;
  readonly caminhos: readonly string[];
  readonly jaMandadas: boolean;
}

export function fotosDoBanco(valor: unknown): FotosDoBanco | null {
  if (valor === null || typeof valor !== 'object') return null;
  const { codigo, fotos_de, caminhos, ja_mandadas } = valor as Record<string, unknown>;
  if (typeof codigo !== 'string' || typeof fotos_de !== 'string' || !Array.isArray(caminhos)) return null;
  const lidos = caminhos.filter((c): c is string => typeof c === 'string' && c !== '');
  if (lidos.length === 0) return null;
  return { codigo, fotosDe: fotos_de, caminhos: lidos, jaMandadas: ja_mandadas === true };
}

/**
 * Acha as fotos e copia para o balde das mensagens. Nunca lança: qualquer falha vira
 * `pronta: false` com o motivo, sem deixar cópia pela metade.
 */
export async function prepararFotosDoImovel(
  contexto: ContextoDaIa,
  conversationId: string,
  pedido: string,
  quais: QuaisFotos | null = null,
): Promise<FotosPreparadas> {
  const codigo = pedido.trim();
  const semFotos = (motivo: string, fotosDe: string | null = null): FotosPreparadas => ({
    pronta: false,
    codigo,
    fotosDe,
    motivo,
  });
  if (codigo === '') return semFotos('nao_liberadas');

  const subidas: string[] = [];
  const desfazer = () => apagarCopias(contexto, subidas);
  try {
    const { data, error } = await contexto.cliente.rpc('ia_atendente_fotos_do_imovel', {
      p_codigo: codigo,
      p_conversation_id: conversationId,
    });
    if (error) return semFotos(`fotos: ${error.message}`);
    const fotos = fotosDoBanco(data);
    if (fotos === null) return semFotos('nao_liberadas');
    if (fotos.jaMandadas) return semFotos('ja_mandadas', fotos.fotosDe);

    // Só as da vez (v19): as principais ou as outras, na ordem do anúncio. O álbum de Pipa
    // vai inteiro (v20), diga a IA o que disser.
    const daVez = fotosQueVao(fotos.caminhos, quais, fotos.fotosDe);
    const foram: QuaisFotos | 'todas' =
      daVez.length === fotos.caminhos.length ? 'todas' : quais === 'outras' ? 'outras' : 'principais';

    // Uma por vez, na ordem do anúncio: é a ordem em que entram na fila.
    for (const origem of daVez) {
      const baixada = await contexto.cliente.storage.from(BALDE_DOS_ANUNCIOS).download(origem);
      if (baixada.error || !baixada.data) {
        await desfazer();
        return semFotos(`download: ${baixada.error?.message ?? 'vazio'}`, fotos.fotosDe);
      }
      const caminho = `ia/${conversationId}/${randomUUID()}.jpg`;
      const subida = await contexto.cliente.storage
        .from(BALDE_DE_MIDIAS)
        .upload(caminho, baixada.data, { contentType: 'image/jpeg', upsert: false });
      if (subida.error) {
        await desfazer();
        return semFotos(`upload: ${subida.error.message}`, fotos.fotosDe);
      }
      subidas.push(caminho);
    }
    return {
      pronta: true,
      codigo: fotos.codigo,
      fotosDe: fotos.fotosDe,
      caminhos: subidas,
      quais: foram,
      doAnuncio: fotos.caminhos.length,
    };
  } catch (erro) {
    await desfazer();
    return semFotos(erro instanceof Error ? erro.message : String(erro));
  }
}

/**
 * Apaga as cópias que não saíram (o Storage falhou no meio, ou a porta recusou depois de o
 * texto sair). Nunca lança: cópia que sobrar é só um arquivo a mais no balde.
 */
export async function apagarCopias(contexto: ContextoDaIa, caminhos: readonly string[]): Promise<void> {
  if (caminhos.length === 0) return;
  try {
    await contexto.cliente.storage.from(BALDE_DE_MIDIAS).remove([...caminhos]);
  } catch {
    // Sem cópia apagada não há mensagem errada: a fila nunca recebeu estes caminhos.
  }
}
