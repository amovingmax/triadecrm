'use client';

import { Fragment, useEffect, useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AreaDoFio } from '@/components/conversas/fio-wpp';
import { chaveDoDia, hora, rotuloDoDia } from '@/components/conversas/formatos';
import { useRolagemNoFim } from '@/components/conversas/rolagem-no-fim';
import { AvatarDaConversa, PilulaDoFio } from '@/components/conversas/wpp';

import { BalaoDoDirect } from './balao';
import { CaixaDoDirect } from './caixa';
import {
  CHAVE_DO_DIRECT,
  liberarEnvioNoDirect,
  marcarLidaNoDirect,
  TETO_DE_MENSAGENS,
  useFioDoDirect,
} from './dados';
import { janelaFechaEm, motivoParaNaoResponder, nomeNoDirect, voltouAEscrever } from './regras';
import type { ConversaDoDirect } from './tipos';

/** Quando faltam menos de 3 h, a tela diz a que horas o prazo acaba. */
const AVISO_DA_JANELA_MS = 3 * 60 * 60 * 1000;

export function FioDoDirect({
  conversa,
  pessoas,
  agora,
  aoVoltar,
}: {
  conversa: ConversaDoDirect;
  pessoas: readonly { id: string; nome: string }[];
  agora: Date;
  aoVoltar: () => void;
}) {
  const clientes = useQueryClient();
  const fio = useFioDoDirect(conversa.id);
  const mensagens = useMemo(() => fio.data ?? [], [fio.data]);
  const porMid = useMemo(
    () => new Map(mensagens.filter((m) => m.mid && m.parte === 0).map((m) => [m.mid, m])),
    [mensagens],
  );
  const nomes = useMemo(() => new Map(pessoas.map((p) => [p.id, p.nome])), [pessoas]);
  const { rolagem, conteudo, aoRolar, longe, irAoFim } = useRolagemNoFim(
    conversa.id,
    mensagens.length,
  );
  const nome = nomeNoDirect(conversa);

  // Abrir é ler: some o "por ler", e a marca "Nova" continua até a resposta sair.
  // Com a página escondida não conta, para a mensagem não sumir sem ninguém ver.
  const porLer = conversa.nao_lidas;
  useEffect(() => {
    if (porLer <= 0) return;
    const ler = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', ler);
      marcarLidaNoDirect(conversa.id)
        .then(() => clientes.invalidateQueries({ queryKey: CHAVE_DO_DIRECT }))
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', ler);
    ler();
    return () => document.removeEventListener('visibilitychange', ler);
  }, [conversa.id, porLer, clientes]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2.5 border-b border-wpp-linha pr-2 pl-1 md:pl-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={aoVoltar}
          className="toque size-11 shrink-0 md:hidden"
        >
          <ArrowLeft aria-hidden="true" />
          <span className="sr-only">Voltar para a lista do Instagram</span>
        </Button>
        <AvatarDaConversa nome={nome.replace(/^@/, '')} tamanho={40} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-heading text-[17px] leading-tight font-semibold tracking-tight">
            {nome}
          </h2>
          <p className="truncate text-[12.5px] text-wpp-suave">
            {conversa.username ? `@${conversa.username} · Instagram` : 'Instagram'}
          </p>
        </div>
        {conversa.username ? (
          <Button asChild variant="ghost" className="toque h-11 shrink-0 md:h-9">
            <a
              href={`https://www.instagram.com/${encodeURIComponent(conversa.username)}/`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink aria-hidden="true" />
              <span className="max-md:sr-only">Ver perfil</span>
            </a>
          </Button>
        ) : null}
      </header>

      <AreaDoFio
        rolagem={rolagem}
        conteudo={conteudo}
        aoRolar={aoRolar}
        longe={longe}
        irAoFim={irAoFim}
      >
        {fio.isPending ? (
          <div className="flex flex-col gap-3 pt-4" aria-busy="true">
            <Skeleton className="h-12 w-56 rounded-lg" />
            <Skeleton className="ml-auto h-12 w-48 rounded-lg" />
          </div>
        ) : fio.isError ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center text-sm">
            <p>{fio.error.message}</p>
            <Button
              variant="outline"
              onClick={() => void fio.refetch()}
              className="toque h-11 md:h-9"
            >
              Tentar de novo
            </Button>
          </div>
        ) : (
          <>
            {mensagens.length >= TETO_DE_MENSAGENS ? (
              <p className="flex justify-center pt-3">
                <PilulaDoFio>As mais antigas estão no Instagram.</PilulaDoFio>
              </p>
            ) : null}
            {mensagens.map((m, i) => {
              const antes = mensagens[i - 1];
              const novoDia = !antes || chaveDoDia(antes.criada_em) !== chaveDoDia(m.criada_em);
              const primeira =
                novoDia ||
                antes.direcao !== m.direcao ||
                antes.origem !== m.origem ||
                antes.enviada_por !== m.enviada_por;
              return (
                <Fragment key={m.id}>
                  {novoDia ? <Dia iso={m.criada_em} agora={agora} /> : null}
                  <BalaoDoDirect
                    m={m}
                    primeira={primeira}
                    quem={m.enviada_por ? (nomes.get(m.enviada_por) ?? null) : null}
                    citada={(m.responde_a_mid && porMid.get(m.responde_a_mid)) || null}
                  />
                </Fragment>
              );
            })}
          </>
        )}
      </AreaDoFio>

      <div className="shrink-0 border-t border-wpp-linha bg-wpp-painel px-3 pt-2 pb-[calc(0.5rem+var(--folga-inferior,0px))] md:px-4 md:pb-3">
        <Rodape conversa={conversa} nome={nome} agora={agora} />
      </div>
    </div>
  );
}

