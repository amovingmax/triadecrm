/**
 * As empresas que usam o Tríade, e o que muda de uma para a outra.
 *
 * O mesmo código serve a KOMUNE e a Imova Imobiliária, cada uma no SEU projeto
 * Supabase (banco, logins, arquivos e WhatsApp próprios) e no seu endereço. O que é
 * DADO de cada uma (funis, categorias, modelos de mensagem, roteiro de ligação) mora
 * no banco dela, pelo seed da empresa. O que é TEXTO de tela, rótulo ou módulo
 * ligado/desligado mora aqui.
 *
 * Regra de ouro: os valores da KOMUNE são os textos que já estavam escritos no código
 * antes de existir uma segunda empresa — a tela dela não muda nem uma letra. O teste
 * `empresas.test.ts` guarda isso.
 *
 * Quem escolhe a empresa é o ambiente: `NEXT_PUBLIC_EMPRESA` no site (lido em
 * `apps/web/src/lib/empresa.ts`) e `EMPRESA` nos workers. Sem a variável, é a KOMUNE,
 * para o que já está no ar não precisar de nada novo.
 */

export type EmpresaSlug = 'komune' | 'imova';

export type TipoDeParceiro = 'fornecedor' | 'produtor' | 'cerimonialista';

export interface Empresa {
  slug: EmpresaSlug;
  /** Como a empresa é chamada no meio da frase: "da Komune", "na Imova Imobiliária". */
  nome: string;
  /** Como aparece quando o texto fala do número de WhatsApp: "o número da KOMUNE". */
  nomeDoNumero: string;
  /**
   * O nome curto, que abre o título do aviso do navegador: quem está nas duas
   * empresas precisa saber de qual delas é o aviso (30/10/2026).
   */
  nomeNoAviso: string;
  /** Nome do app na aba do navegador e no ícone instalado. */
  tituloDoApp: string;
  /** Linha de baixo do login. */
  descricaoDoLogin: string;
  /** Descrição da página e do app instalado (metadata e manifest). */
  descricaoDoApp: string;
  /** A quem pedir acesso, nas telas de erro e de permissão. */
  admins: { ou: string; e: string; tecnicos: string };
  /** Rótulo de cada tipo de parceiro; null = tipo que a empresa não usa. */
  tipos: Record<TipoDeParceiro, string | null>;
  /**
   * Rótulos de grupo de categoria que a empresa troca. `categories.group` aceita só a
   * lista fechada (alimentos_bebidas, infraestrutura, servicos, locais, recreacao,
   * producao), e o grupo decide o tipo do parceiro: a Imova usa `servicos` para imóvel
   * e `producao` para cliente, e mostra "Imóveis" e "Clientes".
   */
  gruposDeCategoria: Partial<Record<string, string>>;
  /**
   * O que quem liga diz sobre onde pegou o contato ("Peguei seu contato [origem]").
   * null = as frases de sempre, escritas em `components/ligacao/tipos.ts`.
   */
  origens: { porFonte: Readonly<Record<string, string>>; padrao: string } | null;
  /** Módulos que existem para a empresa. Desligado = some da tela. */
  modulos: {
    /** Pré-cadastro na plataforma Komune, link de reivindicação, /r/ e avisos da plataforma. */
    plataformaKomune: boolean;
    /** Leitura da IA, resumos e rascunhos: usam a base de conhecimento da empresa. */
    ia: boolean;
    /**
     * Etiquetas de atitude do cliente (interesse e objeção) e a ordem "Mais
     * interessados" em Conversas (29/10/2026). Só da Imova: a KOMUNE tem as dela.
     * O banco também trava: a regra só liga no banco da Imova.
     */
    atitudeDoCliente: boolean;
    /**
     * A temperatura e os motivos do Funil na conversa (30/11/2026). Só da Imova: o
     * Funil só existe no banco dela (migração 20261130180000).
     */
    funilDeInteresse: boolean;
    /**
     * Ligação pelo WhatsApp (Calling API da Meta), 30/10/2026. Só da Imova: a KOMUNE
     * liga pela Twilio. O banco também trava (`app.wa_ligacao_ligada`).
     */
    ligacaoWhatsapp: boolean;
    /**
     * A ficha do cliente que se preenche sozinha (03/11/2026). Só da Imova: quem
     * escreve vira ficha de Cliente, a próxima ação se escreve pela etapa e pela
     * conversa, e a aba Clientes de Conversas mostra os clientes com ficha. O
     * banco também trava (`app.ficha_automatica_config`).
     */
    fichaDoCliente: boolean;
    /**
     * Concluir a conversa (03/11/2026): o arquivar com nome na tela, a lista de
     * "Concluídas" e a volta quando alguém do time escreve. Nasceu só na Imova e
     * foi para a KOMUNE em 04/11/2026, com a tela de Conversas no jeito do
     * WhatsApp ("todas as mudanças que fizemos na aba de conversas da Imova").
     * Desligado, volta o ícone de arquivar. O banco também trava
     * (`app.concluir_ligado`).
     */
    concluirConversa: boolean;
    /**
     * Anúncios de imóveis que sobem para o Canal Pro (04/11/2026): a aba Anúncios
     * e o arquivo VRSync que o Grupo OLX lê a cada 12 horas. Só da Imova: no banco
     * da KOMUNE a migração não cria nada, e a Edge Function `canal-pro-feed` só é
     * publicada no projeto da Imova.
     */
    anuncios: boolean;
    /**
     * A IA que atende o cliente sozinha (06/11/2026): responde, tira dúvida dos
     * imóveis, marca visita e passa para um corretor; o selo e o "Parar a IA" na
     * conversa, o "Boa / Corrigir" nas respostas dela e a tela "IA que atende"
     * (caderno, placar e configuração). Só da Imova: na KOMUNE a migração não cria
     * nada e a porteira de mensagens continua exigindo aprovação (ADR-05).
     */
    iaQueAtende: boolean;
    /**
     * O Assistente Imova (30/12/2026): o chat no topo do CRM em que o admin pede à IA
     * para achar leads, resumir conversa e escrever mensagem. A IA prepara e a pessoa
     * confere e envia. Só admin, só da Imova: na KOMUNE a migração não cria nada
     * (`20261230170000_o_assistente_da_imova.sql`).
     */
    assistente: boolean;
    /**
     * Os relatórios da Imova, o "relatório que vende" (09/11/2026; a primeira
     * versão é de 06/11): a aba Relatórios tem Visão geral (abre primeiro),
     * Imóveis (interessados por imóvel, o lead mais quente de cada um e as
     * sugestões da IA), Oportunidades (o dinheiro parado e a fila de hoje), Funil
     * e equipe, e Progresso da IA. Os painéis da captação da KOMUNE saem da
     * barra. No banco da KOMUNE as migrações não criam nada.
     */
    relatoriosDaImova: boolean;
    /**
     * O canal de chegada do lead (06/11/2026): Placa, Anúncios, Redes sociais ou
     * Outros (até 09/11, Indicação), posto pela regra e pela IA (que lê a foto da placa) e corrigível por
     * quem atende; etiqueta em Conversas, bloco na ficha e painel "Canais" nos
     * relatórios. Só da Imova. O banco também trava (`app.canal_de_chegada_config`).
     */
    canalDeChegada: boolean;
    /**
     * O Meu dia novo (10/11/2026), a fase 1 do protótipo aprovado ("Gostei dessa
     * atualização. Suba para o ambiente da Imova"): os números do dia numa faixa
     * compacta com a marca de ritmo, quem respondeu separado em "janela aberta" e
     * "só com modelo" (o aviso da janela uma vez por bloco, e não em cada linha), a
     * última mensagem do lead na linha, a ação escrita na própria linha e a agenda
     * de hoje ao lado da fila. Só da Imova: é só tela, nenhum dado novo no banco.
     */
    meuDiaNovo: boolean;
    /**
     * A aba inicial vira o Painel do dia (17/11/2026, `public.meu_dia_painel`):
     * números do período (leads novos, visitas marcadas, negócios fechados), a
     * agenda de hoje com a foto do imóvel, o que a IA fez, um "Precisa de você"
     * com até 5 itens, os leads novos e os imóveis em alta. A lista completa
     * continua em `/meu-dia?aba=fazer`. Só da Imova, por enquanto.
     */
    painelDoDia: boolean;
    /**
     * A visita marcada no CRM com hora (`visita_marcar`, `tasks.origin = 'manual'`)
     * mostra a hora e o fim no cartão da Agenda (11/11/2026, junto com o Calendly:
     * na imobiliária a visita é horário combinado com o cliente). Na KOMUNE a visita
     * continua sendo "porta a bater" sem hora (PRD RF-AGE-01). Só tela.
     */
    horaNaVisita: boolean;
    /**
     * Toda a equipe recebe aviso, e a gestão vê quem não recebe (11/11/2026): a
     * faixa "Ligar avisos" no alto do CRM, o "Testar aviso deste computador" no
     * menu da conta, o registro de cada navegador no banco e Ajustes → Avisos
     * ("Quem recebe avisos"). Só da Imova: no banco da KOMUNE a migração
     * 20261111202000 não cria nada, e lá o convite de sempre continua.
     */
    avisosDaEquipe: boolean;
    /**
     * O Calendly na Agenda (10/11/2026), com a parte da tela que depende do banco
     * dele (11/11/2026): o campo "Quem atende o que chega pelo Calendly" (só admin)
     * e o aviso do cancelamento que o CRM não conseguiu fazer no Calendly. Só da
     * Imova: no banco da KOMUNE as funções do Calendly não existem.
     */
    calendly: boolean;
    /**
     * A espera em degraus (11/11/2026): "15 min sem resposta avisa quem atende;
     * 1 h avisa a gestão". O cartão, o som e a notificação do sistema no
     * computador (`components/avisos/vigia-de-espera`), com a mesma regra do
     * aviso no celular (`public.esperas_para_avisar`). Só da Imova: no banco da
     * KOMUNE a migração 20261111200000 não cria as funções da espera.
     */
    esperaEmDegraus: boolean;
    /**
     * Como terminou a conversa (09/12/2026): concluir a conversa de um cliente com
     * negócio aberto no funil Clientes pergunta "Como ficou?" (fechou, desistiu com
     * o motivo, pode voltar depois, só concluir) e muda a etapa junto
     * (`components/conversas/como-terminou.tsx`). Só da Imova: no banco da KOMUNE a
     * migração 20261209260000 não cria as funções.
     */
    desfechoAoConcluir: boolean;
    /**
     * O pedido de visita presencial (24/11/2026): a IA combina o dia com o cliente, todos
     * os admins são avisados (cartão no CRM e push no celular) e qualquer um aprova,
     * propõe outro dia ou recusa (`public.visita_pedidos_abertos` e
     * `public.visita_pedido_decidir`). Só da Imova: no banco da KOMUNE a migração
     * 20261124190000 não cria nada.
     */
    visitaPedida: boolean;
    /**
     * O aviso de decisão (25/11/2026): na proposta de valor e na pergunta que só a Imova
     * responde, a IA não passa a conversa; diz "vou verificar", todos os admins são avisados
     * (cartão no CRM e push no celular) e o primeiro que escolhe decide o que a IA responde
     * (`public.ia_decisoes_abertas` e `public.ia_decisao_decidir`). Só da Imova: no banco da
     * KOMUNE a migração 20261125200000 não cria nada.
     */
    avisoDeDecisao: boolean;
    /**
     * O lembrete da visita na véspera pelo WhatsApp, com "Confirmo" e "Preciso
     * remarcar" (11/11/2026): o selo "Cliente confirmou" / "Pediu para remarcar"
     * no cartão da Agenda e na agenda do Meu dia, e o interruptor em Ajustes →
     * WhatsApp. Só da Imova: na KOMUNE a migração não cria nada.
     */
    lembreteDeVisita: boolean;
    /**
     * A agenda integrada com o imóvel (11/11/2026): "Caso seja visita presencial,
     * deverá ter o endereço e o código do imóvel/terreno que será tratado." O botão
     * "Enviar link da agenda" em Conversas (o link pessoal do Calendly, com o imóvel),
     * o imóvel obrigatório na visita do "Novo compromisso", o código e o endereço no
     * cartão da visita (Agenda e Meu dia), "Falta o imóvel" com "Definir imóvel", e o
     * campo "Link do Calendly" do admin. Só da Imova: no banco da KOMUNE a migração
     * 20261112160000 não cria `visita_imoveis`, `agenda_convites` nem as funções.
     */
    agendaComImovel: boolean;
    /**
     * Os dias de visita (22/12/2026): a aba "Dias de visita" na Agenda, onde a equipe
     * abre um dia com os imóveis, os horários e quem atende, vê quem chamar (com o
     * motivo de cada um) e marca no horário livre; os horários livres dentro do aviso do
     * pedido de visita; e a linha do dia em "Para decidir". Só da Imova: no banco da
     * KOMUNE a migração 20261222233000 não cria nada.
     */
    diasDeVisita: boolean;
    /**
     * O direct do Instagram (28/12/2026): a aba "Instagram" de Conversas, onde a equipe
     * lê e responde quem escreveu no direct. Só da Imova: no banco da KOMUNE a migração
     * 20261228150000 não cria nada. Ligado, a aba ainda só aparece com a conta conectada.
     */
    directDoInstagram: boolean;
    /**
     * O e-mail de reunião marcada, remarcada e cancelada (RF-AGE-05), que o
     * worker-wa manda pelo Resend. Desligado, a Agenda não promete e-mail ("O
     * time é avisado por e-mail") nem acusa o que não saiu ("O time não foi
     * avisado por e-mail"): na Imova não há `RESEND_API_KEY` no `imova-worker-wa`
     * nem texto do e-mail sem a KOMUNE (11/11/2026). Ligar é trocar para `true`
     * no dia em que o Resend da Imova estiver no ar.
     */
    emailDeReuniao: boolean;
    /**
     * As duas caixas de Conversas (13/11/2026): Fornecedores (quem tem ficha em
     * Prospectados) e Clientes (quem escreve sem ficha, quase sempre usuário do
     * app), cada uma com a sua lista e o seu número de conversas esperando. Pedido
     * do usuário: "clientes e prospectados entram na mesma aba de conversa".
     * Desligado, a lista de Conversas junta os dois, como desde 01/10/2026. Só da
     * KOMUNE: na Imova o cliente tem ficha e a aba Clientes é outra coisa.
     */
    caixasDeConversa: boolean;
    /**
     * Clientes e Parceiros em Conversas (23/11/2026), o formato das caixas da
     * KOMUNE com outro corte: quem escreve pela primeira vez entra em Clientes e
     * fica lá até alguém mudar o perfil para Parceiro (quem já fechou algo com a
     * empresa: inquilino, proprietário, comprador). Parceiro é a marca da
     * Consultoria (`public.consultoria`, com tipo e imóvel), e a pílula
     * Consultoria vira a caixa Parceiros; a pílula Clientes sai, porque a lista
     * de Conversas já é a dos clientes. A IA que atende não responde Parceiros e
     * negócio ganho não muda o perfil sozinho (só sugere). Só da Imova: o banco
     * também trava (`public.parceiro_mudar` só existe lá).
     */
    clientesEParceiros: boolean;
    /**
     * A Inteligência de Mercado (18/11/2026): o item "Inteligência de mercado" no
     * menu e a rota `/inteligencia`, que abre a página pronta do protótipo (os
     * nossos imóveis comparados com o mercado, m² por região, procura e as
     * vantagens de cada imóvel), com os dados congelados na data em que a página
     * foi copiada e publicada. Só da Imova: na KOMUNE `/inteligencia` e tudo
     * embaixo dela dão "não encontrado" (o porteiro em `lib/supabase/middleware.ts`
     * e a rota `/inteligencia/painel`).
     */
    inteligenciaMercado: boolean;
    /**
     * Lotes de clientes (03/12/2026, proposta C escolhida pelo dono): a aba Lotes
     * deixa de ser a fila de ligação e vira grupos de clientes que têm as mesmas
     * características (temperatura, imóvel, metragem, região...), com mensagem a
     * cada um e, depois, ao lote todo. Em Conversas, a pílula Grupos dá lugar a
     * Lotes. Só da Imova; a KOMUNE continua com a fila de ligação e os Grupos.
     */
    lotesDeClientes: boolean;
    /**
     * A situação da conversa numa linha só (29/12/2026, protótipo A escolhido pelo
     * usuário: a tela estava "extremamente poluída, principalmente quando há avisos
     * da IA", e ele quer "continuar sabendo de todas as informações"). O próximo
     * passo, o tempo da janela e quem atende ficam numa linha embaixo do cabeçalho;
     * os avisos, o resumo da IA e o resto abrem por cima da conversa. Desligado, cada
     * aviso continua na sua faixa. Só da Imova: a KOMUNE não foi pedida.
     */
    situacaoNumaLinha: boolean;
    /**
     * A Agenda em "Dia em foco" (29/12/2026, protótipo 2 escolhido pelo usuário: "menos
     * poluído, algo mais profissional e sofisticado"), nas quatro abas. A lista fica à
     * esquerda, em petróleo, e o que está aberto à direita, com a foto do imóvel e todos os
     * dados; a Semana usa a tela toda; no celular, um abre depois do outro. A Rota segue o
     * relógio e o endereço do imóvel. `diasDeVisita` só tem tela com este ligado. Só da
     * Imova: a KOMUNE fica com a Agenda de antes.
     */
    agendaDiaEmFoco: boolean;
    /**
     * O Google Agenda de cada pessoa (30/12/2026): nos ajustes da Agenda, ela diz o
     * e-mail do Google e o robô da empresa compartilha com ela uma agenda com as visitas e reuniões.
     * É cópia de ida: o CRM não lê nada do Google (ADR-15). Só da Imova: o banco também
     * trava (as funções `google_agenda_*` só existem lá).
     */
    googleAgendaPessoal: boolean;
  };
  /**
   * As palavras de tela que mudam com o ramo (11/11/2026: Agenda, Meu dia e Metas).
   * Na KOMUNE, as que já estavam escritas; na Imova, as da imobiliária.
   */
  vocabulario: Vocabulario;
  /**
   * A política de privacidade pública, em `/privacidade`. É o link que a Meta pede para
   * publicar o app do WhatsApp e o Google pede para publicar o login. null = a empresa
   * publica a política fora do CRM (a KOMUNE, em komune.app.br/privacidade), e a rota
   * continua atrás do login, como sempre esteve.
   */
  privacidade: PoliticaDePrivacidade | null;
  /**
   * O que muda na MOLDURA do CRM de uma empresa para a outra (10/11/2026). As cores
   * de tela não moram aqui: moram no `globals.css`, num bloco `[data-empresa]` que só
   * vale para a empresa dele. Aqui fica o que o navegador lê fora do CSS. A KOMUNE
   * guarda, valor por valor, o que estava fixo no código antes (um teste confere).
   */
  visual: VisualDaEmpresa;
}

