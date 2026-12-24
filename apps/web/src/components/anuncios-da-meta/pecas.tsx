'use client';

import { useState, type ComponentProps, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import type { AnuncioDaMetaComPessoas, PessoaDoAnuncioDaMeta } from '@/components/relatorios/dados-vende';
import { diaMes } from '@/components/relatorios/formatos-vende';
import { urlDaFoto } from '@/components/anuncios/dados';

import {
  TEXTO_DO_NIVEL,
  contaComoCliente,
  letraDoGrupo,
  nivelDaPessoa,
  nomeDaPessoa,
  temperaturaNoCartao,
  type Nivel,
} from './painel-regras';

/** As peças pequenas da tela Anúncios da Meta, no desenho aprovado em 24/12/2026. */

export const CARTAO =
  'rounded-[18px] bg-card shadow-[0_1px_2px_rgb(14_40_38/0.06),0_6px_20px_rgb(14_40_38/0.05)] dark:shadow-none';
export const TITULO = 'font-heading text-[24px] leading-[1.2] font-bold text-balance';
/** 44px: fácil de tocar no celular. */
export const BOTAO = 'h-11 px-[18px] text-[15px] font-semibold';
export const BOTAO_CLARO = cn(BOTAO, 'bg-card');
const FOCO = 'focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none';

// ---------------------------------------------------------------------------
// Bolinhas: cada uma é uma pessoa
// ---------------------------------------------------------------------------

const COR_DO_NIVEL: Readonly<Record<Nivel, string>> = {
  3: 'border-[var(--am-quente)] bg-[var(--am-miolo)]',
  2: 'border-transparent bg-[var(--am-morno)] bg-clip-border',
  1: 'border-transparent bg-[var(--am-continuou)] bg-clip-border',
  0: 'border-2 border-[var(--am-vazia)] bg-[var(--am-miolo)]',
};

export type TamanhoDaBolinha = 'grande' | 'media' | 'dia';

const TAMANHO: Readonly<Record<TamanhoDaBolinha, string>> = {
  grande: 'size-[18px]',
  media: 'size-4',
  dia: 'size-[13px] @min-[761px]/am:size-[15px]',
};

const ANEL: Readonly<Record<TamanhoDaBolinha, string>> = {
  grande: 'border-[6px]',
  media: 'border-[5px]',
  dia: 'border-4 @min-[761px]/am:border-[5px]',
};

export function Bolinha({ nivel, tamanho = 'grande', dica }: { nivel: Nivel; tamanho?: TamanhoDaBolinha; dica?: string }) {
  return (
    <span
      title={dica}
      className={cn('block shrink-0 rounded-full', TAMANHO[tamanho], nivel === 3 && ANEL[tamanho], COR_DO_NIVEL[nivel])}
    />
  );
}

/** "Ana, 16/12: morno". */
export function dicaDaPessoa(p: PessoaDoAnuncioDaMeta): string {
  const situacao = contaComoCliente(p) ? TEXTO_DO_NIVEL[nivelDaPessoa(p)] : `${temperaturaNoCartao(p).toLowerCase()}, fora da conta`;
  return `${nomeDaPessoa(p)}, ${diaMes(p.chegou_em)}: ${situacao}`;
}

/** As bolinhas de um grupo de pessoas; `resumo` é o que o leitor de tela diz no lugar. */
export function Bolinhas({
  pessoas,
  resumo,
  tamanho = 'grande',
  className,
}: {
  pessoas: readonly PessoaDoAnuncioDaMeta[];
  resumo: string;
  tamanho?: TamanhoDaBolinha;
  className?: string;
}) {
  return (
    <span role="img" aria-label={resumo} className={cn('flex flex-wrap', tamanho === 'media' ? 'gap-1' : 'gap-[5px]', className)}>
      {pessoas.map((p) => (
        <Bolinha key={p.conversation_id} nivel={nivelDaPessoa(p)} tamanho={tamanho} dica={dicaDaPessoa(p)} />
      ))}
    </span>
  );
}

const LEGENDA: ReadonlyArray<{ nivel: Nivel; texto: string }> = [
  { nivel: 3, texto: 'Quente' },
  { nivel: 2, texto: 'Morno' },
  { nivel: 1, texto: 'Continuou a conversa' },
  { nivel: 0, texto: 'Não respondeu mais' },
];

export function Legenda() {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-foreground/85">
      {LEGENDA.map((l) => (
        <li key={l.nivel} className="inline-flex items-center gap-[7px]">
          <Bolinha nivel={l.nivel} />
          {l.texto}
        </li>
      ))}
    </ul>
  );
}

