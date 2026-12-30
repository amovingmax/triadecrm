'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  BotOff,
  EllipsisVertical,
  ExternalLink,
  Handshake,
  MessageSquarePlus,
  PanelRight,
} from 'lucide-react';

import { PedirAoAssistente } from '@/components/assistente/pedir-ao-assistente';
import { cn } from '@/lib/utils';
import { useMidia } from '@/lib/use-midia';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { formatarProximaAcao } from '@/components/parceiros/formatos';
import { TelefoneRevelavel } from '@/components/parceiros/telefone-revelavel';
import { EmailDaFicha } from '@/components/parceiros/email-da-ficha';
import { DiasSemContato } from '@/components/temperatura';
import { definicaoTemperatura } from '@/components/temperatura/escala-termica';
import { BotaoLigar } from '@/components/ligacao/voz-botao-ligar';
import { MudarEtapa } from '@/components/funis/mudar-etapa';
import {
  BotaoDeLigarNaConversa,
  FaixaDaLigacao,
} from '@/components/ligacao-whatsapp/botao-na-conversa';

import { arquivarConversa } from './acoes';
import { BotaoDeLigar, ItemDaAcao, useAcoesDaConversa } from './acoes-da-conversa';
import { AssumirConversa, useEu } from './assumir-conversa';
import { CONCLUIR_NA_EMPRESA, ConcluirConversa, FaixaDeConcluida } from './concluir-conversa';
import { FaixaDoPerfil, usePerfilDaConversa } from './perfil-da-conversa';
import { FileiraDeNumeros } from './fileira-de-numeros';
import { escolherFio, numerosDaFicha } from './numeros-da-ficha';
import { sugestaoDeTipo } from './perfil-regra';
import { AvisoDeQuemAtende, TransferirConversa } from './transferir-conversa';
import { AtitudeDaConversaNoTopo } from './atitude';
import { CanalNoTopo, ComoChegou } from './canal-de-chegada';
import { EtiquetasDoParceiro } from './etiquetas-do-parceiro';
import { OrigemNoPortal } from './origem-no-portal';
import { AnuncioDaMetaNaConversa } from './anuncio-da-meta';
import { useAnuncioDaMetaDaConversa } from './anuncio-da-meta-dados';
import { origemCurta, useOrigemNoPortal } from './origem-no-portal-dados';
import {
  ESPERA_NA_EMPRESA,
  rotuloDaEspera,
  useConsultaDaEspera,
  useEsperandoDesde,
} from './espera-da-conversa';
import { AvisoWhatsapp } from './aviso-whatsapp';
import { ProvedorDoFio } from './contexto-do-fio';
import { carregarLinhaDoParceiro, chaveDaLinha, CHAVE_CONVERSAS, mensagemDoErro } from './dados';
import { ErroDaTela, EsqueletoLinha } from './estados';
import { contagemDeInteracoes, local } from './formatos';
import {
  ACAO_DA_FOLHA,
  AreaDoFio,
  CLASSE_DA_FAIXA_DA_LIGACAO,
  FichaAoLado,
  GRADE_DAS_ACOES,
  ROTULO_DA_SECAO,
  useAvisoDeNaoLidas,
} from './fio-wpp';
import { AvisoDaJanela, Janela24h, useJanela } from './janela-24h';
import { FunilDaConversa } from './funil';
import { LeituraDaIa } from './leitura-da-ia';
import { ControleDaIa, SeloDaIa } from '@/components/ia-que-atende/na-conversa';
import { SeloDaRetomada } from '@/components/ia-que-atende/retomada';
import { ClienteDeTeste } from '@/components/ia-que-atende/cliente-de-teste';
import { FaixaDoResumoDaPassagem } from '@/components/ia-que-atende/resumo-da-passagem';
import { useLeituraDoFio } from './leitura-do-fio';
import { LinhaDaSituacao } from './linha-da-situacao';
import { LinhaDoTempo } from './linha-do-tempo';
import { JANELA_APERTADA_MIN, montarFio, podeEscreverLivre } from './mensagens';
import { BarraDeBuscaNoFio, BotaoDeBuscarNoFio, MenuDaConversa } from './menu-da-conversa';
import {
  agruparPorDia,
  escolherNegocio,
  montarLinhaDoTempo,
  type CatalogosConversas,
} from './montagem';
import { BotaoDoLinkDaAgenda } from './enviar-link-da-agenda';
import { CaixaDeResposta } from './responder';
import { RespostaGuardada } from '@/components/decisoes/resposta-guardada';
import { FaixaDaEspera } from './ja-resolvi';
import { SITUACAO_NUMA_LINHA } from './situacao-regra';
import { useRolagemNoFim } from './rolagem-no-fim';
import { type DependenciasDaMeta, type FioDaConversa, type ItemConversa } from './tipos';
import { AvatarDaConversa, BotaoRedondo } from './wpp';

/**
 * A coluna da direita: quem é o parceiro, a conversa inteira, e o que dá para
 * fazer agora.
 *
 * ===========================================================================
 * TRÊS ANDARES, E A ORDEM IMPORTA
 * ===========================================================================
 * 1. **Cabeçalho** — a ficha ao lado da conversa que o RF-CON-05 pede: nome,
 *    temperatura, etapa, responsável (dono do negócio) e quem está atendendo o fio
 *    quando não é a mesma pessoa, telefone (revelado pela mesma RPC auditada da
 *    ficha) e a próxima ação combinada.
 * 2. **A conversa**, que rola — mensagens, ligações, visitas e mudanças de etapa
 *    na MESMA coluna cronológica.
 * 3. **O rodapé, que não rola** — o relógio da janela de 24 h e a caixa de
 *    resposta. O rascunho da IA saiu daqui em 06/10/2026 ("a IA não vai me dizer
 *    o que escreve"): quem escreve é quem atende.
 *
 * O rodapé é fixo de propósito. O relógio da janela decide o que pode sair, e
 * uma informação que decide não pode depender de a pessoa ter rolado até o fim:
 * em 390 px, com dez mensagens, ela ficaria fora da tela justamente quando há
 * mais o que ler.
 *
 * A ação de REGISTRAR CONTATO continua sendo um link para `/registrar?org=<id>`,
 * o passo 2 da tela de três toques. Duplicar aqui o formulário criaria uma
 * segunda porta para `registrar_contato`, com outra previsão de temperatura e
 * outra fila offline.
 */
