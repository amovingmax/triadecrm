'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { mensagemDoErro } from '@/components/relatorios/dados';
import { linkDaConversa } from '@/components/relatorios/dados-imova';
import {
  confirmarQuemVeioDoAnuncio,
  marcarParadaComoVista,
  type AnuncioDaMetaComPessoas,
  type ConversoesDoAnuncio,
  type ImovelParaEscolher,
  type PessoaTalvezDoAnuncio,
} from '@/components/relatorios/dados-vende';
import { contar, diaMes, diaMesAno, inteiro } from '@/components/relatorios/formatos-vende';

import { CartaoDoAnuncio } from './cartao-do-anuncio';
import { CHAVE_DOS_ANUNCIOS_DA_META } from './chave';
import {
  NOME_DO_RECORTE,
  avisoDeParado,
  chegadasDos,
  contaComoCliente,
  contasDe,
  diasDoQuadro,
  leituraDaComparacao,
  linhasDaComparacao,
  nivelDaPessoa,
  nomeDaPessoa,
  nomeNoCartao,
  porquePodeTerVindo,
  publicoCurto,
  recortesDaTela,
  resumoDasContas,
  type AvisoDeParado,
  type Chegada,
  type Contas,
  type GrupoDeAnuncios,
  type Recorte,
} from './painel-regras';
import {
  Abas,
  BOTAO,
  BOTAO_CLARO,
  Bolinha,
  Bolinhas,
  BotaoLiso,
  CARTAO,
  ChipDoPico,
  FotoOuLetra,
  Legenda,
  TITULO,
  dicaDaPessoa,
  fotoDoAnuncio,
} from './pecas';

const DUAS = 'grid grid-cols-1 gap-5';

/**
 * A página de um grupo de anúncios ("Terreno Pipa"), a mesma estrutura para todos
 * (24/12/2026, protótipo aprovado): até onde as conversas foram, se está chegando gente, o
 * que traz gente interessada, quem pode ter vindo sem o código, e os anúncios com os textos
 * e as pessoas. Com mais de um público, dá para ver todos juntos ou um só.
 */
