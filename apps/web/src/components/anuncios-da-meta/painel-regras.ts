/**
 * As contas e as frases da página de cada anúncio da Meta (24/12/2026).
 *
 * O banco (`relatorio_imova_anuncios_da_meta`) diz de cada pessoa até onde a conversa
 * foi, que texto ela viu e como chamou; aqui só se junta, se conta e se põe em palavras.
 * Sempre contagem ("3 de 11"), nunca porcentagem: são poucas pessoas. Tudo puro, com o
 * relógio por parâmetro, para o Vitest conferir.
 */
import { fraseDosMotivos, ordenarMotivos } from '@/components/conversas/funil-regra';
import type {
  AnuncioDaMetaComPessoas,
  PessoaDoAnuncioDaMeta,
  PessoaTalvezDoAnuncio,
  VersaoDoAnuncioDaMeta,
} from '@/components/relatorios/dados-vende';
import { contar, diaMes, horaEmNatal, plural } from '@/components/relatorios/formatos-vende';

import { naAbaDoAnuncio, nomeDoAnuncio } from './formatos';

const HORA = 3_600_000;
const DIA = 24 * HORA;
/** Os prazos do aviso de parado. O banco usa os mesmos (`app.anuncios_da_meta_parados`). */
export const DIAS_PARADO_CAMPANHA = 2;
export const DIAS_PARADO_UM_ANUNCIO = 5;
/** Quantos dias cabem no quadro de quem chegou em cada dia. */
export const DIAS_NO_QUADRO = 17;
/** Com menos gente que isto, a tela não compara nada. */
export const MINIMO_PARA_COMPARAR = 8;
/** Abaixo disto, uma opção sozinha ainda não diz nada contra a outra. */
const MINIMO_POR_OPCAO = 10;

const ms = (iso: string) => new Date(iso).getTime();

// ---------------------------------------------------------------------------
// Pessoas e contas
// ---------------------------------------------------------------------------

/** 0 = não respondeu mais, 1 = continuou, 2 = morno, 3 = quente: a cor da bolinha. */
export type Nivel = 0 | 1 | 2 | 3;

export function nivelDaPessoa(p: Pick<PessoaDoAnuncioDaMeta, 'pico' | 'continuou'>): Nivel {
  if (p.pico === 'quente') return 3;
  if (p.pico === 'morno') return 2;
  return p.continuou ? 1 : 0;
}

export const TEXTO_DO_NIVEL: Readonly<Record<Nivel, string>> = {
  0: 'não respondeu mais',
  1: 'continuou a conversa',
  2: 'morno',
  3: 'quente',
};

/** Uma pessoa com o anúncio por onde chegou; sem anúncio, é quem a equipe confirmou. */
export type Chegada = PessoaDoAnuncioDaMeta & { anuncio: string | null };

/**
 * Quem chegou pelos anúncios, cada pessoa uma vez só (vale a primeira chegada), da mais
 * antiga para a mais nova.
 */
export function chegadasDos(anuncios: readonly AnuncioDaMetaComPessoas[]): Chegada[] {
  const todas = anuncios
    .flatMap((a) => a.pessoas.map((p): Chegada => ({ ...p, anuncio: a.id })))
    .sort((a, b) => ms(a.chegou_em) - ms(b.chegou_em));
  const vistas = new Set<string>();
  return todas.filter((p) => !vistas.has(p.conversation_id) && Boolean(vistas.add(p.conversation_id)));
}

/** O nome no WhatsApp pode ser só um ponto ou um desenho: aí não é nome. */
export function nomeDaPessoa(p: Pick<PessoaDoAnuncioDaMeta, 'nome'>): string {
  const nome = p.nome?.trim() ?? '';
  return /[\p{L}\p{N}]/u.test(nome) ? nome : 'Sem nome';
}

/** Proprietário e parceiro aparecem na lista, mas não são cliente: ficam fora da conta. */
export function contaComoCliente(p: Pick<PessoaDoAnuncioDaMeta, 'fora_da_conta'>): boolean {
  return !p.fora_da_conta;
}

export type Contas = { chegaram: number; continuaram: number; interesse: number; quentes: number; visitas: number };

export function contasDe(pessoas: readonly PessoaDoAnuncioDaMeta[]): Contas {
  return {
    chegaram: pessoas.length,
    continuaram: pessoas.filter((p) => p.continuou).length,
    interesse: pessoas.filter((p) => nivelDaPessoa(p) >= 2).length,
    quentes: pessoas.filter((p) => nivelDaPessoa(p) === 3).length,
    visitas: pessoas.filter((p) => p.visita).length,
  };
}

