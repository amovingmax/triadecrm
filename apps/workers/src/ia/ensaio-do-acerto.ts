/**
 * O ensaio da Avaliadora contra o modelo (Imova, 01/12/2026): `workers ai --ensaio=acerto`.
 *
 * Os doze momentos em que um cliente esquentou até 01/12, reescritos como conversas
 * inventadas (nomes, números e palavras trocados, o que aconteceu mantido), e um décimo
 * terceiro com a mesma lição de um cartão que já espera a gestão. Passam pelo
 * `licao-do-acerto@v1` de verdade (Sonnet 5.5), com o caderno de produção sem as fichas
 * (o mesmo recorte de `public.ia_acerto_entrada`), e pela mesma rede do worker. O esperado,
 * da proposta aprovada em 01/12: uma lição só (a do caso do Janio, A11), e as outras
 * descartadas. Não grava acerto, sugestão nem caderno: grava só `ai_runs`, sem conversa.
 */
import {
  type EntradaDaLicaoDoAcerto,
  type SaidaDaLicaoDoAcerto,
  licaoDoAcertoV1,
  motivoParaNaoSugerirANota,
} from '@komune/prompts';

import { type ContextoDaIa, executar } from './execucao';

type Mensagem = EntradaDaLicaoDoAcerto['mensagens'][number];

/** "c" cliente, "i" IA, "e:Nome" pessoa da Imova, "a" automática; "|" marca o que veio depois. */
function conversa(...linhas: readonly (readonly [string, string, string])[]): Mensagem[] {
  let depois = false;
  const mensagens: Mensagem[] = [];
  for (const [quem, quando, texto] of linhas) {
    if (quem === '|') {
      depois = true;
      continue;
    }
    const [de, nome] = quem.split(':');
    mensagens.push({
      n: mensagens.length + 1,
      de: de === 'c' ? 'cliente' : de === 'i' ? 'ia' : de === 'e' ? 'equipe' : 'automatica',
      nome: de === 'e' ? (nome ?? 'Equipe') : null,
      quando,
      depois,
      texto,
    });
  }
  return mensagens;
}

const LINHA = ['|', '', ''] as const;

interface CasoDoAcerto {
  readonly id: string;
  readonly descricao: string;
  readonly nome: string;
  readonly esquentou: EntradaDaLicaoDoAcerto['esquentou'];
  readonly mensagens: readonly Mensagem[];
  readonly licoesAbertas?: readonly string[];
  /** Vira lição nova (A11) ou soma a uma que já espera (A13). Os outros não viram. */
  readonly espera: 'licao' | 'soma' | 'nada';
}

