import { assistenteImovaV1 } from './prompts/assistente-imova/v1';
import { atendenteImovaV1 } from './prompts/atendente-imova/v1';
import { atendenteImovaV2 } from './prompts/atendente-imova/v2';
import { atendenteImovaV3 } from './prompts/atendente-imova/v3';
import { atendenteImovaV4 } from './prompts/atendente-imova/v4';
import { atendenteImovaV5 } from './prompts/atendente-imova/v5';
import { atendenteImovaV6 } from './prompts/atendente-imova/v6';
import { atendenteImovaV7 } from './prompts/atendente-imova/v7';
import { atendenteImovaV8 } from './prompts/atendente-imova/v8';
import { atendenteImovaV9 } from './prompts/atendente-imova/v9';
import { atendenteImovaV10 } from './prompts/atendente-imova/v10';
import { atendenteImovaV11 } from './prompts/atendente-imova/v11';
import { fotoDoAnuncioV1 } from './prompts/foto-do-anuncio/v1';
import { avaliacaoDoAtendimentoV1 } from './prompts/avaliacao-do-atendimento/v1';
import { avaliacaoDoAtendimentoV2 } from './prompts/avaliacao-do-atendimento/v2';
import { conselheiroDoImovelV1 } from './prompts/conselheiro-do-imovel/v1';
import { conselheiroDoLeadV1 } from './prompts/conselheiro-do-lead/v1';
import { canalDeChegadaV1 } from './prompts/canal-de-chegada/v1';
import { resumoDaPassagemV1 } from './prompts/resumo-da-passagem/v1';
import { respostaDaDecisaoV1 } from './prompts/resposta-da-decisao/v1';
import { notaDaRespostaV1 } from './prompts/nota-da-resposta/v1';
import { licaoDoAcertoV1 } from './prompts/licao-do-acerto/v1';
import { oportunidadeDeCaptacaoV1 } from './prompts/oportunidade-de-captacao/v1';
import { publicoDoAnuncioV1 } from './prompts/publico-do-anuncio/v1';
import { roteiroDoTerrenoV1 } from './prompts/roteiro-do-terreno/v1';
import { classificarIntencaoV1 } from './prompts/classificar-intencao/v1';
import { fichaDaConversaV1 } from './prompts/ficha-da-conversa/v1';
import { leituraDoClienteV1 } from './prompts/leitura-do-cliente/v1';
import { leituraDoClienteV2 } from './prompts/leitura-do-cliente/v2';
import { followupLigacaoV1 } from './prompts/followup-ligacao/v1';
import { pulsoDoDiaV1 } from './prompts/pulso-do-dia/v1';
import { triagemDoRadarV1 } from './prompts/triagem-do-radar/v1';
import { triagemDoRadarV2 } from './prompts/triagem-do-radar/v2';
import { resumoLigacaoV1 } from './prompts/resumo-ligacao/v1';
import { retomarConversaV1 } from './prompts/retomar-conversa/v1';
import { retomarConversaV2 } from './prompts/retomar-conversa/v2';
import { retomarConversaV3 } from './prompts/retomar-conversa/v3';
import { transcricaoAudioV1 } from './prompts/transcricao-audio/v1';
import { atendenteImovaV12 } from './prompts/atendente-imova/v12';
import { atendenteImovaV13 } from './prompts/atendente-imova/v13';
import { atendenteImovaV14 } from './prompts/atendente-imova/v14';
import { atendenteImovaV15 } from './prompts/atendente-imova/v15';
import { atendenteImovaV16 } from './prompts/atendente-imova/v16';
import { atendenteImovaV17 } from './prompts/atendente-imova/v17';
import { atendenteImovaV18 } from './prompts/atendente-imova/v18';
import { atendenteImovaV19 } from './prompts/atendente-imova/v19';
import { atendenteImovaV20 } from './prompts/atendente-imova/v20';
import { atendenteImovaV21 } from './prompts/atendente-imova/v21';
import { retomarConversaV4 } from './prompts/retomar-conversa/v4';
import { retomarConversaV5 } from './prompts/retomar-conversa/v5';
import { respostaDaDecisaoV2 } from './prompts/resposta-da-decisao/v2';
import { leituraDoClienteV3 } from './prompts/leitura-do-cliente/v3';
import { conselheiroDoLeadV2 } from './prompts/conselheiro-do-lead/v2';
import { canalDeChegadaV2 } from './prompts/canal-de-chegada/v2';
import { resumoDaPassagemV2 } from './prompts/resumo-da-passagem/v2';
import { avaliacaoDoAtendimentoV3 } from './prompts/avaliacao-do-atendimento/v3';
import { licaoDoAcertoV2 } from './prompts/licao-do-acerto/v2';
import { fimDaConversaV1 } from './prompts/fim-da-conversa/v1';
import { transcricaoAudioImovaV1 } from './prompts/transcricao-audio-imova/v1';
import { transcricaoAudioImovaV2 } from './prompts/transcricao-audio-imova/v2';
import { notaDaRespostaV2 } from './prompts/nota-da-resposta/v2';
import { oportunidadeDeCaptacaoV2 } from './prompts/oportunidade-de-captacao/v2';
import { publicoDoAnuncioV2 } from './prompts/publico-do-anuncio/v2';
import { roteiroDoTerrenoV2 } from './prompts/roteiro-do-terreno/v2';
import { conselheiroDoImovelV2 } from './prompts/conselheiro-do-imovel/v2';
import {
  type CatalogoDePrompts,
  type MetadadosDePrompt,
  type PromptVersionado,
  metadadosDoPrompt,
  selecionar,
} from './nucleo/versionamento';

