'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  History,
  Maximize2,
  Minimize2,
  Plus,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useAbrirConversa } from '@/components/avisos/link-da-conversa';
import { useAreaVisivel } from '@/components/conversas/area-visivel';
import { AlvoImova } from '@/components/logo';
import { useEhCelular } from '@/components/parceiros/usar-eh-celular';
import { cn } from '@/lib/utils';

import { CampoDoPedido, ID_DO_CAMPO } from './campo';
import { CartaoDeAcao } from './cartao-de-acao';
import { CartaoDeLeads } from './cartao-de-leads';
import { CartaoDeMensagem } from './cartao-de-mensagem';
import { CHAVE_DOS_CHATS, carregarChat, carregarChats, chaveDoChat, parar, pedir } from './dados';
import { assistente, useAssistente } from './loja';
import {
  esperaDecisao,
  fraseDaFalha,
  fraseDoMotivo,
  gruposDeSugestoes,
  pedidoEmCurso,
  porDia,
  proximosPassos,
  quantasDecididas,
  relerEm,
  type ItemDoChat,
  type LeadDoCartao,
  type Sugestao,
} from './regras';
import { RostoDoAssistente } from './rosto';
import { useSegurarOFundo } from './segurar-o-fundo';
import { TextoDaFala } from './texto-da-fala';

/** Só na máquina de desenvolvimento: os clientes são inventados e nada sai pelo WhatsApp. */
const EM_TESTE = process.env.NEXT_PUBLIC_ASSISTENTE_EM_TESTE === '1';

/**
 * O Assistente Imova (30/12/2026): o Claude dentro do CRM. O admin pede aqui o que antes pedia
 * por fora: quem quer visitar, o resumo de uma conversa, uma mensagem, um lote, uma nota do
 * Caderno. A IA lê e prepara, mostrando cada passo; quem envia e muda é a pessoa, no cartão.
 *
 * Fica na casca, por cima de qualquer tela, e não fecha quando a tela troca. No celular ocupa
 * a tela inteira, com o mesmo controle do teclado da conversa (`area-visivel.ts`). Do 1280
 * para cima, a tela de Conversas encolhe para caber ao lado (`globals.css`, `data-assistente`).
 */
export function PainelDoAssistente() {
  const aberto = useAssistente((e) => e.aberto);
  const grande = useAssistente((e) => e.grande);
  const ehCelular = useEhCelular();

  useEffect(() => {
    assistente.disponibilizar(true);
    return () => assistente.disponibilizar(false);
  }, []);

  useLayoutEffect(() => {
    if (!aberto) return;
    const html = document.documentElement;
    html.dataset.assistente = grande ? 'grande' : 'pequeno';
    return () => {
      delete html.dataset.assistente;
    };
  }, [aberto, grande]);

  useAreaVisivel(aberto && ehCelular);

  return aberto ? <Janela grande={grande} ehCelular={ehCelular} /> : null;
}

