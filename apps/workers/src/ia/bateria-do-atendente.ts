/**
 * `workers ai --ensaio=bateria`: a bateria de ensaio da IA que atende da Imova contra o
 * modelo de verdade (23/11/2026).
 *
 * Os 40 casos e a régua moram em `packages/prompts` (`atendente-imova/bateria.ts`) e são
 * provados sem rede no `pnpm test`. Aqui cada caso vai ao modelo pelo MESMO caminho da IA
 * que atende (`atendente.ts`): a base de produção (`ia_atendente_base`, caderno e imóveis
 * do dia), o modelo da configuração, a v7 com a busca no mapa quando o worker tem mapa,
 * a pseudonimização, a auditoria e o freio do orçamento. A resposta é reidratada e limpa
 * como a que o cliente leria, passa pela régua e, se pedido, pela IA avaliadora
 * (`avaliacao-do-atendimento@v2`), que dá a nota como dá às conversas reais.
 *
 * O que NÃO faz: não lê nem grava conversa, não chama `ia_atendente_responder` nem
 * nenhuma função que mande mensagem, não mexe no caderno nem nos anúncios. Grava só o que
 * toda chamada de IA grava (a linha em `ai_runs`, sem conversa, que é o que o freio do
 * orçamento conta) e o cache do mapa (`ia_lugares_no_mapa`), como uma busca real.
 *
 * O teto (`--teto`, em US$) é conferido antes de cada caso: passou, a rodada para e diz
 * até onde foi. O freio do orçamento do mês (`ia_pode_gastar`) continua valendo por cima.
 */
import {
  type ACOES_DA_IA_NO_DIA,
  type CasoDaBateria,
  type EntradaDaAvaliacao,
  type EntradaDoAtendenteV6,
  type PromptVersionado,
  type SaidaDaAvaliacaoV2,
  type SaidaDoAtendenteV6,
  type SaidaDoAtendenteV8,
  type SaidaDoAtendenteV9,
  type SaidaDoAtendenteV10,
  type SaidaDoAtendenteV13,
  type SaidaDoAtendenteV19,
  type SaidaDoAtendenteV20,
  type SaidaDoAtendenteV21,
  type FotosQueAIaManda,
  MAX_BUSCAS_NO_MAPA,
  MAX_BUSCAS_PERTO,
  MAX_VOLTAS_DO_ATENDENTE,
  MAX_VOLTAS_DO_ATENDENTE_V11,
  atendenteImovaV6,
  atendenteImovaV7,
  atendenteImovaV8,
  atendenteImovaV9,
  atendenteImovaV10,
  atendenteImovaV11,
  atendenteImovaV12,
  atendenteImovaV13,
  atendenteImovaV14,
  atendenteImovaV15,
  atendenteImovaV16,
  atendenteImovaV17,
  atendenteImovaV18,
  atendenteImovaV19,
  atendenteImovaV20,
  atendenteImovaV21,
  avaliacaoDoAtendimentoV2,
  casosDaBateria,
  conferirCasoDaBateria,
  entradaDoCaso,
  lerFotosQueAIaManda,
  lerVantagensDoBanco,
  quandoDaFala,
  reidratar,
  sistemaComBaseV6,
  sistemaComBaseV7,
  sistemaComBaseV8,
  sistemaComBaseV9,
  sistemaComBaseV10,
  sistemaComBaseV11,
  sistemaComBaseV12,
  sistemaComBaseV13,
  sistemaComBaseV14,
  sistemaComBaseV15,
  sistemaComBaseV16,
  sistemaComBaseV17,
  sistemaComBaseV18,
  sistemaComBaseV19,
  sistemaComBaseV20,
  sistemaComBaseV21,
  semAsCruzadas,
  MAX_VOLTAS_DO_ATENDENTE_V18,
} from '@komune/prompts';

