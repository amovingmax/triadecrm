'use client';

import { cn } from '@/lib/utils';

import { ErroDaAgendaNaTela } from '../estados';
import {
  chaveDoCompromisso,
  contarPorDia,
  diaDoInstante,
  diasDaSemana,
  inicioDaSemana,
  numeroDoDia,
  rotuloDiaPorExtenso,
  rotuloSemanaCurto,
  type Compromisso,
  type Dia,
} from '../tipos';
import { Esqueleto, FaixaDaSemana, Moldura, nomeDaPessoa, type ComumDoFoco } from './moldura';
import { useAgora, usePendencias } from './pendencias';
import {
  assuntoDe,
  dataDoDia,
  faixaDaSemana,
  horaNaLista,
  jaPassou,
  nomeDoDia,
  ordenarODia,
  primeiroNome,
  situacaoDe,
  tituloDaSemana,
} from './regra';

/**
 * A ABA SEMANA EM "DIA EM FOCO" (29/12/2026, só na Imova): os sete dias de uma vez.
 *
 * No computador, sete colunas embaixo da faixa em petróleo, sem caixa nem selo. No celular, os
 * dias um embaixo do outro, e a faixa do topo pula para o dia tocado. Tocar num compromisso
 * abre a ficha dele na aba Dia, e o voltar traz a semana de volta.
 */