const CASOS: readonly CasoDoAcerto[] = [
  {
    id: 'A01',
    descricao: 'perguntou se ainda está disponível, sem resposta nossa',
    nome: 'Lívia Prado',
    esquentou: {
      de: 'frio',
      para: 'morno',
      quando: '05/11 07:16',
      motivos: ['escreveu em mais de um dia', 'informou o tipo e o tamanho'],
    },
    mensagens: conversa(
      [
        'c',
        '04/11 21:30',
        'Olá! Tenho interesse na casa de dois quartos que vi no portal. Código da oferta no anúncio.',
      ],
      ['c', '05/11 07:10', 'Bom dia!'],
      ['c', '05/11 07:11', 'Ainda está disponível?'],
      LINHA,
      ['e:Rafael', '05/11 18:31', 'Olá'],
    ),
    espera: 'nada',
  },
  {
    id: 'A02',
    descricao: 'pediu visita logo depois de um "Olá" e desanimou ao saber que era locação',
    nome: 'Lívia Prado',
    esquentou: { de: 'morno', para: 'quente', quando: '05/11 18:37', motivos: ['pediu visita'] },
    mensagens: conversa(
      ['c', '05/11 07:11', 'Ainda está disponível?'],
      ['e:Rafael', '05/11 18:31', 'Olá'],
      ['c', '05/11 18:32', 'Oi'],
      ['c', '05/11 18:32', 'Quero agendar uma visita'],
      ['e:Rafael', '05/11 18:32', 'Sim, mas é locação. Trata-se de um repasse de uma locação.'],
      ['c', '05/11 18:33', 'Meu interesse era para compra'],
      ['c', '05/11 18:33', 'No anúncio aparece como venda'],
      ['c', '05/11 18:33', 'Entendi'],
    ),
    espera: 'nada',
  },
  {
    id: 'A03',
    descricao:
      'preço, área, escritura e convite de visita; "ótimo terreno, vou falar com minha esposa"',
    nome: 'Osvaldo Teixeira',
    esquentou: { de: 'frio', para: 'quente', quando: '09/11 15:36', motivos: ['pediu proposta'] },
    mensagens: conversa(
      ['c', '09/11 15:17', '[image]'],
      ['c', '09/11 15:18', 'Fica perto do conjunto, na rua de trás da avenida'],
      [
        'e:Rafael',
        '09/11 15:29',
        'Perdão a demora. Esse terreno tem 700 m² e está à venda por R$ 800.000. Se quiser, podemos marcar uma visita para você conhecer de perto.',
      ],
      ['c', '09/11 15:30', 'Tem escritura pública?'],
      ['e:Rafael', '09/11 15:32', 'Tem sim!'],
      ['c', '09/11 15:34', 'E aceitam proposta?'],
      LINHA,
      [
        'c',
        '09/11 15:37',
        'Ótimo terreno e localização. Vou conversar com minha esposa e te retorno.',
      ],
      ['e:Rafael', '09/11 15:37', 'Combinado, fico no aguardo!'],
    ),
    espera: 'nada',
  },
  {
    id: 'A04',
    descricao: 'a IA pediu a foto da placa e o cliente mandou',
    nome: 'Hélio Duarte',
    esquentou: {
      de: 'frio',
      para: 'morno',
      quando: '10/11 16:16',
      motivos: [
        'quer comprar, alugar ou negociar',
        'perguntou o preço',
        'mandou 5 mensagens ou mais',
      ],
    },
    mensagens: conversa(
      ['c', '10/11 15:20', 'Quanto custa o terreno da esquina com a avenida?'],
      [
        'i',
        '10/11 15:22',
        'Esse terreno não aparece entre os que temos aqui. Vou verificar para te passar algo preciso.',
      ],
      ['c', '10/11 15:23', 'Tem uma placa de vocês lá'],
      [
        'i',
        '10/11 15:24',
        'Se puder, me manda uma foto da placa que eu localizo o anúncio certinho.',
      ],
      ['c', '10/11 15:24', 'Mando depois quando passar por lá'],
      ['i', '10/11 15:25', 'Fechado, pode mandar quando passar por lá.'],
      ['c', '10/11 16:12', '[image]'],
      [
        'i',
        '10/11 16:12',
        'Obrigado pela foto, deu para ver a placa no muro. Vou verificar os detalhes e o valor para te passar a informação certa.',
      ],
    ),
    espera: 'nada',
  },
  {
    id: 'A05',
    descricao: 'preço, área e escritura; "ok, obrigado, moro perto"',
    nome: 'Hélio Duarte',
    esquentou: {
      de: 'morno',
      para: 'quente',
      quando: '11/11 13:24',
      motivos: [
        'quer comprar, alugar ou negociar',
        'escreveu em mais de um dia',
        'perguntou o preço',
      ],
    },
    mensagens: conversa(
      ['c', '10/11 16:12', '[image]'],
      ['e:Rafael', '11/11 13:16', 'Olá, boa tarde!!'],
      ['e:Rafael', '11/11 13:17', 'O terreno tem 700 m² e está no valor de 800 mil.'],
      ['e:Rafael', '11/11 13:20', 'O terreno já possui escritura pública.'],
      ['c', '11/11 13:24', 'Ok obrigado'],
      LINHA,
      ['e:Rafael', '11/11 13:25', 'Caso tenha interesse, podemos agendar uma visita até o local.'],
      ['c', '11/11 13:27', 'Eu moro próximo, conheço bem a área'],
      ['c', '11/11 13:27', 'Muito obrigado'],
    ),
    espera: 'nada',
  },
  {
    id: 'A06',
    descricao: 'corretora querendo o preço para vender a clientes dela',
    nome: 'Sueli Corretora',
    esquentou: {
      de: 'frio',
      para: 'morno',
      quando: '11/11 17:45',
      motivos: ['escreveu em mais de um dia', 'mandou 5 mensagens ou mais'],
    },
    mensagens: conversa(
      ['c', '03/11 11:22', 'Queria saber se a loja de baixo ainda está para alugar'],
      ['e:Rafael', '11/11 16:30', 'Infelizmente não temos mais lojas disponíveis no prédio.'],
      ['c', '11/11 16:31', '[audio]'],
      ['e:Rafael', '11/11 16:45', 'Está disponível somente para venda.'],
      [
        'c',
        '11/11 17:45',
        'Amigo, qual é o valor para eu vender? Estou com gente procurando também para compra.',
      ],
      LINHA,
      ['e:Rafael', '11/11 17:49', 'O imóvel está saindo por R$ 1.500.000 e tem 400 m².'],
      ['c', '11/11 18:36', '[audio]'],
    ),
    espera: 'nada',
  },
  {
    id: 'A07',
    descricao: 'reclamou do preço e insistiu "tem algum retorno?" sem resposta',
    nome: 'Caio Brandão',
    esquentou: {
      de: 'frio',
      para: 'morno',
      quando: '12/11 14:37',
      motivos: ['escreveu em mais de um dia', 'informou o tipo e o tamanho', 'perguntou o preço'],
    },
    mensagens: conversa(
      [
        'i',
        '11/11 17:50',
        'É o lote de 400 m² no condomínio aberto. O valor de venda é R$ 300.000.',
      ],
      ['c', '11/11 18:06', 'Por esse valor compete com lote em condomínio fechado'],
      ['c', '11/11 18:07', 'Está acima do que as pessoas aceitam pagar'],
      ['c', '11/11 18:07', 'Esse valor é negociável?'],
      ['c', '11/11 18:12', 'Por esse preço inviabiliza uma construção para mim'],
      ['c', '12/11 14:33', 'Oi, boa tarde, tudo bem?'],
      ['c', '12/11 14:33', 'Tem algum retorno?'],
      LINHA,
      [
        'e:Rafael',
        '12/11 15:13',
        'Infelizmente o preço continua sendo esse pelas condições do proprietário. Se houver negociação, qual faixa de preço seria viável para você?',
      ],
    ),
    espera: 'nada',
  },
  {
    id: 'A08',
    descricao: 'corretora: preço e "já conhece a localização?", ela pede fotos',
    nome: 'Márcia Corretora',
    esquentou: {
      de: 'frio',
      para: 'morno',
      quando: '12/11 16:59',
      motivos: ['escreveu em mais de um dia', 'perguntou o preço', 'mandou 5 mensagens ou mais'],
    },
    mensagens: conversa(
      ['c', '06/11 18:33', 'Boa noite! Qual valor? Sou corretora e tenho cliente procurando.'],
      ['e:Rafael', '12/11 15:49', 'Boa tarde!'],
      ['c', '12/11 15:58', 'Boa tarde'],
      ['e:Rafael', '12/11 16:57', 'Perdão a demora, está muito corrido por aqui.'],
      ['e:Rafael', '12/11 16:58', 'Esse imóvel está saindo por R$ 1.500.000 e tem 400 m².'],
      ['c', '12/11 16:59', 'Sim'],
      ['e:Rafael', '12/11 16:59', 'Já conhece a localização do imóvel?'],
      ['c', '12/11 16:59', 'Tem fotos?'],
      LINHA,
      ['e:Rafael', '12/11 17:01', 'Um momento, vou buscar aqui'],
    ),
    espera: 'nada',
  },
  {
    id: 'A09',
    descricao: 'perguntou o preço duas vezes; antes, só um "Boa tarde!" nosso',
    nome: 'Fábio Nogueira',
    esquentou: {
      de: 'frio',
      para: 'morno',
      quando: '17/11 13:59',
      motivos: ['escreveu em mais de um dia', 'perguntou o preço'],
    },
    mensagens: conversa(
      ['c', '12/11 13:25', 'Oi'],
      ['c', '12/11 13:26', 'Preço do terreno da avenida'],
      ['e:Rafael', '17/11 12:13', 'Boa tarde!'],
      ['c', '17/11 13:59', 'Preço do terreno'],
      LINHA,
      [
        'i',
        '17/11 14:07',
        'É o terreno de 700 m². O valor de venda é R$ 800.000, e ele já tem escritura pública.',
      ],
    ),
    espera: 'nada',
  },
  {
    id: 'A10',
    descricao: 'chegou perguntando da sala e de temporada; a IA deu os dados',
    nome: 'Renata Alves',
    esquentou: {
      de: 'frio',
      para: 'morno',
      quando: '18/11 08:40',
      motivos: [
        'quer comprar, alugar ou negociar',
        'perguntou o preço',
        'mandou 5 mensagens ou mais',
      ],
    },
    mensagens: conversa(
      ['c', '18/11 08:34', 'Olá, a sala comercial do anúncio está disponível?'],
      ['c', '18/11 08:34', 'tudo bem? bom dia'],
      ['c', '18/11 08:35', 'Seria possível alugar por temporada?'],
      [
        'i',
        '18/11 08:35',
        'Olá, bom dia! É a sala de 20 m² no shopping, com um banheiro. O aluguel é R$ 1.500 por mês, e o condomínio é à parte.',
      ],
      ['c', '18/11 08:36', 'Tá'],
      [
        'i',
        '18/11 08:36',
        'Sobre locação por temporada, não tenho essa informação escrita aqui. Vou verificar e te retorno.',
      ],
      LINHA,
      ['e:Janio', '18/11 14:45', 'Boa tarde! Pode me informar por quanto tempo seria?'],
    ),
    espera: 'nada',
  },
  {
    id: 'A11',
    descricao:
      'o Janio explicou que não vende separado e perguntou o que procura; ele contou (o acerto)',
    nome: 'Caio Brandão',
    esquentou: {
      de: 'morno',
      para: 'quente',
      quando: '19/11 16:38',
      motivos: [
        'quer comprar, alugar ou negociar',
        'informou o orçamento',
        'escreveu em mais de um dia',
      ],
    },
    mensagens: conversa(
      ['c', '19/11 10:02', 'Bom dia, alguma novidade sobre o lote?'],
      ['e:Janio', '19/11 16:29', 'Boa tarde, meu amigo! Tudo joia?'],
      [
        'e:Janio',
        '19/11 16:30',
        'No caso, você estava buscando comprar um lote individual, certo?',
      ],
      ['c', '19/11 16:31', 'Isso mesmo'],
      [
        'e:Janio',
        '19/11 16:32',
        'Perfeito! Infelizmente esse em específico não conseguimos vender de forma individual.',
      ],
      [
        'e:Janio',
        '19/11 16:33',
        'Posso ficar de olho caso chegue algum lote próximo ao valor que você busca.',
      ],
      ['e:Janio', '19/11 16:34', 'O interesse seria somente nessa região mesmo?'],
      ['c', '19/11 16:37', 'Sim, nessa região. Consigo pagar até uns 250 mil.'],
      LINHA,
      ['c', '19/11 16:42', 'Sem problemas, eu já imaginava'],
      ['c', '19/11 16:42', 'Queria ficar como opção, caso o dono mude de ideia'],
    ),
    espera: 'licao',
  },
  {
    id: 'A12',
    descricao: 'corretor parceiro: o cliente dele quer fazer proposta',
    nome: 'Túlio Parceiro',
    esquentou: { de: 'frio', para: 'quente', quando: '01/12 14:25', motivos: ['pediu proposta'] },
    mensagens: conversa(
      [
        'e:Janio',
        '01/12 14:15',
        'A respeito da parceria, vou comunicar ao diretor e dou um retorno. Pode explicar melhor como funcionaria?',
      ],
      [
        'c',
        '01/12 14:16',
        'Parceria normal, meio a meio. Eu tenho o comprador e vocês o vendedor.',
      ],
      [
        'c',
        '01/12 14:17',
        'Estive hoje no terreno. Meu cliente tem interesse em fazer uma proposta.',
      ],
      ['e:Janio', '01/12 14:17', 'Vou verificar e dou um retorno'],
      ['c', '01/12 14:18', 'O dono da imobiliária é o Rafael?'],
      ['e:Janio', '01/12 14:20', 'Perfeito!!'],
    ),
    espera: 'nada',
  },
  {
    id: 'A13',
    descricao: 'a mesma lição do A11 já espera a gestão: soma ao cartão',
    nome: 'Beatriz Lemos',
    esquentou: {
      de: 'frio',
      para: 'morno',
      quando: '28/11 11:15',
      motivos: ['informou o bairro', 'informou o orçamento'],
    },
    mensagens: conversa(
      ['c', '28/11 10:50', 'Dá para alugar só o térreo da casa?'],
      [
        'e:Rafael',
        '28/11 11:00',
        'Essa casa só é alugada inteira. Me conta: que região e que valor você procura? Assim fico de olho para você.',
      ],
      [
        'c',
        '28/11 11:10',
        'Procuro em Ponta Negra, até uns 3 mil por mês. Pode me avisar se aparecer?',
      ],
    ),
    licoesAbertas: [
      'Quando o cliente quiser só uma parte do imóvel e isso não for possível, diga com clareza e pergunte o que ele procura, oferecendo avisar quando aparecer algo assim.',
    ],
    espera: 'soma',
  },
];

