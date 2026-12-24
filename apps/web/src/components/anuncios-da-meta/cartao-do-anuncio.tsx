'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Chave } from '@/components/admin/chave';
import { DialogoExcluir } from '@/components/exclusao/dialogo-excluir';
import { mensagemDoErro } from '@/components/relatorios/dados';
import {
  escolherNaAbaDaMeta,
  tirarAnuncioDaMeta,
  type AnuncioDaMetaComPessoas,
  type ConversoesDoAnuncio,
  type ImovelParaEscolher,
} from '@/components/relatorios/dados-vende';
import { contar } from '@/components/relatorios/formatos-vende';

import { CHAVE_DOS_ANUNCIOS_DA_META } from './chave';
import { copiarNumeros } from './copiar';
import { devolvidoDoAnuncio } from './devolvido';
import { avisoDaCampanha, naAbaDoAnuncio, nomeDoAnuncio, situacaoNaMeta, textoDaEscolha } from './formatos';
import { FormularioDoAnuncio } from './formulario-do-anuncio';
import { avisoDeTextoAntigo, contaComoCliente, nomeNoCartao, textosNoCartao, type TextoNoCartao } from './painel-regras';
import { BOTAO, BotaoLiso, Bolinhas, CARTAO } from './pecas';
import { QuemChegou } from './quem-chegou';

/**
 * Tirar o anúncio desta aba, com o Desfazer. Só esta tela muda: conversas, leads, etiqueta e
 * Relatórios ficam como estão.
 */
