'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Plus, Upload } from 'lucide-react';

import { cn } from '@/lib/utils';
import { HREF_EXCLUIDOS, HREF_IMPORTAR } from '@/lib/navegacao';
import { useMidia } from '@/lib/use-midia';
import { Button } from '@/components/ui/button';

import { BarraFiltros } from './barra-filtros';
import { buscaPorTrechoDeTelefone, buscarParceiros, chaveDaBusca } from './busca';
import { ErroDaLista, EsqueletoLista, VazioDeVerdade, VazioPorFiltro } from './estados-lista';
import { FolhaCadastroRapido } from './folha-cadastro-rapido';
import { formatarNumero } from './formatos';
import { ListaCartoes } from './lista-cartoes';
import { DialogoDaTag, useConsultoria } from './consultoria-botoes';
import { MARCA_E_PARCEIRO } from './consultoria';
import { BarraDaSelecao, useSaudacao } from './saudacao-botoes';
import { TabelaParceiros, type AcoesNaTabela, type SaudacaoNaTabela } from './tabela-parceiros';
import { useEhCelular } from './usar-eh-celular';
import {
  contarFiltros,
  FILTROS_VAZIOS,
  PERFIS_DA_LISTA,
  POR_PAGINA,
  FILTRO_DE_PERFIL,
  ROTULO_DO_NOVO,
  temRecorte,
  urlDosFiltros,
  type Catalogos,
  type FiltrosParceiros,
  type LinhaParceiro,
} from './tipos';

/**
 * A tela de Parceiros: busca, filtros, lista e cadastro rápido.
 *
 * A paginação, a ordenação e os filtros acontecem no Postgres (RPC
 * `search_organizations`, 50 por página com a contagem total na mesma consulta).
 * O cliente guarda apenas o recorte atual e o mantém na URL, para que voltar da
 * ficha traga a mesma lista e um link de busca possa ser mandado no grupo.
 */
/** Lista vazia estável, para não trocar a identidade de `data` a cada renderização. */
const SEM_LINHAS: LinhaParceiro[] = [];
const NINGUEM: ReadonlySet<string> = new Set();

