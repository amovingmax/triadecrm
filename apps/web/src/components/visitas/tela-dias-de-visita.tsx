'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { useAnuncios } from '@/components/agenda/foco/dados';
import { Esqueleto, Moldura, type ComumDoFoco } from '@/components/agenda/foco/moldura';
import { useAgora, usePendencias } from '@/components/agenda/foco/pendencias';
import { dataDoDia, nomeDoDia } from '@/components/agenda/foco/regra';
import { numeroDoDia, rotuloSemanaCurto, somarDias, type Dia } from '@/components/agenda/tipos';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { diaUtilSeguinte } from './pedidos-de-visita';
import { QuemChamar } from './quem-chamar';
import { useTextoNaConversa } from './texto-na-conversa';

/**
 * A aba "Dias de visita" da Agenda (22/12/2026, só na Imova): abrir um dia, ver quem
 * chamar e encher os horários. O dia aberto mora na URL (`?dia_de_visita=`), para o
 * "Para decidir" do Meu dia e o botão Voltar trazerem o mesmo.
 *
 * Desde 29/12/2026 na moldura do "Dia em foco": os horários no petróleo e, à direita, as
 * fotos dos imóveis do dia e quem chamar. No celular, um embaixo do outro.
 */

const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** O dia novo começa daqui a uns dias: o convite precisa de tempo para ser respondido. */
export function sugestaoDeDia(hoje: Dia, feriados: readonly string[]): Dia {
  let dia = diaUtilSeguinte(somarDias(hoje, 2));
  for (let i = 0; i < 30 && feriados.includes(dia); i += 1) dia = diaUtilSeguinte(dia);
  return dia;
}

const SUAVE = 'text-muted-foreground lg:text-[#a5c3be]';
/** Ação em texto: no papel do celular e no petróleo do computador. */
const ACAO =
  'toque min-h-11 rounded-sm text-left text-[15px] text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 lg:min-h-9 lg:text-[#d6e7e4] lg:focus-visible:ring-white/50';

export function TelaDiasDeVisita({
  comum,
  diaInicialId,
  aoTrocar,
}: {
  comum: ComumDoFoco;
  /** `?dia_de_visita=`: o dia com que a tela abre. */
  diaInicialId: string | null;
  aoTrocar: (id: string | null) => void;
}) {
  const { usuarioId, hoje } = comum;
  const { feriados } = comum.contexto;
  const consultas = useQueryClient();
  const agora = useAgora(comum.agoraIso);
  const { frase } = usePendencias(comum, agora);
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
  const fotos = useAnuncios(dia?.imoveis.map((i) => i.id) ?? []);

  useEffect(() => {
    if (!consulta.isPending) aoTrocar(diaId);
  }, [aoTrocar, consulta.isPending, diaId]);

  const abrirNovo = useCallback(() => setFolha({ dia: null }), []);
  const reler = () => {
    void consultas.invalidateQueries({ queryKey: CHAVE_DOS_DIAS });
    void consultas.invalidateQueries({ queryKey: ['meu-dia'] });
  };

  return (
    <>
      <Moldura
        comum={comum}
        titulo={dia ? nomeDoDia(dia.dia) : 'Dias de visita'}
        subtitulo={
          dia
            ? `${dataDoDia(dia.dia)}${dia.dia === hoje ? ', hoje' : ''}`
            : consulta.isPending
              ? 'Procurando os dias abertos'
              : consulta.isError
                ? 'Não deu para ler agora'
                : 'Nenhum dia aberto'
        }
        marcar={{ rotulo: 'Abrir um dia de visita', aoClicar: abrirNovo }}
        comPessoa={false}
        faixa={
          dia && abertos.length > 1 ? (
            <DiasAbertos dias={abertos} ativo={dia.id} aoEscolher={setEscolhido} />
          ) : null
        }
        frase={frase}
        aoAbrirFila={() => comum.aoAbrirNoDia(hoje, { fila: true })}
        embaixo
        painel={
          dia ? (
            <>
              <FotosDoDia
                fotos={dia.imoveis.flatMap((i) => {
                  const foto = fotos.get(i.id)?.foto;
                  return foto ? [{ ...i, foto }] : [];
                })}
              />
              <QuemChamar
                key={dia.id}
                dia={dia}
                usuarioId={usuarioId}
                aoResponderPedido={
                  comum.ehAdmin ? () => comum.aoAbrirNoDia(hoje, { fila: true }) : null
                }
              />
              <DiasQuePassaram dias={passados} className="px-5 lg:hidden" />
            </>
          ) : consulta.isSuccess ? (
            <section className="flex max-w-[600px] flex-col items-start gap-4 px-5 pt-8 pb-10 lg:px-10 lg:pt-16">
              <h2 className="font-heading text-[30px] leading-[1.15] font-semibold tracking-[-0.015em] lg:text-[38px]">
                Abra um dia para mostrar os imóveis
              </h2>
              <p className="text-base leading-relaxed text-muted-foreground">
                Escolha o dia, os imóveis e os horários. O CRM mostra quem já se interessou por eles
                e escreve o convite de cada um, para você ler e enviar.
              </p>
              <Button className="toque h-[50px] px-5 text-[15px] lg:h-11" onClick={abrirNovo}>
                <CalendarPlus aria-hidden="true" />
                Abrir um dia de visita
              </Button>
              <DiasQuePassaram dias={passados} className="w-full pt-6 lg:hidden" />
            </section>
          ) : null
        }
      >
        <div className="flex flex-1 flex-col px-5 pt-4 empty:hidden lg:px-5 lg:pt-5">
          {consulta.isPending ? (
            <div className="lg:-mx-5">
              <Esqueleto />
            </div>
          ) : consulta.isError ? (
            <div role="alert" className="flex flex-col items-start text-[15px] lg:text-white">
              <span>{consulta.error.message}</span>
              <button type="button" className={ACAO} onClick={() => void consulta.refetch()}>
                Tentar de novo
              </button>
            </div>
          ) : (
            <>
              {dia ? (
                <OsHorarios
                  dia={dia}
                  usuarioId={usuarioId}
                  aoMudar={() => setFolha({ dia })}
                  aoFechar={() => setFechando(dia)}
                />
              ) : null}
              <DiasQuePassaram dias={passados} className="max-lg:hidden" />
            </>
          )}
        </div>
      </Moldura>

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
          reler();
        }}
      />
      {fechando === null ? null : (
        <JanelaDeFechar
          dia={fechando}
          aoVoltar={() => setFechando(null)}
          aoFechar={() => {
            setFechando(null);
            setEscolhido(null);
            reler();
          }}
        />
      )}
    </>
  );
}

