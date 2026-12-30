'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Bot,
  CalendarClock,
  CheckCheck,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  Clock,
  Handshake,
  LockKeyhole,
  MessageSquareDashed,
  RefreshCw,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';

import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatarProximaAcao } from '@/components/parceiros/formatos';
import type { definicaoTemperatura } from '@/components/temperatura/escala-termica';
import { deQuemEAteQuando, useRespostasGuardadas } from '@/components/decisoes/resposta-guardada';
import { IA_QUE_ATENDE, useEstadoDaIa } from '@/components/ia-que-atende/na-conversa';
import { MudarRetorno, useRetornoCombinado } from '@/components/ia-que-atende/retorno-combinado';
import {
  detalheDoRetorno,
  fraseDoRetorno,
} from '@/components/ia-que-atende/retorno-combinado-dados';
import {
  SemResumoAinda,
  usePassagemEmDestaque,
} from '@/components/ia-que-atende/resumo-da-passagem';
import {
  equipeRespondeuDepois,
  proximoPassoDoDestaque,
  proximoPassoNoCartao,
} from '@/components/ia-que-atende/resumo-da-passagem-formatos';
import { useSituacaoDaLigacao } from '@/components/ligacao-whatsapp/botao-na-conversa';

import {
  CLASSE_DO_MENU,
  ItemDaAcao,
  type AcaoDaConversa,
  type AcoesDaConversa,
} from './acoes-da-conversa';
import { fraseDeConcluida, useConcluirConversa } from './concluir-conversa';
import { useFio, useGaveta } from './contexto-do-fio';
import { useResolvidaEm } from './espera-da-conversa';
import { FichaDaConversa, type AcaoDaFicha, type DadosDaFicha } from './ficha-da-conversa';
import { esperaPedeBotao, useJaResolvi } from './ja-resolvi';
import { usePerfilDaConversa, type AlvoDoPerfil } from './perfil-da-conversa';
import { CLIENTES_E_PARCEIROS, descricaoDoParceiro, rotuloDaParceria } from './perfil-regra';
import {
  avisosDaConversa,
  janelaNaLinha,
  oQueAIaEntendeu,
  oQueFazer,
  quando,
  quemAtende,
  rotuloDosAvisos,
  type OQueFazer,
} from './situacao-regra';
import { useUltimaTransferencia } from './transferir-conversa';
import type { EstadoDaJanela } from './tipos';

/**
 * A SITUAÇÃO DA CONVERSA NUMA LINHA (29/12/2026, protótipo A escolhido pelo usuário).
 *
 * Uma linha embaixo do cabeçalho: o que fazer agora, quanto falta da janela de 24 h, quem
 * atende e quantos avisos há. Tocar no número (ou na janela, ou no "Ver o resumo" do meio
 * da conversa) abre a FICHA por cima das mensagens, com o resto em três abas
 * (`ficha-da-conversa.tsx`). Antes eram até quatro faixas em cima das mensagens e quatro
 * cartões em cima da caixa de escrever.
 *
 * As contas (o que a linha diz, o que é aviso) estão em `situacao-regra.ts`. Aqui só se
 * lê e se junta o que a ficha mostra; nada escreve além das ações de sempre
 * (`acoes-da-conversa.tsx`, "Já resolvi", "Reabrir", o perfil e o "Cancelar" da resposta).
 */
type Temperatura = Parameters<typeof definicaoTemperatura>[0];

export type PerfilNaLinha = {
  alvo: AlvoDoPerfil;
  ganhou: boolean;
  podeMudar: boolean;
};