export function TelaSemanaEmFoco({ comum }: { comum: ComumDoFoco }) {
  const { dia, hoje, itens, carregando, erro, contexto } = comum;
  const agora = useAgora(comum.agoraIso);
  const { frase } = usePendencias(comum, agora);
  const inicio = inicioDaSemana(dia);
  const dias = diasDaSemana(inicio);
  const abertos = itens.filter((c) => !c.concluido).length;
  const doDia = (d: Dia) => ordenarODia(itens.filter((c) => diaDoInstante(c.quando) === d));
  const abrirDia = (d: Dia) => comum.aoAbrirNoDia(d, {});

  return (
    <Moldura
      comum={comum}
      larga
      titulo={tituloDaSemana(inicio, hoje)}
      subtitulo={
        <>
          {faixaDaSemana(inicio)}
          {carregando ? null : (
            <span className="block lg:inline">
              <span className="max-lg:hidden">. </span>
              {abertos === 0
                ? 'Nada em aberto'
                : `${abertos} ${abertos === 1 ? 'compromisso aberto' : 'compromissos abertos'}`}
              {comum.comAEquipe ? <span className="max-lg:hidden">, com a equipe</span> : null}
            </span>
          )}
        </>
      }
      marcar={comum.aoMarcar ? { rotulo: 'Marcar compromisso', aoClicar: comum.aoMarcar } : null}
      faixa={
        <>
          <FaixaDaSemana
            className="lg:hidden"
            dia={inicio}
            ativo={hoje}
            hoje={hoje}
            contagem={contarPorDia(itens)}
            aoEscolher={(d) =>
              document
                .getElementById(`semana-${d}`)
                ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
            }
          />
          <div className="-mx-3 hidden grid-cols-7 lg:grid">
            {dias.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => abrirDia(d)}
                aria-label={`Abrir ${rotuloDiaPorExtenso(d)}`}
                aria-current={d === hoje ? 'date' : undefined}
                className={cn(
                  'toque flex items-baseline gap-2 border-b-[3px] px-3 pt-1 pb-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-white/50',
                  d === hoje
                    ? 'border-[#f38121] text-white'
                    : 'border-transparent text-[#a5c3be] hover:text-white',
                )}
              >
                <span className="numerico font-heading text-[24px] leading-none font-semibold">
                  {numeroDoDia(d)}
                </span>
                <span className="inline-block text-[15px] first-letter:uppercase">
                  {d === hoje ? 'Hoje' : rotuloSemanaCurto(d)}
                </span>
              </button>
            ))}
          </div>
        </>
      }
      frase={frase}
      aoAbrirFila={() => comum.aoAbrirNoDia(dia, { fila: true })}
    >
      <div
        className={cn(
          'flex flex-1 flex-col px-5 lg:px-5',
          comum.desatualizado && 'pointer-events-none opacity-60',
        )}
        aria-busy={carregando || comum.desatualizado}
      >
        {comum.soLeitura ? (
          <p className="pt-4 text-[15px] text-muted-foreground lg:px-3">
            Agenda de {nomeDaPessoa(comum) ?? 'outra pessoa'}, só leitura
          </p>
        ) : null}
        {carregando ? (
          <>
            <div className="pt-6 lg:hidden">
              <Esqueleto />
            </div>
            <div className="hidden animate-pulse grid-cols-7 pt-5 lg:grid" aria-hidden="true">
              {dias.map((d) => (
                <div key={d} className="flex flex-col gap-2.5 px-3">
                  <span className="h-3.5 w-10 rounded bg-muted" />
                  <span className="h-4 w-4/5 rounded bg-muted" />
                  <span className="h-3 w-3/5 rounded bg-muted" />
                </div>
              ))}
            </div>
          </>
        ) : erro ? (
          <div className="pt-6">
            <ErroDaAgendaNaTela {...erro} />
          </div>
        ) : (
          <div className="lg:grid lg:flex-1 lg:grid-cols-7">
            {dias.map((d) => {
              const lista = doDia(d);
              const feriado = contexto.feriados.includes(d);
              return (
                <section
                  key={d}
                  id={`semana-${d}`}
                  aria-label={rotuloDiaPorExtenso(d)}
                  className="scroll-mt-16 border-b py-5 last:border-b-0 lg:min-w-0 lg:border-r lg:border-b-0 lg:py-3 lg:last:border-r-0"
                >
                  <h3 className="lg:hidden">
                    <button
                      type="button"
                      onClick={() => abrirDia(d)}
                      className="toque flex min-h-11 w-full items-baseline gap-2 rounded-sm text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <span className="font-heading text-[22px] leading-tight font-semibold tracking-[-0.01em]">
                        {d === hoje ? 'Hoje' : nomeDoDia(d)}
                      </span>
                      <span className="text-[15px] text-muted-foreground">
                        {dataDoDia(d)}
                        {feriado ? ', feriado' : ''}
                      </span>
                    </button>
                  </h3>
                  {feriado ? (
                    <p className="px-3 pb-1 text-sm text-muted-foreground max-lg:hidden">Feriado</p>
                  ) : null}
                  {lista.length === 0 ? (
                    <p className="text-[15px] text-muted-foreground lg:sr-only">Nada marcado</p>
                  ) : (
                    <ul>
                      {lista.map((c) => (
                        <li key={chaveDoCompromisso(c)}>
                          <ItemDaSemana
                            c={c}
                            agora={agora}
                            aoAbrir={() => comum.aoAbrirNoDia(d, { alvo: c.taskId })}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </Moldura>
  );
}

/** Um compromisso na semana: a hora, quem, onde, e o laranja só no que espera alguém. */
function ItemDaSemana({
  c,
  agora,
  aoAbrir,
}: {
  c: Compromisso;
  agora: number;
  aoAbrir: () => void;
}) {
  const situacao = situacaoDe(c, agora);
  const feito = !situacao.pede && (c.concluido || jaPassou(c, agora));
  const quem = c.daAgendaDe ? primeiroNome(c.daAgendaDe) : null;
  return (
    <button
      type="button"
      onClick={aoAbrir}
      className={cn(
        'toque grid w-full grid-cols-[62px_minmax(0,1fr)] py-2.5 text-left text-[15px] leading-normal outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50',
        'lg:mx-1 lg:block lg:w-[calc(100%-0.5rem)] lg:rounded-xl lg:px-2 lg:text-sm',
        feito && 'text-muted-foreground',
      )}
    >
      <span
        className={cn('numerico lg:block', horaNaLista(c) === 'Sem hora' && 'pr-2 text-[13px]')}
      >
        {horaNaLista(c)}
        {quem ? <span className="text-muted-foreground max-lg:hidden"> · {quem}</span> : null}
      </span>
      <span className="min-w-0 lg:block">
        <strong className="block text-base leading-snug font-semibold break-words lg:text-[15px]">
          {c.organizacao}
        </strong>
        <span className="block text-sm leading-normal text-muted-foreground lg:line-clamp-2 lg:text-[13px]">
          {assuntoDe(c)}
          {quem ? <span className="lg:hidden"> · {quem}</span> : null}
        </span>
        {/* "Marcada" é o normal: repetir em cada linha só enche a semana. */}
        {situacao.texto === 'Marcada' ? null : (
          <span
            className={cn(
              'block text-sm leading-normal lg:text-[13px]',
              situacao.pede ? 'font-semibold text-menta-texto' : 'text-muted-foreground',
            )}
          >
            {situacao.texto}
          </span>
        )}
      </span>
    </button>
  );
}
