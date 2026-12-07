/**
 * A temperatura do Funil, traduzida para quem atende (Imova, 30/11/2026).
 *
 * Quem calcula é o banco (`app.funil_calcular`, migração 20261130180000), que
 * devolve os pontos e os códigos dos motivos. Nenhum peso mora aqui: este arquivo
 * só põe os códigos em português, na ordem em que uma pessoa perguntaria, e diz
 * o que mudou de uma temperatura para a outra.
 */

import { hora, rotuloDoDia } from './formatos';

export type TemperaturaDoFunil = 'frio' | 'morno' | 'quente' | 'fora';

export type ClienteNoFunil = {
  readonly temperatura: TemperaturaDoFunil;
  readonly pontos: number;
  readonly motivos: readonly string[];
  /** Desde quando está nesta temperatura. */
  readonly desde: string;
};

export type MudancaNoFunil = {
  readonly id: number;
  readonly de: TemperaturaDoFunil | null;
  readonly para: TemperaturaDoFunil;
  readonly motivos: readonly string[];
  readonly em: string;
};

export const ROTULO_DA_TEMPERATURA: Readonly<Record<TemperaturaDoFunil, string>> = {
  frio: 'Frio',
  morno: 'Morno',
  quente: 'Quente',
  fora: 'Fora do Funil',
};

/** Quantas das três barrinhas ficam cheias. */
export const NIVEL_DA_TEMPERATURA: Readonly<Record<TemperaturaDoFunil, 0 | 1 | 2 | 3>> = {
  fora: 0,
  frio: 1,
  morno: 2,
  quente: 3,
};

/**
 * `explica`: decide a temperatura por cima dos pontos (o tempo parado, a marca da
 * equipe...). `na_hora`: deixa quente sem olhar os pontos. Os outros somam ou tiram.
 */
export type TipoDeMotivo = 'explica' | 'na_hora' | 'esquenta' | 'esfria';

type Motivo = { readonly tipo: TipoDeMotivo; readonly texto: string };

/** A ordem desta lista é a ordem na tela. */
const MOTIVOS: ReadonlyMap<string, Motivo> = new Map<string, Motivo>([
  ['marcado_pela_equipe', { tipo: 'explica', texto: 'temperatura marcada pela equipe' }],
  ['proprietario', { tipo: 'explica', texto: 'quer vender ou alugar o próprio imóvel' }],
  ['sem_interesse', { tipo: 'explica', texto: 'sem interesse por enquanto' }],
  ['fora_do_assunto', { tipo: 'explica', texto: 'a conversa saiu do assunto' }],
  ['mais_de_28_dias_sem_escrever', { tipo: 'explica', texto: 'mais de 28 dias sem escrever' }],
  ['mais_de_14_dias_sem_escrever', { tipo: 'explica', texto: 'mais de 14 dias sem escrever' }],

  ['pronto_para_fechar', { tipo: 'na_hora', texto: 'quer fechar' }],
  ['fez_proposta', { tipo: 'na_hora', texto: 'fez proposta' }],
  ['pediu_proposta', { tipo: 'na_hora', texto: 'pediu proposta' }],
  ['marcou_visita', { tipo: 'na_hora', texto: 'tem visita ou reunião marcada' }],
  ['confirmou_visita', { tipo: 'na_hora', texto: 'confirmou a visita' }],
  ['pediu_visita', { tipo: 'na_hora', texto: 'pediu visita' }],

  ['insinuou_visita_ou_proposta', { tipo: 'esquenta', texto: 'deu a entender que quer visita ou proposta' }],
  ['quer_comprar_alugar_ou_negociar', { tipo: 'esquenta', texto: 'quer comprar, alugar ou negociar' }],
  ['pagamento', { tipo: 'esquenta', texto: 'falou de financiamento, entrada ou crédito' }],
  ['orcamento', { tipo: 'esquenta', texto: 'informou o orçamento' }],
  ['prazo', { tipo: 'esquenta', texto: 'informou o prazo' }],
  ['pressa', { tipo: 'esquenta', texto: 'tem pressa' }],
  ['quem_decide', { tipo: 'esquenta', texto: 'chamou quem decide' }],
  ['voltou_em_outro_dia', { tipo: 'esquenta', texto: 'escreveu em mais de um dia' }],
  ['bairro', { tipo: 'esquenta', texto: 'informou o bairro' }],
  ['tipo_e_tamanho', { tipo: 'esquenta', texto: 'informou o tipo e o tamanho' }],
  ['preco', { tipo: 'esquenta', texto: 'perguntou o preço' }],
  ['mandou_5_mensagens', { tipo: 'esquenta', texto: 'mandou 5 mensagens ou mais' }],

  ['sumiu_depois_do_preco', { tipo: 'esfria', texto: 'sumiu depois do preço' }],
  ['achou_caro', { tipo: 'esfria', texto: 'achou caro' }],
  ['nao_gostou_do_local', { tipo: 'esfria', texto: 'não gostou do local' }],
  ['vou_pensar', { tipo: 'esfria', texto: 'disse que vai pensar' }],
  ['comparando', { tipo: 'esfria', texto: 'está comparando com outros' }],
]);

