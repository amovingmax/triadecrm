'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarCheck,
  Gem,
  HardHat,
  MessageCircleQuestion,
  NotebookPen,
  Ruler,
  Send,
  Target,
  Workflow,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { codigoCurto } from './formatos';
import { Bloco } from './pecas';

/**
 * PARA DECIDIR, NUM LUGAR SÓ (09/12/2026, só na Imova).
 *
 * Item 4 da varredura de 09/12: os agentes deixavam decisões prontas em cinco telas
 * (oportunidades, vantagens, etapa sugerida dentro de cada conversa, lotes prontos,
 * construtoras para ligar) e quase nada era decidido: 94 oportunidades, 16 vantagens,
 * 8 etapas e 5 lotes esperando. O resumo por agente existe na aba Agentes, mas a tela
 * que a equipe abre é o Meu dia. Este bloco fica logo abaixo do "Precisa de você": um
 * grupo por linha, com quantos, de quem (até 3 nomes) e o botão para onde se decide.
 *
 * O banco junta tudo (`public.para_decidir`, migração 20261209270000) e só responde a
 * quem decide (admin, gestor e SDR). Sem nada para decidir, o bloco não aparece.
 */

export type TipoDeDecisao =
  | 'pergunta_ia'
  | 'visita'
  | 'etapa'
  | 'vantagens'
  | 'oportunidades'
  | 'lotes'
  | 'construtoras'
  | 'regua'
  | 'notas';

export type GrupoParaDecidir = {
  tipo: TipoDeDecisao;
  n: number;
  desde: string | null;
  nomes: string[];
  link: string;
};

const TIPOS: readonly TipoDeDecisao[] = [
  'pergunta_ia',
  'visita',
  'etapa',
  'vantagens',
  'oportunidades',
  'lotes',
  'construtoras',
  'regua',
  'notas',
];

/** Leitura defensiva do que o banco devolve: o que não reconhece, deixa de fora. */
export function lerParaDecidir(cru: unknown): { total: number; grupos: GrupoParaDecidir[] } {
  const o = cru !== null && typeof cru === 'object' ? (cru as Record<string, unknown>) : {};
  const lista = Array.isArray(o.grupos) ? o.grupos : [];
  const grupos = lista.flatMap((g): GrupoParaDecidir[] => {
    if (g === null || typeof g !== 'object') return [];
    const x = g as Record<string, unknown>;
    const tipo = TIPOS.find((t) => t === x.tipo);
    const n = typeof x.n === 'number' ? x.n : Number(x.n);
    if (!tipo || !Number.isFinite(n) || n <= 0 || typeof x.link !== 'string') return [];
    return [
      {
        tipo,
        n,
        desde: typeof x.desde === 'string' ? x.desde : null,
        nomes: Array.isArray(x.nomes)
          ? x.nomes.filter((s): s is string => typeof s === 'string' && s.trim() !== '')
          : [],
        link: x.link,
      },
    ];
  });
  return { total: grupos.reduce((s, g) => s + g.n, 0), grupos };
}

const plural = (n: number, um: string, varios: string) => (n === 1 ? um : varios);

/** O título de cada linha, com a quantidade por extenso na frase. */
export function tituloDaDecisao(g: GrupoParaDecidir): string {
  const n = g.n;
  switch (g.tipo) {
    case 'pergunta_ia':
      return n === 1 ? 'A IA tem uma pergunta para vocês' : `A IA tem ${n} perguntas para vocês`;
    case 'visita':
      return `${n} ${plural(n, 'pedido de visita para aprovar', 'pedidos de visita para aprovar')}`;
    case 'etapa':
      return `${n} ${plural(n, 'etapa sugerida pelo Funil', 'etapas sugeridas pelo Funil')}`;
    case 'vantagens':
      return `${n} ${plural(n, 'vantagem de imóvel para aprovar', 'vantagens de imóveis para aprovar')}`;
    case 'oportunidades':
      return `${n} ${plural(n, 'oportunidade de captação entre as melhores', 'oportunidades de captação entre as melhores')}`;
    case 'lotes':
      return `${n} ${plural(n, 'lote pronto, sem mensagem enviada', 'lotes prontos, sem mensagem enviada')}`;
    case 'construtoras':
      return `${n} ${plural(n, 'terreno com construtoras para ligar', 'terrenos com construtoras para ligar')}`;
    case 'regua':
      return 'Ajuste da régua do Funil para aprovar';
    case 'notas':
      return `${n} ${plural(n, 'nota sugerida para o caderno da IA', 'notas sugeridas para o caderno da IA')}`;
  }
}

