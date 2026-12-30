'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, CalendarDays, Clock, EyeOff, MapPin, MessageSquare } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { mostrarAviso } from '@/components/avisos/aviso-do-navegador';
import { AvisoNoTopo } from '@/components/avisos/aviso-no-topo';
import { LinkDaConversa, useAbrirConversa } from '@/components/avisos/link-da-conversa';
import { estaSilenciado, somEstaLigado } from '@/components/avisos/preferencias';
import { outraAbaJaTocou, somDestravado, tocarSom } from '@/components/avisos/som';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EMPRESA } from '@/lib/empresa';

import {
  type Aviso,
  CHAVE_DOS_AGUARDANDO,
  CHAVE_DOS_PEDIDOS_DE_VISITA,
  type Decisao,
  type HorarioSugerido,
  MOTIVOS_DE_NAO,
  PERIODOS,
  type PedidoAguardando,
  type PedidoDeVisita,
  confirmacaoDaProposta,
  decidirPedidoDeVisita,
  diaCurto,
  horaSugerida,
  horaTexto,
  horariosDoPeriodo,
  ignorarPedidoDeVisita,
  janelaDoPedido,
  lerPedidosAguardando,
  lerPedidosDeVisita,
  linhaDoPedido,
  naOrdemDeResponder,
  oQueSai,
  pedidosNaoVistos,
  porQueOutroHorario,
  problemaDoQuando,
  quandoEmFortaleza,
  quandoPedido,
  responderPeloCliente,
  sugestaoParaAgendar,
  textoDaConfirmacao,
  textoDaDecisao,
  textoDaResposta,
  textoDoIgnorar,
} from './pedidos-de-visita';
import {
  buscarHorariosAbertos,
  chaveDosHorariosAbertos,
  diaDoHorario,
  DIAS_DE_VISITA_NA_EMPRESA,
  type HorarioAberto,
} from './dias-de-visita';

/**
 * O aviso dos pedidos de visita presencial (24/11/2026), só na Imova e só para admin.
 *
 * Pedido do dono: "Deve ser enviado uma solicitação se dá certo e deve aparecer um aviso
 * para todos os admins." Decisões dele: o aviso aparece no CRM e no celular (o push sai
 * do banco, na rodada de 10 segundos); qualquer admin decide, e o primeiro vale. Em
 * 25/11/2026, depois do protótipo aprovado: o aviso mostra o nome do cliente, o local
 * da visita e o dia e o horário pedidos, com Aceitar, Agendar e Não é possível; cada
 * botão abre, dentro do próprio aviso, a mensagem exata que o cliente vai receber. Em
 * 30/12/2026, "Ignorar": um toque, o aviso some para todos e nada vai ao cliente.
 *
 * O que faz, em qualquer tela do CRM:
 * - a cada 30 segundos, e ao voltar para a aba, lê os pedidos abertos e as propostas
 *   que esperam o cliente;
 * - enquanto houver um ou outro, o botão "Visitas" fica na barra de cima, com o número, e
 *   abre os cartões com um toque. Até 29/12/2026 era um cartão solto no canto de baixo, que
 *   se abria sozinho e cobria a caixa de resposta (`avisos/aviso-no-topo.tsx`);
 * - pedido novo: o toque (o mesmo do aviso de mensagem, que sai no menu da conta) e, com
 *   o CRM fora de vista, a notificação do sistema. A primeira leitura num navegador não
 *   toca pelo que já estava lá: o aviso já mostra.
 */

const RITMO_MS = 30_000;
const CHAVE_DOS_VISTOS = 'komune.avisos.visitas-vistas.v1';
const CAMPO =
  'h-9 w-full rounded-[var(--raio-linha,0.75rem)] border border-input bg-background px-3 text-sm';

function lerVistos(usuarioId: string): Set<string> | null {
  try {
    const bruto = window.localStorage.getItem(`${CHAVE_DOS_VISTOS}:${usuarioId}`);
    return bruto === null ? null : new Set(JSON.parse(bruto) as string[]);
  } catch {
    return null;
  }
}

