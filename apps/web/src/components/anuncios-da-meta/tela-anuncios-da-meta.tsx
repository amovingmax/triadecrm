'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ChipTemperatura, definicaoTemperatura } from '@/components/temperatura';
import { DialogoExcluir } from '@/components/exclusao/dialogo-excluir';
import { mensagemDoErro } from '@/components/relatorios/dados';
import { linkDaConversa } from '@/components/relatorios/dados-imova';
import {
  adicionarAnuncioDaMeta,
  carregarAnunciosDaMeta,
  marcarAnuncioDaMeta,
  nomearAnuncioDaMeta,
  tirarAnuncioDaMeta,
  type AnuncioDaMetaComPessoas,
  type ImovelDoAnuncioDaMeta,
  type ImovelParaEscolher,
  type PessoaDoAnuncioDaMeta,
  type VideoDoAnuncioDaMeta,
} from '@/components/relatorios/dados-vende';
import { contar, diaMes, diaMesAno, horaEmNatal, inteiro, plural } from '@/components/relatorios/formatos-vende';

import { useAnunciosAoVivo, type EstadoAoVivo } from './ao-vivo';
import {
  codigoDoAnuncio,
  etiquetaDoAnuncio,
  etiquetaDoVideo,
  imoveisParaEscolher,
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
 * atende. O anúncio entra sozinho na primeira pessoa (gatilho no banco), ou antes, pelo
 * botão "Adicionar anúncio" (admin e gestor, 08/12/2026), com o "ID do anúncio" do
 * Gerenciador, o nome com a região e o imóvel: a Meta não manda o nome nem o público, e
 * os anúncios de Natal, João Pessoa e Pipa chegam com o mesmo título.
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
  const videos = useMemo(() => dados?.pelo_video ?? [], [dados]);
  const imoveisDoCrm = useMemo(() => dados?.imoveis_do_crm ?? [], [dados]);
  const podeMarcar = Boolean(dados?.pode_marcar);
  const [adicionando, setAdicionando] = useState(false);
  const conversasNaTela = useMemo(
    () =>
      new Set([
        ...anuncios.flatMap((a) => a.pessoas.map((p) => p.conversation_id)),
        ...videos.flatMap((v) => v.pessoas.map((p) => p.conversation_id)),
      ]),
    [anuncios, videos],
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
          sozinho quando a primeira pessoa chega por ele{podeMarcar ? ', ou antes, pelo botão “Adicionar anúncio”' : ''}.
        </p>
        {podeMarcar ? (
          <div className="mt-3">
            <Button
              variant="outline"
              className={BOTAO}
              aria-expanded={adicionando}
              onClick={() => setAdicionando((v) => !v)}
            >
              Adicionar anúncio
            </Button>
          </div>
        ) : null}
        {adicionando ? (
          <FormularioDoAnuncio anuncio={null} imoveisDoCrm={imoveisDoCrm} aoFechar={() => setAdicionando(false)} />
        ) : null}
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
              <CartaoDoAnuncio
                key={a.id}
                anuncio={a}
                podeMarcar={podeMarcar}
                imoveisDoCrm={imoveisDoCrm}
              />
            ))}
            {videos.map((v) => (
              <CartaoDoVideo key={v.video} video={v} />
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

function CartaoDoAnuncio({
  anuncio: a,
  podeMarcar,
  imoveisDoCrm,
}: {
  anuncio: AnuncioDaMetaComPessoas;
  podeMarcar: boolean;
  imoveisDoCrm: readonly ImovelParaEscolher[];
}) {
  const [aberto, setAberto] = useState(true);
  const [nomeando, setNomeando] = useState(false);
  const [tirando, setTirando] = useState(false);
  const cliente = useQueryClient();
  const tirar = useMutation({
    mutationFn: () => tirarAnuncioDaMeta(a.id),
    onSuccess: () => {
      toast.success('Anúncio tirado da tela.');
      setTirando(false);
      void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      void cliente.invalidateQueries({ queryKey: ['relatorios', 'origem'] });
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });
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
            {a.nome ?? `“${a.titulo ?? 'Anúncio sem título'}”`}
            <SeloDoAnuncio daImova={a.da_imova} />
          </h2>
          {a.nome && a.titulo ? <p className="mb-1 text-[15px] font-semibold">“{a.titulo}”</p> : null}
          {a.corpo ? (
            <p className="mb-2 line-clamp-2 max-w-[80ch] text-[15px] text-muted-foreground">{a.corpo}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1 text-sm text-muted-foreground">
            <span>
              Código <span className="numerico [overflow-wrap:anywhere]">{a.id}</span>
            </span>
            {n === 0 ? (
              <span>Ninguém chegou ainda</span>
            ) : (
              <span>
                1ª pessoa em {primeira}
                {ultima !== primeira ? ` · última em ${ultima}` : ''}
              </span>
            )}
            {a.da_imova !== false ? (
              <span title="Como a conversa de quem veio por este anúncio aparece em Conversas.">
                Etiqueta: <span className="font-semibold text-foreground">{etiquetaDoAnuncio(a)}</span>
              </span>
            ) : null}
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
          {a.da_imova !== false ? <LinhaDosImoveis imoveis={a.imoveis} /> : null}
        </div>

        <div className="sm:text-right">
          <strong className="numerico block font-heading text-[34px] leading-none font-extrabold md:text-[46px]">
            {inteiro(n)}
          </strong>
          <span className="text-sm text-muted-foreground">{plural(n, 'pessoa', 'pessoas')}</span>
          {n === 0 ? (
            <span className="mt-1 block text-[13px] whitespace-nowrap text-muted-foreground">esperando a 1ª pessoa</span>
          ) : (
            <>
              <div
                className="mt-2.5 mb-1 flex h-2 min-w-[150px] overflow-hidden rounded-full bg-muted"
                aria-hidden="true"
              >
                {fatias.map((f) => (
                  <i
                    key={f.temperatura}
                    className="block h-full"
                    style={{ width: `${(f.n / n) * 100}%`, backgroundColor: definicaoTemperatura(f.temperatura).cor }}
                  />
                ))}
              </div>
              <span className="text-[13px] whitespace-nowrap text-muted-foreground">
                {legendaDasTemperaturas(fatias)}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="mt-4 mb-1 flex flex-wrap items-center gap-2.5">
        {n > 0 ? (
          <>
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
          </>
        ) : null}
        {podeMarcar && a.da_imova !== false ? (
          <Button
            variant="outline"
            className={BOTAO}
            aria-expanded={nomeando}
            onClick={() => setNomeando((v) => !v)}
          >
            {a.nome || a.imoveis.length > 0 ? 'Mudar nome e imóvel' : 'Dar nome e imóvel'}
          </Button>
        ) : null}
        {/* Posto à mão e sem ninguém: em vez de "Não é da Imova", desfazer o código errado. */}
        {podeMarcar && n === 0 ? (
          <Button variant="outline" className={BOTAO} onClick={() => setTirando(true)}>
            Tirar da tela
          </Button>
        ) : null}
        {podeMarcar && n > 0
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

      {nomeando ? (
        <FormularioDoAnuncio anuncio={a} imoveisDoCrm={imoveisDoCrm} aoFechar={() => setNomeando(false)} />
      ) : null}

      {n > 0 ? (
        <div id={listaId} hidden={!aberto}>
          <TabelaDasPessoas pessoas={a.pessoas} />
          <ListaDasPessoas pessoas={a.pessoas} />
        </div>
      ) : null}

      <DialogoExcluir
        aberto={tirando}
        aoFechar={() => setTirando(false)}
        titulo="Tirar o anúncio da tela"
        descricao={
          <>
            <p>
              O cartão “{a.nome ?? a.titulo ?? a.id}” (código {a.id}) sai da tela, com o nome e o imóvel que vocês
              deram. Ninguém chegou por ele, então nenhuma conversa muda.
            </p>
            <p>
              Serve para o código digitado errado. Se alguém tocar nesse anúncio depois, o cartão volta sozinho, sem o
              nome: aí é só dar de novo.
            </p>
          </>
        }
        rotuloConfirmar="Tirar da tela"
        ocupado={tirar.isPending}
        aoConfirmar={() => tirar.mutate()}
      />
    </article>
  );
}

/**
 * Os imóveis do CRM do anúncio, com link para cada um. Sem imóvel, o aviso: é o que a IA
 * lê para saber de qual imóvel o cliente fala.
 */
function LinhaDosImoveis({ imoveis }: { imoveis: readonly ImovelDoAnuncioDaMeta[] }) {
  if (imoveis.length === 0) {
    return (
      <p className="mt-2 text-sm text-quente-texto">
        Sem imóvel do CRM: a IA lê só o título e o texto do anúncio para saber do que o cliente fala.
      </p>
    );
  }
  return (
    <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
      <span className="text-muted-foreground">{imoveis.length === 1 ? 'Imóvel do CRM:' : 'Imóveis do CRM:'}</span>
      {imoveis.map((i, n) => (
        <span key={i.codigo} className="min-w-0">
          {i.id ? (
            <Link
              href={`/anuncios/${i.id}`}
              className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {i.codigo}
            </Link>
          ) : (
            <span className="font-semibold">{i.codigo}</span>
          )}
          {i.titulo ? <span className="text-muted-foreground"> · {i.titulo}</span> : null}
          {n < imoveis.length - 1 ? <span aria-hidden="true">;</span> : null}
        </span>
      ))}
    </p>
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
  const [aberto, setAberto] = useState(true);
  const n = v.pessoas.length;
  const numeros = quantosNumeros(v.pessoas);
  const listaId = `video-da-meta-${v.video}`;
  const primeira = diaMes(v.primeira_em);
  const ultima = diaMes(v.ultima_em);
  const copiar = () =>
    copiarTexto(numerosParaCopiar(v.pessoas)).then(
      () =>
        toast.success(
          `${contar(numeros, 'número copiado', 'números copiados')}, um por linha. É só colar na outra campanha.`,
        ),
      () => toast.error('Não deu para copiar. Confira se o navegador deixa o CRM usar a área de transferência.'),
    );

  return (
    <article className={cn(CARTAO, 'border-dashed px-4 py-5 md:px-[26px]')}>
      <div className="grid items-start gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h2 className="mb-1.5 font-heading text-[21px] leading-[1.2] font-bold">
            Pelo vídeo do anúncio{v.nome ? ` · ${v.nome}` : ''}
          </h2>
          <p className="mb-2 max-w-[80ch] text-[15px] text-muted-foreground">
            Chamaram pelo vídeo publicado{v.titulo ? ` (“${v.titulo}”)` : ''}, com o link dele ou tocando na
            publicação, e não no anúncio pago.{' '}
            {v.anuncios > 1
              ? `O mesmo vídeo está em ${inteiro(v.anuncios)} anúncios, então não dá para saber de qual público vieram.`
              : 'Esse caminho não traz o código do clique.'}
          </p>
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1 text-sm text-muted-foreground">
            <span>
              1ª pessoa em {primeira}
              {ultima !== primeira ? ` · última em ${ultima}` : ''}
            </span>
            <span>
              Etiqueta: <span className="font-semibold text-foreground">{etiquetaDoVideo(v)}</span>
            </span>
          </div>
          <LinhaDosImoveis imoveis={v.imoveis} />
        </div>
        <div className="sm:text-right">
          <strong className="numerico block font-heading text-[34px] leading-none font-extrabold md:text-[46px]">
            {inteiro(n)}
          </strong>
          <span className="text-sm text-muted-foreground">{plural(n, 'pessoa', 'pessoas')}</span>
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
          onClick={() => setAberto((x) => !x)}
        >
          {aberto ? 'Esconder as pessoas' : n === 1 ? 'Ver a pessoa' : `Ver as ${inteiro(n)} pessoas`}
        </Button>
      </div>

      <div id={listaId} hidden={!aberto}>
        <TabelaDasPessoas pessoas={v.pessoas} />
        <ListaDasPessoas pessoas={v.pessoas} />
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
