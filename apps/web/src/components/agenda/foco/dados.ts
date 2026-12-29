'use client';

import { useQuery } from '@tanstack/react-query';

import { createClient } from '@/lib/supabase/client';
import { EMPRESA } from '@/lib/empresa';
import { urlDaFoto } from '@/components/anuncios/dados';
import { precoDoAnuncio, type AnuncioNaLista } from '@/components/anuncios/tipos';
import { CANAL_NA_EMPRESA } from '@/components/conversas/canal-de-chegada-dados';
import { ehCanalDeChegada } from '@/components/conversas/canal-de-chegada-regra';
import { textoSemMarcas } from '@/components/conversas/conteudo';
import { usePassagens } from '@/components/ia-que-atende/resumo-da-passagem';
import {
  CHAVE_DOS_AGUARDANDO,
  CHAVE_DOS_PEDIDOS_DE_VISITA,
  lerPedidosAguardando,
  lerPedidosDeVisita,
} from '@/components/visitas/pedidos-de-visita';
import { ROTULO_DO_CANAL } from '@komune/schema';

import { buscarCompromissos } from '../consultas';
import type { ContextoDaAgenda } from '../dados';
import { somarDias, type Compromisso, type Dia } from '../tipos';

/**
 * O que o "Dia em foco" lê além da semana (29/12/2026, só na Imova). Só leitura, sob a RLS
 * de quem entrou; toda escrita continua nas mesmas funções do cartão antigo.
 */

/** Quanto para trás e para a frente "Precisam de você" procura. */
const DIAS_PARA_TRAS = 45;
const DIAS_PARA_FRENTE = 21;

/**
 * Os compromissos em volta de hoje, para achar o que ficou sem resposta. A semana aberta não
 * basta: a visita de três semanas atrás sem resultado não aparecia em lugar nenhum.
 */
export function useEmVoltaDeHoje(p: {
  pessoaId: string;
  comAEquipe: boolean;
  hoje: Dia;
  contexto: ContextoDaAgenda;
  ligado: boolean;
}) {
  return useQuery({
    queryKey: ['agenda', 'em-volta', p.pessoaId, p.comAEquipe, p.hoje],
    queryFn: () =>
      buscarCompromissos({
        usuarioId: p.pessoaId,
        comAEquipe: p.comAEquipe,
        primeiroDia: somarDias(p.hoje, -DIAS_PARA_TRAS),
        ultimoDia: somarDias(p.hoje, DIAS_PARA_FRENTE),
        etapasComHoraMarcada: p.contexto.etapasComHoraMarcada,
        catalogo: p.contexto.catalogo,
      }),
    enabled: p.ligado,
    staleTime: 30_000,
  });
}

/** Os pedidos de visita sem data. A mesma leitura do aviso do canto (só admin recebe). */
export function usePedidosDeVisita(ligado: boolean) {
  return useQuery({
    queryKey: CHAVE_DOS_PEDIDOS_DE_VISITA,
    queryFn: lerPedidosDeVisita,
    enabled: ligado && EMPRESA.modulos.visitaPedida,
    staleTime: 15_000,
  });
}

/** As propostas de horário que esperam a resposta do cliente. */
export function usePedidosAguardando(ligado: boolean) {
  return useQuery({
    queryKey: CHAVE_DOS_AGUARDANDO,
    queryFn: lerPedidosAguardando,
    enabled: ligado && EMPRESA.modulos.visitaPedida,
    staleTime: 15_000,
  });
}

// ---------------------------------------------------------------- o imóvel

export type AnuncioDaVisita = {
  foto: string | null;
  /** "R$ 650.000 · 810 m² · 3 quartos". */
  valor: string | null;
};

type LinhaDoAnuncio = Pick<
  AnuncioNaLista,
  | 'capa'
  | 'negocio'
  | 'preco_venda'
  | 'preco_aluguel'
  | 'periodo_aluguel'
  | 'area_util'
  | 'area_total'
  | 'quartos'
> & { id: string };

/** O preço, a área e os quartos numa linha; nulo sem nenhum dos três. */
export function valorDoAnuncio(a: Omit<LinhaDoAnuncio, 'id' | 'capa'>): string | null {
  const temPreco = a.preco_venda !== null || a.preco_aluguel !== null;
  const area = a.area_util ?? a.area_total;
  const partes = [
    temPreco ? precoDoAnuncio(a) : null,
    area ? `${area.toLocaleString('pt-BR')} m²` : null,
    a.quartos ? `${a.quartos} ${a.quartos === 1 ? 'quarto' : 'quartos'}` : null,
  ].filter((p): p is string => p !== null);
  return partes.length > 0 ? partes.join(' · ') : null;
}

