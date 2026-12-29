'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { DialogoExcluir } from '@/components/exclusao/dialogo-excluir';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EMPRESA } from '@/lib/empresa';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

import {
  fraseDoGoogle,
  GOOGLE_NA_EMPRESA,
  lerEstadoDoGoogle,
  precisaDeAtencao,
  type Alcance,
  type EstadoDoGoogle,
} from './google-agenda';

const CHAVE = ['agenda', 'google-de-cada-um'] as const;

async function buscarEstado(): Promise<EstadoDoGoogle | null> {
  const { data, error } = await createClient().rpc('google_agenda_estado' as never);
  if (error) {
    // A função não existe neste banco (site publicado antes dele), ou o papel não usa a Agenda.
    if (['PGRST202', '42883', '42501'].includes(error.code)) return null;
    throw new Error(error.message);
  }
  return lerEstadoDoGoogle(data);
}

function useGoogleAgenda() {
  return useQuery({
    queryKey: CHAVE,
    queryFn: buscarEstado,
    enabled: GOOGLE_NA_EMPRESA,
    staleTime: 30_000,
    // No app do iPhone o Google abre no Safari: ao voltar, o cartão se atualiza sozinho.
    refetchOnWindowFocus: 'always',
    refetchInterval: ({ state: { data } }) =>
      data?.ligada && !data.parada && data.pendentes > 0 ? 5_000 : false,
    retry: 1,
  });
}

/** A cópia parou ou o Google está recusando: a Agenda marca o botão de ajustes. */
export function useGoogleAgendaComProblema(): boolean {
  return precisaDeAtencao(useGoogleAgenda().data);
}

/** Fala com a Edge Function; o erro vira a frase que ela mandou. */
async function pedir<T>(acao: 'ligar' | 'desligar'): Promise<T> {
  const { data, error } = await createClient().functions.invoke('google-agenda', {
    method: 'POST',
    body: { acao },
  });
  if (!error) return data as T;
  const resposta = (error as { context?: unknown }).context;
  const corpo =
    resposta instanceof Response
      ? ((await resposta.json().catch(() => ({}))) as { mensagem?: string })
      : {};
  throw new Error(corpo.mensagem ?? 'Sem conexão. Confira a internet e tente de novo.');
}

/**
 * "Seu Google Agenda" (30/12/2026, só na Imova): a pessoa liga a conta Google pessoal e as
 * visitas e reuniões aparecem lá. Cada um vê e mexe só na própria ligação.
 */
export function CartaoGoogleAgenda() {
  const cliente = useQueryClient();
  const consulta = useGoogleAgenda();
  const [desligando, setDesligando] = useState(false);
  const agenda = EMPRESA.nomeNoAviso;

  const aoFalhar = (e: Error) => void toast.error(e.message);
  const ligar = useMutation({
    mutationFn: () => pedir<{ url: string }>('ligar'),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: aoFalhar,
  });
  const desligar = useMutation({
    mutationFn: () => pedir<{ apagou: boolean }>('desligar'),
    onSuccess: ({ apagou }) => {
      setDesligando(false);
      cliente.setQueryData(CHAVE, { ligada: false });
      toast.success(
        apagou
          ? 'Google Agenda desconectado.'
          : `Desconectado. A agenda ${agenda} ficou no seu Google: apague por lá.`,
      );
    },
    onError: aoFalhar,
  });
  const trocarAlcance = useMutation({
    mutationFn: async (alcance: Alcance) => {
      const { error } = await createClient().rpc(
        'google_agenda_alcance' as never,
        { p_alcance: alcance } as never,
      );
      if (error) throw new Error('Não deu para mudar agora. Tente de novo.');
    },
    onSuccess: () => cliente.invalidateQueries({ queryKey: CHAVE }),
    onError: aoFalhar,
  });

  const estado = consulta.data;
  if (!GOOGLE_NA_EMPRESA || (!estado && !consulta.isError)) return null;

  const botaoDeLigar = (rotulo: string) => (
    <Button
      className="h-11 md:h-9"
      onClick={() => ligar.mutate()}
      disabled={ligar.isPending || desligar.isPending}
    >
      {ligar.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {rotulo}
    </Button>
  );

  return (
    <section
      aria-labelledby="google-de-cada-um"
      className="sombra-base flex flex-col gap-4 rounded-xl bg-card p-4 text-sm"
    >
      <div className="flex flex-col gap-1">
        <h3 id="google-de-cada-um" className="text-base font-semibold">
          Seu Google Agenda
        </h3>
        {!estado ? (
          <p className="text-muted-foreground">Não deu para ler a sua conexão agora.</p>
        ) : estado.ligada ? (
          <>
            <p className="break-words">{estado.email}</p>
            <p
              className={cn(
                precisaDeAtencao(estado) ? 'text-destructive-texto' : 'text-muted-foreground',
              )}
              aria-live="polite"
            >
              {fraseDoGoogle(estado)}
            </p>
          </>
        ) : (
          <p className="leading-relaxed text-muted-foreground">
            As visitas e reuniões da {agenda} aparecem na sua conta pessoal, numa agenda separada. O
            CRM não vê os seus outros compromissos.
          </p>
        )}
      </div>

      {estado?.ligada && !estado.parada ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="google-alcance" className="font-medium">
            O que copiar
          </label>
          <Select
            value={trocarAlcance.isPending ? trocarAlcance.variables : estado.alcance}
            onValueChange={(v) => trocarAlcance.mutate(v as Alcance)}
            disabled={trocarAlcance.isPending}
          >
            <SelectTrigger id="google-alcance" className="h-11 w-full md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Visitas e reuniões de toda a equipe</SelectItem>
              <SelectItem value="meus">Só as minhas</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs leading-relaxed text-muted-foreground">
            O que você mudar no Google não muda no CRM.
          </p>
        </div>
      ) : null}

      {estado ? (
        <div className="flex flex-wrap gap-2">
          {estado.ligada
            ? estado.parada
              ? botaoDeLigar('Conectar de novo')
              : null
            : botaoDeLigar('Conectar Google Agenda')}
          {estado.ligada ? (
            <Button
              variant="outline"
              className="h-11 md:h-9"
              onClick={() => setDesligando(true)}
              disabled={ligar.isPending || desligar.isPending}
            >
              Desconectar
            </Button>
          ) : null}
        </div>
      ) : null}

      <DialogoExcluir
        aberto={desligando}
        aoFechar={() => setDesligando(false)}
        titulo="Desconectar o Google Agenda?"
        descricao={`A agenda ${agenda} sai do seu Google com tudo o que foi copiado. No CRM nada muda.`}
        rotuloConfirmar="Desconectar"
        ocupado={desligar.isPending}
        aoConfirmar={() => desligar.mutate()}
      />
    </section>
  );
}