/**
 * O vocabulário de tela de uma empresa (11/11/2026). Pedido do usuário para a Agenda
 * da Imova: textos "no vocabulário da imobiliária (cliente, proprietário, visita,
 * corretor), nunca 'parceiro' nem 'fornecedor'". As palavras são as de quem está do
 * outro lado do compromisso e as de quem marca sozinho pela conversa; a frase em
 * volta continua no componente. Na KOMUNE, os valores são as palavras que já estavam
 * escritas no código (o teste confere).
 */
export interface Vocabulario {
  /**
   * Quem está do outro lado, no meio da frase: "parceiro"; na Imova, "cliente".
   * Masculino nas duas empresas, então "o", "do" e "deste" em volta não mudam.
   */
  parceiro: string;
  /** O plural: "parceiros"; na Imova, "clientes". */
  parceiros: string;
  /**
   * Quem ainda não sabe o horário da reunião que o robô marcou (a rampa de
   * confirmação): "fornecedor"; na Imova, "cliente".
   */
  fornecedor: string;
  /**
   * Quem marca e escreve sozinho pela conversa, com o artigo e as contrações:
   * "o robô"; na Imova, "a IA" (a IA que atende, que marca a visita).
   */
  robo: { o: string; do: string; pelo: string };
  /**
   * As visitas sem hora combinada, no meio da frase: "as portas a bater"; na
   * Imova, "as visitas a fazer".
   */
  visitasSemHora: string;
  /**
   * O que a meta de esforço do dia conta, no singular, para a nota do "Feito hoje":
   * "porta batida" e "uma porta"; na Imova, "contato feito" e "um contato".
   */
  portaBatida: { nome: string; uma: string };
  /**
   * As métricas do `goal_progress` que a empresa chama por outro nome, por métrica.
   * O banco escreve o rótulo e a fonte da captação da KOMUNE ("Portas batidas",
   * "máx. 1 por alvo por dia"); o site troca na leitura (`lib/vocabulario.ts`),
   * para os dois bancos continuarem com a MESMA função. Vazio = os do banco.
   */
  metricas: Partial<Record<string, MetricaNaEmpresa>>;
}

