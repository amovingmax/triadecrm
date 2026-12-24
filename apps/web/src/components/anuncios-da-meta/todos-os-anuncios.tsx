'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { mensagemDoErro } from '@/components/relatorios/dados';
import {
  carregarConferenciaDaConta,
  conferirContaDaMeta,
  escolherAnunciosDaAba,
  type AnuncioDaMetaComPessoas,
  type ConferenciaDaConta,
  type ImovelParaEscolher,
} from '@/components/relatorios/dados-vende';
import { contar, diaMes } from '@/components/relatorios/formatos-vende';

import { CHAVE_DOS_ANUNCIOS_DA_META } from './chave';
import { naAbaDoAnuncio, separarAnuncios, situacaoNaMeta } from './formatos';
import { FormularioDoAnuncio } from './formulario-do-anuncio';
import { contaComoCliente, grupoDoAnuncio, nomeNoCartao } from './painel-regras';
import { BOTAO, BOTAO_CLARO, BotaoLiso, CARTAO, FotoOuLetra, TITULO, fotoDoAnuncio } from './pecas';

/** Fora da chave da tela de propósito: atualizar a tela não pode ler a Meta de novo. */
const CHAVE_DA_CONFERENCIA = ['anuncios-da-meta', 'conferencia'] as const;
const ESPERA_MAXIMA_MS = 20_000;

/** Pede a leitura da conta da Meta e espera a resposta por até 20 segundos. */
async function conferir(sinal: AbortSignal): Promise<ConferenciaDaConta> {
  let c = await conferirContaDaMeta();
  const limite = Date.now() + ESPERA_MAXIMA_MS;
  while (c.situacao === 'esperando' && c.id !== null && Date.now() < limite && !sinal.aborted) {
    await new Promise((r) => setTimeout(r, 1200));
    c = await carregarConferenciaDaConta(c.id);
  }
  return c;
}

/** O que a lista diz de onde ela veio: a conta da Meta, ou só o que o CRM já conhece. */
export function textoDaConferencia(c: ConferenciaDaConta | undefined, quantos: number, falhou: boolean): string {
  const lista = contar(quantos, 'anúncio', 'anúncios');
  if (falhou || c?.situacao === 'erro') {
    return `A conta da Meta não respondeu agora. ${quantos === 1 ? 'Este é o anúncio que' : `Estes são os ${lista} que`} o CRM já conhece.`;
  }
  switch (c?.situacao) {
    case undefined:
      return 'Conferindo a conta da Meta…';
    case 'esperando':
      return `A Meta está demorando. Por enquanto, ${lista} que o CRM já conhece.`;
    case 'feita':
      return `${lista}, conferidos agora na conta da Meta${c?.novos ? `, ${contar(c.novos, 'novo', 'novos')}` : ''}. Marque os que você quer acompanhar.`;
    default:
      return `${lista} que o CRM já conhece. Anúncio novo entra aqui quando a primeira pessoa chamar, ou pelo código. Para puxar a conta inteira da Meta, falta a chave de leitura.`;
  }
}

/**
 * "Ver todos os anúncios" (24/12/2026): confere a conta da Meta (quando a chave de leitura
 * está posta) e mostra todos, com caixinha. Marcar põe na aba; desmarcar tira. Só mexe na
 * aba: conversas, leads, etiqueta e IA não mudam.
 */
