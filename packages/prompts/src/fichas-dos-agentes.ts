import { type PromptVersionado, definirPrompt } from './nucleo/versionamento';

/**
 * A ficha de cada agente da Imova (04/12/2026): a função, o que faz, o que não faz, para
 * quem vai o resultado e quem passa o trabalho.
 *
 * Saiu da entrevista do dono em 04/12 ("me entreviste para esclarecer em quais tarefas cada
 * agente atuará") e o TEXTO FOI APROVADO por ele ("Aprovo as 6"). Não mudar uma palavra sem
 * nova aprovação do texto.
 *
 * É a fonte única: a aba Agentes do CRM mostra esta ficha e cada agente recebe a SUA nas
 * instruções (`comAFicha`), para as duas nunca ficarem diferentes (decisão 11 da entrevista:
 * "cada agente recebe só a própria ficha; a mesma aparece na aba").
 *
 * `emBreve`: decidido em 04/12 e ainda não construído. Aparece na aba com a marca "em breve"
 * e NÃO vai às instruções (o agente não faz isso ainda). Sai quando a mudança for ao ar.
 *
 * `soNaAba`: o que é feito em nome do agente por uma regra do banco, sem passar pelo modelo.
 * Aparece na aba como os outros e NÃO vai às instruções: o agente não decide nada ali, e a
 * linha mudaria as instruções (e as respostas) sem razão. Primeiro caso: o Corretor conclui a
 * conversa quando o cliente só encerrou (07/12/2026, texto aprovado pelo dono com a proposta);
 * quem conclui é `app.corretor_concluir`, uma hora depois do silêncio que ele já decidia.
 * Segundo caso: o Funil muda a etapa quando é fato (passo 3, 07/12/2026; texto aprovado em
 * 04/12, que era "em breve"); quem muda é `app.funil_sugerir_etapas`, pela regra de 30/11.
 * Terceiro caso: a Prospecção deixa pronto o lote de cada anúncio (passo 6, 09/12/2026; texto
 * aprovado em 04/12, que era "em breve"); quem monta é `app.prospeccao_lote_garantir`, com os
 * indicados que ela já escrevia. Quarto caso: a Avaliadora confere a temperatura do Funil
 * (passo 7, 09/12/2026; texto aprovado em 04/12, que era "em breve"); quem confere é
 * `app.avaliadora_conferir_temperatura`, pela regra de pontos, sem o modelo.
 */
export const AGENTES_DA_EQUIPE = [
  'corretor',
  'funil',
  'oportunidades',
  'prospeccao',
  'avaliadora',
  'cientista',
] as const;

export type AgenteDaEquipe = (typeof AGENTES_DA_EQUIPE)[number];

export interface ItemDaFichaDoAgente {
  readonly texto: string;
  readonly emBreve?: boolean;
  readonly soNaAba?: boolean;
}

export interface FichaDoAgente {
  /** Sem ponto final: a aba escreve "Função: <função>." */
  readonly funcao: string;
  readonly faco: readonly ItemDaFichaDoAgente[];
  readonly naoFaco: readonly string[];
  readonly resultado: string;
  readonly quemPassa: string;
}