/** "11 chegaram, 9 continuaram, 5 com interesse, 3 quentes": o que as bolinhas dizem. */
export function resumoDasContas(c: Contas): string {
  return [
    contar(c.chegaram, 'chegou', 'chegaram'),
    c.continuaram === 0 ? 'ninguém continuou' : contar(c.continuaram, 'continuou', 'continuaram'),
    `${c.interesse || 'ninguém'} com interesse`,
    c.quentes > 0 ? contar(c.quentes, 'quente', 'quentes') : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/** As bolinhas em fila: do quente a quem não respondeu, e a mais antiga antes. */
export function emOrdemDeBolinha<T extends PessoaDoAnuncioDaMeta>(pessoas: readonly T[]): T[] {
  return [...pessoas].sort((a, b) => nivelDaPessoa(b) - nivelDaPessoa(a) || ms(a.chegou_em) - ms(b.chegou_em));
}

/** A lista de quem chegou: quem foi mais longe primeiro, quem está fora da conta no fim. */
export function emOrdemDeLista<T extends PessoaDoAnuncioDaMeta>(pessoas: readonly T[]): T[] {
  return [...pessoas].sort(
    (a, b) =>
      Number(!contaComoCliente(a)) - Number(!contaComoCliente(b)) ||
      nivelDaPessoa(b) - nivelDaPessoa(a) ||
      ms(b.chegou_em) - ms(a.chegou_em),
  );
}

const TEMPERATURA = { quente: 'Quente', morno: 'Morno', frio: 'Frio', fora: 'Fora do Funil' } as const;

/** "Morno, hoje frio": o ponto mais alto e, se mudou, como está agora. */
export function temperaturaNoCartao(p: PessoaDoAnuncioDaMeta): string {
  if (p.fora_da_conta === 'proprietario') return 'Proprietário';
  if (p.fora_da_conta === 'parceiro') return 'Parceiro';
  const pico = p.pico ?? p.temperatura;
  if (!pico) return 'Sem temperatura';
  const agora = p.temperatura;
  if (agora && agora !== pico) return `${TEMPERATURA[pico]}, hoje ${TEMPERATURA[agora].toLowerCase()}`;
  return TEMPERATURA[pico];
}

/** Por que chegou até ali, nos três motivos que mais pesam. */
export function porqueDaTemperatura(p: PessoaDoAnuncioDaMeta): string {
  const frase = fraseDosMotivos(ordenarMotivos(p.pico_motivos ?? []).slice(0, 3));
  if (!contaComoCliente(p)) return 'Fora da conta: não é cliente';
  if (nivelDaPessoa(p) >= 2) return frase || (p.continuou ? 'Continuou a conversa' : 'Não respondeu mais');
  if (!p.continuou) return 'Não respondeu mais';
  return frase || 'Continuou a conversa';
}

const UF_DO_DDD: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries({
    SP: '11 12 13 14 15 16 17 18 19', RJ: '21 22 24', ES: '27 28', MG: '31 32 33 34 35 37 38',
    PR: '41 42 43 44 45 46', SC: '47 48 49', RS: '51 53 54 55', DF: '61', GO: '62 64', TO: '63',
    MT: '65 66', MS: '67', AC: '68', RO: '69', BA: '71 73 74 75 77', SE: '79', PE: '81 87', AL: '82',
    PB: '83', RN: '84', CE: '85 88', PI: '86 89', PA: '91 93 94', AM: '92 97', RR: '95', AP: '96', MA: '98 99',
  }).flatMap(([uf, ddds]) => ddds.split(' ').map((ddd) => [ddd, uf])),
);

/** O DDD e o estado do telefone; fora do Brasil, só diz isso. */
export function lugarDoTelefone(e164: string | null | undefined): { ddd: string | null; uf: string | null } {
  const t = e164?.trim() ?? '';
  const ddd = /^\+55(\d{2})\d{8,9}$/.exec(t)?.[1] ?? null;
  return { ddd, uf: ddd ? (UF_DO_DDD[ddd] ?? null) : null };
}

/** "DDD 84 · RN", "Fora do Brasil" ou "Sem número". */
export function lugarDaPessoa(e164: string | null | undefined): string {
  if (!e164?.trim()) return 'Sem número';
  const { ddd, uf } = lugarDoTelefone(e164);
  if (!ddd) return 'Fora do Brasil';
  return uf ? `DDD ${ddd} · ${uf}` : `DDD ${ddd}`;
}

// ---------------------------------------------------------------------------
// Os anúncios da aba, por grupo ("Terreno Pipa") e público ("Natal")
// ---------------------------------------------------------------------------

export type GrupoDeAnuncios = { nome: string; anuncios: AnuncioDaMetaComPessoas[] };

export function grupoDoAnuncio(a: AnuncioDaMetaComPessoas): string {
  return a.grupo?.trim() || nomeDoAnuncio(a);
}

/** Os anúncios desta aba, juntos pelo grupo, na ordem em que o banco mandou. */
export function gruposDaAba(anuncios: readonly AnuncioDaMetaComPessoas[]): GrupoDeAnuncios[] {
  const grupos = new Map<string, AnuncioDaMetaComPessoas[]>();
  for (const a of anuncios) {
    if (naAbaDoAnuncio(a) !== true) continue;
    const nome = grupoDoAnuncio(a);
    grupos.set(nome, [...(grupos.get(nome) ?? []), a]);
  }
  return [...grupos].map(([nome, lista]) => ({ nome, anuncios: lista }));
}

/**
 * O grupo que está na tela: o que tem algum dos anúncios escolhidos; sem escolha, o
 * primeiro. Pelo código, e não pelo nome: trocar o nome do anúncio não tira a página dele.
 */
export function grupoNaTela(grupos: readonly GrupoDeAnuncios[], escolhidos: readonly string[]): GrupoDeAnuncios | undefined {
  return grupos.find((g) => g.anuncios.some((a) => escolhidos.includes(a.id))) ?? grupos[0];
}

/** O botão do público: "Natal". Sem público, o que distingue o anúncio dos outros. */
export function publicoCurto(a: AnuncioDaMetaComPessoas): string {
  return a.publico?.trim() || a.conjunto?.trim() || `Código ${a.id.slice(-4)}`;
}

/** O nome do cartão: "Público de Natal"; anúncio sozinho e sem público, o próprio nome. */
export function nomeNoCartao(a: AnuncioDaMetaComPessoas, sozinho: boolean): string {
  const publico = a.publico?.trim();
  if (publico) return /p[úu]blico/i.test(a.nome ?? '') || !a.nome ? `Público de ${publico}` : publico;
  return sozinho ? nomeDoAnuncio(a) : publicoCurto(a);
}

/** A letra no lugar da foto, quando o anúncio não tem imóvel ligado. */
export function letraDoGrupo(nome: string): string {
  return (nome.match(/\p{L}|\p{N}/u)?.[0] ?? 'A').toUpperCase();
}

// ---------------------------------------------------------------------------
// O aviso de parado e o quadro dos dias
// ---------------------------------------------------------------------------

/** "5 horas", "quase 3 dias", "8 dias". */
export function haQuanto(diferenca: number): string {
  if (diferenca < HORA) return 'menos de 1 hora';
  if (diferenca < DIA) return contar(Math.floor(diferenca / HORA), 'hora', 'horas');
  const dias = diferenca / DIA;
  const inteiros = Math.floor(dias);
  return dias - inteiros > 0.75 ? `quase ${inteiros + 1} dias` : contar(inteiros, 'dia', 'dias');
}

function intervalo(diferenca: number): string {
  return diferenca <= 3 * DIA
    ? contar(Math.round(diferenca / HORA), 'hora', 'horas')
    : contar(Math.round(diferenca / DIA), 'dia', 'dias');
}

const listar = (partes: readonly string[]) =>
  partes.length <= 1 ? (partes[0] ?? '') : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;

export type AvisoDeParado = {
  /** `alerta` pede gente; `visto` é o alerta que alguém já viu; `calmo` só informa. */
  tom: 'calmo' | 'alerta' | 'visto';
  titulo: string;
  texto: string;
};

const PARADO_NA_META: Partial<Record<NonNullable<AnuncioDaMetaComPessoas['na_meta']>, string>> = {
  pausado: 'Pausado na Meta',
  desativado: 'Desativado na Meta',
  rascunho: 'Ainda é rascunho na Meta',
  em_analise: 'Em análise na Meta',
};

/** O que o cartão ao lado da foto diz: se está chegando gente, ou desde quando parou. */
export function avisoDeParado(
  anuncios: readonly AnuncioDaMetaComPessoas[],
  chegadas: readonly Chegada[],
  agora: string,
): AvisoDeParado {
  const hoje = ms(agora);
  const um = anuncios.length === 1;
  const prazo = um ? DIAS_PARADO_UM_ANUNCIO : DIAS_PARADO_CAMPANHA;
  const ultima = chegadas.at(-1);
  const quando = ultima ? `A última pessoa chegou em ${diaMes(ultima.chegou_em)}, às ${horaEmNatal(ultima.chegou_em)}.` : '';
  const vivos = anuncios.filter((a) => !a.na_meta || a.na_meta === 'ativo');

  // Parado de propósito (ou ainda não no ar) não é alerta.
  if (vivos.length === 0 && anuncios.length > 0) {
    const situacao = PARADO_NA_META[anuncios[0]?.na_meta ?? 'pausado'] ?? 'Fora do ar na Meta';
    return { tom: 'calmo', titulo: situacao, texto: quando || 'Ninguém chegou ainda.' };
  }

  const desde = ultima
    ? ms(ultima.chegou_em)
    : Math.max(...anuncios.map((a) => (a.cadastrado_em ? ms(a.cadastrado_em) : hoje)));
  const parado = hoje - desde;
  if (parado < prazo * DIA) {
    return ultima
      ? {
          tom: 'calmo',
          titulo: `Última pessoa há ${haQuanto(parado)}`,
          texto: `${quando} Com ${prazo} dias sem ninguém, o CRM avisa a equipe.`,
        }
      : {
          tom: 'calmo',
          titulo: 'Esperando a primeira pessoa',
          texto: `O CRM conta os dias desde ${diaMes(new Date(desde).toISOString())}. Com ${prazo} dias sem ninguém, ele avisa a equipe.`,
        };
  }

  const visto = anuncios.every((a) => a.parada_vista_ate && ms(a.parada_vista_ate) >= desde);
  if (visto) {
    return {
      tom: 'visto',
      titulo: 'Quem chegou em cada dia',
      texto: ultima
        ? `Parado desde ${diaMes(ultima.chegou_em)}, já visto. O CRM só avisa de novo se voltar a chegar gente e parar outra vez.`
        : 'Ninguém chegou ainda, já visto. O CRM só avisa de novo depois que alguém chegar.',
    };
  }
  if (!ultima) {
    return {
      tom: 'alerta',
      titulo: `Ninguém chegou ${um ? 'por este anúncio' : 'pelos anúncios'} em ${haQuanto(parado)}`,
      texto: 'Vale ver no Gerenciador se ele está sendo entregue.',
    };
  }

  const titulo = `Ninguém chega ${um ? 'por este anúncio' : 'pelos anúncios'} há ${haQuanto(parado)}`;
  const buracos = chegadas.slice(1).map((p, i) => ms(p.chegou_em) - ms(chegadas[i]!.chegou_em));
  const maior = Math.max(0, ...buracos);
  // Só compara com o ritmo de antes quando havia ritmo, e quando agora é pior.
  const ritmo = chegadas.length >= 5 && maior > 0 && maior < parado ? `Antes disso, o maior intervalo tinha sido de ${intervalo(maior)}.` : quando;
  const atrasados = um
    ? []
    : anuncios
        .map((a) => ({ a, fim: a.pessoas.length ? Math.max(...a.pessoas.map((p) => ms(p.chegou_em))) : null }))
        .filter((x): x is { a: AnuncioDaMetaComPessoas; fim: number } => x.fim !== null)
        .filter((x) => hoje - x.fim >= DIAS_PARADO_UM_ANUNCIO * DIA);
  const detalhe =
    atrasados.length === 0 || atrasados.length === anuncios.length
      ? ''
      : atrasados.length === 1
        ? ` Pelo anúncio de ${publicoCurto(atrasados[0]!.a)}, ninguém desde ${diaMes(new Date(atrasados[0]!.fim).toISOString())}.`
        : ` Pelos anúncios de ${listar(atrasados.map((x) => publicoCurto(x.a)))}, ninguém há mais de ${DIAS_PARADO_UM_ANUNCIO} dias.`;
  return { tom: 'alerta', titulo, texto: `${ritmo}${detalhe}` };
}

const DIA_CIVIL = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit',
});

