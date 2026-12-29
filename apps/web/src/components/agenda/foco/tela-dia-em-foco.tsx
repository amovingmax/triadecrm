'use client';

import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { cn } from '@/lib/utils';

import { livresDoDia } from '../acoes-reuniao';
import { ErroDaAgendaNaTela } from '../estados';
import {
  chaveDoCompromisso,
  contarPorDia,
  diaDoInstante,
  ehFimDeSemana,
  horaEmNatal,
  rotuloDiaPorExtenso,
  type Compromisso,
  type Dia,
  type Visao,
} from '../tipos';
import { useAnunciosDasVisitas, type AnuncioDaVisita } from './dados';
import { FichaDaAgenda } from './ficha-do-foco';
import { FilaDoFoco } from './fila-do-foco';
import { Esqueleto, FaixaDaSemana, Moldura, SoLeitura, type ComumDoFoco } from './moldura';
import { useAgora, usePendencias } from './pendencias';
import {
  abertoAoChegar,
  acharNoDia,
  assuntoDe,
  dataDoDia,
  horaNaLista,
  jaPassou,
  nomeDoDia,
  ordenarODia,
  primeiroNome,
  proximoDoDia,
  situacaoDe,
} from './regra';

/** Com o que a aba Dia abre quando outra aba manda para ela. */
export interface ChegadaNoDia {
  alvo: string | null;
  fila: boolean;
  /** A aba de onde a pessoa veio: o voltar leva de volta. */
  origem: Visao | null;
}

/**
 * A ABA DIA EM "DIA EM FOCO" (29/12/2026, só na Imova; protótipo 2 escolhido pelo usuário).
 *
 * No computador, o dia à esquerda e o compromisso escolhido à direita, já aberto no próximo.
 * No celular, um depois do outro: a lista, com o próximo em destaque, e a ficha por cima da
 * tela toda. Uma cor só; o laranja aparece apenas no que espera alguém.
 */