function gravarVistos(usuarioId: string, ids: readonly string[]): void {
  try {
    window.localStorage.setItem(
      `${CHAVE_DOS_VISTOS}:${usuarioId}`,
      JSON.stringify(ids.slice(-200)),
    );
  } catch {
    // Sem armazenamento, os vistos ficam só na memória desta aba.
  }
}

function mostrar(aviso: Aviso): void {
  const opcoes = aviso.descricao === null ? {} : { description: aviso.descricao };
  if (aviso.tom === 'sucesso') toast.success(aviso.titulo, opcoes);
  else if (aviso.tom === 'aviso') toast.warning(aviso.titulo, opcoes);
  else toast.error(aviso.titulo, opcoes);
}

function haQuanto(iso: string, agora: number): string {
  const minutos = Math.round((agora - new Date(iso).getTime()) / 60_000);
  if (minutos < 1) return 'agora';
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  return horas < 24 ? `há ${horas} h` : `há ${Math.floor(horas / 24)} d`;
}

const primeiroNome = (nome: string): string => nome.trim().split(/\s+/)[0] ?? nome;

export function VigiaDeVisitas({
  usuarioId,
  usuarioNome,
  ligado,
}: {
  usuarioId: string;
  usuarioNome: string;
  ligado: boolean;
}) {
  const abrirConversa = useAbrirConversa();
  const consultas = useQueryClient();
  const [novo, setNovo] = useState(false);
  const vistosNaMemoria = useRef<Set<string> | null>(null);

  const pedidos = useQuery({
    queryKey: CHAVE_DOS_PEDIDOS_DE_VISITA,
    queryFn: lerPedidosDeVisita,
    enabled: ligado,
    staleTime: 15_000,
    refetchInterval: RITMO_MS,
    refetchOnWindowFocus: true,
  });
  const aguardando = useQuery({
    queryKey: CHAVE_DOS_AGUARDANDO,
    queryFn: lerPedidosAguardando,
    enabled: ligado,
    staleTime: 15_000,
    refetchInterval: RITMO_MS,
    refetchOnWindowFocus: true,
  });
  const lista = ligado ? (pedidos.data ?? []) : [];
  const esperando = ligado ? (aguardando.data ?? []) : [];

  // O toque e a notificação do sistema, só para pedido que esta pessoa ainda não viu.
  useEffect(() => {
    if (!ligado || pedidos.data === undefined) return;
    const vistos = lerVistos(usuarioId) ?? vistosNaMemoria.current;
    const ids = pedidos.data.map((p) => p.id);
    if (vistos === null) {
      // Primeira vez neste navegador: o que já estava lá o aviso mostra, sem tocar.
      vistosNaMemoria.current = new Set(ids);
      gravarVistos(usuarioId, ids);
      return;
    }
    const novos = pedidosNaoVistos(pedidos.data, vistos);
    const todos = [...new Set([...vistos, ...ids])];
    vistosNaMemoria.current = new Set(todos);
    gravarVistos(usuarioId, todos);
    if (novos.length === 0) return;
    setNovo(true);
    if (estaSilenciado(usuarioId)) return;

    const marca = `visita:${novos.map((p) => p.id).join(',')}`;
    const comSom = somEstaLigado(usuarioId);
    const somResolvido =
      comSom && somDestravado() && (outraAbaJaTocou(usuarioId, marca) || tocarSom());
    if (document.hidden || !document.hasFocus()) {
      const primeiro = novos[0];
      if (primeiro === undefined) return;
      void mostrarAviso({
        titulo: `${EMPRESA.nomeNoAviso}: pedido de visita`,
        corpo:
          novos.length === 1
            ? linhaDoPedido(primeiro)
            : `${novos.length} pedidos de visita esperando a sua decisão`,
        marca,
        botao: 'Ver pedido',
        alvos: [] as const,
        destino: primeiro.caminho,
        silenciosa: !comSom || somResolvido,
        aoClicar: () => abrirConversa(primeiro.caminho),
      });
    }
  }, [ligado, usuarioId, pedidos.data, abrirConversa]);

  const atualizar = useCallback(() => {
    void consultas.invalidateQueries({ queryKey: CHAVE_DOS_PEDIDOS_DE_VISITA });
    void consultas.invalidateQueries({ queryKey: CHAVE_DOS_AGUARDANDO });
  }, [consultas]);

  if (!ligado || (lista.length === 0 && esperando.length === 0)) return null;

  // O relógio do aviso é a última leitura (a cada 30 s): "há 3 min" sem relógio próprio.
  const agora = Math.max(pedidos.dataUpdatedAt, aguardando.dataUpdatedAt);
  const titulo =
    lista.length === 0
      ? esperando.length === 1
        ? '1 visita esperando o cliente'
        : `${esperando.length} visitas esperando o cliente`
      : lista.length === 1
        ? 'Pedido de visita'
        : `${lista.length} pedidos de visita`;
  const assinatura = primeiroNome(usuarioNome);

  return (
    <AvisoNoTopo
      icone={CalendarCheck}
      rotulo="Visitas"
      titulo={titulo}
      quantos={lista.length === 0 ? esperando.length : lista.length}
      novo={novo}
      calmo={lista.length === 0}
      aoAbrir={() => setNovo(false)}
      // Na Agenda em "Dia em foco" os mesmos pedidos estão em "Precisam de você": o botão
      // some para não dizer a mesma coisa duas vezes (29/12/2026). O toque e a notificação
      // continuam.
      className="[body:has([data-visitas-na-tela])_&]:hidden"
    >
      {lista.length > 0 && (
        <ul className="space-y-2">
          {naOrdemDeResponder(lista, new Date(agora)).map((p) => (
            <CartaoDoPedido
              key={p.id}
              pedido={p}
              agora={agora}
              assinatura={assinatura}
              aoMudar={atualizar}
            />
          ))}
        </ul>
      )}
      {esperando.length > 0 && (
        <section aria-label="Esperando o cliente" className="space-y-2">
          <h3 className="px-1 pt-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Esperando o cliente responder
          </h3>
          <ul className="space-y-2">
            {esperando.map((a) => (
              <CartaoAguardando key={a.id} pedido={a} assinatura={assinatura} aoMudar={atualizar} />
            ))}
          </ul>
        </section>
      )}
    </AvisoNoTopo>
  );
}