export type DiaDoQuadro = { chave: string; dia: string; pessoas: Chegada[]; resto: number };

/**
 * Os dias do quadro: os últimos 17, até hoje. Se ninguém chegou neles, os 17 em que
 * alguém chegou por último, para o quadro não ficar vazio.
 */
export function diasDoQuadro(chegadas: readonly Chegada[], agora: string, maximoPorDia = 7): DiaDoQuadro[] {
  // Meio-dia em Natal: somar 24 h nunca cai no dia errado.
  const meioDia = (t: number) => ms(`${DIA_CIVIL.format(new Date(t))}T12:00:00-03:00`);
  const hoje = meioDia(ms(agora));
  const inicioDeHoje = hoje - (DIAS_NO_QUADRO - 1) * DIA;
  const ultima = chegadas.length ? meioDia(Math.max(...chegadas.map((p) => ms(p.chegou_em)))) : hoje;
  const primeira = chegadas.length ? meioDia(Math.min(...chegadas.map((p) => ms(p.chegou_em)))) : hoje;
  const inicio = ultima >= inicioDeHoje ? inicioDeHoje : Math.max(primeira, ultima - 10 * DIA);
  return Array.from({ length: DIAS_NO_QUADRO }, (_, i) => {
    const chave = DIA_CIVIL.format(new Date(inicio + i * DIA));
    const doDia = emOrdemDeBolinha(chegadas.filter((p) => DIA_CIVIL.format(new Date(p.chegou_em)) === chave));
    return {
      chave,
      dia: chave.slice(8),
      pessoas: doDia.slice(0, maximoPorDia),
      resto: Math.max(0, doDia.length - maximoPorDia),
    };
  });
}

