'use client';

import { useState } from 'react';
import {
  ArrowRightLeft,
  BadgeCheck,
  Banknote,
  Bot,
  BotOff,
  Building2,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  Clock,
  Handshake,
  Home,
  MapPin,
  MessageSquareDashed,
  Phone,
  PhoneMissed,
  Reply,
  Thermometer,
  ThumbsDown,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { Tabs as TabsPrimitive } from 'radix-ui';

import { cn } from '@/lib/utils';
import { ChipTemperatura } from '@/components/temperatura';

import type { AcaoDaConversa } from './acoes-da-conversa';
import type { Aviso, DitoPeloCliente, OQueAIaEntendeu, TomDoAviso } from './situacao-regra';

/**
 * A FICHA DA CONVERSA EM ABAS (29/12/2026, protótipo B escolhido pelo usuário).
 *
 * O que abre em "2 avisos": Agora (o que pede alguém, cada aviso com a sua ação), Cliente (o
 * que a IA entendeu dele) e Atendimento (quem atende, a IA, a janela, como chegou, o perfil).
 * Antes era tudo junto, em duas colunas da largura da conversa, e ele achou "bem poluído".
 *
 * Só desenha: quem lê e quem age é a `linha-da-situacao.tsx`.
 */
export type AcaoDaFicha = {
  rotulo: string;
  acionar: () => void;
  desligada?: boolean;
  /** O que a ação faz, no mouse em cima. */
  dica?: string;
};

export type AvisoDaFicha = Aviso & {
  acoes: readonly AcaoDaFicha[];
  /** "De Rita, hoje às 11:11. Vale até 05/01": de quem é a resposta guardada. */
  extra: string | null;
};

export type DadosDaFicha = {
  avisos: readonly AvisoDaFicha[];
  /** Alguma leitura falhou: a ficha diz que pode faltar aviso. */
  tentarDeNovo: (() => void) | null;
  /** A frase inteira da linha do topo, quando ela não coube lá. */
  fraseInteira: { rotulo: string | null; texto: string } | null;
  cliente: {
    entendeu: OQueAIaEntendeu | null;
    /** O resumo ainda não saiu, ou não vai sair: diz por quê. */
    semResumo: React.ReactNode;
    /** Só numa passagem antiga: quando foi, e o próximo passo que valia ali. */
    deQuando: string | null;
    passoDeAntes: string | null;
  };
  atendimento: {
    quem: string;
    detalheDeQuem: string | null;
    assumir: AcaoDaConversa | null;
    transferir: AcaoDaConversa | null;
    ia: {
      frase: string;
      atende: boolean;
      motivo: string | null;
      acao: AcaoDaConversa | null;
    } | null;
    janela: string;
    proximaAcao: string | null;
    concluida: string | null;
    ligacao: string | null;
    chegouPor: React.ReactNode;
    perfil: { nome: string; detalhe: string | null; acoes: readonly AcaoDaConversa[] } | null;
  };
};

type Aba = 'agora' | 'cliente' | 'atendimento';

export function FichaDaConversa({
  dados,
  peloResumo,
}: {
  dados: DadosDaFicha;
  /** Aberta pelo "Ver o resumo" do meio da conversa: começa no cliente. */
  peloResumo: boolean;
}) {
  const [aba, setAba] = useState<Aba>(() => (peloResumo ? 'cliente' : abaDeEntrada(dados)));
  const quantos = dados.avisos.length;
  return (
    <TabsPrimitive.Root
      value={aba}
      onValueChange={(v) => setAba(v as Aba)}
      className="flex flex-col gap-3 p-4"
    >
      <TabsPrimitive.List
        aria-label="Partes da ficha"
        className="flex rounded-full bg-wpp-busca p-1"
      >
        <Orelha valor="agora">
          Agora
          {quantos > 0 ? (
            <span className="numerico flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-menta px-1 text-[11px] font-bold text-menta-tinta">
              {quantos}
              <span className="sr-only">{quantos === 1 ? ' aviso' : ' avisos'}</span>
            </span>
          ) : null}
        </Orelha>
        <Orelha valor="cliente">Cliente</Orelha>
        <Orelha valor="atendimento">Atendimento</Orelha>
      </TabsPrimitive.List>
      <Painel valor="agora">
        <Agora dados={dados} />
      </Painel>
      <Painel valor="cliente">
        <Cliente dados={dados.cliente} />
      </Painel>
      <Painel valor="atendimento">
        <Atendimento dados={dados.atendimento} />
      </Painel>
    </TabsPrimitive.Root>
  );
}

/** Sem nada para resolver, a ficha abre em quem é o cliente; sem resumo, em quem atende. */
function abaDeEntrada(d: DadosDaFicha): Aba {
  if (d.avisos.length > 0 || d.tentarDeNovo || d.fraseInteira) return 'agora';
  return d.cliente.entendeu || d.cliente.semResumo ? 'cliente' : 'atendimento';
}

function Orelha({ valor, children }: { valor: Aba; children: React.ReactNode }) {
  return (
    <TabsPrimitive.Trigger
      value={valor}
      className="toque flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full text-[13.5px] font-medium text-wpp-suave outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-wpp-painel data-[state=active]:text-foreground data-[state=active]:shadow-sm pointer-coarse:h-11"
    >
      {children}
    </TabsPrimitive.Trigger>
  );
}

/** A altura mínima segura o painel: trocar de aba não o faz pular. */
function Painel({ valor, children }: { valor: Aba; children: React.ReactNode }) {
  return (
    <TabsPrimitive.Content
      value={valor}
      className="min-h-36 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </TabsPrimitive.Content>
  );
}

// ---------------------------------------------------------------- Agora

const ICONE_DO_AVISO: Record<string, LucideIcon> = {
  resposta: Reply,
  ligacao: PhoneMissed,
  guardada: MessageSquareDashed,
  retorno: CalendarClock,
  transferida: ArrowRightLeft,
  ganho: BadgeCheck,
};
const COR_DO_TOM: Record<TomDoAviso, string> = {
  urgente: 'bg-quente-fundo text-quente-texto',
  ia: 'bg-menta text-menta-tinta',
  calmo: 'bg-wpp-chip-ativo text-wpp-chip-ativo-texto',
};

function Agora({ dados }: { dados: DadosDaFicha }) {
  const { avisos, tentarDeNovo, fraseInteira } = dados;
  return (
    <div className="flex flex-col gap-2 text-[14px] leading-snug">
      {tentarDeNovo ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-wpp-suave">
          Não deu para ler tudo agora: pode faltar aviso aqui.
          <Pilula acao={{ rotulo: 'Tentar de novo', acionar: tentarDeNovo }} />
        </p>
      ) : null}
      {/* A linha do topo cortou a frase: aqui ela vem inteira. */}
      {fraseInteira ? (
        <p className="break-words">
          {fraseInteira.rotulo ? (
            <span className="font-semibold">{fraseInteira.rotulo}: </span>
          ) : null}
          {fraseInteira.texto}
        </p>
      ) : null}
      {avisos.length > 0 ? (
        <ul className="flex flex-col divide-y divide-wpp-linha">
          {avisos.map((a) => (
            <LinhaDoAviso key={a.id} aviso={a} />
          ))}
        </ul>
      ) : tentarDeNovo ? null : (
        <p className="py-1 text-wpp-suave">Nada pendente nesta conversa.</p>
      )}
    </div>
  );
}