function Rodape({
  conversa,
  nome,
  agora,
}: {
  conversa: ConversaDoDirect;
  nome: string;
  agora: Date;
}) {
  const clientes = useQueryClient();
  const liberar = useMutation({
    mutationFn: () => liberarEnvioNoDirect(conversa.id),
    onSuccess: () => clientes.invalidateQueries({ queryKey: ['instagram'] }),
    onError: (e: Error) => toast.error(e.message),
  });
  const motivo = motivoParaNaoResponder(conversa, agora);
  const classe = 'rounded-xl bg-muted px-3.5 py-2.5 text-sm leading-relaxed text-muted-foreground';

  if (motivo === 'pediu_para_parar') {
    const voltou = voltouAEscrever(conversa);
    return (
      <div className={`${classe} flex flex-wrap items-center gap-x-4 gap-y-2`}>
        <p className="min-w-56 flex-1">
          {voltou
            ? `${nome} pediu para não receber mensagens e depois escreveu de novo. Leia o que a pessoa escreveu antes de liberar.`
            : `${nome} pediu para não receber mensagens. O CRM não manda mais nada nesta conversa.`}
        </p>
        {voltou ? (
          <Button
            variant="outline"
            disabled={liberar.isPending}
            onClick={() => liberar.mutate()}
            className="toque h-11 md:h-9"
          >
            Liberar a resposta
          </Button>
        ) : null}
      </div>
    );
  }
  if (motivo === 'janela_fechada') {
    return (
      <p className={classe}>
        Passaram 24 horas desde a última mensagem de {nome}. O Instagram só deixa responder pelo CRM
        quando a pessoa escrever de novo. Pelo aplicativo do Instagram ainda dá para mandar.
      </p>
    );
  }
  const fecha = janelaFechaEm(conversa, agora);
  return (
    <>
      {fecha && fecha.getTime() - agora.getTime() < AVISO_DA_JANELA_MS ? (
        <p className="px-4 pb-1 text-xs text-wpp-suave">
          Dá para responder até as <span className="numerico">{hora(fecha.toISOString())}</span>.
        </p>
      ) : null}
      <CaixaDoDirect conversaId={conversa.id} nome={nome} />
    </>
  );
}

function Dia({ iso, agora }: { iso: string; agora: Date }) {
  const { palavra, numero, completo } = rotuloDoDia(iso, agora);
  return (
    // As mesmas marcas da linha do tempo do WhatsApp: a data gruda no alto só enquanto rola.
    <div
      data-dia=""
      className="sticky top-1.5 z-10 mt-4 mb-1.5 flex justify-center transition-opacity duration-200 group-data-[parado]/fio:data-[grudada]:pointer-events-none group-data-[parado]/fio:data-[grudada]:opacity-0 motion-reduce:transition-none"
    >
      <PilulaDoFio tom="dia" title={completo}>
        {palavra.charAt(0).toUpperCase() + palavra.slice(1)}
        {numero ? <span className="numerico">{numero}</span> : null}
      </PilulaDoFio>
    </div>
  );
}
