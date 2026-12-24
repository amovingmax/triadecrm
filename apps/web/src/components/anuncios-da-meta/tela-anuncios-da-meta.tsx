'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { mensagemDoErro } from '@/components/relatorios/dados';
import {
  carregarAnunciosDaMeta,
  carregarConversoesDaMeta,
  type ConversoesDaMeta,
  type VideoDoAnuncioDaMeta,
} from '@/components/relatorios/dados-vende';
import { contar, haQuantoCurto } from '@/components/relatorios/formatos-vende';

import { useAnunciosAoVivo, type EstadoAoVivo } from './ao-vivo';
import { CHAVE_DOS_ANUNCIOS_DA_META } from './chave';
import { copiarEAvisar } from './copiar';
import { faixaDoDevolvido } from './devolvido';
import { separarAnuncios, todosOsNumeros } from './formatos';
import { PaginaDoAnuncio } from './pagina-do-anuncio';
import { chegadasDos, contaComoCliente, grupoNaTela, gruposDaAba, talvezDoGrupo, type GrupoDeAnuncios } from './painel-regras';
import { PainelListaParaAMeta } from './painel-lista-para-a-meta';
import { Aviso, BOTAO, BOTAO_CLARO, CARTAO, FotoOuLetra, TITULO, fotoDoAnuncio } from './pecas';
import { TodosOsAnuncios } from './todos-os-anuncios';

/**
 * Anúncios da Meta (07/12/2026), o "pixel" da Imova. Desde 24/12/2026 (protótipo aprovado
 * pelo dono), todo anúncio patrocinado tem a mesma página: a foto e até onde as conversas
 * foram, o aviso de parado com quem chegou em cada dia, o que traz gente interessada, quem
 * pode ter vindo sem o código, os textos do anúncio e as pessoas.
 *
 *   - "Ver todos os anúncios" confere a conta da Meta e mostra a lista para marcar quais
 *     aparecem aqui. A escolha só mexe nesta aba: conversa, lead, etiqueta e IA não mudam.
 *   - Os anúncios do mesmo assunto ("Terreno Pipa") ficam numa página só, com um botão por
 *     público.
 *
 * Lê `relatorio_imova_anuncios_da_meta()`: todos desde o começo, sem período.
 */

/** Debaixo da chave da tela: o que invalida a tela invalida isto também. */
const CHAVE_DO_DEVOLVIDO = [...CHAVE_DOS_ANUNCIOS_DA_META, 'devolvido'] as const;

const SEM_VIDEOS: readonly VideoDoAnuncioDaMeta[] = [];