/** Como uma métrica do `goal_progress` aparece numa empresa. */
export interface MetricaNaEmpresa {
  /** O nome da métrica na tela ("Contatos feitos"). */
  rotulo: string;
  /** Como o número é contado, no lugar da `fonte` do banco. */
  fonte: string;
  /** A leitura em uma linha que o Meu dia mostra embaixo do número. */
  definicao: string;
}

/** A moldura de uma empresa: tema de entrada, barra do navegador e ícones da PWA. */
export interface VisualDaEmpresa {
  /** O tema com que o CRM abre para quem nunca escolheu um no alternador. */
  temaPadrao: 'dark' | 'light';
  /** A cor da barra do navegador (e da barra de status do app instalado), por tema. */
  corDaBarra: { dark: string; light: string };
  /** A pasta dos ícones da PWA dentro de `public/`, sem barra no fim. */
  icones: string;
  /** As duas cores do manifest: a splash do app instalado e a barra antes de o CRM abrir. */
  manifest: { fundo: string; tema: string };
}

/** Quem responde pelos dados e como falar com ela, no topo de `/privacidade`. */
export interface PoliticaDePrivacidade {
  /** O controlador (LGPD, art. 5º, VI), como a pessoa conhece a empresa. */
  controlador: string;
  /**
   * O que identifica o controlador como pessoa jurídica: razão social, CNPJ e o CRECI
   * da empresa, nunca o do corretor responsável técnico.
   */
  registro: string;
  endereco: string;
  /** Canal dos pedidos de privacidade, que também é o do encarregado (LGPD, art. 41). */
  email: string;
  whatsapp: string;
  /** Por quanto tempo contatos e conversas ficam depois do último contato, por extenso. */
  guarda: string;
  /** Data da versão em vigor, por extenso. Muda junto com qualquer mudança no texto. */
  versao: string;
}

