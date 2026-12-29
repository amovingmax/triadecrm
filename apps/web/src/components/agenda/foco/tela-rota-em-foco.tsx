'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { Navigation } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

import { ErroDaAgendaNaTela } from '../estados';
import { linkDoWazePorBusca } from '../rota-tipos';
import { type Compromisso, type Dia } from '../tipos';
import { useAnunciosDasVisitas } from './dados';
import { FichaDaAgenda } from './ficha-do-foco';
import { Esqueleto, FaixaDaSemana, Moldura, SoLeitura, type ComumDoFoco } from './moldura';
import { useAgora, usePendencias } from './pendencias';
import { assuntoDe, dataDoDia, horaNaLista, nomeDoDia, primeiroNome, situacaoDe } from './regra';
import { contarSaidas, rotaDoDiaNaImova, trajetoDe } from './rota';

/**
 * A ABA ROTA EM "DIA EM FOCO" (29/12/2026, só na Imova): para onde ir, em que ordem, com o
 * endereço à vista e o mapa a um toque. Tocar no cliente abre a mesma ficha da aba Dia.
 */
export function TelaRotaEmFoco({ comum }: { comum: ComumDoFoco }) {
  const { dia, hoje, itens, carregando, erro, aoIrParaDia } = comum;
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const agora = useAgora(comum.agoraIso);
  const { frase } = usePendencias(comum, agora);
  const anuncios = useAnunciosDasVisitas(itens);

  const { paradas, semEndereco, passadas, daEquipe } = rotaDoDiaNaImova(itens, dia, agora);
  const trajeto = trajetoDe(paradas);
  const todos = [...paradas.map((p) => p.c), ...semEndereco, ...passadas];
  const apontado = todos.find((c) => c.taskId === escolhido) ?? null;
  const mostrado = apontado ?? todos[0] ?? null;

  const voltar = useCallback(() => setEscolhido(null), []);
  const irPara = useCallback(
    (novo: Dia) => {
      setEscolhido(null);
      aoIrParaDia(novo);
    },
    [aoIrParaDia],
  );
  const trocarPessoa = (id: string) => {
    setEscolhido(null);
    comum.aoTrocarPessoa(id);
  };
  const linha = (c: Compromisso, detalhe: ReactNode, depois?: ReactNode, apagada = false) => (
    <LinhaDaRota
      key={c.taskId}
      c={c}
      detalhe={detalhe}
      ativo={c === mostrado}
      apagada={apagada}
      aoAbrir={() => setEscolhido(c.taskId)}
    >
      {depois}
    </LinhaDaRota>
  );

  return (
    <Moldura
      comum={comum}
      titulo={nomeDoDia(dia)}
      subtitulo={`${dataDoDia(dia)}${dia === hoje ? ', hoje' : ''}`}
      marcar={comum.aoMarcar ? { rotulo: 'Marcar compromisso', aoClicar: comum.aoMarcar } : null}
      aoIr={irPara}
      aoTrocarPessoa={trocarPessoa}
      faixa={
        <FaixaDaSemana dia={dia} hoje={hoje} contagem={contarSaidas(itens)} aoEscolher={irPara} />
      }
      frase={frase}
      aoAbrirFila={() => comum.aoAbrirNoDia(dia, { fila: true })}
      cobrindo={apontado !== null}
      aoVoltar={voltar}
      painel={
        mostrado && !carregando && !erro ? (
          <FichaDaAgenda
            comum={comum}
            compromisso={mostrado}
            anuncios={anuncios}
            agora={agora}
            aoVoltar={voltar}
            aoRemarcar={irPara}
          />
        ) : null
      }
    >
      <div
        className={cn(
          'flex flex-1 flex-col px-5 pt-5 lg:px-0 lg:pt-6',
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
            {trajeto ? (
              <div className="pb-4 lg:px-5">
                <Button
                  asChild
                  className="toque h-[50px] w-full text-[15px] font-semibold lg:h-11 lg:bg-white lg:bg-none lg:text-[#0f3a37]"
                >
                  <a href={trajeto.url} target="_blank" rel="noopener noreferrer">
                    <Navigation aria-hidden="true" />
                    Abrir o trajeto no Google Maps
                  </a>
                </Button>
                {trajeto.foraDoLink > 0 ? (
                  <p className="pt-2.5 text-sm leading-normal text-muted-foreground lg:text-[#a5c3be]">
                    {trajeto.foraDoLink === 1
                      ? 'A última parada não cabe no mesmo link. Use o mapa dela.'
                      : `As ${trajeto.foraDoLink} últimas paradas não cabem no mesmo link. Use o mapa de cada uma.`}
                  </p>
                ) : null}
              </div>
            ) : null}

            {todos.length === 0 ? (
              <p className="text-[15px] leading-normal text-muted-foreground lg:px-5 lg:text-[#a5c3be]">
                Nenhuma visita para sair de casa neste dia.
              </p>
            ) : null}

            {paradas.length > 0 ? (
              <ol aria-label="Paradas do dia">
                {paradas.map((p) => linha(p.c, p.endereco, <Mapas busca={p.busca} />))}
              </ol>
            ) : null}
            {semEndereco.length > 0 ? (
              <ul aria-label="Sem endereço">
                {semEndereco.map((c) =>
                  linha(
                    c,
                    <span className="font-semibold text-menta-texto lg:text-[#ffb27a]">
                      Sem endereço: fica fora do trajeto
                    </span>,
                  ),
                )}
              </ul>
            ) : null}
            {passadas.length > 0 ? (
              <ul aria-label="Já passaram">
                {passadas.map((c) => {
                  const situacao = situacaoDe(c, agora);
                  return linha(
                    c,
                    <span
                      className={cn(
                        situacao.pede && 'font-semibold text-menta-texto lg:text-[#ffb27a]',
                      )}
                    >
                      {situacao.pede ? situacao.texto : `${assuntoDe(c)} · ${situacao.texto}`}
                    </span>,
                    null,
                    true,
                  );
                })}
              </ul>
            ) : null}

            {daEquipe.length > 0 ? (
              <div className="flex flex-col items-start pt-4 lg:px-5">
                {daEquipe.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => trocarPessoa(p.id)}
                    className="toque min-h-11 rounded-sm text-left text-[15px] text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 lg:min-h-9 lg:text-[#d6e7e4] lg:focus-visible:ring-white/50"
                  >
                    Ver a rota de {primeiroNome(p.nome)} ({p.quantas})
                  </button>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
    </Moldura>
  );
}

function LinhaDaRota({
  c,
  detalhe,
  ativo,
  apagada,
  aoAbrir,
  children,
}: {
  c: Compromisso;
  detalhe: ReactNode;
  ativo: boolean;
  apagada: boolean;
  aoAbrir: () => void;
  children?: ReactNode;
}) {
  return (
    <li
      className={cn(
        'border-t first:border-t-0 lg:mb-1 lg:rounded-xl lg:border-0 lg:px-5',
        ativo ? 'lg:bg-[#24605a]' : 'lg:hover:bg-white/6',
      )}
    >
      <button
        type="button"
        onClick={aoAbrir}
        aria-current={ativo ? 'true' : undefined}
        className={cn(
          'toque grid w-full grid-cols-[62px_minmax(0,1fr)] items-start pt-3.5 text-left text-[15px] leading-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:grid-cols-[72px_minmax(0,1fr)] lg:text-white lg:focus-visible:ring-white/50',
          children ? 'pb-0.5' : 'pb-3.5',
          apagada && 'text-muted-foreground',
          apagada && !ativo && 'lg:text-[#a5c3be]',
        )}
      >
        <span className={cn('numerico', horaNaLista(c) === 'Sem hora' && 'pr-2 text-[13px]')}>
          {horaNaLista(c)}
        </span>
        <span className="min-w-0">
          <strong className="block text-base leading-snug font-semibold break-words">
            {c.organizacao}
          </strong>
          <span
            className={cn(
              'block text-sm leading-normal break-words text-muted-foreground',
              ativo ? 'lg:text-[#d6e7e4]' : 'lg:text-[#a5c3be]',
            )}
          >
            {detalhe}
          </span>
        </span>
      </button>
      {children}
    </li>
  );
}

/** Uma parada só, em qualquer um dos dois mapas. */
function Mapas({ busca }: { busca: string }) {
  const classe =
    'toque flex min-h-11 items-center rounded-sm text-[15px] font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 lg:min-h-10 lg:text-sm lg:text-white lg:focus-visible:ring-white/50';
  return (
    <div className="flex gap-6 pb-1.5 pl-[62px] lg:pl-[72px]">
      <a
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(busca)}`}
        target="_blank"
        rel="noopener noreferrer"
        className={classe}
      >
        Google Maps
      </a>
      <a
        href={linkDoWazePorBusca(busca)}
        target="_blank"
        rel="noopener noreferrer"
        className={classe}
      >
        Waze
      </a>
    </div>
  );
}
