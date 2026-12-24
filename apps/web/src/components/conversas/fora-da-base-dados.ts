import * as z from 'zod';

import { createClient } from '@/lib/supabase/client';
import { formatarTelefone } from '@/components/parceiros/formatos';

import { ErroDaConversa } from './acoes';
import { COLUNAS_MENSAGEM } from './dados';
import type { FioCru, MensagemCrua } from './mensagens';

/**
 * As conversas de quem escreveu de um número que não é ficha nenhuma
 * (migração 20260915130000).
 *
 * A conversa nasce sem `organization_id` quando o número não bate com ficha nem
 * pessoa da base. A lista da tela Conversas é montada por ficha e não tinha onde
 * mostrá-la; aqui ela vira uma aba própria, com duas saídas: ligar a conversa a
 * uma ficha que já existe, ou criar a ficha a partir dela.
 */

export function conversasForaDaBase(
  fios: readonly FioCru[],
  /** Com as concluídas (Imova, 03/11/2026): é o que a lista de Conversas alcança. */
  comConcluidas = false,
): FioCru[] {
  return (
    fios
      // Arquivada sai da lista (01/10/2026): atendido o cliente, ele some daqui, e
      // volta sozinho se escrever de novo (`messages_desarquiva`).
      .filter((f) => f.organization_id === null && (comConcluidas || f.arquivada_em === null))
      .sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''))
  );
}

/**
 * A ficha da conversa pedida por `?cliente=` (24/12/2026), ou `null` se ela não
 * tem ficha (ou não está na lista).
 *
 * O link leva o id da CONVERSA, e quem escreveu ganha ficha no minuto seguinte
 * (Imova, 03/11/2026). A partir daí a conversa deixava de ser "de cliente sem
 * ficha", o link não achava ninguém e caía na tela de entrada. Com a ficha em
 * mãos, a tela abre a conversa dela, já no número pedido.
 */
export function fichaDaConversa(
  fios: readonly Pick<FioCru, 'id' | 'organization_id'>[],
  conversaId: string | null,
): string | null {
  if (conversaId === null) return null;
  return fios.find((f) => f.id === conversaId)?.organization_id ?? null;
}

/**
 * O nome que a pessoa deixou no perfil do WhatsApp, ou o número inteiro.
 *
 * Até 05/10/2026 a aba mostrava "Número terminado em 4698". Rafael: "quero o
 * nome, e quando n tiver, o numero completo". O fio já chegava com o número
 * cru (o inbox não mascara o fio); só a tela o cortava.
 */
/**
 * Quem escreveu sem ficha mas tem cara de fornecedor (13/11/2026): no robô de
 * entrada escolheu "Quero ser fornecedor ou parceiro" (`parceria`) ou "Já sou
 * parceiro e preciso de ajuda" (`suporte`). É o próprio robô que grava a escolha
 * em `ai_intent` (`app.wa_bot_responder`). Com as caixas de Conversas, esta
 * conversa mora em Clientes, porque o número não está em Prospectados, e a tela
 * avisa que talvez ela devesse virar parceiro.
 */
export const INTENCOES_DE_FORNECEDOR: readonly string[] = ['parceria', 'suporte'];

export function pareceFornecedor(fio: Pick<FioCru, 'organization_id' | 'ai_intent'>): boolean {
  return (
    fio.organization_id === null &&
    fio.ai_intent !== null &&
    INTENCOES_DE_FORNECEDOR.includes(fio.ai_intent)
  );
}

export function nomeDoCliente(fio: Pick<FioCru, 'peer_nome' | 'peer_phone_e164'>): string {
  return fio.peer_nome?.trim() || formatarTelefone(fio.peer_phone_e164) || 'sem número';
}

export const CHAVE_FORA_DA_BASE = ['conversas', 'fora-da-base'] as const;

export function chaveDasMensagensDoFio(fioId: string) {
  return ['conversas', 'fora-da-base', fioId] as const;
}

/**
 * As 200 mensagens MAIS RECENTES, em ordem de conversa (a mais antiga em cima).
 * Pedir as 200 primeiras em ordem crescente cortava justamente as de agora numa
 * conversa longa — e a tela abre no fim, onde elas deveriam estar (20/10/2026).
 */
export async function carregarMensagensDoFio(fioId: string): Promise<MensagemCrua[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('messages')
    .select(COLUNAS_MENSAGEM)
    .eq('conversation_id', fioId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) {
    throw new ErroDaConversa('Não deu para ler as mensagens desta conversa.', true, error);
  }
  return ((data ?? []) as MensagemCrua[]).reverse();
}

const resultadoSchema = z.object({
  ok: z.boolean(),
  motivo: z.string().nullish(),
  organization_id: z.string().nullish(),
  criada: z.boolean().nullish(),
});

export type ResultadoDaFicha = z.infer<typeof resultadoSchema>;

/** Por que não deu, em português. `organization_id` junto = a ficha já existe. */
export const MOTIVOS_DA_FICHA: Record<string, string> = {
  conversa_inexistente: 'Esta conversa não está mais disponível para você. Recarregue a tela.',
  ja_vinculada: 'Esta conversa já foi ligada a uma ficha.',
  ficha_inexistente: 'Essa ficha não existe mais ou não está visível para você.',
  nome_obrigatorio: 'Dê um nome à ficha.',
  telefone_invalido: 'O número desta conversa não é um telefone válido.',
  telefone_suprimido: 'Este número pediu para não ser contatado. A ficha não é criada.',
  telefone_ja_cadastrado: 'Este número já é de uma ficha.',
  telefone_de_contato_existente: 'Este número já é de uma pessoa de outra ficha.',
  categoria_invalida: 'Escolha a categoria.',
  origem_invalida: 'A origem "Chegou pelo WhatsApp" não está cadastrada. Avise o time.',
  origem_desabilitada: 'A origem "Chegou pelo WhatsApp" está desligada no Admin.',
};

export function fraseDoResultado(r: ResultadoDaFicha): string {
  return (r.motivo && MOTIVOS_DA_FICHA[r.motivo]) || 'Não deu para concluir. Tente de novo.';
}

export async function vincularConversa(
  fioId: string,
  organizacaoId: string,
): Promise<ResultadoDaFicha> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('vincular_conversa', {
    p_conversation_id: fioId,
    p_organization_id: organizacaoId,
  });
  return ler(data, error);
}

export async function criarFichaDaConversa(entrada: {
  fioId: string;
  nome: string;
  categoriaId: number;
  tipo: 'fornecedor' | 'produtor' | 'cerimonialista';
}): Promise<ResultadoDaFicha> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('criar_ficha_da_conversa', {
    p_conversation_id: entrada.fioId,
    p_nome: entrada.nome.trim(),
    p_category_id: entrada.categoriaId,
    p_kind: entrada.tipo,
  });
  return ler(data, error);
}

function ler(data: unknown, error: { code?: string; message: string } | null): ResultadoDaFicha {
  if (error) {
    if (error.code === '42501') {
      throw new ErroDaConversa('Seu perfil não pode criar nem ligar fichas.', false, error);
    }
    throw new ErroDaConversa('Não deu para falar com o servidor. Tente de novo.', true, error);
  }
  const lido = resultadoSchema.safeParse(data);
  if (!lido.success) {
    throw new ErroDaConversa('A resposta do servidor veio incompleta. Recarregue a tela.', false);
  }
  return lido.data;
}
