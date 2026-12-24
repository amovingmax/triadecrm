'use client';

import { createClient } from '@/lib/supabase/client';

import type { Periodo } from './periodo';

/**
 * A camada de dados do "relatório que vende" da Imova (09/11/2026; migração
 * 20261109210000_o_relatorio_que_vende).
 *
 * Cinco leituras, uma função `SECURITY DEFINER` por aba, cada uma devolvendo um
 * `jsonb` pronto (ADR-03: nenhuma conta aqui). As funções só existem no banco da
 * Imova, por isso não estão nos tipos gerados e as formas são descritas aqui, uma
 * vez. Dinheiro vem em REAIS (número), porcentagem de 0 a 100, chance de 0 a 1,
 * data e hora em ISO; a tela formata.
 */

async function rpc<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await createClient().rpc(nome as never, args as never);
  if (error) throw error;
  return data as T;
}

const doPeriodo = (periodo: Periodo) => ({ p_de: periodo.de, p_ate: periodo.ate });

// ---------------------------------------------------------------------------
// Peças comuns
// ---------------------------------------------------------------------------

/** O número do período e o do período anterior, do mesmo tamanho. */
export type Comparado = { agora: number | null; antes: number | null };

/** Um indicador com as 12 últimas semanas (a última é a semana corrente). */
export type KpiSemanal = Comparado & { semanas: (number | null)[] };

/**
 * As premissas da conta de dinheiro e da meta, em `app_settings`
 * (`relatorio.premissas`). Admin e gestor mudam (`pode_editar`).
 */
export type Premissas = {
  /** Comissão da venda, em % do valor do imóvel (padrão 6). */
  comissao_venda_pct: number;
  /** Comissão da locação, em aluguéis (padrão 1). */
  alugueis_na_locacao: number;
  /** Negócios por mês. Nulo = sem meta: o placar mostra só a previsão. */
  meta_mes: number | null;
  pode_editar: boolean;
};

export type NivelDeInteresse = 'muito' | 'interessado' | 'morno';

export type TipoDeImovel = 'apartamento' | 'casa' | 'terreno' | 'comercial' | 'outro';

/** Por que o lead está parado (Oportunidades). A ordem é a da urgência. */
export type SituacaoParada =
  | 'esperando' // quente esperando resposta há mais de 30 min
  | 'promessa' // a equipe prometeu e o prazo venceu
  | 'proposta' // proposta sem resposta há 3 dias ou mais
  | 'visita' // visitou e ninguém voltou a falar
  | 'combina' // combina com um imóvel da carteira e não recebeu
  | 'esfriando'; // era quente e parou de responder

export type Previsao = {
  /** 'AAAA-MM' */
  mes: string;
  dias_restantes: number;
  fechados: number;
  /** Fechados + os esperados do funil aberto até o fim do mês. */
  esperado: number;
  faixa_baixa: number;
  faixa_alta: number;
  meta: number | null;
  /** Negócios abertos em cada etapa × chance de fechar até o fim do mês (0 a 1). */
  por_etapa: { etapa: string; abertos: number; chance: number; esperado: number }[];
  ritmo: {
    visitas_por_negocio: number | null;
    /** De 0 a 1: das visitas marcadas, quanto aconteceu (90 dias). */
    comparecimento: number | null;
    visitas_marcadas_por_semana: number | null;
  };
};

export type LinhaImovel = {
  codigo: string;
  titulo: string;
  tipo: TipoDeImovel;
  negocio: 'venda' | 'aluguel' | 'venda_e_aluguel' | null;
  bairro: string | null;
  preco_venda: number | null;
  preco_aluguel: number | null;
  dias_no_ar: number | null;
  muito: number;
  interessado: number;
  morno: number;
  total: number;
  /** O lead mais quente deste imóvel (maior calor). */
  lider: { conversation_id: string; nome: string; calor: number } | null;
};

export type LinhaSituacao = {
  situacao: SituacaoParada;
  leads: number;
  /** Comissão provável, em reais. */
  valor: number;
  /** Soma dos imóveis à venda envolvidos, em reais. */
  venda: number;
  /** Soma dos aluguéis mensais envolvidos, em reais. */
  aluguel: number;
  /** Chance média da etapa (0 a 1). */
  chance: number;
};

export type Sugestao = {
  impacto_valor: number;
  impacto_tipo: 'reais' | 'leads' | 'compradores' | 'visitas';
  /** Complemento do número ("de comissão provável", "perguntaram"). */
  unidade: string;
  acao: string;
  porque: string;
  destino: 'oportunidades' | 'imoveis' | 'funil' | 'ia';
  /** O código do imóvel ou o id da conversa, quando a sugestão é de um. */
  alvo: string | null;
};