// ---------------------------------------------------------------------------
// O que traz gente interessada: as cinco comparações
// ---------------------------------------------------------------------------

export type Recorte = 'publico' | 'texto' | 'mensagem' | 'app' | 'ddd';

export const NOME_DO_RECORTE: Readonly<Record<Recorte, { aba: string; coluna: string }>> = {
  publico: { aba: 'Público', coluna: 'Público do anúncio' },
  texto: { aba: 'Texto', coluna: 'Texto e vídeo' },
  mensagem: { aba: 'Primeira mensagem', coluna: 'Como a pessoa chamou' },
  app: { aba: 'Instagram ou Facebook', coluna: 'Onde viu o anúncio' },
  ddd: { aba: 'DDD', coluna: 'DDD do telefone' },
};

/** Público só faz sentido com mais de um anúncio na tela. */
export function recortesDaTela(quantosAnuncios: number): Recorte[] {
  const todos: Recorte[] = ['publico', 'texto', 'mensagem', 'app', 'ddd'];
  return quantosAnuncios > 1 ? todos : todos.filter((r) => r !== 'publico');
}

export type LinhaDaComparacao = { chave: string; nome: string; sub: string; pessoas: Chegada[]; contas: Contas };

type TextoNoAr = VersaoDoAnuncioDaMeta & { nome: string };

