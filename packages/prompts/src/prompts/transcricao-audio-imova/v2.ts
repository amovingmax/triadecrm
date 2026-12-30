/**
 * `transcricao-audio-imova@v2` (30/12/2026): a v1 com espaço para a resposta inteira.
 *
 * Só o `maxTokens` muda. Os 1.200 da v1 vieram da limpeza da KOMUNE, feita por um modelo que
 * não pensa antes de responder; no Haiku 5.5 o pensamento conta no mesmo limite. Um áudio de
 * 400 letras já gastava 1.064, e em 28/12 a resposta de um áudio de cliente voltou ilegível
 * (cortada no teto, ao que tudo indica) e o CRM ficou sem o texto.
 *
 * 8.000 cabe o maior texto que a entrada aceita (12.000 letras) mais o pensamento. O limite
 * não custa: paga-se o que o modelo escreve. Sistema, entrada, saída, exemplos e modelo são
 * os da v1. Voltar é trocar o import do worker (e o número em `VIGENTES`).
 */
import { definirPrompt } from '../../nucleo/versionamento';
import { type EntradaDaTranscricao, type SaidaDaTranscricao } from '../transcricao-audio/v1';
import { transcricaoAudioImovaV1 } from './v1';

const { tokensDeSistema: _medidoDeNovo, ...daV1 } = transcricaoAudioImovaV1;

export const transcricaoAudioImovaV2 = definirPrompt<EntradaDaTranscricao, SaidaDaTranscricao>({
  ...daV1,
  versao: 2,
  maxTokens: 8000,
});