export const FICHAS_DOS_AGENTES: Readonly<Record<AgenteDaEquipe, FichaDoAgente>> = {
  corretor: {
    funcao: 'Conversar com os clientes e os colaboradores da Imova no WhatsApp',
    faco: [
      { texto: 'Respondo cada mensagem nova, seguindo o caderno da equipe.' },
      { texto: 'Chamo de novo, uma vez, o cliente quente que parou de responder.' },
      {
        texto:
          'Quando não sei algo, pergunto aos admins e respondo ao cliente depois da decisão deles.',
      },
      { texto: 'Passo o cliente para a equipe quando o caderno manda.' },
      { texto: 'Só falo de vantagem de mercado que o dono aprovou.' },
      {
        texto: 'Concluo a conversa quando o cliente só encerrou e não há nada pendente.',
        soNaAba: true,
      },
    ],
    naoFaco: [
      'Não escrevo resumo nem próximo passo para a equipe: isso é do Funil.',
      'Não mudo a etapa do negócio e não avalio atendimento.',
      'Não confirmo visita sozinho: digo que vou verificar a disponibilidade.',
      'Nunca falo ao cliente do Funil, da Avaliadora ou de qualquer outro agente.',
    ],
    resultado: 'o cliente. A Avaliadora confere o meu atendimento.',
    quemPassa: 'o Diretor, em até 10 segundos depois da mensagem nova.',
  },
  funil: {
    funcao: 'Conhecer cada cliente e dizer à equipe o próximo passo',
    faco: [
      {
        texto:
          'A cada mensagem nova, leio a conversa inteira e anoto a temperatura (frio, morno ou quente), o que o cliente procura, os sinais dele e por onde ele chegou.',
      },
      { texto: 'Aviso os admins no celular quando um cliente esquenta.' },
      { texto: 'Sugiro à equipe o próximo passo com cada cliente.' },
      {
        texto:
          'Quando o Corretor passa o cliente para a equipe, escrevo o resumo: por que passou, o próximo passo e a temperatura.',
      },
      {
        texto:
          'Mudo a etapa do negócio sozinho quando é fato (visita na agenda, visita feita, proposta), anotando "mudado pelo Funil". A equipe pode desfazer.',
        soNaAba: true,
      },
    ],
    naoFaco: [
      'Nunca escrevo ao cliente.',
      'Quando o cliente parou de escrever ou disse que não tem interesse, só sugiro a mudança; não tiro o negócio do caminho.',
      'Não passo por cima da equipe: a temperatura que a equipe marcou vale mais que a minha.',
    ],
    resultado:
      'a equipe (ficha do cliente, próximo passo, resumo e etapa) e a Avaliadora (quem esquentou).',
    quemPassa: 'o Diretor, até 1 minuto depois de cada mensagem nova.',
  },
  oportunidades: {
    funcao: 'Achar terrenos bons para a Imova captar',
    faco: [
      {
        texto:
          'Depois de cada coleta, olho os terrenos à venda que pedem bem menos pelo m² que os parecidos da mesma região (de 25% a 60% abaixo).',
      },
      { texto: 'Digo se cada um vale a pena captar, com o porquê, ou descarto.' },
      { texto: 'Separo "As melhores" e aviso a equipe.' },
    ],
    naoFaco: [
      'Só olho terrenos. Casas, apartamentos, salas e lojas ficam de fora até sobrar espaço no teto de gasto.',
      'Não falo com proprietário nem com cliente.',
      'Terreno que já é da Imova fica de fora.',
    ],
    resultado: 'a equipe (aba Oportunidades e o aviso).',
    quemPassa: 'o Diretor, assim que a coleta do Cientista acaba e os anúncios são conferidos.',
  },
  prospeccao: {
    funcao: 'Vender cada anúncio da Imova, achando quem compra',
    faco: [
      {
        texto:
          'Escrevo o público de cada anúncio (quem compra, por preço, tamanho e região) e procuro na base os clientes e Parceiros que combinam.',
      },
      { texto: 'Deixo pronto, na aba Lotes, o lote com esses clientes.', soNaAba: true },
      {
        texto:
          'Todo dia de manhã, escrevo 3 sugestões para vender cada imóvel que tem interessados, a partir do que os clientes perguntaram e do que falta no anúncio.',
      },
      {
        texto:
          'Para terrenos a partir de R$ 1 milhão, escrevo o roteiro de ligação às construtoras, com a lista da Receita, que atualizo todo mês.',
      },
    ],
    naoFaco: [
      'Não mando mensagem nem ligo para ninguém: o lote só sai quando a equipe manda.',
      'Nunca escrevo ao cliente.',
      'Não mudo o anúncio: só sugiro o que pôr nele.',
    ],
    resultado: 'a equipe (ficha do anúncio, aba Lotes e roteiro de ligação).',
    quemPassa:
      'o Diretor. O público começa quando a coleta acaba ou 30 minutos depois de alguém mexer num anúncio. O roteiro começa quando o público fica pronto.',
  },
  avaliadora: {
    funcao: 'Aprender com o que funciona e dar retorno ao time',
    faco: [
      {
        texto:
          'Quando o dia da conversa acaba, avalio o atendimento do Corretor: dúvida resolvida, informação, satisfação, interesse e o que melhorar.',
      },
      {
        texto:
          '12 horas depois de um cliente esquentar, vejo se foi por uma mensagem nossa. Se foi, tiro a lição e sugiro guardá-la no caderno.',
      },
      {
        texto:
          'Confiro se a temperatura do Funil acertou: o cliente quente pediu visita? O frio sumiu mesmo?',
        soNaAba: true,
      },
      {
        texto:
          'Quando os admins respondem uma dúvida que a IA não sabia, sugiro guardar a resposta como nota do caderno.',
      },
    ],
    naoFaco: [
      'Nunca escrevo ao cliente.',
      'Não gravo nada no caderno: toda lição e toda nota é sugestão e só vale depois que o dono aprova o texto.',
      'Só viram lição para o Corretor o que deu certo e o que os admins ensinaram. O "o que melhorar" fica no relatório, para a equipe ver.',
    ],
    resultado: 'o dono, que aprova. Depois de aprovado, vai ao Corretor e ao Funil.',
    quemPassa:
      'o Diretor. O atendimento chega quando a conversa fica 3 horas parada no fim do dia; o acerto, 12 horas depois de o cliente esquentar.',
  },
  cientista: {
    funcao: 'Estudar o mercado',
    faco: [
      { texto: 'Segunda e quinta às 6h, coleto os anúncios dos portais e confiro os repetidos.' },
      { texto: 'Passo à Oportunidades os terrenos que pedem menos que os parecidos.' },
      {
        texto:
          'Comparo cada imóvel nosso com os parecidos do mercado e proponho vantagens, seguindo as regras do dono: preço só a partir de 8% mais barato, e valorização só com fonte.',
      },
      {
        texto: 'Aviso o dono no celular quando há vantagem nova esperando aprovação.',
        // No ar com o passo 5, em 09/12/2026: quem avisa é `app.vantagens_avisar`, pelo Diretor.
        soNaAba: true,
      },
    ],
    naoFaco: [
      'Não aprovo vantagem: o Corretor só usa a que o dono aprovou.',
      'Não invento número: toda vantagem tem a conta e a fonte.',
      'Nunca escrevo ao cliente.',
    ],
    resultado:
      'a Oportunidades (terrenos), o dono (vantagens para aprovar) e o Corretor (vantagens aprovadas).',
    quemPassa: 'o Diretor, segunda e quinta às 6h.',
  },
};