const SEM_ANUNCIOS: ReadonlyMap<string, AnuncioDaVisita> = new Map();

/** A foto de capa e o valor dos imóveis das visitas da semana, numa leitura só. */
export function useAnunciosDasVisitas(
  itens: readonly Compromisso[],
): ReadonlyMap<string, AnuncioDaVisita> {
  return useAnuncios(itens.flatMap((c) => c.imovel?.anuncioId ?? []));
}

/** O mesmo, pelos anúncios: os imóveis de um dia de visita. */
export function useAnuncios(anuncios: readonly string[]): ReadonlyMap<string, AnuncioDaVisita> {
  const ids = [...new Set(anuncios)].sort();
  const consulta = useQuery({
    queryKey: ['agenda', 'anuncios-das-visitas', ...ids],
    queryFn: async () => {
      const { data, error } = await createClient()
        .from('anuncios_na_lista')
        .select(
          'id, capa, negocio, preco_venda, preco_aluguel, periodo_aluguel, area_util, area_total, quartos',
        )
        .in('id', ids);
      if (error) throw new Error(error.message);
      return new Map(
        ((data ?? []) as unknown as LinhaDoAnuncio[]).map((a) => [
          a.id,
          { foto: a.capa ? urlDaFoto(a.capa) : null, valor: valorDoAnuncio(a) },
        ]),
      );
    },
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
    // Trocar de semana não pisca a foto do que já estava na tela.
    placeholderData: (antes) => antes,
  });
  return consulta.data ?? SEM_ANUNCIOS;
}

// ---------------------------------------------------------------- o cliente

export type ClienteDoFoco = {
  telefone: string | null;
  mascarado: boolean;
  conversaId: string | null;
  ultimaMensagem: string | null;
  chegouPor: string | null;
};

const SO_O_TIPO: Readonly<Record<string, string>> = {
  image: 'Mandou uma foto',
  video: 'Mandou um vídeo',
  audio: 'Mandou um áudio',
  document: 'Mandou um documento',
  location: 'Mandou a localização',
  contacts: 'Mandou um contato',
};

async function buscarCliente(organizationId: string): Promise<ClienteDoFoco> {
  const supabase = createClient();
  const [ficha, conversas, canais] = await Promise.all([
    supabase
      .from('organizations_view')
      .select('phone_e164, phone_is_masked')
      .eq('id', organizationId)
      .maybeSingle(),
    supabase
      .from('conversations')
      .select('id')
      .eq('organization_id', organizationId)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(1),
    CANAL_NA_EMPRESA
      ? supabase
          .from('canal_por_conversa')
          .select('canal')
          .eq('organization_id', organizationId)
          .not('canal', 'is', null)
          .order('inicio_em')
          .limit(1)
      : null,
  ]);
  if (ficha.error) throw new Error(ficha.error.message);

  const conversaId = conversas.data?.[0]?.id ?? null;
  let ultimaMensagem: string | null = null;
  if (conversaId) {
    const { data } = await supabase
      .from('messages')
      .select('type, body')
      .eq('conversation_id', conversaId)
      .eq('direction', 'in')
      .order('created_at', { ascending: false })
      .limit(1);
    const m = data?.[0];
    ultimaMensagem = m ? (textoSemMarcas(m.body) ?? SO_O_TIPO[m.type] ?? null) : null;
  }
  const canal = canais?.data?.[0]?.canal ?? null;
  return {
    telefone: ficha.data?.phone_e164 ?? null,
    mascarado: ficha.data?.phone_is_masked === true,
    conversaId,
    ultimaMensagem,
    chegouPor:
      ehCanalDeChegada(canal) && canal !== 'nao_identificado' ? ROTULO_DO_CANAL[canal] : null,
  };
}

export function useClienteDoFoco(organizationId: string) {
  return useQuery({
    queryKey: ['agenda', 'cliente', organizationId],
    queryFn: () => buscarCliente(organizationId),
    staleTime: 60_000,
  });
}

/** O que o cliente procura e pode pagar, do último resumo que a IA escreveu. */
export function useOQueProcura(conversaId: string | null) {
  const consulta = usePassagens(conversaId ?? '', conversaId !== null);
  const resumos = consulta.data?.passagens.flatMap((p) =>
    p.situacao === 'pronto' && p.resumo ? [{ em: p.criadaEm, resumo: p.resumo }] : [],
  );
  if (!resumos || resumos.length === 0) return null;
  return resumos.reduce((a, b) => (b.em > a.em ? b : a)).resumo;
}