/** Os textos que estes anúncios já mostraram, juntos, do mais antigo ao mais novo. */
export function textosDosAnuncios(anuncios: readonly AnuncioDaMetaComPessoas[]): TextoNoAr[] {
  const porChave = new Map<string, VersaoDoAnuncioDaMeta>();
  for (const v of anuncios.flatMap((a) => a.versoes ?? [])) {
    const ja = porChave.get(v.chave);
    porChave.set(
      v.chave,
      ja
        ? {
            ...ja,
            videos: [...new Set([...ja.videos, ...v.videos])],
            primeira_em: ms(v.primeira_em) < ms(ja.primeira_em) ? v.primeira_em : ja.primeira_em,
            ultima_em: ms(v.ultima_em) > ms(ja.ultima_em) ? v.ultima_em : ja.ultima_em,
          }
        : v,
    );
  }
  const lista = [...porChave.values()].sort((a, b) => ms(a.primeira_em) - ms(b.primeira_em));
  return lista.map((v) => {
    const titulo = v.titulo?.trim() || 'Sem título';
    const repetido = lista.some((o) => o.chave !== v.chave && (o.titulo?.trim() || 'Sem título') === titulo);
    return { ...v, nome: repetido ? `${titulo} (desde ${diaMes(v.primeira_em)})` : titulo };
  });
}

function periodo(de: string, ate: string): string {
  const [a, b] = [diaMes(de), diaMes(ate)];
  return a === b ? `em ${a}` : `de ${a} a ${b}`;
}

