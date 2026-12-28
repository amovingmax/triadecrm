'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, Download, ExternalLink } from 'lucide-react';

import { cn } from '@/lib/utils';
import { EMPRESA } from '@/lib/empresa';
import { dataHoraCompleta, hora } from '@/components/conversas/formatos';
import { RabichoDoBalao, Tiques, type Tique } from '@/components/conversas/wpp';

import { urlDoArquivoDoDirect } from './dados';
import { linkSeguro, resumoDaMensagem } from './regras';
import type { MensagemDoDirect } from './tipos';

/** Quantas vezes o CRM tenta buscar o arquivo antes de desistir (`ig_pendencias`). */
const TENTATIVAS_DO_ARQUIVO = 5;

const TIQUE: Record<MensagemDoDirect['situacao'], Tique> = {
  queued: 'espera',
  sent: 'enviado',
  delivered: 'entregue',
  read: 'lido',
  failed: 'falha',
  received: 'entregue',
};

const COM_ARQUIVO = ['imagem', 'video', 'audio', 'arquivo'];

export function BalaoDoDirect({
  m,
  quem,
  primeira,
  citada,
}: {
  m: MensagemDoDirect;
  /** O nome de quem mandou pelo CRM. */
  quem: string | null;
  /** A primeira do bloco leva a pontinha e um respiro em cima. */
  primeira: boolean;
  citada: MensagemDoDirect | null;
}) {
  const sai = m.direcao === 'out';
  const autoria = !sai
    ? null
    : m.origem === 'instagram'
      ? 'Respondida pelo Instagram'
      : m.origem === 'crm'
        ? quem
        : null;

  return (
    <div
      className={cn(
        'flex flex-col',
        sai ? 'items-end' : 'items-start',
        primeira ? 'mt-2' : 'mt-0.5',
      )}
    >
      <div
        className={cn(
          'relative max-w-[85%] min-w-20 rounded-lg pt-1.5 pr-[9px] pb-[7px] pl-2.5 text-[14.5px] leading-snug shadow-wpp md:max-w-[65%]',
          sai ? 'bg-wpp-sai' : 'bg-wpp-entra',
          primeira && (sai ? 'rounded-tr-none' : 'rounded-tl-none'),
          m.reacao && 'mb-3',
        )}
      >
        {primeira ? <RabichoDoBalao lado={sai ? 'sai' : 'entra'} /> : null}
        {autoria && primeira ? (
          <p className="mb-0.5 text-xs font-medium text-wpp-meta-s">{autoria}</p>
        ) : null}
        {m.anuncio ? (
          <p className="mb-1 text-xs text-wpp-suave">
            Veio de um anúncio da {EMPRESA.nome} no Instagram
          </p>
        ) : null}
        {citada ? (
          <p className="mb-1 truncate rounded-md border-l-4 border-wpp-cita-barra bg-foreground/5 px-2 py-1 text-[13px] text-wpp-suave">
            {resumoDaMensagem(citada)}
          </p>
        ) : null}
        <Conteudo m={m} />
        <span
          className={cn(
            'mt-0.5 flex items-center justify-end gap-1 text-[11px]',
            sai ? 'text-wpp-meta-s' : 'text-wpp-meta-e',
          )}
        >
          {m.editada_em && !m.apagada_em ? <span>editada</span> : null}
          <time dateTime={m.criada_em} title={dataHoraCompleta(m.criada_em)} className="numerico">
            {hora(m.criada_em)}
          </time>
          {sai ? <Tiques tique={TIQUE[m.situacao]} /> : null}
        </span>
        {m.reacao ? (
          <span
            className={cn(
              'absolute -bottom-3 rounded-full bg-wpp-painel px-1.5 py-0.5 text-sm leading-none shadow-wpp',
              sai ? 'right-2' : 'left-2',
            )}
          >
            <span className="sr-only">Reagiu com </span>
            {m.reacao}
          </span>
        ) : null}
      </div>
      {m.situacao === 'failed' ? (
        <p className="mt-1 max-w-[85%] text-xs text-destructive-texto md:max-w-[65%]">
          {m.erro ?? 'Não saiu.'}
        </p>
      ) : null}
    </div>
  );
}