/** Um prompt qualquer do catálogo, sem o tipo da entrada e da saída dele. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PromptDeQualquerVersao = PromptVersionado<any, any>;

/**
 * O catálogo: id → versão → prompt.
 *
 * A ordem dos ids é a ordem de prioridade do R13, e não é alfabética por acaso:
 * transcrever o áudio que chega, resumir a ligação, redigir o follow-up e, por baixo de
 * tudo, classificar o que o parceiro escreveu.
 *
 * Publicar uma v2 é acrescentar `2: <prompt>` na linha do id. Quem chamava
 * `obterPrompt('resumo-ligacao', 1)` continua recebendo o v1, com os schemas do v1;
 * quem chama `promptVigente` passa a receber o v2 quando `VIGENTES` mudar. As duas
 * coisas mudam separadamente, e é isso que faz uma migração de prompt ser reversível.
 */
export const CATALOGO = {
  'transcricao-audio': { 1: transcricaoAudioV1 },
  'ficha-da-conversa': { 1: fichaDaConversaV1 },
  'pulso-do-dia': { 1: pulsoDoDiaV1 },
  'triagem-do-radar': { 1: triagemDoRadarV1, 2: triagemDoRadarV2 },
  'resumo-ligacao': { 1: resumoLigacaoV1 },
  'followup-ligacao': { 1: followupLigacaoV1 },
  'classificar-intencao': { 1: classificarIntencaoV1 },
  // Só da Imova (03/11/2026): o worker o usa quando o banco é o da Imova.
  'leitura-do-cliente': { 1: leituraDoClienteV1, 2: leituraDoClienteV2, 3: leituraDoClienteV3 },
  // Só da Imova (06/11/2026): a IA que atende o cliente sozinha.
  'atendente-imova': {
    1: atendenteImovaV1,
    2: atendenteImovaV2,
    3: atendenteImovaV3,
    4: atendenteImovaV4,
    5: atendenteImovaV5,
    6: atendenteImovaV6,
    7: atendenteImovaV7,
    8: atendenteImovaV8,
    9: atendenteImovaV9,
    10: atendenteImovaV10,
    11: atendenteImovaV11,
    12: atendenteImovaV12,
    13: atendenteImovaV13,
    14: atendenteImovaV14,
    15: atendenteImovaV15,
    16: atendenteImovaV16,
    17: atendenteImovaV17,
    18: atendenteImovaV18,
    19: atendenteImovaV19,
    20: atendenteImovaV20,
    21: atendenteImovaV21,
  },
  // Só da Imova (09/11/2026): de qual anúncio é a foto que o cliente mandou.
  'foto-do-anuncio': { 1: fotoDoAnuncioV1 },
  // Só da Imova (06/11/2026): a IA juíza, que dá nota ao atendimento da de cima.
  'avaliacao-do-atendimento': {
    1: avaliacaoDoAtendimentoV1,
    2: avaliacaoDoAtendimentoV2,
    3: avaliacaoDoAtendimentoV3,
  },
  // Só da Imova (09/11/2026): o "relatório que vende", por cliente e por imóvel.
  'conselheiro-do-lead': { 1: conselheiroDoLeadV1, 2: conselheiroDoLeadV2 },
  'conselheiro-do-imovel': { 1: conselheiroDoImovelV1, 2: conselheiroDoImovelV2 },
  // Só da Imova (06/11/2026): o canal de chegada do lead, lido do começo da conversa e
  // de até três fotos. O worker só o chama quando o banco é o da Imova.
  'canal-de-chegada': { 1: canalDeChegadaV1, 2: canalDeChegadaV2 },
  // Só da Imova (11/11/2026): a IA que atende retoma o contato com quem parou de responder
  // (o texto do dia 1, ainda dentro da janela de 24 h).
  'retomar-conversa': {
    1: retomarConversaV1,
    2: retomarConversaV2,
    3: retomarConversaV3,
    4: retomarConversaV4,
    5: retomarConversaV5,
  },
  // Só da Imova (11/11/2026): o cliente resumido para o corretor quando a IA que atende
  // passa a conversa para a equipe.
  'resumo-da-passagem': { 1: resumoDaPassagemV1, 2: resumoDaPassagemV2 },
  // Só da Imova (25/11/2026): a resposta que um admin escreveu no aviso de decisão, dita
  // ao cliente pela IA (só o tom muda).
  'resposta-da-decisao': { 1: respostaDaDecisaoV1, 2: respostaDaDecisaoV2 },
  // Só da Imova (27/11/2026): a nota que guardaria no caderno a resposta de um admin a uma
  // pergunta do aviso de decisão. Só sugere; quem guarda é a gestão, com um clique.
  'nota-da-resposta': { 1: notaDaRespostaV1, 2: notaDaRespostaV2 },
  // Só da Imova (01/12/2026): a Avaliadora olha cada cliente que o Funil esquentou depois de
  // uma mensagem nossa e escreve a lição do que deu certo. Só sugere; quem guarda é a gestão.
  'licao-do-acerto': { 1: licaoDoAcertoV1, 2: licaoDoAcertoV2 },
  // Só da Imova (01/12/2026): o agente Oportunidades diz se um terreno do mercado, bem abaixo
  // dos parecidos, vale a equipe procurar o dono. Só sugere; quem decide é a equipe.
  'oportunidade-de-captacao': { 1: oportunidadeDeCaptacaoV1, 2: oportunidadeDeCaptacaoV2 },
  // Só da Imova (02/12/2026): a Prospecção escreve o público de cada anúncio e diz quem da
  // base combina. Só sugere; quem chama é a equipe.
  'publico-do-anuncio': { 1: publicoDoAnuncioV1, 2: publicoDoAnuncioV2 },
  // Só da Imova (02/12/2026): a Prospecção, Etapa 2, escreve o roteiro da ligação da equipe
  // para construtoras e incorporadoras, um por terreno grande.
  'roteiro-do-terreno': { 1: roteiroDoTerrenoV1, 2: roteiroDoTerrenoV2 },
  // Só da Imova (15/12/2026): a mensagem do cliente pede resposta ou só encerra a conversa?
  // Só o que a regra do banco não decide chega aqui. "Não pede" = sem aviso de espera.
  'fim-da-conversa': { 1: fimDaConversaV1 },
  // Só da Imova (17/12/2026): a limpeza do áudio do cliente, ouvido pelo transcritor
  // próprio (Whisper aberto numa máquina nossa). A KOMUNE segue na `transcricao-audio`.
  'transcricao-audio-imova': { 1: transcricaoAudioImovaV1, 2: transcricaoAudioImovaV2 },
  // Só da Imova (30/12/2026): o chat de comandos dos admins dentro do CRM. Lê com ferramentas,
  // responde e escreve o rascunho; quem manda é o admin, no botão Enviar.
  'assistente-imova': { 1: assistenteImovaV1 },
} as const;

