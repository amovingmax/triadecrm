'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarCheck,
  CalendarPlus,
  CalendarSearch,
  ChevronDown,
  Gem,
  HardHat,
  MapPinned,
  MessageCircleQuestion,
  MessageCircleWarning,
  NotebookPen,
  Ruler,
  Send,
  ShieldCheck,
  Target,
  Workflow,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { linkSeguro } from '@/components/agentes/agentes-dados';
import { JanelaComoFoi } from '@/components/visitas/janela-como-foi';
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
 *
 * Conserto da revisão (09/12/2026, migração 20261209280000): cada conversa, lote ou
 * terreno vem com o seu endereço (`itens`); com mais de um, a linha abre a lista em vez
 * de levar só ao mais antigo. Cada pessoa vê só o que pode decidir, e o bloco se
 * atualiza ao voltar para o Meu dia.
 *
 * 22/12/2026 (migração 20261222150000): três linhas que antes não apareciam em lugar
 * nenhum. Quem falou em visitar e ainda não tem dia, a visita que passou sem resultado
 * (responde aqui mesmo, sem sair da tela) e a última mensagem que não chegou ao cliente.
 */

export type TipoDeDecisao =
  | 'pergunta_ia'
  | 'visita'
  | 'visita_como_foi'
  | 'visita_sem_dia'
  | 'dia_de_visita'
  | 'etapa'
  | 'mensagem_falhou'
  | 'mercado'
  | 'vantagens'
  | 'oportunidades'
  | 'lotes'
  | 'construtoras'
  | 'regua'
  | 'notas';

/** Um lugar onde se decide: uma conversa, um lote ou um terreno. */
export type ItemParaDecidir = {
  /** A visita, a conversa ou o lote (desde 22/12/2026; o banco antigo não manda). */
  id?: string | null;
  nome: string | null;
  detalhe: string | null;
  desde: string | null;
  link: string;
};

export type GrupoParaDecidir = {
  tipo: TipoDeDecisao;
  n: number;
  /** Conversas, lotes, terrenos ou imóveis diferentes (o banco antigo não manda). */
  pessoas?: number;
  desde: string | null;
  nomes: string[];
  link: string;
  /** Até 10, do mais antigo; vazio nos grupos que se decidem numa tela só. */
  itens?: ItemParaDecidir[];
};

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

function lerItens(v: unknown): ItemParaDecidir[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((i): ItemParaDecidir[] => {
    if (i === null || typeof i !== 'object') return [];
    const x = i as Record<string, unknown>;
    const link = linkSeguro(x.link);
    if (!link) return [];
    return [
      {
        id: texto(x.id),
        nome: texto(x.nome),
        detalhe: texto(x.detalhe),
        desde: texto(x.desde),
        link,
      },
    ];
  });
}

