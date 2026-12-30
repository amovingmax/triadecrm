'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CalendarClock,
  ChevronDown,
  CircleDashed,
  Flame,
  Hourglass,
  Lock,
  MessagesSquare,
  PauseCircle,
  RotateCw,
  Users,
  type LucideIcon,
} from 'lucide-react';

import type { AppRole } from '@/lib/auth/role';
import { NotaRecolhida } from '@/components/ui/nota-recolhida';
import { SeletorDeAba } from '@/components/ui/abas';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TRABALHO } from '@/lib/larguras';
import { EMPRESA } from '@/lib/empresa';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { RevelarLista } from '@/components/movimento';
import { diaDoInstante, rotuloDiaPorExtenso, somarDias } from '@/components/agenda/tipos';

import { AgendaDeHoje } from './agenda-de-hoje';
import { BlocoPrimeiraResposta } from './bloco-primeira-resposta';
import { LinhaNova } from './linha-nova';
import {
  blocosDoFiltro,
  fraseDaJanela,
  LINHAS_POR_GRUPO,
  primeiraDaFila,
  ROTULO_CURTO_DO_BLOCO,
  separarPelaJanela,
  TOM_DO_BLOCO,
  type FiltroDaFila,
  type TomDoBloco,
} from './novo';
import { ResumoCompacto } from './resumo-compacto';
import {
  buscarFeitoHoje,
  buscarFilaDoDia,
  buscarProximosDias,
  buscarResumoDoDia,
  buscarUltimasMensagens,
  contarCandidatosAguardandoRevisao,
  contarNegociosSemResponsavel,
  LIMITE_DA_FILA,
  mensagemDoErro,
} from './consultas';
import {
  ErroDaFila,
  EsqueletoDaFila,
  FilaVazia,
  FilaVaziaDeOutraPessoa,
  NadaParaHoje,
  SemProximos,
} from './estados';
import { agruparFeitoHoje, contarPessoas, type RegistroDoDia } from './feito';
import { AvisosRecebidos } from '@/components/agenda/avisos-recebidos';

import { FeitoHoje } from './feito-hoje';
import { ItemDaFila } from './item-da-fila';
import { PulsoDoDia } from './pulso-do-dia';
import { ResumoDoDia } from './resumo-do-dia';
import {
  agruparFila,
  agruparPorDia,
  alcanceDeQuemRespondeu,
  blocosParaFazer,
  contarPendentesDeHoje,
  ehDosProximos,
  filaVisivel,
  type AbaDoDia,
  type BlocoPreenchido,
  type DiaDaFila,
  type IdDoBloco,
  type ItemDoDia,
} from './tipos';

/**
 * Meu dia (RF-MET-03, RF-MET-04): a rota padrão do aplicativo e a primeira tela que
 * a Heloísa abre de manhã, no celular, antes de sair.
 *
 * A tela responde a uma pergunta só — "o que eu faço agora?" — e responde na ordem
 * em que o banco já ordenou (`public.meu_dia`): reunião em menos de três horas,
 * interação sem resultado registrado, tarefa vencida, próxima ação vencida, o que
 * vence hoje, negócio sem próximo passo, negócio parado além do prazo da etapa e,
 * por último, o que tem data à frente.
 *
 * Nada é reordenado aqui e nada é calculado aqui: prioridade, motivo e atraso saem
 * do Postgres, que é o mesmo lugar de onde saem os relatórios. Se a fila e o
 * relatório de segunda discordassem, um dos dois estaria mentindo.
 *
 * Duas consultas, não uma: a fila e o resumo mudam em ritmos diferentes (registrar
 * um contato mexe nas duas, mas mover um cartão no funil só mexe na fila), e separá-las
 * deixa o resumo aparecer sem esperar as 60 linhas.
 *
 * A fila é mostrada em três abas (`AbaDoDia` em `tipos.ts`): "Para fazer", que abre
 * com quem respondeu no WhatsApp e segue pelas faixas do banco; "Feito hoje", o que a
 * pessoa registrou com resultado; e "Próximos dias", o futuro agrupado por dia.
 *
 * Quem acompanha equipe (admin e gestor, `lib/auth/hierarquia.ts`) escolhe de quem é
 * o dia. No dia de outra pessoa a tela é só leitura: cada linha leva à ficha, e não
 * ao lugar onde se registra — senão o registro sairia no nome de quem olha.
 */

/** Lista vazia estável: um `?? []` novo a cada renderização invalidaria os memos. */
const SEM_ITENS: ItemDoDia[] = [];
const SEM_REGISTROS: RegistroDoDia[] = [];
const SEM_PREVIAS: Record<string, string> = {};

/**
 * O Meu dia novo (módulo `meuDiaNovo`, só da Imova, 10/11/2026): faixa compacta
 * de números com a marca de ritmo, quem respondeu separado pela janela de 24 h,
 * a fala do lead e a ação escrita na linha, e a agenda de hoje ao lado. A KOMUNE
 * passa por esta tela exatamente como antes: cada mudança abaixo é condicionada a
 * esta constante, e nenhuma muda a ordem ou o conteúdo da fila.
 */
const NOVO = EMPRESA.modulos.meuDiaNovo;

/**
 * No celular, onde há o Painel do dia (a Imova), quem chega aqui tocou em "Ver todas" e quer a
 * lista: os números, que o painel já mostrou, vão para depois dela (30/12/2026). Antes ela
 * começava na segunda tela.
 */
const DEPOIS_DA_LISTA = EMPRESA.modulos.painelDoDia ? 'max-md:order-last' : undefined;

/** Uma pessoa do seletor "De quem é o dia". O papel decide o bloco de quem respondeu. */
export type PessoaDoSeletor = { id: string; nome: string; papel: AppRole | null };

