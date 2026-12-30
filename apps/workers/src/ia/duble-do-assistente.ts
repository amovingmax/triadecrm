/**
 * O cérebro de mentira do Assistente Imova: respostas simuladas, sem gastar API.
 *
 * Só para o computador e os testes (`duble-servidor.ts`). Entende poucas frases, por regra, e
 * usa as ferramentas de verdade: o que ele acha e lê vem do banco, então a tela, a fila, o
 * robô e o envio são exercitados por inteiro. O que é simulado é só o jeito de entender o
 * pedido e de escrever. Quem mede a escrita de verdade é o modelo, a partir de 01/01/2027.
 */
import type { SaidaDoAssistente } from '@komune/prompts';

import type { ChamadaDeFerramenta, PedidoComFerramentas } from './cliente';

export type VoltaSimulada =
  | { readonly tipo: 'ferramenta'; readonly chamada: Omit<ChamadaDeFerramenta, 'id'> }
  | { readonly tipo: 'final'; readonly json: SaidaDoAssistente };

interface Lead {
  readonly lead: string;
  readonly nome: string;
  readonly temperatura?: string;
  readonly imoveis?: string;
  readonly resumo?: string;
  readonly proxima_acao?: string;
  readonly ultima_do_cliente?: string;
  readonly espera?: string;
  readonly nao_pode_receber_mensagem?: boolean;
}
interface Conversa extends Omit<Lead, 'imoveis'> {
  readonly imoveis?: readonly string[];
  readonly mensagens?: readonly { quem: string; quando: string; texto: string }[];
}

const limpo = (t: string): string =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const primeiro = (nome: string): string => (nome === 'sem nome' ? '' : (nome.split(' ')[0] ?? ''));
const maiuscula = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const minuscula = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);

const so = (fala: string): VoltaSimulada => ({
  tipo: 'final',
  json: { fala, cartao: 'nenhum', lead: null, mensagem: null, leads: [] },
});
const usar = (nome: string, entrada: Record<string, unknown>): VoltaSimulada => ({
  tipo: 'ferramenta',
  chamada: { nome, entrada },
});

/** Lugares e palavras com maiúscula que não são gente. */
const NAO_E_NOME = new Set([
  'pipa', 'natal', 'brisa', 'mall', 'imova', 'whatsapp', 'capim', 'ponta', 'macio', 'negra', 'instagram', 'crm', 'parnamirim', 'tibau',
]);
const DEPOIS_DE_PARA = new Set([
  'ele', 'ela', 'eles', 'elas', 'esse', 'essa', 'este', 'esta', 'o', 'a', 'os', 'as', 'cliente', 'lead', 'leads', 'todos', 'mim',
  'saber', 'ver', 'visitar', 'amanha', 'hoje', 'que', 'um', 'uma', 'responder', 'conversa', 'quem', 'minha', 'meu',
]);

function nomeNoPedido(pedido: string): string | null {
  const comMaiuscula = [
    ...pedido.matchAll(/(?<![\p{L}])(?:para|pra|pro|com|do|da|de|o|a|ao|à|é)\s+((?:\p{Lu}[\p{L}'-]+)(?:\s+\p{Lu}[\p{L}'-]+)*)/gu),
  ]
    .map((m) => m[1] ?? '')
    .filter((n) => !NAO_E_NOME.has(limpo(n.split(' ')[0] ?? '')));
  if (comMaiuscula[0] !== undefined) return comMaiuscula[0];
  const depois = /(?:^|\s)(?:para|pra|pro|com)\s+(?:o\s+|a\s+)?([\p{L}]{3,})/iu.exec(pedido)?.[1];
  if (depois !== undefined && !DEPOIS_DE_PARA.has(limpo(depois)) && !NAO_E_NOME.has(limpo(depois))) return depois;
  return null;
}

const PEDE_MENSAGEM =
  /^(manda|mande|mandar|envia|envie|enviar|escreve|escreva|pergunta|pergunte|avisa|avise|diz|diga|fala|fale|chama|chame|responde|responda)\b|\b(manda|mande|mandar|enviar|envia)\b.*\b(mensagem|oi|bom dia|boa tarde|boa noite|lembrete)\b/;