const TIPOS: readonly TipoDeDecisao[] = [
  'pergunta_ia',
  'visita',
  'visita_como_foi',
  'visita_sem_dia',
  'dia_de_visita',
  'etapa',
  'mensagem_falhou',
  'mercado',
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
    const link = linkSeguro(x.link);
    if (!tipo || !Number.isFinite(n) || n <= 0 || !link) return [];
    const pessoas = typeof x.pessoas === 'number' ? x.pessoas : Number(x.pessoas);
    return [
      {
        tipo,
        n,
        ...(Number.isFinite(pessoas) && pessoas > 0 ? { pessoas } : {}),
        desde: texto(x.desde),
        nomes: Array.isArray(x.nomes)
          ? x.nomes.filter((s): s is string => typeof s === 'string' && s.trim() !== '')
          : [],
        link,
        itens: lerItens(x.itens),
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
    case 'visita_como_foi':
      return n === 1 ? 'Como foi a visita?' : `Como foram ${n} visitas?`;
    case 'visita_sem_dia':
      return n === 1
        ? '1 cliente falou em visitar e está sem data'
        : `${n} clientes falaram em visitar e estão sem data`;
    case 'dia_de_visita':
      return n === 1
        ? 'Dia de visita com horário livre'
        : `${n} dias de visita com horário livre`;
    case 'mensagem_falhou':
      return n === 1
        ? '1 cliente não recebeu a nossa última mensagem'
        : `${n} clientes não receberam a nossa última mensagem`;
    case 'etapa':
      return `${n} ${plural(n, 'etapa sugerida pelo Funil', 'etapas sugeridas pelo Funil')}`;
    // (10/12) Uma tarefa só: basta conferir 1 anúncio da amostra para segurar as vantagens.
    case 'mercado':
      return 'Conferir o mercado da semana (basta 1 anúncio)';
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

/** "30/11", ou nada quando o banco manda algo que não é data. */
function dataCurta(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Fortaleza',
  });
}

/** Os grupos em que cada pendência é um cliente. */
const DE_CLIENTE: ReadonlySet<TipoDeDecisao> = new Set([
  'pergunta_ia',
  'visita',
  'visita_como_foi',
  'visita_sem_dia',
  'etapa',
  'mensagem_falhou',
]);

/** A segunda linha: de quem (até 3 nomes e "mais N") e desde quando espera. */
export function detalheDaDecisao(g: GrupoParaDecidir): string {
  if (g.tipo === 'mercado') {
    // O banco manda o prazo no nome ("domingo, 13/12", desde os consertos de 10/12);
    // curto para caber em duas linhas no celular.
    const prazo = g.nomes[0];
    return prazo
      ? `Até ${prazo}. Sem isso, as vantagens voltam`
      : 'Sem isso, as vantagens aprovadas voltam para aprovação';
  }
  const nomes = g.nomes.map(codigoCurto);
  const partes: string[] = [];
  if (nomes.length > 0) {
    // "e mais N" conta pessoas, lotes, terrenos ou imóveis (`pessoas`), não itens. O banco
    // antigo não mandava `pessoas`: aí, só nos de cliente (uma pendência por conversa).
    const deCliente = DE_CLIENTE.has(g.tipo);
    const quantos = g.pessoas ?? (deCliente ? g.n : nomes.length);
    const resto = quantos - nomes.length;
    partes.push(resto > 0 ? `${nomes.join(', ')} e mais ${resto}` : nomes.join(', '));
  }
  const desde = g.desde ? dataCurta(g.desde) : null;
  if (desde) partes.push(`esperando desde ${desde}`);
  return partes.join(' · ');
}

/**
 * Com um cliente só, nas três linhas de 22/12/2026, o detalhe dele diz mais que a data: até
 * quando dá para responder, o que ele disse, que visita foi.
 */
export function segundaLinha(g: GrupoParaDecidir): string {
  const unico = g.itens?.length === 1 ? g.itens[0] : undefined;
  const contaTudo =
    g.tipo === 'visita_sem_dia' ||
    g.tipo === 'visita_como_foi' ||
    g.tipo === 'dia_de_visita' ||
    g.tipo === 'mensagem_falhou';
  if (unico?.detalhe && contaTudo) {
    return [unico.nome, unico.detalhe].filter(Boolean).join(' · ');
  }
  return detalheDaDecisao(g);
}

/** A linha de cada item da lista aberta: o detalhe e desde quando. */
export function detalheDoItem(i: ItemParaDecidir): string {
  const desde = i.desde ? dataCurta(i.desde) : null;
  return [i.detalhe, desde ? `desde ${desde}` : null].filter(Boolean).join(' · ');
}

/** Com mais de um lugar, a linha abre a lista; com um, o botão leva direto a ele. */
export function abreLista(g: GrupoParaDecidir): boolean {
  return (g.itens?.length ?? 0) > 1;
}

const MARCA: Record<TipoDeDecisao, { icone: typeof Gem; botao: string }> = {
  pergunta_ia: { icone: MessageCircleQuestion, botao: 'Responder' },
  visita: { icone: CalendarCheck, botao: 'Ver' },
  visita_como_foi: { icone: CalendarSearch, botao: 'Dizer como foi' },
  visita_sem_dia: { icone: CalendarPlus, botao: 'Oferecer data' },
  dia_de_visita: { icone: MapPinned, botao: 'Quem chamar' },
  etapa: { icone: Workflow, botao: 'Decidir' },
  mensagem_falhou: { icone: MessageCircleWarning, botao: 'Ver' },
  mercado: { icone: ShieldCheck, botao: 'Conferir' },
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
    // Decidido em outra tela, some ao voltar ao Meu dia (nenhuma tela de decisão avisa
    // este bloco): sem tempo de "fresco", busca de novo ao montar e ao voltar à aba.
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  });
  const dados = consulta.data;
  if (!ligado || !dados || dados.grupos.length === 0) return null;

  return (
    <Bloco rotulo="painel-decidir" titulo="Para decidir" contagem={dados.total}>
      <p className="-mt-1 px-4 pb-2 text-[13px] text-muted-foreground sm:px-5">
        O que os agentes deixaram pronto e espera alguém da equipe.
      </p>
      <ul className="px-2 pb-2 sm:px-3">
        {dados.grupos.map((g) => (
          <LinhaParaDecidir key={g.tipo} grupo={g} />
        ))}
      </ul>
    </Bloco>
  );
}

