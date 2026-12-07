'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ChipTemperatura, definicaoTemperatura } from '@/components/temperatura';
import { mensagemDoErro } from '@/components/relatorios/dados';
import { linkDaConversa } from '@/components/relatorios/dados-imova';
import {
  carregarAnunciosDaMeta,
  marcarAnuncioDaMeta,
  type AnuncioDaMetaComPessoas,
  type PessoaDoAnuncioDaMeta,
} from '@/components/relatorios/dados-vende';
import { contar, diaMes, diaMesAno, horaEmNatal, inteiro, plural } from '@/components/relatorios/formatos-vende';

import { useAnunciosAoVivo, type EstadoAoVivo } from './ao-vivo';
import {
  legendaDasTemperaturas,
  motivoDaTemperatura,
  numerosParaCopiar,
  quantosNumeros,
  quemAtende,
  situacaoDaPessoa,
  telefoneDaPessoa,
  temperaturasDoAnuncio,
} from './formatos';

/**
 * Anúncios da Meta (07/12/2026), o "pixel" da Imova, numa tela só dela (pedido do dono:
 * "uma tela dedicada", no desenho do protótipo aprovado). Cada anúncio patrocinado que
 * trouxe gente pelo WhatsApp vira um cartão, com quem veio por ele: nome, número inteiro
 * (para levar a outra campanha), quando chegou, temperatura do Funil, situação e quem
 * atende. O anúncio entra sozinho na primeira pessoa (gatilho no banco).
 *
 * Lê `relatorio_imova_anuncios_da_meta()`: todos desde o começo, sem período, porque é a
 * lista de quem veio e não uma conta do período. A chave fica sob `relatorios`: marcar o
 * anúncio na aba Origem e interesse também atualiza esta tela, e o contrário.
 */

export const CHAVE_DOS_ANUNCIOS_DA_META = ['relatorios', 'anuncios-da-meta'] as const;