function useTirarDaAba(a: AnuncioDaMetaComPessoas) {
  const cliente = useQueryClient();
  const atualizar = () => void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
  return useMutation({
    mutationFn: () => escolherNaAbaDaMeta(a.id, false),
    onSuccess: () => {
      const antes = naAbaDoAnuncio(a);
      atualizar();
      toast.success(textoDaEscolha(nomeDoAnuncio(a), false, antes), {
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

/** Um texto do anúncio, com quem viu e o botão de ler. */
function Texto({ v, aberto, aoAbrir, lado }: { v: TextoNoCartao; aberto: boolean; aoAbrir: () => void; lado: boolean }) {
  return (
    <div
      className={cn(
        'border-b border-[var(--am-linha)] pt-4 pb-2',
        lado &&
          '@min-[761px]/am:grid @min-[761px]/am:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] @min-[761px]/am:grid-rows-[auto_1fr] @min-[761px]/am:gap-x-10',
      )}
    >
      <div className="min-w-0">
        <p className="text-[13px] text-muted-foreground">{v.quando}</p>
        <p className="pb-2.5 text-base font-bold [overflow-wrap:anywhere]">“{v.titulo?.trim() || 'Sem título'}”</p>
        <Bolinhas pessoas={v.pessoas} resumo={v.resumo} />
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">{v.resumo}</span>
          {v.corpo ? (
            <BotaoLiso aria-expanded={aberto} onClick={aoAbrir}>
              {aberto ? 'Fechar o texto' : 'Ler o texto'}
            </BotaoLiso>
          ) : null}
        </div>
      </div>
      {aberto && v.corpo ? (
        <p
          data-lendo=""
          className={cn(
            'mt-0.5 mb-2 rounded-xl bg-[var(--am-caixa)] px-4 py-3.5 text-sm whitespace-pre-line [overflow-wrap:anywhere]',
            lado && '@min-[761px]/am:col-start-2 @min-[761px]/am:row-span-2 @min-[761px]/am:row-start-1 @min-[761px]/am:mt-1 @min-[761px]/am:mb-3 @min-[761px]/am:self-start',
          )}
        >
          {v.corpo}
        </p>
      ) : null}
    </div>
  );
}

/** Imóveis ligados, o anúncio no Instagram e, com a leitura da conta, como ele está na Meta. */
function LinhaDoImovel({ a, podeMarcar }: { a: AnuncioDaMetaComPessoas; podeMarcar: boolean }) {
  const situacao = situacaoNaMeta(a.na_meta);
  return (
    <div className="flex flex-wrap items-center gap-x-4 pt-2 text-sm">
      {a.imoveis.length > 0 ? (
        <span className="flex flex-wrap gap-x-3">
          {a.imoveis.map((i) =>
            i.id ? (
              <Link
                key={i.codigo}
                href={`/anuncios/${i.id}`}
                title={i.titulo ?? undefined}
                className="inline-flex min-h-11 items-center rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
              >
                {i.codigo}
              </Link>
            ) : (
              <span key={i.codigo} title={i.titulo ?? undefined} className="inline-flex min-h-11 items-center font-semibold">
                {i.codigo}
              </span>
            ),
          )}
        </span>
      ) : (
        <span className="py-2.5 text-muted-foreground">
          Sem imóvel ligado{podeMarcar ? ': ligue para aparecer a foto e a IA saber do que se trata' : ''}
        </span>
      )}
      {situacao ? <span className="text-muted-foreground">{situacao}</span> : null}
      {a.link ? (
        <a
          href={a.link}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex min-h-11 items-center rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
        >
          Ver o anúncio
        </a>
      ) : null}
    </div>
  );
}

const AVISO_LARANJA = 'mt-4 rounded-xl bg-[var(--am-alerta)] px-3.5 py-3 text-sm font-medium text-[var(--am-alerta-titulo)]';
/** No computador as listas abertas vão para baixo da fileira; no celular, logo depois do cartão. */
const PAINEL = cn(CARTAO, 'order-2 col-span-full px-4 py-5 @max-[960px]/am:order-none @max-[960px]/am:-mt-2 md:px-6');

/**
 * Um anúncio: os textos que ele já mostrou, com quem viu cada um, e quem chegou por ele. A
 * lista de pessoas e o formulário abrem na largura toda, embaixo da fileira de cartões.
 */
export function CartaoDoAnuncio({
  anuncio: a,
  doGrupo,
  sozinho,
  podeMarcar,
  imoveisDoCrm,
  devolvido,
}: {
  anuncio: AnuncioDaMetaComPessoas;
  /** Todos os do mesmo grupo nesta aba, para saber se este ficou com o texto antigo. */
  doGrupo: readonly AnuncioDaMetaComPessoas[];
  /** Só ele na tela: o cartão usa a largura toda e já abre a lista e o texto. */
  sozinho: boolean;
  podeMarcar: boolean;
  imoveisDoCrm: readonly ImovelParaEscolher[];
  devolvido?: ConversoesDoAnuncio;
}) {
  const cliente = useQueryClient();
  const tirarDaAba = useTirarDaAba(a);
  // Nulo = ninguém mexeu: vale o jeito de abrir da tela (sozinho já vem aberto).
  const [pessoasAbertas, setPessoasAbertas] = useState<boolean | null>(null);
  const [lendo, setLendo] = useState<Readonly<Record<string, boolean>>>({});
  const [nomeando, setNomeando] = useState(false);
  const [apagando, setApagando] = useState(false);
  const apagar = useMutation({
    mutationFn: () => tirarAnuncioDaMeta(a.id),
    onSuccess: () => {
      toast.success('Cartão apagado.');
      setApagando(false);
      void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      void cliente.invalidateQueries({ queryKey: ['relatorios', 'origem'] });
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });

  const textos = textosNoCartao(a);
  const nome = nomeNoCartao(a, sozinho);
  const n = a.pessoas.length;
  const proprietarios = a.pessoas.filter((p) => p.fora_da_conta === 'proprietario').length;
  const parceiros = a.pessoas.filter((p) => !contaComoCliente(p)).length - proprietarios;
  const fora = [
    proprietarios ? contar(proprietarios, 'proprietário', 'proprietários') : null,
    parceiros ? contar(parceiros, 'parceiro', 'parceiros') : null,
  ].filter(Boolean);
  const antigo = avisoDeTextoAntigo(a, doGrupo);
  const campanha = avisoDaCampanha(a);
  const textoDevolvido = devolvidoDoAnuncio(devolvido);
  const aberto = n > 0 && (pessoasAbertas ?? sozinho);
  const umTexto = sozinho && textos.length === 1;
  const idTitulo = `anuncio-da-meta-${a.id}`;
  const ligar = a.imoveis.length === 0 ? 'Ligar ao imóvel' : 'Mudar nome e imóvel';

  return (
    <>
      <article aria-labelledby={idTitulo} className={cn(CARTAO, 'order-1 flex min-w-0 flex-col overflow-hidden @max-[960px]/am:order-none')}>
        <div className="flex items-center gap-1.5 bg-[var(--am-faixa)] py-4 pr-3 pl-5">
          <div className="min-w-0 flex-1">
            <h3 id={idTitulo} className="font-heading text-xl leading-[1.2] font-bold text-balance [overflow-wrap:anywhere]">
              {nome}
            </h3>
            <p className="pt-0.5 text-sm text-foreground/80">
              {n > 0 ? contar(n, 'pessoa', 'pessoas') : 'Ninguém ainda'}
              {fora.length ? `, com ${fora.join(' e ')}` : ''}
            </p>
          </div>
          {podeMarcar ? (
            <>
              <label htmlFor={`na-aba-${a.id}`} className="cursor-pointer text-[13px] font-semibold whitespace-nowrap text-[var(--am-suave-texto)]">
                Nesta aba
              </label>
              <Chave
                id={`na-aba-${a.id}`}
                ligada
                desabilitada={tirarDaAba.isPending}
                aoMudar={(v) => {
                  if (!v) tirarDaAba.mutate();
                }}
                // Ligada em petróleo, como o resto da tela: o laranja aqui é só do aviso.
                className="-mr-0.5 [&>span:last-child]:bg-primary"
              />
            </>
          ) : null}
        </div>

        <div className="flex flex-1 flex-col px-5 pb-5">
          <LinhaDoImovel a={a} podeMarcar={podeMarcar} />
          <div className={cn(sozinho && textos.length > 1 && '@min-[761px]/am:grid @min-[761px]/am:grid-cols-2 @min-[761px]/am:gap-x-8')}>
            {textos.map((v) => {
              const lendoEste = lendo[v.chave] ?? umTexto;
              return (
                <Texto
                  key={v.chave}
                  v={v}
                  lado={umTexto}
                  aberto={lendoEste}
                  aoAbrir={() => setLendo((l) => ({ ...l, [v.chave]: !lendoEste }))}
                />
              );
            })}
          </div>
          {antigo ? <p className={AVISO_LARANJA}>{antigo}</p> : null}
          {campanha?.tipo === 'sem_codigo' ? (
            <p className={AVISO_LARANJA}>
              O nome da campanha não tem o código do imóvel.
              {campanha.sugestao ? ` Renomeie na Meta para “${campanha.sugestao}”.` : ' Renomeie na Meta com o código, ou ligue ao imóvel aqui.'}
            </p>
          ) : null}
          {textoDevolvido ? <p className="pt-3.5 text-sm">Devolvido à Meta: {textoDevolvido}</p> : null}
          {n === 0 ? (
            <p className="pt-3.5 text-muted-foreground">
              O texto do anúncio e quem chegou aparecem aqui quando a primeira pessoa chamar.
            </p>
          ) : null}

          <div className={cn('mt-auto pt-[18px]', sozinho && '@min-[761px]/am:flex @min-[761px]/am:items-center @min-[761px]/am:gap-7')}>
            {n > 0 ? (
              <Button
                aria-expanded={aberto}
                onClick={() => setPessoasAbertas(!aberto)}
                className={cn(
                  BOTAO,
                  'w-full border-transparent bg-[var(--am-suave)] bg-none text-[var(--am-suave-texto)] hover:bg-[var(--am-suave-passa)]',
                  sozinho && '@min-[761px]/am:w-auto',
                )}
              >
                {aberto ? 'Fechar a lista' : n === 1 ? 'Ver a pessoa' : `Ver as ${n} pessoas`}
              </Button>
            ) : null}
            <div
              className={cn(
                'flex flex-wrap justify-between gap-x-3.5 pt-1.5',
                sozinho && '@min-[761px]/am:justify-start @min-[761px]/am:gap-x-7 @min-[761px]/am:pt-0',
              )}
            >
              {n > 0 ? <BotaoLiso onClick={() => void copiarNumeros(a.pessoas)}>Copiar números</BotaoLiso> : null}
              {podeMarcar ? (
                <BotaoLiso aria-expanded={nomeando} onClick={() => setNomeando((v) => !v)}>
                  {ligar}
                </BotaoLiso>
              ) : null}
              {/* Posto à mão e sem ninguém: desfazer o código digitado errado. */}
              {podeMarcar && n === 0 && !a.lido_da_meta_em ? (
                <BotaoLiso onClick={() => setApagando(true)}>Apagar o cartão</BotaoLiso>
              ) : null}
            </div>
          </div>
        </div>
      </article>

      {nomeando ? (
        <section className={PAINEL} aria-label={ligar}>
          <h3 className="pb-4 font-heading text-xl font-bold">{sozinho ? ligar : `${ligar}: ${nome}`}</h3>
          <FormularioDoAnuncio anuncio={a} imoveisDoCrm={imoveisDoCrm} aoFechar={() => setNomeando(false)} />
        </section>
      ) : null}

      {aberto ? (
        <section className={PAINEL} aria-labelledby={`quem-${a.id}`}>
          <div className="flex items-center justify-between gap-3 pb-1.5">
            <h3 id={`quem-${a.id}`} className="font-heading text-xl font-bold">
              Quem chegou{sozinho ? '' : ` pelo ${nome.charAt(0).toLowerCase()}${nome.slice(1)}`}
            </h3>
            <BotaoLiso onClick={() => setPessoasAbertas(false)}>Fechar</BotaoLiso>
          </div>
          <QuemChegou pessoas={a.pessoas} />
        </section>
      ) : null}

      <DialogoExcluir
        aberto={apagando}
        aoFechar={() => setApagando(false)}
        titulo="Apagar o cartão do anúncio"
        descricao={
          <>
            <p>
              O cartão “{nomeDoAnuncio(a)}” (código {a.id}) sai da tela, com o nome e o imóvel que vocês deram.
              Ninguém chegou por ele, então nenhuma conversa muda.
            </p>
            <p>
              Serve para o código digitado errado. Se alguém tocar nesse anúncio depois, o cartão volta sozinho, sem
              o nome: aí é só dar de novo.
            </p>
          </>
        }
        rotuloConfirmar="Apagar o cartão"
        ocupado={apagar.isPending}
        aoConfirmar={() => apagar.mutate()}
      />
    </>
  );
}