export type IdDePrompt = keyof typeof CATALOGO;

/** A versão em produção de cada prompt. Mudar aqui é o deploy de um prompt. */
export const VIGENTES = {
  'transcricao-audio': 1,
  'ficha-da-conversa': 1,
  'pulso-do-dia': 1,
  // v2 desde 25/09/2026: a v1 ensinava o modelo a devolver nome de GRUPO em
  // `categoriaSugerida` ("Locais"), e a gravação casa EXATO com o catálogo —
  // o exemplo treinava uma string que nunca casa. A v1 continua no catálogo,
  // e voltar é trocar este número.
  'triagem-do-radar': 2,
  'resumo-ligacao': 1,
  'followup-ligacao': 1,
  'classificar-intencao': 1,
  // v2 desde 04/11/2026: na primeira hora em produção a v1 perdeu 4 de 12 leituras
  // por texto um pouco mais longo que o teto do schema. A v2 diz o tamanho e encurta
  // em vez de recusar; voltar é trocar este número.
  // v3 (04/12/2026): a v2 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'leitura-do-cliente': 3,
  // v2 desde 06/11/2026: a v1 se apresentava como "assistente virtual", e a IA é a
  // ferramenta de acessibilidade de um colaborador; a v2 fala como a equipe (sem
  // dizer que é gente) e não puxa assunto velho.
  // v3 desde 11/11/2026, a visita pelo link: a IA não marca mais a visita pelos
  // horários do banco; manda o link da agenda (visita com o código do imóvel, ou
  // reunião) e o cliente escolhe o horário. A entrada e a saída mudaram (sem horários,
  // com os links já mandados; `agenda` no lugar de `visita`), então voltar à v2 é
  // trocar este número E o worker (`apps/workers/src/ia/atendente.ts`), que importa a
  // versão que sabe levar ao banco.
  // v4 desde 12/11/2026: a v3 com o imóvel em rascunho também recebendo o link da
  // visita (na Imova, quase toda a carteira está em rascunho no CRM); só o pausado vai
  // ao corretor. Entrada e saída são as da v3: voltar à v3 é trocar este número e o
  // import do worker.
  // v5 desde 12/11/2026: a v4 com a visita presencial SEM link (o Calendly é só de
  // reunião online): a IA pergunta o dia e o período, diz "Vou consultar um horário em
  // que entre na minha agenda e te retorno pra combinarmos" e passa a conversa. Entrada
  // e saída são as da v3: voltar à v4 é trocar este número, o import do worker e tirar
  // dele a trava da visita.
  // v6 desde 17/11/2026: a v5 com o e-mail para ofertas: a IA convida, uma vez e na hora
  // certa, quem ainda não tem e-mail na ficha a receber ofertas por e-mail, e diz se ele
  // aceitou ou recusou (`ofertasPorEmail`). A entrada ganha `cliente.email` e a saída
  // `ofertasPorEmail`: voltar à v5 é trocar este número e o import do worker.
  // v7 desde 23/11/2026: a v6 com a busca no mapa (`buscar_no_mapa`, só OpenStreetMap):
  // a IA procura o lugar que o cliente citou e o sistema diz quais imóveis ficam perto.
  // Entrada e saída são as da v6; a chamada vira um laço com ferramenta. Voltar à v6 é
  // trocar este número e o import do worker (que já usa a v6 quando não há mapa).
  // v8 desde 24/11/2026: a v7 com a foto para confirmar o imóvel (`fotoParaConfirmar`):
  // a frase curta, sem preço, e a foto de capa do anúncio com a pergunta. Voltar à v7 é
  // trocar este número e o import do worker.
  // v9 desde 24/11/2026: a v8 com o pedido de visita (`visita`): quando passa a conversa
  // por uma visita presencial com o dia dito, a IA devolve o pedido, que vai aos admins
  // aprovarem. Voltar à v8 é trocar este número e o import do worker.
  // v10 desde 25/11/2026: a v9 com o aviso de decisão (`decisao`): na proposta de valor e
  // na pergunta que só a Imova responde, a IA diz "vou verificar", não passa a conversa e
  // pede a decisão aos admins. Voltar à v9 é trocar este número e o import do worker.
  // v11 desde 27/11/2026: a v10 com O QUE O CLIENTE BUSCA, A VALORIZAÇÃO (nunca "não há
  // como garantir valorização") e AS VANTAGENS DE MERCADO aprovadas (só onde a porteira
  // `mercado.ia_clientes` está aberta). Voltar à v10 é trocar este número.
  // v12 (04/12/2026): a v11 com a ficha do Corretor (passo 2 das funções dos agentes),
  // entre as regras fixas e a base do dia. Voltar à v11 é trocar este número e o import do
  // worker.
  // v13 (08/12/2026): a v12 com AS FOTOS DO IMÓVEL (`fotosDoImovel`): o cliente pede as
  // fotos de um imóvel liberado em `ia.fotos_do_imovel` (o terreno de Pipa) e o sistema
  // manda as fotos do anúncio depois do texto. Voltar à v12 é trocar este número e o
  // import do worker.
  // v14 desde 14/12/2026: a v13 com as fotos que vão de novo quando o cliente pede de
  // novo (o banco deixou de recusar o segundo álbum, 20261214190000). Voltar à v13 é trocar
  // este número e o import do worker.
  // v15 desde 17/12/2026: a v14 com mais independência (os Detalhes do anúncio valem como
  // fato escrito, pagamento escrito não vira decisão) e o lead mais quente (o próximo passo
  // e o imóvel parecido). Voltar à v14 é trocar este número e o import do worker.
  // v16 desde 17/12/2026: a v15 com o áudio do cliente lido como conversa ("[áudio] …",
  // "[inaudível]", "[áudio encaminhado] …"), agora que o transcritor próprio escreve o
  // texto do áudio (20261217230000). Voltar à v15 é trocar este número e o import do worker.
  // v17 desde 17/12/2026: a v16 sem o código do imóvel para o cliente (regra fixa, decisão
  // do dono; antes só na nota 9 c do caderno). Voltar à v16 é trocar este número e o
  // import do worker.
  // v18 desde 18/12/2026: a v17 que confere o preço que o cliente compara com os anúncios
  // parecidos do Cientista e, quando não confere, responde com a vantagem do imóvel
  // (pedido do dono). Voltar à v17 é trocar este número e o import do worker.
  // v19 desde 21/12/2026: a v18 com as fotos resumidas (as 3 principais primeiro, as outras
  // se ele pedir) e o "tá caro" (reconhece, opção mais em conta e quanto ele pensa investir),
  // a partir do que a Avaliadora juntou. Voltar à v18 é trocar este número e o import do
  // worker.
  // v20 desde 22/12/2026: a v19 com o álbum de Pipa inteiro de novo (pedido do dono); os
  // outros imóveis seguem com as 3 principais. Voltar à v19 é trocar este número e o import
  // do worker.
  // v21 desde 28/12/2026: a v20 com mais autonomia (a conferência antes de qualquer "vou
  // verificar"), a fala mais de gente e o ritmo de cada cliente (direto ou conversador), com
  // as pistas do sistema na mensagem (pedido do dono). Voltar à v20 é trocar este número e o
  // import do worker.
  'atendente-imova': 21,
  'foto-do-anuncio': 1,
  // v2 desde 09/11/2026: a juíza diz também a lacuna, onde a IA que atende falhou no
  // dia, para o relatório contar por tema. Voltar é trocar este número.
  // v3 (04/12/2026): a v2 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'avaliacao-do-atendimento': 3,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'conselheiro-do-lead': 2,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'conselheiro-do-imovel': 2,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'canal-de-chegada': 2,
  // v2 desde 25/11/2026: as decisões do dono (uma retomada só, gancho do imóvel tirado do
  // anúncio, sem pergunta, sem emoji, sem código, sem "corretor"). Voltar à v1 é trocar
  // este número e o import do worker (`apps/workers/src/ia/retomar.ts`).
  // A v3 (30/11/2026) não a substitui: é só a da retomada do cliente quente, 4 h depois.
  // v4 (04/12/2026): a v2 com a ficha do Corretor; a v5 é a v3 (a do quente) com a
  // mesma ficha. Voltar é trocar este número e o import do worker (v4→v2, v5→v3).
  'retomar-conversa': 4,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'resumo-da-passagem': 2,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'resposta-da-decisao': 2,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'nota-da-resposta': 2,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'licao-do-acerto': 2,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'oportunidade-de-captacao': 2,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'publico-do-anuncio': 2,
  // v2 (04/12/2026): a v1 com a ficha do agente no fim (passo 2 das funções dos
  // agentes). Voltar é trocar este número e o import do worker.
  'roteiro-do-terreno': 2,
  'fim-da-conversa': 1,
  // v2 (30/12/2026): a v1 com espaço para a resposta inteira (o pensamento do modelo conta
  // no limite, e a limpeza de um áudio de 28/12 voltou ilegível).
  'transcricao-audio-imova': 2,
  'assistente-imova': 1,
} as const satisfies Record<IdDePrompt, number>;

