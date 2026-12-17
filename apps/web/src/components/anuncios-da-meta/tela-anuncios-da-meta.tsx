'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Copy, Users } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Chave } from '@/components/admin/chave';
import { ChipTemperatura } from '@/components/temperatura';
import { DialogoExcluir } from '@/components/exclusao/dialogo-excluir';
import { mensagemDoErro } from '@/components/relatorios/dados';
import { linkDaConversa } from '@/components/relatorios/dados-imova';
import {
  adicionarAnuncioDaMeta,
  carregarAnunciosDaMeta,
  carregarConversoesDaMeta,
  escolherNaAbaDaMeta,
  nomearAnuncioDaMeta,
  tirarAnuncioDaMeta,
  type AnuncioDaMetaComPessoas,
  type ConversoesDaMeta,
  type ConversoesDoAnuncio,
  type ImovelDoAnuncioDaMeta,
  type ImovelParaEscolher,
  type PessoaDoAnuncioDaMeta,
  type VideoDoAnuncioDaMeta,
} from '@/components/relatorios/dados-vende';
import { contar, diaMes, diaMesAno, haQuantoCurto, horaEmNatal, inteiro, plural } from '@/components/relatorios/formatos-vende';

import { useAnunciosAoVivo, type EstadoAoVivo } from './ao-vivo';
import { devolvidoDoAnuncio, faixaDoDevolvido } from './devolvido';
import { PainelListaParaAMeta } from './painel-lista-para-a-meta';
import {
  avisoDaCampanha,
  codigoDoAnuncio,
  etiquetaDoVideo,
  imoveisParaEscolher,
  motivoDaTemperatura,
  naAbaDoAnuncio,
  nomeDoAnuncio,
  numerosParaCopiar,
  porqueDecidir,
  quantosNumeros,
  quemAtende,
  quemTrouxe,
  separarAnuncios,
  situacaoDaPessoa,
  situacaoNaMeta,
  telefoneDaPessoa,
  textoDaEscolha,
  todosOsNumeros,
} from './formatos';

/**
 * Anúncios da Meta (07/12/2026), o "pixel" da Imova, numa tela só dela. Desde 08/12/2026
 * no desenho da proposta D ("Gostei do D"): a equipe escolhe quais anúncios aparecem
 * nesta aba. A escolha só mexe na aba (pedido do dono, 08/12/2026): a conversa, o lead, a
 * etiqueta, a IA e os Relatórios não mudam.
 *
 *   - "Para decidir": anúncio que ninguém escolheu ainda (chegou alguém por ele, ou a
 *     leitura da conta da Meta o trouxe), com o que o CRM sabe dele e os botões "Deixar
 *     nesta aba" e "Tirar desta aba".
 *   - Nesta aba: um cartão por anúncio, com a chave "Nesta aba" (desligar manda para
 *     "Fora desta aba", com Desfazer), o que a Meta diz dele (campanha, conjunto, código,
 *     imóveis) e quem veio por ele, com o número inteiro e um botão de copiar em cada um.
 *   - "Fora desta aba": os desligados, cada um com "Voltar para a aba", e numa linha os
 *     desativados e rascunhos da conta.
 *
 * Campanha, conjunto, região e situação na Meta vêm da leitura da conta (chave ads_read,
 * adiada pelo dono): enquanto ela não existe, ficam nulos e a tela não os mostra.
 *
 * Lê `relatorio_imova_anuncios_da_meta()`: todos desde o começo, sem período. A chave
 * fica sob `relatorios`: marcar o anúncio na aba Origem e interesse também atualiza esta
 * tela, e o contrário.
 */

export const CHAVE_DOS_ANUNCIOS_DA_META = ['relatorios', 'anuncios-da-meta'] as const;
/** Debaixo da chave da tela: o que invalida a tela invalida isto também. */
const CHAVE_DO_DEVOLVIDO = [...CHAVE_DOS_ANUNCIOS_DA_META, 'devolvido'] as const;