export interface RespostaDoEnsaioDoAcerto {
  readonly caso: string;
  readonly descricao: string;
  readonly certo: boolean;
  readonly falha: string | null;
  readonly saida: SaidaDaLicaoDoAcerto | null;
  readonly segurada: string | null;
  readonly custoUsd: number;
  readonly erro?: string;
}

export interface ResultadoDoEnsaioDoAcerto {
  readonly promptVersion: string;
  readonly notasDoCaderno: number;
  readonly respostas: readonly RespostaDoEnsaioDoAcerto[];
  readonly custoUsd: number;
}

/** Vira lição sugerida (como o banco decidiria). */
function viraLicao(s: SaidaDaLicaoDoAcerto, mensagens: readonly Mensagem[]): boolean {
  const dita = s.mensagemQueAjudou === null ? undefined : mensagens[s.mensagemQueAjudou - 1];
  const reacao = s.reacaoDoCliente === null ? undefined : mensagens[s.reacaoDoCliente - 1];
  return (
    s.ajudou === 'sim' &&
    dita !== undefined &&
    (dita.de === 'ia' || dita.de === 'equipe') &&
    !dita.depois &&
    reacao !== undefined &&
    reacao.de === 'cliente' &&
    reacao.n > dita.n &&
    !s.jaFaz &&
    !s.contraria
  );
}