// ---------------------------------------------------------------------------
// 1. Visão geral — relatorio_imova_painel_visao(p_de, p_ate)
// ---------------------------------------------------------------------------

export type PainelVisao = {
  periodo: { de: string; ate: string };
  kpis: {
    leads_novos: KpiSemanal;
    /** Mediana, em minutos. Menos é melhor. */
    primeira_resposta_min: KpiSemanal;
    visitas_marcadas: KpiSemanal & { pela_ia: number };
    propostas: KpiSemanal;
    fechados: KpiSemanal & { perdidos: number };
    /** Comissão provável parada agora e na foto de ontem. Subir é ruim. */
    comissao_parada: { agora: number; ontem: number | null; semanas: (number | null)[] };
  };
  sugestoes: Sugestao[];
  previsao: Previsao;
  premissas: Premissas;
  /** Os 6 imóveis com mais leads interessados. */
  imoveis: LinhaImovel[];
  funil: { etapa: string; leads: number }[];
  ia: {
    /** Nota média (1 a 5) por semana, da mais antiga para a atual (até 10). */
    notas: { semana: string; nota: number | null }[];
    versoes: { versao: string; desde: string }[];
    /** Últimas 4 semanas × as 4 anteriores. */
    mais_interesse: Comparado;
    visitas: Comparado;
    resolvidas: Comparado;
  };
  mesa: { valor: number; leads: number; situacoes: LinhaSituacao[] };
};

export const carregarPainelVisao = (periodo: Periodo) =>
  rpc<PainelVisao>('relatorio_imova_painel_visao', doPeriodo(periodo));

// ---------------------------------------------------------------------------
// 2. Imóveis — relatorio_imova_painel_imoveis(p_de, p_ate)
//              relatorio_imova_painel_imovel(p_codigo, p_de, p_ate)
// ---------------------------------------------------------------------------

export type PainelImoveis = {
  kpis: {
    no_ar: number;
    a_venda: number;
    para_alugar: number;
    /** Leads diferentes interessados em pelo menos um imóvel. */
    leads_interessados: number;
    /** Pares lead × imóvel. */
    interesses: number;
    muito_interessados: number;
    /** Muito interessados sem próxima ação em dia. */
    muito_sem_acao: number;
    sem_interessado: number;
    sem_interessado_exemplo: { codigo: string; titulo: string; dias_no_ar: number | null } | null;
  };
  /** Todos os imóveis no ar, do mais procurado para o menos. */
  imoveis: LinhaImovel[];
  /** Quando o conselheiro (IA) rodou pela última vez. Nulo = nunca. */
  conselho_em: string | null;
};

export type LeadDoImovel = {
  conversation_id: string;
  /** A ficha, quando o lead já é uma: a conversa abre por ela. */
  organization_id: string | null;
  nome: string;
  calor: number;
  nivel: NivelDeInteresse;
  /** O que aconteceu, numa frase (da IA; sem ela, da ficha). */
  situacao: string | null;
  /** O que falar ou fazer com esta pessoa (da IA). */
  falar: string | null;
  dono: string | null;
};

export type DetalheImovel = {
  imovel: LinhaImovel;
  funil: {
    visualizacoes: number | null;
    contatos: number | null;
    interessados: number;
    visitas: number;
    propostas: number;
  };
  /** Leads novos interessados por semana, 8 semanas, da mais antiga para a atual. */
  semanas: { inicio: string; novos: number }[];
  entrou_no_ar_em: string | null;
  leads: LeadDoImovel[];
  sugestoes: { tipo: 'falar' | 'fazer'; acao: string; porque: string }[];
  sugestoes_em: string | null;
  perguntas: { tema: string; leads: number }[];
  objecoes: { objecao: string; leads: number }[];
};

export const carregarPainelImoveis = (periodo: Periodo) =>
  rpc<PainelImoveis>('relatorio_imova_painel_imoveis', doPeriodo(periodo));

export const carregarDetalheImovel = (codigo: string, periodo: Periodo) =>
  rpc<DetalheImovel>('relatorio_imova_painel_imovel', { p_codigo: codigo, ...doPeriodo(periodo) });

// ---------------------------------------------------------------------------
// 3. Oportunidades — relatorio_imova_painel_oportunidades()  (agora, sem período)
// ---------------------------------------------------------------------------