function LinhaDoAviso({ aviso }: { aviso: AvisoDaFicha }) {
  const Icone = ICONE_DO_AVISO[aviso.id.split(':')[0] ?? ''] ?? CircleAlert;
  return (
    <li className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
      <span
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-full',
          COR_DO_TOM[aviso.tom],
        )}
      >
        <Icone className="size-4" aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-44 flex-1 break-words">
          <p className="font-semibold">{aviso.titulo}</p>
          {aviso.detalhe ? (
            <p className="mt-0.5 whitespace-pre-line text-wpp-suave">{aviso.detalhe}</p>
          ) : null}
          {aviso.prazo ? <p className="mt-0.5 text-quente-texto">{aviso.prazo}</p> : null}
          {aviso.extra ? <p className="mt-0.5 text-[13px] text-wpp-suave">{aviso.extra}</p> : null}
        </div>
        {aviso.acoes.length > 0 ? (
          <span className="flex flex-wrap gap-1.5">
            {aviso.acoes.map((a) => (
              <Pilula key={a.rotulo} acao={a} />
            ))}
          </span>
        ) : null}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- Cliente

const ICONE_DO_DITO: Record<DitoPeloCliente['id'], LucideIcon> = {
  procura: Home,
  orcamento: Banknote,
  imoveis: Building2,
  objecao: ThumbsDown,
};