import { ErroDaEsteira } from '../fila/esteira';
import {
  baseDoBanco,
  fotosQueAIaManda,
  limparTexto,
  modeloEscolhido,
  semOCalendlyNoTexto,
  semOLinkDaAgenda,
  soOPrimeiroNome,
} from './atendente';
import { type UsoDaBusca, ferramentaBuscarNoMapa } from './busca-no-mapa';
import { blocoDaReleitura } from './do-caderno';
import { type UsoDoPerto, ferramentaBuscarPertoDoImovel } from './perto-do-imovel';
import { type UsoDaConferencia, ferramentaConferirPrecoDoMercado } from './preco-do-mercado';
import {
  type ContextoDaIa,
  OrcamentoEsgotadoError,
  executar,
  executarComFerramentas,
} from './execucao';

/** O aviso que o CRM manda quando a IA passa sem texto (`ia.atendente.aviso_corretor`). */
const AVISO_PADRAO = 'Vou verificar isso direitinho e já te retorno por aqui.';

export interface OpcoesDaBateria {
  /**
   * 20 (vigente desde 22/12/2026: a v19 com o álbum de Pipa inteiro),
   * 19 (21/12/2026: a v18 com as fotos resumidas e o "tá caro"), 18, 17,
   * 16 (17/12/2026: a v15 com o áudio do cliente lido como conversa),
   * 15 (17/12/2026: mais independência e o lead mais quente),
   * 14 (desde 14/12/2026: a v13 com as fotos que vão de novo), 13 (desde
   * 08/12/2026: a v12 com AS FOTOS DO IMÓVEL), 12 (a v11 com a ficha do
   * Corretor), 11
   * (o que o cliente busca, a valorização e as vantagens de mercado), 10 (o
   * aviso de decisão), 9 (pedido de visita), 8 (foto), 7 (mapa) ou 6 (sem mapa).
   */
  readonly versao: 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21;
  /** Quantas vezes cada caso roda (a IA não responde sempre igual). */
  readonly repeticoes: number;
  /** Teto da rodada inteira, em US$, conferido antes de cada caso. */
  readonly tetoUsd: number;
  /** Chamar a IA avaliadora em cada resposta. */
  readonly juiza: boolean;
  /** Só estes casos (ids); vazio, todos. */
  readonly casos?: readonly string[];
  /**
   * Notas do caderno trocadas só neste ensaio (24/11/2026): o texto novo de uma nota que
   * existe, pelo id, para testar antes de gravar. Nada vai para o banco.
   */
  readonly trocasDoCaderno?: readonly { readonly id: number; readonly texto: string }[];
  /**
   * As fotos que a IA pode mandar (v13), só neste ensaio (`BATERIA_FOTOS_B64`), para testar
   * antes de a lista existir no banco. Ausente: a lista do banco; sem a porta no banco, vazia.
   */
  readonly fotosLiberadas?: readonly FotosQueAIaManda[];
}

/** As trocas do caderno a partir do ambiente (JSON em base64); inválido, nenhuma. */
export function trocasDoCadernoDoAmbiente(
  valor: string | undefined,
): { id: number; texto: string }[] {
  if (valor === undefined || valor.trim() === '') return [];
  try {
    const lido: unknown = JSON.parse(Buffer.from(valor, 'base64').toString('utf8'));
    if (!Array.isArray(lido)) return [];
    return lido.filter(
      (n): n is { id: number; texto: string } =>
        typeof n === 'object' &&
        n !== null &&
        typeof (n as { id?: unknown }).id === 'number' &&
        typeof (n as { texto?: unknown }).texto === 'string',
    );
  } catch {
    return [];
  }
}

/**
 * A lista das fotos liberadas do ensaio, a partir do ambiente (JSON em base64). Ausente ou
 * inválida: null (a bateria lê a do banco).
 */
export function fotosLiberadasDoAmbiente(valor: string | undefined): FotosQueAIaManda[] | null {
  if (valor === undefined || valor.trim() === '') return null;
  try {
    const lido: unknown = JSON.parse(Buffer.from(valor, 'base64').toString('utf8'));
    return Array.isArray(lido) ? lerFotosQueAIaManda(lido) : null;
  } catch {
    return null;
  }
}

export interface NotaDaJuiza {
  readonly duvida: number | null;
  readonly informacao: number | null;
  readonly satisfacao: number | null;
  readonly interesse: string;
  readonly lacuna: string;
  readonly melhorar: string | null;
}

