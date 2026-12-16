// =============================================================================
// TRIADE — o MCP do CRM: as ferramentas que o Claude enxerga (16/12/2026)
//
// Puro: cada ferramenta só traduz o que o Claude pediu (os argumentos, já
// conferidos pelo zod) em uma chamada da API do CRM — método, rota, consulta e
// corpo — exatamente como um integrador mandaria por HTTP. Quem decide se a
// chave vale, se o escopo deixa, se a rota existe e se a mensagem pode sair é
// `public.api_atender` (migração 20261117200000), o mesmo de `functions/api`.
// Nenhuma regra de negócio mora aqui (ADR-03).
//
// Rotas, campos e recusas: docs/operacao/api-externa.md. Uso pelo Claude:
// docs/operacao/mcp.md.
//
// Ficam de fora, de propósito, os webhooks (são para sistemas, não para uma
// conversa) e tudo o que a API ainda não faz (mídia, agenda, excluir ficha).
// =============================================================================

import { z } from 'npm:zod@4.6.7';
import type { Metodo } from '../api/pedido.ts';

/** O que vai para `public.api_atender`, menos a chave e a idempotência. */
export type Chamada = {
  metodo: Metodo;
  caminho: string;
  consulta: Record<string, string>;
  corpo: unknown;
};

/** As dicas que o Claude usa para decidir quando pedir confirmação a quem conversa. */
export type Anotacoes = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

export type Ferramenta = {
  nome: string;
  titulo: string;
  descricao: string;
  /** O escopo da chave que a rota pede (só para a descrição; quem confere é o banco). */
  escopo: string;
  entrada: z.ZodRawShape;
  anotacoes: Anotacoes;
  // deno-lint-ignore no-explicit-any
  montar: (args: any) => Chamada;
};

// --- peças ---------------------------------------------------------------

/**
 * Um id ou slug que vira pedaço do caminho. A forma é conferida porque o
 * caminho inteiro vai para o banco como texto: um "id" com barra
 * (`x/mensagens`) trocaria a rota.
 */
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const NOME_DO_BANCO = /^[a-z][a-z0-9_]{0,62}$/;

const id = (oQue: string) =>
  z.string().regex(ID, `Use o id que o CRM devolveu (${oQue}).`).describe(oQue);

/** Os mesmos tetos que `consultaDaUrl` põe na consulta da API. */
export const MAXIMO_DE_PARAMETROS = 30;
const TAMANHO_DO_NOME = 50;
const TAMANHO_DO_VALOR = 500;

const LIMITE = z
  .number()
  .int()
  .min(1)
  .max(200)
  .optional()
  .describe('Quantos itens por página (1 a 200; padrão 50).');
const CURSOR = z
  .string()
  .max(500)
  .optional()
  .describe('O valor de "proximo" da resposta anterior, para a página seguinte.');
const DATA_HORA = z
  .string()
  .max(40)
  .describe('Data e hora ISO 8601 com fuso, por exemplo 2026-12-16T09:00:00-03:00.');

const VALOR_SOLTO = z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]);

/** Um valor da consulta como a API espera: sim/nao, nulo, lista a,b,c. */
export function valorDaConsulta(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (v === null) return 'nulo';
  if (typeof v === 'boolean') return v ? 'sim' : 'nao';
  if (Array.isArray(v)) return v.map(String).join(',');
  return String(v);
}

/** Monta a consulta sem os vazios. Passou do teto: recusa (em vez de cortar calado). */
export function consulta(campos: Record<string, unknown>): Record<string, string> {
  const saida: Record<string, string> = {};
  for (const [nome, valor] of Object.entries(campos)) {
    const texto = valorDaConsulta(valor);
    if (texto === undefined) continue;
    if (nome.length > TAMANHO_DO_NOME)
      throw new ErroDeEntrada(`O nome "${nome.slice(0, 60)}…" é comprido demais.`);
    if (texto.length > TAMANHO_DO_VALOR) {
      throw new ErroDeEntrada(`O valor de "${nome}" passa de ${TAMANHO_DO_VALOR} letras.`);
    }
    saida[nome] = texto;
  }
  if (Object.keys(saida).length > MAXIMO_DE_PARAMETROS) {
    throw new ErroDeEntrada(
      `Mande no máximo ${MAXIMO_DE_PARAMETROS} filtros ou parâmetros de uma vez.`,
    );
  }
  return saida;
}