/** O botão cheio fica com o que perde cliente se esperar. */
const EM_DESTAQUE: ReadonlySet<TipoDeDecisao> = new Set([
  'pergunta_ia',
  'visita',
  'visita_sem_dia',
]);

function LinhaParaDecidir({ grupo: g }: { grupo: GrupoParaDecidir }) {
  const [aberta, setAberta] = useState(false);
  // A visita que passou se responde aqui mesmo: a janela fica sobre o Meu dia.
  const [visita, setVisita] = useState<ItemParaDecidir | null>(null);
  const { icone: Icone, botao } = MARCA[g.tipo];
  const titulo = tituloDaDecisao(g);
  const lista = abreLista(g);
  const itens = g.itens ?? [];
  const destino = itens.length === 1 ? itens[0]!.link : g.link;
  const respondeAqui = g.tipo === 'visita_como_foi';
  // Até 10 vêm na lista; o resto aparece quando estes forem decididos.
  const faltam = (g.pessoas ?? g.n) > itens.length;
  const idLista = `painel-decidir-${g.tipo}`;
  const estilo = cn(
    buttonVariants({ variant: EM_DESTAQUE.has(g.tipo) ? 'default' : 'outline' }),
    'dedo shrink-0 max-md:h-10 max-md:px-3',
  );

  return (
    <li className="border-t border-border/60 px-2 py-2.5 first:border-t-0">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-primary/12 text-primary"
        >
          <Icone className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{titulo}</p>
          <p className="line-clamp-2 text-[12.5px] text-muted-foreground">{segundaLinha(g)}</p>
        </div>
        {lista ? (
          <button
            type="button"
            className={estilo}
            aria-expanded={aberta}
            aria-controls={idLista}
            aria-label={`${aberta ? 'Fechar' : 'Ver'} a lista: ${titulo}`}
            onClick={() => setAberta((v) => !v)}
          >
            {aberta ? 'Fechar' : `Ver ${faltam ? 'os primeiros' : 'os'} ${itens.length}`}
            <ChevronDown
              aria-hidden="true"
              className={cn('size-4 transition-transform', aberta && 'rotate-180')}
            />
          </button>
        ) : respondeAqui && itens[0]?.id ? (
          <button
            type="button"
            className={estilo}
            aria-label={`${botao}: ${titulo}`}
            onClick={() => setVisita(itens[0] ?? null)}
          >
            {botao}
          </button>
        ) : (
          <Link href={destino} className={estilo} aria-label={`${botao}: ${titulo}`}>
            {botao}
          </Link>
        )}
      </div>
      {lista && aberta ? (
        <ul id={idLista} className="mt-2 ml-12 space-y-1">
          {itens.map((i) => {
            const nome = i.nome ? codigoCurto(i.nome) : 'Sem nome';
            const detalhe = detalheDoItem(i);
            return (
              <li
                key={i.id ?? i.link}
                className="flex items-center gap-3 rounded-[10px] bg-muted/50 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{nome}</p>
                  {detalhe ? (
                    <p className="line-clamp-2 text-[12px] text-muted-foreground">{detalhe}</p>
                  ) : null}
                </div>
                {respondeAqui && i.id ? (
                  <button
                    type="button"
                    className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'dedo shrink-0 max-md:h-9 max-md:px-3')}
                    aria-label={`${botao}: ${nome}`}
                    onClick={() => setVisita(i)}
                  >
                    {botao}
                  </button>
                ) : (
                  <Link
                    href={i.link}
                    className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'dedo shrink-0 max-md:h-9 max-md:px-3')}
                    aria-label={`${botao}: ${nome}`}
                  >
                    {botao}
                  </Link>
                )}
              </li>
            );
          })}
          {faltam ? (
            <li className="px-3 pt-1 text-[12px] text-muted-foreground">
              Os {itens.length} que esperam há mais tempo. Decididos estes, aparecem os próximos.
            </li>
          ) : null}
        </ul>
      ) : null}
      {visita?.id ? (
        <JanelaComoFoi
          taskId={visita.id}
          cliente={visita.nome ?? 'cliente'}
          detalhe={visita.detalhe}
          aoFechar={() => setVisita(null)}
        />
      ) : null}
    </li>
  );
}