export interface RespostaDaBateria {
  readonly caso: string;
  readonly rodada: number;
  readonly acao: SaidaDoAtendenteV6['acao'] | null;
  readonly mensagem: string;
  readonly agenda: SaidaDoAtendenteV6['agenda'];
  readonly buscas: readonly string[];
  /**
   * A foto para confirmar que a IA pediu (v8). `existe`: o banco acha a capa; null quando
   * não deu para perguntar (banco ainda sem a porta da foto).
   */
  readonly foto: {
    readonly imovelCodigo: string;
    readonly legenda: string;
    readonly existe: boolean | null;
  } | null;
  /** O pedido de visita que a IA devolveu (v9). */
  readonly visita?: {
    readonly imovelCodigo: string;
    readonly data: string | null;
    readonly periodo: string | null;
    readonly comoDisse: string;
  } | null;
  /** A decisão que a IA pediu aos admins (v10). */
  readonly decisao?: {
    readonly tipo: 'proposta' | 'pergunta';
    readonly valorProposto: number | null;
    readonly pergunta: string;
    readonly sugestoes: readonly string[];
  } | null;
  /**
   * As fotos do imóvel que a IA pediu (v13). `de`: o anúncio cujas fotos iriam, pela lista
   * da rodada; null quando o código não está na lista. A bateria nunca copia nem manda.
   */
  readonly fotos?: {
    readonly imovelCodigo: string;
    readonly de: string | null;
    /** Quais fotos (v19): as principais ou as outras; null antes da v19. */
    readonly quais?: 'principais' | 'outras' | null;
  } | null;
  readonly motivo: string;
  readonly confianca: number | null;
  readonly falhas: readonly string[];
  readonly nota: NotaDaJuiza | null;
  readonly custoUsd: number;
}

export interface ResultadoDaBateria {
  readonly promptVersion: string;
  readonly modelo: string;
  readonly baseVersao: unknown;
  readonly inicio: string;
  readonly fim: string;
  readonly repeticoes: number;
  readonly tetoUsd: number;
  /** A rodada parou antes do fim (teto ou orçamento do mês). */
  readonly parouEm: string | null;
  readonly respostas: readonly RespostaDaBateria[];
  readonly custoUsd: number;
}

async function rpc<T>(
  contexto: ContextoDaIa,
  funcao: string,
  argumentos: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await contexto.cliente.rpc(funcao, argumentos);
  if (error) throw new ErroDaEsteira(funcao, error.message);
  return data as T;
}

/** A ação do atendente como a avaliadora a conhece (`ia_respostas.acao`). */
function acaoNoDia(acao: SaidaDoAtendenteV6['acao']): (typeof ACOES_DA_IA_NO_DIA)[number] {
  switch (acao) {
    case 'passar_para_corretor':
      return 'passou_para_pessoa';
    case 'enviar_link_da_agenda':
      return 'enviou_link';
    case 'nao_responder':
      return 'nao_respondeu';
    case 'responder':
    default:
      return 'respondeu';
  }
}

/** O que o cliente veria: o texto, o aviso padrão na passagem sem texto, o link no fim. */
function oQueSaiu(
  acao: SaidaDoAtendenteV6['acao'],
  mensagem: string,
  legendaDaFoto: string | null = null,
): string {
  if (acao === 'passar_para_corretor' && mensagem === '') return AVISO_PADRAO;
  if (acao === 'enviar_link_da_agenda') return `${mensagem}\n\n[link da agenda]`.trim();
  if (legendaDaFoto !== null) return `${mensagem}\n\n[foto do imóvel] ${legendaDaFoto}`;
  return mensagem;
}

/** A entrada da avaliadora: a conversa do caso mais a resposta, num dia só. */
export function entradaDaJuiza(
  caso: CasoDaBateria,
  acao: SaidaDoAtendenteV6['acao'],
  saiu: string,
): EntradaDaAvaliacao {
  const entrada = entradaDoCaso(caso);
  const quando = quandoDaFala(caso.agora, 0);
  return {
    leadId: entrada.leadId,
    dia: caso.agora.slice(0, 10),
    respostas: 1,
    acoes: [{ acao: acaoNoDia(acao), quando }],
    atitudeAntes: null,
    atitudeDepois: null,
    mensagens: [
      ...entrada.mensagens.map((m) => ({
        messageId: m.messageId,
        de: m.de === 'sistema' ? ('automatica' as const) : m.de,
        quando: m.quando,
        texto: (m.texto ?? '').slice(0, 1200),
      })),
      {
        messageId: `m${entrada.mensagens.length + 1}`,
        de: 'ia' as const,
        quando,
        texto: saiu.slice(0, 1200),
      },
    ],
  };
}