export function TelaParceiros({
  catalogos,
  filtrosIniciais,
  podeCriar,
  podeImportar,
  podeSaudar,
  podeMarcarConsultoria,
  veExcluidos,
  leTelefoneCompleto,
  abrirCadastro = false,
}: {
  catalogos: Catalogos;
  filtrosIniciais: FiltrosParceiros;
  /** `leitura`, `financeiro` e o robô não criam parceiro (a regra de verdade é o RLS). */
  podeCriar: boolean;
  /** Mesmo conjunto de quem cria. Separado porque são duas perguntas diferentes. */
  podeImportar: boolean;
  /**
   * Saudação pela lista: só admin e gestor, como `saudacao_enfileirar` confere. Até
   * 20/10/2026 era o mesmo que `podeCriar`; o SDR passou a criar, mas não manda
   * mensagem em lote (`podeMandarMensagemAutomatica`).
   */
  podeSaudar: boolean;
  /** A marca de Consultoria: só admin e gestor, como `consultoria_marcar` confere. */
  podeMarcarConsultoria: boolean;
  /** O link para os excluídos: só para quem exclui e restaura (admin e gestor). */
  veExcluidos: boolean;
  /** Espelho de `app.reads_base_pii()`: só explica por que a busca por trecho não acha nada. */
  leTelefoneCompleto: boolean;
  /** Veio de `/parceiros?novo=1` (paleta de comandos): abre a folha já na entrada. */
  abrirCadastro?: boolean;
}) {
  // Cartão ou tabela é decidido em JS, não por classe: esconder um dos dois com CSS
  // montava as 50 linhas da tabela junto dos 50 cartões no celular, dobrando o HTML
  // que trafega no 4G da rua e o trabalho do React a cada tecla da busca.
  // A tabela só a partir de 1024px desde o protótipo responsivo (24/11/2026): no
  // tablet ela quebrava. Abaixo de 768px os cartões ficam sem as ações de mesa
  // (marcar vários, mudar etapa, marca de Parceiro), como sempre foi.
  const ehLarga = useMidia('(min-width: 1024px)');
  const ehCelular = useEhCelular();
  // A altura da barra de busca presa: o cabeçalho da tabela para logo abaixo dela.
  const [alturaDaBarra, setAlturaDaBarra] = useState<number | null>(null);
  const [filtros, setFiltros] = useState<FiltrosParceiros>(filtrosIniciais);
  const [folhaAberta, setFolhaAberta] = useState(abrirCadastro);
  const clienteDeConsultas = useQueryClient();

  // A URL acompanha o recorte por replaceState: sem entrada nova no histórico
  // (voltar tem de sair da lista, não desfazer filtro por filtro) e sem uma volta
  // ao servidor a cada tecla digitada.
  useEffect(() => {
    const alvo = `${window.location.pathname}${urlDosFiltros(filtros)}`;
    if (alvo !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, '', alvo);
    }
  }, [filtros]);

  const consulta = useQuery({
    queryKey: chaveDaBusca(filtros),
    queryFn: () => buscarParceiros(filtros),
    // Ao trocar de página a lista anterior fica no lugar até a nova chegar, em vez
    // de a tela piscar em branco.
    placeholderData: keepPreviousData,
  });

  const mudar = useCallback((parcial: Partial<FiltrosParceiros>) => {
    setFiltros((atual) => ({ ...atual, pagina: 1, ...parcial }));
  }, []);

  const limpar = useCallback(() => setFiltros(FILTROS_VAZIOS), []);

  const recorte = temRecorte(filtros);
  // Busca de texto sem nenhum seletor ligado: o vazio não pode mandar limpar filtro
  // que a pessoa nunca ligou.
  const soBusca = recorte && contarFiltros(filtros) === 0;
  const total = consulta.data?.total ?? 0;
  // Constante de módulo, não `?? []`: um array novo a cada renderização invalidaria
  // os modelos da tabela, que dependem da identidade de `data`.
  const linhas = consulta.data?.linhas ?? SEM_LINHAS;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  // ---- A saudação (07/10/2026) ----
  // Só admin e gestor mandam a saudação pela lista (a função do banco confere o mesmo).
  const saudacao = useSaudacao();
  // A marcação vale para o recorte em que foi feita: trocar de página, de filtro
  // ou de busca começa do zero. Guardada junto da chave do recorte em vez de
  // zerada num efeito — a marcação "velha" simplesmente deixa de valer.
  const chaveDoRecorte = JSON.stringify(chaveDaBusca(filtros));
  const [selecao, setSelecao] = useState<{ chave: string; ids: ReadonlySet<string> }>({
    chave: '',
    ids: NINGUEM,
  });
  const escolhidos = selecao.chave === chaveDoRecorte ? selecao.ids : NINGUEM;
  const marcar = useCallback(
    (ids: readonly string[], marcar: boolean | 'alternar') => {
      setSelecao((atual) => {
        const novo = new Set(atual.chave === chaveDoRecorte ? atual.ids : NINGUEM);
        for (const id of ids) {
          const fica = marcar === 'alternar' ? !novo.has(id) : marcar;
          if (fica) novo.add(id);
          else novo.delete(id);
        }
        return { chave: chaveDoRecorte, ids: novo };
      });
    },
    [chaveDoRecorte],
  );
  const pedir = saudacao.pedir;
  const saudacaoNaTabela = useMemo<SaudacaoNaTabela | null>(
    () =>
      podeSaudar
        ? {
            escolhidos,
            alternar: (id) => marcar([id], 'alternar'),
            marcarVarios: (ids, sim) => marcar(ids, sim),
            marcaveis: linhas.filter((l) => l.phone).map((l) => l.id),
            pedidos: saudacao.pedidos,
            ocupado: saudacao.ocupado,
            pedirUm: (id) => void pedir([id]),
          }
        : null,
    [podeSaudar, escolhidos, marcar, linhas, saudacao.pedidos, saudacao.ocupado, pedir],
  );

  // ---- A etapa e a Consultoria na linha (14/10/2026) ----
  // A etapa muda para quem escreve na base (o SDR também, desde 20/10/2026; quem
  // decide é `move_deal`). A Consultoria é só de admin e gestor; o banco confere o mesmo.
  const consultoria = useConsultoria(podeMarcarConsultoria);
  const marcarConsultoria = consultoria.marcar;
  // Imova (23/11/2026): virar Parceiro pede a tag, num diálogo; tirar é um clique.
  const [pedindoTag, setPedindoTag] = useState<{
    ids: readonly string[];
    nome: string | null;
  } | null>(null);
  const acoesNaTabela = useMemo<AcoesNaTabela | null>(
    () =>
      podeCriar
        ? {
            consultoria: podeMarcarConsultoria
              ? {
                  naConsultoria: consultoria.naConsultoria,
                  marcar: (id, sim, nome) =>
                    MARCA_E_PARCEIRO && sim
                      ? setPedindoTag({ ids: [id], nome })
                      : void marcarConsultoria([id], sim),
                }
              : null,
            aoMudarEtapa: () =>
              void clienteDeConsultas.invalidateQueries({ queryKey: ['parceiros'] }),
          }
        : null,
    [
      podeCriar,
      podeMarcarConsultoria,
      consultoria.naConsultoria,
      marcarConsultoria,
      clienteDeConsultas,
    ],
  );

  return (
    <div
      className={cn(
        'flex w-full flex-col gap-4',
        // Folga do tamanho do botão flutuante (56px) mais respiro, só no celular e só
        // quando ele existe: sem ela o último cartão e a paginação nasciam debaixo
        // dele e não havia como rolá-los para fora.
        podeCriar && 'pb-20 md:pb-0',
      )}
      style={
        alturaDaBarra === null
          ? undefined
          : ({ '--barra-da-lista': `${alturaDaBarra}px` } as React.CSSProperties)
      }
    >
      <header className="flex flex-wrap items-end justify-between gap-x-3 gap-y-4">
        <div>
          <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
            Prospectados
          </h1>
          <p className="text-sm text-muted-foreground">
            {consulta.isPending ? (
              'Carregando a base...'
            ) : (
              <>
                <span className="numerico">{formatarNumero(total)}</span>
                {` ${FILTRO_DE_PERFIL ? 'contato' : 'parceiro'}${total === 1 ? '' : 's'}`}
                {!recorte ? ' na base' : soBusca ? ' com essa busca' : ' com esse filtro'}
              </>
            )}
            {/* A porta de volta de quem foi excluído (07/10/2026). Fica aqui, em
                letra pequena, e não entre os botões: é para onde se vai de vez
                em quando, atrás de uma ficha que saiu por engano. Só para quem
                exclui (admin e gestor). */}
            {veExcluidos ? (
              <>
                {' · '}
                {/* `-my-3 py-3` (16/11/2026; em toda largura desde 24/11): o link tinha 17px,
                    menor que qualquer alvo de toque. O acolchoado aumenta a área do
                    toque e a margem negativa devolve a altura, então a linha do
                    subtítulo não cresce. */}
                <Link
                  href={HREF_EXCLUIDOS}
                  className="-my-3 inline-block py-3 font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  Excluídos
                </Link>
              </>
            ) : null}
          </p>
        </div>

        {/* No celular o botão de criar é flutuante (o polegar não sobe até o
            cabeçalho) e "Trazer uma lista" fica aqui em cima, sozinho: desde o
            protótipo responsivo (24/11/2026) ele aparece também no celular, onde
            antes não havia caminho para a importação além da paleta ⌘K.

            O botão mora aqui porque a rota saiu do menu, e porque
            até 09/09/2026 esta tela não tinha UM link para `/importar`. As duas
            portas da base — cadastrar uma e carregar trezentas — ficam na mesma
            linha. */}
        <div className="flex items-center gap-2">
          {podeImportar ? (
            <Button asChild variant="outline" className="toque h-11 bg-card md:h-10">
              {/* "Trazer uma lista", e não "Importar planilha": o que entra
                  por aqui pode ser a planilha-ponte ou o CSV do Google Maps, e
                  a tela do outro lado se chama "Trazer uma lista para a base".
                  A palavra "planilha" continua achável na paleta ⌘K, pela
                  descrição do item Parceiros em `navegacao.ts`. */}
              <Link href={HREF_IMPORTAR}>
                <Upload aria-hidden="true" />
                Trazer uma lista
              </Link>
            </Button>
          ) : null}
          {podeCriar ? (
            <Button
              onClick={() => setFolhaAberta(true)}
              className="toque hidden h-10 md:inline-flex"
            >
              <Plus aria-hidden="true" />
              {ROTULO_DO_NOVO}
            </Button>
          ) : null}
        </div>
      </header>

      <BarraFiltros
        filtros={filtros}
        catalogos={catalogos}
        total={total}
        carregando={consulta.isFetching}
        aoMudar={mudar}
        aoLimpar={limpar}
        aoMedir={setAlturaDaBarra}
      />

      <section
        aria-label="Lista de parceiros"
        className={cn(
          // Enquanto a próxima página chega, a lista antiga fica apagada e sem toque:
          // o dado que está na tela ainda é o anterior, e a interface não finge que não.
          consulta.isPlaceholderData && 'pointer-events-none opacity-60',
        )}
      >
        {consulta.isPending ? (
          <EsqueletoLista />
        ) : consulta.isError ? (
          <ErroDaLista
            causa={mensagemDoErro(consulta.error)}
            aoTentar={() => void consulta.refetch()}
          />
        ) : linhas.length === 0 && recorte ? (
          <VazioPorFiltro
            aoLimpar={limpar}
            soBusca={soBusca}
            descricao={descreverRecorte(filtros, catalogos, leTelefoneCompleto)}
          />
        ) : linhas.length === 0 ? (
          <VazioDeVerdade aoCadastrar={podeCriar ? () => setFolhaAberta(true) : null} />
        ) : (
          <>
            {ehLarga ? (
              <TabelaParceiros linhas={linhas} saudacao={saudacaoNaTabela} acoes={acoesNaTabela} />
            ) : (
              <ListaCartoes
                linhas={linhas}
                saudacao={saudacaoNaTabela}
                selecao={ehCelular ? null : saudacaoNaTabela}
                acoes={ehCelular ? null : acoesNaTabela}
              />
            )}
            {/* A barra do lote, presa ao pé da tela enquanto a lista rola. Do tablet
                para cima, onde dá para marcar. */}
            {saudacaoNaTabela && !ehCelular ? (
              <BarraDaSelecao
                quantos={escolhidos.size}
                ocupado={saudacao.ocupado}
                aoMandar={() => pedir([...escolhidos])}
                aoConsultoria={() => {
                  if (!MARCA_E_PARCEIRO) return marcarConsultoria([...escolhidos], true);
                  setPedindoTag({ ids: [...escolhidos], nome: null });
                  return Promise.resolve(true);
                }}
                aoLimpar={() => marcar([...escolhidos], false)}
              />
            ) : null}
          </>
        )}
      </section>

      {linhas.length > 0 && paginas > 1 ? (
        <Paginacao
          pagina={filtros.pagina}
          paginas={paginas}
          total={total}
          aoIr={(pagina) => {
            setFiltros((atual) => ({ ...atual, pagina }));
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
        />
      ) : null}

      {podeCriar ? (
        <>
          {/* Botão flutuante do celular: 56px, acima da barra inferior e da área segura.
              Leva o gradiente de ação (variante `default` do Button, que é o
              `acao-gradiente`: branco no escuro, tinta no claro) e a sombra tingida
              pela base, nunca a sombra preta do `shadow-lg`.
              A altura da barra inferior mais a área segura mantêm ele fora da
              coluna da paginação, que no celular empilha à esquerda.

              É CÍRCULO, e não mais um quadrado de raio 8px: com gradiente branco e
              56x56 sobre a lista, o quadrado lia como um cartão solto deitado por
              cima dos outros (na foto ele tapava o "sem contato" da linha "Agência
              Rocas"); o círculo com anel da própria base lê como objeto flutuante e
              se descola do que está embaixo. O anel também devolve a fronteira que
              faltava entre ele e o texto da linha.

              Continua sendo `fixed`: criar parceiro é ação de polegar, no canto onde
              a mão descansa. O que mudou é que a lista agora tem folga inferior
              (`pb` na seção), então qualquer cartão pode ser rolado para fora de
              baixo dele, inclusive o último. */}
          <Button
            onClick={() => setFolhaAberta(true)}
            aria-label={ROTULO_DO_NOVO}
            className="toque sombra-base-forte fixed right-4 bottom-[calc(var(--altura-barra-inferior)+var(--area-segura-inferior)+1rem)] z-40 size-14 rounded-full ring-4 ring-background md:hidden"
          >
            <Plus className="size-5" aria-hidden="true" />
          </Button>

          <FolhaCadastroRapido
            aberta={folhaAberta}
            aoFechar={() => setFolhaAberta(false)}
            catalogos={catalogos}
            podeMarcarPerfil={podeMarcarConsultoria}
            aoCriar={() => void clienteDeConsultas.invalidateQueries({ queryKey: ['parceiros'] })}
          />
        </>
      ) : null}

      {MARCA_E_PARCEIRO && podeMarcarConsultoria ? (
        <DialogoDaTag
          pedido={pedindoTag}
          aoFechar={() => setPedindoTag(null)}
          aoConfirmar={consultoria.marcarComTag}
        />
      ) : null}
    </div>
  );
}

function Paginacao({
  pagina,
  paginas,
  total,
  aoIr,
}: {
  pagina: number;
  paginas: number;
  total: number;
  aoIr: (pagina: number) => void;
}) {
  const primeiro = (pagina - 1) * POR_PAGINA + 1;
  const ultimo = Math.min(pagina * POR_PAGINA, total);

  return (
    // No celular os controles descem para uma segunda linha, alinhados à esquerda:
    // na linha única o botão "Próxima" ficava debaixo do botão flutuante de novo
    // parceiro (que é fixo à direita) e o toque abria a folha de cadastro. O `md:`
    // casa com o `md:hidden` do próprio flutuante, então o desktop não muda.
    <nav
      aria-label="Paginação"
      className="flex flex-col items-start gap-2 pb-2 md:flex-row md:items-center md:justify-between md:gap-3"
    >
      <p className="text-sm text-muted-foreground">
        <span className="numerico">
          {formatarNumero(primeiro)} a {formatarNumero(ultimo)}
        </span>{' '}
        de <span className="numerico">{formatarNumero(total)}</span>
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          disabled={pagina <= 1}
          onClick={() => aoIr(pagina - 1)}
          className="toque h-11 md:h-8"
        >
          <ChevronLeft aria-hidden="true" />
          Anterior
        </Button>
        <span className="numerico px-1 text-sm text-muted-foreground">
          {pagina}/{paginas}
        </span>
        <Button
          variant="outline"
          disabled={pagina >= paginas}
          onClick={() => aoIr(pagina + 1)}
          className="toque h-11 md:h-8"
        >
          Próxima
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}

/** Diz em português o que a pessoa filtrou, para o estado vazio não ser genérico. */
function descreverRecorte(
  filtros: FiltrosParceiros,
  catalogos: Catalogos,
  leTelefoneCompleto: boolean,
): string {
  const partes: string[] = [];
  if (filtros.q.trim()) partes.push(`busca "${filtros.q.trim()}"`);
  const perfil = PERFIS_DA_LISTA.find((p) => p.valor === filtros.perfil);
  if (perfil) partes.push(`o perfil ${perfil.rotulo}`);
  const categoria = catalogos.categorias.find((c) => c.id === filtros.categoriaId);
  if (categoria) partes.push(`categoria ${categoria.nome}`);
  const cidade = catalogos.cidades.find((c) => c.id === filtros.cidadeId);
  if (cidade) partes.push(`cidade ${cidade.nome}`);
  const etapa = catalogos.etapas.find((e) => e.id === filtros.etapaId);
  if (etapa) partes.push(`etapa ${etapa.nome}`);
  const pessoa = catalogos.pessoas.find((p) => p.id === filtros.responsavelId);
  if (pessoa) partes.push(`responsável ${pessoa.nome}`);

  const quantos = contarFiltros(filtros);
  const lista = partes.join(', ');
  let frase =
    quantos + (filtros.q.trim() ? 1 : 0) > 1
      ? `Nada bate com ${lista} ao mesmo tempo. Tire um filtro por vez.`
      : `Nada bate com ${lista}.`;

  // Sem o aviso, quem não lê o telefone de base digita os quatro últimos dígitos que
  // leu num cartão, recebe zero resultado e cadastra o parceiro de novo.
  if (!leTelefoneCompleto && buscaPorTrechoDeTelefone(filtros.q)) {
    frase +=
      ' Com o seu acesso, telefone só é encontrado pelo número completo: digite o DDD e todos os dígitos.';
  }

  return frase;
}

function mensagemDoErro(erro: unknown): string {
  const texto = erro instanceof Error ? erro.message : '';
  if (/jwt|autenticad/i.test(texto)) return 'A sua sessão expirou.';
  if (/fetch|network|failed/i.test(texto)) return 'O aplicativo não alcançou o servidor.';
  return texto ? `O servidor respondeu: ${texto}.` : 'O servidor não respondeu.';
}