export function TelaDiaEmFoco({ comum, chegada }: { comum: ComumDoFoco; chegada: ChegadaNoDia }) {
  const { usuarioId, usuarioNome, pessoa, contexto, hoje, dia, itens, carregando, erro } = comum;
  const { aoIrParaDia, aoTrocarVisao } = comum;
  const [escolhido, setEscolhido] = useState<string | null>(chegada.alvo);
  const [naFila, setNaFila] = useState(chegada.fila);
  const [origem, setOrigem] = useState<Visao | null>(chegada.origem);
  const agora = useAgora(comum.agoraIso);
  const { fila, pedidos, esperando, frase } = usePendencias(comum, agora);
  const daPropriaPessoa = pessoa === usuarioId;

  const doDia = ordenarODia(itens.filter((c) => diaDoInstante(c.quando) === dia));
  const proximo = dia === hoje ? proximoDoDia(doDia, agora) : null;
  const apontado = acharNoDia(doDia, escolhido);
  const filaAberta = naFila && apontado === null;
  const mostrado = apontado ?? abertoAoChegar(doDia, agora);
  const anuncios = useAnunciosDasVisitas(itens);

  /** Toda escolha feita aqui dentro: o voltar passa a ser o desta aba. */
  const abrir = useCallback((alvo: string | null, comFila = false) => {
    setOrigem(null);
    setNaFila(comFila);
    setEscolhido(alvo);
  }, []);
  const irPara = useCallback(
    (novo: Dia) => {
      abrir(null);
      aoIrParaDia(novo);
    },
    [abrir, aoIrParaDia],
  );
  const voltar = useCallback(() => {
    if (origem !== null) aoTrocarVisao(origem);
    else if (escolhido !== null) setEscolhido(null);
    else setNaFila(false);
  }, [origem, escolhido, aoTrocarVisao]);

  return (
    <Moldura
      comum={comum}
      titulo={nomeDoDia(dia)}
      subtitulo={`${dataDoDia(dia)}${dia === hoje ? ', hoje' : ''}`}
      marcar={comum.aoMarcar ? { rotulo: 'Marcar compromisso', aoClicar: comum.aoMarcar } : null}
      aoIr={irPara}
      aoTrocarPessoa={(id) => {
        abrir(null);
        comum.aoTrocarPessoa(id);
      }}
      faixa={
        <FaixaDaSemana dia={dia} hoje={hoje} contagem={contarPorDia(itens)} aoEscolher={irPara} />
      }
      frase={frase}
      filaAberta={filaAberta}
      aoAbrirFila={() => abrir(null, true)}
      cobrindo={apontado !== null || filaAberta}
      aoVoltar={voltar}
      painel={
        filaAberta ? (
          <FilaDoFoco
            usuarioId={usuarioId}
            usuarioNome={usuarioNome}
            fila={fila}
            pedidos={pedidos}
            esperando={esperando}
            comAvisos={daPropriaPessoa}
            agora={agora}
            hoje={hoje}
            aoAbrir={(c) => {
              abrir(c.taskId, true);
              aoIrParaDia(diaDoInstante(c.quando));
            }}
            aoIrParaDia={(novo, alvo) => {
              abrir(alvo ?? null, Boolean(alvo));
              aoIrParaDia(novo);
            }}
            aoVoltar={voltar}
          />
        ) : mostrado && !carregando && !erro ? (
          <FichaDaAgenda
            comum={comum}
            compromisso={mostrado}
            anuncios={anuncios}
            agora={agora}
            aoVoltar={voltar}
            aoRemarcar={(novo) => {
              irPara(novo);
              // A visita nova tem outra tarefa: ela é achada pelo cliente.
              setEscolhido(mostrado.organizationId);
            }}
          />
        ) : null
      }
    >
      <div
        className={cn(
          'flex flex-1 flex-col px-5 pt-4 lg:px-0 lg:pt-6',
          comum.desatualizado && 'pointer-events-none opacity-60',
        )}
        aria-busy={carregando || comum.desatualizado}
      >
        <SoLeitura comum={comum} />
        {carregando ? (
          <Esqueleto />
        ) : erro ? (
          <ErroDaAgendaNaTela {...erro} />
        ) : (
          <>
            {proximo ? (
              <CartaoDoProximo
                c={proximo}
                agora={agora}
                foto={fotoDe(proximo, anuncios)}
                aoAbrir={() => abrir(proximo.taskId)}
              />
            ) : null}
            {doDia.length > 0 ? (
              <ul aria-label={rotuloDiaPorExtenso(dia)}>
                {doDia.map((c) => (
                  <li
                    key={chaveDoCompromisso(c)}
                    className={cn(
                      'border-t first:border-t-0 lg:border-0',
                      c === proximo && 'max-lg:hidden',
                      proximo && doDia[0] === proximo && '[&:nth-child(2)]:max-lg:border-t-0',
                    )}
                  >
                    <LinhaDoDia
                      c={c}
                      agora={agora}
                      ativo={!filaAberta && c === mostrado}
                      aoAbrir={() => abrir(c.taskId)}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[15px] leading-normal text-muted-foreground lg:px-5 lg:text-[#a5c3be]">
                {contexto.feriados.includes(dia)
                  ? 'Feriado. Nada marcado.'
                  : ehFimDeSemana(dia)
                    ? 'Fim de semana. Nada marcado.'
                    : 'Nada marcado neste dia.'}
              </p>
            )}
            <Livres dia={dia} donoId={pessoa} />
          </>
        )}
      </div>
    </Moldura>
  );
}

function fotoDe(c: Compromisso, anuncios: ReadonlyMap<string, AnuncioDaVisita>): string | null {
  return c.imovel?.anuncioId ? (anuncios.get(c.imovel.anuncioId)?.foto ?? null) : null;
}

/** Uma linha do dia: a hora, quem, e uma frase só. */
function LinhaDoDia({
  c,
  agora,
  ativo,
  aoAbrir,
}: {
  c: Compromisso;
  agora: number;
  ativo: boolean;
  aoAbrir: () => void;
}) {
  const situacao = situacaoDe(c, agora);
  const feito = !situacao.pede && (c.concluido || jaPassou(c, agora));
  const quem = c.daAgendaDe ? primeiroNome(c.daAgendaDe) : null;
  return (
    <button
      type="button"
      onClick={aoAbrir}
      aria-current={ativo ? 'true' : undefined}
      className={cn(
        'toque grid w-full grid-cols-[62px_minmax(0,1fr)] items-start py-3.5 text-left text-[15px] leading-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        'lg:mb-1 lg:grid-cols-[72px_minmax(0,1fr)_10px] lg:rounded-xl lg:px-5 lg:text-white lg:focus-visible:ring-white/50',
        ativo ? 'lg:bg-[#24605a]' : 'lg:hover:bg-white/6',
        feito && 'text-muted-foreground',
        feito && !ativo && 'lg:text-[#a5c3be]',
      )}
    >
      <span className={cn('numerico', horaNaLista(c) === 'Sem hora' && 'pr-2 text-[13px]')}>
        {horaNaLista(c)}
      </span>
      <span className="min-w-0">
        <strong className="block text-base leading-snug font-semibold break-words">
          {c.organizacao}
        </strong>
        <span className="block text-sm leading-normal lg:hidden">
          <span
            className={situacao.pede ? 'font-semibold text-menta-texto' : 'text-muted-foreground'}
          >
            {situacao.pede
              ? situacao.texto
              : [assuntoDe(c), situacao.texto, quem].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span
          className={cn(
            'hidden truncate text-sm leading-normal lg:block',
            ativo ? 'text-[#d6e7e4]' : 'text-[#a5c3be]',
          )}
        >
          {[assuntoDe(c), quem].filter(Boolean).join(' · ')}
        </span>
      </span>
      {situacao.pede ? (
        <span
          title={situacao.texto}
          className="mt-2 hidden size-[9px] rounded-full bg-[#f38121] lg:block"
        >
          <span className="sr-only">{situacao.texto}</span>
        </span>
      ) : null}
    </button>
  );
}

/** O próximo do dia, no celular: com a foto do imóvel quando ela existe. */
function CartaoDoProximo({
  c,
  agora,
  foto,
  aoAbrir,
}: {
  c: Compromisso;
  agora: number;
  foto: string | null;
  aoAbrir: () => void;
}) {
  const situacao = situacaoDe(c, agora);
  const quando =
    horaNaLista(c) === 'Sem hora' ? 'Próxima, sem hora' : `Próxima, às ${horaNaLista(c)}`;
  return (
    <button
      type="button"
      onClick={aoAbrir}
      className={cn(
        'toque relative mb-2 flex w-full flex-col justify-end overflow-hidden rounded-[22px] bg-[#0f3a37] p-[18px] text-left text-[15px] leading-normal text-white outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:hidden',
        foto && 'min-h-[216px]',
      )}
    >
      {foto ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto do balde público */}
          <img src={foto} alt="" className="absolute inset-0 size-full object-cover" />
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-linear-to-t from-[#0a2b29] from-15% via-[#0a2b29]/75 via-55% to-[#0a2b29]/5"
          />
        </>
      ) : null}
      <span className="relative font-semibold">
        {quando}
        {c.daAgendaDe ? `, com ${primeiroNome(c.daAgendaDe)}` : ''}
      </span>
      <strong className="relative py-0.5 font-heading text-[27px] leading-tight font-semibold tracking-[-0.015em] break-words">
        {c.organizacao}
      </strong>
      <span className="relative">{assuntoDe(c)}</span>
      <span className="relative flex items-center gap-2">
        {situacao.pede ? (
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[#f38121]" />
        ) : null}
        {situacao.texto}
      </span>
    </button>
  );
}

/** Os horários vagos do dia, em voz baixa. A mesma leitura da tira antiga. */
function Livres({ dia, donoId }: { dia: Dia; donoId: string }) {
  const consulta = useQuery({
    queryKey: ['agenda', 'livres', dia, donoId],
    queryFn: () => livresDoDia(dia, donoId),
    staleTime: 60_000,
  });
  const livres = consulta.data ?? [];
  if (livres.length === 0) return null;
  return (
    <p className="numerico pt-4 text-sm leading-relaxed text-muted-foreground lg:px-5 lg:text-[#a5c3be]">
      Livre às {livres.map((h) => horaEmNatal(h.inicio)).join(', ')}
    </p>
  );
}
