'use client';

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { ehFimDeSemana, rotuloDiaPorExtenso, type Dia } from '@/components/agenda/tipos';
import { useEhCelular } from '@/components/parceiros/usar-eh-celular';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

import {
  arrumarHorarios,
  fraseDaRecusa,
  HORARIOS_COMUNS,
  HORARIOS_DE_PARTIDA,
  horariosColados,
  salvarDia,
  type DiaDeVisita,
} from './dias-de-visita';
import { horaTexto } from './pedidos-de-visita';

/**
 * Abrir (ou mudar) um dia de visita: a data, os imóveis, os horários e quem atende.
 * O banco confere tudo de novo (`public.visita_dia_salvar`).
 */

const POR_HORARIO = [1, 2, 3, 4, 5, 6] as const;
const RECADO_MAXIMO = 300;

interface AnuncioParaVisita {
  id: string;
  codigo: string;
  titulo: string;
  lugar: string;
  noAr: boolean;
}

/** Os imóveis que dá para mostrar: sem os excluídos e os vendidos. */
async function lerAnuncios(): Promise<AnuncioParaVisita[]> {
  const { data, error } = await createClient()
    .from('anuncios')
    .select('id, codigo, titulo, bairro, cidade, situacao')
    .is('excluido_em', null)
    .is('vendido_em', null)
    .order('codigo')
    .limit(200);
  if (error) throw new Error('Não consegui ler os anúncios.');
  return (data ?? []).map((a) => ({
    id: a.id,
    codigo: a.codigo,
    titulo: a.titulo?.trim() || 'Anúncio sem título',
    lugar: [a.bairro, a.cidade].filter(Boolean).join(', '),
    noAr: a.situacao === 'no_ar',
  }));
}

/** Quem pode atender: a equipe ativa que marca visita. */
async function lerEquipe(): Promise<{ id: string; nome: string }[]> {
  const { data, error } = await createClient()
    .from('team_directory')
    .select('id, full_name, role')
    .eq('is_active', true)
    .in('role', ['admin', 'gestor', 'sdr'])
    .order('full_name');
  if (error) throw new Error('Não consegui ler a equipe.');
  return (data ?? []).flatMap((p) => (p.id ? [{ id: p.id, nome: p.full_name ?? 'Sem nome' }] : []));
}

