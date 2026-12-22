'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { somarDias, type Dia } from '@/components/agenda/tipos';
import { Button } from '@/components/ui/button';
import { ChipsDeSecao } from '@/components/ui/abas';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import {
  CHAVE_DOS_DIAS,
  fecharDia,
  fraseDaRecusa,
  lerDias,
  livresDoDia,
  resumoDoDia,
  resumoDoQuePassou,
  separarDias,
  type DiaDeVisita,
  type VisitaDoDia,
} from './dias-de-visita';
import { FolhaDiaDeVisita } from './folha-dia-de-visita';
import { diaUtilSeguinte, horaTexto } from './pedidos-de-visita';
import { QuemChamar } from './quem-chamar';
import { useTextoNaConversa } from './texto-na-conversa';

/**
 * A aba "Dias de visita" da Agenda (22/12/2026, só na Imova): abrir um dia, ver quem
 * chamar e encher os horários. O dia aberto mora na URL (`?dia_de_visita=`), para o
 * "Para decidir" do Meu dia e o botão Voltar trazerem o mesmo.
 */

const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** O dia novo começa daqui a uns dias: o convite precisa de tempo para ser respondido. */
export function sugestaoDeDia(hoje: Dia, feriados: readonly string[]): Dia {
  let dia = diaUtilSeguinte(somarDias(hoje, 2));
  for (let i = 0; i < 30 && feriados.includes(dia); i += 1) dia = diaUtilSeguinte(dia);
  return dia;
}