export function TelaMeuDia({
  nome,
  saudacao,
  data,
  podeDefinirMeta,
  usuarioId,
  hoje,
  abaInicial,
  pessoas,
  pessoaInicial,
}: {
  /** Primeiro nome de quem entrou; a tela fala com a pessoa, não com "o usuário". */
  nome: string;
  /** "Bom dia" / "Boa tarde" / "Boa noite", resolvido no servidor. */
  saudacao: string;
  /** "Quinta-feira, 4 de setembro", resolvido no servidor, em America/Fortaleza. */
  data: string;
  podeDefinirMeta: boolean;
  /** Quem entrou. */
  usuarioId: string;
  /** Hoje em `America/Fortaleza`, resolvido no servidor: data durante a renderização é impura. */
  hoje: string;
  /** `?aba=`, validado no servidor. */
  abaInicial: AbaDoDia;
  /**
   * Quem entrou e quem ela acompanha pela hierarquia (`lib/auth/hierarquia.ts`).
   * Com uma pessoa só, não há seletor.
   */
  pessoas: readonly PessoaDoSeletor[];
  /** De quem é o dia ao abrir: quem entrou, ou `?pessoa=` validado no servidor. */
  pessoaInicial: string;
}) {
  const clienteDeConsultas = useQueryClient();
  const [aba, setAba] = useState<AbaDoDia>(abaInicial);
  const [pessoa, setPessoa] = useState<string>(pessoaInicial);
  // O filtro por grupo (Meu dia novo). Vive só na tela: é um recorte de leitura,
  // e voltar da ficha para a fila inteira é o que se espera.
  const [filtro, setFiltro] = useState<FiltroDaFila>('tudo');
  const doProprio = pessoa === usuarioId;
  const escolhida = pessoas.find((p) => p.id === pessoa);
  const nomeDaPessoa = escolhida?.nome ?? null;
  // Para o próprio dia as chamadas continuam sem `p_user_id`, como sempre foram.
  const alvo = doProprio ? undefined : pessoa;
  // De quem é o bloco de quem respondeu que a `meu_dia` devolve para esta pessoa:
  // para admin, gestor e sdr é a fila de TODOS (ADR-17), e não a dela.
  const alcance = alcanceDeQuemRespondeu(escolhida?.papel ?? null);

  // A aba e a pessoa moram na URL, como a visão da Agenda: "Feito hoje" é um lugar
  // para onde se manda alguém, e voltar da ficha do parceiro tem de devolver a aba e
  // o dia em que se estava.
  useEffect(() => {
    const busca = new URLSearchParams();
    // Com o Painel do dia (Imova), `/meu-dia` sem `?aba=` é o painel: a lista
    // escreve sempre a aba, senão recarregar a página voltaria ao painel.
    if (aba !== 'fazer' || EMPRESA.modulos.painelDoDia) busca.set('aba', aba);
    if (!doProprio) busca.set('pessoa', pessoa);
    const texto = busca.toString();
    const destino = `${window.location.pathname}${texto ? `?${texto}` : ''}`;
    if (destino !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, '', destino);
    }
  }, [aba, pessoa, doProprio]);

  const fila = useQuery({
    queryKey: ['meu-dia', 'fila', pessoa],
    queryFn: () => buscarFilaDoDia(alvo),
  });
  const resumo = useQuery({
    queryKey: ['meu-dia', 'resumo', pessoa],
    queryFn: () => buscarResumoDoDia(alvo),
  });
  // Sempre de novo ao abrir a tela: quem acabou de registrar na Agenda e volta para
  // cá espera ver o registro, e o cache de 30 s escondia os últimos.
  const feito = useQuery({
    queryKey: ['meu-dia', 'feito', pessoa, hoje],
    queryFn: () => buscarFeitoHoje(pessoa, hoje),
    refetchOnMount: 'always',
  });

  // Quem está lendo enxerga a base inteira? É o `app.sees_all()` do banco, e só o
  // embaixador fica de fora: para ele, parceiro que a view não devolve pode ser
  // só um parceiro que não é dele (ver `montarProximosDias`).
  const papelDeQuemEntrou = pessoas.find((p) => p.id === usuarioId)?.papel ?? null;
  const leitorVeTudo = papelDeQuemEntrou !== null && papelDeQuemEntrou !== 'embaixador';

  // Os próximos dias têm leitura PRÓPRIA, e não saem mais da fila: a fila tem teto
  // de 60 linhas e o futuro é a última faixa dela, então quem tinha 60 pendências
  // não via nenhum compromisso marcado (ver `montarProximosDias`). Sempre de novo ao
  // abrir a tela, como o "Feito hoje": quem marca na Agenda e volta espera ver.
  const futuros = useQuery({
    queryKey: ['meu-dia', 'proximos', pessoa, hoje],
    queryFn: () => buscarProximosDias(pessoa, hoje, leitorVeTudo),
    refetchOnMount: 'always',
  });

  const itens = fila.data ?? SEM_ITENS;
  // No dia de outra pessoa, sem a fila comum de quem respondeu (ver `filaVisivel`).
  const visiveis = filaVisivel(itens, { doProprio, alcance });

  // As duas só quando a fila volta vazia: é a única situação em que esses números
  // mudam o que a tela tem a dizer, e assim não custam ida à rede em carregamento
  // nenhum dos outros. Separadas, e não numa consulta só: se uma falhar, a outra
  // ainda aponta um caminho, e um caminho é o que falta nessa hora.
  // Só no próprio dia: são caminhos para quem está com a fila vazia agir, e não
  // dizem nada sobre a fila de outra pessoa.
  const semDono = useQuery({
    queryKey: ['meu-dia', 'sem-responsavel'],
    queryFn: contarNegociosSemResponsavel,
    enabled: doProprio && fila.isSuccess && fila.data.length === 0,
  });

  const aRevisar = useQuery({
    queryKey: ['meu-dia', 'radar-a-revisar'],
    queryFn: contarCandidatosAguardandoRevisao,
    enabled: doProprio && fila.isSuccess && fila.data.length === 0,
  });

  const atualizar = useCallback(() => {
    void clienteDeConsultas.invalidateQueries({ queryKey: ['meu-dia'] });
  }, [clienteDeConsultas]);

  const blocosDaFila = blocosParaFazer(agruparFila(visiveis));
  const blocos = NOVO ? separarPelaJanela(blocosDaFila) : blocosDaFila;
  const pendentes = contarPendentesDeHoje(visiveis);
  const fraseDoTopo = NOVO && doProprio && pendentes > 0 ? fraseDaJanela(blocos) : null;
  // O grupo do filtro pode sair da fila (alguém respondeu, a lista recarregou): aí
  // a tela volta para "Tudo" em vez de ficar vazia.
  const filtroValido: FiltroDaFila =
    filtro !== 'tudo' && blocos.some((bloco) => bloco.id === filtro) ? filtro : 'tudo';
  const blocosNaTela = NOVO ? blocosDoFiltro(blocos, filtroValido) : blocos;
  const primeira = NOVO && doProprio ? primeiraDaFila(blocosNaTela) : null;

  // A fala do lead na linha (Meu dia novo): só das conversas que estão na tela, e
  // só depois que a fila chegou. A chave é a lista de parceiros, para a prévia
  // acompanhar a fila quando alguém responde e a conversa sai.
  const orgsDasConversas = [
    ...new Set(
      visiveis.flatMap((item) =>
        item.tipo === 'conversa_esperando' && item.organizacaoId ? [item.organizacaoId] : [],
      ),
    ),
  ];
  const previas = useQuery({
    queryKey: ['meu-dia', 'previas', orgsDasConversas],
    queryFn: () => buscarUltimasMensagens(orgsDasConversas),
    enabled: NOVO && orgsDasConversas.length > 0,
  });
  const textoDasPrevias = previas.data ?? SEM_PREVIAS;
  // O teto vale para o que o BANCO devolveu, e não para o que sobrou na tela.
  const cheia = itens.length >= LIMITE_DA_FILA;
  // Se a leitura própria falhar, vale o que a fila trouxe do futuro — e aí, com a
  // fila cheia, o aviso do corte volta, porque o corte voltou a existir.
  const proximos = futuros.isSuccess ? futuros.data : visiveis.filter(ehDosProximos);
  const proximosPodemFaltar = !futuros.isSuccess && cheia;
  const diasProximos = agruparPorDia(proximos, diaDoInstante);
  const categorias = agruparFeitoHoje(feito.data ?? SEM_REGISTROS);
  const feitas = contarPessoas(categorias);
  // As conversas que ficaram de fora no dia de outra pessoa: só para a linha que
  // explica onde elas estão.
  const conversasDeTodos = itens.length - visiveis.length;
  const atualizando =
    fila.isFetching || resumo.isFetching || feito.isFetching || futuros.isFetching;
  const atualizadoEm = fila.dataUpdatedAt > 0 ? horaDe(fila.dataUpdatedAt) : null;

  const abas = (
    <SeletorDeAba
      rotulo={doProprio ? 'O seu dia' : `O dia de ${nomeDaPessoa ?? 'outra pessoa'}`}
      ativo={aba}
      aoTrocar={setAba}
      itens={[
        { id: 'fazer', rotulo: 'Para fazer', contagem: fila.isSuccess ? pendentes : null },
        { id: 'feito', rotulo: 'Feito hoje', contagem: feito.isSuccess ? feitas : null },
        {
          id: 'proximos',
          rotulo: 'Próximos dias',
          rotuloCurto: 'Próximos',
          contagem:
            futuros.isPending || (futuros.isError && !fila.isSuccess) ? null : proximos.length,
        },
      ]}
    />
  );

  return (
    // Coluna de leitura, ancorada na goteira esquerda como o resto do produto. Sem
    // o teto, em 1440px o prazo de cada linha fica a mais de um palmo do nome do
    // parceiro e a barra de meta vira um traço de 400px por causa de um número de
    // um dígito. Esta tela é uma fila que se lê de cima para baixo, não uma tabela.
    // TRABALHO, e não LEITURA (29/09/2026). A coluna de 896px ancorada à
    // esquerda era uma decisão documentada — texto acima de ~90 caracteres custa
    // o retorno do olho, e o título no mesmo lugar em toda tela faz o produto
    // parecer montado. Rafael pediu o contrário, com o print na mão: "a tela é
    // composta por inteira e centralizada (...) quero fidelidade total ao
    // protótipo", e um terço da tela vazio à direita é o que ele vê todo dia.
    //
    // O que o teto protegia continua protegido onde importa: a PROSA do pulso
    // tem teto próprio (`max-w-[90ch]`, ver `pulso-do-dia.tsx`). O resto desta
    // tela é cartão e linha com colunas, que não sofre com largura.
    <div className={cn(TRABALHO, 'flex flex-col gap-4')}>
      {/* Sem `flex-wrap`: em 390px o botão quebrava para uma linha inteira só dele,
          encostado à esquerda, empurrando o resumo para baixo da dobra. Ele é uma
          ação secundária e o lugar dela é o canto, ao lado do título, nos dois
          tamanhos de tela. */}
      {/* MEU DIA NOVO NO CELULAR (16/11/2026): com o seletor de pessoa ao lado do
          "Atualizar", os dois juntos ocupavam ~180 px de 343 em 375 px, e o título
          e a frase ficavam numa coluna de 160 px — a saudação quebrava em duas
          linhas e a frase em quatro. Abaixo de `sm` os controles descem para uma
          linha própria, o seletor esticado e o "Atualizar" no canto: o texto ganha
          a largura toda e o bloco fica mais baixo do que antes. Fora do Meu dia
          novo (a KOMUNE) continua o botão sozinho no canto, como diz a nota acima. */}
      <header
        className={cn(
          'flex items-start justify-between gap-3',
          NOVO && pessoas.length > 1 && 'max-sm:flex-col max-sm:items-stretch',
        )}
      >
        <div className="min-w-0 flex-1">
          {/* Trilha e título no degrau do sistema (29/09/2026): 32px em peso
              400 com tracking de -0.02em. O `font-semibold text-2xl` de antes
              era um título de seção com cara de página; o sistema separa os dois
              pelo PESO — título grande é leve, ênfase é que é pesada. */}
          {EMPRESA.modulos.painelDoDia ? (
            <Link
              href="/meu-dia"
              className="text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              ← Painel do dia
            </Link>
          ) : (
            <p className="text-xs text-muted-foreground">Início · Meu dia</p>
          )}
          <h1 className="mt-1 font-heading text-[32px] leading-tight font-normal tracking-[-0.02em] break-words">
            {saudacao}
            {nome ? `, ${nome}` : ''}.
          </h1>
          {/* "Pendentes", e não "para agora": este número soma as quatro faixas que
              não têm data à frente (vencido, com prazo para hoje, negócio sem
              próximo passo e negócio parado na etapa), enquanto o bloco "Urgente" lá
              embaixo é só a primeira delas. Dois números com o mesmo nome e contas
              diferentes na mesma tela fazem quem lê "14 itens para agora" em cima de
              um bloco "Agora · 3" concluir que a tela perdeu onze pelo caminho.
              Mudar o cabeçalho, e não o bloco, porque o total é o que a pessoa deve
              hoje — contar só as prioridades do bloco esconderia o resto da dívida.
              O zero já dizia "nada pendente"; agora a frase toda combina com ele. */}
          {NOVO ? (
            <p className="text-sm text-muted-foreground">
              {data}
              {fila.isPending ? (
                <> · carregando a fila...</>
              ) : fila.isError ? null : pendentes > 0 ? (
                <>
                  {' · '}
                  <strong className="font-semibold text-foreground">
                    <span className="numerico">{pendentes}</span>
                    {pendentes === 1 ? ' pendência' : ' pendências'}
                  </strong>
                  .{fraseDoTopo ? ` ${fraseDoTopo}` : ''}
                </>
              ) : (
                ' · nada pendente'
              )}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {data}
              {fila.isPending ? (
                <> · carregando a fila...</>
              ) : fila.isError ? null : pendentes > 0 ? (
                <>
                  {' · '}
                  <span className="numerico">{pendentes}</span>
                  {pendentes === 1 ? ' item pendente' : ' itens pendentes'}
                </>
              ) : (
                ' · nada pendente'
              )}
            </p>
          )}
        </div>

        {NOVO ? (
          <div className="flex shrink-0 items-center gap-2 self-end max-sm:self-stretch sm:gap-3">
            {pessoas.length > 1 ? (
              <label className="flex items-center gap-2 text-sm text-muted-foreground max-sm:min-w-0 max-sm:flex-1">
                <span className="hidden md:inline">Vendo o dia de</span>
                <Select value={pessoa} onValueChange={setPessoa}>
                  <SelectTrigger
                    className="toque h-11 min-w-32 bg-card max-sm:w-full max-sm:min-w-0 max-sm:flex-1 md:h-10"
                    aria-label="De quem é o dia"
                  >
                    <span className="flex min-w-0 items-center gap-2 text-foreground">
                      <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <SelectValue />
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {pessoas.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.id === usuarioId ? 'Você' : p.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            ) : null}
            {atualizadoEm ? (
              <span className="hidden border-l pl-3 text-[13px] text-muted-foreground lg:inline">
                Atualizado às <span className="numerico">{atualizadoEm}</span>
              </span>
            ) : null}
            <Button
              variant="outline"
              size="icon"
              onClick={atualizar}
              disabled={atualizando}
              aria-label="Atualizar a fila e o resumo"
              className="toque size-11 md:size-10"
            >
              <RotateCw className={cn(atualizando && 'animate-spin')} aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            onClick={atualizar}
            disabled={atualizando}
            aria-label="Atualizar a fila e o resumo"
            className="toque h-11 md:h-9"
          >
            <RotateCw className={cn(atualizando && 'animate-spin')} aria-hidden="true" />
            <span className="hidden sm:inline">Atualizar</span>
          </Button>
        )}
      </header>

      {NOVO ? (
        !doProprio && nomeDaPessoa ? (
          <p
            className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"
            role="status"
          >
            <span>
              Você está vendo o dia de{' '}
              <span className="font-medium text-foreground">{nomeDaPessoa}</span>, só para leitura.
            </span>
            <button
              type="button"
              onClick={() => setPessoa(usuarioId)}
              className="toque min-h-11 cursor-pointer underline underline-offset-4 hover:text-foreground sm:min-h-0"
            >
              Voltar ao meu dia
            </button>
          </p>
        ) : null
      ) : pessoas.length > 1 ? (
        <SeletorDePessoa
          pessoas={pessoas}
          pessoa={pessoa}
          usuarioId={usuarioId}
          nomeDaPessoa={doProprio ? null : nomeDaPessoa}
          aoTrocar={setPessoa}
        />
      ) : null}

      {resumo.isError ? (
        <p className="text-sm text-muted-foreground">
          O resumo do dia não carregou. {mensagemDoErro(resumo.error)}
        </p>
      ) : NOVO ? (
        <div className={DEPOIS_DA_LISTA}>
          <ResumoCompacto
            metricas={resumo.data ?? []}
            carregando={resumo.isPending}
            podeDefinirMeta={podeDefinirMeta}
          />
        </div>
      ) : (
        <ResumoDoDia
          metricas={resumo.data ?? []}
          carregando={resumo.isPending}
          podeDefinirMeta={podeDefinirMeta}
        />
      )}

      {/* A primeira resposta (Meu dia novo, 11/11/2026): quem espera a resposta do
          time agora e a mediana de hoje contra o alvo de 15 min, logo depois dos
          números do dia, porque também é número do dia. Para admin e gestor, a
          equipe. Fora do Meu dia novo (a KOMUNE), nada. */}
      {NOVO ? (
        <div className={cn('empty:hidden', DEPOIS_DA_LISTA)}>
          <BlocoPrimeiraResposta
            pessoa={pessoa}
            doProprio={doProprio}
            usuarioId={usuarioId}
            selecionaveis={pessoas.map((p) => p.id)}
            aoVerPessoa={setPessoa}
          />
        </div>
      ) : null}

      {/* O Pulso é o CONTEXTO da fila — por que o dia está assim —, e contexto vem
          antes da lista, não no lugar dela. Quem responde "o que eu faço agora?"
          continua sendo a fila, que sai do Postgres com prioridade calculada.
          E é de quem entrou: no dia de outra pessoa ele contaria a história
          errada ao lado dos números dela. */}
      {/* Compromisso que o gestor marcou na agenda desta pessoa: aparece aqui
          também, porque o Meu dia é a primeira tela que ela abre. */}
      {doProprio ? <AvisosRecebidos usuarioId={usuarioId} /> : null}

      {doProprio ? <PulsoDoDia /> : null}

      {/* No celular, só o próximo compromisso, numa faixa (Meu dia novo). */}
      {NOVO ? (
        <AgendaDeHoje pessoa={pessoa} usuarioId={usuarioId} hoje={hoje} forma="faixa" />
      ) : null}

      {/* No Meu dia novo as abas ficam acima das duas colunas, como no protótipo: a
          agenda ao lado é do dia, e não de uma aba. */}
      {NOVO ? abas : null}

      <ComAgendaAoLado ativo={NOVO} pessoa={pessoa} usuarioId={usuarioId} hoje={hoje}>
        {NOVO ? null : abas}

        {aba === 'feito' ? (
          <section role="tabpanel" aria-label="Feito hoje" className="flex flex-col gap-4">
            <FeitoHoje
              quem={doProprio ? null : nomeDaPessoa}
              categorias={categorias}
              portasBatidas={
                resumo.data?.find((m) => m.metrica === 'doors_knocked')?.realizado ?? null
              }
              carregando={feito.isPending}
              erro={feito.isError ? mensagemDoErro(feito.error) : null}
              aoTentar={() => void feito.refetch()}
            />
          </section>
        ) : (
          <section
            role="tabpanel"
            aria-label={aba === 'fazer' ? 'Para fazer' : 'Próximos dias'}
            className="flex flex-col gap-4"
          >
            {aba === 'fazer' && fila.isSuccess && !doProprio && alcance === 'todos' ? (
              <FilaDeTodos
                nome={nomeDaPessoa}
                quantas={conversasDeTodos}
                aoVoltar={() => setPessoa(usuarioId)}
              />
            ) : null}

            {aba === 'proximos' ? (
              // A aba do futuro responde pela leitura dela, e não pela da fila: um
              // erro na fila não esconde a agenda, e a fila vazia não quer dizer
              // que não há nada marcado.
              futuros.isPending || (futuros.isError && fila.isPending) ? (
                <EsqueletoDaFila />
              ) : futuros.isError && fila.isError ? (
                <ErroDaFila
                  causa={mensagemDoErro(futuros.error)}
                  aoTentar={() => {
                    void futuros.refetch();
                    void fila.refetch();
                  }}
                />
              ) : diasProximos.length === 0 ? (
                proximosPodemFaltar ? (
                  <FuturoCortado />
                ) : (
                  <SemProximos />
                )
              ) : (
                <RevelarLista>
                  {proximosPodemFaltar ? <FuturoCortado /> : null}
                  {diasProximos.map((dia, ordem) => {
                    const Dia = NOVO ? DiaNovo : DiaDosProximos;
                    return (
                      <Dia
                        key={dia.dia ?? 'sem-data'}
                        dia={dia}
                        somenteLeitura={!doProprio}
                        amanha={somarDias(hoje, 1)}
                        deslocamento={diasProximos
                          .slice(0, ordem)
                          .reduce((total, anterior) => total + anterior.itens.length, 0)}
                      />
                    );
                  })}
                </RevelarLista>
              )
            ) : fila.isPending ? (
              <EsqueletoDaFila />
            ) : fila.isError ? (
              <ErroDaFila causa={mensagemDoErro(fila.error)} aoTentar={() => void fila.refetch()} />
            ) : visiveis.length === 0 ? (
              doProprio ? (
                <FilaVazia
                  nome={nome}
                  semResponsavel={semDono.data ?? null}
                  aguardandoRevisao={aRevisar.data ?? null}
                />
              ) : (
                <FilaVaziaDeOutraPessoa nome={nomeDaPessoa} />
              )
            ) : (
              <>
                {pendentes === 0 ? (
                  <NadaParaHoje
                    quantosDepois={proximos.length}
                    aoVerProximos={() => setAba('proximos')}
                  />
                ) : null}
                {NOVO && blocos.length > 1 ? (
                  <FiltrosDaFila
                    blocos={blocos}
                    // O mesmo número de "Para fazer" e do cabeçalho: os avisos do sistema
                    // têm pílula própria, mas não são dívida da pessoa.
                    total={pendentes}
                    filtro={filtroValido}
                    aoTrocar={setFiltro}
                  />
                ) : null}
                <RevelarLista>
                  {blocosNaTela.map((bloco, ordem) =>
                    NOVO ? (
                      <GrupoNovo
                        key={bloco.id}
                        bloco={bloco}
                        previas={textoDasPrevias}
                        somenteLeitura={!doProprio}
                        primeira={primeira}
                        deslocamento={blocosNaTela
                          .slice(0, ordem)
                          .reduce((total, anterior) => total + anterior.itens.length, 0)}
                      />
                    ) : (
                      <Bloco
                        key={bloco.id}
                        bloco={bloco}
                        somenteLeitura={!doProprio}
                        deslocamento={blocos
                          .slice(0, ordem)
                          .reduce((total, anterior) => total + anterior.itens.length, 0)}
                      />
                    ),
                  )}
                </RevelarLista>
              </>
            )}
          </section>
        )}

        {aba === 'fazer' && !fila.isPending && !fila.isError ? (
          <NotaDoQueFalta cheia={cheia} />
        ) : null}
      </ComAgendaAoLado>
    </div>
  );
}