export type LinhaDaFila = {
  conversation_id: string;
  /** A ficha, quando o lead já é uma: a conversa abre por ela. */
  organization_id: string | null;
  nome: string;
  calor: number;
  nivel: NivelDeInteresse | null;
  codigo: string | null;
  imovel: string | null;
  situacao: SituacaoParada;
  /** Desde quando está assim (a mensagem sem resposta, o prazo, a visita...). */
  desde: string | null;
  porque: string;
  fazer: string;
  /** `fazer` veio do conselheiro (IA); falso = texto padrão da situação. */
  fazer_da_ia: boolean;
  /** Comissão provável, em reais. Nulo = sem valor conhecido. */
  valor: number | null;
  chance: number;
  dono: string | null;
};

export type PainelOportunidades = {
  atualizado_em: string;
  premissas: Premissas;
  valor: number;
  valor_ontem: number | null;
  leads: number;
  leads_ontem: number | null;
  resolvidas_ontem: number | null;
  mais_antiga: { nome: string; dias: number; situacao: SituacaoParada } | null;
  situacoes: LinhaSituacao[];
  /** Cada lead uma vez, na situação mais urgente. Até 60. */
  fila: LinhaDaFila[];
  /** `dono` nulo = sem dono. */
  donos: { dono: string | null; leads: number; valor: number }[];
};

export const carregarPainelOportunidades = () =>
  rpc<PainelOportunidades>('relatorio_imova_painel_oportunidades', {});

// ---------------------------------------------------------------------------
// 4. Funil e equipe — relatorio_imova_painel_funil(p_de, p_ate)
// ---------------------------------------------------------------------------

export type CampoQueVende = 'valor_maximo' | 'forma_pagamento' | 'prazo_mudanca' | 'decide_com' | 'bairros';

export type FaixaDeResposta = 'ate_5' | '5_15' | '15_60' | '1_4h' | 'mais_4h';

export type LinhaPessoaVende = {
  pessoa_id: string;
  nome: string;
  atendeu: number;
  primeira_resposta_min: number | null;
  visitas_marcadas: number;
  marca_visita_pct: number | null;
  visitas_feitas: number;
  propostas: number;
  visita_proposta_pct: number | null;
  fechou: number;
  /** % dos retornos que a IA prometeu e a pessoa deu no prazo (22/12/2026). */
  promessas_em_dia_pct: number | null;
  /** De quantos retornos essa conta é feita. */
  retornos?: number;
  /** Comissão provável parada agora, em reais. */
  parado_valor: number;
  /** Mediana de dias entre a visita e a proposta. */
  dias_visita_proposta: number | null;
};

/**
 * Os retornos que a IA prometeu no período ("vou verificar e te retorno"), pela
 * situação (22/12/2026). `esperando` = ainda dentro do prazo, fora da porcentagem.
 */
export type RetornosPrometidos = {
  total: number;
  no_prazo: number;
  atrasados: number;
  /** Ninguém respondeu e o prazo passou. */
  vencidos: number;
  esperando: number;
  /** A conversa foi encerrada (ou o aviso ignorado) sem ninguém responder. */
  sem_retorno: number;
  em_dia_pct: number | null;
  /** Mediana até a resposta, em minutos de expediente. */
  tempo_min: number | null;
  prazo_min: number;
};

export type PainelFunilEquipe = {
  periodo: { de: string; ate: string };
  kpis: {
    lead_visita: Comparado;
    visita_proposta: Comparado;
    proposta_fechado: Comparado;
    /** Mediana de dias do primeiro contato ao fechamento. */
    ciclo_dias: Comparado;
    perdidos: number;
    perdidos_para_outra: number;
  };
  previsao: Previsao;
  premissas: Premissas;
  funil: {
    etapa: string;
    leads: number;
    antes: number;
    /** % da etapa anterior que chegou aqui (nulo na primeira). */
    passou: number | null;
    passou_antes: number | null;
    /** Mediana do tempo desde a etapa anterior, em horas. */
    tempo_horas: number | null;
    /** O que mais travou quem parou ANTES desta etapa (% de quem parou). */
    trava: { motivo: string; pct: number }[];
  }[];
  ciclo_dias: number | null;
  velocidade: { faixa: FaixaDeResposta; leads: number; visitas: number }[];
  perguntas: { campo: CampoQueVende; sabe_pct: number | null; nao_sabe_pct: number | null; falta_em: number }[];
  objecoes: { objecao: string; leads: number; visitaram_pct: number | null }[];
  perdas: { motivo: string; negocios: number }[];
  /** Nulo enquanto o canal de chegada não estiver no ar. */
  canais: { canal: string; leads_pct: number; vendas_pct: number }[] | null;
  equipe: LinhaPessoaVende[];
  ia: { atendeu: number; primeira_resposta_min: number | null; visitas_marcadas: number };
  /** Ausente enquanto o banco não tiver a conta. */
  retornos?: RetornosPrometidos | null;
  mensagens: { texto: string; enviados: number; visitas_pct: number }[];
  mensagens_media_visita_pct: number | null;
};