/** A mensagem que o cliente vai receber, como sai no WhatsApp (assinada por quem decide). */
function Previa({
  assinatura,
  texto,
  naoChega = false,
}: {
  assinatura: string;
  texto: string;
  naoChega?: boolean;
}) {
  return (
    <div className="rounded-xl rounded-tr-sm bg-primary/10 px-3 py-2">
      <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {naoChega ? 'Não chega com a janela fechada' : 'O cliente vai receber'}
      </p>
      <p className="mt-1 text-sm">
        <span className="font-semibold text-primary">{assinatura}:</span>
        <br />
        {texto}
      </p>
    </div>
  );
}

const SEM_DIAS: readonly HorarioAberto[] = [];

/**
 * Os horários livres dos dias de visita que mostram o imóvel do pedido (22/12/2026): um
 * toque preenche o dia e a hora. Sem dia aberto, nada aparece e o aviso fica como era.
 */
function HorariosLivres({
  abertos,
  dia,
  hora,
  aoEscolher,
}: {
  abertos: readonly HorarioAberto[];
  dia: string | null;
  hora: string;
  aoEscolher: (dia: string, hora: string) => void;
}) {
  if (abertos.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium">Horários livres dos dias de visita</p>
      {abertos.slice(0, 3).map((a) => (
        <div key={`${a.dia}-${a.responsavel ?? ''}`} className="space-y-1.5">
          <p className="text-xs text-muted-foreground">
            {a.data}
            {a.responsavel === null ? '' : ` · ${a.responsavel} atende`}
          </p>
          <div
            role="group"
            aria-label={`Horários livres de ${a.data}`}
            className="flex flex-wrap gap-1.5"
          >
            {a.horas.map((h) => {
              const ativo = dia === a.dia && hora === h;
              return (
                <Button
                  key={h}
                  type="button"
                  size="sm"
                  variant={ativo ? 'default' : 'outline'}
                  aria-pressed={ativo}
                  className="toque max-md:px-3.5"
                  onClick={() => aoEscolher(a.dia, h)}
                >
                  {horaTexto(h)}
                </Button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function Problema({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-xs font-medium text-morno-texto">
      {children}
    </p>
  );
}

type Modo = 'aceitar' | 'agendar' | 'nao';

/**
 * Os horários livres da Agenda de quem está vendo, com a mensagem pronta (29/12/2026).
 *
 * Decisão do dono: todo pedido de visita vira pendência com horário sugerido, e aprovar é um
 * toque; a IA não marca sozinha. O primeiro horário vem escolhido, a mensagem que o cliente
 * vai receber aparece inteira, e o botão manda exatamente ela. Dentro do que o cliente pediu,
 * confirma; fora, propõe e espera a resposta dele.
 */
function SugestaoDeHorario({
  pedido: p,
  escolhido: s,
  assinatura,
  agora,
  janelaFechada,
  enviando,
  erro,
  aoEscolher,
  aoDecidir,
  aoAbrir,
}: {
  pedido: PedidoDeVisita;
  escolhido: HorarioSugerido;
  assinatura: string;
  agora: Date;
  janelaFechada: boolean;
  enviando: boolean;
  erro: string | null;
  aoEscolher: (s: HorarioSugerido) => void;
  aoDecidir: (decisao: Decisao) => void;
  aoAbrir: (m: Modo) => void;
}) {
  const saida = oQueSai(p, s.dia, s.hora);
  const porque = porQueOutroHorario(p, agora);
  const rotulo =
    p.sugestoes.length === 1 ? 'Horário livre na sua Agenda' : 'Horários livres na sua Agenda';
  const outros = (
    <div className="grid grid-cols-2 gap-1.5">
      <Button size="sm" variant="outline" disabled={enviando} onClick={() => aoAbrir('agendar')}>
        Outro horário
      </Button>
      <Button size="sm" variant="destructive" disabled={enviando} onClick={() => aoAbrir('nao')}>
        Não é possível
      </Button>
    </div>
  );

  // Fora das 24 h a proposta não chega: o caminho é o modelo, com os horários à mão.
  if (janelaFechada && saida.decisao === 'outro_dia') {
    return (
      <div className="space-y-2.5">
        <div className="space-y-1">
          <p className="text-xs font-medium">{rotulo}</p>
          <p className="text-sm">
            {p.sugestoes.map((x) => `${diaCurto(x.dia)}, ${horaTexto(x.hora)}`).join(' · ')}
          </p>
          <p className="text-xs text-muted-foreground">
            {porque !== null && `${porque} `}Quando ele responder ao modelo, proponha por aqui.
          </p>
        </div>
        <Button asChild className="toque w-full max-md:h-11">
          <LinkDaConversa caminho={p.caminho}>Mandar um modelo pela conversa</LinkDaConversa>
        </Button>
        {outros}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="space-y-1.5">
        <p className="text-xs font-medium">{rotulo}</p>
        {porque !== null && <p className="text-xs text-muted-foreground">{porque}</p>}
        <div role="group" aria-label={rotulo} className="flex flex-wrap gap-1.5">
          {p.sugestoes.map((x) => {
            const ativo = x.dia === s.dia && x.hora === s.hora;
            return (
              <Button
                key={`${x.dia} ${x.hora}`}
                type="button"
                size="sm"
                variant={ativo ? 'default' : 'outline'}
                aria-pressed={ativo}
                className="toque max-md:px-3.5"
                disabled={enviando}
                onClick={() => aoEscolher(x)}
              >
                {diaCurto(x.dia)} · {horaTexto(x.hora)}
              </Button>
            );
          })}
        </div>
        {s.junto && (
          <p className="text-xs text-muted-foreground">
            Já há visita a este imóvel nesse dia: dá para fazer uma viagem só.
          </p>
        )}
      </div>
      <Previa assinatura={assinatura} texto={saida.texto} naoChega={janelaFechada} />
      <p className="text-xs text-muted-foreground">
        {janelaFechada
          ? 'A visita entra na Agenda, mas esta mensagem não chega: avise o cliente com um modelo, pela conversa.'
          : saida.decisao === 'aprovada'
            ? 'É o que o cliente pediu: a visita entra na Agenda como confirmada.'
            : 'O horário fica reservado na Agenda até o cliente responder.'}
      </p>
      {erro !== null && <Problema>{erro}</Problema>}
      <Button
        className="toque w-full max-md:h-11"
        disabled={enviando}
        onClick={() => aoDecidir(saida.decisao)}
      >
        {saida.decisao === 'aprovada' ? 'Confirmar' : 'Propor'} {diaCurto(s.dia)}, às{' '}
        {horaTexto(s.hora)}
      </Button>
      {outros}
    </div>
  );
}

/** Também na Agenda em "Dia em foco", em "Precisam de você" (29/12/2026). */
export function CartaoDoPedido({
  pedido: p,
  agora,
  assinatura,
  aoMudar,
}: {
  pedido: PedidoDeVisita;
  agora: number;
  assinatura: string;
  aoMudar: () => void;
}) {
  const [modo, setModo] = useState<Modo | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [horaAceitar, setHoraAceitar] = useState(() => horaSugerida(p));
  const [agendar, setAgendar] = useState(() => sugestaoParaAgendar(p, new Date()));
  const [motivo, setMotivo] = useState<string>(MOTIVOS_DE_NAO[0]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const consultaDosDias = useQuery({
    queryKey: chaveDosHorariosAbertos(p.anuncioId),
    queryFn: () => buscarHorariosAbertos(p.anuncioId),
    enabled: DIAS_DE_VISITA_NA_EMPRESA && (modo === 'aceitar' || modo === 'agendar'),
    staleTime: 15_000,
  });
  const abertos = consultaDosDias.data ?? SEM_DIAS;
  // Num horário de um dia aberto, a visita vai para a agenda de quem atende o dia.
  const agendaDe = (dia: string | null, hora: string): string => {
    const aberto = dia === null ? null : diaDoHorario(abertos, dia, hora);
    return aberto === null
      ? 'na sua Agenda'
      : `na agenda de ${aberto.responsavel ?? 'quem atende'}`;
  };

  const instante = new Date(agora);
  const horaDoAceite = p.hora ?? horaAceitar;
  const problemaDoAceite =
    p.data === null
      ? 'O cliente não disse o dia. Use Agendar para propor um.'
      : problemaDoQuando(p.data, horaDoAceite, instante);
  const problemaDoAgendar = problemaDoQuando(agendar.dia, agendar.hora, instante);
  const saida = oQueSai(p, agendar.dia, agendar.hora);
  const janela = janelaDoPedido(p, instante);
  const propostaNaoChega = saida.decisao === 'outro_dia' && janela?.fechada === true;

  // O horário livre que o banco sugere (29/12/2026): o primeiro já vem escolhido, e um toque
  // confirma ou propõe. Se alguém ocupar o escolhido, volta para o primeiro da lista nova.
  const sugerido =
    p.sugestoes.find((s) => `${s.dia} ${s.hora}` === escolhido) ?? p.sugestoes[0] ?? null;

  const abrir = (m: Modo | null) => {
    setErro(null);
    setModo(m);
  };

  const decidir = async (decisao: Decisao, dia: string | null, hora: string | null) => {
    const quando = dia !== null && hora !== null ? quandoEmFortaleza(dia, hora) : null;
    setEnviando(true);
    setErro(null);
    try {
      const r = await decidirPedidoDeVisita(
        p.id,
        decisao,
        quando,
        decisao === 'recusada' ? motivo : null,
      );
      const aviso = textoDaDecisao(decisao, r);
      mostrar(aviso);
      if (r.ok || r.motivo === 'ja_decidido' || r.motivo === 'nao_existe') aoMudar();
      else setErro(aviso.descricao ?? aviso.titulo);
    } catch (e) {
      toast.error('Não deu para decidir', {
        description: e instanceof Error ? e.message : 'Tente de novo.',
      });
    } finally {
      setEnviando(false);
    }
  };

  // "Ignorar" (30/12/2026): some para todos os admins, num toque; nada vai ao cliente.
  const ignorar = async () => {
    setEnviando(true);
    setErro(null);
    try {
      const r = await ignorarPedidoDeVisita(p.id);
      mostrar(textoDoIgnorar(r));
      if (r.ok || r.motivo === 'ja_decidido' || r.motivo === 'nao_existe') aoMudar();
    } catch (e) {
      toast.error('Não deu para ignorar', {
        description: e instanceof Error ? e.message : 'Tente de novo.',
      });
    } finally {
      setEnviando(false);
    }
  };

  const voltar = (
    <Button size="sm" variant="ghost" onClick={() => abrir(null)} disabled={enviando}>
      Voltar
    </Button>
  );

  return (
    <li className="space-y-3 rounded-xl border bg-background p-3">
      <div className="flex items-center gap-2 text-xs">
        <span className="relative flex size-2" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-menta opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2 rounded-full bg-menta" />
        </span>
        <span className="text-[11px] font-bold tracking-wide text-menta-texto uppercase">
          Pedido de visita
        </span>
        <span className="ml-auto text-muted-foreground">{haQuanto(p.criadoEm, agora)}</span>
      </div>

      <p className="font-heading text-lg leading-tight font-semibold">{p.cliente}</p>

      <ul className="space-y-2.5">
        <li className="flex gap-2.5">
          <MapPin
            className="size-8 shrink-0 rounded-lg bg-primary/10 p-1.5 text-primary"
            aria-hidden
          />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              Local da visita
            </p>
            <p className="text-sm font-medium">{p.titulo}</p>
            {(p.lugar !== null || p.codigo !== null) && (
              <p className="text-xs text-muted-foreground">
                {[p.lugar, p.codigo].filter((x) => x !== null).join(' · ')}
              </p>
            )}
          </div>
        </li>
        <li className="flex gap-2.5">
          <CalendarDays
            className="size-8 shrink-0 rounded-lg bg-primary/10 p-1.5 text-primary"
            aria-hidden
          />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              Dia e horário pedidos
            </p>
            <p className="text-sm font-medium">{quandoPedido(p)}</p>
            {p.comoDisse !== null && (
              <p className="text-xs text-muted-foreground">Na conversa: “{p.comoDisse}”</p>
            )}
          </div>
        </li>
      </ul>

      {janela !== null && (
        <p
          className={`flex gap-1.5 text-xs ${janela.fechada ? 'font-medium text-morno-texto' : 'text-muted-foreground'}`}
        >
          <Clock className="mt-px size-3.5 shrink-0" aria-hidden />
          {janela.texto}
        </p>
      )}

      {modo === null && sugerido !== null && (
        <SugestaoDeHorario
          pedido={p}
          escolhido={sugerido}
          assinatura={assinatura}
          agora={instante}
          janelaFechada={janela?.fechada === true}
          enviando={enviando}
          erro={erro}
          aoEscolher={(s) => setEscolhido(`${s.dia} ${s.hora}`)}
          aoDecidir={(decisao) => void decidir(decisao, sugerido.dia, sugerido.hora)}
          aoAbrir={abrir}
        />
      )}

      {modo === null && sugerido === null && (
        <div className="grid grid-cols-3 gap-1.5">
          <Button size="sm" onClick={() => abrir('aceitar')}>
            Aceitar
          </Button>
          <Button size="sm" variant="outline" onClick={() => abrir('agendar')}>
            Agendar
          </Button>
          <Button size="sm" variant="destructive" onClick={() => abrir('nao')}>
            Não é possível
          </Button>
        </div>
      )}

      {modo === null && (
        <Button
          size="sm"
          variant="outline"
          className="w-full text-muted-foreground"
          disabled={enviando}
          title="O aviso some para todos os admins. Nada é mandado ao cliente."
          onClick={() => void ignorar()}
        >
          <EyeOff aria-hidden />
          Ignorar
        </Button>
      )}

      {modo === 'aceitar' && (
        <div className="space-y-3 rounded-xl bg-muted p-3">
          <p className="text-sm font-semibold">
            {p.hora !== null ? 'Aceitar no dia e no horário pedidos' : 'Aceitar no dia pedido'}
          </p>
          {p.data !== null && p.hora === null && (
            <div className="space-y-1.5">
              <Label htmlFor={`visita-hora-aceitar-${p.id}`}>
                Horário
                {p.periodo !== null ? ` (o cliente pediu ${PERIODOS[p.periodo].rotulo})` : ''}
              </Label>
              <select
                id={`visita-hora-aceitar-${p.id}`}
                value={horaAceitar}
                onChange={(e) => setHoraAceitar(e.target.value)}
                className={CAMPO}
              >
                {[...new Set([...horariosDoPeriodo(p.periodo), horaAceitar])].sort().map((h) => (
                  <option key={h} value={h}>
                    {horaTexto(h)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {p.hora === null ? (
            <HorariosLivres
              abertos={abertos.filter((a) => a.dia === p.data)}
              dia={p.data}
              hora={horaAceitar}
              aoEscolher={(_, h) => setHoraAceitar(h)}
            />
          ) : null}
          {problemaDoAceite === null && p.data !== null ? (
            <>
              <Previa
                assinatura={assinatura}
                texto={textoDaConfirmacao(p.imovel, p.data, horaDoAceite)}
                naoChega={janela?.fechada === true}
              />
              <p className="text-xs text-muted-foreground">
                {janela?.fechada
                  ? `A visita entra ${agendaDe(p.data, horaDoAceite)}, mas esta mensagem não chega: avise o cliente com um modelo, pela conversa.`
                  : `A visita entra ${agendaDe(p.data, horaDoAceite)} como confirmada.`}
              </p>
            </>
          ) : (
            <Problema>{problemaDoAceite}</Problema>
          )}
          {erro !== null && <Problema>{erro}</Problema>}
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              disabled={enviando || problemaDoAceite !== null}
              onClick={() => void decidir('aprovada', p.data, horaDoAceite)}
            >
              Confirmar visita
            </Button>
            {voltar}
          </div>
        </div>
      )}

      {modo === 'agendar' && (
        <div className="space-y-3 rounded-xl bg-muted p-3">
          <p className="text-sm font-semibold">Escolha o dia e o horário</p>
          <HorariosLivres
            abertos={abertos}
            dia={agendar.dia}
            hora={agendar.hora}
            aoEscolher={(dia, hora) => setAgendar({ dia, hora })}
          />
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor={`visita-dia-${p.id}`}>Dia</Label>
              <Input
                id={`visita-dia-${p.id}`}
                type="date"
                value={agendar.dia}
                onChange={(e) => setAgendar((a) => ({ ...a, dia: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`visita-hora-${p.id}`}>Horário</Label>
              <Input
                id={`visita-hora-${p.id}`}
                type="time"
                step={900}
                value={agendar.hora}
                onChange={(e) => setAgendar((a) => ({ ...a, hora: e.target.value }))}
              />
            </div>
          </div>
          {problemaDoAgendar === null ? (
            <>
              <Previa
                assinatura={assinatura}
                texto={saida.texto}
                naoChega={janela?.fechada === true}
              />
              <p className="text-xs text-muted-foreground">
                {propostaNaoChega
                  ? 'Com a janela fechada, a proposta não chega ao cliente. Mande um modelo pela conversa e proponha quando ele responder.'
                  : saida.decisao === 'aprovada'
                    ? `Cabe no que o cliente pediu: a visita entra ${agendaDe(agendar.dia, agendar.hora)} como confirmada.`
                    : `O horário fica reservado ${agendaDe(agendar.dia, agendar.hora)} até o cliente responder.`}
              </p>
            </>
          ) : (
            <Problema>{problemaDoAgendar}</Problema>
          )}
          {erro !== null && <Problema>{erro}</Problema>}
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              disabled={enviando || problemaDoAgendar !== null || propostaNaoChega}
              onClick={() => void decidir(saida.decisao, agendar.dia, agendar.hora)}
            >
              {saida.decisao === 'aprovada' ? 'Confirmar visita' : 'Enviar ao cliente'}
            </Button>
            {voltar}
          </div>
        </div>
      )}

      {modo === 'nao' && (
        <div className="space-y-3 rounded-xl bg-muted p-3">
          <p className="text-sm font-semibold">
            Por que não é possível?{' '}
            <span className="font-normal text-muted-foreground">Só a equipe vê.</span>
          </p>
          <div role="radiogroup" aria-label="Motivo" className="space-y-1.5">
            {MOTIVOS_DE_NAO.map((m, i) => (
              <label
                key={m}
                htmlFor={`visita-motivo-${p.id}-${i}`}
                className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm max-md:min-h-11 ${
                  motivo === m ? 'border-primary bg-primary/10' : 'bg-background'
                }`}
              >
                <input
                  type="radio"
                  id={`visita-motivo-${p.id}-${i}`}
                  name={`visita-motivo-${p.id}`}
                  value={m}
                  checked={motivo === m}
                  onChange={() => setMotivo(m)}
                  className="accent-primary"
                />
                {m}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            O cliente não recebe mensagem automática. A conversa fica com a equipe para combinar com
            ele.
          </p>
          {erro !== null && <Problema>{erro}</Problema>}
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="destructive"
              disabled={enviando}
              onClick={() => void decidir('recusada', null, null)}
            >
              Marcar como não é possível
            </Button>
            {voltar}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-2 text-xs text-muted-foreground">
        <span>Todos os admins foram avisados. Vale a primeira decisão.</span>
        <LinkDaConversa
          caminho={p.caminho}
          className="dedo inline-flex items-center gap-1 font-medium text-primary hover:underline max-md:min-h-11"
        >
          <MessageSquare className="size-3.5" aria-hidden />
          Ver conversa
        </LinkDaConversa>
      </div>
    </li>
  );
}

export function CartaoAguardando({
  pedido: a,
  assinatura,
  aoMudar,
}: {
  pedido: PedidoAguardando;
  assinatura: string;
  aoMudar: () => void;
}) {
  const [resposta, setResposta] = useState<'confirmou' | 'nao_pode' | null>(null);
  const [enviando, setEnviando] = useState(false);

  const marcar = async (confirmou: boolean) => {
    setEnviando(true);
    try {
      const r = await responderPeloCliente(a.id, confirmou);
      mostrar(textoDaResposta(confirmou, r));
      if (r.ok || r.motivo === 'ja_respondido' || r.motivo === 'nao_aguarda') aoMudar();
    } catch (e) {
      toast.error('Não deu para marcar', {
        description: e instanceof Error ? e.message : 'Tente de novo.',
      });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <li className="space-y-2.5 rounded-xl border border-dashed bg-background p-3">
      <div className="flex items-center gap-2 text-xs">
        <Clock className="size-3.5 text-morno-texto" aria-hidden />
        <span className="font-semibold text-morno-texto">Aguardando o cliente</span>
        {a.propostoPor !== null && (
          <span className="ml-auto text-muted-foreground">
            proposto por {primeiroNome(a.propostoPor)}
          </span>
        )}
      </div>
      <div>
        <p className="text-sm font-semibold">{a.cliente}</p>
        <p className="text-sm">
          {a.quando.charAt(0).toUpperCase() + a.quando.slice(1)}
          <span className="text-muted-foreground">
            {' · '}
            {a.imovel}
          </span>
        </p>
        {a.naAgenda && (
          <p className="text-xs text-muted-foreground">Reservado na Agenda até ele responder.</p>
        )}
      </div>

      {resposta === 'confirmou' && (
        <div className="space-y-2.5 rounded-xl bg-muted p-3">
          <Previa assinatura={assinatura} texto={confirmacaoDaProposta(a)} />
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" disabled={enviando} onClick={() => void marcar(true)}>
              Confirmar visita
            </Button>
            <Button size="sm" variant="ghost" disabled={enviando} onClick={() => setResposta(null)}>
              Voltar
            </Button>
          </div>
        </div>
      )}
      {resposta === 'nao_pode' && (
        <div className="space-y-2.5 rounded-xl bg-muted p-3">
          <p className="text-xs text-muted-foreground">
            A reserva sai da Agenda e nada é enviado ao cliente. Combine outro horário pela
            conversa.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="destructive"
              disabled={enviando}
              onClick={() => void marcar(false)}
            >
              Tirar da Agenda
            </Button>
            <Button size="sm" variant="ghost" disabled={enviando} onClick={() => setResposta(null)}>
              Voltar
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {resposta === null && (
          <>
            <Button size="sm" variant="outline" onClick={() => setResposta('confirmou')}>
              Cliente confirmou
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setResposta('nao_pode')}>
              Cliente não pode
            </Button>
          </>
        )}
        <LinkDaConversa
          caminho={a.caminho}
          className="dedo ml-auto inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline max-md:min-h-11"
        >
          <MessageSquare className="size-3.5" aria-hidden />
          Ver conversa
        </LinkDaConversa>
      </div>
    </li>
  );
}
