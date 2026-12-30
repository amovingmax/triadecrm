'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, MessageCircle, Thermometer, X } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TextoQueRecolhe } from '@/components/ui/texto-que-recolhe';
import { ChipTemperatura } from '@/components/temperatura/chip-temperatura';

import { CHAVE_DO_PAINEL } from './agentes-dados';
import {
  CHAVE_DA_TEMPERATURA,
  type CasoConferido,
  type Sugestao,
  carregarConferencia,
  consequenciasDaSugestao,
  decidirSugestao,
  dia,
  fraseDaSugestao,
  fraseDoCaso,
  fraseDoResumo,
  numero,
} from './temperatura-dados';

/**
 * A Avaliadora confere a temperatura do Funil (Imova, 09/12/2026, passo 7 das funções dos
 * agentes). Decisão 6 da entrevista de 04/12: "a temperatura acertou? quente pediu visita,
 * frio sumiu". A temperatura é regra de pontos, então o retorno vira uma sugestão de ajuste
 * da régua que o dono aprova aqui (`public.avaliadora_regua_decidir`, admin e gestor).
 */
export function TelaTemperatura() {
  const consulta = useQuery({
    queryKey: CHAVE_DA_TEMPERATURA,
    queryFn: carregarConferencia,
    staleTime: 30_000,
  });
  const d = consulta.data;

  return (
    <div className="flex w-full max-w-4xl flex-col gap-5">
      <header className="flex flex-col gap-3">
        <Link
          href="/agentes"
          className="toque inline-flex h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground md:h-8"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Agentes
        </Link>
        <div className="min-w-0">
          <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
            A temperatura do Funil acertou?
          </h1>
          <TextoQueRecolhe>
            Todo dia de manhã, a Avaliadora olha quem o Funil marcou como quente ou frio há 7 dias e
            confere o que aconteceu: o quente pediu visita ou proposta? O frio sumiu mesmo? Quando o
            Funil erra muito, ela sugere um ajuste, e só vale se você aprovar.
          </TextoQueRecolhe>
        </div>
      </header>

      {consulta.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : consulta.isError ? (
        <p className="rounded-xl border border-border p-4 text-sm">
          Não deu para carregar a conferência: {consulta.error.message}
        </p>
      ) : !d ? (
        <p className="rounded-xl border border-border p-4 text-sm">
          Só admin e gestor veem a conferência da temperatura.
        </p>
      ) : (
        <>
          {d.sugestao ? <CartaoDaSugestao s={d.sugestao} /> : null}

          <section aria-labelledby="resumo" className="grid gap-3 sm:grid-cols-3">
            <h2 id="resumo" className="sr-only">
              Os últimos 30 dias
            </h2>
            <Numero
              rotulo="Régua de agora"
              valor={`${numero(d.regua_quente)} pontos`}
              detalhe="para um cliente ser quente (ou já ter pedido visita)"
            />
            <Numero
              rotulo="Quentes nos últimos 30 dias"
              valor={fraseDoResumo(d.resumo.quente) ?? 'Nenhum ainda'}
              detalhe="acertou = pediu visita ou proposta em 7 dias"
            />
            <Numero
              rotulo="Frios nos últimos 30 dias"
              valor={fraseDoResumo(d.resumo.frio) ?? 'Nenhum ainda'}
              detalhe="acertou = sumiu ou escreveu sem pedir visita"
            />
          </section>

          {d.ultima_decisao ? (
            <p className="text-sm text-muted-foreground">
              Último ajuste:{' '}
              {d.ultima_decisao.situacao === 'aprovada'
                ? `de ${numero(d.ultima_decisao.de)} para ${numero(d.ultima_decisao.para)} pontos, aprovado`
                : `de ${numero(d.ultima_decisao.de)} para ${numero(d.ultima_decisao.para)} pontos, recusado`}
              {d.ultima_decisao.por ? ` por ${d.ultima_decisao.por}` : ''}
              {d.ultima_decisao.decidida_em ? ` em ${dia(d.ultima_decisao.decidida_em)}` : ''}.
            </p>
          ) : null}

          <section aria-labelledby="casos" className="flex flex-col gap-3">
            <h2 id="casos" className="text-sm font-semibold">
              Cada cliente conferido{' '}
              <span className="numerico font-normal text-muted-foreground">
                · {numero(d.casos.length)}
              </span>
            </h2>
            {d.casos.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card px-6 py-10 text-center text-sm">
                <b>Ainda nada para conferir.</b>
                <p className="text-muted-foreground">
                  A Avaliadora confere todo dia às 7h15 quem virou quente ou frio há 7 dias.
                </p>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {d.casos.map((c) => (
                  <LinhaDoCaso key={c.id} c={c} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-card p-4">
      <span className="text-xs text-muted-foreground">{rotulo}</span>
      <span className="numerico font-heading text-xl leading-tight">{valor}</span>
      <span className="text-xs text-muted-foreground">{detalhe}</span>
    </div>
  );
}

function LinhaDoCaso({ c }: { c: CasoConferido }) {
  const errou = c.resultado === 'errou';
  // No celular: as duas marcas numa linha, o texto embaixo na largura toda, o botão por último.
  // A partir de sm: uma linha só, com as marcas numa coluna fixa para os nomes alinharem.
  return (
    <li className="grid grid-cols-[minmax(0,1fr)] gap-2 rounded-xl border border-border bg-card p-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center sm:gap-3">
      <span className="flex items-center gap-1.5">
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
            errou ? 'bg-destructive/10 text-destructive-texto' : 'bg-muted text-foreground',
          )}
        >
          {errou ? (
            <X className="size-3" aria-hidden="true" />
          ) : (
            <Check className="size-3" aria-hidden="true" />
          )}
          {errou ? 'Errou' : 'Acertou'}
        </span>
        <ChipTemperatura temperatura={c.temperatura} comDescricao={false} />
      </span>
      {/* Nome sem espaço (um e-mail no lugar do nome, um apelido grudado) quebra a linha
          em vez de alargar a tela no celular. */}
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-medium">{c.nome}</span>
        <span className="block text-muted-foreground">{fraseDoCaso(c)}</span>
      </span>
      <Button asChild size="sm" variant="ghost" className="toque h-11 justify-self-start md:h-8">
        <Link href={`/conversas?cliente=${c.conversation_id}`}>
          <MessageCircle aria-hidden="true" />
          Abrir a conversa
        </Link>
      </Button>
    </li>
  );
}

function CartaoDaSugestao({ s }: { s: Sugestao }) {
  const qc = useQueryClient();
  // Aprovar e recusar pedem confirmação: as duas decisões valem na hora.
  const [confirmando, setConfirmando] = useState<'aprovar' | 'recusar' | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function decidir(aprovar: boolean) {
    setEnviando(true);
    const r = await decidirSugestao(s.id, aprovar);
    setEnviando(false);
    setConfirmando(null);
    if (!r.ok) {
      toast.error(r.frase);
    } else if (aprovar) {
      toast.success(`Ajuste aprovado: quente a partir de ${numero(r.regua)} pontos.`);
    } else {
      toast.success('Sugestão recusada. A régua continua como está.');
    }
    void qc.invalidateQueries({ queryKey: CHAVE_DA_TEMPERATURA });
    void qc.invalidateQueries({ queryKey: CHAVE_DO_PAINEL });
  }

  return (
    <section
      aria-labelledby="sugestao"
      className="flex flex-col gap-3 rounded-2xl border-2 border-menta bg-card p-4"
    >
      <h2 id="sugestao" className="flex items-center gap-2 font-semibold">
        <Thermometer className="size-4" aria-hidden="true" />A Avaliadora sugere um ajuste
      </h2>
      <p className="text-sm">{fraseDaSugestao(s)}</p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        {consequenciasDaSugestao(s).map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      {confirmando === 'recusar' ? (
        <p className="text-sm text-muted-foreground">
          Recusando, a régua continua em {numero(s.de)} pontos e a Avaliadora não sugere de novo
          pelos próximos 14 dias.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {confirmando ? (
          <>
            <Button
              size="lg"
              variant={confirmando === 'recusar' ? 'outline' : 'default'}
              className="toque h-11 md:h-9"
              disabled={enviando}
              onClick={() => void decidir(confirmando === 'aprovar')}
            >
              {confirmando === 'aprovar' ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
              {confirmando === 'aprovar'
                ? enviando
                  ? 'Aprovando...'
                  : `Aprovar: quente a partir de ${numero(s.para)} pontos`
                : enviando
                  ? 'Recusando...'
                  : 'Recusar mesmo'}
            </Button>
            <Button
              variant="ghost"
              size="lg"
              className="toque h-11 md:h-9"
              disabled={enviando}
              onClick={() => setConfirmando(null)}
            >
              Voltar
            </Button>
          </>
        ) : (
          <>
            <Button
              size="lg"
              className="toque h-11 md:h-9"
              onClick={() => setConfirmando('aprovar')}
            >
              <Check aria-hidden="true" />
              Aprovar o ajuste
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="toque h-11 md:h-9"
              onClick={() => setConfirmando('recusar')}
            >
              <X aria-hidden="true" />
              Recusar
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