export const carregarPainelFunil = (periodo: Periodo) =>
  rpc<PainelFunilEquipe>('relatorio_imova_painel_funil', doPeriodo(periodo));

// ---------------------------------------------------------------------------
// 5. Progresso da IA — relatorio_imova_painel_ia()  (desde que a IA começou)
// ---------------------------------------------------------------------------

export type SemanaDaIA = {
  /** A segunda-feira da semana (AAAA-MM-DD). */
  inicio: string;
  conversas: number;
  duvida: number | null;
  informacao: number | null;
  satisfacao: number | null;
  subiu_pct: number | null;
  igual_pct: number | null;
  caiu_pct: number | null;
  resolvidas_pct: number | null;
  visitas: number;
};

export type LacunaDaIA =
  | 'condominio_iptu'
  | 'financiamento'
  | 'fotos'
  | 'demorou_visita'
  | 'passou_sem_precisar'
  | 'nao_sabia_do_imovel'
  | 'tom'
  | 'outra';

export type FaixaDePassagem = 'ate_15' | '15_60' | '1_2h' | 'mais_2h' | 'sem_resposta';

export type PainelProgressoIA = {
  desde: string | null;
  /** Até 12 semanas, da mais antiga para a atual. */
  semanas: SemanaDaIA[];
  versoes: {
    /** 'atendente-imova@v2' */
    versao: string;
    desde: string;
    /** Nota média e % de "subiu" nas 2 semanas antes e depois da versão. */
    nota_antes: number | null;
    nota_depois: number | null;
    subiu_antes: number | null;
    subiu_depois: number | null;
  }[];
  kpis: {
    nota: Comparado;
    mais_interesse: Comparado;
    visitas: Comparado;
    resolvidas: Comparado;
    custo_mes_usd: number;
    custo_por_visita_usd: Comparado;
    teto_mes_usd: number | null;
  };
  lacunas: { lacuna: LacunaDaIA; agora: number; antes: number }[];
  passagem: { faixa: FaixaDePassagem; leads: number; visitaram: number; esfriaram: number }[];
  passagem_mediana_min: number | null;
};

export const carregarPainelIA = () => rpc<PainelProgressoIA>('relatorio_imova_painel_ia', {});

// ---------------------------------------------------------------------------
// Premissas — relatorio_imova_premissas_salvar(...)
// ---------------------------------------------------------------------------

export const salvarPremissas = (p: {
  comissao_venda_pct: number;
  alugueis_na_locacao: number;
  meta_mes: number | null;
}) =>
  rpc<Premissas>('relatorio_imova_premissas_salvar', {
    p_comissao_venda_pct: p.comissao_venda_pct,
    p_alugueis_na_locacao: p.alugueis_na_locacao,
    p_meta_mes: p.meta_mes,
  });

// ---------------------------------------------------------------------------
// 6. Origem e interesse — relatorio_imova_painel_origem(p_de, p_ate)  (18/11/2026)
// ---------------------------------------------------------------------------

/** O grupo de origem da aba: a Meta à parte dos portais. */
export type GrupoDeOrigem = 'placa' | 'meta' | 'portais' | 'redes_sociais' | 'outros' | 'nao_identificado';

export type AnuncioDaMeta = {
  /** O `source_id` que a Meta manda no clique. Nulo quando o clique veio sem id. */
  id: string | null;
  titulo: string | null;
  chegadas: number;
  sem_resposta: number;
  /** O que a equipe disse do anúncio: nulo = ninguém disse. */
  da_imova: boolean | null;
};

export type LinhaDoGrupo = {
  grupo: GrupoDeOrigem;
  chegadas: number;
  responderam: number;
  /** Respondidas em até 5 minutos. */
  rapidas: number;
  /** Mediana da primeira resposta, em minutos, de quem foi respondido. */
  mediana_min: number | null;
  /** Etiqueta Interessado ou Muito interessado agora. */
  interessados: number;
  /** Etiqueta Esfriando agora. */
  esfriando: number;
  visitas: number;
  /** O detalhe (subcanal), fora da Meta. */
  subs: { subcanal: string; chegadas: number }[];
  /** Só na Meta: cada anúncio. */
  anuncios: AnuncioDaMeta[];
};

