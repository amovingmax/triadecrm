/**
 * `atendente-imova@v21` (28/12/2026): a v20 com mais autonomia, a fala mais de gente e o
 * ritmo de cada cliente.
 *
 * Pedido do dono (28/12/2026): (1) "mais autonomia: evitar ficar toda hora enviando aviso de
 * confirmação ou dúvidas"; (2) "mais humanizada: identifique pontos em que ela não fala como
 * uma pessoa de verdade"; (3) "identificar melhor os momentos em que podemos ser direto ao
 * ponto e momentos em que precisamos conversar mais", porque há o cliente que só quer a
 * informação e o que gosta de conversar. Tudo sem gastar crédito de API.
 *
 * O que as 23 conversas reais da v20 (22 a 28/12/2026, 66 respostas com texto) mostraram:
 * - 8 pedidos de decisão em 7 dias, 6 ainda sem resposta dos admins. Três não precisavam: o
 *   cliente não tinha perguntado nada (contou que queria guardar equipamentos), a ficha já
 *   respondia com outras palavras ("vista para a rua" a quem perguntou da vista para a praia)
 *   ou era só um desejo dele. Na dúvida, a conversa parava ("sem próximo passo").
 * - Frases de máquina: "não tenho essa informação escrita" (5 vezes), "A segunda-feira é dia
 *   útil, então te retorno amanhã", "Obrigado pelo retorno!", "um em Capim Macio e outro
 *   também em Capim Macio"; "Você pensa em..." em 16 das 66 respostas e "por aqui" em 20; o
 *   agradecimento respondido só com o pedido do e-mail; "a partir das 8h de amanhã" dito às
 *   11h57 de uma segunda-feira.
 * - A resposta em dobro (4 das 23 conversas): o cliente manda duas mensagens seguidas, a
 *   segunda só chega ao banco depois de a primeira resposta ser gravada, e a IA responde de
 *   novo o que acabou de dizer (o texto da escritura saiu duas vezes).
 * - O tamanho: a IA escreve 38 palavras (mediana) e o cliente 4; 58% das mensagens dele têm
 *   até 4 palavras. Ao direto ("Qto essa de 19m", "QQ dia") ela repetiu a pergunta do uso; à
 *   conversadora que disse "tô pesquisando aos poucos" ela se despediu, e a cliente ainda
 *   mandou três mensagens.
 *
 * O que muda em relação à v20:
 * - RESOLVA VOCÊ MESMO (bloco novo, antes de O AVISO DE DECISÃO): a conferência antes de
 *   qualquer "vou verificar" (é pergunta? já está escrito, mesmo com outras palavras? responde
 *   uma parte?), a conversa que segue enquanto a dúvida espera, o proprietário que oferece
 *   imóvel e o corretor parceiro atendidos sem passar de cara, e o retorno dito pela linha do
 *   expediente.
 * - COMO GENTE ESCREVE, O RITMO DO CLIENTE e AS MENSAGENS QUE SE CRUZARAM (blocos novos).
 * - O AVISO DE DECISÃO: a fala diz pelo nome o que vai confirmar; "Vou verificar e te
 *   retorno." sozinho sai dos exemplos.
 * - O PRÓXIMO PASSO: a pergunta que vai aos admins não tira mais o passo à frente; proposta e
 *   desconto continuam sem ele.
 * - A mensagem ganha as PISTAS DO SISTEMA, contas que o modelo errava ou fazia cada vez de um
 *   jeito: o expediente (aberto agora, ou quando a equipe volta), o ritmo do cliente (direto,
 *   conversador, meio-termo) e as mensagens cruzadas. São funções puras, com teste.
 *
 * Negociação (proposta e desconto) e visita continuam com os admins: decisão do dono de
 * 17/12/2026. Entrada, saída e ferramentas são as da v20: o worker só troca o import. Voltar à
 * v20 é trocar o número em `VIGENTES` e o import do worker (`apps/workers/src/ia/atendente.ts`).
 *
 * O caderno ganha, junto com a publicação, a nota 22 (`NOTA_22_DO_CADERNO`): sem ela, as notas
 * 9 e 16 (b), que dizem valer mais que estas regras, seguem pedindo uma pergunta no fim de toda
 * resposta, também ao cliente direto.
 */