export function TelaAnunciosDaMeta() {
  const consulta = useQuery({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META, queryFn: carregarAnunciosDaMeta });
  const dados = consulta.data;
  const anuncios = useMemo(() => dados?.anuncios ?? [], [dados]);
  const videos = useMemo(() => dados?.pelo_video ?? [], [dados]);
  const imoveisDoCrm = useMemo(() => dados?.imoveis_do_crm ?? [], [dados]);
  const partes = useMemo(() => separarAnuncios(anuncios), [anuncios]);
  const podeMarcar = Boolean(dados?.pode_marcar);
  const lidoEm = dados?.lido_da_meta_em ?? null;
  const [adicionando, setAdicionando] = useState(false);
  const [lista, setLista] = useState(false);
  const conversasNaTela = useMemo(
    () =>
      new Set([
        ...anuncios.flatMap((a) => a.pessoas.map((p) => p.conversation_id)),
        ...videos.flatMap((v) => v.pessoas.map((p) => p.conversation_id)),
      ]),
    [anuncios, videos],
  );
  const aoVivo = useAnunciosAoVivo(CHAVE_DOS_ANUNCIOS_DA_META, conversasNaTela);
  // O que o CRM devolveu à Meta (17/12/2026). Se falhar, a tela segue sem a faixa.
  const devolvido = useQuery({ queryKey: CHAVE_DO_DEVOLVIDO, queryFn: carregarConversoesDaMeta });
  const devolvidoPorAnuncio = useMemo(
    () => new Map((devolvido.data?.anuncios ?? []).map((c) => [c.anuncio_id, c] as const)),
    [devolvido.data],
  );

  const todos = todosOsNumeros(partes.naAba, videos);
  const nTodos = todos ? todos.split('\n').length : 0;
  const copiarTodos = () =>
    copiarTexto(todos).then(
      () =>
        toast.success(
          `${contar(nTodos, 'número copiado', 'números copiados')}, um por linha, de todos os anúncios desta aba.`,
        ),
      () => toast.error(NAO_COPIOU),
    );

  const nNaAba = dados?.kpis.na_aba ?? partes.naAba.length;
  const nPessoas = dados?.kpis.pessoas_na_aba ?? dados?.kpis.pessoas ?? 0;
  const nDecidir = dados?.kpis.para_decidir ?? partes.paraDecidir.length;

  return (
    <div className="flex w-full max-w-6xl flex-col">
      <header className="mb-5 flex flex-wrap items-end gap-x-5 gap-y-3">
        <div className="min-w-0 flex-[1_1_420px]">
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <h1 className="font-heading text-[30px] leading-[1.05] font-bold tracking-[-0.02em] text-balance md:text-[42px]">
              Anúncios da Meta
            </h1>
            <SeloAoVivo estado={aoVivo} lidoEm={lidoEm} />
          </div>
          <p className="max-w-[70ch] text-base leading-relaxed text-muted-foreground">
            Os anúncios patrocinados da Meta e quem chamou no WhatsApp por cada um, com nome e número. Tirar um
            anúncio desta aba não muda nada no resto do CRM: as conversas, os leads e os anúncios dos imóveis
            continuam iguais.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="outline"
            className={BOTAO}
            aria-expanded={lista}
            onClick={() => {
              setLista((v) => !v);
              setAdicionando(false);
            }}
          >
            <Users aria-hidden="true" className="size-4" />
            Lista para a Meta
          </Button>
          {podeMarcar ? (
            <Button
              variant="outline"
              className={BOTAO}
              aria-expanded={adicionando}
              onClick={() => {
                setAdicionando((v) => !v);
                setLista(false);
              }}
            >
              Adicionar anúncio
            </Button>
          ) : null}
          <Button className={BOTAO} disabled={nTodos === 0} onClick={() => void copiarTodos()}>
            <Copy aria-hidden="true" className="size-4" />
            Copiar todos os números ({inteiro(nTodos)})
          </Button>
        </div>
        {lista ? (
          <div className="basis-full">
            <PainelListaParaAMeta aoFechar={() => setLista(false)} />
          </div>
        ) : null}
        {adicionando ? (
          <div className="basis-full">
            <FormularioDoAnuncio anuncio={null} imoveisDoCrm={imoveisDoCrm} aoFechar={() => setAdicionando(false)} />
          </div>
        ) : null}
      </header>

      {consulta.isPending ? (
        <Carregando />
      ) : consulta.isError ? (
        <Aviso>{mensagemDoErro(consulta.error)}</Aviso>
      ) : anuncios.length === 0 && videos.length === 0 ? (
        <Aviso>
          Nenhum anúncio da Meta trouxe gente ainda. Quando a primeira pessoa chamar no WhatsApp por um anúncio, ele
          aparece aqui sozinho, com o nome e o número dela.
        </Aviso>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(11em,1fr))] gap-2.5">
            <Numero n={nNaAba} texto={plural(nNaAba, 'anúncio nesta aba', 'anúncios nesta aba')} />
            <Numero n={nPessoas} texto={plural(nPessoas, 'pessoa chegou por eles', 'pessoas chegaram por eles')} />
            <Numero
              n={nDecidir}
              texto={plural(nDecidir, 'anúncio para decidir', 'anúncios para decidir')}
              destaque={nDecidir > 0}
            />
          </div>

          {devolvido.data ? <FaixaDoDevolvido resumo={devolvido.data} /> : null}

          {partes.paraDecidir.length > 0 ? (
            <ParaDecidir anuncios={partes.paraDecidir} podeMarcar={podeMarcar} />
          ) : null}

          <div className="flex flex-col gap-4">
            {partes.naAba.map((a) => (
              <CartaoDoAnuncio
                key={a.id}
                anuncio={a}
                podeMarcar={podeMarcar}
                imoveisDoCrm={imoveisDoCrm}
                devolvido={devolvidoPorAnuncio.get(a.id)}
              />
            ))}
            {videos.map((v) => (
              <CartaoDoVideo key={v.video} video={v} />
            ))}
            {partes.naAba.length === 0 && videos.length === 0 ? (
              <Aviso>
                Nenhum anúncio nesta aba agora. Escolha em “Para decidir” ou volte um anúncio de “Fora desta aba”.
              </Aviso>
            ) : null}
          </div>

          {partes.fora.length > 0 || partes.parados.length > 0 ? (
            <ForaDaAba fora={partes.fora} parados={partes.parados} podeMarcar={podeMarcar} lidoEm={lidoEm} />
          ) : null}

          <p className="mt-5 max-w-[80ch] text-[13px] text-muted-foreground">
            {dados?.desde ? `Todos os anúncios desde ${diaMesAno(dados.desde)}. ` : null}
            Temperatura e situação são as de agora.
          </p>
        </>
      )}
    </div>
  );
}

const CARTAO = 'rounded-[18px] border border-border bg-card';
/** Os botões da tela, no tamanho do protótipo: 44px, fácil de tocar no celular. */
const BOTAO = 'h-11 px-[18px] text-[15px] font-semibold';
const NAO_COPIOU = 'Não deu para copiar. Confira se o navegador deixa o CRM usar a área de transferência.';
/** O laranja da Imova: o que pede uma decisão. */
const LARANJA_FUNDO = 'bg-[var(--komune-100)]';
const LARANJA_TEXTO = 'text-[var(--komune-700)]';

/**
 * Se a tela está ao vivo, e quando a conta da Meta foi lida. `ligando` não mostra nada
 * (seria uma piscada em toda abertura); sem o socket, diz que confere a cada 20 s.
 */
function SeloAoVivo({ estado, lidoEm }: { estado: EstadoAoVivo; lidoEm: string | null }) {
  const lido = lidoEm ? ` · lido da Meta ${haQuantoCurto(lidoEm)}` : '';
  if (estado === 'ligando') return null;
  if (estado === 'sem_eco') {
    return (
      <span
        className="text-[13px] text-muted-foreground"
        title="A conexão ao vivo com o banco não subiu (rede ou proxy). A tela confere sozinha a cada 20 segundos."
      >
        atualiza a cada 20 s{lido}
      </span>
    );
  }
  return (
    <span
      className="flex items-center gap-1.5 text-[13px] whitespace-nowrap text-muted-foreground"
      title="Quem chega por um anúncio aparece aqui sozinho, sem recarregar. Temperatura e situação se atualizam a cada minuto."
    >
      <span
        aria-hidden="true"
        className="size-[7px] shrink-0 rounded-full bg-cliente-texto shadow-[0_0_0_3px_var(--cliente-fundo)] motion-safe:animate-pulse"
      />
      ao vivo{lido}
    </span>
  );
}