export type SituacaoDoAnuncio = 'no_ar' | 'fora_do_ar' | 'so_no_crm';

export type LinhaDoAnuncio = {
  codigo: string;
  titulo: string;
  situacao: SituacaoDoAnuncio;
  /** Acumulado desde que o anúncio entrou no ar (o Canal Pro só informa isso). */
  vistos: number | null;
  contatos: number | null;
  /** O que o anúncio teve no período, pela foto diária. Nulo enquanto não houver foto antes do período. */
  vistos_periodo: number | null;
  contatos_periodo: number | null;
  /** Os códigos dos anúncios antigos do mesmo imóvel, somados. */
  juntou: string[];
  /** Pessoas que vieram com o código (texto pronto do portal ou lead do portal). */
  chegaram: number;
  /** Contatos do Grupo OLX deste anúncio que ainda não viraram conversa. */
  sem_conversa: number;
  interessados: number;
  muito: number;
};

export type MesDaOrigem = {
  /** 'AAAA-MM' */
  mes: string;
  /** Dias do mês com CRM até hoje (para a conta "por dia"). */
  dias: number;
  chegadas: number;
  grupos: Record<GrupoDeOrigem, number>;
  /** Conversas que nós começamos (sem chegada). */
  nossas: number;
  responderam: number;
  rapidas: number;
  mediana_min: number | null;
  sem_resposta: number;
  recebidas: number;
  ia: number;
  equipe: number;
  subiram: number;
  esfriaram: number;
  visitas: number;
  fechados: number;
};

export type PainelOrigem = {
  periodo: { de: string; ate: string };
  /** O primeiro dia do CRM (a primeira chegada ou conversa). */
  desde: string | null;
  /** Admin e gestor marcam o anúncio da Meta. */
  pode_marcar: boolean;
  kpis: {
    chegadas: number;
    identificadas: number;
    responderam: number;
    rapidas: number;
    mediana_min: number | null;
    subiram: number;
    esfriaram: number;
    visitas: number;
    visitas_canceladas: number;
    fechados: number;
  };
  /** Os seis grupos, sempre, na ordem da tela. */
  grupos: LinhaDoGrupo[];
  placa: { fotos: number; fotos_com_codigo: number };
  /** As semanas do período (segunda a domingo), da mais antiga para a atual. */
  semanas: { inicio: string; parcial: boolean; grupos: Record<GrupoDeOrigem, number> }[];
  interesse: {
    hoje: {
      sem_resposta: number;
      morno: number;
      interessado: number;
      muito_interessado: number;
      esfriando: number;
      sem_interesse: number;
      sem_etiqueta: number;
      total: number;
    };
    subiram: number;
    /** Sem resposta → morno. */
    responderam: number;
    /** Chegaram a Interessado vindo de baixo. */
    ficaram_interessadas: number;
    viraram_muito: number;
    esfriaram: number;
    /** A nota da juíza da IA: o interesse depois da conversa. */
    juiza: { subiu: number; igual: number; caiu: number };
  };
  anuncios: LinhaDoAnuncio[];
  /** O primeiro dia da foto diária do Canal Pro. */
  numeros_desde: string | null;
  sistema: {
    primeiro: {
      ia: number;
      ia_mediana_min: number | null;
      equipe: number;
      equipe_mediana_min: number | null;
      ninguem: number;
    };
    descoberta: {
      regra: number;
      ia: number;
      equipe: number;
      sem_pista: number;
      fotos: number;
      fotos_da_imova: number;
      prints: number;
      fotos_com_codigo: number;
    };
    /** Até 20, da mais nova para a mais antiga. */
    sem_resposta: {
      conversation_id: string;
      organization_id: string | null;
      inicio_em: string;
      grupo: GrupoDeOrigem;
    }[];
    grupo_olx: {
      contatos: number;
      sem_conversa: number;
      /** O primeiro contato do Grupo OLX que chegou ao CRM. */
      desde: string | null;
      telefone: number;
      chat: number;
      formulario: number;
      whatsapp: number;
      visita: number;
      por_anuncio: { codigo: string; contatos: number }[];
    };
    mensagens: { recebidas: number; ia: number; equipe: number };
  };
  /** Até seis meses, do mais antigo para o atual. */
  meses: MesDaOrigem[];
};