export function TelaAnunciosDaMeta() {
  const consulta = useQuery({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META, queryFn: carregarAnunciosDaMeta });
  const dados = consulta.data;
  const [painel, setPainel] = useState<'lista' | 'todos' | null>(null);
  /** Os códigos dos anúncios da página que está na tela. */
  const [escolhidos, setEscolhidos] = useState<readonly string[]>([]);

  const anuncios = useMemo(() => dados?.anuncios ?? [], [dados]);
  const talvez = useMemo(() => dados?.talvez ?? [], [dados]);
  const videos = dados?.pelo_video ?? SEM_VIDEOS;
  const grupos = useMemo(() => gruposDaAba(anuncios), [anuncios]);
  const conversasNaTela = useMemo(
    () => new Set([...anuncios.flatMap((a) => a.pessoas), ...talvez].map((p) => p.conversation_id)),
    [anuncios, talvez],
  );
  const aoVivo = useAnunciosAoVivo(CHAVE_DOS_ANUNCIOS_DA_META, conversasNaTela);
  // O que o CRM devolveu à Meta (17/12/2026). Se falhar, a tela segue sem ele.
  const devolvido = useQuery({ queryKey: CHAVE_DO_DEVOLVIDO, queryFn: carregarConversoesDaMeta });
  const devolvidoPorAnuncio = useMemo(
    () => new Map((devolvido.data?.anuncios ?? []).map((c) => [c.anuncio_id, c] as const)),
    [devolvido.data],
  );

  const podeMarcar = Boolean(dados?.pode_marcar);
  const paraDecidir = separarAnuncios(anuncios).paraDecidir.length;
  const grupo = grupoNaTela(grupos, escolhidos);
  const confirmados = talvez.filter((p) => p.veio === true && grupos.some((g) => g.nome === p.grupo));
  const numeros = todosOsNumeros([...grupos.flatMap((g) => g.anuncios), { pessoas: confirmados }], videos);
  const quantosNumeros = numeros ? numeros.split('\n').length : 0;
  const alternar = (qual: 'lista' | 'todos') => setPainel((p) => (p === qual ? null : qual));

  return (
    <div data-tela="anuncios-da-meta" className="@container/am w-full">
      <div className="mx-auto flex max-w-[1152px] flex-col gap-5 pt-2 pb-6 text-[15px] leading-normal md:pt-4">
        <header className="flex flex-wrap items-end gap-x-6 gap-y-4 pb-1">
          <div className="min-w-0 flex-[1_1_340px]">
            <h1 className="font-heading text-[32px] leading-[1.15] font-bold tracking-[-0.015em] text-balance md:text-[38px]">
              Anúncios da Meta
            </h1>
            <p className="pt-1 text-base text-muted-foreground">
              Quem chamou no WhatsApp por cada anúncio e até onde a conversa foi.
            </p>
            <SeloAoVivo estado={aoVivo} lidoEm={dados?.lido_da_meta_em ?? null} />
          </div>
          <div className="flex flex-wrap gap-2.5 @max-[760px]/am:w-full @max-[760px]/am:[&>button]:grow">
            <Button variant="outline" className={BOTAO_CLARO} aria-expanded={painel === 'lista'} onClick={() => alternar('lista')}>
              Lista para a Meta
            </Button>
            <Button
              variant="outline"
              className={BOTAO_CLARO}
              disabled={quantosNumeros === 0}
              title="Os números de quem chegou pelos anúncios desta aba, um por linha"
              onClick={() =>
                void copiarEAvisar(
                  numeros,
                  `${contar(quantosNumeros, 'número copiado', 'números copiados')}, um por linha, de todos os anúncios desta aba.`,
                )
              }
            >
              Copiar números
            </Button>
            <Button className={BOTAO} disabled={!dados} aria-expanded={painel === 'todos'} onClick={() => alternar('todos')}>
              Ver todos os anúncios
              {paraDecidir > 0 ? (
                <span className="ml-1 rounded-full bg-[var(--komune-400)] px-2 py-0.5 text-[13px] leading-tight text-[#0e2826]">
                  {contar(paraDecidir, 'novo', 'novos')}
                </span>
              ) : null}
            </Button>
          </div>
        </header>

        {painel === 'lista' ? <PainelListaParaAMeta aoFechar={() => setPainel(null)} /> : null}
        {painel === 'todos' && dados ? (
          <TodosOsAnuncios
            anuncios={anuncios}
            podeMarcar={podeMarcar}
            imoveisDoCrm={dados.imoveis_do_crm ?? []}
            aoFechar={() => setPainel(null)}
            aoMostrar={(entrou) => {
              setPainel(null);
              if (entrou) setEscolhidos([entrou]);
            }}
          />
        ) : null}

        {consulta.isPending ? (
          <Carregando />
        ) : consulta.isError ? (
          <Aviso>{mensagemDoErro(consulta.error)}</Aviso>
        ) : anuncios.length === 0 ? (
          <Aviso>
            Nenhum anúncio da Meta trouxe gente ainda. Quando a primeira pessoa chamar no WhatsApp por um anúncio, ele
            aparece aqui sozinho.
          </Aviso>
        ) : !grupo ? (
          <section className={cn(CARTAO, 'flex flex-col items-start gap-3.5 px-6 py-10')}>
            <h2 className={TITULO}>Nenhum anúncio escolhido</h2>
            <p className="text-muted-foreground">Abra a lista e marque os que você quer acompanhar.</p>
            <Button className={BOTAO} onClick={() => setPainel('todos')}>
              Ver todos os anúncios
            </Button>
          </section>
        ) : (
          <>
            <FitaDosAnuncios grupos={grupos} atual={grupo.nome} aoEscolher={setEscolhidos} />
            <PaginaDoAnuncio
              key={grupo.nome}
              grupo={grupo}
              talvez={talvezDoGrupo(talvez, grupo.nome)}
              agora={dados?.agora ?? new Date(consulta.dataUpdatedAt).toISOString()}
              podeMarcar={podeMarcar}
              podeConfirmar={Boolean(dados?.pode_confirmar)}
              imoveisDoCrm={dados?.imoveis_do_crm ?? []}
              devolvidoPorAnuncio={devolvidoPorAnuncio}
            />
            {devolvido.data ? <DevolverAMeta resumo={devolvido.data} /> : null}
          </>
        )}
      </div>
    </div>
  );
}