/** Uma versão específica, com o tipo daquela versão. */
export function obterPrompt<Id extends IdDePrompt, Versao extends keyof (typeof CATALOGO)[Id]>(
  id: Id,
  versao: Versao,
): (typeof CATALOGO)[Id][Versao] {
  return selecionar(CATALOGO, id, versao);
}

/**
 * Todas as vigentes, como metadados.
 *
 * Existe porque `promptVigente(id)` com `id` de tipo união não resolve o índice
 * `CATALOGO[Id][VIGENTES[Id]]` — o TypeScript devolve `unknown`, e isso só
 * apareceu quando a primeira v2 foi publicada. Quem precisa percorrer o
 * catálogo inteiro usa esta lista; quem sabe o id usa `promptVigente`.
 */
export function vigentes(): readonly PromptDeQualquerVersao[] {
  return (Object.keys(CATALOGO) as IdDePrompt[]).map(
    (id) => promptVigente(id) as PromptDeQualquerVersao,
  );
}

/**
 * O prompt vigente de um id, com o tipo daquela versão.
 *
 * O `extends` não é cerimônia: para um `Id` GENÉRICO, `VIGENTES[Id]` é a união
 * `1 | 2` desde que existe a primeira v2, e `2` não é chave de um prompt que só
 * tem a v1. Para cada `Id` concreto o par sempre existe, e o condicional é o
 * que diz isso ao TypeScript.
 */