export const carregarPainelOrigem = (periodo: Periodo) =>
  rpc<PainelOrigem>('relatorio_imova_painel_origem', doPeriodo(periodo));

/** Admin e gestor: o anúncio da Meta é (ou não é) da Imova. */
export const marcarAnuncioDaMeta = (anuncioId: string, daImova: boolean) =>
  rpc<null>('anuncio_da_meta_marcar', { p_anuncio_id: anuncioId, p_da_imova: daImova });

/**
 * Admin e gestor: o anúncio aparece ou não na aba Anúncios da Meta, e só isso: a conversa,
 * o lead, a etiqueta e a IA não mudam (08/12/2026). Nulo devolve para "Para decidir": é o
 * Desfazer de quem escolheu ali.
 */
export const escolherNaAbaDaMeta = (anuncioId: string, naAba: boolean | null) =>
  rpc<null>('anuncio_da_meta_na_aba', { p_anuncio_id: anuncioId, p_na_aba: naAba });

// ---------------------------------------------------------------------------
// Anúncios da Meta com quem veio (07/12/2026)
// ---------------------------------------------------------------------------

/** Uma pessoa que chamou no WhatsApp tocando num anúncio da Meta. */
export type PessoaDoAnuncioDaMeta = {
  conversation_id: string;
  organization_id: string | null;
  nome: string | null;
  /** E.164, inteiro: pode ir para outra campanha. */
  telefone: string | null;
  chegou_em: string;
  /** A última vez que tocou no anúncio, quando tocou mais de uma. */
  voltou_em: string | null;
  cliques: number;
  /** A temperatura do Funil agora; nulo = o Funil ainda não leu. */
  temperatura: 'frio' | 'morno' | 'quente' | 'fora' | null;
  motivos: string[];
  concluida: boolean;
  /** De quem é a vez na conversa aberta: nulo quando concluída. */
  esperando: 'gente' | 'cliente' | null;
  responsavel: string | null;
  /**
   * Até onde a conversa foi (24/12/2026). O pico é a temperatura mais alta desde que a
   * pessoa chegou, mesmo que tenha esfriado; continuou = escreveu depois da nossa resposta.
   */
  pico?: 'frio' | 'morno' | 'quente' | 'fora' | null;
  pico_motivos?: string[];
  continuou?: boolean;
  visita?: boolean;
  /** Não é cliente: aparece na lista e fica fora das contas. */
  fora_da_conta?: 'proprietario' | 'parceiro' | null;
  onde?: 'instagram' | 'facebook' | null;
  /** O texto do anúncio que a pessoa viu: a `chave` de uma das `versoes`. */
  versao?: string | null;
  /** Só tocou no botão pronto do anúncio, ou escreveu a própria mensagem. */
  como_chamou?: 'botao' | 'propria' | null;
  /** O que está escrito no botão pronto. */
  frase?: string | null;
};

/** Um texto do anúncio, e quando ele foi visto (24/12/2026). */
export type VersaoDoAnuncioDaMeta = {
  /** Igual em todo anúncio com o mesmo título e texto. */
  chave: string;
  titulo: string | null;
  corpo: string | null;
  videos: string[];
  primeira_em: string;
  ultima_em: string;
};

/** Quem pode ter vindo de um anúncio sem trazer o código dele (24/12/2026). */
export type PessoaTalvezDoAnuncio = PessoaDoAnuncioDaMeta & {
  grupo: string;
  /** O que na conversa bate com o anúncio. `equipe`: a pista sumiu e ficou a resposta. */
  pista: 'video' | 'predio' | 'rua' | 'medida' | 'imovel' | 'equipe';
  trecho: string | null;
  /** O mesmo imóvel também está nos portais: pode ter visto lá. */
  nos_portais: boolean;
  /** Quantas horas antes da primeira pessoa com o código. */
  horas_antes: number | null;
  /** O que a equipe disse; nulo = ninguém disse. */
  veio: boolean | null;
};

/** Um imóvel do CRM ligado a um anúncio da Meta (08/12/2026). */
export type ImovelDoAnuncioDaMeta = {
  codigo: string;
  titulo: string | null;
  /** O anúncio do CRM, para o link; null quando o código não é de `anuncios`. */
  id: string | null;
};