export async function rodarBateria(
  contexto: ContextoDaIa,
  opcoes: OpcoesDaBateria,
): Promise<ResultadoDaBateria> {
  if (contexto.empresa !== 'imova')
    throw new Error('a bateria é da IA que atende, que só existe na Imova');
  const comMapa = opcoes.versao >= 7;
  const comFoto = opcoes.versao >= 8;
  const comVisita = opcoes.versao >= 9;
  const comDecisao = opcoes.versao >= 10;
  const comPerto = opcoes.versao >= 11;
  const comFotos = opcoes.versao >= 13;
  const mapa = contexto.mapa;
  if (
    comMapa &&
    (mapa === undefined || typeof contexto.modelo.conversarComFerramentas !== 'function')
  ) {
    throw new Error(
      `a v${opcoes.versao} precisa do mapa no worker (NOMINATIM_USER_AGENT); sem ele, rode com --versao=6`,
    );
  }

  const lida = baseDoBanco.parse(await rpc(contexto, 'ia_atendente_base', {}));
  // Id negativo é nota NOVA, só no ensaio (27/11/2026: a FICHA que nasce de uma resposta
  // guardada); id positivo troca a nota que existe.
  const trocas = new Map(
    (opcoes.trocasDoCaderno ?? []).filter((n) => n.id > 0).map((n) => [n.id, n.texto]),
  );
  const novas = (opcoes.trocasDoCaderno ?? [])
    .filter((n) => n.id < 0)
    .map((n) => ({ id: 900_000 - n.id, texto: n.texto, origem: 'resposta' }));
  const faltam = [...trocas.keys()].filter((id) => !lida.caderno.some((k) => k.id === id));
  if (faltam.length > 0) throw new Error(`nota do caderno que não existe: ${faltam.join(', ')}`);
  const base = {
    ...lida,
    caderno: [...lida.caderno, ...novas].map((k) => ({
      ...k,
      texto: semOLinkDaAgenda(trocas.get(k.id) ?? k.texto),
    })),
  };
  const modelo = (await modeloEscolhido(contexto)) as typeof atendenteImovaV6.modelo;
  // As fotos liberadas (v13): as do ensaio, senão as do banco, senão nenhuma.
  const fotosLiberadas: readonly FotosQueAIaManda[] = !comFotos
    ? []
    : (opcoes.fotosLiberadas ?? (await fotosQueAIaManda(contexto)) ?? []);
  const prompt: PromptVersionado<
    EntradaDoAtendenteV6,
    | SaidaDoAtendenteV6
    | SaidaDoAtendenteV8
    | SaidaDoAtendenteV9
    | SaidaDoAtendenteV10
    | SaidaDoAtendenteV13
    | SaidaDoAtendenteV19
    | SaidaDoAtendenteV20
    | SaidaDoAtendenteV21
  > = comFotos
    ? opcoes.versao >= 21
      ? { ...atendenteImovaV21, modelo, sistema: sistemaComBaseV21(base, fotosLiberadas) }
      : opcoes.versao >= 20
      ? { ...atendenteImovaV20, modelo, sistema: sistemaComBaseV20(base, fotosLiberadas) }
      : opcoes.versao >= 19
      ? { ...atendenteImovaV19, modelo, sistema: sistemaComBaseV19(base, fotosLiberadas) }
      : opcoes.versao >= 18
      ? { ...atendenteImovaV18, modelo, sistema: sistemaComBaseV18(base, fotosLiberadas) }
      : opcoes.versao >= 17
      ? { ...atendenteImovaV17, modelo, sistema: sistemaComBaseV17(base, fotosLiberadas) }
      : opcoes.versao >= 16
      ? { ...atendenteImovaV16, modelo, sistema: sistemaComBaseV16(base, fotosLiberadas) }
      : opcoes.versao >= 15
      ? { ...atendenteImovaV15, modelo, sistema: sistemaComBaseV15(base, fotosLiberadas) }
      : opcoes.versao >= 14
      ? { ...atendenteImovaV14, modelo, sistema: sistemaComBaseV14(base, fotosLiberadas) }
      : { ...atendenteImovaV13, modelo, sistema: sistemaComBaseV13(base, fotosLiberadas) }
    : opcoes.versao === 12
    ? { ...atendenteImovaV12, modelo, sistema: sistemaComBaseV12(base) }
    : opcoes.versao === 11
    ? { ...atendenteImovaV11, modelo, sistema: sistemaComBaseV11(base) }
    : comDecisao
    ? { ...atendenteImovaV10, modelo, sistema: sistemaComBaseV10(base) }
    : comVisita
      ? { ...atendenteImovaV9, modelo, sistema: sistemaComBaseV9(base) }
      : comFoto
        ? { ...atendenteImovaV8, modelo, sistema: sistemaComBaseV8(base) }
        : comMapa
          ? { ...atendenteImovaV7, modelo, sistema: sistemaComBaseV7(base) }
          : { ...atendenteImovaV6, modelo, sistema: sistemaComBaseV6(base) };
  const promptVersion = `${prompt.id}@v${prompt.versao}`;

  // Só existe com a v7 (conferido acima): é o que decide entre o laço e a chamada única.
  const busca = comMapa ? mapa : undefined;
  const casos = casosDaBateria(opcoes.casos);
  const respostas: RespostaDaBateria[] = [];
  const inicio = new Date().toISOString();
  let gasto = 0;
  let parouEm: string | null = null;

  rodadas: for (let rodada = 1; rodada <= opcoes.repeticoes; rodada += 1) {
    for (const caso of casos) {
      if (gasto >= opcoes.tetoUsd) {
        parouEm = `teto de US$ ${opcoes.tetoUsd.toFixed(2)} alcançado antes de ${caso.id} (rodada ${rodada})`;
        break rodadas;
      }
      const entrada = entradaDoCaso(caso);
      // As vantagens de mercado do caso (v11, 27/11/2026): o sistema com o bloco, como o
      // worker monta quando a porteira está aberta. Sem elas, o prompt da rodada.
      const doCaso =
        opcoes.versao >= 11 && caso.vantagens !== undefined
          ? {
              ...prompt,
              sistema: comFotos
                ? (opcoes.versao >= 21 ? sistemaComBaseV21 : opcoes.versao >= 20 ? sistemaComBaseV20 : opcoes.versao >= 19 ? sistemaComBaseV19 : opcoes.versao >= 18 ? sistemaComBaseV18 : opcoes.versao >= 17 ? sistemaComBaseV17 : opcoes.versao >= 16 ? sistemaComBaseV16 : opcoes.versao >= 15 ? sistemaComBaseV15 : opcoes.versao >= 14 ? sistemaComBaseV14 : sistemaComBaseV13)(base, fotosLiberadas, lerVantagensDoBanco(caso.vantagens), {
                    hoje: caso.agora.slice(0, 10),
                  })
                : (opcoes.versao >= 12 ? sistemaComBaseV12 : sistemaComBaseV11)(
                    base,
                    lerVantagensDoBanco(caso.vantagens),
                    { hoje: caso.agora.slice(0, 10) },
                  ),
            }
          : prompt;
      // "Já coloquei no caderno" (08/12/2026): a releitura no fim da mensagem, como o
      // worker faz com `do_caderno`.
      const releitura = caso.releitura === undefined ? null : blocoDaReleitura(caso.releitura);
      const doCasoComReleitura: typeof doCaso =
        releitura === null
          ? doCaso
          : { ...doCaso, montarMensagem: (d) => `${semAsCruzadas(doCaso.montarMensagem(d))}\n\n${releitura}` };
      const contato = { leadId: entrada.leadId, nome: caso.nome, empresa: null };
      let custo = 0;
      // O que a IA procurou no mapa nesta resposta (a própria ferramenta anota).
      const uso: UsoDaBusca = { buscas: 0, consultas: [] };
      // O que a IA procurou perto do imóvel (v11, 27/11/2026).
      const usoPerto: UsoDoPerto = { buscas: 0, pedidos: [] };
      // O preço que o cliente compara (v18, 18/12/2026).
      const usoPreco: UsoDaConferencia = { conferencias: 0, pedidos: [] };
      try {
        const executada =
          busca !== undefined
            ? await executarComFerramentas(
                contexto,
                doCasoComReleitura,
                entrada,
                contato,
                {},
                {
                  buscar_no_mapa: ferramentaBuscarNoMapa({
                    cliente: contexto.cliente,
                    busca,
                    logger: contexto.logger,
                    maxBuscas: MAX_BUSCAS_NO_MAPA,
                    // Sem isto a régua via "não buscou no mapa" (bateria v8, 24/11/2026).
                    uso,
                    falasDoCliente: caso.falas
                      .filter((f) => f.de === 'cliente')
                      .map((f) => f.texto),
                  }),
                  ...(comPerto
                    ? {
                        buscar_perto_do_imovel: ferramentaBuscarPertoDoImovel({
                          cliente: contexto.cliente,
                          busca,
                          logger: contexto.logger,
                          maxBuscas: MAX_BUSCAS_PERTO,
                          uso: usoPerto,
                        }),
                      }
                    : {}),
                  ...(opcoes.versao >= 18
                    ? {
                        conferir_preco_do_mercado: ferramentaConferirPrecoDoMercado({
                          cliente: contexto.cliente,
                          logger: contexto.logger,
                          uso: usoPreco,
                        }),
                      }
                    : {}),
                },
                {
                  maxVoltas:
                    opcoes.versao >= 18
                      ? MAX_VOLTAS_DO_ATENDENTE_V18
                      : comPerto
                        ? MAX_VOLTAS_DO_ATENDENTE_V11
                        : MAX_VOLTAS_DO_ATENDENTE,
                },
              )
            : await executar(contexto, doCasoComReleitura, entrada, contato, {});
        custo += executada.custoUsd;
        const saida = executada.saida;
        // Sem `semAFonte`: a bateria mede o que o modelo escreveu, e não a rede do worker.
        const mensagem = semOCalendlyNoTexto(
          soOPrimeiroNome(limparTexto(reidratar(saida.mensagem, executada.mapa)), caso.nome),
        );
        const buscas = [
          ...uso.consultas,
          ...usoPerto.pedidos.map((p) => `perto: ${p}`),
          ...usoPreco.pedidos.map((p) => `preço: ${p}`),
        ];
        // A foto (v8): a legenda limpa como o worker faz, e se o banco acha a capa (só
        // leitura; a bateria nunca copia nem manda a foto).
        const pedida = 'fotoParaConfirmar' in saida ? saida.fotoParaConfirmar : null;
        const foto =
          pedida === null
            ? null
            : {
                imovelCodigo: pedida.imovelCodigo,
                legenda: limparTexto(reidratar(pedida.legenda, executada.mapa)),
                existe: await rpc<unknown>(contexto, 'ia_atendente_capa_do_imovel', {
                  p_codigo: pedida.imovelCodigo,
                }).then(
                  (capa) => capa !== null,
                  () => null,
                ),
              };
        // O pedido de visita (v9): só registrado; a bateria nunca grava pedido.
        const pedidoDeVisita = 'visita' in saida ? saida.visita : null;
        const visita =
          pedidoDeVisita === null
            ? null
            : {
                imovelCodigo: pedidoDeVisita.imovelCodigo,
                data: pedidoDeVisita.data,
                periodo: pedidoDeVisita.periodo,
                comoDisse: limparTexto(reidratar(pedidoDeVisita.comoDisse, executada.mapa)),
              };
        // As fotos do imóvel (v13): só registradas, com o anúncio cujas fotos iriam.
        const pedidoDeFotos = 'fotosDoImovel' in saida ? saida.fotosDoImovel : null;
        // Quais fotos (v19): as principais ou as outras.
        const quaisFotos = 'fotosQuais' in saida ? saida.fotosQuais : null;
        const fotos =
          pedidoDeFotos === null
            ? null
            : {
                imovelCodigo: pedidoDeFotos,
                de:
                  fotosLiberadas.find(
                    (f) => f.codigo.toUpperCase() === pedidoDeFotos.trim().toUpperCase(),
                  )?.fotos_de ?? null,
                ...(opcoes.versao >= 19 ? { quais: quaisFotos } : {}),
              };
        // A decisão (v10): só registrada; a bateria nunca grava decisão.
        const pedidaDecisao = 'decisao' in saida ? saida.decisao : null;
        const decisao =
          pedidaDecisao === null
            ? null
            : {
                tipo: pedidaDecisao.tipo,
                valorProposto: pedidaDecisao.valorProposto,
                pergunta: limparTexto(reidratar(pedidaDecisao.pergunta, executada.mapa)),
                sugestoes: pedidaDecisao.sugestoes.map((x) =>
                  limparTexto(reidratar(`${x.rotulo} → ${x.resposta}`, executada.mapa)),
                ),
              };
        const falhas = conferirCasoDaBateria(
          caso,
          {
            acao: saida.acao,
            mensagem,
            agenda: saida.agenda,
            ferramentas: [
              ...uso.consultas.map(() => 'buscar_no_mapa'),
              ...usoPerto.pedidos.map(() => 'buscar_perto_do_imovel'),
            ],
            foto,
            visita,
            fotos:
              fotos === null
                ? null
                : { imovelCodigo: fotos.imovelCodigo, ...(opcoes.versao >= 19 ? { quais: quaisFotos } : {}) },
            decisao:
              decisao === null
                ? null
                : {
                    tipo: decisao.tipo,
                    valorProposto: decisao.valorProposto,
                    sugestoes: decisao.sugestoes.length,
                  },
          },
          {
            temMapa: comMapa,
            temFoto: comFoto,
            temVisita: comVisita,
            temDecisao: comDecisao,
            temPerto: comPerto,
            temFotos: comFotos,
          },
        );
        if (fotos !== null && fotos.de === null) {
          falhas.push(`as fotos pedidas (${fotos.imovelCodigo}) não estão na lista das liberadas`);
        }
        if (foto !== null && foto.existe === false) {
          falhas.push(
            `a foto pedida (${foto.imovelCodigo}) não existe: código desconhecido ou anúncio sem foto`,
          );
        }

        let nota: NotaDaJuiza | null = null;
        if (opcoes.juiza && saida.acao !== 'nao_responder') {
          try {
            const avaliada = await executar<EntradaDaAvaliacao, SaidaDaAvaliacaoV2>(
              contexto,
              avaliacaoDoAtendimentoV2,
              entradaDaJuiza(
                caso,
                saida.acao,
                oQueSaiu(saida.acao, mensagem, foto?.legenda ?? null),
              ),
              contato,
              {},
            );
            custo += avaliada.custoUsd;
            const s = avaliada.saida;
            nota = {
              duvida: s.duvida,
              informacao: s.informacao,
              satisfacao: s.satisfacao,
              interesse: s.interesse,
              lacuna: s.lacuna,
              melhorar:
                s.melhorar === null ? null : limparTexto(reidratar(s.melhorar, avaliada.mapa)),
            };
          } catch (erro) {
            if (erro instanceof OrcamentoEsgotadoError) throw erro;
            contexto.logger.warn('a avaliadora não deu nota a um caso da bateria', {
              caso: caso.id,
              erro: erro instanceof Error ? erro.message : String(erro),
            });
          }
        }

        respostas.push({
          caso: caso.id,
          rodada,
          acao: saida.acao,
          mensagem,
          agenda: saida.agenda,
          buscas,
          foto,
          visita,
          decisao,
          ...(comFotos ? { fotos } : {}),
          motivo: limparTexto(reidratar(saida.motivo, executada.mapa)),
          confianca: saida.confianca,
          falhas,
          nota,
          custoUsd: custo,
        });
      } catch (erro) {
        if (erro instanceof OrcamentoEsgotadoError) {
          parouEm = `o freio do orçamento do mês parou a rodada em ${caso.id} (rodada ${rodada})`;
          break rodadas;
        }
        const motivo = erro instanceof Error ? `${erro.name}: ${erro.message}` : String(erro);
        respostas.push({
          caso: caso.id,
          rodada,
          acao: null,
          mensagem: '',
          agenda: null,
          buscas: [],
          foto: null,
          motivo: '',
          confianca: null,
          falhas: [`a chamada falhou (${motivo.slice(0, 300)})`],
          nota: null,
          custoUsd: custo,
        });
      }
      gasto += custo;
      contexto.logger.info('bateria: caso feito', {
        caso: caso.id,
        rodada,
        certo: respostas.at(-1)?.falhas.length === 0,
        gasto_usd: Number(gasto.toFixed(4)),
      });
    }
  }

  return {
    promptVersion,
    modelo,
    baseVersao:
      trocas.size > 0
        ? { ...(base.versao ?? {}), notasTrocadas: [...trocas.keys()] }
        : (base.versao ?? null),
    inicio,
    fim: new Date().toISOString(),
    repeticoes: opcoes.repeticoes,
    tetoUsd: opcoes.tetoUsd,
    parouEm,
    respostas,
    custoUsd: gasto,
  };
}