/**
 * A faixa "Devolver à Meta" (17/12/2026): se a chave está ligada, quantas visitas e
 * quantos fechamentos de quem veio por anúncio a Meta já recebeu, e o que pede gente
 * (a Meta recusou, ou algo passou de 7 dias sem sair).
 */
function FaixaDoDevolvido({ resumo }: { resumo: ConversoesDaMeta }) {
  const f = faixaDoDevolvido(resumo);
  return (
    <section
      aria-label="Devolver à Meta"
      className={cn(
        'mb-5 flex flex-col gap-1 rounded-[18px] border px-4 py-3.5 md:px-[22px]',
        f.tom === 'alerta'
          ? cn('border-transparent', LARANJA_FUNDO)
          : f.tom === 'ligado'
            ? 'border-border bg-card'
            : 'border-dashed border-border bg-muted/40',
      )}
    >
      <h2 className={cn('text-[15px] font-bold', f.tom === 'alerta' ? LARANJA_TEXTO : null)}>{f.titulo}</h2>
      <p className="max-w-[80ch] text-[15px] leading-relaxed text-muted-foreground">{f.texto}</p>
      {f.alerta ? <p className={cn('max-w-[80ch] text-[15px] font-semibold', LARANJA_TEXTO)}>{f.alerta}</p> : null}
    </section>
  );
}

function Numero({ n, texto, destaque = false }: { n: number; texto: string; destaque?: boolean }) {
  return (
    <div className={cn(CARTAO, 'px-[18px] py-3.5', destaque && LARANJA_FUNDO)}>
      <strong className="numerico block font-heading text-[26px] leading-[1.1] font-bold md:text-[34px]">
        {inteiro(n)}
      </strong>
      <span className={cn('text-sm', destaque ? LARANJA_TEXTO : 'text-muted-foreground')}>{texto}</span>
    </div>
  );
}

function Aviso({ children }: { children: ReactNode }) {
  return <p className={cn(CARTAO, 'px-5 py-6 text-[15px] text-muted-foreground md:px-[26px]')}>{children}</p>;
}

function Carregando() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando os anúncios">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(11em,1fr))] gap-2.5">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[86px] rounded-[18px]" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-[18px]" />
    </div>
  );
}

/**
 * Escolher se o anúncio aparece nesta aba, fica fora dela, ou volta para "Para decidir"
 * (o Desfazer). Só esta tela muda: conversas, leads, etiqueta e Relatórios ficam como
 * estão. O aviso diz o que mudou e traz o Desfazer, que devolve a escolha de antes.
 */