export function TelaAnunciosDaMeta() {
  const consulta = useQuery({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META, queryFn: carregarAnunciosDaMeta });
  const dados = consulta.data;
  const anuncios = useMemo(() => dados?.anuncios ?? [], [dados]);
  const conversasNaTela = useMemo(
    () => new Set(anuncios.flatMap((a) => a.pessoas.map((p) => p.conversation_id))),
    [anuncios],
  );
  const aoVivo = useAnunciosAoVivo(CHAVE_DOS_ANUNCIOS_DA_META, conversasNaTela);

  return (
    <div className="flex w-full max-w-6xl flex-col">
      <header className="mb-5">
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="font-heading text-[30px] leading-[1.05] font-bold tracking-[-0.02em] text-balance md:text-[42px]">
            Anúncios da Meta
          </h1>
          <SeloAoVivo estado={aoVivo} />
        </div>
        <p className="max-w-[68ch] text-base leading-relaxed text-muted-foreground">
          Quem chamou no WhatsApp tocando em cada anúncio patrocinado, com nome e número. Cada anúncio novo entra aqui
          sozinho quando a primeira pessoa chega por ele.
        </p>
      </header>

      {consulta.isPending ? (
        <Carregando />
      ) : consulta.isError ? (
        <Aviso>{mensagemDoErro(consulta.error)}</Aviso>
      ) : anuncios.length === 0 ? (
        <Aviso>
          Nenhum anúncio da Meta trouxe gente ainda. Quando a primeira pessoa chamar no WhatsApp por um anúncio, ele
          aparece aqui sozinho, com o nome e o número dela.
        </Aviso>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(10em,1fr))] gap-2.5">
            <Numero
              n={dados?.kpis.anuncios ?? 0}
              texto={plural(dados?.kpis.anuncios ?? 0, 'anúncio trouxe gente', 'anúncios trouxeram gente')}
            />
            <Numero
              n={dados?.kpis.pessoas ?? 0}
              texto={plural(dados?.kpis.pessoas ?? 0, 'pessoa chegou por anúncio', 'pessoas chegaram por anúncio')}
            />
            <Numero
              n={dados?.kpis.da_imova ?? 0}
              texto={plural(dados?.kpis.da_imova ?? 0, 'anúncio é da Imova', 'anúncios são da Imova')}
            />
          </div>

          <div className="flex flex-col gap-4">
            {anuncios.map((a) => (
              <CartaoDoAnuncio key={a.id} anuncio={a} podeMarcar={Boolean(dados?.pode_marcar)} />
            ))}
          </div>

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

/**
 * Se a tela está ao vivo. `ligando` não mostra nada (seria uma piscada em toda abertura);
 * sem o socket, diz que confere a cada 20 s. O desenho é o do "ao vivo" de Conversas.
 */
function SeloAoVivo({ estado }: { estado: EstadoAoVivo }) {
  if (estado === 'ligando') return null;
  if (estado === 'sem_eco') {
    return (
      <span
        className="text-[13px] text-muted-foreground"
        title="A conexão ao vivo com o banco não subiu (rede ou proxy). A tela confere sozinha a cada 20 segundos."
      >
        atualiza a cada 20 s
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
      ao vivo
    </span>
  );
}

function Numero({ n, texto }: { n: number; texto: string }) {
  return (
    <div className={cn(CARTAO, 'px-[18px] py-3.5')}>
      <strong className="numerico block font-heading text-[26px] leading-[1.1] font-bold md:text-[34px]">
        {inteiro(n)}
      </strong>
      <span className="text-sm text-muted-foreground">{texto}</span>
    </div>
  );
}

function Aviso({ children }: { children: ReactNode }) {
  return <p className={cn(CARTAO, 'px-5 py-6 text-[15px] text-muted-foreground md:px-[26px]')}>{children}</p>;
}

function Carregando() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando os anúncios">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(10em,1fr))] gap-2.5">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[86px] rounded-[18px]" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-[18px]" />
    </div>
  );
}

function CartaoDoAnuncio({ anuncio: a, podeMarcar }: { anuncio: AnuncioDaMetaComPessoas; podeMarcar: boolean }) {
  const [aberto, setAberto] = useState(true);
  const cliente = useQueryClient();
  const marcar = useMutation({
    mutationFn: (daImova: boolean) => marcarAnuncioDaMeta(a.id, daImova),
    onSuccess: (_, daImova) => {
      toast.success(daImova ? 'Anúncio marcado como da Imova' : 'Anúncio marcado como de fora');
      void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      void cliente.invalidateQueries({ queryKey: ['relatorios', 'origem'] });
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });

  const n = a.pessoas.length;
  const numeros = quantosNumeros(a.pessoas);
  const fatias = temperaturasDoAnuncio(a);
  const listaId = `anuncio-da-meta-${a.id}`;
  const primeira = diaMes(a.primeira_em);
  const ultima = diaMes(a.ultima_em);

  const copiar = () =>
    copiarTexto(numerosParaCopiar(a.pessoas)).then(
      () =>
        toast.success(
          `${contar(numeros, 'número copiado', 'números copiados')}, um por linha. É só colar na outra campanha.`,
        ),
      () => toast.error('Não deu para copiar. Confira se o navegador deixa o CRM usar a área de transferência.'),
    );

  return (
    <article className={cn(CARTAO, 'px-4 py-5 md:px-[26px]')}>
      <div className="grid items-start gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h2 className="mb-1.5 font-heading text-[21px] leading-[1.2] font-bold">
            “{a.titulo ?? 'Anúncio sem título'}”
            <SeloDoAnuncio daImova={a.da_imova} />
          </h2>
          {a.corpo ? (
            <p className="mb-2 line-clamp-2 max-w-[80ch] text-[15px] text-muted-foreground">{a.corpo}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1 text-sm text-muted-foreground">
            <span>
              Código <span className="numerico [overflow-wrap:anywhere]">{a.id}</span>
            </span>
            <span>
              1ª pessoa em {primeira}
              {ultima !== primeira ? ` · última em ${ultima}` : ''}
            </span>
            {a.link ? (
              <a
                href={a.link}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Ver o anúncio
              </a>
            ) : null}
          </div>
        </div>

        <div className="sm:text-right">
          <strong className="numerico block font-heading text-[34px] leading-none font-extrabold md:text-[46px]">
            {inteiro(n)}
          </strong>
          <span className="text-sm text-muted-foreground">{plural(n, 'pessoa', 'pessoas')}</span>
          <div className="mt-2.5 mb-1 flex h-2 min-w-[150px] overflow-hidden rounded-full bg-muted" aria-hidden="true">
            {fatias.map((f) => (
              <i
                key={f.temperatura}
                className="block h-full"
                style={{ width: `${(f.n / n) * 100}%`, backgroundColor: definicaoTemperatura(f.temperatura).cor }}
              />
            ))}
          </div>
          <span className="text-[13px] whitespace-nowrap text-muted-foreground">{legendaDasTemperaturas(fatias)}</span>
        </div>
      </div>

      <div className="mt-4 mb-1 flex flex-wrap items-center gap-2.5">
        <Button className={BOTAO} disabled={numeros === 0} onClick={() => void copiar()}>
          {numeros === 1 ? 'Copiar o número' : `Copiar os ${inteiro(numeros)} números`}
        </Button>
        <Button
          variant="outline"
          className={BOTAO}
          aria-expanded={aberto}
          aria-controls={listaId}
          onClick={() => setAberto((v) => !v)}
        >
          {aberto ? 'Esconder as pessoas' : n === 1 ? 'Ver a pessoa' : `Ver as ${inteiro(n)} pessoas`}
        </Button>
        {podeMarcar
          ? [true, false]
              .filter((daImova) => a.da_imova !== daImova)
              .map((daImova) => (
                <Button
                  key={String(daImova)}
                  variant="outline"
                  className={BOTAO}
                  disabled={marcar.isPending}
                  onClick={() => marcar.mutate(daImova)}
                >
                  {daImova ? 'É da Imova' : 'Não é da Imova'}
                </Button>
              ))
          : null}
      </div>

      <div id={listaId} hidden={!aberto}>
        <TabelaDasPessoas pessoas={a.pessoas} />
        <ListaDasPessoas pessoas={a.pessoas} />
      </div>
    </article>
  );
}

/** Os botões do cartão, no tamanho do protótipo: pílula de 44px, fácil de tocar no celular. */
const BOTAO = 'h-11 px-[18px] text-[15px] font-semibold';

function SeloDoAnuncio({ daImova }: { daImova: boolean | null }) {
  if (daImova === null) return null;
  return (
    <span
      className={cn(
        'ml-1.5 inline-block rounded-full px-2.5 py-0.5 align-[2px] font-sans text-[13px] font-semibold whitespace-nowrap',
        daImova ? 'bg-primary/15 text-primary' : 'bg-quente-fundo text-quente-texto',
      )}
    >
      {daImova ? 'da Imova' : 'não é da Imova'}
    </span>
  );
}

const TH = 'border-b border-border px-2.5 py-2 text-left text-[13px] font-semibold whitespace-nowrap text-muted-foreground';
const TD = 'border-b border-border px-2.5 py-2.5 align-middle';

/** No computador: uma linha por pessoa. */
function TabelaDasPessoas({ pessoas }: { pessoas: readonly PessoaDoAnuncioDaMeta[] }) {
  return (
    <div className="hidden overflow-x-auto sm:block">
      <table className="mt-2 w-full border-collapse text-[15px]">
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
              <td className={cn(TD, 'numerico whitespace-nowrap')}>{telefoneDaPessoa(p.telefone)}</td>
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
    <ul className="mt-2 flex flex-col text-[15px] sm:hidden">
      {pessoas.map((p) => (
        <li key={p.conversation_id} className="grid border-b border-border py-2.5 last:border-b-0">
          <Rotulado rotulo="Nome">
            <span className="font-semibold [overflow-wrap:anywhere]">{p.nome ?? 'Sem nome'}</span>
          </Rotulado>
          <Rotulado rotulo="WhatsApp">
            <span className="numerico whitespace-nowrap">{telefoneDaPessoa(p.telefone)}</span>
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
    <div className="flex items-center justify-between gap-3 py-[3px]">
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
