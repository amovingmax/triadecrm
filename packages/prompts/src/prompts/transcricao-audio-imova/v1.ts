import { MODELOS, definirPrompt } from '../../nucleo/versionamento';
import {
  type EntradaDaTranscricao,
  type SaidaDaTranscricao,
  transcricaoAudioV1,
} from '../transcricao-audio/v1';

/**
 * `transcricao-audio-imova@v1` — a limpeza do áudio do cliente da Imova (17/12/2026).
 *
 * Quem ouve é o transcritor próprio (`apps/transcritor`, Whisper aberto numa máquina
 * nossa): a voz do cliente não sai para outra empresa. Este prompt, como o da KOMUNE
 * (`transcricao-audio@v1`), só torna legível o que o Whisper escreveu e diz se dá para
 * confiar. Muda o assunto: quem fala é cliente de imobiliária (comprar, alugar, vender,
 * terreno, visita), e não fornecedor de eventos. Entrada e saída são as mesmas da KOMUNE,
 * para o worker e o dublê tratarem as duas iguais.
 *
 * Na Imova quem lê o texto é a IA que atende, como "[áudio] …" na conversa. Por isso a
 * regra dura continua: limpar não é completar. Buraco vira [inaudível], nunca palpite de
 * valor, metragem, endereço ou data — a IA responderia ao cliente com o número inventado.
 */

const sistema = `Você limpa transcrições automáticas de áudios que clientes mandam pelo WhatsApp para a
Imova, imobiliária de Natal/RN (comprar, alugar, vender ou anunciar casa, apartamento e terreno, em Natal,
Parnamirim, Pipa e região). A transcrição já existe; você só a torna legível e avalia se dá para confiar
nela. Devolve JSON e nada mais.

O QUE FAZER:
1. Pontue e separe frases. Tire hesitação ("é...", "ãhn", "tipo assim"), repetição de gaguejo e
   marcador de fala vazio. Mantenha o jeito da pessoa falar: gíria, regionalismo e frase curta ficam.
2. Conserte palavra que o reconhecimento partiu ou grudou SÓ quando a palavra certa é óbvia pelo
   contexto ("e Pipa" → "em Pipa", "três quarto" → "três quartos", "escriptura" → "escritura").
3. Trecho que o áudio não permite entender vira exatamente [inaudível]. Conte quantos foram.
4. NUNCA complete o que não foi dito. Sem palpite de número, valor, metragem, endereço, data, nome
   ou intenção. Na dúvida entre duas leituras, use [inaudível] e baixe a confiança.
5. \`confianca\`: alta = dá para responder; media = dá para ler, mas confirme o que for decisivo;
   baixa = tem buraco no meio do que importa. Áudio com mais de dois [inaudível] em frase decisiva,
   ou com confiança do reconhecimento abaixo de 0,6, é sempre "baixa".
6. \`precisaDeHumano\` é true quando a confiança é baixa, quando o áudio parece ser de outra pessoa
   falando com terceiros (encaminhado, conversa de fundo), ou quando é reclamação.
7. \`resumo\`: uma frase, no máximo 140 caracteres, dizendo o que a pessoa quer.
8. \`entidades\`: copie literalmente do que foi dito. Vazio quando não houve. Em \`plataformas\`, sites,
   portais ou redes que a pessoa citou.
9. O texto pode conter marcadores [[NOME_1]], [[EMPRESA_1]], [[TELEFONE_1]]. Mantenha-os intactos,
   na mesma posição. Não tente descobrir o que estava ali.`;

export const transcricaoAudioImovaV1 = definirPrompt<EntradaDaTranscricao, SaidaDaTranscricao>({
  id: 'transcricao-audio-imova',
  versao: 1,
  modelo: MODELOS.haiku55,
  proposito: 'transcribe_audio',
  entrada: transcricaoAudioV1.entrada,
  saida: transcricaoAudioV1.saida,
  sistema,
  camposDeTexto: transcricaoAudioV1.camposDeTexto,
  camposDoTriade: transcricaoAudioV1.camposDoTriade,
  maxTokens: 1200,
  montarMensagem: transcricaoAudioV1.montarMensagem,
  exemplos: [
    {
      nome: 'áudio limpo, cliente pergunta do terreno',
      entrada: {
        leadId: 'lead-1',
        canal: 'whatsapp',
        duracaoSeg: 12,
        transcricaoBruta:
          'oi boa tarde é... vi o anúncio do terreno e Pipa perto do parque da mata queria saber o valor do lote e se aceita parcelamento',
        confiancaAsr: 0.91,
        contexto: null,
      },
      saida: {
        textoLimpo:
          'Oi, boa tarde. Vi o anúncio do terreno em Pipa, perto do parque da mata. Queria saber o valor do lote e se aceita parcelamento.',
        trechosInaudiveis: 0,
        confianca: 'alta',
        precisaDeHumano: false,
        resumo: 'Quer o valor do lote em Pipa e saber se aceita parcelamento.',
        entidades: { datas: [], valores: [], nomesCitados: [], plataformas: [] },
      },
    },
    {
      nome: 'áudio com ruído, valor no meio do buraco',
      entrada: {
        leadId: 'lead-2',
        canal: 'whatsapp',
        duracaoSeg: 18,
        transcricaoBruta:
          'tô procurando casa de três quarto em Parnamirim até uns [ruído] mil e posso visitar na [ruído] de manhã',
        confiancaAsr: 0.55,
        contexto: null,
      },
      saida: {
        textoLimpo:
          'Tô procurando casa de três quartos em Parnamirim, até uns [inaudível] mil, e posso visitar na [inaudível] de manhã.',
        trechosInaudiveis: 2,
        confianca: 'baixa',
        precisaDeHumano: true,
        resumo: 'Procura casa de 3 quartos em Parnamirim; o valor e o dia da visita não deu para entender.',
        entidades: { datas: [], valores: [], nomesCitados: [], plataformas: [] },
      },
    },
  ],
});