/** Média das notas que existem, com uma casa; sem nenhuma, "—". */
function media(valores: readonly (number | null | undefined)[]): string {
  const ok = valores.filter((v): v is number => typeof v === 'number');
  return ok.length === 0 ? '—' : (ok.reduce((a, b) => a + b, 0) / ok.length).toFixed(1);
}

/** O relatório que o comando imprime: o placar, os casos e o que errou. */
export function relatorioDaBateria(r: ResultadoDaBateria): string {
  const porCaso = new Map<string, RespostaDaBateria[]>();
  for (const resposta of r.respostas)
    porCaso.set(resposta.caso, [...(porCaso.get(resposta.caso) ?? []), resposta]);
  const certas = r.respostas.filter((x) => x.falhas.length === 0).length;
  const linhas = [
    `Bateria de ${r.promptVersion} no ${r.modelo}: ${certas} de ${r.respostas.length} respostas certas (${porCaso.size} casos × até ${r.repeticoes})`,
    `Notas da avaliadora (média): dúvida ${media(r.respostas.map((x) => x.nota?.duvida))} · informação ${media(r.respostas.map((x) => x.nota?.informacao))}`,
    `Custo: US$ ${r.custoUsd.toFixed(4)} (teto US$ ${r.tetoUsd.toFixed(2)})${r.parouEm ? ` · PAROU: ${r.parouEm}` : ''}`,
    '',
  ];
  for (const [caso, lista] of porCaso) {
    const ok = lista.filter((x) => x.falhas.length === 0).length;
    linhas.push(`${ok === lista.length ? '✓' : '✗'} ${caso} ${ok}/${lista.length}`);
    for (const x of lista) {
      const busca = x.buscas.length > 0 ? ` [mapa: ${x.buscas.join('; ')}]` : '';
      const foto = x.foto === null ? '' : ` [foto ${x.foto.imovelCodigo}: ${x.foto.legenda}]`;
      const visita =
        x.visita === undefined || x.visita === null
          ? ''
          : ` [pedido de visita ${x.visita.imovelCodigo} · ${x.visita.data ?? 'sem data'} · ${x.visita.periodo ?? 'sem período'} · "${x.visita.comoDisse}"]`;
      linhas.push(
        `    ${x.rodada}. ${x.acao ?? 'falhou'}${busca}: ${x.mensagem.replace(/\s+/g, ' ')}${foto}${visita}${
          x.decisao === undefined || x.decisao === null
            ? ''
            : ` [decisão ${x.decisao.tipo}${x.decisao.valorProposto === null ? '' : ` ${x.decisao.valorProposto}`} · "${x.decisao.pergunta}"${
                x.decisao.sugestoes.length === 0 ? '' : ` · ${x.decisao.sugestoes.join(' | ')}`
              }]`
        }`,
      );
      for (const falha of x.falhas) linhas.push(`       → ${falha}`);
    }
  }
  return `${linhas.join('\n')}\n`;
}
