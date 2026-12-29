import { useQuery } from '@tanstack/react-query';

import { EMPRESA } from '@/lib/empresa';
import { createClient } from '@/lib/supabase/client';

import { ROTULO_ESTADO_DO_FIO, type EstadoDoFio } from './tipos';

/**
 * "Esperando a gente" de verdade (09/12/2026, só na Imova: "ninguém fica sem volta").
 *
 * O cabeçalho da conversa lia `conversations.status`, que não é mantida
 * (`app.messages_after_write` só a troca na entrada quando era 'resolvida'): em
 * 09/12, 26 conversas diziam "esperando a gente" e só 4 esperavam. Agora a tela
 * pergunta ao banco (`public.conversa_esperando_desde`), que responde pela regra
 * única do aviso de espera e do Meu dia (`app.esperas_de_resposta`): o cliente
 * escreveu e ninguém respondeu depois; a fala da IA ao passar a conversa promete,
 * não responde.
 *
 * Na KOMUNE as funções da espera não existem: o rótulo continua o da coluna.
 */
export const ESPERA_NA_EMPRESA: boolean = EMPRESA.modulos.esperaEmDegraus;

/** Começa com 'conversas' para cair junto quando a lista de conversas é renovada. */
export function chaveDaEsperaDaConversa(conversaId: string | null) {
  return ['conversas', 'esperando-desde', conversaId] as const;
}

/** Desde quando o cliente desta conversa espera resposta; `null` = não espera ou não se sabe. */
export function useEsperandoDesde(conversaId: string | null): string | null {
  return useConsultaDaEspera(conversaId).data ?? null;
}

/** A mesma leitura, com o "não se sabe" à parte: quem diz "nada pendente" precisa dele. */
export function useConsultaDaEspera(conversaId: string | null) {
  return useQuery({
    queryKey: chaveDaEsperaDaConversa(conversaId),
    enabled: ESPERA_NA_EMPRESA && conversaId !== null,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await createClient().rpc('conversa_esperando_desde', {
        p_conversa: conversaId,
      });
      if (error) throw error;
      return typeof data === 'string' && data !== '' ? data : null;
    },
  });
}

/**
 * A última vez que alguém tocou em "Já resolvi" nesta conversa. A passagem da IA só sai do
 * destaque quando a equipe ESCREVE, e quem resolveu por fora não escreve: sem isto o aviso
 * "ninguém respondeu" ficava na ficha depois do toque. Sem conseguir ler, `null`: o aviso fica.
 */
export function useResolvidaEm(conversaId: string | null): string | null {
  const { data } = useQuery({
    queryKey: ['conversas', 'espera-resolvida', conversaId] as const,
    enabled: ESPERA_NA_EMPRESA && conversaId !== null,
    staleTime: 30_000,
    queryFn: async (): Promise<string | null> => {
      const { data: marcas, error } = await createClient()
        .from('esperas_resolvidas')
        .select('resolvida_em')
        .eq('conversation_id', conversaId ?? '')
        .is('desfeita_em', null)
        .order('resolvida_em', { ascending: false })
        .limit(1);
      if (error) throw error;
      return marcas[0]?.resolvida_em ?? null;
    },
  });
  return data ?? null;
}

/**
 * O pedaço do cabeçalho sobre quem espera quem. Na Imova, só a exceção que pede
 * ação: "esperando a gente" quando o banco diz que o cliente espera, e nada no
 * resto (a coluna velha não diz a verdade sobre "esperando o parceiro" também).
 */
export function rotuloDaEspera(
  estado: EstadoDoFio,
  esperandoDesde: string | null,
  naEmpresa: boolean = ESPERA_NA_EMPRESA,
): string | null {
  if (!naEmpresa) return ROTULO_ESTADO_DO_FIO[estado];
  if (estado === 'resolvida') return ROTULO_ESTADO_DO_FIO.resolvida;
  return esperandoDesde ? ROTULO_ESTADO_DO_FIO.aguardando_nos : null;
}