export function TodosOsAnuncios({
  anuncios,
  podeMarcar,
  imoveisDoCrm,
  aoFechar,
  aoMostrar,
}: {
  anuncios: readonly AnuncioDaMetaComPessoas[];
  podeMarcar: boolean;
  imoveisDoCrm: readonly ImovelParaEscolher[];
  aoFechar: () => void;
  /** O código do primeiro anúncio que entrou agora; nulo quando nenhum entrou. */
  aoMostrar: (anuncio: string | null) => void;
}) {
  const cliente = useQueryClient();
  // Só o que a pessoa mexeu: o anúncio que chega com a lista aberta entra como está no banco.
  const [mexidos, setMexidos] = useState<Readonly<Record<string, boolean>>>({});
  const [verParados, setVerParados] = useState(false);
  const [adicionando, setAdicionando] = useState(false);

  const conferencia = useQuery({
    queryKey: CHAVE_DA_CONFERENCIA,
    queryFn: async ({ signal }) => {
      const c = await conferir(signal);
      if (c.situacao === 'feita') void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      return c;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const { parados } = separarAnuncios(anuncios);
  const idsParados = new Set(parados.map((a) => a.id));
  const visiveis = verParados ? anuncios : anuncios.filter((a) => !idsParados.has(a.id));
  const marcado = (a: AnuncioDaMetaComPessoas) => mexidos[a.id] ?? naAbaDoAnuncio(a) === true;
  const marcados = visiveis.filter(marcado);
  const todos = (sim: boolean) => setMexidos(Object.fromEntries(visiveis.map((a) => [a.id, sim])));

  const mostrar = useMutation({
    mutationFn: () => escolherAnunciosDaAba(marcados.map((a) => a.id), visiveis.map((a) => a.id)),
    onSuccess: async () => {
      const entrou = marcados.find((a) => naAbaDoAnuncio(a) !== true);
      await cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      aoMostrar(entrou?.id ?? null);
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });

  return (
    <section aria-labelledby="todos-os-anuncios" className={cn(CARTAO, 'flex flex-col gap-[18px] px-4 py-5 md:p-6')}>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-1.5">
        <div className="min-w-0 flex-[1_1_360px]">
          <h2 id="todos-os-anuncios" className={TITULO}>
            Todos os anúncios patrocinados
          </h2>
          <p role="status" className="pt-1 text-muted-foreground">
            {textoDaConferencia(conferencia.data, anuncios.length, conferencia.isError)}
          </p>
        </div>
        {podeMarcar ? (
          <div className="flex gap-5">
            <BotaoLiso onClick={() => todos(true)}>Marcar todos</BotaoLiso>
            <BotaoLiso onClick={() => todos(false)}>Limpar</BotaoLiso>
          </div>
        ) : null}
      </div>

      <ul className="grid grid-cols-1 gap-3 @min-[761px]/am:grid-cols-2 @min-[961px]/am:grid-cols-3">
        {visiveis.map((a) => (
          <li key={a.id} className="min-w-0">
            <Item
              a={a}
              marcado={marcado(a)}
              podeMarcar={podeMarcar}
              aoTrocar={() => setMexidos((m) => ({ ...m, [a.id]: !marcado(a) }))}
            />
          </li>
        ))}
      </ul>

      {parados.length > 0 ? (
        <BotaoLiso className="self-start" aria-expanded={verParados} onClick={() => setVerParados((v) => !v)}>
          {verParados ? 'Esconder os desativados e rascunhos' : `Ver também ${contar(parados.length, 'desativado ou rascunho', 'desativados e rascunhos')}`}
        </BotaoLiso>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        {podeMarcar ? (
          <>
            <Button className={BOTAO} disabled={mostrar.isPending || visiveis.length === 0} onClick={() => mostrar.mutate()}>
              {marcados.length > 0 ? `Mostrar ${contar(marcados.length, 'anúncio', 'anúncios')}` : 'Tirar todos da aba'}
            </Button>
            <Button variant="outline" className={BOTAO_CLARO} onClick={aoFechar}>
              Cancelar
            </Button>
            <BotaoLiso aria-expanded={adicionando} onClick={() => setAdicionando((v) => !v)}>
              Adicionar pelo código
            </BotaoLiso>
          </>
        ) : (
          <>
            <Button variant="outline" className={BOTAO_CLARO} onClick={aoFechar}>
              Fechar
            </Button>
            <span className="text-sm text-muted-foreground">Admin ou gestor escolhe o que aparece nesta aba.</span>
          </>
        )}
      </div>

      {adicionando ? (
        <FormularioDoAnuncio anuncio={null} imoveisDoCrm={imoveisDoCrm} aoFechar={() => setAdicionando(false)} />
      ) : null}
    </section>
  );
}

/** "Público de Natal", "Não é da Imova", "Novo" ou "Um público só", e como está na Meta. */
function subtitulo(a: AnuncioDaMetaComPessoas): string {
  const quem = a.publico
    ? nomeNoCartao(a, false)
    : a.da_imova === false
      ? 'Não é da Imova'
      : naAbaDoAnuncio(a) === null
        ? 'Novo'
        : 'Um público só';
  const naMeta = a.na_meta && a.na_meta !== 'ativo' ? situacaoNaMeta(a.na_meta) : null;
  return naMeta ? `${quem} · ${naMeta}` : quem;
}

function Item({
  a,
  marcado,
  podeMarcar,
  aoTrocar,
}: {
  a: AnuncioDaMetaComPessoas;
  marcado: boolean;
  podeMarcar: boolean;
  aoTrocar: () => void;
}) {
  const clientes = a.pessoas.filter(contaComoCliente).length;
  const grupo = grupoDoAnuncio(a);
  const novo = naAbaDoAnuncio(a) === null;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={marcado}
      aria-disabled={!podeMarcar}
      onClick={podeMarcar ? aoTrocar : undefined}
      className={cn(
        'flex size-full min-w-0 items-center gap-3.5 rounded-2xl p-3 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none',
        marcado ? 'bg-[var(--am-marcado)] inset-ring-2 inset-ring-primary' : 'bg-[var(--am-caixa)] inset-ring inset-ring-[var(--am-linha)]',
        podeMarcar ? 'hover:bg-[var(--am-marcado)]' : 'cursor-default',
      )}
    >
      <FotoOuLetra url={fotoDoAnuncio([a])} nome={grupo} className="size-[84px] rounded-[11px]" letraClassName="text-2xl" />
      <span className="min-w-0 flex-1">
        <span className="block text-base leading-tight font-bold [overflow-wrap:anywhere]">{grupo}</span>
        <span className={cn('block pt-0.5 text-sm leading-snug', novo && 'font-semibold text-[var(--am-alerta-titulo)]')}>{subtitulo(a)}</span>
        <span className="block text-[13px] text-muted-foreground">
          {clientes > 0
            ? `${contar(clientes, 'pessoa', 'pessoas')}, última em ${diaMes(a.pessoas.map((p) => p.chegou_em).sort().at(-1))}`
            : 'Ninguém chamou ainda'}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          'grid size-[26px] shrink-0 place-items-center rounded-[8px] border-2',
          marcado ? 'border-primary bg-primary text-primary-foreground' : 'border-[var(--am-vazia)] bg-card',
        )}
      >
        {marcado ? <Check className="size-4" strokeWidth={3.5} /> : null}
      </span>
    </button>
  );
}