/**
 * A agenda de hoje numa coluna à direita da fila, em tela larga (Meu dia novo). Fora
 * dele, devolve os filhos sem embrulho nenhum: a KOMUNE recebe exatamente a mesma
 * árvore de antes.
 */
function ComAgendaAoLado({
  ativo,
  pessoa,
  usuarioId,
  hoje,
  children,
}: {
  ativo: boolean;
  pessoa: string;
  usuarioId: string;
  hoje: string;
  children: React.ReactNode;
}) {
  if (!ativo) return <>{children}</>;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
      <aside aria-label="Agenda de hoje" className="hidden lg:sticky lg:top-4 lg:block">
        <AgendaDeHoje pessoa={pessoa} usuarioId={usuarioId} hoje={hoje} forma="coluna" />
      </aside>
    </div>
  );
}

/** "15:42", no relógio de Fortaleza. */
const FORMATO_DA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza',
  hour: '2-digit',
  minute: '2-digit',
});

function horaDe(instante: number): string {
  return FORMATO_DA_HORA.format(new Date(instante));
}

/**
 * Os filtros por grupo do Meu dia novo: "Tudo" e uma pílula por grupo que está na
 * fila, com a contagem. É recorte de leitura, e não muda a ordem de nada.
 */
function FiltrosDaFila({
  blocos,
  total,
  filtro,
  aoTrocar,
}: {
  blocos: readonly BlocoPreenchido[];
  total: number;
  filtro: FiltroDaFila;
  aoTrocar: (filtro: FiltroDaFila) => void;
}) {
  const opcoes: { id: FiltroDaFila; rotulo: string; contagem: number }[] = [
    { id: 'tudo', rotulo: 'Tudo', contagem: total },
    ...blocos.map((bloco) => ({
      id: bloco.id,
      rotulo: ROTULO_CURTO_DO_BLOCO[bloco.id],
      contagem: bloco.itens.length,
    })),
  ];
  return (
    <div role="group" aria-label="Filtrar pendências" className="flex flex-wrap gap-2">
      {opcoes.map((opcao) => {
        const ligado = opcao.id === filtro;
        return (
          <button
            key={opcao.id}
            type="button"
            aria-pressed={ligado}
            onClick={() => aoTrocar(opcao.id)}
            className={cn(
              'toque inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition-colors',
              ligado
                ? 'border-foreground bg-foreground text-background'
                : 'border-border text-foreground/80 hover:bg-muted/50',
            )}
          >
            {opcao.rotulo}
            <span
              className={cn(
                'numerico text-[13px] font-medium',
                ligado ? 'text-background/70' : 'text-muted-foreground',
              )}
            >
              {opcao.contagem}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const ICONE_DO_GRUPO: Record<IdDoBloco, LucideIcon> = {
  respondeu: MessagesSquare,
  respondeu_aberta: Hourglass,
  respondeu_modelo: Lock,
  agora: Flame,
  hoje: CalendarClock,
  sem_proxima_acao: CircleDashed,
  parados: PauseCircle,
  depois: CalendarClock,
  sistema: Bell,
};

const COR_DO_TOM: Record<TomDoBloco, string> = {
  acento: 'bg-menta-fundo text-menta-texto',
  alerta: 'bg-destructive/15 text-destructive-texto',
  neutro: 'bg-muted text-muted-foreground',
};

/**
 * Um grupo da aba "Para fazer" no Meu dia novo, no desenho do protótipo: o cartão
 * com o ícone, o título, a contagem e a regra do grupo dita embaixo (é o único
 * lugar onde a regra da janela de 24 h aparece, já que ela saiu de cada linha). As
 * linhas moram dentro do cartão, separadas por um filete, e as primeiras
 * `LINHAS_POR_GRUPO` aparecem; o resto, no "Mostrar mais".
 *
 * Todo grupo recolhe pela seta. O dos avisos do sistema nasce recolhido, como antes.
 */
function GrupoNovo({
  bloco,
  deslocamento,
  somenteLeitura,
  previas,
  primeira,
}: {
  bloco: BlocoPreenchido;
  deslocamento: number;
  somenteLeitura: boolean;
  previas: Record<string, string>;
  primeira: ItemDoDia | null;
}) {
  const [aberto, setAberto] = useState(!bloco.recolhidoPorPadrao);
  const [todas, setTodas] = useState(false);
  const idDoTitulo = `grupo-${bloco.id}`;
  const idDaLista = `lista-${bloco.id}`;
  const Icone = ICONE_DO_GRUPO[bloco.id];
  const visiveis = todas ? bloco.itens : bloco.itens.slice(0, LINHAS_POR_GRUPO);
  const sobram = bloco.itens.length - visiveis.length;

  return (
    <section
      aria-labelledby={idDoTitulo}
      className="sombra-base overflow-hidden rounded-xl bg-card"
    >
      <div className="flex items-start gap-3.5 py-4 pr-2 pl-4 sm:pl-5">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-9.5 shrink-0 items-center justify-center rounded-[11px]',
            COR_DO_TOM[TOM_DO_BLOCO[bloco.id]],
          )}
        >
          <Icone className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {/* `text-balance` (17/11/2026): em 375, "Esperando há mais de 24 h"
                deixava o "h" sozinho na segunda linha. */}
            <span
              id={idDoTitulo}
              className="font-heading text-lg leading-snug font-semibold text-balance"
            >
              {bloco.titulo}
            </span>
            <span className="numerico rounded-full bg-muted px-2 py-0.5 text-[13px] font-bold text-foreground/80">
              {bloco.itens.length}
            </span>
          </h2>
          <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{bloco.explicacao}</p>
        </div>
        <button
          type="button"
          onClick={() => setAberto((valor) => !valor)}
          aria-expanded={aberto}
          aria-controls={idDaLista}
          aria-label={`${aberto ? 'Recolher' : 'Abrir'} ${ROTULO_CURTO_DO_BLOCO[bloco.id]}`}
          className="toque flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-muted-foreground outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
        >
          <ChevronDown
            className={cn('size-5 transition-transform', aberto && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
      </div>

      <div id={idDaLista} hidden={!aberto}>
        <ul className="flex flex-col">
          {visiveis.map((item, ordem) => (
            <LinhaNova
              key={chaveDoItem(item, ordem)}
              item={item}
              indice={deslocamento + ordem}
              somenteLeitura={somenteLeitura}
              primeira={item === primeira}
              previa={
                item.tipo === 'conversa_esperando' && item.organizacaoId
                  ? (previas[item.organizacaoId] ?? null)
                  : null
              }
            />
          ))}
        </ul>
        {sobram > 0 ? (
          <button
            type="button"
            onClick={() => setTodas(true)}
            className="toque flex min-h-12 w-full cursor-pointer items-center justify-center gap-1.5 border-t text-sm font-semibold text-foreground/80 outline-none hover:bg-muted/40 focus-visible:bg-muted/40"
          >
            Mostrar mais <span className="numerico">{sobram}</span>
            <ChevronDown className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** Um dia da aba "Próximos dias" no Meu dia novo: o mesmo cartão dos grupos. */
function DiaNovo({
  dia,
  amanha,
  deslocamento,
  somenteLeitura,
}: {
  dia: DiaDaFila;
  amanha: string;
  deslocamento: number;
  somenteLeitura: boolean;
}) {
  const idDoTitulo = `proximos-${dia.dia ?? 'sem-data'}`;
  const titulo =
    dia.dia === null
      ? 'Sem data'
      : dia.dia === amanha
        ? `Amanhã · ${rotuloDiaPorExtenso(dia.dia)}`
        : rotuloDiaPorExtenso(dia.dia);

  return (
    <section
      aria-labelledby={idDoTitulo}
      className="sombra-base overflow-hidden rounded-xl bg-card"
    >
      <h2 className="flex items-center gap-2.5 px-4 py-4 sm:px-5">
        <span
          id={idDoTitulo}
          className="font-heading text-lg leading-snug font-semibold first-letter:uppercase"
        >
          {titulo}
        </span>
        <span className="numerico rounded-full bg-muted px-2 py-0.5 text-[13px] font-bold text-foreground/80">
          {dia.itens.length}
        </span>
      </h2>
      <ul className="flex flex-col">
        {dia.itens.map((item, ordem) => (
          <LinhaNova
            key={chaveDoItem(item, ordem)}
            item={item}
            indice={deslocamento + ordem}
            somenteLeitura={somenteLeitura}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * Um dia da aba "Próximos dias", no mesmo cartão dos blocos de "Para fazer". O
 * título é o dia por extenso, e amanhã se chama amanhã: "02/10" pede uma conta que
 * "Amanhã" já fez.
 */
function DiaDosProximos({
  dia,
  amanha,
  deslocamento,
  somenteLeitura,
}: {
  dia: DiaDaFila;
  amanha: string;
  deslocamento: number;
  somenteLeitura: boolean;
}) {
  const idDoTitulo = `proximos-${dia.dia ?? 'sem-data'}`;
  const titulo =
    dia.dia === null
      ? 'Sem data'
      : dia.dia === amanha
        ? `Amanhã · ${rotuloDiaPorExtenso(dia.dia)}`
        : rotuloDiaPorExtenso(dia.dia);

  return (
    <section
      aria-labelledby={idDoTitulo}
      className="sombra-base flex flex-col gap-3 rounded-xl bg-card p-4 sm:p-5"
    >
      <h2 className="flex items-center gap-2 pb-1.5">
        <span
          id={idDoTitulo}
          className="font-heading text-sm font-semibold tracking-tight first-letter:uppercase"
        >
          {titulo}
        </span>
        <span className="numerico rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
          {dia.itens.length}
        </span>
      </h2>
      <ul className="flex flex-col gap-2">
        {dia.itens.map((item, ordem) => (
          <ItemDaFila
            key={chaveDoItem(item, ordem)}
            item={item}
            indice={deslocamento + ordem}
            somenteLeitura={somenteLeitura}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * A fila vem da `public.meu_dia` com teto de `LIMITE_DA_FILA` itens, ordenada por
 * urgência, e o futuro é a última faixa: num dia cheio é ele que fica de fora.
 *
 * Desde 02/10/2026 a aba lê os compromissos por conta própria (`buscarProximosDias`)
 * e este aviso só aparece no RECUO: quando essa leitura falha e a tela mostra o
 * que a fila trouxe. Aí o corte volta a existir, e "Próximos · 5" pareceria a
 * semana inteira quando eram só os cinco que couberam.
 */
function FuturoCortado() {
  return (
    <p className="sombra-base rounded-xl bg-card p-4 text-sm text-muted-foreground">
      A fila traz no máximo <span className="numerico">{LIMITE_DA_FILA}</span> itens, e hoje ela
      está cheia: os compromissos mais distantes podem não estar aqui. A{' '}
      <Link href="/agenda" className="underline underline-offset-4 hover:text-foreground">
        Agenda
      </Link>{' '}
      mostra todos.
    </p>
  );
}

/**
 * O lugar do bloco "Responderam e estão esperando" no dia de outra pessoa.
 *
 * Desde 28/09/2026 (ADR-17, migração 20261002180000) a `public.meu_dia` devolve, para
 * admin, gestor e sdr, a fila de quem respondeu de TODO MUNDO — é o que faz a
 * resposta de um lead deixar de depender de uma pessoa abrir o CRM. No dia da
 * Heloísa aberto pelo gestor, esse bloco não seria o dia dela: seriam as mesmas
 * conversas que o próprio gestor vê no dia dele, rotuladas com o nome dela. Então
 * ele sai daqui (`filaVisivel`), e esta linha diz onde ele está, em voz baixa — é
 * uma explicação, não um aviso. O embaixador é a exceção: a fila dele é só dele, e
 * aparece em só leitura como o resto.
 */
function FilaDeTodos({
  nome,
  quantas,
  aoVoltar,
}: {
  nome: string | null;
  quantas: number;
  aoVoltar: () => void;
}) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
      <MessagesSquare className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span>
        A fila de quem respondeu no WhatsApp é de todos, e não{' '}
        {nome ? `de ${nome}` : 'desta pessoa'}: ela aparece no próprio dia de quem abre o Meu dia
        {quantas > 0 ? (
          <>
            {' '}
            (agora, <span className="numerico">{quantas}</span>{' '}
            {quantas === 1 ? 'conversa esperando' : 'conversas esperando'})
          </>
        ) : null}
        .{' '}
        <button
          type="button"
          onClick={aoVoltar}
          className="toque min-h-11 cursor-pointer underline underline-offset-4 hover:text-foreground sm:min-h-0"
        >
          Ver no meu dia
        </button>
      </span>
    </p>
  );
}

/**
 * Um bloco da aba "Para fazer". O futuro saiu daqui para a aba "Próximos dias"; o
 * que continua nascendo fechado é o bloco dos avisos do sistema, que é do motor e
 * não da carteira. Fechado, ele ainda diz quantos são — esconder o número seria
 * esconder o dia.
 */
function Bloco({
  bloco,
  deslocamento,
  somenteLeitura,
}: {
  bloco: BlocoPreenchido;
  deslocamento: number;
  somenteLeitura: boolean;
}) {
  const [aberto, setAberto] = useState(!bloco.recolhidoPorPadrao);
  const idDoTitulo = `bloco-${bloco.id}`;
  const idDaLista = `lista-${bloco.id}`;
  const recolhivel = bloco.recolhidoPorPadrao === true;

  const cabecalho = (
    <>
      <span className="flex items-center gap-2">
        <span id={idDoTitulo} className="font-heading text-sm font-semibold tracking-tight">
          {bloco.titulo}
        </span>
        <span className="numerico rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
          {bloco.itens.length}
        </span>
        {recolhivel ? (
          <ChevronDown
            className={cn(
              'size-4 text-muted-foreground transition-transform',
              aberto && 'rotate-180',
            )}
            aria-hidden="true"
          />
        ) : null}
      </span>
      {/* A explicação do bloco ("Passou da hora, ou acontece em menos de três
          horas") vira `title`: ela é regra, lida uma vez, e disputava a linha do
          cabeçalho com o que muda todo dia — o nome do bloco e a contagem. */}
      <span className="sr-only">{bloco.explicacao}</span>
    </>
  );

  const molde = 'flex w-full items-center gap-2 pb-1.5 text-left';

  // O BLOCO VIROU CARTÃO (29/09/2026). Ele era um título solto com uma lista
  // embaixo, direto sobre a página: no desenho novo a página é cinza e tudo que
  // é conteúdo mora num cartão branco. Sem isso a fila ficava boiando, que foi o
  // que o Rafael viu ao comparar com o protótipo.
  return (
    <section
      aria-labelledby={idDoTitulo}
      className="sombra-base flex flex-col gap-3 rounded-xl bg-card p-4 sm:p-5"
    >
      {recolhivel ? (
        <button
          type="button"
          onClick={() => setAberto((valor) => !valor)}
          aria-expanded={aberto}
          aria-controls={idDaLista}
          title={bloco.explicacao}
          className={cn(
            molde,
            'toque min-h-11 cursor-pointer outline-none focus-visible:bg-muted/40 sm:min-h-9',
          )}
        >
          {cabecalho}
        </button>
      ) : (
        <h2 className={molde} title={bloco.explicacao}>
          {cabecalho}
        </h2>
      )}

      {/* 8px entre as linhas, e não 2: com fundo próprio (29/09/2026) elas são
          superfícies, e superfície colada em superfície vira um bloco só. */}
      <ul id={idDaLista} hidden={!aberto} className="flex flex-col gap-2">
        {bloco.itens.map((item, ordem) => (
          <ItemDaFila
            key={chaveDoItem(item, ordem)}
            item={item}
            indice={deslocamento + ordem}
            somenteLeitura={somenteLeitura}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * Chave estável da linha. O TIPO entra sempre, e não só no fallback: desde
 * 28/09/2026 o mesmo negócio pode render duas linhas — a conversa que espera
 * resposta e o cartão parado na etapa são itens diferentes da mesma empresa, e
 * até então os dois devolviam a mesma chave. A organização entra depois do
 * negócio porque a conversa de uma ficha sem negócio aberto não tem `negocioId`.
 */
function chaveDoItem(item: ItemDoDia, ordem: number): string {
  return `${item.tipo}-${item.tarefaId ?? item.atividadeId ?? item.negocioId ?? item.organizacaoId ?? ordem}`;
}

/**
 * O rodapé honesto. Metade do RF-MET-04 depende de coisa que ainda não existe, e a
 * tela diz isso em português em vez de fingir que a fila está completa — uma fila
 * curta e verdadeira vale mais que uma fila cheia e falsa.
 *
 * O que uma nota destas não pode fazer é inventar a limitação. Ela dizia que "o
 * coletor do Radar ainda não roda" enquanto havia dezenas de candidatos reais
 * esperando decisão na outra tela: uma nota errada sobre o que falta é pior que
 * nota nenhuma, porque convence quem confia na tela de que não há o que fazer no
 * CRM. O limite verdadeiro é outro, e é permanente — candidato não é alvo de
 * contato até alguém aprovar, então ele nunca entrou nesta fila e continua sendo
 * decidido na Revisão.
 */
function NotaDoQueFalta({ cheia }: { cheia: boolean }) {
  return (
    <NotaRecolhida titulo="O que ainda não entra nesta fila">
      <ul className="flex list-disc flex-col gap-1 pl-4">
        <li>
          A fila mostra no máximo <span className="numerico">15</span> conversas esperando resposta
          por vez, para não empurrar as reuniões e as tarefas para fora da lista. O resto está em{' '}
          <Link href="/conversas" className="underline underline-offset-4 hover:text-foreground">
            Conversas → Responderam
          </Link>
          .
        </li>
        <li>
          Link do Meet e rota otimizada das visitas. A reunião e a visita do dia já entram na fila,
          vindas da Agenda; o que falta é o Google Calendar conectado e a geocodificação dos
          endereços.
        </li>
        <li>
          Candidato esperando revisão. Ele só vira alvo de contato depois de aprovado, então nunca
          entra aqui — a fila de decisão fica em{' '}
          <Link href="/revisao" className="underline underline-offset-4 hover:text-foreground">
            Revisão
          </Link>
          .
        </li>
        {cheia ? (
          <li>
            A fila mostra no máximo <span className="numerico">{LIMITE_DA_FILA}</span> itens de uma
            vez. Hoje ela está cheia: o que ficou de fora tem data mais distante.
          </li>
        ) : null}
      </ul>
    </NotaRecolhida>
  );
}

/**
 * De quem é o dia. Só existe para quem acompanha alguém (admin e gestor), e fica
 * numa linha própria, e não ao lado do "Atualizar": em 390px os dois não cabem
 * juntos com o título. Fora do próprio dia, a frase ao lado repete de quem são os
 * números, porque a saudação lá em cima continua falando com quem entrou.
 */
function SeletorDePessoa({
  pessoas,
  pessoa,
  usuarioId,
  nomeDaPessoa,
  aoTrocar,
}: {
  pessoas: readonly PessoaDoSeletor[];
  pessoa: string;
  usuarioId: string;
  /** `null` no próprio dia. */
  nomeDaPessoa: string | null;
  aoTrocar: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
      <Select value={pessoa} onValueChange={aoTrocar}>
        <SelectTrigger
          className="toque h-11 w-full min-w-52 bg-card sm:w-auto md:h-9"
          aria-label="De quem é o dia"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent>
          {pessoas.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.id === usuarioId ? `${p.nome} (você)` : p.nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {nomeDaPessoa ? (
        <p
          className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"
          role="status"
        >
          <span>
            Você está vendo o dia de{' '}
            <span className="font-medium text-foreground">{nomeDaPessoa}</span>, só para leitura.
          </span>
          <button
            type="button"
            onClick={() => aoTrocar(usuarioId)}
            className="toque min-h-11 cursor-pointer underline underline-offset-4 hover:text-foreground sm:min-h-0"
          >
            Voltar ao meu dia
          </button>
        </p>
      ) : null}
    </div>
  );
}