export type AnuncioDaMetaComPessoas = {
  id: string;
  /** O nome que a equipe deu (ex.: "Pipa · Natal"); a Meta não manda o do Gerenciador. */
  nome: string | null;
  /** Os imóveis do CRM a que o anúncio se refere: é o que a IA lê. */
  imoveis: ImovelDoAnuncioDaMeta[];
  /** O id do vídeo do anúncio; liga quem chamou pelo vídeo publicado. */
  video: string | null;
  titulo: string | null;
  corpo: string | null;
  link: string | null;
  tipo: string | null;
  /** O que admin ou gestor disse: nulo = ninguém disse. */
  da_imova: boolean | null;
  /**
   * Se aparece na aba Anúncios da Meta (08/12/2026): a chave da aba; sem ela, a marca "é
   * da Imova". Nulo = "Para decidir". Só mexe na aba.
   */
  na_aba?: boolean | null;
  /** Quando a chave foi mexida (o "fora desta aba desde"). */
  na_aba_em?: string | null;
  /**
   * Lidos da conta da Meta (08/12/2026): nulos enquanto a leitura (chave ads_read) não
   * existe. A campanha traz o código do imóvel no nome; a região é a do público.
   */
  campanha?: string | null;
  conjunto?: string | null;
  regiao?: string | null;
  na_meta?: 'ativo' | 'pausado' | 'desativado' | 'rascunho' | 'em_analise' | null;
  lido_da_meta_em?: string | null;
  /** "Terreno Pipa · público de Natal" (24/12/2026): grupo "Terreno Pipa", público "Natal". */
  grupo?: string;
  publico?: string | null;
  cadastrado_em?: string | null;
  /** O "Já vi" do aviso de parado: vale até alguém chegar depois disto. */
  parada_vista_ate?: string | null;
  versoes?: VersaoDoAnuncioDaMeta[];
  /** A capa do imóvel, no balde `anuncios`. */
  foto?: string | null;
  /** A imagem que a conta da Meta mostra, para anúncio sem imóvel. */
  foto_da_meta?: string | null;
  /** Nulos no anúncio posto à mão pelo código, antes da 1ª pessoa. */
  primeira_em: string | null;
  ultima_em: string | null;
  pessoas: PessoaDoAnuncioDaMeta[];
};

/**
 * Quem chamou pelo vídeo publicado de um anúncio (o link do reel), sem o código do clique
 * (08/12/2026). O mesmo vídeo pode estar em vários anúncios: não dá para saber de qual.
 */
export type VideoDoAnuncioDaMeta = {
  video: string;
  /** Quantos anúncios da Imova usam este vídeo. */
  anuncios: number;
  titulo: string | null;
  /** A parte comum dos nomes dos anúncios ("Pipa"), quando todos têm nome. */
  nome: string | null;
  imoveis: ImovelDoAnuncioDaMeta[];
  primeira_em: string;
  ultima_em: string;
  pessoas: PessoaDoAnuncioDaMeta[];
};

/** Um imóvel que pode ser escolhido para o anúncio (a lista que a IA conhece). */
export type ImovelParaEscolher = { codigo: string; titulo: string | null; no_ar: boolean };

export type AnunciosDaMeta = {
  pode_marcar: boolean;
  /** A primeira mensagem que chegou por anúncio: desde quando o CRM guarda. */
  desde: string | null;
  kpis: {
    anuncios: number;
    pessoas: number;
    da_imova: number;
    /** A tela de escolher (08/12/2026). */
    na_aba?: number;
    pessoas_na_aba?: number;
    para_decidir?: number;
  };
  /** A última leitura da conta da Meta; nulo enquanto a leitura não existe. */
  lido_da_meta_em?: string | null;
  anuncios: AnuncioDaMetaComPessoas[];
  /** Só para quem pode dar nome (admin e gestor); vazio para o resto. */
  imoveis_do_crm?: ImovelParaEscolher[];
  pelo_video?: VideoDoAnuncioDaMeta[];
  /** Admin, gestor e SDR dizem quem veio do anúncio e marcam o "Já vi" (24/12/2026). */
  pode_confirmar?: boolean;
  /** A hora do banco: a conta dos dias não depende do relógio de quem olha. */
  agora?: string;
  /** A chave de leitura da conta da Meta (ads_read) está posta. */
  le_a_conta?: boolean;
  talvez?: PessoaTalvezDoAnuncio[];
};

/**
 * Todos os anúncios da Meta que trouxeram gente, desde o começo (sem o período da aba), e
 * os da Imova postos à mão pelo código, mesmo sem ninguém.
 */
export const carregarAnunciosDaMeta = () => rpc<AnunciosDaMeta>('relatorio_imova_anuncios_da_meta', {});

