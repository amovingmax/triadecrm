import { createClient } from '@/lib/supabase/client';

import type { ClienteDoLote, Criterio, Lote } from './regras';

/** Lotes de clientes (Imova, 03/12/2026): leituras e escritas da tela. */

export const CHAVE_DOS_CLIENTES = ['lotes-de-clientes', 'clientes'] as const;
export const CHAVE_DOS_LOTES = ['lotes-de-clientes', 'lotes'] as const;

export type Resultado<T = Record<string, never>> =
  ({ ok: true } & T) | { ok: false; motivo: string };

const MOTIVOS: Record<string, string> = {
  sem_permissao: 'Você não tem permissão para mexer em lotes.',
  nome_invalido: 'Dê um nome ao lote (até 80 letras).',
  criterios_invalidos: 'Alguma característica ficou pela metade. Confira e tente de novo.',
  lote_inexistente: 'Este lote não existe mais. Recarregue a página.',
  tirados_demais: 'Gente demais tirada à mão neste lote.',
  texto_invalido: 'Escreva a mensagem (até 1.000 letras).',
  depois_invalido: 'Escolha quem continua a conversa quando responderem.',
  ninguem_recebe: 'Ninguém deste lote pode receber a mensagem agora.',
  lote_grande_demais: 'Lote grande demais para uma mensagem só (até 2.000 clientes).',
  envio_em_andamento: 'Este lote já tem uma mensagem saindo. Espere terminar ou cancele.',
  modelo_inexistente: 'Este modelo não existe mais. Escolha outro.',
  modelo_nao_aprovado_na_meta: 'A Meta não aprovou este modelo. Escolha outro.',
  modelo_com_variavel: 'Este modelo precisa de campos de cada pessoa. Escolha o cumprimento.',
  envio_inexistente: 'Esta mensagem não existe mais. Recarregue a página.',
  acao_invalida: 'Não dá para fazer isso com esta mensagem agora.',
};

export function fraseDoMotivo(motivo: string): string {
  return MOTIVOS[motivo] ?? `Não deu certo (${motivo}).`;
}

export async function carregarClientes(): Promise<ClienteDoLote[]> {
  const { data, error } = await createClient().rpc('clientes_para_lotes');
  if (error) throw new Error(error.message);
  const r = data as { ok: boolean; motivo?: string; clientes?: ClienteDoLote[] };
  if (!r?.ok) throw new Error(fraseDoMotivo(r?.motivo ?? 'falhou'));
  return r.clientes ?? [];
}

type LinhaDoLote = Omit<Lote, 'anuncio'> & {
  anuncio: {
    codigo: string;
    titulo: string | null;
    situacao: string;
    excluido_em: string | null;
    anuncio_fotos: { caminho: string; posicao: number; criada_em: string }[] | null;
  } | null;
};

export async function carregarLotes(): Promise<Lote[]> {
  const { data, error } = await createClient()
    .from('lotes_de_clientes')
    .select(
      'id, nome, criterios, tirados, criado_em, criado_por, feito_por, anuncio_id, ' +
        'anuncio:anuncios(codigo, titulo, situacao, excluido_em, anuncio_fotos(caminho, posicao, criada_em))',
    )
    .order('criado_em', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as LinhaDoLote[]).map(({ anuncio, ...l }) => ({
    ...l,
    anuncio: anuncio
      ? {
          codigo: anuncio.codigo,
          titulo: anuncio.titulo,
          situacao: anuncio.situacao,
          excluido: anuncio.excluido_em !== null,
          // A mesma ordem do banco: posição, depois a mais antiga.
          capa:
            [...(anuncio.anuncio_fotos ?? [])].sort(
              (a, b) => a.posicao - b.posicao || a.criada_em.localeCompare(b.criada_em),
            )[0]?.caminho ?? null,
        }
      : null,
  }));
}

export async function salvarLote(p: {
  id: string | null;
  nome: string;
  criterios: Criterio[];
  tirados: string[];
}): Promise<Resultado<{ id: string }>> {
  const { data, error } = await createClient().rpc('lote_de_clientes_salvar', {
    p_id: p.id,
    p_nome: p.nome,
    p_criterios: p.criterios,
    p_tirados: p.tirados,
  });
  if (error) return { ok: false, motivo: error.message };
  return data as Resultado<{ id: string }>;
}

export async function excluirLote(id: string): Promise<Resultado> {
  const { data, error } = await createClient().rpc('lote_de_clientes_excluir', { p_id: id });
  if (error) return { ok: false, motivo: error.message };
  return data as Resultado;
}

// ---------------------------------------------------------------------------
// Mensagem ao lote (parte 2, 03/12/2026)
// ---------------------------------------------------------------------------

export const chaveDosEnvios = (lote: string) => ['lotes-de-clientes', 'envios', lote] as const;

export type ItemDoEnvio = {
  conversa: string;
  jeito: 'texto' | 'modelo';
  status: 'pendente' | 'esperando' | 'respondeu' | 'enviada' | 'pulada' | 'cancelada';
  motivo: string | null;
  enviada_em: string | null;
  modelo_em: string | null;
  respondeu_em: string | null;
  leu: boolean;
  respondeu_ao_texto: boolean;
};

export type EnvioDoLote = {
  id: string;
  texto: string;
  modelo: string | null;
  depois: 'ia' | 'equipe';
  status: 'enviando' | 'pausado' | 'parado' | 'concluido' | 'cancelado';
  motivo_parada: string | null;
  proximo_em: string;
  criado_em: string;
  criado_por: string | null;
  itens: ItemDoEnvio[];
};

export async function carregarEnvios(lote: string): Promise<EnvioDoLote[]> {
  const { data, error } = await createClient().rpc('lote_de_clientes_envios', { p_lote: lote });
  if (error) throw new Error(error.message);
  const r = data as { ok: boolean; motivo?: string; envios?: EnvioDoLote[] };
  if (!r?.ok) throw new Error(fraseDoMotivo(r?.motivo ?? 'falhou'));
  return r.envios ?? [];
}

export async function mandarAoLote(p: {
  lote: string;
  conversas: string[];
  texto: string;
  modeloId: number | null;
  depois: 'ia' | 'equipe';
}): Promise<Resultado<{ id: string; texto: number; modelo: number; fora: number }>> {
  const { data, error } = await createClient().rpc('lote_de_clientes_mandar', {
    p_lote: p.lote,
    p_conversas: p.conversas,
    p_texto: p.texto,
    p_modelo_id: p.modeloId,
    p_depois: p.depois,
  });
  if (error) return { ok: false, motivo: error.message };
  return data as Resultado<{ id: string; texto: number; modelo: number; fora: number }>;
}

export async function mudarEnvio(
  id: string,
  acao: 'pausar' | 'retomar' | 'cancelar',
): Promise<Resultado> {
  const { data, error } = await createClient().rpc('lote_de_clientes_envio_mudar', {
    p_id: id,
    p_acao: acao,
  });
  if (error) return { ok: false, motivo: error.message };
  return data as Resultado;
}