function textoDaMensagem(pedido: string, c: Conversa): string {
  const nome = primeiro(c.nome);
  const oi = nome === '' ? 'Oi! ' : `Oi, ${nome}! `;
  const ditado = /(?:exatamente|assim|texto)\s*:\s*(.+)$/isu.exec(pedido)?.[1] ?? /["“](.+?)["”]/su.exec(pedido)?.[1];
  if (ditado !== undefined) return maiuscula(ditado.trim());
  const pergunta =
    /(?:pergunt\p{L}*|perguntando)\s+(?:(?:para|pra|pro|a|ao|à)\s+(?:o\s+|a\s+)?[\p{L}']+\s+)?(?:se|)\s*(?:ela|ele)?\s*(.+)$/iu.exec(pedido)?.[1];
  if (pergunta !== undefined && pergunta.length > 3) {
    const p = pergunta.replace(/[.?!]+$/u, '').replace(/^(quando|como|qual|onde|quanto)\s+(ela|ele)\s+/iu, '$1 você ');
    return `${oi}${maiuscula(/^(quando|como|qual|onde|quanto)\b/iu.test(p) ? p : `você ${minuscula(p)}`)}?`;
  }
  const recado = /\b(?:que|avisando que|dizendo que)\s+(.+)$/iu.exec(pedido)?.[1];
  if (recado !== undefined && recado.length > 3) return `${oi}${maiuscula(recado.replace(/[.!]+$/u, ''))}.`;
  const imovel = c.imoveis?.[0];
  return imovel === undefined
    ? `${oi}Tudo bem? Ficou alguma dúvida que eu possa te ajudar?`
    : `${oi}Tudo bem? Conseguiu pensar ${/^(sala|casa|loja|cobertura)\b/iu.test(imovel) ? 'na' : 'no'} ${minuscula(imovel)}? Se ficou alguma dúvida, me fala por aqui.`;
}

/** "mais curto", "tira o preço", "troca X por Y" em cima do último texto. */
function mudarTexto(pedido: string, texto: string): string {
  const troca = /troca\p{L}*\s+["“]?(.+?)["”]?\s+por\s+["“]?(.+?)["”]?[.]?$/iu.exec(pedido);
  if (troca !== null) return texto.split(troca[1] ?? '').join(troca[2] ?? '');
  const frases = texto.match(/[^.!?]+[.!?]+/gu)?.map((f) => f.trim()) ?? [texto];
  if (/preco|valor/.test(limpo(pedido))) {
    const sem = frases.filter((f) => !/R\$|\d+\s*mil/iu.test(f));
    return sem.length === 0 ? texto : sem.join(' ');
  }
  if (/curt/.test(limpo(pedido))) return frases.slice(0, 2).join(' ');
  return `${texto} Me fala por aqui, sem pressa.`;
}

const CARTAO_DE_MENSAGEM = /\[cartão: mensagem para (lead-[0-9a-f]{6}) \(([^)]*)\), [^\]]*\]\s*([^\n]*)/gu;

const FORA: readonly (readonly [RegExp, string])[] = [
  [/\b(cria|crie|criar|monta|monte|montar|faz|faca)\b.*\blote\b|\b(para|pro|pra|no|do|ao) lote\b(?! de (pipa|terreno))|\btodos (os|eles)\b|\bpara todos\b|\bpara os (quentes|mornos|frios)\b/, 'Mensagem para vários de uma vez ainda não dá por aqui. Hoje se faz em Lotes.'],
  [/\b(muda|mude|baixa|baixe|aumenta|aumente|altera|altere|coloca|atualiza)\b.*\b(preco|valor|anuncio)\b/, 'Mudar preço ainda não dá por aqui. Hoje se faz em Anúncios, abrindo o imóvel.'],
  [/\b(ensina|ensine|anota|anote|aprende|aprenda)\b|\b(guarda|poe|coloca)\b.*\bcaderno\b/, 'Ensinar a IA ainda não dá por aqui. Hoje se faz no Caderno.'],
  [/\b(marca|marque|agenda|agende|remarca|desmarca)\b.*\b(visita|reuniao|dia|horario)\b/, 'Marcar visita ainda não dá por aqui. Hoje se faz na Agenda.'],
  [/\b(move|mova|muda|mude|passa)\b.*\b(etapa|funil)\b/, 'Mudar a etapa ainda não dá por aqui. Hoje se faz no Funil.'],
];