/** A temperatura mais alta a que a pessoa chegou. */
export function ChipDoPico({ p }: { p: PessoaDoAnuncioDaMeta }) {
  const nivel = contaComoCliente(p) ? nivelDaPessoa(p) : 0;
  return (
    <span
      className={cn(
        'inline-flex rounded-full px-[11px] py-[3px] text-[13px] font-semibold whitespace-nowrap',
        nivel === 3
          ? 'bg-[var(--am-chip-quente)] text-[var(--am-chip-quente-texto)]'
          : nivel === 2
            ? 'bg-[var(--am-chip-morno)] text-[var(--am-chip-morno-texto)]'
            : nivel === 1
              ? 'bg-[var(--am-suave)] text-[var(--am-suave-texto)]'
              : 'bg-[var(--am-chip-neutro)] text-[var(--am-chip-neutro-texto)]',
      )}
    >
      {temperaturaNoCartao(p)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Foto, botões e abas
// ---------------------------------------------------------------------------

/** A foto do imóvel do anúncio; sem imóvel, a da Meta; sem nenhuma, nada. */
export function fotoDoAnuncio(anuncios: readonly AnuncioDaMetaComPessoas[]): string | null {
  const doCrm = anuncios.find((a) => a.foto)?.foto;
  if (doCrm) return urlDaFoto(doCrm);
  return anuncios.find((a) => a.foto_da_meta)?.foto_da_meta ?? null;
}

/** A foto, ou a letra do anúncio quando não há foto (ou ela não carrega). */
export function FotoOuLetra({
  url,
  nome,
  alt = '',
  className,
  letraClassName,
}: {
  url: string | null;
  nome: string;
  alt?: string;
  className?: string;
  letraClassName?: string;
}) {
  const [quebrou, setQuebrou] = useState<string | null>(null);
  const temFoto = url !== null && quebrou !== url;
  return (
    <span className={cn('relative grid shrink-0 place-items-center overflow-hidden bg-[#123f3b]', className)}>
      {temFoto ? (
        // eslint-disable-next-line @next/next/no-img-element -- foto do balde público, sem otimizador do Next
        <img
          src={url}
          alt={alt}
          decoding="async"
          className="absolute inset-0 size-full object-cover"
          onError={() => setQuebrou(url)}
        />
      ) : (
        <span aria-hidden="true" className={cn('font-heading leading-none font-extrabold text-[#bfdcd7]', letraClassName)}>
          {letraDoGrupo(nome)}
        </span>
      )}
    </span>
  );
}

/** O botão que é só texto, com a área de toque inteira. */
export function BotaoLiso({ className, ...props }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className={cn(
        'min-h-11 rounded-md text-left text-sm font-semibold whitespace-nowrap text-primary underline-offset-4 hover:underline disabled:opacity-50',
        FOCO,
        className,
      )}
      {...props}
    />
  );
}

/** Uma fileira de abas que rola de lado quando não cabe. */
export function Abas<T extends string>({
  rotulo,
  itens,
  atual,
  aoEscolher,
  className,
  itemClassName,
}: {
  rotulo: string;
  itens: ReadonlyArray<{ valor: T; texto: string }>;
  atual: T;
  aoEscolher: (valor: T) => void;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <div
      role="group"
      aria-label={rotulo}
      className={cn('flex gap-1 overflow-x-auto rounded-[14px] p-1 [scrollbar-width:none]', className)}
    >
      {itens.map((i) => (
        <button
          key={i.valor}
          type="button"
          aria-pressed={i.valor === atual}
          onClick={(e) => {
            e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            aoEscolher(i.valor);
          }}
          className={cn(
            'min-h-11 shrink-0 grow rounded-[11px] px-3 text-sm font-semibold whitespace-nowrap transition-colors',
            'focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none focus-visible:ring-inset',
            i.valor === atual ? 'bg-primary text-primary-foreground' : 'text-foreground/75 hover:bg-foreground/5',
            itemClassName,
          )}
        >
          {i.texto}
        </button>
      ))}
    </div>
  );
}

export function Aviso({ children }: { children: ReactNode }) {
  return <div className={cn(CARTAO, 'px-5 py-6 text-[15px] text-muted-foreground md:px-6')}>{children}</div>;
}