export const EMPRESAS: Record<EmpresaSlug, Empresa> = {
  komune: {
    slug: 'komune',
    nome: 'Komune',
    nomeDoNumero: 'KOMUNE',
    nomeNoAviso: 'KOMUNE',
    tituloDoApp: 'Tríade',
    descricaoDoLogin: 'CRM de captação da Komune.',
    descricaoDoApp:
      'CRM de captação da KOMUNE: parceiros, Revisão, funis, conversas de WhatsApp, agenda, metas e relatórios.',
    admins: {
      ou: 'Rafael, Luiz ou Matheus',
      e: 'Rafael, Luiz e Matheus',
      tecnicos: 'Luiz ou Matheus',
    },
    tipos: { fornecedor: 'Fornecedor', produtor: 'Produtor', cerimonialista: 'Cerimonialista' },
    gruposDeCategoria: {},
    origens: null,
    modulos: {
      plataformaKomune: true,
      ia: true,
      atitudeDoCliente: false,
      funilDeInteresse: false,
      ligacaoWhatsapp: false,
      fichaDoCliente: false,
      concluirConversa: true,
      anuncios: false,
      iaQueAtende: false,
      assistente: false,
      relatoriosDaImova: false,
      canalDeChegada: false,
      meuDiaNovo: false,
      painelDoDia: false,
      horaNaVisita: false,
      avisosDaEquipe: false,
      calendly: false,
      esperaEmDegraus: false,
      desfechoAoConcluir: false,
      visitaPedida: false,
      avisoDeDecisao: false,
      lembreteDeVisita: false,
      agendaComImovel: false,
      diasDeVisita: false,
      directDoInstagram: false,
      emailDeReuniao: true,
      caixasDeConversa: true,
      clientesEParceiros: false,
      inteligenciaMercado: false,
      lotesDeClientes: false,
      situacaoNumaLinha: false,
      agendaDiaEmFoco: false,
      googleAgendaPessoal: false,
    },
    vocabulario: {
      parceiro: 'parceiro',
      parceiros: 'parceiros',
      fornecedor: 'fornecedor',
      robo: { o: 'o robô', do: 'do robô', pelo: 'pelo robô' },
      visitasSemHora: 'as portas a bater',
      portaBatida: { nome: 'porta batida', uma: 'uma porta' },
      metricas: {},
    },
    privacidade: null,
    visual: {
      temaPadrao: 'dark',
      corDaBarra: { dark: '#0f172a', light: '#f0f8ff' },
      icones: '/icons',
      manifest: { fundo: '#f0f8ff', tema: '#0f172a' },
    },
  },
  imova: {
    slug: 'imova',
    nome: 'Imova Imobiliária',
    nomeDoNumero: 'Imova Imobiliária',
    nomeNoAviso: 'Imova',
    tituloDoApp: 'Tríade · Imova',
    descricaoDoLogin: 'CRM da Imova Imobiliária.',
    descricaoDoApp:
      'CRM da Imova Imobiliária: proprietários e clientes, funis, conversas de WhatsApp, agenda, metas e relatórios.',
    admins: { ou: 'um administrador', e: 'os administradores', tecnicos: 'um administrador' },
    tipos: { fornecedor: 'Proprietário', produtor: 'Cliente', cerimonialista: null },
    gruposDeCategoria: { servicos: 'Imóveis', producao: 'Clientes' },
    origens: {
      porFonte: {
        google_places: 'no Google Maps',
        instagram: 'no Instagram',
        planilha: 'numa lista de contatos da Imova Imobiliária',
        contato_pessoal: 'com uma pessoa aqui da Imova Imobiliária, que me passou o seu contato',
        indicacao: 'por indicação de um cliente da Imova Imobiliária',
        captura_campo: 'num atendimento da Imova Imobiliária',
        whatsapp_entrada: 'pelo WhatsApp da Imova Imobiliária',
        // A ficha que nasce de um lead do Canal Pro (migração 20261105100000).
        canal_pro: 'pelo anúncio da Imova Imobiliária que você viu no ZAP, no Viva Real ou na OLX',
      },
      padrao: 'numa lista de contatos da Imova Imobiliária',
    },
    modulos: {
      plataformaKomune: false,
      ia: false,
      atitudeDoCliente: true,
      funilDeInteresse: true,
      ligacaoWhatsapp: true,
      fichaDoCliente: true,
      concluirConversa: true,
      anuncios: true,
      iaQueAtende: true,
      assistente: true,
      relatoriosDaImova: true,
      canalDeChegada: true,
      meuDiaNovo: true,
      painelDoDia: true,
      horaNaVisita: true,
      avisosDaEquipe: true,
      calendly: true,
      esperaEmDegraus: true,
      desfechoAoConcluir: true,
      visitaPedida: true,
      avisoDeDecisao: true,
      lembreteDeVisita: true,
      agendaComImovel: true,
      diasDeVisita: true,
      directDoInstagram: true,
      // Sem Resend no `imova-worker-wa` (11/11/2026): a Agenda não promete e-mail.
      emailDeReuniao: false,
      caixasDeConversa: false,
      clientesEParceiros: true,
      inteligenciaMercado: true,
      lotesDeClientes: true,
      situacaoNumaLinha: true,
      agendaDiaEmFoco: true,
      googleAgendaPessoal: true,
    },
    // Quem está do outro lado é o cliente (ou o proprietário), e quem marca sozinho é
    // a IA que atende. As métricas trocam o jargão da captação ("porta batida",
    // "alvo") pelo do atendimento; a conta é a mesma do banco.
    vocabulario: {
      parceiro: 'cliente',
      parceiros: 'clientes',
      fornecedor: 'cliente',
      robo: { o: 'a IA', do: 'da IA', pelo: 'pela IA' },
      visitasSemHora: 'as visitas a fazer',
      portaBatida: { nome: 'contato feito', uma: 'um contato' },
      metricas: {
        doors_knocked: {
          rotulo: 'Contatos feitos',
          fonte: 'activities com desfecho do catálogo; máx. 1 por cliente ou proprietário por dia',
          definicao: 'Contato registrado com cliente ou proprietário. Um por pessoa, por dia.',
        },
        doors_opened: {
          rotulo: 'Atendimentos',
          fonte:
            'activities cujo desfecho vale atendimento e com quem se falou decide ou influencia; máx. 1 por cliente ou proprietário a cada 30 dias',
          definicao: 'O cliente ou o proprietário respondeu, e quem falou decide ou influencia.',
        },
        meetings_booked: {
          rotulo: 'Visitas e avaliações marcadas',
          fonte: 'deal_stage_history: entradas nas etapas "Visita marcada" e "Avaliação marcada"',
          definicao: 'Negócios que chegaram a Visita marcada ou a Avaliação marcada.',
        },
        new_targets: {
          rotulo: 'Contatos novos',
          fonte: 'organizations criadas no período com a pessoa como responsável',
          definicao: 'Clientes e proprietários novos com você como responsável.',
        },
        pre_registrations: {
          rotulo: 'Documentações iniciadas',
          fonte: 'entradas na etapa "Documentação" da captação de imóveis',
          definicao: 'Negócios que entraram em "Documentação".',
        },
        published: {
          rotulo: 'Imóveis captados',
          fonte: 'entradas na etapa "Imóvel captado" da captação de imóveis',
          definicao: 'Imóveis que chegaram a "Imóvel captado".',
        },
        replies: {
          rotulo: 'Respostas recebidas',
          fonte:
            'mensagens recebidas nas conversas sob responsabilidade da pessoa, depois de a Imova ter escrito na conversa; máx. 1 por conversa por dia',
          definicao: 'Mensagens que o cliente respondeu.',
        },
      },
    },
    privacidade: {
      controlador: 'Imova Imobiliária',
      registro: 'razão social IMOVA LTDA, CNPJ 66.913.275/0001-24, CRECI-RN 9825',
      endereco: 'Av. Engenheiro Roberto Freire, 4715, Sala A, Ponta Negra, Natal/RN, CEP 59090-000',
      email: 'contato@imovaimobiliaria.com.br',
      whatsapp: '(84) 99405-8888',
      guarda: '2 anos',
      versao: '30 de dezembro de 2026',
    },
    // A Imova abre no claro (10/11/2026): o time dela atende de dia e sai para avaliar
    // imóvel e fotografar placa, e o claro é o tema que se lê no sol. As cores são as
    // do logo: o petróleo (#2D827D) puxado para o fundo da casca e a névoa do fundo da
    // página. O escuro continua no alternador.
    visual: {
      temaPadrao: 'light',
      corDaBarra: { dark: '#0b1918', light: '#f1f5f4' },
      icones: '/icons/imova',
      manifest: { fundo: '#f1f5f4', tema: '#0f3a37' },
    },
  },
};

/** A empresa de um slug; slug desconhecido é erro, nunca "cai" na KOMUNE em silêncio. */
export function empresaPorSlug(slug: string | undefined | null): Empresa {
  const chave = (slug ?? 'komune').trim() as EmpresaSlug;
  const empresa = EMPRESAS[chave];
  if (!empresa) {
    throw new Error(
      `Empresa "${slug}" não existe no Tríade (${Object.keys(EMPRESAS).join(', ')}).`,
    );
  }
  return empresa;
}