function filtrosDaPergunta(p: string): { filtros: Record<string, unknown>; titulo: string; vazio: string } | null {
  const filtros: Record<string, unknown> = {};
  const partes: string[] = [];
  const temperatura = /\bquentes?\b/.test(p) ? 'quente' : /\bmornos?\b/.test(p) ? 'morno' : /\bfrios?\b/.test(p) ? 'frio' : null;
  if (temperatura !== null) {
    filtros.temperatura = temperatura;
    partes.push(temperatura);
  }
  if (/espera(ndo)?\b.*respo|sem resposta|falta responder|preciso responder|nao respondi/.test(p)) {
    filtros.espera = 'nossa_resposta';
    partes.push('esperando nossa resposta');
  } else if (/nao respond(eu|eram|em|e)\b|sumi(u|ram)|parad(o|os|a|as)\b/.test(p)) {
    filtros.espera = 'resposta_do_cliente';
    filtros.parado_ha_dias = Number(/(\d+)\s*dias?/.exec(p)?.[1] ?? 3);
    partes.push(`sem falar há mais de ${String(filtros.parado_ha_dias)} dias`);
  }
  if (/\b(chegou|chegaram|novos?|novas?)\b/.test(p)) {
    filtros.chegou_nos_ultimos_dias = /semana/.test(p) ? 7 : 1;
    partes.push(/semana/.test(p) ? 'que chegou na semana' : 'que chegou desde ontem');
  }
  const imovel = /\b(pipa|sala|casa|apartamento|terreno|brisa)\b/.exec(p)?.[1];
  if (imovel !== undefined && /\b(leads?|clientes?|quem|interessad)/.test(p)) {
    filtros.imovel = imovel;
    partes.push(`com interesse em ${imovel}`);
  }
  if (partes.length === 0) return null;
  return { filtros, titulo: partes.join(', '), vazio: `Nenhum lead ${partes.join(', ')} agora.` };
}