function Cliente({ dados }: { dados: DadosDaFicha['cliente'] }) {
  const { entendeu, semResumo, deQuando, passoDeAntes } = dados;
  if (!entendeu) {
    return (
      <div className="flex flex-col gap-1 py-1 text-[14px] text-wpp-suave">
        {deQuando ? <p className="text-[13px]">{deQuando}</p> : null}
        {semResumo ?? <p>Ainda não há resumo deste cliente.</p>}
      </div>
    );
  }
  return (
    <>
      {deQuando ? <p className="pt-1 text-[13px] text-wpp-suave">{deQuando}</p> : null}
      <ul className="flex flex-col divide-y divide-wpp-linha">
        {entendeu.ditos.map((d) => (
          <Fato key={d.id} Icone={ICONE_DO_DITO[d.id]} detalhe={d.rotulo}>
            {d.texto}
          </Fato>
        ))}
        {entendeu.porquePassou ? (
          <Fato Icone={Bot} detalhe="Por que a IA passou">
            {entendeu.porquePassou}
          </Fato>
        ) : null}
        {passoDeAntes ? (
          <Fato Icone={ClipboardList} detalhe="Próximo passo naquela hora">
            {passoDeAntes}
          </Fato>
        ) : null}
        {entendeu.temperatura ? (
          <Fato Icone={Thermometer} detalhe={entendeu.temperatura.porque}>
            <span className="sr-only">Temperatura: </span>
            <ChipTemperatura temperatura={entendeu.temperatura.valor} />
          </Fato>
        ) : null}
      </ul>
      {entendeu.falta ? (
        <p className="border-t border-wpp-linha pt-2.5 text-[13px] text-wpp-suave">
          {entendeu.falta}
        </p>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- Atendimento

function Atendimento({ dados: d }: { dados: DadosDaFicha['atendimento'] }) {
  return (
    <ul className="flex flex-col divide-y divide-wpp-linha">
      <Fato
        Icone={UserRound}
        detalhe={d.detalheDeQuem}
        acoes={[d.assumir ? { ...d.assumir, rotulo: 'Assumir' } : null, d.transferir]}
      >
        {d.quem}
      </Fato>
      {d.ia ? (
        <Fato
          Icone={d.ia.atende ? Bot : BotOff}
          detalhe={d.ia.motivo}
          acoes={[d.ia.acao ? { ...d.ia.acao, rotulo: d.ia.atende ? 'Parar' : 'Ligar' } : null]}
        >
          {d.ia.frase}
        </Fato>
      ) : null}
      <Fato Icone={Clock} detalhe="Janela de 24 horas">
        {d.janela}
      </Fato>
      {d.concluida ? <Fato Icone={CircleCheck}>{d.concluida}</Fato> : null}
      {d.proximaAcao ? (
        <Fato Icone={ClipboardList} detalhe="Próxima ação">
          {d.proximaAcao}
        </Fato>
      ) : null}
      {d.ligacao ? (
        <Fato Icone={Phone} detalhe="Ligação pelo WhatsApp">
          {d.ligacao}
        </Fato>
      ) : null}
      {d.chegouPor ? (
        <Fato Icone={MapPin} detalhe="Por onde chegou">
          {d.chegouPor}
        </Fato>
      ) : null}
      {d.perfil ? (
        <Fato Icone={Handshake} detalhe={d.perfil.detalhe} acoes={d.perfil.acoes}>
          {d.perfil.nome}
        </Fato>
      ) : null}
    </ul>
  );
}

// ---------------------------------------------------------------- peças

/** Um fato: o valor em cima, o que ele é embaixo, e a ação à direita. */
function Fato({
  Icone,
  detalhe = null,
  acoes = [],
  children,
}: {
  Icone: LucideIcon;
  detalhe?: string | null;
  acoes?: readonly (AcaoDaConversa | null)[];
  children: React.ReactNode;
}) {
  const visiveis = acoes.filter((a): a is AcaoDaConversa => a !== null);
  return (
    <li
      className={cn(
        'flex gap-3 py-2.5 text-[14px] leading-snug',
        detalhe ? 'items-start' : 'items-center',
      )}
    >
      <Icone className="mt-px size-[18px] shrink-0 text-wpp-autor" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-32 flex-1 break-words">
          <div>{children}</div>
          {detalhe ? <p className="mt-0.5 text-[13px] text-wpp-suave">{detalhe}</p> : null}
        </div>
        {visiveis.length > 0 ? (
          <span className="flex flex-wrap gap-1.5">
            {visiveis.map((a) => (
              <Pilula key={a.id} acao={a} />
            ))}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function Pilula({ acao }: { acao: AcaoDaFicha }) {
  return (
    <button
      type="button"
      onClick={acao.acionar}
      disabled={acao.desligada}
      title={acao.dica}
      className="toque inline-flex h-8 shrink-0 items-center rounded-full border border-wpp-linha-forte bg-wpp-painel px-3 text-[13px] font-semibold whitespace-nowrap text-wpp-autor outline-none hover:bg-wpp-chip-ativo focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 pointer-coarse:h-11"
    >
      {acao.rotulo}
    </button>
  );
}