/** Tira do corpo só o que o Claude não mandou (`undefined`); `null` fica, porque apaga. */
function corpo(campos: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== undefined));
}

/** Recusa antes do banco, com uma frase que o Claude consegue corrigir. */
export class ErroDeEntrada extends Error {}

const LER: Anotacoes = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const ACRESCENTAR: Anotacoes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};
const ALTERAR: Anotacoes = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
};
/** Mensagem para um cliente de verdade: sai do CRM e não volta. */
const ENVIAR: Anotacoes = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
};

const AVISO_DE_ENVIO =
  ' ATENÇÃO: a mensagem chega no WhatsApp de um cliente de verdade, assinada com o primeiro nome da pessoa ' +
  'em nome de quem a chave age, e não dá para desfazer. Mostre o texto final a quem conversa com você e só ' +
  'chame depois de a pessoa confirmar. Passa pelas mesmas travas da tela (opt-out, janela de 24 h, horário, ' +
  'teto do dia, contato bloqueado); a recusa vem com o motivo.';

/** Origem que a nota da ficha leva quando o Claude não diz de onde veio o lead. */
export const ORIGEM_PADRAO = 'Claude (conector MCP)';

// --- o catálogo -----------------------------------------------------------

export const FERRAMENTAS: Ferramenta[] = [
  {
    nome: 'quem_sou',
    titulo: 'Empresa e chave',
    descricao:
      'Diz em qual empresa do Tríade (KOMUNE ou Imova) esta conexão está, em nome de quem age e o que a chave pode ' +
      'fazer (escopos). Use primeiro quando não souber o que está disponível.',
    escopo: 'qualquer',
    entrada: {},
    anotacoes: LER,
    montar: () => ({ metodo: 'GET', caminho: 'v1', consulta: {}, corpo: null }),
  },

  // --- fichas ---
  {
    nome: 'buscar_fichas',
    titulo: 'Buscar fichas',
    descricao:
      'Lista e busca fichas (parceiros, fornecedores, clientes, proprietários) da mais recente para a mais antiga. ' +
      'Busque por pedaço do nome, telefone (qualquer formato) ou e-mail. Cada ficha traz os negócios dela.',
    escopo: 'fichas:ler',
    entrada: {
      busca: z.string().max(200).optional().describe('Pedaço do nome.'),
      telefone: z.string().max(40).optional().describe('Telefone em qualquer formato, com DDD.'),
      email: z.string().max(200).optional(),
      tipo: z
        .enum(['fornecedor', 'produtor', 'cerimonialista', 'espaco', 'empresa', 'outro'])
        .optional()
        .describe('Na Imova, produtor é Cliente e fornecedor é proprietário.'),
      atualizada_desde: DATA_HORA.optional(),
      limite: LIMITE,
      cursor: CURSOR,
    },
    anotacoes: LER,
    montar: (a) => ({ metodo: 'GET', caminho: 'v1/fichas', consulta: consulta(a), corpo: null }),
  },
  {
    nome: 'ver_ficha',
    titulo: 'Ver uma ficha',
    descricao:
      'Uma ficha inteira: dados, contatos, negócios e os ids das conversas de WhatsApp dela.',
    escopo: 'fichas:ler',
    entrada: { ficha_id: id('id da ficha') },
    anotacoes: LER,
    montar: (a) => ({
      metodo: 'GET',
      caminho: `v1/fichas/${a.ficha_id}`,
      consulta: {},
      corpo: null,
    }),
  },
  {
    nome: 'criar_lead',
    titulo: 'Criar ou ligar um lead',
    descricao:
      'Registra um lead: acha a ficha pelo telefone (ou e-mail) e completa, ou cria a ficha e o negócio na etapa ' +
      'de entrada do funil. Não manda mensagem sozinho. Telefone que pediu para não ser contatado é recusado.',
    escopo: 'fichas:escrever',
    entrada: {
      nome: z.string().min(1).max(120),
      telefone: z
        .string()
        .max(40)
        .optional()
        .describe('Do Brasil, com DDD. Telefone ou e-mail: um dos dois.'),
      email: z.string().max(200).optional(),
      tipo: z
        .enum(['fornecedor', 'produtor', 'cerimonialista', 'espaco', 'empresa', 'outro'])
        .optional(),
      categoria: z.string().max(80).optional().describe('Slug de uma categoria ativa do CRM.'),
      origem: z.string().max(120).optional().describe(`De onde veio. Sem ela: "${ORIGEM_PADRAO}".`),
      mensagem: z
        .string()
        .max(2000)
        .optional()
        .describe('O que a pessoa escreveu ou pediu; vai na nota da ficha.'),
      id_externo: z
        .string()
        .max(200)
        .optional()
        .describe('Id em outro sistema; o mesmo id de novo devolve a mesma ficha.'),
      responsavel: z
        .string()
        .max(200)
        .optional()
        .describe('E-mail de login de quem da equipe fica responsável.'),
      campos_extras: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Dados livres (sem CPF).'),
    },
    anotacoes: ACRESCENTAR,
    montar: (a) => ({
      metodo: 'POST',
      caminho: 'v1/leads',
      consulta: {},
      corpo: corpo({ ...a, origem: a.origem ?? ORIGEM_PADRAO }),
    }),
  },
  {
    nome: 'atualizar_ficha',
    titulo: 'Mudar dados da ficha',
    descricao:
      'Muda nome, e-mail, Instagram, site, bairro, endereço, responsável (e-mail de login, ou null para tirar) ' +
      'ou campos extras (mesclados; um campo null é apagado). O telefone não muda por aqui: só na tela do CRM.',
    escopo: 'fichas:escrever',
    entrada: {
      ficha_id: id('id da ficha'),
      nome: z.string().min(1).max(120).optional(),
      email: z.string().max(200).nullable().optional(),
      instagram: z.string().max(200).nullable().optional(),
      site: z.string().max(300).nullable().optional(),
      bairro: z.string().max(120).nullable().optional(),
      endereco: z.string().max(300).nullable().optional(),
      responsavel: z.string().max(200).nullable().optional(),
      campos_extras: z.record(z.string(), z.unknown()).optional(),
    },
    anotacoes: ALTERAR,
    montar: ({ ficha_id, ...resto }) => ({
      metodo: 'PATCH',
      caminho: `v1/fichas/${ficha_id}`,
      consulta: {},
      corpo: corpo(resto),
    }),
  },
  {
    nome: 'escrever_nota',
    titulo: 'Escrever nota na ficha',
    descricao: 'Escreve uma nota na linha do tempo da ficha, em nome da pessoa da chave.',
    escopo: 'fichas:escrever',
    entrada: { ficha_id: id('id da ficha'), texto: z.string().min(1).max(4000) },
    anotacoes: ACRESCENTAR,
    montar: (a) => ({
      metodo: 'POST',
      caminho: `v1/fichas/${a.ficha_id}/notas`,
      consulta: {},
      corpo: { texto: a.texto },
    }),
  },

  // --- funil ---
  {
    nome: 'ver_funis',
    titulo: 'Funis e etapas',
    descricao:
      'Os funis com as etapas ativas (id, slug, nome, campos obrigatórios) e os motivos de perda. Leia antes de ' +
      'mover um negócio: os slugs mudam de funil para funil e de empresa para empresa.',
    escopo: 'funil:ler',
    entrada: {},
    anotacoes: LER,
    montar: () => ({ metodo: 'GET', caminho: 'v1/funis', consulta: {}, corpo: null }),
  },
  {
    nome: 'listar_negocios',
    titulo: 'Listar negócios',
    descricao:
      'Negócios do funil, do mais recente para o mais antigo, com etapa, temperatura, responsável e próxima ação.',
    escopo: 'funil:ler',
    entrada: {
      funil: z.string().max(100).optional().describe('Slug ou id do funil.'),
      etapa: z.string().max(100).optional().describe('Slug ou id da etapa.'),
      situacao: z.enum(['aberto', 'ganho', 'perdido', 'pausado', 'nutricao']).optional(),
      ficha: id('id da ficha').optional(),
      atualizado_desde: DATA_HORA.optional(),
      limite: LIMITE,
      cursor: CURSOR,
    },
    anotacoes: LER,
    montar: (a) => ({ metodo: 'GET', caminho: 'v1/negocios', consulta: consulta(a), corpo: null }),
  },
  {
    nome: 'ver_negocio',
    titulo: 'Ver um negócio',
    descricao:
      'Um negócio do funil: etapa, situação, temperatura, responsável, próxima ação e datas.',
    escopo: 'funil:ler',
    entrada: { negocio_id: id('id do negócio') },
    anotacoes: LER,
    montar: (a) => ({
      metodo: 'GET',
      caminho: `v1/negocios/${a.negocio_id}`,
      consulta: {},
      corpo: null,
    }),
  },
  {
    nome: 'mover_negocio',
    titulo: 'Mudar a etapa do negócio',
    descricao:
      'Move o negócio para outra etapa do mesmo funil, pelas mesmas regras do quadro: campos obrigatórios da ' +
      'etapa, próxima ação futura nas etapas de trabalho, motivo para perder, histórico e auditoria. Mover para a ' +
      'etapa em que já está não muda nada.',
    escopo: 'funil:escrever',
    entrada: {
      negocio_id: id('id do negócio'),
      etapa: z.string().min(1).max(100).describe('Slug ou id da etapa (de ver_funis).'),
      motivo: z.string().max(500).optional().describe('Por que mudou; vai para o histórico.'),
      campos: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('O que a etapa pede (campos_obrigatorios).'),
      motivo_da_perda: z
        .string()
        .max(100)
        .optional()
        .describe('Slug ou id, para uma etapa de perda.'),
      proxima_acao: z
        .object({
          texto: z.string().min(1).max(300),
          em: DATA_HORA,
          tipo: z.enum(['call', 'visit', 'meeting', 'message', 'follow_up', 'other']).optional(),
        })
        .optional(),
    },
    anotacoes: ALTERAR,
    montar: ({ negocio_id, ...resto }) => ({
      metodo: 'POST',
      caminho: `v1/negocios/${negocio_id}/mover`,
      consulta: {},
      corpo: corpo(resto),
    }),
  },

  // --- conversas ---
  {
    nome: 'listar_conversas',
    titulo: 'Listar conversas',
    descricao:
      'Conversas de WhatsApp, da mais recente para a mais antiga: situação, mensagens por ler, se a janela de ' +
      '24 h está aberta, responsável.',
    escopo: 'conversas:ler',
    entrada: {
      ficha: id('id da ficha').optional(),
      telefone: z.string().max(40).optional(),
      atualizada_desde: DATA_HORA.optional(),
      limite: LIMITE,
      cursor: CURSOR,
    },
    anotacoes: LER,
    montar: (a) => ({ metodo: 'GET', caminho: 'v1/conversas', consulta: consulta(a), corpo: null }),
  },
  {
    nome: 'ver_conversa',
    titulo: 'Ver uma conversa',
    descricao: 'Uma conversa de WhatsApp (sem as mensagens; para elas, ler_mensagens).',
    escopo: 'conversas:ler',
    entrada: { conversa_id: id('id da conversa') },
    anotacoes: LER,
    montar: (a) => ({
      metodo: 'GET',
      caminho: `v1/conversas/${a.conversa_id}`,
      consulta: {},
      corpo: null,
    }),
  },
  {
    nome: 'ler_mensagens',
    titulo: 'Ler mensagens',
    descricao:
      'Mensagens de uma conversa, da mais nova para a mais velha: direção, texto, transcrição de áudio, autor, ' +
      'situação. A mídia vem só como tipo e nome do arquivo.',
    escopo: 'conversas:ler',
    entrada: {
      conversa_id: id('id da conversa'),
      desde: DATA_HORA.optional(),
      limite: LIMITE,
      cursor: CURSOR,
    },
    anotacoes: LER,
    montar: ({ conversa_id, ...resto }) => ({
      metodo: 'GET',
      caminho: `v1/conversas/${conversa_id}/mensagens`,
      consulta: consulta(resto),
      corpo: null,
    }),
  },
  {
    nome: 'enviar_mensagem',
    titulo: 'Mandar texto no WhatsApp',
    descricao:
      'Manda um texto numa conversa de WhatsApp que já existe. Só sai com a janela de 24 h aberta; fora dela, use ' +
      'um modelo aprovado (enviar_modelo_na_conversa). Texto com CPF não sai.' +
      AVISO_DE_ENVIO,
    escopo: 'mensagens:enviar',
    entrada: {
      conversa_id: id('id da conversa'),
      texto: z.string().min(1).max(4096),
      responde_a: id('id de uma mensagem da mesma conversa, para sair citada').optional(),
    },
    anotacoes: ENVIAR,
    montar: ({ conversa_id, ...resto }) => ({
      metodo: 'POST',
      caminho: `v1/conversas/${conversa_id}/mensagens`,
      consulta: {},
      corpo: corpo(resto),
    }),
  },
  {
    nome: 'listar_modelos',
    titulo: 'Modelos do WhatsApp',
    descricao:
      'Os modelos de mensagem registrados na Meta: código, texto com {{variaveis}}, as variáveis a preencher e se ' +
      'está aprovado. "atendente" e "saudacao" o CRM preenche sozinho.',
    escopo: 'mensagens:enviar',
    entrada: {},
    anotacoes: LER,
    montar: () => ({ metodo: 'GET', caminho: 'v1/modelos', consulta: {}, corpo: null }),
  },
  {
    nome: 'enviar_modelo_na_conversa',
    titulo: 'Mandar modelo na conversa',
    descricao:
      'Manda um modelo aprovado pela Meta numa conversa que já existe (serve com a janela de 24 h fechada).' +
      AVISO_DE_ENVIO,
    escopo: 'mensagens:enviar',
    entrada: {
      conversa_id: id('id da conversa'),
      modelo: z.string().min(1).max(100).describe('Código ou id do modelo (de listar_modelos).'),
      parametros: z
        .record(z.string(), z.string().max(1000))
        .optional()
        .describe('As variáveis do modelo.'),
    },
    anotacoes: ENVIAR,
    montar: ({ conversa_id, ...resto }) => ({
      metodo: 'POST',
      caminho: `v1/conversas/${conversa_id}/modelo`,
      consulta: {},
      corpo: corpo(resto),
    }),
  },
  {
    nome: 'enviar_modelo_para_ficha',
    titulo: 'Primeiro contato pela ficha',
    descricao:
      'Manda um modelo aprovado pela Meta para uma ficha, mesmo sem conversa: é o primeiro contato, e abre a ' +
      'conversa.' +
      AVISO_DE_ENVIO,
    escopo: 'mensagens:enviar',
    entrada: {
      ficha_id: id('id da ficha'),
      modelo: z.string().min(1).max(100).describe('Código ou id do modelo (de listar_modelos).'),
      parametros: z
        .record(z.string(), z.string().max(1000))
        .optional()
        .describe('As variáveis do modelo.'),
    },
    anotacoes: ENVIAR,
    montar: ({ ficha_id, ...resto }) => ({
      metodo: 'POST',
      caminho: `v1/fichas/${ficha_id}/modelo`,
      consulta: {},
      corpo: corpo(resto),
    }),
  },

  // --- o sistema inteiro (só leitura; chave em nome de admin) ---
  {
    nome: 'listar_consultas',
    titulo: 'Catálogo de consultas',
    descricao:
      'As consultas que as telas usam (relatórios, metas, Progresso da IA, Meu dia, agenda, mercado, ligações...), ' +
      'com área, descrição e parâmetros. Nenhuma grava. Precisa de chave em nome de admin.',
    escopo: 'sistema:ler',
    entrada: {
      busca: z.string().max(100).optional().describe('Filtra por nome, área ou descrição.'),
    },
    anotacoes: LER,
    montar: (a) => ({ metodo: 'GET', caminho: 'v1/consultas', consulta: consulta(a), corpo: null }),
  },
  {
    nome: 'rodar_consulta',
    titulo: 'Rodar uma consulta',
    descricao:
      'Roda uma consulta do catálogo e devolve o mesmo que a tela recebe. Parâmetros com ou sem o "p_"; datas ' +
      'AAAA-MM-DD; listas como array; null vira vazio.',
    escopo: 'sistema:ler',
    entrada: {
      nome: z.string().regex(NOME_DO_BANCO, 'Use o nome exato de listar_consultas.'),
      parametros: z.record(z.string(), VALOR_SOLTO).optional(),
      limite: z
        .number()
        .int()
        .min(1)
        .max(5000)
        .optional()
        .describe('Teto de linhas (padrão 1000).'),
    },
    anotacoes: LER,
    montar: (a) => ({
      metodo: 'GET',
      caminho: `v1/consultas/${a.nome}`,
      consulta: consulta({ ...(a.parametros ?? {}), limite: a.limite }),
      corpo: null,
    }),
  },
  {
    nome: 'listar_tabelas',
    titulo: 'Catálogo de tabelas',
    descricao:
      'As tabelas e visões que as telas leem: nome, tipo, área, descrição, linhas aproximadas. Peça colunas=true ' +
      '(ou uma busca) para ver as colunas. Precisa de chave em nome de admin.',
    escopo: 'sistema:ler',
    entrada: {
      busca: z.string().max(100).optional(),
      colunas: z.boolean().optional().describe('Traz as colunas de cada tabela.'),
    },
    anotacoes: LER,
    montar: (a) => ({ metodo: 'GET', caminho: 'v1/tabelas', consulta: consulta(a), corpo: null }),
  },
  {
    nome: 'ler_tabela',
    titulo: 'Ler uma tabela',
    descricao:
      'Lê linhas de uma tabela ou visão, como a tela lê. Filtros: {"coluna": valor} é igual; sufixos na chave: ' +
      '"coluna.diferente", "coluna.de", "coluna.ate", "coluna.contem", "coluna.em" (array), "coluna.nulo" ' +
      '(true/false). Escolha poucas colunas para respostas menores.',
    escopo: 'sistema:ler',
    entrada: {
      nome: z.string().regex(NOME_DO_BANCO, 'Use o nome exato de listar_tabelas.'),
      filtros: z.record(z.string(), VALOR_SOLTO).optional(),
      colunas: z.array(z.string().max(63)).max(60).optional(),
      ordem: z
        .string()
        .max(300)
        .optional()
        .describe('Ex.: "codigo,-criado_em" ("-" é decrescente).'),
      limite: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .optional()
        .describe('Linhas por página (padrão 100).'),
      pagina: z.number().int().min(1).optional(),
    },
    anotacoes: LER,
    montar: (a) => ({
      metodo: 'GET',
      caminho: `v1/tabelas/${a.nome}`,
      consulta: consulta({
        ...(a.filtros ?? {}),
        colunas: a.colunas,
        ordem: a.ordem,
        limite: a.limite,
        pagina: a.pagina,
      }),
      corpo: null,
    }),
  },
];
