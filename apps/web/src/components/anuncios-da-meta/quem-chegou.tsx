'use client';

import Link from 'next/link';
import { Copy } from 'lucide-react';

import { linkDaConversa } from '@/components/relatorios/dados-imova';
import type { PessoaDoAnuncioDaMeta } from '@/components/relatorios/dados-vende';
import { diaMes, horaEmNatal, inteiro } from '@/components/relatorios/formatos-vende';

import { copiarEAvisar } from './copiar';
import { quemAtende, situacaoDaPessoa, telefoneDaPessoa } from './formatos';
import { emOrdemDeLista, lugarDaPessoa, nomeDaPessoa, porqueDaTemperatura } from './painel-regras';
import { ChipDoPico } from './pecas';

const PEQUENO = 'block text-[13px] leading-snug text-muted-foreground';

/** O número inteiro, com o botão de copiar só ele. */
export function NumeroDoWhatsApp({ p }: { p: PessoaDoAnuncioDaMeta }) {
  const numero = telefoneDaPessoa(p.telefone);
  if (!p.telefone) return <span className="text-[13px] text-muted-foreground">{numero}</span>;
  return (
    <span className="inline-flex items-center gap-0.5 text-[13px] text-muted-foreground">
      <span className="numerico whitespace-nowrap">{numero}</span>
      <button
        type="button"
        aria-label={`Copiar o número de ${p.nome ?? 'quem não tem nome'}`}
        title="Copiar o número"
        onClick={() => void copiarEAvisar(p.telefone ?? '', `Número copiado: ${numero}`)}
        className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-primary transition-colors after:absolute after:-inset-2 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
      >
        <Copy aria-hidden="true" className="size-3.5" />
      </button>
    </span>
  );
}

/**
 * Quem chegou por um anúncio, uma linha por pessoa: até onde a conversa foi e por quê, como
 * e onde chamou, quando, e em que pé está. Quem foi mais longe vem primeiro; proprietário e
 * parceiro ficam no fim, fora da conta. O nome abre a conversa.
 */
export function QuemChegou({ pessoas }: { pessoas: readonly PessoaDoAnuncioDaMeta[] }) {
  return (
    <ul>
      {emOrdemDeLista(pessoas).map((p) => (
        <li
          key={p.conversation_id}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 border-t border-[var(--am-linha)] py-3 text-[15px] @min-[761px]/am:grid-cols-[1.45fr_2fr_1fr_0.75fr_1.15fr]"
        >
          <div className="min-w-0">
            <Link
              href={linkDaConversa(p.organization_id, p.conversation_id)}
              title="Abrir a conversa"
              className="relative rounded-sm font-bold underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-2 [overflow-wrap:anywhere] hover:underline focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
            >
              {nomeDaPessoa(p)}
            </Link>
            <span className="block">
              <NumeroDoWhatsApp p={p} />
            </span>
          </div>
          <div className="col-span-2 row-start-2 min-w-0 @min-[761px]/am:col-span-1 @min-[761px]/am:row-start-auto">
            <ChipDoPico p={p} />
            <span className={`${PEQUENO} pt-1`}>{porqueDaTemperatura(p)}</span>
          </div>
          <div className="col-start-1 row-start-3 min-w-0 @min-[761px]/am:col-start-auto @min-[761px]/am:row-start-auto">
            {p.como_chamou === 'botao' ? 'Botão pronto' : p.como_chamou === 'propria' ? 'Escreveu' : 'Sem o código'}
            <span className={PEQUENO}>
              {[p.onde === 'instagram' ? 'Instagram' : p.onde === 'facebook' ? 'Facebook' : null, lugarDaPessoa(p.telefone)]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <div className="numerico col-start-2 row-start-1 text-right @min-[761px]/am:col-start-auto @min-[761px]/am:row-start-auto @min-[761px]/am:text-left">
            {diaMes(p.chegou_em)}
            <span className={PEQUENO}>{horaEmNatal(p.chegou_em)}</span>
            {p.cliques > 1 ? (
              <span className={PEQUENO} title={p.voltou_em ? `A última em ${diaMes(p.voltou_em)}` : undefined}>
                tocou {inteiro(p.cliques)} vezes
              </span>
            ) : null}
          </div>
          <div className="col-start-2 row-start-3 min-w-0 text-right @min-[761px]/am:col-start-auto @min-[761px]/am:row-start-auto @min-[761px]/am:text-left">
            {situacaoDaPessoa(p)}
            <span className={PEQUENO}>{p.responsavel ? `com ${quemAtende(p.responsavel)}` : 'sem responsável'}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