export function FolhaDiaDeVisita({
  aberta,
  dia,
  usuarioId,
  hoje,
  sugestao,
  feriados,
  aoFechar,
  aoSalvar,
}: {
  aberta: boolean;
  /** O dia a mudar; null abre um novo. */
  dia: DiaDeVisita | null;
  usuarioId: string;
  hoje: Dia;
  /** A data com que o dia novo começa. */
  sugestao: Dia;
  feriados: readonly string[];
  aoFechar: () => void;
  aoSalvar: (id: string) => void;
}) {
  const ehCelular = useEhCelular();
  return (
    <Sheet open={aberta} onOpenChange={(a) => !a && aoFechar()}>
      <SheetContent
        side={ehCelular ? 'bottom' : 'right'}
        className="sombra-base-forte max-h-[92dvh] overflow-y-auto pb-[calc(1rem+var(--area-segura-inferior))] max-md:rounded-t-xl sm:max-w-md md:max-h-none"
      >
        <SheetHeader>
          <SheetTitle>{dia ? 'Mudar o dia de visita' : 'Abrir um dia de visita'}</SheetTitle>
          <SheetDescription>
            {dia
              ? 'As visitas já marcadas continuam como estão.'
              : 'Depois de abrir, o CRM mostra quem chamar. Nada é enviado aos clientes.'}
          </SheetDescription>
        </SheetHeader>
        {aberta ? (
          <Formulario
            key={dia?.id ?? 'novo'}
            dia={dia}
            usuarioId={usuarioId}
            hoje={hoje}
            sugestao={sugestao}
            feriados={feriados}
            aoSalvar={aoSalvar}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Formulario({
  dia,
  usuarioId,
  hoje,
  sugestao,
  feriados,
  aoSalvar,
}: {
  dia: DiaDeVisita | null;
  usuarioId: string;
  hoje: Dia;
  sugestao: Dia;
  feriados: readonly string[];
  aoSalvar: (id: string) => void;
}) {
  const id = useId();
  const [data, setData] = useState<Dia>(dia?.dia ?? sugestao);
  const [anuncios, setAnuncios] = useState<string[]>(dia?.imoveis.map((i) => i.id) ?? []);
  const [horarios, setHorarios] = useState<string[]>(
    dia?.horarios.map((h) => h.hora) ?? [...HORARIOS_DE_PARTIDA],
  );
  const [outro, setOutro] = useState('');
  const [porHorario, setPorHorario] = useState(dia?.porHorario ?? 1);
  const [responsavelId, setResponsavelId] = useState(dia?.responsavelId ?? usuarioId);
  const [recado, setRecado] = useState(dia?.recado ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const listaDeAnuncios = useQuery({
    queryKey: ['dias-de-visita', 'anuncios'],
    queryFn: lerAnuncios,
    staleTime: 60_000,
  });
  const equipe = useQuery({
    queryKey: ['dias-de-visita', 'equipe'],
    queryFn: lerEquipe,
    staleTime: 5 * 60_000,
  });

  const diaBloqueado = ehFimDeSemana(data) || feriados.includes(data);
  const opcoes = arrumarHorarios([...HORARIOS_COMUNS, ...horarios]);
  const alternar = (atual: readonly string[], item: string) =>
    atual.includes(item) ? atual.filter((x) => x !== item) : [...atual, item];
  const falta = diaBloqueado
    ? fraseDaRecusa('dia_nao_util')
    : anuncios.length === 0
      ? fraseDaRecusa('sem_imovel')
      : horarios.length === 0
        ? fraseDaRecusa('sem_horario')
        : null;

  const incluirOutro = () => {
    const novo = arrumarHorarios([outro])[0];
    if (!novo) return;
    setHorarios((h) => arrumarHorarios([...h, novo]));
    setOutro('');
  };

  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      const r = await salvarDia({
        id: dia?.id ?? null,
        dia: data,
        horarios: arrumarHorarios(horarios),
        porHorario,
        responsavelId,
        anuncios,
        recado,
      });
      if (!r.ok) {
        setErro(fraseDaRecusa(r.motivo));
        return;
      }
      toast.success(dia ? 'Dia de visita mudado' : 'Dia de visita aberto');
      aoSalvar(r.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Tente de novo.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-5 px-4 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (falta === null && !salvando) void salvar();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-dia`} className="text-sm font-medium">
          Dia
        </label>
        <Input
          id={`${id}-dia`}
          type="date"
          min={hoje}
          value={data}
          onChange={(e) => {
            if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setData(e.target.value);
          }}
          className="h-11 md:h-9"
        />
        {diaBloqueado ? (
          <p role="alert" className="text-xs text-destructive-texto">
            {fraseDaRecusa('dia_nao_util')}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground first-letter:uppercase">
            {rotuloDiaPorExtenso(data)}
          </p>
        )}
      </div>

      {/* `min-w-0`: o fieldset nasce do tamanho do conteúdo, e um título comprido empurrava a
          lista para fora da folha no celular, com o código do imóvel cortado (30/12/2026). */}
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="pb-1.5 text-sm font-medium">O que mostrar</legend>
        {listaDeAnuncios.isPending ? (
          <p className="text-sm text-muted-foreground">Lendo os anúncios…</p>
        ) : listaDeAnuncios.isError ? (
          <p role="alert" className="text-sm text-destructive-texto">
            {listaDeAnuncios.error.message}
          </p>
        ) : listaDeAnuncios.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum imóvel à venda em Anúncios.</p>
        ) : (
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {listaDeAnuncios.data.map((a) => {
              const marcado = anuncios.includes(a.id);
              return (
                <li key={a.id}>
                  <label
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors',
                      'has-focus-visible:ring-3 has-focus-visible:ring-ring/50',
                      marcado
                        ? 'border-foreground bg-muted/60'
                        : 'border-border hover:border-input',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={() => setAnuncios((x) => alternar(x, a.id))}
                      className="size-4 shrink-0 accent-foreground outline-none"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.titulo}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[a.codigo, a.lugar, a.noAr ? null : 'fora do ar']
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="pb-1.5 text-sm font-medium">Horários</legend>
        <div className="flex flex-wrap gap-2">
          {opcoes.map((h) => (
            <Chip
              key={h}
              ativo={horarios.includes(h)}
              onClick={() => setHorarios((x) => alternar(x, h))}
            >
              <span className="numerico">{horaTexto(h)}</span>
            </Chip>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="time"
            step={900}
            value={outro}
            aria-label="Outro horário"
            onChange={(e) => setOutro(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              incluirOutro();
            }}
            className="h-11 w-32 md:h-9"
          />
          <Button
            type="button"
            variant="outline"
            className="h-11 md:h-9"
            disabled={arrumarHorarios([outro]).length === 0}
            onClick={incluirOutro}
          >
            <Plus aria-hidden="true" />
            Outro horário
          </Button>
        </div>
        {horariosColados(horarios) ? (
          <p className="text-xs text-morno-texto">
            Há horários com menos de 45 minutos entre eles, o tempo de uma visita na Agenda.
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-quem`} className="text-sm font-medium">
            Quem atende
          </label>
          <Select value={responsavelId} onValueChange={setResponsavelId}>
            <SelectTrigger id={`${id}-quem`} className="h-11 w-full md:h-9">
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              {(equipe.data ?? []).map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.id === usuarioId ? `${p.nome} (você)` : p.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-por`} className="text-sm font-medium">
            Clientes por horário
          </label>
          <Select value={String(porHorario)} onValueChange={(v) => setPorHorario(Number(v))}>
            <SelectTrigger id={`${id}-por`} className="h-11 w-full md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {POR_HORARIO.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n === 1 ? 'Um por vez' : `Até ${n}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-recado`} className="text-sm font-medium">
          Frase do convite <span className="font-normal text-muted-foreground">(opcional)</span>
        </label>
        <textarea
          id={`${id}-recado`}
          rows={2}
          maxLength={RECADO_MAXIMO}
          value={recado}
          onChange={(e) => setRecado(e.target.value)}
          placeholder="Ex.: Agora são 6 lotes, a partir de 1.072 m²."
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:text-sm"
        />
        <p className="text-xs text-muted-foreground">
          Entra no convite, entre o dia e os horários. O cliente vai ler.
        </p>
      </div>

      {erro !== null ? (
        <p role="alert" className="text-sm text-destructive-texto">
          {erro}
        </p>
      ) : falta !== null ? (
        <p className="text-xs text-muted-foreground">{falta}</p>
      ) : null}

      <Button
        type="submit"
        size="lg"
        className="toque h-11 md:h-10"
        disabled={falta !== null || salvando}
      >
        {salvando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {dia ? 'Guardar' : 'Abrir o dia'}
      </Button>
    </form>
  );
}