function Conteudo({ m }: { m: MensagemDoDirect }) {
  if (m.apagada_em) {
    return (
      <p className="flex items-center gap-1.5 text-wpp-suave italic">
        <Ban className="size-3.5 shrink-0" aria-hidden="true" />
        Mensagem apagada
      </p>
    );
  }
  const link = linkSeguro(m.link);
  return (
    <>
      {m.resposta_a_story ? (
        <p className="mb-1 text-xs text-wpp-suave">Respondeu a um story nosso</p>
      ) : m.tipo === 'story' ? (
        <p className="mb-1 text-xs text-wpp-suave">Marcou a gente num story</p>
      ) : m.tipo === 'publicacao' ? (
        <p className="mb-1 text-xs text-wpp-suave">Mandou uma publicação</p>
      ) : null}
      {COM_ARQUIVO.includes(m.tipo) ? <Arquivo m={m} /> : null}
      {m.texto ? <p className="wrap-anywhere whitespace-pre-wrap">{m.texto}</p> : null}
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="toque inline-flex min-h-9 items-center gap-1.5 text-sm font-medium underline underline-offset-4"
        >
          <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
          Abrir no Instagram
        </a>
      ) : null}
      {!m.texto &&
      !link &&
      (m.tipo === 'outro' || m.tipo === 'story' || m.tipo === 'publicacao') ? (
        <p className="text-wpp-suave italic">Esta mensagem só abre no aplicativo do Instagram.</p>
      ) : null}
    </>
  );
}

function Arquivo({ m }: { m: MensagemDoDirect }) {
  const [quebrou, setQuebrou] = useState(false);
  const url = useQuery({
    // Fora da raiz `instagram`: o eco renova a lista e o fio, não os arquivos.
    queryKey: ['arquivo-do-direct', m.id],
    queryFn: () => urlDoArquivoDoDirect(m.id),
    enabled: Boolean(m.media_path),
    staleTime: 4 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const nota = 'py-1 text-wpp-suave italic';

  if (!m.media_path) {
    return (
      <p className={nota}>
        {m.midia_tentativas >= TENTATIVAS_DO_ARQUIVO
          ? `${resumoDaMensagem({ ...m, texto: null })}: não deu para trazer. Veja no Instagram.`
          : `${resumoDaMensagem({ ...m, texto: null })}: chegando…`}
      </p>
    );
  }
  if (url.isError || quebrou) {
    return (
      <button
        type="button"
        onClick={() => {
          setQuebrou(false);
          void url.refetch();
        }}
        className="toque min-h-9 text-sm underline underline-offset-4"
      >
        Não abriu. Tentar de novo
      </button>
    );
  }
  if (!url.data)
    return <div className="h-40 w-56 max-w-full animate-pulse rounded-md bg-foreground/5" />;

  if (m.tipo === 'imagem') {
    return (
      <a href={url.data} target="_blank" rel="noopener noreferrer" className="mb-1 block">
        {/* eslint-disable-next-line @next/next/no-img-element -- endereço assinado que vence em 5 minutos: o otimizador não serve. */}
        <img
          src={url.data}
          alt="Foto recebida no Instagram"
          onError={() => setQuebrou(true)}
          className="max-h-80 w-auto max-w-full rounded-md"
        />
      </a>
    );
  }
  if (m.tipo === 'video') {
    return (
      <video
        src={url.data}
        controls
        playsInline
        preload="metadata"
        onError={() => setQuebrou(true)}
        className="mb-1 max-h-80 max-w-full rounded-md"
      />
    );
  }
  if (m.tipo === 'audio') {
    return (
      <audio
        src={url.data}
        controls
        preload="metadata"
        onError={() => setQuebrou(true)}
        className="mb-1 h-11 w-64 max-w-full"
      />
    );
  }
  return (
    <a
      href={url.data}
      target="_blank"
      rel="noopener noreferrer"
      className="toque inline-flex min-h-9 items-center gap-1.5 font-medium underline underline-offset-4"
    >
      <Download className="size-4 shrink-0" aria-hidden="true" />
      Abrir o arquivo
    </a>
  );
}