/** Uma volta do modelo de mentira: olha a conversa até aqui e decide. */
export function voltaDoAssistente(pedido: PedidoComFerramentas): VoltaSimulada {
  const primeiroTurno = pedido.turnos[0];
  const texto = primeiroTurno?.papel === 'usuario' ? primeiroTurno.texto : '';
  const doAdmin = texto.slice(texto.lastIndexOf('\nPEDIDO: ') + 9).trim();
  const p = limpo(doAdmin);
  const aberta = /CONVERSA ABERTA NA TELA: (lead-[0-9a-f]{6})/.exec(texto)?.[1] ?? null;
  const chat = /O CHAT ATÉ AQUI:\n([\s\S]*)\n\nPEDIDO: /u.exec(texto)?.[1] ?? '';

  const lidos = pedido.turnos.flatMap((t) =>
    t.papel === 'resultados' ? t.resultados.map((r) => (r.erro === true ? null : (JSON.parse(r.texto) as Record<string, unknown>))) : [],
  );
  if (lidos.includes(null)) return so('Não consegui ler os dados agora. Tente de novo em instantes.');
  const busca = lidos.find((r) => r !== null && 'leads' in r) as { total: number; leads: Lead[] } | undefined;
  const conversa = lidos.find((r) => r !== null && 'mensagens' in r) as Conversa | undefined;
  const imoveis = lidos.find((r) => r !== null && 'imoveis' in r && 'total' in r) as { imoveis: Record<string, unknown>[] } | undefined;
  const notas = lidos.find((r) => r !== null && 'notas' in r) as { notas: string[] } | undefined;

  // ------------------------------------------------------------ respostas ao que já foi lido
  if (notas !== undefined) {
    return so(notas.notas[0] === undefined ? 'Não achei nada no Caderno sobre isso.' : `No Caderno está assim: ${notas.notas[0].slice(0, 500)}`);
  }
  if (imoveis !== undefined) {
    const i = imoveis.imoveis[0];
    if (i === undefined) return so('Não achei esse imóvel no cadastro.');
    const reais = (v: unknown): string => `R$ ${Number(v).toLocaleString('pt-BR')}`;
    const preco = i.preco_venda_reais !== undefined ? reais(i.preco_venda_reais) : i.preco_aluguel_reais !== undefined ? `${reais(i.preco_aluguel_reais)} por mês` : 'sem preço no cadastro';
    return so(`${String(i.titulo)}: ${preco}${i.area_total_m2 === undefined ? '' : `, ${String(i.area_total_m2)} m²`}, em ${String(i.bairro ?? i.cidade ?? 'Natal')}. Está ${String(i.situacao)}.`);
  }

  const escolhendo = /\[cartão: qual deles\?\][^\n]*$/u.test(chat.trimEnd());
  const pedidoAnterior = [...chat.matchAll(/^administrador: (.+)$/gmu)].at(-1)?.[1] ?? '';
  const pedidoDeVerdade = escolhendo && pedidoAnterior !== '' ? pedidoAnterior : doAdmin;
  const verdade = limpo(pedidoDeVerdade);
  const cartoes = [...chat.matchAll(CARTAO_DE_MENSAGEM)];
  const ultimoCartao = cartoes.at(-1);
  const mexendo =
    ultimoCartao !== undefined &&
    /\b(mais curt\p{L}*|encurta|tira|tirar|troca|trocar|muda o texto|mais leve|mais simpatic\p{L}*|refaz|outro texto)\b/u.test(p);
  const eMensagem = mexendo || PEDE_MENSAGEM.test(verdade);

  if (conversa !== undefined) {
    if (!eMensagem) {
      const ultima = conversa.mensagens?.at(-1);
      return so(
        [
          conversa.resumo ?? `${conversa.nome}: ainda sem resumo da conversa.`,
          ultima === undefined ? '' : `Última mensagem (${ultima.quem}, ${ultima.quando}): "${ultima.texto}"`,
          conversa.proxima_acao === undefined ? '' : `Próxima ação: ${minuscula(conversa.proxima_acao)}`,
        ]
          .filter((t) => t !== '')
          .join('\n'),
      );
    }
    if (conversa.nao_pode_receber_mensagem === true) {
      return so(`${primeiro(conversa.nome) || 'Este lead'} pediu para não receber mensagem ou está bloqueado. Não dá para mandar.`);
    }
    const mensagem = mexendo ? mudarTexto(doAdmin, ultimoCartao?.[3] ?? '') : textoDaMensagem(pedidoDeVerdade, conversa);
    return {
      tipo: 'final',
      json: {
        fala: mexendo ? 'Mudei o texto. Veja se ficou bom.' : `O texto para ${primeiro(conversa.nome) || 'este lead'} está pronto. Confira antes de enviar.`,
        cartao: 'mensagem',
        lead: conversa.lead,
        mensagem,
        leads: [],
      },
    };
  }

  const filtros = filtrosDaPergunta(verdade);
  if (busca !== undefined) {
    const linhas = (cartao: 'lista' | 'escolha', fala: string): VoltaSimulada => ({
      tipo: 'final',
      json: {
        fala,
        cartao,
        lead: null,
        mensagem: null,
        leads: busca.leads.slice(0, 12).map((l) => ({
          lead: l.lead,
          porque: (l.proxima_acao ?? l.resumo ?? l.imoveis ?? 'Sem resumo ainda').slice(0, 138),
        })),
      },
    });
    if (filtros !== null && !eMensagem) {
      if (busca.leads.length === 0) return so(filtros.vazio);
      return linhas('lista', `${busca.total === 1 ? 'Achei 1 lead' : `Achei ${busca.total} leads`}: ${filtros.titulo}.`);
    }
    const [unico] = busca.leads;
    if (unico === undefined) return so('Não achei esse lead. Me diga o nome completo ou o telefone.');
    if (busca.leads.length > 1) return linhas('escolha', `Achei ${busca.total} com esse nome. Qual deles?`);
    return usar('ler_conversa', { lead: unico.lead });
  }

  // --------------------------------------------------------------------- o primeiro passo
  if (mexendo) return usar('ler_conversa', { lead: ultimoCartao?.[1] ?? '' });
  if (escolhendo && aberta !== null) return usar('ler_conversa', { lead: aberta });
  if (/^(oi|ola|bom dia|boa tarde|boa noite)[ !.]*$/.test(p)) return so('Oi! Posso procurar leads, resumir uma conversa ou escrever uma mensagem. O que você precisa?');
  for (const [regra, fala] of FORA) if (regra.test(p)) return so(fala);
  if (!eMensagem && filtros !== null) return usar('buscar_leads', filtros.filtros);
  if (/\b(caderno|escritura|financiamento|documentacao|usucapiao)\b/.test(p) && !eMensagem) return usar('ler_caderno', { assunto: doAdmin.slice(0, 120) });
  if (/\b(preco|valor|quanto custa|metragem|tamanho)\b/.test(p) && !eMensagem) {
    return usar('procurar_imovel', { texto: /\b(terreno|sala|casa|apartamento)\b/.exec(p)?.[1] ?? 'terreno' });
  }
  const nome = nomeNoPedido(doAdmin) ?? /\[\[TELEFONE_\d+\]\]/.exec(doAdmin)?.[0] ?? null;
  if (nome !== null) return usar('buscar_leads', { nome });
  const doLead = eMensagem || /\b(resum\p{L}*|como (esta|vai|anda)|o que falta|essa conversa|esse (lead|cliente)|ela|ele)\b/u.test(p);
  if (doLead) {
    const lead = aberta ?? ultimoCartao?.[1] ?? null;
    if (lead !== null) return usar('ler_conversa', { lead });
    return so('De quem você está falando? Me diga o nome ou abra a conversa.');
  }
  return so('Nesta versão de teste as respostas são simuladas, e eu entendo poucas frases. Tente: "quem está quente?", "quem espera resposta?", "resumo da Marina" ou "pergunta para a Marina se ela decidiu".');
}
