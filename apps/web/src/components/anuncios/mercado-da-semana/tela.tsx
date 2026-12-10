'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, CircleAlert, ExternalLink, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

import {
  CHAVE_DO_MERCADO_DA_SEMANA,
  type ItemDaAmostra,
  type Resposta,
  RESPOSTAS_DE_OUTRO,
  RESPOSTAS_DO_ANUNCIO,
  carregarAmostra,
  fraseDaSituacao,
  numerosDoItem,
  responder,
  rotuloDaResposta,
  tituloDoItem,
} from './dados';

/**
 * Conferir o mercado da semana (Imova, 10/12/2026, opção 1 escolhida pelo dono).
 *
 * Toda segunda o sistema sorteia anúncios do mercado para a equipe conferir se o CRM
 * guardou o preço, a área e o lugar certos (`mercado_conferencias`). Sem nenhuma
 * conferência em duas semanas, as vantagens aprovadas voltam para aprovação a cada coleta
 * (`app.mercado_amostra_em_dia`). Até aqui não havia tela: 60 itens sorteados, nenhum
 * conferido. Os que sustentam vantagens (estrato B) vêm primeiro.
 */
export function TelaMercadoDaSemana() {
  const consulta = useQuery({
    queryKey: CHAVE_DO_MERCADO_DA_SEMANA,
    queryFn: carregarAmostra,
    staleTime: 30_000,
  });
  const a = consulta.data;
  const pendentes = a?.itens.filter((i) => !i.resposta) ?? [];
  const feitos = a?.itens.filter((i) => i.resposta) ?? [];

  return (
    <div className="flex w-full max-w-4xl flex-col gap-5">
      <header className="flex flex-col gap-3">
        <Link
          href="/anuncios/vantagens"
          className="toque inline-flex h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground md:h-8"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Vantagens dos anúncios
        </Link>
        <div className="min-w-0">
          <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
            Conferir o mercado da semana
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            As vantagens que a IA conta aos clientes vêm de anúncios de outros sites. Para ter
            certeza de que o CRM leu certo, abra um anúncio, compare com o que está aqui e diga se
            confere. Basta 1 por semana.
          </p>
        </div>
      </header>

      {consulta.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : consulta.isError ? (
        <p className="rounded-xl border border-border p-4 text-sm">
          Não deu para carregar a amostra: {consulta.error.message}
        </p>
      ) : !a ? (
        <p className="rounded-xl border border-border p-4 text-sm">
          Só admin, gestor e SDR conferem o mercado.
        </p>
      ) : (
        <>
          <p
            className={cn(
              'flex gap-2 rounded-2xl px-4 py-3 text-sm',
              a.conferidos_na_semana > 0 ? 'bg-muted/60' : 'border-2 border-menta bg-card',
            )}
          >
            {a.conferidos_na_semana > 0 ? (
              <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : (
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            )}
            <span>{fraseDaSituacao(a)}</span>
          </p>

          {a.itens.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card px-6 py-10 text-center text-sm">
              <b>Nenhuma amostra nesta semana ainda.</b>
              <p className="text-muted-foreground">O sorteio sai na segunda, depois da coleta.</p>
            </div>
          ) : (
            <section aria-labelledby="pendentes" className="flex flex-col gap-3">
              <h2 id="pendentes" className="text-sm font-semibold">
                Para conferir{' '}
                <span className="numerico font-normal text-muted-foreground">
                  · {pendentes.length}
                </span>
              </h2>
              {pendentes.length === 0 ? (
                <p className="text-sm text-muted-foreground">Tudo conferido nesta semana.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {pendentes.map((i) => (
                    <CartaoDoItem key={i.id} i={i} />
                  ))}
                </ul>
              )}
            </section>
          )}

          {feitos.length > 0 ? (
            <section aria-labelledby="feitos" className="flex flex-col gap-2">
              <h2 id="feitos" className="text-sm font-semibold">
                Já conferidos{' '}
                <span className="numerico font-normal text-muted-foreground">
                  · {feitos.length}
                </span>
              </h2>
              <ul className="flex flex-col gap-2">
                {feitos.map((i) => (
                  <li
                    key={i.id}
                    className="grid grid-cols-[minmax(0,1fr)] gap-1 rounded-xl border border-border bg-card p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="font-medium">{tituloDoItem(i)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {i.fonte}
                        {i.conferido_por ? ` · por ${i.conferido_por}` : ''}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                        i.resposta === 'confere' || i.resposta === 'saiu_do_ar'
                          ? 'bg-muted'
                          : 'bg-destructive/10 text-destructive-texto',
                      )}
                    >
                      {i.resposta ? rotuloDaResposta(i.resposta) : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function CartaoDoItem({ i }: { i: ItemDaAmostra }) {
  const qc = useQueryClient();
  const [pedindo, setPedindo] = useState<{
    resposta: Resposta;
    pede: 'preco' | 'area' | 'codigo';
  } | null>(null);
  const [valor, setValor] = useState('');
  const [enviando, setEnviando] = useState(false);
  const numeros = numerosDoItem(i);
  const opcoes = i.tipo === 'anuncio' ? RESPOSTAS_DO_ANUNCIO : RESPOSTAS_DE_OUTRO;

  async function enviar(resposta: Resposta, extra?: Record<string, unknown>) {
    setEnviando(true);
    const r = await responder(i.id, resposta, extra);
    setEnviando(false);
    if (!r.ok) {
      toast.error(r.frase);
      return;
    }
    setPedindo(null);
    setValor('');
    toast.success(
      resposta === 'nao_consegui'
        ? 'Anotado. Tente outro anúncio da lista: "não consegui" não conta como conferido.'
        : 'Conferido. Obrigado!',
    );
    void qc.invalidateQueries({ queryKey: CHAVE_DO_MERCADO_DA_SEMANA });
    void qc.invalidateQueries({ queryKey: ['meu-dia'] });
  }

  function confirmarValor() {
    if (!pedindo) return;
    if (pedindo.pede === 'codigo') {
      const codigo = valor.trim().toUpperCase();
      if (!codigo) return;
      void enviar(pedindo.resposta, { codigo });
      return;
    }
    const n = Number(
      valor
        .replace(/\./g, '')
        .replace(',', '.')
        .replace(/[^\d.]/g, ''),
    );
    if (!Number.isFinite(n) || n <= 0) {
      toast.error(
        pedindo.pede === 'preco'
          ? 'Digite o preço que aparece no anúncio.'
          : 'Digite a área em m².',
      );
      return;
    }
    void enviar(pedindo.resposta, { [pedindo.pede]: n });
  }

  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          {i.estrato === 'B' ? (
            <span className="mb-1 inline-flex rounded-full bg-menta-fundo px-2 py-0.5 text-xs font-medium text-menta-texto">
              Usado nas vantagens
            </span>
          ) : null}
          <p className="font-semibold">{tituloDoItem(i)}</p>
          <p className="text-xs text-muted-foreground">{i.fonte}</p>
        </div>
        <Button asChild size="sm" variant="outline" className="toque h-11 md:h-8">
          <a href={i.link} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden="true" />
            {i.tipo === 'anuncio' ? 'Abrir o anúncio' : 'Abrir a página'}
          </a>
        </Button>
      </div>

      {numeros.length > 0 ? (
        <dl className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl bg-muted/60 px-3 py-2">
          <span className="w-full text-xs text-muted-foreground">O que o CRM guardou:</span>
          {numeros.map((n) => (
            <div key={n.rotulo} className="flex gap-1.5">
              <dt className="text-muted-foreground">{n.rotulo}</dt>
              <dd className="numerico font-semibold">{n.valor}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {pedindo ? (
        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium" htmlFor={`valor-${i.id}`}>
            {pedindo.pede === 'preco'
              ? 'Qual preço aparece no anúncio?'
              : pedindo.pede === 'area'
                ? 'Qual área aparece no anúncio (m²)?'
                : 'Qual o código do nosso imóvel? (por exemplo, TE0007)'}
          </label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={`valor-${i.id}`}
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              inputMode={pedindo.pede === 'codigo' ? 'text' : 'decimal'}
              className="h-11 w-48 md:h-9"
              autoFocus
            />
            <Button
              size="lg"
              className="toque h-11 md:h-9"
              disabled={enviando}
              onClick={confirmarValor}
            >
              <Check aria-hidden="true" />
              Enviar
            </Button>
            <Button
              variant="ghost"
              size="lg"
              className="toque h-11 md:h-9"
              disabled={enviando}
              onClick={() => {
                setPedindo(null);
                setValor('');
              }}
            >
              Voltar
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-muted-foreground">
            {i.tipo === 'anuncio'
              ? 'Depois de abrir, o anúncio:'
              : 'Depois de abrir, o que está aqui:'}
          </span>
          <div className="flex flex-wrap gap-2">
            {opcoes.map((o) => (
              <Button
                key={o.resposta}
                size="sm"
                variant={o.resposta === 'confere' ? 'default' : 'outline'}
                className="toque h-11 md:h-8"
                disabled={enviando}
                onClick={() => {
                  const pede = (o as { pede?: 'preco' | 'area' | 'codigo' }).pede;
                  if (pede) setPedindo({ resposta: o.resposta, pede });
                  else void enviar(o.resposta);
                }}
              >
                {o.resposta === 'confere' ? <Check aria-hidden="true" /> : null}
                {o.rotulo}
              </Button>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}