function useEscolha(a: AnuncioDaMetaComPessoas) {
  const cliente = useQueryClient();
  const nome = nomeDoAnuncio(a);
  const atualizar = () => void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
  return useMutation({
    mutationFn: (para: boolean) => escolherNaAbaDaMeta(a.id, para),
    onSuccess: (_, para) => {
      const antes = naAbaDoAnuncio(a);
      atualizar();
      toast.success(textoDaEscolha(nome, para, antes), {
        action: {
          label: 'Desfazer',
          onClick: () =>
            void escolherNaAbaDaMeta(a.id, antes).then(
              () => {
                atualizar();
                toast.success('Desfeito.');
              },
              (erro: unknown) => toast.error(mensagemDoErro(erro)),
            ),
        },
      });
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });
}

/** O que a Meta diz do anúncio, em pares rótulo e valor. Os que faltam não aparecem. */
function Ficha({ itens }: { itens: ReadonlyArray<{ rotulo: string; valor: ReactNode } | null | false> }) {
  const visiveis = itens.filter((i): i is { rotulo: string; valor: ReactNode } => Boolean(i));
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-4 gap-y-2 rounded-[10px] bg-muted/50 px-3 py-2.5 text-[15px]">
      {visiveis.map((i) => (
        <div key={i.rotulo} className="min-w-0">
          <dt className="text-[11.5px] font-semibold tracking-[0.05em] text-muted-foreground uppercase">{i.rotulo}</dt>
          <dd className="mt-0.5 [overflow-wrap:anywhere]">{i.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A região do público e a situação na Meta, quando a leitura da conta disse. */
function Selos({ a }: { a: AnuncioDaMetaComPessoas }) {
  const situacao = situacaoNaMeta(a.na_meta);
  if (!a.regiao && !situacao) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {a.regiao ? (
        <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[12px] font-semibold text-primary">
          {a.regiao}
        </span>
      ) : null}
      {situacao ? (
        <span
          className={cn(
            'rounded-full px-2.5 py-0.5 text-[12px] font-semibold',
            a.na_meta === 'ativo' ? 'bg-cliente-fundo text-cliente-texto' : 'bg-muted text-muted-foreground',
          )}
        >
          {situacao}
        </span>
      ) : null}
    </div>
  );
}

/** Os códigos dos imóveis do CRM, cada um com o link para a ficha. */
function CodigosDosImoveis({ imoveis }: { imoveis: readonly ImovelDoAnuncioDaMeta[] }) {
  if (imoveis.length === 0) return <span className="text-muted-foreground">Nenhum</span>;
  return (
    <span className="flex flex-wrap items-baseline gap-x-1.5 font-semibold">
      {imoveis.map((i, n) => (
        <span key={i.codigo}>
          {i.id ? (
            <Link
              href={`/anuncios/${i.id}`}
              title={i.titulo ?? undefined}
              className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {i.codigo}
            </Link>
          ) : (
            <span title={i.titulo ?? undefined}>{i.codigo}</span>
          )}
          {n < imoveis.length - 1 ? (
            <span aria-hidden="true" className="ml-1.5 font-normal text-muted-foreground">
              ·
            </span>
          ) : null}
        </span>
      ))}
    </span>
  );
}

/**
 * O que a tela diz do imóvel: lido do nome da campanha (verde), falta o código no nome
 * (amarelo, com o nome sugerido) ou, sem a leitura da Meta, falta o imóvel.
 */
function AvisoDoImovel({ a }: { a: AnuncioDaMetaComPessoas }) {
  const aviso = avisoDaCampanha(a);
  if (aviso?.tipo === 'lido') {
    const naIa = aviso.codigos.every((c) => a.imoveis.some((i) => i.codigo === c));
    return (
      <p className="rounded-[10px] bg-cliente-fundo px-3 py-2 text-[13px] text-cliente-texto">
        Imóvel lido do nome da campanha: <b>{aviso.codigos.join(' · ')}</b>.
        {naIa ? ' A IA já sabe de qual imóvel se trata.' : ''}
      </p>
    );
  }
  if (aviso?.tipo === 'sem_codigo') {
    return (
      <p className="rounded-[10px] bg-wpp-janela px-3 py-2 text-[13px] text-wpp-janela-texto">
        {aviso.sugestao
          ? `O nome da campanha não tem o código do imóvel. Renomeie na Meta para “${aviso.sugestao}”; até lá, valem os imóveis dados à mão.`
          : `O nome da campanha não tem o código do imóvel: a IA não sabe de qual imóvel se trata. Renomeie na Meta com o código (ex.: “${a.campanha?.trim()} · SA0012”) ou dê o imóvel à mão.`}
      </p>
    );
  }
  if (a.imoveis.length === 0) {
    return (
      <p className="rounded-[10px] bg-wpp-janela px-3 py-2 text-[13px] text-wpp-janela-texto">
        Sem imóvel do CRM: a IA lê só o título e o texto do anúncio para saber do que o cliente fala.
      </p>
    );
  }
  return null;
}

/** O número grande de pessoas do cartão. */
function Pessoas({ n }: { n: number }) {
  return (
    <div className="text-right">
      <strong className="numerico block font-heading text-[34px] leading-none font-extrabold md:text-[40px]">
        {inteiro(n)}
      </strong>
      <span className="text-sm text-muted-foreground">{plural(n, 'pessoa', 'pessoas')}</span>
    </div>
  );
}

function copiarNumeros(pessoas: readonly PessoaDoAnuncioDaMeta[]) {
  const numeros = quantosNumeros(pessoas);
  return copiarTexto(numerosParaCopiar(pessoas)).then(
    () =>
      toast.success(
        numeros === 1
          ? `Número copiado: ${telefoneDaPessoa(pessoas.find((p) => p.telefone)?.telefone)}`
          : `${contar(numeros, 'número copiado', 'números copiados')}, um por linha. É só colar na outra campanha.`,
      ),
    () => toast.error(NAO_COPIOU),
  );
}

function BotaoCopiarNumeros({ pessoas }: { pessoas: readonly PessoaDoAnuncioDaMeta[] }) {
  const numeros = quantosNumeros(pessoas);
  return (
    <Button variant="outline" className={BOTAO} disabled={numeros === 0} onClick={() => void copiarNumeros(pessoas)}>
      <Copy aria-hidden="true" className="size-4" />
      {numeros === 1 ? 'Copiar o número' : `Copiar os ${inteiro(numeros)} números`}
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Para decidir
// ---------------------------------------------------------------------------

function ParaDecidir({ anuncios, podeMarcar }: { anuncios: AnuncioDaMetaComPessoas[]; podeMarcar: boolean }) {
  return (
    <section
      aria-labelledby="anuncios-para-decidir"
      className={cn('mb-5 flex flex-col gap-2.5 rounded-[18px] p-3.5 md:p-4', LARANJA_FUNDO)}
    >
      <h2 id="anuncios-para-decidir" className={cn('text-base font-bold', LARANJA_TEXTO)}>
        Para decidir ({inteiro(anuncios.length)}) · ninguém escolheu ainda se aparecem nesta aba
      </h2>
      {podeMarcar ? null : (
        <p className="text-[13px] text-muted-foreground">Admin ou gestor escolhe se cada um aparece nesta aba.</p>
      )}
      {anuncios.map((a) => (
        <CartaoParaDecidir key={a.id} anuncio={a} podeMarcar={podeMarcar} />
      ))}
    </section>
  );
}

function CartaoParaDecidir({ anuncio: a, podeMarcar }: { anuncio: AnuncioDaMetaComPessoas; podeMarcar: boolean }) {
  const escolha = useEscolha(a);
  const nome = nomeDoAnuncio(a);
  const aviso = avisoDaCampanha(a);
  const idTitulo = `decidir-${a.id}`;
  const imovel =
    aviso?.tipo === 'lido' ? (
      `${aviso.codigos.join(' · ')} (lido do nome)`
    ) : a.imoveis.length > 0 ? (
      <CodigosDosImoveis imoveis={a.imoveis} />
    ) : a.campanha ? (
      'Sem código no nome da campanha'
    ) : (
      'Nenhum'
    );

  return (
    <article
      aria-labelledby={idTitulo}
      className="flex flex-col gap-2.5 rounded-[14px] border-[1.5px] border-dashed border-[var(--komune-300)] bg-card p-3.5"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <div className="min-w-0 flex-[1_1_300px]">
          <h3 id={idTitulo} className="text-base font-bold [overflow-wrap:anywhere]">
            {nome}
          </h3>
          <p className={cn('text-[13.5px] font-semibold', LARANJA_TEXTO)}>{porqueDecidir(a)}</p>
        </div>
        {podeMarcar ? (
          <div className="flex flex-wrap gap-2">
            <Button className={BOTAO} disabled={escolha.isPending} onClick={() => escolha.mutate(true)}>
              Deixar nesta aba
            </Button>
            <Button
              variant="outline"
              className={BOTAO}
              disabled={escolha.isPending}
              onClick={() => escolha.mutate(false)}
            >
              Tirar desta aba
            </Button>
          </div>
        ) : null}
      </div>
      <Ficha
        itens={[
          a.regiao ? { rotulo: 'Região', valor: a.regiao } : null,
          a.campanha ? { rotulo: 'Campanha', valor: a.campanha } : null,
          !a.campanha && a.titulo && a.titulo !== nome ? { rotulo: 'Título', valor: `“${a.titulo}”` } : null,
          { rotulo: 'Código', valor: <span className="numerico">{a.id}</span> },
          { rotulo: 'Imóvel', valor: imovel },
          { rotulo: 'Trouxe', valor: quemTrouxe(a.pessoas) },
        ]}
      />
    </article>
  );
}

// ---------------------------------------------------------------------------
// Nesta aba
// ---------------------------------------------------------------------------

function CartaoDoAnuncio({
  anuncio: a,
  podeMarcar,
  imoveisDoCrm,
  devolvido,
}: {
  anuncio: AnuncioDaMetaComPessoas;
  podeMarcar: boolean;
  imoveisDoCrm: readonly ImovelParaEscolher[];
  devolvido?: ConversoesDoAnuncio;
}) {
  const [nomeando, setNomeando] = useState(false);
  const [tirando, setTirando] = useState(false);
  const cliente = useQueryClient();
  const escolha = useEscolha(a);
  const tirar = useMutation({
    mutationFn: () => tirarAnuncioDaMeta(a.id),
    onSuccess: () => {
      toast.success('Cartão apagado.');
      setTirando(false);
      void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      void cliente.invalidateQueries({ queryKey: ['relatorios', 'origem'] });
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });

  const nome = nomeDoAnuncio(a);
  const n = a.pessoas.length;
  const textoDevolvido = devolvidoDoAnuncio(devolvido);
  const idTitulo = `anuncio-da-meta-${a.id}`;
  const idChave = `na-aba-${a.id}`;

  return (
    <article aria-labelledby={idTitulo} className={cn(CARTAO, 'flex flex-col gap-3 px-4 py-5 md:px-[22px]')}>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-1">
          <Selos a={a} />
          <h2 id={idTitulo} className="font-heading text-[21px] leading-[1.2] font-bold [overflow-wrap:anywhere]">
            {nome}
          </h2>
          {(a.titulo && a.titulo !== nome) || a.link ? (
            <p className="flex flex-wrap items-baseline gap-x-3 text-[15px]">
              {a.titulo && a.titulo !== nome ? <span className="font-semibold">“{a.titulo}”</span> : null}
              {a.link ? (
                <a
                  href={a.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Ver o anúncio
                </a>
              ) : null}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-4">
          <Pessoas n={n} />
          {podeMarcar ? (
            <div className="flex items-center">
              <label htmlFor={idChave} className="cursor-pointer text-[13px] font-semibold text-primary">
                Nesta aba
              </label>
              <Chave
                id={idChave}
                ligada
                desabilitada={escolha.isPending}
                aoMudar={(v) => {
                  if (!v) escolha.mutate(false);
                }}
              />
            </div>
          ) : null}
        </div>
      </div>

      <Ficha
        itens={[
          a.campanha ? { rotulo: 'Campanha', valor: a.campanha } : null,
          a.conjunto ? { rotulo: 'Conjunto', valor: a.conjunto } : null,
          { rotulo: 'Código', valor: <span className="numerico">{a.id}</span> },
          { rotulo: 'Imóveis do CRM', valor: <CodigosDosImoveis imoveis={a.imoveis} /> },
          textoDevolvido ? { rotulo: 'Devolvido à Meta', valor: textoDevolvido } : null,
        ]}
      />
      <AvisoDoImovel a={a} />

      {n === 0 ? (
        <p className="rounded-xl bg-muted/50 px-3.5 py-3 text-[15px] text-muted-foreground">
          {a.na_meta === 'ativo'
            ? 'Ninguém chegou ainda por este anúncio. Vale ver no Gerenciador se ele está sendo entregue.'
            : 'Ninguém chegou ainda. A 1ª pessoa entra aqui sozinha, com nome e número.'}
        </p>
      ) : (
        <div>
          <TabelaDasPessoas pessoas={a.pessoas} />
          <ListaDasPessoas pessoas={a.pessoas} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        {n > 0 ? <BotaoCopiarNumeros pessoas={a.pessoas} /> : null}
        {podeMarcar ? (
          <Button
            variant="outline"
            className={BOTAO}
            aria-expanded={nomeando}
            onClick={() => setNomeando((v) => !v)}
          >
            {a.nome || a.imoveis.length > 0 ? 'Mudar nome e imóvel' : 'Dar nome e imóvel'}
          </Button>
        ) : null}
        {/* Posto à mão e sem ninguém: desfazer o código digitado errado. */}
        {podeMarcar && n === 0 && !a.lido_da_meta_em ? (
          <Button variant="outline" className={BOTAO} onClick={() => setTirando(true)}>
            Apagar o cartão
          </Button>
        ) : null}
      </div>

      {nomeando ? (
        <FormularioDoAnuncio anuncio={a} imoveisDoCrm={imoveisDoCrm} aoFechar={() => setNomeando(false)} />
      ) : null}

      <DialogoExcluir
        aberto={tirando}
        aoFechar={() => setTirando(false)}
        titulo="Apagar o cartão do anúncio"
        descricao={
          <>
            <p>
              O cartão “{nome}” (código {a.id}) sai da tela, com o nome e o imóvel que vocês deram. Ninguém chegou por
              ele, então nenhuma conversa muda.
            </p>
            <p>
              Serve para o código digitado errado. Se alguém tocar nesse anúncio depois, o cartão volta sozinho, sem o
              nome: aí é só dar de novo.
            </p>
          </>
        }
        rotuloConfirmar="Apagar o cartão"
        ocupado={tirar.isPending}
        aoConfirmar={() => tirar.mutate()}
      />
    </article>
  );
}

// ---------------------------------------------------------------------------
// Fora desta aba
// ---------------------------------------------------------------------------

function ForaDaAba({
  fora,
  parados,
  podeMarcar,
  lidoEm,
}: {
  fora: AnuncioDaMetaComPessoas[];
  parados: AnuncioDaMetaComPessoas[];
  podeMarcar: boolean;
  lidoEm: string | null;
}) {
  const desativados = parados.filter((a) => a.na_meta === 'desativado');
  const rascunhos = parados.filter((a) => a.na_meta === 'rascunho');
  const nomeParado = (a: AnuncioDaMetaComPessoas) => a.conjunto?.trim() || nomeDoAnuncio(a);
  return (
    <section aria-labelledby="anuncios-fora-da-aba" className={cn(CARTAO, 'mt-5 flex flex-col gap-2.5 px-4 py-4 md:px-[18px]')}>
      <h2 id="anuncios-fora-da-aba" className="text-base font-bold">
        Fora desta aba ({inteiro(fora.length)})
      </h2>
      <p className="text-[13px] text-muted-foreground">
        Estes só não aparecem aqui. As conversas e os leads de quem chegou por eles continuam no CRM.
      </p>
      {fora.map((a) => (
        <LinhaForaDaAba key={a.id} anuncio={a} podeMarcar={podeMarcar} lidoEm={lidoEm} />
      ))}
      {parados.length > 0 ? (
        <p className="text-[13px] text-muted-foreground">
          {desativados.length > 0 ? (
            <>
              <b className="text-foreground">Desativados na Meta ({inteiro(desativados.length)}):</b>{' '}
              {desativados.map(nomeParado).join('; ')}.{' '}
            </>
          ) : null}
          {rascunhos.length > 0 ? (
            <>
              <b className="text-foreground">{rascunhos.length === 1 ? 'Rascunho:' : `Rascunhos (${rascunhos.length}):`}</b>{' '}
              {rascunhos.map(nomeParado).join('; ')}, {rascunhos.length === 1 ? 'entra' : 'entram'} quando for publicado.
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}

function LinhaForaDaAba({
  anuncio: a,
  podeMarcar,
  lidoEm,
}: {
  anuncio: AnuncioDaMetaComPessoas;
  podeMarcar: boolean;
  lidoEm: string | null;
}) {
  const escolha = useEscolha(a);
  const n = a.pessoas.length;
  const partes = [
    a.regiao,
    n === 0 ? 'ninguém chegou' : contar(n, 'pessoa', 'pessoas'),
    // Fora sem ninguém mexer na chave: a marca "não é da Imova" dos Relatórios.
    a.da_imova === false
      ? 'marcado como “não é da Imova” em Relatórios'
      : a.na_aba_em
        ? `fora desta aba desde ${diaMes(a.na_aba_em)}`
        : null,
    // Com a leitura da Meta ligada, o anúncio que ela não viu é de outra conta.
    lidoEm && !a.lido_da_meta_em ? 'não está na conta da Imova na Meta' : null,
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-muted/50 px-3 py-2.5">
      <div className="min-w-0 flex-[1_1_280px]">
        <div className="font-semibold [overflow-wrap:anywhere]">{nomeDoAnuncio(a)}</div>
        <div className="text-[13px] text-muted-foreground">{partes.join(' · ')}</div>
      </div>
      {podeMarcar ? (
        <Button
          variant="outline"
          className={cn(BOTAO, 'border-primary text-primary')}
          disabled={escolha.isPending}
          onClick={() => escolha.mutate(true)}
        >
          Voltar para a aba
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Dar nome e imóvel ao anúncio (admin e gestor, 08/12/2026). A Meta não manda o nome do
 * Gerenciador, e os anúncios de Natal, João Pessoa e Pipa chegam com o mesmo título: o
 * nome é o que a equipe usa para separar, e vira a etiqueta da conversa. O imóvel é o
 * que a IA lê.
 *
 * Sem `anuncio`, é o "Adicionar anúncio": o mesmo formulário com o código do anúncio na
 * frente, para o cartão estar na tela antes da 1ª pessoa. Aí o nome é obrigatório.
 */
function FormularioDoAnuncio({
  anuncio: a,
  imoveisDoCrm,
  aoFechar,
}: {
  anuncio: AnuncioDaMetaComPessoas | null;
  imoveisDoCrm: readonly ImovelParaEscolher[];
  aoFechar: () => void;
}) {
  const cliente = useQueryClient();
  const novo = a === null;
  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState(a?.nome ?? '');
  const [escolhidos, setEscolhidos] = useState<readonly string[]>(a?.imoveis.map((i) => i.codigo) ?? []);
  const [busca, setBusca] = useState('');
  const lista = imoveisParaEscolher(imoveisDoCrm, escolhidos, busca);
  const codigoValido = codigoDoAnuncio(codigo);
  const codigoErrado = codigo.trim() !== '' && codigoValido === null;
  const falta = novo && (codigoValido === null || nome.trim() === '');
  const salvar = useMutation({
    mutationFn: async () => {
      if (a) {
        await nomearAnuncioDaMeta(a.id, nome, escolhidos);
        return 'Anúncio salvo. A etiqueta e a IA já usam o nome e o imóvel.';
      }
      const r = await adicionarAnuncioDaMeta(codigoValido ?? codigo, nome, escolhidos);
      return r.ja_existia
        ? 'Esse anúncio já estava na tela: o nome e o imóvel foram trocados.'
        : 'Anúncio adicionado. Quem tocar nele aparece neste cartão, já com a etiqueta.';
    },
    onSuccess: (texto) => {
      toast.success(texto);
      void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      void cliente.invalidateQueries({ queryKey: ['conversas', 'anuncios-da-meta'] });
      void cliente.invalidateQueries({ queryKey: ['relatorios', 'origem'] });
      aoFechar();
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });
  const marcar = (imovel: string, sim: boolean) =>
    setEscolhidos((atual) => (sim ? [...atual, imovel] : atual.filter((c) => c !== imovel)));
  const base = a?.id ?? 'novo';
  const idCodigo = `codigo-${base}`;
  const idAjudaCodigo = `ajuda-codigo-${base}`;
  const idNome = `nome-${base}`;
  const idBusca = `busca-${base}`;

  return (
    <form
      aria-label={novo ? 'Adicionar anúncio' : `Nome e imóvel de ${a.nome ?? a.titulo ?? a.id}`}
      className={cn(
        'mb-2 grid gap-4 rounded-[14px] border border-border p-4 md:grid-cols-2 md:p-5',
        novo ? 'mt-4 bg-card' : 'mt-3 bg-muted/40',
      )}
      onSubmit={(e) => {
        e.preventDefault();
        if (!falta) salvar.mutate();
      }}
    >
      {novo ? (
        <div className="md:col-span-2">
          <h2 className="font-heading text-[19px] leading-[1.2] font-bold">Adicionar anúncio</h2>
          <p className="mt-1 max-w-[80ch] text-sm text-muted-foreground">
            Para o anúncio estar aqui antes da 1ª pessoa, com a região no nome. Quando alguém tocar nele, a Meta manda
            o mesmo código, e a pessoa entra neste cartão.
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {novo ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={idCodigo} className="text-sm font-semibold">
              Código do anúncio
            </label>
            <Input
              id={idCodigo}
              value={codigo}
              inputMode="numeric"
              autoComplete="off"
              maxLength={40}
              placeholder="Só números"
              aria-invalid={codigoErrado}
              aria-describedby={idAjudaCodigo}
              onChange={(e) => setCodigo(e.target.value)}
              className="numerico h-11 text-[15px]"
            />
            <p
              id={idAjudaCodigo}
              className={cn('text-[13px]', codigoErrado ? 'text-quente-texto' : 'text-muted-foreground')}
            >
              {codigoErrado
                ? 'O código é só de números, como aparece no Gerenciador.'
                : 'É o “ID do anúncio” do Gerenciador de Anúncios da Meta. É ele que a Meta manda quando alguém toca no anúncio.'}
            </p>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={idNome} className="text-sm font-semibold">
            Nome do anúncio
          </label>
          <Input
            id={idNome}
            value={nome}
            maxLength={80}
            required={novo}
            placeholder="Ex.: Pipa · público de Natal"
            onChange={(e) => setNome(e.target.value)}
            className="h-11 text-[15px]"
          />
          <p className="text-[13px] text-muted-foreground">
            {novo
              ? 'Com a região do público, para a equipe e a IA saberem de qual anúncio a pessoa veio.'
              : 'O nome que vocês deram no Gerenciador da Meta (o lugar do imóvel e o público).'}{' '}
            Na conversa, a etiqueta fica “Anúncio Meta · {nome.trim() || a?.titulo || '…'}”.
          </p>
        </div>
      </div>

      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-semibold">Imóvel do CRM</legend>
        <label htmlFor={idBusca} className="sr-only">
          Buscar imóvel pelo código ou pelo título
        </label>
        <Input
          id={idBusca}
          value={busca}
          placeholder="Buscar pelo código ou pelo título"
          onChange={(e) => setBusca(e.target.value)}
          className="h-11 text-[15px]"
        />
        <ul className="max-h-56 overflow-y-auto rounded-[10px] border border-border bg-card">
          {lista.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted-foreground">Nenhum imóvel com esse código ou título.</li>
          ) : (
            lista.map((i) => {
              const marcado = escolhidos.includes(i.codigo);
              return (
                <li key={i.codigo} className="border-b border-border last:border-b-0">
                  <label className="flex min-h-11 cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-muted">
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={(e) => marcar(i.codigo, e.target.checked)}
                      className="mt-1 size-4 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 text-sm">
                      <span className="font-semibold">{i.codigo}</span>
                      {i.no_ar ? null : <span className="ml-1.5 text-[12px] text-muted-foreground">fora do ar</span>}
                      {i.titulo ? <span className="block text-muted-foreground">{i.titulo}</span> : null}
                    </span>
                  </label>
                </li>
              );
            })
          )}
        </ul>
        <p className="text-[13px] text-muted-foreground">
          A IA passa a saber que quem chega por este anúncio fala {escolhidos.length > 1 ? 'destes imóveis' : 'deste imóvel'}.
        </p>
      </fieldset>

      <div className="flex flex-wrap gap-2.5 md:col-span-2">
        <Button type="submit" className={BOTAO} disabled={salvar.isPending || falta}>
          {salvar.isPending ? 'Salvando…' : novo ? 'Adicionar' : 'Salvar'}
        </Button>
        <Button type="button" variant="outline" className={BOTAO} onClick={aoFechar} disabled={salvar.isPending}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

/**
 * Quem chamou pelo vídeo publicado do anúncio, e não pelo anúncio pago: com o link do reel
 * (08/12/2026, o Janio) ou tocando em "Enviar mensagem" na publicação do vídeo (08/12/2026,
 * o dono, às 12h34). O mesmo vídeo está em mais de um anúncio: a pessoa fica aqui, e não no
 * cartão de um anúncio, porque não dá para saber de qual público veio.
 */
function CartaoDoVideo({ video: v }: { video: VideoDoAnuncioDaMeta }) {
  const n = v.pessoas.length;
  const idTitulo = `video-da-meta-${v.video}`;
  const primeira = diaMes(v.primeira_em);
  const ultima = diaMes(v.ultima_em);

  return (
    <article
      aria-labelledby={idTitulo}
      className={cn(CARTAO, 'flex flex-col gap-3 border-[1.5px] border-dashed px-4 py-5 md:px-[22px]')}
    >
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-1">
          <h2 id={idTitulo} className="font-heading text-[21px] leading-[1.2] font-bold">
            Pelo vídeo do anúncio{v.nome ? ` · ${v.nome}` : ''}
          </h2>
          <p className="max-w-[80ch] text-[15px] text-muted-foreground">
            Chamaram pelo vídeo publicado{v.titulo ? ` (“${v.titulo}”)` : ''}, com o link dele ou tocando na
            publicação, e não no anúncio pago.{' '}
            {v.anuncios > 1
              ? `O mesmo vídeo está em ${inteiro(v.anuncios)} anúncios, então não dá para saber de qual público vieram.`
              : 'Esse caminho não traz o código do clique.'}
          </p>
        </div>
        <Pessoas n={n} />
      </div>

      <Ficha
        itens={[
          { rotulo: 'Etiqueta na conversa', valor: etiquetaDoVideo(v) },
          { rotulo: 'Chegaram', valor: primeira === ultima ? `em ${primeira}` : `de ${primeira} a ${ultima}` },
          { rotulo: 'Imóveis do CRM', valor: <CodigosDosImoveis imoveis={v.imoveis} /> },
        ]}
      />

      <div>
        <TabelaDasPessoas pessoas={v.pessoas} />
        <ListaDasPessoas pessoas={v.pessoas} />
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <BotaoCopiarNumeros pessoas={v.pessoas} />
      </div>
    </article>
  );
}

const TH = 'border-b border-border px-2.5 py-2 text-left text-[13px] font-semibold whitespace-nowrap text-muted-foreground';
const TD = 'border-b border-border px-2.5 py-2 align-middle';

/** O número inteiro, com o botão de copiar só ele. */
function NumeroDoWhatsApp({ p }: { p: PessoaDoAnuncioDaMeta }) {
  const numero = telefoneDaPessoa(p.telefone);
  if (!p.telefone) return <span className="text-muted-foreground">{numero}</span>;
  const copiar = () =>
    copiarTexto(p.telefone ?? '').then(
      () => toast.success(`Número copiado: ${numero}`),
      () => toast.error(NAO_COPIOU),
    );
  return (
    <span className="inline-flex items-center gap-0.5">
      <span className="numerico whitespace-nowrap">{numero}</span>
      <button
        type="button"
        aria-label={`Copiar o número de ${p.nome ?? 'quem não tem nome'}`}
        title="Copiar o número"
        onClick={() => void copiar()}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Copy aria-hidden="true" className="size-4" />
      </button>
    </span>
  );
}

/** No computador: uma linha por pessoa. */
function TabelaDasPessoas({ pessoas }: { pessoas: readonly PessoaDoAnuncioDaMeta[] }) {
  return (
    <div className="hidden overflow-x-auto sm:block">
      <table className="w-full border-collapse text-[15px]">
        <thead>
          <tr>
            <th scope="col" className={TH}>Nome</th>
            <th scope="col" className={TH}>WhatsApp</th>
            <th scope="col" className={TH}>Chegou em</th>
            <th scope="col" className={TH}>Temperatura</th>
            <th scope="col" className={TH}>Situação</th>
            <th scope="col" className={TH}>Quem atende</th>
            <th scope="col" className={TH}>
              <span className="sr-only">Conversa</span>
            </th>
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>*]:border-b-0">
          {pessoas.map((p) => (
            <tr key={p.conversation_id}>
              <th scope="row" className={cn(TD, 'text-left font-semibold')}>
                {p.nome ?? 'Sem nome'}
              </th>
              <td className={TD}>
                <NumeroDoWhatsApp p={p} />
              </td>
              <td className={cn(TD, 'numerico whitespace-nowrap')}>
                <Chegada p={p} />
              </td>
              <td className={TD}>
                <Temperatura p={p} />
              </td>
              <td className={TD}>{situacaoDaPessoa(p)}</td>
              <td className={TD}>{quemAtende(p.responsavel)}</td>
              <td className={cn(TD, 'text-right')}>
                <AbrirConversa p={p} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** No celular: a tabela vira uma ficha por pessoa, com o rótulo de cada dado. */
function ListaDasPessoas({ pessoas }: { pessoas: readonly PessoaDoAnuncioDaMeta[] }) {
  return (
    <ul className="flex flex-col text-[15px] sm:hidden">
      {pessoas.map((p) => (
        <li key={p.conversation_id} className="grid border-b border-border py-2.5 last:border-b-0">
          <Rotulado rotulo="Nome">
            <span className="font-semibold [overflow-wrap:anywhere]">{p.nome ?? 'Sem nome'}</span>
          </Rotulado>
          <Rotulado rotulo="WhatsApp">
            <NumeroDoWhatsApp p={p} />
          </Rotulado>
          <Rotulado rotulo="Chegou em">
            <span className="numerico">
              <Chegada p={p} />
            </span>
          </Rotulado>
          <Rotulado rotulo="Temperatura">
            <Temperatura p={p} />
          </Rotulado>
          <Rotulado rotulo="Situação">{situacaoDaPessoa(p)}</Rotulado>
          <Rotulado rotulo="Quem atende">{quemAtende(p.responsavel)}</Rotulado>
          <div className="pt-1.5">
            <AbrirConversa p={p} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Rotulado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 py-[3px]">
      <span className="shrink-0 text-[13px] text-muted-foreground">{rotulo}</span>
      <span className="min-w-0 text-right">{children}</span>
    </div>
  );
}

function Chegada({ p }: { p: PessoaDoAnuncioDaMeta }) {
  return (
    <>
      {diaMes(p.chegou_em)} · {horaEmNatal(p.chegou_em)}
      {p.cliques > 1 ? (
        <span className="block text-[13px] text-muted-foreground">
          tocou {inteiro(p.cliques)} vezes{p.voltou_em ? `, a última em ${diaMes(p.voltou_em)}` : ''}
        </span>
      ) : null}
    </>
  );
}

function Temperatura({ p }: { p: PessoaDoAnuncioDaMeta }) {
  if (p.temperatura === null) return <span className="text-[13px] text-muted-foreground">sem temperatura</span>;
  if (p.temperatura === 'fora') return <span className="text-[13px] text-muted-foreground">fora do Funil</span>;
  const motivo = motivoDaTemperatura(p.motivos);
  return (
    <span className="inline-flex flex-col items-end sm:items-start">
      <ChipTemperatura temperatura={p.temperatura} className="rounded-full px-2.5 text-[13px] font-semibold" />
      {motivo ? <span className="text-[13px] text-muted-foreground">{motivo}</span> : null}
    </span>
  );
}

function AbrirConversa({ p }: { p: PessoaDoAnuncioDaMeta }) {
  return (
    <Link
      href={linkDaConversa(p.organization_id, p.conversation_id)}
      className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-sm font-semibold whitespace-nowrap transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      Abrir conversa
    </Link>
  );
}

/**
 * Copia para a área de transferência. Sem a API do navegador (página fora de https, ou
 * permissão negada), tenta o jeito antigo, por um campo escondido, como no protótipo.
 */
function copiarTexto(texto: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(texto).catch(() => copiarPeloCampo(texto));
  }
  return copiarPeloCampo(texto);
}

function copiarPeloCampo(texto: string): Promise<void> {
  const campo = document.createElement('textarea');
  campo.value = texto;
  campo.setAttribute('readonly', '');
  campo.style.position = 'fixed';
  campo.style.opacity = '0';
  document.body.appendChild(campo);
  campo.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  campo.remove();
  return ok ? Promise.resolve() : Promise.reject(new Error('não copiou'));
}