export function LinhaDaSituacao({
  fioId,
  nome,
  janela,
  concluida,
  naoContatar = false,
  podeEscrever,
  responsavel,
  souEu,
  temperatura = null,
  proximaAcaoEm = null,
  espera,
  carregando,
  falhou,
  aoTentarDeNovo,
  acoes,
  perfil = null,
  chegouPor,
  nomeDe,
}: {
  fioId: string;
  /** O primeiro nome de quem está do outro lado; `null` quando o contato não tem nome. */
  nome: string | null;
  janela: EstadoDaJanela;
  concluida: { em: string; por: string | null; semPessoa: boolean } | null;
  naoContatar?: boolean;
  podeEscrever: boolean;
  /** Quem cuida do fio, e se é quem está olhando. */
  responsavel: string | null;
  souEu: boolean;
  /** A temperatura do funil: a gaveta diz quando a IA leu outra. */
  temperatura?: Temperatura | null;
  /** Para quando é a próxima ação do negócio (o texto dela vem do fio). */
  proximaAcaoEm?: string | null;
  /** Desde quando o cliente espera, e se a leitura falhou. */
  espera: { desde: string | null; falhou: boolean };
  /** A conversa ainda está sendo lida: a linha guarda o lugar e não afirma nada. */
  carregando: boolean;
  falhou: boolean;
  aoTentarDeNovo: () => void;
  acoes: AcoesDaConversa;
  perfil?: PerfilNaLinha | null;
  /** O canal de chegada e o anúncio, já desenhados; `null` quando não se sabe. */
  chegouPor: React.ReactNode;
  nomeDe: (id: string) => string | null;
}) {
  const fio = useFio();
  const daGaveta = useGaveta();
  const clientes = useQueryClient();
  const [barra, setBarra] = useState<HTMLDivElement | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const frase = useRef<HTMLParagraphElement>(null);
  const [cortada, setCortada] = useState(false);
  const agora = useAgora();
  const { data: passagens, passagem, consulta: leituraDaIa } = usePassagemEmDestaque(fioId);
  const resolvidaEm = useResolvidaEm(passagem ? fioId : null);
  const ligacao = useSituacaoDaLigacao(fioId);
  const { guardadas, tirar } = useRespostasGuardadas(fioId);
  const combinado = useRetornoCombinado(fioId);
  const [mudandoRetorno, setMudandoRetorno] = useState(false);
  const ultima = useUltimaTransferencia(fioId);
  const { data: ia } = useEstadoDaIa(fioId);
  const reabrir = useConcluirConversa(fioId);
  const mudarPerfil = usePerfilDaConversa();

  const mensagens = fio?.mensagens ?? [];
  const cliente = nome ?? 'o cliente';
  const iaAtende = Boolean(ia?.ligada && ia.atende);
  const listaDeGuardadas = guardadas.data ?? [];
  const retorno = combinado.retorno.data ?? null;
  const nota = ultima.data?.nota ?? null;
  const porQuem = ultima.data ? (nomeDe(ultima.data.feita_por) ?? 'alguém do time') : null;
  const notaPendente =
    nota !== null && ultima.data != null && !equipeRespondeuDepois(mensagens, ultima.data.feita_em);

  const avisos = avisosDaConversa({
    agora,
    nome: cliente,
    janela,
    ligacaoPerdida: ligacao?.perdida ? ligacao.texto : null,
    passagem:
      passagem &&
      !(resolvidaEm && Date.parse(resolvidaEm) > Date.parse(passagem.criadaEm)) &&
      // A IA já ficou de chamar no dia que o cliente pediu: a equipe não deve esta resposta.
      !(retorno && Date.parse(retorno.marcadoEm) > Date.parse(passagem.criadaEm))
        ? { para: passagens?.passadaPara ?? null, em: passagem.criadaEm }
        : null,
    iaSegue: iaAtende,
    esperandoDesde: espera.desde,
    guardadas: listaDeGuardadas,
    retorno: retorno
      ? {
          frase: fraseDoRetorno(retorno, cliente, new Date(agora)),
          detalhe: detalheDoRetorno(retorno),
        }
      : null,
    transferencia: notaPendente && porQuem ? { por: porQuem, nota } : null,
    ganhou: Boolean(perfil?.ganhou && !perfil.alvo.parceiro),
  });
  const resumo = passagem?.situacao === 'pronto' ? passagem.resumo : null;
  const proximaAcao = fio?.negocio?.proximaAcao ?? null;
  const proximoPasso = resumo ? proximoPassoDoDestaque(resumo, fio?.negocio ?? null) : proximaAcao;
  const semLeitura =
    falhou ||
    espera.falhou ||
    Boolean(ligacao?.falhou) ||
    (IA_QUE_ATENDE && (leituraDaIa.isError || guardadas.isError));
  const lendo = carregando || (IA_QUE_ATENDE && leituraDaIa.isPending);
  const diz = oQueFazer({
    concluida: concluida
      ? fraseDeConcluida(concluida.em, concluida.por, concluida.semPessoa)
      : null,
    naoContatar,
    nome: cliente,
    guardadas: listaDeGuardadas.length,
    proximoPasso,
    avisos,
    iaAtende,
    semLeitura,
  });
  const prazo = diz.icone === 'passo' && proximaAcao ? formatarProximaAcao(proximaAcaoEm) : null;
  const relogio = janelaNaLinha(janela, new Date(agora));
  const quem = quemAtende({ iaAtende, responsavel, souEu });

  const aberta = daGaveta?.gaveta.aberta ?? false;
  const medirAFrase = () => {
    const p = frase.current;
    setCortada(p !== null && p.scrollHeight > p.clientHeight + 1);
  };
  const abrir = () => {
    // Antes de abrir: a ficha escolhe a aba de entrada também por isto.
    medirAFrase();
    daGaveta?.abrirGaveta();
  };
  const fechar = () => daGaveta?.fecharGaveta();
  const alternar = () => (aberta ? fechar() : abrir());
  const acoesDeQuem = [acoes.assumir, acoes.transferir, acoes.ia].filter(
    (a): a is AcaoDaConversa => a !== null,
  );

  const jaResolvi = useJaResolvi(fioId, nome ?? 'O cliente');
  const tentarDeNovo = () => {
    aoTentarDeNovo();
    void clientes.invalidateQueries({ queryKey: ['conversas'] });
    void leituraDaIa.refetch();
  };

  // O resumo da ficha: o da passagem pedida no "Ver o resumo", ou o da mais recente.
  const comResumo = (passagens?.passagens ?? []).filter((p) => p.situacao !== 'antes');
  const daFicha =
    comResumo.find((p) => p.respostaId === daGaveta?.gaveta.resumoDe) ?? comResumo[0] ?? null;
  const resumoDaFicha = daFicha?.situacao === 'pronto' ? daFicha.resumo : null;
  const antiga = daFicha !== null && daFicha !== comResumo[0];

  const acoesDoAviso = (id: string): AcaoDaFicha[] => {
    const guardada = listaDeGuardadas.find((g) => id === `guardada:${g.id}`);
    if (guardada) {
      return guardada.podeCancelar
        ? [
            {
              rotulo: 'Cancelar',
              dica: 'A resposta guardada não sai mais',
              acionar: () => tirar.mutate(guardada.id),
              desligada: tirar.isPending,
            },
          ]
        : [];
    }
    if (id === 'retorno' && retorno?.podeMudar) {
      return [
        {
          rotulo: 'Mudar o dia',
          acionar: () => setMudandoRetorno(true),
          desligada: combinado.mudar.isPending,
        },
        {
          rotulo: 'Cancelar',
          dica: 'A IA não chama nesse dia, e o retorno fica com a equipe',
          acionar: () => combinado.cancelar.mutate(retorno.id),
          desligada: combinado.cancelar.isPending,
        },
      ];
    }
    if (id === 'resposta' && podeEscrever && esperaPedeBotao(espera.desde, agora)) {
      return [
        {
          rotulo: 'Já resolvi',
          dica: 'Falei com o cliente por fora do CRM. Tira da lista de quem espera, sem enviar nada.',
          acionar: () => jaResolvi.mutate(false),
          desligada: jaResolvi.isPending,
        },
      ];
    }
    if (id === 'ligacao' && podeEscrever) {
      return acoes.ligar
        .filter((l) => !l.desligada)
        .map((l) => ({ rotulo: l.curto, dica: l.rotulo, acionar: l.acionar }));
    }
    if (id === 'ganho' && perfil?.podeMudar && mudarPerfil) {
      return [
        { rotulo: 'Mudar para Parceiro', acionar: () => mudarPerfil.pedirParceiro(perfil.alvo) },
      ];
    }
    return [];
  };
  const extraDoAviso = (id: string): string | null => {
    const guardada = listaDeGuardadas.find((g) => id === `guardada:${g.id}`);
    return guardada ? deQuemEAteQuando(guardada, guardadas.dataUpdatedAt) : null;
  };

  const dadosDaFicha: DadosDaFicha = {
    avisos: avisos.map((a) => ({ ...a, acoes: acoesDoAviso(a.id), extra: extraDoAviso(a.id) })),
    tentarDeNovo: semLeitura ? tentarDeNovo : null,
    fraseInteira: cortada ? { rotulo: diz.rotulo, texto: diz.texto } : null,
    cliente: {
      entendeu: resumoDaFicha
        ? oQueAIaEntendeu(resumoDaFicha, daFicha?.motivo ?? null, antiga ? null : temperatura)
        : null,
      semResumo: daFicha && !resumoDaFicha ? <SemResumoAinda passagem={daFicha} /> : null,
      deQuando:
        daFicha && antiga
          ? `De quando a IA passou a conversa ${quando(daFicha.criadaEm, new Date(agora))}.`
          : null,
      // Um próximo passo só por cliente, o do negócio (08/12/2026): o do resumo aparece
      // apenas sem ficha e numa passagem antiga; o da mais recente já está na linha.
      passoDeAntes:
        resumoDaFicha && antiga ? proximoPassoNoCartao(resumoDaFicha, fio?.negocio ?? null) : null,
    },
    atendimento: {
      // Com a IA respondendo, "Bruno atende" e "IA atendendo" se desmentiam.
      quem: `${souEu ? 'Você' : (responsavel ?? 'Outra pessoa')}${iaAtende ? '' : ' atende'}`,
      detalheDeQuem:
        [
          iaAtende ? 'Responsável pela conversa.' : null,
          nota && !notaPendente ? `Transferida por ${porQuem}: “${nota}”` : null,
          souEu || !podeEscrever ? null : 'Se você responder, passa para você.',
        ]
          .filter(Boolean)
          .join(' ') || null,
      assumir: acoes.assumir,
      transferir: acoes.transferir,
      ia: ia?.ligada
        ? {
            atende: ia.atende,
            frase: ia.atende
              ? 'IA atendendo sozinha'
              : ia.parceiro
                ? 'A IA não responde este Parceiro'
                : ia.estado === 'parada'
                  ? 'IA parada aqui'
                  : 'A IA não atende aqui',
            // Quando foi a IA que passou, o motivo já está na aba Cliente.
            motivo: !ia.atende && !passagem && ia.motivo ? `Motivo: ${ia.motivo}` : null,
            acao: acoes.ia,
          }
        : null,
      janela: relogio.longo,
      // O que a linha do topo já diz não se repete aqui.
      proximaAcao:
        proximaAcao && diz.icone !== 'passo' && diz.icone !== 'retorno'
          ? [proximaAcao, formatarProximaAcao(proximaAcaoEm)?.texto].filter(Boolean).join(' · ')
          : null,
      concluida:
        concluida && diz.icone !== 'concluida'
          ? fraseDeConcluida(concluida.em, concluida.por, concluida.semPessoa)
          : null,
      ligacao: ligacao?.texto && !ligacao.perdida ? ligacao.texto : null,
      chegouPor,
      perfil: CLIENTES_E_PARCEIROS && perfil ? perfilDaFicha(perfil, mudarPerfil, nomeDe) : null,
    },
  };

  const chipDeQuem = (
    <span className="flex items-center gap-1.5">
      <span
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-wpp-avatar text-[11px] font-semibold text-wpp-avatar-texto"
        aria-hidden="true"
      >
        {iaAtende ? <Bot className="size-3.5" /> : quem.nome.charAt(0)}
      </span>
      {quem.frase}
    </span>
  );

  return (
    <PopoverPrimitive.Root open={aberta} onOpenChange={(v) => (v ? abrir() : fechar())}>
      <PopoverPrimitive.Anchor asChild>
        <div
          ref={setBarra}
          role="group"
          aria-label="Situação da conversa"
          className="relative flex min-h-12 shrink-0 items-center gap-2 border-b border-wpp-linha bg-wpp-painel py-1.5 pr-2 pl-3 md:gap-2.5 md:pr-3 md:pl-4"
        >
          {lendo ? (
            <span role="status" className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="size-7 shrink-0 rounded-full bg-wpp-busca" />
              <span className="h-3.5 w-1/2 max-w-xs rounded-full bg-wpp-busca" />
              <span className="sr-only">Lendo a situação da conversa</span>
            </span>
          ) : (
            <>
              <Disco icone={diz.icone} alerta={avisos.length > 0} />
              <p
                ref={frase}
                className="line-clamp-2 min-w-0 flex-1 text-[14px] leading-snug [overflow-wrap:anywhere] @2xl:line-clamp-1 md:text-[14.5px]"
                title={[diz.rotulo, diz.texto].filter(Boolean).join(': ')}
              >
                {diz.rotulo ? (
                  <span className="font-semibold max-md:sr-only">{diz.rotulo}: </span>
                ) : null}
                {diz.texto}
                {prazo ? (
                  <span
                    className={cn(prazo.atrasada ? 'text-destructive-texto' : 'text-wpp-suave')}
                    title={prazo.detalhe}
                  >
                    {' '}
                    · {prazo.atrasada ? `era para ${prazo.texto}` : prazo.texto}
                  </span>
                ) : null}
              </p>
              {concluida && podeEscrever ? (
                <button
                  type="button"
                  className={cn(BOTAO_DA_LINHA, 'border border-wpp-linha-forte')}
                  disabled={reabrir.isPending}
                  onClick={() => reabrir.mutate(false)}
                >
                  Reabrir
                </button>
              ) : null}
            </>
          )}

          <button
            type="button"
            onClick={alternar}
            title={relogio.longo}
            aria-label={`Janela de 24 horas: ${relogio.longo}`}
            className={cn(
              BOTAO_DA_LINHA,
              'px-2 md:px-2.5',
              relogio.tom === 'calmo' && 'text-wpp-suave',
              relogio.tom === 'apertada' && 'bg-quente-fundo font-semibold text-quente-texto',
              relogio.tom === 'fechada' && 'bg-wpp-janela text-wpp-janela-texto',
            )}
          >
            {janela.situacao === 'aberta' ? (
              <Clock className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <LockKeyhole className="size-4 shrink-0" aria-hidden="true" />
            )}
            <span className="numerico whitespace-nowrap">{relogio.curto}</span>
          </button>

          {/* Quem atende: com o painel estreito, está na gaveta ("Atende"). */}
          {acoesDeQuem.length > 0 ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger
                className={cn(BOTAO_DA_LINHA, 'hidden px-1.5 text-wpp-suave @2xl:inline-flex')}
                title={quem.nome === 'Você' ? undefined : 'Assumir, transferir ou parar a IA'}
              >
                {chipDeQuem}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className={cn('w-56', CLASSE_DO_MENU)}>
                {acoesDeQuem.map((a) => (
                  <ItemDaAcao key={a.id} acao={a} />
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="hidden shrink-0 px-1.5 text-[13.5px] text-wpp-suave @2xl:inline-flex">
              {chipDeQuem}
            </span>
          )}

          <button
            type="button"
            onClick={alternar}
            aria-expanded={aberta}
            aria-label={
              avisos.length > 0
                ? `${rotuloDosAvisos(avisos.length)}: ver os avisos e a situação`
                : 'Ver a situação da conversa'
            }
            className={cn(
              BOTAO_DA_LINHA,
              'h-9 border border-wpp-linha-forte px-3 font-medium text-foreground max-md:min-w-11',
              avisos.length > 0 && 'border-menta/60',
            )}
          >
            {avisos.length > 0 ? (
              <>
                <span className="max-md:hidden">{rotuloDosAvisos(avisos.length)}</span>
                <span className="numerico font-semibold md:hidden">{avisos.length}</span>
              </>
            ) : (
              <span className="max-md:hidden">Detalhes</span>
            )}
            <ChevronDown
              className={cn('size-4 shrink-0 transition-transform', aberta && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
        </div>
      </PopoverPrimitive.Anchor>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          ref={caixa}
          align="end"
          side="bottom"
          sideOffset={0}
          avoidCollisions={false}
          // A gaveta cobre as mensagens, nunca a caixa de escrever.
          collisionBoundary={aberta ? areaDasMensagens(barra) : null}
          tabIndex={-1}
          aria-label="Avisos e situação da conversa"
          onOpenAutoFocus={(e) => {
            // O foco vai para a gaveta, e não para o primeiro botão dela.
            e.preventDefault();
            caixa.current?.focus({ preventScroll: true });
            medirAFrase();
          }}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            // Os botões da linha abrem e fecham sozinhos: sem isto, o toque fechava aqui e
            // abria de novo ali.
            if (barra?.contains(e.target as Node)) e.preventDefault();
          }}
          className="z-40 max-h-(--radix-popover-content-available-height) w-[min(29rem,var(--radix-popover-trigger-width))] overflow-y-auto overscroll-contain rounded-b-[20px] border border-t-0 border-wpp-linha bg-wpp-painel text-foreground shadow-wpp-pop outline-none"
        >
          <FichaDaConversa
            key={daGaveta?.gaveta.resumoDe ?? 'atual'}
            dados={dadosDaFicha}
            peloResumo={Boolean(daGaveta?.gaveta.resumoDe)}
          />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
      {mudandoRetorno && retorno ? (
        <MudarRetorno
          retorno={retorno}
          mudar={combinado.mudar}
          aoFechar={() => setMudandoRetorno(false)}
        />
      ) : null}
    </PopoverPrimitive.Root>
  );
}

const BOTAO_DA_LINHA =
  'dedo toque inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13.5px] outline-none transition-colors hover:bg-foreground/[0.06] focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60';

/** A hora anda sozinha: a janela, a espera e "às 12:27" mudam com a conversa aberta. */
function useAgora(): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  return agora;
}

/** As mensagens da mesma conversa: é até o fim delas que a gaveta pode descer. */
function areaDasMensagens(barra: HTMLElement | null): Element | null {
  return barra?.parentElement?.querySelector('.papel-de-parede') ?? null;
}

const ICONE_DA_LINHA: Record<OQueFazer['icone'], LucideIcon> = {
  concluida: CircleCheck,
  parou: Ban,
  guardada: MessageSquareDashed,
  retorno: CalendarClock,
  passo: ClipboardList,
  aviso: CircleAlert,
  ia: Bot,
  em_dia: CheckCheck,
  sem_leitura: RefreshCw,
};

/** O disco da linha: laranja quando algum aviso pede alguém, calmo no resto. */
function Disco({ icone, alerta }: { icone: OQueFazer['icone']; alerta: boolean }) {
  const Icone = ICONE_DA_LINHA[icone];
  const aceso = alerta && icone !== 'concluida' && icone !== 'parou' && icone !== 'retorno';
  return (
    <span
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-full',
        aceso ? 'bg-menta text-menta-tinta' : 'bg-wpp-chip-ativo text-wpp-chip-ativo-texto',
      )}
    >
      <Icone className="size-4" aria-hidden="true" />
    </span>
  );
}