export function Conversa({
  item,
  catalogos,
  setores,
  meta,
  aoVoltar,
  escolhaExplicita,
  mensagemAlvo = null,
  aoChegarNoAlvo,
  fichaAberta,
  aoAlternarFicha,
  fioPedidoId = null,
}: {
  item: ItemConversa;
  catalogos: CatalogosConversas;
  /** Os setores do atendimento (Fase 1): nome no cabeçalho e destino da transferência. */
  setores: readonly { id: number; nome: string }[];
  /** O que ainda depende da Meta, para o aviso não ser um parágrafo fixo. */
  meta: DependenciasDaMeta | null;
  /** Só o celular usa: lá a conversa OCUPA a tela e precisa devolver para a lista. */
  aoVoltar: () => void;
  /** A pessoa ESCOLHEU esta conversa; a que o desktop abre sozinho não conta como lida. */
  escolhaExplicita: boolean;
  /** Abrir já na mensagem que a busca da lista achou (27/10/2026). */
  mensagemAlvo?: string | null;
  aoChegarNoAlvo?: () => void;
  /** A coluna "Dados do contato" ao lado, no computador: vale para todas as conversas. */
  fichaAberta: boolean;
  aoAlternarFicha: () => void;
  /**
   * O número da ficha a pôr em foco (15/12/2026): o do aviso (`?conversa=`).
   * Sem ele, o da mensagem mais recente. Ver `numeros-da-ficha.ts`.
   */
  fioPedidoId?: string | null;
}) {
  // O CABEÇALHO PELA LARGURA (protótipo responsivo, 24/11/2026): abaixo de
  // 1024 px ficam à vista só "Pedir para ligar" (ícone) e o "⋮", que abre a
  // folha com tudo; de 1024 para cima, a fila inteira (buscar, ligar, concluir,
  // painel e o menu "⋮").
  const largo = useMidia('(min-width: 1024px)');
  // A folha de detalhes desce de baixo no celular e abre do lado do tablet para cima.
  const folhaDoLado = useMidia('(min-width: 768px)');
  // A coluna dos dados do contato só aparece a partir de 1280 px (`FichaAoLado`).
  const fichaCabe = useMidia('(min-width: 1280px)');
  const fichaVisivel = fichaAberta && fichaCabe;
  // A coluna ao lado só a partir de 1280 px (e com o painel largo, no toque);
  // onde não cabe, o nome e o botão do painel abrem a folha.
  const painel = useRef<HTMLDivElement>(null);
  const naoCabeAFicha = () =>
    !window.matchMedia('(min-width: 1280px)').matches ||
    (window.matchMedia('(pointer: coarse)').matches && (painel.current?.clientWidth ?? 0) < 672);
  const consulta = useQuery({
    queryKey: chaveDaLinha(item.id),
    queryFn: () => carregarLinhaDoParceiro(item.id),
  });

  const nomeDaPessoa = useMemo(
    () => new Map(catalogos.pessoas.map((p) => [p.id, p.nome])),
    [catalogos.pessoas],
  );

  // O número em foco (15/12/2026): o pedido pelo aviso ou pela fileira de
  // números; sem pedido, o que teve mensagem mais recente. Enquanto a leitura da
  // conversa não volta, vale o que a lista já sabia — assim o relógio da janela
  // não pisca de "nunca" para "aberta" na frente de quem está lendo.
  const [fioEscolhidoId, setFioEscolhidoId] = useState<string | null>(fioPedidoId);
  // Um aviso novo da mesma ficha, com ela já aberta, troca o número em foco
  // (ajuste durante a renderização, sem efeito: ver "you might not need an effect").
  const [pedidoVisto, setPedidoVisto] = useState<string | null>(fioPedidoId);
  if (fioPedidoId !== pedidoVisto) {
    setPedidoVisto(fioPedidoId);
    if (fioPedidoId) setFioEscolhidoId(fioPedidoId);
  }
  const fio = useMemo(() => {
    const fios = consulta.data?.fios ?? [];
    if (fios.length === 0) return item.fio;
    const escolhido = escolherFio(fios, fioEscolhidoId);
    return escolhido ? montarFio(escolhido, nomeDaPessoa) : item.fio;
  }, [consulta.data, item.fio, nomeDaPessoa, fioEscolhidoId]);
  const numeros = useMemo(() => numerosDaFicha(consulta.data?.fios ?? []), [consulta.data]);

  const janela = useJanela(fio?.janelaExpiraEm ?? null);

  const dias = useMemo(() => {
    if (!consulta.data) return [];
    return agruparPorDia(
      montarLinhaDoTempo({
        atividades: consulta.data.atividades,
        historico: consulta.data.historico,
        mensagens: consulta.data.mensagens,
        catalogos,
      }),
    );
  }, [consulta.data, catalogos]);

  // O "por ler" zera ao abrir a conversa e a cada mensagem que chega com ela na
  // frente da pessoa (06/10/2026, ver `leitura-do-fio.ts`). A marca "Nova" e o
  // número do menu são outra pergunta — "alguém respondeu?" — e continuam saindo
  // só com a resposta do time (`semResposta`, em `avisos/regra.ts`). O fio é o
  // da LISTA (`item.fio`): é ele que pinta o número ao lado do nome.
  useLeituraDoFio({
    fioId: item.fio?.id ?? null,
    naoLidas: item.naoLidas,
    ultimaEntradaEm: item.fio?.ultimaEntradaEm ?? null,
    escolhida: escolhaExplicita,
  });

  // Abre no fim e acompanha o fim enquanto a pessoa estiver nele; quem subiu
  // para ler o histórico não é puxado (ver `rolagem-no-fim.ts`).
  const quantosEventos = dias.reduce((soma, dia) => soma + dia.eventos.length, 0);
  const { rolagem, conteudo, aoRolar, soltar, longe, irAoFim } = useRolagemNoFim(
    item.id,
    quantosEventos,
  );
  // O fio de mensagens, em ordem, para o menu de cada balão, a citação, a lupa e
  // as favoritas (27/10/2026). Sai da linha do tempo já montada.
  const mensagensDoFio = useMemo(
    () => dias.flatMap((d) => d.eventos.flatMap((e) => (e.mensagem ? [e.mensagem] : []))),
    [dias],
  );
  const chavesDaConversa = useMemo(() => [chaveDaLinha(item.id)], [item.id]);

  const negocio = consulta.data ? escolherNegocio(consulta.data.negocios) : null;
  const proxima = formatarProximaAcao(negocio?.next_action_at);
  const onde = local(item.bairro, item.cidade);
  const contagem = contagemDeInteracoes(item.interacoes);

  // DUAS COLUNAS, DUAS PALAVRAS.
  //
  // "Responsável" é o dono do NEGÓCIO (`deals.owner_id`) — é por ele que o kanban, a
  // ficha e o filtro da barra perguntam. "Atendendo" é quem cuida do FIO
  // (`conversations.assignee_id`), que é outra pessoa toda vez que alguém assume uma
  // conversa de um negócio que não é seu.
  //
  // Um campo só, mostrando ora um ora outro, dizia "Responsável: Heloísa" no
  // cabeçalho e escondia a mesma conversa quando a Heloísa filtrava "Responsável →
  // Heloísa": a tela afirmava uma coisa com a palavra que o filtro usava para outra.
  // Só aparece quando as duas pessoas são diferentes — repetir o mesmo nome em dois
  // rótulos gastaria uma linha da ficha, que cabe em uma, para não informar nada.
  //
  // Com o time inteiro no mesmo número (14/09/2026), "quem está falando com este
  // parceiro" é a pergunta de toda conversa, e não só quando difere do dono: o
  // campo aparece sempre que existe fio, e diz "você" quando é você.
  const eu = useEu();
  // A FOLHA DE DETALHES do desenho do celular (protótipo A, escolhido em
  // 20/10/2026): etapa, selos, etiquetas, ações e a ficha moram atrás do nome e
  // do "⋯", e a tela fica para a conversa.
  const [folha, setFolha] = useState(false);
  const abrirFicha = () => (naoCabeAFicha() ? setFolha(true) : aoAlternarFicha());
  const atendendo = fio
    ? fio.responsavelId && fio.responsavelId === eu?.id
      ? 'você'
      : (fio.responsavel ?? 'sem nome na base')
    : null;
  const podeAssumir = Boolean(fio && eu?.podeEscrever && fio.responsavelId !== eu.id);
  const setorDoFio =
    fio?.setorId != null ? (setores.find((s) => s.id === fio.setorId)?.nome ?? null) : null;
  // A ETAPA É BOTÃO (14/10/2026): "deixe a opção de selecionar em que etapa do
  // funil o lead está na aba de conversas". Quem escreve muda a etapa daqui, pela
  // mesma folha do Funis; quem não escreve continua lendo a etapa na frase.
  const mudaEtapa = Boolean(eu?.podeEscrever && item.etapa);
  const clientes = useQueryClient();
  const aoMudarEtapa = () => void clientes.invalidateQueries({ queryKey: ['conversas'] });

  // Se o cliente espera resposta nossa, pela regra do banco (09/12/2026, só na Imova).
  const esperandoDesde = useEsperandoDesde(fio?.id ?? null);
  // A frase de contexto do cabeçalho do computador e do topo da folha.
  const contexto = [
    // A temperatura saiu desta linha em 28/09/2026 (ADR-16): a etapa, que já
    // estava ao lado dela, é o que passou a valer.
    mudaEtapa ? null : item.etapa,
    item.funil,
    setorDoFio,
    fio ? rotuloDaEspera(fio.estado, esperandoDesde) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // De qual anúncio dos portais o cliente veio (05/11/2026, só na Imova; na
  // KOMUNE não há consulta): o lead de quem mandou mensagem, achado pela conversa
  // em foco e, sem ela, pela ficha. Só lido e mostrado: nada disso toca no WhatsApp.
  const origemNoPortal = useOrigemNoPortal({ conversaId: fio?.id ?? null, organizacaoId: item.id });
  // De qual anúncio da Meta a conversa veio (08/12/2026, só na Imova): a etiqueta.
  const anuncioDaMeta = useAnuncioDaMetaDaConversa(fio?.id ?? null);

  // O que o cabeçalho de UMA LINHA diz embaixo do nome: a etapa, o anúncio de
  // onde o cliente veio (é o que decide a primeira resposta) e só as exceções.
  // O resto está a um toque, na folha.
  const resumo =
    [
      item.etapa,
      origemCurta(origemNoPortal),
      anuncioDaMeta?.rotulo,
      item.naoContatar ? 'não contatar' : null,
      fio?.roboPausado ? 'robô pausado' : null,
      fio ? rotuloDaEspera(fio.estado, esperandoDesde) : null,
    ]
      .filter(Boolean)
      .join(' · ') || item.funil;

  // E SÓ O QUE É EXCEÇÃO É PÍLULA: quem pediu para não ser contatado, o robô
  // calado, e as etiquetas — que não são rótulo, são o botão de etiquetar. Na
  // folha as pílulas são de dedo (36 px); no computador, de mouse.
  const selos = (naFolha: boolean) => (
    <>
      {mudaEtapa ? (
        <MudarEtapa
          organizacaoId={item.id}
          nome={item.nome}
          etapa={item.etapa}
          aoMudar={aoMudarEtapa}
          className={
            naFolha ? 'h-9 px-3 text-sm text-foreground' : 'h-5 text-[11px] text-foreground'
          }
        />
      ) : null}
      {item.naoContatar ? (
        <Badge
          variant="pilula"
          className={naFolha ? 'h-9 px-3 text-sm font-normal' : 'h-5 px-2 text-[11px] font-normal'}
        >
          não contatar
        </Badge>
      ) : null}
      {fio?.roboPausado ? (
        <Badge
          variant="pilula"
          className={
            naFolha
              ? 'h-9 gap-1.5 px-3 text-sm font-normal'
              : 'h-5 gap-1 px-2 text-[11px] font-normal'
          }
        >
          <BotOff className="size-3" aria-hidden="true" />
          robô pausado
        </Badge>
      ) : null}
      {/* A IA que atende sozinha (Imova, 06/11/2026). */}
      {fio ? <SeloDaIa fioId={fio.id} naFolha={naFolha} /> : null}
      {/* Quando a IA retoma o contato, se o cliente não responder (11/11/2026). */}
      {fio ? <SeloDaRetomada fioId={fio.id} naFolha={naFolha} /> : null}
      {/* A atitude do cliente (29/10/2026) é da CONVERSA: sem fio, não há. */}
      {fio ? (
        <AtitudeDaConversaNoTopo
          conversaId={fio.id}
          podeEscrever={Boolean(eu?.podeEscrever)}
          naFolha={naFolha}
        />
      ) : null}
      <EtiquetasDoParceiro organizacaoId={item.id} podeEditar={Boolean(eu?.podeEscrever)} />
      {/* O lead dos portais (05/11/2026, só na Imova), só leitura. */}
      <OrigemNoPortal conversaId={fio?.id ?? null} organizacaoId={item.id} naFolha={naFolha} />
      {/* O anúncio da Meta de onde veio (08/12/2026, só na Imova), só leitura. */}
      <AnuncioDaMetaNaConversa anuncio={anuncioDaMeta} naFolha={naFolha} />
    </>
  );

  // A ficha em campos: numa linha que quebra, no fio (a partir de 640 px); em
  // lista, na folha do celular. O telefone continua atrás da mesma RPC auditada.
  const campos = (variante: 'linha' | 'folha') => (
    <>
      <Campo variante={variante} rotulo="Onde">
        {onde || 'sem endereço na base'}
      </Campo>
      <Campo variante={variante} rotulo="Categoria">
        {item.categoria ?? 'sem categoria'}
      </Campo>
      <Campo variante={variante} rotulo="Responsável">
        {item.responsavel ?? 'sem dono'}
      </Campo>
      {atendendo ? (
        <Campo variante={variante} rotulo="Atendendo">
          {atendendo}
        </Campo>
      ) : null}
      <Campo variante={variante} rotulo="Último contato">
        <DiasSemContato dias={item.diasSemContato} atencao={item.precisaAtencao} />
        <span>
          (<span className="numerico">{contagem.numero}</span>
          {contagem.palavra})
        </span>
      </Campo>
      <Campo variante={variante} rotulo="Telefone">
        <TelefoneRevelavel
          organizationId={item.id}
          telefone={item.telefone}
          mascarado={item.telefoneMascarado}
          whatsapp={meta?.numeroConfigurado ? 'nenhum' : 'externo'}
          className="justify-end"
        />
      </Campo>
      {/* O e-mail (17/11/2026): o que o cliente escreve na conversa entra sozinho. */}
      <Campo variante={variante} rotulo="E-mail">
        <EmailDaFicha organizationId={item.id} email={item.email} />
      </Campo>
      {negocio?.next_action || proxima ? (
        <Campo variante={variante} rotulo="Próxima ação">
          {/* Até três linhas, e o texto inteiro no `title` (17/11/2026): numa
              linha só, "Buscar novos terrenos na região da …" escondia o que fazer. */}
          <span
            className={cn(
              'line-clamp-3 [overflow-wrap:anywhere]',
              proxima?.atrasada && 'font-medium',
            )}
            title={negocio?.next_action ?? undefined}
          >
            {negocio?.next_action ?? 'combinada'}
          </span>
          {proxima ? (
            <span className="shrink-0 text-muted-foreground" title={proxima.detalhe}>
              {proxima.prefixo.trim()}
              {proxima.numero ? (
                <>
                  {' '}
                  <span className="numerico">{proxima.numero}</span>
                </>
              ) : null}
              {proxima.sufixo}
            </span>
          ) : null}
        </Campo>
      ) : null}
    </>
  );

  const avisoDeNaoLidas = useAvisoDeNaoLidas(dias, item.naoLidas);
  const registrarHref = `/registrar?org=${item.id}`;
  const fichaHref = `/parceiros/${item.id}`;

  // O QUE A FICHA DIZ, num lugar só (03/11/2026): a folha do celular e a coluna
  // "Dados do contato" do computador mostram a mesma coisa — em que pé está, as
  // ações e a ficha. Até aqui o computador espalhava isso pelo cabeçalho e pelo
  // alto da conversa, e as mensagens começavam 200px mais embaixo.
  const ficha = (naFolha: boolean) => (
    <>
      <section aria-label="Em que pé está" className="flex flex-col gap-2">
        <h3 className={ROTULO_DA_SECAO}>Em que pé está</h3>
        <div className="flex flex-wrap items-center gap-1.5">{selos(true)}</div>
      </section>

      {/* A temperatura do Funil e o motivo (30/11/2026, só na Imova, em teste): ao
          lado do que o CRM já usa, para a equipe comparar. */}
      {fio ? (
        <FunilDaConversa
          conversaId={fio.id}
          ficha={{
            organizacaoId: item.id,
            nome: item.nome,
            podeEscrever: Boolean(eu?.podeEscrever),
            aoMudar: aoMudarEtapa,
          }}
        />
      ) : null}

      {/* O canal de chegada (Imova, 06/11/2026) é da CONVERSA: sem fio, não há. */}
      {fio ? <ComoChegou conversaId={fio.id} podeEscrever={Boolean(eu?.podeEscrever)} /> : null}

      <section aria-label="Ações" className="flex flex-col gap-2">
        <h3 className={ROTULO_DA_SECAO}>Ações</h3>
        <div className={GRADE_DAS_ACOES}>
          {podeAssumir && fio ? (
            <AssumirConversa
              fioId={fio.id}
              organizacaoId={item.id}
              className={cn(ACAO_DA_FOLHA, 'col-span-full')}
            />
          ) : null}
          {/* O link da agenda (Imova, 11/11/2026): também com a janela fechada, e
              aí desligado, dizendo por quê. O botão é uma célula da grade como as
              outras, e o porquê ocupa a linha inteira logo embaixo (17/11/2026):
              preso ao bloco do botão, virava um parágrafo de meia coluna. */}
          {fio && eu?.podeEscrever ? (
            <BotaoDoLinkDaAgenda
              conversaId={fio.id}
              organizacaoId={item.id}
              janela={janela}
              naoContatar={item.naoContatar}
              bloqueada={fio.bloqueadaEm !== null}
              className={ACAO_DA_FOLHA}
              classeDoBloco="contents"
              classeDoAviso="col-span-full"
            />
          ) : null}
          {fio && eu?.podeEscrever ? (
            <TransferirConversa
              fioId={fio.id}
              organizacaoId={item.id}
              pessoas={catalogos.pessoas}
              setores={setores}
              className={ACAO_DA_FOLHA}
            />
          ) : null}
          {fio && eu?.podeEscrever ? (
            <ControleDaIa fioId={fio.id} className={ACAO_DA_FOLHA} />
          ) : null}
          {/* Ligar pelo navegador: no cabeçalho só de 1024 px para cima. */}
          {naFolha && eu?.podeEscrever ? (
            <BotaoLigar
              organizationId={item.id}
              temTelefone={Boolean(item.telefone) || item.telefoneMascarado}
              className={cn(ACAO_DA_FOLHA, 'flex-none lg:hidden')}
            />
          ) : null}
          <Button asChild variant="outline" className={ACAO_DA_FOLHA}>
            <Link href={registrarHref}>
              <MessageSquarePlus aria-hidden="true" />
              Registrar contato
            </Link>
          </Button>
          {fio && eu?.podeEscrever ? (
            CONCLUIR_NA_EMPRESA ? (
              <ConcluirConversa
                fioId={fio.id}
                concluidaEm={fio.arquivadaEm}
                tamanho="bloco"
                className={ACAO_DA_FOLHA}
              />
            ) : (
              <Arquivar fio={fio} comNome className={ACAO_DA_FOLHA} />
            )
          ) : null}
          <Button asChild variant="outline" className={ACAO_DA_FOLHA}>
            <Link href={fichaHref}>
              <ExternalLink aria-hidden="true" />
              Abrir a ficha
            </Link>
          </Button>
        </div>
      </section>

      {/* No celular o "⋯" do cabeçalho é a própria folha: fixar, silenciar e
          bloquear moram aqui. No computador eles estão no "⋯" do cabeçalho. */}
      {naFolha && fio ? (
        <section aria-label="Conversa" className="flex flex-col gap-1">
          <h3 className={ROTULO_DA_SECAO}>Conversa</h3>
          <MenuDaConversa
            variante="folha"
            fioId={fio.id}
            bloqueada={fio.bloqueadaEm !== null}
            podeEscrever={Boolean(eu?.podeEscrever)}
            atualizar={chavesDaConversa}
            aoFecharConversa={aoVoltar}
            aoEscolher={() => setFolha(false)}
          />
        </section>
      ) : null}

      <section aria-label="Ficha" className="flex flex-col gap-1">
        <h3 className={ROTULO_DA_SECAO}>Ficha</h3>
        <dl className="flex flex-col">{campos('folha')}</dl>
      </section>

      {fio ? <LeituraDaIa fioId={fio.id} /> : null}
    </>
  );

  const temperatura = item.temperatura;
  const definicao = definicaoTemperatura(temperatura);

  // A SITUAÇÃO NUMA LINHA (29/12/2026, só na Imova): ligar, assumir, transferir, parar a
  // IA e a troca de perfil saem do cabeçalho e das faixas, e vêm todas daqui.
  const mudarPerfil = usePerfilDaConversa();
  const acoes = useAcoesDaConversa({
    fioId: SITUACAO_NUMA_LINHA ? (fio?.id ?? null) : null,
    organizacaoId: SITUACAO_NUMA_LINHA ? item.id : null,
    nome: item.nome,
    temTelefone: Boolean(item.telefone) || item.telefoneMascarado,
    podeEscrever: SITUACAO_NUMA_LINHA && Boolean(eu?.podeEscrever),
    podeAssumir,
    pessoas: catalogos.pessoas,
    setores,
  });
  const leituraDaEspera = useConsultaDaEspera(fio?.id ?? null);
  const alvoDoPerfil =
    item.parceiro !== undefined
      ? {
          organizacaoId: item.id,
          nome: item.nome,
          parceiro: item.parceiro,
          sugestao: sugestaoDeTipo(item),
        }
      : null;
  const primeiroNomeDe = (id: string) => nomeDaPessoa.get(id)?.split(' ')[0] ?? null;
  const outroAtende =
    fio && fio.responsavel && fio.responsavelId !== eu?.id ? fio.responsavel.split(' ')[0] : null;

  const corpo = (
    <div className="flex h-full min-h-0">
      {/* `@container` no painel da conversa: no tablet, o desenho do celular vale
          quando o PAINEL é estreito, e não a tela (`conversa-estreita`, em
          `globals.css`). */}
      <div ref={painel} className="@container flex h-full min-h-0 min-w-0 flex-1 flex-col">
        {/* O CABEÇALHO DO WHATSAPP (03/11/2026): o retrato com o ponto da
            temperatura, o nome e uma linha de contexto; tocar nele abre os dados
            do contato — a folha no celular, a coluna ao lado no computador. À
            direita, só o que se faz toda hora: buscar, ligar, concluir e o "⋯".

            No celular continua UMA LINHA, do protótipo A escolhido em 20/10/2026:
            em três andares sobravam ~300 px para as mensagens num iPhone; numa
            linha, o dobro. */}
        <header className="flex h-14 shrink-0 items-center gap-0.5 border-b md:h-16 border-wpp-linha bg-wpp-painel pr-2.5 pl-1 md:pl-3">
          <BotaoRedondo
            onClick={aoVoltar}
            className="text-foreground md:hidden"
            aria-label="Voltar para a lista de conversas"
          >
            <ArrowLeft aria-hidden="true" />
          </BotaoRedondo>
          <button
            type="button"
            onClick={abrirFicha}
            aria-haspopup="dialog"
            className="toque flex h-[52px] min-w-0 flex-1 items-center gap-3 rounded-[14px] pr-2 pl-1 text-left outline-none hover:bg-foreground/[0.04] focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <AvatarDaConversa nome={item.nome} temperatura={temperatura} tamanho={40} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-base leading-tight font-semibold">{item.nome}</span>
              <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] whitespace-nowrap text-wpp-suave">
                <span
                  className="inline-flex h-[18px] shrink-0 items-center rounded-full px-2 text-[11.5px] font-semibold"
                  style={{ background: definicao.corFundo, color: definicao.corTexto }}
                >
                  {definicao.rotulo}
                </span>
                <span className="truncate">{resumo}</span>
              </span>
            </span>
            <span className="sr-only">: ver a etapa, as etiquetas, as ações e a ficha</span>
          </button>
          {/* O canal de chegada (Imova): o chip abre o porquê e a correção. No
              celular ele mora na folha, em "Como chegou"; com a situação numa linha, na
              gaveta ("Chegou por"). */}
          {fio && !SITUACAO_NUMA_LINHA ? (
            <CanalNoTopo
              conversaId={fio.id}
              podeEscrever={Boolean(eu?.podeEscrever)}
              className="mx-1 py-1.5 max-lg:hidden @max-4xl:hidden"
            />
          ) : null}
          {/* QUEM CABE NO CABEÇALHO (protótipo responsivo, 24/11/2026). Abaixo de
              1024 px só "Pedir para ligar", em ícone, e o "⋯": a lupa, o concluir,
              o ligar pelo navegador, o assumir, a IA e a ficha estão na folha que
              ele abre (o "Assumir" também vem para cima da caixa de escrever). De
              1024 para cima, a fila inteira, e o nome do contato continua vindo
              primeiro: o canal de chegada só com 56rem de painel (ele também está
              em "Como chegou"), o "Assumir" com nome a partir de 48rem, a IA e o
              "Concluir" a partir de 64rem, e o "Pedir para ligar" perde o nome
              quando a coluna dos dados do contato está aberta (17/11/2026: em 1280
              o nome do contato ficava com 12 px). */}
          {fio ? <BotaoDeBuscarNoFio className="max-lg:hidden" /> : null}
          {SITUACAO_NUMA_LINHA ? <BotaoDeLigar acoes={acoes.ligar} compacto={!largo} /> : null}
          {eu?.podeEscrever && !SITUACAO_NUMA_LINHA ? (
            <BotaoLigar
              organizationId={item.id}
              temTelefone={Boolean(item.telefone) || item.telefoneMascarado}
              className="h-10 flex-none rounded-full border-wpp-linha-forte bg-transparent px-3.5 text-[13.5px] max-lg:hidden sm:flex-none md:h-10"
            />
          ) : null}
          {fio && eu?.podeEscrever && !SITUACAO_NUMA_LINHA ? (
            // A pílula de 40 px das outras ações do cabeçalho (o botão é de outro
            // módulo e nasce com 36 px).
            <span
              className={cn(
                'contents',
                largo &&
                  '*:h-10 *:rounded-full *:border-wpp-linha-forte *:bg-transparent *:px-3.5 *:text-[13.5px]',
              )}
            >
              <BotaoDeLigarNaConversa
                conversaId={fio.id}
                nome={item.nome}
                compacto={!largo}
                rotuloPelaLargura={fichaVisivel}
              />
            </span>
          ) : null}
          {podeAssumir && fio && !SITUACAO_NUMA_LINHA ? (
            <AssumirConversa
              fioId={fio.id}
              organizacaoId={item.id}
              rotuloPelaLargura
              className="rounded-full max-lg:hidden lg:h-10"
            />
          ) : null}
          {/* A IA que atende (Imova, 06/11/2026): o estado e o "parar" a um toque. */}
          {fio && eu?.podeEscrever && !SITUACAO_NUMA_LINHA ? (
            <ControleDaIa fioId={fio.id} variante="pilula" className="ml-1 max-lg:hidden" />
          ) : null}
          {fio && eu?.podeEscrever && !SITUACAO_NUMA_LINHA ? (
            CONCLUIR_NA_EMPRESA ? (
              <ConcluirConversa
                fioId={fio.id}
                concluidaEm={fio.arquivadaEm}
                rotuloPelaLargura
                className="mx-0.5 border-transparent max-lg:hidden @5xl:border-wpp-linha-forte"
              />
            ) : (
              <Arquivar fio={fio} className="max-lg:hidden" />
            )
          ) : null}
          {SITUACAO_NUMA_LINHA ? null : (
            <BotaoRedondo
              onClick={abrirFicha}
              aria-pressed={fichaVisivel}
              aria-label={fichaVisivel ? 'Fechar os dados do contato' : 'Ver os dados do contato'}
              className="max-lg:hidden"
            >
              <PanelRight aria-hidden="true" />
            </BotaoRedondo>
          )}
          {/* De 1024 para cima: o menu "⋯". Abaixo: o "⋯" abre a folha, que tem tudo. */}
          {fio ? (
            <span className="hidden lg:contents">
              <MenuDaConversa
                fioId={fio.id}
                bloqueada={fio.bloqueadaEm !== null}
                podeEscrever={Boolean(eu?.podeEscrever)}
                atualizar={chavesDaConversa}
                aoFecharConversa={aoVoltar}
                concluidaEm={fio.arquivadaEm}
                registrarHref={registrarHref}
                fichaHref={fichaHref}
                acoes={
                  SITUACAO_NUMA_LINHA ? (
                    <>
                      {[acoes.assumir, acoes.transferir, acoes.ia].map((a) =>
                        a ? <ItemDaAcao key={a.id} acao={a} /> : null,
                      )}
                      {alvoDoPerfil && !alvoDoPerfil.parceiro && mudarPerfil && eu?.podeEscrever ? (
                        <DropdownMenuItem onSelect={() => mudarPerfil.pedirParceiro(alvoDoPerfil)}>
                          <Handshake aria-hidden="true" />
                          Mudar para Parceiro
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem onSelect={abrirFicha}>
                        <PanelRight aria-hidden="true" />
                        {fichaVisivel ? 'Fechar os dados do contato' : 'Dados do contato'}
                      </DropdownMenuItem>
                    </>
                  ) : undefined
                }
              />
            </span>
          ) : null}
          <BotaoRedondo
            onClick={() => setFolha(true)}
            aria-label="Mais: etapa, etiquetas, ações e ficha"
            className={cn(fio && 'lg:hidden')}
          >
            <EllipsisVertical aria-hidden="true" />
          </BotaoRedondo>
        </header>

        {SITUACAO_NUMA_LINHA && fio ? (
          <>
            <LinhaDaSituacao
              key={fio.id}
              fioId={fio.id}
              nome={item.nome.split(' ')[0] ?? item.nome}
              janela={janela}
              concluida={
                fio.arquivadaEm
                  ? {
                      em: fio.arquivadaEm,
                      por: fio.arquivadaPor,
                      semPessoa: fio.concluidaSemPessoa,
                    }
                  : null
              }
              naoContatar={item.naoContatar}
              podeEscrever={Boolean(eu?.podeEscrever)}
              responsavel={fio.responsavel}
              souEu={fio.responsavelId !== null && fio.responsavelId === eu?.id}
              temperatura={temperatura}
              proximaAcaoEm={negocio?.next_action_at ?? null}
              espera={{
                desde: esperandoDesde,
                falhou: ESPERA_NA_EMPRESA && leituraDaEspera.isError,
              }}
              carregando={consulta.isPending}
              falhou={consulta.isError}
              aoTentarDeNovo={() => void consulta.refetch()}
              acoes={acoes}
              perfil={
                alvoDoPerfil
                  ? {
                      alvo: alvoDoPerfil,
                      ganhou: Boolean(item.ganhou),
                      podeMudar: Boolean(eu?.podeEscrever),
                    }
                  : null
              }
              chegouPor={
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <CanalNoTopo conversaId={fio.id} podeEscrever={Boolean(eu?.podeEscrever)} />
                  {anuncioDaMeta?.rotulo ?? origemCurta(origemNoPortal)}
                </span>
              }
              nomeDe={primeiroNomeDe}
            />
            {acoes.dialogos}
          </>
        ) : null}

        <BarraDeBuscaNoFio />

        <FileiraDeNumeros
          numeros={numeros}
          emFoco={fio?.id ?? null}
          aoEscolher={setFioEscolhidoId}
        />
        {fio && !SITUACAO_NUMA_LINHA ? (
          <FaixaDeConcluida
            fioId={fio.id}
            concluidaEm={fio.arquivadaEm}
            concluidaPor={fio.arquivadaPor}
            semPessoa={fio.concluidaSemPessoa}
            podeReabrir={Boolean(eu?.podeEscrever)}
          />
        ) : null}
        {/* OS AVISOS NUMA FAIXA PRÓPRIA (protótipo responsivo, 24/11/2026): a
            ligação perdida e a janela de 24 h, de largura toda, acima das
            mensagens. A janela era uma pílula por cima da primeira mensagem. */}
        {fio && !SITUACAO_NUMA_LINHA ? (
          <div className="flex shrink-0 flex-col">
            <FaixaDaLigacao conversaId={fio.id} className={CLASSE_DA_FAIXA_DA_LIGACAO} />
            <AvisoDaJanela estado={janela} />
            {/* A IA passou este cliente e ninguém respondeu ainda: o resumo no topo (11/11/2026). */}
            <FaixaDoResumoDaPassagem fioId={fio.id} />
          </div>
        ) : null}
        {/* Clientes e Parceiros (Imova, 23/11/2026): o perfil e a troca dele. */}
        {alvoDoPerfil && !(SITUACAO_NUMA_LINHA && fio) ? (
          <FaixaDoPerfil
            alvo={alvoDoPerfil}
            ganhou={Boolean(item.ganhou)}
            podeMudar={Boolean(eu?.podeEscrever)}
            nomeDe={primeiroNomeDe}
          />
        ) : null}

        <Sheet open={folha} onOpenChange={setFolha}>
          <SheetContent
            side={folhaDoLado ? 'right' : 'bottom'}
            className={cn(
              '@container gap-5 overflow-y-auto px-4 pt-4 pb-[calc(var(--area-segura-inferior)+1.25rem)]',
              folhaDoLado ? 'w-full sm:max-w-[400px]' : 'max-h-[88svh] rounded-t-2xl',
            )}
          >
            <SheetHeader className="flex-row items-center gap-3 p-0 pr-12 text-left">
              <AvatarDaConversa
                nome={item.nome}
                temperatura={temperatura}
                tamanho={48}
                anel="var(--background)"
              />
              <div className="min-w-0">
                <SheetTitle className="font-heading text-lg leading-tight">{item.nome}</SheetTitle>
                <SheetDescription className="text-[13px]">
                  {[item.funil, setorDoFio, fio ? rotuloDaEspera(fio.estado, esperandoDesde) : null]
                    .filter(Boolean)
                    .join(' · ')}
                </SheetDescription>
              </div>
            </SheetHeader>
            <PedirAoAssistente aoAbrir={() => setFolha(false)} />
            {ficha(true)}
          </SheetContent>
        </Sheet>

        {/* A CONVERSA NO PAPEL DE PAREDE (03/11/2026): só as mensagens e o que
            aconteceu entre elas. Endereço, categoria e a leitura da IA foram para
            os dados do contato; o relógio da janela é a pílula grudada no alto. */}
        <AreaDoFio
          rolagem={rolagem}
          conteudo={conteudo}
          aoRolar={aoRolar}
          longe={longe}
          irAoFim={irAoFim}
        >
          <AvisoWhatsapp meta={meta} compacto className="mx-auto my-3 w-full max-w-xl" />

          {consulta.isPending ? (
            <EsqueletoLinha />
          ) : consulta.isError ? (
            <ErroDaTela
              causa={mensagemDoErro(consulta.error)}
              aoTentar={() => void consulta.refetch()}
            />
          ) : dias.length === 0 ? (
            <SemHistorico organizacaoId={item.id} />
          ) : (
            <LinhaDoTempo dias={dias} nomeDoParceiro={item.nome} naoLidas={avisoDeNaoLidas} />
          )}
        </AreaDoFio>

        {/* O rodapé não rola com a conversa: o relógio decide o que pode sair, e
            decisão não pode depender de a pessoa ter chegado ao fim da leitura.
            O teto é 42% DO PAINEL, não da tela (`dvh`) — com `dvh` ele cabia na
            janela e mesmo assim espremia a conversa contra o cabeçalho, porque o
            painel é menor que a janela. No celular o rodapé cresce até 60% (a
            caixa cresce para baixo, linha a linha) e respeita a barrinha do
            iPhone — zero com o teclado aberto. */}
        <div className="max-h-[42%] shrink-0 space-y-2 overflow-y-auto border-t border-wpp-linha bg-wpp-painel2 px-2 py-1.5 max-md:max-h-[60%] max-md:pb-[calc(0.375rem+var(--folga-inferior,0px))] md:px-3 md:py-2.5">
          {/* O cartão inteiro da janela só volta quando ela está APERTADA — aí a
              regra importa de novo, porque a decisão muda em minutos. */}
          {fio &&
          !SITUACAO_NUMA_LINHA &&
          janela.situacao === 'aberta' &&
          janela.restanteMin <= JANELA_APERTADA_MIN ? (
            <Janela24h estado={janela} className="mx-1" />
          ) : null}
          {/* Quem atende, logo acima da caixa: quem vai responder precisa saber
              se está respondendo no lugar de alguém. */}
          {/* Abaixo de 1024 px o "Assumir" sai do cabeçalho (não cabe na linha) e vem
              para cá, onde a pessoa já está com o dedo: no fim da frase do aviso,
              e não num bloco de largura inteira embaixo dele (16/11/2026), que
              comia 52 px da conversa num celular de 667. Quem pode assumir é
              sempre quem não está atendendo, então o aviso sempre aparece junto. */}
          {fio && !SITUACAO_NUMA_LINHA ? (
            <AvisoDeQuemAtende
              fioId={fio.id}
              atendente={fio.responsavel}
              paraMim={fio.responsavelId === eu?.id}
              nomeDaPessoa={nomeDaPessoa}
              acao={
                podeAssumir ? (
                  <AssumirConversa
                    fioId={fio.id}
                    organizacaoId={item.id}
                    className="my-0.5 ml-1.5 h-9 px-3 align-middle text-[13px] lg:hidden"
                  />
                ) : null
              }
            />
          ) : null}
          {/* A resposta decidida com a janela fechada (28/12/2026, só na Imova): sai
              sozinha quando o cliente escrever. */}
          {fio && !SITUACAO_NUMA_LINHA ? (
            <RespostaGuardada conversaId={fio.id} nome={item.nome} />
          ) : null}
          {/* Quem espera há mais de uma hora (22/12/2026, só na Imova): "Já resolvi"
              para quem falou com o cliente por fora do CRM. */}
          {fio && eu?.podeEscrever && !SITUACAO_NUMA_LINHA ? (
            <FaixaDaEspera conversaId={fio.id} nome={item.nome} desde={esperandoDesde} />
          ) : null}
          {/* Só no computador de teste e só na conversa do treino da IA. */}
          {fio ? <ClienteDeTeste fioId={fio.id} className="mx-1" /> : null}
          <CaixaDeResposta
            fio={fio}
            janela={janela}
            organizacaoId={item.id}
            naoContatar={item.naoContatar}
            dica={SITUACAO_NUMA_LINHA && outroAtende ? `Responder por ${outroAtende}` : undefined}
          />
        </div>
      </div>

      {fichaAberta ? (
        <FichaAoLado aoFechar={aoAlternarFicha}>
          <div className="flex flex-col items-center gap-2 text-center">
            <AvatarDaConversa nome={item.nome} temperatura={temperatura} tamanho={72} />
            <p className="text-lg leading-tight font-semibold">{item.nome}</p>
            <p className="text-[13px] text-wpp-suave">{contexto || item.funil}</p>
          </div>
          {ficha(false)}
        </FichaAoLado>
      ) : null}
    </div>
  );

  // Sem fio de WhatsApp não há mensagem a responder, reagir ou procurar.
  if (!fio) return corpo;
  return (
    <ProvedorDoFio
      fioId={fio.id}
      mensagens={mensagensDoFio}
      janelaAberta={podeEscreverLivre(janela)}
      bloqueada={fio.bloqueadaEm !== null}
      nomeDoParceiro={item.nome}
      temNegocio={negocio !== null}
      proximaAcaoDoNegocio={negocio?.next_action ?? null}
      atualizar={chavesDaConversa}
      soltarRolagem={soltar}
      mensagemAlvo={mensagemAlvo}
      aoChegarNoAlvo={aoChegarNoAlvo}
    >
      {corpo}
    </ProvedorDoFio>
  );
}

/**
 * Um campo da ficha, em linha: o rótulo miúdo, o valor no tom do texto, e o
 * ponto médio separando um do outro. Sem `<div>` entre `<dl>` e `<dt>` — a
 * marcação da lista de definições é o que faz um leitor de tela ler "Onde:
 * Capim Macio, Natal" em vez de duas frases soltas.
 */
/**
 * Arquivar e desarquivar — o "apagar o chat" que o Rafael pediu em 29/09/2026.
 *
 * É um ícone, e não um botão com texto, por uma razão de proporção: quem abre
 * uma conversa vai responder, não arrumar a lista. Arquivar acontece uma vez na
 * vida de cada fio, e um botão largo para isso empurraria "Assumir" — que é a
 * ação do dia — para fora da linha no celular.
 *
 * SEM CONFIRMAÇÃO, e isso é decisão: nada é destruído, o próprio botão desfaz,
 * e a conversa volta sozinha se o parceiro escrever. Diálogo de confirmação
 * para o que se desfaz num clique é imposto que ninguém lê.
 */
function Arquivar({
  fio,
  comNome = false,
  className,
}: {
  fio: FioDaConversa;
  /** Na folha do celular: botão inteiro, com o nome da ação. */
  comNome?: boolean;
  className?: string;
}) {
  const clientes = useQueryClient();
  const arquivada = fio.arquivadaEm !== null;
  const acao = useMutation({
    mutationFn: () => arquivarConversa(fio.id, !arquivada),
    onSuccess: () => {
      void clientes.invalidateQueries({ queryKey: CHAVE_CONVERSAS });
      toast.success(
        arquivada ? 'Conversa de volta na lista.' : 'Conversa arquivada.',
        arquivada
          ? undefined
          : {
              description: 'Ela volta sozinha se o parceiro escrever.',
              action: { label: 'Desfazer', onClick: () => acao.mutate() },
            },
      );
    },
    onError: (e) => toast.error(mensagemDoErro(e)),
  });

  const rotulo = arquivada ? 'Desarquivar conversa' : 'Arquivar conversa';
  if (comNome) {
    return (
      <Button
        variant="outline"
        className={className}
        disabled={acao.isPending}
        onClick={() => acao.mutate()}
      >
        {arquivada ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
        {arquivada ? 'Desarquivar' : 'Arquivar'}
      </Button>
    );
  }
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn('toque size-11 md:size-9', className)}
      disabled={acao.isPending}
      onClick={() => acao.mutate()}
      title={arquivada ? 'Trazer de volta para a lista' : 'Arquivar: tira da lista, não apaga nada'}
    >
      {arquivada ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
      <span className="sr-only">{rotulo}</span>
    </Button>
  );
}

function Campo({
  rotulo,
  children,
  variante = 'linha',
}: {
  rotulo: string;
  children: React.ReactNode;
  /** `folha`: um campo por linha, rótulo à esquerda e valor à direita, na folha do celular. */
  variante?: 'linha' | 'folha';
}) {
  if (variante === 'folha') {
    return (
      <div className="flex min-w-0 items-baseline justify-between gap-4 border-t border-hairline py-2.5 text-sm first:border-t-0">
        <dt className="shrink-0 text-muted-foreground">{rotulo}</dt>
        <dd className="flex min-w-0 flex-wrap items-baseline justify-end gap-1 text-right text-foreground">
          {children}
        </dd>
      </div>
    );
  }
  return (
    // `div` entre `dl` e o par é HTML5 válido e é o que mantém rótulo e valor
    // juntos quando a linha quebra: sem ele, em 390 px o "Categoria:" ficava no
    // fim de uma linha e o valor no começo da seguinte, colado no campo errado.
    <div className="flex min-w-0 items-baseline gap-1">
      <dt className="shrink-0 text-[11px] after:content-[':']">{rotulo}</dt>
      <dd className="flex min-w-0 items-baseline gap-1 text-foreground">{children}</dd>
    </div>
  );
}

/**
 * Nem o import da lista-semente aparece: é o caso de um parceiro cadastrado à mão,
 * sem nenhuma atividade, sem negócio e sem mensagem. Raro na base atual, mas é o
 * estado que qualquer cadastro rápido produz no primeiro segundo de vida.
 */
function SemHistorico({ organizacaoId }: { organizacaoId: string }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-hairline px-4 py-6">
      <div className="space-y-1">
        <p className="font-heading font-medium">Nada aconteceu com este parceiro ainda</p>
        <p className="max-w-prose text-sm text-muted-foreground">
          A linha do tempo começa no primeiro contato. Registre a ligação, a visita ou a mensagem e
          ela aparece aqui, com o desfecho e a etapa para onde o negócio foi.
        </p>
      </div>
      <Button asChild className="toque h-11 md:h-9">
        <Link href={`/registrar?org=${organizacaoId}`}>
          <MessageSquarePlus aria-hidden="true" />
          Registrar o primeiro contato
        </Link>
      </Button>
    </div>
  );
}