function DiasQuePassaram({
  dias,
  className,
}: {
  dias: readonly DiaDeVisita[];
  className?: string;
}) {
  if (dias.length === 0) return null;
  return (
    <section aria-label="Dias que passaram" className={cn('pt-5 pb-4', className)}>
      <h3 className="pb-1.5 text-[15px] font-semibold lg:text-white">Dias que passaram</h3>
      <ul>
        {dias.map((d) => (
          <li
            key={d.id}
            className="border-t py-2.5 text-[15px] leading-normal lg:border-white/12 lg:text-[#d6e7e4]"
          >
            {maiuscula(d.data)}, {d.bairros}
            <span className={cn('block text-sm', SUAVE)}>{resumoDoQuePassou(d)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Os dias abertos, quando há mais de um: a mesma faixa dos dias da semana. */
function DiasAbertos({
  dias,
  ativo,
  aoEscolher,
}: {
  dias: readonly DiaDeVisita[];
  ativo: string;
  aoEscolher: (id: string) => void;
}) {
  return (
    <div role="group" aria-label="Dias de visita abertos" className="flex overflow-x-auto">
      {dias.map((d) => (
        <button
          key={d.id}
          type="button"
          aria-pressed={d.id === ativo}
          aria-label={`${maiuscula(d.data)}, ${d.bairros}`}
          onClick={() => aoEscolher(d.id)}
          className={cn(
            'toque flex min-h-[58px] min-w-[76px] shrink-0 flex-col items-center border-b-2 px-2 pt-1.5 outline-none focus-visible:ring-3 focus-visible:ring-white/50 focus-visible:ring-inset',
            d.id === ativo
              ? 'border-[#f38121] text-white'
              : 'border-white/20 text-[#a5c3be] hover:text-white',
          )}
        >
          <span className="inline-block text-[13px] leading-tight first-letter:uppercase">
            {rotuloSemanaCurto(d.dia)}
          </span>
          <span className="numerico font-heading text-[19px] leading-tight font-semibold">
            {numeroDoDia(d.dia)}/{d.dia.slice(5, 7)}
          </span>
        </button>
      ))}
      <span aria-hidden="true" className="flex-1 border-b-2 border-white/20" />
    </div>
  );
}

/** Até três fotos lado a lado: o que o cliente vai ver no dia. */
function FotosDoDia({ fotos }: { fotos: readonly { id: string; titulo: string; foto: string }[] }) {
  if (fotos.length === 0) return null;
  return (
    <div className="flex h-[180px] gap-px max-lg:hidden lg:h-[clamp(180px,26dvh,260px)]">
      {fotos.slice(0, 3).map((f) => (
        // eslint-disable-next-line @next/next/no-img-element -- foto do balde público
        <img
          key={f.id}
          src={f.foto}
          alt={f.titulo}
          className="h-full min-w-0 flex-1 bg-muted object-cover"
        />
      ))}
    </div>
  );
}

function OsHorarios({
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
  const visita = (v: VisitaDoDia, nota?: string) => (
    <div key={v.taskId} className="min-w-0">
      <Link
        href={v.caminho}
        className="block rounded-sm text-base leading-snug font-semibold break-words underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {v.cliente}
      </Link>
      {nota ? <span className={cn('block text-sm', SUAVE)}>{nota}</span> : null}
      {v.confirmar !== null && v.conversaId !== null ? (
        <button
          type="button"
          className={cn(ACAO, 'text-sm')}
          onClick={() =>
            levar(v.conversaId ?? '', v.cliente, {
              texto: v.confirmar ?? '',
              caminho: v.caminho,
              janelaAberta: v.janelaAberta,
            })
          }
        >
          Confirmar com o cliente
        </button>
      ) : null}
    </div>
  );
  const linha =
    'grid grid-cols-[62px_minmax(0,1fr)] border-t py-3 text-[15px] leading-normal first:border-t-0 lg:grid-cols-[72px_minmax(0,1fr)] lg:border-white/12';

  return (
    <section aria-label="Horários do dia" className="lg:text-white">
      <p className="pb-1 text-[15px] leading-normal">
        {maiuscula(dia.lugar)}
        <span className={cn('block', SUAVE)}>{resumoDoDia(dia)}</span>
      </p>
      <div className="flex flex-wrap gap-x-7 pb-2">
        <button type="button" className={cn(ACAO, 'font-semibold lg:text-white')} onClick={aoMudar}>
          Mudar o dia
        </button>
        <button type="button" className={ACAO} onClick={aoFechar}>
          Cancelar o dia
        </button>
      </div>
      {dia.responsavel === null ? (
        <p role="alert" className="pb-3 text-[15px] text-menta-texto lg:text-[#ffb27a]">
          {fraseDaRecusa('sem_responsavel')}
        </p>
      ) : null}

      <ul>
        {dia.horarios.map((h) => {
          const visitas = dia.visitas.filter((v) => v.noHorario === h.hora);
          return (
            <li key={h.hora} className={linha}>
              <span className="numerico">{h.hora}</span>
              <div className="flex min-w-0 flex-col gap-1.5">
                {visitas.map((v) => visita(v))}
                {h.livres > 0 ? (
                  <span className={SUAVE}>
                    {dia.porHorario === 1
                      ? 'Livre'
                      : h.livres === 1
                        ? '1 lugar livre'
                        : `${h.livres} lugares livres`}
                  </span>
                ) : h.ocupado !== null ? (
                  <span className={SUAVE}>Ocupado: {h.ocupado}</span>
                ) : visitas.length === 0 ? (
                  <span className={SUAVE}>Já passou</span>
                ) : null}
              </div>
            </li>
          );
        })}
        {foraDaGrade.map((v) => (
          <li key={v.taskId} className={linha}>
            <span className="numerico">{v.hora}</span>
            {visita(v, 'Marcada fora dos horários do dia')}
          </li>
        ))}
      </ul>

      <dl className="border-t pt-3 pb-3 text-sm leading-relaxed lg:border-white/12">
        <Dado rotulo="Atende">{dia.responsavel}</Dado>
        <Dado rotulo="Imóveis">
          {dia.imoveis.map((i) => `${i.titulo} (${i.codigo})`).join('; ')}
        </Dado>
        <Dado rotulo="Convite">{dia.recado ? `“${dia.recado}”` : null}</Dado>
      </dl>
      {janela}
    </section>
  );
}

function Dado({ rotulo, children }: { rotulo: string; children: string | null }) {
  if (!children) return null;
  return (
    <div className="grid grid-cols-[62px_minmax(0,1fr)] py-0.5 lg:grid-cols-[72px_minmax(0,1fr)]">
      <dt className={SUAVE}>{rotulo}</dt>
      <dd className="min-w-0 break-words lg:text-[#d6e7e4]">{children}</dd>
    </div>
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