export function TelaDiasDeVisita({
  usuarioId,
  hoje,
  feriados,
  diaInicialId,
  aoTrocar,
}: {
  usuarioId: string;
  hoje: Dia;
  feriados: readonly string[];
  /** `?dia_de_visita=`: o dia com que a tela abre. */
  diaInicialId: string | null;
  aoTrocar: (id: string | null) => void;
}) {
  const consultas = useQueryClient();
  const [escolhido, setEscolhido] = useState<string | null>(diaInicialId);
  const [folha, setFolha] = useState<{ dia: DiaDeVisita | null } | null>(null);
  const [fechando, setFechando] = useState<DiaDeVisita | null>(null);

  const consulta = useQuery({
    queryKey: CHAVE_DOS_DIAS,
    queryFn: lerDias,
    refetchOnWindowFocus: true,
  });
  const { abertos, passados } = separarDias(consulta.data ?? [], hoje);
  const dia = abertos.find((d) => d.id === escolhido) ?? abertos[0] ?? null;
  const diaId = dia?.id ?? null;

  useEffect(() => {
    if (!consulta.isPending) aoTrocar(diaId);
  }, [aoTrocar, consulta.isPending, diaId]);

  const abrirNovo = () => setFolha({ dia: null });

  return (
    <div className="flex flex-col gap-5">
      {consulta.isPending ? (
        <div aria-busy="true" className="grid gap-5 lg:grid-cols-2">
          <span className="sr-only">Carregando os dias de visita.</span>
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : consulta.isError ? (
        <div
          role="alert"
          className="sombra-base flex flex-wrap items-center gap-3 rounded-xl bg-card p-5 text-sm"
        >
          <span>{consulta.error.message}</span>
          <Button size="sm" variant="outline" onClick={() => void consulta.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : dia === null ? (
        <section className="sombra-base flex flex-col items-start gap-3 rounded-xl bg-card p-5 md:p-8">
          <h2 className="font-heading text-xl font-semibold">Nenhum dia de visita aberto</h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            Escolha um dia, os imóveis e os horários. O CRM mostra quem já se interessou por eles e
            escreve o convite de cada um, para você ler e enviar.
          </p>
          <Button size="lg" className="toque h-11 px-4 md:h-10" onClick={abrirNovo}>
            <CalendarPlus aria-hidden="true" />
            Abrir um dia de visita
          </Button>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              {abertos.length > 1 ? (
                <ChipsDeSecao
                  rotulo="Dias de visita abertos"
                  ativo={dia.id}
                  aoTrocar={setEscolhido}
                  itens={abertos.map((d) => ({
                    id: d.id,
                    rotulo: `${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)} · ${d.bairros}`,
                    contagem: d.visitas.length,
                  }))}
                />
              ) : null}
            </div>
            <Button variant="outline" size="lg" className="toque h-11 md:h-9" onClick={abrirNovo}>
              <CalendarPlus aria-hidden="true" />
              Abrir outro dia
            </Button>
          </div>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <CartaoDoDia
              dia={dia}
              usuarioId={usuarioId}
              aoMudar={() => setFolha({ dia })}
              aoFechar={() => setFechando(dia)}
            />
            <QuemChamar key={dia.id} dia={dia} usuarioId={usuarioId} />
          </div>
        </>
      )}

      {passados.length > 0 ? (
        <section aria-labelledby="titulo-dias-passados">
          <h2 id="titulo-dias-passados" className="pb-1 text-sm font-semibold">
            Dias que passaram
          </h2>
          <ul className="divide-y divide-hairline text-sm">
            {passados.map((d) => (
              <li key={d.id} className="flex flex-wrap gap-x-3 py-2">
                <span className="font-medium">
                  {maiuscula(d.data)} · {d.bairros}
                </span>
                <span className="text-muted-foreground">{resumoDoQuePassou(d)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <FolhaDiaDeVisita
        aberta={folha !== null}
        dia={folha?.dia ?? null}
        usuarioId={usuarioId}
        hoje={hoje}
        sugestao={sugestaoDeDia(hoje, feriados)}
        feriados={feriados}
        aoFechar={() => setFolha(null)}
        aoSalvar={(id) => {
          setFolha(null);
          setEscolhido(id);
          void consultas.invalidateQueries({ queryKey: CHAVE_DOS_DIAS });
          void consultas.invalidateQueries({ queryKey: ['meu-dia'] });
        }}
      />
      {fechando === null ? null : (
        <JanelaDeFechar
          dia={fechando}
          aoVoltar={() => setFechando(null)}
          aoFechar={() => {
            setFechando(null);
            setEscolhido(null);
            void consultas.invalidateQueries({ queryKey: CHAVE_DOS_DIAS });
            void consultas.invalidateQueries({ queryKey: ['meu-dia'] });
          }}
        />
      )}
    </div>
  );
}

function CartaoDoDia({
  dia,
  usuarioId,
  aoMudar,
  aoFechar,
}: {
  dia: DiaDeVisita;
  usuarioId: string;
  aoMudar: () => void;
  aoFechar: () => void;
}) {
  const { levar, janela } = useTextoNaConversa(usuarioId);
  const foraDaGrade = dia.visitas.filter(
    (v) => v.noHorario === null || !dia.horarios.some((h) => h.hora === v.noHorario),
  );
  const visita = (v: VisitaDoDia) => (
    <div key={v.taskId} className="flex flex-wrap items-center justify-between gap-2">
      <Link
        href={v.caminho}
        className="min-w-0 truncate text-sm font-medium underline-offset-4 hover:underline"
      >
        {v.cliente}
      </Link>
      {v.confirmar !== null && v.conversaId !== null ? (
        <Button
          size="sm"
          variant="outline"
          className="toque max-md:h-11 max-md:px-4"
          onClick={() =>
            levar(v.conversaId ?? '', v.cliente, {
              texto: v.confirmar ?? '',
              caminho: v.caminho,
              janelaAberta: v.janelaAberta,
            })
          }
        >
          Confirmar com o cliente
        </Button>
      ) : null}
    </div>
  );

  return (
    <section
      aria-labelledby="titulo-dia-de-visita"
      className="sombra-base min-w-0 rounded-xl bg-card p-4 md:p-5"
    >
      <h2 id="titulo-dia-de-visita" className="font-heading text-xl leading-tight font-semibold">
        {maiuscula(dia.data)}
      </h2>
      <p className="pt-1 text-sm">{maiuscula(dia.lugar)}</p>
      <p className="text-sm text-muted-foreground">
        {dia.responsavel === null ? 'Sem quem atenda' : `${dia.responsavel} atende`} ·{' '}
        {resumoDoDia(dia)}
      </p>
      {dia.responsavel === null ? (
        <p role="alert" className="pt-1 text-xs text-destructive-texto">
          {fraseDaRecusa('sem_responsavel')}
        </p>
      ) : null}

      <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
        {dia.horarios.map((h) => {
          const visitas = dia.visitas.filter((v) => v.noHorario === h.hora);
          return (
            <li key={h.hora} className="flex min-h-12 items-start gap-4 py-2.5">
              <span className="numerico w-12 shrink-0 pt-0.5 text-sm font-semibold">
                {horaTexto(h.hora)}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                {visitas.map(visita)}
                {h.livres > 0 ? (
                  <span className="pt-0.5 text-sm text-muted-foreground">
                    {dia.porHorario === 1
                      ? 'Livre'
                      : h.livres === 1
                        ? '1 lugar livre'
                        : `${h.livres} lugares livres`}
                  </span>
                ) : h.ocupado !== null ? (
                  <span className="pt-0.5 text-sm text-morno-texto">Ocupado: {h.ocupado}</span>
                ) : visitas.length === 0 ? (
                  <span className="pt-0.5 text-sm text-muted-foreground">Já passou</span>
                ) : null}
              </div>
            </li>
          );
        })}
        {foraDaGrade.map((v) => (
          <li key={v.taskId} className="flex min-h-12 items-start gap-4 py-2.5">
            <span className="numerico w-12 shrink-0 pt-0.5 text-sm font-semibold">
              {horaTexto(v.hora)}
            </span>
            <div className="min-w-0 flex-1">
              {visita(v)}
              <span className="text-xs text-muted-foreground">
                Marcada fora dos horários do dia
              </span>
            </div>
          </li>
        ))}
      </ul>

      <p className="pt-3 text-xs text-muted-foreground">
        {dia.imoveis.map((i) => i.codigo).join(', ')}
        {dia.recado !== null ? ` · No convite: “${dia.recado}”` : ''}
      </p>
      <div className={cn('flex flex-wrap gap-2 pt-3')}>
        <Button variant="outline" className="toque h-11 px-4 md:h-9" onClick={aoMudar}>
          Mudar o dia
        </Button>
        <Button variant="ghost" className="toque h-11 px-4 md:h-9" onClick={aoFechar}>
          Cancelar o dia
        </Button>
      </div>
      {janela}
    </section>
  );
}

function JanelaDeFechar({
  dia,
  aoVoltar,
  aoFechar,
}: {
  dia: DiaDeVisita;
  aoVoltar: () => void;
  aoFechar: () => void;
}) {
  const [gravando, setGravando] = useState(false);
  const n = dia.visitas.filter((v) => v.confirmar !== null).length;
  const fechar = async () => {
    setGravando(true);
    try {
      const r = await fecharDia(dia.id);
      if (!r.ok) {
        toast.error('Não deu para cancelar o dia', { description: fraseDaRecusa(r.motivo) });
        return;
      }
      toast.success('Dia de visita cancelado');
      aoFechar();
    } catch (e) {
      toast.error('Não deu para cancelar o dia', {
        description: e instanceof Error ? e.message : 'Tente de novo.',
      });
    } finally {
      setGravando(false);
    }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && !gravando && aoVoltar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancelar {dia.data}</DialogTitle>
          <DialogDescription>
            {livresDoDia(dia) > 0 ? 'Os horários livres deixam de ser oferecidos. ' : ''}
            {n === 0
              ? 'Nenhuma visita está marcada, e nada é enviado aos clientes.'
              : n === 1
                ? 'A visita marcada continua na Agenda: se não for acontecer, cancele lá e avise o cliente.'
                : `As ${n} visitas marcadas continuam na Agenda: se não forem acontecer, cancele lá e avise os clientes.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" className="h-11 md:h-9" disabled={gravando} onClick={aoVoltar}>
            Voltar
          </Button>
          <Button
            variant="destructive"
            className="h-11 md:h-9"
            disabled={gravando}
            onClick={() => void fechar()}
          >
            {gravando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            Cancelar o dia
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