function dataCurta(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Fortaleza',
  });
}

/** A segunda linha: de quem (até 3 nomes e "mais N") e desde quando espera. */
export function detalheDaDecisao(g: GrupoParaDecidir): string {
  const nomes = g.nomes.map(codigoCurto);
  const partes: string[] = [];
  if (nomes.length > 0) {
    // Os grupos de imóvel contam vantagens ou lotes, não imóveis: "e mais" só nos de cliente.
    const deCliente = g.tipo === 'pergunta_ia' || g.tipo === 'visita' || g.tipo === 'etapa';
    const resto = deCliente ? g.n - nomes.length : 0;
    partes.push(resto > 0 ? `${nomes.join(', ')} e mais ${resto}` : nomes.join(', '));
  }
  if (g.desde) partes.push(`esperando desde ${dataCurta(g.desde)}`);
  return partes.join(' · ');
}

const MARCA: Record<TipoDeDecisao, { icone: typeof Gem; botao: string }> = {
  pergunta_ia: { icone: MessageCircleQuestion, botao: 'Responder' },
  visita: { icone: CalendarCheck, botao: 'Ver' },
  etapa: { icone: Workflow, botao: 'Decidir' },
  vantagens: { icone: Gem, botao: 'Aprovar' },
  oportunidades: { icone: Target, botao: 'Ver' },
  lotes: { icone: Send, botao: 'Ver' },
  construtoras: { icone: HardHat, botao: 'Ver' },
  regua: { icone: Ruler, botao: 'Ver' },
  notas: { icone: NotebookPen, botao: 'Ver' },
};

async function buscarParaDecidir() {
  const { data, error } = await createClient().rpc('para_decidir');
  if (error) throw new Error(error.message);
  return lerParaDecidir(data);
}

/**
 * O bloco do Meu dia. Consulta à parte: se falhar, o resto do painel continua. Só no
 * dia da própria pessoa (no dia de outra, quem decide é quem está olhando, e a lista
 * seria a mesma).
 */
export function ParaDecidir({ ligado }: { ligado: boolean }) {
  const consulta = useQuery({
    queryKey: ['meu-dia', 'para-decidir'],
    queryFn: buscarParaDecidir,
    enabled: ligado,
    refetchInterval: 120_000,
    staleTime: 60_000,
  });
  const dados = consulta.data;
  if (!ligado || !dados || dados.grupos.length === 0) return null;

  return (
    <Bloco rotulo="painel-decidir" titulo="Para decidir" contagem={dados.total}>
      <p className="-mt-1 px-4 pb-2 text-[13px] text-muted-foreground sm:px-5">
        O que os agentes deixaram pronto e espera alguém da equipe.
      </p>
      <ul className="px-2 pb-2 sm:px-3">
        {dados.grupos.map((g) => {
          const { icone: Icone, botao } = MARCA[g.tipo];
          return (
            <li
              key={g.tipo}
              className="flex items-center gap-3 border-t border-border/60 px-2 py-2.5 first:border-t-0"
            >
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-primary/12 text-primary"
              >
                <Icone className="size-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{tituloDaDecisao(g)}</p>
                <p className="line-clamp-2 text-[12.5px] text-muted-foreground">
                  {detalheDaDecisao(g)}
                </p>
              </div>
              <Link
                href={g.link}
                className={cn(
                  buttonVariants({ variant: g.tipo === 'pergunta_ia' ? 'default' : 'outline' }),
                  'shrink-0',
                )}
              >
                {botao}
              </Link>
            </li>
          );
        })}
      </ul>
    </Bloco>
  );
}
