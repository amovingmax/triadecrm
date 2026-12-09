'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, CircleCheckBig, Clock, Lock, Send, UserX } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { buscarCumprimentos, buscarModelos, buscarTetoDeHoje } from '@/components/envios/dados';
import type { Modelo } from '@/components/envios/tipos';

import { CHAVE_DOS_CLIENTES, chaveDosEnvios, fraseDoMotivo, mandarAoLote } from './dados';
import {
  type ClienteDoLote,
  PRECO_DO_MODELO,
  contar,
  numero,
  reais,
  situacao,
  textoPara,
} from './regras';

/**
 * A mensagem ao lote todo (Imova, 03/12/2026, parte 2 da proposta C).
 *
 * Quem falou nas últimas 24 h recebe o texto na hora, sem custo. Os outros
 * recebem antes o modelo aprovado pela Meta (R$ 0,32) e o texto sai quando
 * responderem. Ficam de fora quem pediu para não receber e quem recebeu mensagem
 * nossa sem responder em 72 h. Quem manda e confere tudo de novo é o banco
 * (`public.lote_de_clientes_mandar` e o relógio `app.lotes_de_clientes_rodar`).
 */

/** O modelo sai igual para todos: só serve o que não pede campo de cada pessoa. */
function modeloServe(m: Modelo): boolean {
  const vars = [...m.body.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((x) => x[1]);
  return vars.every((v) => v === 'saudacao' || v === 'atendente');
}

const CUMPRIMENTO = 'cumprimento';

export function MensagemAoLote({
  loteId,
  nomeDoLote,
  entram,
  imovelDoLote = null,
  meuNome,
  aoFechar,
}: {
  loteId: string;
  nomeDoLote: string;
  entram: readonly ClienteDoLote[];
  /** No lote da Prospecção, o anúncio do lote: é ele que {imóvel} vira. */
  imovelDoLote?: string | null;
  /** Primeiro nome de quem está mandando: é a assinatura do texto. */
  meuNome: string;
  aoFechar: () => void;
}) {
  const qc = useQueryClient();
  const ct = useMemo(() => contar(entram), [entram]);
  const [texto, setTexto] = useState('');
  const [para, setPara] = useState<'todos' | 'gratis'>(ct.modelo.length ? 'todos' : 'gratis');
  const [modelo, setModelo] = useState<string>(CUMPRIMENTO);
  const [depois, setDepois] = useState<'ia' | 'equipe'>('ia');
  const [exemploId, setExemploId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pronto, setPronto] = useState<{ texto: number; modelo: number; fora: number } | null>(
    null,
  );
  const caixa = useRef<HTMLTextAreaElement>(null);
  // Onde o cursor fica depois de "Pôr no texto". Aplicado logo depois de a caixa
  // mudar, antes da próxima tecla: com requestAnimationFrame, quem digitava
  // rápido via a primeira letra ir parar no fim.
  const cursor = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = caixa.current;
    if (el && cursor.current != null) {
      el.focus();
      el.setSelectionRange(cursor.current, cursor.current);
      cursor.current = null;
    }
  }, [texto]);

  const cumprimentos = useQuery({
    queryKey: ['lotes-de-clientes', 'cumprimentos'],
    queryFn: buscarCumprimentos,
    staleTime: 300_000,
  });
  const outros = useQuery({
    queryKey: ['lotes-de-clientes', 'modelos'],
    queryFn: async () => (await buscarModelos()).filter(modeloServe),
    staleTime: 300_000,
  });
  const teto = useQuery({
    queryKey: ['lotes-de-clientes', 'teto'],
    queryFn: buscarTetoDeHoje,
    staleTime: 60_000,
  });

  const temCumprimento = (cumprimentos.data?.length ?? 0) > 0;
  const modelos = outros.data ?? [];
  const semModelo = !temCumprimento && modelos.length === 0;
  const modeloId: number | null =
    modelo === CUMPRIMENTO
      ? (cumprimentos.data?.find((m) => m.template_code.endsWith('MANHA'))?.id ??
        cumprimentos.data?.[0]?.id ??
        null)
      : Number(modelo);
  const corpoDoModelo =
    modelo === CUMPRIMENTO
      ? saudacaoAgora()
      : (modelos.find((m) => String(m.id) === modelo)?.body ?? '')
          .replace(/\{\{\s*saudacao\s*\}\}/g, saudacaoAgora())
          .replace(/\{\{\s*atendente\s*\}\}/g, meuNome);

  const comModelo = para === 'todos' && ct.modelo.length > 0 && !semModelo;
  const recebem = comModelo ? [...ct.gratis, ...ct.modelo] : ct.gratis;
  const custo = comModelo ? ct.modelo.length * PRECO_DO_MODELO : 0;
  const sobra = teto.data?.sobra ?? null;

  const exemplo =
    recebem.find((c) => c.id === exemploId) ??
    (comModelo ? ct.modelo[0] : undefined) ??
    recebem[0] ??
    null;

  const mandar = useMutation({
    mutationFn: () =>
      mandarAoLote({
        lote: loteId,
        conversas: recebem.map((c) => c.id),
        texto: texto.trim(),
        modeloId: comModelo ? modeloId : null,
        depois,
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        setErro(fraseDoMotivo(r.motivo));
        return;
      }
      setPronto({ texto: r.texto, modelo: r.modelo, fora: r.fora });
      void qc.invalidateQueries({ queryKey: chaveDosEnvios(loteId) });
      void qc.invalidateQueries({ queryKey: CHAVE_DOS_CLIENTES });
    },
    onError: (e) => setErro(e.message),
  });

  function por(v: string) {
    const el = caixa.current;
    if (!el) {
      setTexto((t) => `${t}${v}`);
      return;
    }
    const ini = el.selectionStart ?? texto.length;
    const fim = el.selectionEnd ?? texto.length;
    const novo = texto.slice(0, ini) + v + texto.slice(fim);
    cursor.current = ini + v.length;
    setTexto(novo);
  }

  const podeMandar =
    texto.trim().length > 0 && texto.length <= 1000 && recebem.length > 0 && !mandar.isPending;

  return (
    <Dialog open onOpenChange={(aberto) => (aberto ? null : aoFechar())}>
      <DialogContent className="flex max-h-[min(860px,calc(100dvh-2rem))] w-[min(1000px,calc(100vw-2rem))] max-w-none flex-col gap-0 p-0 sm:max-w-none">
        <DialogHeader className="border-b border-border px-5 pt-5 pb-4">
          <DialogTitle className="font-heading text-2xl font-normal break-words">
            Mensagem ao lote · {nomeDoLote}
          </DialogTitle>
          <DialogDescription>
            {numero(entram.length)} {entram.length === 1 ? 'cliente' : 'clientes'} no lote agora.
          </DialogDescription>
        </DialogHeader>

        {pronto ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-menta/40">
              <CircleCheckBig className="size-6" aria-hidden="true" />
            </span>
            <b className="text-lg">
              Pronto. {numero(pronto.texto + pronto.modelo)}{' '}
              {pronto.texto + pronto.modelo === 1 ? 'mensagem está' : 'mensagens estão'} na fila.
            </b>
            <p className="max-w-prose text-sm text-muted-foreground">
              {pronto.texto ? `${numero(pronto.texto)} com o seu texto. ` : ''}
              {pronto.modelo
                ? `${numero(pronto.modelo)} com o modelo; o seu texto vai quando responderem. `
                : ''}
              Saem uma a cada 45 s a 3 min, como alguém digitando. As respostas chegam em Conversas,
              e o andamento fica neste lote.
              {pronto.fora
                ? ` ${numero(pronto.fora)} não ${pronto.fora === 1 ? 'recebe' : 'recebem'} desta vez.`
                : ''}
            </p>
            <Button size="lg" onClick={aoFechar}>
              Fechar
            </Button>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
                <div className="flex min-w-0 flex-col gap-5">
                  <section aria-label="Quem recebe" className="flex flex-col gap-2">
                    <LinhaQuemRecebe
                      icone={<CheckCheck className="size-4" aria-hidden="true" />}
                      titulo="Falaram nas últimas 24 h"
                      sub="Recebem o seu texto na hora, sem custo."
                      n={ct.gratis.length}
                    />
                    <LinhaQuemRecebe
                      icone={<Clock className="size-4" aria-hidden="true" />}
                      titulo="Fora das 24 h"
                      sub={
                        semModelo
                          ? 'Não há modelo aprovado pela Meta agora: ficam de fora desta vez.'
                          : comModelo
                            ? `Recebem antes o modelo aprovado pela Meta (${reais(PRECO_DO_MODELO)} cada). O seu texto sai quando responderem.`
                            : 'Ficam de fora desta vez.'
                      }
                      n={ct.modelo.length}
                      desligada={!comModelo}
                    />
                    {ct.fora.length ? (
                      <LinhaQuemRecebe
                        icone={<UserX className="size-4" aria-hidden="true" />}
                        titulo="Não recebem"
                        sub={ct.fora
                          .map(
                            (c) =>
                              `${c.nome.split(' ')[0]} ${
                                situacao(c) === 'saiu'
                                  ? 'pediu para não receber'
                                  : 'recebeu mensagem nossa sem responder nas últimas 72 h'
                              }`,
                          )
                          .join(' · ')}
                        n={ct.fora.length}
                        desligada
                      />
                    ) : null}
                    {ct.modelo.length > 0 && !semModelo ? (
                      <div
                        role="group"
                        aria-label="Para quem mandar"
                        className="flex flex-wrap gap-2 pt-1"
                      >
                        <Button
                          variant={para === 'todos' ? 'default' : 'outline'}
                          aria-pressed={para === 'todos'}
                          onClick={() => setPara('todos')}
                        >
                          Mandar para os {numero(ct.gratis.length + ct.modelo.length)}
                        </Button>
                        <Button
                          variant={para === 'gratis' ? 'default' : 'outline'}
                          aria-pressed={para === 'gratis'}
                          onClick={() => setPara('gratis')}
                          disabled={ct.gratis.length === 0}
                        >
                          Só os {numero(ct.gratis.length)} de graça
                        </Button>
                      </div>
                    ) : null}
                  </section>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="lote-texto" className="text-sm font-semibold">
                      Sua mensagem
                    </label>
                    <textarea
                      id="lote-texto"
                      ref={caixa}
                      value={texto}
                      onChange={(e) => {
                        setTexto(e.target.value);
                        setErro(null);
                      }}
                      maxLength={1000}
                      rows={5}
                      placeholder="Oi, {nome}, tudo bem? …"
                      className="min-h-28 w-full resize-y rounded-xl border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
                    />
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      Pôr no texto:
                      <Button variant="outline" size="sm" onClick={() => por('{nome}')}>
                        Nome
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => por('{imóvel}')}>
                        Imóvel
                      </Button>
                      <span className="numerico ml-auto">{numero(texto.length)}/1.000</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {imovelDoLote
                        ? `Cada cliente recebe o próprio nome; o imóvel é o do lote: ${imovelDoLote}.`
                        : 'Cada cliente recebe o próprio nome e o imóvel em que mostrou interesse. Quem não tem imóvel recebe “o imóvel”.'}
                    </p>
                  </div>

                  {comModelo ? (
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="lote-modelo" className="text-sm font-semibold">
                        Modelo para quem está fora das 24 h
                      </label>
                      <Select value={modelo} onValueChange={setModelo}>
                        <SelectTrigger id="lote-modelo" className="toque h-11 w-full md:h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {temCumprimento ? (
                            <SelectItem value={CUMPRIMENTO}>
                              Bom dia / Boa tarde / Boa noite (conforme a hora)
                            </SelectItem>
                          ) : null}
                          {modelos.map((m) => (
                            <SelectItem key={m.id} value={String(m.id)}>
                              {m.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        São os modelos aprovados pela Meta hoje. Um modelo novo precisa da aprovação
                        dela antes (de minutos a 1 dia), em Disparos.
                      </p>
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-1.5">
                    <span className="text-sm font-semibold" id="lote-depois">
                      Quando responderem
                    </span>
                    <div
                      role="group"
                      aria-labelledby="lote-depois"
                      className="flex flex-wrap gap-2"
                    >
                      <Button
                        variant={depois === 'ia' ? 'default' : 'outline'}
                        aria-pressed={depois === 'ia'}
                        onClick={() => setDepois('ia')}
                      >
                        A IA continua a conversa
                      </Button>
                      <Button
                        variant={depois === 'equipe' ? 'default' : 'outline'}
                        aria-pressed={depois === 'equipe'}
                        onClick={() => setDepois('equipe')}
                      >
                        A equipe responde
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {depois === 'ia'
                        ? 'Onde a IA já atendia, ela continua depois da sua mensagem e passa para a equipe quando precisar, como já faz hoje. Onde alguém da equipe está atendendo, continua com a equipe.'
                        : 'A IA fica parada nessas conversas até alguém religar. As respostas aparecem para vocês em Conversas.'}
                    </p>
                  </div>
                </div>

                <aside aria-label="Como chega" className="flex flex-col gap-2">
                  <span className="text-sm font-semibold">Como chega</span>
                  {exemplo ? (
                    <>
                      <Select value={exemplo.id} onValueChange={setExemploId}>
                        <SelectTrigger
                          aria-label="Ver como chega para"
                          className="toque h-11 w-full md:h-9"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {recebem.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.nome}
                              {situacao(c) === 'modelo' ? ' · modelo antes' : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div className="flex flex-col gap-2 rounded-2xl bg-muted p-3">
                        {situacao(exemplo) === 'modelo' && comModelo ? (
                          <>
                            <Balao>
                              <span className="mb-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                                <Lock className="size-3" aria-hidden="true" />
                                Modelo aprovado · agora
                              </span>
                              {corpoDoModelo}
                            </Balao>
                            <span className="text-center text-[11px] text-muted-foreground">
                              quando responder, sai:
                            </span>
                          </>
                        ) : null}
                        <Balao>
                          <b className="block">{meuNome}:</b>
                          <span className="whitespace-pre-wrap">
                            {texto.trim()
                              ? textoPara(texto, exemplo, imovelDoLote)
                              : 'Escreva a mensagem para ver como chega.'}
                          </span>
                        </Balao>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">Ninguém do lote recebe agora.</p>
                  )}
                </aside>
              </div>
            </div>

            <DialogFooter className="flex-col items-stretch gap-3 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground sm:max-w-[60ch]">
                {erro ? (
                  <span role="alert" className="font-semibold text-destructive">
                    {erro}{' '}
                  </span>
                ) : null}
                Saem uma a cada 45 s a 3 min.{' '}
                {comModelo ? (
                  <>
                    Os modelos saem das 8h às 17h45 em dia útil e contam no limite de conversas
                    novas do dia
                    {sobra != null ? ` (sobram ${numero(sobra)} hoje)` : ''}
                    {sobra != null && ct.modelo.length > sobra
                      ? '; os que passarem saem no próximo dia útil'
                      : ''}
                    . Custo estimado: <b className="numerico">{reais(custo)}</b>.
                  </>
                ) : (
                  'Sem custo.'
                )}
              </p>
              <div className="flex gap-2 sm:shrink-0">
                <Button variant="ghost" size="lg" onClick={aoFechar}>
                  Cancelar
                </Button>
                <Button size="lg" disabled={!podeMandar} onClick={() => mandar.mutate()}>
                  <Send aria-hidden="true" />
                  {mandar.isPending ? 'Mandando…' : `Mandar para ${numero(recebem.length)}`}
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function saudacaoAgora(): string {
  const h = Number(
    new Intl.DateTimeFormat('pt-BR', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'America/Fortaleza',
    }).format(new Date()),
  );
  return h < 12 ? 'Bom dia!' : h < 18 ? 'Boa tarde!' : 'Boa noite!';
}

function LinhaQuemRecebe({
  icone,
  titulo,
  sub,
  n,
  desligada = false,
}: {
  icone: React.ReactNode;
  titulo: string;
  sub: string;
  n: number;
  desligada?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-xl border border-border p-3',
        desligada && 'bg-muted/40 text-muted-foreground',
      )}
    >
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-muted">
        {icone}
      </span>
      <span className="min-w-0 flex-1">
        <b className="block text-sm text-foreground">{titulo}</b>
        <span className="block text-xs break-words">{sub}</span>
      </span>
      <span className="numerico font-heading text-2xl leading-none text-foreground">
        {numero(n)}
      </span>
    </div>
  );
}

function Balao({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-[90%] self-end rounded-2xl rounded-br-md bg-card px-3 py-2 text-sm shadow-sm">
      {children}
    </div>
  );
}