export function PaginaDoAnuncio({
  grupo,
  talvez,
  agora,
  podeMarcar,
  podeConfirmar,
  imoveisDoCrm,
  devolvidoPorAnuncio,
}: {
  grupo: GrupoDeAnuncios;
  /** Quem pode ter vindo deste grupo, já em ordem. */
  talvez: readonly PessoaTalvezDoAnuncio[];
  agora: string;
  podeMarcar: boolean;
  podeConfirmar: boolean;
  imoveisDoCrm: readonly ImovelParaEscolher[];
  devolvidoPorAnuncio: ReadonlyMap<string, ConversoesDoAnuncio>;
}) {
  const [publico, setPublico] = useState('');
  const escolhido = grupo.anuncios.find((a) => a.id === publico);
  const naTela = escolhido ? [escolhido] : grupo.anuncios;
  const um = naTela.length === 1;

  const comCodigo = chegadasDos(naTela);
  // Quem a equipe confirmou não tem público: só entra com o grupo inteiro na tela.
  const confirmados = escolhido ? [] : talvez.filter((p) => p.veio === true).map((p): Chegada => ({ ...p, anuncio: null }));
  const clientes = [...comCodigo, ...confirmados].filter(contaComoCliente);
  const foraDaConta = comCodigo.length + confirmados.length - clientes.length;

  return (
    <>
      {grupo.anuncios.length > 1 ? (
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <span className="font-semibold">Público</span>
          <Abas
            rotulo="Público do anúncio"
            className="bg-[var(--am-trilho)] @max-[760px]/am:basis-full"
            itemClassName="px-[18px]"
            atual={escolhido?.id ?? ''}
            aoEscolher={setPublico}
            itens={[
              { valor: '', texto: `Os ${grupo.anuncios.length} juntos` },
              ...grupo.anuncios.map((a) => ({ valor: a.id, texto: publicoCurto(a) })),
            ]}
          />
        </div>
      ) : null}

      <div className={cn(DUAS, '@min-[961px]/am:grid-cols-[minmax(0,1.46fr)_minmax(0,1fr)]')}>
        <Capa grupo={grupo} naTela={naTela} contas={contasDe(clientes)} primeira={comCodigo[0]?.chegou_em ?? null} agora={agora} />
        <QuadroDosDias naTela={naTela} chegadas={comCodigo} agora={agora} podeConfirmar={podeConfirmar} />
      </div>

      <div className={cn(DUAS, 'has-data-fila-inteira:items-start @min-[1101px]/am:grid-cols-[minmax(0,1.86fr)_minmax(0,1fr)]')}>
        <Comparacao anuncios={naTela} pessoas={clientes} foraDaConta={foraDaConta} />
        <PodemTerVindo pessoas={talvez} anuncios={grupo.anuncios} podeConfirmar={podeConfirmar} />
      </div>

      <h2 className={cn(TITULO, 'pt-4')}>{um ? 'O anúncio' : 'Os anúncios'}</h2>
      <div
        className={cn(
          // Com um texto aberto, cada cartão fica da altura dele: esticar deixava um vazio branco.
          'grid grid-cols-1 gap-5 has-data-lendo:items-start',
          !um && '@min-[961px]/am:grid-cols-[repeat(auto-fill,minmax(330px,1fr))]',
        )}
      >
        {naTela.map((a) => (
          <CartaoDoAnuncio
            key={`${a.id}-${um ? 'so' : 'junto'}`}
            anuncio={a}
            doGrupo={grupo.anuncios}
            sozinho={um}
            podeMarcar={podeMarcar}
            imoveisDoCrm={imoveisDoCrm}
            devolvido={devolvidoPorAnuncio.get(a.id)}
          />
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// A capa: a foto e até onde as conversas foram
// ---------------------------------------------------------------------------

const PASSOS: ReadonlyArray<{ campo: keyof Contas; rotulo: string; cor: string }> = [
  { campo: 'chegaram', rotulo: 'Chegaram', cor: 'bg-[#d3ece8]' },
  { campo: 'continuaram', rotulo: 'Continuaram', cor: 'bg-[#4fb3a8]' },
  { campo: 'interesse', rotulo: 'Com interesse', cor: 'bg-[#f0a545]' },
  { campo: 'quentes', rotulo: 'Quentes', cor: 'bg-[#f0705f]' },
  { campo: 'visitas', rotulo: 'Visitas', cor: 'bg-[#d3ece8]' },
];

function Capa({
  grupo,
  naTela,
  contas,
  primeira,
  agora,
}: {
  grupo: GrupoDeAnuncios;
  naTela: readonly AnuncioDaMetaComPessoas[];
  contas: Contas;
  primeira: string | null;
  agora: string;
}) {
  const so = naTela.length === 1 ? naTela[0] : undefined;
  const periodo = primeira ? `De ${diaMes(primeira)} a ${diaMesAno(agora)}` : 'Esperando a primeira pessoa';
  const publico = so ? nomeNoCartao(so, true) : '';
  return (
    <section
      aria-labelledby="capa-do-anuncio"
      className="grid grid-cols-1 grid-rows-[150px_auto] overflow-hidden rounded-[18px] bg-[#123f3b] text-white @min-[761px]/am:grid-cols-[306px_minmax(0,1fr)] @min-[761px]/am:grid-rows-1 dark:bg-[#0f3431]"
    >
      <FotoOuLetra
        url={fotoDoAnuncio(naTela)}
        nome={grupo.nome}
        alt={`Foto de ${grupo.nome}`}
        className="bg-[#0d312e]"
        letraClassName="text-[96px] text-[#4f8a83]"
      />
      <div className="flex flex-col justify-center gap-5 px-6 py-[26px]">
        <div>
          <h2 id="capa-do-anuncio" className="font-heading text-[26px] leading-[1.2] font-bold text-balance [overflow-wrap:anywhere]">
            {grupo.nome}
          </h2>
          <p className="pt-1 text-[#bfdcd7]">
            {periodo}
            {so ? '' : `, em ${naTela.length} anúncios`}
          </p>
          {publico && publico !== grupo.nome ? <p className="text-[#bfdcd7]">{publico}</p> : null}
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-[9px]">
          {PASSOS.map((p) => {
            const n = contas[p.campo];
            return (
              <div key={p.campo} className="contents">
                <dt>{p.rotulo}</dt>
                <dd aria-hidden="true">
                  <span
                    className={cn('block h-[18px] min-w-[3px] rounded-r-[5px]', p.cor, n === 0 && 'opacity-50')}
                    style={{ width: contas.chegaram ? `${(n / contas.chegaram) * 100}%` : '0%' }}
                  />
                </dd>
                <dd className="numerico text-right font-heading text-2xl leading-[1.1] font-extrabold">{inteiro(n)}</dd>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Está chegando gente?
// ---------------------------------------------------------------------------

function QuadroDosDias({
  naTela,
  chegadas,
  agora,
  podeConfirmar,
}: {
  naTela: readonly AnuncioDaMetaComPessoas[];
  chegadas: readonly Chegada[];
  agora: string;
  podeConfirmar: boolean;
}) {
  const cliente = useQueryClient();
  const aviso: AvisoDeParado = avisoDeParado(naTela, chegadas, agora);
  const dias = diasDoQuadro(chegadas, agora);
  const laranja = aviso.tom !== 'calmo';
  const jaVi = useMutation({
    mutationFn: (visto: boolean) => marcarParadaComoVista(naTela.map((a) => a.id), visto),
    onSuccess: (_, visto) => {
      void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      toast.success(visto ? 'Visto. O CRM só avisa de novo se voltar a chegar gente e parar outra vez.' : 'O aviso voltou.');
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });
  const comGente = dias.filter((d) => d.pessoas.length > 0);
  const descricao = comGente.length
    ? `Pessoas por dia: ${comGente.map((d) => `${d.chave.slice(8)}/${d.chave.slice(5, 7)}, ${d.pessoas.length + d.resto}`).join('; ')}.`
    : 'Ninguém chegou nestes dias.';

  return (
    <section
      aria-labelledby="aviso-de-parado"
      className={cn(
        'flex min-w-0 flex-col justify-between gap-3.5 rounded-[18px] px-6 pt-[26px] pb-[22px]',
        laranja ? 'bg-[var(--am-alerta)]' : 'bg-[var(--am-faixa)]',
      )}
    >
      <div className="flex flex-col gap-2">
        <h2 id="aviso-de-parado" className={cn(TITULO, laranja ? 'text-[var(--am-alerta-titulo)]' : 'text-[var(--am-aviso-titulo)]')}>
          {aviso.titulo}
        </h2>
        <p className="leading-normal">{aviso.texto}</p>
      </div>
      <div
        role="img"
        aria-label={descricao}
        className={cn(
          'grid items-end gap-0.5',
          laranja ? 'text-[var(--am-alerta-titulo)]' : 'text-[var(--am-aviso-titulo)]',
        )}
        style={{ gridTemplateColumns: `repeat(${dias.length}, minmax(0, 1fr))` }}
      >
        {dias.map((d) => (
          <div key={d.chave} className="flex flex-col items-center gap-[3px]">
            {d.resto > 0 ? <span className="text-[11px] font-semibold">+{d.resto}</span> : null}
            {d.pessoas.map((p) => (
              <Bolinha key={p.conversation_id} nivel={nivelDaPessoa(p)} tamanho="dia" dica={dicaDaPessoa(p)} />
            ))}
            <span className="numerico pt-[5px] text-[11px] @min-[761px]/am:text-xs">{d.dia}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2.5">
        <a
          href="https://adsmanager.facebook.com/"
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'inline-flex h-11 items-center justify-center rounded-xl px-[18px] text-[15px] font-semibold whitespace-nowrap text-[var(--am-aviso-botao-texto)] transition-opacity hover:opacity-90 focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none',
            laranja ? 'bg-[var(--am-alerta-titulo)]' : 'bg-[var(--am-aviso-titulo)]',
          )}
        >
          Abrir o Gerenciador
        </a>
        {laranja && podeConfirmar ? (
          <Button
            variant="outline"
            disabled={jaVi.isPending}
            onClick={() => jaVi.mutate(aviso.tom === 'alerta')}
            className={cn(
              BOTAO,
              'border-[var(--am-alerta-borda)] bg-transparent text-[var(--am-alerta-titulo)] hover:bg-[var(--am-alerta-titulo)]/8 hover:text-[var(--am-alerta-titulo)]',
            )}
          >
            {aviso.tom === 'alerta' ? 'Já vi' : 'Mostrar o aviso'}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// O que traz gente interessada
// ---------------------------------------------------------------------------

const TH = 'pb-2.5 text-[13px] font-semibold whitespace-nowrap text-muted-foreground align-bottom';
const NUM = 'numerico pl-1 text-right @max-[760px]/am:hidden';
/** Larguras fixas no computador: a troca de aba não faz as colunas dançarem. */
const COLUNAS = [
  { texto: 'Chegaram', largura: '@min-[761px]/am:w-[10%]' },
  { texto: 'Continuaram', largura: '@min-[761px]/am:w-[12.5%]' },
  { texto: 'Interesse', largura: '@min-[761px]/am:w-[10%]' },
  { texto: 'Quentes', largura: '@min-[761px]/am:w-[9%]' },
];

function Comparacao({
  anuncios,
  pessoas,
  foraDaConta,
}: {
  anuncios: readonly AnuncioDaMetaComPessoas[];
  pessoas: readonly Chegada[];
  foraDaConta: number;
}) {
  const [escolhido, setEscolhido] = useState<Recorte>('publico');
  const recortes = recortesDaTela(anuncios.length);
  const recorte = recortes.includes(escolhido) ? escolhido : recortes[0]!;
  const linhas = linhasDaComparacao(recorte, anuncios, pessoas);

  return (
    <section aria-labelledby="o-que-traz-gente" className={cn(CARTAO, 'flex min-w-0 flex-col gap-[18px] px-4 py-5 md:p-6')}>
      <h2 id="o-que-traz-gente" className={TITULO}>
        O que traz gente interessada
      </h2>
      {pessoas.length === 0 ? (
        <>
          <p className="text-[17px] font-medium">Ninguém chamou por este anúncio ainda.</p>
          <p className="max-w-[60ch] text-muted-foreground">
            Quando a primeira pessoa chamar no WhatsApp, a comparação aparece aqui sozinha: por texto, primeira
            mensagem, Instagram ou Facebook e DDD.
          </p>
        </>
      ) : (
        <>
          <Abas
            rotulo="Comparar por"
            className="bg-[var(--am-chip-neutro)]"
            atual={recorte}
            aoEscolher={setEscolhido}
            itens={recortes.map((r) => ({ valor: r, texto: NOME_DO_RECORTE[r].aba }))}
          />
          <p className="text-[17px] leading-normal font-medium text-pretty">
            {leituraDaComparacao(recorte, linhas, pessoas.length)}
          </p>
          <table className="w-full border-separate border-spacing-0 @min-[761px]/am:table-fixed">
            <thead>
              <tr>
                <th scope="col" className={cn(TH, 'text-left @min-[761px]/am:w-[23%]')}>
                  {NOME_DO_RECORTE[recorte].coluna}
                </th>
                <th scope="col" className={cn(TH, 'pl-1 text-left @max-[760px]/am:hidden')}>
                  Cada bolinha é uma pessoa
                </th>
                {COLUNAS.map((c) => (
                  <th key={c.texto} scope="col" className={cn(TH, NUM, c.largura)}>
                    {c.texto}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&_td]:border-t [&_td]:border-[var(--am-linha)] [&_th]:border-t [&_th]:border-[var(--am-linha)]">
              {linhas.map((l) => {
                const resumo = resumoDasContas(l.contas);
                return (
                  <tr key={l.chave}>
                    <th scope="row" className="py-[15px] text-left align-middle font-normal">
                      <span className="block text-base leading-snug font-bold [overflow-wrap:anywhere]">{l.nome}</span>
                      {l.sub ? <span className="block text-[13px] text-muted-foreground">{l.sub}</span> : null}
                      <span className="block @min-[761px]/am:hidden">
                        <Bolinhas pessoas={l.pessoas} resumo={resumo} className="mt-2.5 mb-1.5" />
                        <span className="text-sm text-muted-foreground">{resumo}</span>
                      </span>
                    </th>
                    <td className="py-[15px] pl-1 align-middle @max-[760px]/am:hidden">
                      <Bolinhas pessoas={l.pessoas} resumo={resumo} tamanho="media" />
                    </td>
                    <td className={cn(NUM, 'text-xl font-medium')}>{inteiro(l.contas.chegaram)}</td>
                    <td className={cn(NUM, 'text-xl font-medium')}>{inteiro(l.contas.continuaram)}</td>
                    <td className={cn(NUM, 'text-xl font-extrabold')}>{inteiro(l.contas.interesse)}</td>
                    <td className={cn(NUM, 'text-xl font-medium')}>{inteiro(l.contas.quentes)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Legenda />
          <p className="text-sm text-pretty text-muted-foreground">
            A cor é o ponto mais alto a que a pessoa chegou, mesmo que tenha esfriado. Interesse é morno ou quente.
            {pessoas.length < 60 ? ' São poucas pessoas: vale como pista.' : ''}
            {foraDaConta > 0
              ? ` ${contar(foraDaConta, 'pessoa ficou', 'pessoas ficaram')} fora da conta (proprietário ou parceiro).`
              : ''}
          </p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Podem ter vindo do anúncio
// ---------------------------------------------------------------------------

const NA_FILA = 2;

function PodemTerVindo({
  pessoas,
  anuncios,
  podeConfirmar,
}: {
  pessoas: readonly PessoaTalvezDoAnuncio[];
  anuncios: readonly AnuncioDaMetaComPessoas[];
  podeConfirmar: boolean;
}) {
  const [todas, setTodas] = useState(false);
  const faltam = pessoas.filter((p) => p.veio === null).length;
  // Duas de cada vez: a fila não estica o cartão ao lado. Respondida uma, entra a próxima.
  const naTela = todas ? pessoas : pessoas.slice(0, NA_FILA);
  const escondidas = pessoas.length - naTela.length;
  return (
    <section aria-labelledby="podem-ter-vindo" data-fila-inteira={todas ? '' : undefined} className={cn(CARTAO, 'flex min-w-0 flex-col gap-3.5 px-4 py-5 md:p-6')}>
      <h2 id="podem-ter-vindo" className={TITULO}>
        Podem ter vindo do anúncio
      </h2>
      <p className="text-muted-foreground">
        {pessoas.length === 0
          ? 'Ninguém por enquanto. Quem falar deste anúncio sem trazer o código dele aparece aqui, para vocês confirmarem.'
          : faltam > 0
            ? 'Chegaram sem o código do anúncio. Se vocês confirmarem, entram na comparação.'
            : 'Tudo respondido.'}
      </p>
      {pessoas.length > 0 ? (
        <ul className="flex flex-1 flex-col gap-3 @min-[761px]/am:@max-[1100px]/am:grid @min-[761px]/am:@max-[1100px]/am:grid-cols-2">
          {naTela.map((p) => (
            <Talvez key={p.conversation_id} p={p} anuncios={anuncios} podeConfirmar={podeConfirmar} />
          ))}
        </ul>
      ) : null}
      {pessoas.length > NA_FILA ? (
        <BotaoLiso className="-my-1.5 self-start" aria-expanded={todas} onClick={() => setTodas((v) => !v)}>
          {todas ? 'Mostrar menos' : `Ver mais ${escondidas}`}
        </BotaoLiso>
      ) : null}
    </section>
  );
}

function Talvez({
  p,
  anuncios,
  podeConfirmar,
}: {
  p: PessoaTalvezDoAnuncio;
  anuncios: readonly AnuncioDaMetaComPessoas[];
  podeConfirmar: boolean;
}) {
  const cliente = useQueryClient();
  const nome = nomeDaPessoa(p);
  const responder = useMutation({
    mutationFn: (veio: boolean | null) => confirmarQuemVeioDoAnuncio(p.conversation_id, anuncios.map((a) => a.id), veio),
    onSuccess: () => cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META }),
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });
  return (
    <li className="flex flex-col gap-2 rounded-[14px] bg-[var(--am-caixa)] p-4">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <Link
          href={linkDaConversa(p.organization_id, p.conversation_id)}
          title="Abrir a conversa"
          className="relative rounded-sm text-base font-bold underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-2 [overflow-wrap:anywhere] hover:underline focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
        >
          {nome}
        </Link>
        <ChipDoPico p={p} />
        <span className="numerico text-sm text-muted-foreground">{diaMes(p.chegou_em)}</span>
      </div>
      <p className="text-[15px] text-pretty">{porquePodeTerVindo(p)}</p>
      {p.veio === null ? (
        podeConfirmar ? (
          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            <Button
              disabled={responder.isPending}
              aria-label={`${nome} veio do anúncio`}
              onClick={() => responder.mutate(true)}
              className={cn(BOTAO, 'grow border-transparent bg-[var(--am-suave)] bg-none px-3.5 text-[var(--am-suave-texto)] hover:bg-[var(--am-suave-passa)]')}
            >
              Veio do anúncio
            </Button>
            <Button
              variant="outline"
              disabled={responder.isPending}
              aria-label={`${nome} não veio do anúncio`}
              onClick={() => responder.mutate(false)}
              className={cn(BOTAO_CLARO, 'grow px-3.5')}
            >
              Não veio
            </Button>
          </div>
        ) : null
      ) : (
        <div className="mt-auto flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <b className="font-semibold">{p.veio ? 'Entrou na comparação' : 'Fica fora da conta'}</b>
          {podeConfirmar ? (
            <BotaoLiso disabled={responder.isPending} onClick={() => responder.mutate(null)}>
              Desfazer
            </BotaoLiso>
          ) : null}
        </div>
      )}
    </li>
  );
}