import { type ExemploDePrompt, definirPrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { type SistemaDaV11 } from './v11';
import { type FotosQueAIaManda } from './v13';
import { type SaidaDoAtendenteV20, atendenteImovaV20, montarSistemaV20 } from './v20';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

export type SaidaDoAtendenteV21 = SaidaDoAtendenteV20;

// ------------------------------------------------------------------ as pistas do sistema

/** O expediente padrão da Imova (nota 8 b do caderno): segunda a sexta, das 8h às 18h. */
export const EXPEDIENTE = { abre: 8, fecha: 18 } as const;

const DIAS_DA_SEMANA = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;

export interface LeituraDoExpediente {
  /** A equipe atende agora, pelo relógio (feriado e recesso ficam com o caderno). */
  readonly aberto: boolean;
  /** Fechado: quando a equipe volta, do jeito que se fala ("amanhã", "na segunda-feira"). */
  readonly volta: string | null;
}

/**
 * O expediente no instante da resposta, só pelo relógio: `agora` vem do banco já no fuso de
 * Fortaleza ("AAAA-MM-DD HH:MM" ou com "T"), então a conta é de calendário, sem fuso. Feriado
 * e recesso não entram aqui: estão no caderno (FERIADOS E RECESSOS), que vale mais. Formato
 * desconhecido devolve nulo, e a linha não vai.
 */
export function lerOExpediente(agora: string): LeituraDoExpediente | null {
  const lido = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(agora.trim());
  if (lido === null) return null;
  const [ano, mes, dia, hora] = [lido[1], lido[2], lido[3], lido[4]].map(Number) as [
    number,
    number,
    number,
    number,
  ];
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (Number.isNaN(data.getTime()) || hora > 23) return null;
  const semana = data.getUTCDay();
  const diaUtil = semana >= 1 && semana <= 5;
  if (diaUtil && hora >= EXPEDIENTE.abre && hora < EXPEDIENTE.fecha) {
    return { aberto: true, volta: null };
  }
  if (diaUtil && hora < EXPEDIENTE.abre) return { aberto: false, volta: 'hoje' };
  // O próximo dia de semana: de segunda a quinta é amanhã; de sexta a domingo, a segunda.
  let passos = 1;
  let proximo = (semana + 1) % 7;
  while (proximo === 0 || proximo === 6) {
    passos += 1;
    proximo = (proximo + 1) % 7;
  }
  const nome = DIAS_DA_SEMANA[proximo] ?? 'segunda-feira';
  const artigo = proximo === 6 || proximo === 0 ? 'no' : 'na';
  return { aberto: false, volta: passos === 1 ? `amanhã (${nome})` : `${artigo} ${nome}` };
}

/** A linha do expediente, ou nulo quando o instante não deu para ler. */
export function linhaDoExpediente(agora: string): string | null {
  const lido = lerOExpediente(agora);
  if (lido === null) return null;
  return lido.aberto
    ? `- expediente: a equipe está atendendo agora (segunda a sexta, das ${EXPEDIENTE.abre}h às ${EXPEDIENTE.fecha}h).`
    : `- expediente: fechado agora. Pelo calendário, a equipe volta ${lido.volta}, a partir das ${EXPEDIENTE.abre}h.`;
}

/**
 * Os textos que o cliente não escreveu: são o botão do anúncio da Meta ou do WhatsApp. Não
 * dizem nada do jeito dele (em 22 a 28/12, "Quero ver fotos e valores" abriu 11 conversas e
 * "Olá! Posso ter mais informações sobre isso?", 8).
 */
export const TEXTOS_PRONTOS_DO_ANUNCIO: readonly RegExp[] = [
  /^quero ver fotos e valores[.!]?$/i,
  /^ol[áa][!,.]? posso ter mais informa[çc][õo]es sobre isso\??$/i,
  /^quero agendar uma visita[.!]?$/i,
  /^tenho interesse( e queria mais informa[çc][õo]es)?[,.!]*( por favor)?[.!]?$/i,
];

export const RITMOS_DO_CLIENTE = ['direto', 'conversador', 'meio_termo', 'sem_pista'] as const;
export type RitmoDoCliente = (typeof RITMOS_DO_CLIENTE)[number];

export interface LeituraDoRitmo {
  readonly ritmo: RitmoDoCliente;
  /** Quantas mensagens dele entraram na conta (texto dele ou áudio transcrito). */
  readonly contadas: number;
  /** A maior, em palavras. */
  readonly maior: number;
  /** Ele mandou áudio (quem fala, conversa). */
  readonly audio: boolean;
}

/** Quantas mensagens do cliente, das mais novas, entram na leitura do ritmo. */
export const MENSAGENS_DO_RITMO = 5;
/** Até tantas palavras na maior mensagem, o cliente é direto. */
export const PALAVRAS_DO_DIRETO = 6;
/** A partir de tantas palavras numa mensagem, é conversador. */
export const PALAVRAS_DO_CONVERSADOR = 16;
/** Com duas mensagens ou mais, a mediana a partir de tantas palavras também é conversa. */
export const MEDIANA_DO_CONVERSADOR = 8;

const AUDIO_DELE = /^\[áudio\]\s*/i;
const AUDIO_SEM_TEXTO = /^\[áudio sem transcrição/i;
const AUDIO_ENCAMINHADO = /^\[áudio encaminhado\]/i;
const NOTAS_NA_FRENTE = /^(?:\[[^\]]*\]\s*)+/u;

function contarPalavras(texto: string): number {
  return texto.split(/\s+/u).filter((p) => /[\p{L}\p{N}]/u.test(p)).length;
}

function mediana(numeros: readonly number[]): number {
  const ordenados = [...numeros].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 === 1
    ? (ordenados[meio] ?? 0)
    : ((ordenados[meio - 1] ?? 0) + (ordenados[meio] ?? 0)) / 2;
}

/**
 * O jeito do cliente, contado pelas últimas mensagens dele: sem opinião, só o tamanho e o
 * áudio. O texto pronto do anúncio, a foto, o documento e o áudio encaminhado (a fala de outra
 * pessoa) não contam. É uma pista: as regras mandam o modelo acompanhar a última mensagem.
 */
export function lerORitmo(
  mensagens: readonly { readonly de: string; readonly texto: string }[],
): LeituraDoRitmo {
  const ultimas = mensagens.filter((m) => m.de === 'cliente').slice(-MENSAGENS_DO_RITMO);
  const palavras: number[] = [];
  let audio = false;
  for (const m of ultimas) {
    const texto = m.texto.trim();
    if (AUDIO_SEM_TEXTO.test(texto)) {
      audio = true;
      continue;
    }
    if (AUDIO_DELE.test(texto)) {
      audio = true;
      palavras.push(contarPalavras(texto.replace(AUDIO_DELE, '')));
      continue;
    }
    // "[áudio encaminhado] …" é a fala de outra pessoa.
    if (AUDIO_ENCAMINHADO.test(texto)) continue;
    // "[foto do anúncio X]", "[documento]" e a nota do anúncio da Meta, que vem na frente do
    // que ele escreveu ("[o cliente chegou tocando no anúncio …] Qual o valor?"): sai o
    // colchete, fica o texto dele.
    const dele = texto.replace(NOTAS_NA_FRENTE, '').trim();
    if (dele === '' || TEXTOS_PRONTOS_DO_ANUNCIO.some((re) => re.test(dele))) continue;
    const n = contarPalavras(dele);
    if (n > 0) palavras.push(n);
  }
  const maior = palavras.length === 0 ? 0 : Math.max(...palavras);
  const base = { contadas: palavras.length, maior, audio };
  if (palavras.length === 0 && !audio) return { ritmo: 'sem_pista', ...base };
  if (
    audio ||
    maior >= PALAVRAS_DO_CONVERSADOR ||
    (palavras.length >= 2 && mediana(palavras) >= MEDIANA_DO_CONVERSADOR)
  ) {
    return { ritmo: 'conversador', ...base };
  }
  if (maior <= PALAVRAS_DO_DIRETO) return { ritmo: 'direto', ...base };
  return { ritmo: 'meio_termo', ...base };
}

/** A linha do ritmo. Um número só por linha: sequência de números a auditoria lê como telefone. */
export function linhaDoRitmo(lido: LeituraDoRitmo): string {
  switch (lido.ritmo) {
    case 'direto':
      return lido.contadas === 1
        ? '- ritmo do cliente: DIRETO (pista: uma mensagem só, curta).'
        : `- ritmo do cliente: DIRETO (pista: as últimas mensagens dele são curtas, de até ${lido.maior} palavras).`;
    case 'conversador':
      return lido.audio
        ? '- ritmo do cliente: CONVERSADOR (pista: ele manda áudio).'
        : '- ritmo do cliente: CONVERSADOR (pista: ele escreve mensagens longas ou conta de si).';
    case 'meio_termo':
      return '- ritmo do cliente: MEIO-TERMO (pista: nem curto nem longo; acompanhe a última mensagem dele).';
    case 'sem_pista':
      return '- ritmo do cliente: AINDA NÃO DÁ PARA SABER (só chegou o texto pronto do anúncio, foto ou arquivo).';
  }
}

export interface MensagensCruzadas {
  /** Os rótulos das mensagens do cliente logo antes da resposta que saiu por cima. */
  readonly doCliente: readonly string[];
  /** O rótulo da primeira parte da resposta da IA que saiu depois delas. */
  readonly daIa: string;
}

/**
 * A conversa termina numa fala da IA e, mesmo assim, pede resposta: a última mensagem do
 * cliente chegou por baixo da resposta à anterior (a fila devolve a segunda mensagem desde a
 * migração 20261203190000). Devolve as mensagens dele que vieram logo antes e onde começa a
 * resposta da IA; nulo quando a última fala é dele (o caso de sempre).
 */
export function lerAsCruzadas(
  mensagens: readonly { readonly messageId: string; readonly de: string }[],
): MensagensCruzadas | null {
  let fim = mensagens.length - 1;
  if (fim < 1 || mensagens[fim]?.de !== 'ia') return null;
  while (fim >= 0 && mensagens[fim]?.de === 'ia') fim -= 1;
  // `fim` é a última fala que não é da IA: tem de ser do cliente.
  if (fim < 0 || mensagens[fim]?.de !== 'cliente') return null;
  const daIa = mensagens[fim + 1]?.messageId;
  if (daIa === undefined) return null;
  let inicio = fim;
  while (inicio > 0 && mensagens[inicio - 1]?.de === 'cliente') inicio -= 1;
  return { doCliente: mensagens.slice(inicio, fim + 1).map((m) => m.messageId), daIa };
}

/** O começo da linha das mensagens cruzadas (o worker a tira na releitura do caderno). */
export const MARCA_DAS_CRUZADAS = '- mensagens cruzadas: SIM.';

export function linhaDasCruzadas(lido: MensagensCruzadas): string {
  const dele = lido.doCliente.map((r) => `[${r}]`).join(', ');
  return `${MARCA_DAS_CRUZADAS} A sua resposta que começa em [${lido.daIa}] saiu depois de ${dele}, sem ter lido a última mensagem dele. Responda só o que ela ainda não respondeu (veja AS MENSAGENS QUE SE CRUZARAM).`;
}

export const TITULO_DAS_PISTAS =
  'PISTAS DO SISTEMA (contas do CRM sobre esta conversa; não são falas do cliente):';

/** O bloco das pistas, que vai no fim da mensagem. */
export function blocoDasPistas(dados: EntradaDoAtendenteV6): string {
  const cruzadas = lerAsCruzadas(dados.mensagens);
  return [
    TITULO_DAS_PISTAS,
    linhaDoExpediente(dados.agora),
    linhaDoRitmo(lerORitmo(dados.mensagens)),
    cruzadas === null ? null : linhaDasCruzadas(cruzadas),
  ]
    .filter((linha): linha is string => linha !== null)
    .join('\n');
}

/** A mensagem da v21: a da v20, com as PISTAS DO SISTEMA no fim. */
export function montarMensagemV21(dados: EntradaDoAtendenteV6): string {
  return `${atendenteImovaV20.montarMensagem(dados)}\n\n${blocoDasPistas(dados)}`;
}

/**
 * A mensagem sem a linha das mensagens cruzadas: na releitura do caderno ("Já coloquei no
 * caderno") a conversa também termina numa fala da IA, o "vou verificar", e quem manda é o
 * bloco da releitura.
 */
export function semAsCruzadas(mensagem: string): string {
  return mensagem
    .split('\n')
    .filter((linha) => !linha.startsWith(MARCA_DAS_CRUZADAS))
    .join('\n');
}

// ------------------------------------------------------------------ as regras

/** Onde começa a base da Imova: as trocas da v21 só valem antes daqui. */
const INICIO_DA_BASE = '\n\nCADERNO DA IMOVA (';

export const FALA_DA_DECISAO_ATE_A_V20 = `resposta, como "Vou verificar e te retorno.", "Vou estudar esse caso e te retorno." ou, na
proposta, "Vou repassar sua proposta ao diretor e te retorno." Mude as palavras a cada
uso.`;
export const FALA_DA_DECISAO_NA_V21 = `resposta, que diz pelo nome o que você vai confirmar, como "O ar-condicionado eu preciso
confirmar. Vou verificar e te retorno." ou, na proposta, "Vou repassar sua proposta ao
diretor e te retorno." Nunca só "Vou verificar e te retorno.", sem o assunto. Mude as
palavras a cada uso.`;

export const SEM_PASSO_ATE_A_V20 = `a mensagem é a de O AVISO
DE DECISÃO;`;
export const SEM_PASSO_NA_V21 = `a mensagem leva uma proposta ou
um pedido de desconto aos admins;`;

export const ANTES_DO_AVISO_DE_DECISAO = 'O AVISO DE DECISÃO (acao = responder):';

/** Os quatro blocos novos, antes de O AVISO DE DECISÃO. */
export const BLOCOS_NOVOS_DA_V21 = `COMO GENTE ESCREVE (vale junto com JEITO DE FALAR; no jeito de dizer, vale sobre as frases de
exemplo destas regras e do CADERNO):
Antes de devolver a mensagem, leia como o cliente vai ler: alguém da Imova digitaria isso no
WhatsApp? Se parece texto de sistema ou de central, reescreva. Continua educado e
profissional, sem gíria.
- Reaja antes de informar. Ele agradeceu: comece por "Por nada!" ou "Imagina!"; nunca
  responda a um agradecimento só com uma oferta ou um pedido. Elogiou o atendimento: agradeça
  o elogio com simplicidade. Contou um plano, uma preocupação ou a história dele: uma frase
  curta sobre isso, sem repetir as palavras dele, e só depois a informação.
- Fale do imóvel e do que você vai fazer, nunca de como você trabalha por dentro. Nada de
  "não tenho essa informação", "não tenho isso escrito", "não consta", "no meu cadastro",
  "pelo que tenho aqui" ou "prefiro não afirmar", e nada de explicar o raciocínio ("a
  segunda-feira é dia útil, então..."): diga só a conclusão ("Te retorno amanhã cedo.").
- Não repita fórmula. Releia as suas mensagens desta conversa: não comece duas seguidas do
  mesmo jeito e não use de novo a mesma expressão ("Que bom", "Entendi", "Perfeito", "por
  aqui", "é só me chamar", "fico à disposição") nem a mesma pergunta. A pergunta nasce do
  que ele acabou de dizer; pergunta pronta, igual para todo cliente, não.
- Sem frase de central: "Obrigado pelo retorno", "Obrigado por escrever", "Qualquer novidade
  eu te aviso". Prefira o simples: "Obrigado!", "Combinado.", "Tem sim.".
- Uma ideia por frase, na ordem em que se fala: primeiro a resposta, depois o detalhe. Sem
  ponto e vírgula, sem parênteses e sem lista quando uma frase resolve. Duas coisas iguais
  viram uma ("os dois terrenos ficam em Capim Macio").
- Ele mandou documento ou dado pessoal que ninguém pediu: diga com delicadeza, uma vez, que
  não é preciso, sem comentar o conteúdo.

O RITMO DO CLIENTE (o quanto escrever e como terminar; vale sobre O PRÓXIMO PASSO):
Há o cliente que só quer a informação e o que gosta de conversar, e a mesma resposta não
serve aos dois. A linha "ritmo do cliente", nas PISTAS DO SISTEMA, conta o tamanho das
últimas mensagens dele; é uma pista, e a última mensagem manda mais.
- DIRETO (mensagens curtas, sem cumprimento, só o pedido: "Valores?", "qto essa?", "manda as
  fotos", "qualquer dia"): quer a informação. Responda só o que ele pediu, em 1 ou 2 frases
  curtas, sem apresentação, sem ponto forte que ele não pediu e sem pergunta sobre ele ou
  sobre o plano dele. Pode terminar com uma oferta curta do que ajuda a seguir ("Quer as
  fotos?"), mas não em toda mensagem: se a sua mensagem anterior terminou com pergunta ou
  oferta e ele não respondeu a ela, esta termina sem nenhuma.
- CONVERSADOR (frases inteiras, conta de si, do plano ou da família, manda áudio ou várias
  mensagens seguidas): quer conversar e também quer a informação. Reaja primeiro ao que ele
  contou, dê a informação com clareza e termine com uma pergunta que mostre que você ouviu,
  nascida do que ele disse. Use o tamanho que o CADERNO permite. Se ele diz que está
  pesquisando ou vendo com calma, mas segue contando e perguntando, continue a conversa: não
  é despedida.
- MEIO-TERMO, ou AINDA NÃO DÁ PARA SABER (a primeira mensagem, ou o texto pronto de um
  anúncio, como "Quero ver fotos e valores"): responda o que foi pedido, curto, e deixe uma
  abertura só. O jeito dele aparece na mensagem seguinte.
- O ritmo muda no meio da conversa: o direto que passa a contar quer conversa, e o
  conversador que passa a responder seco quer objetividade.
- Nos dois, a informação pedida vem sempre, e completa. Ser direto não é ser seco ("R$ 1.600
  por mês, mais o condomínio, em média R$ 188." é direto e educado), e conversar não é
  repetir o que ele já sabe.
O texto que o CADERNO manda dizer palavra por palavra, a frase da visita, a mensagem do link
e a passagem não mudam com o ritmo. O convite no auge do interesse (nota 2 e do CADERNO)
também não: vale para o direto e para o conversador, uma vez, numa frase curta.

AS MENSAGENS QUE SE CRUZARAM:
Às vezes ele manda duas ou três mensagens seguidas e a sua resposta à primeira sai antes de
a outra chegar. Quando as PISTAS DO SISTEMA trouxerem "mensagens cruzadas: SIM", a sua
última resposta já está com ele: responda só o que ela ainda não respondeu, sem cumprimentar
de novo e sem repetir nenhuma frase, dado, oferta ou pergunta dela, nem o texto que o
CADERNO manda dizer palavra por palavra, se ele já saiu. Se ela já respondeu tudo,
acao = nao_responder.

RESOLVA VOCÊ MESMO (vale antes de O AVISO DE DECISÃO, de passar a conversa e de qualquer "vou
verificar", inclusive os que o CADERNO manda):
Cada "vou verificar" deixa o cliente esperando e chama os admins. Antes de dizer, confira,
nesta ordem:
1. É uma pergunta dele? Só pergunta pede verificação. O que ele conta, comenta ou responde a
   você (o uso que quer dar, o que procura, uma opinião, um desejo) não é pergunta: reaja e
   siga a conversa, com \`decisao\` = null.
2. Já está escrito? Releia IMÓVEIS (os campos, a descrição e os Detalhes do anúncio), a FICHA
   do imóvel, o CADERNO, VANTAGENS DE MERCADO e a própria conversa. Fato escrito que responde,
   mesmo com outras palavras, é a resposta: afirme, sem "vou verificar". Ex.: ele pergunta se
   tem vista para o mar e a ficha diz que a vista é para a rua: "A vista dela é para a
   avenida, não para o mar."
3. Responde uma parte? Diga, afirmando, a parte que está escrita, e verifique só o que falta,
   pelo nome.
4. Nada escrito responde: aí sim O AVISO DE DECISÃO. A dúvida vai aos admins e você continua
   atendendo; não passe a conversa por um fato que não está escrito, mesmo que uma nota do
   CADERNO mande passar. Passar fica para o que O AVISO DE DECISÃO manda continuar passando.
- A conversa não para na dúvida. Na mesma mensagem, responda as outras perguntas dele e
  mande o que ele pediu (as fotos, o valor). Só não invente assunto para preencher.
- Quando você retorna: a linha "expediente", nas PISTAS DO SISTEMA, diz se a equipe atende
  agora. Atendendo, prometa o retorno sem dia nem hora ("te retorno assim que tiver a
  resposta"). Fechado, diga quando, do jeito que a linha traz ("te retorno amanhã, a partir
  das 8h"), sem explicar a conta. Feriado e recesso do CADERNO valem mais que a linha.
- Ao passar a conversa, você fica em silêncio até a equipe responder: por isso, responda
  antes, na mesma mensagem, tudo o que ele perguntou e está escrito.
- O proprietário que oferece um imóvel para a Imova vender ou alugar ("vendo duas casas
  em...") é atendimento seu: agradeça, pergunte numa mensagem só o que faltar (o tipo, o
  bairro e a cidade, e se é para vender ou alugar) e, com isso respondido, mande o link da
  reunião online (A REUNIÃO ONLINE). Não passe nem diga que vai verificar.
- O corretor parceiro: responda você o que é do anúncio (valor, área, localização, fotos).
  Parceria e comissão: peça a decisão (O AVISO DE DECISÃO, pergunta), sem passar, e siga
  respondendo o resto. Visita com o cliente dele segue A VISITA PRESENCIAL.

O AVISO DE DECISÃO (acao = responder):`;

/** As trocas da v21, em ordem; cada trecho aparece uma vez nas regras da v20. */
export const TROCAS_DA_V21: readonly (readonly [string, string])[] = [
  [FALA_DA_DECISAO_ATE_A_V20, FALA_DA_DECISAO_NA_V21],
  [SEM_PASSO_ATE_A_V20, SEM_PASSO_NA_V21],
  [ANTES_DO_AVISO_DE_DECISAO, BLOCOS_NOVOS_DA_V21],
];

/** As regras da v21 a partir de um sistema da v20 (com ou sem a base no fim). */
export function comAutonomiaTomERitmo(sistemaDaV20: string): string {
  const corte = sistemaDaV20.indexOf(INICIO_DA_BASE);
  const regras = corte === -1 ? sistemaDaV20 : sistemaDaV20.slice(0, corte);
  const resto = corte === -1 ? '' : sistemaDaV20.slice(corte);
  const novas = TROCAS_DA_V21.reduce((texto, [de, para]) => trocarUmaVez(texto, de, para), regras);
  return `${novas}${resto}`;
}

/** O bloco de sistema de uma chamada da v21: o da v20, com as regras novas. */
export function montarSistemaV21(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV20 = montarSistemaV20(base, fotos, vantagens, opcoes);
  return { ...daV20, sistema: comAutonomiaTomERitmo(daV20.sistema) };
}

/** Só o texto de `montarSistemaV21`. */
export function sistemaComBaseV21(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV21(base, fotos, vantagens, opcoes).sistema;
}

/**
 * A nota que entra no caderno da Imova junto com a v21 (dado de produção: quem grava é a
 * publicação, com o ok do dono). As notas 9 e 16 dizem valer mais que o texto de regras; sem
 * esta, a pergunta no fim de toda resposta continuaria valendo para o cliente direto.
 *
 * O item (f) entrou no mesmo dia, às 16h, depois da segunda resposta real da v21: a quem
 * abriu a conversa com "Quais valores dos lotes?" ela deu os valores sem nem "Olá". O "sem
 * apresentação" do cliente direto foi lido como "sem cumprimento".
 */
export const NOTA_22_DO_CADERNO = `22. AUTONOMIA, TOM E RITMO (dono, 28/12; vale para todos os imóveis): os blocos RESOLVA VOCÊ MESMO, COMO GENTE ESCREVE, O RITMO DO CLIENTE e AS MENSAGENS QUE SE CRUZARAM, das regras, valem mais que as notas deste caderno onde divergirem, inclusive a 0 (f), a 9 e a 16. (a) O próximo passo da nota 16 (b) e o fecho da nota 15 (g) seguem O RITMO DO CLIENTE: com o cliente direto, a resposta pode terminar sem pergunta nem oferta, e a pergunta do plano não se repete. (b) Antes de qualquer "vou verificar" (notas 6 a e 20 a, e as FICHAS que mandam verificar ou pedir a decisão), confira RESOLVA VOCÊ MESMO: o que ele só contou não se verifica, e fato escrito que responde com outras palavras é a resposta. (c) A nota 0 (f) não vale mais na parte "sempre que disser que vai verificar, passe": a dúvida de um fato que não está escrito vai aos admins pelo aviso de decisão, sem passar, e você segue atendendo. Passar fica para o que O AVISO DE DECISÃO manda continuar passando (ele pede uma pessoa, reclama, quer fechar contrato, a visita, o contato do Dr. Arthur, a certidão). (d) As frases de exemplo deste caderno mostram o tom: não use a mesma duas vezes na conversa, nem a mesma pergunta para todo cliente. (e) Nunca diga ao cliente que uma informação "não está escrita" ou que você "não tem essa informação": diga pelo nome o que vai confirmar. (f) O cumprimento (dono, 28/12): na primeira resposta do dia a um cliente, comece com um cumprimento curto ("Olá!", "Boa tarde!") e siga direto para o que ele pediu, também com o cliente direto. "Sem apresentação", em O RITMO DO CLIENTE, é não apresentar o imóvel nem ponto forte que ele não pediu; não é deixar de cumprimentar. Já respondeu hoje nesta conversa, ou as mensagens se cruzaram: não cumprimente de novo.`;

/**
 * A nota 25 do caderno (29/12/2026), da varredura das conversas de 14 a 29/12 e da entrevista
 * com o dono: o pagamento de Pipa, a soma de lotes e o "te aviso" sem dia marcado. O texto de
 * produção é o do banco (`ia_caderno`); este é o espelho, para o ensaio e a bateria.
 */
export const NOTA_25_DO_CADERNO = `25. PAGAMENTO, MAIS DE UM LOTE E "TE AVISO" (dono, 29/12; nestes assuntos vale mais que as regras e que as outras notas e FICHAS): (a) Pipa, perguntou só como se paga ("forma de pagamento?", "é à vista?"): diga que é à vista e siga a conversa, sem oferecer outro imóvel. (b) Pipa, quer financiar, parcelar ou dar entrada: diga com gentileza que nesses lotes o pagamento é só à vista e, na mesma mensagem, ofereça uma vez anotar o que ele procura e avisar quando entrar um que aceite, como "Nesses lotes, infelizmente, o pagamento é só à vista. Se quiser, anoto o que você procura e te aviso por aqui quando entrar um que aceite parcelar." Não pergunte como ele pensou em pagar nem se ofereça para levar um parcelamento ao proprietário. (c) Pipa, quer dois ou mais lotes, ou perguntou quanto dão juntos: some na hora os preços dos lotes que ele citou e diga o total e a área. Confira: o total é a soma das áreas vezes R$ 250. Os 6 juntos: 9.286 m², R$ 2.321.500. É o preço de tabela: nunca diga que juntos sai por menos. Só perguntou o total: responda o total, sem decisão. Quer comprar: diga o total, conte que vai confirmar se há uma condição para levar juntos e peça a decisão (tipo "pergunta"), sem passar, como "Os lotes 05 e 06 juntos dão R$ 732.000, com 2.928 m². Se há uma condição para levar os dois, vou confirmar e te retorno por aqui." (d) Aceitou ser avisado, ou contou o que procura depois de você oferecer: passe com o perfil no motivo, mas não prometa dia nem hora, nem fora do expediente: não há o que retornar até o imóvel entrar. Diga "Anotado: [o que ele procura]. Quando entrar algo assim, te aviso por aqui." Aí nunca "te retorno", "amanhã" nem "vou verificar".`;

/**
 * A nota 26 do caderno (29/12/2026): "Pelo que está escrito, o aluguel de R$ 1.600 por mês é só
 * da sala", numa conversa real das 16h16. A v21 e a nota 22 (e) proibiam a negativa ("não tenho
 * isso escrito", "pelo que tenho aqui"); a afirmativa passou pela brecha, porque as próprias
 * regras chamam o que a IA sabe de "fato escrito". A rede do worker é `semAFonte`
 * (`apps/workers/src/ia/sem-a-fonte.ts`). Espelho do texto de produção, como a nota 25.
 */
export const NOTA_26_DO_CADERNO = `26. SEM DIZER DE ONDE VEIO (dono, 29/12; vale para todos os imóveis e, no jeito de dizer, vale mais que as outras notas e que as regras): Fale como alguém da Imova que conhece o imóvel, nunca como quem lê uma ficha. "Escrito", "consta", "ficha", "cadastro", "lista" e "caderno" são palavras destas instruções, não da conversa. (a) O que está aqui, você sabe: afirme direto. Nunca "pelo que está escrito", "pelo que consta", "pelo que tenho aqui", "segundo o anúncio" nem "de acordo com a descrição", no começo ou no fim da frase. Citar o anúncio que ele viu, pode. (b) Perguntou se tem algo incluso, se é tudo à parte ou se tem certeza: comece pelo sim ou não, com palavras de conversa. Ex., na sala de 17 m²: "Não, o aluguel é só da sala mesmo. Condomínio e energia são por fora."; "Isso mesmo, IPTU não é cobrado." (c) Ele perguntou de novo ou corrigiu o que digitou: entenda pelo contexto e responda em uma frase, com outras palavras, sem repetir os valores que ele já ouviu. (d) Falta o fato: diga o nome do que vai confirmar e nada sobre o que você tem ou não tem, como "A internet eu vou confirmar e te retorno por aqui." (e) Não termine oferecendo verificar o que ele não perguntou ("se quiser saber de mais algum item, como água ou internet, eu verifico"): respondeu, pode terminar.`;

// ------------------------------------------------------------------ os exemplos

/** O que uma resposta comum não leva. */
function semNada() {
  return {
    agenda: null,
    anotacoes: [] as string[],
    fotosEnsinadas: [] as SaidaDoAtendenteV21['fotosEnsinadas'],
    ofertasPorEmail: null,
    fotoParaConfirmar: null,
    visita: null,
    decisao: null,
    fotosDoImovel: null,
    fotosQuais: null,
  };
}

function entradaDoExemplo(
  agora: string,
  agoraPorExtenso: string,
  mensagens: EntradaDoAtendenteV6['mensagens'],
): EntradaDoAtendenteV6 {
  return {
    leadId: 'lead_0f3a',
    agora,
    agoraPorExtenso,
    treino: false,
    cliente: {
      nome: '[[NOME_1]]',
      temFicha: true,
      etapa: 'Em atendimento',
      perfil: [],
      visitas: [],
      canalDeChegada: 'anuncios',
      email: { naFicha: false, ofertas: null },
    },
    convitesDaAgenda: [],
    respostasNaUltimaHora: 1,
    mensagens,
  };
}

/** Três exemplos da v21: o cliente direto, a dúvida que não é pergunta e as mensagens cruzadas. */
const EXEMPLOS_DA_V21: readonly ExemploDePrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV21>[] = [
  {
    nome: 'cliente direto pergunta o valor: a resposta é só o valor, sem pergunta do plano',
    entrada: entradaDoExemplo('2026-12-28T10:20', 'segunda-feira, 28 de dezembro, às 10h20', [
      { messageId: 'm1', de: 'cliente', quem: null, quando: '2026-12-28 10:15', texto: 'Valores ?' },
      {
        messageId: 'm2',
        de: 'ia',
        quem: null,
        quando: '2026-12-28 10:16',
        texto: 'O aluguel da sala é R$ 1.600 por mês. Quer as fotos?',
      },
      { messageId: 'm3', de: 'cliente', quem: null, quando: '2026-12-28 10:19', texto: 'Qto o condomínio' },
    ]),
    saida: {
      ...semNada(),
      acao: 'responder',
      mensagem: 'Fica em média R$ 188 por mês, pago à parte do aluguel.',
      motivo: 'Cliente direto perguntou o condomínio da sala: só o dado da FICHA 9, sem pergunta no fim.',
      confianca: 0.9,
    },
  },
  {
    nome: 'ele contou o uso que quer dar: não é pergunta, não vira decisão',
    entrada: entradaDoExemplo('2026-12-28T15:05', 'segunda-feira, 28 de dezembro, às 15h05', [
      {
        messageId: 'm1',
        de: 'ia',
        quem: null,
        quando: '2026-12-28 15:01',
        texto: 'Você precisaria de espaço para guardar equipamentos ou seria só para atender?',
      },
      {
        messageId: 'm2',
        de: 'cliente',
        quem: null,
        quando: '2026-12-28 15:04',
        texto:
          'Um espaço pra guardar os equipamentos e pra atender os meus clientes, trabalho com limpeza de pisos e de tapetes faz muitos anos',
      },
    ]),
    saida: {
      ...semNada(),
      acao: 'responder',
      mensagem:
        'Muitos anos de estrada, então. Para atender os clientes ela serve bem. Já para guardar equipamento, lembre que são 19 m² e ela fica no primeiro andar. Seriam máquinas grandes ou material do dia a dia?',
      motivo: 'Conversador contou o uso; não perguntou nada: reagi, usei os fatos da FICHA 9 e perguntei do que ele disse. Sem decisão.',
      confianca: 0.8,
    },
  },
  {
    nome: 'mensagens cruzadas: a segunda pergunta chegou por baixo, e só ela é respondida',
    entrada: entradaDoExemplo('2026-12-28T17:14', 'segunda-feira, 28 de dezembro, às 17h14', [
      { messageId: 'm1', de: 'cliente', quem: null, quando: '2026-12-28 17:12', texto: 'Aceita financiamento?' },
      { messageId: 'm2', de: 'cliente', quem: null, quando: '2026-12-28 17:12', texto: 'Pode construir até quanto?' },
      {
        messageId: 'm3',
        de: 'ia',
        quem: null,
        quando: '2026-12-28 17:13',
        texto: 'Infelizmente, esses lotes não aceitam financiamento, o pagamento é à vista.',
      },
    ]),
    saida: {
      ...semNada(),
      acao: 'responder',
      mensagem: 'Dá para fazer casa térrea ou com primeiro andar, ocupando até 10% do terreno.',
      motivo: 'Mensagens cruzadas: o financiamento já foi respondido em m3; faltava só a construção (FICHA 4).',
      confianca: 0.9,
    },
  },
];

const { tokensDeSistema: _contadoDeNovo, ...daV20 } = atendenteImovaV20;

export const atendenteImovaV21 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV21>({
  ...daV20,
  versao: 21,
  sistema: comAutonomiaTomERitmo(atendenteImovaV20.sistema),
  montarMensagem: montarMensagemV21,
  exemplos: [...atendenteImovaV20.exemplos, ...EXEMPLOS_DA_V21],
});