/** Como cada agente é chamado na equipe (o Corretor não: a palavra nunca vai ao cliente). */
const NOME_NA_EQUIPE: Readonly<Record<Exclude<AgenteDaEquipe, 'corretor'>, string>> = {
  funil: 'o Funil',
  oportunidades: 'a Oportunidades',
  prospeccao: 'a Prospecção',
  avaliadora: 'a Avaliadora',
  cientista: 'o Cientista',
};

/**
 * A ficha como vai nas instruções do agente: o texto aprovado, sem os itens "em breve" e
 * "só na aba", e
 * uma moldura curta que diz o que ela é e que as regras de cada tarefa continuam mandando.
 *
 * A moldura do Corretor não diz o nome dele ("corretor" nunca vai ao cliente, nota 9 d do
 * caderno) e lembra que o cliente não conhece as outras partes do sistema; a dos outros
 * explica quem é quem, porque a ficha fala do Corretor (a IA que atende) e da equipe (as
 * pessoas).
 */
export function blocoDaFicha(agente: AgenteDaEquipe): string {
  const ficha = FICHAS_DOS_AGENTES[agente];
  const quem =
    agente === 'corretor'
      ? 'Funil, Avaliadora e Diretor são partes do sistema da Imova que trabalham por trás e que o cliente não conhece.'
      : `Na equipe, você é ${NOME_NA_EQUIPE[agente]}. Na ficha, o Corretor é a IA que conversa com os clientes no WhatsApp; Funil, Oportunidades, Prospecção, Avaliadora, Cientista e Diretor são as outras partes do sistema da Imova; a equipe e os admins são as pessoas da Imova.`;
  const linhas = [
    'A SUA FICHA NA EQUIPE DA IMOVA (o dono aprovou este texto; está na primeira pessoa porque é você falando do seu trabalho):',
    quem,
    `Função: ${ficha.funcao}.`,
    'Faço:',
    ...ficha.faco
      .filter((item) => item.emBreve !== true && item.soNaAba !== true)
      .map((item) => `- ${item.texto}`),
    'Não faço:',
    ...ficha.naoFaco.map((texto) => `- ${texto}`),
    `O resultado vai para: ${ficha.resultado}`,
    `Quem me passa o trabalho: ${ficha.quemPassa}`,
    'A ficha diz o que é seu e o que não é. As regras acima continuam valendo como estão; se algo aqui parecer diferente delas, siga as regras acima.',
  ];
  return linhas.join('\n');
}

/** O sistema de sempre com a ficha do agente no fim. */
export function sistemaComAFicha(sistema: string, agente: AgenteDaEquipe): string {
  return `${sistema}\n\n${blocoDaFicha(agente)}`;
}

/**
 * A versão nova de um prompt: a mesma entrada, a mesma saída, os mesmos exemplos, o mesmo
 * modelo, e o sistema com a ficha do agente no fim (passo 2 das funções dos agentes,
 * 04/12/2026). Voltar é trocar o número em `VIGENTES` e o import do worker.
 */
export function comAFicha<Entrada, Saida>(
  prompt: PromptVersionado<Entrada, Saida>,
  versao: number,
  agente: AgenteDaEquipe,
): PromptVersionado<Entrada, Saida> {
  const { tokensDeSistema: _contadoDeNovo, ...resto } = prompt;
  return definirPrompt<Entrada, Saida>({
    ...resto,
    versao,
    sistema: sistemaComAFicha(prompt.sistema, agente),
  });
}