export function linhasDaComparacao(
  recorte: Recorte,
  anuncios: readonly AnuncioDaMetaComPessoas[],
  pessoas: readonly Chegada[],
): LinhaDaComparacao[] {
  const linha = (chave: string, nome: string, sub: string | ((ps: Chegada[]) => string), filtro: (p: Chegada) => boolean) => {
    const ps = pessoas.filter(filtro);
    return { chave, nome, sub: typeof sub === 'function' ? (ps.length ? sub(ps) : '') : sub, pessoas: emOrdemDeBolinha(ps), contas: contasDe(ps) };
  };
  const comCodigo = (p: Chegada) => p.anuncio !== null;
  let linhas: LinhaDaComparacao[];
  let semResposta: (p: Chegada) => boolean = () => false;
  switch (recorte) {
    case 'publico':
      linhas = anuncios.map((a) =>
        linha(a.id, publicoCurto(a), (ps) => `última pessoa em ${diaMes(ps.map((p) => p.chegou_em).sort((x, y) => ms(y) - ms(x))[0]!)}`, (p) => p.anuncio === a.id),
      );
      semResposta = (p) => !comCodigo(p);
      break;
    case 'texto':
      linhas = textosDosAnuncios(anuncios).map((v) =>
        linha(v.chave, `“${v.nome}”`, periodo(v.primeira_em, v.ultima_em), (p) => p.versao === v.chave),
      );
      semResposta = (p) => !p.versao;
      break;
    case 'mensagem':
      linhas = [
        linha('botao', 'Só tocou no botão pronto', (ps) => {
          const frase = maisComum(ps.map((p) => p.frase?.trim()).filter((f): f is string => Boolean(f)));
          return frase ? `“${frase}”` : '';
        }, (p) => p.como_chamou === 'botao'),
        linha('propria', 'Escreveu a própria mensagem', '', (p) => p.como_chamou === 'propria'),
      ];
      semResposta = (p) => !p.como_chamou;
      break;
    case 'app':
      linhas = [
        linha('instagram', 'Instagram', '', (p) => p.onde === 'instagram'),
        linha('facebook', 'Facebook', '', (p) => p.onde === 'facebook'),
      ];
      semResposta = (p) => !p.onde;
      break;
    case 'ddd': {
      const uf = (p: Chegada) => lugarDoTelefone(p.telefone).uf;
      linhas = [
        linha('RN', 'Rio Grande do Norte', 'DDD 84', (p) => uf(p) === 'RN'),
        linha('PB', 'Paraíba', 'DDD 83', (p) => uf(p) === 'PB'),
        linha('outros', 'Outros lugares', (ps) => [...new Set(ps.map((p) => uf(p) ?? 'fora do Brasil'))].join(', '), (p) => !['RN', 'PB'].includes(uf(p) ?? '')),
      ];
      break;
    }
  }
  const sem = pessoas.filter(semResposta);
  const confirmados = sem.filter((p) => !comCodigo(p));
  const outros = sem.filter(comCodigo);
  if (outros.length) linhas.push({ chave: 'sem-dado', nome: 'Não deu para saber', sub: 'a Meta não mandou', pessoas: emOrdemDeBolinha(outros), contas: contasDe(outros) });
  if (confirmados.length) linhas.push({ chave: 'sem-codigo', nome: 'Sem o código', sub: 'confirmados pela equipe', pessoas: emOrdemDeBolinha(confirmados), contas: contasDe(confirmados) });
  return linhas.filter((l) => l.contas.chegaram > 0);
}

