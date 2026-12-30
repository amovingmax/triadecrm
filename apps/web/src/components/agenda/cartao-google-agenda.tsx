'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { DialogoExcluir } from '@/components/exclusao/dialogo-excluir';
import { IconeGoogle } from '@/components/icone-google';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { EMPRESA } from '@/lib/empresa';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

import {
  emAndamento,
  fraseDoGoogle,
  GOOGLE_NA_EMPRESA,
  lerEstadoDoGoogle,
  linkParaAdicionar,
  precisaDeAtencao,
  rotuloDoBotao,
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
    refetchInterval: ({ state: { data } }) => (emAndamento(data) ? 5_000 : false),
    retry: 1,
  });
}

async function chamar(funcao: string, args?: Record<string, unknown>): Promise<void> {
  const { error } = await createClient().rpc(funcao as never, args as never);
  if (!error) return;
  // 22023 e 42501 já vêm escritos para a pessoa.
  throw new Error(
    ['22023', '42501'].includes(error.code)
      ? error.message
      : 'Não deu para mudar agora. Tente de novo.',
  );
}

/**
 * O Google Agenda à vista no topo da Agenda, nas quatro abas (30/12/2026, só na Imova): branco e
 * cheio para quem ainda não ligou, discreto para quem já ligou. Abre a folha com a conexão.
 */
export function BotaoGoogleAgenda({ className }: { className?: string }) {
  const { data: estado, isError } = useGoogleAgenda();
  if (!GOOGLE_NA_EMPRESA || (!estado && !isError)) return null;

  const ligada = estado?.ligada === true;
  const criando = estado?.ligada === true && !estado.comErro && !estado.calendario;
  return (
    <div className={className}>
      <Sheet>
        <SheetTrigger asChild>
          <button
            type="button"
            className={cn(
              'toque flex h-11 max-w-full items-center gap-2.5 rounded-xl px-3.5 text-[15px] whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-white/50 lg:h-10',
              ligada
                ? 'bg-white/10 text-[#d6e7e4] hover:bg-white/16 hover:text-white'
                : 'bg-white font-semibold text-[#0f3a37] hover:bg-[#e8f1ef]',
            )}
          >
            <span
              className={cn(
                'flex shrink-0 items-center justify-center rounded-full',
                ligada && 'size-6 bg-white',
              )}
            >
              <IconeGoogle className={ligada ? 'size-3.5' : 'size-[18px]'} />
            </span>
            <span className="truncate">{estado ? rotuloDoBotao(estado) : 'Google Agenda'}</span>
            {precisaDeAtencao(estado) ? (
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[#f38121]" />
            ) : criando ? (
              <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : ligada ? (
              <Check className="size-4 shrink-0" aria-hidden="true" />
            ) : null}
          </button>
        </SheetTrigger>
        <SheetContent
          className="overflow-y-auto sm:max-w-lg"
          // O foco vai para a folha, e não para o campo: no celular ele abriria o teclado.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
        >
          <SheetHeader>
            <SheetTitle>Seu Google Agenda</SheetTitle>
            <SheetDescription>
              As visitas e reuniões da {EMPRESA.nomeNoAviso} aparecem no seu Google, numa agenda
              separada. O CRM não vê os seus outros compromissos.
            </SheetDescription>
          </SheetHeader>
          <ConexaoComOGoogle />
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** A pessoa diz o e-mail e o robô faz o resto. Cada um vê e mexe só no próprio. */
function ConexaoComOGoogle() {
  const cliente = useQueryClient();
  const consulta = useGoogleAgenda();
  const [email, setEmail] = useState<string | null>(null);
  const [desligando, setDesligando] = useState(false);
  const agenda = EMPRESA.nomeNoAviso;

  const reler = () => cliente.invalidateQueries({ queryKey: CHAVE });
  const aoFalhar = (e: Error) => void toast.error(e.message);
  const ligar = useMutation({
    mutationFn: (p_email: string) => chamar('google_agenda_ligar', { p_email }),
    onSuccess: reler,
    onError: aoFalhar,
  });
  const desligar = useMutation({
    mutationFn: () => chamar('google_agenda_desligar'),
    onSuccess: async () => {
      await reler();
      setDesligando(false);
      toast.success(`Desconectado. A agenda ${agenda} sai do seu Google em até um minuto.`);
    },
    onError: aoFalhar,
  });
  const trocarAlcance = useMutation({
    mutationFn: (p_alcance: Alcance) => chamar('google_agenda_alcance', { p_alcance }),
    onSuccess: reler,
    onError: aoFalhar,
  });

  const estado = consulta.data;

  return (
    <div className="flex flex-col gap-4 px-4 pb-6 text-sm">
      {!estado ? (
        <p className="text-muted-foreground">Não deu para ler a sua conexão agora.</p>
      ) : estado.ligada ? (
        <div className="flex flex-col gap-1">
          <p className="font-medium break-words">{estado.email}</p>
          <p
            className={cn(
              precisaDeAtencao(estado) ? 'text-destructive-texto' : 'text-muted-foreground',
            )}
            aria-live="polite"
          >
            {fraseDoGoogle(estado)}
          </p>
        </div>
      ) : null}

      {estado && !estado.ligada ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            ligar.mutate(email ?? estado.sugestao);
          }}
        >
          <label htmlFor="google-email" className="font-medium">
            Seu e-mail do Google
          </label>
          <Input
            id="google-email"
            type="email"
            required
            autoComplete="email"
            className="h-11 md:h-9"
            value={email ?? estado.sugestao}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby="google-email-ajuda"
          />
          <p id="google-email-ajuda" className="text-xs leading-relaxed text-muted-foreground">
            Confira antes: quem tem este e-mail vê o nome dos clientes e o endereço dos imóveis.
          </p>
          <Button type="submit" className="h-11 self-start md:h-9" disabled={ligar.isPending}>
            {ligar.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            Conectar Google Agenda
          </Button>
        </form>
      ) : null}

      {estado?.ligada && estado.calendario ? (
        <>
          <div className="flex flex-col gap-2">
            <Button asChild className="h-11 self-start md:h-9">
              <a
                href={linkParaAdicionar(estado.calendario, estado.email)}
                target="_blank"
                rel="noreferrer"
              >
                <CalendarPlus aria-hidden="true" />
                Adicionar ao meu Google
              </a>
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Só na primeira vez: abra e confirme. O Google também manda este link por e-mail.
            </p>
          </div>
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
          </div>
        </>
      ) : null}

      {estado?.ligada ? (
        <Button
          variant="outline"
          className="h-11 self-start md:h-9"
          onClick={() => setDesligando(true)}
          disabled={desligar.isPending}
        >
          Desconectar
        </Button>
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
    </div>
  );
}