function perfilDaFicha(
  perfil: PerfilNaLinha,
  mudar: ReturnType<typeof usePerfilDaConversa>,
  nomeDe: (id: string) => string | null,
): DadosDaFicha['atendimento']['perfil'] {
  const { alvo } = perfil;
  const pode = perfil.podeMudar && mudar ? mudar : null;
  if (!alvo.parceiro) {
    return {
      nome: 'Cliente',
      detalhe: null,
      acoes: pode
        ? [
            {
              id: 'parceiro',
              rotulo: 'Mudar para Parceiro',
              Icone: Handshake,
              acionar: () => pode.pedirParceiro(alvo),
            },
          ]
        : [],
    };
  }
  return {
    nome: `Parceiro · ${rotuloDaParceria(alvo.parceiro.tipo)}`,
    detalhe: descricaoDoParceiro(alvo.parceiro, nomeDe),
    acoes: pode
      ? [
          {
            id: 'corrigir',
            rotulo: 'Corrigir',
            Icone: Handshake,
            acionar: () => pode.pedirParceiro(alvo),
          },
          {
            id: 'voltar',
            rotulo: 'Voltar para Clientes',
            Icone: UserRound,
            acionar: () => pode.voltarParaClientes(alvo),
          },
        ]
      : [],
  };
}
