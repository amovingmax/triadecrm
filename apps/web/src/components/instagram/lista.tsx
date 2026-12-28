'use client';

import { Search } from 'lucide-react';

import { cn } from '@/lib/utils';
import { quandoNaLista } from '@/components/conversas/formatos';
import { AvatarDaConversa } from '@/components/conversas/wpp';

import { esperaResposta, nomeNoDirect, passouDoPrazo } from './regras';
import type { ConversaDoDirect } from './tipos';

/** A lista do direct: quem espera resposta primeiro, com a marca "Nova". */
export function ListaDoDirect({
  conversas,
  busca,
  aoBuscar,
  selecionadaId,
  aoEscolher,
  agora,
  vazio,
}: {
  /** Já buscadas e em ordem. */
  conversas: readonly ConversaDoDirect[];
  busca: string;
  aoBuscar: (texto: string) => void;
  selecionadaId: string | null;
  aoEscolher: (id: string) => void;
  agora: Date;
  /** Ninguém escreveu ainda (e não "a busca não achou"). */
  vazio: boolean;
}) {
  if (vazio) {
    return (
      <p className="mx-auto max-w-xs px-6 py-12 text-center text-sm leading-relaxed text-wpp-suave">
        Ninguém escreveu no direct ainda. Quando alguém mandar mensagem no Instagram, a conversa
        aparece aqui.
      </p>
    );
  }
  return (
    <>
      <label className="mx-4 mb-2 flex h-11 items-center gap-2 rounded-full bg-wpp-busca px-3.5 text-wpp-suave focus-within:ring-3 focus-within:ring-ring/50 md:mx-5 md:h-10">
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="sr-only">Procurar no Instagram</span>
        <input
          type="search"
          value={busca}
          onChange={(e) => aoBuscar(e.target.value)}
          placeholder="Procurar pelo nome ou @"
          className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-wpp-suave md:text-sm"
        />
      </label>
      {conversas.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-wpp-suave">Ninguém com esse nome.</p>
      ) : (
        <ul>
          {conversas.map((c) => (
            <li key={c.id}>
              <Linha
                conversa={c}
                selecionada={c.id === selecionadaId}
                aoEscolher={() => aoEscolher(c.id)}
                agora={agora}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Linha({
  conversa: c,
  selecionada,
  aoEscolher,
  agora,
}: {
  conversa: ConversaDoDirect;
  selecionada: boolean;
  aoEscolher: () => void;
  agora: Date;
}) {
  const nome = nomeNoDirect(c);
  const espera = esperaResposta(c, agora);
  return (
    <button
      type="button"
      onClick={aoEscolher}
      aria-current={selecionada ? 'true' : undefined}
      className={cn(
        'toque flex min-h-[4.5rem] w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors md:px-5',
        'hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.07]',
        selecionada && 'bg-foreground/[0.07]',
      )}
    >
      <AvatarDaConversa nome={nome.replace(/^@/, '')} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2">
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-[15px]',
              espera ? 'font-semibold' : 'font-medium',
            )}
          >
            {nome}
          </span>
          {c.ultima_em ? (
            <time
              dateTime={c.ultima_em}
              className={cn(
                'numerico shrink-0 text-xs text-wpp-suave',
                espera && 'font-medium text-foreground',
              )}
            >
              {quandoNaLista(c.ultima_em, agora)}
            </time>
          ) : null}
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] text-wpp-suave">
            {c.resumo_nosso ? 'Equipe: ' : ''}
            {c.resumo ?? ''}
          </span>
          <Selo conversa={c} agora={agora} />
        </span>
      </span>
    </button>
  );
}

function Selo({ conversa: c, agora }: { conversa: ConversaDoDirect; agora: Date }) {
  const classe = 'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium';
  if (c.nao_quer_em)
    return <span className={cn(classe, 'bg-muted text-muted-foreground')}>Pediu para parar</span>;
  if (esperaResposta(c, agora)) {
    return (
      <span className={cn(classe, 'bg-menta text-menta-tinta')}>
        {c.nao_lidas > 1 ? `Nova · ${c.nao_lidas}` : 'Nova'}
      </span>
    );
  }
  if (passouDoPrazo(c, agora)) {
    return <span className={cn(classe, 'bg-muted text-muted-foreground')}>Sem resposta</span>;
  }
  return null;
}