/** Um botão por anúncio (ou por grupo de anúncios do mesmo assunto) desta aba. */
function FitaDosAnuncios({
  grupos,
  atual,
  aoEscolher,
}: {
  grupos: readonly GrupoDeAnuncios[];
  atual: string;
  aoEscolher: (anuncios: readonly string[]) => void;
}) {
  return (
    <div role="group" aria-label="Anúncio que está na tela" className="-m-[3px] flex gap-3 overflow-x-auto p-[3px] [scrollbar-width:none]">
      {grupos.map((g) => {
        const n = chegadasDos(g.anuncios).filter(contaComoCliente).length;
        const sel = g.nome === atual;
        return (
          <button
            key={g.nome}
            type="button"
            aria-pressed={sel}
            onClick={(e) => {
              e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              aoEscolher(g.anuncios.map((a) => a.id));
            }}
            className={cn(
              'flex max-w-[300px] min-w-0 shrink-0 items-center gap-3 rounded-2xl p-2 pr-5 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring @min-[761px]/am:max-w-none',
              sel ? 'bg-card ring-3 ring-primary' : 'bg-card/60 ring-1 ring-foreground/12 hover:bg-card',
            )}
          >
            <FotoOuLetra url={fotoDoAnuncio(g.anuncios)} nome={g.nome} className="size-[60px] rounded-[11px]" letraClassName="text-2xl" />
            <span className="min-w-0">
              <span className="block text-base leading-tight font-bold [overflow-wrap:anywhere]">{g.nome}</span>
              <span className="block text-sm text-muted-foreground">
                {n > 0 ? contar(n, 'pessoa', 'pessoas') : 'Ninguém ainda'}
                {g.anuncios.length > 1 ? `, ${g.anuncios.length} públicos` : ''}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Se a tela está ao vivo, e quando a conta da Meta foi lida. `ligando` não mostra nada
 * (seria uma piscada em toda abertura); sem o socket, diz que confere a cada 20 s.
 */
function SeloAoVivo({ estado, lidoEm }: { estado: EstadoAoVivo; lidoEm: string | null }) {
  const lido = lidoEm ? ` · lido da Meta ${haQuantoCurto(lidoEm)}` : '';
  const aoVivo = estado === 'ao_vivo';
  return (
    <p
      className="flex min-h-6 items-center gap-2 pt-1 text-[13px] text-muted-foreground"
      title={
        aoVivo
          ? 'Quem chega por um anúncio aparece aqui sozinho, sem recarregar.'
          : 'A conexão ao vivo com o banco não subiu. A tela confere sozinha a cada 20 segundos.'
      }
    >
      {aoVivo ? (
        <span
          aria-hidden="true"
          className="ml-[3px] size-[7px] shrink-0 rounded-full bg-cliente-texto shadow-[0_0_0_3px_var(--cliente-fundo)] motion-safe:animate-pulse"
        />
      ) : null}
      {estado === 'ligando' ? null : `${aoVivo ? 'ao vivo' : 'atualiza a cada 20 s'}${lido}`}
    </p>
  );
}

/**
 * "Devolver à Meta" (17/12/2026): se a chave está ligada, quantas visitas e quantos
 * fechamentos a Meta já recebeu, e o que pede gente.
 */
function DevolverAMeta({ resumo }: { resumo: ConversoesDaMeta }) {
  const f = faixaDoDevolvido(resumo);
  const [titulo, estado] = f.titulo.split(': ');
  return (
    <section
      aria-labelledby="devolver-a-meta"
      className={cn(CARTAO, 'flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-4 py-5 md:px-6', f.alerta && 'bg-[var(--am-alerta)]')}
    >
      <h2 id="devolver-a-meta" className="font-heading text-xl font-bold">
        {titulo}
      </h2>
      {estado ? (
        <span className="rounded-full bg-[var(--am-chip-neutro)] px-[11px] py-[3px] text-[13px] font-semibold text-[var(--am-chip-neutro-texto)] first-letter:uppercase">
          {estado.charAt(0).toUpperCase() + estado.slice(1)}
        </span>
      ) : null}
      <p className="flex-[1_1_420px] text-muted-foreground">{f.texto}</p>
      {f.alerta ? <p className="basis-full font-semibold text-[var(--am-alerta-titulo)]">{f.alerta}</p> : null}
    </section>
  );
}

function Carregando() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Carregando os anúncios">
      <Skeleton className="h-[76px] w-72 rounded-2xl" />
      <div className="grid grid-cols-1 gap-5 @min-[961px]/am:grid-cols-[minmax(0,1.46fr)_minmax(0,1fr)]">
        <Skeleton className="h-[340px] rounded-[18px]" />
        <Skeleton className="h-[340px] rounded-[18px]" />
      </div>
      <Skeleton className="h-80 rounded-[18px]" />
    </div>
  );
}