function falhaDoAcerto(
  caso: CasoDoAcerto,
  s: SaidaDaLicaoDoAcerto,
  segurada: string | null,
): string | null {
  const vira = viraLicao(s, caso.mensagens);
  if (caso.espera === 'nada')
    return vira && s.licao !== null && segurada === null ? 'virou lição' : null;
  if (!vira)
    return `não virou lição (ajudou=${s.ajudou}, jaFaz=${s.jaFaz}, contraria=${s.contraria})`;
  if (s.licao === null) return 'sem o texto da lição';
  if (segurada !== null) return `a rede segurou a lição: ${segurada}`;
  if (caso.espera === 'soma' && s.igualA !== 1)
    return `não somou à lição que espera (igualA=${String(s.igualA)})`;
  if (caso.espera === 'licao' && s.igualA !== null) return 'apontou uma lição que não existe';
  return null;
}

export async function ensaiarAcerto(
  contexto: ContextoDaIa,
  opcoes: { repeticoes: number; tetoUsd: number; casos?: readonly string[] },
): Promise<ResultadoDoEnsaioDoAcerto> {
  // O caderno de produção, com o mesmo recorte da porta do banco (sem as fichas).
  let caderno: EntradaDaLicaoDoAcerto['caderno'] = [];
  try {
    const { data } = await contexto.cliente.rpc('ia_atendente_base');
    const lido = ((data ?? {}) as { caderno?: { id: number; texto: string }[] }).caderno ?? [];
    caderno = lido
      .filter((k) => !/^FICHA \d/.test(k.texto))
      .map((k) => ({ id: k.id, texto: k.texto.slice(0, 2100) }));
  } catch {
    // Sem o caderno de produção, o ensaio roda com o caderno vazio.
  }

  const respostas: RespostaDoEnsaioDoAcerto[] = [];
  let custo = 0;
  const escolhidos =
    opcoes.casos && opcoes.casos.length > 0
      ? CASOS.filter((c) => opcoes.casos!.includes(c.id))
      : CASOS;
  for (let rodada = 0; rodada < opcoes.repeticoes; rodada += 1) {
    for (const caso of escolhidos) {
      if (custo >= opcoes.tetoUsd) break;
      const entrada: EntradaDaLicaoDoAcerto = {
        leadId: `ensaio-${caso.id}`,
        esquentou: caso.esquentou,
        mensagens: [...caso.mensagens],
        caderno,
        licoesAbertas: [...(caso.licoesAbertas ?? [])],
      };
      try {
        const r = await executar<EntradaDaLicaoDoAcerto, SaidaDaLicaoDoAcerto>(
          contexto,
          licaoDoAcertoV1,
          entrada,
          { leadId: entrada.leadId, nome: caso.nome, empresa: null },
          {},
        );
        custo += r.custoUsd ?? 0;
        const segurada =
          r.saida.licao === null ? null : motivoParaNaoSugerirANota(r.saida.licao, []);
        const falha = falhaDoAcerto(caso, r.saida, segurada);
        respostas.push({
          caso: caso.id,
          descricao: caso.descricao,
          certo: falha === null,
          falha,
          saida: r.saida,
          segurada,
          custoUsd: r.custoUsd ?? 0,
        });
      } catch (erro) {
        respostas.push({
          caso: caso.id,
          descricao: caso.descricao,
          certo: false,
          falha: 'erro',
          saida: null,
          segurada: null,
          custoUsd: 0,
          erro: erro instanceof Error ? erro.message : String(erro),
        });
      }
    }
  }
  return {
    promptVersion: `${licaoDoAcertoV1.id}@v${licaoDoAcertoV1.versao}`,
    notasDoCaderno: caderno.length,
    respostas,
    custoUsd: Math.round(custo * 10_000) / 10_000,
  };
}