export type VersaoVigente<Id extends IdDePrompt> =
  (typeof VIGENTES)[Id] extends keyof (typeof CATALOGO)[Id]
    ? (typeof CATALOGO)[Id][(typeof VIGENTES)[Id]]
    : never;

/** A versão vigente, com o tipo dela. */
export function promptVigente<Id extends IdDePrompt>(id: Id): VersaoVigente<Id> {
  // A travessia é apagada e o tipo volta numa asserção só, como em `selecionar`
  // e pela mesma razão. Desde que existe uma v2, `VIGENTES[Id]` para um `Id`
  // GENÉRICO é `1 | 2`, e o TypeScript não aceita `2` como chave de um prompt
  // que só tem a v1 — embora, para cada `Id` concreto, o par sempre exista. A
  // assinatura, que é o que o chamador vê, continua exata.
  return selecionar(CATALOGO as CatalogoDePrompts, id, VIGENTES[id]) as VersaoVigente<Id>;
}

/**
 * A versão VIGENTE de cada prompt, em metadados — é o que o documento de custos
 * lê, e é por prompt, não por versão publicada: o custo do mês é o do que roda.
 * A v1 da triagem continua no CATALOGO, para voltar trocando um número.
 */
export const INVENTARIO: readonly MetadadosDePrompt[] = [
  metadadosDoPrompt(transcricaoAudioV1),
  metadadosDoPrompt(fichaDaConversaV1),
  metadadosDoPrompt(pulsoDoDiaV1),
  metadadosDoPrompt(triagemDoRadarV2),
  metadadosDoPrompt(resumoLigacaoV1),
  metadadosDoPrompt(followupLigacaoV1),
  metadadosDoPrompt(classificarIntencaoV1),
  metadadosDoPrompt(canalDeChegadaV1),
];