/** Os códigos que a tela conhece; o teste confere com os da migração. */
export const CODIGOS_COM_TEXTO: ReadonlySet<string> = new Set(MOTIVOS.keys());

const ORDEM: ReadonlyMap<string, number> = new Map([...MOTIVOS.keys()].map((codigo, i) => [codigo, i]));

/**
 * Código novo no banco não pode deixar a tela em branco: aparece legível. Entra em
 * "esquenta" por ser o grupo neutro da lista (não muda a frase de cima).
 */
export function motivoDoCodigo(codigo: string): Motivo {
  return MOTIVOS.get(codigo) ?? { tipo: 'esquenta', texto: codigo.replaceAll('_', ' ') };
}

export function ordenarMotivos(motivos: readonly string[]): string[] {
  return [...new Set(motivos)].sort(
    (a, b) => (ORDEM.get(a) ?? ORDEM.size) - (ORDEM.get(b) ?? ORDEM.size),
  );
}

export function motivosDoTipo(motivos: readonly string[], tipo: TipoDeMotivo): string[] {
  return ordenarMotivos(motivos).filter((codigo) => motivoDoCodigo(codigo).tipo === tipo);
}

function juntar(partes: readonly string[]): string {
  if (partes.length <= 1) return partes[0] ?? '';
  return `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}

function maiuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * Os motivos numa frase: "Informou o orçamento e o bairro e perguntou o preço". O
 * que o cliente informou fica junto, para o verbo não se repetir.
 */
export function fraseDosMotivos(motivos: readonly string[]): string {
  const textos = ordenarMotivos(motivos).map((codigo) => motivoDoCodigo(codigo).texto);
  const informados = textos.filter((t) => t.startsWith('informou ')).map((t) => t.slice('informou '.length));
  const partes: string[] = [];
  for (const texto of textos) {
    if (!texto.startsWith('informou ')) partes.push(texto);
    else if (!partes.some((p) => p.startsWith('informou '))) partes.push(`informou ${juntar(informados)}`);
  }
  return maiuscula(juntar(partes));
}

/** A frase de cima: o que decide a temperatura, ou o que mais pesa nela. */
export function fraseDoCliente(cliente: ClienteNoFunil): string {
  const explica = motivosDoTipo(cliente.motivos, 'explica');
  if (explica.length > 0) return fraseDosMotivos(explica);
  const naHora = motivosDoTipo(cliente.motivos, 'na_hora');
  if (naHora.length > 0) return fraseDosMotivos(naHora);
  // Até três que esquentam e um que esfria; o resto está no "Por quê".
  const frase = fraseDosMotivos([
    ...motivosDoTipo(cliente.motivos, 'esquenta').slice(0, 3),
    ...motivosDoTipo(cliente.motivos, 'esfria').slice(0, 1),
  ]);
  return frase === '' ? 'Ainda não há sinais de interesse' : frase;
}

/**
 * "3 pontos". Vazio quando não são os pontos que decidem: fora do Funil, quente na
 * hora, ou temperatura explicada por outra coisa.
 */
export function textoDosPontos(cliente: ClienteNoFunil): string {
  if (
    cliente.temperatura === 'fora' ||
    cliente.motivos.some((codigo) => ['explica', 'na_hora'].includes(motivoDoCodigo(codigo).tipo))
  ) {
    return '';
  }
  return pontosPorExtenso(cliente.pontos);
}

export function pontosPorExtenso(pontos: number): string {
  const numero = pontos.toLocaleString('pt-BR', { maximumFractionDigits: 1 }).replace('-', '−');
  const singular = pontos !== 0 && Math.abs(pontos) < 2;
  return `${numero} ${singular ? 'ponto' : 'pontos'}`;
}

/**
 * Por que a temperatura mudou: só o que é novo em relação à mudança anterior e
 * aponta para o mesmo lado. Vazio se nada disso explicar, para não inventar.
 */
export function porQueMudou(mudanca: MudancaNoFunil, anterior: MudancaNoFunil | null): string {
  if (mudanca.para === 'fora' || mudanca.de === 'fora') {
    return fraseDosMotivos(motivosDoTipo(mudanca.motivos, 'explica'));
  }
  if (mudanca.de === null) return '';
  const antes = new Set(anterior?.motivos ?? []);
  const novos = mudanca.motivos.filter((codigo) => !antes.has(codigo));
  if (novos.includes('marcado_pela_equipe')) return fraseDosMotivos(['marcado_pela_equipe']);
  const subiu = NIVEL_DA_TEMPERATURA[mudanca.para] > NIVEL_DA_TEMPERATURA[mudanca.de];
  const tipos: readonly TipoDeMotivo[] = subiu ? ['na_hora', 'esquenta'] : ['explica', 'esfria'];
  // O que deixa quente na hora decide sozinho: o resto não mudou a temperatura.
  const naHora = novos.filter((codigo) => motivoDoCodigo(codigo).tipo === 'na_hora');
  if (subiu && naHora.length > 0) return fraseDosMotivos(naHora);
  const naDirecao = novos.filter((codigo) => tipos.includes(motivoDoCodigo(codigo).tipo));
  if (naDirecao.length > 0) return fraseDosMotivos(naDirecao);
  const estavaParado = [...antes].some((codigo) => codigo.endsWith('_dias_sem_escrever'));
  const continuaParado = mudanca.motivos.some((codigo) => codigo.endsWith('_dias_sem_escrever'));
  return subiu && estavaParado && !continuaParado ? 'Voltou a escrever' : '';
}

/**
 * A etapa que o Funil sugere para o negócio (migração 20261130233000). Quem muda é
 * a equipe. A frase do motivo vem pronta do banco, que é quem tem as datas.
 */
export type SugestaoDeEtapa = {
  readonly id: number;
  readonly negocioId: string;
  readonly deId: number;
  readonly de: string;
  readonly paraId: number;
  readonly para: string;
  readonly texto: string;
};

/** O que vai para o histórico do negócio: o mesmo começo que o banco escreve. */
export function motivoDaMudanca(sugestao: SugestaoDeEtapa): string {
  return `Sugestão do Funil: ${sugestao.texto}`;
}

/** O que dizer quando o banco recusa; `null` quando basta abrir a folha de mover. */
export function avisoDaRecusa(motivo: unknown): string | null {
  switch (motivo) {
    case 'precisa_da_folha':
      return null;
    case 'sem_permissao':
      return 'Só a equipe da Imova pode decidir.';
    case 'ja_decidida':
      return 'Alguém da equipe já decidiu esta sugestão.';
    case 'etapa_mudou':
      return 'A etapa deste cliente já mudou.';
    case 'nao_vale_mais':
      return 'Algo mudou, e esta sugestão não vale mais.';
    default:
      return 'Não deu para salvar. Tente de novo.';
  }
}

/**
 * A etapa que o Funil mudou sozinho porque o fato está no CRM: visita na agenda, visita
 * feita ou proposta (migração 20261207210000, 07/12/2026). A equipe pode desfazer.
 */
export type EtapaMudadaPeloFunil = {
  readonly id: number;
  readonly de: string;
  readonly para: string;
  readonly texto: string;
  /** Quando o Funil mudou. */
  readonly em: string;
};

/** "hoje às 14:32", "ontem às 09:10", "sexta-feira, 04/12 às 16:00" (fuso de Natal). */
export function quandoMudou(iso: string, agora: Date = new Date()): string {
  const dia = rotuloDoDia(iso, agora);
  return `${dia.palavra}${dia.numero ?? ''} às ${hora(iso)}`;
}

/** O que dizer quando o banco não desfaz. */
export function avisoDoDesfazer(motivo: unknown): string {
  switch (motivo) {
    case 'sem_permissao':
      return 'Só a equipe da Imova pode desfazer.';
    case 'ja_desfeita':
      return 'Alguém da equipe já desfez esta mudança.';
    case 'etapa_mudou':
      return 'A etapa deste cliente já mudou de novo.';
    default:
      return 'Não deu para desfazer. Tente de novo.';
  }
}

// ------------------------------------------------------------- o que vem do banco

function temperaturaDe(valor: unknown): TemperaturaDoFunil | null {
  return valor === 'frio' || valor === 'morno' || valor === 'quente' || valor === 'fora' ? valor : null;
}

function textosDe(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : [];
}

/** Uma linha de `funil_clientes`. `null` se não for de cliente ou vier incompleta. */
export function clienteDaLinha(linha: unknown): ClienteNoFunil | null {
  if (typeof linha !== 'object' || linha === null) return null;
  const l = linha as Record<string, unknown>;
  const temperatura = temperaturaDe(l.temperatura);
  const pontos = Number(l.pontos);
  const motivos = textosDe(l.motivos);
  if (temperatura === null || !Number.isFinite(pontos) || typeof l.desde !== 'string') return null;
  if (motivos.includes('nao_e_cliente')) return null;
  return { temperatura, pontos, motivos, desde: l.desde };
}

/**
 * Uma linha de `funil_sugestoes`, com os nomes das etapas e a etapa de agora do
 * negócio. `null` se vier incompleta ou se a etapa já mudou: o banco só encerra a
 * sugestão no minuto seguinte, e até lá ela não pode continuar na tela.
 */
export function sugestaoDaLinha(linha: unknown): SugestaoDeEtapa | null {
  if (typeof linha !== 'object' || linha === null) return null;
  const l = linha as Record<string, unknown>;
  const nome = (valor: unknown): string | null => {
    const n = typeof valor === 'object' && valor !== null ? (valor as { name?: unknown }).name : null;
    return typeof n === 'string' && n !== '' ? n : null;
  };
  const id = Number(l.id);
  const deId = Number(l.de_etapa);
  const paraId = Number(l.para_etapa);
  const de = nome(l.de);
  const para = nome(l.para);
  const negocio = l.negocio as { stage_id?: unknown } | null | undefined;
  if (![id, deId, paraId].every((n) => Number.isInteger(n) && n > 0)) return null;
  if (de === null || para === null || typeof l.texto !== 'string' || typeof l.deal_id !== 'string') {
    return null;
  }
  if (Number(negocio?.stage_id) !== deId) return null;
  return { id, negocioId: l.deal_id, deId, de, paraId, para, texto: l.texto };
}

/**
 * Uma linha de `funil_sugestoes` que o Funil mudou (situacao 'mudada'). `null` se vier
 * incompleta ou se o negócio já saiu da etapa que o Funil pôs: aí não há o que desfazer.
 */
export function etapaMudadaDaLinha(linha: unknown): EtapaMudadaPeloFunil | null {
  if (typeof linha !== 'object' || linha === null) return null;
  const l = linha as Record<string, unknown>;
  const nome = (valor: unknown): string | null => {
    const n = typeof valor === 'object' && valor !== null ? (valor as { name?: unknown }).name : null;
    return typeof n === 'string' && n !== '' ? n : null;
  };
  const id = Number(l.id);
  const paraId = Number(l.para_etapa);
  const de = nome(l.de);
  const para = nome(l.para);
  const negocio = l.negocio as { stage_id?: unknown } | null | undefined;
  if (![id, paraId].every((n) => Number.isInteger(n) && n > 0)) return null;
  if (de === null || para === null || typeof l.texto !== 'string') return null;
  if (typeof l.decidida_em !== 'string' || Number.isNaN(Date.parse(l.decidida_em))) return null;
  if (Number(negocio?.stage_id) !== paraId) return null;
  return { id, de, para, texto: l.texto, em: l.decidida_em };
}

/** As linhas de `funil_mudancas`, da mais nova para a mais antiga. */
export function mudancasDasLinhas(linhas: unknown): MudancaNoFunil[] {
  if (!Array.isArray(linhas)) return [];
  return linhas.flatMap((linha: unknown): MudancaNoFunil[] => {
    if (typeof linha !== 'object' || linha === null) return [];
    const l = linha as Record<string, unknown>;
    const para = temperaturaDe(l.para);
    const id = Number(l.id);
    if (para === null || !Number.isFinite(id) || typeof l.em !== 'string') return [];
    return [{ id, de: temperaturaDe(l.de), para, motivos: textosDe(l.motivos), em: l.em }];
  });
}