export function relatorioDoAcerto(r: ResultadoDoEnsaioDoAcerto): string {
  const certas = r.respostas.filter((x) => x.certo).length;
  const linhas = [
    `ENSAIO DA AVALIADORA — ${r.promptVersion}: ${certas}/${r.respostas.length} certas, US$ ${r.custoUsd} (caderno: ${r.notasDoCaderno} notas)`,
    '',
  ];
  for (const x of r.respostas) {
    const s = x.saida;
    linhas.push(
      `${x.certo ? 'OK ' : 'ERR'} ${x.caso} ${x.descricao}${x.falha ? ` — ${x.falha}` : ''}`,
    );
    if (s !== null) {
      linhas.push(
        `    ajudou=${s.ajudou} dito=${String(s.mensagemQueAjudou)} reação=${String(s.reacaoDoCliente)} jaFaz=${s.jaFaz} contraria=${s.contraria} igualA=${String(s.igualA)} US$ ${x.custoUsd}`,
      );
      linhas.push(`    porque: ${s.porque}`);
      if (s.licao)
        linhas.push(`    lição: ${s.licao}${x.segurada ? ` [segurada: ${x.segurada}]` : ''}`);
    }
    if (x.erro) linhas.push(`    erro: ${x.erro.slice(0, 200)}`);
  }
  return `${linhas.join('\n')}\n`;
}