function maisComum(textos: readonly string[]): string | null {
  const n = new Map<string, number>();
  for (const t of textos) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const deTantas = (n: number, total: number) => `${n || 'ninguém'} de ${total}`;

/**
 * A frase em cima da comparação. Só afirma quando os números sustentam: com pouca gente,
 * diz que ainda não dá para comparar.
 */
export function leituraDaComparacao(recorte: Recorte, linhas: readonly LinhaDaComparacao[], total: number): string {
  if (total < MINIMO_PARA_COMPARAR) {
    return `Só ${contar(total, 'pessoa', 'pessoas')} até agora. Ainda não dá para comparar.`;
  }
  const reais = linhas.filter((l) => l.chave !== 'sem-codigo' && l.chave !== 'sem-dado');
  if (reais.length < 2) return 'Aqui só há uma opção até agora, então não há o que comparar.';
  const achar = (chave: string) => reais.find((l) => l.chave === chave);
  const lista = `${reais.map((l) => `${l.nome}: ${deTantas(l.contas.interesse, l.contas.chegaram)} com interesse`).join('. ')}.`;

  if (recorte === 'publico') {
    const comQuente = reais.filter((l) => l.contas.quentes > 0);
    const maisGente = [...reais].filter((l) => l !== comQuente[0]).sort((a, b) => b.contas.chegaram - a.contas.chegaram)[0];
    if (comQuente.length === 1 && maisGente) {
      const [q] = comQuente;
      const resto = maisGente.contas.interesse > 0 ? 'ninguém passou de morno' : 'ninguém mostrou interesse';
      return `Só o público de ${q!.nome} trouxe gente quente: ${q!.contas.quentes} de ${contar(q!.contas.chegaram, 'pessoa', 'pessoas')}. De ${maisGente.nome} ${plural(maisGente.contas.chegaram, 'veio', 'vieram')} ${maisGente.contas.chegaram}, e ${resto}.`;
    }
    return lista;
  }

  if (recorte === 'texto') {
    const menor = [...reais].sort((a, b) => a.contas.chegaram - b.contas.chegaram)[0]!;
    if (menor.contas.chegaram < MINIMO_POR_OPCAO) {
      return `Ainda não dá para dizer qual texto é melhor: ${menor.nome} só trouxe ${contar(menor.contas.chegaram, 'pessoa', 'pessoas')}.`;
    }
    return lista;
  }

  if (recorte === 'mensagem') {
    const b = achar('botao')?.contas;
    const e = achar('propria')?.contas;
    if (!b || !e) return lista;
    const diferenca = e.continuaram / e.chegaram - b.continuaram / b.chegaram;
    const poucos = Math.min(b.chegaram, e.chegaram) < MINIMO_PARA_COMPARAR;
    if (!poucos && diferenca >= 0.2) {
      return `Quem escreve continua mais: ${deTantas(e.continuaram, e.chegaram)}, contra ${deTantas(b.continuaram, b.chegaram)} de quem só toca no botão. Vale testar outra pergunta pronta no anúncio.`;
    }
    if (!poucos && diferenca <= -0.2) {
      return `Quem toca no botão continua mais: ${deTantas(b.continuaram, b.chegaram)}, contra ${deTantas(e.continuaram, e.chegaram)} de quem escreve. A pergunta pronta está ajudando.`;
    }
    return `As duas formas estão parecidas até agora: ${deTantas(e.continuaram, e.chegaram)} de quem escreve continuou, e ${deTantas(b.continuaram, b.chegaram)} de quem só toca no botão.`;
  }

  if (recorte === 'app') {
    const i = achar('instagram');
    const f = achar('facebook');
    if (!i || !f) return lista;
    const [mais, menos] = i.contas.chegaram >= f.contas.chegaram ? [i, f] : [f, i];
    const igual = mais.contas.chegaram === menos.contas.chegaram;
    const taxa = (l: LinhaDaComparacao) => l.contas.interesse / l.contas.chegaram;
    const parecidos = Math.abs(taxa(i) - taxa(f)) < 0.2 || menos.contas.chegaram < MINIMO_PARA_COMPARAR;
    const melhor = taxa(i) > taxa(f) ? i : f;
    const traz = igual ? 'Os dois trazem a mesma quantidade de gente.' : `O ${mais.nome} traz mais gente.`;
    return parecidos
      ? `${traz} No interesse, os dois estão parecidos até agora.`
      : `${traz} O ${melhor.nome} traz mais interesse: ${deTantas(melhor.contas.interesse, melhor.contas.chegaram)}.`;
  }

  const fora = achar('outros')?.contas.chegaram ?? 0;
  return fora > 0
    ? `${fora} de ${total} têm telefone de fora do RN e da Paraíba. O DDD é só uma pista: muita gente se muda e mantém o número.`
    : 'Todo mundo tem telefone do RN ou da Paraíba. O DDD é só uma pista: muita gente se muda e mantém o número.';
}

// ---------------------------------------------------------------------------
// Os textos de cada anúncio
// ---------------------------------------------------------------------------

export type TextoNoCartao = VersaoDoAnuncioDaMeta & { quando: string; pessoas: PessoaDoAnuncioDaMeta[]; resumo: string };

/** Os textos do anúncio, o de agora primeiro, com quem viu cada um. */
export function textosNoCartao(a: AnuncioDaMetaComPessoas): TextoNoCartao[] {
  const versoes = [...(a.versoes ?? [])].sort((x, y) => ms(x.primeira_em) - ms(y.primeira_em));
  return versoes
    .map((v, i) => {
      const ps = emOrdemDeBolinha(a.pessoas.filter((p) => p.versao === v.chave && contaComoCliente(p)));
      const c = contasDe(ps);
      const videoNovo = v.videos.some((x) => !versoes.slice(0, i).some((antes) => antes.videos.includes(x)));
      const ultimo = i === versoes.length - 1;
      const quando =
        versoes.length === 1
          ? `Visto ${periodo(v.primeira_em, v.ultima_em)}${v.videos.length ? ', com vídeo' : ''}`
          : ultimo
            ? `Visto desde ${diaMes(v.primeira_em)}${videoNovo ? ', com vídeo novo' : ''}`
            : `Antes, ${periodo(v.primeira_em, v.ultima_em)}`;
      return {
        ...v,
        quando,
        pessoas: ps,
        resumo: `${contar(c.chegaram, 'pessoa', 'pessoas')}, ${c.interesse || 'ninguém'} com interesse`,
      };
    })
    .reverse();
}

/**
 * O anúncio que ficou para trás: os outros do grupo já mostram um texto mais novo, e na
 * última pessoa que chegou por este ainda aparecia o antigo.
 */
export function avisoDeTextoAntigo(a: AnuncioDaMetaComPessoas, doGrupo: readonly AnuncioDaMetaComPessoas[]): string | null {
  const ultimo = (x: AnuncioDaMetaComPessoas) => [...(x.versoes ?? [])].sort((p, q) => ms(q.ultima_em) - ms(p.ultima_em))[0];
  const meu = ultimo(a);
  if (!meu) return null;
  const textos = textosDosAnuncios(doGrupo);
  const ordem = (chave: string) => textos.findIndex((t) => t.chave === chave);
  const naFrente = doGrupo.filter((o) => {
    const dele = ultimo(o);
    return o.id !== a.id && dele !== undefined && ordem(dele.chave) > ordem(meu.chave);
  });
  if (naFrente.length === 0) return null;
  const novo = textos[Math.max(...naFrente.map((o) => ordem(ultimo(o)!.chave)))]!;
  if ((a.versoes ?? []).some((v) => v.chave === novo.chave)) return null;
  return `Pode estar com o texto antigo: na última pessoa que chegou, em ${diaMes(meu.ultima_em)}, ainda aparecia “${meu.titulo?.trim() || 'sem título'}”. ${
    naFrente.length === 1 ? `O anúncio de ${publicoCurto(naFrente[0]!)} já mostra` : 'Os outros já mostram'
  } “${novo.titulo?.trim() || 'sem título'}”.`;
}

// ---------------------------------------------------------------------------
// Podem ter vindo do anúncio
// ---------------------------------------------------------------------------

/** O que a pessoa disse que bate com o anúncio, e o que pesa contra. */
export function porquePodeTerVindo(p: PessoaTalvezDoAnuncio): string {
  const trecho = p.trecho?.trim();
  const frases: string[] = [];
  switch (p.pista) {
    case 'video':
      frases.push('Chamou pelo vídeo publicado do anúncio, que não traz o código do clique.');
      break;
    case 'rua':
      frases.push(`A conversa fala da ${trecho}, a rua que está no texto do anúncio.`);
      break;
    case 'predio':
      frases.push(`A conversa fala do ${trecho}, o prédio que está no texto do anúncio.`);
      break;
    case 'medida':
      frases.push(`A conversa fala de ${trecho}, medida que está no texto do anúncio.`);
      break;
    case 'imovel':
      frases.push('Tem interesse no imóvel deste anúncio.');
      break;
    default:
      frases.push('A equipe já respondeu de onde veio.');
  }
  if (p.nos_portais) frases.push('O mesmo imóvel também está nos portais.');
  if (p.horas_antes && p.horas_antes > 0) {
    const antes = p.horas_antes < 36 ? contar(p.horas_antes, 'hora', 'horas') : contar(Math.round(p.horas_antes / 24), 'dia', 'dias');
    frases.push(`Chegou ${antes} antes da primeira pessoa com o código.`);
  }
  return frases.join(' ');
}

/** Quem falta responder primeiro; os respondidos no fim, com o Desfazer. */
export function talvezDoGrupo(talvez: readonly PessoaTalvezDoAnuncio[], grupo: string): PessoaTalvezDoAnuncio[] {
  return talvez
    .filter((p) => p.grupo === grupo)
    .sort((a, b) => Number(a.veio !== null) - Number(b.veio !== null) || nivelDaPessoa(b) - nivelDaPessoa(a) || ms(a.chegou_em) - ms(b.chegou_em));
}