function Janela({ grande, ehCelular }: { grande: boolean; ehCelular: boolean }) {
  const chatId = useAssistente((e) => e.chatId);
  const naTela = useAssistente((e) => e.naTela);
  const [vendoAntigos, setVendoAntigos] = useState(false);
  const [vendoSugestoes, setVendoSugestoes] = useState(false);
  const [foco, setFoco] = useState(0);
  const abrirConversa = useAbrirConversa();
  const consultas = useQueryClient();

  const chats = useQuery({ queryKey: CHAVE_DOS_CHATS, queryFn: carregarChats, staleTime: 10_000 });
  const chat = useQuery({
    queryKey: chaveDoChat(chatId ?? ''),
    queryFn: () => carregarChat(chatId ?? ''),
    enabled: chatId !== null,
    staleTime: 0,
    refetchInterval: (q) => relerEm(q.state.data?.itens ?? []),
  });

  const pedido = useMutation({
    mutationFn: (p: { texto: string; naTela: string | null }) => pedir({ chat: chatId, ...p }),
    onSuccess: async (r) => {
      if (!r.ok) return;
      await consultas.fetchQuery({
        queryKey: chaveDoChat(r.conversa),
        queryFn: () => carregarChat(r.conversa),
        staleTime: 0,
      });
      assistente.irPara(r.conversa);
      void consultas.invalidateQueries({ queryKey: CHAVE_DOS_CHATS });
    },
    onSettled: (r, falhou, p) => {
      // Não foi: o texto volta para o campo, para a pessoa não escrever de novo.
      if (falhou || !r?.ok) assistente.escrever(p.texto);
    },
  });
  const naoFoi = pedido.isError
    ? fraseDoMotivo('sem_conexao')
    : pedido.data && !pedido.data.ok
      ? fraseDoMotivo(pedido.data.motivo)
      : null;

  const itens = (chatId === null ? undefined : chat.data?.itens) ?? [];
  const emCurso = pedidoEmCurso(itens);
  const ocupado = pedido.isPending || emCurso !== null;

  const mandar = (texto: string, conversa: string | null = naTela?.id ?? null) => {
    if (ocupado) return;
    // No celular o teclado desce: a resposta é para ler, e ele tomaria metade da tela.
    if (ehCelular && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setVendoSugestoes(false);
    setVendoAntigos(false);
    assistente.escrever('');
    pedido.mutate({ texto, naTela: conversa });
  };
  const usar = (s: Sugestao) => {
    if (!s.completar) return mandar(s.pedido);
    setVendoSugestoes(false);
    assistente.escrever(s.pedido);
    setFoco((n) => n + 1);
  };
  const irPara = (id: string | null) => {
    assistente.irPara(id);
    pedido.reset();
    setVendoAntigos(false);
    setVendoSugestoes(false);
    // No celular, começar outra conversa mostra as sugestões; o teclado sobe com o toque.
    if (id === null && !ehCelular) setFoco((n) => n + 1);
  };
  const abrirLead = (conversaId: string) => {
    abrirConversa(`/conversas?conversa=${conversaId}`);
    // No celular o painel cobre a tela inteira: abrir a conversa é sair dele.
    if (ehCelular) assistente.fechar();
  };
  const parada = useMutation({
    mutationFn: () => parar(chatId ?? ''),
    onSettled: () => reler(),
  });
  const reler = () => {
    if (chatId !== null) void consultas.invalidateQueries({ queryKey: chaveDoChat(chatId) });
    // A conversa do cliente, ao lado, também mudou: a mensagem saiu e a espera acabou.
    void consultas.invalidateQueries({ queryKey: ['conversas'] });
  };

  const antigos = (
    <ListaDeChats
      chats={chats.data ?? []}
      falhou={chats.isError}
      atual={chatId}
      aoEscolher={irPara}
    />
  );
  const comeco = chatId === null && !pedido.isPending;

  return (
    <section
      role="dialog"
      aria-label="Assistente Imova"
      data-area-visivel={ehCelular ? '' : undefined}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.stopPropagation();
        assistente.fechar();
      }}
      className={cn(
        'group/assistente @container fixed z-40 flex flex-col overflow-hidden bg-card text-card-foreground',
        'max-md:inset-x-0 max-md:top-0 max-md:z-50 max-md:h-dvh',
        'sombra-base-forte md:top-[86px] md:border md:border-transparent md:dark:border-border md:right-3.5 md:bottom-3.5 md:rounded-[26px]',
        'animate-in fade-in-0 slide-in-from-bottom-2 duration-200 motion-reduce:animate-none',
        grande ? 'md:w-[var(--assistente-grande)]' : 'md:w-[var(--assistente-pequeno)]',
      )}
    >
      <header
        data-trilho=""
        className="flex shrink-0 items-center bg-sidebar py-2.5 pr-2 pl-4 text-sidebar-foreground md:py-3 md:pr-3"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white md:size-12">
          <AlvoImova className="size-[68%]" />
        </span>
        <div className="mr-1 ml-2.5 min-w-0 flex-1 md:ml-3">
          <h2 className="truncate font-heading text-lg leading-tight font-bold md:text-xl">
            Assistente Imova
          </h2>
          <p role="status" className="text-[13px] text-sidebar-muted-foreground">
            {ocupado ? 'Trabalhando…' : 'Online'}
          </p>
        </div>
        <BotaoDoCabecalho
          rotulo={vendoAntigos ? 'Voltar ao chat' : 'Conversas anteriores'}
          className={cn(grande && 'lg:hidden')}
          aoTocar={() => setVendoAntigos(!vendoAntigos)}
        >
          {vendoAntigos ? <ArrowLeft aria-hidden="true" /> : <History aria-hidden="true" />}
        </BotaoDoCabecalho>
        <BotaoDoCabecalho
          rotulo="Nova conversa"
          className={cn(grande && 'lg:hidden')}
          aoTocar={() => irPara(null)}
        >
          <Plus aria-hidden="true" />
        </BotaoDoCabecalho>
        <BotaoDoCabecalho
          rotulo={grande ? 'Diminuir a janela' : 'Aumentar a janela'}
          className="max-md:hidden"
          aoTocar={() => assistente.mudarTamanho(!grande)}
        >
          {grande ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </BotaoDoCabecalho>
        <BotaoDoCabecalho rotulo="Fechar" aoTocar={() => assistente.fechar()}>
          <X aria-hidden="true" />
        </BotaoDoCabecalho>
      </header>

      {EM_TESTE ? (
        <p className="shrink-0 bg-wpp-janela px-4 py-1.5 text-center text-[13px] text-wpp-janela-texto">
          Teste: clientes inventados, nada sai pelo WhatsApp.
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1">
        {grande ? (
          <aside className="hidden w-[236px] shrink-0 flex-col border-r border-border lg:flex">
            {antigos}
          </aside>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          {vendoAntigos ? (
            <div className={cn('min-h-0 flex-1', grande && 'lg:hidden')}>{antigos}</div>
          ) : null}
          <div
            className={cn(
              'flex min-h-0 flex-1 flex-col',
              vendoAntigos && (grande ? 'max-lg:hidden' : 'hidden'),
            )}
          >
            <Miolo
              key={chatId ?? 'novo'}
              itens={itens}
              mandando={pedido.isPending ? pedido.variables.texto : null}
              // Tocar na conversa desce o teclado, como no WhatsApp.
              aoTocarNoVazio={ehCelular ? descerOTeclado : undefined}
            >
              {comeco ? (
                <Comeco grupos={gruposDeSugestoes(naTela)} aoUsar={usar} />
              ) : chatId !== null && chat.isError ? (
                <div className="space-y-3 text-[15px]">
                  <p>Não consegui abrir este chat. Confira a internet.</p>
                  <button
                    type="button"
                    className="toque min-h-11 font-semibold text-primary underline underline-offset-4"
                    onClick={() => void chat.refetch()}
                  >
                    Tentar de novo
                  </button>
                </div>
              ) : (
                <>
                  <Itens
                    itens={itens}
                    cumprimento={chat.data?.cumprimento ?? null}
                    naTelaId={naTela?.id ?? null}
                    aoMudar={reler}
                    aoAbrirLead={abrirLead}
                    aoEscolher={(lead) => mandar(lead.nome, lead.id)}
                    aoRepetir={mandar}
                  />
                  {pedido.isPending ? <Pedido texto={pedido.variables.texto} /> : null}
                  {ocupado ? (
                    <Trabalhando
                      desde={emCurso?.criado_em ?? null}
                      passos={emCurso?.passos ?? []}
                    />
                  ) : null}
                  {vendoSugestoes ? (
                    <Grupos grupos={gruposDeSugestoes(naTela)} aoUsar={usar} />
                  ) : itens.length > 0 && !ocupado && !esperaDecisao(itens) ? (
                    <Proximos sugestoes={proximosPassos(itens)} aoUsar={usar} />
                  ) : null}
                </>
              )}
            </Miolo>

            <footer className="shrink-0 border-t border-border bg-card px-4 pt-2 pb-[calc(var(--folga-inferior,0px)+0.75rem)] md:pb-4">
              <div className="mx-auto w-full max-w-[760px]">
                {naoFoi ? (
                  <p role="alert" className="py-1.5 text-[13px] font-medium text-destructive-texto">
                    {naoFoi}
                  </p>
                ) : null}
                {naTela !== null || !comeco ? (
                  <div
                    className={cn(
                      'flex min-h-9 items-center justify-between gap-3 px-1 text-[13px]',
                      // Com o teclado aberto cada linha conta: só fica o que muda o pedido.
                      naTela === null && 'group-data-[com-teclado]/assistente:hidden',
                    )}
                  >
                    <p className="min-w-0 truncate text-muted-foreground">
                      {naTela === null ? null : (
                        <>
                          Conversa aberta:{' '}
                          <span className="font-semibold text-foreground">{naTela.nome}</span>
                        </>
                      )}
                    </p>
                    {comeco ? null : (
                      <button
                        type="button"
                        aria-expanded={vendoSugestoes}
                        onClick={() => setVendoSugestoes(!vendoSugestoes)}
                        className="toque min-h-9 shrink-0 font-semibold text-primary outline-none group-data-[com-teclado]/assistente:hidden hover:underline focus-visible:underline max-md:min-h-11 max-md:px-2"
                      >
                        {vendoSugestoes ? 'Fechar sugestões' : 'Ver sugestões'}
                      </button>
                    )}
                  </div>
                ) : null}
                <CampoDoPedido
                  ocupado={ocupado}
                  foco={foco}
                  aoPedir={(t) => mandar(t)}
                  aoParar={emCurso === null || parada.isPending ? null : () => parada.mutate()}
                />
              </div>
            </footer>
          </div>
        </div>
      </div>
    </section>
  );
}

function BotaoDoCabecalho({
  rotulo,
  aoTocar,
  className,
  children,
}: {
  rotulo: string;
  aoTocar: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      onClick={aoTocar}
      className={cn(
        'toque flex size-11 shrink-0 items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring [&_svg]:size-5',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Desce o teclado se quem está com ele é o campo do pedido. */
function descerOTeclado() {
  const campo = document.activeElement;
  if (campo instanceof HTMLTextAreaElement && campo.id === ID_DO_CAMPO) campo.blur();
}

/**
 * A área que rola. Chegou coisa nova, o último pedido vai para o alto e a resposta se lê de
 * cima para baixo; se couber tudo, fica no fim.
 */
function Miolo({
  itens,
  mandando,
  aoTocarNoVazio,
  children,
}: {
  itens: readonly ItemDoChat[];
  mandando: string | null;
  aoTocarNoVazio?: () => void;
  children: React.ReactNode;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const aoRolar = useSegurarOFundo(caixa);
  const ultimo = itens.at(-1)?.id ?? 0;
  const passos = pedidoEmCurso(itens)?.passos.length ?? 0;
  useLayoutEffect(() => {
    const c = caixa.current;
    const pedidos = c?.querySelectorAll('[data-pedido]');
    const alvo = pedidos?.[pedidos.length - 1];
    if (!c || !alvo) return;
    const topo = alvo.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop;
    c.scrollTop = topo - 20;
  }, [ultimo, mandando]);

  // Trabalhando: o passo mais novo fica à vista, sem puxar quem subiu para ler outra coisa.
  useEffect(() => {
    if (passos === 0) return;
    const c = caixa.current;
    if (!c || c.scrollHeight - c.scrollTop - c.clientHeight > 160) return;
    c.scrollTop = c.scrollHeight;
  }, [passos]);

  // Decidiu um cartão: o que aconteceu com ele fica à vista.
  const quantas = quantasDecididas(itens);
  const antes = useRef(quantas);
  useEffect(() => {
    if (quantas > antes.current) {
      const frases = caixa.current?.querySelectorAll('[data-aconteceu]');
      frases?.[frases.length - 1]?.scrollIntoView({ block: 'nearest' });
    }
    antes.current = quantas;
  }, [quantas]);

  return (
    <div
      ref={caixa}
      role="log"
      aria-label="Conversa com o Assistente"
      onScroll={aoRolar}
      onClick={(e) => {
        if (!(e.target as Element).closest('a, button, input, textarea, label, summary')) {
          aoTocarNoVazio?.();
        }
      }}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background text-foreground"
    >
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3 px-4 py-6 @2xl:px-7">
        {children}
      </div>
    </div>
  );
}

function Itens({
  itens,
  cumprimento,
  naTelaId,
  aoMudar,
  aoAbrirLead,
  aoEscolher,
  aoRepetir,
}: {
  itens: readonly ItemDoChat[];
  cumprimento: string | null;
  naTelaId: string | null;
  aoMudar: () => void;
  aoAbrirLead: (conversaId: string) => void;
  aoEscolher: (lead: LeadDoCartao) => void;
  aoRepetir: (texto: string) => void;
}) {
  const ultimoPedido = itens.findLast((i) => i.tipo === 'pedido')?.id ?? 0;
  return itens.map((item) => {
    switch (item.tipo) {
      case 'pedido':
        return (
          <div key={item.id} className="contents">
            <Pedido texto={item.texto ?? ''} />
            {item.situacao === 'pronto' || item.situacao === 'falhou' ? (
              <PassosFeitos passos={item.passos} />
            ) : null}
            {item.situacao === 'falhou' ? (
              <Fala>
                {fraseDaFalha(item.motivo)}
                {item.id === ultimoPedido && item.motivo !== 'orcamento' ? (
                  <button
                    type="button"
                    onClick={() => aoRepetir(item.texto ?? '')}
                    className="toque mt-1 block min-h-11 font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:underline"
                  >
                    Tentar de novo
                  </button>
                ) : null}
              </Fala>
            ) : null}
          </div>
        );
      case 'fala':
        return (
          <Fala key={item.id}>
            <TextoDaFala>{item.texto ?? ''}</TextoDaFala>
          </Fala>
        );
      case 'acao':
        return (
          <Recuo key={item.id}>
            <CartaoDeAcao item={item} aoMudar={aoMudar} />
          </Recuo>
        );
      case 'mensagem':
        return (
          <Recuo key={item.id}>
            <CartaoDeMensagem
              // O texto do rascunho é da tela até ser decidido; decidido, vale o do banco.
              key={`${item.mensagem.id}-${item.mensagem.situacao}`}
              item={item}
              cumprimento={cumprimento}
              aoMudar={aoMudar}
              aoAbrirConversa={item.mensagem.lead.id === naTelaId ? null : aoAbrirLead}
            />
          </Recuo>
        );
      default:
        return (
          <Recuo key={item.id}>
            <CartaoDeLeads
              item={item}
              respondida={item.tipo === 'escolha' && item.id < ultimoPedido}
              aoTocar={(lead) =>
                item.tipo === 'escolha' ? aoEscolher(lead) : aoAbrirLead(lead.id)
              }
            />
          </Recuo>
        );
    }
  });
}

/** O pedido da pessoa, à direita. */
function Pedido({ texto }: { texto: string }) {
  return (
    <p
      data-pedido=""
      className="mt-3 ml-auto max-w-[88%] rounded-[20px] rounded-br-md bg-primary px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-primary-foreground [overflow-wrap:anywhere] first:mt-0"
    >
      {texto}
    </p>
  );
}

/** A fala do Assistente, com o rosto ao lado. */
function Fala({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <RostoDoAssistente className="size-9" />
      <div className="min-w-0 rounded-[18px] rounded-tl-md bg-card px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap shadow-sm [overflow-wrap:anywhere]">
        {children}
      </div>
    </div>
  );
}

/** Os cartões alinham com o balão da fala; no painel estreito usam a largura toda. */
function Recuo({ children }: { children: React.ReactNode }) {
  return <div className="@container min-w-0 space-y-3 @xl:pl-[46px]">{children}</div>;
}

const DEMORANDO_MS = 90_000;

/** Enquanto trabalha: cada passo que a IA dá aparece na hora, como no Claude. */
function Trabalhando({ desde, passos }: { desde: string | null; passos: readonly string[] }) {
  const [demorando, setDemorando] = useState(false);
  useEffect(() => {
    const passou = desde === null ? 0 : Date.now() - Date.parse(desde);
    const relogio = setTimeout(() => setDemorando(true), Math.max(0, DEMORANDO_MS - passou));
    return () => clearTimeout(relogio);
  }, [desde]);
  return (
    <Fala>
      {passos.length > 0 ? <ListaDePassos passos={passos} className="mb-1.5" /> : null}
      <span className="flex h-6 items-center gap-1.5" aria-label="Trabalhando">
        {[0, 150, 300].map((atraso) => (
          <span
            key={atraso}
            style={{ animationDelay: `${atraso}ms` }}
            className="size-2 animate-bounce rounded-full bg-primary/60 motion-reduce:animate-none"
          />
        ))}
      </span>
      {demorando ? 'Este pedido é longo. Pode seguir no CRM: a resposta fica aqui.' : null}
    </Fala>
  );
}

/** Depois da resposta, os passos ficam recolhidos: abre quem quiser conferir. */
function PassosFeitos({ passos }: { passos: readonly string[] }) {
  if (passos.length === 0) return null;
  return (
    <details className="group ml-[46px] text-[13px] text-muted-foreground">
      <summary className="toque flex min-h-9 w-fit cursor-pointer list-none items-center gap-1 rounded-full max-md:min-h-11 outline-none select-none hover:text-foreground focus-visible:underline [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none"
          aria-hidden="true"
        />
        {passos.length === 1 ? '1 passo' : `${passos.length} passos`}
      </summary>
      <ListaDePassos passos={passos} className="pt-1 pb-2 pl-5" />
    </details>
  );
}

function ListaDePassos({ passos, className }: { passos: readonly string[]; className?: string }) {
  return (
    <ul className={cn('space-y-1 text-[13px] leading-snug text-muted-foreground', className)}>
      {passos.map((p, n) => (
        <li key={n} className="flex items-start gap-2">
          <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{p}</span>
        </li>
      ))}
    </ul>
  );
}

function Comeco({
  grupos,
  aoUsar,
}: {
  grupos: ReturnType<typeof gruposDeSugestoes>;
  aoUsar: (s: Sugestao) => void;
}) {
  return (
    <>
      <div className="contents group-data-[com-teclado]/assistente:hidden">
        <h3 className="font-heading text-[26px] leading-tight font-bold @2xl:text-[30px]">
          Oi! O que vamos fazer agora?
        </h3>
        <p className="mb-3 text-[15px] leading-relaxed text-muted-foreground">
          Peça do seu jeito, como você fala. Eu procuro, preparo e mostro; nada sai sem o seu toque.
        </p>
        <Grupos grupos={grupos} aoUsar={aoUsar} />
      </div>
      {/* Com o teclado aberto sobra pouco mais de um palmo: uma sugestão de cada grupo. */}
      <div className="hidden group-data-[com-teclado]/assistente:block">
        <Pilulas sugestoes={grupos.flatMap((g) => g.sugestoes.slice(0, 1))} aoUsar={aoUsar} />
      </div>
    </>
  );
}

function Grupos({
  grupos,
  aoUsar,
}: {
  grupos: ReturnType<typeof gruposDeSugestoes>;
  aoUsar: (s: Sugestao) => void;
}) {
  return (
    <div className="grid gap-3 @2xl:grid-cols-2">
      {grupos.map((g) => (
        <section key={g.titulo} className="rounded-[18px] bg-card px-4 pt-3 pb-1 shadow-sm">
          <h4 className="pb-2 text-[15px] font-semibold">{g.titulo}</h4>
          <ul>
            {g.sugestoes.map((s) => (
              <li key={s.rotulo} className="border-t border-border">
                <button
                  type="button"
                  onClick={() => aoUsar(s)}
                  className="toque flex min-h-12 w-full items-center gap-2 text-left text-[15px] text-primary outline-none hover:underline focus-visible:underline"
                >
                  <span className="min-w-0 flex-1">{s.rotulo}</span>
                  <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Proximos({
  sugestoes,
  aoUsar,
}: {
  sugestoes: readonly Sugestao[];
  aoUsar: (s: Sugestao) => void;
}) {
  return (
    <Recuo>
      <p className="mt-2 text-[13px] text-muted-foreground">E agora?</p>
      <Pilulas sugestoes={sugestoes} aoUsar={aoUsar} />
    </Recuo>
  );
}

function Pilulas({
  sugestoes,
  aoUsar,
}: {
  sugestoes: readonly Sugestao[];
  aoUsar: (s: Sugestao) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {sugestoes.map((s) => (
        <button
          key={s.rotulo}
          type="button"
          onClick={() => aoUsar(s)}
          className="toque min-h-11 rounded-full border border-primary px-4 py-2 text-left text-sm font-medium text-primary outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {s.rotulo}
        </button>
      ))}
    </div>
  );
}

function ListaDeChats({
  chats,
  falhou,
  atual,
  aoEscolher,
}: {
  chats: Parameters<typeof porDia>[0];
  falhou: boolean;
  atual: string | null;
  aoEscolher: (id: string | null) => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-3 pt-4 pb-1">
        <button
          type="button"
          onClick={() => aoEscolher(null)}
          className="toque flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-input text-sm font-semibold outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Plus className="size-4" aria-hidden="true" />
          Nova conversa
        </button>
      </div>
      <nav
        aria-label="Conversas anteriores com o Assistente"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4"
      >
        {falhou ? (
          <p className="px-3 pt-4 text-[13px] text-muted-foreground">
            Não consegui carregar as conversas anteriores.
          </p>
        ) : null}
        {porDia(chats).map((g) => (
          <section key={g.dia}>
            <h3 className="px-3 pt-4 pb-1 text-[13px] font-medium text-muted-foreground">
              {g.dia}
            </h3>
            <ul className="space-y-0.5">
              {g.chats.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-current={c.id === atual ? 'true' : undefined}
                    onClick={() => aoEscolher(c.id)}
                    className={cn(
                      'toque min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm leading-snug outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                      c.id === atual && 'bg-wpp-sel font-semibold hover:bg-wpp-sel',
                    )}
                  >
                    <span className="line-clamp-2 [overflow-wrap:anywhere]">
                      {c.titulo.charAt(0).toUpperCase() + c.titulo.slice(1)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
    </div>
  );
}