/** O que o CRM devolveu à Meta de um anúncio (17/12/2026): visitas e fechamentos. */
export type ConversoesDoAnuncio = {
  anuncio_id: string;
  visitas: number;
  fechados: number;
  /** Aceitos pela Meta, fora os que saíram como teste. */
  enviados: number;
  na_fila: number;
  recusados: number;
  vencidos: number;
};

/** `meta_conversoes_resumo()`: a chave e os números por anúncio (Imova, 17/12/2026). */
export type ConversoesDaMeta = {
  ligado: boolean;
  /** Tem o conjunto de dados e a conta do WhatsApp. */
  pronto: boolean;
  em_teste: boolean;
  anuncios: ConversoesDoAnuncio[];
  ultima_recusa: { em: string | null; evento: string; motivo: string | null } | null;
};

export const carregarConversoesDaMeta = () => rpc<ConversoesDaMeta>('meta_conversoes_resumo', {});

/** Quantas pessoas iriam na lista para a Meta (17/12/2026): só as contas, sem número. */
export const carregarPreviaDaListaParaAMeta = () =>
  rpc<{ melhores: number; todos: number }>('lista_para_a_meta_previa', {});

/** A lista para subir no Gerenciador de Anúncios; cada pedido fica registrado no banco. */
export const baixarListaParaAMeta = (quais: 'melhores' | 'todos') =>
  rpc<{ quais: string; pessoas: { telefone: string; nome: string | null }[] }>('lista_para_a_meta', {
    p_quais: quais,
  });

/** Admin e gestor dão nome e imóveis ao anúncio (08/12/2026). Dar nome diz que é da Imova. */
export const nomearAnuncioDaMeta = (anuncioId: string, nome: string, imoveis: readonly string[]) =>
  rpc<{ ok: boolean }>('anuncio_da_meta_nomear', { p_anuncio_id: anuncioId, p_nome: nome, p_imoveis: [...imoveis] });

/**
 * Admin e gestor põem na tela, pelo "ID do anúncio" do Gerenciador, um anúncio que ainda
 * não trouxe ninguém, com nome e imóveis (08/12/2026). Código que já está na tela: só
 * troca o nome e os imóveis (`ja_existia`).
 */
export const adicionarAnuncioDaMeta = (codigo: string, nome: string, imoveis: readonly string[]) =>
  rpc<{ ok: boolean; id: string; ja_existia: boolean }>('anuncio_da_meta_adicionar', {
    p_anuncio_id: codigo,
    p_nome: nome,
    p_imoveis: [...imoveis],
  });

/** Tira da tela o anúncio posto à mão por onde ninguém chegou (código digitado errado). */
export const tirarAnuncioDaMeta = (anuncioId: string) => rpc<null>('anuncio_da_meta_tirar', { p_anuncio_id: anuncioId });

/**
 * Admin e gestor escolhem de uma vez os anúncios da aba (24/12/2026). `vistos` é o que
 * estava na lista: o anúncio que chegou depois não é tocado.
 */
export const escolherAnunciosDaAba = (naAba: readonly string[], vistos: readonly string[]) =>
  rpc<number>('anuncios_da_meta_escolher', { p_na_aba: [...naAba], p_vistos: [...vistos] });

/** "Veio do anúncio" (true), "Não veio" (false) ou desfazer (null), para o grupo inteiro. */
export const confirmarQuemVeioDoAnuncio = (conversaId: string, anuncios: readonly string[], veio: boolean | null) =>
  rpc<null>('anuncio_da_meta_confirmar', { p_conversation_id: conversaId, p_anuncios: [...anuncios], p_veio: veio });

/** O "Já vi" do aviso de anúncio parado, e o voltar atrás. */
export const marcarParadaComoVista = (anuncios: readonly string[], visto: boolean) =>
  rpc<null>('anuncios_da_meta_ja_vi', { p_anuncios: [...anuncios], p_visto: visto });

/** Em que pé está a leitura da conta da Meta pedida pelo "Ver todos os anúncios". */
export type ConferenciaDaConta = {
  id: number | null;
  situacao: 'sem_chave' | 'esperando' | 'feita' | 'erro';
  lidos?: number;
  novos?: number;
  erro?: string | null;
};

export const conferirContaDaMeta = () => rpc<ConferenciaDaConta>('anuncios_da_meta_conferir', {});
export const carregarConferenciaDaConta = (id: number) =>
  rpc<ConferenciaDaConta>('anuncios_da_meta_conferencia', { p_id: id });
